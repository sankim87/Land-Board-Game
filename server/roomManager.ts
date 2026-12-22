import { relayAction } from '../games/junction/engine/relay.js';
import { isLiveStage } from '../games/junction/shared/relay.js';
import { runBotActionsForPhase, spawnBots } from '../games/junction/engine/bots.js';
import {
  JunctionEngine,
  type JunctionEngineSnapshot,
} from '../games/junction/engine/junctionEngine.js';
import type { BuildChoice, OfferType, PairingMode } from '../games/junction/shared/types.js';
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
  createdAt: number;
  lastActivityAt: number;
  botActedPhaseKey: string | null;
}

export interface SerializedRoomRecord {
  engine: JunctionEngineSnapshot;
  createdAt: number;
  lastActivityAt: number;
  botActedPhaseKey: string | null;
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

function parseBuildChoice(v: unknown): BuildChoice | null {
  if (!isPlainObject(v)) return null;
  if (v.kind === 'none') return { kind: 'none' };
  if (v.kind === 'maintenance') return { kind: 'maintenance' };
  if (v.kind === 'build' && typeof v.edgeId === 'string' && v.edgeId.trim().length > 0) {
    return {
      kind: 'build',
      edgeId: v.edgeId,
      usePriorityBoost: Boolean(v.usePriorityBoost),
    };
  }
  return null;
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
      botActedPhaseKey: null,
    });
    this.markDirty();
    return { roomCode: code, hostToken };
  }

  public adoptRoom(
    engine: JunctionEngine,
    botActedPhaseKey: string | null = null,
    createdAt = Date.now(),
  ): RoomRecord {
    const record: RoomRecord = {
      engine,
      clients: new Set(),
      createdAt,
      lastActivityAt: Date.now(),
      botActedPhaseKey,
    };
    this.rooms.set(engine.roomCode, record);
    return record;
  }

  public exportAllRooms(): SerializedRoomRecord[] {
    return Array.from(this.rooms.values()).map((r) => ({
      engine: r.engine.exportSnapshot(),
      createdAt: r.createdAt,
      lastActivityAt: r.lastActivityAt,
      botActedPhaseKey: r.botActedPhaseKey,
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
        const room = this.adoptRoom(engine, rec.botActedPhaseKey ?? null, rec.createdAt ?? now);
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

  public attachClient(session: ClientSession): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    room.clients.add(session);
    room.lastActivityAt = Date.now();
    if (session.role === 'student' && session.playerId) {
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
   * Public Display NEVER receives private offers/wallets/prices!
   * Student NEVER receives another student's private offers/receipts!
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

  private triggerBotsIfNeeded(room: RoomRecord): boolean {
    if (room.engine.relay) return false;
    const phaseKey = `${room.engine.isPractice ? 'P' : 'M'}_${room.engine.round}_${room.engine.phase}`;
    if (room.botActedPhaseKey === phaseKey) return false;
    if (
      room.engine.phase === 'QUIZ' ||
      room.engine.phase === 'NEGOTIATE' ||
      room.engine.phase === 'FINALIZE'
    ) {
      // Let bots act after 3 seconds of phase start so classroom feels alive & human players can act too
      const elapsed = room.engine.phaseDurationSec - room.engine.timerRemainingSec;
      if (elapsed >= 3) {
        room.botActedPhaseKey = phaseKey;
        runBotActionsForPhase(room.engine);
        return true;
      }
    }
    return false;
  }

  /**
   * Immediately catches up timers when a teacher browser tab returns from background throttling.
   */
  public tickNow(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.engine.phase !== 'LOBBY' && room.engine.phase !== 'DEBRIEF') {
        const res = room.engine.syncClockNow(now);
        if (res.phaseChanged) {
          room.botActedPhaseKey = null;
        }
        const botsActed = this.triggerBotsIfNeeded(room);
        if (res.phaseChanged || botsActed || (isLiveStage(room.engine.relay?.stage) && res.changed)) {
          this.broadcastRoomState(room);
        } else if (res.changed) {
          this.broadcastTimerTick(room);
        }
      }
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

      if (room.engine.phase !== 'LOBBY' && room.engine.phase !== 'DEBRIEF') {
        const botsActed = this.triggerBotsIfNeeded(room);
        const prevSec = room.engine.timerRemainingSec;
        const tick = room.engine.tickSecond();
        if (tick.phaseChanged) {
          room.botActedPhaseKey = null;
        }

        // Full broadcast only when structural state changes (phase change, bots acted,
        // hotspot turns on at 30s in NEGOTIATE, or an offline partner crosses 15s grace).
        const hotspotTurnedOn =
          room.engine.phase === 'NEGOTIATE' && prevSec > 30 && room.engine.timerRemainingSec <= 30;
        let takeoverCrossed = false;
        for (const p of room.engine.participants.values()) {
          if (!p.connected && !p.isBot && typeof p.disconnectedAt === 'number') {
            const elapsed = now - p.disconnectedAt;
            if (elapsed >= 15_000 && elapsed < 16_500) {
              takeoverCrossed = true;
              break;
            }
          }
        }

        if (
          tick.phaseChanged ||
          botsActed ||
          hotspotTurnedOn ||
          takeoverCrossed ||
          (isLiveStage(room.engine.relay?.stage) && !room.engine.paused)
        ) {
          this.broadcastRoomState(room);
        } else {
          this.broadcastTimerTick(room);
        }
      }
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
    const actionId = typeof msg.actionId === 'string' ? msg.actionId : undefined;
    const engine = room.engine;
    const relayStateBefore = engine.relay
      ? `${engine.phase}:${engine.relay.stage}:${engine.relay.last}`
      : engine.phase;

    let result: { ok: boolean; error?: string; notice?: string } = {
      ok: false,
      error: '알 수 없는 명령이에요.',
    };

    try {
      if (engine.relay || action === 'teacher:startRelay') {
        result = relayAction(engine, session.role, session.playerId, action, msg);
        if (result.ok && (action === 'teacher:startRelay' || action === 'teacher:returnToLobby')) {
          room.botActedPhaseKey = null;
        }
      } else if (action.startsWith('teacher:')) {
        if (session.role !== 'teacher') {
          this.sendJson(session.ws, { type: 'error', message: '교사 권한이 필요해요.' });
          return;
        }
        switch (action) {
          case 'teacher:setPairingMode':
            if (typeof msg.mode !== 'string') {
              result = { ok: false, error: '올바른 편성 모드를 선택해 주세요.' };
            } else {
              result = engine.setPairingMode(msg.mode as PairingMode);
            }
            break;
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
          case 'teacher:startGame': {
            let totalRounds: number | undefined;
            if (msg.totalRounds !== undefined) {
              const parsedRounds = parseFiniteNumber(msg.totalRounds);
              if (parsedRounds === null) {
                result = { ok: false, error: '라운드 수는 유효한 숫자여야 해요.' };
                break;
              }
              totalRounds = parsedRounds;
            }
            room.botActedPhaseKey = null;
            result = engine.startGame({
              practice: Boolean(msg.practice),
              totalRounds,
              force: Boolean(msg.force),
            });
            break;
          }
          case 'teacher:updateSettings': {
            const patch: Record<string, unknown> = {};
            if (typeof msg.mapVariation === 'string') patch.mapVariation = msg.mapVariation;
            if (typeof msg.mysteryBoxes === 'string') patch.mysteryBoxes = msg.mysteryBoxes;
            if (typeof msg.secretMissions === 'boolean') patch.secretMissions = msg.secretMissions;
            for (const key of ['rounds', 'quizSec', 'negotiateSec', 'finalizeSec', 'resolveSec']) {
              if (msg[key] === undefined) continue;
              const n = parseFiniteNumber(msg[key]);
              if (n === null) {
                patch.__invalid = true;
                break;
              }
              patch[key] = Math.trunc(n);
            }
            result = patch.__invalid
              ? { ok: false, error: '설정 값은 유효한 숫자여야 해요.' }
              : engine.updateSettings(patch as Parameters<typeof engine.updateSettings>[0]);
            break;
          }
          case 'teacher:setTotalRounds': {
            const n = parseFiniteNumber(msg.totalRounds);
            result =
              n === null
                ? { ok: false, error: '라운드 수는 유효한 숫자여야 해요.' }
                : engine.setTotalRounds(Math.trunc(n));
            break;
          }
          case 'teacher:setRelayLobby':
            if (engine.phase === 'LOBBY' && typeof msg.live === 'boolean') {
              engine.relayLobby = msg.live;
              if (typeof msg.turns === 'boolean') engine.relayTurns = msg.turns;
              const wasBriefing = engine.tutorialSync.active;
              const syncRes = engine.setTutorialSync({ active: false, stepIdx: 0, beatIdx: 0 });
              result = wasBriefing ? syncRes : { ok: true };
            }
            break;
          case 'teacher:setTutorialSync': {
            const active = typeof msg.active === 'boolean' ? msg.active : undefined;
            const stepIdx = msg.stepIdx === undefined ? undefined : parseFiniteNumber(msg.stepIdx) ?? undefined;
            const beatIdx = msg.beatIdx === undefined ? undefined : parseFiniteNumber(msg.beatIdx) ?? undefined;
            result = engine.setTutorialSync({ active, stepIdx, beatIdx, relay: engine.phase === 'LOBBY' && engine.relayLobby });
            break;
          }
          case 'teacher:returnToLobby':
            room.botActedPhaseKey = null;
            engine.returnToLobby();
            result = { ok: true, notice: '로비로 돌아왔어요.' };
            break;
          case 'teacher:advancePhase':
            // Ensure bots complete their choices before teacher forces phase end
            if (
              engine.phase === 'QUIZ' ||
              engine.phase === 'NEGOTIATE' ||
              engine.phase === 'FINALIZE'
            ) {
              runBotActionsForPhase(engine);
            }
            room.botActedPhaseKey = null;
            result = engine.advancePhase();
            break;
          case 'teacher:adjustTimer': {
            const deltaSec = msg.deltaSec === undefined ? 30 : parseFiniteNumber(msg.deltaSec);
            if (deltaSec === null) {
              result = { ok: false, error: '올바른 시간 조정 값이 아니에요.' };
            } else {
              result = engine.adjustTimer(deltaSec);
            }
            break;
          }
          case 'teacher:togglePause':
            result = engine.togglePause();
            break;
          case 'teacher:adjustTrain': {
            const creditDelta = msg.creditDelta === undefined ? 0 : parseFiniteNumber(msg.creditDelta);
            const scoreDelta = msg.scoreDelta === undefined ? 0 : parseFiniteNumber(msg.scoreDelta);
            if (typeof msg.trainId !== 'string' || creditDelta === null || scoreDelta === null) {
              result = { ok: false, error: '열차 조정 값이 올바르지 않아요.' };
            } else {
              result = engine.applyTeacherAdjustment(
                msg.trainId,
                creditDelta,
                scoreDelta,
                typeof msg.reason === 'string' ? msg.reason : '',
              );
            }
            break;
          }
          case 'teacher:toggleTakeover':
            if (typeof msg.trainId !== 'string') {
              result = { ok: false, error: '열차 ID가 필요해요.' };
            } else {
              result = engine.togglePartnerTakeover(msg.trainId);
            }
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
          case 'teacher:runBotsNow':
            runBotActionsForPhase(engine);
            result = { ok: true, notice: '봇 참가자들이 현재 단계 선택을 마쳤어요.' };
            break;
          default:
            break;
        }
      } else if (action.startsWith('student:')) {
        // -------------------- STUDENT COMMANDS --------------------
        if (session.role !== 'student' || !session.playerId) {
          this.sendJson(session.ws, { type: 'error', message: '학생 세션이 필요해요.' });
          return;
        }
        const pid = session.playerId;
        switch (action) {
          case 'student:submitQuiz':
            if (typeof msg.questionId !== 'string' || typeof msg.answer !== 'string') {
              result = { ok: false, error: '문항과 답안이 올바르지 않아요.' };
            } else {
              result = engine.submitQuizAnswer(pid, msg.questionId, msg.answer, actionId);
            }
            break;
          case 'student:chooseQuizReward':
            if (typeof msg.choice !== 'string') {
              result = { ok: false, error: '올바른 보상 선택이 아니에요.' };
            } else {
              result = engine.chooseQuizReward(
                pid,
                msg.choice as 'preview' | 'credit' | 'both' | 'two_credits',
              );
            }
            break;
          case 'student:upsertPublicPosting': {
            const price = parseFiniteNumber(msg.price);
            if (
              typeof msg.edgeId !== 'string' ||
              (msg.intent !== 'buy' && msg.intent !== 'sell') ||
              price === null
            ) {
              result = { ok: false, error: '공개 요청 입력값이 올바르지 않아요.' };
            } else {
              result = engine.upsertPublicPosting(pid, msg.edgeId, msg.intent, price, actionId);
            }
            break;
          }
          case 'student:removePublicPosting':
            result = engine.removePublicPosting(pid);
            break;
          case 'student:agreePublicPosting':
            if (typeof msg.postingId !== 'string') {
              result = { ok: false, error: '공개 요청 ID가 필요해요.' };
            } else {
              result = engine.agreeToPublicPosting(pid, msg.postingId, actionId);
            }
            break;
          case 'student:createOffer': {
            const offerType = typeof msg.type === 'string' ? (msg.type as OfferType) : null;
            const price =
              offerType === 'mutual_swap'
                ? 0
                : parseFiniteNumber(msg.price);
            if (
              typeof msg.targetTrainId !== 'string' ||
              !offerType ||
              price === null
            ) {
              result = { ok: false, error: '제안 형식이 올바르지 않아요.' };
            } else {
              result = engine.createPrivateOffer(
                pid,
                {
                  targetTrainId: msg.targetTrainId,
                  type: offerType,
                  roleAsSeller: Boolean(msg.roleAsSeller),
                  price,
                  edgeHintId: typeof msg.edgeHintId === 'string' ? msg.edgeHintId : undefined,
                },
                actionId,
              );
            }
            break;
          }
          case 'student:respondOffer': {
            if (typeof msg.offerId !== 'string' || typeof msg.decision !== 'string') {
              result = { ok: false, error: '거래 응답 형식이 올바르지 않아요.' };
              break;
            }
            let counterPrice: number | undefined;
            if (msg.counterPrice !== undefined) {
              const parsedPrice = parseFiniteNumber(msg.counterPrice);
              if (parsedPrice === null) {
                result = { ok: false, error: '역제안 가격은 유효한 숫자여야 해요.' };
                break;
              }
              counterPrice = parsedPrice;
            }
            result = engine.respondToOffer(
              pid,
              msg.offerId,
              msg.decision as 'accept' | 'reject' | 'withdraw' | 'counter',
              counterPrice,
              actionId,
            );
            break;
          }
          case 'student:setBuildChoice': {
            const choice = parseBuildChoice(msg.choice);
            if (!choice) {
              result = { ok: false, error: '선로 건설/정비 선택 형식이 올바르지 않아요.' };
            } else {
              result = engine.setBuildChoice(pid, choice, actionId);
            }
            break;
          }
          case 'student:setRoute':
            if (
              !Array.isArray(msg.routeEdgeIds) ||
              !msg.routeEdgeIds.every((id) => typeof id === 'string')
            ) {
              result = { ok: false, error: '운행 경로 형식이 올바르지 않아요.' };
            } else {
              result = engine.setRouteDraft(
                pid,
                msg.routeEdgeIds as string[],
                Boolean(msg.lock),
                actionId,
              );
            }
            break;
          case 'student:setFinalPass':
            result = engine.setFinalPassChoice(
              pid,
              {
                offerId: typeof msg.offerId === 'string' ? msg.offerId : null,
                freePassTrainId:
                  typeof msg.freePassTrainId === 'string' ? msg.freePassTrainId : null,
                lock: typeof msg.lock === 'boolean' ? msg.lock : undefined,
              },
              actionId,
            );
            break;
          case 'student:submitBonusQuiz':
            if (typeof msg.answer !== 'string') {
              result = { ok: false, error: '답안이 올바르지 않아요.' };
            } else {
              result = engine.submitBonusQuiz(pid, msg.answer, actionId);
            }
            break;
          case 'student:secretTap':
            result = engine.secretTap(pid);
            break;
          case 'student:partnerNote':
            result = engine.sendPartnerNote(pid, typeof msg.note === 'string' ? msg.note : '');
            break;
          default:
            break;
        }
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
