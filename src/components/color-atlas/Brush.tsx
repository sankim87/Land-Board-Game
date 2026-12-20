import React, { useLayoutEffect, useRef } from 'react';
type Box = { left: number; right: number; top: number; bottom: number };
export function safeSpot(start: number, view: Box, avoid: Box[]) {
  const y = [0.3, 0.46, 0.62, 0.7, 0.38, 0.54];
  for (let i = 0; i < 6; i++) {
    const j = (start + i) % 6;
    const left = [0, 2, 5].includes(j) ? view.right - 46 : view.left + 10;
    const top = view.top + (view.bottom - view.top) * y[j];
    if (
      top + 46 > view.bottom ||
      avoid.some(
        (r) => left - 9 < r.right && left + 45 > r.left && top - 9 < r.bottom && top + 45 > r.top,
      )
    )
      continue;
    return { left, top };
  }
}
export function Brush({
  spot,
  onClick,
  children,
}: {
  spot: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      root = el.closest('.st-shell')!,
      vv = window.visualViewport;
    let frame = 0;
    function place() {
      const top = vv?.offsetTop ?? 0,
        left = vv?.offsetLeft ?? 0;
      const blocks = Array.from(
        root.querySelectorAll(
          'button,input,textarea,select,label,[role="button"],.st-board,.st-map-board,.st-confirm,.st-tabs,.st-head,.st-status,p,h2,h3,.st-question,.st-choices,.st-receipt,.st-hero,.st-target,.st-acts,.st-mini-scores,.st-steps,.st-view-changes,li,summary',
        ),
      )
        .filter((x) => x !== el)
        .map((x) => x.getBoundingClientRect())
        .filter((r) => r.width && r.height);
      const moving = Array.from(root.querySelectorAll('.st-main button, .st-receipt, .st-hero, .st-confirm')).some((b) =>
        b.getAnimations().some((a) => a.playState === 'running'),
      );
      const at = moving
        ? undefined
        : safeSpot(
            spot,
            {
              top,
              left,
              right: left + (vv?.width ?? innerWidth),
              bottom: top + (vv?.height ?? innerHeight),
            },
            blocks,
          );
      Object.assign(
        el.style,
        at
          ? { position: 'fixed', top: at.top + 'px', left: at.left + 'px' }
          : { position: 'static', top: '', left: '' },
      );
    }
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    place();
    root.addEventListener('animationend', update);
    const resize = new ResizeObserver(update);
    resize.observe(root);
    root.querySelectorAll('.st-main,.st-head,.st-confirm').forEach((x) => resize.observe(x));
    window.addEventListener('scroll', update, true);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      root.removeEventListener('animationend', update);
      resize.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update, true);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, [spot, children]);
  return (
    <button type="button" ref={ref} className="st-brush" onClick={onClick} aria-label="황금 붓 잡기">
      {children}
    </button>
  );
}
