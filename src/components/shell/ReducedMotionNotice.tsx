import React, { useEffect, useState } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** 교사 컴퓨터가 움직임을 줄이고 있으면 연출이 왜 안 보이는지 대기 화면에 알린다. */
export const ReducedMotionNotice: React.FC<{ className?: string }> = ({ className }) => {
  const [reduced, setReduced] = useState(() => Boolean(window.matchMedia?.(QUERY).matches));
  useEffect(() => {
    const media = window.matchMedia?.(QUERY);
    if (!media) return undefined;
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  if (!reduced) return null;
  return (
    <p className={`lbg-motion-notice ${className ?? ''}`} role="status">
      이 컴퓨터는 움직임을 줄이고 있어서 게임 연출이 거의 보이지 않아요.
      {' '}Windows 11에서는 <b>설정 → 접근성 → 시각 효과 → 애니메이션 효과</b>를 켜면 돼요.
    </p>
  );
};
