// ============================================================================
// 첫 화면: 두 게임이 화면을 좌우 절반씩 나눠 갖는다.
// 연출 순서
//   1. 두 패널이 양옆에서 밀려 들어온다 (0~0.9초)
//   2. 말·건물 미니어처가 차례로 떨어져 자리 잡는다 (0.6~1.5초)
//   3. 제목·설명·버튼이 아래에서 올라온다 (0.9~1.7초)
// 마우스를 올리면 그 패널이 넓어지고, 누르면 고른 패널이 화면 전체로 펼쳐진 뒤 게임에 들어간다.
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import { GAMES, type GameId, type GameInfo } from './gameCatalog.js';
import './landing.css';

const ORDER: GameId[] = ['junction', 'color-atlas'];
/** 고른 패널이 펼쳐지는 시간 (landing.css의 --gl-expand와 같다) */
const EXPAND_MS = 900;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const Half: React.FC<{
  game: GameInfo;
  side: 'left' | 'right';
  hovered: GameId | null;
  chosen: GameId | null;
  onHover: (g: GameId | null) => void;
  onChoose: (g: GameId) => void;
}> = ({ game, side, hovered, chosen, onHover, onChoose }) => {
  const state = chosen
    ? chosen === game.id
      ? 'is-chosen'
      : 'is-dropped'
    : hovered
      ? hovered === game.id
        ? 'is-hot'
        : 'is-cold'
      : '';
  return (
    <button
      type="button"
      className={`gl-half gl-${game.id} gl-${side} ${state}`}
      onMouseEnter={() => onHover(game.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(game.id)}
      onBlur={() => onHover(null)}
      onClick={() => onChoose(game.id)}
      disabled={Boolean(chosen)}
      aria-label={`${game.name} 시작하기. ${game.tagline}`}
    >
      <span className="gl-bg" style={{ backgroundImage: `url(${game.banner})` }} aria-hidden="true" />
      <span className="gl-tint" aria-hidden="true" />
      <span className="gl-pieces" aria-hidden="true">
        {game.pieces.map((p) => (
          <span
            key={p.src}
            className="gl-piece"
            style={
              {
                left: `${p.x}%`,
                top: `${p.y}%`,
                '--size': `${p.size}vh`,
                '--order': p.order,
                '--phase': p.float ?? 0,
              } as React.CSSProperties
            }
          >
            <img src={p.src} alt="" draggable={false} />
          </span>
        ))}
      </span>

      <span className="gl-copy">
        <span className="gl-index">{game.index}</span>
        <span className="gl-title">{game.name}</span>
        <span className="gl-english">{game.english}</span>
        <span className="gl-tagline">{game.tagline}</span>
        <span className="gl-chips">
          {game.chips.map((c) => (
            <span key={c} className="gl-chip">
              {c}
            </span>
          ))}
        </span>
        <span className="gl-cta">
          이 게임으로 시작
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </span>
    </button>
  );
};

export const GameLanding: React.FC<{
  onSelect: (game: GameId) => void;
  onStudentCode: (code: string) => void;
  modeBadge?: React.ReactNode;
}> = ({ onSelect, onStudentCode, modeBadge }) => {
  const [hovered, setHovered] = useState<GameId | null>(null);
  const [chosen, setChosen] = useState<GameId | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');
  const codeRef = useRef<HTMLInputElement | null>(null);
  const chooseTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (chooseTimer.current !== null) window.clearTimeout(chooseTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (joinOpen) window.setTimeout(() => codeRef.current?.focus(), 40);
  }, [joinOpen]);

  const choose = (g: GameId) => {
    if (chosen) return;
    setChosen(g);
    chooseTimer.current = window.setTimeout(() => onSelect(g), prefersReducedMotion() ? 0 : EXPAND_MS);
  };

  const cleanCode = code.replace(/\D/g, '').slice(0, 6);

  return (
    <div className={`gl-stage ${chosen ? 'is-leaving' : ''}`}>
      <header className="gl-top">
        <span className="gl-brand">
          <span className="gl-brand-mark" aria-hidden="true" />
          Land Board Game
          {modeBadge}
        </span>
        <span className="gl-prompt">오늘 교실에서 할 게임을 골라 주세요</span>
      </header>

      <main className="gl-split">
        {ORDER.map((id, i) => (
          <Half
            key={id}
            game={GAMES[id]}
            side={i === 0 ? 'left' : 'right'}
            hovered={hovered}
            chosen={chosen}
            onHover={setHovered}
            onChoose={choose}
          />
        ))}
        <span className="gl-seam" aria-hidden="true">
          <span className="gl-seam-dot">또는</span>
        </span>
      </main>

      <footer className="gl-foot">
        {joinOpen ? (
          <form
            className="gl-join"
            onSubmit={(e) => {
              e.preventDefault();
              if (cleanCode.length === 6) onStudentCode(cleanCode);
            }}
          >
            <input
              ref={codeRef}
              className="gl-join-input"
              inputMode="numeric"
              placeholder="방 코드 6자리"
              value={cleanCode}
              onChange={(e) => setCode(e.target.value)}
              aria-label="방 코드 6자리"
            />
            <button type="submit" className="gl-join-go" disabled={cleanCode.length !== 6}>
              입장
            </button>
            <button type="button" className="gl-join-close" onClick={() => setJoinOpen(false)} aria-label="닫기">
              ✕
            </button>
          </form>
        ) : (
          <button type="button" className="gl-student" onClick={() => setJoinOpen(true)}>
            학생이에요 · 방 코드로 입장
          </button>
        )}
      </footer>
    </div>
  );
};
