import type { SfxCue } from '../../platform/audio/soundEngine.js';
import type { AtlasPhase } from '../../games/color-atlas/engine/atlasGame.js';

/** 마감 몇 초 전부터 소리로 알리는지. 리빌은 학생이 할 일이 없어 예전처럼 5초만 센다. */
export const COUNTDOWN_FROM_SEC = 10;
const REVEAL_FROM_SEC = 5;

export type CountdownCue = { kind: 'warn' | 'tick' | 'urgent'; gain: number } | { kind: 'end' } | null;

/** 남은 초가 바뀔 때 낼 소리. 10초에 두 번 울려 알리고, 6초까지는 째깍, 5초부터는 점점 크게 센다. */
export function countdownCue(phase: AtlasPhase, sec: number): CountdownCue {
  if (sec === 0) return { kind: 'end' };
  if (sec < 0 || sec > (phase === 'REVEAL' ? REVEAL_FROM_SEC : COUNTDOWN_FROM_SEC)) return null;
  if (phase === 'REVEAL') return { kind: sec <= 3 ? 'urgent' : 'tick', gain: 1 };
  if (sec === COUNTDOWN_FROM_SEC) return { kind: 'warn', gain: 3.4 };
  if (sec > 5) return { kind: 'tick', gain: 2.2 };
  return { kind: 'urgent', gain: 2.6 + (5 - sec) * 0.35 };
}

/** 남은 시간 안에 낼 소리 목록 (delay는 지금부터 몇 초 뒤). 이미 지난 초는 뺀다. */
export function countdownSeries(phase: AtlasPhase, leftMs: number): Array<{ cue: SfxCue; delay: number; gain: number }> {
  const list: Array<{ cue: SfxCue; delay: number; gain: number }> = [];
  for (let sec = COUNTDOWN_FROM_SEC; sec >= 0; sec--) {
    const delay = leftMs / 1000 - sec;
    const c = delay < 0 ? null : countdownCue(phase, sec);
    if (!c) continue;
    if (c.kind === 'end') list.push({ cue: 'time-up', delay, gain: 1.6 });
    else list.push({ cue: c.kind === 'tick' ? 'tick' : 'tick-urgent', delay, gain: c.gain });
    if (c.kind === 'warn') list.push({ cue: 'tick-urgent', delay: delay + 0.22, gain: c.gain });
  }
  return list;
}
