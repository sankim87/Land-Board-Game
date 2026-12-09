// ============================================================================
// 게임 전환 안내(핸드오프).
// 교사가 게임 안에서 다른 게임으로 바꾸면 새 게임 방을 만들고, 예전 방에 "다음 방" 표지를 남긴다.
// 예전 방에 들어와 있던 학생 기기는 이 표지를 보고 QR 없이 새 방으로 따라간다.
//
// - FIREBASE: lbgRooms/{예전 코드}/meta/next = { game, room, at }
//   meta는 로그인한 누구나 읽을 수 있고 방을 연 교사만 쓸 수 있다. 보안 규칙을 바꾸지 않는다.
// - 같은 브라우저(LOCAL 체험·여러 탭): BroadcastChannel + localStorage로도 같은 표지를 보낸다.
// ============================================================================
import { loadStudentSession } from '../shell/safeStorage.js';
import { isFirebaseConfigured } from './firebase/config.js';

export type HandoffGame = 'junction' | 'color-atlas';

export interface GameHandoff {
  game: HandoffGame;
  room: string;
  /** 전환한 시각 (ms) */
  at: number;
}

const CHANNEL = 'lbg_game_handoff';
const STORE_PREFIX = 'lbg_handoff_';
/** 하루 지난 표지는 무시한다 (방 수명과 같다). */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function isHandoff(v: unknown): v is GameHandoff {
  if (!v || typeof v !== 'object') return false;
  const h = v as Record<string, unknown>;
  return (
    (h.game === 'junction' || h.game === 'color-atlas') &&
    typeof h.room === 'string' &&
    /^\d{6}$/.test(h.room) &&
    typeof h.at === 'number'
  );
}

function fresh(h: GameHandoff): boolean {
  return Date.now() - h.at < MAX_AGE_MS;
}

function readLocal(fromRoom: string): GameHandoff | null {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + fromRoom);
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    return isHandoff(v) && fresh(v) ? v : null;
  } catch {
    return null;
  }
}

/** 교사 쪽: 예전 방(fromRoom)에 "다음 방" 표지를 남긴다. */
export async function announceHandoff(
  fromRoom: string,
  next: { game: HandoffGame; room: string },
): Promise<void> {
  const payload: GameHandoff = { game: next.game, room: next.room, at: Date.now() };
  try {
    localStorage.setItem(STORE_PREFIX + fromRoom, JSON.stringify(payload));
  } catch {
    // 저장 공간을 못 써도 채널 알림은 보낸다.
  }
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CHANNEL);
      ch.postMessage({ from: fromRoom, next: payload });
      ch.close();
    } catch {
      // ignore
    }
  }
  if (isFirebaseConfigured()) {
    const [{ ref, set }, { fbAtlasContext }, { roomPath }] = await Promise.all([
      import('firebase/database'),
      import('./firebase/index.js'),
      import('./firebase/paths.js'),
    ]);
    const { db } = await fbAtlasContext();
    await set(ref(db, `${roomPath(fromRoom)}/meta/next`), payload);
  }
}

/**
 * 학생 쪽: 지금 방(room)에 전환 표지가 생기면 onNext를 부른다.
 * 이미 표지가 있으면 바로 한 번 부른다. 같은 표지는 한 번만 알린다.
 */
export function watchHandoff(room: string, onNext: (next: GameHandoff) => void): () => void {
  if (!/^\d{6}$/.test(room)) return () => undefined;
  let alive = true;
  let lastAt = 0;
  const emit = (h: GameHandoff | null) => {
    if (!alive || !h || !fresh(h) || h.room === room || h.at <= lastAt) return;
    lastAt = h.at;
    onNext(h);
  };
  const offs: Array<() => void> = [];

  emit(readLocal(room));

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CHANNEL);
      ch.onmessage = (ev) => {
        const d = ev.data as { from?: string; next?: unknown } | null;
        if (d?.from === room && isHandoff(d.next)) emit(d.next);
      };
      offs.push(() => ch.close());
    } catch {
      // ignore
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORE_PREFIX + room) emit(readLocal(room));
  };
  window.addEventListener('storage', onStorage);
  offs.push(() => window.removeEventListener('storage', onStorage));

  if (isFirebaseConfigured()) {
    void (async () => {
      try {
        const [{ ref, onValue }, { fbAtlasContext }, { roomPath }] = await Promise.all([
          import('firebase/database'),
          import('./firebase/index.js'),
          import('./firebase/paths.js'),
        ]);
        const { db } = await fbAtlasContext();
        if (!alive) return;
        const off = onValue(
          ref(db, `${roomPath(room)}/meta/next`),
          (s) => {
            const v = s.val() as unknown;
            if (isHandoff(v)) emit(v);
          },
          () => undefined,
        );
        offs.push(off);
      } catch {
        // 연결 실패 시 같은 브라우저 알림만 쓴다.
      }
    })();
  }

  return () => {
    alive = false;
    for (const off of offs) off();
  };
}

/**
 * 학생 이름: 두 게임이 저장해 둔 이름 중 하나를 고른다.
 * prefer에는 학생이 "지금 하고 있는" 게임을 넘긴다. 공용 기기에서 예전 학생 이름이 남아 있어도
 * 지금 접속한 학생의 이름이 먼저 쓰인다.
 */
export function rememberedStudentName(prefer: HandoffGame): string {
  let atlas = '';
  let junction = '';
  try {
    atlas = localStorage.getItem('lbg_atlas_student_name') ?? '';
  } catch {
    // ignore
  }
  junction = loadStudentSession()?.playerName ?? '';
  const order = prefer === 'color-atlas' ? [atlas, junction] : [junction, atlas];
  return (order.find((n) => n.trim()) ?? '').trim();
}

export function rememberAtlasStudentName(name: string): void {
  try {
    localStorage.setItem('lbg_atlas_student_name', name.trim());
  } catch {
    // ignore
  }
}
