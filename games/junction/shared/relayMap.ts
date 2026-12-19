import { createJunctionMap, getAdjacentEdges, getOtherStation, shortestDistance } from './maps';
import type { JunctionMapState, MapPresetId } from './types';

const layouts = {
  '6x6': ['A2 B1 E1 F2 F4 E6 B6 A5', 'C3 D3 C4 D4', 'A1 F1 F6 A6'],
  '8x8': ['B1 A2 F1 G2 G6 F7 B7 A6', 'D3 C4 E4 D5', 'B2 F2 F6 B6'],
  '10x10': ['B1 A2 I2 H1 I8 H9 B9 A8', 'E4 D5 F5 E6', 'B2 H2 H8 B8'],
};
export const RED_MS = 3000;
export function relayMap(size: MapPresetId) {
  const map = createJunctionMap(size, { variation: 'classic' });
  for (const e of Object.values(map.edges)) e.kind = 'public';
  map.plazas = [];
  const [starts, inner, outer] = layouts[size].map((line) =>
    line.split(' ').map((code) => Object.values(map.stations).find((s) => s.code === code)!.id),
  );
  return { map, starts: [0, 4, 2, 6, 1, 5, 3, 7].map((i) => starts[i]), inner, outer };
}
export interface Journey {
  at: string;
  visited: string[];
}
export function targets(t: Journey, board: { inner: string[]; outer: string[] }) {
  return (t.visited.length % 2 ? board.outer : board.inner).filter((id) => !t.visited.includes(id));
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
// Every individual closure must still have a three-edge bypass with the entire bundle removed.
export function hasBypasses(map: JunctionMapState, edges: string[]) {
  return edges.every((id) => {
    const e = map.edges[id];
    return !e.isBridge && shortestDistance(map, e.from, e.to, (x) => !edges.includes(x.id)) === 3;
  });
}
export function signalOptions(map: JunctionMapState, paths: string[][], rng: () => number) {
  const limit = Math.min(map.rows / 2 - 2, Math.floor(paths.length / 2));
  const options: string[][] = [[], []];
  const candidates = [...new Set(paths.flatMap((p) => p.slice(0, 3)))].map((id) => ({
    id,
    tie: rng(),
    hits: paths.map((p) => p.slice(0, 3).includes(id)),
  }));
  // Greedily spread exposure across different trains. Alternate A and B, and keep votes comparable.
  for (let i = 0; i < limit; i++)
    for (const group of options) {
      const edges = group.map((id) => map.edges[id]);
      const taken = edges.flatMap((e) => [e.from, e.to]);
      const covered = paths.map((p) => group.some((id) => p.slice(0, 3).includes(id)));
      const ranked = candidates
        .filter(
          (c) =>
            !options.flat().includes(c.id) &&
            ![map.edges[c.id].from, map.edges[c.id].to].some((s) => taken.includes(s)),
        )
        .map((c) => ({ ...c, gain: c.hits.filter((hit, j) => hit && !covered[j]).length }))
        .filter((c) => c.gain)
        .sort((a, b) => b.gain - a.gain || a.tie - b.tie);
      const pick = ranked.find((c) => hasBypasses(map, group.concat(c.id)));
      if (pick) group.push(pick.id);
    }
  const count = Math.min(...options.map((g) => g.length));
  return options.map((g) => g.slice(0, count));
}
