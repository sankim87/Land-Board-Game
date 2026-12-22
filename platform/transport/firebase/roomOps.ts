// ============================================================================
// Firebase 모드 — 방 개설·데모 방·조회·입장·전광판 구독·학생 구독·행동 전송.
// Database 객체를 인자로 받아 브라우저와 에뮬레이터 통합 테스트에서 함께 사용한다.
// ============================================================================
import {
  type Database,
  type Unsubscribe,
  get,
  onDisconnect,
  onValue,
  ref,
  runTransaction,
  serverTimestamp,
  set,
  update,
  goOffline,
  goOnline,
} from 'firebase/database';
import type { DemoOptions } from '../../../games/junction/engine/bots.js';
import type {
  PublicBoardView,
  StudentPrivateView,
} from '../../../games/junction/shared/types.js';
import { PRESENCE_ACK_MS, PRESENCE_BEAT_MS, PRESENCE_REDIAL_MS } from './paths.js';
import { awaySeats, type AwaySeat } from '../awaySeats.js';
import { packWire, unpackWire } from '../wireCodec.js';
import type { HostSnapshot } from './hostSession.js';
import {
  MAX_ACTION_SLOTS,
  ROOM_INDEX,
  ROOM_TTL_MS,
  roomPath,
  type JoinResponse,
  type RoomMeta,
  type StudentPrivateWirePayload,
  type StudentToastPayload,
} from './paths.js';

const OWN_ROOMS_STORAGE_KEY = 'lbg_own_fb_rooms_v1';
const slotCursorByRoomUid = new Map<string, number>();

function randId(): string {
  const arr = new Uint8Array(6);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function recordOwnCreatedRoom(code: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(OWN_ROOMS_STORAGE_KEY);
    const list: Array<{ code: string; createdAt: number }> = raw ? JSON.parse(raw) : [];
    const next = [...list.filter((r) => r.code !== code), { code, createdAt: Date.now() }].slice(-30);
    window.localStorage.setItem(OWN_ROOMS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage restriction
  }
}

/**
 * B-5: lbgRoomIndex is write-only so nobody can enumerate other classrooms' room codes.
 * Each host browser cleans up ONLY expired rooms that it created itself (>24h old).
 */
export async function sweepOldRooms(db: Database): Promise<number> {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(OWN_ROOMS_STORAGE_KEY);
    if (!raw) return 0;
    const list: Array<{ code: string; createdAt: number }> = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) return 0;
    const cutoff = Date.now() - ROOM_TTL_MS - 60_000;
    const expired = list.filter((r) => r.createdAt < cutoff);
    const remaining = list.filter((r) => r.createdAt >= cutoff);
    let cleaned = 0;
    for (const item of expired) {
      try {
        await set(ref(db, roomPath(item.code)), null);
        cleaned += 1;
      } catch {
        // ignore if already removed or permission restricted
      }
      try {
        await set(ref(db, `${ROOM_INDEX}/${item.code}`), null);
      } catch {
        // ignore
      }
    }
    window.localStorage.setItem(OWN_ROOMS_STORAGE_KEY, JSON.stringify(remaining));
    return cleaned;
  } catch {
    return 0;
  }
}

export async function fbCreateRoomWith(
  db: Database,
  uid: string,
): Promise<{ roomCode: string; hostToken: string }> {
  void sweepOldRooms(db);
  // 방 엔진은 교사가 방을 만들 때만 동적 로드한다 (학생 초기 번들 경량화).
  const { RoomManager } = await import('../../../server/roomManager.js');
  const buf = new Uint32Array(1);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    globalThis.crypto.getRandomValues(buf);
    const code = String(100000 + (buf[0] % 900000));
    const metaRef = ref(db, `${roomPath(code)}/meta`);
    const temp = new RoomManager(false);
    const { hostToken } = temp.createRoom(code);
    const room = temp.getRoom(code)!;
    const engineSnap = room.engine.exportSnapshot();
    const initialPub = room.engine.projectPublicBoard();
    temp.destroy();

    const meta: Omit<RoomMeta, 'createdAt'> & { createdAt: object } = {
      hostUid: uid,
      createdAt: serverTimestamp(),
      phase: engineSnap.phase,
      round: engineSnap.round,
      participantsCount: engineSnap.participants.size,
      hostClockOffset: 0,
      v: 1,
    };

    let claimed = false;
    try {
      const tx = await runTransaction(
        metaRef,
        (cur) => {
          if (cur) return undefined; // 이미 사용 중인 코드
          return meta;
        },
        { applyLocally: false },
      );
      claimed = tx.committed;
    } catch {
      claimed = false;
    }
    if (!claimed) continue;

    const snap: HostSnapshot = {
      v: 1,
      hostToken,
      engine: engineSnap,
      createdAt: Date.now(),
      bindings: {},
      toastSeq: 0,
      usageBytes: 0,
    };
    await update(ref(db, roomPath(code)), {
      snap: packWire(snap, true),
      pub: packWire(initialPub),
    });
    try {
      await set(ref(db, `${ROOM_INDEX}/${code}`), serverTimestamp());
    } catch {
      // 색인은 정리용이므로 실패해도 무시
    }
    recordOwnCreatedRoom(code);
    return { roomCode: code, hostToken };
  }
  throw new Error(
    '방 코드를 만들지 못했어요. Firebase Realtime Database 보안 규칙이 게시되었는지 확인해 주세요.',
  );
}

/**
 * Firebase 모드 원클릭 3화면 체험 방 개설.
 * 교사 본인의 익명 uid를 체험 학생에게 미리 바인딩해 두어 같은 탭에서 교사/전광판/학생 전환이 즉시 된다.
 */
export async function fbCreateDemoRoomWith(
  db: Database,
  uid: string,
  options: DemoOptions = {},
): Promise<{
  roomCode: string;
  hostToken: string;
  demoStudent: { id: string; name: string; pin: string };
}> {
  void sweepOldRooms(db);
  const [{ RoomManager }, { setUpDemo }] = await Promise.all([
    import('../../../server/roomManager.js'),
    import('../../../games/junction/engine/bots.js'),
  ]);

  const buf = new Uint32Array(1);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    globalThis.crypto.getRandomValues(buf);
    const code = String(100000 + (buf[0] % 900000));
    const metaRef = ref(db, `${roomPath(code)}/meta`);
    const temp = new RoomManager(false);
    const { hostToken } = temp.createRoom(code);
    const room = temp.getRoom(code)!;
    const me = setUpDemo(room.engine, options);
    const engineSnap = room.engine.exportSnapshot();
    const initialPub = room.engine.projectPublicBoard();
    const initialPrivFull = room.engine.projectStudentPrivate(me.id);
    temp.destroy();

    const meta: Omit<RoomMeta, 'createdAt'> & { createdAt: object } = {
      hostUid: uid,
      createdAt: serverTimestamp(),
      phase: engineSnap.phase,
      round: engineSnap.round,
      participantsCount: engineSnap.participants.size,
      hostClockOffset: 0,
      v: 1,
    };

    let claimed = false;
    try {
      const tx = await runTransaction(
        metaRef,
        (cur) => {
          if (cur) return undefined;
          return meta;
        },
        { applyLocally: false },
      );
      claimed = tx.committed;
    } catch {
      claimed = false;
    }
    if (!claimed) continue;

    const snap: HostSnapshot = {
      v: 1,
      hostToken,
      engine: engineSnap,
      createdAt: Date.now(),
      bindings: { [uid]: me.id },
      toastSeq: 0,
      usageBytes: 0,
    };

    const initUpdates: Record<string, unknown> = {
      snap: packWire(snap, true),
      pub: packWire(initialPub),
      [`joinRes/${uid}`]: {
        reqId: 'demo_init',
        ok: true,
        roomCode: code,
        playerId: me.id,
        playerName: me.name,
        pin: me.pin,
      } satisfies JoinResponse,
    };
    if (initialPrivFull) {
      const { publicBoard: _pub, ...privOnly } = initialPrivFull;
      initUpdates[`priv/${uid}`] = packWire(privOnly);
    }

    await update(ref(db, roomPath(code)), initUpdates);
    try {
      await set(ref(db, `${ROOM_INDEX}/${code}`), serverTimestamp());
    } catch {
      // ignore
    }

    return {
      roomCode: code,
      hostToken,
      demoStudent: { id: me.id, name: me.name, pin: me.pin },
    };
  }
  throw new Error('체험 방을 만들지 못했어요. Firebase 보안 규칙을 확인해 주세요.');
}

export interface RoomPeekResult {
  roomCode: string;
  phase: string;
  round: number;
  participantsCount: number;
  game?: 'junction' | 'color-atlas';
  away?: AwaySeat[];
}

export async function fbPeekRoomWith(
  db: Database,
  code: string,
): Promise<RoomPeekResult | 'NOT_FOUND'> {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return 'NOT_FOUND';
  const meta = (await get(ref(db, `${roomPath(clean)}/meta`))).val() as RoomMeta | null;
  if (!meta) return 'NOT_FOUND';
  let away: AwaySeat[] | undefined;
  if ((meta.game ?? 'junction') === 'junction' && meta.phase !== 'LOBBY') {
    const pub = (await get(ref(db, `${roomPath(clean)}/pub`))).val() as unknown;
    away = awaySeats(safeUnpack<PublicBoardView>(pub, null)?.presence);
  }
  return {
    away,
    roomCode: clean,
    phase: meta.phase,
    round: meta.round ?? 0,
    participantsCount: meta.participantsCount ?? 0,
    game: meta.game ?? 'junction',
  };
}

export interface JoinResult {
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  playerName?: string;
  pin?: string;
  error?: string;
}

/** 입장 또는 PIN 재접속 신청을 넣고 교사 브라우저의 응답을 기다린다. */
export async function fbJoinRoomWith(
  db: Database,
  uid: string,
  code: string,
  name: string,
  options: { pin?: string; playerId?: string; allowLateJoin?: boolean; timeoutMs?: number } = {},
): Promise<JoinResult> {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) {
    return { ok: false, error: '6자리 방 코드를 정확히 입력해 주세요.' };
  }
  const meta = (await get(ref(db, `${roomPath(clean)}/meta`))).val() as RoomMeta | null;
  if (!meta) {
    return { ok: false, error: '방을 찾을 수 없어요. 6자리 코드를 다시 확인해 주세요.' };
  }

  const reqId = randId();
  const resRef = ref(db, `${roomPath(clean)}/joinRes/${uid}`);
  const timeoutMs = options.timeoutMs ?? 10_000;

  return new Promise<JoinResult>((resolve) => {
    let done = false;
    let unsub: Unsubscribe | null = null;
    const finish = (r: JoinResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsub?.();
      resolve(r);
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error:
            '교사 제어 화면이 응답하지 않아요. 교사 브라우저가 열려 있는지 확인한 뒤 다시 시도해 주세요.',
        }),
      timeoutMs,
    );

    unsub = onValue(resRef, (s) => {
      const res = s.val() as JoinResponse | null;
      if (!res || res.reqId !== reqId) return;
      finish({
        ok: res.ok,
        error: res.error ?? undefined,
        roomCode: res.roomCode ?? clean,
        playerId: res.playerId ?? undefined,
        playerName: res.playerName ?? undefined,
        pin: res.pin ?? undefined,
      });
    });

    const trimmedName = (name.trim() || '학생').slice(0, 14);
    const trimmedPin = options.pin?.trim();
    const payload: Record<string, unknown> = {
      reqId,
      name: trimmedName,
      at: serverTimestamp(),
    };
    if (trimmedPin && /^\d{4}$/.test(trimmedPin)) {
      payload.pin = trimmedPin;
    }
    if (options.playerId?.trim()) {
      payload.playerId = options.playerId.trim().slice(0, 32);
    }
    if (options.allowLateJoin) {
      payload.allowLateJoin = true;
    }

    set(ref(db, `${roomPath(clean)}/joinReq/${uid}`), payload).catch((err: Error) =>
      finish({ ok: false, error: `입장 신청 실패: ${err.message}` }),
    );
  });
}

/** 교사 기기 시각으로 적힌 timerEndsAt을 현재 클라이언트 기기 시각으로 보정한다. */
function shiftPublicBoardClock(pub: PublicBoardView, deltaMs: number): PublicBoardView {
  if (!deltaMs || typeof pub.timerEndsAt !== 'number') return pub;
  const shiftedEndsAt = pub.timerEndsAt + deltaMs;
  const timerRemainingSec = pub.paused
    ? pub.timerRemainingSec
    : Math.max(0, Math.ceil((shiftedEndsAt - Date.now()) / 1000));
  return {
    ...pub,
    timerEndsAt: shiftedEndsAt,
    timerRemainingSec,
  };
}

function safeUnpack<T>(v: unknown, prev: T | null): T | null {
  if (typeof v !== 'string') return null;
  try {
    return unpackWire<T>(v);
  } catch {
    return prev;
  }
}

export interface DisplayFeedHandlers {
  onState: (pub: PublicBoardView | null) => void;
  onError: (message: string) => void;
  onConnection: (connected: boolean) => void;
}

/** 교실 전광판: 오직 공개 상태(pub)만 구독한다. 비밀 데이터에는 접근하지 않는다. */
export function fbSubscribeDisplayWith(
  db: Database,
  code: string,
  h: DisplayFeedHandlers,
): () => void {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) {
    h.onError('올바른 6자리 방 코드가 아니에요.');
    return () => undefined;
  }
  const base = roomPath(clean);
  let pub: PublicBoardView | null = null;
  let hostOffset = 0;
  let myOffset = 0;
  const unsubs: Unsubscribe[] = [];

  const emit = () => {
    h.onState(pub ? shiftPublicBoardClock(pub, hostOffset - myOffset) : null);
  };

  // 방 존재 여부 확인
  void get(ref(db, `${base}/meta`))
    .then((snap) => {
      if (!snap.exists()) {
        h.onError('존재하지 않는 방 코드예요. 6자리 코드를 확인해 주세요.');
      }
    })
    .catch((err: Error) => h.onError(`전광판 연결 실패: ${err.message}`));

  unsubs.push(
    onValue(ref(db, '.info/connected'), (s) => {
      h.onConnection(s.val() === true);
    }),
  );
  unsubs.push(
    onValue(ref(db, '.info/serverTimeOffset'), (s) => {
      myOffset = Number(s.val() ?? 0);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/meta/hostClockOffset`), (s) => {
      hostOffset = Number(s.val() ?? 0);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/pub`), (s) => {
      const v = s.val();
      pub = safeUnpack<PublicBoardView>(v, pub);
      emit();
    }),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

export interface PlayerFeedHandlers {
  canRedial?: () => boolean;
  onState: (view: StudentPrivateView | null) => void;
  onToast: (ok: boolean, message: string) => void;
  onConnection: (connected: boolean) => void;
  onError?: (message: string) => void;
}

/** 학생 기기: 접속 표시(pres)를 켜고 공개 상태(pub) + 본인 비밀 상태(priv/{uid})를 결합해 구독한다. */
export function fbSubscribePlayerWith(
  db: Database,
  uid: string,
  code: string,
  h: PlayerFeedHandlers,
): () => void {
  const clean = code.trim();
  const base = roomPath(clean);
  const presRef = ref(db, `${base}/pres/${uid}`);
  let pub: PublicBoardView | null = null;
  let priv: StudentPrivateWirePayload | null = null;
  let hostOffset = 0;
  let myOffset = 0;
  let toastPrimed = false;
  let lastToastId: number | null = null;
  let online = false;
  /** 답을 기다리는 접속 신호를 보낸 시각. 0이면 기다리지 않는다. */
  let waiting = 0;
  let silent = false;
  let acknowledged = false;
  /** 마지막으로 새로 이은 시각 */
  let dialed = Date.now();
  let closed = false;
  const unsubs: Unsubscribe[] = [];

  const emit = () => {
    if (!pub || !priv) {
      h.onState(null);
      return;
    }
    const shiftedPub = shiftPublicBoardClock(pub, hostOffset - myOffset);
    h.onState({
      ...priv,
      publicBoard: shiftedPub,
    });
  };

  // 이전 연결의 늦은 응답이 새 연결 상태를 덮어쓰지 않게 한다.
  let generation = 0;
  let registered = false;
  const beat = async () => {
    if (!online || waiting || closed) return;
    const current = generation;
    waiting = Date.now();
    try {
      if (!registered) {
        await onDisconnect(presRef).remove();
        if (closed || current !== generation) return;
        registered = true;
      }
      await set(presRef, { at: serverTimestamp() });
      if (closed || current !== generation) return;
      waiting = 0;
      if (!acknowledged || silent) h.onConnection(true);
      acknowledged = true;
      silent = false;
    } catch {
      if (closed || current !== generation) return;
      waiting = 0;
      silent = true;
      h.onConnection(false);
    }
  };
  unsubs.push(
    onValue(ref(db, '.info/connected'), (s) => {
      generation++;
      online = s.val() === true;
      dialed = Date.now();
      waiting = 0;
      registered = false;
      acknowledged = false;
      silent = false;
      if (online) void beat();
      else h.onConnection(false);
    }),
  );
  const beatTimer = setInterval(beat, PRESENCE_BEAT_MS);
  const redial = () => {
    if (globalThis.navigator?.onLine === false || h.canRedial?.() === false) return;
    dialed = Date.now();
    goOffline(db);
    goOnline(db);
  };
  // 신호에 5초 동안 답이 없으면 학생에게 알린다. 10초가 되면 새로 잇고, 이어질 때까지 12초마다 다시 잇는다.
  let lastCheck = Date.now();
  const checkTimer = setInterval(() => {
    const now = Date.now();
    // 화면이 꺼졌다 켜진 시간은 세지 않는다.
    if (waiting && now - lastCheck > 3_000) waiting = now;
    lastCheck = now;
    if (online && waiting && !silent && now - waiting > PRESENCE_ACK_MS) {
      silent = true;
      h.onConnection(false);
    }
    const stuck = online ? waiting && now - waiting > PRESENCE_ACK_MS * 2 : true;
    if (stuck && now - dialed > PRESENCE_REDIAL_MS) redial();
  }, 1_000);
  unsubs.push(() => {
    closed = true;
    clearInterval(beatTimer);
    clearInterval(checkTimer);
  });
  unsubs.push(
    onValue(ref(db, '.info/serverTimeOffset'), (s) => {
      myOffset = Number(s.val() ?? 0);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/meta/hostClockOffset`), (s) => {
      hostOffset = Number(s.val() ?? 0);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/pub`), (s) => {
      pub = safeUnpack<PublicBoardView>(s.val(), pub);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/priv/${uid}`), (s) => {
      priv = safeUnpack<StudentPrivateWirePayload>(s.val(), priv);
      emit();
    }),
  );
  unsubs.push(
    onValue(ref(db, `${base}/toast/${uid}`), (s) => {
      const t = s.val() as StudentToastPayload | null;
      if (!toastPrimed) {
        toastPrimed = true;
        lastToastId = t?.id ?? null;
        return;
      }
      if (t && t.id !== lastToastId) {
        lastToastId = t.id;
        const msg = t.ok ? t.notice : t.error;
        if (msg) h.onToast(t.ok, msg);
      }
    }),
  );

  return () => {
    for (const u of unsubs) u();
    set(presRef, null).catch(() => undefined);
    onDisconnect(presRef)
      .cancel()
      .catch(() => undefined);
  };
}

export async function fbSendPlayerActionWith(
  db: Database,
  uid: string,
  code: string,
  action: string,
  extra: Record<string, unknown>,
): Promise<void> {
  const cleanCode = code.trim();
  const actionId =
    typeof extra.actionId === 'string'
      ? extra.actionId
      : `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const key = `${cleanCode}:${uid}`;
  const startSlot = (slotCursorByRoomUid.get(key) ?? 0) % MAX_ACTION_SLOTS;
  const payload = {
    p: JSON.stringify({ ...extra, action, actionId }),
    at: serverTimestamp(),
  };

  let lastErr: unknown = null;
  for (let offset = 0; offset < MAX_ACTION_SLOTS; offset += 1) {
    const slot = (startSlot + offset) % MAX_ACTION_SLOTS;
    try {
      await set(ref(db, `${roomPath(cleanCode)}/act/${uid}/${slot}`), payload);
      slotCursorByRoomUid.set(key, (slot + 1) % MAX_ACTION_SLOTS);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('행동 전송 대기열이 가득 찼어요. 잠시 후 다시 시도해 주세요.');
}
