import React, { useEffect, useMemo, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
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
  const { dataUrl: qrUrl } = useRoomJoinQr(roomCode, 240);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [rotatePage, setRotatePage] = useState(0);

  const rankedRows = useMemo(() => {
    if (!view) return [];
    if (view.leaderboard.length > 0) return view.leaderboard;
    return view.trains.map((t, idx) => ({
      trainId: t.id,
      rank: idx + 1,
      numberLabel: t.numberLabel,
      displayName: t.displayName,
      color: t.color,
      score: t.score,
      deliveriesCompleted: t.deliveriesCompleted,
      passContributionsCount: 0,
    }));
  }, [view]);

  const topFive = rankedRows.slice(0, 5);
  const restRows = rankedRows.slice(5);
  const restPageSize = 2;
  const restPageCount = Math.max(1, Math.ceil(restRows.length / restPageSize));

  // U-4: Auto-rotate ranks 6+ every 5s so 12 trains fit in 1280x720 with zero scroll and >=20px font
  useEffect(() => {
    if (restRows.length <= restPageSize) {
      setRotatePage(0);
      return;
    }
    const id = window.setInterval(() => {
      setRotatePage((p) => (p + 1) % restPageCount);
    }, 5000);
    return () => window.clearInterval(id);
  }, [restRows.length, restPageCount]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="editorial-card" style={{ maxWidth: 460, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>전광판 연결 실패</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 20 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink-secondary)' }}>
          3D 교실 전광판 불러오는 중...
        </div>
      </div>
    );
  }

  const stepIdx = PHASE_INDEX[view.phase];
  const isUrgent = view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF';
  const avgScore =
    rankedRows.length > 0
      ? (rankedRows.reduce((acc, r) => acc + r.score, 0) / rankedRows.length).toFixed(1)
      : '0.0';
  const activeRestPage = rotatePage % restPageCount;
  const visibleRestRows = restRows.slice(
    activeRestPage * restPageSize,
    activeRestPage * restPageSize + restPageSize,
  );

  return (
    <div className="display-editorial-shell">
      {/* CALM EDITORIAL TOP BAR — Back-of-room legible (>=20px core readouts) */}
      <header className="atelier-topbar display-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name" style={{ fontSize: 22 }}>분기점</span>
          <span className="badge badge-slate mono" style={{ marginLeft: 4, fontSize: 20, padding: '4px 12px' }}>
            #{view.roomCode}
          </span>
        </div>

        {/* Center 4-Step Phase Strip */}
        <div className="atelier-segmented" aria-label="라운드 진행 단계">
          {PHASE_STEPS.map((st) => (
            <span
              key={st.key}
              className={`atelier-seg-item ${
                stepIdx === st.idx ? 'is-active' : stepIdx > st.idx ? 'is-done' : ''
              }`}
              style={{ fontSize: 20, padding: '6px 15px' }}
            >
              {st.label}
            </span>
          ))}
        </div>

        {/* Right: Round + Clock + Sound + Exit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="badge badge-slate mono" style={{ fontSize: 20, padding: '5px 12px' }}>
            {view.isPractice ? '연습 R' : `R ${view.round}/${view.totalRounds}`}
          </span>
          {view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF' && (
            <span
              className={`badge mono ${isUrgent ? 'badge-red' : 'badge-amber'}`}
              style={{ fontSize: 22, padding: '5px 14px', fontWeight: 900 }}
            >
              <ClockIcon size={18} color={isUrgent ? '#891629' : '#6A4205'} />
              {view.paused ? '일시정지' : formatClock(view.timerRemainingSec)}
            </span>
          )}
          <button
            className="btn btn-sm btn-outline"
            style={{ padding: '5px 9px', minHeight: 36 }}
            onClick={() => {
              const next = !muted;
              soundEngine.setMuted(next);
              setMuted(next);
            }}
            aria-label="소리 켜기/끄기"
          >
            <SoundIcon size={16} muted={muted} />
          </button>
          <button className="btn btn-sm btn-ghost" style={{ minHeight: 36, fontSize: 15 }} onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      {/* BODY: LOBBY / DEBRIEF / LIVE 3D BOARD + BACK-OF-ROOM LEGIBLE RIGHT RAIL */}
      {view.phase === 'LOBBY' ? (
        <main style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
          <div
            className="editorial-card"
            style={{
              maxWidth: 880,
              width: '100%',
              padding: 32,
              display: 'grid',
              gridTemplateColumns: '260px 1fr',
              gap: 32,
              alignItems: 'center',
            }}
          >
            <div style={{ textAlign: 'center', padding: 16, borderRadius: 14, background: '#FAF6EE', border: '1px solid #E4DCCB' }}>
              {qrUrl ? (
                <img src={qrUrl} alt="학생 입장 QR" style={{ width: 216, height: 216, display: 'block', margin: '0 auto', borderRadius: 8 }} />
              ) : (
                <div style={{ width: 216, height: 216, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)', fontSize: 20 }}>QR 준비 중</div>
              )}
              <div className="mono" style={{ fontSize: 40, fontWeight: 900, letterSpacing: '0.09em', color: '#066E50', marginTop: 10 }}>
                {view.roomCode}
              </div>
            </div>

            <div style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <img
                  src="./assets/png/station-grand.png"
                  alt=""
                  style={{ width: 78, height: 'auto', filter: 'drop-shadow(0 8px 12px rgba(24,34,45,0.16))' }}
                />
                <div>
                  <h2 style={{ margin: 0, fontSize: 30, fontWeight: 900, letterSpacing: '-0.03em' }}>
                    QR을 찍고 입장하세요
                  </h2>
                  <div style={{ fontSize: 20, color: 'var(--ink-secondary)', marginTop: 6, fontWeight: 700 }}>
                    {view.csvPackName} · {view.csvQuestionCount}문항
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 12, borderTop: '1px solid #EBE3D4' }}>
                {view.trains.length === 0 ? (
                  <span style={{ color: 'var(--ink-muted)', fontSize: 20, fontWeight: 600 }}>
                    교사 콘솔에서 게임을 시작하면 3D 열차가 배치됩니다.
                  </span>
                ) : (
                  view.trains.map((t) => (
                    <span key={t.id} className="badge badge-slate" style={{ fontSize: 20, padding: '6px 12px' }}>
                      <EmblemGlyph shape={t.emblem} color={t.color} size={16} />
                      {t.numberLabel}호 {t.displayName}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </main>
      ) : view.phase === 'DEBRIEF' ? (
        <main style={{ flex: 1, overflowY: 'auto', padding: '22px 28px', maxWidth: 1200, margin: '0 auto', width: '100%', display: 'grid', gap: 20 }}>
          <div className="editorial-card" style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <img
                src="./assets/png/trophy-train.png"
                alt="분기점 우승 트로피"
                style={{ width: 92, height: 'auto', filter: 'drop-shadow(0 12px 18px rgba(24,34,45,0.22))' }}
              />
              <div>
                <h2 style={{ margin: 0, fontSize: 32, fontWeight: 900, letterSpacing: '-0.03em' }}>최종 순위</h2>
                <p style={{ margin: '4px 0 0', fontSize: 20, color: 'var(--ink-secondary)', fontWeight: 700 }}>
                  배송(+4) · 통행 기여(+1) · 잔여 크레딧 합산 · 반 평균 {avgScore}점
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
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
                    <div style={{ fontSize: 20, fontWeight: 900 }}>
                      {row.rank}위 · {row.numberLabel}호 {row.displayName}
                    </div>
                    <div style={{ fontSize: 16, color: 'var(--ink-secondary)', marginTop: 3, fontWeight: 700 }}>
                      배송 {row.deliveriesCompleted} · 기여 {row.passContributionsCount}
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 26, fontWeight: 900, color: '#066E50' }}>
                    {row.score}점
                  </div>
                </div>
              ))}
            </div>
          </div>

          {view.topMissedQuestions.length > 0 && (
            <div className="editorial-card">
              <h3 className="editorial-card-title" style={{ fontSize: 22 }}>수업 복기 · 오답률 높은 문항</h3>
              <div style={{ display: 'grid', gap: 10 }}>
                {view.topMissedQuestions.map((q, idx) => (
                  <div key={q.questionId} style={{ padding: '14px 16px', borderRadius: 11, background: '#FAF6EE' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                      <strong style={{ fontSize: 20 }}>{idx + 1}. {q.question}</strong>
                      <span className="badge badge-red" style={{ fontSize: 18, padding: '4px 12px' }}>오답 {q.wrongRate}%</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 20, color: '#066E50', fontWeight: 900 }}>정답: {q.answer}</div>
                    {q.explanation && <div style={{ marginTop: 4, fontSize: 18, color: 'var(--ink-secondary)', fontWeight: 600 }}>{q.explanation}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="display-editorial-body display-legible-body">
          {/* CENTERPIECE: FULL INTERACTIVE 3D THREE.JS DIORAMA BOARD */}
          <section className="display-board-frame">
            <div className="display-board-head" style={{ fontSize: 20, padding: '2px 8px 8px' }}>
              <span>
                철도 지도 · {view.map.preset} · 열차 {view.trains.length}대
                {view.hotspotActive ? ' · 🔥 핫스팟' : ''}
              </span>
              <span style={{ fontSize: 18, fontWeight: 800, color: connected ? '#066E50' : '#B87810' }}>
                ● {connected ? '실시간 동기화' : '재연결 중'}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <LazyTransitBoard3D board={view} />
            </div>
          </section>

          {/* RIGHT EDITORIAL RAIL: Zero-scroll at 1280x720 with >=20px back-of-room text */}
          <aside className="display-right-rail display-right-rail-legible">
            {/* Card 1: Public Verdict / Current Activity (ZERO private prices!) */}
            <div className="editorial-card display-rail-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h2 className="editorial-card-title" style={{ margin: 0, fontSize: 20 }}>
                  {view.phase === 'RESOLVE' ? '운행 판정' : '공개 현황'}
                </h2>
                <span style={{ fontSize: 14, color: 'var(--ink-muted)', fontWeight: 700 }}>비공개 가격 숨김</span>
              </div>

              <div style={{ display: 'grid', gap: 6 }}>
                {view.phase === 'RESOLVE' && view.lastResolution ? (
                  view.lastResolution.publicEvents.slice(0, 2).map((ev) => (
                    <div
                      key={ev.id}
                      className="editorial-verdict-box display-verdict-box"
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
                  view.publicPostings.slice(0, 2).map((p) => {
                    const reqTrain = view.trains.find((t) => t.id === p.requesterTrainId);
                    const edge = view.map.edges[p.edgeId];
                    const loc = edge?.bridgeName ?? `${view.map.stations[edge?.from ?? '']?.code ?? ''} 구간`;
                    return (
                      <div key={p.id} className="editorial-verdict-box display-verdict-box">
                        {reqTrain?.numberLabel}호 · {loc} <span className="mono">{p.price}C</span>
                      </div>
                    );
                  })
                ) : (
                  <div
                    className="editorial-verdict-box display-verdict-box"
                    style={{ borderLeftColor: '#94A3B8', color: 'var(--ink-secondary)' }}
                  >
                    {view.phase === 'QUIZ'
                      ? '폰에서 퀴즈 3문항 진행 중'
                      : view.phase === 'NEGOTIATE'
                        ? '선로 협상·건설 예약 중'
                        : '최종 경로·통행표 확정 중'}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Top 5 + Class Average + Auto-rotating remaining ranks (Fits 12 trains in 720p, zero scroll) */}
            <div className="editorial-card display-rail-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                <h2 className="editorial-card-title" style={{ margin: 0, fontSize: 20 }}>
                  상위 5열차
                </h2>
                <span className="badge badge-green mono" style={{ fontSize: 16, padding: '3px 10px' }}>
                  반 평균 {avgScore}점
                </span>
              </div>

              <div style={{ display: 'grid', gap: 5 }}>
                {topFive.map((row) => (
                  <div
                    key={row.trainId}
                    className="editorial-score-row display-score-row"
                    style={{ borderLeftColor: row.color }}
                  >
                    <div className="display-score-name">
                      <span className="mono" style={{ color: 'var(--ink-muted)', marginRight: 6 }}>{row.rank}.</span>
                      {row.numberLabel}호 {row.displayName}
                    </div>
                    <div className="mono display-score-pts">
                      {row.score}점
                    </div>
                  </div>
                ))}
              </div>

              {restRows.length > 0 && (
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1.5px dashed #DDD3C0', display: 'grid', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, fontWeight: 800, color: 'var(--ink-muted)' }}>
                    <span>나머지 순위 자동 순환</span>
                    <span className="mono">
                      {activeRestPage + 1}/{restPageCount}
                    </span>
                  </div>
                  {visibleRestRows.map((row) => (
                    <div
                      key={row.trainId}
                      className="editorial-score-row display-score-row"
                      style={{ borderLeftColor: row.color, background: '#F6F1E6' }}
                    >
                      <div className="display-score-name">
                        <span className="mono" style={{ color: 'var(--ink-muted)', marginRight: 6 }}>{row.rank}.</span>
                        {row.numberLabel}호 {row.displayName}
                      </div>
                      <div className="mono display-score-pts">
                        {row.score}점
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
};
