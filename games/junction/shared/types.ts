import type { CsvQuestion, RoomParticipant } from '../../../platform/plugin.js';
import type { RelayPrivate, RelayPublic } from './relay.js';
import type { EmblemShape } from './themes.js';

/** PLAY 안의 세부 단계는 relay.stage(회의·채굴·확정·관람)가 나타낸다. */
export type JunctionPhase = 'LOBBY' | 'PLAY' | 'DEBRIEF';
export type MapPresetId = '8x8' | '10x10';

export interface StationNode {
  id: string;
  row: number;
  col: number;
  code: string; // e.g., A1, C4
  name?: string;
  landmark?: 'harbor' | 'market' | 'park' | 'observatory' | 'station' | 'factory';
  zoneCategory?: string; // links to CSV category e.g., '해양', '시장', '생태', '대기', '생활'
}

export interface RailEdge {
  id: string;
  from: string; // station id
  to: string; // station id
  isBridge?: boolean;
  bridgeName?: string;
}

export interface JunctionMapState {
  preset: MapPresetId;
  rows: number;
  cols: number;
  riverAfterCol: number; // river flows between riverAfterCol and riverAfterCol + 1
  stations: Record<string, StationNode>;
  edges: Record<string, RailEdge>;
  /** 호수. 그 자리에는 역도 선로도 없다. */
  lakes?: { row: number; col: number }[];
}

export interface QuizQuestionPublicForStudent {
  id: string;
  question: string;
  choices: string[];
  type: CsvQuestion['type'];
  difficulty: CsvQuestion['difficulty'];
  category?: string;
  hint?: string;
}

/** 모둠 열차의 공개 정보 */
export interface PublicTrainSummary {
  id: string;
  numberLabel: string;
  displayName: string;
  color: string;
  darkColor: string;
  softBg: string;
  textOnColor: string;
  emblem: EmblemShape;
  memberNames: string[];
  stationId: string;
  score: number;
  deliveriesCompleted: number;
  /** 공개된 석탄이 1칸 이상 있다 */
  isReady: boolean;
  connectedCount: number;
}

export interface TutorialSyncState {
  active: boolean;
  stepIdx: number;
  beatIdx: number;
}

/** 교실 화면에 그대로 비추는 공개 상태. PIN과 모둠의 비밀 작전은 담지 않는다. */
export interface PublicBoardView {
  /** 경기 중과 결과 화면에서만 있다 */
  relay?: RelayPublic;
  viewKind: 'public';
  roomCode: string;
  modeId: 'junction';
  phase: JunctionPhase;
  round: number;
  totalRounds: number;
  timerRemainingSec: number;
  phaseDurationSec: number;
  /** Host epoch timestamp (ms) when current phase timer expires, or null when paused/idle */
  timerEndsAt?: number | null;
  paused: boolean;
  csvPackName: string;
  csvQuestionCount: number;
  /** 교사가 넘기는 규칙 브리핑 */
  tutorialSync?: TutorialSyncState;
  map: JunctionMapState;
  trains: PublicTrainSummary[];
  /**
   * 대기실(LOBBY)에서만 채우는 입장 학생 이름 목록. 입장 순서대로 이름 칩을 띄운다.
   * PIN 등 비공개 정보는 담지 않는다. 게임이 시작되면 빈 배열이다.
   */
  lobbyRoster?: Array<{ id: string; name: string; connected: boolean; isBot: boolean }>;
  /**
   * 게임 중(LOBBY 밖)에만 채우는 사람 학생 접속 상태. QR 독이 끊긴 학생을 알린다.
   * 봇·퇴장 학생은 빼고, PIN 등 비공개 정보는 담지 않는다.
   */
  presence?: Array<{ id: string; name: string; connected: boolean; trainNumber: string | null }>;
}

/** 학생 한 명에게만 보내는 상태 */
export interface StudentPrivateView {
  relay?: RelayPrivate;
  viewKind: 'student';
  publicBoard: PublicBoardView;
  me: {
    playerId: string;
    playerName: string;
    pin: string;
    isSpectator?: boolean;
  };
}

/** 교사에게만 보내는 상태. 학생 PIN과 문제 묶음 정보를 담는다. */
export interface TeacherControlView {
  viewKind: 'teacher';
  publicBoard: PublicBoardView;
  hostToken: string;
  participants: Array<RoomParticipant & { trainNumber: string | null }>;
  csvStats: {
    packName: string;
    totalQuestions: number;
    categories: string[];
  };
}
