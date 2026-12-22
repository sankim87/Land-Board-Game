// ============================================================================
// Firebase 모드 브라우저 진입점. 다른 모드에서는 불러오지 않도록 동적 import로만 쓴다.
// ============================================================================
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  type Auth,
} from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase, goOffline, goOnline, type Database } from 'firebase/database';
import { readFirebaseConfig } from './config.js';
import type { DemoOptions } from '../../../games/junction/engine/bots.js';
import type { FirebaseHostSession } from './hostSession.js';
import {
  fbCreateDemoRoomWith,
  fbCreateRoomWith,
  fbJoinRoomWith,
  fbPeekRoomWith,
  fbSendPlayerActionWith,
  fbSubscribeDisplayWith,
  fbSubscribePlayerWith,
  type DisplayFeedHandlers,
  type PlayerFeedHandlers,
} from './roomOps.js';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Database | null = null;
let uidPromise: Promise<string> | null = null;
/** 학생 폰이 지금 Firebase에 이어져 있는지 */
let connectedNow = false;

/** 같은 탭에서 데모 전환 시 호스트 세션을 유지하기 위한 인메모리 레지스트리 */
const activeHostSessions = new Map<string, FirebaseHostSession>();
const pinnedDemoRooms = new Set<string>();

function ensureApp(): { auth: Auth; db: Database } {
  if (!app) {
    const cfg = readFirebaseConfig();
    if (!cfg) throw new Error('Firebase 설정값이 없습니다.');
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getDatabase(app);
    // 개발/테스트용: VITE_FIREBASE_EMULATOR=127.0.0.1 이면 로컬 에뮬레이터에 연결한다.
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const emu = (metaEnv?.VITE_FIREBASE_EMULATOR ?? '').trim();
    if (emu) {
      connectAuthEmulator(auth, `http://${emu}:9099`, { disableWarnings: true });
      connectDatabaseEmulator(db, emu, 9000);
    }
  }
  return { auth: auth!, db: db! };
}

/** 익명 로그인 uid. 같은 브라우저에서는 새로고침해도 같은 uid가 유지된다. */
export function ensureUid(): Promise<string> {
  if (!uidPromise) {
    const { auth: a } = ensureApp();
    uidPromise = new Promise<string>((resolve, reject) => {
      const off = onAuthStateChanged(a, (user) => {
        if (user) {
          off();
          resolve(user.uid);
        }
      });
      a.authStateReady()
        .then(() => {
          if (!a.currentUser) return signInAnonymously(a);
          return null;
        })
        .catch((err: Error) => {
          off();
          uidPromise = null;
          reject(
            new Error(
              `Firebase 익명 로그인 실패: ${err.message}. Firebase 콘솔 Authentication에서 '익명' 로그인을 켰는지 확인해 주세요.`,
            ),
          );
        });
    });
  }
  return uidPromise;
}

export async function fbCreateRoom() {
  const uid = await ensureUid();
  return fbCreateRoomWith(ensureApp().db, uid);
}

export async function fbCreateDemoRoom(options: DemoOptions = {}) {
  const uid = await ensureUid();
  const created = await fbCreateDemoRoomWith(ensureApp().db, uid, options);
  // 데모 방은 같은 탭에서 교사/전광판/학생을 전환할 수 있도록 호스트 세션을 미리 열고 유지한다.
  pinnedDemoRooms.add(created.roomCode);
  await fbAcquireHost(created.roomCode, created.hostToken);
  return created;
}

export async function fbPeekRoom(code: string) {
  await ensureUid();
  return fbPeekRoomWith(ensureApp().db, code);
}

export async function fbJoinRoom(
  code: string,
  name: string,
  options?: { pin?: string; playerId?: string; allowLateJoin?: boolean },
) {
  const uid = await ensureUid();
  return fbJoinRoomWith(ensureApp().db, uid, code, name, options);
}

export async function fbAcquireHost(
  code: string,
  hostToken: string,
): Promise<FirebaseHostSession> {
  const existing = activeHostSessions.get(code);
  if (existing && !existing.isDestroyed()) {
    return existing;
  }
  const uid = await ensureUid();
  // 교사 화면에서만 방 서버(호스트 세션)를 불러온다.
  const { FirebaseHostSession: Session } = await import('./hostSession.js');
  const session = await Session.open(ensureApp().db, uid, code, hostToken);
  activeHostSessions.set(code, session);
  return session;
}

export function fbReleaseHost(code: string, force = false): void {
  if (!force && pinnedDemoRooms.has(code)) {
    return;
  }
  pinnedDemoRooms.delete(code);
  const existing = activeHostSessions.get(code);
  if (existing) {
    activeHostSessions.delete(code);
    existing.destroy();
  }
}

export function fbDestroyAllHosts(): void {
  pinnedDemoRooms.clear();
  for (const session of activeHostSessions.values()) {
    session.destroy();
  }
  activeHostSessions.clear();
}

export async function fbSubscribeDisplay(
  code: string,
  h: DisplayFeedHandlers,
): Promise<() => void> {
  await ensureUid();
  return fbSubscribeDisplayWith(ensureApp().db, code, h);
}

export async function fbSubscribePlayer(
  code: string,
  h: PlayerFeedHandlers,
): Promise<() => void> {
  const uid = await ensureUid();
  return fbSubscribePlayerWith(ensureApp().db, uid, code, {
    ...h,
    canRedial: () => !activeHostSessions.size,
    onConnection: (ok) => {
      connectedNow = ok;
      h.onConnection(ok);
    },
  });
}

/** 끊겨 있으면 재시도 간격을 기다리지 않고 바로 다시 잇는다. */
export function fbWake(force = false): void {
  if (!db || activeHostSessions.size || globalThis.navigator?.onLine === false || (connectedNow && !force)) return;
  goOffline(db);
  goOnline(db);
}

export async function fbSendPlayerAction(
  code: string,
  action: string,
  extra: Record<string, unknown>,
) {
  const uid = await ensureUid();
  return fbSendPlayerActionWith(ensureApp().db, uid, code, action, extra);
}

export type { FirebaseHostSession };

/** 컬러 아틀라스 전송 계층용: 같은 Firebase 앱·익명 uid를 공유한다. */
export async function fbAtlasContext(): Promise<{ db: Database; uid: string }> {
  const uid = await ensureUid();
  return { db: ensureApp().db, uid };
}
