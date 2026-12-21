// 턴제 분기점 모의경기: npx tsx scripts/relay-turns.ts 2000
// San 제안 (2026-12-21): 회의(경로 계획) → 채굴(모두 퀴즈) → 확정(이동·길막기에 에너지 배분) → 관람(동시 이동)
// 측정: 길막기가 실제로 열차를 세우는지, 목적지 거리별로 '중간에서 다시 계획'이 얼마나 생기는지, 실력 차 영향.
import { relayMap } from '../games/junction/shared/relayMap';
import { getAdjacentEdges, getOtherStation } from '../games/junction/shared/maps';

const N = Number(process.argv[2] || 1000);
const TURNS = Number(process.env.TURNS ?? 6);
let seed = 12345;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const { map, inner, outer, starts } = relayMap('10x10');
const stations = Object.keys(map.stations);
const DIST: Record<string, Record<string, number>> = {};
for (const s of stations) {
  const d: Record<string, number> = { [s]: 0 };
  const q = [s];
  for (const x of q) for (const e of getAdjacentEdges(map, x)) {
    const y = getOtherStation(e, x);
    if (d[y] === undefined) { d[y] = d[x] + 1; q.push(y); }
  }
  DIST[s] = d;
}
// 무작위 최단 경로 (같은 길이 경로 중 하나). blocked 선로는 피한다.
function route(from: string, to: string, blocked: Set<string> = new Set()) {
  const d: Record<string, number> = { [to]: 0 };
  const q = [to];
  for (const x of q) for (const e of getAdjacentEdges(map, x)) {
    if (blocked.has(e.id)) continue;
    const y = getOtherStation(e, x);
    if (d[y] === undefined) { d[y] = d[x] + 1; q.push(y); }
  }
  const path: string[] = [];
  let at = from;
  if (d[at] === undefined) return path;
  while (at !== to) {
    const opts = getAdjacentEdges(map, at).filter((e) => !blocked.has(e.id) && d[getOtherStation(e, at)] === d[at] - 1);
    const e = opts[Math.floor(rnd() * opts.length)];
    path.push(e.id);
    at = getOtherStation(e, at);
  }
  return path;
}
const delivery = [...inner, ...outer];
type DestMode = 'now' | 'far' | 'turn';
// 다음 두 후보: now = 지금처럼 중앙·외곽 번갈아 가까운 쪽 / far = 8~12칸 / turn = 8~12칸이면서 직전 방향과 90도 이상 꺾임
function candidates(at: string, prev: string | null, k: number, mode: DestMode) {
  if (mode === 'now') {
    const pool = (k % 2 ? outer : inner).filter((g) => g !== at);
    return pool.sort((a, b) => DIST[at][a] - DIST[at][b] || rnd() - 0.5).slice(0, 2);
  }
  const s = map.stations[at];
  let pool = delivery.filter((g) => g !== at && DIST[at][g] >= 8 && DIST[at][g] <= 12);
  if (mode === 'turn' && prev) {
    const p = map.stations[prev];
    const vin = [s.row - p.row, s.col - p.col];
    const turned = pool.filter((g) => {
      const q = map.stations[g];
      return vin[0] * (q.row - s.row) + vin[1] * (q.col - s.col) <= 0;
    });
    if (turned.length >= 2) pool = turned;
  }
  if (pool.length < 2) pool = delivery.filter((g) => g !== at).sort((a, b) => DIST[at][b] - DIST[at][a]).slice(0, 4);
  return pool.sort(() => rnd() - 0.5).slice(0, 2);
}
const SKILL = [7, 7, 6, 6, 5, 5, 5, 5]; // 채굴 한 번에 모으는 평균 칸 수 (40초 채굴 가정)
function play(mode: DestMode, blocks: boolean, blockCost: number) {
  const teams = SKILL.map((sk, i) => ({
    i, sk, at: starts[i], prev: null as string | null, dest: '', plan: [] as string[], cands: [] as string[],
    score: 0, deliveries: 0, energy: 0, lastDeliv: -1,
  }));
  for (const t of teams) t.cands = candidates(t.at, null, 0, mode);
  const claimed = new Set<string>();
  const st = { blocksPlaced: 0, blockHits: 0, stepsLost: 0, midReplan: 0, plans: 0, deliveries: 0 };
  for (let turn = 1; turn <= TURNS; turn++) {
    // 1) 회의: 목적지가 없으면 두 후보 중 가까운 쪽(점수 고려), 있으면 지금 위치에서 다시 경로
    for (const t of teams) {
      st.plans++;
      if (turn > 1 && t.deliveries === t.lastDeliv) st.midReplan++; // 지난 회의에 정한 목적지에 아직 못 감
      t.lastDeliv = t.deliveries;
      if (!t.dest) {
        const v = (g: string) => (claimed.has(g) ? 3 : 5) / DIST[t.at][g];
        t.dest = v(t.cands[0]) >= v(t.cands[1]) ? t.cands[0] : t.cands[1];
      }
      t.plan = route(t.at, t.dest);
    }
    // 2) 채굴
    const lead = Math.max(...teams.map((x) => x.score));
    // 퀴즈 운: ±2칸. 추격 지원: 선두와 5점 이상 차이면 +1칸 (지금 규칙의 출발 보조 최대 100 E와 같은 크기)
    for (const t of teams) t.energy += Math.max(2, t.sk + Math.floor(rnd() * 5) - 2) + (lead - t.score >= 5 ? 1 : 0);
    // 3) 확정: 점수가 나보다 높은 팀이 있으면 절반 확률로 길막기 1개. 상대 경로는 비공개라
    //    상대 위치와 공개된 목적지로 '예상 경로'를 그려 그 경로 2~3번째 칸을 막는다.
    const blocked = new Set<string>();
    if (blocks)
      for (const t of [...teams].sort((a, b) => a.score - b.score)) {
        const rivals = teams.filter((x) => x.score > t.score).sort((a, b) => b.score - a.score);
        if (!rivals.length || rnd() < 0.5 || t.energy < blockCost + 2) continue;
        const r = rivals[0];
        const guess = route(r.at, r.dest);
        const e = guess[Math.min(guess.length - 1, 1 + Math.floor(rnd() * 2))];
        if (!e || blocked.has(e) || map.edges[e].isBridge) continue;
        blocked.add(e);
        t.energy -= blockCost;
        st.blocksPlaced++;
      }
    // 4) 관람: 모든 열차가 한 칸씩 동시에. 막힌 선로를 만나면 이번 턴은 그 자리에서 멈춘다(남은 에너지는 이월).
    const hit = new Set<string>();
    const maxSteps = Math.max(...teams.map((t) => t.energy));
    for (let step = 0; step < maxSteps; step++) {
      const arrivals: typeof teams = [];
      for (const t of teams) {
        if (t.energy <= 0 || !t.plan.length) continue;
        const e = t.plan[0];
        if (blocked.has(e)) {
          if (!hit.has(t.i + e)) { hit.add(t.i + e); st.blockHits++; st.stepsLost += t.energy; }
          continue;
        }
        t.plan.shift();
        t.prev = t.at;
        t.at = getOtherStation(map.edges[e], t.at);
        t.energy--;
        if (t.at === t.dest) arrivals.push(t);
      }
      const fresh = new Set(arrivals.filter((t) => !claimed.has(t.at)).map((t) => t.at));
      for (const t of arrivals) {
        t.score += fresh.has(t.at) ? 5 : 3;
        t.deliveries++;
        st.deliveries++;
        // 배송 뒤 남은 에너지: 다음 두 후보 중 가까운 곳으로 가장 짧은 길 (자동)
        t.cands = candidates(t.at, t.prev, t.deliveries, mode);
        const v = (g: string) => (claimed.has(g) || fresh.has(g) ? 3 : 5) / DIST[t.at][g];
        t.dest = v(t.cands[0]) >= v(t.cands[1]) ? t.cands[0] : t.cands[1];
        t.plan = route(t.at, t.dest, blocked);
      }
      for (const g of fresh) claimed.add(g);
    }
  }
  const top = Math.max(...teams.map((t) => t.score));
  const w = teams.filter((t) => t.score === top);
  return {
    fast: w.filter((t) => t.i < 2).length / w.length,
    slow: w.filter((t) => t.i >= 4).length / w.length,
    deliveriesPerTeam: st.deliveries / 8,
    midRouteMeetings: st.midReplan / st.plans,
    blocksPerTurn: st.blocksPlaced / TURNS,
    blockHitRate: st.blocksPlaced ? st.blockHits / st.blocksPlaced : 0,
    stepsLostPerGame: st.stepsLost,
    tie: w.length > 1 ? 1 : 0,
  };
}
const out: Record<string, Record<string, number>> = {};
for (const mode of ['now', 'far', 'turn'] as DestMode[])
  for (const blocks of [false, true]) {
    const sum: Record<string, number> = {};
    for (let g = 0; g < N; g++) for (const [k, v] of Object.entries(play(mode, blocks, 2))) sum[k] = (sum[k] ?? 0) + v;
    out[`${mode}${blocks ? ' +길막기' : ''}`] = Object.fromEntries(
      Object.entries(sum).map(([k, v]) => [k, Math.round((v / N) * 1000) / 1000]),
    );
  }
console.log('10x10', 'N=' + N, 'turns=' + TURNS);
console.table(out);
