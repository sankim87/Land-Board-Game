import { bestPath, targets, type Journey } from '../games/junction/shared/relayMap';
import { getOtherStation } from '../games/junction/shared/maps';
import { crossSignal, type Crossings } from '../games/junction/shared/signalRace';
import type { JunctionMapState } from '../games/junction/shared/types';
type Train = Journey & { score: number; energy: number };
export function raceStats() {
  let longDirect = 0,
    longAvoid = 0,
    records = 0,
    encounters = 0,
    straight = 0,
    bypass = 0,
    free = 0,
    delayed = 0,
    rankLoss = 0,
    idleWin = 0,
    rankWin = 0,
    maxDown = 0,
    paid = 0,
    other = 0,
    changed = 0;
  const bySeat = Array(8).fill(0);
  function compare(
    board: { map: JunctionMapState; inner: string[]; outer: string[] },
    initial: Train[],
    gains: number[][][],
    red: string[],
  ) {
    const { map } = board;
    // Baseline schedules are independent because a signal changes points, never travel time.
    const routes = initial.map((t, i) => {
      const times: number[] = [];
      let energy = t.energy;
      for (const round of [2, 3]) {
        let ready = 2;
        for (let s = 1; s <= 60; s++) {
          energy += gains[round][i][s];
          if (energy >= 100 && s >= ready) {
            times.push((round - 2) * 60 + s);
            ready = s + 2;
            energy -= 100;
          }
        }
      }
      return times;
    });
    function route(i: number, avoid: string[] = [], step = -1, idle = false) {
      let { at, visited } = initial[i],
        path = bestPath(map, at, targets({ at, visited }, board));
      let last = -1;
      return routes[i].flatMap((time, j) => {
        if (idle && time <= 60) time = Math.max(time, 15, last + 2);
        if (time > 60 && routes[i][j] <= 60) return [];
        last = time;
        if (j === step) path = bestPath(map, at, targets({ at, visited }, board), avoid);
        const edge = path.shift()!;
        at = getOtherStation(map.edges[edge], at);
        const delivery = path.length === 0;
        if (delivery) {
          visited = visited.length === 7 ? [] : [...visited, at];
          path = bestPath(map, at, targets({ at, visited }, board));
        }
        return [{ edge, at, time, delivery, i, j }];
      });
    }
    const paths = initial.map((_, i) => route(i));
    function score(all: typeof paths) {
      const crossings: Crossings = {},
        first: Record<string, number> = {};
      const state = initial.map((t) => ({
        points: t.score,
        pending: false,
        step: -1,
        paid: false,
        blocked: [] as string[],
      }));
      for (const { time, i, edge, delivery, at, j } of all.flat().sort((a, b) => a.time - b.time)) {
        const t = state[i];
        if (
          time <= 60 &&
          red.includes(edge) &&
          crossSignal(crossings, edge, String(i), time) &&
          t.step < 0
        ) {
          t.pending = true;
          t.step = j;
          t.blocked = red.filter(
            (id) => crossings[id]?.second < time && !crossings[id].owners.includes(String(i)),
          );
        }
        if (delivery) {
          first[at] ??= time;
          t.points += (first[at] === time ? 5 : 3) - Number(t.pending);
          if (t.pending) t.paid = true;
          t.pending = false;
        }
      }
      return state.map((t) => ({ ...t, rank: 1 + state.filter((x) => x.points > t.points).length }));
    }
    const base = score(paths);
    base.forEach((t, i) => {
      records++;
      if (t.step < 0) return;
      encounters++;
      bySeat[i]++;
      paid += +t.paid;
      const alt = route(i, t.blocked, t.step);
      const replace = (next: typeof alt) => score(paths.map((x, k) => (k === i ? next : x)))[i];
      const detour = replace(alt);
      const idle = replace(route(i, [], -1, true));
      const a = paths[i].slice(t.step).find((x) => x.delivery),
        b = alt.slice(t.step).find((x) => x.delivery);
      if (a?.at !== b?.at) other++;
      if (a && b && a.time === b.time) free++;
      if (a && (!b || a.time < b.time)) {
        delayed++;
        longDirect += +(t.points > detour.points);
        longAvoid += +(t.points < detour.points);
      }
      straight += +(t.points > detour.points);
      bypass += +(t.points < detour.points);
      rankWin += +(detour.rank < t.rank);
      rankLoss += +(detour.rank > t.rank);
      maxDown = Math.max(maxDown, detour.rank - t.rank);
      idleWin += +(idle.points > t.points);
      changed += +(t.points !== detour.points);
    });
  }
  function report() {
    const pct = (k: number, n = encounters) => +((100 * k) / Math.max(n, 1)).toFixed(2);
    console.log({
      records,
      encounters,
      exposed: pct(encounters, records),
      seatPct: bySeat.map((x) => pct(x, records / 8)),
      paid: pct(paid, records),
      straight,
      bypass,
      directWins: pct(straight),
      detourWins: pct(bypass),
      ties: pct(encounters - changed),
      rankUp: pct(rankWin),
      rankDown: pct(rankLoss),
      maxDown,
      sameArrival: pct(free),
      laterDelivery: pct(delayed),
      switchGoal: pct(other),
      delayed,
      longDirect,
      longAvoid,
      idleWin,
    });
  }
  return { compare, report };
}
