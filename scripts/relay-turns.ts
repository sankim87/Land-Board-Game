// 턴제 배송 모의경기. 실제 엔진에 가상 학생을 넣고 5턴을 끝까지 돌린다.
// 실행: npx tsx scripts/relay-turns.ts [경기 수] [지도] [학생 수]
// 학생마다 푸는 속도(5~14초)와 정답률(45~95%)이 다르다. 견제는 정책별로 비교한다.
// 계획하는 모둠은 화물 점수·거리·⚠를 함께 따지고, 나머지는 목적지와 최단길을 아무렇게나 고른다.
import { JunctionEngine } from '../games/junction/engine/junctionEngine';
import { relayAction, syncRelay } from '../games/junction/engine/relay';
import { bestPath } from '../games/junction/shared/relayMap';
import { barrierRails, cargoPoints, planRoute, wholeCoal } from '../games/junction/shared/relayTurns';

type Block = 'read' | 'random' | 'never';
const games = Number(process.argv[2] ?? 100);
const size = process.argv[3] ?? '10x10';
const students = Number(process.argv[4] ?? 28);
let seed = 1;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// 거리를 기억해 두면 모의경기가 몇 배 빨라진다. 지도가 바뀌는 경기마다 비운다.
const known = new Map<string, number>();
const gap = (map: JunctionEngine['map'], a: string, b: string) => {
  const key = a < b ? a + b : b + a;
  let d = known.get(key);
  if (d === undefined) known.set(key, (d = bestPath(map, a, [b]).length));
  return d;
};
const shuffled = <T>(a: T[]) => a.map((x) => ({ x, k: Math.random() })).sort((a, b) => a.k - b.k).map(({ x }) => x);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function play(policy: (team: number) => Block) {
  known.clear();
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < students; i++) e.joinParticipant('학생' + i);
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size, mode: 'turns', mixed: true, balanced: true });
  const r = e.relay!;
  const N = r.teams.length,
    half = Math.floor(N / 2);
  const planner = shuffled(r.teams.map((_, i) => i % 2 === 0));
  const kids: Record<string, { speed: number; right: number; serial: number; at: number }> = {};
  for (const t of r.teams)
    for (const p of t.miners)
      kids[p] = { speed: 5 + Math.random() * 9, right: 0.45 + Math.random() * 0.5, serial: 0, at: 0 };
  const act = (pid: string, action: string, more: object) =>
    relayAction(e, 'student', pid, 'student:' + action, { round: e.round, ...more });
  // 가장 짧은 길 가운데 아무 역이나 하나 거친다.
  const twist = (at: string, to: string) => {
    const short = gap(e.map, at, to);
    const on = Object.keys(e.map.stations).filter(
      (x) =>
        x !== at &&
        x !== to &&
        gap(e.map, at, x) + gap(e.map, x, to) === short,
    );
    return on.length ? [pick(on)] : [];
  };
  // 담당 이름과 상관없이 모둠원이 차례로 눌러 보고 담당인 사람의 명령만 통과한다.
  const team = (i: number, action: string, more: object) =>
    r.teams[i].miners.some((p) => act(p, action, more).ok);
  const stat = { placed: 0, landed: 0, mid: 0, meetings: 0, watch: 0, late: 0, firsts: 0, reach: 0, spare: 0, free: 0, accidents: 0 };
  let key = '',
    leader: number[] = [];
  while (r.stage !== 'finish') {
    const now = e.round + r.stage;
    if (now !== key) {
      key = now;
      if (r.stage === 'meet')
        r.teams.forEach((t, i) => {
          if (e.round > 1) {
            stat.meetings++;
            if (t.destination) stat.mid++;
          }
          const cargo = r.turn!.cargo;
          const marks = (r.turn!.forecasts ?? []).map((f) => f.edge);
          const options = t.goals!
            .filter((g) => g !== t.at)
            .flatMap((g) =>
              [
                ...Array.from({ length: 5 }, () => twist(t.at, g)),
                ...(t.marks ?? []).map((id) =>
                  [e.map.edges[id].from, e.map.edges[id].to].filter((x) => x !== t.at && x !== g),
                ),
              ].flatMap((vias) => {
                const route = planRoute(e.map, t.at, vias, g);
                if (!route || route.length > gap(e.map, t.at, g) + 2) return [];
                const rivals = r.teams.filter((o) => o !== t && o.destination === g).length;
                const first = !r.claimed[g];
                const points =
                  cargoPoints(cargo, g, first) * (first ? 1 - 0.14 * rivals : 1) +
                  (t.marks?.some((id) => route.includes(id)) ? 2 : 0);
                // ⚠는 절반만 진짜라서 한 곳에 평균 1칸을 잃는다.
                const cost = route.length + route.filter((id) => marks.includes(id)).length;
                const turns = Math.max(1, cost / (wholeCoal(t.energy) + (size === '10x10' ? 6.5 : 4.5)));
                return [{ g, vias, value: points / turns - 0.02 * cost + Math.random() * 0.3 }];
              }),
            );
          const best = planner[i]
            ? options.reduce((a, b) => (b.value > a.value ? b : a))
            : pick(options.filter((o) => !t.destination || o.g === t.destination));
          if (best.g !== t.destination) team(i, 'turnDestination', { station: best.g });
          const vias = best.vias;
          team(i, 'turnRoute', { vias });
        });
      if (r.stage === 'mine') for (const k of Object.values(kids)) k.serial = 0;
      if (r.stage === 'commit') {
        if (e.round === e.totalRounds) {
          const top = Math.max(...r.teams.map((t) => t.score));
          leader = r.teams.flatMap((t, i) => (t.score === top ? [i] : []));
        }
        const open = barrierRails(e.map, r.teams.map((t) => t.at));
        r.teams.forEach((t, i) => {
          const coal = wholeCoal(t.energy),
            need = r.turn!.teams[t.id].route.length;
          if (coal >= need) stat.reach++;
          // 1칸을 빼도 도착하면 길막기가 공짜나 다름없다. 이런 확정이 많으면 고민이 사라진다.
          if (coal > need) stat.free++;
          stat.spare += Math.max(0, coal - need);
          // 막느라 도착을 놓치면 막지 않는다.
          if (policy(i) === 'never' || coal < 1 || (coal >= need && coal - 1 < need)) return;
          let rail = pick(open);
          if (policy(i) === 'read') {
            const heat: Record<string, number> = {};
            for (const o of r.teams)
              if (o !== t)
                for (let k = 0; k < 6; k++) {
                  const guess = planRoute(e.map, o.at, twist(o.at, o.destination!), o.destination!)!;
                  for (const id of guess.slice(0, 6))
                    heat[id] = (heat[id] ?? 0) + 1;
                }
            const best = Object.entries(heat)
              .filter(([id]) => open.includes(id))
              .sort((a, b) => b[1] - a[1])[0];
            if (!best || best[1] < 3) return;
            rail = best[0];
          }
          if (team(i, 'turnBarrier', { edge: rail })) team(i, 'turnPay', {});
        });
      }
      if (r.stage === 'watch') {
        stat.watch += e.phaseDurationSec;
        stat.placed += r.turn!.barriers.reduce((a, b) => a + b.teams.length, 0);
      }
    }
    if (r.stage === 'mine')
      for (const [pid, k] of Object.entries(kids)) {
        const q = r.tickets[pid];
        if (!q) continue;
        if (q.serial !== k.serial) {
          k.serial = q.serial;
          k.at = q.issued + Math.max(3, k.speed * (0.6 + Math.random() * 0.8));
        } else if (q.feedback === undefined && r.clock >= k.at)
          act(pid, 'relayAnswer', {
            serial: q.serial,
            answer: Math.random() < k.right ? r.questions[q.index].acceptedAnswers[0] : '틀린 답',
          });
      }
    const before = r.stage;
    syncRelay(e, r.last + 1000);
    if (before === 'watch' && (r.stage as string) !== 'watch') {
      const log = r.turn!.log;
      const last = e.round > 1 && r.stage !== 'finish' ? r.turn!.lastBarriers : r.turn!.barriers;
      stat.landed += last.reduce((a, b) => a + (b.hits.length ? b.teams.length : 0), 0);
      stat.accidents += log.filter((x) => x.kind !== 'deliver' && x.hazard).length;
      for (const x of log) if (x.kind === 'deliver') x.first ? stat.firsts++ : stat.late++;
    }
  }
  const skill = r.teams.map((t) => t.miners.reduce((a, p) => a + kids[p].right / kids[p].speed, 0) / t.miners.length);
  const order = skill.map((_, i) => i).sort((a, b) => skill[b] - skill[a]);
  const top = Math.max(...r.teams.map((t) => t.score));
  const tied = r.teams.flatMap((t, i) => (t.score === top ? [i] : []));
  const coal = Math.max(...tied.map((i) => wholeCoal(r.teams[i].energy)));
  const win = tied.filter((i) => wholeCoal(r.teams[i].energy) === coal);
  const share = (ids: number[]) => win.filter((i) => ids.includes(i)).length / win.length;
  const scores = r.teams.map((t) => t.score);
  const mean = scores.reduce((a, b) => a + b) / N;
  return {
    '1등 점수': top,
    '꼴찌 점수': Math.min(...scores),
    '모둠당 배송': r.teams.reduce((a, t) => a + t.deliveries, 0) / N,
    '배송 0건 모둠': r.teams.filter((t) => !t.deliveries).length / N,
    '점수 동점': tied.length > 1 ? 1 : 0,
    '공동 우승': win.length > 1 ? 1 : 0,
    '계획한 모둠 우승': share(planner.flatMap((x, i) => (x ? [i] : []))),
    '느린 절반 우승': share(order.slice(N - half)),
    '점수 표준편차': Math.sqrt(scores.reduce((a, x) => a + (x - mean) ** 2, 0) / N),
    '읽고 막는 모둠 우승': share(r.teams.flatMap((_, i) => (policy(i) === 'read' ? [i] : []))),
    '턴당 사고 피해': stat.accidents / 5,
    '마지막 턴 역전': win.some((i) => leader.includes(i)) ? 0 : 1,
    '길 위에서 재회의': stat.mid / stat.meetings,
    '한 턴에 도착 가능': stat.reach / (5 * N),
    '고민 없는 확정': stat.free / (5 * N),
    '도착하고 남는 칸': stat.spare / (5 * N),
    '후착 비율': stat.late / (stat.late + stat.firsts || 1),
    '턴당 바리케이드': stat.placed / 5,
    '막은 비율': stat.placed ? stat.landed / stat.placed : 0,
    '관람 초': stat.watch / 5,
  };
}
const cases: Record<string, (i: number) => Block> = {
  '모두 읽고 막기': () => 'read',
  '읽고 막기 : 안 막기': (i) => (i % 2 ? 'read' : 'never'),
  '읽고 막기 : 아무 데나': (i) => (i % 2 ? 'read' : 'random'),
  '모두 안 막기': () => 'never',
};
const table: Record<string, Record<string, number>> = {};
for (const [name, policy] of Object.entries(cases)) {
  seed = 99;
  const sum: Record<string, number> = {};
  for (let g = 0; g < games; g++)
    for (const [k, v] of Object.entries(play(policy))) sum[k] = (sum[k] ?? 0) + v;
  for (const [k, v] of Object.entries(sum)) (table[k] ??= {})[name] = Number((v / games).toFixed(2));
}
console.log(size, '· 학생', students, '명 ·', games, '경기씩 · 계획하는 모둠과 읽고 막는 모둠의 공평한 몫은 5모둠에서 각각 60%, 40%');
console.table(table);
