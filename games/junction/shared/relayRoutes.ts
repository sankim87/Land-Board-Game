import { bestPath } from './relayMap.js';
import type { JunctionMapState } from './types.js';

// The distance order is shared by delivery count. Class time and score never change a pair.
// Small maps group the short and long legs in pairs to avoid a speed advantage at the bell.
function longLeg(rows: number, deliveries: number) {
  if (rows === 8) return [1, 2].includes(deliveries % 4);
  if (rows === 6) return [2, 3].includes(deliveries % 4);
  return deliveries % 2 === 0;
}
export function dispatchPair(
  map: JunctionMapState,
  board: { inner: string[]; outer: string[] },
  at: string,
  deliveries: number,
  startFar?: boolean,
) {
  const goals = deliveries % 2 ? board.outer : board.inner;
  const lengths = goals.map((g) => bestPath(map, at, [g]).length);
  const pairs = goals
    .flatMap((a, i) =>
      goals.slice(i + 1).map((b, k) => ({
        goals: [a, b],
        sum: lengths[i] + lengths[i + k + 1],
        gap: Math.abs(lengths[i] - lengths[i + k + 1]),
      })),
    )
    .filter((x) => x.gap <= 1)
    .sort((x, y) => x.sum - y.sum);
  // Simulations can force the previous alternating order in either direction.
  const far =
    deliveries > 0 &&
    (startFar === undefined ? longLeg(map.rows, deliveries) : (deliveries % 2 === 0) !== startFar);
  return pairs[far ? pairs.length - 1 : 0].goals;
}
export function starRails(teams: { score: number; lastRail?: string }[], score: number) {
  return [
    ...new Set(teams.filter((x) => x.score > score).flatMap((x) => (x.lastRail ? [x.lastRail] : []))),
  ];
}
export const STAR_POINTS = 2;
