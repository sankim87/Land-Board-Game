// ============================================================================
// 통합 방 API 클라이언트 (FIREBASE / SERVER / LOCAL 자동 분기)
// App.tsx 등 UI는 전송 계층 세부 구현을 모른 채 방 개설·입장·재접속·조회를 호출한다.
// ============================================================================
import type { PairingMode } from '../../games/junction/shared/types.js';
import { detectTransportMode, getApiBase, type TransportMode } from './backendMode.js';
import type { RoomPeekResult } from './firebase/roomOps.js';

export interface CreatedRoomResult {
  roomCode: string;
  hostToken: string;
  mode: TransportMode;
}

export interface CreatedDemoRoomResult {
  roomCode: string;
  hostToken: string;
  demoStudent: { id: string; name: string; pin: string };
  mode: TransportMode;
}

export interface StudentJoinResult {
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  playerName?: string;
  pin?: string;
  error?: string;
}

export async function createRoom(): Promise<CreatedRoomResult> {
  const mode = await detectTransportMode();
  if (mode === 'FIREBASE') {
    const fb = await import('./firebase/index.js');
    const created = await fb.fbCreateRoom();
    return { ...created, mode };
  }
  if (mode === 'LOCAL') {
    const local = await import('./localHost.js');
    return { ...local.localCreateRoom(), mode };
  }

  const res = await fetch(`${getApiBase()}/api/rooms`, { method: 'POST' });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
  const data = (await res.json()) as { roomCode: string; hostToken: string };
  return { ...data, mode };
}

export async function createDemoRoom(options: {
  studentName?: string;
  botCount?: number;
  pairingMode?: PairingMode;
  autoStart?: boolean;
  startNegotiate?: boolean;
}): Promise<CreatedDemoRoomResult> {
  const mode = await detectTransportMode();
  if (mode === 'FIREBASE') {
    const fb = await import('./firebase/index.js');
    const created = await fb.fbCreateDemoRoom(options);
    return { ...created, mode };
  }
  if (mode === 'LOCAL') {
    const local = await import('./localHost.js');
    return { ...local.localCreateDemoRoom(options), mode };
  }

  const res = await fetch(`${getApiBase()}/api/rooms/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentName: options.studentName ?? '지우(나)',
      botCount: options.botCount ?? 5,
      pairingMode: options.pairingMode ?? 'auto',
      autoStart: options.autoStart ?? true,
      startNegotiate: options.startNegotiate ?? false,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
  const data = (await res.json()) as {
    roomCode: string;
    hostToken: string;
    demoStudent: { id: string; name: string; pin: string };
  };
  return { ...data, mode };
}

export async function joinRoom(
  code: string,
  name: string,
  pin?: string,
  options: { allowLateJoin?: boolean } = {},
): Promise<StudentJoinResult> {
  const clean = code.trim();
  const mode = await detectTransportMode();
  if (mode === 'FIREBASE') {
    const fb = await import('./firebase/index.js');
    return fb.fbJoinRoom(clean, name, {
      pin: pin?.trim() || undefined,
      allowLateJoin: options.allowLateJoin,
    });
  }
  if (mode === 'LOCAL') {
    const local = await import('./localHost.js');
    return local.localJoinRoom(clean, name, {
      pin: pin?.trim() || undefined,
      allowLateJoin: options.allowLateJoin,
    });
  }

  const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(clean)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      pin: pin?.trim() || undefined,
      allowLateJoin: options.allowLateJoin,
    }),
  });
  return (await res.json()) as StudentJoinResult;
}

export async function reconnectRoom(
  code: string,
  playerId: string,
  pin: string,
  playerName = '학생',
): Promise<StudentJoinResult> {
  const clean = code.trim();
  const mode = await detectTransportMode();
  if (mode === 'FIREBASE') {
    const fb = await import('./firebase/index.js');
    return fb.fbJoinRoom(clean, playerName, { playerId, pin });
  }
  if (mode === 'LOCAL') {
    const local = await import('./localHost.js');
    return local.localJoinRoom(clean, playerName, { playerId, pin });
  }

  const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(clean)}/reconnect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, pin }),
  });
  return (await res.json()) as StudentJoinResult;
}

export async function peekRoom(code: string): Promise<RoomPeekResult | 'NOT_FOUND' | null> {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return null;
  const mode = await detectTransportMode();
  if (mode === 'FIREBASE') {
    try {
      const fb = await import('./firebase/index.js');
      return await fb.fbPeekRoom(clean);
    } catch {
      return null;
    }
  }
  if (mode === 'SERVER') {
    try {
      const res = await fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(clean)}/info`, {
        cache: 'no-store',
      });
      if (res.status === 404) return 'NOT_FOUND';
      const data = (await res.json()) as {
        ok?: boolean;
        roomCode?: string;
        phase?: string;
        participantsCount?: number;
        pairingMode?: string;
      };
      if (!data.ok) return 'NOT_FOUND';
      return {
        roomCode: data.roomCode ?? clean,
        phase: data.phase ?? 'LOBBY',
        round: 0,
        participantsCount: data.participantsCount ?? 0,
        pairingMode: data.pairingMode ?? 'auto',
      };
    } catch {
      return null;
    }
  }
  return null;
}
