import React, { useEffect, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { getAppBaseUrl, isStaticModeEnabled, localRoomRuntime } from '../../runtime/localRoomRuntime.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import {
  ClockIcon,
  EmblemGlyph,
  FlagIcon,
  SoundIcon,
  TrophyIcon,
} from '../icons/GameIcons.js';

interface ClassroomDisplayProps {
  roomCode: string;
  onExit: () => void;
}

const PHASE_LABELS: Record<PublicBoardView['phase'], { text: string; cls: string; stepIndex: number }> = {
  LOBBY: { text: '입장 대기 중', cls: '', stepIndex: 0 },
  PRACTICE_INTRO: { text: '연습 준비', cls: 'phase-quiz', stepIndex: 0 },
  QUIZ: { text: '① 퀴즈 도전', cls: 'phase-quiz', stepIndex: 1 },
  NEGOTIATE: { text: '② 협상 · 선로 예약', cls: '', stepIndex: 2 },
  FINALIZE: { text: '③ 최종 경로 · 통행표', cls: 'phase-finalize', stepIndex: 3 },
  RESOLVE: { text: '④ 운행 정산', cls: 'phase-resolve', stepIndex: 4 },
  DEBRIEF: { text: '최종 결산 · 복기', cls: 'phase-resolve', stepIndex: 5 },
};

const STEP_ITEMS = [
  { idx: 1, label: '퀴즈' },
  { idx: 2, label: '협상' },
  { idx: 3, label: '확정' },
  { idx: 4, label: '정산' },
];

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
        <div className="card card-pad" style={{ maxWidth: 440, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>전광판 연결 실패</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 19, fontWeight: 800, color: 'var(--ink-primary)' }}>
          교실 전광판 연결 중... (방 코드 {roomCode})
        </div>
      </div>
    );
  }

  const phaseMeta = PHASE_LABELS[view.phase];
  const isUrgent = view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF';

  return (
    <div className="display-shell">
      {/* LEFT SIDEBAR: B2-v1.4 Cream Crown + Deep Midnight Slate HUD (STRICTLY PUBLIC INFO ONLY!) */}
      <aside className="display-sidebar">
        <div className="display-brand-top">
          <h1>
            <span>분기점</span>
            <span
              className="mono"
              style={{
                fontSize: 17,
                fontWeight: 800,
                color: '#066E50',
                background: '#E6F5EF',
                border: '1px solid #9CD6BF',
                padding: '4px 10px',
                borderRadius: 9,
              }}
            >
              #{view.roomCode}
            </span>
          </h1>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background: connected ? '#066E50' : '#C48417',
                  display: 'inline-block',
                }}
              />
              {view.isPractice ? '연습 라운드' : '정규 5라운드'} · {connected ? '실시간' : '재연결'}
            </span>
            <button
              className="btn btn-sm btn-outline"
              style={{ padding: '4px 10px', minHeight: 32 }}
              onClick={() => {
                const next = !muted;
                soundEngine.setMuted(next);
                setMuted(next);
              }}
              aria-label="소리 켜기/끄기"
            >
              <SoundIcon size={16} muted={muted} />
            </button>
          </div>
        </div>

        <div className="display-hud-body">
          {/* Recessed Round & Countdown Gauges */}
          <div className="hud-gauge-grid">
            <div className="hud-gauge">
              <div className="hud-gauge-label">
                <FlagIcon size={15} color="#9FB0C2" />
                <span>라운드</span>
              </div>
              <div className="hud-big-num">
                {view.round}
                <span style={{ fontSize: 19, color: '#7D92A8', fontWeight: 700 }}>/{view.totalRounds}</span>
              </div>
            </div>

            <div
              className="hud-gauge"
              style={
                isUrgent
                  ? { borderColor: 'rgba(240, 168, 180, 0.55)', background: 'rgba(197, 40, 64, 0.20)' }
                  : undefined
              }
            >
              <div className="hud-gauge-label">
                <ClockIcon size={15} color={isUrgent ? '#F7B3BE' : '#9FB0C2'} />
                <span>{view.paused ? '일시정지' : '남은 시간'}</span>
              </div>
              <div className="hud-big-num" style={{ color: isUrgent ? '#FFD5DC' : '#FFFFFF' }}>
                {formatClock(view.timerRemainingSec)}
              </div>
            </div>
          </div>

          {/* 4-Step Round Progress Stepper */}
          {view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF' && (
            <div className="hud-phase-stepper" aria-label="라운드 진행 단계">
              {STEP_ITEMS.map((st) => {
                const cls =
                  phaseMeta.stepIndex === st.idx
                    ? 'is-active'
                    : phaseMeta.stepIndex > st.idx
                      ? 'is-done'
                      : '';
                return (
                  <div key={st.idx} className={`hud-step-dot ${cls}`}>
                    {st.idx}. {st.label}
                  </div>
                );
              })}
            </div>
          )}

          {/* Active Phase Tactile Pill */}
          <div className={`hud-phase-pill ${phaseMeta.cls}`}>
            {phaseMeta.text}
            {view.hotspotActive ? ' · 핫스팟' : ''}
          </div>

          {/* Public Event Feed — STRICTLY ZERO private prices or secret deals */}
          <div className="hud-event-feed">
            <div style={{ fontSize: 12.5, fontWeight: 800, color: '#A7B8C9', letterSpacing: '0.02em' }}>
              {view.phase === 'RESOLVE' ? '공개 운행 결과 (거래액 비공개)' : '공개 현황'}
            </div>

            {view.phase === 'RESOLVE' && view.lastResolution ? (
              view.lastResolution.publicEvents.slice(0, 4).map((ev) => (
                <div key={ev.id} className="hud-event-item fx-float-in">
                  <span
                    className="hud-event-bar"
                    style={{
                      background:
                        ev.kind === 'delivery'
                          ? '#E0A42E'
                          : ev.kind === 'pass'
                            ? '#10B981'
                            : ev.kind === 'blocked'
                              ? '#F43F5E'
                              : '#60A5FA',
                    }}
                  />
                  <span style={{ fontWeight: 600 }}>{ev.text}</span>
                </div>
              ))
            ) : view.publicPostings.length > 0 ? (
              view.publicPostings.slice(0, 5).map((p) => {
                const reqTrain = view.trains.find((t) => t.id === p.requesterTrainId);
                const edge = view.map.edges[p.edgeId];
                const loc = edge?.bridgeName ?? `${view.map.stations[edge?.from ?? '']?.code ?? ''} 구간`;
                return (
                  <div key={p.id} className="hud-event-item fx-float-in">
                    <span className="hud-event-bar" style={{ background: '#E0A42E' }} />
                    <span>
                      <strong style={{ color: '#FCE49C' }}>{reqTrain?.numberLabel}호</strong> {loc} 공개 요청{' '}
                      <strong className="mono">{p.price}C</strong>
                    </span>
                  </div>
                );
              })
            ) : (
              <div style={{ fontSize: 14, color: '#B4C3D2', lineHeight: 1.55, padding: '4px 2px' }}>
                {view.phase === 'QUIZ'
                  ? '각자 스마트폰에서 최대 3문항 퀴즈에 도전 중이에요.'
                  : view.phase === 'NEGOTIATE'
                    ? '선로를 눌러 공개 요청을 걸거나 1:1 협상을 진행 중이에요.'
                    : view.phase === 'FINALIZE'
                      ? '최종 3구간 경로와 단 1장의 통행표를 확정하세요.'
                      : '학생들의 QR 입장을 기다리고 있어요.'}
              </div>
            )}
          </div>

          {/* Scoreboard Compact Snapshot on Resolve/Debrief */}
          {(view.phase === 'RESOLVE' || view.phase === 'DEBRIEF') && view.leaderboard.length > 0 && (
            <div style={{ borderTop: '1px solid var(--junction-hud-border)', paddingTop: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: '#A7B8C9', marginBottom: 8 }}>
                현재 순위 TOP 4
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {view.leaderboard.slice(0, 4).map((row) => (
                  <div
                    key={row.trainId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 14,
                      padding: '6px 10px',
                      borderRadius: 9,
                      background: row.rank === 1 ? 'rgba(224, 164, 46, 0.16)' : 'rgba(255, 255, 255, 0.06)',
                      border: row.rank === 1 ? '1px solid rgba(224, 164, 46, 0.35)' : '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ color: '#F2C96B', fontWeight: 800, minWidth: 26 }}>
                        {row.rank}위
                      </span>
                      <span className="train-swatch" style={{ background: row.color }} />
                      <strong>{row.numberLabel}호</strong>
                      <span style={{ color: '#CBD5E1', fontSize: 13 }}>{row.displayName}</span>
                    </span>
                    <span className="mono" style={{ fontWeight: 800, color: '#FFFFFF' }}>{row.score}점</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* B2-v1.4 Verified Map Legend */}
          <div className="display-legend">
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true">
                <line x1="3" y1="6" x2="31" y2="6" stroke="#788DA3" strokeWidth="8" strokeLinecap="round" />
                <line x1="3" y1="6" x2="31" y2="6" stroke="#E7EEF5" strokeWidth="3.5" strokeLinecap="round" />
              </svg>
              <span>공용선 (무료)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true">
                <line x1="3" y1="6" x2="11" y2="6" stroke="#2154B3" strokeWidth="6.5" strokeLinecap="round" />
                <line x1="13" y1="6" x2="21" y2="6" stroke="#BF2E3A" strokeWidth="6.5" strokeLinecap="round" />
                <line x1="23" y1="6" x2="31" y2="6" stroke="#0A6E52" strokeWidth="6.5" strokeLinecap="round" />
              </svg>
              <span>개인 선로 · 통행표 필요</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <span
                style={{
                  width: 34,
                  height: 13,
                  borderRadius: 5,
                  background: '#FEF7D4',
                  border: '2px dashed #D4961A',
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>광장 포위 · 참여자 무료</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <span
                style={{
                  width: 34,
                  height: 13,
                  borderRadius: 99,
                  background: '#FDF3D4',
                  border: '1.8px solid #C48417',
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>공개 요청 팻말</span>
            </div>
            <div style={{ marginTop: 6 }}>
              <button
                className="btn btn-sm btn-ghost-dark"
                style={{ width: '100%' }}
                onClick={onExit}
              >
                전광판 나가기
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT STAGE: Lobby QR / Live 2.5D Transit Board / Celebratory Trophy Debrief */}
      <main className="display-main-board">
        {view.phase === 'LOBBY' ? (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 36 }}>
            <div
              className="card"
              style={{
                maxWidth: 880,
                width: '100%',
                padding: 36,
                display: 'grid',
                gridTemplateColumns: '270px 1fr',
                gap: 34,
                alignItems: 'center',
              }}
            >
              <div
                className="ticket-card"
                style={{ textAlign: 'center', padding: 20, background: '#FAF6EC' }}
              >
                {qrUrl ? (
                  <img
                    src={qrUrl}
                    alt="학생 입장 QR"
                    style={{ width: 214, height: 214, display: 'block', margin: '0 auto', borderRadius: 10 }}
                  />
                ) : (
                  <div style={{ width: 214, height: 214, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
                    QR 생성 중
                  </div>
                )}
                <div style={{ marginTop: 14, fontSize: 13.5, color: 'var(--ink-secondary)', fontWeight: 700 }}>
                  교실 입장 방 코드
                </div>
                <div
                  className="mono"
                  style={{ fontSize: 40, fontWeight: 900, letterSpacing: '0.09em', color: '#066E50', lineHeight: 1.15, marginTop: 4 }}
                >
                  {view.roomCode}
                </div>
              </div>

              <div style={{ display: 'grid', gap: 14 }}>
                <div>
                  <span className="badge badge-green">교실 입장 대기 중</span>
                  <h2 style={{ margin: '12px 0 8px', fontSize: 30, fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1.2 }}>
                    스마트폰으로 QR을 찍고 입장하세요
                  </h2>
                  <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 16 }}>
                    적용 문제팩: <strong style={{ color: 'var(--ink-primary)' }}>{view.csvPackName}</strong> ({view.csvQuestionCount}문항)
                  </p>
                </div>

                <div style={{ borderTop: '1.5px dashed var(--border-strong)', paddingTop: 16 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)', marginBottom: 10 }}>
                    현재 입장 열차 · 학생 ({view.trains.length > 0 ? `${view.trains.length}대` : '교사 시작 대기'})
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
                    {view.trains.length === 0 ? (
                      <span style={{ color: 'var(--ink-muted)', fontSize: 15, lineHeight: 1.55 }}>
                        교사 제어 화면에서 참가자 확인 후 게임을 시작하면 열차와 노선이 자동 배정됩니다.
                      </span>
                    ) : (
                      view.trains.map((t) => (
                        <span key={t.id} className="badge badge-slate" style={{ padding: '6px 12px', fontSize: 13.5 }}>
                          <EmblemGlyph shape={t.emblem} color={t.color} size={14} />
                          <strong>{t.numberLabel}호</strong> {t.displayName}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : view.phase === 'DEBRIEF' ? (
          <div style={{ flex: 1, overflowY: 'auto', padding: 32, display: 'grid', gap: 24 }}>
            <div className="card card-pad" style={{ display: 'grid', gap: 20 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 18 }}>
                <img
                  src="./assets/junction-trophy.jpg"
                  alt="분기점 우승 브라스 기관차 트로피"
                  style={{
                    width: 84,
                    height: 84,
                    borderRadius: 16,
                    objectFit: 'cover',
                    border: '2px solid #E0A42E',
                    boxShadow: '0 6px 18px rgba(196, 132, 23, 0.22)',
                  }}
                />
                <div>
                  <span className="badge badge-amber">
                    <TrophyIcon size={14} color="#6A4205" /> 최종 결산
                  </span>
                  <h2 style={{ margin: '8px 0 2px', fontSize: 28, fontWeight: 900, letterSpacing: '-0.03em' }}>
                    최종 순위 발표
                  </h2>
                  <p style={{ margin: 0, fontSize: 14.5, color: 'var(--ink-secondary)' }}>
                    배송 완료(+4점) · 통행 기여(+1점) · 잔여 크레딧 보너스가 모두 합산된 결과예요.
                  </p>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                {view.leaderboard.map((row) => (
                  <div
                    key={row.trainId}
                    className="ticket-card"
                    style={{
                      padding: 18,
                      background:
                        row.rank === 1
                          ? 'linear-gradient(180deg, #FFFCEB 0%, #FDF2CC 100%)'
                          : 'var(--surface-card)',
                      borderColor: row.rank === 1 ? '#D8961C' : 'var(--border-light)',
                      borderWidth: row.rank === 1 ? 2 : 1.5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className={`badge ${row.rank === 1 ? 'badge-amber' : 'badge-dark'}`}>
                        {row.rank}위
                      </span>
                      <span className="mono" style={{ fontSize: 25, fontWeight: 900, color: '#066E50' }}>
                        {row.score}점
                      </span>
                    </div>
                    <div style={{ marginTop: 12, fontSize: 18, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 9 }}>
                      <span className="train-swatch" style={{ background: row.color, width: 16, height: 16 }} />
                      {row.numberLabel}호 {row.displayName}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13.5, color: 'var(--ink-secondary)', fontWeight: 500 }}>
                      배송 {row.deliveriesCompleted}건 · 통행 기여 {row.passContributionsCount}회 · 잔여 +{row.finalCreditBonus}점
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Post-game Classroom Quiz Debrief (Top Missed Questions) */}
            <div className="card card-pad">
              <h3 style={{ margin: '0 0 14px', fontSize: 21, fontWeight: 900, letterSpacing: '-0.02em' }}>
                수업 복기 — 오답률이 높았던 교과 문항 TOP {view.topMissedQuestions.length}
              </h3>
              {view.topMissedQuestions.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)', margin: 0, fontSize: 15 }}>제출된 퀴즈 기록이 아직 없어요.</p>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {view.topMissedQuestions.map((q, idx) => (
                    <div
                      key={q.questionId}
                      style={{
                        padding: 16,
                        borderRadius: 14,
                        background: 'var(--surface-ticket)',
                        border: '1.5px solid var(--border-light)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <strong style={{ fontSize: 16.5, lineHeight: 1.45 }}>
                          {idx + 1}. {q.question}
                        </strong>
                        <span className="badge badge-red">오답률 {q.wrongRate}% ({q.wrongCount}/{q.attempts})</span>
                      </div>
                      <div style={{ marginTop: 8, fontSize: 15, color: '#066E50', fontWeight: 800 }}>
                        정답: {q.answer}
                      </div>
                      {q.explanation && (
                        <div style={{ marginTop: 5, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                          해설: {q.explanation}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <TransitBoardCanvas board={view} defaultTilted />
        )}
      </main>
    </div>
  );
};
