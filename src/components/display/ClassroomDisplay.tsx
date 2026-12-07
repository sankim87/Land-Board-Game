import React, { useEffect, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { getAppBaseUrl, isStaticModeEnabled, localRoomRuntime } from '../../runtime/localRoomRuntime.js';
import { TransitBoard3D } from '../board/TransitBoard3D.js';
import { ClockIcon, EmblemGlyph, SoundIcon } from '../icons/GameIcons.js';

interface ClassroomDisplayProps {
  roomCode: string;
  onExit: () => void;
}

const PHASE_STEPS: Array<{ key: PublicBoardView['phase']; label: string; idx: number }> = [
  { key: 'QUIZ', label: '퀴즈', idx: 1 },
  { key: 'NEGOTIATE', label: '협상', idx: 2 },
  { key: 'FINALIZE', label: '확정', idx: 3 },
  { key: 'RESOLVE', label: '정산', idx: 4 },
];

const PHASE_INDEX: Record<PublicBoardView['phase'], number> = {
  LOBBY: 0,
  PRACTICE_INTRO: 0,
  QUIZ: 1,
  NEGOTIATE: 2,
  FINALIZE: 3,
  RESOLVE: 4,
  DEBRIEF: 5,
};

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const ClassroomDisplay: React.FC<ClassroomDisplayProps> = ({ roomCode, onExit }) => {
  const { view, connected, error } = useRoomConnection<PublicBoardView>({
    roomCode,
    role: 'display',
  });
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [legendOpen, setLegendOpen] = useState(false);

  useEffect(() => {
    if (view?.phase !== 'LOBBY' || qrUrl) return;
    if (isStaticModeEnabled() || localRoomRuntime.hasLocalRoom(roomCode)) {
      void localRoomRuntime.generateQrDataUrl(roomCode).then((d) => setQrUrl(d.dataUrl)).catch(() => {});
      return;
    }
    const base = getAppBaseUrl().replace(/\/$/, '');
    fetch(`/api/rooms/${roomCode}/qr?baseUrl=${encodeURIComponent(base)}`)
      .then((r) => r.json())
      .then((d: { ok?: boolean; dataUrl?: string }) => {
        if (d.ok && d.dataUrl) setQrUrl(d.dataUrl);
      })
      .catch(() => {
        void localRoomRuntime.generateQrDataUrl(roomCode).then((d) => setQrUrl(d.dataUrl)).catch(() => {});
      });
  }, [roomCode, view?.phase, qrUrl]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="editorial-card" style={{ maxWidth: 420, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>전광판 연결 실패</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 14.5 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--ink-secondary)' }}>
          3D 교실 전광판 불러오는 중...
        </div>
      </div>
    );
  }

  const stepIdx = PHASE_INDEX[view.phase];
  const isUrgent = view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF';

  return (
    <div className="display-editorial-shell">
      {/* CALM EDITORIAL TOP BAR (Color Atlas Hierarchy: Title | Phase | Clock+Controls) */}
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name">분기점</span>
          <span className="badge badge-slate mono" style={{ marginLeft: 4 }}>#{view.roomCode}</span>
        </div>

        {/* Center 4-Step Phase Strip */}
        <div className="atelier-segmented" aria-label="라운드 진행 단계">
          {PHASE_STEPS.map((st) => (
            <span
              key={st.key}
              className={`atelier-seg-item ${
                stepIdx === st.idx ? 'is-active' : stepIdx > st.idx ? 'is-done' : ''
              }`}
            >
              {st.label}
            </span>
          ))}
        </div>

        {/* Right: Round + Clock + Sound + Exit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="badge badge-slate mono">
            {view.isPractice ? '연습 R' : `R ${view.round}/${view.totalRounds}`}
          </span>
          {view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF' && (
            <span
              className={`badge mono ${isUrgent ? 'badge-red' : 'badge-amber'}`}
              style={{ fontSize: 14.5, padding: '5px 12px' }}
            >
              <ClockIcon size={14} color={isUrgent ? '#891629' : '#6A4205'} />
              {view.paused ? '일시정지' : formatClock(view.timerRemainingSec)}
            </span>
          )}
          <button
            className="btn btn-sm btn-outline"
            style={{ padding: '5px 9px', minHeight: 34 }}
            onClick={() => {
              const next = !muted;
              soundEngine.setMuted(next);
              setMuted(next);
            }}
            aria-label="소리 켜기/끄기"
          >
            <SoundIcon size={15} muted={muted} />
          </button>
          <button className="btn btn-sm btn-ghost" style={{ minHeight: 34 }} onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      {/* BODY: LOBBY / DEBRIEF / LIVE 3D BOARD + FEATHER-LIGHT RIGHT RAIL */}
      {view.phase === 'LOBBY' ? (
        <main style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 28 }}>
          <div
            className="editorial-card"
            style={{
              maxWidth: 780,
              width: '100%',
              padding: 32,
              display: 'grid',
              gridTemplateColumns: '240px 1fr',
              gap: 32,
              alignItems: 'center',
            }}
          >
            <div style={{ textAlign: 'center', padding: 16, borderRadius: 14, background: '#FAF6EE', border: '1px solid #E4DCCB' }}>
              {qrUrl ? (
                <img src={qrUrl} alt="학생 입장 QR" style={{ width: 196, height: 196, display: 'block', margin: '0 auto', borderRadius: 8 }} />
              ) : (
                <div style={{ width: 196, height: 196, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>QR 준비 중</div>
              )}
              <div className="mono" style={{ fontSize: 34, fontWeight: 900, letterSpacing: '0.09em', color: '#066E50', marginTop: 10 }}>
                {view.roomCode}
              </div>
            </div>

            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <img
                  src="./assets/png/station-grand.png"
                  alt=""
                  style={{ width: 72, height: 'auto', filter: 'drop-shadow(0 8px 12px rgba(24,34,45,0.16))' }}
                />
                <div>
                  <h2 style={{ margin: 0, fontSize: 25, fontWeight: 900, letterSpacing: '-0.03em' }}>
                    QR을 찍고 입장하세요
                  </h2>
                  <div style={{ fontSize: 14.5, color: 'var(--ink-secondary)', marginTop: 4 }}>
                    {view.csvPackName} · {view.csvQuestionCount}문항
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 10, borderTop: '1px solid #EBE3D4' }}>
                {view.trains.length === 0 ? (
                  <span style={{ color: 'var(--ink-muted)', fontSize: 14.5 }}>
                    교사 콘솔에서 게임을 시작하면 3D 열차가 배치됩니다.
                  </span>
                ) : (
                  view.trains.map((t) => (
                    <span key={t.id} className="badge badge-slate">
                      <EmblemGlyph shape={t.emblem} color={t.color} size={13} />
                      {t.numberLabel}호 {t.displayName}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </main>
      ) : view.phase === 'DEBRIEF' ? (
        <main style={{ flex: 1, overflowY: 'auto', padding: '24px 28px', maxWidth: 1120, margin: '0 auto', width: '100%', display: 'grid', gap: 20 }}>
          <div className="editorial-card" style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <img
                src="./assets/png/trophy-train.png"
                alt="분기점 우승 트로피"
                style={{ width: 88, height: 'auto', filter: 'drop-shadow(0 12px 18px rgba(24,34,45,0.22))' }}
              />
              <div>
                <h2 style={{ margin: 0, fontSize: 28, fontWeight: 900, letterSpacing: '-0.03em' }}>최종 순위</h2>
                <p style={{ margin: '4px 0 0', fontSize: 14.5, color: 'var(--ink-secondary)' }}>
                  배송(+4) · 통행 기여(+1) · 잔여 크레딧 합산
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              {view.leaderboard.map((row) => (
                <div
                  key={row.trainId}
                  className="editorial-score-row"
                  style={{
                    borderLeftColor: row.color,
                    background: row.rank === 1 ? '#FDF4DC' : '#FAF6EE',
                    padding: '14px 16px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink-muted)' }}>{row.rank}위</div>
                    <div style={{ fontSize: 16.5, fontWeight: 900, marginTop: 2 }}>
                      {row.numberLabel}호 {row.displayName}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                      배송 {row.deliveriesCompleted} · 기여 {row.passContributionsCount}
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 24, fontWeight: 900, color: '#066E50' }}>
                    {row.score}점
                  </div>
                </div>
              ))}
            </div>
          </div>

          {view.topMissedQuestions.length > 0 && (
            <div className="editorial-card">
              <h3 className="editorial-card-title">수업 복기 · 오답률 높은 문항</h3>
              <div style={{ display: 'grid', gap: 10 }}>
                {view.topMissedQuestions.map((q, idx) => (
                  <div key={q.questionId} style={{ padding: '12px 14px', borderRadius: 11, background: '#FAF6EE' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <strong style={{ fontSize: 15 }}>{idx + 1}. {q.question}</strong>
                      <span className="badge badge-red">오답 {q.wrongRate}%</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 14, color: '#066E50', fontWeight: 800 }}>정답: {q.answer}</div>
                    {q.explanation && <div style={{ marginTop: 3, fontSize: 13.5, color: 'var(--ink-secondary)' }}>{q.explanation}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="display-editorial-body">
          {/* CENTERPIECE: FULL INTERACTIVE 3D THREE.JS DIORAMA BOARD */}
          <section className="display-board-frame">
            <div className="display-board-head">
              <span>
                철도 지도 · {view.map.preset} · 열차 {view.trains.length}대
                {view.hotspotActive ? ' · 핫스팟 활성' : ''}
              </span>
              <span style={{ fontSize: 12.5, color: connected ? '#066E50' : '#B87810' }}>
                ● {connected ? '실시간 동기화' : '재연결 중'}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <TransitBoard3D board={view} />
            </div>
          </section>

          {/* RIGHT EDITORIAL RAIL: Strictly 2 Minimal Cards + Collapsible Legend */}
          <aside className="display-right-rail">
            {/* Card 1: Public Verdict / Current Activity (ZERO private prices!) */}
            <div className="editorial-card">
              <h2 className="editorial-card-title">
                {view.phase === 'RESOLVE' ? '이번 운행 판정' : '공개 현황'}
              </h2>

              <div style={{ display: 'grid', gap: 8 }}>
                {view.phase === 'RESOLVE' && view.lastResolution ? (
                  view.lastResolution.publicEvents.slice(0, 4).map((ev) => (
                    <div
                      key={ev.id}
                      className="editorial-verdict-box"
                      style={{
                        borderLeftColor:
                          ev.kind === 'delivery'
                            ? '#D4961A'
                            : ev.kind === 'pass'
                              ? '#066E50'
                              : ev.kind === 'blocked'
                                ? '#C52840'
                                : '#1C5D8F',
                      }}
                    >
                      {ev.text}
                    </div>
                  ))
                ) : view.publicPostings.length > 0 ? (
                  view.publicPostings.slice(0, 4).map((p) => {
                    const reqTrain = view.trains.find((t) => t.id === p.requesterTrainId);
                    const edge = view.map.edges[p.edgeId];
                    const loc = edge?.bridgeName ?? `${view.map.stations[edge?.from ?? '']?.code ?? ''} 구간`;
                    return (
                      <div key={p.id} className="editorial-verdict-box">
                        {reqTrain?.numberLabel}호 · {loc} 공개 요청 <span className="mono">{p.price}C</span>
                      </div>
                    );
                  })
                ) : (
                  <div className="editorial-verdict-box" style={{ borderLeftColor: '#94A3B8', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    {view.phase === 'QUIZ'
                      ? '스마트폰에서 퀴즈 3문항 진행 중'
                      : view.phase === 'NEGOTIATE'
                        ? '선로 협상 및 건설 예약 진행 중'
                        : '최종 경로와 통행표 확정 중'}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Clean Ranked Score List (Color Atlas Scoreboard Rhythm) */}
            <div className="editorial-card">
              <h2 className="editorial-card-title">열차 점수</h2>
              <div style={{ display: 'grid', gap: 7 }}>
                {(view.leaderboard.length > 0
                  ? view.leaderboard.slice(0, 6)
                  : view.trains.slice(0, 6).map((t, idx) => ({
                      trainId: t.id,
                      rank: idx + 1,
                      numberLabel: t.numberLabel,
                      displayName: t.displayName,
                      color: t.color,
                      score: t.score,
                      deliveriesCompleted: t.deliveriesCompleted,
                      passContributionsCount: 0,
                    }))
                ).map((row) => (
                  <div
                    key={row.trainId}
                    className="editorial-score-row"
                    style={{ borderLeftColor: row.color }}
                  >
                    <div>
                      <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)' }}>
                        {row.numberLabel}호 {row.displayName}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 1 }}>
                        배송 {row.deliveriesCompleted}건
                      </div>
                    </div>
                    <div className="mono" style={{ fontSize: 18, fontWeight: 900, color: 'var(--ink-primary)' }}>
                      {row.score}점
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Collapsible Quiet Legend */}
            <div className="editorial-card" style={{ padding: '12px 16px' }}>
              <button
                type="button"
                onClick={() => setLegendOpen((v) => !v)}
                style={{
                  width: '100%',
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 13.5,
                  fontWeight: 800,
                  color: 'var(--ink-primary)',
                }}
              >
                <span>{legendOpen ? '▾ 선로 범례' : '▸ 선로 범례'}</span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)', fontWeight: 600 }}>비공개 거래액 미표시</span>
              </button>
              {legendOpen && (
                <div style={{ display: 'grid', gap: 8, marginTop: 12, fontSize: 13, color: 'var(--ink-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <span style={{ width: 22, height: 6, borderRadius: 3, background: '#3B4D61' }} />
                    <span>공용선 (무료)</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <span style={{ width: 22, height: 6, borderRadius: 3, background: '#2154B3' }} />
                    <span>개인 선로 (통행표 필요)</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <span style={{ width: 22, height: 8, borderRadius: 4, background: '#FDF4DC', border: '1.5px solid #D4961A' }} />
                    <span>광장 포위 (참여자 무료)</span>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
};
