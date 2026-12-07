import type {
  DeliveryCard,
  JunctionMapState,
  MapPresetId,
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

  const publicSteps = shortestDistance(map, startId, goalId, isFreeOrOwn);
  const publicTurns = Number.isFinite(publicSteps) ? Math.ceil(publicSteps / 3) : 99;

  const allTracksSteps = shortestDistance(map, startId, goalId, isBuilt);
  const allTracksTurns = Number.isFinite(allTracksSteps) ? Math.ceil(allTracksSteps / 3) : 99;

  // Fast 2-ended distance check for self-build candidate edges: O(1) per candidate!
  const fromDist = computeDistanceMap(map, startId, isFreeOrOwn);
  const toDist = computeDistanceMap(map, goalId, isFreeOrOwn);
  let bestSelfBuildSteps = publicSteps;
  const buildable = getBuildableCandidateEdges(map, startId, 3);
  for (const cand of buildable) {
    const d1 = (fromDist.get(cand.from) ?? Infinity) + 1 + (toDist.get(cand.to) ?? Infinity);
    const d2 = (fromDist.get(cand.to) ?? Infinity) + 1 + (toDist.get(cand.from) ?? Infinity);
    const bestCand = Math.min(d1, d2);
    if (bestCand < bestSelfBuildSteps) bestSelfBuildSteps = bestCand;
  }
  const selfBuildTurns = Number.isFinite(bestSelfBuildSteps)
    ? Math.ceil(bestSelfBuildSteps / 3)
    : 99;

  const otherOwners = new Set<string>();
  for (const e of Object.values(map.edges)) {
    if (e.kind === 'private' && e.ownerTrainId && e.ownerTrainId !== trainId) {
      otherOwners.add(e.ownerTrainId);
    }
  }

  const helpfulOtherOwnerIds: string[] = [];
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
export function createJunctionMap(preset: MapPresetId): JunctionMapState {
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
        ? new Set([0, 3, 7])
        : new Set([0, 3, 6, 9]);

  const bridgeNames: Record<number, string> = {
    0: '북쪽 철교',
    [size === 6 ? 2 : 3]: '동쪽 다리',
    [rows - 1]: '남쪽 다리',
  };
  if (size === 10) {
    bridgeNames[6] = '항만 교량';
  }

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

  // Mark FREE PUBLIC SPINE (Clean ring-road bypass + minimal feeder spurs):
  // Top & bottom public highways (including North Bridge & South Bridge) + West edge + Waterfront,
  // leaving the central cross-town shortcuts AND East Bridge as private/candidate chokepoints!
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
  // Minimal vertical feeder columns from North/South highways into interior stations (leaving horizontal cross-town edges as candidate/private shortcuts!)
  for (let c = 1; c < riverAfterCol; c += 1) {
    for (let r = 0; r < rows - 1; r += 1) {
      // Leave the central horizontal band (midRow - 1 -> midRow) unbuilt on interior columns so East-West & North-South shortcuts matter!
      if (r === midRow - 1 && c % 2 === 1) continue;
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

/**
 * Assigns balanced starting stations and 1 valuable starter private rail segment
 * (including East Bridge and key central cross-town shortcuts) to each train so round 1
 * immediately creates genuine turn-saving negotiation opportunities!
 */
export function assignStarterPositionsAndRails(
  map: JunctionMapState,
  trainIds: string[],
): Record<string, { startStationId: string; starterEdgeId: string | null }> {
  const result: Record<string, { startStationId: string; starterEdgeId: string | null }> = {};
  const { rows, cols, riverAfterCol } = map;

  const candidateEdges = Object.values(map.edges).filter((e) => e.kind === 'candidate');
  const eastBridge = candidateEdges.find((e) => e.bridgeName === '동쪽 다리');
  const otherBridges = candidateEdges.filter((e) => e.isBridge && e.id !== eastBridge?.id);
  const midR = Math.floor(rows / 2);
  const centralCandidates = candidateEdges
    .filter((e) => !e.isBridge)
    .sort((a, b) => {
      const sa = map.stations[a.from];
      const sb = map.stations[b.from];
      const ea = map.stations[a.to];
      const eb = map.stations[b.to];
      const aHoriz = sa.row === ea.row ? 0 : 1;
      const bHoriz = sb.row === eb.row ? 0 : 1;
      const aMidBand = Math.min(Math.abs(sa.row - (midR - 1)), Math.abs(sa.row - midR));
      const bMidBand = Math.min(Math.abs(sb.row - (midR - 1)), Math.abs(sb.row - midR));
      if (aHoriz !== bHoriz) return aHoriz - bHoriz;
      if (aMidBand !== bMidBand) return aMidBand - bMidBand;
      const centerC = (cols - 2) / 2;
      return Math.abs(sa.col - centerC) - Math.abs(sb.col - centerC);
    });

  const orderedStarterEdges: RailEdge[] = [
    ...(eastBridge ? [eastBridge] : []),
    ...otherBridges,
    ...centralCandidates,
  ];

  // Spread starting stations along the mid-band & riverbanks so crossing East Bridge or central shortcuts saves a full turn!
  const allStations = Object.values(map.stations);
  const preferredStartCoords: Array<[number, number]> = [
    [midR - 1, Math.max(1, riverAfterCol - 1)], // East Bridge west approach (3 steps across bridge to Harbor vs 5+ public!)
    [midR, Math.max(1, riverAfterCol - 2)],     // Central-west
    [midR - 1, 1],                               // Market
    [midR, riverAfterCol],                       // East bank
    [midR - 1, cols - 1],                        // Waterfront across East Bridge
    [rows - 2, Math.max(1, riverAfterCol - 1)],  // South-central
    [1, Math.max(1, riverAfterCol - 1)],         // North-central
    [midR, 1],                                   // West-mid
    [1, 1],
    [rows - 2, 1],
    [1, cols - 1],
    [rows - 2, cols - 1],
    [midR, 2],
    [midR - 1, 2],
    [rows - 2, 2],
  ];

  const usedStations = new Set<string>();
  const usedEdges = new Set<string>();

  trainIds.forEach((trainId, idx) => {
    let chosenStationId: string | null = null;
    if (idx < preferredStartCoords.length) {
      const [r, c] = preferredStartCoords[idx];
      const sid = stationIdOf(
        Math.min(rows - 1, Math.max(0, r)),
        Math.min(cols - 1, Math.max(0, c)),
      );
      if (map.stations[sid] && !usedStations.has(sid)) {
        chosenStationId = sid;
      }
    }
    if (!chosenStationId) {
      const fallback =
        allStations.find((s) => !usedStations.has(s.id)) ?? allStations[idx % allStations.length];
      chosenStationId = fallback.id;
    }
    usedStations.add(chosenStationId);

    // Assign high-value chokepoint starter rails (East Bridge to Train #2, central cross-town bridges to others!)
    let starterEdge: RailEdge | undefined;
    if (idx === 1 && eastBridge && !usedEdges.has(eastBridge.id)) {
      starterEdge = eastBridge;
    } else {
      starterEdge = orderedStarterEdges.find((e) => !usedEdges.has(e.id));
    }

    if (starterEdge) {
      starterEdge.kind = 'private';
      starterEdge.ownerTrainId = trainId;
      starterEdge.builtRound = 0;
      usedEdges.add(starterEdge.id);
    }

    result[trainId] = {
      startStationId: chosenStationId,
      starterEdgeId: starterEdge?.id ?? null,
    };
  });

  return result;
}

/**
 * Generates a delivery card for `trainId` from `fromStationId` following v1.4 rules:
 * - Prefers destinations where `publicTurns >= 2` (4-6 steps) AND `allTracksTurns === 1` (2-3 steps)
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
): DeliveryCard {
  const candidates: Array<{
    stationId: string;
    metrics: DeliveryValidationMetrics;
    score: number;
  }> = [];

  for (const station of Object.values(map.stations)) {
    if (station.id === fromStationId || avoidStationIds.has(station.id)) continue;
    const m = evaluateDeliveryOption(map, trainId, fromStationId, station.id);
    if (!Number.isFinite(m.publicSteps) || m.publicSteps < 3 || m.publicSteps > 6) continue;

    let score = 0;
    // Gold standard v1.4: 4-6 public steps (2 turns) reduced to 2-3 steps (1 turn) even considering self-build!
    if (m.publicTurns === 2 && m.allTracksTurns === 1 && m.turnSavingsVsSelfBuild >= 1) {
      score += 100;
    } else if (m.turnSavingsVsSelfBuild >= 1) {
      score += 70;
    } else if (m.turnSavingsVsPublic >= 1) {
      score += 45;
    } else if (m.publicSteps >= 3 && m.publicSteps <= 5) {
      score += 20;
    }

    // Strongly prefer landmarks (항구, 시장, 천문대, 생태 공원) for memorable classroom storytelling
    if (station.name) score += 15;

    // Encourage partner diversity on subsequent deliveries
    if (preferDifferentOwnerThan) {
      const hasNewOwner = m.helpfulOtherOwnerIds.some((o) => o !== preferDifferentOwnerThan);
      if (hasNewOwner) score += 25;
    } else if (m.helpfulOtherOwnerIds.length > 0) {
      score += 10;
    }

    // Sweet spot public distance 4-5 steps (so public detour is always 2 turns, never hopeless)
    if (m.publicSteps === 5) score += 12;
    else if (m.publicSteps === 4) score += 8;

    candidates.push({ stationId: station.id, metrics: m, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const topPool = candidates.slice(0, Math.min(3, candidates.length));
  const picked =
    topPool[cardSeq % Math.max(1, topPool.length)] ?? {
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
