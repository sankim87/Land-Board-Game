// 관람 장면을 읽는 순수 함수. 3D 연출과 자막이 같은 시각표를 쓴다.
import type { ActStep, TurnAct } from '@junction/shared/relayTurns.js';
import { BREAK_COST } from '@junction/shared/relayTurns.js';
import { getOtherStation } from '@junction/shared/maps.js';
import type { JunctionMapState } from '@junction/shared/types.js';

/** 부딪히는 순간. 동작이 시작된 뒤 이만큼(비율) 지나면 바리케이드에 닿는다. */
export const IMPACT = 0.28;
/** 바리케이드 바로 앞까지 간 정도(칸) */
const NOSE = 0.36;

/** 이 동작의 효과가 터지는 시각(장면 기준 초) */
export const cueOf = (s: ActStep) => (s.kind === 'break' || s.kind === 'stop' ? s.at + s.dur * IMPACT : s.at);

/** 장면이 시작된 뒤 t초일 때의 상황판 수치 */
export function actStatus(act: TurnAct, t: number) {
  let done = 0,
    fuel = act.fuel,
    now: ActStep | null = null;
  for (const s of act.steps) {
    if (s.kind === 'move' ? s.at + s.dur <= t : cueOf(s) <= t) {
      if (s.kind === 'move') {
        done++;
        fuel--;
      }
      if (s.kind === 'break') fuel -= BREAK_COST;
    }
    if (s.at <= t) now = s;
  }
  const last = act.steps.at(-1);
  const over = !last || last.at + last.dur <= t;
  const phase: 'intro' | 'run' | 'end' = over && (last || t >= 1) ? 'end' : t < (act.steps[0]?.at ?? 1) ? 'intro' : 'run';
  return { done, fuel, now, phase };
}

/** 열차가 있는 곳: from에서 to로 part만큼 간 자리 */
export function actPlace(map: JunctionMapState, act: TurnAct, t: number) {
  let at = act.from,
    heading = act.from;
  let ran = false;
  for (const [i, s] of act.steps.entries()) {
    if (s.kind === 'deliver') continue;
    const next = getOtherStation(map.edges[s.edge], at);
    if (s.at > t) return { from: at, to: ran ? heading : next, part: 0 };
    const p = Math.min(1, (t - s.at) / s.dur);
    if (s.kind === 'move') {
      const rammed = act.steps[i - 1]?.kind === 'break';
      if (p < 1) return { from: at, to: next, part: rammed ? NOSE + (1 - NOSE) * p : p };
      heading = next;
      at = next;
      ran = true;
    } else if (p < 1 || s.kind === 'stop')
      return { from: at, to: next, part: p < IMPACT ? (NOSE * p) / IMPACT : s.kind === 'stop' ? Math.max(0, NOSE - (p - IMPACT) * 0.6) : NOSE };
  }
  return { from: at, to: at, part: 0 };
}
