// ============================================================================
// 랜드마크 노선: 이어진 우리 땅에 랜드마크가 2곳 이상 있으면 라운드가 끝날 때마다 받는 점수.
// 점수 계산은 boardResolver의 calculateLandmarkRouteBonus가 하고, 여기서는
// 화면에 보여 줄 노선 모양과 "이번 라운드에 끊긴 까닭"을 찾는다.
// ============================================================================
import { getNeighbors } from '../shared/hexGrid.js';
import { calculateLandmarkRouteBonus } from './boardResolver.js';
import type { TeamId } from './atlasGame.js';

export interface RouteTile {
  key: string;
  q: number;
  r: number;
  terrain: string;
  owner: TeamId | null;
}
/** 이웃한 두 칸을 잇는 선 */
export type RouteLink = [string, string];

export interface TeamRoutes {
  /** 이대로 라운드가 끝나면 받는 점수 */
  points: number;
  /** 우리 땅에서 가장 길게 이어진 랜드마크 수 (노선이 없으면 0 또는 1) */
  linked: number;
  links: RouteLink[];
}

/** 이번 라운드 판정 앞뒤의 노선. 점수 장면이 되어야 공개한다. */
export interface RouteChange {
  /** 노선을 그대로 지켰다면 이번 라운드에 받았을 점수 */
  before: number;
  /** 실제로 받은 점수 */
  after: number;
  /** 노선을 끊은 칸과 그 칸을 가져간 팀 */
  lost: Array<{ key: string; label: string; to: TeamId | null }>;
  /** lost 가운데 한 칸만 되찾아도 노선 점수가 다시 오르는지 */
  single: boolean;
  /** 점수가 줄었을 때만: 판정 전 노선 모양 */
  links: RouteLink[];
}

const LOST_MAX = 3;

function ownedMap(tiles: Iterable<RouteTile>) {
  return new Map([...tiles].map((t) => [t.key, { key: t.key, q: t.q, r: t.r, terrain: t.terrain, ownerTeamId: t.owner }]));
}

/** 한 노선의 랜드마크를 우리 땅만 지나 잇는 짧은 길 */
function linkLandmarks(tileKeys: string[], landmarkKeys: string[]): RouteLink[] {
  const land = new Set(tileKeys);
  const inTree = new Set([landmarkKeys[0]]);
  const waiting = new Set(landmarkKeys.slice(1));
  const links: RouteLink[] = [];
  while (waiting.size) {
    const from = new Map<string, string | null>([...inTree].map((k) => [k, null]));
    const queue = [...inTree];
    let found: string | null = null;
    for (let i = 0; i < queue.length && !found; i++) {
      const [q, r] = queue[i].split(',').map(Number);
      for (const n of getNeighbors(q, r)) {
        if (!land.has(n.key) || from.has(n.key)) continue;
        from.set(n.key, queue[i]);
        queue.push(n.key);
        if (waiting.has(n.key)) {
          found = n.key;
          break;
        }
      }
    }
    if (!found) break;
    waiting.delete(found);
    for (let k = found, prev = from.get(k); prev; k = prev, prev = from.get(k)) {
      links.push([prev, k]);
      inTree.add(k);
    }
  }
  return links;
}

export function teamRoutes(tiles: Iterable<RouteTile>, teamId: TeamId, fever: boolean): TeamRoutes {
  const map = ownedMap(tiles);
  const { totalBonus, routes } = calculateLandmarkRouteBonus(map, teamId, fever);
  const single = [...map.values()].some((t) => t.ownerTeamId === teamId && t.terrain === 'LANDMARK') ? 1 : 0;
  return {
    points: totalBonus,
    linked: routes.reduce((m: number, r: { count: number }) => Math.max(m, r.count), single),
    links: routes.flatMap((r: { tileKeys: string[]; landmarkKeys: string[] }) => linkLandmarks(r.tileKeys, r.landmarkKeys)),
  };
}

export function routeChange(
  before: RouteTile[],
  after: Array<RouteTile & { label: string }>,
  teamId: TeamId,
  fever: boolean,
): RouteChange {
  const was = teamRoutes(before, teamId, fever);
  const now = teamRoutes(after, teamId, fever);
  if (now.points >= was.points) return { before: was.points, after: now.points, lost: [], single: false, links: [] };
  const mineBefore = new Set(before.filter((t) => t.owner === teamId).map((t) => t.key));
  const taken = after.filter((t) => mineBefore.has(t.key) && t.owner !== teamId);
  // 그 칸 하나만 우리 땅이면 점수가 오르는 칸 = 노선을 끊은 칸
  const cuts = taken.filter(
    (cut) => teamRoutes(after.map((t) => (t.key === cut.key ? { ...t, owner: teamId } : t)), teamId, fever).points > now.points,
  );
  const onLine = new Set(was.links.flat());
  const several = taken.filter((t) => onLine.has(t.key));
  const lost = cuts.length ? cuts : several.length ? several : taken;
  return {
    before: was.points,
    after: now.points,
    lost: lost.slice(0, LOST_MAX).map((t) => ({ key: t.key, label: t.label, to: t.owner })),
    single: cuts.length > 0,
    links: was.links,
  };
}
