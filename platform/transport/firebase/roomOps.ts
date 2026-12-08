// ============================================================================
// Firebase 모드 — 방 개설·데모 방·조회·입장·전광판 구독·학생 구독·행동 전송.
// Database 객체를 인자로 받아 브라우저와 에뮬레이터 통합 테스트에서 함께 사용한다.
// ============================================================================
import {
  type Database,
  type Unsubscribe,
  endAt,
  get,
  limitToFirst,
  onDisconnect,
  onValue,
  orderByValue,
  push,
  query,
  ref,
  runTransaction,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import type {
  PairingMode,
  PublicBoardView,
  StudentPrivateView,
} from '../../../games/junction/shared/types.js';
import { packWire, unpackWire } from '../wireCodec.js';
import type { HostSnapshot } from './hostSession.js';
import {
  ROOM_INDEX,
  ROOM_TTL_MS,
  roomPath,
  type JoinResponse,
  type RoomMeta,
  type StudentPrivateWirePayload,
  type StudentToastPayload,
} from './paths.js';

function randId(): string {
  const arr = new Uint8Array(6);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 하루가 지난 방을 최대 20개 정리한다. 실패해도 방 개설은 계속 진행한다. */
export async function sweepOldRooms(db: Database): Promise<number> {
  try {
    const cutoff = Date.now() - ROOM_TTL_MS - 60_000;
    const snap = await get(
      query(ref(db, ROOM_INDEX), orderByValue(), endAt(cutoff), limitToFirst(20)),
    );
    const codes: string[] = [];
    snap.forEach((c) => {
      if (c.key) codes.push(c.key);
    });
    for (const code of codes) {
      try {
        await set(ref(db, roomPath(code)), null);
      } catch {
        // 규칙상 아직 24시간이 지나지 않은 방은 건너뛴다.
      }
      try {
        await set(ref(db, `${ROOM_INDEX}/${code}`), null);
      } catch {
        // ignore
      }
    }
    return codes.length;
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
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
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
      pairingMode: engineSnap.pairingMode,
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
      botActedPhaseKey: null,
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
    return { roomCode: code, hostToken };
  }
  throw new Error(
    '방 코드를 만들지 못했어요. Firebase Realtime Database 보안 규칙이 게시되었는지 확인해 주세요.',
  );
}

export interface DemoRoomOptions {
  studentName?: string;
  botCount?: number;
  pairingMode?: PairingMode;
  autoStart?: boolean;
  startNegotiate?: boolean;
}

/**
 * Firebase 모드 원클릭 3화면 체험 방 개설.
 * 교사 본인의 익명 uid를 체험 학생에게 미리 바인딩해 두어 같은 탭에서 교사/전광판/학생 전환이 즉시 된다.
 */
export async function fbCreateDemoRoomWith(
  db: Database,
  uid: string,
  options: DemoRoomOptions = {},
): Promise<{
  roomCode: string;
  hostToken: string;
  demoStudent: { id: string; name: string; pin: string };
}> {
  void sweepOldRooms(db);
  const [{ RoomManager }, { runBotActionsForPhase, spawnBots }] = await Promise.all([
    import('../../../server/roomManager.js'),
    import('../../../games/junction/engine/bots.js'),
  ]);

  const studentName = options.studentName?.trim() || '지우(나)';
  const botCount = Math.max(3, Math.min(23, Number(options.botCount ?? 5)));
  const pairingMode: PairingMode = options.pairingMode === 'pair' ? 'pair' : 'auto';

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    const metaRef = ref(db, `${roomPath(code)}/meta`);
    const temp = new RoomManager(false);
    const { hostToken } = temp.createRoom(code);
    const room = temp.getRoom(code)!;
    room.engine.setPairingMode(pairingMode);
    const joined = room.engine.joinParticipant(studentName, { pin: '1234' });
    const me = joined.participant!;
    spawnBots(room.engine, botCount);
    if (options.autoStart !== false) {
      room.engine.startGame({ practice: false, totalRounds: 5 });
      if (options.startNegotiate) {
        runBotActionsForPhase(room.engine);
        room.engine.advancePhase();
        runBotActionsForPhase(room.engine);
      }
    }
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
      pairingMode: engineSnap.pairingMode,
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
      botActedPhaseKey: null,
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
  pairingMode: string;
}

export async function fbPeekRoomWith(
  db: Database,
  code: string,
): Promise<RoomPeekResult | 'NOT_FOUND'> {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return 'NOT_FOUND';
  const meta = (await get(ref(db, `${roomPath(clean)}/meta`))).val() as RoomMeta | null;
  if (!meta) return 'NOT_FOUND';
  return {
    roomCode: clean,
    phase: meta.phase,
    round: meta.round ?? 0,
    participantsCount: meta.participantsCount ?? 0,
    pairingMode: meta.pairingMode ?? 'auto',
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
  options: { pin?: string; playerId?: string; timeoutMs?: number } = {},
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

  unsubs.push(
    onValue(ref(db, '.info/connected'), (s) => {
      const ok = s.val() === true;
      h.onConnection(ok);
      if (ok) {
        onDisconnect(presRef)
          .remove()
          .then(() => set(presRef, { at: serverTimestamp() }))
          .catch(() => undefined);
      }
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
  const actionId =
    typeof extra.actionId === 'string'
      ? extra.actionId
      : `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await push(ref(db, `${roomPath(code.trim())}/act/${uid}`), {
    p: JSON.stringify({ ...extra, action, actionId }),
    at: serverTimestamp(),
  });
}
