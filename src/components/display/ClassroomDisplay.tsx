import React, { useEffect, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import {
  ClockIcon,
  EmblemGlyph,
  FlagIcon,
  SoundIcon,
  TrainIcon,
} from '../icons/GameIcons.js';

interface ClassroomDisplayProps {
  roomCode: string;
  onExit: () => void;
}

const PHASE_LABELS: Record<PublicBoardView['phase'], { text: string; cls: string }> = {
  LOBBY: { text: '입장 대기 중', cls: '' },
  PRACTICE_INTRO: { text: '연습 준비', cls: 'phase-quiz' },
  QUIZ: { text: '① 퀴즈 도전', cls: 'phase-quiz' },
  NEGOTIATE: { text: '② 협상 · 선로 예약', cls: '' },
  FINALIZE: { text: '③ 최종 경로 · 통행표', cls: 'phase-finalize' },
  RESOLVE: { text: '④ 운행 정산', cls: 'phase-resolve' },
  DEBRIEF: { text: '최종 결산 · 복기', cls: 'phase-resolve' },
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

  useEffect(() => {
    if (view?.phase !== 'LOBBY' || qrUrl) return;
    const base = window.location.origin;
    fetch(`/api/rooms/${roomCode}/qr?baseUrl=${encodeURIComponent(base)}`)
      .then((r) => r.json())
      .then((d: { ok?: boolean; dataUrl?: string }) => {
        if (d.ok && d.dataUrl) setQrUrl(d.dataUrl);
      })
      .catch(() => {});
  }, [roomCode, view?.phase, qrUrl]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card card-pad" style={{ maxWidth: 420, textAlign: 'center' }}>
          <h2>전광판 연결 실패</h2>
          <p style={{ color: '#475569' }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>교실 전광판 연결 중... (방 코드 {roomCode})</div>
      </div>
    );
  }

  const phaseMeta = PHASE_LABELS[view.phase];

  return (
    <div className="display-shell">
      {/* LEFT SIDEBAR: B2-v1.4 Ivory Top + Deep Slate HUD (STRICTLY PUBLIC INFO ONLY!) */}
      <aside className="display-sidebar">
        <div className="display-brand-top">
          <h1>
            <span>분기점</span>
            <span className="mono" style={{ fontSize: 16, fontWeight: 800, color: '#047857' }}>
              #{view.roomCode}
            </span>
          </h1>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, fontSize: 12, color: '#475569' }}>
            <span>{view.isPractice ? '연습 라운드' : '정규 5라운드'} · {connected ? '실시간 연결' : '재연결 중'}</span>
            <button
              className="btn btn-sm btn-outline"
              style={{ padding: '4px 8px' }}
              onClick={() => {
                const next = !muted;
                soundEngine.setMuted(next);
                setMuted(next);
              }}
              aria-label="소리 켜기/끄기"
            >
              <SoundIcon size={15} muted={muted} />
            </button>
          </div>
        </div>

        <div className="display-hud-body">
          {/* Round & Countdown */}
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="hud-metric-row">
              <FlagIcon size={24} color="#CBD5E1" />
              <div>
                <div style={{ fontSize: 12, color: '#94A3B8', fontWeight: 700 }}>라운드</div>
                <div className="hud-big-num">
                  {view.round} <span style={{ fontSize: 20, color: '#94A3B8' }}>/ {view.totalRounds}</span>
                </div>
              </div>
            </div>

            <div className="hud-metric-row">
              <ClockIcon size={24} color={view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' ? '#FB7185' : '#CBD5E1'} />
              <div>
                <div style={{ fontSize: 12, color: '#94A3B8', fontWeight: 700 }}>
                  {view.paused ? '일시정지됨' : '남은 시간'}
                </div>
                <div
                  className="hud-big-num"
                  style={{ color: view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' ? '#FDA4AF' : '#FFF' }}
                >
                  {formatClock(view.timerRemainingSec)}
                </div>
              </div>
            </div>
          </div>

          {/* Phase Pill */}
          <div className={`hud-phase-pill ${phaseMeta.cls}`}>
            {phaseMeta.text}
            {view.hotspotActive ? ' · 핫스팟' : ''}
          </div>

          {/* Public Event Feed — STRICTLY ZERO private prices or secret deals */}
          <div className="hud-event-feed" style={{ minHeight: 0, overflowY: 'auto' }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#94A3B8', letterSpacing: '0.04em' }}>
              {view.phase === 'RESOLVE' ? '공개 운행 결과 (거래액 비공개)' : '공개 현황'}
            </div>

            {view.phase === 'RESOLVE' && view.lastResolution ? (
              view.lastResolution.publicEvents.slice(0, 5).map((ev) => (
                <div key={ev.id} className="hud-event-item" style={{ padding: '6px 9px', fontSize: 12 }}>
                  <span
                    className="hud-event-bar"
                    style={{
                      background:
                        ev.kind === 'delivery'
                          ? '#F59E0B'
                          : ev.kind === 'pass'
                            ? '#10B981'
                            : ev.kind === 'blocked'
                              ? '#FB7185'
                              : '#38BDF8',
                    }}
                  />
                  <span>{ev.text}</span>
                </div>
              ))
            ) : view.publicPostings.length > 0 ? (
              view.publicPostings.slice(0, 5).map((p) => {
                const reqTrain = view.trains.find((t) => t.id === p.requesterTrainId);
                const edge = view.map.edges[p.edgeId];
                const loc = edge?.bridgeName ?? `${view.map.stations[edge?.from ?? '']?.code ?? ''} 구간`;
                return (
                  <div key={p.id} className="hud-event-item">
                    <span className="hud-event-bar" style={{ background: '#F59E0B' }} />
                    <span>
                      <strong>{reqTrain?.numberLabel}호</strong> {loc} 공개 요청 {p.price}C
                    </span>
                  </div>
                );
              })
            ) : (
              <div style={{ fontSize: 12.5, color: '#94A3B8', lineHeight: 1.5 }}>
                {view.phase === 'QUIZ'
                  ? '각자 스마트폰에서 최대 3문항 퀴즈에 도전 중이에요.'
                  : view.phase === 'NEGOTIATE'
                    ? '선로를 눌러 공개 요청을 걸거나 1:1 협상을 진행 중이에요.'
                    : view.phase === 'FINALIZE'
                      ? '최종 3구간 경로와 단 1장의 통행표를 확정하세요!'
                      : '학생들의 QR 입장을 기다리고 있어요.'}
              </div>
            )}
          </div>

          {/* Scoreboard Compact Snapshot on Resolve/Debrief */}
          {(view.phase === 'RESOLVE' || view.phase === 'DEBRIEF') && view.leaderboard.length > 0 && (
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8', marginBottom: 5 }}>
                현재 순위 TOP 4
              </div>
              <div style={{ display: 'grid', gap: 4 }}>
                {view.leaderboard.slice(0, 4).map((row) => (
                  <div
                    key={row.trainId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 12.5,
                      padding: '3px 8px',
                      borderRadius: 7,
                      background: 'rgba(255,255,255,0.06)',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span className="mono" style={{ color: '#FDE68A', fontWeight: 800 }}>{row.rank}위</span>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 3,
                          background: row.color,
                          display: 'inline-block',
                        }}
                      />
                      <strong>{row.numberLabel}호</strong>
                      <span style={{ color: '#CBD5E1', fontSize: 11.5 }}>{row.displayName}</span>
                    </span>
                    <span className="mono" style={{ fontWeight: 800, color: '#FFF' }}>{row.score}점</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* B2-v1.4 Verified Map Legend */}
          <div className="display-legend">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <svg width="30" height="10" viewBox="0 0 30 10">
                <line x1="2" y1="5" x2="28" y2="5" stroke="#94A3B8" strokeWidth="7" strokeLinecap="round" />
                <line x1="2" y1="5" x2="28" y2="5" stroke="#E2E8F0" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <span>공용선 (무료)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <svg width="30" height="10" viewBox="0 0 30 10">
                <line x1="2" y1="5" x2="10" y2="5" stroke="#2563EB" strokeWidth="6" strokeLinecap="round" />
                <line x1="12" y1="5" x2="19" y2="5" stroke="#DC2626" strokeWidth="6" strokeLinecap="round" />
                <line x1="21" y1="5" x2="28" y2="5" stroke="#10B981" strokeWidth="6" strokeLinecap="round" />
              </svg>
              <span>개인 선로 · 통행표 필요</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 30,
                  height: 12,
                  borderRadius: 4,
                  background: '#FEF9C3',
                  border: '1.8px dashed #EAB308',
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>광장 포위 (참여자 무료)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 30,
                  height: 12,
                  borderRadius: 99,
                  background: '#FEF3C7',
                  border: '1.5px solid #D97706',
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>공개 요청 팻말</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <button
                className="btn btn-sm btn-outline"
                style={{ width: '100%', background: 'transparent', color: '#CBD5E1', borderColor: 'rgba(255,255,255,0.22)' }}
                onClick={onExit}
              >
                전광판 나가기
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT 74% STAGE: Lobby QR / Live B2-v1.4 Transit Board / Final Debrief */}
      <main className="display-main-board">
        {view.phase === 'LOBBY' ? (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 32 }}>
            <div className="card" style={{ maxWidth: 820, width: '100%', padding: 32, display: 'grid', gridTemplateColumns: '240px 1fr', gap: 28, alignItems: 'center' }}>
              <div style={{ textAlign: 'center', padding: 16, borderRadius: 16, background: '#FAF8F4', border: '1.5px solid #E2DCD0' }}>
                {qrUrl ? (
                  <img src={qrUrl} alt="학생 입장 QR" style={{ width: 200, height: 200, display: 'block', margin: '0 auto' }} />
                ) : (
                  <div style={{ width: 200, height: 200, display: 'grid', placeItems: 'center' }}>QR 생성 중</div>
                )}
                <div style={{ marginTop: 10, fontSize: 12.5, color: '#475569', fontWeight: 700 }}>방 코드</div>
                <div className="mono" style={{ fontSize: 32, fontWeight: 900, letterSpacing: '0.08em', color: '#047857' }}>
                  {view.roomCode}
                </div>
              </div>
              <div>
                <span className="badge badge-green">교실 입장 대기 중</span>
                <h2 style={{ margin: '10px 0 6px', fontSize: 28, fontWeight: 900 }}>
                  스마트폰으로 QR을 찍고 입장하세요!
                </h2>
                <p style={{ margin: '0 0 18px', color: '#475569', fontSize: 15 }}>
                  문제팩: <strong>{view.csvPackName}</strong> ({view.csvQuestionCount}문항)
                </p>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#1E293B', marginBottom: 8 }}>
                  현재 입장 열차/학생 ({view.trains.length > 0 ? view.trains.length : '교사 시작 대기'})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {view.trains.length === 0 ? (
                    <span style={{ color: '#64748B', fontSize: 14 }}>
                      교사 제어 화면에서 참가자 확인 후 게임을 시작하면 열차가 자동 배정됩니다.
                    </span>
                  ) : (
                    view.trains.map((t) => (
                      <span key={t.id} className="badge badge-slate">
                        <EmblemGlyph shape={t.emblem} color={t.color} />
                        {t.numberLabel}호 {t.displayName}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : view.phase === 'DEBRIEF' ? (
          <div style={{ flex: 1, overflowY: 'auto', padding: 28, display: 'grid', gap: 20 }}>
            <div className="card card-pad">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <TrainIcon size={26} color="#047857" />
                <h2 style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>최종 순위 발표</h2>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                {view.leaderboard.map((row) => (
                  <div
                    key={row.trainId}
                    style={{
                      padding: 16,
                      borderRadius: 14,
                      background: row.rank === 1 ? '#FEF9C3' : '#FAF8F4',
                      border: row.rank === 1 ? '2px solid #EAB308' : '1px solid #E2DCD0',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="badge badge-dark">{row.rank}위</span>
                      <span className="mono" style={{ fontSize: 22, fontWeight: 900, color: '#047857' }}>
                        {row.score}점
                      </span>
                    </div>
                    <div style={{ marginTop: 10, fontSize: 17, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 12, height: 12, borderRadius: 4, background: row.color }} />
                      {row.numberLabel}호 {row.displayName}
                    </div>
                    <div style={{ marginTop: 6, fontSize: 12.5, color: '#475569' }}>
                      배송 {row.deliveriesCompleted}건 · 통행 기여 {row.passContributionsCount}회 · 잔여 크레딧 +{row.finalCreditBonus}점
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Post-game Classroom Quiz Debrief (Top Missed Questions) */}
            <div className="card card-pad">
              <h3 style={{ margin: '0 0 12px', fontSize: 19, fontWeight: 900 }}>
                수업 복기 — 오답률이 높았던 교과 문항 TOP {view.topMissedQuestions.length}
              </h3>
              {view.topMissedQuestions.length === 0 ? (
                <p style={{ color: '#64748B', margin: 0 }}>제출된 퀴즈 기록이 아직 없어요.</p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {view.topMissedQuestions.map((q, idx) => (
                    <div
                      key={q.questionId}
                      style={{
                        padding: 14,
                        borderRadius: 12,
                        background: '#FAF8F4',
                        border: '1px solid #E2DCD0',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 15 }}>
                          {idx + 1}. {q.question}
                        </strong>
                        <span className="badge badge-red">오답률 {q.wrongRate}% ({q.wrongCount}/{q.attempts})</span>
                      </div>
                      <div style={{ marginTop: 6, fontSize: 13.5, color: '#047857', fontWeight: 800 }}>
                        정답: {q.answer}
                      </div>
                      {q.explanation && (
                        <div style={{ marginTop: 4, fontSize: 13, color: '#475569' }}>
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
          <TransitBoardCanvas board={view} />
        )}
      </main>
    </div>
  );
};
