import type { QuizQuestionPublicForStudent } from './types.js';
export type QuizOrder = 'tiered' | 'random' | 'sequence';
export type RelayStage = 'drive' | 'plan' | 'vote' | 'reveal' | 'finish';
export interface RelayPublic {
  stage: RelayStage;
  signals: boolean;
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
    energy: number;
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
  role: 'driver' | 'power';
  myTurn: boolean;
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
export function teamCount(n: number) {
  return Math.min(8, Math.max(1, Math.floor(n / 2)));
}
