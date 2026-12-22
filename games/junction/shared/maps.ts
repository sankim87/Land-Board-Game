import type { JunctionMapState, MapPresetId, RailEdge, StationNode } from './types.js';

export function edgeIdOf(a: string, b: string): string {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

export function stationIdOf(row: number, col: number): string {
  return `s_${row}_${col}`;
}

export function stationCodeOf(row: number, col: number): string {
  const letters = 'ABCDEFGHIJ';
  return `${letters[col] ?? 'X'}${row + 1}`;
}

export function getStationLabel(map: JunctionMapState, stationId: string): string {
  const s = map.stations[stationId];
  if (!s) return stationId;
  return s.name ? `${s.name} (${s.code})` : `${s.code}역`;
}

const adjacencyCache = new WeakMap<JunctionMapState, Map<string, RailEdge[]>>();

function getAdjacencyIndex(map: JunctionMapState): Map<string, RailEdge[]> {
  let idx = adjacencyCache.get(map);
  if (!idx) {
    idx = new Map<string, RailEdge[]>();
    for (const sid of Object.keys(map.stations)) {
      idx.set(sid, []);
    }
    for (const edge of Object.values(map.edges)) {
      idx.get(edge.from)?.push(edge);
      idx.get(edge.to)?.push(edge);
    }
    adjacencyCache.set(map, idx);
  }
  return idx;
}

export function getAdjacentEdges(map: JunctionMapState, stationId: string): RailEdge[] {
  return getAdjacencyIndex(map).get(stationId) ?? [];
}

export function getOtherStation(edge: RailEdge, stationId: string): string {
  return edge.from === stationId ? edge.to : edge.from;
}

/**
 * Computes shortest edge distance using an edge filter predicate.
 */
export function shortestDistance(
  map: JunctionMapState,
  startId: string,
  goalId: string,
  canUseEdge: (edge: RailEdge) => boolean,
): number {
  if (startId === goalId) return 0;
  const adj = getAdjacencyIndex(map);
  const visited = new Set<string>([startId]);
  const queue: Array<{ id: string; dist: number }> = [{ id: startId, dist: 0 }];
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    const edges = adj.get(curr.id);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      if (!canUseEdge(edge)) continue;
      const next = edge.from === curr.id ? edge.to : edge.from;
      if (next === goalId) return curr.dist + 1;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ id: next, dist: curr.dist + 1 });
      }
    }
  }
  return Infinity;
}

/**
 * 도시 철도 지도. 동쪽 강을 건너는 다리는 네 곳뿐이고, 모든 선로는 처음부터 열려 있다.
 */
export function createJunctionMap(preset: MapPresetId): JunctionMapState {
  const size = preset === '8x8' ? 8 : 10;
  const rows = size;
  const cols = size;
  const riverAfterCol = cols - 2; // east river separates col (cols-2) and col (cols-1)

  const stations: Record<string, StationNode> = {};
  const edges: Record<string, RailEdge> = {};

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const id = stationIdOf(r, c);
      let zoneCategory = '생활';
      if (c >= cols - 1) zoneCategory = '해양';
      else if (r < Math.floor(rows / 2) && c < Math.floor(cols / 2)) zoneCategory = '시장';
      else if (r < Math.floor(rows / 2) && c >= Math.floor(cols / 2)) zoneCategory = '대기';
      else if (r >= Math.floor(rows / 2) && c < Math.floor(cols / 2)) zoneCategory = '생태';

      stations[id] = {
        id,
        row: r,
        col: c,
        code: stationCodeOf(r, c),
        zoneCategory,
      };
    }
  }

  // Place named city landmarks matching B2-v1.4 visual aesthetic
  const setLandmark = (
    r: number,
    c: number,
    name: string,
    landmark: StationNode['landmark'],
    zoneCategory: string,
  ) => {
    const s = stations[stationIdOf(r, c)];
    if (s) {
      s.name = name;
      s.landmark = landmark;
      s.zoneCategory = zoneCategory;
    }
  };

  setLandmark(rows - 2, cols - 1, '항구', 'harbor', '해양');
  setLandmark(1, cols - 1, '등대 터미널', 'harbor', '해양');
  setLandmark(Math.floor(rows / 2) - 1, 1, '시장', 'market', '시장');
  setLandmark(0, Math.floor(cols / 2) - 1, '천문대', 'observatory', '대기');
  setLandmark(rows - 1, 1, '생태 공원', 'park', '생태');
  setLandmark(Math.floor(rows / 2), Math.floor(cols / 2) - 1, '중앙역', 'station', '생활');
  setLandmark(rows - 1, Math.floor(cols / 2), '남부 공방', 'factory', '생활');
  setLandmark(0, 0, '북서 시장역', 'station', '시장');

  // Create grid edges (horizontal & vertical)
  // Across the river (between col = riverAfterCol and col = riverAfterCol + 1),
  // ONLY specific bridge rows exist so bridges become chokepoints worth planning around.
  const bridgeRows = size === 8 ? new Set([0, 2, 5, 7]) : new Set([0, 3, 6, 9]);

  const bridgeNames: Record<number, string> =
    size === 8
      ? { 0: '북쪽 철교', 2: '동쪽 다리', 5: '남동 철교', 7: '남쪽 다리' }
      : { 0: '북쪽 철교', 3: '동쪽 다리', 6: '항만 교량', 9: '남쪽 다리' };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = stationIdOf(r, c);
      // Horizontal edge to right
      if (c + 1 < cols) {
        const isRiverCrossing = c === riverAfterCol;
        if (!isRiverCrossing || bridgeRows.has(r)) {
          const b = stationIdOf(r, c + 1);
          const id = edgeIdOf(a, b);
          edges[id] = {
            id,
            from: a,
            to: b,
            isBridge: isRiverCrossing,
            bridgeName: isRiverCrossing ? bridgeNames[r] : undefined,
          };
        }
      }
      // Vertical edge downwards
      if (r + 1 < rows) {
        const b = stationIdOf(r + 1, c);
        const id = edgeIdOf(a, b);
        edges[id] = {
          id,
          from: a,
          to: b,
        };
      }
    }
  }

  return { preset, rows, cols, riverAfterCol, stations, edges };
}
