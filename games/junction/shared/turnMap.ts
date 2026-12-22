// 턴제 지도의 지형: 경기마다 강 한 줄과 호수를 새로 놓는다. 물 위에는 선로가 없다.
import { bestPath } from './relayMap.js';
import { edgeIdOf, stationIdOf } from './maps.js';
import type { JunctionMapState } from './types.js';

export const BRIDGES = 3;
export const LAKES = 4;
const BRIDGE_NAMES = ['북쪽 다리', '가운데 다리', '남쪽 다리'];

/** 고리의 한 역에서 배송 후보 두 곳까지의 거리 */
const legs = (map: JunctionMapState, ring: string[], i: number) =>
  [3, 5].map((d) => bestPath(map, ring[i], [ring[(i + d) % 8]]).length);

/**
 * 강이 지나는 자리, 다리 3곳, 호수 4곳을 무작위로 정한다. 배송역과 출발역은 물에 잠기지 않는다.
 * 어느 배송도 강이 없을 때보다 4칸 넘게 멀어지지 않는 지도만 쓴다.
 */
export function turnTerrain(
  base: JunctionMapState,
  ring: string[],
  starts: string[],
  rng: () => number = Math.random,
): JunctionMapState {
  const n = base.rows;
  const longest = (n >= 10 ? 9 : 6) + 4;
  // 같은 값만 돌려주는 난수원도 유효한 지형으로 복구한다.
  let seed = 42;
  const fallback = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let attempt = 0; attempt < 400; attempt++) {
    const random = attempt < 200 ? rng : fallback;
    const pick = (count: number) => Math.floor(random() * count);
    const map = structuredClone(base);
    map.riverAfterCol = 2 + pick(n / 2);
    const banks = [map.riverAfterCol, map.riverAfterCol + 1];
    for (let r = 0; r < n; r++)
      for (let c = 0; c + 1 < n; c++) {
        const [from, to] = [stationIdOf(r, c), stationIdOf(r, c + 1)];
        const id = edgeIdOf(from, to);
        if (c === map.riverAfterCol) delete map.edges[id];
        else map.edges[id] = { id, from, to };
      }
    for (let k = 0; k < BRIDGES; k++) {
      const top = Math.floor((k * n) / BRIDGES);
      const row = top + pick(Math.floor(((k + 1) * n) / BRIDGES) - top);
      const [from, to] = banks.map((c) => stationIdOf(row, c));
      const id = edgeIdOf(from, to);
      map.edges[id] = {
        id,
        from,
        to,
        isBridge: true,
        bridgeName: BRIDGE_NAMES[k],
      };
    }
    const lakes: { row: number; col: number }[] = [];
    for (let k = 0; k < LAKES; k++) {
      const dry = Object.values(map.stations).filter(
        (s) =>
          !s.name &&
          !ring.includes(s.id) &&
          !starts.includes(s.id) &&
          !banks.includes(s.col) &&
          s.row > 0 &&
          s.row < n - 1 &&
          s.col > 0 &&
          s.col < n - 1 &&
          lakes.every((l) => Math.abs(l.row - s.row) + Math.abs(l.col - s.col) > 2),
      );
      if (!dry.length) break;
      const lake = dry[pick(dry.length)];
      lakes.push({ row: lake.row, col: lake.col });
      delete map.stations[lake.id];
      for (const e of Object.values(map.edges))
        if (e.from === lake.id || e.to === lake.id) delete map.edges[e.id];
    }
    if (lakes.length < LAKES) continue;
    map.lakes = lakes;
    const reach = [
      ...ring.flatMap((_, i) => legs(map, ring, i)),
      ...starts.map((s) => bestPath(map, s, [ring[0]]).length),
    ];
    if (reach.every(Boolean) && ring.every((_, i) => legs(map, ring, i).every((d) => d <= longest))) return map;
  }
  throw new Error('배송 가능한 지형을 만들 수 없어요.');
}
