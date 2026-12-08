import { runBotActionsForPhase, spawnBots } from '../games/junction/engine/bots.js';
import { JunctionEngine } from '../games/junction/engine/junctionEngine.js';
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

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateRoomCode(existing: Set<string>): string {
  for (let i = 0; i < 100; i += 1) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private tickInterval: ReturnType<typeof setInterval> | null = null;

  constructor(enableTimer = true) {
    if (enableTimer) {
      this.tickInterval = setInterval(() => this.tickAllRooms(), 1000);
    }
  }

  public destroy(): void {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.tickInterval = null;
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
    for (const client of room.clients) {
      this.sendStateToClient(room, client);
    }
  }

  private triggerBotsIfNeeded(room: RoomRecord): void {
    const phaseKey = `${room.engine.isPractice ? 'P' : 'M'}_${room.engine.round}_${room.engine.phase}`;
    if (room.botActedPhaseKey === phaseKey) return;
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
        this.broadcastRoomState(room);
      }
    }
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
        this.triggerBotsIfNeeded(room);
        if (res.changed) {
          this.broadcastRoomState(room);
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
        continue;
      }

      if (room.engine.phase !== 'LOBBY' && room.engine.phase !== 'DEBRIEF') {
        this.triggerBotsIfNeeded(room);
        const tick = room.engine.tickSecond();
        if (tick.phaseChanged) {
          room.botActedPhaseKey = null;
        }
        this.broadcastRoomState(room);
      }
    }
  }

  /**
   * Handles incoming WebSocket command messages with strict authorization checks.
   */
  public handleMessage(session: ClientSession, raw: string): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      this.sendJson(session.ws, { type: 'error', message: '잘못된 메시지 형식이에요.' });
      return;
    }

    const action = String(msg.action ?? '');
    const actionId = typeof msg.actionId === 'string' ? msg.actionId : undefined;
    const engine = room.engine;

    let result: { ok: boolean; error?: string; notice?: string } = {
      ok: false,
      error: '알 수 없는 명령이에요.',
    };

    // -------------------- TEACHER COMMANDS --------------------
    if (action.startsWith('teacher:')) {
      if (session.role !== 'teacher') {
        this.sendJson(session.ws, { type: 'error', message: '교사 권한이 필요해요.' });
        return;
      }
      switch (action) {
        case 'teacher:setPairingMode':
          result = engine.setPairingMode(msg.mode as PairingMode);
          break;
        case 'teacher:selectSamplePack': {
          const packId = String(msg.packId ?? '');
          const pack = SAMPLE_CSV_PACKS.find((p) => p.id === packId);
          if (!pack) {
            result = { ok: false, error: '샘플 팩을 찾을 수 없어요.' };
          } else {
            result = engine.setCsvQuestions(pack.name, getSamplePackQuestions(pack.id));
          }
          break;
        }
        case 'teacher:uploadCsv': {
          const csvText = String(msg.csvText ?? '');
          const packName = String(msg.packName ?? '교사 업로드 CSV');
          const parsed = parseCsvText(csvText, 'UTF-8');
          if (parsed.questions.length < 3) {
            result = {
              ok: false,
              error: `유효한 문항이 ${parsed.questions.length}개뿐이에요. 최소 3개 이상 필요해요.`,
            };
          } else {
            result = engine.setCsvQuestions(packName, parsed.questions);
          }
          break;
        }
        case 'teacher:spawnBots': {
          const count = Math.max(1, Math.min(24, Number(msg.count ?? 4)));
          const added = spawnBots(engine, count);
          result = { ok: true, notice: `가상 학생 봇 ${added}명이 입장했어요.` };
          break;
        }
        case 'teacher:startGame':
          room.botActedPhaseKey = null;
          result = engine.startGame({
            practice: Boolean(msg.practice),
            totalRounds: typeof msg.totalRounds === 'number' ? msg.totalRounds : undefined,
          });
          break;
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
        case 'teacher:adjustTimer':
          result = engine.adjustTimer(Number(msg.deltaSec ?? 30));
          break;
        case 'teacher:togglePause':
          result = engine.togglePause();
          break;
        case 'teacher:adjustTrain':
          result = engine.applyTeacherAdjustment(
            String(msg.trainId ?? ''),
            Number(msg.creditDelta ?? 0),
            Number(msg.scoreDelta ?? 0),
            String(msg.reason ?? ''),
          );
          break;
        case 'teacher:toggleTakeover':
          result = engine.togglePartnerTakeover(String(msg.trainId ?? ''));
          break;
        case 'teacher:kickParticipant':
          result = engine.kickParticipant(String(msg.playerId ?? ''));
          break;
        case 'teacher:runBotsNow':
          runBotActionsForPhase(engine);
          result = { ok: true, notice: '봇 참가자들이 현재 단계 선택을 마쳤어요.' };
          break;
        default:
          break;
      }
    }

    // -------------------- STUDENT COMMANDS --------------------
    if (action.startsWith('student:')) {
      if (session.role !== 'student' || !session.playerId) {
        this.sendJson(session.ws, { type: 'error', message: '학생 세션이 필요해요.' });
        return;
      }
      const pid = session.playerId;
      switch (action) {
        case 'student:submitQuiz':
          result = engine.submitQuizAnswer(
            pid,
            String(msg.questionId ?? ''),
            String(msg.answer ?? ''),
            actionId,
          );
          break;
        case 'student:chooseQuizReward':
          result = engine.chooseQuizReward(
            pid,
            msg.choice as 'preview' | 'credit' | 'both' | 'two_credits',
          );
          break;
        case 'student:upsertPublicPosting':
          result = engine.upsertPublicPosting(
            pid,
            String(msg.edgeId ?? ''),
            msg.intent === 'sell' ? 'sell' : 'buy',
            Number(msg.price ?? 1),
            actionId,
          );
          break;
        case 'student:removePublicPosting':
          result = engine.removePublicPosting(pid);
          break;
        case 'student:agreePublicPosting':
          result = engine.agreeToPublicPosting(pid, String(msg.postingId ?? ''), actionId);
          break;
        case 'student:createOffer':
          result = engine.createPrivateOffer(
            pid,
            {
              targetTrainId: String(msg.targetTrainId ?? ''),
              type: (msg.type as OfferType) ?? 'paid_pass',
              roleAsSeller: Boolean(msg.roleAsSeller),
              price: Number(msg.price ?? 0),
              edgeHintId: typeof msg.edgeHintId === 'string' ? msg.edgeHintId : undefined,
            },
            actionId,
          );
          break;
        case 'student:respondOffer':
          result = engine.respondToOffer(
            pid,
            String(msg.offerId ?? ''),
            msg.decision as 'accept' | 'reject' | 'withdraw' | 'counter',
            typeof msg.counterPrice === 'number' ? msg.counterPrice : undefined,
            actionId,
          );
          break;
        case 'student:setBuildChoice':
          result = engine.setBuildChoice(pid, msg.choice as BuildChoice, actionId);
          break;
        case 'student:setRoute':
          result = engine.setRouteDraft(
            pid,
            Array.isArray(msg.routeEdgeIds) ? (msg.routeEdgeIds as string[]) : [],
            Boolean(msg.lock),
            actionId,
          );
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
        case 'student:partnerNote':
          result = engine.sendPartnerNote(pid, String(msg.note ?? ''));
          break;
        default:
          break;
      }
    }

    this.sendJson(session.ws, {
      type: 'action_result',
      action,
      ...result,
    });

    if (result.ok) {
      this.broadcastRoomState(room);
    }
  }
}
