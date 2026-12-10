import type {
  DeliveryCard,
  JunctionMapState,
  MapPresetId,
  MapVariation,
  PlazaBlock,
  RailEdge,
  StationNode,
} from './types.js';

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
 * Computes single-source shortest distances to ALL stations in one O(V+E) pass!
 */
export function computeDistanceMap(
  map: JunctionMapState,
  startId: string,
  canUseEdge: (edge: RailEdge) => boolean,
): Map<string, number> {
  const adj = getAdjacencyIndex(map);
  const dist = new Map<string, number>([[startId, 0]]);
  const queue: string[] = [startId];
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    const d = dist.get(curr)!;
    const edges = adj.get(curr);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      if (!canUseEdge(edge)) continue;
      const next = edge.from === curr ? edge.to : edge.from;
      if (!dist.has(next)) {
        dist.set(next, d + 1);
        queue.push(next);
      }
    }
  }
  return dist;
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
 * Returns all candidate edges within `maxSteps` printed-grid distance of `startId`
 * (regardless of ownership, matching v1.4 construction distance rule).
 */
export function getBuildableCandidateEdges(
  map: JunctionMapState,
  startId: string,
  maxSteps = 3,
): RailEdge[] {
  const adj = getAdjacencyIndex(map);
  const distByStation = new Map<string, number>([[startId, 0]]);
  const queue: string[] = [startId];
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    const d = distByStation.get(curr)!;
    if (d >= maxSteps) continue;
    const edges = adj.get(curr);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      const next = edge.from === curr ? edge.to : edge.from;
      if (!distByStation.has(next)) {
        distByStation.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  const out: RailEdge[] = [];
  for (const e of Object.values(map.edges)) {
    if (e.kind !== 'candidate') continue;
    const dFrom = distByStation.get(e.from);
    const dTo = distByStation.get(e.to);
    if ((dFrom !== undefined && dFrom < maxSteps) || (dTo !== undefined && dTo < maxSteps)) {
      out.push(e);
    }
  }
  return out;
}

export interface DeliveryValidationMetrics {
  publicSteps: number;
  publicTurns: number;
  selfBuildTurns: number;
  allTracksSteps: number;
  allTracksTurns: number;
  turnSavingsVsPublic: number;
  turnSavingsVsSelfBuild: number;
  helpfulOtherOwnerIds: string[];
}

/**
 * Evaluates a candidate delivery (start -> destination) for `trainId`, verifying:
 * 1) Public/own detour distance & turns
 * 2) Best possible turns if `trainId` builds 1 candidate edge within 3 steps itself
 * 3) Turns if `trainId` negotiates to use existing private tracks owned by others
 */
export function evaluateDeliveryOption(
  map: JunctionMapState,
  trainId: string,
  startId: string,
  goalId: string,
): DeliveryValidationMetrics {
  const isFreeOrOwn = (e: RailEdge) => e.kind === 'public' || e.ownerTrainId === trainId;
  const isBuilt = (e: RailEdge) => e.kind === 'public' || e.kind === 'private';

  const fromDist = computeDistanceMap(map, startId, isFreeOrOwn);
  const publicSteps = fromDist.get(goalId) ?? Infinity;
  const publicTurns = Number.isFinite(publicSteps) ? Math.ceil(publicSteps / 3) : 99;

  const allTracksSteps = shortestDistance(map, startId, goalId, isBuilt);
  const allTracksTurns = Number.isFinite(allTracksSteps) ? Math.ceil(allTracksSteps / 3) : 99;

  // Fast 2-ended distance check for self-build candidate edges: O(1) per candidate!
  let bestSelfBuildSteps = publicSteps;
  if (allTracksTurns < publicTurns) {
    const toDist = computeDistanceMap(map, goalId, isFreeOrOwn);
    const buildable = getBuildableCandidateEdges(map, startId, 3);
    for (let i = 0; i < buildable.length; i += 1) {
      const cand = buildable[i];
      const d1 = (fromDist.get(cand.from) ?? Infinity) + 1 + (toDist.get(cand.to) ?? Infinity);
      const d2 = (fromDist.get(cand.to) ?? Infinity) + 1 + (toDist.get(cand.from) ?? Infinity);
      const bestCand = Math.min(d1, d2);
      if (bestCand < bestSelfBuildSteps) bestSelfBuildSteps = bestCand;
    }
  }
  const selfBuildTurns = Number.isFinite(bestSelfBuildSteps)
    ? Math.ceil(bestSelfBuildSteps / 3)
    : 99;

  const helpfulOtherOwnerIds: string[] = [];
  if (allTracksTurns < selfBuildTurns) {
    const otherOwners = new Set<string>();
    for (const e of Object.values(map.edges)) {
      if (e.kind === 'private' && e.ownerTrainId && e.ownerTrainId !== trainId) {
        otherOwners.add(e.ownerTrainId);
      }
    }
    for (const ownerId of otherOwners) {
      const withOwnerSteps = shortestDistance(
        map,
        startId,
        goalId,
        (e) => isFreeOrOwn(e) || e.ownerTrainId === ownerId,
      );
      const withOwnerTurns = Number.isFinite(withOwnerSteps)
        ? Math.ceil(withOwnerSteps / 3)
        : 99;
      if (withOwnerTurns < selfBuildTurns) {
        helpfulOtherOwnerIds.push(ownerId);
      }
    }
  }

  return {
    publicSteps,
    publicTurns,
    selfBuildTurns,
    allTracksSteps,
    allTracksTurns,
    turnSavingsVsPublic: publicTurns - allTracksTurns,
    turnSavingsVsSelfBuild: selfBuildTurns - allTracksTurns,
    helpfulOtherOwnerIds,
  };
}

export function selectMapPreset(trainCount: number, forceTenByTen = false): MapPresetId {
  if (forceTenByTen && trainCount > 15) return '10x10';
  if (trainCount <= 8) return '6x6';
  if (trainCount <= 15) return '8x8';
  return '10x10';
}

/**
 * Generates an architectural city transit map with:
 * - Clear sky-blue river along the eastern flank with iconic named bridges (동쪽 다리, 북쪽 철교, 남쪽 다리)
 * - Carefully crafted public free detour spine (so public detours are 4-6 steps / 2 turns while private bridges are 2-3 steps / 1 turn!)
 * - Named zones mapped to CSV categories (시장, 해양, 생태, 대기, 생활)
 * - Explicitly marked Plaza blocks (광장)
 */
export function createJunctionMap(
  preset: MapPresetId,
  options?: { variation?: MapVariation; rng?: () => number },
): JunctionMapState {
  const variation = options?.variation ?? 'classic';
  if (variation !== 'classic') {
    const rng = options?.rng ?? Math.random;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = createRandomizedJunctionMap(preset, variation, rng);
      const wantPlazas = preset === '6x6' ? 2 : preset === '8x8' ? 3 : 4;
      if (validateJunctionMap(candidate).ok && candidate.plazas.length >= wantPlazas) return candidate;
    }
    // 40번 모두 실패하면(사실상 일어나지 않음) 검증된 고정 맵으로 돌아간다.
  }
  return createClassicJunctionMap(preset);
}

function createClassicJunctionMap(preset: MapPresetId): JunctionMapState {
  const size = preset === '6x6' ? 6 : preset === '8x8' ? 8 : 10;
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
  if (size >= 8) {
    setLandmark(rows - 1, Math.floor(cols / 2), '남부 공방', 'factory', '생활');
    setLandmark(0, 0, '북서 광장역', 'station', '시장');
  }

  // Create grid edges (horizontal & vertical)
  // Across the river (between col = riverAfterCol and col = riverAfterCol + 1),
  // ONLY specific bridge rows exist so bridges become authentic negotiation chokepoints!
  const midRow = Math.floor(rows / 2);
  const bridgeRows =
    size === 6
      ? new Set([0, 2, 5])
      : size === 8
        ? new Set([0, 2, 5, 7])
        : new Set([0, 3, 6, 9]);

  const bridgeNames: Record<number, string> =
    size === 6
      ? {
          0: '북쪽 철교',
          2: '동쪽 다리',
          5: '남쪽 다리',
        }
      : size === 8
        ? {
            0: '북쪽 철교',
            2: '동쪽 다리',
            5: '남동 철교',
            7: '남쪽 다리',
          }
        : {
            0: '북쪽 철교',
            3: '동쪽 다리',
            6: '항만 교량',
            9: '남쪽 다리',
          };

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
            kind: 'candidate',
            ownerTrainId: null,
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
          kind: 'candidate',
          ownerTrainId: null,
        };
      }
    }
  }

  // Mark FREE PUBLIC SPINE (Clean ring-road bypass + vertical feeder columns):
  // Top & bottom public highways (including North Bridge & South Bridge) + West edge + Waterfront,
  // leaving horizontal cross-town shortcuts AND private bridges as candidate/private chokepoints!
  // That way, cutting across someone else's private shortcut takes 2-3 steps (1 turn),
  // whereas detouring around the free public ring takes 4-6 steps (2 turns)!
  const markPublic = (r1: number, c1: number, r2: number, c2: number) => {
    const id = edgeIdOf(stationIdOf(r1, c1), stationIdOf(r2, c2));
    if (edges[id]) {
      edges[id].kind = 'public';
    }
  };

  // Perimeter ring road (North highway + North Bridge, South highway + South Bridge, West avenue, Far-East waterfront)
  for (let c = 0; c < cols - 1; c += 1) {
    markPublic(0, c, 0, c + 1);
    markPublic(rows - 1, c, rows - 1, c + 1);
  }
  for (let r = 0; r < rows - 1; r += 1) {
    markPublic(r, 0, r + 1, 0);
    markPublic(r, cols - 1, r + 1, cols - 1);
  }
  // West river bank vertical spine (connects North/South bridges cleanly without free East Bridge)
  for (let r = 0; r < rows - 1; r += 1) {
    markPublic(r, riverAfterCol, r + 1, riverAfterCol);
  }
  // Vertical feeder columns from North/South highways into interior stations (leaving horizontal cross-town edges as candidate/private shortcuts!)
  for (let c = 1; c < riverAfterCol; c += 1) {
    for (let r = 0; r < rows - 1; r += 1) {
      // Keep north/south access intact so public detours around row 0 or row (rows-1) stay <= 6 steps (2 turns)
      if (size === 6 && r === midRow - 1 && c % 2 === 1) continue;
      markPublic(r, c, r + 1, c);
    }
  }

  // Guarantee full public connectivity of every single station via BFS repair if any station is isolated
  const rootStation = stationIdOf(0, 0);
  let repaired = true;
  while (repaired) {
    repaired = false;
    const reachable = new Set<string>([rootStation]);
    const q = [rootStation];
    while (q.length > 0) {
      const cur = q.shift()!;
      for (const e of getAdjacentEdges({ preset, rows, cols, riverAfterCol, stations, edges, plazas: [] }, cur)) {
        if (e.kind !== 'public') continue;
        const nxt = getOtherStation(e, cur);
        if (!reachable.has(nxt)) {
          reachable.add(nxt);
          q.push(nxt);
        }
      }
    }
    for (const s of Object.values(stations)) {
      if (!reachable.has(s.id)) {
        const adj = getAdjacentEdges({ preset, rows, cols, riverAfterCol, stations, edges, plazas: [] }, s.id);
        const link = adj.find((e) => !e.isBridge && reachable.has(getOtherStation(e, s.id)));
        if (link) {
          link.kind = 'public';
          repaired = true;
          break;
        }
      }
    }
  }

  // Define Plaza blocks (광장) explicitly so there is zero ambiguity in surround detection
  const makePlaza = (id: string, name: string, r: number, c: number): PlazaBlock => {
    const tl = stationIdOf(r, c);
    const tr = stationIdOf(r, c + 1);
    const bl = stationIdOf(r + 1, c);
    const br = stationIdOf(r + 1, c + 1);
    return {
      id,
      name,
      row: r,
      col: c,
      edgeIds: [edgeIdOf(tl, tr), edgeIdOf(tr, br), edgeIdOf(bl, br), edgeIdOf(tl, bl)],
      surroundedRound: null,
      participantTrainIds: [],
      freeActiveRound: null,
    };
  };

  const plazas: PlazaBlock[] = [];
  if (size === 6) {
    plazas.push(makePlaza('plaza_center', '중앙 분수 광장', 2, 2));
    plazas.push(makePlaza('plaza_north', '시청 앞 광장', 1, 1));
  } else if (size === 8) {
    plazas.push(makePlaza('plaza_center', '중앙 분수 광장', 3, 3));
    plazas.push(makePlaza('plaza_market', '시장 남쪽 광장', 2, 1));
    plazas.push(makePlaza('plaza_east', '강변 시계 광장', 4, 4));
  } else {
    plazas.push(makePlaza('plaza_center', '중앙 분수 광장', 4, 4));
    plazas.push(makePlaza('plaza_north', '천문대 광장', 1, 4));
    plazas.push(makePlaza('plaza_west', '시장 광장', 4, 1));
    plazas.push(makePlaza('plaza_south', '남부 시계 광장', 6, 5));
  }

  // Ensure each Plaza has at least 2 candidate edges initially so players can actively close plazas!
  for (const plaza of plazas) {
    let candidateCount = plaza.edgeIds.filter((eid) => edges[eid]?.kind === 'candidate').length;
    if (candidateCount < 2) {
      for (const eid of plaza.edgeIds) {
        if (candidateCount >= 2) break;
        const e = edges[eid];
        if (!e || e.kind !== 'public') continue;
        e.kind = 'candidate';
        const d = shortestDistance(
          { preset, rows, cols, riverAfterCol, stations, edges, plazas },
          e.from,
          e.to,
          (ed) => ed.kind === 'public',
        );
        if (!Number.isFinite(d)) {
          e.kind = 'public';
        } else {
          candidateCount += 1;
        }
      }
    }
  }

  return {
    preset,
    rows,
    cols,
    riverAfterCol,
    stations,
    edges,
    plazas,
  };
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Builds prioritized starter private rail corridors along the two symmetric toll bands
 * (e.g. rows 2 & 3 on 6x6, rows 2 & 5 on 8x8, rows 3 & 6 on 10x10) including river bridges.
 * Placing starter rails in contiguous horizontal corridors guarantees that:
 * 1) Every train owns a strategically valuable chokepoint of comparable worth (R-1 fairness).
 * 2) Crossing an adjacent owner's segment + own segment (or river bridge) takes 2-3 steps (1 turn),
 *    while both free public detours and 1-edge self-builds take 4-6 steps (2 turns) (R-2 >= 80%).
 */
function buildCorridorStarterEdges(map: JunctionMapState): RailEdge[] {
  const { rows, cols, riverAfterCol } = map;
  const bandRows = map.corridorRows && map.corridorRows.length >= 2
    ? map.corridorRows
    : rows === 6
      ? [2, 3, 1, 4]
      : rows === 8
        ? [2, 5, 3, 4, 1, 6]
        : [3, 6, 4, 5, 2, 7];

  const picked: RailEdge[] = [];
  const seen = new Set<string>();
  // 판마다 바뀌는 맵에서는 광장 변을 시작 선로로 쓰지 않는다(쓰면 광장이 1라운드에 저절로 포위된다).
  // 광장 변은 아래 '나머지 후보'에서 맨 뒤로 밀린다. 고정 맵은 예전 순서를 그대로 둔다.
  const plazaEdgeIds = new Set(
    map.variation && map.variation !== 'classic' ? map.plazas.flatMap((p) => p.edgeIds) : [],
  );
  const tryAdd = (r1: number, c1: number, r2: number, c2: number) => {
    const id = edgeIdOf(stationIdOf(r1, c1), stationIdOf(r2, c2));
    const edge = map.edges[id];
    if (edge && edge.kind === 'candidate' && !seen.has(edge.id) && !plazaEdgeIds.has(edge.id)) {
      seen.add(edge.id);
      picked.push(edge);
    }
  };

  // Primary corridors: horizontal edges across primary toll bands (bridges first, then adjacent segments)
  for (const r of bandRows.slice(0, 2)) {
    // River bridge on this band first (if candidate)
    tryAdd(r, riverAfterCol, r, riverAfterCol + 1);
    // Work inward from river bank so segments form connected chains immediately
    for (let c = riverAfterCol - 1; c >= 0; c -= 1) {
      tryAdd(r, c, r, c + 1);
    }
  }

  // Secondary corridors & remaining candidates
  for (const r of bandRows.slice(2)) {
    tryAdd(r, riverAfterCol, r, riverAfterCol + 1);
    for (let c = riverAfterCol - 1; c >= 0; c -= 1) {
      tryAdd(r, c, r, c + 1);
    }
  }

  for (const e of Object.values(map.edges)) {
    if (e.kind === 'candidate' && !seen.has(e.id) && !plazaEdgeIds.has(e.id)) {
      seen.add(e.id);
      picked.push(e);
    }
  }
  for (const e of Object.values(map.edges)) {
    if (e.kind === 'candidate' && !seen.has(e.id)) {
      seen.add(e.id);
      picked.push(e);
    }
  }

  return picked;
}

/**
 * Assigns balanced, randomized starting stations and 1 valuable starter private rail segment
 * to each train, then reverse-engineers each train's starting station from the placed rails
 * so round 1 creates genuine 1-turn-saving negotiation dilemmas for almost every train!
 */
export function assignStarterPositionsAndRails(
  map: JunctionMapState,
  trainIds: string[],
  rng: () => number = Math.random,
): Record<string, { startStationId: string; starterEdgeId: string | null }> {
  const result: Record<string, { startStationId: string; starterEdgeId: string | null }> = {};
  const allStations = Object.values(map.stations);

  // 1) Pick N high-value corridor starter rails, then assign them in RANDOMIZED order to trainIds!
  const corridorEdges = buildCorridorStarterEdges(map);
  const selectedStarterEdges = corridorEdges.slice(0, trainIds.length);
  const shuffledTrainsForRails = shuffleWithRng(trainIds, rng);
  const starterEdgeByTrain = new Map<string, RailEdge | null>();

  shuffledTrainsForRails.forEach((trainId, idx) => {
    const starterEdge = selectedStarterEdges[idx] ?? null;
    if (starterEdge) {
      starterEdge.kind = 'private';
      starterEdge.ownerTrainId = trainId;
      starterEdge.builtRound = 0;
    }
    starterEdgeByTrain.set(trainId, starterEdge);
  });

  // 2) Reverse-engineer each train's starting station against the now-placed starter rails!
  //    Pick stations that guarantee at least one gold-standard R1 delivery card
  //    (publicTurns === 2 && allTracksTurns === 1 && turnSavingsVsSelfBuild >= 1)
  //    while keeping starting positions evenly spread and balanced in centrality.
  const usedStations = new Set<string>();
  const shuffledTrainsForStarts = shuffleWithRng(trainIds, rng);
  const centerR = (map.rows - 1) / 2;
  const centerC = (map.cols - 1) / 2;

  // Precompute all-tracks distance map from every station ONCE (independent of trainId!)
  const allTracksDistByStation = new Map<string, Map<string, number>>();
  const buildableByStation = new Map<string, RailEdge[]>();
  const isBuiltEdge = (e: RailEdge) => e.kind === 'public' || e.kind === 'private';
  for (const st of allStations) {
    allTracksDistByStation.set(st.id, computeDistanceMap(map, st.id, isBuiltEdge));
    buildableByStation.set(st.id, getBuildableCandidateEdges(map, st.id, 3));
  }

  // Also precompute pure-public distance map from every station ONCE
  const purePublicDistByStation = new Map<string, Map<string, number>>();
  const isPublicEdge = (e: RailEdge) => e.kind === 'public';
  for (const st of allStations) {
    purePublicDistByStation.set(st.id, computeDistanceMap(map, st.id, isPublicEdge));
  }

  for (const trainId of shuffledTrainsForStarts) {
    const ownEdge = starterEdgeByTrain.get(trainId) ?? null;
    const isFreeOrOwn = (e: RailEdge) => e.kind === 'public' || e.ownerTrainId === trainId;
    const candidateStarts: Array<{ stationId: string; score: number }> = [];

    for (const st of allStations) {
      if (usedStations.has(st.id)) continue;

      const builtDist = allTracksDistByStation.get(st.id)!;
      const freeDist = ownEdge
        ? computeDistanceMap(map, st.id, isFreeOrOwn)
        : purePublicDistByStation.get(st.id)!;
      const buildable = buildableByStation.get(st.id)!;

      let goldCount = 0;
      let silverCount = 0;
      let usesOwnChain = false;

      for (const [goalId, allSteps] of builtDist.entries()) {
        if (goalId === st.id || allSteps > 3) continue;
        const pubSteps = freeDist.get(goalId) ?? Infinity;
        if (!Number.isFinite(pubSteps) || pubSteps < 4 || pubSteps > 6) continue;

        // Fast self-build check: can building 1 candidate edge within 3 steps reach goalId in <= 3 steps?
        const toDist = ownEdge
          ? computeDistanceMap(map, goalId, isFreeOrOwn)
          : purePublicDistByStation.get(goalId)!;
        let canSelfBuildInOneTurn = false;
        for (let i = 0; i < buildable.length; i += 1) {
          const cand = buildable[i];
          const d1 = (freeDist.get(cand.from) ?? Infinity) + 1 + (toDist.get(cand.to) ?? Infinity);
          const d2 = (freeDist.get(cand.to) ?? Infinity) + 1 + (toDist.get(cand.from) ?? Infinity);
          if (d1 <= 3 || d2 <= 3) {
            canSelfBuildInOneTurn = true;
            break;
          }
        }

        if (!canSelfBuildInOneTurn) {
          goldCount += 1;
          if (ownEdge && (st.id === ownEdge.from || st.id === ownEdge.to)) {
            usesOwnChain = true;
          }
        } else {
          silverCount += 1;
        }
        if (goldCount >= 2) break;
      }

      if (goldCount === 0 && silverCount === 0) continue;

      const distFromCenter = Math.abs(st.row - centerR) + Math.abs(st.col - centerC);
      const centralityBalance = -Math.abs(distFromCenter - Math.max(2, map.rows * 0.35)) * 3;
      const score =
        (goldCount > 0 ? 100 : 0) +
        Math.min(goldCount, 2) * 8 +
        Math.min(silverCount, 3) * 2 +
        (usesOwnChain ? 4 : 0) +
        centralityBalance +
        rng() * 6;

      candidateStarts.push({ stationId: st.id, score });
    }

    candidateStarts.sort((a, b) => b.score - a.score);
    const chosenStationId =
      candidateStarts[0]?.stationId ??
      allStations.find((s) => !usedStations.has(s.id))?.id ??
      allStations[0].id;

    usedStations.add(chosenStationId);
    result[trainId] = {
      startStationId: chosenStationId,
      starterEdgeId: ownEdge?.id ?? null,
    };
  }

  return result;
}

/**
 * Generates a delivery card for `trainId` from `fromStationId` following v1.4 rules:
 * - Prefers destinations where `publicTurns === 2` (4-6 steps) AND `allTracksTurns === 1` (2-3 steps)
 *   AND `turnSavingsVsSelfBuild >= 1` (using another owner's private rail genuinely saves a full turn!)
 * - Optionally avoids `avoidOwnerId` so consecutive deliveries naturally shift trade partners!
 */
export function generateValidatedDeliveryCard(
  map: JunctionMapState,
  trainId: string,
  fromStationId: string,
  cardSeq: number,
  avoidStationIds: Set<string> = new Set(),
  preferDifferentOwnerThan?: string | null,
  rng?: () => number,
): DeliveryCard {
  const candidates: Array<{
    stationId: string;
    metrics: DeliveryValidationMetrics;
    score: number;
  }> = [];

  const isFreeOrOwn = (e: RailEdge) => e.kind === 'public' || e.ownerTrainId === trainId;
  const fromFreeDist = computeDistanceMap(map, fromStationId, isFreeOrOwn);

  for (const station of Object.values(map.stations)) {
    if (station.id === fromStationId || avoidStationIds.has(station.id)) continue;
    const quickPubSteps = fromFreeDist.get(station.id) ?? Infinity;
    if (!Number.isFinite(quickPubSteps) || quickPubSteps < 3 || quickPubSteps > 6) continue;
    const m = evaluateDeliveryOption(map, trainId, fromStationId, station.id);

    let score = 0;
    // Gold standard v1.4: 4-6 public steps (2 turns) reduced to 2-3 steps (1 turn) even considering self-build!
    if (m.publicTurns === 2 && m.allTracksTurns === 1 && m.turnSavingsVsSelfBuild >= 1) {
      score += 120;
    } else if (m.turnSavingsVsSelfBuild >= 1) {
      score += 75;
    } else if (m.turnSavingsVsPublic >= 1) {
      score += 45;
    } else if (m.publicSteps >= 3 && m.publicSteps <= 5) {
      score += 20;
    }

    // Strongly prefer landmarks (항구, 시장, 천문대, 생태 공원) for memorable classroom storytelling
    if (station.name) score += 12;

    // Encourage partner diversity on subsequent deliveries
    if (preferDifferentOwnerThan) {
      const hasNewOwner = m.helpfulOtherOwnerIds.some((o) => o !== preferDifferentOwnerThan);
      if (hasNewOwner) score += 20;
    } else if (m.helpfulOtherOwnerIds.length > 0) {
      score += 8;
    }

    // Sweet spot public distance 4-6 steps (so public detour is always 2 turns, never hopeless)
    if (m.publicSteps === 5) score += 8;
    else if (m.publicSteps === 6 || m.publicSteps === 4) score += 5;

    candidates.push({ stationId: station.id, metrics: m, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const bestScore = candidates[0]?.score ?? 0;
  // Strictly keep only candidates within 18 points of the top tier so a gold turn-saving card is never downgraded!
  const topPool = candidates
    .filter((c) => c.score >= bestScore - 18)
    .slice(0, Math.min(4, candidates.length));

  const pickIdx =
    topPool.length > 0
      ? rng
        ? Math.floor(rng() * topPool.length)
        : cardSeq % topPool.length
      : 0;

  const picked = topPool[pickIdx] ?? {
    stationId:
      Object.values(map.stations).find((s) => s.id !== fromStationId)?.id ?? fromStationId,
    metrics: {
      publicTurns: 2,
      selfBuildTurns: 2,
      allTracksTurns: 1,
    },
  };

  return {
    id: `del_${trainId}_${cardSeq}_${picked.stationId}`,
    destinationStationId: picked.stationId,
    publicTurnsAtIssue: picked.metrics.publicTurns,
    shortestPrivateTurnsAtIssue: picked.metrics.allTracksTurns,
    selfBuildTurnsAtIssue: picked.metrics.selfBuildTurns,
  };
}

// ===========================================================================
// 판마다 달라지는 맵 (variation: 'shuffle' | 'chaos')
// ===========================================================================

export interface MapValidationResult {
  ok: boolean;
  problems: string[];
}

/**
 * 공정성·풀이 가능성 검사.
 * 1) 모든 역이 어떤 선로로든 서로 이어져 있다.
 * 2) 모든 역이 공용(무료) 선로만으로도 이어져 있다 → 어떤 목적지도 협상 없이 언젠가 갈 수 있다.
 * 3) 모든 역에 선로가 2개 이상 붙어 있다 → 막다른 역이 없다.
 * 4) 광장 네 변이 모두 실제 선로다.
 */
export function validateJunctionMap(map: JunctionMapState): MapValidationResult {
  const problems: string[] = [];
  const stationIds = Object.keys(map.stations);
  const root = stationIds[0];
  if (!root) return { ok: false, problems: ['역이 없음'] };

  const reach = (pred: (e: RailEdge) => boolean) => computeDistanceMap(map, root, pred).size;
  if (reach(() => true) !== stationIds.length) problems.push('끊긴 역이 있음');
  if (reach((e) => e.kind === 'public') !== stationIds.length) problems.push('공용 선로만으로 못 가는 역이 있음');
  for (const sid of stationIds) {
    if (getAdjacentEdges(map, sid).length < 2) problems.push(`${sid} 선로 1개 이하`);
  }
  for (const plaza of map.plazas) {
    if (plaza.edgeIds.some((eid) => !map.edges[eid])) problems.push(`${plaza.id} 변 누락`);
  }
  return { ok: problems.length === 0, problems };
}

function pickRandom<T>(items: T[], rng: () => number): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(rng() * items.length) % items.length];
}

const PLAZA_NAME_POOL = [
  '중앙 분수 광장',
  '시청 앞 광장',
  '시장 남쪽 광장',
  '강변 시계 광장',
  '천문대 광장',
  '남부 시계 광장',
  '도서관 광장',
  '분수 정원 광장',
  '해돋이 광장',
];

function createRandomizedJunctionMap(
  preset: MapPresetId,
  variation: Exclude<MapVariation, 'classic'>,
  rng: () => number,
): JunctionMapState {
  const size = preset === '6x6' ? 6 : preset === '8x8' ? 8 : 10;
  const rows = size;
  const cols = size;
  const riverAfterCol = cols - 2;
  const half = Math.floor(rows / 2);
  const chaos = variation === 'chaos';

  // 1) 구역: 바다(맨 동쪽 열)를 뺀 4개 구역의 위치를 섞는다.
  const quadCats = shuffleWithRng(['시장', '대기', '생태', '생활'], rng);
  const quadOf = (r: number, c: number) => (r < half ? 0 : 2) + (c < Math.floor(cols / 2) ? 0 : 1);

  const stations: Record<string, StationNode> = {};
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const id = stationIdOf(r, c);
      stations[id] = {
        id,
        row: r,
        col: c,
        code: stationCodeOf(r, c),
        zoneCategory: c >= cols - 1 ? '해양' : quadCats[quadOf(r, c)],
      };
    }
  }

  // 2) 다리: 북쪽·남쪽 공용 다리 1개씩 + 가운데 협상용 다리(6x6은 1개, 그 외 2개)
  const northPublic = rng() < 0.6 ? 0 : 1;
  const southPublic = rng() < 0.6 ? rows - 1 : rows - 2;
  const interiorRows: number[] = [];
  for (let r = 2; r <= rows - 3; r += 1) interiorRows.push(r);
  const wantCandidateBridges = size === 6 ? 1 : 2;
  let candidateBridgeRows: number[] = [];
  for (let tries = 0; tries < 30 && candidateBridgeRows.length < wantCandidateBridges; tries += 1) {
    const picked = shuffleWithRng(interiorRows, rng).slice(0, wantCandidateBridges).sort((a, b) => a - b);
    const spaced = picked.every((r, i) => i === 0 || r - picked[i - 1] >= (size === 10 ? 3 : 2));
    if (spaced) candidateBridgeRows = picked;
  }
  if (candidateBridgeRows.length < wantCandidateBridges) {
    candidateBridgeRows = size === 6 ? [2] : size === 8 ? [2, 5] : [3, 6];
  }
  const bridgeRows = new Set([northPublic, southPublic, ...candidateBridgeRows]);
  const bridgeNamePool = shuffleWithRng(['동쪽 다리', '남동 철교', '항만 교량', '무지개 다리', '등대 철교'], rng);
  const bridgeNames: Record<number, string> = {
    [northPublic]: '북쪽 철교',
    [southPublic]: '남쪽 다리',
  };
  candidateBridgeRows.forEach((r, i) => {
    bridgeNames[r] = bridgeNamePool[i] ?? `다리 ${i + 1}`;
  });

  // 3) 시작 사유 선로를 깔 회랑: 협상용 다리가 있는 행이 1순위, 모자라면 다른 내부 행
  const primaryCorridors = [...candidateBridgeRows];
  for (const r of shuffleWithRng(interiorRows, rng)) {
    if (primaryCorridors.length >= 2) break;
    if (!primaryCorridors.includes(r)) primaryCorridors.push(r);
  }
  const secondaryCorridors = shuffleWithRng(
    Array.from({ length: rows - 2 }, (_, i) => i + 1).filter((r) => !primaryCorridors.includes(r)),
    rng,
  );
  const corridorRows = [...primaryCorridors, ...secondaryCorridors];
  const primarySet = new Set(primaryCorridors);

  // 4) 격자 선로
  const edges: Record<string, RailEdge> = {};
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = stationIdOf(r, c);
      if (c + 1 < cols) {
        const isRiverCrossing = c === riverAfterCol;
        if (!isRiverCrossing || bridgeRows.has(r)) {
          const b = stationIdOf(r, c + 1);
          const id = edgeIdOf(a, b);
          edges[id] = {
            id,
            from: a,
            to: b,
            kind: 'candidate',
            ownerTrainId: null,
            isBridge: isRiverCrossing,
            bridgeName: isRiverCrossing ? bridgeNames[r] : undefined,
          };
        }
      }
      if (r + 1 < rows) {
        const b = stationIdOf(r + 1, c);
        const id = edgeIdOf(a, b);
        edges[id] = { id, from: a, to: b, kind: 'candidate', ownerTrainId: null };
      }
    }
  }

  const draft = (): JunctionMapState => ({
    preset,
    rows,
    cols,
    riverAfterCol,
    stations,
    edges,
    plazas: [],
  });

  const isPerimeter = (e: RailEdge) => {
    const a = stations[e.from];
    const b = stations[e.to];
    if (a.row === b.row) return a.row === 0 || a.row === rows - 1;
    return a.col === 0 || a.col === cols - 1;
  };
  const isRiverBankVertical = (e: RailEdge) => {
    const a = stations[e.from];
    const b = stations[e.to];
    return a.col === b.col && a.col === riverAfterCol;
  };
  const isHorizontal = (e: RailEdge) => stations[e.from].row === stations[e.to].row;
  const isPrimaryCorridorHorizontal = (e: RailEdge) =>
    isHorizontal(e) && primarySet.has(stations[e.from].row);

  // 5) 어긋난 선로: 일부 내부 선로를 아예 없앤다(막다른 역·끊긴 역은 만들지 않음).
  const removeTarget = Math.round((size === 6 ? 3 : size === 8 ? 6 : 9) * (chaos ? 1.6 : 1));
  const removable = shuffleWithRng(
    Object.values(edges).filter(
      (e) => !e.isBridge && !isPerimeter(e) && !isRiverBankVertical(e) && !isPrimaryCorridorHorizontal(e),
    ),
    rng,
  );
  let removed = 0;
  for (const e of removable) {
    if (removed >= removeTarget) break;
    const degree = (sid: string) =>
      Object.values(edges).filter((x) => x.from === sid || x.to === sid).length;
    if (degree(e.from) <= 2 || degree(e.to) <= 2) continue;
    delete edges[e.id];
    // 남은 선로로 두 끝이 여전히 이어지는지 확인(새 객체라 인접 캐시가 새로 만들어짐)
    if (!Number.isFinite(shortestDistance(draft(), e.from, e.to, () => true))) {
      edges[e.id] = e;
      continue;
    }
    removed += 1;
  }

  // 6) 공용(무료) 선로: 외곽 순환로 + 강변 세로축 + 내부 세로 선로 일부 + 섞인 가로 선로 몇 개
  const verticalPublicP = chaos ? 0.62 : 0.78;
  const horizontalPublicP = chaos ? 0.14 : 0.08;
  for (const e of Object.values(edges)) {
    const a = stations[e.from];
    if (e.isBridge) {
      if (a.row === northPublic || a.row === southPublic) e.kind = 'public';
      continue;
    }
    if (isPerimeter(e) || isRiverBankVertical(e)) {
      e.kind = 'public';
    } else if (!isHorizontal(e)) {
      if (rng() < verticalPublicP) e.kind = 'public';
    } else if (!primarySet.has(a.row) && rng() < horizontalPublicP) {
      e.kind = 'public';
    }
  }

  // 공용 선로만으로 모든 역에 갈 수 있도록 보수(세로 선로 우선, 회랑 가로 선로는 최후)
  const root = stationIdOf(0, 0);
  for (let guard = 0; guard < rows * cols * 2; guard += 1) {
    const m = draft();
    const reachable = computeDistanceMap(m, root, (e) => e.kind === 'public');
    if (reachable.size === rows * cols) break;
    let fixed = false;
    for (const s of Object.values(stations)) {
      if (reachable.has(s.id)) continue;
      const links = getAdjacentEdges(m, s.id)
        .filter((e) => !e.isBridge && e.kind === 'candidate' && reachable.has(getOtherStation(e, s.id)))
        .sort((x, y) => Number(isPrimaryCorridorHorizontal(x)) - Number(isPrimaryCorridorHorizontal(y)));
      if (links[0]) {
        links[0].kind = 'public';
        fixed = true;
        break;
      }
    }
    if (!fixed) {
      // 도달 가능한 역과 이어진 비공용 선로 아무거나 연다(다리 포함).
      const bridgeLink = Object.values(edges).find(
        (e) => e.kind === 'candidate' && reachable.has(e.from) !== reachable.has(e.to),
      );
      if (!bridgeLink) break;
      bridgeLink.kind = 'public';
    }
  }

  // 7) 랜드마크: 구역에 맞춰 판마다 다른 역에 놓는다.
  const usedLandmark = new Set<string>();
  const placeLandmark = (
    name: string,
    landmark: StationNode['landmark'],
    filter: (s: StationNode) => boolean,
  ) => {
    const pool = Object.values(stations).filter((s) => !usedLandmark.has(s.id) && !s.name && filter(s));
    const s = pickRandom(pool, rng);
    if (!s) return;
    s.name = name;
    s.landmark = landmark;
    usedLandmark.add(s.id);
  };
  const inZone = (cat: string) => (s: StationNode) => s.col <= riverAfterCol && s.zoneCategory === cat;
  placeLandmark('등대 터미널', 'harbor', (s) => s.col === cols - 1 && s.row < half);
  placeLandmark('항구', 'harbor', (s) => s.col === cols - 1 && s.row >= half);
  placeLandmark('시장', 'market', inZone('시장'));
  placeLandmark('천문대', 'observatory', inZone('대기'));
  placeLandmark('생태 공원', 'park', inZone('생태'));
  placeLandmark('중앙역', 'station', (s) => {
    const dr = Math.abs(s.row - (rows - 1) / 2);
    const dc = Math.abs(s.col - (riverAfterCol - 1) / 2);
    return dr + dc <= 2;
  });
  if (size >= 8) {
    placeLandmark('남부 공방', 'factory', inZone('생활'));
    placeLandmark('환승 광장역', 'station', (s) => s.col <= riverAfterCol && (s.row === 0 || s.col === 0));
  }

  // 8) 광장: 네 변이 모두 있는 2x2 칸 중에서 판마다 다르게 고른다.
  const plazaCount = size === 6 ? 2 : size === 8 ? 3 : 4;
  const blockEdges = (r: number, c: number) => {
    const tl = stationIdOf(r, c);
    const tr = stationIdOf(r, c + 1);
    const bl = stationIdOf(r + 1, c);
    const br = stationIdOf(r + 1, c + 1);
    return [edgeIdOf(tl, tr), edgeIdOf(tr, br), edgeIdOf(bl, br), edgeIdOf(tl, bl)] as [
      string,
      string,
      string,
      string,
    ];
  };
  const blocks: Array<{ r: number; c: number }> = [];
  for (let r = 1; r <= rows - 3; r += 1) {
    for (let c = 1; c + 1 <= riverAfterCol; c += 1) {
      if (blockEdges(r, c).every((eid) => edges[eid])) blocks.push({ r, c });
    }
  }
  const chosenBlocks: Array<{ r: number; c: number }> = [];
  for (const b of shuffleWithRng(blocks, rng)) {
    if (chosenBlocks.length >= plazaCount) break;
    const clash = chosenBlocks.some((o) => Math.abs(o.r - b.r) + Math.abs(o.c - b.c) <= 1);
    if (!clash) chosenBlocks.push(b);
  }
  const plazaNames = shuffleWithRng(PLAZA_NAME_POOL, rng);
  const plazas: PlazaBlock[] = chosenBlocks.map((b, i) => ({
    id: `plaza_${i + 1}`,
    name: plazaNames[i] ?? `광장 ${i + 1}`,
    row: b.r,
    col: b.c,
    edgeIds: blockEdges(b.r, b.c),
    surroundedRound: null,
    participantTrainIds: [],
    freeActiveRound: null,
  }));

  const map: JunctionMapState = {
    preset,
    rows,
    cols,
    riverAfterCol,
    stations,
    edges,
    plazas,
    variation,
    corridorRows,
  };

  // 광장마다 건설 가능한 변을 2개 이상 남긴다(공용 연결이 끊기지 않을 때만).
  for (const plaza of plazas) {
    let candidateCount = plaza.edgeIds.filter((eid) => edges[eid]?.kind === 'candidate').length;
    for (const eid of plaza.edgeIds) {
      if (candidateCount >= 2) break;
      const e = edges[eid];
      if (!e || e.kind !== 'public') continue;
      e.kind = 'candidate';
      const probe: JunctionMapState = { ...map, edges: { ...edges } };
      if (computeDistanceMap(probe, root, (x) => x.kind === 'public').size !== rows * cols) {
        e.kind = 'public';
      } else {
        candidateCount += 1;
      }
    }
  }

  return map;
}
