// 작전 회의 규칙 후보 모의경기: npx tsx scripts/relay-meeting.ts 400
// 실제 릴레이 엔진에 봇 24명(8모둠)을 태우고, 회의 단계에서만 후보 규칙을 흉내 낸다.
// base  = 현재 main (역 공사 켬, 목적지는 운행 중 운전 학생이 고름)
// A     = 선언 → 공개 → 대응 (동시에 목적지 선언, 전광판 공개, 한 번 바꾸기 30E 또는 공사)
// B     = 깃발 드래프트 (꼴찌부터 차례로 목적지 공개 선언, 깃발 역은 선착 5점 보장)
// C     = 읽기 예측 (목적지 비밀 선언 + 앞선 모둠 하나의 목적지 예측, 맞히면 +1점)
import { JunctionEngine } from '../games/junction/engine/junctionEngine';
import { relayAction, syncRelay } from '../games/junction/engine/relay';
import { spawnBots } from '../games/junction/engine/bots';
import { bestPath } from '../games/junction/shared/relayMap';
import { workBlockReason, workCost } from '../games/junction/shared/relayWorks';

const N = Number(process.argv[2] || 300);
const SIZE = (process.env.SIZE ?? '10x10') as '8x8' | '10x10';
const NOISE = Number(process.env.NOISE ?? 0.25); // 학생이 '최선'이 아닌 역을 고르는 비율
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SKILL = [2, 2, 0, 0, -1, -1, -1, -1];
type Mode = 'base' | 'A' | 'B' | 'C' | 'C0';

function play(seed: number, mode: Mode) {
  Math.random = prng(seed);
  const e = new JunctionEngine('123456', 'teacher');
  spawnBots(e, 24);
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
    size: SIZE, balanced: true, roadworks: true, mixed: true,
  });
  const r = e.relay!;
  const dist = (t: any, g: string) => bestPath(e.map, t.at, [g]).length || 0.5;
  const tollAt = (t: any, g: string) =>
    r.works?.some((w) => w.station === g && w.team !== t.id && !w.paid.includes(t.id)) ? 1 : 0;
  let flags: Record<string, string> = {}; // station -> team (B)
  let predictions: { by: string; on: string; guess: string }[] = [];
  const stat = {
    deliveries: 0, late: 0, decisions: 0, meetings: 0, infoChange: 0, switches: 0,
    works: 0, tolls: 0, predOk: 0, predN: 0, locked: 0, sameTarget: 0, flagHeld: 0,
  };
  const leaders: string[] = [];
  let lastStage = r.stage, handled = -1;
  const prevDeliv = new Map<string, number>(), prevScore = new Map<string, number>();
  const declare = (t: any, extra: (g: string) => number = () => 0) => {
    const [a, b] = t.goals;
    const v = (g: string) => ((r.claimed[g] ? 3 : 5) - tollAt(t, g) + extra(g)) / dist(t, g);
    let pick = v(a) >= v(b) ? a : b;
    // 이미 가는 중이면 더 나은 쪽이 아닌 한 유지한다 (실수는 새로 고를 때만)
    if (t.destination) return v(t.destination) * 1.25 >= v(pick) ? t.destination : pick;
    if (Math.random() < NOISE) pick = pick === a ? b : a;
    return pick;
  };
  while (r.stage !== 'finish') {
    if (r.stage === 'drive') r.teams.forEach((t, i) => (t.energy = Math.max(0, t.energy + SKILL[i])));
    for (const t of r.teams) { prevDeliv.set(t.id, t.deliveries); prevScore.set(t.id, t.score); }
    const claimedBefore = { ...r.claimed };
    syncRelay(e, r.last + 1000);
    // 배송 집계와 B 깃발 보정
    if (r.stage === 'drive' || lastStage === 'drive')
      for (const t of r.teams) {
        if (t.deliveries > prevDeliv.get(t.id)!) {
          stat.deliveries++;
          const st = t.at;
          if (mode === 'B' && flags[st] === t.id) { t.score += 2; t.earned += 2; stat.flagHeld++; delete flags[st]; }
          else if (claimedBefore[st] !== undefined) stat.late++;
        }
      }
    if (lastStage === 'drive' && r.stage !== 'drive') {
      const top = Math.max(...r.teams.map((t) => t.score));
      leaders.push(r.teams.filter((t) => t.score === top).map((t) => t.id).join('|'));
      stat.tolls += (r.lastWorks ?? []).reduce((a, w) => a + w.paid.length, 0);
      // C: 예측 채점 (운행이 끝난 뒤 실제로 향한 목적지 = 배송했거나 지금 향하는 곳)
      for (const p of predictions) {
        const on = r.teams.find((x) => x.id === p.on)!;
        stat.predN++;
        if (p.guess === (p as any).actual) {
          stat.predOk++;
          if (mode === 'C' || mode === 'C0') { const by = r.teams.find((x) => x.id === p.by)!; by.score += 1; }
        }
        void on;
      }
      predictions = [];
      // B: 깃발 만료 (배송 못 한 깃발은 선착권을 풀어 준다)
      for (const st of Object.keys(flags)) if (r.claimed[st] === -1) delete r.claimed[st];
      flags = {};
    }
    // 회의 시작 첫 틱: 후보 규칙 적용 (마지막 라운드 뒤에는 회의 없음)
    if (r.stage === 'plan' && handled !== e.round) {
      handled = e.round;
      stat.meetings++;
      const teams = r.teams;
      stat.locked += teams.filter((t) => t.destination).length / teams.length;
      if (mode === 'base') {
        stat.decisions += 0.5 * teams.length; // 대표가 공사를 걸지 말지 (봇은 반반)
        // 같은 조건 비교: 목적지가 없는 모둠은 다음 운행 첫 운전에서 같은 실수율로 고른다
        for (const t of teams) if (!t.destination) t.destination = declare(t);
      }
      if (mode === 'A') {
        // 1) 동시 비밀 선언
        const decl = new Map(teams.map((t) => [t.id, declare(t)]));
        // 2) 공개 3) 대응: 같은 역을 노리는 더 가까운 모둠이 있으면 다른 역으로 (30E), 아니면 공사
        for (const t of teams) {
          stat.decisions += 2;
          const mine = decl.get(t.id)!;
          const rivalsCloser = teams.filter(
            (x) => x.id !== t.id && decl.get(x.id) === mine && dist(x, mine) <= dist(t, mine),
          ).length;
          const other = t.goals!.find((g) => g !== mine)!;
          const otherBusy = teams.some((x) => x.id !== t.id && decl.get(x.id) === other);
          if (rivalsCloser && !otherBusy && t.energy >= 30 && !r.claimed[mine]) {
            decl.set(t.id, other); t.energy -= 30; stat.switches++; stat.infoChange++;
          }
        }
        // 공사: 점수가 나보다 높은 모둠이 가장 많이 선언한 역
        for (const t of [...teams].sort((a, b) => a.score - b.score)) {
          const cost = workCost(teams, t.id);
          if (t.energy < cost || Math.random() < 0.5) continue;
          const counts: Record<string, number> = {};
          for (const x of teams) if (x.score > t.score) counts[decl.get(x.id)!] = (counts[decl.get(x.id)!] ?? 0) + 1;
          const target = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s]) => s)
            .find((s) => !workBlockReason(s, [...r.inner, ...r.outer], teams.map((x) => x.at), r.works ?? [], t.id));
          if (!target) continue;
          t.energy -= cost; (r.works ??= []).push({ station: target, team: t.id, cost, paid: [] });
          stat.infoChange++;
        }
        for (const t of teams) t.destination = decl.get(t.id);
        // 엔진의 봇 공사는 막는다 (이미 걸었거나 기회를 썼다)
        for (const t of teams) if (!r.works!.some((w) => w.team === t.id)) (t as any).__noWork = true;
      }
      if (mode === 'B') {
        // 꼴찌부터 차례로 공개 선언. 깃발 없는 미선착 역을 고르면 깃발을 꽂는다.
        const order = [...teams].sort((a, b) => a.score - b.score || Math.random() - 0.5);
        for (const t of order) {
          stat.decisions += 1;
          const blind = declare(t);
          const pick = declare(t, (g) => (flags[g] && flags[g] !== t.id ? -2 : 0));
          if (pick !== blind) stat.infoChange++;
          t.destination = pick;
          if (!flags[pick] && !r.claimed[pick]) { flags[pick] = t.id; r.claimed[pick] = -1; }
          else if (flags[pick]) stat.sameTarget++;
        }
      }
      if (mode === 'C' || mode === 'C0') {
        for (const t of teams) t.destination = declare(t);
        // 바로 위 순위 모둠의 목적지를 예측 (C: 거리·점수 읽기, C0: 동전 던지기)
        const sorted = [...teams].sort((a, b) => b.score - a.score);
        for (const t of teams) {
          stat.decisions += 2;
          const idx = sorted.indexOf(t);
          const on = sorted[idx === 0 ? 1 : idx - 1];
          const [a, b] = on.goals!;
          const v = (g: string) => ((r.claimed[g] ? 3 : 5) - tollAt(on, g)) / dist(on, g);
          const guess = mode === 'C' ? (v(a) >= v(b) ? a : b) : Math.random() < 0.5 ? a : b;
          predictions.push({ by: t.id, on: on.id, guess, actual: on.destination } as any);
        }
      }
    }
    // A: 엔진 봇 공사 차단 (회의 15초에 엔진이 botWork를 돌리기 전에 막기)
    if (mode === 'A' && r.stage === 'plan' && r.clock === 14) {
      for (const t of r.teams) if ((t as any).__noWork) t.energy -= 1000;
    }
    if (mode === 'A' && r.stage === 'plan' && r.clock === 15) {
      for (const t of r.teams) if ((t as any).__noWork) { t.energy += 1000; delete (t as any).__noWork; }
    }
    if (lastStage === 'plan' && r.stage !== 'plan') stat.works += r.works?.length ?? 0;
    lastStage = r.stage;
  }
  const scores = r.teams.map((t) => t.score);
  const top = Math.max(...scores);
  const winners = r.teams.map((t, i) => (t.score === top ? i : -1)).filter((i) => i >= 0);
  return {
    fast: winners.filter((i) => i < 2).length / winners.length,
    slow: winners.filter((i) => i >= 4).length / winners.length,
    comeback: leaders[1] && !winners.some((i) => leaders[1].split('|').includes(r.teams[i].id)) ? 1 : 0,
    deliveriesPerTeam: stat.deliveries / 8,
    lateShare: stat.late / Math.max(1, stat.deliveries),
    decisionsPerTeamMeeting: stat.decisions / Math.max(1, stat.meetings) / 8,
    infoDrivenPerMeeting: stat.infoChange / Math.max(1, stat.meetings),
    worksPerGame: stat.works,
    tollsPerGame: stat.tolls,
    predAccuracy: stat.predN ? stat.predOk / stat.predN : 0,
    flagsKeptPerGame: stat.flagHeld,
    lockedAtMeeting: stat.locked / Math.max(1, stat.meetings),
    tie: winners.length > 1 ? 1 : 0,
    top,
  };
}
const out: Record<string, Record<string, number>> = {};
for (const mode of ['base', 'A', 'B', 'C', 'C0'] as Mode[]) {
  const sum: Record<string, number> = {};
  for (let g = 0; g < N; g++) {
    const res = play(5000 + g, mode);
    for (const [k, v] of Object.entries(res)) sum[k] = (sum[k] ?? 0) + v;
  }
  out[mode] = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round((v / N) * 1000) / 1000]));
}
console.log(SIZE, 'N=' + N, 'noise=' + NOISE);
console.table(out);
