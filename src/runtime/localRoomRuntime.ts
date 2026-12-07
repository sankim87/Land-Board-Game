import QRCode from 'qrcode';
import { runBotActionsForPhase, spawnBots } from '../../games/junction/engine/bots.js';
import { JunctionEngine } from '../../games/junction/engine/junctionEngine.js';
import type {
  BuildChoice,
  OfferType,
  PairingMode,
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../games/junction/shared/types.js';
import { parseCsvText } from '../../platform/csv/parser.js';
import { SAMPLE_CSV_PACKS, getSamplePackQuestions } from '../../platform/csv/samples.js';

export type LocalAnyView = PublicBoardView | StudentPrivateView | TeacherControlView;

interface LocalRoomRecord {
  engine: JunctionEngine;
  botActedPhaseKey: string | null;
  listeners: Set<() => void>;
}

interface BroadcastPacket {
  kind: 'request_snapshot' | 'snapshot' | 'dispatch_action' | 'action_reply' | 'room_updated';
  reqId?: string;
  roomCode: string;
  role?: 'display' | 'teacher' | 'student';
  hostToken?: string;
  playerId?: string;
  pin?: string;
  action?: string;
  actionId?: string;
  payload?: Record<string, unknown>;
  ok?: boolean;
  notice?: string;
  error?: string;
  view?: LocalAnyView;
}

const CHANNEL_NAME = 'lbg_junction_local_runtime_v1';

export function isStaticModeEnabled(): boolean {
  const envFlag = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_STATIC_MODE;
  if (envFlag === 'true' || envFlag === '1') return true;
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
    return true;
  }
  return false;
}

export function getAppBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}`;
}

function randomRoomCode(existing: Set<string>): string {
  for (let i = 0; i < 100; i += 1) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function randomToken(): string {
  const arr = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i += 1) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Pure-browser authoritative JunctionEngine runtime for static hosting (GitHub Pages)
 * and instant offline/sandbox demos. Supports full Teacher / Display / Student roles,
 * real bots, 1s timer ticks, CSV packs, QR generation, and same-browser multi-tab sync
 * via BroadcastChannel.
 */
class LocalRoomRuntime {
  private rooms = new Map<string, LocalRoomRecord>();
  private tickHandle: number | null = null;
  private channel: BroadcastChannel | null = null;
  private pendingReplies = new Map<
    string,
    (pkt: BroadcastPacket) => void
  >();
  private remoteListeners = new Map<string, Set<() => void>>();

  constructor() {
    if (typeof window !== 'undefined') {
      if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent<BroadcastPacket>) => {
          this.handleBroadcast(ev.data);
        };
      }
      this.tickHandle = window.setInterval(() => this.tickAllRooms(), 1000);
    }
  }

  public destroy(): void {
    if (this.tickHandle !== null) {
      window.clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    this.channel?.close();
    this.channel = null;
  }

  public hasLocalRoom(roomCode: string): boolean {
    return this.rooms.has(roomCode.trim());
  }

  public createRoom(): { roomCode: string; hostToken: string } {
    const code = randomRoomCode(new Set(this.rooms.keys()));
    const hostToken = randomToken();
    const engine = new JunctionEngine(code, hostToken);
    this.rooms.set(code, {
      engine,
      botActedPhaseKey: null,
      listeners: new Set(),
    });
    return { roomCode: code, hostToken };
  }

  public createDemoRoom(opts?: {
    studentName?: string;
    botCount?: number;
    pairingMode?: 'auto' | 'pair';
    autoStart?: boolean;
    startNegotiate?: boolean;
  }): {
    roomCode: string;
    hostToken: string;
    demoStudent: { id: string; name: string; pin: string };
  } {
    const { roomCode, hostToken } = this.createRoom();
    const room = this.rooms.get(roomCode)!;
    const studentName = opts?.studentName?.trim() || '지우(나)';
    const botCount = Math.max(3, Math.min(23, Number(opts?.botCount ?? 5)));
    const pairMode = opts?.pairingMode === 'pair' ? 'pair' : 'auto';

    room.engine.setPairingMode(pairMode);
    const joined = room.engine.joinParticipant(studentName, { pin: '1234' });
    const me = joined.participant!;
    spawnBots(room.engine, botCount);
    if (opts?.autoStart !== false) {
      room.engine.startGame({ practice: false, totalRounds: 5 });
      if (opts?.startNegotiate) {
        room.engine.advancePhase();
        runBotActionsForPhase(room.engine);
        room.botActedPhaseKey = `${room.engine.round}:${room.engine.phase}`;
      }
    }
    this.notifyRoom(roomCode);
    return {
      roomCode,
      hostToken,
      demoStudent: { id: me.id, name: me.name, pin: me.pin },
    };
  }

  public joinParticipant(
    roomCode: string,
    name: string,
    pin?: string,
  ): {
    ok: boolean;
    error?: string;
    roomCode?: string;
    playerId?: string;
    playerName?: string;
    pin?: string;
  } {
    const room = this.rooms.get(roomCode.trim());
    if (!room) {
      return {
        ok: false,
        error: '현재 브라우저에 해당 방이 없어요. 정적 웹 체험 모드에서는 [3화면 즉시 체험] 또는 [교사 방 개설하기]를 이용해 주세요.',
      };
    }
    if (pin && pin.trim().length === 4) {
      for (const p of room.engine.participants.values()) {
        if (p.pin === pin.trim() && (!name.trim() || p.name === name.trim())) {
          const rec = room.engine.reconnectParticipant(p.id, pin.trim());
          if (rec.ok && rec.participant) {
            this.notifyRoom(roomCode);
            return {
              ok: true,
              roomCode: room.engine.roomCode,
              playerId: rec.participant.id,
              playerName: rec.participant.name,
              pin: rec.participant.pin,
            };
          }
        }
      }
    }
    if (room.engine.phase !== 'LOBBY') {
      return {
        ok: false,
        error: '이미 진행 중인 방이에요. 재입장하려면 4자리 PIN을 입력해 주세요.',
      };
    }
    if (room.engine.participants.size >= 30) {
      return { ok: false, error: '최대 정원(30명)이 가득 찼어요.' };
    }
    const joined = room.engine.joinParticipant(name);
    if (!joined.ok || !joined.participant) {
      return { ok: false, error: joined.error ?? '입장에 실패했어요.' };
    }
    this.notifyRoom(roomCode);
    return {
      ok: true,
      roomCode: room.engine.roomCode,
      playerId: joined.participant.id,
      playerName: joined.participant.name,
      pin: joined.participant.pin,
    };
  }

  public reconnect(roomCode: string, playerId: string, pin: string): boolean {
    const room = this.rooms.get(roomCode.trim());
    if (!room) return false;
    const res = room.engine.reconnectParticipant(playerId, pin);
    if (res.ok && res.participant) {
      this.notifyRoom(roomCode);
      return true;
    }
    return false;
  }

  public async generateQrDataUrl(roomCode: string): Promise<{ joinUrl: string; dataUrl: string }> {
    const joinUrl = `${getAppBaseUrl()}?view=student&room=${encodeURIComponent(roomCode)}`;
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      margin: 1,
      width: 240,
      color: { dark: '#18222D', light: '#FFFFFF' },
    });
    return { joinUrl, dataUrl };
  }

  public getSnapshot(params: {
    roomCode: string;
    role: 'display' | 'teacher' | 'student';
    hostToken?: string;
    playerId?: string;
    pin?: string;
  }): { ok: boolean; view?: LocalAnyView; error?: string } {
    const room = this.rooms.get(params.roomCode.trim());
    if (!room) {
      return { ok: false, error: '방을 찾을 수 없어요.' };
    }
    if (params.role === 'display') {
      return { ok: true, view: room.engine.projectPublicBoard() };
    }
    if (params.role === 'teacher') {
      if (params.hostToken !== room.engine.hostToken) {
        return { ok: false, error: '교사 인증 토큰이 올바르지 않아요.' };
      }
      return { ok: true, view: room.engine.projectTeacherControl() };
    }
    if (!params.playerId) {
      return { ok: false, error: '학생 정보가 누락되었어요.' };
    }
    const p = room.engine.participants.get(params.playerId);
    if (!p || (params.pin && p.pin !== params.pin)) {
      return { ok: false, error: '학생 PIN 인증에 실패했어요.' };
    }
    const view = room.engine.projectStudentPrivate(params.playerId);
    if (!view) return { ok: false, error: '학생 화면을 불러올 수 없어요.' };
    return { ok: true, view };
  }

  public async getSnapshotOrRemote(params: {
    roomCode: string;
    role: 'display' | 'teacher' | 'student';
    hostToken?: string;
    playerId?: string;
    pin?: string;
  }): Promise<{ ok: boolean; view?: LocalAnyView; error?: string }> {
    if (this.rooms.has(params.roomCode.trim())) {
      return this.getSnapshot(params);
    }
    if (!this.channel) {
      return { ok: false, error: '방을 찾을 수 없어요. 같은 브라우저의 호스트 탭이 열려 있는지 확인해 주세요.' };
    }
    const reply = await this.sendChannelRequest({
      kind: 'request_snapshot',
      roomCode: params.roomCode.trim(),
      role: params.role,
      hostToken: params.hostToken,
      playerId: params.playerId,
      pin: params.pin,
    });
    if (!reply) {
      return { ok: false, error: '방을 찾을 수 없어요. 정적 데모 모드에서는 같은 브라우저 내 탭 간에만 동기화돼요.' };
    }
    return { ok: Boolean(reply.ok), view: reply.view, error: reply.error };
  }

  public dispatchAction(params: {
    roomCode: string;
    role: 'display' | 'teacher' | 'student';
    hostToken?: string;
    playerId?: string;
    pin?: string;
    action: string;
    actionId?: string;
    payload?: Record<string, unknown>;
  }): { ok: boolean; notice?: string; error?: string; view?: LocalAnyView } {
    const room = this.rooms.get(params.roomCode.trim());
    if (!room) {
      return { ok: false, error: '방을 찾을 수 없어요.' };
    }
    const engine = room.engine;
    const action = params.action;
    const actionId = params.actionId;
    const msg = params.payload ?? {};

    let result: { ok: boolean; error?: string; notice?: string } = {
      ok: false,
      error: '알 수 없는 명령이에요.',
    };

    if (action.startsWith('teacher:')) {
      if (params.role !== 'teacher' || params.hostToken !== engine.hostToken) {
        return { ok: false, error: '교사 권한이 필요해요.' };
      }
      switch (action) {
        case 'teacher:setPairingMode':
          result = engine.setPairingMode(msg.mode as PairingMode);
          break;
        case 'teacher:selectSamplePack': {
          const packId = String(msg.packId ?? '');
          const pack = SAMPLE_CSV_PACKS.find((p) => p.id === packId);
          result = pack
            ? engine.setCsvQuestions(pack.name, getSamplePackQuestions(pack.id))
            : { ok: false, error: '샘플 팩을 찾을 수 없어요.' };
          break;
        }
        case 'teacher:uploadCsv': {
          const csvText = String(msg.csvText ?? '');
          const packName = String(msg.packName ?? '교사 업로드 CSV');
          const parsed = parseCsvText(csvText, 'UTF-8');
          result =
            parsed.questions.length < 3
              ? { ok: false, error: `유효한 문항이 ${parsed.questions.length}개뿐이에요. 최소 3개 이상 필요해요.` }
              : engine.setCsvQuestions(packName, parsed.questions);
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
          if (engine.phase === 'QUIZ' || engine.phase === 'NEGOTIATE' || engine.phase === 'FINALIZE') {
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
    } else if (action.startsWith('student:')) {
      if (params.role !== 'student' || !params.playerId) {
        return { ok: false, error: '학생 세션이 필요해요.' };
      }
      const pid = params.playerId;
      switch (action) {
        case 'student:submitQuiz':
          result = engine.submitQuizAnswer(pid, String(msg.questionId ?? ''), String(msg.answer ?? ''), actionId);
          break;
        case 'student:chooseQuizReward':
          result = engine.chooseQuizReward(pid, msg.choice as 'preview' | 'credit' | 'both' | 'two_credits');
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
              freePassTrainId: typeof msg.freePassTrainId === 'string' ? msg.freePassTrainId : null,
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

    if (result.ok) {
      this.notifyRoom(params.roomCode.trim());
    }
    const snap = this.getSnapshot(params);
    return {
      ...result,
      view: snap.view,
    };
  }

  public async dispatchActionOrRemote(params: {
    roomCode: string;
    role: 'display' | 'teacher' | 'student';
    hostToken?: string;
    playerId?: string;
    pin?: string;
    action: string;
    actionId?: string;
    payload?: Record<string, unknown>;
  }): Promise<{ ok: boolean; notice?: string; error?: string; view?: LocalAnyView }> {
    if (this.rooms.has(params.roomCode.trim())) {
      return this.dispatchAction(params);
    }
    if (!this.channel) {
      return { ok: false, error: '호스트 방에 연결할 수 없어요.' };
    }
    const reply = await this.sendChannelRequest({
      kind: 'dispatch_action',
      roomCode: params.roomCode.trim(),
      role: params.role,
      hostToken: params.hostToken,
      playerId: params.playerId,
      pin: params.pin,
      action: params.action,
      actionId: params.actionId,
      payload: params.payload,
    });
    if (!reply) return { ok: false, error: '호스트 탭 응답이 없어요.' };
    return { ok: Boolean(reply.ok), notice: reply.notice, error: reply.error, view: reply.view };
  }

  public subscribe(roomCode: string, cb: () => void): () => void {
    const code = roomCode.trim();
    const room = this.rooms.get(code);
    if (room) {
      room.listeners.add(cb);
      return () => {
        room.listeners.delete(cb);
      };
    }
    const set = this.remoteListeners.get(code) ?? new Set();
    set.add(cb);
    this.remoteListeners.set(code, set);
    return () => {
      set.delete(cb);
      if (set.size === 0) this.remoteListeners.delete(code);
    };
  }

  private notifyRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (room) {
      for (const cb of room.listeners) cb();
    }
    this.channel?.postMessage({ kind: 'room_updated', roomCode } satisfies BroadcastPacket);
  }

  private triggerBotsIfNeeded(room: LocalRoomRecord): void {
    const phaseKey = `${room.engine.isPractice ? 'P' : 'M'}_${room.engine.round}_${room.engine.phase}`;
    if (room.botActedPhaseKey === phaseKey) return;
    if (room.engine.phase === 'QUIZ' || room.engine.phase === 'NEGOTIATE' || room.engine.phase === 'FINALIZE') {
      const elapsed = room.engine.phaseDurationSec - room.engine.timerRemainingSec;
      if (elapsed >= 3) {
        room.botActedPhaseKey = phaseKey;
        runBotActionsForPhase(room.engine);
      }
    }
  }

  private tickAllRooms(): void {
    for (const [code, room] of this.rooms.entries()) {
      if (room.engine.phase !== 'LOBBY' && room.engine.phase !== 'DEBRIEF') {
        this.triggerBotsIfNeeded(room);
        const tick = room.engine.tickSecond();
        if (tick.phaseChanged) {
          room.botActedPhaseKey = null;
        }
        this.notifyRoom(code);
      }
    }
  }

  private sendChannelRequest(pkt: BroadcastPacket): Promise<BroadcastPacket | null> {
    if (!this.channel) return Promise.resolve(null);
    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.pendingReplies.delete(reqId);
        resolve(null);
      }, 900);
      this.pendingReplies.set(reqId, (reply) => {
        window.clearTimeout(timer);
        this.pendingReplies.delete(reqId);
        resolve(reply);
      });
      this.channel!.postMessage({ ...pkt, reqId });
    });
  }

  private handleBroadcast(pkt: BroadcastPacket): void {
    if (!pkt || !pkt.roomCode) return;

    if ((pkt.kind === 'snapshot' || pkt.kind === 'action_reply') && pkt.reqId) {
      const resolver = this.pendingReplies.get(pkt.reqId);
      if (resolver) resolver(pkt);
      return;
    }

    if (pkt.kind === 'room_updated') {
      const listeners = this.remoteListeners.get(pkt.roomCode);
      if (listeners) {
        for (const cb of listeners) cb();
      }
      return;
    }

    // Only the tab owning this local room replies to snapshot/action requests
    if (!this.rooms.has(pkt.roomCode)) return;

    if (pkt.kind === 'request_snapshot' && pkt.role) {
      const snap = this.getSnapshot({
        roomCode: pkt.roomCode,
        role: pkt.role,
        hostToken: pkt.hostToken,
        playerId: pkt.playerId,
        pin: pkt.pin,
      });
      this.channel?.postMessage({
        kind: 'snapshot',
        reqId: pkt.reqId,
        roomCode: pkt.roomCode,
        ok: snap.ok,
        view: snap.view,
        error: snap.error,
      } satisfies BroadcastPacket);
      return;
    }

    if (pkt.kind === 'dispatch_action' && pkt.role && pkt.action) {
      const res = this.dispatchAction({
        roomCode: pkt.roomCode,
        role: pkt.role,
        hostToken: pkt.hostToken,
        playerId: pkt.playerId,
        pin: pkt.pin,
        action: pkt.action,
        actionId: pkt.actionId,
        payload: pkt.payload,
      });
      this.channel?.postMessage({
        kind: 'action_reply',
        reqId: pkt.reqId,
        roomCode: pkt.roomCode,
        ok: res.ok,
        notice: res.notice,
        error: res.error,
        view: res.view,
      } satisfies BroadcastPacket);
    }
  }
}

export const localRoomRuntime = new LocalRoomRuntime();
