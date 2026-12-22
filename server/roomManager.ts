import { relayAction } from '../games/junction/engine/relay.js';
import { isLiveStage } from '../games/junction/shared/relay.js';
import { spawnBots } from '../games/junction/engine/bots.js';
import {
  JunctionEngine,
  type JunctionEngineSnapshot,
} from '../games/junction/engine/junctionEngine.js';
import { parseCsvText } from '../platform/csv/parser.js';
import { SAMPLE_CSV_PACKS, getSamplePackQuestions } from '../platform/csv/samples.js';

export interface RoomSocket {
  readyState: number;
  send(data: string): void;
}

export interface ClientSession {
  ws: RoomSocket;
  roomCode: string;
  role: 'display' | 'teacher' | 'student';
  playerId?: string;
}

export interface RoomRecord {
  engine: JunctionEngine;
  clients: Set<ClientSession>;
  awaitingStudent?: Map<string, number>;
  createdAt: number;
  lastActivityAt: number;
}

export interface SerializedRoomRecord {
  engine: JunctionEngineSnapshot;
  createdAt: number;
  lastActivityAt: number;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateRoomCode(existing: Set<string>): string {
  const buf = new Uint32Array(1);
  for (let i = 0; i < 100; i += 1) {
    globalThis.crypto.getRandomValues(buf);
    const code = String(100000 + (buf[0] % 900000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function parseFiniteNumber(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v;
}

export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private onDirty?: () => void;

  constructor(enableTimer = true, options?: { onDirty?: () => void }) {
    this.onDirty = options?.onDirty;
    if (enableTimer) {
      this.tickInterval = setInterval(() => this.tickAllRooms(), 1000);
    }
  }

  public destroy(): void {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.tickInterval = null;
  }

  private markDirty(): void {
    this.onDirty?.();
  }

  public createRoom(preferredCode?: string): { roomCode: string; hostToken: string } {
    const code =
      preferredCode && !this.rooms.has(preferredCode)
        ? preferredCode
        : generateRoomCode(new Set(this.rooms.keys()));
    const hostToken = randomHex(12);
    const engine = new JunctionEngine(code, hostToken);
    this.rooms.set(code, {
      engine,
      clients: new Set(),
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    });
    this.markDirty();
    return { roomCode: code, hostToken };
  }

  public adoptRoom(engine: JunctionEngine, createdAt = Date.now()): RoomRecord {
    const record: RoomRecord = {
      engine,
      clients: new Set(),
      createdAt,
      lastActivityAt: Date.now(),
    };
    this.rooms.set(engine.roomCode, record);
    return record;
  }

  public exportAllRooms(): SerializedRoomRecord[] {
    return Array.from(this.rooms.values()).map((r) => ({
      engine: r.engine.exportSnapshot(),
      createdAt: r.createdAt,
      lastActivityAt: r.lastActivityAt,
    }));
  }

  public restoreRooms(records: SerializedRoomRecord[]): number {
    let restored = 0;
    const now = Date.now();
    for (const rec of records) {
      try {
        if (!rec || !rec.engine || typeof rec.engine.roomCode !== 'string') continue;
        // Skip expired rooms older than 4 hours
        if (now - (rec.lastActivityAt ?? 0) > 1000 * 60 * 60 * 4) continue;
        const engine = JunctionEngine.fromSnapshot(rec.engine);
        for (const p of engine.participants.values()) {
          if (!p.isBot) {
            p.connected = false;
            p.disconnectedAt = p.disconnectedAt ?? now;
          }
        }
        const room = this.adoptRoom(engine, rec.createdAt ?? now);
        room.lastActivityAt = rec.lastActivityAt ?? now;
        restored += 1;
      } catch {
        // Skip malformed persisted room cleanly
      }
    }
    return restored;
  }

  public getRoom(roomCode: string): RoomRecord | undefined {
    return this.rooms.get(roomCode.trim());
  }

  public listActiveRooms(): Array<{
    roomCode: string;
    phase: string;
    participants: number;
    round: number;
  }> {
    return Array.from(this.rooms.values()).map((r) => ({
      roomCode: r.engine.roomCode,
      phase: r.engine.phase,
      participants: r.engine.participants.size,
      round: r.engine.round,
    }));
  }

  /** 입장 응답 후 구독하지 못한 기기가 자리를 계속 점유하지 않게 한다. */
  public awaitStudent(room: RoomRecord, playerId: string, timeoutMs = 20_000): void {
    if ([...room.clients].some((c) => c.role === 'student' && c.playerId === playerId)) return;
    (room.awaitingStudent ??= new Map()).set(playerId, Date.now() + timeoutMs);
  }

  public attachClient(session: ClientSession): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    room.clients.add(session);
    room.lastActivityAt = Date.now();
    if (session.role === 'student' && session.playerId) {
      room.awaitingStudent?.delete(session.playerId);
      const p = room.engine.participants.get(session.playerId);
      if (p && !p.connected) {
        p.connected = true;
        p.disconnectedAt = null;
        this.broadcastRoomState(room);
        return;
      }
    }
    this.sendStateToClient(room, session);
  }

  public detachClient(session: ClientSession): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    room.clients.delete(session);
    if (session.role === 'student' && session.playerId) {
      // Only mark disconnected if no other socket for this playerId is open
      const stillConnected = Array.from(room.clients).some(
        (c) => c.role === 'student' && c.playerId === session.playerId,
      );
      if (!stillConnected) {
        room.engine.markDisconnected(session.playerId);
        this.broadcastRoomState(room);
      }
    }
  }

  private sendJson(ws: RoomSocket, payload: unknown): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  /**
   * Sends STRICTLY role-projected view to a single client.
   * Public Display NEVER receives PINs or a team's secret plan!
   * Student NEVER receives another team's plan!
   */
  public sendStateToClient(room: RoomRecord, client: ClientSession): void {
    if (client.role === 'display') {
      this.sendJson(client.ws, {
        type: 'state',
        view: room.engine.projectPublicBoard(),
      });
    } else if (client.role === 'teacher') {
      this.sendJson(client.ws, {
        type: 'state',
        view: room.engine.projectTeacherControl(),
      });
    } else if (client.role === 'student' && client.playerId) {
      const view = room.engine.projectStudentPrivate(client.playerId);
      if (view) {
        this.sendJson(client.ws, {
          type: 'state',
          view,
        });
      }
    }
  }

  public broadcastRoomState(room: RoomRecord): void {
    room.lastActivityAt = Date.now();
    this.markDirty();
    for (const client of room.clients) {
      this.sendStateToClient(room, client);
    }
  }

  /**
   * Lightweight timer tick broadcast (B-6 #5): avoids sending 32 full state payloads per second
   * when only the countdown clock ticked and no game state changed.
   */
  private broadcastTimerTick(room: RoomRecord): void {
    const payload = {
      type: 'timer_tick',
      timerRemainingSec: room.engine.timerRemainingSec,
      timerEndsAt: room.engine.timerEndsAt,
      paused: room.engine.paused,
    };
    for (const client of room.clients) {
      this.sendJson(client.ws, payload);
    }
  }

  /**
   * Immediately catches up timers when a teacher browser tab returns from background throttling.
   */
  public tickNow(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) this.tickRoom(room, now);
  }

  /** 단계가 바뀌었거나 판이 움직이는 단계(채굴·관람)에서만 전체 상태를 보낸다. 나머지는 시계만 보낸다. */
  private tickRoom(room: RoomRecord, now: number): void {
    let expired = false;
    for (const [id, deadline] of room.awaitingStudent ?? []) {
      if (now < deadline) continue;
      room.awaitingStudent!.delete(id);
      room.engine.markDisconnected(id);
      expired = true;
    }
    if (expired) this.broadcastRoomState(room);
    if (room.engine.phase !== 'PLAY') return;
    const tick = room.engine.syncClockNow(now);
    if (tick.phaseChanged || (tick.changed && isLiveStage(room.engine.relay?.stage))) {
      this.broadcastRoomState(room);
    } else if (tick.changed) {
      this.broadcastTimerTick(room);
    }
  }

  private tickAllRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      // Clean up abandoned rooms older than 4 hours with zero sockets
      if (room.clients.size === 0 && now - room.lastActivityAt > 1000 * 60 * 60 * 4) {
        this.rooms.delete(code);
        this.markDirty();
        continue;
      }
      this.tickRoom(room, now);
    }
  }

  /**
   * Handles incoming WebSocket/HTTP command messages with strict authorization,
   * schema validation, and complete exception isolation (B-1, B-2).
   */
  public handleMessage(session: ClientSession, raw: string): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.sendJson(session.ws, { type: 'error', message: '잘못된 메시지 형식이에요.' });
      return;
    }
    if (!isPlainObject(parsed)) {
      this.sendJson(session.ws, {
        type: 'action_result',
        action: '',
        ok: false,
        error: '잘못된 요청 형식이에요.',
      });
      return;
    }

    const msg = parsed;
    const action = typeof msg.action === 'string' ? msg.action : '';
    const engine = room.engine;
    const relayStateBefore = engine.relay
      ? `${engine.phase}:${engine.relay.stage}:${engine.relay.last}`
      : engine.phase;

    let result: { ok: boolean; error?: string; notice?: string } = {
      ok: false,
      error: '알 수 없는 명령이에요.',
    };

    try {
      const management = ['teacher:kickParticipant', 'teacher:unkickParticipant', 'teacher:resetPin', 'teacher:setTutorialSync'].includes(action);
      if ((engine.relay && !management) || action === 'teacher:startRelay') {
        result = relayAction(engine, session.role, session.playerId, action, msg);
      } else if (action.startsWith('teacher:')) {
        if (session.role !== 'teacher') {
          this.sendJson(session.ws, { type: 'error', message: '교사 권한이 필요해요.' });
          return;
        }
        switch (action) {
          case 'teacher:swapParticipants':
            if (typeof msg.playerIdA !== 'string' || typeof msg.playerIdB !== 'string') {
              result = { ok: false, error: '순서를 바꿀 참가자 정보가 필요해요.' };
            } else {
              result = engine.swapParticipants(msg.playerIdA, msg.playerIdB);
            }
            break;
          case 'teacher:selectSamplePack': {
            const packId = typeof msg.packId === 'string' ? msg.packId : '';
            const pack = SAMPLE_CSV_PACKS.find((p) => p.id === packId);
            if (!pack) {
              result = { ok: false, error: '샘플 팩을 찾을 수 없어요.' };
            } else {
              result = engine.setCsvQuestions(pack.name, getSamplePackQuestions(pack.id));
            }
            break;
          }
          case 'teacher:uploadCsv': {
            if (typeof msg.csvText !== 'string' || !msg.csvText.trim()) {
              result = { ok: false, error: 'CSV 내용이 비어 있어요.' };
              break;
            }
            const packName = typeof msg.packName === 'string' ? msg.packName : '교사 업로드 CSV';
            const csvParsed = parseCsvText(msg.csvText, 'UTF-8');
            if (csvParsed.questions.length < 3) {
              result = {
                ok: false,
                error: csvParsed.issues[0]?.message ?? `유효한 문항이 ${csvParsed.questions.length}개뿐이에요. 최소 3개 이상 필요해요.`,
              };
            } else {
              result = engine.setCsvQuestions(packName, csvParsed.questions);
            }
            break;
          }
          case 'teacher:spawnBots': {
            const rawCount = msg.count === undefined ? 4 : parseFiniteNumber(msg.count);
            if (rawCount === null || rawCount < 1) {
              result = { ok: false, error: '봇 인원은 1명 이상이어야 해요.' };
              break;
            }
            const count = Math.max(1, Math.min(24, Math.trunc(rawCount)));
            const added = spawnBots(engine, count);
            result = { ok: true, notice: `가상 학생 봇 ${added}명이 입장했어요.` };
            break;
          }
          case 'teacher:setTutorialSync': {
            const active = typeof msg.active === 'boolean' ? msg.active : undefined;
            const stepIdx = msg.stepIdx === undefined ? undefined : parseFiniteNumber(msg.stepIdx) ?? undefined;
            const beatIdx = msg.beatIdx === undefined ? undefined : parseFiniteNumber(msg.beatIdx) ?? undefined;
            result = engine.setTutorialSync({ active, stepIdx, beatIdx });
            break;
          }
          case 'teacher:returnToLobby':
            engine.returnToLobby();
            result = { ok: true, notice: '로비로 돌아왔어요.' };
            break;
          case 'teacher:kickParticipant':
            if (typeof msg.playerId !== 'string') {
              result = { ok: false, error: '학생 ID가 필요해요.' };
            } else {
              result = engine.kickParticipant(msg.playerId);
            }
            break;
          case 'teacher:unkickParticipant':
            if (typeof msg.playerId !== 'string') {
              result = { ok: false, error: '학생 ID가 필요해요.' };
            } else {
              result = engine.unkickParticipant(msg.playerId);
            }
            break;
          case 'teacher:resetPin':
            if (typeof msg.playerId !== 'string') {
              result = { ok: false, error: '학생 ID가 필요해요.' };
            } else {
              result = engine.resetParticipantPin(msg.playerId);
            }
            break;
          default:
            break;
        }
      } else if (action.startsWith('student:')) {
        result = { ok: false, error: '아직 경기가 시작되지 않았어요.' };
      }
    } catch (err) {
      console.error(`[RoomManager] handleMessage error (${action}):`, err);
      result = { ok: false, error: '요청 처리 중 오류가 발생했어요.' };
    }

    this.sendJson(session.ws, {
      type: 'action_result',
      action,
      ...result,
    });

    const relayStateAfter = engine.relay
      ? `${engine.phase}:${engine.relay.stage}:${engine.relay.last}`
      : engine.phase;

    if (result.ok || relayStateAfter !== relayStateBefore) {
      this.broadcastRoomState(room);
    }
  }
}
