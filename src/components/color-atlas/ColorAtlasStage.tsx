import React from 'react';

interface ColorAtlasStageProps {
  onExit: () => void;
}

export const ColorAtlasStage: React.FC<ColorAtlasStageProps> = ({ onExit }) => {
  const atlasSrc = `${import.meta.env.BASE_URL}color-atlas/index.html`;

  return (
    <div className="atlas-stage-shell">
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img
            src={`${import.meta.env.BASE_URL}color-atlas/assets/pieces/capital.webp`}
            alt=""
            className="atelier-brand-img"
          />
          <span className="atelier-brand-name">컬러 아틀라스</span>
          <span className="badge badge-amber">A2 v1.4 · 육각 대륙 팀 영토전</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <a
            href={atlasSrc}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-outline"
            style={{ textDecoration: 'none' }}
          >
            새 창으로 열기 ↗
          </a>
          <button type="button" className="btn btn-sm btn-dark" onClick={onExit}>
            ← 게임 선택으로
          </button>
        </div>
      </header>

      <iframe
        src={atlasSrc}
        title="컬러 아틀라스 A2 보드 스튜디오"
        className="atlas-stage-frame"
      />
    </div>
  );
};
