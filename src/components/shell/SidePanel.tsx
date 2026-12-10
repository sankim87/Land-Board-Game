// ============================================================================
// 오른쪽 슬라이드 패널 (점수판 · 기록 · 교사 조정).
// - 평소에는 닫혀 있어서 보드가 화면을 다 쓴다. 오른쪽 가장자리에 세로 탭만 남는다.
// - 탭을 누르면 패널이 보드 위로 미끄러져 들어온다. 다시 누르거나 × 를 누르면 닫힌다.
// - peekKey 가 바뀌면(예: 판정 단계 시작) 닫혀 있던 패널이 잠깐 떴다가 저절로 들어간다.
//   잠깐 뜬 패널에 마우스를 올리거나 누르면 그대로 열린 채 고정된다.
// - 열어 둔 상태는 storageKey 로 이 브라우저에 기억한다.
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import './board-shell.css';

type Mode = 'closed' | 'peek' | 'open';

export interface SidePanelProps {
  title: React.ReactNode;
  /** 닫혔을 때 오른쪽 가장자리 탭에 쓰는 짧은 글자 */
  tabLabel: string;
  tabIcon?: React.ReactNode;
  /** 열림 상태를 기억할 localStorage 키 */
  storageKey?: string;
  /** 바뀔 때마다 패널을 잠깐 띄운다. 처음 값에는 반응하지 않는다. */
  peekKey?: string | number | null;
  /** 잠깐 띄우는 시간(ms). 기본 6초. */
  peekMs?: number;
  /** peekKey 가 바뀐 뒤 이만큼 기다렸다가 띄운다(ms). 기본 0. */
  peekDelayMs?: number;
  /** 패널 너비(px). 기본 380. */
  width?: number;
  /** 처음 열림 여부(저장된 값이 없을 때) */
  defaultOpen?: boolean;
  /** 헤더 오른쪽에 붙일 요소 */
  headerExtra?: React.ReactNode;
  /**
   * 넓은 화면(1100px 이상)에서 보드 위에 덮지 않고 보드 옆 칸에 붙인다(교사 콘솔).
   * 부모 격자가 `has-side-dock` 클래스로 두 칸(보드 | 패널)을 만들어 준다.
   * 좁은 화면에서는 예전처럼 보드 위로 미끄러져 들어온다.
   */
  dock?: boolean;
  className?: string;
  children: React.ReactNode;
}

function readOpen(key: string | undefined, fallback: boolean): boolean {
  if (!key) return fallback;
  try {
    const v = window.localStorage.getItem(key);
    return v === 'open' ? true : v === 'closed' ? false : fallback;
  } catch {
    return fallback;
  }
}

export const SidePanel: React.FC<SidePanelProps> = ({
  title,
  tabLabel,
  tabIcon,
  storageKey,
  peekKey,
  peekMs = 6000,
  peekDelayMs = 0,
  width = 380,
  defaultOpen = false,
  headerExtra,
  dock = false,
  className = '',
  children,
}) => {
  const [mode, setMode] = useState<Mode>(() => (readOpen(storageKey, defaultOpen) ? 'open' : 'closed'));
  const prevPeek = useRef<string | number | null | undefined>(undefined);

  const persist = (open: boolean) => {
    if (!storageKey) return;
    try {
      window.localStorage.setItem(storageKey, open ? 'open' : 'closed');
    } catch {
      /* 저장 못 해도 열고 닫기는 된다 */
    }
  };
  const setOpen = (open: boolean) => {
    setMode(open ? 'open' : 'closed');
    persist(open);
  };

  // peekKey 가 바뀌면 닫혀 있던 패널을 잠깐 띄운다.
  useEffect(() => {
    // 처음 값(빈 값 포함)은 건너뛴다. 화면을 막 열었을 때 패널이 튀어나오지 않게.
    const prev = prevPeek.current;
    prevPeek.current = peekKey;
    if (prev === undefined || prev === '' || peekKey == null || peekKey === '') return undefined;
    if (prev === peekKey) return undefined;
    const t = window.setTimeout(() => setMode((m) => (m === 'closed' ? 'peek' : m)), peekDelayMs);
    return () => window.clearTimeout(t);
  }, [peekKey, peekDelayMs]);

  useEffect(() => {
    if (mode !== 'peek') return undefined;
    const t = window.setTimeout(() => setMode((m) => (m === 'peek' ? 'closed' : m)), peekMs);
    return () => window.clearTimeout(t);
  }, [mode, peekMs, peekKey]);

  const shown = mode !== 'closed';

  return (
    <div className={dock ? `lbg-side-dock is-${shown ? 'open' : 'closed'}` : 'lbg-side-float'} style={dock ? { ['--side-w' as string]: `${width}px` } : undefined}>
      <button
        type="button"
        className={`lbg-side-tab ${shown ? 'is-hidden' : ''}`}
        onClick={() => setOpen(true)}
        aria-expanded={shown}
        tabIndex={shown ? -1 : 0}
      >
        <span className="lbg-side-tab-arrow" aria-hidden="true">‹</span>
        {tabIcon && <span className="lbg-side-tab-icon" aria-hidden="true">{tabIcon}</span>}
        <span className="lbg-side-tab-text">{tabLabel}</span>
      </button>
      <aside
        className={`lbg-side is-${mode} ${dock ? 'is-dockable' : ''} ${className}`}
        style={{ ['--side-w' as string]: `${width}px` }}
        aria-hidden={!shown}
        inert={!shown ? true : undefined}
        onPointerEnter={() => mode === 'peek' && setOpen(true)}
        onFocus={() => mode === 'peek' && setOpen(true)}
      >
        <header className="lbg-side-head">
          <h2 className="lbg-side-title">{title}</h2>
          {headerExtra}
          <button type="button" className="lbg-side-close" onClick={() => setOpen(false)} aria-label="패널 닫기">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <line x1="9" y1="5" x2="16" y2="12" />
              <line x1="16" y1="12" x2="9" y2="19" />
            </svg>
          </button>
        </header>
        {mode === 'peek' && <span className="lbg-side-peekbar" style={{ animationDuration: `${peekMs}ms` }} aria-hidden="true" />}
        <div className="lbg-side-body">{children}</div>
      </aside>
    </div>
  );
};

export default SidePanel;
