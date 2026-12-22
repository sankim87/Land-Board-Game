// 경기 상태와 출제.
import type { JunctionEngine } from './junctionEngine.js';
import type { CsvQuestion } from '../../../platform/plugin.js';
import type { EnergyVisibility, QuizOrder, RelayStage } from '../shared/relay.js';
import type { TurnState } from './turns.js';

export interface Ticket {
  index: number;
  serial: number;
  choices: string[];
  issued: number;
  feedback?: boolean;
  next?: number;
}
export interface Team {
  id: string;
  at: string;
  /** 모둠 학생. 모두 석탄을 캔다. */
  miners: string[];
  goals: string[];
  destination?: string;
  lastRail?: string;
  marks?: string[];
  star?: boolean;
  steps: number;
  energy: number;
  score: number;
  earned: number;
  deliveries: number;
}
export interface RelayState {
  stage: RelayStage;
  balanced: boolean;
  visibility: EnergyVisibility;
  clock: number;
  last: number;
  serial: number;
  teams: Team[];
  claimed: Record<string, number>;
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
  turn: TurnState;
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
