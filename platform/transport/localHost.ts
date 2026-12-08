// ============================================================================
// LOCAL 모드 (서버·Firebase 미설정 정적 배포 fallback)
// 브라우저 메모리에서 RoomManager를 돌리고, 같은 브라우저의 다른 탭(전광판/학생 폰)과는
// BroadcastChannel로 실시간 동기화한다.
// ============================================================================
import { runBotActionsForPhase, spawnBots } from '../../games/junction/engine/bots.js';
import type {
  PairingMode,
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../games/junction/shared/types.js';
import { RoomManager, type ClientSession, type RoomSocket } from '../../server/roomManager.js';

export type LocalAnyView = PublicBoardView | StudentPrivateView | TeacherControlView;

interface LocalWirePacket {
  type: 'state' | 'timer_tick' | 'action_result' | 'error';
  view?: LocalAnyView;
  timerRemainingSec?: number;
  timerEndsAt?: number | null;
  paused?: boolean;
  action?: string;
  ok?: boolean;
  notice?: string;
  error?: string;
  message?: string;
}

class LocalVirtualSocket implements RoomSocket {
  readyState = 1;
  constructor(private readonly onMsg: (pkt: LocalWirePacket) => void) {}
  send(data: string): void {
    if (this.readyState !== 1) return;
    try {
      this.onMsg(JSON.parse(data) as LocalWirePacket);
    } catch {
      // ignore
    }
  }
}

let sharedManager: RoomManager | null = null;
const roomChannels = new Map<string, BroadcastChannel>();

function getManager(): RoomManager {
  if (!sharedManager) {
    sharedManager = new RoomManager(true);
  }
  return sharedManager;
}

function ensureHostChannel(roomCode: string): void {
  if (typeof BroadcastChannel === 'undefined' || roomChannels.has(roomCode)) return;
  const ch = new BroadcastChannel(`lbg_local_${roomCode}`);
  const rm = getManager();

  ch.onmessage = (ev) => {
    const msg = ev.data as Record<string, unknown> | null;
    if (!msg) return;
    const room = rm.getRoom(roomCode);
    if (!room) return;

    if (msg.kind === 'LOCAL_JOIN_REQ') {
      const reqId = String(msg.reqId ?? '');
      const name = String(msg.name ?? '');
      const pin = typeof msg.pin === 'string' && msg.pin ? msg.pin : undefined;
      const playerId = typeof msg.playerId === 'string' && msg.playerId ? msg.playerId : undefined;
      const allowLateJoin = Boolean(msg.allowLateJoin);
      const res =
        playerId && pin
          ? room.engine.reconnectParticipant(playerId, pin)
          : room.engine.joinParticipant(name, { pin, allowLateJoin });
      if (res.ok && res.participant) {
        rm.broadcastRoomState(room);
        ch.postMessage({
          kind: 'LOCAL_JOIN_RES',
          reqId,
          ok: true,
          roomCode,
          playerId: res.participant.id,
          playerName: res.participant.name,
          pin: res.participant.pin,
        });
      } else {
        ch.postMessage({
          kind: 'LOCAL_JOIN_RES',
          reqId,
          ok: false,
          error: res.error ?? '입장에 실패했어요.',
        });
      }
      return;
    }

    if (msg.kind === 'LOCAL_PING') {
      const role = msg.role as 'display' | 'student';
      const playerId = typeof msg.playerId === 'string' ? msg.playerId : undefined;
      if (role === 'display') {
        ch.postMessage({ kind: 'LOCAL_PUB_SYNC', view: room.engine.projectPublicBoard() });
      } else if (role === 'student' && playerId) {
        const view = room.engine.projectStudentPrivate(playerId);
        if (view) ch.postMessage({ kind: 'LOCAL_PRIV_SYNC', playerId, view });
      }
      return;
    }

    if (msg.kind === 'LOCAL_ACTION') {
      const role = msg.role as 'teacher' | 'student' | 'display';
      const playerId = typeof msg.playerId === 'string' ? msg.playerId : undefined;
      const replyWs = new LocalVirtualSocket((pkt) => {
        if (pkt.type === 'action_result' || pkt.type === 'error') {
          ch.postMessage({ kind: 'LOCAL_TOAST', role, playerId, pkt });
        }
      });
      const sess: ClientSession = { ws: replyWs, roomCode, role, playerId };
      rm.handleMessage(sess, JSON.stringify(msg.payload ?? {}));
    }
  };

  // 호스트 브로드캐스트를 같은 브라우저의 다른 탭에도 전달
  const mirrorSock = new LocalVirtualSocket((pkt) => {
    if (pkt.type === 'timer_tick') {
      ch.postMessage({
        kind: 'LOCAL_TIMER_SYNC',
        timerRemainingSec: pkt.timerRemainingSec,
        timerEndsAt: pkt.timerEndsAt,
        paused: pkt.paused,
      });
      return;
    }
    if (pkt.type !== 'state' || !pkt.view) return;
    const room = rm.getRoom(roomCode);
    if (!room) return;
    ch.postMessage({ kind: 'LOCAL_PUB_SYNC', view: room.engine.projectPublicBoard() });
    for (const p of room.engine.participants.values()) {
      if (p.isBot) continue;
      const pv = room.engine.projectStudentPrivate(p.id);
      if (pv) ch.postMessage({ kind: 'LOCAL_PRIV_SYNC', playerId: p.id, view: pv });
    }
  });
  rm.attachClient({ ws: mirrorSock, roomCode, role: 'display' });
  roomChannels.set(roomCode, ch);
}

export function localCreateRoom(): { roomCode: string; hostToken: string } {
  const rm = getManager();
  const created = rm.createRoom();
  ensureHostChannel(created.roomCode);
  return created;
}

export function localCreateDemoRoom(options: {
  studentName?: string;
  botCount?: number;
  pairingMode?: PairingMode;
  autoStart?: boolean;
  startNegotiate?: boolean;
}): {
  roomCode: string;
  hostToken: string;
  demoStudent: { id: string; name: string; pin: string };
} {
  const rm = getManager();
  const { roomCode, hostToken } = rm.createRoom();
  const room = rm.getRoom(roomCode)!;
  room.engine.setPairingMode(options.pairingMode === 'pair' ? 'pair' : 'auto');
  const me = room.engine.joinParticipant(options.studentName?.trim() || '지우(나)').participant!;
  spawnBots(room.engine, Math.max(3, Math.min(23, Number(options.botCount ?? 5))));
  if (options.autoStart !== false) {
    room.engine.startGame({ practice: false, totalRounds: 5 });
    if (options.startNegotiate) {
      runBotActionsForPhase(room.engine);
      room.engine.advancePhase();
      runBotActionsForPhase(room.engine);
    }
  }
  ensureHostChannel(roomCode);
  return {
    roomCode,
    hostToken,
    demoStudent: { id: me.id, name: me.name, pin: me.pin },
  };
}

export async function localJoinRoom(
  code: string,
  name: string,
  options: { pin?: string; playerId?: string; allowLateJoin?: boolean } = {},
): Promise<{
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  playerName?: string;
  pin?: string;
  error?: string;
}> {
  const clean = code.trim();
  const rm = getManager();
  const room = rm.getRoom(clean);
  if (room) {
    const res =
      options.playerId && options.pin
        ? room.engine.reconnectParticipant(options.playerId, options.pin)
        : room.engine.joinParticipant(name, {
            pin: options.pin,
            allowLateJoin: options.allowLateJoin,
          });
    if (!res.ok || !res.participant) {
      return { ok: false, error: res.error ?? '입장에 실패했어요.' };
    }
    rm.broadcastRoomState(room);
    return {
      ok: true,
      roomCode: clean,
      playerId: res.participant.id,
      playerName: res.participant.name,
      pin: res.participant.pin,
    };
  }

  // 다른 탭에 열린 로컬 호스트에게 BroadcastChannel로 요청
  if (typeof BroadcastChannel === 'undefined') {
    return { ok: false, error: '방을 찾을 수 없어요. 로컬 체험 모드에서는 같은 브라우저에서만 입장할 수 있어요.' };
  }

  const ch = new BroadcastChannel(`lbg_local_${clean}`);
  const reqId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      ch.close();
      resolve({
        ok: false,
        error: '방을 찾을 수 없어요. 다른 기기에서 함께 하려면 Firebase 실시간 연결 설정이 필요해요.',
      });
    }, 2000);
    ch.onmessage = (ev) => {
      const d = ev.data as Record<string, unknown> | null;
      if (!d || d.kind !== 'LOCAL_JOIN_RES' || d.reqId !== reqId) return;
      window.clearTimeout(timer);
      ch.close();
      resolve({
        ok: Boolean(d.ok),
        roomCode: typeof d.roomCode === 'string' ? d.roomCode : clean,
        playerId: typeof d.playerId === 'string' ? d.playerId : undefined,
        playerName: typeof d.playerName === 'string' ? d.playerName : undefined,
        pin: typeof d.pin === 'string' ? d.pin : undefined,
        error: typeof d.error === 'string' ? d.error : undefined,
      });
    };
    ch.postMessage({
      kind: 'LOCAL_JOIN_REQ',
      reqId,
      name,
      pin: options.pin,
      playerId: options.playerId,
      allowLateJoin: options.allowLateJoin,
    });
  });
}

export function localSubscribe(
  params: {
    roomCode: string;
    role: 'display' | 'teacher' | 'student';
    hostToken?: string;
    playerId?: string;
    pin?: string;
  },
  handlers: {
    onPacket: (pkt: LocalWirePacket) => void;
    onConnection: (connected: boolean) => void;
  },
): { send: (action: string, payload: Record<string, unknown>) => void; close: () => void } {
  const rm = getManager();
  const room = rm.getRoom(params.roomCode);

  if (room) {
    const ws = new LocalVirtualSocket(handlers.onPacket);
    const session: ClientSession = {
      ws,
      roomCode: params.roomCode,
      role: params.role,
      playerId: params.role === 'student' ? params.playerId : undefined,
    };
    rm.attachClient(session);
    handlers.onConnection(true);
    return {
      send: (action, payload) => {
        rm.handleMessage(session, JSON.stringify({ ...payload, action }));
      },
      close: () => {
        ws.readyState = 3;
        rm.detachClient(session);
      },
    };
  }

  // 다른 탭(전광판/학생)에서 BroadcastChannel로 연결
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(`lbg_local_${params.roomCode}`);
    ch.onmessage = (ev) => {
      const d = ev.data as Record<string, unknown> | null;
      if (!d) return;
      if (d.kind === 'LOCAL_TIMER_SYNC' && typeof d.timerRemainingSec === 'number') {
        handlers.onPacket({
          type: 'timer_tick',
          timerRemainingSec: d.timerRemainingSec,
          timerEndsAt: typeof d.timerEndsAt === 'number' ? d.timerEndsAt : null,
          paused: Boolean(d.paused),
        });
      } else if (params.role === 'display' && d.kind === 'LOCAL_PUB_SYNC' && d.view) {
        handlers.onConnection(true);
        handlers.onPacket({ type: 'state', view: d.view as PublicBoardView });
      } else if (
        params.role === 'student' &&
        d.kind === 'LOCAL_PRIV_SYNC' &&
        d.playerId === params.playerId &&
        d.view
      ) {
        handlers.onConnection(true);
        handlers.onPacket({ type: 'state', view: d.view as StudentPrivateView });
      } else if (d.kind === 'LOCAL_TOAST' && d.role === params.role && d.pkt) {
        if (params.role === 'student' && d.playerId !== params.playerId) return;
        handlers.onPacket(d.pkt as LocalWirePacket);
      }
    };
    ch.postMessage({ kind: 'LOCAL_PING', role: params.role, playerId: params.playerId });
    return {
      send: (action, payload) => {
        ch.postMessage({
          kind: 'LOCAL_ACTION',
          role: params.role,
          playerId: params.playerId,
          payload: { ...payload, action },
        });
      },
      close: () => ch.close(),
    };
  }

  handlers.onPacket({ type: 'error', message: '방을 찾을 수 없어요.' });
  return { send: () => undefined, close: () => undefined };
}
