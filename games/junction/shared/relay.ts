import type { TurnPrivate, TurnPublic, TurnStage } from './relayTurns.js';
import type { QuizQuestionPublicForStudent } from './types.js';
export type QuizOrder = 'tiered' | 'random' | 'sequence';
export type RelayStage = 'drive' | 'plan' | 'vote' | 'reveal' | 'finish' | TurnStage;
/** 1초마다 판이 달라져서 시계만이 아니라 전체 상태를 보내야 하는 단계 */
export const isLiveStage = (stage?: RelayStage) =>
  stage === 'drive' || stage === 'mine' || stage === 'watch';
export const RELAY_ROUND_LIMIT = 12;
export const REGROUP_SECONDS = 15;
// Timer-only packets update remaining time without refreshing the relay snapshot.
export function regroupSeconds(board: {
  relay?: { stage: RelayStage };
  phaseDurationSec: number;
  timerRemainingSec: number;
}) {
  const elapsed = board.phaseDurationSec - board.timerRemainingSec;
  return board.relay?.stage === 'plan'
    ? Math.max(0, Math.min(board.timerRemainingSec, REGROUP_SECONDS - elapsed))
    : 0;
}
export interface RelayPublic {
  stage: RelayStage;
  /** 턴제 경기에서만 있다 */
  turn?: TurnPublic;
  paired?: boolean;
  signals: boolean;
  /** 공사 구간 켜짐 */
  roadworks?: boolean;
  /** 지금 걸린 역 공사. paid = 이미 통행료를 낸 모둠 */
  works?: { station: string; team: string; paid: string[] }[];
  /** 직전 운행에서 통행료가 발생한 역 공사 결산 */
  lastWorks?: { station: string; team: string; paid: string[] }[];
  balanced: boolean;
  visibility: EnergyVisibility;
  inner: string[];
  outer: string[];
  claimed: string[];
  options: string[][];
  red: string[];
  owners: Record<string, string[]>;
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
  votes: number[];
  teams: {
    id: string;
    energy: number | null;
    goals: string[];
    earned: number;
    pending: boolean;
    passed: boolean;
    driver: string;
    miners: string[];
    drivers: string[];
    steps: number;
  }[];
}
export interface RelayPrivate {
  id: string;
  turn?: TurnPrivate;
  role: 'driver' | 'power';
  energy: number;
  myTurn: boolean;
  destination?: string;
  marks?: string[];
  star?: boolean;
  representative: boolean;
  queued: string | null;
  reroute: boolean;
  vote: number | null;
  question?: QuizQuestionPublicForStudent & {
    serial: number;
    charging: number;
    feedback?: boolean;
    correctAnswer?: string;
  };
}
/** 한 모둠씩 관람하고 역을 다툴 수 있도록 최대 5모둠으로 나눈다. */
export const MAX_TEAMS = 5;
export function teamCount(n: number, max = MAX_TEAMS) {
  return Math.min(max, Math.max(1, Math.floor(n / 2)));
}

export type EnergyVisibility = 'private' | 'meeting' | 'live';
export const relayRates = {
  standard: { rate: 11, bonus: 50, assist: 0 },
  balanced: { rate: 13, bonus: 25, assist: 20 },
} as const;
export function departureEnergy(gap: number, assist: number) {
  return Math.min(100, Math.max(0, gap) * assist);
}
