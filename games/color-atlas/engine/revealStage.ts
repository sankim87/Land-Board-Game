// ============================================================================
// 리빌 무대: 판정은 한 번에 끝내고, 결과는 장면 차례대로 공개한다.
// 전광판과 학생 폰은 이미 공개된 장면만 받는다. 그래서 어느 기기도 결과를 먼저 보여 줄 수 없다.
//   open(숨 고르기) → team(팀마다 한 장면) → duel(물감 대결) → flip(포위) → score(점수)
// ============================================================================
import type { TeamId, TeamScore } from './atlasGame.js';

export interface RevealCapture {
  key: string;
  /** 그 칸을 칠한 학생 이름. 성공한 칸에만 적는다. */
  names: string[];
}
export interface RevealDuel {
  key: string;
  teams: TeamId[];
  /** 이긴 팀. 동점이라 그대로면 null. */
  winner: TeamId | null;
  /** 주인이 바뀌었는지 (지킨 대결이면 false) */
  changed: boolean;
  names: string[];
  /** 이 대결의 승자를 고른 학생 수와 맞힌 학생 수 */
  guessed?: number;
  hits?: number;
}
export type RevealStep =
  | { kind: 'open'; ms: number }
  | { kind: 'team'; ms: number; teamId: TeamId; captures?: RevealCapture[]; duelAhead?: boolean }
  | { kind: 'duel'; ms: number; duels?: RevealDuel[] }
  | { kind: 'flip'; ms: number; flips?: Array<{ teamId: TeamId; anchor: string | null; keys: string[] }> }
  | { kind: 'score'; ms: number };

export interface TileFace {
  owner: TeamId | null;
  shield: boolean;
  treasure: boolean;
}
/** 공개를 기다리는 동안 대신 보여 줄 판정 전 모습. 호스트 상태에만 있다. */
export interface RevealHold {
  tiles: Record<string, TileFace>;
  scores: Record<TeamId, TeamScore>;
  ranks: Record<TeamId, number>;
  cards: Record<TeamId, number>;
  bounty: TeamId | null;
  /** 판정하며 새로 쌓인 진행 기록 수 */
  logs: number;
  players: Record<string, { openAt: number; paint: number; missionDone: boolean; progress: string }>;
}

const OPEN_MS = 2000;
const TEAMS_MS = 15000;
const TEAM_MAX_MS = 3600;
/** 바뀐 칸이 없는 팀은 짧게 지나간다. */
const QUIET_SHARE = 0.55;
const DUEL_MS = 3200;
const FLIP_MS = 2600;
const SCORE_MIN_MS = 2500;

export function buildRevealSteps(input: {
  /** 팀 순서 (라운드마다 돌려 같은 팀이 늘 먼저 나오지 않게 한다) */
  teams: TeamId[];
  captures: Record<TeamId, RevealCapture[]>;
  duels: RevealDuel[];
  flips: Array<{ teamId: TeamId; anchor: string | null; keys: string[] }>;
  totalMs: number;
}): RevealStep[] {
  const { teams, captures, duels, flips, totalMs } = input;
  const count = (id: TeamId) => captures[id]?.length ?? 0;
  const steps: RevealStep[] = [{ kind: 'open', ms: OPEN_MS }];
  if (teams.some(count) || duels.length || flips.length) {
    // 적게 점령한 팀부터 부른다. 순위대로 부르면 순위를 가리는 라운드에서 순위가 드러난다.
    const order = teams.map((id, i) => ({ id, i })).sort((a, b) => count(a.id) - count(b.id) || a.i - b.i);
    const share = (id: TeamId) => (count(id) ? 1 : QUIET_SHARE);
    const unit = Math.min(TEAM_MAX_MS, TEAMS_MS / order.reduce((sum, t) => sum + share(t.id), 0));
    for (const { id } of order) {
      steps.push({
        kind: 'team',
        ms: Math.round(unit * share(id)),
        teamId: id,
        captures: captures[id] ?? [],
        duelAhead: duels.some((d) => d.teams.includes(id)),
      });
    }
    if (duels.length) steps.push({ kind: 'duel', ms: DUEL_MS, duels });
    if (flips.length) steps.push({ kind: 'flip', ms: FLIP_MS, flips });
  }
  const used = steps.reduce((sum, s) => sum + s.ms, 0);
  steps.push({ kind: 'score', ms: Math.max(SCORE_MIN_MS, totalMs - used) });
  return steps;
}

/** 리빌이 시작된 뒤 지난 시간(ms)에 보여 줄 장면 번호 */
export function revealStepAt(steps: RevealStep[], elapsed: number): number {
  let end = 0;
  for (let i = 0; i < steps.length - 1; i++) {
    end += steps[i].ms;
    if (elapsed < end) return i;
  }
  return steps.length - 1;
}

/** 아직 오지 않은 장면은 차례만 남기고 내용을 지운다. 예고(대결이 남았는지)도 그 팀 차례에만 보인다. */
export function openSteps(steps: RevealStep[], at: number): RevealStep[] {
  return steps.map((s, i) => {
    if (i <= at) return s;
    return s.kind === 'team' ? { kind: s.kind, ms: s.ms, teamId: s.teamId } : ({ kind: s.kind, ms: s.ms } as RevealStep);
  });
}

/** 지금까지 공개된 점령 칸·포위 칸·대결 */
export function revealedSoFar(steps: RevealStep[], at: number) {
  const owners = new Map<string, TeamId>();
  const captured: string[] = [];
  const flipped: string[] = [];
  const duels: RevealDuel[] = [];
  for (const s of steps.slice(0, at + 1)) {
    if (s.kind === 'team') {
      for (const c of s.captures ?? []) {
        captured.push(c.key);
        owners.set(c.key, s.teamId);
      }
    } else if (s.kind === 'duel') {
      for (const d of s.duels ?? []) {
        duels.push(d);
        if (d.changed && d.winner) {
          captured.push(d.key);
          owners.set(d.key, d.winner);
        }
      }
    } else if (s.kind === 'flip') {
      for (const f of s.flips ?? []) {
        for (const k of f.keys) {
          flipped.push(k);
          owners.set(k, f.teamId);
        }
      }
    }
  }
  return { owners, captured, flipped, duels };
}
