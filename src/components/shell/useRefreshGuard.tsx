// ============================================================================
// 학생 폰 새로고침 막기 (두 게임 공통).
// 1. 당겨서 새로고침: html·body 에 overscroll-behavior-y: none (안드로이드 크롬).
//    iOS 사파리는 이 속성을 무시하는 경우가 있어, 화면 맨 위에서 아래로 끄는 터치를 직접 막는다.
// 2. 브라우저 새로고침 버튼·주소창: beforeunload 로 브라우저 확인 창을 띄운다.
//    (크롬·안드로이드 크롬은 화면을 한 번이라도 누른 뒤에만 뜬다. iOS 사파리는 띄우지 않을 수 있다.)
// 3. 키보드 F5 · Ctrl+R · Cmd+R: 게임 안 확인 팝업으로 바꾼다.
// ============================================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog.js';

const HTML_CLASS = 'lbg-no-pull-refresh';

/** 터치한 곳에서 위로 올라가며, 아직 위로 스크롤할 여지가 있는 상자가 있는지 본다. */
function canScrollUp(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el instanceof HTMLElement && el.scrollTop > 0) {
      const oy = window.getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function useRefreshGuard(active: boolean): React.ReactNode {
  const [askOpen, setAskOpen] = useState(false);
  const bypassRef = useRef(false);

  useEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    root.classList.add(HTML_CLASS);

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypassRef.current) return;
      e.preventDefault();
      // 예전 브라우저용
      e.returnValue = '';
    };

    let startY = 0;
    let startX = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !e.cancelable) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);
      // 맨 위에서 아래로 끄는 동작만 막는다. 옆으로 끄는 동작·안쪽 스크롤은 그대로 둔다.
      if (dy > 0 && dy > dx && window.scrollY <= 0 && !canScrollUp(e.target)) {
        e.preventDefault();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'f5' || ((e.ctrlKey || e.metaKey) && k === 'r')) {
        e.preventDefault();
        setAskOpen(true);
      }
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      root.classList.remove(HTML_CLASS);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKey);
    };
  }, [active]);

  const cancel = useCallback(() => setAskOpen(false), []);
  const reloadNow = useCallback(() => {
    setAskOpen(false);
    // 확인했으므로 브라우저 확인 창은 다시 띄우지 않는다.
    bypassRef.current = true;
    document.documentElement.classList.remove(HTML_CLASS);
    window.location.reload();
  }, []);

  if (!active) return null;
  return (
    <ConfirmDialog
      open={askOpen}
      tone="primary"
      title="정말 새로고침할까요?"
      lines={['게임은 계속 진행돼요.', '다시 들어오기까지 몇 초 동안 내 차례를 놓칠 수 있어요.']}
      cancelLabel="게임 계속하기"
      confirmLabel="새로고침"
      onCancel={cancel}
      onConfirm={reloadNow}
    />
  );
}
