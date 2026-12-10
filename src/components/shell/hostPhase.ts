// ============================================================================
// 교사 화면이 지금 대기실(로비)인지 게임 중인지 App 에 알린다.
// App 은 대기실·결산에서만 "게임 바꾸기" 독을 보여 준다(게임 중에는 숨김).
// ============================================================================
import { useEffect } from 'react';

export type HostStage = 'lobby' | 'playing' | 'result';

export const HOST_STAGE_EVENT = 'lbg:host-stage';

export function useAnnounceHostStage(stage: HostStage | null): void {
  useEffect(() => {
    if (!stage) return;
    window.dispatchEvent(new CustomEvent<HostStage>(HOST_STAGE_EVENT, { detail: stage }));
  }, [stage]);
  // 화면을 떠나면 '로비'로 되돌려 둔다(다음 게임 화면이 다시 알린다).
  useEffect(
    () => () => {
      window.dispatchEvent(new CustomEvent<HostStage>(HOST_STAGE_EVENT, { detail: 'lobby' }));
    },
    [],
  );
}
