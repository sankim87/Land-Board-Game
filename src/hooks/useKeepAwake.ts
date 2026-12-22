import { useEffect } from 'react';

/**
 * 게임 중에 휴대폰 화면이 저절로 꺼지지 않게 한다.
 * 브라우저는 탭을 가리면 잠금을 풀고, 배터리 절약 중이거나 누른 적이 없는 화면이면 요청을 거절한다.
 * 그래서 화면으로 돌아왔을 때와 학생이 화면을 누를 때 다시 요청한다. 지원하지 않는 휴대폰은 그대로 둔다.
 */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return undefined;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let stopped = false;
    const ask = async () => {
      if (asking || stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      asking = true;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (stopped) void got.release().catch(() => undefined);
        else lock = got;
      } catch {
        // 거절되면 다음 터치 때 다시 요청한다
      } finally {
        asking = false;
      }
    };
    const retry = () => void ask();
    retry();
    document.addEventListener('visibilitychange', retry);
    document.addEventListener('pointerup', retry);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', retry);
      document.removeEventListener('pointerup', retry);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
