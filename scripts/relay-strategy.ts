// Run npx tsx scripts/relay-strategy.ts 2000 > docs/relay/strategy.json
import { dispatchPair, starRails, STAR_POINTS } from '../games/junction/shared/relayRoutes';
import { relayMap, bestPath } from '../games/junction/shared/relayMap';
import { getOtherStation } from '../games/junction/shared/maps';
import { departureEnergy, relayRates } from '../games/junction/shared/relay';
const N = Number(process.argv[2] || 2000),
  rates = relayRates.balanced;
function noise(x: number) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function stream(seed: number) {
  return () => noise(++seed);
}
// Run with --seats to compare fixed orders on all sizes and count entirely disjoint winner sets.
const boardOnly = process.argv.includes('--board');
const seatsOnly = process.argv.includes('--seats');
const output = [];
for (const size of ['10x10', '8x8', '6x6'] as const) {
  const board = relayMap(size),
    { map, starts } = board;
  const dist: Record<string, Record<string, number>> = {},
    step: Record<string, Record<string, string>> = {};
  for (const a of Object.keys(map.stations)) {
    dist[a] = {};
    step[a] = {};
    for (const b of Object.keys(map.stations)) {
      const path = bestPath(map, a, [b]);
      dist[a][b] = path.length;
      if (a !== b) step[a][b] = getOtherStation(map.edges[path[0]], a);
    }
  }

  const edge: Record<string, string> = {};
  for (const e of Object.values(map.edges)) edge[e.from + ':' + e.to] = edge[e.to + ':' + e.from] = e.id;
  const pairs = new Map<string, string[]>();
  const offer = (at: string, n: number, far: boolean | undefined) => {
    const k = at + '|' + (n === 0 ? 'start' : n % 4) + far;
    if (!pairs.has(k)) pairs.set(k, dispatchPair(map, board, at, n, far));
    return pairs.get(k)!;
  };
  // Pick the first marked rail that lies on a shortest path; no access to rival energy or selected station.
  function via(from: string, to: string, marks: string[]) {
    const distance = dist[from][to] - 1;
    for (const id of marks) {
      const e = map.edges[id];
      if (dist[from][e.from] + dist[e.to][to] === distance) return [e.from, e.to];
      if (dist[from][e.to] + dist[e.from][to] === distance) return [e.to, e.from];
    }
    return [];
  }
  for (const level of ['mixed', 'wide', 'equal']) {
    if ((seatsOnly || boardOnly || size !== '10x10') && level !== 'mixed') continue;
    const stats = [];
    for (const order of boardOnly ? ['board'] : ['random', 'near', 'far']) {
      if (!seatsOnly && order === 'far' && (size !== '10x10' || level !== 'mixed')) continue;
      for (const bonus of order === 'near' && size === '10x10' && level === 'mixed'
        ? [0, 1, STAR_POINTS, 3]
        : [0, STAR_POINTS])
        for (const policy of ['plain', 'slow', 'all', 'midSlow', 'midAll']) {
          if (
            seatsOnly &&
            (policy.startsWith('mid') ||
              ![0, 2].includes(bonus) ||
              (order === 'random' && (bonus || size !== '10x10')))
          )
            continue;
          stats.push({
            noSharedWinner: 0,
            order,
            bonus,
            policy,
            seatDraw: 0,
            seatChanged: 0,
            gap: 0,
            fast: 0,
            slow: 0,
            soloBehind: 0,
            slowBehind: 0,
            soloSlow: 0,
            low: 0,
            top: 0,
            behind: 0,
            flip: 0,
            first: 0,
            close: 0,
            delivery: 0,
            earned: 0,
            draw: 0,
            winChange: 0,
            ties: 0,
            slowPoints: 0,
            slowLegs: 0,
            seats: Array(8).fill(0),
          });
        }
    }
    for (let game = 0; game < N; game++) {
      const base = Math.imul(game + 709, 100003);
      const rand = stream(base),
        seat = [0, 1, 2, 3, 4, 5, 6, 7];
      for (let j = 7; j > 0; j--) {
        const k = Math.floor(rand() * (j + 1));
        [seat[j], seat[k]] = [seat[k], seat[j]];
      }
      const gain = seat.map((_, i) => {
        const [speed, p] =
          level === 'equal'
            ? [7, 0.7]
            : (level === 'wide'
                ? [
                    [4, 0.95],
                    [6, 0.8],
                    [9, 0.55],
                    [12, 0.35],
                  ]
                : [
                    [5, 0.85],
                    [6, 0.75],
                    [8, 0.65],
                    [9, 0.55],
                  ])[i >> 1];
        const count = (game + i) % 8 < 2 ? 3 : 4,
          arr = new Float64Array(241);
        for (let r = 0; r < 4; r++) {
          const miners = r % 2 ? Math.ceil(count / 2) : Math.floor(count / 2);
          for (let k = 0; k < miners; k++) {
            let issued = 0;
            while (issued < 60) {
              const dt = Math.round(speed * (0.6 + 0.8 * rand())),
                ok = rand() < p;
              const next = issued + Math.max(dt + 1, ok ? 5 : 8);
              for (let s = issued + 1; s <= Math.min(60, issued + 16, next); s++)
                arr[r * 60 + s] += rates.rate / miners;
              if (ok && issued + dt < 60) arr[r * 60 + issued + dt] += rates.bonus / miners;
              issued = next;
            }
          }
        }
        return arr;
      });

      const other = seat.slice();
      const reroll = stream(base + 12000);
      for (let j = 7; j > 0; j--) {
        const k = Math.floor(reroll() * (j + 1));
        [other[j], other[k]] = [other[k], other[j]];
      }
      for (const a of stats) {
        const { order, bonus, policy } = a;
        function play(re: number) {
          const far =
            order === 'board'
              ? undefined
              : order === 'random'
                ? noise(base + 6000 + (re === 1 ? 3000 : 0)) < 0.5
                : order === 'far';
          const teams = (re === 2 ? other : seat).map((pos, i) => ({
            i,
            at: starts[pos],
            n: 0,
            energy: 0,
            ready: 2,
            score: 0,
            target: '',
            goals: offer(starts[pos], 0, far),
            lastRail: undefined as string | undefined,
            marks: [] as string[],
            via: [] as string[],
            star: false,
          }));
          let flags: Record<string, number> = {},
            seen = new Set<string>();
          function smart(t: (typeof teams)[number], s: number) {
            return (
              policy === 'all' ||
              (policy === 'slow' && t.i >= 4) ||
              (s >= 120 && (policy === 'midAll' || (policy === 'midSlow' && t.i >= 4)))
            );
          }
          function choose(t: (typeof teams)[number], s: number) {
            const d = dist[t.at],
              tie = noise(base + 3000 + t.i * 130 + t.n);
            const read = smart(t, s);
            const value = (g: string) => {
              const threatened =
                read && teams.some((o) => o !== t && o.goals.includes(g) && dist[o.at][g] < d[g]);
              const extra = read && (t.star || via(t.at, g, t.marks).length) ? bonus : 0;
              return ((flags[g] || threatened ? 3 : 5) + extra) / d[g];
            };
            const [x, y] = t.goals,
              v = value(x) - value(y);
            t.target = v > 0 || (v === 0 && tie < 0.5) ? x : y;
            t.via = read && !t.star ? via(t.at, t.target, t.marks) : [];
          }
          teams.forEach((t) => choose(t, 0));
          let mid: number[] = [];
          for (let s = 1; s <= 240; s++) {
            const delivered = [];
            for (const t of teams) {
              t.energy += gain[t.i][s];
              if (t.energy < 100 || t.ready > s) continue;
              t.energy -= 100;
              t.ready = s + 2;
              const old = t.at;
              if (t.via[0] === old) t.via.shift();
              t.at = step[old][t.via[0] ?? t.target];
              const id = edge[old + ':' + t.at];
              if (t.marks.includes(id)) t.star = true;
              t.lastRail = id;
              if (t.at !== t.target) continue;
              if (flags[t.at] === undefined) {
                flags[t.at] = s;
                if (!re) a.first++;
              } else if (!seen.has(t.at)) {
                if (!re && s - flags[t.at] <= 10) a.close++;
                seen.add(t.at);
              }
              t.score += (flags[t.at] === s ? 5 : 3) + (t.star ? bonus : 0);
              if (!re) {
                a.delivery++;
                a.earned += Number(t.star);
                if (t.i >= 4) a.slowLegs++;
              }
              t.star = false;
              t.n++;
              t.goals = offer(t.at, t.n, far);
              delivered.push(t);
            }
            if (s % 60 === 0 && s !== 240) {
              const high = Math.max(...teams.map((t) => t.score));
              if (s === 120) {
                mid = teams.map((t) => t.score);
                flags = {};
                seen.clear();
              }
              for (const t of teams) {
                t.energy += departureEnergy(high - t.score, rates.assist);
                t.ready = s + 2;
                if (bonus) t.marks = starRails(teams, t.score);
              }
              for (const t of teams) {
                t.lastRail = undefined;
                if (!delivered.includes(t) && smart(t, s) && !t.star)
                  t.via = via(t.at, t.target, t.marks);
              }
            }
            if (s < 240) delivered.forEach((t) => choose(t, s));
          }
          const scores = teams.map((t) => t.score),
            high = Math.max(...scores),
            win = teams.filter((t) => t.score === high);
          if (!re) {
            const lead = Math.max(...mid);
            a.fast += win.filter((t) => t.i < 2).length / win.length;
            a.slow += win.filter((t) => t.i >= 4).length / win.length;
            a.soloSlow += +(win.length === 1 && win[0].i >= 4);
            a.low += win.filter((t) => t.i >= 6).length / win.length;
            a.gap += high - Math.min(...scores);
            a.flip += +win.every((t) => mid[t.i] < lead);
            a.soloBehind += +(win.length === 1 && win[0].i >= 4 && mid[win[0].i] < lead);
            a.slowBehind += +win.some((t) => t.i >= 4 && mid[t.i] < lead);
            a.ties += +(win.length > 1);
            for (const t of teams) {
              a.seats[seat[t.i]] += t.score;
              if (t.i >= 4) {
                a.slowPoints += t.score;
                if (mid[t.i] < lead) {
                  a.behind++;
                  a.top += +(t.score === high);
                }
              }
            }
          }
          return { scores, w: win.map((t) => t.i).join(',') };
        }
        const orig = play(0),
          again = order === 'random' ? play(1) : orig;
        const seats = play(2);
        if ((seatsOnly || boardOnly) && !orig.w.split(',').some((id) => seats.w.split(',').includes(id)))
          a.noSharedWinner++;
        a.seatChanged += +(orig.w !== seats.w);
        for (let j = 0; j < 8; j++) a.seatDraw += Math.abs(orig.scores[j] - seats.scores[j]);
        a.winChange += +(orig.w !== again.w);
        for (let j = 0; j < 8; j++) a.draw += Math.abs(orig.scores[j] - again.scores[j]);
      }
    }
    for (const a of stats) {
      const rd = (x: number) => +x.toFixed(3),
        pct = (x: number, n = N) => rd((x * 100) / n);
      output.push({
        size,
        level,
        N,
        order: a.order,
        seatDraw: rd(a.seatDraw / (N * 8)),
        seatChanged: pct(a.seatChanged),
        noSharedWinner: seatsOnly || boardOnly ? pct(a.noSharedWinner) : undefined,
        bonus: a.bonus,
        policy: a.policy,
        fast: pct(a.fast),
        slow: pct(a.slow),
        slowest: pct(a.low),
        flip: pct(a.flip),
        soloBehind: pct(a.soloBehind),
        slowComeback: pct(a.slowBehind),
        perTrailingSlow: pct(a.top, a.behind),
        soloSlow: pct(a.soloSlow),
        ties: pct(a.ties),
        gap: rd(a.gap / N),
        close: pct(a.close, a.first),
        races: rd(a.close / N),
        starRate: pct(a.earned, a.delivery),
        draw: rd(a.draw / (N * 8)),
        changed: pct(a.winChange),
        seatGap: rd((Math.max(...a.seats) - Math.min(...a.seats)) / N),
        slowScore: rd(a.slowPoints / (N * 4)),
        slowDeliveries: rd(a.slowLegs / (N * 4)),
      });
    }
  }
}
console.log(JSON.stringify(output, null, 2));
