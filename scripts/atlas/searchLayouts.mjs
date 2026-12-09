// 컬러 아틀라스 고정 보드 배치표 탐색기 (이슈 #8 R-2).
// 실행: node scripts/atlas/searchLayouts.mjs  → games/color-atlas/shared/boardLayouts.js에 붙여 넣을 표를 출력한다.
import { evaluateLayout, buildLandKeys } from '../../games/color-atlas/shared/layoutMetrics.js';

const SPECS = [
  { teamCount: 3, radius: 3, trimCorners: false, landmarks: 4, crystals: 3 },
  { teamCount: 4, radius: 3, trimCorners: false, landmarks: 5, crystals: 4 },
  { teamCount: 5, radius: 4, trimCorners: true, landmarks: 6, crystals: 5 },
];

function* combos(arr, k, start = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = start; i < arr.length; i++) { acc.push(arr[i]); yield* combos(arr, k, i + 1, acc); acc.pop(); }
}
const parse = (k) => k.split(',').map(Number);
const dist = (a, b) => { const [aq, ar] = parse(a), [bq, br] = parse(b); return Math.max(Math.abs(aq - bq), Math.abs(ar - br), Math.abs(aq + ar - bq - br)); };

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

for (const spec of SPECS) {
  const land = buildLandKeys(spec.radius, spec.trimCorners);
  const outer = land.filter((k) => dist(k, '0,0') === spec.radius);
  let best = null;
  for (const bases of combos(outer, spec.teamCount)) {
    const m = evaluateLayout({ land, bases, landmarks: [], crystals: [] });
    if (m.spread.minBaseDist > 1 || m.spread.voronoi > 1 || m.spread.startAdj > 0) continue;
    const s = m.spread.minBaseDist * 10 + m.spread.voronoi * 10 - m.minOfMinBaseDist;
    if (!best || s < best.s) best = { s, bases };
  }
  if (!best) { console.log('NO BASES for', spec); continue; }
  const free = land.filter((k) => k !== '0,0' && !best.bases.includes(k) && best.bases.every((b) => dist(b, k) >= 2));
  let bestFull = null;
  for (let iter = 0; iter < 60000; iter++) {
    const pool = free.slice().sort(() => rand() - 0.5);
    const landmarks = pool.slice(0, spec.landmarks);
    const crystals = pool.slice(spec.landmarks, spec.landmarks + spec.crystals).filter((k) => dist(k, '0,0') <= 2);
    if (crystals.length < spec.crystals) continue;
    const m = evaluateLayout({ land, bases: best.bases, landmarks, crystals });
    const score = m.score;
    if (!bestFull || score < bestFull.score) bestFull = { score, landmarks, crystals, m };
  }
  console.log(JSON.stringify({ ...spec, bases: best.bases, landmarks: bestFull.landmarks, crystals: bestFull.crystals, metrics: bestFull.m }, null, 0));
}
