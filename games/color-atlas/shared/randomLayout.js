// ============================================================================
// 매 판 새로 만드는 랜덤 보드 (공통 요청: 맵 배치·기믹·시작점이 계속 바뀌게).
// - 섬 모양: 반경 R 육각에서 호수 칸 몇 개를 뺀다 (육지는 항상 한 덩어리).
// - 본부(시작점): 바깥 고리의 공정한 본부 조합(baseSets.js) 중 하나를 무작위로 고르고 팀 짝도 섞는다.
// - 랜드마크·크리스탈·보물 상자: 무작위로 흩뿌린 뒤 팀 공정성 지표를 통과한 판만 쓴다.
// 공정성: layoutMetrics.evaluateLayout의 모든 지표가 팀 간 차이 1 이하 (고정 배치표와 같은 기준).
// 통과한 판을 못 찾으면 고정 배치표를 무작위로 돌리고 뒤집어서 쓴다 (12가지 대칭).
// ============================================================================
import { BOARD_LAYOUTS } from './boardLayouts.js';
import { BASE_SETS } from './baseSets.js';
import { buildLandKeys, evaluateLayout, keyDist } from './layoutMetrics.js';

const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const parse = (k) => k.split(',').map(Number);
const key = (q, r) => `${q},${r}`;

/** 팀 수별 랜덤 보드 사양. 개수는 고정 배치표와 같게 맞춰 점수 규모가 흔들리지 않게 한다. */
export const RANDOM_SPECS = Object.freeze({
  3: { radius: 3, landmarks: 3, crystals: 3, treasures: 3, lakes: [1, 3], minBaseDist: 4 },
  4: { radius: 3, landmarks: 4, crystals: 4, treasures: 4, lakes: [1, 3], minBaseDist: 3 },
  5: { radius: 4, landmarks: 6, crystals: 5, treasures: 5, lakes: [2, 5], minBaseDist: 4 },
});

/** 공정성 허용치: 모든 지표의 팀 간 차이 */
export const FAIRNESS_MAX_SPREAD = 1;

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function isConnected(land) {
  const set = new Set(land);
  if (!set.size) return false;
  const seen = new Set([land[0]]);
  const stack = [land[0]];
  while (stack.length) {
    const [q, r] = parse(stack.pop());
    for (const [dq, dr] of DIRS) {
      const n = key(q + dq, r + dr);
      if (set.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size === set.size;
}

/** 보물 상자까지 거리 지표 (evaluateLayout에 없는 항목) */
function treasureSpread(bases, treasures) {
  if (!treasures.length) return 0;
  const near = bases.map((b) => Math.min(...treasures.map((t) => keyDist(b, t))));
  return Math.max(...near) - Math.min(...near);
}

function fair(m) {
  return Object.values(m.spread).every((v) => v <= FAIRNESS_MAX_SPREAD);
}

/** 고정 배치표에 육각 대칭(회전 6 × 거울 2) 하나를 적용한다. */
function transformKey(k, rot, mirror) {
  let [q, r] = parse(k);
  if (mirror) [q, r] = [r, q];
  for (let i = 0; i < rot; i++) [q, r] = [-r, q + r];
  return key(q, r);
}

export function symmetricFallback(teamCount, rng = Math.random) {
  const L = BOARD_LAYOUTS[teamCount];
  if (!L) throw new Error(`지원하지 않는 팀 수: ${teamCount}`);
  const rot = Math.floor(rng() * 6);
  const mirror = rng() < 0.5;
  const t = (k) => transformKey(k, rot, mirror);
  const land = buildLandKeys(L.radius, L.trimCorners);
  // 본부 순서를 섞어 팀 색과 시작 위치 짝도 매번 바꾼다.
  const bases = shuffle(L.bases.map(t), rng);
  const landmarks = L.landmarks.map(t);
  const crystals = L.crystals.map(t);
  const used = new Set(['0,0', ...bases, ...landmarks, ...crystals]);
  // 보물 상자: 각 본부에서 거리 2인 빈 초원 하나씩 (본부별로 같은 거리라 공정하다)
  const treasures = [];
  for (const b of bases) {
    const cand = shuffle(land.filter((k) => !used.has(k) && keyDist(b, k) === 2 && bases.every((o) => o === b || keyDist(o, k) > 2)), rng);
    if (cand[0]) {
      treasures.push(cand[0]);
      used.add(cand[0]);
    }
  }
  return { radius: L.radius, land, lakes: [], bases, landmarks, crystals, treasures, source: 'symmetric', rot, mirror };
}

/**
 * 공정성 지표를 통과하는 랜덤 보드를 만든다.
 * @param {number} teamCount 3~5
 * @param {() => number} rng 0~1 난수
 * @param {{ attempts?: number }} [opts]
 */
export function generateRandomLayout(teamCount, rng = Math.random, opts = {}) {
  const spec = RANDOM_SPECS[teamCount];
  if (!spec) throw new Error(`지원하지 않는 팀 수: ${teamCount}`);
  const attempts = opts.attempts ?? 400;
  const full = buildLandKeys(spec.radius, false);

  for (let a = 0; a < attempts; a++) {
    // 1) 본부: 공정성을 통과한 본부 조합표(baseSets.js)에서 하나를 무작위로. 팀 색과 짝도 섞는다.
    const sets = BASE_SETS[teamCount] ?? [];
    if (!sets.length) break;
    const bases = shuffle(sets[Math.floor(rng() * sets.length)], rng);

    // 2) 호수: 중앙·본부 주변(거리 1)·바깥 고리를 피해 무작위로, 육지가 끊기지 않게
    const [lo, hi] = spec.lakes;
    const lakeCount = lo + Math.floor(rng() * (hi - lo + 1));
    const lakeCand = shuffle(
      full.filter((k) => keyDist(k, '0,0') >= 2 && keyDist(k, '0,0') < spec.radius && bases.every((b) => keyDist(b, k) >= 2)),
      rng,
    );
    const lakes = [];
    let land = full;
    for (const k of lakeCand) {
      if (lakes.length >= lakeCount) break;
      // 호수끼리 붙이지 않는다 (작은 연못이 여러 개 보이게)
      if (lakes.some((l) => keyDist(l, k) <= 1)) continue;
      const next = land.filter((x) => x !== k);
      if (!isConnected(next)) continue;
      lakes.push(k);
      land = next;
    }

    const base0 = evaluateLayout({ land, bases, landmarks: [], crystals: [] });
    if (base0.spread.minBaseDist > 1 || base0.spread.voronoi > 1 || base0.spread.startAdj > 1) continue;

    // 3) 랜드마크·크리스탈·보물: 빈 칸에서 무작위로, 공정성 통과할 때까지 여러 번
    const free = land.filter((k) => k !== '0,0' && bases.every((b) => keyDist(b, k) >= 2));
    const crystalPool = free.filter((k) => keyDist(k, '0,0') <= 2);
    for (let b = 0; b < 60; b++) {
      const crystals = shuffle(crystalPool, rng).slice(0, spec.crystals);
      if (crystals.length < spec.crystals) break;
      const rest = shuffle(free.filter((k) => !crystals.includes(k)), rng);
      const landmarks = rest.slice(0, spec.landmarks);
      const m = evaluateLayout({ land, bases, landmarks, crystals });
      if (!fair(m)) continue;
      // 보물 상자는 초원에만. 본부별 가장 가까운 보물까지 거리 차이도 1 이하
      const meadows = rest.slice(spec.landmarks);
      let treasures = null;
      for (let c = 0; c < 30; c++) {
        const pick = shuffle(meadows, rng).slice(0, spec.treasures);
        if (pick.length < spec.treasures) break;
        if (treasureSpread(bases, pick) <= FAIRNESS_MAX_SPREAD) {
          treasures = pick;
          break;
        }
      }
      if (!treasures) continue;
      return { radius: spec.radius, land, lakes, bases, landmarks, crystals, treasures, source: 'random', metrics: m };
    }
  }
  return symmetricFallback(teamCount, rng);
}

/** 테스트·도구용: 보드 하나의 공정성 지표 (보물 포함) */
export function layoutFairness(layout) {
  const m = evaluateLayout(layout);
  return { ...m, spread: { ...m.spread, nearTreasure: treasureSpread(layout.bases, layout.treasures ?? []) } };
}
