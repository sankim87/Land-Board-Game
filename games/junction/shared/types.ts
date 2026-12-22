import type { CsvQuestion, QuizMistakeStat, RoomParticipant } from '../../../platform/plugin.js';
import type { EmblemShape } from './themes.js';

export type JunctionPhase =
  | 'LOBBY'
  | 'PRACTICE_INTRO'
  | 'QUIZ'
  | 'NEGOTIATE'
  | 'FINALIZE'
  | 'RESOLVE'
  | 'DEBRIEF';

export type TrainRole = 'solo' | 'driver' | 'stationmaster';
export type PairingMode = 'auto' | 'solo' | 'pair';
export type MapPresetId = '6x6' | '8x8' | '10x10';

export type EdgeKind = 'public' | 'candidate' | 'private';

/**
 * 맵 변형 강도.
 * - classic: 예전과 같은 고정 맵
 * - shuffle: 다리 위치·광장·랜드마크·구역·공용 선로가 판마다 바뀌고 일부 선로가 끊긴다
 * - chaos: shuffle보다 끊긴 선로와 섞인 공용 선로가 더 많다
 */
export type MapVariation = 'classic' | 'shuffle' | 'chaos';
export type MysteryBoxMode = 'off' | 'normal' | 'many';

/** 물음표 상자. 내용은 열 때 정하므로 공개 맵에 실어도 아무것도 새지 않는다. */
export interface MysteryBox {
  id: string;
  stationId: string;
  spawnedRound: number;
}

export type MysteryBoxEffect =
  | 'dud'
  | 'credits'
  | 'points'
  | 'quiz'
  | 'tailwind'
  | 'headwind'
  | 'reroute'
  | 'boost';

export type SecretMissionKind = 'bridge' | 'box' | 'build' | 'pass_give' | 'landmark' | 'quiz';

export interface SecretMissionState {
  kind: SecretMissionKind;
  title: string;
  detail: string;
  target: number;
  progress: number;
  completed: boolean;
  completedRound: number | null;
  reward: number;
}

export interface JunctionGameSettings {
  /** 본 게임 라운드 수(로비에서 고르고, 게임 중에도 늘리거나 줄일 수 있다) */
  rounds: number;
  mapVariation: MapVariation;
  mysteryBoxes: MysteryBoxMode;
  secretMissions: boolean;
  /** 단계별 제한 시간(초) */
  quizSec: number;
  negotiateSec: number;
  finalizeSec: number;
  resolveSec: number;
}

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
  kind: EdgeKind;
  ownerTrainId: string | null;
  isBridge?: boolean;
  bridgeName?: string;
  builtRound?: number;
}

export interface PlazaBlock {
  id: string;
  name: string;
  row: number; // top-left station row
  col: number; // top-left station col
  edgeIds: [string, string, string, string];
  surroundedRound: number | null;
  participantTrainIds: string[];
  /** Round number on which free surround passage is active */
  freeActiveRound: number | null;
}

export interface JunctionMapState {
  preset: MapPresetId;
  rows: number;
  cols: number;
  riverAfterCol: number; // river flows between riverAfterCol and riverAfterCol + 1
  stations: Record<string, StationNode>;
  edges: Record<string, RailEdge>;
  plazas: PlazaBlock[];
  /** 턴제 지도의 호수. 그 자리에는 역도 선로도 없다. */
  lakes?: { row: number; col: number }[];
  /** 맵 생성 방식. 없으면 classic(예전 스냅샷 호환). */
  variation?: MapVariation;
  /** 시작 사유 선로를 깔 가로 회랑 행(우선순위 순). 없으면 크기별 고정값을 쓴다. */
  corridorRows?: number[];
  /** 아직 열리지 않은 물음표 상자 */
  mysteryBoxes?: MysteryBox[];
}

export type OfferType = 'paid_pass' | 'mutual_swap' | 'swap_with_diff';
export type OfferStatus =
  | 'pending'
  | 'agreed'
  | 'rejected'
  | 'withdrawn'
  | 'countered'
  | 'expired';

export interface PrivateOffer {
  id: string;
  round: number;
  type: OfferType;
  /** Proposer train id */
  proposerTrainId: string;
  /** Target train id */
  counterpartyTrainId: string;
  /** Who grants pass to whom in paid_pass; in swap/swap_with_diff both grant each other */
  sellerTrainId: string;
  buyerTrainId: string;
  /** 0..3 credits paid by buyerTrainId to sellerTrainId if buyer actually crosses seller's non-free private track */
  price: number;
  edgeHintId?: string;
  status: OfferStatus;
  createdAt: number;
  updatedAt: number;
  /** True if created from clicking [XC 조건에 동의] on a public posting */
  fromPublicPostingId?: string;
}

export interface PublicPosting {
  id: string;
  round: number;
  edgeId: string;
  requesterTrainId: string;
  /** 'buy' = requester wants to pay price to cross owner's rail; 'sell' = owner advertises rail for price */
  intent: 'buy' | 'sell';
  price: number; // 0..3
  createdAt: number;
}

export type BuildChoice =
  | { kind: 'none' }
  | { kind: 'maintenance' }
  | { kind: 'build'; edgeId: string; usePriorityBoost: boolean };

export interface TrainDraft {
  buildChoice: BuildChoice;
  /** Ordered sequence of up to 3 connected edge IDs starting from current station */
  routeEdgeIds: string[];
  /** Chosen offerId to fulfill with this round's single pass ticket (or direct free pass to trainId) */
  selectedPassOfferId: string | null;
  selectedFreePassTrainId: string | null;
  routeLocked: boolean;
  passLocked: boolean;
  /** Pair mode non-overwriting suggestion pings */
  partnerNote?: string;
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

export interface QuizAttemptRecord {
  questionId: string;
  submitted: string;
  correct: boolean;
  correctAnswer: string;
  explanation?: string;
}

export interface TrainQuizState {
  /** Assigned up to 3 questions per player in this round */
  questionsByPlayerId: Record<string, CsvQuestion[]>;
  attemptsByPlayerId: Record<string, QuizAttemptRecord[]>;
  /** Reward choice for tier 1 ('preview' | 'credit') or tier 2 ('both' | 'two_credits') */
  rewardChoice: 'preview' | 'credit' | 'both' | 'two_credits' | null;
  rewardApplied: boolean;
}

export interface DeliveryCard {
  id: string;
  destinationStationId: string;
  publicTurnsAtIssue: number;
  shortestPrivateTurnsAtIssue: number;
  selfBuildTurnsAtIssue: number;
}

export interface TrainEdgeTraversalPublic {
  edgeId: string;
  fromStationId: string;
  toStationId: string;
  ownerTrainId: string | null;
  outcome: 'public_ok' | 'own_ok' | 'plaza_free_ok' | 'pass_ok' | 'blocked';
  badgeText?: string; // e.g. '07 ✓ 통과' or '09 ✕ 대기'
}

export interface TrainMovementPublic {
  trainId: string;
  startStationId: string;
  endStationId: string;
  steps: TrainEdgeTraversalPublic[];
  delivered: boolean;
  deliveredStationId?: string;
  stoppedReasonPublic?: string;
}

export interface PublicResolutionSummary {
  round: number;
  constructedEdges: Array<{
    edgeId: string;
    winnerTrainId: string;
    usedBoost: boolean;
    contestedByTrainIds: string[];
  }>;
  newlySurroundedPlazas: Array<{
    plazaId: string;
    plazaName: string;
    participantTrainIds: string[];
    badgeLabel: '다음 운행 무료' | '이번 운행 무료';
  }>;
  movements: TrainMovementPublic[];
  /** Public-only event feed — STRICTLY ZERO private prices or secret deals */
  publicEvents: Array<{
    id: string;
    kind: 'build' | 'plaza' | 'pass' | 'blocked' | 'delivery' | 'teacher' | 'box';
    text: string;
    trainId?: string;
    edgeId?: string;
  }>;
  /** Train IDs that earned +1 pass contribution (suppressed when skipped due to consecutive partner!) */
  passContributionAwardedTrainIds: string[];
  /** 이번 라운드에 열린 물음표 상자 */
  openedBoxes?: Array<{
    boxId: string;
    stationId: string;
    trainId: string;
    effect: MysteryBoxEffect;
    label: string;
  }>;
}

export interface PrivateSettlementReceipt {
  round: number;
  trainId: string;
  buildSummary: string;
  maintenanceCreditEarned: number;
  movementSummary: string;
  stoppedReason?: string;
  delivered: boolean;
  deliveryPointsEarned: number;
  /** Strictly private toll transfers involving this train ONLY */
  tollTransactions: Array<{
    direction: 'paid' | 'received' | 'refunded';
    counterpartyTrainId: string;
    counterpartyLabel: string;
    amount: number;
    reason: string;
  }>;
  passContributionPoints: number;
  passContributionSkippedConsecutive: boolean;
  teacherCreditDelta: number;
  teacherScoreDelta: number;
  walletAfter: number;
  scoreAfter: number;
  /** 이번 라운드에 연 물음표 상자 결과(없으면 생략) */
  boxSummary?: string;
  /** 이번 라운드에 몰래 달성한 비밀 미션 보상 */
  secretMissionPoints?: number;
}

export interface TeacherAdjustmentLog {
  id: string;
  timestamp: number;
  round: number;
  trainId: string;
  trainLabel: string;
  creditDelta: number;
  scoreDelta: number;
  reason: string;
}

/**
 * Authoritative internal Train object (NEVER serialized raw to clients!)
 */
export interface AuthoritativeTrain {
  id: string;
  numberLabel: string; // '01', '02'...
  displayName: string;
  color: string;
  darkColor: string;
  softBg: string;
  textOnColor: string;
  emblem: EmblemShape;
  memberPlayerIds: string[];
  /** Explicit role mapping for current round */
  driverPlayerId: string;
  stationmasterPlayerId: string;
  stationId: string;
  currentDelivery: DeliveryCard;
  nextDelivery: DeliveryCard;
  deliveryQueue: DeliveryCard[];
  nextDeliveryPreviewUnlocked: boolean;
  credits: number;
  hasPriorityBoost: boolean;
  score: number;
  deliveriesCompleted: number;
  passContributionsCount: number;
  teacherScoreAdjustment: number;
  /** Owners whose non-free private pass this train actually used in the immediately previous round */
  lastRoundUsedPassOwnerIds: string[];
  /** Unordered partner trade history across recent 2 rounds to block 2- and 3-way alternating cartels */
  recentPassPartnerHistory?: Array<{ partnerTrainId: string; round: number }>;
  draft: TrainDraft;
  quiz: TrainQuizState;
  lastReceipt: PrivateSettlementReceipt | null;
  /** 물음표 퀴즈 상자에서 받은 보너스 문제(다음 퀴즈 단계에 풀 수 있다) */
  bonusQuiz?: {
    question: CsvQuestion;
    answered: boolean;
    correct: boolean | null;
    /** 다음 퀴즈 라운드 번호. 이 라운드 퀴즈 단계에서만 풀 수 있다. */
    round: number;
  } | null;
  /** 물음표 상자 퀴즈 보상을 기다리는 중(다음 라운드 시작 때 문제로 바뀐다) */
  pendingBonusQuiz?: boolean;
  secretMission?: SecretMissionState | null;
  /** 비밀 미션 진행용 누적 기록 */
  stats?: {
    bridgesCrossed: number;
    boxesOpened: number;
    edgesBuilt: number;
    passesGiven: number;
    landmarksVisited: string[];
    quizCorrect: number;
  };
  /** 학생 폰 숨은 동전(이스터에그)을 이미 찾았는지 */
  secretCoinFound?: boolean;
}

/**
 * ============================================================================
 * STRICTLY SANITIZED PUBLIC DISPLAY PROJECTION (Classroom Display / 전광판)
 * Guarantee: Contains ZERO private offers, ZERO negotiated prices, ZERO wallet
 * balances, ZERO unrevealed next destinations, ZERO secret drafts.
 * ============================================================================
 */
export interface PublicTrainSummary {
  id: string;
  numberLabel: string;
  displayName: string;
  color: string;
  darkColor: string;
  softBg: string;
  textOnColor: string;
  emblem: EmblemShape;
  isPair: boolean;
  memberNames: string[];
  stationId: string;
  currentDestinationId: string;
  currentDestinationLabel: string;
  score: number;
  deliveriesCompleted: number;
  passContributionsCount: number;
  priorityRank: number; // 1 = highest construction priority this round
  hasPriorityBoost: boolean;
  isReady: boolean;
  connectedCount: number;
}

export interface TutorialSyncState {
  active: boolean;
  stepIdx: number;
  beatIdx: number;
}

export interface PublicBoardView {
  relayLobby?: boolean;
  /** 대기실에서 고른 진행 방식. true = 턴제, false = 실시간 운행 */
  relayTurns?: boolean;
  relay?: import('./relay.js').RelayPublic;
  viewKind: 'public';
  roomCode: string;
  modeId: 'junction';
  phase: JunctionPhase;
  isPractice: boolean;
  round: number;
  totalRounds: number;
  timerRemainingSec: number;
  phaseDurationSec: number;
  /** Host epoch timestamp (ms) when current phase timer expires, or null when paused/idle */
  timerEndsAt?: number | null;
  paused: boolean;
  hotspotActive: boolean;
  hotspotEdgeIds: string[];
  pairingMode: PairingMode;
  csvPackName: string;
  csvQuestionCount: number;
  /** Synced teacher-controlled classroom display briefing overlay (skippable anytime) */
  tutorialSync?: TutorialSyncState;
  /** 교사가 고른 게임 설정(맵 변형·물음표 상자·비밀 미션·단계 시간) */
  settings?: JunctionGameSettings;
  map: JunctionMapState;
  trains: PublicTrainSummary[];
  /** Only voluntarily broadcasted map postings */
  publicPostings: PublicPosting[];
  lastResolution: PublicResolutionSummary | null;
  /**
   * 대기실(LOBBY)에서만 채우는 입장 학생 이름 목록. 전광판이 입장 순서대로 이름 칩을 띄운다.
   * PIN 등 비공개 정보는 담지 않는다. 게임이 시작되면 빈 배열이다.
   */
  lobbyRoster?: Array<{ id: string; name: string; connected: boolean; isBot: boolean }>;
  /**
   * 게임 중(LOBBY 밖)에만 채우는 사람 학생 접속 상태. 전광판 QR 독이 끊긴 학생을 알린다.
   * 봇·퇴장 학생은 빼고, PIN 등 비공개 정보는 담지 않는다.
   */
  presence?: Array<{ id: string; name: string; connected: boolean; trainNumber: string | null }>;
  topMissedQuestions: QuizMistakeStat[];
  leaderboard: Array<{
    rank: number;
    trainId: string;
    numberLabel: string;
    displayName: string;
    color: string;
    score: number;
    deliveriesCompleted: number;
    passContributionsCount: number;
    finalCreditBonus: number;
  }>;
}

/**
 * ============================================================================
 * STRICTLY SCOPED STUDENT PRIVATE PROJECTION (Individual Student Mobile)
 * Guarantee: Includes ONLY this student's own wallet, escrows, own 1:1 offers,
 * own next destination (if unlocked), and own private settlement receipt.
 * ============================================================================
 */
export interface StudentPrivateView {
  relay?: import('./relay.js').RelayPrivate;
  viewKind: 'student';
  publicBoard: PublicBoardView;
  me: {
    playerId: string;
    playerName: string;
    pin: string;
    trainId: string | null;
    role: TrainRole;
    partnerName: string | null;
    partnerConnected: boolean;
    canEditRouteAndBuild: boolean;
    canEditOffersAndPass: boolean;
    partnerTakeoverAllowed: boolean;
    /** Seconds remaining until automatic offline takeover activates (null if connected or already active) */
    partnerTakeoverCountdownSec?: number | null;
    isSpectator?: boolean;
  };
  myTrain: {
    id: string;
    numberLabel: string;
    displayName: string;
    color: string;
    textOnColor: string;
    stationId: string;
    currentDestinationId: string;
    currentDestinationLabel: string;
    nextDestinationPreview: { stationId: string; label: string } | null;
    walletAvailable: number;
    walletReserved: number;
    walletTotal: number;
    activePaidEscrowCount: number;
    maxPaidEscrowCount: number;
    hasPriorityBoost: boolean;
    score: number;
    deliveriesCompleted: number;
    draft: TrainDraft;
    /** Live route warnings before deadline */
    routeRiskWarnings: Array<{
      edgeId: string;
      ownerLabel: string;
      reason: string;
    }>;
  } | null;
  myQuiz: {
    questions: QuizQuestionPublicForStudent[];
    attempts: QuizAttemptRecord[];
    myCorrectCount: number;
    teamCorrectCount: number;
    isPair: boolean;
    currentTier: 0 | 1 | 2 | 3;
    rewardChoice: TrainQuizState['rewardChoice'];
    rewardApplied: boolean;
  } | null;
  /** Strictly filtered to offers involving myTrainId ONLY */
  myOffers: PrivateOffer[];
  myReceipt: PrivateSettlementReceipt | null;
  /** 물음표 상자 보너스 문제(퀴즈 단계에만, 정답은 빼고) */
  myBonusQuiz?: {
    question: QuizQuestionPublicForStudent;
    answered: boolean;
    correct: boolean | null;
  } | null;
  /** 내 열차만 보는 비밀 미션 */
  mySecretMission?: SecretMissionState | null;
  /** 숨은 동전을 이미 찾았는지 */
  secretCoinFound?: boolean;
}

/**
 * ============================================================================
 * TEACHER CONTROL PROJECTION (Host Console)
 * Includes operational controls, PIN list, readiness, bot controls, audit log,
 * and quiz error stats. Never leaks private offers onto the public display.
 * ============================================================================
 */
export interface TeacherControlView {
  viewKind: 'teacher';
  publicBoard: PublicBoardView;
  hostToken: string;
  participants: Array<
    RoomParticipant & {
      trainId: string | null;
      trainNumber: string | null;
      role: TrainRole;
      quizAnswered: number;
      quizCorrect: number;
    }
  >;
  trainOps: Array<{
    trainId: string;
    numberLabel: string;
    displayName: string;
    color: string;
    credits: number;
    score: number;
    deliveriesCompleted: number;
    partnerTakeoverEnabled: boolean;
    hasDraftRoute: boolean;
    hasBuildChoice: boolean;
    hasPassChoice: boolean;
  }>;
  adjustmentLogs: TeacherAdjustmentLog[];
  csvStats: {
    packName: string;
    totalQuestions: number;
    categories: string[];
    questionReuseActive?: boolean;
  };
}
