// 턴제 배송 모의경기. 실제 엔진에 가상 학생 24명(8모둠)을 넣고 5턴을 끝까지 돌린다.
// 실행: npx tsx scripts/relay-turns.ts [경기 수] [지도]
// 학생마다 푸는 속도(5~14초)와 정답률(45~95%)이 다르다. 견제는 정책별로 비교한다.
import { JunctionEngine } from '../games/junction/engine/junctionEngine';
import { relayAction, syncRelay } from '../games/junction/engine/relay';
import { bestPath } from '../games/junction/shared/relayMap';
import { barrierRails, planRoute, wholeCoal } from '../games/junction/shared/relayTurns';

type Block = 'read' | 'random' | 'never';
const games = Number(process.argv[2] ?? 100);
const size = process.argv[3] ?? '10x10';
const per = Number(process.argv[4] ?? 3);
let seed = 1;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// 지도는 경기마다 같다. 거리만 기억해 두면 모의경기가 몇 배 빨라진다.
const known = new Map<string, number>();
const gap = (map: JunctionEngine['map'], a: string, b: string) => {
  const key = a < b ? a + b : b + a;
  let d = known.get(key);
  if (d === undefined) known.set(key, (d = bestPath(map, a, [b]).length));
  return d;
};
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function play(policy: (team: number) => Block) {
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < 8 * per; i++) e.joinParticipant('학생' + i);
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size, mode: 'turns', mixed: true, balanced: true });
  const r = e.relay!;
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
  const stat = { placed: 0, landed: 0, mid: 0, meetings: 0, watch: 0, late: 0, firsts: 0, reach: 0, spare: 0, free: 0 };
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
          if (!t.destination) {
            const crowd = (g: string) =>
              (r.claimed[g] ? 3 : 5) - r.teams.filter((o) => o !== t && o.destination === g).length * 0.7;
            const [a, b] = t.goals!;
            team(i, 'turnDestination', { station: crowd(a) + Math.random() * 0.5 > crowd(b) ? a : b });
          }
          // 별길을 지날 수 있으면 그쪽으로, 아니면 최단길 가운데 하나로 돌려 읽히지 않게 한다.
          const short = bestPath(e.map, t.at, [t.destination!]).length;
          const star = (t.marks ?? []).flatMap((id) => [[e.map.edges[id].from, e.map.edges[id].to]]);
          const near = star.find((v) => {
            const vias = v.filter((x) => x !== t.at && x !== t.destination);
            return (planRoute(e.map, t.at, vias, t.destination!)?.length ?? 99) <= short;
          });
          const vias =
            near?.filter((x) => x !== t.at && x !== t.destination) ??
twist(t.at, t.destination!);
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
      for (const x of log) if (x.kind === 'deliver') x.first ? stat.firsts++ : stat.late++;
    }
  }
  const skill = r.teams.map((t) => t.miners.reduce((a, p) => a + kids[p].right / kids[p].speed, 0) / per);
  const order = skill.map((_, i) => i).sort((a, b) => skill[b] - skill[a]);
  const top = Math.max(...r.teams.map((t) => t.score));
  const tied = r.teams.flatMap((t, i) => (t.score === top ? [i] : []));
  const coal = Math.max(...tied.map((i) => wholeCoal(r.teams[i].energy)));
  const win = tied.filter((i) => wholeCoal(r.teams[i].energy) === coal);
  const share = (ids: number[]) => win.filter((i) => ids.includes(i)).length / win.length;
  const scores = r.teams.map((t) => t.score);
  return {
    '1등 점수': top,
    '꼴찌 점수': Math.min(...scores),
    '모둠당 배송': r.teams.reduce((a, t) => a + t.deliveries, 0) / 8,
    '배송 0건 모둠': r.teams.filter((t) => !t.deliveries).length / 8,
    '점수 동점': tied.length > 1 ? 1 : 0,
    '공동 우승': win.length > 1 ? 1 : 0,
    '빠른 2모둠 우승': share(order.slice(0, 2)),
    '느린 4모둠 우승': share(order.slice(4)),
    '앞 4모둠 우승': share([0, 1, 2, 3]),
    '마지막 턴 역전': win.some((i) => leader.includes(i)) ? 0 : 1,
    '길 위에서 재회의': stat.mid / stat.meetings,
    '한 턴에 도착 가능': stat.reach / 40,
    '고민 없는 확정': stat.free / 40,
    '도착하고 남는 칸': stat.spare / 40,
    '후착 비율': stat.late / (stat.late + stat.firsts || 1),
    '턴당 바리케이드': stat.placed / 5,
    '막은 비율': stat.placed ? stat.landed / stat.placed : 0,
    '관람 초': stat.watch / 5,
  };
}
const cases: Record<string, (i: number) => Block> = {
  '모두 읽고 막기': () => 'read',
  '읽고 막기 : 안 막기': (i) => (i < 4 ? 'read' : 'never'),
  '읽고 막기 : 아무 데나': (i) => (i < 4 ? 'read' : 'random'),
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
console.log(size, '· 8모둠 ×', per, '명 ·', games, '경기씩');
console.table(table);
