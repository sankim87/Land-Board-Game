// 공사만으로 작전 회의를 살리는 후보 모의경기: npx tsx scripts/relay-walls.ts 400
// base = 지금 main (역 공사, 목적지 비공개·잠금)
// V    = 보이는 회의: 회의 때 각 모둠 목적지를 전광판에 공개하고, 회의 중에는 목적지를 다시 고를 수 있다.
//        역 공사는 그대로. 새 규칙 없이 '비공개'와 '잠금' 두 제한만 푼다.
// W    = 공사 펜스: 역 공사 대신 선로 2칸 길이 펜스를 세운다 (목적지 비공개 그대로).
// WV   = 공사 펜스 + 보이는 회의
import { JunctionEngine } from '../games/junction/engine/junctionEngine';
import { relayAction, syncRelay } from '../games/junction/engine/relay';
import { spawnBots } from '../games/junction/engine/bots';
import { bestPath } from '../games/junction/shared/relayMap';
import { workBlockReason, workCost } from '../games/junction/shared/relayWorks';
import type { JunctionMapState } from '../games/junction/shared/types';

const N = Number(process.argv[2] || 300);
const SIZE = (process.env.SIZE ?? '10x10') as '8x8' | '10x10';
const NOISE = 0.25;
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SKILL = [2, 2, 0, 0, -1, -1, -1, -1];
type Mode = 'base' | 'V' | 'W' | 'WV';
const id = (r: number, c: number) => `s_${r}_${c}`;
const eid = (a: string, b: string, map: JunctionMapState) =>
  map.edges[`${a}__${b}`] ? `${a}__${b}` : map.edges[`${b}__${a}`] ? `${b}__${a}` : null;
// 펜스 후보: 이웃한 평행 선로 두 칸 (가로 펜스는 세로 선로 둘, 세로 펜스는 가로 선로 둘). 다리는 제외.
function fences(map: JunctionMapState) {
  const out: string[][] = [];
  for (let r = 0; r < map.rows; r++)
    for (let c = 0; c < map.cols; c++) {
      const h = [eid(id(r, c), id(r + 1, c), map), eid(id(r, c + 1), id(r + 1, c + 1), map)];
      const v = [eid(id(r, c), id(r, c + 1), map), eid(id(r + 1, c), id(r + 1, c + 1), map)];
      for (const f of [h, v])
        if (f.every((x) => x && !map.edges[x].isBridge)) out.push(f as string[]);
    }
  return out;
}
function without(map: JunctionMapState, blocked: string[]): JunctionMapState {
  const edges = { ...map.edges };
  for (const b of blocked) delete edges[b];
  return { ...map, edges };
}
function connected(map: JunctionMapState) {
  const ids = Object.keys(map.stations);
  const seen = new Set([ids[0]]);
  const q = [ids[0]];
  const adj: Record<string, string[]> = {};
  for (const e of Object.values(map.edges)) {
    (adj[e.from] ??= []).push(e.to);
    (adj[e.to] ??= []).push(e.from);
  }
  for (const x of q) for (const y of adj[x] ?? []) if (!seen.has(y)) { seen.add(y); q.push(y); }
  return seen.size === ids.length;
}

function play(seed: number, mode: Mode) {
  Math.random = prng(seed);
  const e = new JunctionEngine('123456', 'teacher');
  spawnBots(e, 24);
  const station = mode === 'base' || mode === 'V';
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
    size: SIZE, balanced: true, roadworks: station, mixed: true,
  });
  const r = e.relay!;
  const base = e.map;
  const allFences = fences(base);
  let wallEdges: string[] = [];
  const dist = (map: JunctionMapState, at: string, g: string) => bestPath(map, at, [g]).length || 0.5;
  const tollAt = (t: any, g: string) =>
    r.works?.some((w) => w.station === g && w.team !== t.id && !w.paid.includes(t.id)) ? 1 : 0;
  const choose = (t: any, map: JunctionMapState) => {
    const [a, b] = t.goals;
    const v = (g: string) => ((r.claimed[g] ? 3 : 5) - tollAt(t, g)) / dist(map, t.at, g);
    const best = v(a) >= v(b) ? a : b;
    if (t.destination) return v(t.destination) * 1.25 >= v(best) ? t.destination : best;
    return Math.random() < NOISE ? (best === a ? b : a) : best;
  };
  const stat = { meetings: 0, placed: 0, hits: 0, extraSteps: 0, switches: 0, tolls: 0, seen: 0 };
  const leaders: string[] = [];
  let lastStage = r.stage, handled = -1;
  while (r.stage !== 'finish') {
    if (r.stage === 'drive') r.teams.forEach((t, i) => (t.energy = Math.max(0, t.energy + SKILL[i])));
    syncRelay(e, r.last + 1000);
    if (lastStage === 'drive' && r.stage !== 'drive') {
      const top = Math.max(...r.teams.map((t) => t.score));
      leaders.push(r.teams.filter((t) => t.score === top).map((t) => t.id).join('|'));
      stat.tolls += (r.lastWorks ?? []).reduce((a, w) => a + w.paid.length, 0);
      e.map = base; // 펜스는 운행 하나만
      wallEdges = [];
    }
    if (r.stage === 'plan' && handled !== e.round) {
      handled = e.round;
      stat.meetings++;
      const teams = r.teams;
      const visible = mode === 'V' || mode === 'WV';
      // 1) 각 모둠 목적지 (지금 규칙: 없는 모둠만 다음 첫 운전 때 고름. 보이는 회의: 다시 고를 수 있음)
      for (const t of teams) if (!t.destination || visible) t.destination = choose(t, base);
      // 2) 점수 낮은 모둠부터 공사 (봇은 절반만 건다). 표적 = 나보다 점수 높은 모둠 중 상위 2팀
      const order = [...teams].sort((a, b) => a.score - b.score || Math.random() - 0.5);
      for (const t of order) {
        if (e.round >= e.totalRounds) break;
        const cost = station ? workCost(teams, t.id) : Number(process.env.FENCE_COST ?? workCost(teams, t.id));
        if (t.energy < cost || Math.random() < 0.5) continue;
        const rivals = teams.filter((x) => x.score > t.score).sort((a, b) => b.score - a.score).slice(0, 2);
        if (!rivals.length) continue;
        // 표적 역: 공개면 실제 목적지, 비공개면 두 후보
        const aims = rivals.flatMap((x) => (visible ? [x.destination!] : x.goals!).map((g) => ({ x, g })));
        if (station) {
          const target = aims
            .map(({ x, g }) => ({ g, d: dist(base, x.at, g) }))
            .sort((a, b) => a.d - b.d)
            .map((a) => a.g)
            .find((g) => !workBlockReason(g, [...r.inner, ...r.outer], teams.map((y) => y.at), r.works ?? [], t.id));
          if (!target) continue;
          t.energy -= cost;
          (r.works ??= []).push({ station: target, team: t.id, cost, paid: [] });
          stat.placed++;
        } else {
          // 표적 상대들의 거리를 가장 많이 늘리는 펜스 (연결이 끊기면 안 됨, 겹치기 금지)
          const now = without(base, wallEdges);
          let best: { f: string[]; gain: number } | null = null;
          for (const f of allFences) {
            if (f.some((x) => wallEdges.includes(x))) continue;
            const m = without(now, f);
            let gain = 0;
            for (const { x, g } of aims) gain += dist(m, x.at, g) - dist(now, x.at, g);
            if (gain > 0 && (!best || gain > best.gain)) {
              if (!connected(m)) continue;
              best = { f, gain };
            }
          }
          if (!best) continue;
          t.energy -= cost;
          wallEdges.push(...best.f);
          stat.placed++;
        }
      }
      // 3) 보이는 회의: 공사·펜스를 본 뒤 목적지를 다시 고를 수 있다
      const m = without(base, wallEdges);
      for (const t of teams) {
        const before = dist(base, t.at, t.destination!);
        const prev = t.destination;
        if (visible) {
          t.destination = undefined as any;
          const [a, b] = t.goals!;
          const v = (g: string) => ((r.claimed[g] ? 3 : 5) - tollAt(t, g)) / dist(m, t.at, g);
          t.destination = v(prev!) * 1.1 >= v(a === prev ? b : a) ? prev : a === prev ? b : a;
          if (t.destination !== prev) stat.switches++;
        }
        const after = dist(m, t.at, t.destination!);
        if (after > before) { stat.hits++; stat.extraSteps += after - before; }
      }
      e.map = m;
    }
    lastStage = r.stage;
  }
  e.map = base;
  const scores = r.teams.map((t) => t.score);
  const top = Math.max(...scores);
  const winners = r.teams.map((t, i) => (t.score === top ? i : -1)).filter((i) => i >= 0);
  return {
    fast: winners.filter((i) => i < 2).length / winners.length,
    slow: winners.filter((i) => i >= 4).length / winners.length,
    comeback: leaders[1] && !winners.some((i) => leaders[1].split('|').includes(r.teams[i].id)) ? 1 : 0,
    placedPerMeeting: stat.placed / Math.max(1, stat.meetings),
    tollsPerGame: stat.tolls,
    fenceHitsPerGame: stat.hits,
    extraStepsPerGame: stat.extraSteps,
    switchesPerMeeting: stat.switches / Math.max(1, stat.meetings),
    deliveriesPerTeam: r.teams.reduce((a, t) => a + t.deliveries, 0) / 8,
  };
}
const out: Record<string, Record<string, number>> = {};
for (const mode of (process.env.MODES ?? 'base,V,W,WV').split(',') as Mode[]) {
  const sum: Record<string, number> = {};
  for (let g = 0; g < N; g++) {
    const res = play(5000 + g, mode);
    for (const [k, v] of Object.entries(res)) sum[k] = (sum[k] ?? 0) + v;
  }
  out[mode] = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round((v / N) * 1000) / 1000]));
}
console.log(SIZE, 'N=' + N);
console.table(out);
