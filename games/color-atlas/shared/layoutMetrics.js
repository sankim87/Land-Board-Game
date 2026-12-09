// 보드 공정성 지표 (이슈 #8 R-2). 테스트와 탐색 스크립트가 같은 식을 쓴다.
const parse = (k) => k.split(',').map(Number);
export const keyDist = (a, b) => {
  const [aq, ar] = parse(a);
  const [bq, br] = parse(b);
  return Math.max(Math.abs(aq - bq), Math.abs(ar - br), Math.abs(aq + ar - bq - br));
};
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export function buildLandKeys(radius, trimCorners) {
  const out = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) {
      const isCorner = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === radius &&
        (q === 0 || r === 0 || q + r === 0);
      if (trimCorners && isCorner) continue;
      out.push(`${q},${r}`);
    }
  }
  return out;
}

const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
const nearest = (b, set) => (set.length ? Math.min(...set.map((k) => keyDist(b, k))) : 0);
const within = (b, set, d) => set.filter((k) => keyDist(b, k) <= d).length;

/**
 * 팀(본부)별 지표:
 *  minBaseDist  가장 가까운 다른 본부까지 거리
 *  voronoi      다른 본부보다 엄격히 가까운 타일 수
 *  startAdj     본부에 붙은 육지 칸 수
 *  nearLandmark / nearCrystal  가장 가까운 랜드마크·크리스탈까지 거리
 *  landmarks3   거리 3 이내 랜드마크 수
 */
export function evaluateLayout({ land, bases, landmarks, crystals }) {
  const landSet = new Set(land);
  const per = bases.map((b) => {
    const others = bases.filter((o) => o !== b);
    const voronoi = land.filter((k) => others.every((o) => keyDist(b, k) < keyDist(o, k))).length;
    const [q, r] = parse(b);
    const startAdj = DIRS.filter(([dq, dr]) => landSet.has(`${q + dq},${r + dr}`)).length;
    const ownLm = landmarks.filter((k) => others.every((o) => keyDist(b, k) < keyDist(o, k))).length;
    return {
      base: b,
      minBaseDist: nearest(b, others),
      voronoi,
      startAdj,
      nearLandmark: nearest(b, landmarks),
      nearCrystal: nearest(b, crystals),
      landmarks3: within(b, landmarks, 3),
      ownLandmarks: ownLm,
      capitalDist: keyDist(b, '0,0'),
    };
  });
  const s = {
    minBaseDist: spread(per.map((p) => p.minBaseDist)),
    voronoi: spread(per.map((p) => p.voronoi)),
    startAdj: spread(per.map((p) => p.startAdj)),
    nearLandmark: spread(per.map((p) => p.nearLandmark)),
    nearCrystal: spread(per.map((p) => p.nearCrystal)),
    landmarks3: spread(per.map((p) => p.landmarks3)),
    ownLandmarks: spread(per.map((p) => p.ownLandmarks)),
    capitalDist: spread(per.map((p) => p.capitalDist)),
  };
  const score = Object.values(s).reduce((a, v) => a + v * v, 0);
  return { per, spread: s, score, minOfMinBaseDist: Math.min(...per.map((p) => p.minBaseDist)) };
}
