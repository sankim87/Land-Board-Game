// ============================================================================
// 컬러 아틀라스 전송 계층.
// - 교사 브라우저(호스트)가 게임 엔진을 돌리고, 학생은 행동만 보낸다 (이슈 #8 B-1).
// - FIREBASE: 분기점과 같은 lbgRooms 경로·보안 규칙을 그대로 쓴다 (meta.game = 'color-atlas').
// - LOCAL   : 같은 브라우저의 여러 탭을 BroadcastChannel로 잇는 체험 모드.
// ============================================================================
import { isFirebaseConfigured } from '../firebase/config.js';
import type { AtlasAction, AtlasPrivateView, AtlasPublicView, ActionResult } from '../../../games/color-atlas/engine/atlasGame.js';

export type AtlasTransportMode = 'FIREBASE' | 'LOCAL';

export function detectAtlasMode(): AtlasTransportMode {
  return isFirebaseConfigured() ? 'FIREBASE' : 'LOCAL';
}

export interface JoinRequestInfo {
  uid: string;
  name: string;
}

export interface HostHandlers {
  /** 입장 신청. 돌려준 결과를 학생에게 보낸다. */
  onJoin: (req: JoinRequestInfo) => { ok: boolean; error?: string; playerName?: string };
  onAction: (uid: string, action: AtlasAction) => ActionResult;
  onPresence?: (uid: string, connected: boolean) => void;
}

export interface AtlasHostTransport {
  mode: AtlasTransportMode;
  roomCode: string;
  /** 바뀐 것만 보낸다. privs는 uid → 비밀 상태 */
  publish(pub: AtlasPublicView, privs: Map<string, AtlasPrivateView>, snapshot?: string): void;
  close(): void;
}

export interface StudentHandlers {
  onPublic: (pub: AtlasPublicView) => void;
  onPrivate: (priv: AtlasPrivateView | null) => void;
  onToast: (ok: boolean, message: string) => void;
  onConnection?: (connected: boolean) => void;
}

export interface AtlasStudentClient {
  mode: AtlasTransportMode;
  roomCode: string;
  uid: string;
  send(action: AtlasAction): Promise<void>;
  close(): void;
}

export interface AtlasDisplayClient {
  close(): void;
}

// ---------------------------------------------------------------------------
// 공용 진입점
// ---------------------------------------------------------------------------
export async function createAtlasHost(handlers: HostHandlers, opts: { roomCode?: string } = {}): Promise<AtlasHostTransport> {
  if (detectAtlasMode() === 'FIREBASE') {
    const m = await import('./firebaseAtlas.js');
    return m.createFirebaseAtlasHost(handlers, opts);
  }
  const m = await import('./localAtlas.js');
  return m.createLocalAtlasHost(handlers, opts);
}

/**
 * 방 코드가 컬러 아틀라스 방인지 확인한다.
 * FIREBASE는 meta.game으로 알 수 있으니(peekRoom) 여기서는 같은 브라우저 LOCAL 방만 확인한다.
 */
export async function probeAtlasRoom(roomCode: string): Promise<boolean> {
  if (!/^\d{6}$/.test(roomCode) || detectAtlasMode() === 'FIREBASE') return false;
  const m = await import('./localAtlas.js');
  return m.probeLocalAtlasRoom(roomCode);
}

/** 교사 새로고침 복구용 스냅숏 (FIREBASE만, LOCAL은 localStorage) */
export async function loadAtlasSnapshot(roomCode: string): Promise<string | null> {
  if (detectAtlasMode() === 'FIREBASE') {
    const m = await import('./firebaseAtlas.js');
    return m.loadFirebaseAtlasSnapshot(roomCode);
  }
  const m = await import('./localAtlas.js');
  return m.loadLocalAtlasSnapshot(roomCode);
}

export async function joinAtlasRoom(
  roomCode: string,
  name: string,
  handlers: StudentHandlers,
): Promise<{ ok: true; client: AtlasStudentClient; playerName: string } | { ok: false; error: string }> {
  if (detectAtlasMode() === 'FIREBASE') {
    const m = await import('./firebaseAtlas.js');
    return m.joinFirebaseAtlas(roomCode, name, handlers);
  }
  const m = await import('./localAtlas.js');
  return m.joinLocalAtlas(roomCode, name, handlers);
}

export async function watchAtlasDisplay(roomCode: string, onPublic: (pub: AtlasPublicView | null) => void): Promise<AtlasDisplayClient> {
  if (detectAtlasMode() === 'FIREBASE') {
    const m = await import('./firebaseAtlas.js');
    return m.watchFirebaseAtlas(roomCode, onPublic);
  }
  const m = await import('./localAtlas.js');
  return m.watchLocalAtlas(roomCode, onPublic);
}

export function makeActionId(): string {
  return `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
