// ============================================================================
// 운석 경보: 게임에 한 번 나오는 학급 공동 이벤트.
//   충전 시작 때 그림자 3곳을 알린다 → 학급 전체가 목표만큼 문제를 맞히면 운석이 부서지고 별조각 칸이 생긴다
//   → 못 맞히면 리빌 끝에 그림자 1곳에 떨어져 그 땅이 빈 땅이 된다.
// 떨어질 자리는 순위를 보지 않고 고른다. 1등을 겨냥하면 실력으로 벌린 점수가 의미를 잃는다.
// ============================================================================
import type { AtlasTile, TeamId } from './atlasGame.js';
import { getNeighbors } from '../shared/hexGrid.js';

export const METEOR_ROUND = 3;
/** 직전 라운드에 학급이 맞힌 수의 이만큼이 목표 */
export const METEOR_GOAL_SHARE = 0.9;
export const METEOR_SPOTS = 3;
export const METEOR_SPOT_TILES = 3;
export const STAR_POINTS = 30;
/** 별조각과 함께 흩어지는 작은 별 하나의 점수. 초원 한 칸과 같다. */
export const BIT_POINTS = 10;

export interface Meteor {
  /** 경보가 울린 라운드. 별조각 점수는 다음 라운드 끝에 준다. */
  round: number;
  /** 운석을 부수는 데 필요한 학급 정답 수 */
  goal: number;
  /** 그림자가 진 곳. 한 곳은 맞닿은 3칸이다. */
  spots: string[][];
  /** 별조각이 떨어진 칸. 판정하기 전이거나 막지 못했으면 null. */
  star: string | null;
  /** 함께 흩어진 작은 별이 떨어진 칸. 옛 저장본에는 없다. */
  bits?: string[];
}
/** 리빌의 운석 장면. HIT: 충돌 · STAR: 별조각 낙하 · AWARD: 별조각 점수 */
export interface RevealMeteor {
  act: 'HIT' | 'STAR' | 'AWARD';
  keys: string[];
  /** 떨어지기 직전 주인. 전광판이 운석이 닿을 때까지 칸을 이 색으로 둔다. */
  from?: Record<string, TeamId | null>;
  /** 별조각 점수를 받은 팀 */
  teamId?: TeamId | null;
  /** 작은 별. teamId는 AWARD에서 점수를 받은 팀이다. */
  bits?: Array<{ key: string; teamId?: TeamId | null }>;
}

/** 경보가 울릴 라운드. 별조각을 두고 겨룰 라운드가 하나는 남아야 해서 짧은 게임은 앞당긴다. */
export const meteorRound = (maxRounds: number) => Math.min(METEOR_ROUND, maxRounds - 1);

/** 학급 목표. 직전 라운드를 건너뛴 게임도 한 명에 한 문제는 풀게 한다. */
export const meteorGoal = (solvedBefore: number, players: number) => Math.max(1, players, Math.round(solvedBefore * METEOR_GOAL_SHARE));

/** 서로 겹치지 않는 그림자. 여러 팀이 함께 막을 까닭이 생기게, 닿는 팀이 많은 조합을 고른다. */
export function pickSpots(tiles: Record<string, AtlasTile>, rng: () => number): string[][] {
  const free = Object.values(tiles).filter((t) => !t.isBase);
  const near = (t: AtlasTile) => getNeighbors(t.q, t.r).map((n: { key: string }) => n.key).filter((k: string) => tiles[k] && !tiles[k].isBase);
  const draw = () => {
    const used = new Set<string>();
    const spots: string[][] = [];
    for (let i = 0; i < 40 && spots.length < METEOR_SPOTS; i++) {
      const center = free[Math.floor(rng() * free.length)];
      if (!center || used.has(center.key)) continue;
      const rest = near(center).filter((k: string) => !used.has(k));
      const spot = [center.key];
      while (spot.length < METEOR_SPOT_TILES && rest.length) spot.push(...rest.splice(Math.floor(rng() * rest.length), 1));
      if (spot.length < METEOR_SPOT_TILES) continue;
      spot.forEach((k) => used.add(k));
      spots.push(spot);
    }
    return spots;
  };
  const touched = (spots: string[][]) => new Set(spots.flat().map((k) => tiles[k].ownerTeamId).filter(Boolean)).size;
  let best = draw();
  for (let i = 0; i < 11; i++) {
    const next = draw();
    if (next.length > best.length || (next.length === best.length && touched(next) > touched(best))) best = next;
  }
  return best;
}

/** 팀마다 가장 가까운 우리 땅까지의 거리. 그 칸 자신은 세지 않는다. */
export function teamDistances(tiles: Record<string, AtlasTile>, teams: TeamId[], tile: AtlasTile) {
  const dist = (b: AtlasTile) => Math.max(Math.abs(tile.q - b.q), Math.abs(tile.r - b.r), Math.abs(tile.q + tile.r - b.q - b.r));
  const ds = teams.map((id) => Math.min(...Object.values(tiles).filter((x) => x.ownerTeamId === id && x !== tile).map(dist), 99));
  return { spread: Math.max(...ds) - Math.min(...ds), near: Math.min(...ds) };
}

/** 별조각이 떨어질 칸: 모든 팀에게 거리가 가장 비슷한 칸들 중 하나. 보물 상자가 있는 칸은 별이 상자를 가리므로 뺀다. */
export function pickStar(tiles: Record<string, AtlasTile>, teams: TeamId[], rng: () => number): string | null {
  const cands = Object.values(tiles).filter((t) => !t.isBase && !t.treasure).map((t) => ({ key: t.key, spread: teamDistances(tiles, teams, t).spread }));
  const best = Math.min(...cands.map((c) => c.spread));
  const pool = cands.filter((c) => c.spread === best);
  return pool[Math.floor(rng() * pool.length)]?.key ?? null;
}

const hexDist = (a: AtlasTile, b: AtlasTile) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));

/**
 * 작은 별: 팀마다 하나씩, 그 팀 땅에서 가장 가까운 빈 칸에 흩뿌린다. 어느 팀도 빈손으로 시작하지 않게 한 것이고,
 * 먼저 칠하는 팀이 임자다. 초원을 먼저 고르고, 거리가 같으면 다른 별에서 먼 칸(3칸까지만 따진다)을 고른다.
 */
export function pickBits(tiles: Record<string, AtlasTile>, teams: TeamId[], star: string, rng: () => number): string[] {
  const taken = [tiles[star]];
  const order = teams.map((id) => ({ id, at: rng() })).sort((a, b) => a.at - b.at);
  for (const { id } of order) {
    let best: { tile: AtlasTile; rank: number[] } | null = null;
    for (const tile of Object.values(tiles)) {
      if (tile.isBase || tile.ownerTeamId || tile.treasure || taken.includes(tile)) continue;
      const gap = Math.min(3, ...taken.map((x) => hexDist(x, tile)));
      const rank = [teamDistances(tiles, [id], tile).near, tile.terrain === 'MEADOW' ? 0 : 1, -gap, rng()];
      const diff = best ? rank.findIndex((v, i) => v !== best!.rank[i]) : 0;
      if (!best || (diff >= 0 && rank[diff] < best.rank[diff])) best = { tile, rank };
    }
    if (best) taken.push(best.tile);
  }
  return taken.slice(1).map((t) => t.key);
}
