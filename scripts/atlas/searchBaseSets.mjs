// 컬러 아틀라스 랜덤 보드용 "공정한 본부 조합" 전체 목록을 만든다.
// 실행: node scripts/atlas/searchBaseSets.mjs > games/color-atlas/shared/baseSets.js
// 기준: 바깥 고리 칸만, 본부끼리 거리 RANDOM_SPECS.minBaseDist 이상,
//       가장 가까운 본부 거리·영향권(voronoi)·시작 이웃 칸 수의 팀 간 차이 1 이하.
import { evaluateLayout, buildLandKeys, keyDist } from '../../games/color-atlas/shared/layoutMetrics.js';
import { RANDOM_SPECS } from '../../games/color-atlas/shared/randomLayout.js';

function* combos(arr, k, s = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = s; i < arr.length; i++) { acc.push(arr[i]); yield* combos(arr, k, i + 1, acc); acc.pop(); }
}
const out = {};
for (const [n, spec] of Object.entries(RANDOM_SPECS)) {
  const land = buildLandKeys(spec.radius, false);
  const ring = land.filter((k) => keyDist(k, '0,0') === spec.radius);
  out[n] = [];
  for (const b of combos(ring, Number(n))) {
    if (b.some((x, i) => b.some((y, j) => j > i && keyDist(x, y) < spec.minBaseDist))) continue;
    const m = evaluateLayout({ land, bases: b, landmarks: [], crystals: [] });
    if (m.spread.voronoi <= 1 && m.spread.minBaseDist <= 1 && m.spread.startAdj <= 1) out[n].push(b);
  }
}
console.log('// 자동 생성: node scripts/atlas/searchBaseSets.mjs > games/color-atlas/shared/baseSets.js');
console.log('// 팀 수별 공정한 본부 조합 (회전·거울 대칭 포함). randomLayout.js가 이 중 하나를 무작위로 고른다.');
console.log('export const BASE_SETS = Object.freeze({');
for (const [n, sets] of Object.entries(out)) {
  console.log(`  ${n}: [`);
  for (const s of sets) console.log(`    [${s.map((k) => `'${k}'`).join(', ')}],`);
  console.log('  ],');
}
console.log('});');
