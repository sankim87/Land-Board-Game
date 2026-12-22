// 실시간 운행과 턴제가 함께 쓰는 경기 상태와 출제.
import type { JunctionEngine } from './junctionEngine.js';
import type { CsvQuestion } from '../../../platform/plugin.js';
import type { Journey } from '../shared/relayMap.js';
import type { Crossings } from '../shared/signalRace.js';
import type { RelayWork } from '../shared/relayWorks.js';
import { relayRates, type EnergyVisibility, type QuizOrder, type RelayStage } from '../shared/relay.js';
import type { TurnState } from './turns.js';

export interface Ticket {
  index: number;
  serial: number;
  choices: string[];
  issued: number;
  feedback?: boolean;
  next?: number;
}
export interface Team extends Journey {
  // Old saved games keep unrestricted delivery until the end of that game.
  goals?: string[];
  destination?: string;
  lastRail?: string;
  marks?: string[];
  star?: boolean;
  id: string;
  miners: string[];
  drivers: string[];
  turn: number;
  steps: number;
  energy: number;
  score: number;
  earned: number;
  deliveries: number;
  ready: number;
  queued: string | null;
  passed: boolean;
  pending: boolean;
  reroute: boolean;
  acceptedRed: boolean;
  vote: number | null;
}
export interface RelayState {
  stage: RelayStage;
  balanced: boolean;
  visibility: EnergyVisibility;
  clock: number;
  last: number;
  serial: number;
  inner: string[];
  outer: string[];
  teams: Team[];
  claimed: Record<string, number>;
  options: string[][];
  votes: number[];
  red: string[];
  crossings: Crossings;
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
  signals: boolean;
  /** 공사 구간 켜기 (교사 설정). 예전 저장 게임은 undefined = 끔 */
  roadworks?: boolean;
  /** 작전 회의에서 놓고 다음 운행 동안 유지되는 공사 구간 */
  works?: RelayWork[];
  /** 직전 운행에서 통행료가 발생한 역 공사 결산 */
  lastWorks?: { station: string; team: string; paid: string[] }[];
  /** 턴제 경기의 상태. 없으면 실시간 운행 */
  turn?: TurnState;
  packName: string;
  questions: CsvQuestion[];
  tickets: Record<string, Ticket>;
  seen: Record<string, number[]>;
  draws: number[];
}
export const ok = { ok: true };
export const fail = (error: string) => ({ ok: false, error });
export function shuffled<T>(items: T[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function draw(r: RelayState, pid: string, round: number) {
  const seen = (r.seen[pid] ??= []);
  const last = seen.slice(-3);
  const level = ['easy', 'medium', 'medium', 'hard'][Math.min(round, 4) - 1];
  const all = r.questions.map((q, i) => ({ q, i })),
    fresh = all.filter((x) => !last.includes(x.i));
  const choices = fresh.length ? fresh : all.filter((x) => x.i !== seen.at(-1));
  const tier = choices.filter((x) => x.q.difficulty === level);
  const pool = r.quizOrder !== 'random' && tier.length ? tier : choices.length ? choices : all;
  const weights = pool.map(
    ({ i }) => 1 / (1 + 3 * seen.filter((n) => n === i).length) / (1 + 0.25 * r.draws[i]),
  );
  let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
  const { q, i } =
    r.quizOrder === 'sequence'
      ? all[seen.length % all.length]
      : (pool.find((_, k) => (pick -= weights[k]) <= 0) ?? pool[0]);
  seen.push(i);
  r.draws[i]++;
  r.tickets[pid] = {
    index: i,
    serial: ++r.serial,
    issued: r.clock,
    choices: r.shuffleChoices !== false && q.type === 'choice' ? shuffled(q.choices) : q.choices,
  };
}
export function rules(r: RelayState) {
  return r.balanced ? relayRates.balanced : relayRates.standard;
}
/** 채점 결과를 문제표에 적고 다음 문제가 열릴 시각을 정한다. */
export function grade(r: RelayState, pid: string, correct: boolean) {
  const q = r.tickets[pid];
  q.feedback = correct;
  q.next = Math.max(r.clock + 1, q.issued + (correct ? 5 : 8));
}
export function connected(e: JunctionEngine, p: string) {
  const user = e.participants.get(p);
  return user?.connected || user?.isBot;
}
