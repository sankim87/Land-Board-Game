// ============================================================================
// 보드 보기 도구 서랍.
// - 확대·축소·회전·3D/평면 전환·좌표 켜기 같은 보기 버튼을 버튼 1개 안에 넣는다.
// - 평소에는 둥근 버튼 1개만 보여서 보드를 가리지 않는다.
// - 버튼을 누르면 도구 줄이 서랍처럼 위로 펼쳐진다.
// - 바깥을 누르거나 Esc를 누르면 닫힌다.
// ============================================================================
import React, { useEffect, useId, useRef, useState } from 'react';
import './board-shell.css';

export interface BoardToolDrawerProps {
  children: React.ReactNode;
  /** 화면 읽기 프로그램과 툴팁에 쓰는 이름 */
  label?: string;
  /** 버튼이 붙는 보드 모서리. 기본은 오른쪽 아래. */
  corner?: 'bottom-right' | 'bottom-left';
  /** 작은 화면(학생 폰 등)용 크기 */
  compact?: boolean;
  /** 처음에 펼쳐 둘지 여부 */
  defaultOpen?: boolean;
}

export const BoardToolDrawer: React.FC<BoardToolDrawerProps> = ({
  children,
  label = '보기 도구',
  corner = 'bottom-right',
  compact = false,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const rootRef = useRef<HTMLDivElement>(null);
  const trayId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`lbg-tools is-${corner} ${open ? 'is-open' : ''} ${compact ? 'is-compact' : ''}`}
      // 보드의 끌기·휠 조작이 서랍 위에서 시작되지 않게 막는다.
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div id={trayId} className="lbg-tools-tray" role="group" aria-label={label} hidden={!open}>
        {children}
      </div>
      <button
        type="button"
        className="lbg-tools-trigger"
        aria-expanded={open}
        aria-controls={trayId}
        aria-label={open ? `${label} 닫기` : `${label} 열기`}
        title={label}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <CloseGlyph /> : <SlidersGlyph />}
      </button>
    </div>
  );
};

const SlidersGlyph: React.FC = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="4" y1="17" x2="20" y2="17" />
    <circle cx="9" cy="7" r="2.6" fill="currentColor" stroke="none" />
    <circle cx="15" cy="17" r="2.6" fill="currentColor" stroke="none" />
  </svg>
);

const CloseGlyph: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <line x1="6" y1="6" x2="18" y2="18" />
    <line x1="18" y1="6" x2="6" y2="18" />
  </svg>
);

export default BoardToolDrawer;
