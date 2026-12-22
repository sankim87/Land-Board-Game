// ============================================================================
// Realtime Database 경로 상수. firebase/database.rules.json과 동일한 이름을 쓴다.
// Co-op-games(mbRooms/mbRoomIndex)와 분리되어 있어 같은 Firebase 프로젝트에도 공존 가능하다.
// ============================================================================
import type { StudentPrivateView } from '../../../games/junction/shared/types.js';

export const ROOMS = 'lbgRooms';
export const ROOM_INDEX = 'lbgRoomIndex';
/** 하루가 지난 방은 누구든 정리할 수 있다 (무료 저장 용량 1GB 보호). */
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export const roomPath = (code: string) => `${ROOMS}/${code}`;

export const MAX_ACTION_SLOTS = 20;

export interface HostLease {
  tabId: string;
  expiresAt: number;
}

/** 학생 폰이 살아 있다고 알리는 간격 */
export const PRESENCE_BEAT_MS = 8_000;
/** 접속 신호에 이 시간 동안 답이 없으면 폰에 끊김을 띄운다. */
export const PRESENCE_ACK_MS = 5_000;
/** 끊긴 동안 새로 잇는 간격. Firebase 기본값은 응답 없는 연결을 30초까지 기다린다. */
export const PRESENCE_REDIAL_MS = 12_000;
/** 이만큼 소식이 없으면 끊긴 것으로 본다 (두 번 빠지고도 남는 시간) */
export const PRESENCE_STALE_MS = 20_000;

export interface RoomMeta {
  hostUid: string;
  createdAt: number;
  phase: string;
  round: number;
  participantsCount: number;
  /** 교사 기기 시계 보정값 (서버 시각 - 교사 기기 시각, ms) */
  hostClockOffset: number;
  hostLease?: HostLease | null;
  /** 방이 어떤 게임인지. 없으면 분기점(junction). */
  game?: 'junction' | 'color-atlas';
  v: number;
}

export interface JoinRequest {
  reqId: string;
  name: string;
  pin?: string | null;
  playerId?: string | null;
  allowLateJoin?: boolean;
  at: number | object;
}

export interface JoinResponse {
  reqId: string;
  ok: boolean;
  error?: string | null;
  roomCode?: string | null;
  playerId?: string | null;
  playerName?: string | null;
  pin?: string | null;
}

/**
 * 학생 개인 상태 전송용 페이로드.
 * publicBoard는 방 공용 pub 경로에서 이미 구독하므로 중복 전송을 제거해 Spark 일일 다운로드 한도를 절약한다.
 */
export type StudentPrivateWirePayload = Omit<StudentPrivateView, 'publicBoard'>;

export interface StudentToastPayload {
  id: number;
  ok: boolean;
  notice?: string | null;
  error?: string | null;
}
