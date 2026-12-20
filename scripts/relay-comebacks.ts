// npx tsx scripts/relay-comebacks.ts 2000
import { relayRates, departureEnergy } from '../games/junction/shared/relay';
import { relayMap, bestPath, targets, signalOptions } from '../games/junction/shared/relayMap';
import { getAdjacentEdges, getOtherStation } from '../games/junction/shared/maps';
import { crossSignal, type Crossings } from '../games/junction/shared/signalRace';
const N = Number(process.argv[2] || 2000);
if (!Number.isSafeInteger(N) || N <= 0) throw new Error("경기 수는 양의 정수여야 합니다.");
const profiles = {
  equal: [
    [7, 0.7],
    [7, 0.7],
    [7, 0.7],
    [7, 0.7],
  ],
  typical: [
    [5, 0.85],
    [6, 0.75],
    [8, 0.65],
    [9, 0.55],
  ],
  wide: [
    [4, 0.95],
    [6, 0.8],
    [9, 0.55],
    [12, 0.35],
  ],
};
const policies = [
  { mode: 'current', ...relayRates.standard },
  { mode: 'flat', rate: 13, bonus: 25, assist: 0 },
  { mode: 'support', rate: 11, bonus: 50, assist: 10 },
  { mode: 'both', rate: 13, bonus: 25, assist: 10 },
  { mode: 'boost', ...relayRates.balanced },
];
const random = (seed: number) => () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

const pct = (v: number, n: number) => +((100 * v) / n).toFixed(2);
const rows = [];
for (const size of ['10x10', '8x8', '6x6'] as const) {
  const board = relayMap(size),
    map = board.map;
  const cache = new Map<string, string[]>();
  const path = (at: string, goals: string[]) => {
    const id = at + goals.join(',');
    if (!cache.has(id)) cache.set(id, bestPath(map, at, goals));
    return cache.get(id)!;
  };
  for (const [level, skills] of Object.entries(profiles)) {
    for (const mistakes of [0, 0.1]) {
      if ((size !== '10x10' && (level !== 'typical' || !mistakes)) || (!mistakes && level === 'equal'))
        continue;
      for (const { mode, rate, bonus, assist } of policies) {
        if (
          (size !== '10x10' || level === 'equal' || !mistakes) &&
          !['current', 'both', 'boost'].includes(mode)
        )
          continue;
        for (const assistIndex of assist ? [0, 1] : [0]) {
          const stats = [false, true].map((signal) => ({
            signal,
            strict: [0, 0, 0],
            shared: [0, 0, 0],
            behind: [0, 0, 0],
            wins: [0, 0, 0],
            winner: Array(4).fill(0),
            scores: Array(4).fill(0),
            gap: [0, 0, 0, 0],
            late: 0,
            ties: 0,
            only: 0,
            leaderWon: 0,
            topSignal: 0,
            allSignal: 0,
            deficit: [0, 0, 0],
            recover: [0, 0, 0],
          }));
          for (let game = 0; game < N; game++) {
            const seed = Math.imul(76939 + game, 2654435761);
            const rand = random(seed),
              randomMap = random(seed ^ 0x1a4b85),
              vote = random(seed ^ 0x7d1358db)();
            const seats = board.starts.slice();
            for (let i = 7; i > 0; i--) {
              const j = Math.floor(randomMap() * (i + 1));
              [seats[i], seats[j]] = [seats[j], seats[i]];
            }
            const teams = seats.map((at, i) => ({
              at,
              visited: [] as string[],
              energy: 0,
              ready: 2,
              i,
              skill: i >> 1,
              penalty: false,
              paid: false,
              score: [0, 0],
            }));
            let flags: Record<string, number> = {},
              signals: string[] = [],
              owners: Crossings = {};
            const history: number[][][] = [[], []];
            for (let round = 0; round < 4; round++) {
              if (round === 2) {
                flags = {};
                const options = signalOptions(
                  map,
                  teams.map((t) => path(t.at, targets(t, board))),
                  randomMap,
                );
                signals = options[Math.floor(vote * 2)];
              }
              // Support only uses public scores. Replay signal on/off independently for assisted runs.
              const ticks = teams.map((t) => {
                const [speed, p] = skills[t.skill];
                const students = (game + t.i) % 8 < 2 ? 3 : 4;
                const miners = round % 2 ? Math.ceil(students / 2) : Math.floor(students / 2);
                t.ready = 2;
                const gain = Array(61).fill(0);
                for (let k = 0; k < miners; k++) {
                  let issued = 0;
                  while (issued < 60) {
                    const dt = Math.round(speed * (0.6 + 0.8 * rand())),
                      ok = rand() < p;
                    const next = issued + Math.max(dt + 1, ok ? 5 : 8);
                    for (let s = issued + 1; s <= Math.min(60, issued + 16, next); s++)
                      gain[s] += rate / miners;
                    if (ok && issued + dt < 60) gain[issued + dt] += bonus / miners;
                    issued = next;
                  }
                }
                return { gain, turn: Array.from({ length: 61 }, () => [rand(), rand()]) };
              });
              for (let s = 1; s <= 60; s++)
                for (const t of teams) {
                  const { gain, turn } = ticks[t.i];
                  t.energy += gain[s];
                  if (t.energy < 100 || t.ready > s) continue;
                  const goals = targets(t, board);
                  let id = path(t.at, goals)[0];
                  const other = getAdjacentEdges(map, t.at).filter((e) => e.id !== id);
                  if (turn[s][0] < mistakes && other.length)
                    id = other[Math.floor(turn[s][1] * other.length)].id;
                  if (
                    round === 2 &&
                    signals.includes(id) &&
                    crossSignal(owners, id, String(t.i), s) &&
                    !t.paid
                  ) {
                    t.penalty = t.paid = true;
                  }
                  t.at = getOtherStation(map.edges[id], t.at);
                  t.ready = s + 2;
                  t.energy -= 100;
                  if (goals.includes(t.at)) {
                    const now = round * 60 + s;
                    flags[t.at] ??= now;
                    const value = now === flags[t.at] ? 5 : 3;
                    t.score[0] += value;
                    t.score[1] += value - Number(t.penalty);
                    t.penalty = false;
                    t.visited.push(t.at);
                    if (t.visited.length === 8) t.visited = [];
                  }
                }
              for (const k of [0, 1]) history[k].push(teams.map((t) => t.score[k]));
              if (assist && round < 3) {
                const scores = history[assistIndex][round];
                for (const t of teams)
                  t.energy += departureEnergy(Math.max(...scores) - scores[t.i], assist);
              }
            }
            stats.forEach((a, k) => {
              if (assist && k !== assistIndex) return;
              const final = history[k][3],
                max = Math.max(...final),
                winners = teams.filter((t) => final[t.i] === max);
              if (winners.length > 1) a.ties++;
              for (const t of winners) a.winner[t.skill] += 1 / winners.length;
              for (const t of teams) a.scores[t.skill] += final[t.i] / 2;
              history[k].forEach((scores, r) => {
                const lead = Math.max(...scores);
                a.gap[r] += lead - Math.min(...scores);
                if (r === 3) return;
                if (winners.every((t) => scores[t.i] < lead)) a.strict[r]++;
                if (winners.some((t) => scores[t.i] < lead)) a.shared[r]++;
                for (const t of teams) {
                  const deficit = lead - scores[t.i];
                  if (deficit > 0) {
                    a.behind[r]++;
                    if (final[t.i] === max) a.wins[r]++;
                  }
                  if (r === 1 && deficit > 0) {
                    const j = deficit <= 2 ? 0 : deficit <= 5 ? 1 : 2;
                    a.deficit[j]++;
                    if (final[t.i] === max) a.recover[j]++;
                  }
                }
                if (r === 1) {
                  if (winners.some((t) => scores.filter((v) => v > scores[t.i]).length >= 4)) a.late++;
                  if (scores.filter((x) => x === lead).length === 1) {
                    a.only++;
                    if (final[scores.indexOf(lead)] === max) a.leaderWon++;
                  }
                }
              });
              const held = new Set(Object.values(owners).flatMap((c) => c.owners));
              a.topSignal += +[...held].some((i) => Number(i) < 2);
              a.allSignal += +!!held.size;
            });
          }
          for (const a of stats) {
            if (assist && +a.signal !== assistIndex) continue;
            const percentages = (vals: number[]) => vals.map((v) => pct(v, N));
            rows.push({
              size,
              level,
              mistakes,
              mode,
              signal: a.signal,
              N,
              overturn: percentages(a.strict),
              joint: percentages(a.shared),
              winFromBehind: a.wins.map((v, i) => pct(v, a.behind[i])),
              midDeficits: a.deficit,
              midWins: a.recover,
              midRecovery: a.recover.map((v, i) => (a.deficit[i] ? pct(v, a.deficit[i]) : null)),
              midBottom: pct(a.late, N),
              midSolo: a.only,
              midSoloRetain: pct(a.leaderWon, a.only),
              winCredit: percentages(a.winner),
              average: a.scores.map((v) => +(v / N).toFixed(2)),
              gap: a.gap.map((v) => +(v / N).toFixed(2)),
              ties: pct(a.ties, N),
              fastClaim: pct(a.topSignal, a.allSignal),
            });
          }
        }
      }
    }
  }
}
console.log(JSON.stringify(rows, null, 2));
