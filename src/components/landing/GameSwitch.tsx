// ============================================================================
// 게임 안에서 다른 게임으로 바꾸는 독, 확인 창, 전환 장면.
// ============================================================================
import React from 'react';
import { GAMES, otherGame, type GameId } from './gameCatalog.js';
import './landing.css';

export const GameSwitchDock: React.FC<{ current: GameId; onClick: () => void }> = ({ current, onClick }) => {
  const target = GAMES[otherGame(current)];
  return (
    <button type="button" className="gs-dock" onClick={onClick} title={`${target.name}(으)로 바꾸기`}>
      <span className="gs-dock-thumb" style={{ backgroundImage: `url(${target.banner})` }} aria-hidden="true" />
      게임 바꾸기
      <span className="gs-dock-arrow" aria-hidden="true">
        → {target.name}
      </span>
    </button>
  );
};

export const GameSwitchConfirm: React.FC<{
  current: GameId;
  studentCount: number | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ current, studentCount, busy, error, onCancel, onConfirm }) => {
  const from = GAMES[current];
  const to = GAMES[otherGame(current)];
  return (
    <div className="gs-modal-back" role="presentation" onClick={busy ? undefined : onCancel}>
      <div
        className="gs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gs-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gs-modal-art" aria-hidden="true">
          <div className="gs-modal-card is-from" style={{ backgroundImage: `url(${from.banner})` }}>
            <span>
              <small>지금</small>
              {from.name}
            </span>
          </div>
          <div className="gs-modal-swap">→</div>
          <div className="gs-modal-card" style={{ backgroundImage: `url(${to.banner})` }}>
            <span>
              <small>바꿀 게임</small>
              {to.name}
            </span>
          </div>
        </div>
        <div className="gs-modal-body">
          <h2 id="gs-title">{to.name}(으)로 바꿀까요?</h2>
          <ol>
            <li>
              {studentCount && studentCount > 0 ? (
                <>
                  지금 들어와 있는 학생 <strong>{studentCount}명</strong>의 기기가 QR 없이 새 게임으로 자동 이동해요.
                </>
              ) : (
                <>지금 들어와 있는 학생 기기는 QR 없이 새 게임으로 자동 이동해요.</>
              )}
            </li>
            <li>학생은 쓰던 이름 그대로 새 게임 대기실에 들어가요.</li>
            <li>새 게임은 대기실부터 시작하고, 새 방 코드가 생겨요.</li>
            <li>지금 게임의 진행 상황은 이어지지 않아요.</li>
          </ol>
          {error && <div className="gs-error">{error}</div>}
          <div className="gs-modal-actions">
            <button type="button" className="gs-btn gs-btn-ghost" onClick={onCancel} disabled={busy}>
              취소
            </button>
            <button type="button" className="gs-btn gs-btn-go" onClick={onConfirm} disabled={busy} autoFocus>
              {busy ? '바꾸는 중…' : `${to.name}(으)로 바꾸기`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface SwitchSceneState {
  target: GameId;
  kicker: string;
  sub: string;
  leaving: boolean;
}

export const GameSwitchScene: React.FC<{ scene: SwitchSceneState }> = ({ scene }) => {
  const g = GAMES[scene.target];
  const pieces = [...g.pieces].sort((a, b) => a.order - b.order).slice(0, 3);
  // 가운데 말을 가운데에 둔다: [1, 0, 2]
  const arranged = [pieces[1], pieces[0], pieces[2]].filter(Boolean);
  return (
    <div className={`gs-scene gs-${g.id} ${scene.leaving ? 'is-out' : ''}`} role="status" aria-live="polite">
      <div className="gs-scene-bg" style={{ backgroundImage: `url(${g.banner})` }} aria-hidden="true" />
      <div className="gs-scene-inner">
        <div className="gs-scene-pieces" aria-hidden="true">
          {arranged.map((p, i) => (
            <img
              key={p.src}
              src={p.src}
              alt=""
              className={p.order === 0 ? 'is-main' : ''}
              style={{ '--i': i } as React.CSSProperties}
            />
          ))}
        </div>
        <div className="gs-scene-kicker">{scene.kicker}</div>
        <div className="gs-scene-title">{g.name}</div>
        <div className="gs-scene-sub">{scene.sub}</div>
        {!scene.leaving && <div className="gs-scene-bar" aria-hidden="true" />}
      </div>
    </div>
  );
};
