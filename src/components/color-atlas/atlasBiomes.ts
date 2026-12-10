// ============================================================================
// 컬러 아틀라스 보드 풍경 (보기 전용). 게임 규칙·점수에는 영향이 없다.
// 초원(MEADOW) 칸을 세 가지 풍경으로 나누고, 강 한두 줄기를 그린다.
//   1. PLAINS   평지: 밝은 풀밭, 가끔 작은 풀꽃
//   2. FOREST   숲: 작은 나무 숲
//   3. HIGHLAND 산지: 낮은 언덕, 3D에서는 칸이 조금 더 높다
// 강은 산지에서 시작해 가장 가까운 물(호수 또는 바다)까지 초원 칸을 따라 흐른다.
// 같은 지도는 언제나 같은 풍경이 나온다 (타일 좌표·지형으로 씨앗을 만든다).
// 2D 보드(AtlasBoard)와 3D 섬(AtlasIsland3D)이 같은 결과를 쓴다.
// ============================================================================

export type Biome = 'PLAINS' | 'FOREST' | 'HIGHLAND';

export interface BiomeTileInput {
  key: string;
  q: number;
  r: number;
  terrain: string;
  base?: boolean;
}

export interface BiomeInfo {
  biome: Biome;
  /** 0~1 값. 소품 위치·변형에 쓴다. */
  jitter: number;
  /** 강이 이 칸의 어느 변으로 드나드는지 (HEX_DIRS 번호). 강이 없으면 빈 배열. */
  river: number[];
  /** 강이 시작되는 샘 칸이면 true */
  spring: boolean;
  /** 강이 이 칸에서 물(호수·바다)로 빠져나가는 변 번호. 없으면 -1. */
  mouth: number;
}

/** 축 좌표 이웃 6방향. 번호는 2D·3D 공통이다. */
export const HEX_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function hash01(a: number, b: number, salt: number) {
  const s = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** 부드러운 값 잡음: 가까운 칸끼리 비슷한 값이 나와 풍경이 덩어리로 모인다. */
function smoothNoise(x: number, y: number, salt: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash01(x0, y0, salt);
  const b = hash01(x0 + 1, y0, salt);
  const c = hash01(x0, y0 + 1, salt);
  const d = hash01(x0 + 1, y0 + 1, salt);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const isLand = (t: BiomeTileInput) => t.terrain === 'MEADOW' && !t.base;

/**
 * 타일 목록으로 칸별 풍경을 계산한다.
 * 결과에는 초원 칸만 들어 있다 (본부·특수 지형은 없음).
 */
export function computeBiomes(tiles: BiomeTileInput[], lakeKeys: Iterable<string> = []): Map<string, BiomeInfo> {
  const out = new Map<string, BiomeInfo>();
  if (!tiles.length) return out;
  const seed = hashStr(
    tiles
      .map((t) => `${t.key}:${t.terrain}${t.base ? 'b' : ''}`)
      .sort()
      .join('|'),
  );
  const salt = Math.floor(seed * 1000);
  const ox = seed * 97.3;
  const oy = seed * 41.9;
  const byKey = new Map(tiles.map((t) => [t.key, t]));
  const lakes = new Set(lakeKeys);
  const land = tiles.filter(isLand);
  if (!land.length) return out;

  // 1. 높이(elev)·습도(wet) 잡음. 칸 중심을 평면 좌표로 바꿔 약 2.2칸 크기 덩어리로 묶는다.
  const field = new Map<string, { elev: number; wet: number }>();
  for (const t of land) {
    const x = (Math.sqrt(3) * (t.q + t.r / 2)) / 2.2 + ox;
    const y = (1.5 * t.r) / 2.2 + oy;
    const elev = smoothNoise(x, y, salt + 1) * 0.75 + smoothNoise(x * 2.1, y * 2.1, salt + 2) * 0.25;
    const wet = smoothNoise(x + 13.7, y - 5.1, salt + 3) * 0.8 + hash01(t.q, t.r, salt + 4) * 0.2;
    field.set(t.key, { elev, wet });
  }

  // 2. 순위로 나눈다: 높이 상위 22% = 산지, 나머지 중 습도 상위 35% = 숲, 나머지 = 평지.
  //    순위를 쓰므로 판마다 비율이 거의 같다.
  const byElev = land.slice().sort((a, b) => field.get(b.key)!.elev - field.get(a.key)!.elev);
  const highN = Math.max(1, Math.round(land.length * 0.22));
  const high = new Set(byElev.slice(0, highN).map((t) => t.key));
  const rest = byElev.slice(highN).sort((a, b) => field.get(b.key)!.wet - field.get(a.key)!.wet);
  const forest = new Set(rest.slice(0, Math.round(rest.length * 0.35)).map((t) => t.key));
  for (const t of land) {
    out.set(t.key, {
      biome: high.has(t.key) ? 'HIGHLAND' : forest.has(t.key) ? 'FOREST' : 'PLAINS',
      jitter: hash01(t.q, t.r, salt + 9),
      river: [],
      spring: false,
      mouth: -1,
    });
  }

  // 3. 강: 산지에서 출발해 물까지 가장 낮은 길(다익스트라). 초원 칸만 지난다.
  //    초원이 18칸 이상이면 두 줄기, 아니면 한 줄기. 두 강은 칸을 나누어 쓰지 않는다.
  const isWater = (q: number, r: number) => {
    const k = `${q},${r}`;
    return lakes.has(k) || !byKey.has(k);
  };
  const used = new Set<string>();
  const springs = byElev.filter((t) => high.has(t.key));
  const riverCount = land.length >= 18 ? 2 : 1;
  let made = 0;
  // 샘마다 물까지 가장 쉬운 길을 구하고, 긴 강부터 고른다 (짧은 강은 보드에서 잘 안 보인다).
  // 3칸 이상인 강을 먼저 고르고, 모자라면 2칸짜리도 받는다. 두 강은 서로 닿지 않게 한다.
  const touches = (k: string) => {
    const t = byKey.get(k)!;
    return used.has(k) || HEX_DIRS.some(([dq, dr]) => used.has(`${t.q + dq},${t.r + dr}`));
  };
  for (const minLen of [3, 2]) {
    while (made < riverCount) {
      let best: { tiles: string[]; mouthDir: number } | null = null;
      for (const src of springs) {
        if (touches(src.key)) continue;
        // 기존 강과 닿는 칸은 탐색 단계에서부터 막는다. 그래야 돌아가는 길이 있을 때 두 번째 강이 사라지지 않는다.
        const path = lowestPathToWater(src, byKey, field, touches, isWater);
        if (!path || path.tiles.length < minLen) continue;
        if (!best || path.tiles.length > best.tiles.length) best = path;
      }
      if (!best) break;
      const path = best;
      path.tiles.forEach((k) => used.add(k));
      for (let i = 0; i < path.tiles.length; i++) {
        const info = out.get(path.tiles[i])!;
        const t = byKey.get(path.tiles[i])!;
        const link = (k: string | undefined) => {
          if (!k) return;
          const o = byKey.get(k)!;
          const d = HEX_DIRS.findIndex(([dq, dr]) => t.q + dq === o.q && t.r + dr === o.r);
          if (d >= 0) info.river.push(d);
        };
        link(path.tiles[i - 1]);
        link(path.tiles[i + 1]);
        if (i === 0) info.spring = true;
        if (i === path.tiles.length - 1) {
          info.mouth = path.mouthDir;
          info.river.push(path.mouthDir);
        }
      }
      made++;
    }
  }
  return out;
}

function lowestPathToWater(
  src: BiomeTileInput,
  byKey: Map<string, BiomeTileInput>,
  field: Map<string, { elev: number; wet: number }>,
  blocked: (key: string) => boolean,
  isWater: (q: number, r: number) => boolean,
): { tiles: string[]; mouthDir: number } | null {
  const dist = new Map<string, number>([[src.key, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([src.key]);
  let best: { key: string; dir: number; cost: number } | null = null;
  while (open.size) {
    let cur = '';
    let cd = Infinity;
    for (const k of open) {
      const d = dist.get(k)!;
      if (d < cd) {
        cd = d;
        cur = k;
      }
    }
    open.delete(cur);
    if (best && cd >= best.cost) break;
    const t = byKey.get(cur)!;
    // 강 길이가 너무 짧지 않도록 출발 칸에서 바로 바다로 빠지지는 않는다
    if (cur !== src.key) {
      for (let d = 0; d < 6; d++) {
        const [dq, dr] = HEX_DIRS[d];
        if (isWater(t.q + dq, t.r + dr)) {
          const cost = cd + 1;
          if (!best || cost < best.cost) best = { key: cur, dir: d, cost };
        }
      }
    }
    for (const [dq, dr] of HEX_DIRS) {
      const k = `${t.q + dq},${t.r + dr}`;
      const n = byKey.get(k);
      if (!n || !isLand(n) || blocked(k)) continue;
      // 내리막을 좋아하고 오르막은 싫어한다
      const step = 1 + Math.max(0, field.get(k)!.elev - field.get(cur)!.elev) * 6;
      const nd = cd + step;
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        prev.set(k, cur);
        open.add(k);
      }
    }
  }
  if (!best) return null;
  const tiles: string[] = [];
  for (let k: string | undefined = best.key; k; k = prev.get(k)) tiles.unshift(k);
  return { tiles, mouthDir: best.dir };
}

export type RiverPieceKind = 'spring' | 'straight' | 'bend' | 'sharp';

/**
 * 미리 만든 강 조각(public/color-atlas/assets/v2/river-*.png) 중 무엇을 몇 번 돌려 놓을지.
 * 조각은 모두 왼쪽 변(방향 3)에서 시작한다. 직선은 방향 0, 완만한 굽이는 방향 1, 급한 굽이는 방향 2로 나간다.
 * rot은 60도 단위 회전 수다. 방향 번호가 1 늘면 화면에서 시계 반대 방향으로 60도 돈다.
 */
export function riverPiece(info: BiomeInfo): { kind: RiverPieceKind; rot: number } | null {
  const dirs = Array.from(new Set(info.river));
  if (dirs.length === 1) return { kind: 'spring', rot: (dirs[0] - 3 + 6) % 6 };
  if (dirs.length !== 2) return null;
  const pieces: Array<[RiverPieceKind, number]> = [['straight', 0], ['bend', 1], ['sharp', 2]];
  for (const [kind, other] of pieces) {
    for (let rot = 0; rot < 6; rot++) {
      const a = (3 + rot) % 6;
      const b = (other + rot) % 6;
      if ((a === dirs[0] && b === dirs[1]) || (a === dirs[1] && b === dirs[0])) return { kind, rot };
    }
  }
  return null;
}
