// Run with npx tsx scripts/relay-signals.ts 1000
import {
  relayMap,
  targets,
  bestPath,
  signalOptions,
  hasBypasses,
} from '../games/junction/shared/relayMap';
import { raceStats } from './relay-race';
import { getOtherStation } from '../games/junction/shared/maps';
let seed = 873021;
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const N = Number(process.argv[2] || 1000);
const policies = [
  'none',
  'random15',
  'one15',
  'wait15',
  'avoid15',
  'signal',
  'steer',
  'idle',
  'single',
] as const;
type Policy = (typeof policies)[number];
for (const size of ['6x6', '8x8', '10x10'] as const) {
  const race = raceStats();
  const board = relayMap(size),
    map = board.map;
  const safe = Object.keys(map.edges).filter((id) => hasBypasses(map, [id]));
  const stats = policies.map((policy) => ({
    policy,
    contact: 0,
    points: 0,
    loss: 0,
    drops: 0,
    maxLoss: 0,
    maxRank: 0,
    bySeat: Array(8).fill(0),
    lostBySeat: Array(8).fill(0),
    cross: 0,
  }));
  let soloHigher = 0,
    soloSlower = 0,
    soloLoss = 0,
    soloRankUp = 0,
    soloRankDown = 0,
    idleFaster = 0,
    idleHigher = 0,
    idleSlower = 0,
    meetings = 0,
    earlier = 0,
    later = 0,
    bigger = 0,
    sites = 0,
    available = 0;
  for (let game = 0; game < N; game++) {
    const initial = board.starts.map((at) => ({
      at,
      deliveries: [] as { at: string; now: number }[],
      visited: [] as string[],
      score: 0,
      energy: 0,
      contact: false,
      first: Infinity,
      redUntil: 0,
      moves: 0,
    }));
    // Independent sample of speed and correctness per student, reused across interventions.
    const profiles = initial.map((_, i) =>
      Array.from({ length: (i + game) % 8 < 2 ? 3 : 4 }, () => ({
        speed: 4 + rand() * 8,
        p: 0.45 + rand() * 0.5,
      })),
    );
    const gains = Array.from({ length: 4 }, (_, round) =>
      profiles.map((students) => {
        const half = Math.floor(students.length / 2),
          miners = round % 2 ? students.slice(half) : students.slice(0, half);
        const ticks = Array(61).fill(0);
        for (const m of miners) {
          let t = 0;
          while (t < 60) {
            const d = Math.round(m.speed * (0.6 + 0.8 * rand())),
              ok = rand() < m.p;
            for (let k = t + 1; k <= Math.min(t + 16, t + Math.max(d + 1, ok ? 5 : 8), 60); k++)
              ticks[k] += 11 / miners.length;
            if (ok && t + d < 60) ticks[t + d] += 50 / miners.length;
            t += Math.max(d + 1, ok ? 5 : 8);
          }
        }
        return ticks;
      }),
    );
    function run(
      teams: typeof initial,
      round: number,
      claims: Record<string, number>,
      policy: Policy,
      red: string[],
    ) {
      const ready = teams.map(() => 2);
      const goal = teams.map((t) => targets(t, board));
      const path = teams.map((t, i) => bestPath(map, t.at, goal[i]));
      for (let s = 1; s <= 60; s++)
        teams.forEach((t, i) => {
          t.energy += gains[round][i][s];
          if (t.energy < 100 || s < ready[i]) return;
          if (round === 2 && policy === 'idle' && s < 15) return;
          const blocked = round === 2 && red.includes(path[i][0]);
          if (blocked && policy.endsWith('15') && s < 15) {
            t.contact = true;
            if (policy !== 'avoid15') return;
            path[i] = bestPath(map, t.at, goal[i], red);
          } else if (blocked && !policy.endsWith('15') && !t.redUntil) {
            t.contact = true;
            const alt = bestPath(map, t.at, goal[i], red);
            if (policy === 'steer' && alt.length === path[i].length) path[i] = alt;
            else {
              ready[i] = s + 3; /* previous 3-second stop */
              t.redUntil = ready[i];
              return;
            }
          }
          if (round === 2 && red.includes(path[i][0])) t.moves++;
          t.energy -= 100;
          ready[i] = s + 2;
          t.at = getOtherStation(map.edges[path[i].shift()!], t.at);
          if (!path[i].length) {
            const now = round * 60 + s;
            if (round >= 2) t.deliveries.push({ at: t.at, now });
            claims[t.at] ??= now;
            t.score += now === claims[t.at] ? 5 : 3;
            if (round === 2) t.first = Math.min(t.first, s);
            t.visited.push(t.at);
            if (t.visited.length === 8) t.visited = [];
            goal[i] = targets(t, board);
            path[i] = bestPath(map, t.at, goal[i]);
          }
        });
    }
    const claims = {};
    run(initial, 0, claims, 'none', []);
    run(initial, 1, claims, 'none', []);
    const plans = initial.map((t) => bestPath(map, t.at, targets(t, board)));
    const options = signalOptions(map, plans, rand);
    const red = options[Math.floor(rand() * 2)];
    sites += red.length;
    if (red.length) available++;
    const random = [safe[Math.floor(rand() * safe.length)]];
    if (process.argv.includes('--race')) {
      race.compare(board, initial, gains, red);
      continue;
    }
    const runs = policies.map((policy) => {
      const teams = structuredClone(initial),
        flags = {};
      run(
        teams,
        2,
        flags,
        policy,
        policy === 'none'
          ? []
          : policy === 'random15'
            ? random
            : policy === 'one15' || policy === 'single'
              ? red.slice(0, 1)
              : red,
      );
      run(teams, 3, flags, 'none', []);
      return teams;
    });
    const rank = (ts: typeof initial, i: number) => 1 + ts.filter((t) => t.score > ts[i].score).length;
    runs.forEach((ts, k) =>
      ts.forEach((t, i) => {
        const a = stats[k],
          lost = runs[0][i].score - t.score,
          drop = rank(ts, i) - rank(runs[0], i);
        a.points += t.score;
        a.contact += +t.contact;
        a.bySeat[i] += +t.contact;
        a.lostBySeat[i] += +(lost > 0);
        a.loss += +(lost > 0);
        a.drops += +(drop > 0);
        a.maxLoss = Math.max(a.maxLoss, lost);
        a.maxRank = Math.max(a.maxRank, drop);
        a.cross += +(t.moves > 0);
        if (k === 7) {
          // Trains share tracks freely. Re-score with ONLY this train waiting, leaving the other seven on schedule.
          const mixed = runs[5].map((x, j) => (j === i ? t : x));
          const first: Record<string, number> = {};
          for (const x of mixed)
            for (const d of x.deliveries) first[d.at] = Math.min(first[d.at] ?? Infinity, d.now);
          const scores = mixed.map((x, j) =>
            x.deliveries.reduce((v, d) => v + (d.now === first[d.at] ? 5 : 3), initial[j].score),
          );
          const position = 1 + scores.filter((v) => v > scores[i]).length;
          soloHigher += +(scores[i] > runs[5][i].score);
          soloLoss += +(scores[i] < runs[5][i].score);
          soloRankUp += +(position < rank(runs[5], i));
          soloRankDown += +(position > rank(runs[5], i));
          soloSlower += +(t.first > runs[5][i].first);
          idleFaster += +(t.first < runs[5][i].first);
          idleSlower += +(t.first > runs[5][i].first);
          idleHigher += +(t.score > runs[5][i].score);
        }
        if (k === 3 && t.contact) {
          meetings++;
          earlier += +(t.first < runs[4][i].first);
          later += +(t.first > runs[4][i].first);
          bigger += +(t.score > runs[4][i].score);
        }
      }),
    );
  }
  if (process.argv.includes('--race')) {
    console.log(size);
    race.report();
    continue;
  }
  const pct = (v: number, n = N * 8) => +((100 * v) / n).toFixed(2);
  const range = (vs: number[]) => [pct(Math.min(...vs), N), pct(Math.max(...vs), N)].join('-');
  console.log({
    size,
    N,
    soloHigher: pct(soloHigher),
    soloLoss: pct(soloLoss),
    soloRankUp: pct(soloRankUp),
    soloRankDown: pct(soloRankDown),
    soloSlower: pct(soloSlower),
    idleFaster: pct(idleFaster),
    idleSlower: pct(idleSlower),
    idleHigher: pct(idleHigher),
    sites: sites / N,
    available,
    meetings,
    waitEarlier: pct(earlier, meetings),
    waitLater: pct(later, meetings),
    waitHigher: pct(bigger, meetings),
  });
  console.table(
    stats.map((a) => ({
      policy: a.policy,
      contact: pct(a.contact),
      cross: pct(a.cross),
      meanScore: +(a.points / (8 * N)).toFixed(3),
      loss: pct(a.loss),
      rankDown: pct(a.drops),
      maxLoss: a.maxLoss,
      maxRank: a.maxRank,
      contactRange: range(a.bySeat),
      lossRange: range(a.lostBySeat),
    })),
  );
}
