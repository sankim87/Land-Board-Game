import { useEffect, useRef, useSyncExternalStore } from 'react';
import { soundEngine, type AudioSnapshot, type MusicTrack } from '../../platform/audio/soundEngine.js';

/** 음소거·음량·지금 곡 상태를 구독한다. */
export function useAudioSnapshot(): AudioSnapshot {
  return useSyncExternalStore(soundEngine.subscribe, soundEngine.getSnapshot, soundEngine.getSnapshot);
}

/**
 * 이 화면이 원하는 배경음악. 화면이 사라지면 음악도 끈다.
 * priority: 같은 브라우저에 여러 창이 열려 있을 때 큰 값 하나만 튼다 (전광판 2, 교사 화면 1).
 */
export function useMusic(track: MusicTrack | null, priority = 1): void {
  useEffect(() => {
    soundEngine.setMusic(track, priority);
  }, [track, priority]);
  useEffect(() => () => soundEngine.setMusic(null, 0), []);
}

/** 값이 바뀔 때만 콜백을 부른다 (처음 값은 건너뛴다). */
export function useOnChange<T>(value: T, fn: (next: T, prev: T) => void): void {
  const prev = useRef<{ v: T } | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (prev.current === null) {
      prev.current = { v: value };
      return;
    }
    if (Object.is(prev.current.v, value)) return;
    const old = prev.current.v;
    prev.current = { v: value };
    fnRef.current(value, old);
  }, [value]);
}
