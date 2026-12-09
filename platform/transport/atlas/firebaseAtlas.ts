// ============================================================================
// FIREBASE 모드: 분기점과 같은 lbgRooms/{code} 경로·보안 규칙을 쓴다.
//   교사 → pub(공개), priv/{uid}(학생 비밀), joinRes/{uid}, toast/{uid}, snap(복구용)
//   학생 → joinReq/{uid}, act/{uid}/{slot}, pres/{uid}
// 학생 쪽 입장·행동 전송·구독은 roomOps의 공용 함수를 그대로 재사용한다.
// ============================================================================
import {
  get,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onValue,
  ref,
  runTransaction,
  serverTimestamp,
  set,
  update,
  type Database,
  type DataSnapshot,
  type Unsubscribe,
} from 'firebase/database';
import type { AtlasPrivateView, AtlasPublicView } from '../../../games/color-atlas/engine/atlasGame.js';
import { fbAtlasContext } from '../firebase/index.js';
import { ROOM_INDEX, roomPath } from '../firebase/paths.js';
import {
  fbJoinRoomWith,
  fbSendPlayerActionWith,
  fbSubscribeDisplayWith,
  fbSubscribePlayerWith,
} from '../firebase/roomOps.js';
import { packWire, unpackWire } from '../wireCodec.js';
import type {
  AtlasDisplayClient,
  AtlasHostTransport,
  AtlasStudentClient,
  HostHandlers,
  StudentHandlers,
} from './atlasTransport.js';
import { makeActionId } from './atlasTransport.js';

async function claimRoom(db: Database, uid: string, wanted?: string): Promise<string> {
  const buf = new Uint32Array(1);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let code = wanted;
    if (!code || attempt > 0) {
      globalThis.crypto.getRandomValues(buf);
      code = String(100000 + (buf[0] % 900000));
    }
    const metaRef = ref(db, `${roomPath(code)}/meta`);
    const tx = await runTransaction(
      metaRef,
      (cur) => {
        if (cur) return cur.hostUid === uid ? cur : undefined; // 내 방이면 이어서 쓴다 (새로고침 복구)
        return {
          hostUid: uid,
          createdAt: serverTimestamp(),
          phase: 'LOBBY',
          round: 0,
          participantsCount: 0,
          pairingMode: 'auto',
          hostClockOffset: 0,
          game: 'color-atlas',
          v: 1,
        };
      },
      { applyLocally: false },
    ).catch(() => null);
    if (tx?.committed) {
      try {
        await set(ref(db, `${ROOM_INDEX}/${code}`), serverTimestamp());
      } catch {
        // 색인은 정리용
      }
      return code;
    }
  }
  throw new Error('방 코드를 만들지 못했어요. Firebase 보안 규칙이 게시되었는지 확인해 주세요.');
}

export async function loadFirebaseAtlasSnapshot(code: string): Promise<string | null> {
  const { db, uid } = await fbAtlasContext();
  const meta = (await get(ref(db, `${roomPath(code)}/meta`))).val() as { hostUid?: string } | null;
  if (!meta || meta.hostUid !== uid) return null;
  const snap = (await get(ref(db, `${roomPath(code)}/snap`))).val();
  if (typeof snap !== 'string') return null;
  try {
    return unpackWire<string>(snap);
  } catch {
    return null;
  }
}

export async function createFirebaseAtlasHost(h: HostHandlers, opts: { roomCode?: string }): Promise<AtlasHostTransport> {
  const { db, uid } = await fbAtlasContext();
  const code = await claimRoom(db, uid, opts.roomCode);
  const base = roomPath(code);
  const unsubs: Unsubscribe[] = [];
  const seenActionIds = new Set<string>();
  let toastSeq = Date.now();
  let lastPub = '';
  const lastPriv = new Map<string, string>();
  let lastSnap = '';
  let lastMetaKey = '';
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let pending: { pub: AtlasPublicView; privs: Map<string, AtlasPrivateView>; snapshot?: string } | null = null;

  unsubs.push(
    onValue(ref(db, '.info/serverTimeOffset'), (s) => {
      void set(ref(db, `${base}/meta/hostClockOffset`), Number(s.val() ?? 0)).catch(() => undefined);
    }),
  );

  const onJoin = (s: DataSnapshot) => {
    const studentUid = s.key;
    const v = s.val() as { reqId?: string; name?: string } | null;
    if (!studentUid || !v?.reqId) return;
    const res = h.onJoin({ uid: studentUid, name: String(v.name ?? '학생') });
    void update(ref(db, base), {
      [`joinRes/${studentUid}`]: {
        reqId: v.reqId,
        ok: res.ok,
        error: res.error ?? null,
        roomCode: code,
        playerId: res.ok ? studentUid : null,
        playerName: res.playerName ?? null,
      },
      [`joinReq/${studentUid}`]: null,
    }).catch(() => undefined);
  };
  const joinRef = ref(db, `${base}/joinReq`);
  unsubs.push(onChildAdded(joinRef, onJoin));
  unsubs.push(onChildChanged(joinRef, onJoin));

  const onActs = (s: DataSnapshot) => {
    const studentUid = s.key;
    if (!studentUid) return;
    const updates: Record<string, unknown> = {};
    s.forEach((slot) => {
      updates[`act/${studentUid}/${slot.key}`] = null;
      const raw = slot.val() as { p?: string } | null;
      if (!raw?.p) return;
      let parsed: { action?: string; a?: unknown; actionId?: string };
      try {
        parsed = JSON.parse(raw.p);
      } catch {
        return;
      }
      if (parsed.action !== 'atlas' || !parsed.actionId || seenActionIds.has(parsed.actionId)) return;
      seenActionIds.add(parsed.actionId);
      const res = h.onAction(studentUid, parsed.a as never);
      const message = res.ok ? res.notice ?? '' : res.error;
      if (message) {
        toastSeq += 1;
        updates[`toast/${studentUid}`] = { id: toastSeq, ok: res.ok, notice: res.ok ? message : null, error: res.ok ? null : message };
      }
    });
    void update(ref(db, base), updates).catch(() => undefined);
  };
  const actRef = ref(db, `${base}/act`);
  unsubs.push(onChildAdded(actRef, onActs));
  unsubs.push(onChildChanged(actRef, onActs));

  const presRef = ref(db, `${base}/pres`);
  unsubs.push(onChildAdded(presRef, (s) => s.key && h.onPresence?.(s.key, true)));
  unsubs.push(onChildRemoved(presRef, (s) => s.key && h.onPresence?.(s.key, false)));

  // 쓰기 묶음: 250ms마다 바뀐 것만 보낸다 (Spark 무료 한도 절약)
  const flush = () => {
    flushTimer = null;
    if (!pending) return;
    const { pub, privs, snapshot } = pending;
    pending = null;
    const updates: Record<string, unknown> = {};
    const pubText = packWire(pub);
    if (pubText !== lastPub) {
      updates.pub = pubText;
      lastPub = pubText;
    }
    for (const [studentUid, priv] of privs) {
      const t = packWire(priv);
      if (lastPriv.get(studentUid) !== t) {
        updates[`priv/${studentUid}`] = t;
        lastPriv.set(studentUid, t);
      }
    }
    if (snapshot && snapshot !== lastSnap) {
      updates.snap = packWire(snapshot);
      lastSnap = snapshot;
    }
    const metaKey = `${pub.phase}|${pub.round}|${pub.playerCount}`;
    if (metaKey !== lastMetaKey) {
      updates['meta/phase'] = pub.phase;
      updates['meta/round'] = pub.round;
      updates['meta/participantsCount'] = pub.playerCount;
      lastMetaKey = metaKey;
    }
    if (Object.keys(updates).length) void update(ref(db, base), updates).catch(() => undefined);
  };

  return {
    mode: 'FIREBASE',
    roomCode: code,
    publish(pub, privs, snapshot) {
      pending = { pub, privs, snapshot };
      if (!flushTimer) flushTimer = setTimeout(flush, 250);
    },
    close() {
      if (flushTimer) clearTimeout(flushTimer);
      flush();
      for (const u of unsubs) u();
    },
  };
}

export async function joinFirebaseAtlas(
  roomCode: string,
  name: string,
  h: StudentHandlers,
): Promise<{ ok: true; client: AtlasStudentClient; playerName: string } | { ok: false; error: string }> {
  const { db, uid } = await fbAtlasContext();
  const res = await fbJoinRoomWith(db, uid, roomCode, name);
  if (!res.ok) return { ok: false, error: res.error ?? '입장하지 못했어요.' };
  const off = fbSubscribePlayerWith(db, uid, roomCode, {
    onState: (view) => {
      if (!view) return;
      const { publicBoard, ...priv } = view as unknown as { publicBoard: AtlasPublicView } & AtlasPrivateView;
      h.onPublic(publicBoard);
      h.onPrivate(priv as AtlasPrivateView);
    },
    onToast: h.onToast,
    onConnection: (c) => h.onConnection?.(c),
  });
  return {
    ok: true,
    playerName: res.playerName ?? name,
    client: {
      mode: 'FIREBASE',
      roomCode,
      uid,
      async send(action) {
        await fbSendPlayerActionWith(db, uid, roomCode, 'atlas', { a: action, actionId: makeActionId() });
      },
      close: off,
    },
  };
}

export async function watchFirebaseAtlas(roomCode: string, onPublic: (pub: AtlasPublicView | null) => void): Promise<AtlasDisplayClient> {
  const { db } = await fbAtlasContext();
  const off = fbSubscribeDisplayWith(db, roomCode, {
    onState: (pub) => onPublic(pub as unknown as AtlasPublicView | null),
    onError: () => onPublic(null),
    onConnection: () => undefined,
  });
  return { close: off };
}
