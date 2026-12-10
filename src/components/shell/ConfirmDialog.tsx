// ============================================================================
// 두 게임이 같이 쓰는 확인 팝업.
// - 되돌릴 수 없는 일(게임 종료, 새로고침) 앞에서 한 번 더 묻는다.
// - Esc 또는 바깥 클릭 = 취소. 열리면 "취소" 버튼에 먼저 초점이 간다(실수로 Enter 눌러도 안전).
// ============================================================================
import React, { useEffect, useRef } from 'react';
import './game-shell.css';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 한 줄에 한 정보. 배열이면 번호 없이 줄마다 보여 준다. */
  lines?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  icon?: React.ReactNode;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  lines,
  confirmLabel,
  cancelLabel = '취소',
  tone = 'danger',
  icon,
  busy,
  onConfirm,
  onCancel,
}) => {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="lbg-confirm-back" role="presentation" onClick={busy ? undefined : onCancel}>
      <div
        className={`lbg-confirm is-${tone}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="lbg-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        {icon && <div className="lbg-confirm-icon" aria-hidden>{icon}</div>}
        <h2 id="lbg-confirm-title">{title}</h2>
        {lines && lines.length > 0 && (
          <ul className="lbg-confirm-lines">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        <div className="lbg-confirm-actions">
          <button ref={cancelRef} type="button" className="lbg-confirm-btn is-cancel" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={`lbg-confirm-btn is-${tone}`} disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
