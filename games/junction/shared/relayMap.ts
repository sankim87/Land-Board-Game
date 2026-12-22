import { createJunctionMap, getAdjacentEdges, getOtherStation } from './maps.js';
import type { JunctionMapState, MapPresetId } from './types.js';

// 네 방향이 대칭이 되도록 고른 출발역 여덟 곳
const STARTS: Record<MapPresetId, string> = {
  '8x8': 'B1 A2 F1 G2 G6 F7 B7 A6',
  '10x10': 'B1 A2 I2 H1 I8 H9 B9 A8',
};

export function relayMap(size: MapPresetId) {
  const map = createJunctionMap(size);
  const starts = STARTS[size]
    .split(' ')
    .map((code) => Object.values(map.stations).find((s) => s.code === code)!.id);
  // 모둠이 적어도 서로 떨어져 출발하도록 모서리를 번갈아 쓴다.
  return { map, starts: [0, 4, 2, 6, 1, 5, 3, 7].map((i) => starts[i]) };
}
export function bestPath(map: JunctionMapState, start: string, goals: string[], blocked: string[] = []) {
  const q = [{ at: start, path: [] as string[] }],
    seen = new Set([start]);
  for (const node of q) {
    if (goals.includes(node.at)) return node.path;
    for (const edge of getAdjacentEdges(map, node.at)) {
      const next = getOtherStation(edge, node.at);
      if (seen.has(next) || blocked.includes(edge.id)) continue;
      seen.add(next);
      q.push({ at: next, path: node.path.concat(edge.id) });
    }
  }
  return [];
}
