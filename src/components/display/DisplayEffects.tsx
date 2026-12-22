import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * 순위표 연출: 순위표 행이 자리를 바꿀 때 미끄러지고, 오른 점수를 +N으로 띄운다.
 * 모든 연출은 prefers-reduced-motion 에서 멈춘다.
 */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 순위표 행이 자리를 바꾸면 이전 위치에서 새 위치로 미끄러지게 한다 (FLIP). */
export function useRankFlip(container: React.RefObject<HTMLElement | null>, orderKey: string): void {
  const prevTops = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const rows = Array.from(el.querySelectorAll<HTMLElement>('[data-flip-id]'));
    const nextTops = new Map<string, number>();
    rows.forEach((row) => nextTops.set(row.dataset.flipId!, row.getBoundingClientRect().top));
    if (!prefersReducedMotion()) {
      rows.forEach((row) => {
        const id = row.dataset.flipId!;
        const before = prevTops.current.get(id);
        const after = nextTops.get(id);
        if (before === undefined || after === undefined) return;
        const dy = before - after;
        if (Math.abs(dy) < 2) return;
        row.animate(
          [
            { transform: `translateY(${dy}px)`, boxShadow: '0 12px 24px rgba(24,34,45,0.18)' },
            { transform: 'translateY(0)', boxShadow: '0 0 0 rgba(0,0,0,0)' },
          ],
          { duration: 650, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
      });
    }
    prevTops.current = nextTops;
  }, [orderKey]);
}

/** 열차별 점수가 오르면 {trainId: 오른 점수}를 잠깐 돌려준다 (2.4초). */
export function useScoreDeltas(rows: Array<{ trainId: string; score: number }>): Record<string, number> {
  const prev = useRef<Map<string, number> | null>(null);
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const scoreKey = rows.map((r) => `${r.trainId}:${r.score}`).join('|');

  useEffect(() => {
    const next = new Map(rows.map((r) => [r.trainId, r.score]));
    const before = prev.current;
    prev.current = next;
    if (!before) return;
    const gained: Record<string, number> = {};
    next.forEach((score, id) => {
      const old = before.get(id);
      if (old !== undefined && score > old) gained[id] = score - old;
    });
    if (Object.keys(gained).length === 0) return;
    setDeltas(gained);
    const t = window.setTimeout(() => setDeltas({}), 2400);
    return () => window.clearTimeout(t);
  }, [scoreKey]);

  return deltas;
}
