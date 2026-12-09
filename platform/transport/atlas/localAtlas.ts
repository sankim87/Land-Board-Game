// ============================================================================
// LOCAL 모드: 같은 브라우저 탭끼리 BroadcastChannel로 연결한다 (서버 없이 체험).
// 실제 교실의 여러 기기 연결은 FIREBASE 모드에서만 된다.
// ============================================================================
import type { AtlasAction, AtlasPrivateView, AtlasPublicView } from '../../../games/color-atlas/engine/atlasGame.js';
import type {
  AtlasDisplayClient,
  AtlasHostTransport,
  AtlasStudentClient,
  HostHandlers,
  StudentHandlers,
} from './atlasTransport.js';
import { makeActionId } from './atlasTransport.js';

type Msg =
  | { t: 'hello'; uid: string }
  | { t: 'join'; uid: string; name: string; reqId: string }
  | { t: 'joinRes'; uid: string; reqId: string; ok: boolean; error?: string; playerName?: string }
  | { t: 'act'; uid: string; action: AtlasAction; actionId: string }
  | { t: 'toast'; uid: string; ok: boolean; message: string }
  | { t: 'pub'; pub: AtlasPublicView }
  | { t: 'priv'; uid: string; priv: AtlasPrivateView | null }
  | { t: 'bye'; uid: string }
  | { t: 'ping'; reqId: string }
  | { t: 'pong'; reqId: string };

const channelName = (code: string) => `lbg-atlas-${code}`;
const SNAP_KEY = (code: string) => `lbg_atlas_snap_${code}`;

function tabUid(): string {
  const KEY = 'lbg_atlas_tab_uid';
  try {
    const v = sessionStorage.getItem(KEY);
    if (v) return v;
    const n = `t_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(KEY, n);
    return n;
  } catch {
    return `t_${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** 같은 브라우저에 이 코드의 컬러 아틀라스 방이 열려 있는지 확인한다. */
export function probeLocalAtlasRoom(code: string, timeoutMs = 700): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const ch = new BroadcastChannel(channelName(code));
    const reqId = `p_${Math.random().toString(36).slice(2, 10)}`;
    const timer = setTimeout(() => {
      ch.close();
      resolve(false);
    }, timeoutMs);
    ch.onmessage = (ev: MessageEvent<Msg>) => {
      if (ev.data?.t === 'pong' && ev.data.reqId === reqId) {
        clearTimeout(timer);
        ch.close();
        resolve(true);
      }
    };
    ch.postMessage({ t: 'ping', reqId } satisfies Msg);
  });
}

export function loadLocalAtlasSnapshot(code: string): string | null {
  try {
    return localStorage.getItem(SNAP_KEY(code));
  } catch {
    return null;
  }
}

export async function createLocalAtlasHost(h: HostHandlers, opts: { roomCode?: string }): Promise<AtlasHostTransport> {
  const roomCode = opts.roomCode ?? String(100000 + Math.floor(Math.random() * 900000));
  const ch = new BroadcastChannel(channelName(roomCode));
  let lastPub: AtlasPublicView | null = null;
  let lastPubText = '';
  let lastPrivs = new Map<string, string>();
  let lastSnap = '';
  const seen = new Set<string>();

  ch.onmessage = (ev: MessageEvent<Msg>) => {
    const m = ev.data;
    if (m.t === 'hello') {
      if (lastPub) ch.postMessage({ t: 'pub', pub: lastPub } satisfies Msg);
      const priv = lastPrivs.get(m.uid);
      if (priv) ch.postMessage({ t: 'priv', uid: m.uid, priv: JSON.parse(priv) } satisfies Msg);
      h.onPresence?.(m.uid, true);
    } else if (m.t === 'join') {
      const res = h.onJoin({ uid: m.uid, name: m.name });
      ch.postMessage({ t: 'joinRes', uid: m.uid, reqId: m.reqId, ...res } satisfies Msg);
    } else if (m.t === 'act') {
      if (seen.has(m.actionId)) return;
      seen.add(m.actionId);
      const res = h.onAction(m.uid, m.action);
      const message = res.ok ? res.notice ?? '' : res.error;
      if (message) ch.postMessage({ t: 'toast', uid: m.uid, ok: res.ok, message } satisfies Msg);
    } else if (m.t === 'bye') {
      h.onPresence?.(m.uid, false);
    } else if (m.t === 'ping') {
      ch.postMessage({ t: 'pong', reqId: m.reqId } satisfies Msg);
    }
  };

  return {
    mode: 'LOCAL',
    roomCode,
    publish(pub, privs, snapshot) {
      const pubText = JSON.stringify(pub);
      if (pubText !== lastPubText) ch.postMessage({ t: 'pub', pub } satisfies Msg);
      lastPub = pub;
      lastPubText = pubText;
      const next = new Map<string, string>();
      for (const [uid, priv] of privs) {
        const text = JSON.stringify(priv);
        next.set(uid, text);
        if (lastPrivs.get(uid) !== text) ch.postMessage({ t: 'priv', uid, priv } satisfies Msg);
      }
      lastPrivs = next;
      if (snapshot && snapshot !== lastSnap) {
        lastSnap = snapshot;
        try {
          localStorage.setItem(SNAP_KEY(roomCode), snapshot);
        } catch {
          // 저장 공간 부족은 무시
        }
      }
    },
    close() {
      ch.close();
    },
  };
}

export async function joinLocalAtlas(
  roomCode: string,
  name: string,
  h: StudentHandlers,
): Promise<{ ok: true; client: AtlasStudentClient; playerName: string } | { ok: false; error: string }> {
  if (!/^\d{6}$/.test(roomCode)) return { ok: false, error: '6자리 방 코드를 확인해 주세요.' };
  const uid = tabUid();
  const ch = new BroadcastChannel(channelName(roomCode));
  const reqId = Math.random().toString(36).slice(2);

  const result = await new Promise<{ ok: boolean; error?: string; playerName?: string }>((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: '교사 화면을 찾지 못했어요. 같은 브라우저에서 교사 화면이 열려 있어야 해요 (체험 모드).' }), 3000);
    ch.onmessage = (ev: MessageEvent<Msg>) => {
      const m = ev.data;
      if (m.t === 'joinRes' && m.uid === uid && m.reqId === reqId) {
        clearTimeout(timer);
        resolve(m);
      }
    };
    ch.postMessage({ t: 'join', uid, name, reqId } satisfies Msg);
  });
  if (!result.ok) {
    ch.close();
    return { ok: false, error: result.error ?? '입장하지 못했어요.' };
  }

  ch.onmessage = (ev: MessageEvent<Msg>) => {
    const m = ev.data;
    if (m.t === 'pub') h.onPublic(m.pub);
    else if (m.t === 'priv' && m.uid === uid) h.onPrivate(m.priv);
    else if (m.t === 'toast' && m.uid === uid) h.onToast(m.ok, m.message);
  };
  ch.postMessage({ t: 'hello', uid } satisfies Msg);
  h.onConnection?.(true);
  const onUnload = () => ch.postMessage({ t: 'bye', uid } satisfies Msg);
  window.addEventListener('pagehide', onUnload);

  return {
    ok: true,
    playerName: result.playerName ?? name,
    client: {
      mode: 'LOCAL',
      roomCode,
      uid,
      async send(action) {
        ch.postMessage({ t: 'act', uid, action, actionId: makeActionId() } satisfies Msg);
      },
      close() {
        onUnload();
        window.removeEventListener('pagehide', onUnload);
        ch.close();
      },
    },
  };
}

export async function watchLocalAtlas(roomCode: string, onPublic: (pub: AtlasPublicView | null) => void): Promise<AtlasDisplayClient> {
  const ch = new BroadcastChannel(channelName(roomCode));
  ch.onmessage = (ev: MessageEvent<Msg>) => {
    if (ev.data.t === 'pub') onPublic(ev.data.pub);
  };
  ch.postMessage({ t: 'hello', uid: `display_${Math.random().toString(36).slice(2, 7)}` } satisfies Msg);
  return { close: () => ch.close() };
}
