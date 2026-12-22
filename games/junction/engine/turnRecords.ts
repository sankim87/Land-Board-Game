// 턴제 경기에서 학생별 기록을 쌓고, 끝났을 때 결과표로 바꾼다.
import type { JunctionEngine } from './junctionEngine.js';
import type { RelayState, Team } from './relayCore.js';
import type { TurnState } from './turns.js';
import {
  emptyRecord,
  pickStrengths,
  type Strength,
  type StudentCard,
  type StudentRecord,
} from '../shared/turnReport.js';

/** 기록을 더한다. 맡은 학생이 없으면(자동 선택) 아무에게도 주지 않는다. */
export function credit(
  s: TurnState,
  pid: string | null | undefined,
  key: 'guided' | 'blocked' | 'paid' | 'stars' | 'dug',
  amount = 1,
) {
  if (pid) recordOf(s, pid)[key] += amount;
}
function recordOf(s: TurnState, pid: string): StudentRecord {
  return ((s.records ??= {})[pid] ??= emptyRecord());
}
export function recordAnswer(s: TurnState, pid: string, round: number, right: boolean, hard: boolean) {
  const x = recordOf(s, pid);
  while (x.quiz.length < round) x.quiz.push([0, 0]);
  x.quiz[round - 1][0]++;
  if (!right) {
    x.streak = 0;
    return;
  }
  x.quiz[round - 1][1]++;
  x.streak++;
  x.bestStreak = Math.max(x.bestStreak, x.streak);
  if (hard) x.hard++;
}

/** 내보낸 학생은 결과표에 싣지 않는다. 연결만 끊긴 학생은 싣는다. */
const listed = (e: JunctionEngine, t: Team) =>
  t.miners.filter((p) => e.participants.has(p) && !e.participants.get(p)!.kicked);

// 끝난 경기의 기록은 더 바뀌지 않는다. 화면을 보낼 때마다 다시 고르지 않도록 기억해 둔다.
const memo = new WeakMap<TurnState, { key: string; picks: Record<string, Strength[]> }>();
export function strengths(e: JunctionEngine, r: RelayState): Record<string, Strength[]> {
  const s = r.turn;
  const seats = r.teams.flatMap((t) => listed(e, t).map((id) => ({ id, team: t.id })));
  const key = seats.map((x) => x.id).join('|');
  const saved = memo.get(s);
  if (saved?.key === key) return saved.picks;
  const picks = pickStrengths(
    seats.map((x) => {
      const record = s.records?.[x.id] ?? emptyRecord();
      // 답하지 않은 마지막 턴도 턴 수에 넣어야 앞뒤 절반이 모두에게 같다.
      const quiz = Array.from({ length: Math.max(1, Math.min(e.round, e.totalRounds)) }, (_, i) => record.quiz[i] ?? [0, 0]);
      return { ...x, record: { ...record, quiz } as StudentRecord, bot: !!e.participants.get(x.id)?.isBot };
    }),
  );
  memo.set(s, { key, picks });
  return picks;
}
export function crewCards(e: JunctionEngine, r: RelayState, t: Team): StudentCard[] {
  const picks = strengths(e, r);
  return listed(e, t).map((p) => ({ name: e.participants.get(p)!.name, strength: picks[p][0] }));
}
