// ============================================================================
// 리빌 무대: 판정은 한 번에 끝내고, 결과는 장면 차례대로 공개한다.
// 전광판과 학생 폰은 이미 공개된 장면만 받는다. 그래서 어느 기기도 결과를 먼저 보여 줄 수 없다.
//   open(숨 고르기) → duel(번개 승부, 칸마다 한 장면) → team(팀마다 한 장면) → flip(포위) → meteor(운석) → score(점수)
// 번개 승부는 번개 퀴즈 바로 다음에 보여 준다. 사이에 다른 장면이 끼면 무엇의 결과인지 잊는다.
// ============================================================================
import type { TeamId, TeamScore } from './atlasGame.js';
import type { RevealMeteor } from './meteor.js';
import type { BagTool } from './toolbag.js';

export interface RevealCapture {
  key: string;
  /** 그 칸을 칠한 학생 이름. 성공한 칸에만 적는다. */
  names: string[];
}
/** 대결한 팀 하나의 전투력 내역. 싸우기 전에 탈락한 팀은 out에 까닭을 적는다. */
export interface DuelSide {
  teamId: TeamId;
  /** 팀이 이 칸에 건 물감의 합 (한 사람이 얼마를 걸었는지는 보내지 않는다) */
  bet: number;
  coop: number;
  quiz: number;
  power: number;
  members: number;
  /** 이 팀을 승자로 고른 학생 수 (투표를 받은 대결에만) */
  votes?: number;
  out?: 'SHIELD' | 'TRAP' | 'SHORT' | 'GATE';
}
export interface RevealDuel {
  key: string;
  teams: TeamId[];
  sides?: DuelSide[];
  /** 대결 전 주인. 전광판이 승부를 보여 주는 동안 칸을 이 색으로 둔다. */
  from?: TeamId | null;
  /** 가장 높은 전투력이 같았는지 */
  tie?: boolean;
  /** 이긴 팀. 동점이라 그대로면 null. */
  winner: TeamId | null;
  /** 주인이 바뀌었는지 (지킨 대결이면 false) */
  changed: boolean;
  names: string[];
  /** 이 대결의 승자를 고른 학생 수와 맞힌 학생 수 (투표를 받은 대표 대결에만 있다) */
  guessed?: number;
  hits?: number;
}
export type RevealStep =
  | { kind: 'open'; ms: number }
  | { kind: 'team'; ms: number; teamId: TeamId; captures?: RevealCapture[] }
  | { kind: 'duel'; ms: number; duels?: RevealDuel[] }
  | { kind: 'flip'; ms: number; flips?: Array<{ teamId: TeamId; anchor: string | null; keys: string[] }> }
  | { kind: 'meteor'; ms: number; meteor?: RevealMeteor }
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
  /** 옛 저장본에는 없다. */
  bags?: Record<TeamId, BagTool[]>;
  bounty: TeamId | null;
  /** 판정하며 새로 쌓인 진행 기록 수 */
  logs: number;
  players: Record<string, { openAt: number; paint: number; missionDone: boolean; progress: string }>;
}

const OPEN_MS = 2000;
const TEAMS_MS = 15000;
/** 대결 장면이 있으면 팀 장면을 조금 빨리 넘긴다. */
const TEAMS_WITH_DUEL_MS = 11400;
const TEAM_MAX_MS = 3600;
/** 바뀐 칸이 없는 팀은 짧게 지나간다. */
const QUIET_SHARE = 0.55;
/** 투표를 받은 대표 대결은 길게, 나머지는 짧게 보여 준다. */
const DUEL_MAIN_MS = 7400;
const DUEL_MS = 6600;
/** 승부가 많으면 여기까지만 줄인다. 더 줄이면 승자와 물감을 볼 틈이 없다. */
const DUEL_MIN_MS = 5800;
const OTHER_DUELS_MS = 13200;
/** 승부 화면을 걷은 뒤 물감이 칸을 덮고, 덮인 칸을 보는 시간. 물감이 떨어지는 데만 1.4초쯤 걸린다. */
const DUEL_PAINT_MS = 2600;
const FLIP_MS = 2600;
const METEOR_MS = 4600;
const STAR_AWARD_MS = 3400;
/** 운석이나 별조각이 땅에 닿는 때(ms). 전광판·효과음·학생 폰이 함께 쓴다. */
export const METEOR_LAND_MS = 1500;
const SCORE_MIN_MS = 2500;

/** 한 대결 장면의 박자(ms). 전광판·효과음·학생 폰이 함께 쓴다. */
export const duelVerdictMs = (ms: number) => Math.round(duelPaintMs(ms) * 0.64);
/** 승부 화면을 걷고 섬 위의 칸을 칠하기 시작하는 때. 다음 승부는 칸이 다 칠해진 뒤에 시작한다. */
export const duelPaintMs = (ms: number) => Math.round(ms - Math.min(DUEL_PAINT_MS, ms * 0.45));

export function buildRevealSteps(input: {
  /** 팀 순서 (라운드마다 돌려 같은 팀이 늘 먼저 나오지 않게 한다) */
  teams: TeamId[];
  captures: Record<TeamId, RevealCapture[]>;
  /** 보여 줄 순서대로. 대표 대결을 맨 뒤에 둔다. */
  duels: RevealDuel[];
  mainDuelKey?: string;
  flips: Array<{ teamId: TeamId; anchor: string | null; keys: string[] }>;
  meteor?: RevealMeteor | null;
  /** 리빌 시간. 장면이 많으면 이보다 길어질 수 있다. */
  totalMs: number;
}): RevealStep[] {
  const { teams, captures, duels, mainDuelKey, flips, meteor, totalMs } = input;
  const count = (id: TeamId) => captures[id]?.length ?? 0;
  const steps: RevealStep[] = [{ kind: 'open', ms: OPEN_MS }];
  if (teams.some(count) || duels.length || flips.length) {
    const others = duels.filter((d) => d.key !== mainDuelKey).length;
    for (const d of duels) {
      steps.push({ kind: 'duel', ms: d.key === mainDuelKey ? DUEL_MAIN_MS : Math.round(Math.max(DUEL_MIN_MS, Math.min(DUEL_MS, OTHER_DUELS_MS / others))), duels: [d] });
    }
    // 적게 점령한 팀부터 부른다. 순위대로 부르면 순위를 가리는 라운드에서 순위가 드러난다.
    const order = teams.map((id, i) => ({ id, i })).sort((a, b) => count(a.id) - count(b.id) || a.i - b.i);
    const share = (id: TeamId) => (count(id) ? 1 : QUIET_SHARE);
    const unit = Math.min(TEAM_MAX_MS, (duels.length ? TEAMS_WITH_DUEL_MS : TEAMS_MS) / order.reduce((sum, t) => sum + share(t.id), 0));
    for (const { id } of order) {
      steps.push({
        kind: 'team',
        ms: Math.round(unit * share(id)),
        teamId: id,
        captures: captures[id] ?? [],
      });
    }
    if (flips.length) steps.push({ kind: 'flip', ms: FLIP_MS, flips });
  }
  if (meteor) steps.push({ kind: 'meteor', ms: meteor.act === 'AWARD' ? STAR_AWARD_MS : METEOR_MS, meteor });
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

/** 아직 오지 않은 장면은 차례만 남기고 내용을 지운다. */
export function openSteps(steps: RevealStep[], at: number): RevealStep[] {
  return steps.map((s, i) => {
    if (i <= at) return s;
    return s.kind === 'team' ? { kind: s.kind, ms: s.ms, teamId: s.teamId } : ({ kind: s.kind, ms: s.ms } as RevealStep);
  });
}

/** 지금까지 공개된 점령 칸·포위 칸·대결 */
export function revealedSoFar(steps: RevealStep[], at: number) {
  const owners = new Map<string, TeamId | null>();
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
    } else if (s.kind === 'meteor' && s.meteor?.act === 'HIT') {
      for (const k of s.meteor.keys) owners.set(k, null);
    }
  }
  return { owners, captured, flipped, duels };
}
