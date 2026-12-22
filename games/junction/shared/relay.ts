import type { TurnPrivate, TurnPublic, TurnStage } from './relayTurns.js';
import type { QuizQuestionPublicForStudent } from './types.js';
export type QuizOrder = 'tiered' | 'random' | 'sequence';
export type RelayStage = TurnStage | 'finish';
/** 1초마다 판이 달라져서 시계만이 아니라 전체 상태를 보내야 하는 단계 */
export const isLiveStage = (stage?: RelayStage) => stage === 'mine' || stage === 'watch';
export const RELAY_ROUND_LIMIT = 12;
export interface RelayPublic {
  stage: RelayStage;
  turn: TurnPublic;
  balanced: boolean;
  visibility: EnergyVisibility;
  /** 배송역 여덟 곳 */
  ring: string[];
  claimed: string[];
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
  teams: {
    id: string;
    energy: number | null;
    goals: string[];
    earned: number;
    miners: string[];
    steps: number;
  }[];
}
export interface RelayPrivate {
  id: string;
  turn: TurnPrivate;
  energy: number;
  destination?: string;
  star?: boolean;
  question?: QuizQuestionPublicForStudent & {
    serial: number;
    charging: number;
    feedback?: boolean;
    correctAnswer?: string;
  };
}
/** 한 모둠씩 관람하고 역을 다툴 수 있도록 최대 5모둠으로 나눈다. */
export const MAX_TEAMS = 5;
export function teamCount(n: number) {
  return Math.min(MAX_TEAMS, Math.max(1, Math.floor(n / 2)));
}

export type EnergyVisibility = 'private' | 'meeting' | 'live';
/** 점수 1점 차이마다 뒤처진 모둠이 출발 때 받는 에너지 */
export const ASSIST_PER_POINT = 20;
export function departureEnergy(gap: number, assist: number) {
  return Math.min(100, Math.max(0, gap) * assist);
}
