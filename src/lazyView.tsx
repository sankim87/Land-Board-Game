// 화면별로 나눠 내려받는다. 학생 폰이 교사·전광판 코드까지 받지 않게 한다.
import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'lbg.chunk.reload';
/** 와이파이가 잠깐 끊겨도 세 번까지 다시 받는다. 새 버전이 올라와 파일이 사라졌으면 한 번만 새로고침한다. */
async function load<T>(get: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const got = await get();
      try {
        sessionStorage.removeItem(RELOAD_KEY);
      } catch {
        /* 저장소를 못 써도 화면은 열린다 */
      }
      return got;
    } catch (err) {
      if (i < 2) {
        await new Promise((r) => setTimeout(r, 700 * (i + 1)));
        continue;
      }
      let again = false;
      try {
        again = !sessionStorage.getItem(RELOAD_KEY);
        if (again) sessionStorage.setItem(RELOAD_KEY, '1');
      } catch {
        /* 표시를 남길 수 없으면 새로고침하지 않는다 */
      }
      if (!again) throw err;
      window.location.reload();
      return new Promise<T>(() => undefined);
    }
  }
}
export function lazyView<P extends object>(get: () => Promise<ComponentType<P>>) {
  return lazy(() => load(async () => ({ default: await get() })));
}
