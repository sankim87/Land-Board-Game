// ============================================================================
// 컬러 아틀라스 게임 진행 엔진 (교사 호스트 권위, 이슈 #8 B-1).
// - 학생 기기는 행동(action)만 보낸다. 판정·점수는 이 모듈만 계산한다.
// - 공개 상태(projectPublic)와 학생 비밀 상태(projectPrivate)를 분리한다 (이슈 #8 B-2).
// - 시간은 모두 호스트 시계(ms) 기준이다 (이슈 #8 B-3).
// ============================================================================
import type { CsvQuestion, DifficultyLevel } from '../../../platform/plugin.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { generateAtlasBoard } from '../shared/hexGrid.js';
import { TEAM_PALETTES, TERRAIN_META } from '../shared/themeTokens.js';
import {
  INK_TRAP_COST,
  SHIELD_COST,
  calculateLandmarkRouteBonus,
  calculateTeamScore,
  distributeCrystalBonus,
  getLegalCaptureTargets,
  minInvestFor,
  placeTacticalDefense,
  resolvePhase3Round,
} from './boardResolver.js';
import { getNeighbors } from '../shared/hexGrid.js';

import { routeChange, type RouteChange } from './routes.js';
import { buildRevealSteps, openSteps, revealStepAt, revealedSoFar, type DuelSide, type RevealCapture, type RevealDuel, type RevealHold, type RevealStep } from './revealStage.js';
export type { RevealDuel, RevealStep } from './revealStage.js';
export type { RouteChange } from './routes.js';
export type { Meteor, RevealMeteor } from './meteor.js';
export type { BagTool, CardKind, DeviceKind, ToolKind, ToolOffer } from './toolbag.js';
import { BAG_SIZE, DEVICE_REWARD, LAST_BOX_POINTS, TOOLS, drawTools, isDevice, type BagTool, type CardKind, type DeviceKind, type ToolKind, type ToolOffer } from './toolbag.js';
import { BIT_POINTS, STAR_POINTS, meteorGoal, meteorRound, pickBits, pickSpots, pickStar, teamDistances, type Meteor, type RevealMeteor } from './meteor.js';

export type AtlasPhase = 'LOBBY' | 'CHARGE' | 'DEPLOY' | 'LIGHTNING' | 'REVEAL' | 'RESULT';
export type DeployAction = 'CAPTURE' | 'SHIELD' | 'INK_TRAP';
export type TeamId = string;

export const PHASE_SECONDS: Record<AtlasPhase, number> = {
  LOBBY: 0,
  CHARGE: 75,
  DEPLOY: 50,
  LIGHTNING: 15,
  REVEAL: 25,
  RESULT: 0,
};

export const QUIZ_REWARD: Record<DifficultyLevel, number> = { easy: 10, medium: 15, hard: 25 };
export const COMBO_BONUS = 10;
export const WRONG_COOLDOWN_MS = 3000;
export const MAX_ROUNDS = 5;
/** 교사가 고를 수 있는 라운드 수 (로비·진행 중 모두). 3 미만이면 언더독 상자·외교가 열리지 않는다. */
export const ROUND_MIN = 3;
export const ROUND_MAX = 12;
/** 단계 시간 배율: 퀴즈 충전·비밀 출격 시간에 곱한다. */
export type TimePace = 'short' | 'normal' | 'long';
export const PACE_SCALE: Record<TimePace, number> = { short: 0.75, normal: 1, long: 1.5 };
export const PACE_LABEL: Record<TimePace, string> = { short: '빠르게', normal: '보통', long: '여유 있게' };

// 보물 상자: 처음 점령한 팀이 연다. 도구 2개 중 1개를 골라 팀 가방에 넣고, 마지막 라운드에는 팀 점수를 받는다.
export type TreasureKind = 'TOOL' | 'POINTS';

// 학생 폰 비밀 기믹 (공개 화면에는 나오지 않는다)
/** 황금 붓: 한 판에 한 번, 정해진 라운드의 퀴즈 충전 중 폰 구석에 잠깐 반짝인다. 누르면 물감 +8 */
export const SECRET_BRUSH_PAINT = 8;
/** 행운 문제: 정답을 맞혔을 때 낮은 확률로 몰래 +5 (한 판 최대 2번) */
export const SECRET_LUCKY_PAINT = 5;
export const SECRET_LUCKY_CHANCE = 0.08;
export const SECRET_LUCKY_MAX = 2;
/**
 * 승자 투표: 번개 승부에서 이길 팀을 맞히면 다음 라운드 시작 때 물감 +10 (쉬움 문제 1개).
 * 개인 MVP 점수도 +5라서 다음 라운드가 없는 마지막 라운드에도 고를 이유가 있다. 팀 점수와 승부에는 영향이 없다.
 */
export const GUESS_PAINT = 10;
export const GUESS_MVP = 5;
export const MIN_PLAYERS = 1;
/** 교사가 시간을 줄여도 이만큼은 남긴다 (학생이 방금 고른 답을 보낼 시간). */
export const MIN_LEFT_MS = 5000;

/** 한 게임에서 쓰는 최대 문항 수. 문제팩이 더 크면 앞에서부터 이만큼만 쓴다. */
export const MAX_QUESTIONS = 90;
/** 출제 가중치: 내가 본 횟수 1번마다 확률을 이만큼 나눈다 (1 / (1 + k·본 횟수)). */
export const SEEN_PENALTY_SELF = 3;
/** 출제 가중치: 반 전체가 받은 횟수 1번마다 (다른 친구가 본 문제도 조금 덜 나온다). */
export const SEEN_PENALTY_CLASS = 0.25;

/** 물감 부자 상점: 물감이 이만큼 이상일 때만 열린다. */
export const RICH_THRESHOLD = 60;
/** 정찰 망원경 값 (비밀 출격 때 다른 팀 1곳의 등록 칸을 몰래 본다, 라운드 1번). */
export const SCOUT_COST = 30;
/** 물감 후원 값 (팀에서 물감이 가장 적은 친구에게 그대로 보낸다, 라운드 1번). */
export const GIFT_AMOUNT = 30;

// ---------------------------------------------------------------------------
// 이슈 #1 시스템 보강 (2026-12-09): 보급 드론 · 팀 SOS · 비밀 미션 · 현상금 · 언더독 상자 · 공개 외교
// ---------------------------------------------------------------------------
/** 보급 드론: 20초 기다리면 물감 +15. 라운드당 2번까지. 드론이 나가 있는 동안은 퀴즈를 고를 수 없다. */
export const DRONE_MS = 20_000;
export const DRONE_REWARD = 15;
export const DRONE_MAX_PER_ROUND = 2;
/** 현상금: 직전 라운드 단독 1등 팀의 땅을 빼앗으면 팀 누적 점수 +15 (황금 수도는 +30). */
export const BOUNTY_TILE = 15;
export const BOUNTY_CAPITAL = 30;
/** 공개 외교 배지는 3라운드부터. 팀당 라운드 1번. */
export const DIPLOMACY_FROM_ROUND = 3;
/** 언더독 상자: 3·4라운드 시작 때 하위 2팀이 급행 점프와 물감 폭탄 중 1개를 고른다 (마지막 라운드는 주지 않음). */
export const UNDERDOG_FROM_ROUND = 3;
/**
 * 지원 물감: 가장 인원이 많은 팀보다 부족한 1명당 매 라운드 시작 때 팀에 주는 물감 (팀원이 나눠 받는다).
 * 1명이 한 라운드에 버는 물감(모의 대전 평균 약 55)에 맞췄고, 2~6명으로 나눠떨어진다.
 */
export const SUPPORT_PAINT_PER_MISSING = 60;

/** 지원 물감 지급 기록. shares는 학생 id별로 실제 받은 양이다. */
export interface SupportGrant {
  round: number;
  teams: Array<{ teamId: TeamId; missing: number; total: number; shares: Record<string, number> }>;
}

/**
 * 번짐: 점령 출격에 물감 20을 더 쓰면, 고른 칸과 맞닿은 빈 땅 1칸에도 함께 출격한다 (한 사람이 라운드에 1번).
 * 자유롭게 나누면 물감을 모으는 작전이 사라져서(모의 대전), 빈 땅 1칸으로 제한하고 값을 정해 두었다.
 */
export const SPREAD_COST = 20;

export type MissionId = 'LAND2' | 'COOP2' | 'QUIZ6' | 'TACTIC1' | 'BOUNTY1' | 'FINISHER1';

export const MISSIONS: Record<MissionId, { title: string; text: string; reward: number }> = {
  LAND2: { title: '개척자', text: '초원이나 랜드마크를 직접 2번 점령하기', reward: 30 },
  COOP2: { title: '단짝 출격', text: '팀원과 같은 칸에 2번 함께 출격하기', reward: 30 },
  QUIZ6: { title: '지식 수집가', text: '퀴즈 6개 맞히기 또는 보급 드론 2번 보내기', reward: 30 },
  TACTIC1: { title: '숨은 설계자', text: '내 방어 코팅이나 먹물 함정을 1번 발동시키기', reward: 30 },
  BOUNTY1: { title: '현상금 사냥꾼', text: '1등 팀의 땅을 1번 빼앗기', reward: 40 },
  FINISHER1: { title: '마무리 한 칸', text: '포위나 랜드마크 노선을 완성하는 마지막 칸 칠하기', reward: 40 },
};
export const MISSION_ORDER: MissionId[] = ['LAND2', 'COOP2', 'QUIZ6', 'TACTIC1', 'BOUNTY1', 'FINISHER1'];

export interface PlayerStats {
  captures: number;
  landCaptures: number;
  reversals: number;
  coop: number;
  drones: number;
  trapHits: number;
  shieldBlocks: number;
  bountyTakes: number;
  anchors: number;
  lightningWins: number;
  /** 번개 승부의 이길 팀을 맞힌 횟수 */
  guessHits: number;
  diplomacy: number;
  /** 몰래 찾은 비밀 기믹 수 (황금 붓·행운 문제·숨은 엠블럼) */
  secrets: number;
}
const emptyStats = (): PlayerStats => ({
  captures: 0,
  landCaptures: 0,
  reversals: 0,
  coop: 0,
  drones: 0,
  trapHits: 0,
  shieldBlocks: 0,
  bountyTakes: 0,
  anchors: 0,
  lightningWins: 0,
  guessHits: 0,
  diplomacy: 0,
  secrets: 0,
});

export interface PlayerSecret {
  /** 황금 붓이 나타나는 라운드 (0이면 없음) */
  brushRound: number;
  /** 폰 화면에서 붓이 숨는 자리 0~5 */
  brushSpot: number;
  brushFound: boolean;
  lucky: number;
  /** 팀 엠블럼 7번 연타 이스터에그 */
  tapFound: boolean;
}

export type DiplomacySignal =
  | { kind: 'TARGET'; tileKey: string; byName: string }
  | { kind: 'PEACE'; teamId: TeamId; byName: string };

export interface ToolNote {
  kind: DeviceKind;
  tileLabel: string;
  /** WORKED: 작동함 · BACK: 가방으로 돌아옴 · KEPT: 놓지 못해 가방에 남음 · GONE: 사라짐 */
  result: 'WORKED' | 'BACK' | 'KEPT' | 'GONE';
  text: string;
}

export interface RoundReceipt {
  round: number;
  action: DeployAction | null;
  tileLabel: string | null;
  ok: boolean;
  headline: string;
  detail: string;
  paintSpent: number;
  paintLeft: number;
  carryNext: number;
  card: CardKind | null;
  /** 내가 놓은 코팅·함정의 소식. 놓은 라운드가 지난 뒤에 올 수도 있다. */
  tools?: ToolNote[];
  /** 번짐 칸의 결과 */
  spread?: { tileLabel: string; ok: boolean } | null;
}

export interface AtlasTile {
  key: string;
  q: number;
  r: number;
  label: string;
  terrain: string;
  ownerTeamId: TeamId | null;
  isBase: boolean;
  shield: { teamId: TeamId; expiresAfterRound: number; placedBy?: string; returned?: boolean } | null;
  inkTrap: { teamId: TeamId; expiresAfterRound: number; placedBy?: string; returned?: boolean } | null;
  firstCaptured: boolean;
  /** 아직 열리지 않은 보물 상자 */
  treasure?: boolean;
}

export interface AskedQuestion {
  id: string;
  question: string;
  choices: string[];
  difficulty: DifficultyLevel;
  category?: string;
  gold?: boolean;
}

export interface PlayerDeployment {
  tileKey: string;
  action: DeployAction;
  paint: number;
  gateQuestionId: string | null;
  gateCorrect: boolean | null;
  updatedAt: number;
  /** 가방에서 꺼낸 급행 점프·물감 폭탄 (점령 출격에만). */
  card?: CardKind | null;
  /** 번짐으로 함께 칠할 빈 땅 (점령 출격에만). paint와 별도로 SPREAD_COST를 쓴다. */
  spread?: string | null;
}

export interface AtlasPlayer {
  id: string;
  name: string;
  teamId: TeamId;
  isBot: boolean;
  connected: boolean;
  paint: number;
  streak: number;
  cooldownUntil: number;
  currentQuestionId: string | null;
  currentDifficulty: DifficultyLevel | null;
  lastResult: { correct: boolean; gained: number; answer: string; explanation?: string; at: number; secret?: 'LUCKY' | 'BRUSH' } | null;
  correct: number;
  wrong: number;
  paintEarned: number;
  deployment: PlayerDeployment | null;
  lightningQuestionId: string | null;
  lightningCorrect: boolean | null;
  seenQuestionIds: string[];
  /** 라운드 안 관문 퀴즈 결과 (타일별 1회). 출격을 취소해도 남아 재시도를 막는다. */
  gateResults: Record<string, { questionId: string | null; correct: boolean | null }>;
  botNextAt: number;
  // ----- 시스템 보강 (옛 저장본에는 없을 수 있다 → normalize()가 채운다)
  droneUntil: number | null;
  dronesThisRound: number;
  sosRound: number;
  sosHidden: { questionId: string; hidden: string[] } | null;
  /** 문제별로 내가 받은 횟수 (가중 랜덤 출제용) */
  seenCounts?: Record<string, number>;
  /** 이번 라운드에 받은 문제. 관문·번개 퀴즈로 다시 내지 않는다. */
  roundSeen?: string[];
  /** 물감 부자 상점: 이번 라운드 망원경 결과 / 후원한 라운드 */
  scout?: ScoutReport | null;
  giftRound?: number;
  mission: { id: MissionId; done: boolean; doneRound: number | null } | null;
  stats: PlayerStats;
  receipt: RoundReceipt | null;
  secret: PlayerSecret;
  /** 번개 퀴즈를 풀지 않는 학생이 고른 대결 승자 */
  guess?: TeamId | null;
  /** 이번 판정에서 승자를 맞혔는지. 보상은 다음 라운드 시작 때 준다 (물감이 먼저 늘면 결과가 새어 나간다). */
  guessHit?: boolean;
  /** 이번 라운드 시작 때 받은 투표 보상 */
  guessBonus?: number;
  /** 가방에서 꺼내 놓을 코팅·함정. 출격과 따로 등록한다. */
  bagPlace?: { kind: DeviceKind; tileKey: string } | null;
  /** 이번 판정에서 작동한 내 장치 수. 보상은 다음 라운드 시작 때 준다. */
  deviceHits?: number;
  /** 이번 라운드 시작 때 받은 장치 보상 */
  deviceBonus?: number;
}

/** 번개 퀴즈 동안 전광판과 관전자가 함께 보는 대표 대결 */
export interface LightningDuel {
  key: string;
  label: string;
  teams: TeamId[];
  /** 팀별 출격 인원 (teams와 같은 순서). 투표의 단서다. 건 물감은 비밀로 둔다. */
  members?: number[];
  owner?: TeamId | null;
}

export interface ScoutReport {
  round: number;
  teamId: TeamId;
  /** 그 팀이 산 순간까지 등록한 출격 칸 (행동 종류는 숨긴다) */
  tiles: Array<{ tileKey: string; label: string; count: number }>;
  at: number;
}

export interface TeamScore {
  tilePoints: number;
  routeBonus: number;
  encircleBonus: number;
  bountyBonus: number;
  /** 별조각 점수. 옛 저장본에는 없다. */
  starBonus?: number;
  /** 마지막 라운드에 연 상자 점수. 옛 저장본에는 없다. */
  boxBonus?: number;
  total: number;
  tiles: number;
}

export interface RevealSummary {
  round: number;
  lines: string[];
  events: any[];
  clashes?: { key: string; teams: TeamId[] }[];
  capturedKeys: string[];
  flippedKeys: string[];
  anchorKeys: string[];
  spotlight?: { anchor: string; flipped: string[] };
  routeGains: Record<TeamId, number>;
  /** 팀마다 이번 판정으로 노선이 어떻게 바뀌었는지. 옛 저장본에는 없다. */
  routes?: Record<TeamId, RouteChange>;
  bountyGains?: Record<TeamId, number>;
  missionsCompleted?: number;
  /** 이번 판정에서 작동한 코팅·함정 */
  devices?: Array<{ teamId: TeamId; kind: DeviceKind; label: string }>;
  treasures?: Array<{ tileKey: string; label: string; teamId: TeamId; kind: TreasureKind; title: string }>;
  /** 결과를 공개하는 장면 순서. 옛 저장본에는 없다 (그때는 한꺼번에 공개한다). */
  steps?: RevealStep[];
}

export interface AtlasState {
  v: 1;
  phase: AtlasPhase;
  round: number;
  maxRounds: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  teamCount: number;
  teams: Array<(typeof TEAM_PALETTES)[number]>;
  tiles: Record<string, AtlasTile>;
  radius: number;
  players: Record<string, AtlasPlayer>;
  scores: Record<TeamId, TeamScore>;
  routeTotals: Record<TeamId, number>;
  encircleTotals: Record<TeamId, number>;
  prevRanks: Record<TeamId, number>;
  crystalOffsets: Record<TeamId, number>;
  questions: CsvQuestion[];
  mistakes: Record<string, { attempts: number; wrong: number }>;
  lastReveal: RevealSummary | null;
  log: Array<{ at: number; round: number; text: string }>;
  seq: number;
  // ----- 시스템 보강 (옛 저장본에는 없을 수 있다 → normalize()가 채운다)
  bountyTotals: Record<TeamId, number>;
  bags: Record<TeamId, BagTool[]>;
  /** 아직 고르지 않은 상자 */
  offers: ToolOffer[];
  boxTotals?: Record<TeamId, number>;
  diplomacy: Record<TeamId, DiplomacySignal | null>;
  lastCrate: { round: number; teamIds: TeamId[] } | null;
  /** 이번 라운드 시작 때 나눠 준 지원 물감 (받은 팀이 없으면 null) */
  lastSupport: SupportGrant | null;
  sosPings: Record<TeamId, { name: string; at: number } | null>;
  /** 일시정지를 누른 호스트 시각 (드론 시간 보정용) */
  pausedAt?: number | null;
  /** 단계 시간 배율 (교사 설정) */
  pace: TimePace;
  /** 이번 판 섬의 호수 칸 (육지가 아님) */
  lakes: string[];
  /** 이번 판 보드 출처: random(공정성 통과 랜덤) · symmetric(고정표 회전) · fixed */
  layoutSource: string;
  /** 리빌 무대: 시작 시각 · 지금 장면 · 아직 공개하지 않은 판정 전 모습 */
  revealAt?: number;
  revealStep?: number;
  revealHold?: RevealHold | null;
  duel?: LightningDuel | null;
  /** 이번 충전 시간에 학급 전체가 맞힌 문제 수 */
  roundSolved?: number;
  /** 운석 경보를 쓸지 (교사 설정) */
  meteorOn?: boolean;
  /** 이번 게임의 운석. 경보가 울리기 전이면 null. */
  meteor?: Meteor | null;
  starTotals?: Record<TeamId, number>;
}

// ---------------------------------------------------------------------------
// 공개·비밀 투영 타입
// ---------------------------------------------------------------------------
export interface PublicTile {
  key: string;
  q: number;
  r: number;
  label: string;
  terrain: string;
  owner: TeamId | null;
  base: boolean;
  shield: boolean;
  treasure: boolean;
}

export interface AtlasPublicView {
  game: 'color-atlas';
  phase: AtlasPhase;
  round: number;
  maxRounds: number;
  timerEndsAt: number | null;
  /** 멈췄을 때만 남은 초. 진행 중에는 timerEndsAt으로 기기에서 직접 센다 (매 초 쓰기 방지). */
  pausedRemainingSec: number | null;
  paused: boolean;
  radius: number;
  tiles: PublicTile[];
  /** 호수 칸 (보드 안쪽의 빈 칸) */
  lakes: string[];
  pace: TimePace;
  roundMin: number;
  roundMax: number;
  teams: Array<{
    id: TeamId;
    name: string;
    main: string;
    header: string;
    headerText: string;
    border: string;
    score: TeamScore;
    rank: number;
    members: Array<{ id: string; name: string; connected: boolean; isBot: boolean }>;
    readyCount: number;
    /** 가방에 든 도구 수. 무엇인지는 우리 팀만 안다. */
    tools: number;
    /** 이 팀에서 비밀 미션을 달성한 학생 수 (누가 무엇을 했는지는 숨긴다) */
    missionsDone: number;
    diplomacy: DiplomacySignal | null;
  }>;
  /** 현상금이 걸린 팀 (직전 라운드 단독 1등). 블라인드 구간에는 null. */
  bountyTeamId: TeamId | null;
  bountyActive: boolean;
  diplomacyOpen: boolean;
  lastCrate: { round: number; teamIds: TeamId[] } | null;
  /** 이번 라운드 지원 물감 (팀별 부족 인원과 팀 합계) */
  lastSupport: { round: number; teams: Array<{ teamId: TeamId; missing: number; total: number }> } | null;
  lastReveal: RevealSummary | null;
  /** 리빌에서 지금 보여 줄 장면 (lastReveal.steps의 번호) */
  revealStep: number;
  duel: LightningDuel | null;
  /** 지금까지 승자를 고른 학생 수와 고를 수 있는 학생 수. 어느 팀에 몰렸는지는 승부 장면에서 공개한다. */
  duelVotes: { voted: number; total: number } | null;
  /** 충전 시간에 학급 전체가 맞힌 문제 수. 팀별 수는 물감 양을 드러내므로 보내지 않는다. */
  classSolved: number | null;
  meteorOn: boolean;
  /** 진행 중인 운석. 경보 전이거나 별조각 점수까지 끝났으면 null. */
  meteor: PublicMeteor | null;
  log: Array<{ round: number; text: string }>;
  feverRound: boolean;
  blindRanking: boolean;
  awards: AtlasAwards | null;
  playerCount: number;
  /** 이번 게임 문제 수 (최대 MAX_QUESTIONS) */
  questionCount: number;
  seq: number;
}

export interface PublicMeteor {
  round: number;
  goal: number;
  solved: number;
  /** 학급이 목표를 채워 운석이 부서졌는지 */
  broken: boolean;
  /** 그림자 칸. 운석 장면까지 남아 있고, 막았으면 비어 있다. */
  spots: string[][];
  star: string | null;
  /** 작은 별이 떨어진 칸 */
  bits: string[];
}

export interface ClassAward {
  id: 'reversal' | 'trap' | 'quiz' | 'partner' | 'diplomat' | 'guardian' | 'explorer';
  title: string;
  name: string;
  teamId: TeamId;
  value: string;
}

export interface AtlasAwards {
  winnerTeamId: TeamId | null;
  mvp: { name: string; teamId: TeamId; correct: number } | null;
  topEarner: { name: string; teamId: TeamId; earned: number } | null;
  hardestQuestions: Array<{ question: string; answer: string; wrongRate: number; attempts: number }>;
  /** 개인 종합 MVP TOP 3: 기여 점수 + 비밀 미션 + 팀 순위 가산점(1위 +30 / 2위 +20 / 3위 +10) */
  mvpTop3: Array<{ name: string; teamId: TeamId; score: number; mission: boolean }>;
  /** 학급 명장면 어워드 6종 (해당 기록이 0이면 빠진다) */
  classAwards: ClassAward[];
}

export interface AtlasPrivateView {
  me: {
    id: string;
    name: string;
    teamId: TeamId;
    paint: number;
    streak: number;
    cooldownUntil: number;
    correct: number;
    wrong: number;
  };
  question: AskedQuestion | null;
  lastResult: AtlasPlayer['lastResult'];
  deployment: (PlayerDeployment & { gateQuestion: AskedQuestion | null }) | null;
  teammates: Array<{ id: string; name: string; deployment: { tileKey: string; action: DeployAction; paint: number; spread?: string | null } | null; bagPlace?: { kind: DeviceKind; tileKey: string } | null }>;
  teamTrapKeys: string[];
  legal: { CAPTURE: string[]; SHIELD: string[]; INK_TRAP: string[] };
  lightningQuestion: AskedQuestion | null;
  lightningAnswered: boolean;
  /** 관전자가 고른 승자. guessOpen이면 지금 고를 수 있다. */
  guess: TeamId | null;
  guessOpen: boolean;
  /** 이번 라운드 시작 때 투표 보상으로 받은 물감 */
  guessBonus: number;
  minInvest: Record<string, number>;
  /** 급행 점프 카드로 갈 수 있는 칸 (2칸 거리 포함) */
  expressTargets: string[];
  /** 출격할 칸마다 번짐으로 함께 칠할 수 있는 빈 땅. 비밀 출격 때만 채운다. */
  spreadTargets: Record<string, string[]>;
  /** 출격을 확정하면 관문 퀴즈가 나오는 칸 (이번 라운드에 이미 푼 칸은 빠진다) */
  gateKeys: string[];
  /** 우리 팀 가방 */
  bag: BagTool[];
  bagPlace: { kind: DeviceKind; tileKey: string } | null;
  /** 지금 내가 고를 수 있는 상자. 없으면 null. */
  offer: { id: string; tools: ToolKind[]; from: ToolOffer['from'] } | null;
  /** 다른 팀원이 상자를 고르는 중이면 그 이름 */
  offerWaiting: string | null;
  /** 이번 라운드 시작 때 내 장치가 벌어 온 물감 */
  deviceBonus: number;
  /** 이번 라운드 시작 때 내가 받은 지원 물감. 받지 않았으면 null. */
  support: { missing: number; amount: number } | null;
  /** 이번 라운드에 가방의 도구를 쓰기로 한 다른 팀원 */
  toolReservedBy: string | null;
  drone: { flying: boolean; usedThisRound: number; max: number };
  sos: { usedThisRound: boolean; teamPing: { name: string; at: number } | null };
  mission: { id: MissionId; title: string; text: string; reward: number; done: boolean; progress: string } | null;
  diplomacy: { open: boolean; mine: DiplomacySignal | null };
  receipt: RoundReceipt | null;
  stats: PlayerStats;
  /** 학생 폰 비밀 기믹 (본인만 본다) */
  secret: { brushSpot: number | null; found: number; explorer: boolean };
  /** 물감 부자 상점 (물감 RICH_THRESHOLD 이상일 때 열림) */
  rich: {
    open: boolean;
    threshold: number;
    scoutCost: number;
    giftAmount: number;
    scoutUsed: boolean;
    giftUsed: boolean;
    /** 후원받을 친구 (팀에서 물감이 가장 적은 사람) */
    giftTo: string | null;
    giftToId: string | null;
    scout: ScoutReport | null;
  };
}

export type AtlasAction =
  | { type: 'quiz:pick'; difficulty: DifficultyLevel }
  | { type: 'quiz:answer'; questionId: string; answer: string }
  | { type: 'deploy:set'; tileKey: string; action: DeployAction; paint: number; card?: CardKind | null; spread?: string | null }
  /** 상자에서 도구 고르기. tool이 null이면 받지 않는다. drop은 가방이 가득 찼을 때 버릴 칸 번호다. */
  | { type: 'tool:pick'; offerId: string; tool: ToolKind | null; drop?: number; dropKind?: ToolKind; dropReturned?: boolean }
  | { type: 'tool:place'; kind: DeviceKind; tileKey: string }
  | { type: 'tool:clear' }
  | { type: 'deploy:gate'; answer: string }
  | { type: 'deploy:clear' }
  | { type: 'lightning:answer'; answer: string }
  | { type: 'lightning:guess'; teamId: TeamId }
  | { type: 'drone:send' }
  | { type: 'quiz:sos' }
  | { type: 'diplo:set'; kind: 'TARGET'; tileKey: string }
  | { type: 'diplo:set'; kind: 'PEACE'; teamId: TeamId }
  | { type: 'secret:brush' }
  | { type: 'secret:tap' }
  | { type: 'rich:scout'; teamId: TeamId }
  | { type: 'rich:gift'; recipientId?: string };

export type ActionResult = { ok: true; notice?: string } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// 유틸
// ---------------------------------------------------------------------------
const tileMap = (s: AtlasState) => new Map(Object.entries(s.tiles)) as Map<string, AtlasTile>;
const playersOf = (s: AtlasState, teamId: TeamId) => Object.values(s.players).filter((p) => p.teamId === teamId);
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

function pushLog(s: AtlasState, now: number, text: string) {
  s.log.unshift({ at: now, round: s.round, text });
  if (s.log.length > 40) s.log.length = 40;
}

/** 문자열 해시 (FNV-1a). 보기 섞기 순서를 같은 출제 동안 고정하는 데 쓴다. */
function hashStr(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** OX 문제는 O·X 순서를 그대로 둔다. */
function isOxChoices(choices: string[]) {
  return choices.length === 2 && choices.every((c) => /^[OX○×]$/i.test(c.trim()));
}

/**
 * 보기를 섞는다. 같은 시드면 항상 같은 순서라서 상태가 다시 전송돼도 보기가 흔들리지 않는다.
 * 시드는 (학생 id, 문제 id, 그 학생이 이 문제를 받은 횟수)라서 다시 받으면 순서가 바뀐다.
 */
export function shuffleChoices(choices: string[], seed: string): string[] {
  if (choices.length < 2 || isOxChoices(choices)) return choices.slice();
  let x = hashStr(seed) || 1;
  const next = () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
  const out = choices.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function ask(q: CsvQuestion, seed?: string): AskedQuestion {
  const raw = q.choices?.length ? q.choices : [];
  const choices = seed ? shuffleChoices(raw, seed) : raw.slice();
  return {
    id: q.id,
    question: q.question,
    choices,
    difficulty: q.difficulty,
    category: q.category,
    gold: q.bonus === 'GOLD',
  };
}

/** 반 전체가 문제를 받은 횟수 */
function classSeen(s: AtlasState): Record<string, number> {
  const m: Record<string, number> = {};
  for (const pl of Object.values(s.players)) for (const [id, n] of Object.entries(pl.seenCounts ?? {})) m[id] = (m[id] ?? 0) + n;
  return m;
}

/**
 * 가중 랜덤 출제.
 * 1. 고른 난이도 문제에서 뽑는다 (없으면 전체).
 * 2. 내가 본 횟수가 많을수록, 반 전체가 많이 받은 문제일수록 확률이 낮다.
 * 3. 방금 받은 문제 3개는 다른 문제가 있으면 다시 나오지 않는다.
 */
export function pickQuestion(s: AtlasState, p: AtlasPlayer, difficulty: DifficultyLevel | null, rng: () => number): CsvQuestion | null {
  if (s.questions.length === 0) return null;
  const pool = s.questions.filter((q) => (!difficulty || q.difficulty === difficulty));
  const base = pool.length ? pool : s.questions;
  return weighted(s, p, withoutRecent(base, p), rng);
}

/**
 * 관문·번개 퀴즈 출제. 충전 시간에 풀던 문제가 출격 뒤에 다시 뜨지 않게 한다.
 * 어려움 문제가 4개뿐인 문제팩에서는 같은 난이도만 고집하면 방금 푼 문제가 또 나온다.
 * 1. 같은 난이도에서 한 번도 안 받은 문제 → 2. 같은 난이도에서 이번 라운드에 안 받은 문제
 * → 3. 다른 난이도에서 이번 라운드에 안 받은 문제 → 4. 그래도 없으면 평소 출제.
 */
export function pickFreshQuestion(s: AtlasState, p: AtlasPlayer, difficulty: DifficultyLevel, rng: () => number): CsvQuestion | null {
  const thisRound = new Set(p.roundSeen ?? []);
  const same = s.questions.filter((q) => q.difficulty === difficulty);
  const tiers = [
    same.filter((q) => !thisRound.has(q.id) && !p.seenCounts?.[q.id]),
    same.filter((q) => !thisRound.has(q.id)),
    s.questions.filter((q) => !thisRound.has(q.id)),
  ];
  const from = tiers.find((t) => t.length);
  return from ? weighted(s, p, from, rng) : pickQuestion(s, p, difficulty, rng);
}

function withoutRecent(base: CsvQuestion[], p: AtlasPlayer): CsvQuestion[] {
  // 작은 CSV도 직전 문제는 피하도록 오래된 기록부터 하나씩 풀어 준다.
  for (let n = Math.min(3, p.seenQuestionIds.length); n > 0; n--) {
    const recent = new Set(p.seenQuestionIds.slice(-n));
    const candidates = base.filter((q) => !recent.has(q.id));
    if (candidates.length) return candidates;
  }
  return base;
}

function weighted(s: AtlasState, p: AtlasPlayer, from: CsvQuestion[], rng: () => number): CsvQuestion | null {
  const mine = p.seenCounts ?? {};
  const cls = classSeen(s);
  const weights = from.map((q) => 1 / (1 + SEEN_PENALTY_SELF * (mine[q.id] ?? 0)) / (1 + SEEN_PENALTY_CLASS * (cls[q.id] ?? 0)));
  const total = weights.reduce((a, b) => a + b, 0);
  let x = rng() * total;
  for (let i = 0; i < from.length; i++) {
    x -= weights[i];
    if (x < 0) return from[i];
  }
  return from[from.length - 1] ?? null;
}

/** 문제를 받은 기록을 남긴다 (가중 랜덤·보기 섞기 시드). */
function markSeen(p: AtlasPlayer, qid: string) {
  p.seenQuestionIds = [...p.seenQuestionIds.slice(-(MAX_QUESTIONS - 1)), qid];
  p.seenCounts ??= {};
  p.seenCounts[qid] = (p.seenCounts[qid] ?? 0) + 1;
  p.roundSeen = [...(p.roundSeen ?? []), qid];
}

/** 보기 섞기 시드: 같은 학생이 같은 문제를 다시 받으면 순서도 바뀐다. */
function choiceSeed(p: AtlasPlayer, qid: string) {
  return `${p.id}|${qid}|${p.seenCounts?.[qid] ?? 0}`;
}

/** 문제팩을 최대 문항 수(90)로 자른다. */
export function capQuestions(qs: CsvQuestion[]): CsvQuestion[] {
  return qs.length > MAX_QUESTIONS ? qs.slice(0, MAX_QUESTIONS) : qs;
}

function findQ(s: AtlasState, id: string | null) {
  return id ? s.questions.find((q) => q.id === id) ?? null : null;
}

function recordAttempt(s: AtlasState, qid: string, correct: boolean) {
  const m = (s.mistakes[qid] ??= { attempts: 0, wrong: 0 });
  m.attempts += 1;
  if (!correct) m.wrong += 1;
}

/** 옛 저장본(시스템 보강 전)을 불러와도 새 필드가 비어 있지 않게 채운다. 여러 번 불러도 안전하다. */
export function normalize(s: AtlasState): AtlasState {
  s.bountyTotals ??= {};
  if (!s.bags) {
    // 옛 저장본의 역전 카드는 급행 점프와 물감 폭탄으로 바꾼다
    const old = (s as unknown as { teamCards?: Record<TeamId, number> }).teamCards ?? {};
    s.bags = Object.fromEntries(Object.entries(old).map(([id, n]) => [id, (['BOMB', 'EXPRESS'] as const).slice(0, n).map((kind) => ({ kind }))]));
  }
  s.offers ??= [];
  s.boxTotals ??= {};
  s.diplomacy ??= {};
  s.lastCrate ??= null;
  s.lastSupport ??= null;
  s.sosPings ??= {};
  s.pace ??= 'normal';
  s.meteorOn ??= true;
  s.meteor ??= null;
  s.starTotals ??= {};
  s.lakes ??= [];
  s.layoutSource ??= 'fixed';
  for (const p of Object.values(s.players)) {
    p.secret ??= { brushRound: 0, brushSpot: 0, brushFound: false, lucky: 0, tapFound: false };
    p.droneUntil ??= null;
    p.dronesThisRound ??= 0;
    p.sosRound ??= 0;
    p.sosHidden ??= null;
    p.mission ??= null;
    p.stats = { ...emptyStats(), ...(p.stats ?? {}) };
    p.receipt ??= null;
  }
  return s;
}

/** 직전 라운드 단독 1등 팀 (현상금 대상). 1라운드이거나 1등이 여럿이면 null. */
export function bountyTarget(s: AtlasState): TeamId | null {
  if (s.round < 2) return null;
  const firsts = Object.entries(s.prevRanks).filter(([, r]) => r === 1).map(([id]) => id);
  return firsts.length === 1 ? firsts[0] : null;
}

function missionProgress(p: AtlasPlayer): { done: boolean; progress: string } {
  const st = p.stats;
  switch (p.mission?.id) {
    case 'LAND2':
      return { done: st.landCaptures >= 2, progress: `${Math.min(2, st.landCaptures)} / 2칸` };
    case 'COOP2':
      return { done: st.coop >= 2, progress: `${Math.min(2, st.coop)} / 2번` };
    case 'QUIZ6':
      return { done: p.correct >= 6 || st.drones >= 2, progress: `정답 ${Math.min(6, p.correct)}/6 · 드론 ${Math.min(2, st.drones)}/2` };
    case 'TACTIC1':
      return { done: st.trapHits + st.shieldBlocks >= 1, progress: `${Math.min(1, st.trapHits + st.shieldBlocks)} / 1번` };
    case 'BOUNTY1':
      return { done: st.bountyTakes >= 1, progress: `${Math.min(1, st.bountyTakes)} / 1칸` };
    case 'FINISHER1':
      return { done: st.anchors >= 1, progress: `${Math.min(1, st.anchors)} / 1번` };
    default:
      return { done: false, progress: '' };
  }
}

/** 미션 달성 여부를 다시 확인한다. 새로 달성한 학생 수를 돌려준다. */
function checkMissions(s: AtlasState, now: number): number {
  let n = 0;
  for (const p of Object.values(s.players)) {
    if (!p.mission || p.mission.done) continue;
    if (missionProgress(p).done) {
      p.mission.done = true;
      p.mission.doneRound = s.round;
      n += 1;
      pushLog(s, now, `${teamName(s, p.teamId)}에서 비밀 미션 달성! (+${MISSIONS[p.mission.id].reward} 개인 점수)`);
    }
  }
  return n;
}

/** 물감 폭탄이 함께 칠하는 이웃 2칸: 우리 땅·본부·첫 관문 칸을 빼고 점수가 높은 순, 같으면 좌표 순. */
export function bombSplashKeys(s: AtlasState, tileKey: string, teamId: TeamId, except?: string | null): string[] {
  const t = s.tiles[tileKey];
  if (!t) return [];
  return getNeighbors(t.q, t.r)
    .map((n: { key: string }) => s.tiles[n.key])
    .filter((x: AtlasTile | undefined): x is AtlasTile => {
      if (!x || x.isBase || x.ownerTeamId === teamId || x.key === except) return false;
      if ((x.terrain === 'CAPITAL' || x.terrain === 'CRYSTAL') && !x.firstCaptured) return false;
      return true;
    })
    .sort((a: AtlasTile, b: AtlasTile) => {
      const pa = (TERRAIN_META as any)[a.terrain]?.points ?? 10;
      const pb = (TERRAIN_META as any)[b.terrain]?.points ?? 10;
      return pb - pa || a.key.localeCompare(b.key);
    })
    .slice(0, 2)
    .map((x: AtlasTile) => x.key);
}

/** 이번 라운드에 가방의 도구를 쓰기로 한 다른 팀원. 도구는 한 라운드에 팀에서 1개만 쓴다. */
function toolReservedBy(s: AtlasState, teamId: TeamId, exceptId: string): AtlasPlayer | null {
  return playersOf(s, teamId).find((m) => m.id !== exceptId && (m.deployment?.card || m.bagPlace)) ?? null;
}

const reservedText = (m: AtlasPlayer) => `${m.name} 님이 이번 라운드 도구를 쓰기로 했어요. 도구는 팀에서 1개만 써요.`;
const bagOf = (s: AtlasState, teamId: TeamId): BagTool[] => (s.bags[teamId] ??= []);
const hasTool = (s: AtlasState, teamId: TeamId, kind: ToolKind) => bagOf(s, teamId).some((t) => t.kind === kind);
/** 같은 도구가 2개면 한 번 돌아온 것부터 쓴다. 새 도구가 남아야 팀에 이롭다. */
function takeTool(s: AtlasState, teamId: TeamId, kind: ToolKind): BagTool | null {
  const bag = bagOf(s, teamId);
  const back = bag.findIndex((t) => t.kind === kind && t.returned);
  const at = back >= 0 ? back : bag.findIndex((t) => t.kind === kind);
  return at < 0 ? null : bag.splice(at, 1)[0];
}

/** 고르기로 한 학생이 나갔으면 팀원 누구나 대신 고른다. */
function canPick(s: AtlasState, p: AtlasPlayer, o: ToolOffer) {
  const owner = o.playerId ? s.players[o.playerId] : null;
  return o.teamId === p.teamId && (!owner || owner.id === p.id || !(owner.connected || owner.isBot));
}

/** 충전 시간이 끝날 때까지 고르지 않은 상자: 첫 번째 도구를 넣는다. 가방이 가득 찼으면 돌아온 장치하고만 바꾼다. */
function settleOffers(s: AtlasState) {
  for (const o of s.offers) {
    const bag = bagOf(s, o.teamId);
    const old = bag.findIndex((t) => t.returned);
    if (bag.length >= BAG_SIZE && old >= 0) bag.splice(old, 1);
    if (bag.length < BAG_SIZE) bag.push({ kind: o.tools[0] });
  }
  s.offers = [];
}

/** 단계 시간(초). 퀴즈 충전·비밀 출격만 배율을 곱하고 5초 단위로 맞춘다. */
export function phaseSeconds(phase: AtlasPhase, pace: TimePace = 'normal'): number {
  const base = PHASE_SECONDS[phase];
  if (phase !== 'CHARGE' && phase !== 'DEPLOY') return base;
  return Math.round((base * (PACE_SCALE[pace] ?? 1)) / 5) * 5;
}

function setPhase(s: AtlasState, phase: AtlasPhase, now: number) {
  s.phase = phase;
  s.pausedRemainingMs = null;
  const sec = phaseSeconds(phase, s.pace ?? 'normal');
  s.phaseEndsAt = sec > 0 ? now + sec * 1000 : null;
}

// ---------------------------------------------------------------------------
// 생성·로비
// ---------------------------------------------------------------------------
export function createAtlasGame(questions: CsvQuestion[], opts: { maxRounds?: number; pace?: TimePace; meteor?: boolean } = {}): AtlasState {
  return {
    v: 1,
    phase: 'LOBBY',
    round: 0,
    maxRounds: opts.maxRounds ?? MAX_ROUNDS,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    teamCount: 0,
    teams: [],
    tiles: {},
    radius: 3,
    players: {},
    scores: {},
    routeTotals: {},
    encircleTotals: {},
    prevRanks: {},
    crystalOffsets: {},
    questions: capQuestions(questions),
    mistakes: {},
    lastReveal: null,
    log: [],
    seq: 0,
    bountyTotals: {},
    bags: {},
    offers: [],
    boxTotals: {},
    diplomacy: {},
    lastCrate: null,
    lastSupport: null,
    sosPings: {},
    pace: opts.pace ?? 'normal',
    meteorOn: opts.meteor ?? true,
    meteor: null,
    starTotals: {},
    lakes: [],
    layoutSource: 'fixed',
  };
}

/** 교사 설정: 라운드 수. 진행 중에는 지금 라운드보다 줄일 수 없다. */
export function setMaxRounds(s: AtlasState, n: number, now: number): ActionResult {
  normalize(s);
  if (s.phase === 'RESULT') return { ok: false, error: '이미 끝난 게임이에요.' };
  if (!Number.isInteger(n)) return { ok: false, error: '라운드 수는 정수로 정해 주세요.' };
  const lo = s.phase === 'LOBBY' ? ROUND_MIN : Math.max(ROUND_MIN, s.round);
  const next = Math.max(lo, Math.min(ROUND_MAX, n));
  if (next === s.maxRounds) return { ok: true };
  const before = s.maxRounds;
  s.maxRounds = next;
  if (s.phase !== 'LOBBY') {
    // 피버(마지막 라운드)·블라인드 구간이 바뀔 수 있으니 점수를 다시 계산한다.
    recomputeScores(s);
    pushLog(s, now, `선생님이 라운드를 ${before} → ${next}로 ${next > before ? '늘렸어요' : '줄였어요'}.`);
    // 리빌이 시작됐으면 이미 떨어진 뒤라서 거둘 수 없다
    if (s.meteor?.round === s.maxRounds && s.phase !== 'REVEAL') {
      s.meteor = null;
      pushLog(s, now, '남은 라운드가 없어 운석이 비껴갔어요.');
    }
  }
  s.seq += 1;
  return { ok: true };
}

/** 교사 설정: 운석 경보를 쓸지. 시작하기 전에만 바꾼다. */
export function setMeteorOn(s: AtlasState, on: boolean): ActionResult {
  if (s.phase !== 'LOBBY') return { ok: false, error: '시작하기 전에만 바꿀 수 있어요.' };
  s.meteorOn = on;
  s.seq += 1;
  return { ok: true };
}

/** 교사 설정: 단계 시간 배율. 다음 단계부터 적용된다. */
export function setPace(s: AtlasState, pace: TimePace): ActionResult {
  normalize(s);
  if (!(pace in PACE_SCALE)) return { ok: false, error: '시간 설정을 다시 골라 주세요.' };
  s.pace = pace;
  s.seq += 1;
  return { ok: true };
}

export function teamCountFor(playerCount: number): number {
  if (playerCount <= 11) return 3;
  if (playerCount <= 19) return 4;
  return 5;
}

/** 이슈 #8 B-4: 재접속 학생은 같은 id로 돌아오며 팀을 다시 배정하지 않는다. */
export function addPlayer(s: AtlasState, id: string, name: string, opts: { isBot?: boolean; now?: number } = {}): AtlasPlayer {
  const existing = s.players[id];
  if (existing) {
    existing.connected = true;
    return existing;
  }
  const p: AtlasPlayer = {
    id,
    name: name.trim().slice(0, 14) || '학생',
    teamId: '',
    isBot: Boolean(opts.isBot),
    connected: true,
    paint: 0,
    streak: 0,
    cooldownUntil: 0,
    currentQuestionId: null,
    currentDifficulty: null,
    lastResult: null,
    correct: 0,
    wrong: 0,
    paintEarned: 0,
    deployment: null,
    lightningQuestionId: null,
    lightningCorrect: null,
    seenQuestionIds: [],
    gateResults: {},
    botNextAt: 0,
    droneUntil: null,
    dronesThisRound: 0,
    sosRound: 0,
    sosHidden: null,
    mission: null,
    stats: emptyStats(),
    receipt: null,
    secret: { brushRound: 0, brushSpot: 0, brushFound: false, lucky: 0, tapFound: false },
  };
  s.players[id] = p;
  if (s.phase !== 'LOBBY') {
    // 늦게 들어온 학생은 인원이 가장 적은 팀으로
    const counts = s.teams.map((t) => ({ id: t.id, n: playersOf(s, t.id).length }));
    counts.sort((a, b) => a.n - b.n);
    p.teamId = counts[0]?.id ?? '';
    p.mission = { id: MISSION_ORDER[Object.keys(s.players).length % MISSION_ORDER.length], done: false, doneRound: null };
    // 늦게 온 학생도 황금 붓 기회를 한 번 받는다 (다음 라운드)
    p.secret.brushRound = Math.min(s.maxRounds, s.round + 1);
    p.secret.brushSpot = p.name.length % 6;
  }
  s.seq += 1;
  return p;
}

export function removePlayer(s: AtlasState, id: string) {
  if (s.phase === 'LOBBY') delete s.players[id];
  else if (s.players[id]) s.players[id].connected = false;
  s.seq += 1;
}

export function setConnected(s: AtlasState, id: string, connected: boolean) {
  if (s.players[id] && s.players[id].connected !== connected) {
    s.players[id].connected = connected;
    s.seq += 1;
  }
}

export function startGame(s: AtlasState, now: number, rng: () => number = Math.random): ActionResult {
  if (s.phase !== 'LOBBY') return { ok: false, error: '이미 시작했어요.' };
  normalize(s);
  const list = Object.values(s.players);
  if (list.length < MIN_PLAYERS) return { ok: false, error: '학생이 1명 이상 있어야 시작할 수 있어요.' };
  const teamCount = teamCountFor(list.length);
  // 매 판 새 보드: 섬 모양(호수)·본부·랜드마크·크리스탈·보물 상자 위치가 바뀐다 (공정성 지표 통과분만)
  const board = generateAtlasBoard(Math.max(6, list.length), { teamCount, rng });
  s.teamCount = teamCount;
  s.lakes = board.layout.lakes;
  s.layoutSource = board.layout.source;
  s.teams = board.teams as AtlasState['teams'];
  s.radius = board.config.hexRadius;
  s.tiles = Object.fromEntries([...board.tiles.entries()].map(([k, t]) => [k, { ...(t as AtlasTile) }]));
  // 섞은 뒤 순서대로 팀 배정 (인원 차이 최대 1명)
  const shuffled = list.slice().sort(() => rng() - 0.5);
  shuffled.forEach((p, i) => {
    p.teamId = s.teams[i % teamCount].id;
  });
  for (const t of s.teams) {
    s.routeTotals[t.id] = 0;
    s.encircleTotals[t.id] = 0;
    s.crystalOffsets[t.id] = 0;
    s.prevRanks[t.id] = 0;
    s.bountyTotals[t.id] = 0;
    s.starTotals![t.id] = 0;
    s.bags[t.id] = [];
    s.boxTotals![t.id] = 0;
    s.diplomacy[t.id] = null;
    s.sosPings[t.id] = null;
    // 비밀 미션: 팀 안에서 서로 다른 미션이 나오도록 섞은 순서로 1장씩
    const order = MISSION_ORDER.slice().sort(() => rng() - 0.5);
    playersOf(s, t.id).forEach((m, i) => {
      m.mission = { id: order[i % order.length], done: false, doneRound: null };
      m.stats = emptyStats();
      // 황금 붓은 1~3라운드 중 하나 (라운드 최소값이 3이라 줄여도 사라지지 않는다)
      m.secret = { brushRound: 1 + Math.floor(rng() * ROUND_MIN), brushSpot: Math.floor(rng() * 6), brushFound: false, lucky: 0, tapFound: false };
    });
  }
  s.offers = [];
  s.round = 1;
  recomputeScores(s);
  grantSupportPaint(s, now);
  setPhase(s, 'CHARGE', now);
  const treasureCount = Object.values(s.tiles).filter((t) => t.treasure).length;
  pushLog(s, now, `${teamCount}팀 · 육지 ${Object.keys(s.tiles).length}칸 · 호수 ${s.lakes.length}곳 · 보물 상자 ${treasureCount}개, 새 지도로 시작했어요.`);
  s.seq += 1;
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 학생 행동 처리
// ---------------------------------------------------------------------------
export function legalTargets(s: AtlasState, teamId: TeamId) {
  const tiles = tileMap(s);
  const capture = [...getLegalCaptureTargets(tiles, teamId, false)] as string[];
  const shield = Object.values(s.tiles)
    .filter((t) => t.ownerTeamId === teamId && !t.isBase && !t.shield && !t.inkTrap)
    .map((t) => t.key);
  const owned = new Set(Object.values(s.tiles).filter((t) => t.ownerTeamId === teamId).map((t) => t.key));
  const ink = Object.values(s.tiles)
    .filter((t) => {
      if (t.isBase || t.shield || t.inkTrap) return false;
      if (t.ownerTeamId === teamId) return true;
      if (t.ownerTeamId !== null) return false;
      return getNeighbors(t.q, t.r).some((n: { key: string }) => owned.has(n.key));
    })
    .map((t) => t.key);
  return { CAPTURE: capture, SHIELD: shield, INK_TRAP: ink };
}

/** 처음 점령할 때 관문 퀴즈를 맞혀야 하는 칸 */
function hasGate(t: AtlasTile) {
  return (t.terrain === 'CAPITAL' || t.terrain === 'CRYSTAL') && !t.firstCaptured;
}

/** 번짐으로 함께 칠할 수 있는 칸: 고른 칸과 맞닿고 우리 땅과도 맞닿은 빈 땅.
 * 관문이 남은 칸과, 번짐 물감만으로는 최소 투자량을 못 채우는 지형(크리스탈 산맥·황금 수도)은 빠진다. */
export function spreadTargets(s: AtlasState, tileKey: string, teamId: TeamId, legal: string[] = legalTargets(s, teamId).CAPTURE): string[] {
  const t = s.tiles[tileKey];
  if (!t) return [];
  return getNeighbors(t.q, t.r)
    .map((n: { key: string }) => s.tiles[n.key])
    .filter((x: AtlasTile | undefined): x is AtlasTile => Boolean(x && !x.ownerTeamId && !x.isBase && !hasGate(x) && minInvestFor(x.terrain) <= SPREAD_COST && legal.includes(x.key)))
    .map((x: AtlasTile) => x.key);
}

/** 점령 출격으로 노리는 모든 칸 (고른 칸 + 번짐 칸) */
function captureKeys(d: PlayerDeployment): string[] {
  return d.spread ? [d.tileKey, d.spread] : [d.tileKey];
}

export function applyAction(
  s: AtlasState,
  playerId: string,
  action: AtlasAction,
  now: number,
  rng: () => number = Math.random,
): ActionResult {
  normalize(s);
  const p = s.players[playerId];
  if (!p) return { ok: false, error: '참가자 정보를 찾지 못했어요. 다시 입장해 주세요.' };
  if (s.pausedRemainingMs !== null) return { ok: false, error: '선생님이 잠시 멈췄어요.' };
  // 이슈 #8 B-3: 마감 시각이 지난 행동은 거절한다.
  if (s.phaseEndsAt !== null && now > s.phaseEndsAt + 300) {
    return { ok: false, error: '마감 후 도착한 행동이에요.' };
  }

  switch (action.type) {
    case 'quiz:pick': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '지금은 퀴즈 충전 시간이 아니에요.' };
      if (now < p.cooldownUntil) return { ok: false, error: '오답 대기 중이에요. 잠시 후 다시 골라 주세요.' };
      if (p.droneUntil !== null) return { ok: false, error: '보급 드론이 돌아오는 중이에요.' };
      // 연속 터치로 이미 받은 문제와 보기 순서, 출제 기록이 바뀌지 않게 한다.
      if (p.currentQuestionId !== null) return { ok: true };
      if (!['easy', 'medium', 'hard'].includes(action.difficulty)) return { ok: false, error: '난이도를 다시 골라 주세요.' };
      const q = pickQuestion(s, p, action.difficulty, rng);
      if (!q) return { ok: false, error: '문제가 없어요. 선생님께 알려 주세요.' };
      p.currentQuestionId = q.id;
      p.currentDifficulty = action.difficulty;
      markSeen(p, q.id);
      s.seq += 1;
      return { ok: true };
    }
    case 'quiz:answer': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '지금은 퀴즈 충전 시간이 아니에요.' };
      const q = findQ(s, p.currentQuestionId);
      if (!q || q.id !== action.questionId) return { ok: false, error: '이미 처리한 문제예요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      let gained = 0;
      if (correct) {
        const diff = p.currentDifficulty ?? q.difficulty;
        gained = QUIZ_REWARD[diff] * (q.bonus === 'GOLD' ? 2 : 1);
        s.roundSolved = (s.roundSolved ?? 0) + 1;
        p.streak += 1;
        if (p.streak % 2 === 0) gained += COMBO_BONUS;
        p.correct += 1;
      } else {
        p.streak = 0;
        p.wrong += 1;
        p.cooldownUntil = now + WRONG_COOLDOWN_MS;
      }
      // 비밀 기믹: 행운 문제 (본인 폰에만 "쉿!" 연출)
      const lucky = correct && !p.isBot && p.secret.lucky < SECRET_LUCKY_MAX && rng() < SECRET_LUCKY_CHANCE;
      if (lucky) {
        gained += SECRET_LUCKY_PAINT;
        p.secret.lucky += 1;
        p.stats.secrets += 1;
      }
      p.paint += gained;
      p.paintEarned += gained;
      p.lastResult = { correct, gained, answer: q.answer, explanation: q.explanation, at: now, ...(lucky ? { secret: 'LUCKY' as const } : {}) };
      p.currentQuestionId = null;
      p.currentDifficulty = null;
      p.sosHidden = null;
      checkMissions(s, now);
      s.seq += 1;
      return { ok: true, notice: correct ? (lucky ? `쉿! 행운 문제였어요. 물감 +${gained}` : `정답! 물감 +${gained}`) : `오답이에요. 정답: ${q.answer}` };
    }
    case 'deploy:set': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      const tile = s.tiles[action.tileKey];
      if (!tile) return { ok: false, error: '없는 타일이에요.' };
      if (!['CAPTURE', 'SHIELD', 'INK_TRAP'].includes(action.action)) return { ok: false, error: '행동을 다시 골라 주세요.' };
      const card: CardKind | null = action.action === 'CAPTURE' && (action.card === 'EXPRESS' || action.card === 'BOMB') ? action.card : null;
      if (card) {
        if (!hasTool(s, p.teamId, card)) return { ok: false, error: `가방에 ${TOOLS[card].name} 도구가 없어요.` };
        const other = toolReservedBy(s, p.teamId, p.id);
        if (other) return { ok: false, error: reservedText(other) };
        if (p.bagPlace) return { ok: false, error: '이번 라운드에 다른 도구를 놓기로 했어요. 도구는 라운드에 1개만 써요.' };
      }
      const legal =
        card === 'EXPRESS'
          ? ([...getLegalCaptureTargets(tileMap(s), p.teamId, true)] as string[])
          : legalTargets(s, p.teamId)[action.action];
      if (!legal.includes(tile.key)) return { ok: false, error: `${tile.label}에는 이 행동을 할 수 없어요.` };
      // 이슈 #8 R-1: 물감은 0 이상 보유량 이하 정수
      const cost = action.action === 'SHIELD' ? SHIELD_COST : action.action === 'INK_TRAP' ? INK_TRAP_COST : action.paint;
      if (!isInt(cost) || cost < 0) return { ok: false, error: '물감은 0 이상의 정수로 정해 주세요.' };
      if (cost > p.paint) return { ok: false, error: `물감이 부족해요. (보유 ${p.paint})` };
      if (action.action === 'CAPTURE' && tile.ownerTeamId !== p.teamId) {
        const min = minInvestFor(tile.terrain);
        // 팀원 합산으로 최소량을 채울 수 있으므로 개인 최소는 1로 두고, 판정에서 팀 합계를 검사한다.
        if (cost < 1) return { ok: false, error: `물감을 1 이상 걸어 주세요. (팀 합계 최소 ${min})` };
      }
      const spread = action.action === 'CAPTURE' && action.spread ? action.spread : null;
      if (spread) {
        if (!spreadTargets(s, tile.key, p.teamId).includes(spread)) return { ok: false, error: '번짐은 고른 칸과 우리 땅에 모두 맞닿은 빈 땅에만 쓸 수 있어요.' };
        if (cost + SPREAD_COST > p.paint) return { ok: false, error: `번짐에 물감 ${SPREAD_COST}이 더 필요해요. (보유 ${p.paint})` };
      }
      const needsGate = action.action === 'CAPTURE' && hasGate(tile);
      let gateQuestionId: string | null = null;
      let gateCorrect: boolean | null = null;
      if (needsGate) {
        p.gateResults ??= {};
        const prev = p.gateResults[tile.key];
        if (prev) {
          // 같은 라운드에 이미 받은 관문 문제·결과를 그대로 쓴다 (취소 후 재출격으로 다시 풀 수 없음)
          gateQuestionId = prev.questionId;
          gateCorrect = prev.correct;
        } else {
          const q = pickFreshQuestion(s, p, 'hard', rng);
          gateQuestionId = q?.id ?? null;
          if (q) markSeen(p, q.id);
          p.gateResults[tile.key] = { questionId: gateQuestionId, correct: null };
        }
      }
      p.deployment = { tileKey: tile.key, action: action.action, paint: cost, gateQuestionId, gateCorrect, updatedAt: now, card, spread };
      s.seq += 1;
      return {
        ok: true,
        notice: needsGate && gateCorrect === null ? '관문 퀴즈를 풀어야 출격이 확정돼요.' : `${tile.label} 출격 등록${card ? ` · ${TOOLS[card].name}` : ''}${spread ? ` · ${s.tiles[spread].label} 번짐` : ''}`,
      };
    }
    case 'tool:pick': {
      if (s.phase !== 'CHARGE' && !(s.phase === 'REVEAL' && !holding(s))) return { ok: false, error: '도구는 퀴즈 충전이 끝나기 전에 골라요.' };
      const offer = s.offers.find((o) => o.id === action.offerId);
      if (!offer || !canPick(s, p, offer)) return { ok: false, error: '이미 고른 상자예요.' };
      const bag = bagOf(s, p.teamId);
      if (action.tool !== null) {
        if (!offer.tools.includes(action.tool)) return { ok: false, error: '상자에 있는 도구만 고를 수 있어요.' };
        if (bag.length >= BAG_SIZE) {
          if (!isInt(action.drop) || !bag[action.drop]) return { ok: false, error: '가방이 가득 찼어요. 바꿀 도구를 골라 주세요.' };
          // 그사이 팀원이 가방을 바꿨으면 엉뚱한 도구를 버리지 않는다
          const old = bag[action.drop];
          if (action.dropKind && (old.kind !== action.dropKind || Boolean(old.returned) !== Boolean(action.dropReturned))) return { ok: false, error: '팀원이 방금 가방을 바꿨어요. 버릴 도구를 다시 골라 주세요.' };
          bag.splice(action.drop, 1);
        }
        bag.push({ kind: action.tool });
      }
      s.offers = s.offers.filter((o) => o !== offer);
      s.seq += 1;
      return { ok: true, notice: action.tool ? `팀 가방에 ${TOOLS[action.tool].name}! 비밀 출격 때 쓸 수 있어요.` : '가방을 그대로 두었어요.' };
    }
    case 'tool:place': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '도구는 비밀 출격 시간에 놓아요.' };
      if (action.kind !== 'SHIELD' && action.kind !== 'INK_TRAP') return { ok: false, error: '도구를 다시 골라 주세요.' };
      if (!hasTool(s, p.teamId, action.kind)) return { ok: false, error: `가방에 ${TOOLS[action.kind].name} 도구가 없어요.` };
      if (p.deployment?.card) return { ok: false, error: '이번 출격에 다른 도구를 쓰기로 했어요. 도구는 라운드에 1개만 써요.' };
      const other = toolReservedBy(s, p.teamId, p.id);
      if (other) return { ok: false, error: reservedText(other) };
      if (!legalTargets(s, p.teamId)[action.kind].includes(action.tileKey)) return { ok: false, error: '그 칸에는 놓을 수 없어요.' };
      p.bagPlace = { kind: action.kind, tileKey: action.tileKey };
      s.seq += 1;
      return { ok: true, notice: `${s.tiles[action.tileKey].label}에 ${TOOLS[action.kind].name}! 물감은 들지 않아요.` };
    }
    case 'tool:clear': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 바꿀 수 없어요.' };
      p.bagPlace = null;
      s.seq += 1;
      return { ok: true };
    }
    case 'deploy:gate': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      const d = p.deployment;
      const q = findQ(s, d?.gateQuestionId ?? null);
      if (!d || !q) return { ok: false, error: '관문 퀴즈가 없어요.' };
      if (d.gateCorrect !== null) return { ok: false, error: '관문 퀴즈는 한 번만 풀 수 있어요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      d.gateCorrect = correct;
      p.gateResults ??= {};
      p.gateResults[d.tileKey] = { questionId: q.id, correct };
      if (correct) p.correct += 1;
      else p.wrong += 1;
      s.seq += 1;
      return correct ? { ok: true, notice: '관문 통과!' } : { ok: true, notice: `관문 실패 · 정답: ${q.answer}` };
    }
    case 'deploy:clear': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      p.deployment = null;
      s.seq += 1;
      return { ok: true };
    }
    case 'lightning:answer': {
      if (s.phase !== 'LIGHTNING') return { ok: false, error: '번개 퀴즈 시간이 아니에요.' };
      const q = findQ(s, p.lightningQuestionId);
      if (!q) return { ok: false, error: '번개 퀴즈 대상이 아니에요.' };
      if (p.lightningCorrect !== null) return { ok: false, error: '이미 답했어요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      p.lightningCorrect = correct;
      if (correct) p.correct += 1;
      else p.wrong += 1;
      s.seq += 1;
      return { ok: true, notice: correct ? '번개 정답! 전투력 +20' : `오답 · 정답: ${q.answer}` };
    }
    case 'lightning:guess': {
      if (!canGuess(s, p)) return { ok: false, error: '지금은 승자를 고를 수 없어요.' };
      if (!s.duel!.teams.includes(action.teamId)) return { ok: false, error: '대결하는 팀만 고를 수 있어요.' };
      p.guess = action.teamId;
      s.seq += 1;
      return { ok: true };
    }
    case 'drone:send': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '보급 드론은 퀴즈 충전 시간에만 보낼 수 있어요.' };
      if (p.droneUntil !== null) return { ok: false, error: '드론이 이미 날고 있어요.' };
      if (p.currentQuestionId) return { ok: false, error: '지금 푸는 문제를 먼저 끝내 주세요.' };
      if (p.dronesThisRound >= DRONE_MAX_PER_ROUND) return { ok: false, error: `드론은 라운드당 ${DRONE_MAX_PER_ROUND}번까지예요.` };
      if (s.phaseEndsAt !== null && s.phaseEndsAt - now < DRONE_MS) return { ok: false, error: '남은 시간이 20초보다 짧아요.' };
      p.droneUntil = now + DRONE_MS;
      p.dronesThisRound += 1;
      s.seq += 1;
      return { ok: true, notice: '보급 드론 출발! 20초 뒤 물감 +15' };
    }
    case 'quiz:sos': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '팀 SOS는 퀴즈 충전 시간에만 쓸 수 있어요.' };
      if (p.sosRound === s.round) return { ok: false, error: '팀 SOS는 라운드당 1번이에요.' };
      const q = findQ(s, p.currentQuestionId);
      if (!q) return { ok: false, error: '문제를 먼저 골라 주세요.' };
      const wrong = (q.choices ?? []).filter((c) => !gradeAnswer(q, c));
      if ((q.choices?.length ?? 0) < 3 || wrong.length < 2) return { ok: false, error: '보기가 있는 문제에서만 쓸 수 있어요.' };
      const hidden = wrong.slice().sort(() => rng() - 0.5).slice(0, 2);
      p.sosRound = s.round;
      p.sosHidden = { questionId: q.id, hidden };
      s.sosPings[p.teamId] = { name: p.name, at: now };
      s.seq += 1;
      return { ok: true, notice: '팀 SOS! 오답 보기 2개를 지웠어요.' };
    }
    case 'diplo:set': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '외교 배지는 비밀 출격 시간에만 띄울 수 있어요.' };
      if (s.round < DIPLOMACY_FROM_ROUND) return { ok: false, error: `외교 배지는 ${DIPLOMACY_FROM_ROUND}라운드부터 열려요.` };
      if (s.diplomacy[p.teamId]) return { ok: false, error: '이번 라운드 우리 팀 외교 배지는 이미 떴어요.' };
      let sig: DiplomacySignal;
      if (action.kind === 'TARGET') {
        const t = s.tiles[action.tileKey];
        if (!t || t.isBase) return { ok: false, error: '표적으로 고를 수 없는 칸이에요.' };
        sig = { kind: 'TARGET', tileKey: t.key, byName: p.name };
      } else {
        if (!s.teams.some((t) => t.id === action.teamId) || action.teamId === p.teamId) return { ok: false, error: '불가침을 약속할 팀을 다시 골라 주세요.' };
        sig = { kind: 'PEACE', teamId: action.teamId, byName: p.name };
      }
      s.diplomacy[p.teamId] = sig;
      p.stats.diplomacy += 1;
      pushLog(
        s,
        now,
        sig.kind === 'TARGET'
          ? `${teamName(s, p.teamId)} 외교 배지: ${s.tiles[sig.tileKey].label} 표적 지정`
          : `${teamName(s, p.teamId)} 외교 배지: ${teamName(s, sig.teamId)}와 이번 라운드 불가침`,
      );
      s.seq += 1;
      return { ok: true, notice: '외교 배지를 전광판에 띄웠어요.' };
    }
    case 'secret:brush': {
      const sc = p.secret;
      if (s.phase !== 'CHARGE' || sc.brushRound !== s.round || sc.brushFound) return { ok: false, error: '아무 일도 일어나지 않았어요.' };
      sc.brushFound = true;
      p.paint += SECRET_BRUSH_PAINT;
      p.paintEarned += SECRET_BRUSH_PAINT;
      p.stats.secrets += 1;
      p.lastResult = { correct: true, gained: SECRET_BRUSH_PAINT, answer: '황금 붓 발견', at: now, secret: 'BRUSH' };
      s.seq += 1;
      return { ok: true, notice: `몰래 찾았다! 황금 붓 물감 +${SECRET_BRUSH_PAINT}` };
    }
    case 'rich:scout': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '정찰 망원경은 비밀 출격 시간에만 쓸 수 있어요.' };
      if (p.paint < RICH_THRESHOLD) return { ok: false, error: `물감이 ${RICH_THRESHOLD} 이상일 때만 열려요.` };
      if (p.paint - SCOUT_COST < fixedDeployCost(p)) return { ok: false, error: '방어·함정에 쓸 물감이 모자라게 돼요. 출격을 먼저 바꿔 주세요.' };
      if (p.scout?.round === s.round) return { ok: false, error: '망원경은 라운드마다 1번만 쓸 수 있어요.' };
      if (!s.teams.some((t) => t.id === action.teamId) || action.teamId === p.teamId) return { ok: false, error: '엿볼 팀을 다시 골라 주세요.' };
      // 등록된 출격을 칸별로 센다. 행동 종류(점령·방어·함정)는 알려 주지 않는다.
      const counts = new Map<string, number>();
      for (const m of playersOf(s, action.teamId)) if (m.deployment) for (const k of captureKeys(m.deployment)) counts.set(k, (counts.get(k) ?? 0) + 1);
      p.paint -= SCOUT_COST;
      p.scout = {
        round: s.round,
        teamId: action.teamId,
        at: now,
        tiles: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([tileKey, count]) => ({ tileKey, label: s.tiles[tileKey]?.label ?? tileKey, count })),
      };
      // 출격 초안에 건 물감이 남은 물감보다 많으면 맞춘다
      clampDraft(p);
      s.seq += 1;
      return { ok: true, notice: p.scout.tiles.length ? `망원경으로 ${teamName(s, action.teamId)}의 출격 칸을 봤어요.` : `${teamName(s, action.teamId)}은 아직 아무 칸도 등록하지 않았어요.` };
    }
    case 'rich:gift': {
      if (s.phase !== 'CHARGE' && s.phase !== 'DEPLOY') return { ok: false, error: '후원은 퀴즈 충전·비밀 출격 때만 할 수 있어요.' };
      if (p.paint < RICH_THRESHOLD) return { ok: false, error: `물감이 ${RICH_THRESHOLD} 이상일 때만 열려요.` };
      if (p.paint - GIFT_AMOUNT < fixedDeployCost(p)) return { ok: false, error: '방어·함정에 쓸 물감이 모자라게 돼요. 출격을 먼저 바꿔 주세요.' };
      if (p.giftRound === s.round) return { ok: false, error: '후원은 라운드마다 1번만 할 수 있어요.' };
      const to = giftTarget(s, p);
      if (!to) return { ok: false, error: '후원할 팀원이 없어요.' };
      // 버튼을 본 뒤 다른 팀원이 먼저 후원했으면 새 대상에게 임의로 보내지 않는다.
      if (action.recipientId !== undefined && action.recipientId !== to.id) {
        return { ok: false, error: '후원받을 친구가 바뀌었어요. 이름을 다시 확인해 주세요.' };
      }
      p.paint -= GIFT_AMOUNT;
      to.paint += GIFT_AMOUNT;
      p.giftRound = s.round;
      clampDraft(p);
      pushLog(s, now, `${teamName(s, p.teamId)} 물감 후원! ${p.name} → ${to.name} +${GIFT_AMOUNT}`);
      s.seq += 1;
      return { ok: true, notice: `${to.name} 님에게 물감 ${GIFT_AMOUNT}을 보냈어요.` };
    }
    case 'secret:tap': {
      // 로비·결산에서는 세지 않는다 (결산 어워드가 사후에 바뀌지 않게)
      if (s.phase === 'LOBBY' || s.phase === 'RESULT' || p.secret.tapFound) return { ok: true };
      p.secret.tapFound = true;
      p.stats.secrets += 1;
      s.seq += 1;
      return { ok: true, notice: '숨은 엠블럼을 깨웠어요. 비밀 탐험가 칭호!' };
    }
    default:
      return { ok: false, error: '알 수 없는 행동이에요.' };
  }
}

/** 상점에서 물감을 쓴 뒤, 등록한 점령 출격의 물감을 남은 물감에 맞춘다. 번짐 값은 남겨 둔다. */
function clampDraft(p: AtlasPlayer) {
  const d = p.deployment;
  if (d?.action === 'CAPTURE') d.paint = Math.min(d.paint, p.paint - (d.spread ? SPREAD_COST : 0));
}

/** 방어·함정 출격은 값이 정해져 있다. 상점에서 물감을 쓴 뒤에도 그 값은 남아야 한다. */
function fixedDeployCost(p: AtlasPlayer) {
  const a = p.deployment?.action;
  // 번짐을 등록했으면 그 값과 고른 칸에 걸 물감 1을 남긴다
  return a === 'SHIELD' ? SHIELD_COST : a === 'INK_TRAP' ? INK_TRAP_COST : p.deployment?.spread ? SPREAD_COST + 1 : 0;
}

/** 후원받을 팀원: 나를 뺀 팀원 중 물감이 가장 적은 사람 (같으면 이름순). */
function giftTarget(s: AtlasState, p: AtlasPlayer): AtlasPlayer | null {
  const mates = playersOf(s, p.teamId).filter((m) => m.id !== p.id && (m.connected || m.isBot));
  if (!mates.length) return null;
  return mates.slice().sort((a, b) => a.paint - b.paint || a.name.localeCompare(b.name))[0];
}

/** 언더독 상자: 3·4라운드 시작 때 하위 2팀이 급행 점프와 물감 폭탄 중 1개를 고른다. */
function grantUnderdogCrates(s: AtlasState, now: number) {
  if (s.round < UNDERDOG_FROM_ROUND || s.round >= s.maxRounds || s.teams.length < 3) {
    s.lastCrate = null;
    return;
  }
  // 3팀이면 1팀, 4·5팀이면 2팀 (shared/scaling.js underdogRecipientCount와 같은 값, 감사 #7)
  const count = s.teams.length <= 3 ? 1 : 2;
  const top = Math.max(...s.teams.map((t) => s.scores[t.id]?.total ?? 0));
  // 단독·공동 1등 팀은 받지 않는다. 같은 점수끼리는 직전 순위가 낮은 팀 → 팀 순서로 정한다.
  const order = s.teams
    .map((t, i) => ({ id: t.id, total: s.scores[t.id]?.total ?? 0, rank: s.prevRanks[t.id] ?? 0, i }))
    .filter((x) => x.total < top)
    .sort((a, b) => a.total - b.total || b.rank - a.rank || a.i - b.i);
  const picked = order.slice(0, count).map((x) => x.id);
  if (picked.length === 0) {
    s.lastCrate = null;
    return;
  }
  for (const id of picked) s.offers.push({ id: `crate-${s.round}-${id}`, teamId: id, playerId: null, tools: ['EXPRESS', 'BOMB'], from: 'CRATE' });
  s.lastCrate = { round: s.round, teamIds: picked };
  pushLog(s, now, `언더독 상자! ${picked.map((id) => teamName(s, id)).join('·')} 팀이 급행 점프와 물감 폭탄 중 1개를 골라요`);
}

/**
 * 지원 물감: 라운드 시작 때 접속 중인 인원을 세어, 가장 많은 팀보다 부족한 1명당 60을 팀원끼리 나눠 준다.
 * 이월 상한(30)을 적용한 다음에 더하므로 줄어들지 않는다. 번 물감(paintEarned) 기록에는 넣지 않는다.
 */
function grantSupportPaint(s: AtlasState, now: number) {
  const active = s.teams.map((t) => ({ team: t, members: playersOf(s, t.id).filter((p) => p.connected || p.isBot) }));
  const max = Math.max(0, ...active.map((a) => a.members.length));
  const teams: SupportGrant['teams'] = [];
  for (const { team, members } of active) {
    const missing = max - members.length;
    const k = members.length;
    if (missing <= 0 || k === 0) continue;
    const total = missing * SUPPORT_PAINT_PER_MISSING;
    const shares: Record<string, number> = {};
    members.forEach((m, i) => {
      // 나머지는 라운드마다 다른 학생부터 1씩 준다
      const extra = (i + s.round) % k < total % k ? 1 : 0;
      shares[m.id] = Math.floor(total / k) + extra;
      m.paint += shares[m.id];
    });
    teams.push({ teamId: team.id, missing, total, shares });
    pushLog(s, now, `${team.name} 지원 물감 +${total} (${missing}명 부족, 팀원이 나눠 받음)`);
  }
  s.lastSupport = teams.length ? { round: s.round, teams } : null;
}

/** 이웃한 우리 땅이 있는 칸인지 (급행 점프 없이 갈 수 있는 칸) */
function isAdjacentCapture(s: AtlasState, tileKey: string, teamId: TeamId) {
  return legalTargets(s, teamId).CAPTURE.includes(tileKey);
}

function landDrones(s: AtlasState, now: number, force: boolean) {
  let changed = false;
  for (const p of Object.values(s.players)) {
    if (p.droneUntil === null) continue;
    if (!force && now < p.droneUntil) continue;
    p.droneUntil = null;
    p.paint += DRONE_REWARD;
    p.paintEarned += DRONE_REWARD;
    p.stats.drones += 1;
    p.lastResult = { correct: true, gained: DRONE_REWARD, answer: '보급 드론 도착', at: now };
    changed = true;
  }
  if (changed) {
    checkMissions(s, now);
    s.seq += 1;
  }
}

// ---------------------------------------------------------------------------
// 단계 전환
// ---------------------------------------------------------------------------
function captureDeployments(s: AtlasState) {
  return Object.values(s.players).filter((p) => p.deployment?.action === 'CAPTURE');
}

/**
 * 2팀 이상이 같은 타일에 출격했거나, 남의 땅을 공격하면서 주인 팀도 수비 출격한 타일.
 * 번짐끼리만 부딪힌 칸은 뺀다. 번개 퀴즈를 풀 학생이 없기 때문이다 (판정은 똑같이 한다).
 */
function contestedTileKeys(s: AtlasState): Set<string> {
  const byTile = new Map<string, Set<TeamId>>();
  for (const p of captureDeployments(s)) {
    for (const k of captureKeys(p.deployment!)) {
      if (!byTile.has(k)) byTile.set(k, new Set());
      byTile.get(k)!.add(p.teamId);
    }
  }
  const direct = new Set(captureDeployments(s).map((p) => p.deployment!.tileKey));
  return new Set([...byTile.entries()].filter(([k, teams]) => teams.size >= 2 && direct.has(k)).map(([k]) => k));
}

/** 여러 칸에서 부딪히면 팀이 많은 칸, 그다음 점수가 큰 칸을 대표 대결로 보여 준다. */
function mainDuel(s: AtlasState, keys: Set<string>): LightningDuel | null {
  const points = (k: string) => (TERRAIN_META as any)[s.tiles[k].terrain]?.points ?? 0;
  const fighters = (id: TeamId, key: string) => captureDeployments(s).filter((p) => p.teamId === id && captureKeys(p.deployment!).includes(key)).length;
  const list = [...keys].map((key) => ({
    key,
    label: s.tiles[key].label,
    teams: s.teams.map((t) => t.id).filter((id) => fighters(id, key) > 0),
  }));
  list.sort((a, b) => b.teams.length - a.teams.length || points(b.key) - points(a.key) || a.key.localeCompare(b.key));
  const top = list[0];
  return top ? { ...top, members: top.teams.map((id) => fighters(id, top.key)), owner: s.tiles[top.key].ownerTeamId } : null;
}

/** 번개 퀴즈를 받지 않은 학생만 승자를 고른다. 문제를 푸는 학생은 문제에 집중한다. */
function canGuess(s: AtlasState, p: AtlasPlayer) {
  return s.phase === 'LIGHTNING' && Boolean(s.duel) && s.pausedRemainingMs === null && Boolean(p.teamId) && !p.lightningQuestionId;
}

function votesOf(s: AtlasState) {
  const voters = Object.values(s.players).filter((p) => p.teamId && !p.lightningQuestionId && (p.connected || p.isBot || p.guess));
  return { voted: voters.filter((p) => p.guess).length, total: voters.length };
}

function beginRound(s: AtlasState, now: number, rng: () => number = Math.random) {
  // 이월 상한(30) → 크리스탈 보너스 순환 분배 (감사 #5)
  for (const t of s.teams) {
    // 이월 상한(30)은 접속 여부와 상관없이 팀원 전원에게 적용한다.
    for (const m of playersOf(s, t.id)) m.paint = Math.min(Math.max(0, Math.floor(m.paint)), 30);
    const members = playersOf(s, t.id).filter((p) => p.connected || p.isBot);
    if (!members.length) continue;
    const crystals = Object.values(s.tiles).filter((x) => x.terrain === 'CRYSTAL' && x.ownerTeamId === t.id).length;
    const res = distributeCrystalBonus(members.map((m) => m.paint), crystals, s.crystalOffsets[t.id] ?? 0);
    members.forEach((m, i) => (m.paint = res.paints[i]));
    s.crystalOffsets[t.id] = res.nextOffset;
    if (crystals > 0) pushLog(s, now, `${t.name} 크리스탈 ${crystals}곳 보급 +${crystals * 30}`);
  }
  for (const p of Object.values(s.players)) {
    p.deployment = null;
    p.gateResults = {};
    p.roundSeen = [];
    p.lightningQuestionId = null;
    p.lightningCorrect = null;
    p.guess = null;
    p.bagPlace = null;
    p.currentQuestionId = null;
    p.lastResult = null;
    p.streak = 0;
    p.dronesThisRound = 0;
    p.droneUntil = null;
    p.sosHidden = null;
  }
  s.duel = null;
  soundAlarm(s, now, rng);
  s.roundSolved = 0;
  s.revealHold = null;
  for (const t of s.teams) {
    s.diplomacy[t.id] = null;
    s.sosPings[t.id] = null;
  }
  // 투표 보상과 장치 보상은 이월 상한(30)을 적용한 뒤에 더해, 물감을 많이 남긴 학생도 온전히 받는다
  for (const p of Object.values(s.players)) {
    p.guessBonus = p.guessHit ? GUESS_PAINT : 0;
    p.paint += p.guessBonus;
    p.paintEarned += p.guessBonus;
    p.guessHit = false;
    p.deviceBonus = (p.deviceHits ?? 0) * DEVICE_REWARD;
    p.paint += p.deviceBonus;
    p.paintEarned += p.deviceBonus;
    p.deviceHits = 0;
  }
  grantSupportPaint(s, now);
  grantUnderdogCrates(s, now);
  // 열린 상자 수만큼 채운다 (자리가 없으면 멈춤)
  while (spawnTreasure(s, now, rng)) {
    /* 부족분을 모두 채울 때까지 */
  }
  setPhase(s, 'CHARGE', now);
}

/** 정한 라운드가 되면 운석 경보를 울린다. 게임에 한 번만 나온다. */
function soundAlarm(s: AtlasState, now: number, rng: () => number) {
  if (!s.meteorOn || s.meteor || s.round !== meteorRound(s.maxRounds)) return;
  const spots = pickSpots(s.tiles, rng);
  if (!spots.length) return;
  const players = Object.values(s.players).filter((p) => p.connected || p.isBot).length;
  s.meteor = { round: s.round, goal: meteorGoal(s.roundSolved ?? 0, players), spots, star: null };
  pushLog(s, now, `운석 경보! 우리 반이 ${s.meteor.goal}문제를 맞히면 막아요.`);
}

const meteorBroken = (s: AtlasState) => Boolean(s.meteor && (s.roundSolved ?? 0) >= s.meteor.goal);

/** 리빌 끝에 운석을 떨어뜨리거나 별조각을 정산한다. 이번 라운드에 할 일이 없으면 null. */
function settleMeteor(s: AtlasState, rng: () => number): RevealMeteor | null {
  const m = s.meteor;
  if (!m) return null;
  if (s.round === m.round) {
    if (meteorBroken(s)) {
      const teams = s.teams.map((t) => t.id);
      m.star = pickStar(s.tiles, teams, rng);
      if (!m.star) return null;
      m.bits = pickBits(s.tiles, teams, m.star, rng);
      return { act: 'STAR', keys: [m.star], bits: m.bits.map((key) => ({ key })) };
    }
    const keys = m.spots[Math.floor(rng() * m.spots.length)];
    const from = Object.fromEntries(keys.map((k) => [k, s.tiles[k].ownerTeamId]));
    for (const k of keys) Object.assign(s.tiles[k], { ownerTeamId: null, shield: null, inkTrap: null });
    return { act: 'HIT', keys, from };
  }
  if (s.round !== m.round + 1 || !m.star) return null;
  const give = (key: string, points: number) => {
    const teamId = s.tiles[key].ownerTeamId;
    if (teamId) s.starTotals![teamId] = (s.starTotals![teamId] ?? 0) + points;
    return teamId;
  };
  const teamId = give(m.star, STAR_POINTS);
  return { act: 'AWARD', keys: [m.star], teamId, bits: (m.bits ?? []).map((key) => ({ key, teamId: give(key, BIT_POINTS) })) };
}

function meteorLine(s: AtlasState, m: RevealMeteor): string {
  const at = m.keys.map((k) => s.tiles[k].label).join('·');
  if (m.act === 'HIT') return `운석이 ${at}에 떨어져 빈 땅이 됐어요.`;
  const bits = m.bits ?? [];
  if (m.act === 'STAR') return bits.length ? `운석을 막아 ${at}에 별조각이, 섬 곳곳에 작은 별 ${bits.length}개가 떨어졌어요.` : `운석을 막아 ${at}에 별조각이 떨어졌어요.`;
  const got = s.teams.flatMap((t) => {
    const n = bits.filter((b) => b.teamId === t.id).length;
    return n ? [`${t.name.split(' ')[0]} +${n * BIT_POINTS}점`] : [];
  });
  const big = m.teamId ? `${teamName(s, m.teamId)} 팀이 별조각 ${at} 칸을 차지해 +${STAR_POINTS}점!` : `별조각 ${at} 칸을 가진 팀이 없었어요.`;
  return got.length ? `${big} 작은 별: ${got.join(' · ')}` : big;
}

/**
 * 살아 있는 보물 상자가 팀 수보다 적으면 중립 초원에 1개를 새로 떨어뜨린다. beginRound가 부족분만큼 반복해 부른다.
 * 자리: 팀별 "가장 가까운 우리 땅까지 거리"의 차이가 가장 작은 칸들 중 무작위 (특정 팀 앞마당에 떨어지지 않게).
 */
export function spawnTreasure(s: AtlasState, now: number, rng: () => number = Math.random): string | null {
  const live = Object.values(s.tiles).filter((t) => t.treasure).length;
  if (live >= s.teams.length) return null;
  const teams = s.teams.map((t) => t.id);
  // 점수를 정산하기 전의 별 칸에는 상자를 겹치지 않는다. 겹치면 별에 상자가 가린다.
  const stars = s.meteor?.star && s.round <= s.meteor.round + 1 ? [s.meteor.star, ...(s.meteor.bits ?? [])] : [];
  const cands = Object.values(s.tiles)
    .filter((t) => t.terrain === 'MEADOW' && !t.ownerTeamId && !t.treasure && !t.inkTrap && !stars.includes(t.key))
    .map((t) => ({ t, ...teamDistances(s.tiles, teams, t) }))
    .filter((c) => c.near >= 1);
  if (!cands.length) return null;
  const best = Math.min(...cands.map((c) => c.spread));
  const pool = cands.filter((c) => c.spread === best);
  const pick = pool[Math.floor(rng() * pool.length)].t;
  pick.treasure = true;
  pushLog(s, now, `${pick.label}에 보물 상자가 새로 떨어졌어요.`);
  return pick.key;
}

function startReveal(s: AtlasState, now: number, rng: () => number) {
  resolveRound(s, now, rng);
  setPhase(s, 'REVEAL', now);
  s.revealAt = now;
  // 대결 장면이 여럿이면 마지막 점수 장면까지 볼 수 있게 리빌을 늘린다
  const showMs = (s.lastReveal?.steps ?? []).reduce((sum, x) => sum + x.ms, 0);
  s.phaseEndsAt = now + Math.max(PHASE_SECONDS.REVEAL * 1000, showMs);
}

export function advancePhase(s: AtlasState, now: number, rng: () => number = Math.random): ActionResult {
  normalize(s);
  switch (s.phase) {
    case 'LOBBY':
      return startGame(s, now, rng);
    case 'CHARGE':
      // 교사가 일찍 넘겨도 날고 있던 드론은 보급을 마친다.
      landDrones(s, now, true);
      for (const p of Object.values(s.players)) {
        p.currentQuestionId = null;
        p.currentDifficulty = null;
        p.sosHidden = null;
      }
      settleOffers(s);
      setPhase(s, 'DEPLOY', now);
      break;
    case 'DEPLOY': {
      const contested = contestedTileKeys(s);
      if (contested.size > 0) {
        for (const p of captureDeployments(s)) {
          if (!contested.has(p.deployment!.tileKey)) continue;
          const q = pickFreshQuestion(s, p, 'easy', rng);
          p.lightningQuestionId = q?.id ?? null;
          if (q) markSeen(p, q.id);
          p.lightningCorrect = null;
        }
        s.duel = mainDuel(s, contested);
        setPhase(s, 'LIGHTNING', now);
        pushLog(s, now, `충돌 ${contested.size}곳 · 번개 퀴즈 ${PHASE_SECONDS.LIGHTNING}초!`);
        break;
      }
      startReveal(s, now, rng);
      break;
    }
    case 'LIGHTNING':
      startReveal(s, now, rng);
      break;
    case 'REVEAL':
      if (s.round >= s.maxRounds) {
        setPhase(s, 'RESULT', now);
        pushLog(s, now, '게임 종료! 결산을 확인하세요.');
      } else {
        s.round += 1;
        beginRound(s, now, rng);
        pushLog(s, now, `${s.round}라운드 시작${s.round === s.maxRounds ? ' · 피버! 노선 점수 2배' : ''}`);
      }
      break;
    case 'RESULT':
      return { ok: false, error: '이미 끝난 게임이에요.' };
  }
  s.seq += 1;
  return { ok: true };
}

export function togglePause(s: AtlasState, now: number) {
  if (s.phaseEndsAt === null && s.pausedRemainingMs === null) return;
  normalize(s);
  if (s.pausedRemainingMs === null) {
    s.pausedRemainingMs = Math.max(0, (s.phaseEndsAt ?? now) - now);
    s.phaseEndsAt = null;
    s.pausedAt = now;
  } else {
    s.phaseEndsAt = now + s.pausedRemainingMs;
    s.pausedRemainingMs = null;
    // 멈춘 시간만큼 날고 있던 드론의 도착 시각도 미룬다
    const paused = Math.max(0, now - (s.pausedAt ?? now));
    for (const p of Object.values(s.players)) if (p.droneUntil !== null) p.droneUntil += paused;
    if (s.revealAt !== undefined) s.revealAt += paused;
    s.pausedAt = null;
  }
  s.seq += 1;
}

/**
 * 교사 시간 조절 (+/−). 줄일 때는 남은 시간이 MIN_LEFT_MS 아래로 내려가지 않는다.
 * 이미 그보다 적게 남았으면 줄이지 않는다.
 */
export function addSeconds(s: AtlasState, sec: number, now: number) {
  const adjust = (left: number) => {
    if (sec > 0) return Math.max(0, left) + sec * 1000;
    if (left <= MIN_LEFT_MS) return left;
    return Math.max(MIN_LEFT_MS, left + sec * 1000);
  };
  const left = s.phaseEndsAt !== null ? s.phaseEndsAt - now : s.pausedRemainingMs;
  if (left === null || !Number.isFinite(sec) || sec === 0) return;
  const next = adjust(left);
  if (next === left) return;
  if (s.phaseEndsAt !== null) s.phaseEndsAt = now + next;
  else s.pausedRemainingMs = next;
  s.seq += 1;
}

/** 호스트가 주기적으로 부른다. 시간이 끝난 단계를 넘기고 봇을 움직인다. 바뀌면 true. */
export function tick(s: AtlasState, now: number, rng: () => number = Math.random): boolean {
  normalize(s);
  const before = s.seq;
  if (s.phase === 'CHARGE' && s.pausedRemainingMs === null) landDrones(s, now, false);
  runBots(s, now, rng);
  if (s.phase === 'REVEAL' && s.pausedRemainingMs === null && holding(s)) {
    const at = revealStepAt(s.lastReveal!.steps!, now - (s.revealAt ?? now));
    if (at > (s.revealStep ?? 0)) {
      s.revealStep = at;
      s.seq += 1;
    }
  }
  if (s.phaseEndsAt !== null && now >= s.phaseEndsAt) advancePhase(s, now, rng);
  return s.seq !== before;
}

// ---------------------------------------------------------------------------
// 판정 (리빌)
// ---------------------------------------------------------------------------
function teamName(s: AtlasState, id: TeamId | null | undefined) {
  return s.teams.find((t) => t.id === id)?.name ?? '중립';
}

export function resolveRound(s: AtlasState, now: number, rng: () => number = Math.random) {
  normalize(s);
  const tiles = tileMap(s);
  const lines: string[] = [];
  const players = Object.values(s.players);
  const bountyTeam = bountyTarget(s);
  const ownerBefore = new Map([...tiles.values()].map((t) => [t.key, t.ownerTeamId]));
  const routeBefore = new Map(s.teams.map((t) => [t.id, calculateLandmarkRouteBonus(tiles, t.id, false).totalBonus]));
  const facesOf = () => [...tiles.values()].map((t) => ({ key: t.key, q: t.q, r: t.r, terrain: t.terrain, label: t.label, owner: t.ownerTeamId as TeamId | null }));
  const landBefore = facesOf();
  const paintBefore = new Map(players.map((p) => [p.id, p.paint]));
  const before = {
    faces: new Map([...tiles.values()].map((t) => [t.key, { owner: t.ownerTeamId as TeamId | null, shield: Boolean(t.shield), treasure: Boolean(t.treasure) }])),
    scores: structuredClone(s.scores),
    ranks: competitionRanks(s),
    bags: structuredClone(s.bags),
    lastLog: s.log[0],
    progress: new Map(players.map((p) => [p.id, { missionDone: Boolean(p.mission?.done), progress: missionProgress(p).progress }])),
  };
  // 방어 코팅·먹물 함정을 놓은 학생 (발동 기록용). 이번 라운드 설치분은 아래에서 채운다.
  const placers = new Map<string, { shield?: string; trap?: string }>();
  for (const t of tiles.values()) {
    if (t.shield?.placedBy) placers.set(t.key, { ...(placers.get(t.key) ?? {}), shield: t.shield.placedBy });
    if (t.inkTrap?.placedBy) placers.set(t.key, { ...(placers.get(t.key) ?? {}), trap: t.inkTrap.placedBy });
  }
  const placedOk = new Set<string>();
  // 번개 퀴즈를 연 칸은 방어 코팅 등으로 싸움 없이 끝나도 승부 장면을 보여 준다
  const contested = s.phase === 'LIGHTNING' ? contestedTileKeys(s) : new Set<string>();

  // 1) 방어 코팅·먹물 함정 설치 (비용은 설치 성공 시에만 차감, 같은 타일 중복 구매는 1회만)
  for (const p of players) {
    const d = p.deployment;
    if (!d || d.action === 'CAPTURE') continue;
    const tile = tiles.get(d.tileKey);
    if (!tile) continue;
    const owned = new Set([...tiles.values()].filter((t) => t.ownerTeamId === p.teamId).map((t) => t.key));
    const adj = getNeighbors(tile.q, tile.r).some((n: { key: string }) => owned.has(n.key));
    const res = placeTacticalDefense(tile, d.action, p.teamId, s.round, adj);
    if (res.ok) {
      p.paint = Math.max(0, p.paint - (res.cost ?? 0));
      placedOk.add(p.id);
      if (d.action === 'SHIELD') {
        tile.shield!.placedBy = p.id;
        placers.set(tile.key, { ...(placers.get(tile.key) ?? {}), shield: p.id });
        lines.push(`${teamName(s, p.teamId)} · ${tile.label} 방어 코팅`);
      } else {
        tile.inkTrap!.placedBy = p.id;
        placers.set(tile.key, { ...(placers.get(tile.key) ?? {}), trap: p.id });
      }
    }
  }

  // 1.5) 가방에서 꺼낸 코팅·함정 (물감이 들지 않는다). 같은 칸에 산 장치가 먼저 있으면 가방에 남긴다.
  const toolNotes = new Map<string, ToolNote[]>();
  const note = (id: string | undefined, n: ToolNote) => {
    if (id && s.players[id]) toolNotes.set(id, [...(toolNotes.get(id) ?? []), n]);
  };
  const last = s.round >= s.maxRounds;
  const devices: NonNullable<RevealSummary['devices']> = [];
  const deviceWorked = (id: string, kind: DeviceKind, tileLabel: string, did: string) => {
    s.players[id].deviceHits = (s.players[id].deviceHits ?? 0) + 1;
    note(id, { kind, tileLabel, result: 'WORKED', text: `내 ${tileLabel} ${TOOLS[kind].name}: ${did}${last ? '' : ` 보상 물감 +${DEVICE_REWARD}`}` });
  };
  const usedTool = new Set<TeamId>();
  const bagPlaced = new Map<string, string>(); // playerId -> 영수증에 적을 말
  for (const p of players) {
    const b = p.bagPlace;
    const tile = b && tiles.get(b.tileKey);
    if (!b || !tile) continue;
    if (usedTool.has(p.teamId) || !hasTool(s, p.teamId, b.kind)) {
      note(p.id, { kind: b.kind, tileLabel: tile.label, result: 'KEPT', text: `팀원이 먼저 도구를 써서 ${tile.label}에 ${TOOLS[b.kind].name}을 놓지 못했어요. 도구는 라운드에 팀에서 1개만 써요.` });
      continue;
    }
    const adj = getNeighbors(tile.q, tile.r).some((n: { key: string }) => tiles.get(n.key)?.ownerTeamId === p.teamId);
    if (!placeTacticalDefense(tile, b.kind, p.teamId, s.round, adj).ok) {
      note(p.id, { kind: b.kind, tileLabel: tile.label, result: 'KEPT', text: `${tile.label}에 이미 다른 장치가 있어서 ${TOOLS[b.kind].name} 도구는 가방에 남았어요.` });
      continue;
    }
    usedTool.add(p.teamId);
    bagPlaced.set(p.id, `${tile.label}에 ${TOOLS[b.kind].name}을 놓았어요`);
    const { returned } = takeTool(s, p.teamId, b.kind)!;
    Object.assign((b.kind === 'SHIELD' ? tile.shield : tile.inkTrap)!, { placedBy: p.id, ...(returned ? { returned } : {}) });
    placers.set(tile.key, { ...(placers.get(tile.key) ?? {}), [b.kind === 'SHIELD' ? 'shield' : 'trap']: p.id });
    if (b.kind === 'SHIELD') lines.push(`${teamName(s, p.teamId)} · ${tile.label} 방어 코팅`);
  }

  // 2) 점령 출격 → 엔진 판정 (투자 물감은 출격 시 소모)
  //    도구: 급행 점프는 합법 칸 검사에서 이미 처리했다. 물감 폭탄은 이웃 2칸에 같은 전투력으로 함께 출격한다.
  const usedCards: Array<{ teamId: TeamId; kind: CardKind; player: AtlasPlayer }> = [];
  const splashOf = new Map<string, string[]>(); // playerId -> 폭탄 이웃 칸
  const deployments: any[] = [];
  // 급행 점프로 고른 칸이 일반 인접 칸인지는 판정 전 보드로 미리 확인한다
  const adjacentOk = new Map<string, boolean>();
  for (const p of players) {
    const d = p.deployment;
    if (d?.action === 'CAPTURE' && d.card === 'EXPRESS') adjacentOk.set(p.id, isAdjacentCapture(s, d.tileKey, p.teamId));
  }
  const voidExpress = new Set<string>();
  for (const p of players) {
    const d = p.deployment;
    if (!d || d.action !== 'CAPTURE') continue;
    const cardOk = Boolean(d.card) && hasTool(s, p.teamId, d.card!) && !usedTool.has(p.teamId);
    // 동시에 들어온 두 번째 급행 점프: 도구를 못 쓰면 인접 칸이 아닌 출격은 무효 (물감도 쓰지 않는다)
    if (d.card === 'EXPRESS' && !cardOk && !adjacentOk.get(p.id)) {
      voidExpress.add(p.id);
      continue;
    }
    const paint = Math.min(d.paint, p.paint);
    p.paint -= paint;
    const base = {
      teamId: p.teamId,
      playerId: p.id,
      investedPaint: paint,
      memberCount: 1,
      lightningQuizCorrect: p.lightningCorrect === true,
    };
    deployments.push({ ...base, tileKey: d.tileKey, gateQuizCorrect: d.gateCorrect === true });
    // 번짐 칸은 정해진 물감으로 싸운다. 번개 정답은 직접 고른 칸에만 붙는다.
    const spread = d.spread && p.paint >= SPREAD_COST ? d.spread : null;
    if (spread) {
      p.paint -= SPREAD_COST;
      deployments.push({ ...base, tileKey: spread, investedPaint: SPREAD_COST, lightningQuizCorrect: false, gateQuizCorrect: false });
    }
    if (cardOk && d.card) {
      takeTool(s, p.teamId, d.card);
      usedTool.add(p.teamId);
      usedCards.push({ teamId: p.teamId, kind: d.card, player: p });
      if (d.card === 'BOMB') {
        const extra = bombSplashKeys(s, d.tileKey, p.teamId, spread);
        splashOf.set(p.id, extra);
        for (const k of extra) deployments.push({ ...base, tileKey: k, lightningQuizCorrect: false, gateQuizCorrect: false });
      }
    }
  }
  for (const c of usedCards) {
    lines.push(`${teamName(s, c.teamId)} ${TOOLS[c.kind].name} 사용`);
  }
  // 비밀 미션과 어워드는 직접 고른 칸만 센다. 번짐까지 세면 "2번" 미션이 한 라운드에 끝난다.
  const isSpread = (id: string, key: string) => s.players[id].deployment?.spread === key;
  // 협동 출격 기록 (같은 칸·같은 팀 2명 이상)
  const byTileTeam = new Map<string, string[]>();
  for (const d of deployments) {
    const k = `${d.tileKey}|${d.teamId}`;
    if (!byTileTeam.has(k)) byTileTeam.set(k, []);
    const arr = byTileTeam.get(k)!;
    if (!arr.includes(d.playerId)) arr.push(d.playerId);
  }
  for (const [k, ids] of byTileTeam) {
    if (ids.length >= 2) for (const id of ids) if (!isSpread(id, k.split('|')[0])) s.players[id].stats.coop += 1;
  }
  const contributors = (tileKey: string, teamId: TeamId) => byTileTeam.get(`${tileKey}|${teamId}`) ?? [];
  // 무효가 된 급행 점프를 빼면 한 팀만 남는 칸은 대결이 아니다
  for (const k of contested) if (s.teams.filter((t) => contributors(k, t.id).length).length < 2) contested.delete(k);

  const prevRanks = new Map(Object.entries(s.prevRanks));
  const { events } = resolvePhase3Round({
    tiles,
    deployments,
    prevRoundRanks: prevRanks,
    currentRound: s.round,
    teamIds: s.teams.map((t) => t.id),
    maxPaintByTeam: undefined,
  }) as { events: any[] };

  const clashes: NonNullable<RevealSummary['clashes']> = [];
  const capturedKeys: string[] = [];
  const flippedKeys: string[] = [];
  const anchorKeys: string[] = [];
  const captures: Record<TeamId, RevealCapture[]> = {};
  const duels: RevealDuel[] = [];
  const flips: Array<{ teamId: TeamId; anchor: string | null; keys: string[] }> = [];
  const namesOf = (key: string, teamId: TeamId) => contributors(key, teamId).map((id) => s.players[id].name);
  const tileOutcome = new Map<string, any>(); // tileKey -> 판정 이벤트 (영수증용)
  const addDuel = (key: string, winner: TeamId | null, changed: boolean, tie = false) => {
    const here = events.filter((e) => e.tileKey === key);
    const contenders: any[] = here.find((e) => e.contenders)?.contenders ?? [];
    const outOf = (id: TeamId): DuelSide['out'] =>
      here.some((e) => e.type === 'BELOW_MIN_INVEST' && e.teamId === id) ? 'SHORT'
      : here.some((e) => e.type === 'SHIELD_BLOCKED' && e.blockedTeams.includes(id)) ? 'SHIELD'
      : here.some((e) => e.type === 'INK_TRAP_TRIGGERED' && e.victims.some((v: any) => v.teamId === id)) ? 'TRAP'
      : here.some((e) => e.type === 'SHIELD_BLOCKED') ? undefined
      : 'GATE';
    const sides = s.teams.map((t) => t.id).filter((id) => contributors(key, id).length).map((teamId): DuelSide => {
      const c = contenders.find((x) => x.teamId === teamId);
      const side: DuelSide = { teamId, bet: c?.paint ?? 0, coop: c?.coop ?? 0, quiz: c?.lightning ?? 0, power: c?.power ?? 0, members: contributors(key, teamId).length };
      const out = c ? undefined : outOf(teamId);
      return out ? { ...side, out } : side;
    });
    duels.push({ key, teams: sides.map((x) => x.teamId), sides, from: ownerBefore.get(key) ?? null, tie, winner, changed, names: winner ? namesOf(key, winner) : [] });
  };
  for (const e of events) {
    if (e.tileKey && e.type !== 'ENCIRCLEMENT') {
      // 같은 칸에 이벤트가 여럿이면(최소량 미달 + 충돌 등) 팀별로 남긴다
      const arr = tileOutcome.get(e.tileKey) ?? [];
      arr.push(e);
      tileOutcome.set(e.tileKey, arr);
    }
    switch (e.type) {
      case 'SOLO_CAPTURE':
      case 'CONFLICT_RESOLVED': {
        const changed = e.winnerTeamId && ownerBefore.get(e.tileKey) !== e.winnerTeamId;
        if (changed) {
          capturedKeys.push(e.tileKey);
          const tile = tiles.get(e.tileKey)!;
          const prevOwner = ownerBefore.get(e.tileKey);
          for (const id of contributors(e.tileKey, e.winnerTeamId)) {
            const st = s.players[id].stats;
            st.captures += 1;
            if ((tile.terrain === 'MEADOW' || tile.terrain === 'LANDMARK') && !isSpread(id, e.tileKey)) st.landCaptures += 1;
            if (prevOwner && prevOwner !== e.winnerTeamId) st.reversals += 1;
            if (bountyTeam && prevOwner === bountyTeam) st.bountyTakes += 1;
            if (e.type === 'CONFLICT_RESOLVED' && s.players[id].lightningCorrect && !isSpread(id, e.tileKey)) st.lightningWins += 1;
          }
        }
        if (e.type === 'CONFLICT_RESOLVED') {
          // 동점이라 그대로면 winnerTeamId가 원래 주인이다. 그 팀이 싸우지 않았으면 승자가 없다.
          const winner: TeamId | null = e.contenders.some((c: { teamId: string }) => c.teamId === e.winnerTeamId) ? e.winnerTeamId : null;
          addDuel(e.tileKey, winner, Boolean(changed), Boolean(e.tieReason));
        } else if (contested.has(e.tileKey)) {
          addDuel(e.tileKey, e.winnerTeamId, Boolean(changed));
        } else if (changed) {
          (captures[e.winnerTeamId] ??= []).push({ key: e.tileKey, names: namesOf(e.tileKey, e.winnerTeamId) });
        }
        if (e.type === 'CONFLICT_RESOLVED') {
          // Publish only the team colours already named in the public verdict.
          if (tiles.get(e.tileKey)?.ownerTeamId === e.winnerTeamId) {
            clashes.push({ key: e.tileKey, teams: e.contenders.map((c: { teamId: string }) => c.teamId) });
          }
          const vs = e.contenders.map((c: any) => `${teamName(s, c.teamId)} ${c.power}`).join(' vs ');
          lines.push(`${e.tileLabel} 충돌: ${vs} → ${changed ? `${teamName(s, e.winnerTeamId)} 점령` : '변화 없음'}`);
        } else if (changed) {
          lines.push(`${teamName(s, e.winnerTeamId)} · ${e.tileLabel} 점령`);
        }
        break;
      }
      case 'SHIELD_BLOCKED': {
        devices.push({ teamId: e.defenderTeamId, kind: 'SHIELD', label: e.tileLabel });
        const who = placers.get(e.tileKey)?.shield;
        if (who && s.players[who]) {
          s.players[who].stats.shieldBlocks += 1;
          deviceWorked(who, 'SHIELD', e.tileLabel, `${e.blockedTeams.map((t: string) => teamName(s, t)).join('·')} 공격을 막았어요.`);
        }
        lines.push(`${e.tileLabel} 방어 코팅이 ${e.blockedTeams.map((t: string) => teamName(s, t)).join('·')} 공격을 막았어요`);
        break;
      }
      case 'INK_TRAP_TRIGGERED': {
        devices.push({ teamId: e.trapperTeamId, kind: 'INK_TRAP', label: e.tileLabel });
        const who = placers.get(e.tileKey)?.trap;
        if (who && s.players[who]) {
          s.players[who].stats.trapHits += 1;
          deviceWorked(who, 'INK_TRAP', e.tileLabel, `${e.victims.map((v: any) => teamName(s, v.teamId)).join('·')} 출격을 실패시켰어요.`);
        }
        // 이슈 #8 R-7 확정: 투자 물감은 모두 소모 + 보유 물감에서 투자량의 50%를 추가로 잃는다.
        for (const v of e.victims) {
          for (const pid of v.playerIds ?? []) {
            const victim = s.players[pid];
            const d = victim?.deployment;
            if (victim && d) victim.paint = Math.max(0, victim.paint - Math.ceil((isSpread(pid, e.tileKey) ? SPREAD_COST : d.paint) * 0.5));
          }
        }
        lines.push(`${e.tileLabel} 먹물 함정! ${e.victims.map((v: any) => teamName(s, v.teamId)).join('·')} 출격 실패`);
        break;
      }
      case 'DEVICE_EXPIRED': {
        // 작동하지 않은 장치는 한 번 가방으로 돌아온다. 마지막 라운드에는 다시 쓸 수 없으므로 돌려주지 않는다.
        if (last) break;
        const kind = e.kind as DeviceKind;
        const back = !e.returned && bagOf(s, e.teamId).length < BAG_SIZE;
        if (back) bagOf(s, e.teamId).push({ kind, returned: true });
        note(e.placedBy, {
          kind,
          tileLabel: e.tileLabel,
          result: back ? 'BACK' : 'GONE',
          text: `${e.tileLabel} ${TOOLS[kind].name}: ${back ? '아무도 오지 않아 가방으로 돌아왔어요. 물감 없이 다시 놓을 수 있어요.' : e.returned ? '이번에도 아무도 오지 않아 사라졌어요.' : '가방이 가득 차서 돌아오지 못했어요.'}`,
        });
        break;
      }
      case 'DEVICE_LOST':
        note(e.placedBy, { kind: e.kind, tileLabel: e.tileLabel, result: 'GONE', text: `${e.tileLabel} ${TOOLS[e.kind as DeviceKind].name}: 땅이 포위로 넘어가서 사라졌어요.` });
        break;
      case 'GATE_FAILED_NEUTRAL':
        lines.push(`${e.tileLabel} 관문 퀴즈 실패 · 중립 유지`);
        break;
      case 'BELOW_MIN_INVEST':
        lines.push(`${teamName(s, e.teamId)} · ${e.tileLabel} 물감 부족 (${e.investedPaint}/${e.minInvest})`);
        break;
      case 'ENCIRCLEMENT':
        flippedKeys.push(...e.flippedTileKeys);
        flips.push({ teamId: e.teamId, anchor: e.anchorTileKey ?? null, keys: [...e.flippedTileKeys] });
        anchorKeys.push(e.anchorTileKey);
        s.encircleTotals[e.teamId] = (s.encircleTotals[e.teamId] ?? 0) + e.bonusPoints;
        for (const id of contributors(e.anchorTileKey, e.teamId)) s.players[id].stats.anchors += 1;
        lines.push(`${teamName(s, e.teamId)} · ${e.hudSummary.replace(/->/g, '→')}`);
        break;
      default:
        break;
    }
  }

  // 방어 코팅·함정·관문 때문에 싸우지 못한 칸. 코팅을 씌운 팀이 함께 지키러 왔으면 그 팀이 이긴 것이다.
  for (const k of contested) {
    if (duels.some((d) => d.key === k)) continue;
    const defender = events.find((e) => e.type === 'SHIELD_BLOCKED' && e.tileKey === k)?.defenderTeamId;
    addDuel(k, defender && contributors(k, defender).length ? defender : null, false);
  }

  // 2.5) 보물 상자: 이번 라운드에 주인이 생긴(바뀐) 상자 칸은 새 주인 팀이 연다
  const treasures: NonNullable<RevealSummary['treasures']> = [];
  for (const t of tiles.values()) {
    if (!t.treasure || !t.ownerTeamId || ownerBefore.get(t.key) === t.ownerTeamId) continue;
    const team = t.ownerTeamId;
    t.treasure = false;
    const kind: TreasureKind = last ? 'POINTS' : 'TOOL';
    // 물감을 가장 많이 건 학생이 고른다. 포위로 넘어온 칸이면 팀원 누구나 고른다.
    const opener = contributors(t.key, team)
      .filter((id) => s.players[id])
      .sort((a, b) => (s.players[b].deployment?.paint ?? 0) - (s.players[a].deployment?.paint ?? 0))[0];
    if (last) s.boxTotals![team] = (s.boxTotals![team] ?? 0) + LAST_BOX_POINTS;
    else s.offers.push({ id: `box-${s.round}-${t.key}`, teamId: team, playerId: opener ?? null, tools: drawTools(rng), from: 'BOX' });
    const title = last ? `팀 점수 +${LAST_BOX_POINTS}` : '도구 2개 중 1개 고르기';
    treasures.push({ tileKey: t.key, label: t.label, teamId: team, kind, title });
    lines.push(`${teamName(s, team)} · ${t.label} 보물 상자 → ${title}`);
  }

  // 3) 현상금: 직전 라운드 단독 1등 팀의 땅이 다른 팀으로 넘어가면 (직접 점령·포위 모두) 그 팀에 누적 +15 / 수도 +30
  const bountyGains: Record<TeamId, number> = {};
  if (bountyTeam) {
    for (const t of tiles.values()) {
      if (ownerBefore.get(t.key) !== bountyTeam || !t.ownerTeamId || t.ownerTeamId === bountyTeam) continue;
      const pts = t.terrain === 'CAPITAL' ? BOUNTY_CAPITAL : BOUNTY_TILE;
      bountyGains[t.ownerTeamId] = (bountyGains[t.ownerTeamId] ?? 0) + pts;
    }
    for (const [id, pts] of Object.entries(bountyGains)) {
      s.bountyTotals[id] = (s.bountyTotals[id] ?? 0) + pts;
      lines.push(`${teamName(s, id)} 현상금 +${pts} (${teamName(s, bountyTeam)} 땅 탈환)`);
    }
  }

  // 4) 랜드마크 노선 (누적). 마지막 라운드는 2배 (피버)
  const routeGains: Record<TeamId, number> = {};
  const fever = s.round === s.maxRounds;
  const landAfter = facesOf();
  const routes = Object.fromEntries(s.teams.map((t) => [t.id, routeChange(landBefore, landAfter, t.id, fever)]));
  for (const t of s.teams) {
    const r = calculateLandmarkRouteBonus(tiles, t.id, fever);
    routeGains[t.id] = r.totalBonus;
    s.routeTotals[t.id] = (s.routeTotals[t.id] ?? 0) + r.totalBonus;
    if (r.totalBonus > 0) lines.push(`${t.name} 랜드마크 노선 +${r.totalBonus}${fever ? ' (피버 2배)' : ''}`);
    // 노선이 새로 길어졌다면, 이번 라운드에 랜드마크를 직접 칠한 학생이 "마지막 한 칸"
    const plain = calculateLandmarkRouteBonus(tiles, t.id, false).totalBonus;
    if (plain > (routeBefore.get(t.id) ?? 0)) {
      for (const k of capturedKeys) {
        if (tiles.get(k)?.ownerTeamId !== t.id || tiles.get(k)?.terrain !== 'LANDMARK') continue;
        for (const id of contributors(k, t.id)) s.players[id].stats.anchors += 1;
      }
    }
  }

  s.tiles = Object.fromEntries(tiles.entries());
  recomputeScores(s);
  // 다음 라운드 동점 판정용 순위
  // 동점 팀은 같은 순위 (경쟁 순위: 1, 1, 3 …) — 배열 순서가 동점 판정에 영향을 주지 않도록
  s.prevRanks = competitionRanks(s);

  // 5) 개인 영수증 (학생 폰 전용)
  for (const p of players) {
    const d = p.deployment;
    const spent = Math.max(0, (paintBefore.get(p.id) ?? 0) - p.paint);
    const carry = Math.min(30, p.paint);
    const base = { round: s.round, paintSpent: spent, paintLeft: p.paint, carryNext: carry, card: d?.card ?? null };
    if (!d) {
      const placed = bagPlaced.get(p.id);
      p.receipt = { ...base, action: null, tileLabel: null, ok: Boolean(placed), headline: placed ?? '이번 라운드는 출격하지 않았어요', detail: `물감 ${p.paint} 중 ${carry}까지 다음 라운드로 넘어가요.` };
      continue;
    }
    const tile = tiles.get(d.tileKey);
    const label = tile?.label ?? d.tileKey;
    if (d.action !== 'CAPTURE') {
      const ok = placedOk.has(p.id);
      p.receipt = {
        ...base,
        action: d.action,
        tileLabel: label,
        ok,
        headline: ok ? `${label} ${d.action === 'SHIELD' ? '방어 코팅' : '먹물 함정'} 설치` : `${label} 설치 실패`,
        detail: ok ? `다음 라운드가 끝날 때까지 기다려요. 작동하면 물감 +${DEVICE_REWARD}, 아무도 오지 않으면 가방으로 돌아와요.` : '같은 칸에 이미 다른 장치가 있었어요.',
      };
      continue;
    }
    const evs: any[] = tileOutcome.get(d.tileKey) ?? [];
    const won = tile?.ownerTeamId === p.teamId;
    let headline = won ? `${label} 점령 성공!` : `${label} 점령 실패`;
    let detail = '';
    const below = evs.find((e) => e.type === 'BELOW_MIN_INVEST' && e.teamId === p.teamId);
    const shield = evs.find((e) => e.type === 'SHIELD_BLOCKED' && e.blockedTeams.includes(p.teamId));
    const trap = evs.find((e) => e.type === 'INK_TRAP_TRIGGERED' && e.victims.some((v: any) => v.teamId === p.teamId));
    const gate = evs.find((e) => e.type === 'GATE_FAILED_NEUTRAL');
    const fight = evs.find((e) => e.type === 'CONFLICT_RESOLVED' || e.type === 'SOLO_CAPTURE');
    if (below) detail = `팀 합계 물감 ${below.investedPaint}이 최소 ${below.minInvest}보다 적었어요.`;
    else if (shield) detail = '상대의 방어 코팅에 막혔어요.';
    else if (trap) detail = '먹물 함정에 걸려 물감을 더 잃었어요.';
    else if (gate && !won) detail = '첫 점령 관문 퀴즈를 통과하지 못했어요.';
    else if (fight?.type === 'CONFLICT_RESOLVED') {
      const mine = fight.contenders.find((c: any) => c.teamId === p.teamId)?.power ?? 0;
      const top = Math.max(...fight.contenders.map((c: any) => c.power));
      detail = won ? `전투력 ${mine}로 이겼어요.` : mine === top ? `전투력 ${mine} 동점이라 판세가 그대로예요.` : `전투력 ${mine} vs ${top}로 졌어요.`;
    } else if (won) detail = '단독 출격으로 바로 칠했어요.';
    else if (flippedKeys.includes(d.tileKey)) {
      headline = `${label} 포위로 넘어갔어요`;
      detail = '다른 팀이 둘러싸 뒤집었어요.';
    }
    const splash = splashOf.get(p.id);
    if (splash?.length) {
      const painted = splash.filter((k) => tiles.get(k)?.ownerTeamId === p.teamId);
      const blocked = splash.filter((k) => tiles.get(k)?.ownerTeamId !== p.teamId);
      if (painted.length) detail += ` 폭탄이 ${painted.map((k) => tiles.get(k)?.label ?? k).join('·')}도 함께 칠했어요.`;
      if (blocked.length) detail += ` 폭탄이 ${blocked.map((k) => tiles.get(k)?.label ?? k).join('·')}에서는 막혔어요.`;
    }
    if (voidExpress.has(p.id)) {
      headline = `${label} 출격 무효`;
      detail = '가방의 도구를 다른 팀원이 먼저 써서 2칸 점프를 할 수 없었어요. 물감은 그대로예요.';
    }
    const box = won ? treasures.find((x) => x.tileKey === d.tileKey && x.teamId === p.teamId) : undefined;
    if (box) detail += ` 보물 상자를 열었어요: ${box.title}.`;
    const spreadTile = d.spread && !voidExpress.has(p.id) ? tiles.get(d.spread) : undefined;
    const spread = spreadTile ? { tileLabel: spreadTile.label, ok: spreadTile.ownerTeamId === p.teamId } : null;
    if (spread) detail += spread.ok ? ` ${spread.tileLabel}까지 번져 함께 칠했어요.` : ` ${spread.tileLabel} 번짐은 막혔어요.`;
    p.receipt = { ...base, spread, action: 'CAPTURE', tileLabel: label, ok: Boolean(won) && !voidExpress.has(p.id), headline, detail: detail.trim() };
  }

  for (const [id, text] of bagPlaced) {
    const r = s.players[id].receipt;
    if (r?.action) r.detail = `${r.detail} ${text}.`.trim();
  }
  const newlyDone = checkMissions(s, now);
  const armed = Object.values(s.tiles).flatMap((t) => [
    ...(t.shield ? [{ t, kind: 'SHIELD' as const, by: t.shield.placedBy }] : []),
    ...(t.inkTrap ? [{ t, kind: 'INK_TRAP' as const, by: t.inkTrap.placedBy }] : []),
  ]);
  const meteor = settleMeteor(s, rng);
  if (meteor?.act === 'HIT') {
    for (const { t, kind, by } of armed) {
      if (meteor.keys.includes(t.key)) note(by, { kind, tileLabel: t.label, result: 'GONE', text: `${t.label} ${TOOLS[kind].name}: 운석이 떨어져서 사라졌어요.` });
    }
  }
  for (const [id, tools] of toolNotes) if (s.players[id].receipt) s.players[id].receipt!.tools = tools;
  if (meteor) {
    lines.unshift(meteorLine(s, meteor));
    recomputeScores(s);
    s.prevRanks = competitionRanks(s);
  }
  if (lines.length === 0) lines.push('이번 라운드는 판세 변화가 없어요.');
  const spotlight = revealSpotlight(events, capturedKeys);
  s.lastReveal = { round: s.round, lines, events, spotlight, clashes, capturedKeys, flippedKeys, anchorKeys, routeGains, routes, bountyGains, missionsCompleted: newlyDone, treasures, devices };

  // 6) 리빌 무대: 판정은 끝났지만 장면 차례가 올 때까지 판정 전 모습을 보여 준다
  const main = duels.find((d) => d.key === s.duel?.key);
  if (main) {
    const guesses = players.filter((p) => p.guess);
    main.guessed = guesses.length;
    main.hits = main.winner ? guesses.filter((p) => p.guess === main.winner).length : 0;
    for (const side of main.sides ?? []) side.votes = guesses.filter((p) => p.guess === side.teamId).length;
    for (const p of guesses) {
      p.guessHit = p.guess === main.winner;
      if (p.guessHit) p.stats.guessHits += 1;
    }
    // 투표를 받은 대결을 마지막에 보여 준다
    duels.splice(duels.indexOf(main), 1);
    duels.push(main);
  }
  const turn = s.teams.length ? s.round % s.teams.length : 0;
  const order = s.teams.map((t) => t.id);
  const steps = buildRevealSteps({ teams: [...order.slice(turn), ...order.slice(0, turn)], captures, duels, mainDuelKey: main?.key, flips, meteor, totalMs: PHASE_SECONDS.REVEAL * 1000 });
  s.lastReveal.steps = steps;
  s.revealStep = 0;
  const lastStep = steps.length - 1;
  const stepOf = (kind: RevealStep['kind']) => steps.findIndex((x) => x.kind === kind);
  const openAt = (p: AtlasPlayer) => {
    const d = p.deployment;
    // 영수증에 두 칸의 결과가 함께 적히므로 늦게 공개되는 칸에 맞춘다
    return d ? Math.max(...captureKeys(d).map((k) => sceneOf(p, k))) : sceneOf(p);
  };
  const sceneOf = (p: AtlasPlayer, key?: string) => {
    if (key && flippedKeys.includes(key)) return stepOf('flip');
    if (key && duels.some((d) => d.key === key)) return steps.findIndex((x) => x.kind === 'duel' && x.duels?.[0]?.key === key);
    const mine = steps.findIndex((x) => x.kind === 'team' && x.teamId === p.teamId);
    return mine >= 0 ? mine : lastStep;
  };
  s.revealHold = {
    tiles: Object.fromEntries([...before.faces].filter(([k, f]) => f.owner !== tiles.get(k)?.ownerTeamId || capturedKeys.includes(k) || contested.has(k))),
    scores: before.scores,
    ranks: before.ranks,
    bags: before.bags,
    bounty: bountyTeam,
    logs: 0,
    players: Object.fromEntries(players.map((p) => [p.id, { openAt: openAt(p), paint: paintBefore.get(p.id) ?? p.paint, ...before.progress.get(p.id)! }])),
  };
  for (const l of lines.slice(0, 6)) pushLog(s, now, l);
  const known = before.lastLog ? s.log.indexOf(before.lastLog) : s.log.length;
  s.revealHold.logs = known < 0 ? s.log.length : known;
}

/** 리빌 장면이 아직 남았는지. 남았으면 공개·비밀 투영은 이미 지나간 장면까지만 내보낸다. */
function holding(s: AtlasState): boolean {
  const steps = s.lastReveal?.steps;
  return s.phase === 'REVEAL' && Boolean(s.revealHold && steps) && (s.revealStep ?? 0) < steps!.length - 1;
}

function projectReveal(s: AtlasState): RevealSummary | null {
  const r = s.lastReveal;
  if (!r) return null;
  if (!holding(s)) return { ...r, events: [] };
  const at = s.revealStep ?? 0;
  const seen = revealedSoFar(r.steps!, at);
  return {
    round: r.round,
    lines: [],
    events: [],
    clashes: (r.clashes ?? []).filter((c) => seen.duels.some((d) => d.key === c.key)),
    capturedKeys: seen.captured,
    flippedKeys: seen.flipped,
    anchorKeys: seen.flipped.length ? r.anchorKeys : [],
    spotlight: seen.flipped.length ? r.spotlight : undefined,
    routeGains: {},
    steps: openSteps(r.steps!, at),
  };
}

export function competitionRanks(s: AtlasState): Record<TeamId, number> {
  const out: Record<TeamId, number> = {};
  for (const t of s.teams) {
    const mine = s.scores[t.id]?.total ?? 0;
    out[t.id] = 1 + s.teams.filter((o) => (s.scores[o.id]?.total ?? 0) > mine).length;
  }
  return out;
}

export function recomputeScores(s: AtlasState) {
  const tiles = tileMap(s);
  for (const t of s.teams) {
    const sc = calculateTeamScore({
      tiles,
      teamId: t.id,
      cumulativeRouteBonus: s.routeTotals[t.id] ?? 0,
      cumulativeEncircleBonus: s.encircleTotals[t.id] ?? 0,
      bountyBonus: s.bountyTotals?.[t.id] ?? 0,
      // 마지막 라운드(피버)는 황금 수도 40 → 80점
      capitalFeverDouble: s.round === s.maxRounds && s.phase !== 'LOBBY',
    });
    const star = s.starTotals?.[t.id] ?? 0;
    const box = s.boxTotals?.[t.id] ?? 0;
    s.scores[t.id] = {
      tilePoints: sc.tilePoints,
      routeBonus: sc.cumulativeRouteBonus,
      encircleBonus: sc.cumulativeEncircleBonus,
      bountyBonus: sc.bountyBonus,
      starBonus: star,
      boxBonus: box,
      total: sc.total + star + box,
      tiles: [...tiles.values()].filter((x) => x.ownerTeamId === t.id).length,
    };
  }
}

// ---------------------------------------------------------------------------
// 봇 (데모·시연용)
// ---------------------------------------------------------------------------
export const BOT_NAMES = ['하늘', '바다', '솔', '별', '나래', '도윤', '서아', '이안', '하린', '지호', '유나', '시우', '로아', '은우', '다온', '라온', '채원', '준', '윤슬', '태오', '가온', '마루', '아라', '새봄', '보람', '한결', '여름', '겨울', '봄', '노을'];

export function addBots(s: AtlasState, count: number, now: number) {
  const existing = Object.values(s.players).filter((p) => p.isBot).length;
  for (let i = 0; i < count; i++) {
    const n = existing + i;
    addPlayer(s, `bot_${n + 1}`, `${BOT_NAMES[n % BOT_NAMES.length]}(봇)`, { isBot: true, now });
  }
}

function runBots(s: AtlasState, now: number, rng: () => number) {
  if (s.pausedRemainingMs !== null) return;
  for (const p of Object.values(s.players)) {
    if (!p.isBot || now < p.botNextAt) continue;
    p.botNextAt = now + 1500 + Math.floor(rng() * 3500);
    if (s.phase === 'CHARGE') {
      const offer = s.offers.find((o) => canPick(s, p, o));
      // 팀 모두의 상자는 접속한 사람이 있으면 사람에게 맡긴다. 아무도 안 고르면 충전이 끝날 때 저절로 정해진다.
      const human = offer && offer.playerId !== p.id && playersOf(s, p.teamId).some((m) => !m.isBot && m.connected);
      if (offer && !human) {
        // 가방이 가득 찼으면 코팅·함정부터 바꾼다
        const drop = Math.max(0, bagOf(s, p.teamId).findIndex((t) => isDevice(t.kind)));
        applyAction(s, p.id, { type: 'tool:pick', offerId: offer.id, tool: offer.tools[Math.floor(rng() * 2)], drop }, now, rng);
      }
      if (p.currentQuestionId) {
        const q = findQ(s, p.currentQuestionId);
        const ok = rng() < (p.currentDifficulty === 'hard' ? 0.5 : p.currentDifficulty === 'medium' ? 0.7 : 0.85);
        const wrong = q?.choices.find((c) => c !== q.answer) ?? '모름';
        applyAction(s, p.id, { type: 'quiz:answer', questionId: q?.id ?? '', answer: ok ? q?.answer ?? '' : wrong }, now, rng);
      } else if (now >= p.cooldownUntil && p.droneUntil === null) {
        const r = rng();
        if (r < 0.08 && p.dronesThisRound < 1) applyAction(s, p.id, { type: 'drone:send' }, now, rng);
        else applyAction(s, p.id, { type: 'quiz:pick', difficulty: r < 0.4 ? 'easy' : r < 0.8 ? 'medium' : 'hard' }, now, rng);
      }
    } else if (s.phase === 'DEPLOY') {
      if (p.deployment) {
        if (p.deployment.gateQuestionId && p.deployment.gateCorrect === null) {
          const q = findQ(s, p.deployment.gateQuestionId);
          applyAction(s, p.id, { type: 'deploy:gate', answer: rng() < 0.6 ? q?.answer ?? '' : '모름' }, now, rng);
        }
        continue;
      }
      const legal = legalTargets(s, p.teamId);
      if (s.round >= DIPLOMACY_FROM_ROUND && !s.diplomacy[p.teamId] && rng() < 0.15) {
        const leader = bountyTarget(s);
        const cap = leader && leader !== p.teamId ? Object.values(s.tiles).find((t) => t.ownerTeamId === leader && !t.isBase) : undefined;
        if (cap) applyAction(s, p.id, { type: 'diplo:set', kind: 'TARGET', tileKey: cap.key }, now, rng);
      }
      // 팀원이 이미 고른 타일에 합류하는 것을 선호 (협동 보너스)
      const mates = playersOf(s, p.teamId).filter((m) => m.deployment?.action === 'CAPTURE').map((m) => m.deployment!.tileKey);
      const bag = bagOf(s, p.teamId);
      // 급행 점프·물감 폭탄이 있으면 먼저 쓴다
      const tool = bag.length && !toolReservedBy(s, p.teamId, p.id) && rng() < 0.5 ? bag.find((t) => !isDevice(t.kind)) ?? bag[0] : null;
      if (tool && isDevice(tool.kind) && legal[tool.kind].length) {
        applyAction(s, p.id, { type: 'tool:place', kind: tool.kind, tileKey: legal[tool.kind][Math.floor(rng() * legal[tool.kind].length)] }, now, rng);
      }
      const r = rng();
      if (r < 0.12 && legal.SHIELD.length && p.paint >= SHIELD_COST) {
        applyAction(s, p.id, { type: 'deploy:set', tileKey: legal.SHIELD[Math.floor(rng() * legal.SHIELD.length)], action: 'SHIELD', paint: SHIELD_COST }, now, rng);
      } else if (r < 0.2 && legal.INK_TRAP.length && p.paint >= INK_TRAP_COST) {
        applyAction(s, p.id, { type: 'deploy:set', tileKey: legal.INK_TRAP[Math.floor(rng() * legal.INK_TRAP.length)], action: 'INK_TRAP', paint: INK_TRAP_COST }, now, rng);
      } else if (legal.CAPTURE.length && p.paint > 0) {
        const joinable = mates.filter((k) => legal.CAPTURE.includes(k));
        const scoreOf = (k: string) => (TERRAIN_META as any)[s.tiles[k].terrain]?.points ?? 10;
        const pool = legal.CAPTURE.slice().sort((a, b) => scoreOf(b) - scoreOf(a) + (rng() - 0.5) * 20);
        const card = tool && !isDevice(tool.kind) ? tool.kind : null;
        const jumps = card === 'EXPRESS' ? ([...getLegalCaptureTargets(tileMap(s), p.teamId, true)] as string[]).filter((k) => !legal.CAPTURE.includes(k)).sort((a, b) => scoreOf(b) - scoreOf(a)) : [];
        const target = jumps[0] ?? (joinable.length && rng() < 0.6 ? joinable[0] : pool[0]);
        const useCard = card === 'EXPRESS' && !jumps.length ? null : card;
        const side = p.paint >= minInvestFor(s.tiles[target].terrain) + SPREAD_COST && rng() < 0.5 ? spreadTargets(s, target, p.teamId, legal.CAPTURE).filter((k) => !mates.includes(k)) : [];
        const spread = side.sort((a, b) => scoreOf(b) - scoreOf(a))[0] ?? null;
        applyAction(s, p.id, { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: p.paint - (spread ? SPREAD_COST : 0), card: useCard, spread }, now, rng);
      }
    } else if (s.phase === 'LIGHTNING') {
      if (p.lightningQuestionId && p.lightningCorrect === null) {
        const q = findQ(s, p.lightningQuestionId);
        applyAction(s, p.id, { type: 'lightning:answer', answer: rng() < 0.65 ? q?.answer ?? '' : '모름' }, now, rng);
      } else if (!p.guess && canGuess(s, p)) {
        applyAction(s, p.id, { type: 'lightning:guess', teamId: s.duel!.teams[Math.floor(rng() * s.duel!.teams.length)] }, now, rng);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 투영 (이슈 #8 B-2: 먹물 함정·개인 물감·출격 위치는 공개 상태에 넣지 않는다)
// ---------------------------------------------------------------------------
export function computeAwards(s: AtlasState): AtlasAwards {
  const ranked = [...s.teams].sort((a, b) => (s.scores[b.id]?.total ?? 0) - (s.scores[a.id]?.total ?? 0));
  const ps = Object.values(s.players);
  const mvp = ps.slice().sort((a, b) => b.correct - a.correct)[0];
  const earner = ps.slice().sort((a, b) => b.paintEarned - a.paintEarned)[0];
  const hardest = Object.entries(s.mistakes)
    .filter(([, m]) => m.attempts >= 2 && m.wrong > 0)
    .map(([id, m]) => ({ q: s.questions.find((q) => q.id === id), m }))
    .filter((x) => x.q)
    .sort((a, b) => b.m.wrong / b.m.attempts - a.m.wrong / a.m.attempts || b.m.attempts - a.m.attempts)
    .slice(0, 3)
    .map(({ q, m }) => ({ question: q!.question, answer: q!.answer, wrongRate: Math.round((m.wrong / m.attempts) * 100), attempts: m.attempts }));
  normalize(s);
  const ranks = competitionRanks(s);
  const rankBonus = (teamId: TeamId) => ({ 1: 30, 2: 20, 3: 10 } as Record<number, number>)[ranks[teamId]] ?? 0;
  const personal = (p: AtlasPlayer) => {
    const st = p.stats;
    const contribution = st.captures * 10 + st.lightningWins * 10 + st.guessHits * GUESS_MVP + st.coop * 5 + st.drones * 5 + p.correct * 5 + (st.trapHits + st.shieldBlocks) * 10;
    const mission = p.mission?.done ? MISSIONS[p.mission.id].reward : 0;
    return contribution + mission + rankBonus(p.teamId);
  };
  const mvpTop3 = ps
    .map((p) => ({ name: p.name, teamId: p.teamId, score: personal(p), mission: Boolean(p.mission?.done) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const best = (val: (p: AtlasPlayer) => number, filter: (p: AtlasPlayer) => boolean = () => true) => {
    const list = ps.filter(filter).map((p) => ({ p, v: val(p) })).filter((x) => x.v > 0);
    list.sort((a, b) => b.v - a.v || b.p.correct - a.p.correct);
    return list[0] ?? null;
  };
  const classAwards: ClassAward[] = [];
  const push = (id: ClassAward['id'], title: string, hit: { p: AtlasPlayer; v: number } | null, fmt: (v: number) => string) => {
    if (hit) classAwards.push({ id, title, name: hit.p.name, teamId: hit.p.teamId, value: fmt(hit.v) });
  };
  push('reversal', '역전의 폭격수', best((p) => p.stats.reversals), (v) => `상대 땅 ${v}칸 역전`);
  push('trap', '그림자 함정술사', best((p) => p.stats.trapHits), (v) => `함정 ${v}번 적중`);
  push(
    'quiz',
    '지식의 등대',
    best((p) => Math.round((p.correct / Math.max(1, p.correct + p.wrong)) * 100), (p) => p.correct + p.wrong >= 3),
    (v) => `정답률 ${v}%`,
  );
  push('partner', '최고의 파트너', best((p) => p.stats.coop), (v) => `협동 출격 ${v}번`);
  push('diplomat', '전략 외교관', best((p) => p.stats.diplomacy + p.stats.bountyTakes), (v) => `외교·탈환 ${v}번`);
  push('guardian', '철벽 수호자', best((p) => p.stats.shieldBlocks), (v) => `방어 ${v}번 성공`);
  // 결산에서야 공개되는 비밀: 폰에서 몰래 찾은 기믹 수
  push('explorer', '비밀 탐험가', best((p) => p.stats.secrets, (p) => !p.isBot), (v) => `숨은 비밀 ${v}개 발견`);
  return {
    winnerTeamId: ranked[0]?.id ?? null,
    mvp: mvp ? { name: mvp.name, teamId: mvp.teamId, correct: mvp.correct } : null,
    topEarner: earner ? { name: earner.name, teamId: earner.teamId, earned: earner.paintEarned } : null,
    hardestQuestions: hardest,
    mvpTop3,
    classAwards,
  };
}

function projectMeteor(s: AtlasState): PublicMeteor | null {
  const m = s.meteor;
  if (!m || s.round > m.round + 1 || s.phase === 'RESULT') return null;
  const at = s.phase === 'REVEAL' ? s.lastReveal?.steps?.findIndex((x) => x.kind === 'meteor') ?? -1 : -1;
  // 떨어진 자리는 운석 장면이 나온 뒤에 알린다
  const shown = s.phase === 'REVEAL' && (!holding(s) || (s.revealStep ?? 0) >= at);
  if (s.round > m.round) return m.star ? { round: m.round, goal: m.goal, solved: m.goal, broken: true, spots: [], star: m.star, bits: m.bits ?? [] } : null;
  const broken = meteorBroken(s);
  return { round: m.round, goal: m.goal, solved: s.roundSolved ?? 0, broken, spots: broken || (shown && s.revealStep !== at) ? [] : m.spots, star: shown ? m.star : null, bits: shown ? m.bits ?? [] : [] };
}

export function projectPublic(s: AtlasState, now: number): AtlasPublicView {
  normalize(s);
  const hold = holding(s) ? s.revealHold! : null;
  const owners = hold ? revealedSoFar(s.lastReveal!.steps!, s.revealStep ?? 0).owners : null;
  const ranks = hold?.ranks ?? competitionRanks(s);
  const blind = s.round >= s.maxRounds - 1 && s.phase !== 'RESULT' && s.phase !== 'LOBBY';
  const bounty = hold ? hold.bounty : bountyTarget(s);
  const lobbyMembers = Object.values(s.players).map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: p.isBot }));
  return {
    game: 'color-atlas',
    phase: s.phase,
    round: s.round,
    maxRounds: s.maxRounds,
    timerEndsAt: s.phaseEndsAt,
    pausedRemainingSec: s.pausedRemainingMs !== null ? Math.ceil(s.pausedRemainingMs / 1000) : null,
    paused: s.pausedRemainingMs !== null,
    radius: s.radius,
    tiles: Object.values(s.tiles).map((t) => {
      const wait = owners && !owners.has(t.key) ? hold!.tiles[t.key] : undefined;
      return {
        key: t.key,
        q: t.q,
        r: t.r,
        label: t.label,
        terrain: t.terrain,
        owner: wait ? wait.owner : owners?.get(t.key) ?? t.ownerTeamId,
        base: t.isBase,
        shield: wait ? wait.shield : Boolean(t.shield),
        treasure: wait ? wait.treasure : Boolean(t.treasure),
      };
    }),
    lakes: s.lakes,
    pace: s.pace,
    roundMin: s.phase === 'LOBBY' ? ROUND_MIN : Math.max(ROUND_MIN, s.round),
    roundMax: ROUND_MAX,
    teams: s.teams.map((t) => ({
      id: t.id,
      name: t.name,
      main: t.main,
      header: t.header,
      headerText: t.headerText,
      border: t.border,
      score: (hold ?? s).scores[t.id] ?? { tilePoints: 0, routeBonus: 0, encircleBonus: 0, bountyBonus: 0, total: 0, tiles: 0 },
      rank: ranks[t.id] ?? 1,
      members: playersOf(s, t.id).map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: p.isBot })),
      readyCount: playersOf(s, t.id).filter((p) =>
        s.phase === 'DEPLOY' ? Boolean(p.deployment) : s.phase === 'LIGHTNING' ? p.lightningCorrect !== null : false,
      ).length,
      tools: ((hold?.bags ?? s.bags)[t.id] ?? []).length,
      missionsDone: playersOf(s, t.id).filter((p) => hold?.players[p.id]?.missionDone ?? p.mission?.done).length,
      diplomacy: s.diplomacy[t.id] ?? null,
    })),
    bountyTeamId: blind ? null : bounty,
    bountyActive: bounty !== null,
    diplomacyOpen: s.round >= DIPLOMACY_FROM_ROUND && s.phase !== 'LOBBY' && s.phase !== 'RESULT',
    lastCrate: s.lastCrate,
    lastSupport: s.lastSupport
      ? { round: s.lastSupport.round, teams: s.lastSupport.teams.map(({ teamId, missing, total }) => ({ teamId, missing, total })) }
      : null,
    lastReveal: projectReveal(s),
    revealStep: s.phase === 'REVEAL' ? s.revealStep ?? 0 : 0,
    duel: s.phase === 'LIGHTNING' ? s.duel ?? null : null,
    duelVotes: s.phase === 'LIGHTNING' && s.duel ? votesOf(s) : null,
    classSolved: s.phase === 'CHARGE' ? s.roundSolved ?? 0 : null,
    meteorOn: s.meteorOn ?? true,
    meteor: projectMeteor(s),
    log: s.log.slice(hold?.logs ?? 0).slice(0, 12).map((l) => ({ round: l.round, text: l.text })),
    feverRound: s.round === s.maxRounds && s.phase !== 'LOBBY',
    blindRanking: blind,
    awards: s.phase === 'RESULT' ? computeAwards(s) : null,
    playerCount: Object.keys(s.players).length,
    questionCount: s.questions.length,
    seq: s.seq,
    ...(s.phase === 'LOBBY' ? { lobby: lobbyMembers } : {}),
  } as AtlasPublicView;
}

export function projectPrivate(s: AtlasState, playerId: string): AtlasPrivateView | null {
  normalize(s);
  const p = s.players[playerId];
  if (!p) return null;
  const q = findQ(s, p.currentQuestionId);
  const gq = findQ(s, p.deployment?.gateQuestionId ?? null);
  const lq = findQ(s, p.lightningQuestionId);
  const legal = p.teamId ? legalTargets(s, p.teamId) : { CAPTURE: [], SHIELD: [], INK_TRAP: [] };
  const minInvest: Record<string, number> = {};
  for (const k of legal.CAPTURE) minInvest[k] = minInvestFor(s.tiles[k].terrain);
  const asked = q ? ask(q, choiceSeed(p, q.id)) : null;
  if (asked && p.sosHidden?.questionId === asked.id) asked.choices = asked.choices.filter((c) => !p.sosHidden!.hidden.includes(c));
  const express = p.teamId ? ([...getLegalCaptureTargets(tileMap(s), p.teamId, true)] as string[]) : [];
  for (const k of express) minInvest[k] ??= minInvestFor(s.tiles[k].terrain);
  const reserved = p.teamId ? toolReservedBy(s, p.teamId, p.id) : null;
  // 상자를 연 결과는 리빌이 다 끝난 뒤에 보여 준다
  const offers = holding(s) || (s.phase !== 'CHARGE' && s.phase !== 'REVEAL') ? [] : s.offers.filter((o) => o.teamId === p.teamId);
  const offer = offers.find((o) => canPick(s, p, o));
  const mp = missionProgress(p);
  // 내 장면이 오기 전에는 물감과 영수증을, 점수 장면 전에는 미션 달성을 알리지 않는다
  const wait = holding(s) ? s.revealHold!.players[p.id] : undefined;
  const sealed = Boolean(wait) && (s.revealStep ?? 0) < wait!.openAt;
  const recipient = giftTarget(s, p);
  const grant = s.lastSupport?.round === s.round ? s.lastSupport.teams.find((t) => t.shares[p.id]) : undefined;
  return {
    me: { id: p.id, name: p.name, teamId: p.teamId, paint: sealed ? wait!.paint : p.paint, streak: p.streak, cooldownUntil: p.cooldownUntil, correct: p.correct, wrong: p.wrong },
    question: asked,
    lastResult: p.lastResult,
    deployment: p.deployment ? { ...p.deployment, gateQuestion: gq && p.deployment.gateCorrect === null ? ask(gq, choiceSeed(p, gq.id)) : null } : null,
    teammates: playersOf(s, p.teamId)
      .filter((m) => m.id !== p.id)
      .map((m) => ({ id: m.id, name: m.name, deployment: m.deployment ? { tileKey: m.deployment.tileKey, action: m.deployment.action, paint: m.deployment.paint, spread: m.deployment.spread ?? null } : null, bagPlace: m.bagPlace ?? null })),
    teamTrapKeys: Object.values(s.tiles).filter((t) => t.inkTrap?.teamId === p.teamId).map((t) => t.key),
    legal,
    lightningQuestion: lq && p.lightningCorrect === null ? ask(lq, choiceSeed(p, lq.id)) : null,
    lightningAnswered: p.lightningCorrect !== null,
    guess: p.guess ?? null,
    guessOpen: canGuess(s, p),
    guessBonus: s.phase === 'CHARGE' ? p.guessBonus ?? 0 : 0,
    minInvest,
    expressTargets: express,
    spreadTargets:
      s.phase === 'DEPLOY'
        ? Object.fromEntries([...new Set([...legal.CAPTURE, ...express])].map((k) => [k, spreadTargets(s, k, p.teamId, legal.CAPTURE)] as const).filter(([, v]) => v.length))
        : {},
    gateKeys: [...new Set([...legal.CAPTURE, ...express])].filter((k) => hasGate(s.tiles[k]) && typeof p.gateResults?.[k]?.correct !== 'boolean'),
    bag: (holding(s) ? s.revealHold!.bags ?? s.bags : s.bags)[p.teamId] ?? [],
    bagPlace: p.bagPlace ?? null,
    offer: offer ? { id: offer.id, tools: offer.tools, from: offer.from } : null,
    offerWaiting: offer ? null : s.players[offers[0]?.playerId ?? '']?.name ?? null,
    deviceBonus: s.phase === 'CHARGE' ? p.deviceBonus ?? 0 : 0,
    support: grant ? { missing: grant.missing, amount: grant.shares[p.id] } : null,
    toolReservedBy: reserved?.name ?? null,
    drone: { flying: p.droneUntil !== null, usedThisRound: p.dronesThisRound, max: DRONE_MAX_PER_ROUND },
    sos: { usedThisRound: p.sosRound === s.round, teamPing: s.sosPings[p.teamId] ?? null },
    mission: p.mission
      ? { id: p.mission.id, ...MISSIONS[p.mission.id], done: wait ? wait.missionDone : p.mission.done, progress: wait ? wait.progress : mp.progress }
      : null,
    diplomacy: { open: s.round >= DIPLOMACY_FROM_ROUND && s.phase === 'DEPLOY', mine: s.diplomacy[p.teamId] ?? null },
    // 장치 소식은 다른 칸의 장면을 미리 알려 주므로 리빌이 다 끝난 뒤에 붙인다
    receipt: sealed || !p.receipt ? null : wait ? { ...p.receipt, tools: undefined } : p.receipt,
    stats: p.stats,
    secret: {
      brushSpot:
        s.phase === 'CHARGE' && p.secret.brushRound === s.round && !p.secret.brushFound && s.pausedRemainingMs === null ? p.secret.brushSpot : null,
      found: p.stats.secrets,
      explorer: p.secret.tapFound,
    },
    rich: {
      open: p.paint >= RICH_THRESHOLD && (s.phase === 'CHARGE' || s.phase === 'DEPLOY'),
      threshold: RICH_THRESHOLD,
      scoutCost: SCOUT_COST,
      giftAmount: GIFT_AMOUNT,
      scoutUsed: p.scout?.round === s.round,
      giftUsed: p.giftRound === s.round,
      giftTo: recipient?.name ?? null,
      giftToId: recipient?.id ?? null,
      scout: p.scout?.round === s.round ? p.scout : null,
    },
  };
}

// The resolver may use the first flipped tile as a fallback when there
// was no deciding move. Never describe that tile as causing its own flip.
export function revealSpotlight(
  events: { type: string; anchorTileKey?: string; flippedTileKeys?: string[] }[],
  captured: string[],
): RevealSummary['spotlight'] {
  for (const { type, anchorTileKey: anchor, flippedTileKeys: flipped } of events) {
    if (type !== 'ENCIRCLEMENT' || !anchor || !flipped?.length) continue;
    if (captured.includes(anchor) && !flipped.includes(anchor)) return { anchor, flipped: [...flipped] };
  }
}
