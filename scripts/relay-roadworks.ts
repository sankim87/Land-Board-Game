// 역 공사 모의경기: npx tsx scripts/relay-roadworks.ts 400
// 실제 엔진에 봇만 태워 같은 난수로 공사 구간 끔·켬을 비교한다.
// 퀴즈 실력 차이는 모둠마다 초당 에너지 보정으로 흉내 낸다 (빠른 2팀 +4 E/s, 느린 4팀 −2 E/s).
import { JunctionEngine } from '../games/junction/engine/junctionEngine';
import { relayAction, syncRelay } from '../games/junction/engine/relay';
import { spawnBots } from '../games/junction/engine/bots';

const N = Number(process.argv[2] || 400);
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SKILL = (process.env.SKILL ?? "2,2,0,0,-1,-1,-1,-1").split(",").map(Number);
function play(seed: number, roadworks: boolean, size: '8x8' | '10x10') {
  Math.random = prng(seed);
  const e = new JunctionEngine('123456', 'teacher');
  spawnBots(e, 24);
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size, balanced: true, roadworks, mixed: true });
  const r = e.relay!;
  // 좌석 운을 섞지 않게 실력은 모둠 번호에 고정한다.
  const leaders: string[] = [];
  let works = 0, tolls = 0, drivePaid = 0;
  let currentWorks: { paid: string[] }[] = [];
  const lost: Record<string, number> = {};
  let lastStage = r.stage;
  while (r.stage !== 'finish') {
    if (r.stage === 'drive') r.teams.forEach((t, i) => (t.energy = Math.max(0, t.energy + SKILL[i])));
    syncRelay(e, r.last + 1000);
    if (r.stage === 'drive') {
      drivePaid = 0;
      for (const w of r.works ?? []) {
        drivePaid += w.paid.length;
      }
      currentWorks = (r.works ?? []).map((w) => ({ paid: [...w.paid] }));
    } else if (lastStage === 'drive') {
      tolls += drivePaid;
      for (const w of currentWorks) for (const id of w.paid) lost[id] = (lost[id] ?? 0) + 1;
      drivePaid = 0;
      currentWorks = [];
    }
    if (lastStage === 'plan' && r.stage !== 'plan') works += r.works?.length ?? 0;
    if (lastStage === 'drive' && r.stage !== 'drive') {
      const top = Math.max(...r.teams.map((t) => t.score));
      leaders.push(r.teams.filter((t) => t.score === top).map((t) => t.id).join('|'));
    }
    lastStage = r.stage;
  }
  const scores = r.teams.map((t) => t.score);
  const top = Math.max(...scores);
  const winners = r.teams.map((t, i) => (t.score === top ? i : -1)).filter((i) => i >= 0);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const sd = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / scores.length);
  const fastScore = (scores[0] + scores[1]) / 2, slowScore = (scores[4] + scores[5] + scores[6] + scores[7]) / 4;
  return {
    fast: winners.filter((i) => i < 2).length / winners.length,
    slow: winners.filter((i) => i >= 4).length / winners.length,
    changes: leaders.slice(1).filter((l, i) => l !== leaders[i]).length,
    comeback: leaders[1] && !winners.some((i) => leaders[1].split('|').includes(r.teams[i].id)) ? 1 : 0,
    tie: winners.length > 1 ? 1 : 0,
    sd,
    gap: fastScore - slowScore,
    works,
    tolls,
    maxLost: Math.max(0, ...Object.values(lost)),
    top,
  };
}
const out: Record<string, Record<string, number>> = {};
for (const size of ['10x10', '8x8'] as const)
  for (const on of [false, true]) {
    const sum: Record<string, number> = {};
    for (let g = 0; g < N; g++) {
      const res = play(1000 + g, on, size);
      for (const [k, v] of Object.entries(res)) sum[k] = (sum[k] ?? 0) + v;
    }
    out[size + (on ? ' 공사 켬' : ' 공사 끔')] = Object.fromEntries(
      Object.entries(sum).map(([k, v]) => [k, Math.round((v / N) * 1000) / 1000]),
    );
  }
console.log(JSON.stringify(out, null, 1));
