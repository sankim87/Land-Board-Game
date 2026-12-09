import React from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { buildStudentJoinUrl } from '../../../platform/shell/joinUrl.js';
import { BookIcon } from '../icons/GameIcons.js';

/** 입장 칩에 돌아가며 쓰는 열차 에나멜 색 (게임 시작 전이라 실제 열차 색은 아직 없다) */
const CHIP_COLORS = ['#1c5d8f', '#c52840', '#066e50', '#c48417', '#6b4bb8', '#0f7b8a', '#b4462b', '#3d4f63'];

interface DisplayLobbyProps {
  view: PublicBoardView;
  qrUrl: string | null;
  onOpenBriefing: () => void;
}

/**
 * 전광판 대기 화면.
 * 교실 뒤에서도 읽히도록 방 코드·QR을 크게 두고, 들어온 학생 이름을 칩으로 하나씩 띄운다.
 */
export const DisplayLobby: React.FC<DisplayLobbyProps> = ({ view, qrUrl, onOpenBriefing }) => {
  const roster = view.lobbyRoster ?? [];
  const joinUrl = buildStudentJoinUrl(view.roomCode);
  const shortUrl = joinUrl.replace(/^https?:\/\//, '');
  const digits = view.roomCode.split('');

  return (
    <main className="jx-lobby">
      <img src="./assets/png/railway-valley-bg.jpg" alt="" aria-hidden="true" className="jx-lobby-bg" />
      <div className="jx-lobby-scrim" aria-hidden="true" />

      <section className="jx-lobby-join" aria-label="학생 입장 방법">
        <span className="jx-lobby-eyebrow">휴대폰 카메라로 QR을 찍으세요</span>
        <div className="jx-lobby-qr">
          {qrUrl ? <img src={qrUrl} alt="학생 입장 QR 코드" /> : <span>QR 준비 중</span>}
        </div>
        <div className="jx-code" aria-label={`방 코드 ${view.roomCode}`}>
          {digits.map((d, i) => (
            <span key={i} className="jx-code-digit mono" style={{ ['--i' as string]: i }}>
              {d}
            </span>
          ))}
        </div>
        <span className="jx-lobby-url mono">{shortUrl}</span>
      </section>

      <section className="jx-lobby-roster" aria-label="입장한 학생">
        <header className="jx-lobby-roster-head">
          <h2>
            탑승 대기 <strong className="mono">{roster.length}</strong>명
          </h2>
          <span className="jx-pack-chip">
            <BookIcon size={17} /> {view.csvPackName} · {view.csvQuestionCount}문항
          </span>
        </header>

        {roster.length === 0 ? (
          <div className="jx-lobby-empty">
            <img src="./assets/png/locomotive-hero.png" alt="" aria-hidden="true" />
            <p>QR을 찍고 이름을 넣으면 여기에 나타나요</p>
          </div>
        ) : (
          <ul className="jx-roster-grid">
            {roster.map((p, idx) => (
              <li
                key={p.id}
                className={`jx-roster-chip ${p.connected ? '' : 'is-offline'}`}
                style={{ ['--chip' as string]: CHIP_COLORS[idx % CHIP_COLORS.length] }}
              >
                <span className="jx-roster-dot" aria-hidden="true">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="jx-roster-name">{p.name}</span>
              </li>
            ))}
          </ul>
        )}

        <footer className="jx-lobby-steps">
          <ol>
            <li>
              <span className="mono">1</span>QR 찍기
            </li>
            <li>
              <span className="mono">2</span>이름 넣기
            </li>
            <li>
              <span className="mono">3</span>선생님이 출발!
            </li>
          </ol>
          <button type="button" className="btn btn-agree jx-lobby-brief" onClick={onOpenBriefing}>
            ▶ 규칙 미리 보기
          </button>
        </footer>
      </section>

      {/* 대기 중 분위기: 화면 아래 선로 위를 기관차가 천천히 지나간다 */}
      <div className="jx-lobby-rail" aria-hidden="true">
        <img src="./assets/png/locomotive-icon.png" alt="" className="jx-lobby-rail-train" />
      </div>
    </main>
  );
};
