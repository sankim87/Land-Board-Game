import React, { useState } from 'react';
import type { PairingMode, TeacherControlView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import {
  resetTransportModeCache,
  transportModeLabel,
} from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import {
  ArrowRightIcon,
  BookIcon,
  ClockIcon,
  SoundIcon,
} from '../icons/GameIcons.js';
import { TUTORIAL_STEP_BEATS, TUTORIAL_STEP_COUNT } from '../tutorial/GuidedTutorial.js';
import { CsvUploadModal } from './CsvUploadModal.js';
import '../junction/junction-polish.css';

interface TeacherConsoleProps {
  roomCode: string;
  hostToken: string;
  onOpenDisplayWindow: (roomCode: string) => void;
  onOpenTutorial: () => void;
  onExit: () => void;
}

const PHASE_NAMES_KR: Record<string, string> = {
  LOBBY: '입장 대기',
  PRACTICE_INTRO: '연습 준비',
  QUIZ: '1단계 · 퀴즈',
  NEGOTIATE: '2단계 · 협상',
  FINALIZE: '3단계 · 최종 확정',
  RESOLVE: '4단계 · 운행 정산',
  DEBRIEF: '최종 결산',
};

export const TeacherConsole: React.FC<TeacherConsoleProps> = ({
  roomCode,
  hostToken,
  onOpenDisplayWindow,
  onOpenTutorial,
  onExit,
}) => {
  const { view, connected, error, toast, transportMode, usageBytes, send, retryConnection } =
    useRoomConnection<TeacherControlView>({
      roomCode,
      role: 'teacher',
      hostToken,
    });

  const [csvOpen, setCsvOpen] = useState(false);
  const { joinUrl: studentUrl, dataUrl: qrDataUrl } = useRoomJoinQr(roomCode, 240);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [adjustReason, setAdjustReason] = useState('');
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [confirmLobbyKickId, setConfirmLobbyKickId] = useState<string | null>(null);
  const [confirmReturnLobby, setConfirmReturnLobby] = useState(false);
  const [revealedPinId, setRevealedPinId] = useState<string | null>(null);

  if (error) {
    const isDuplicateTab = error.includes('다른 탭') || error.includes('진행 중');
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div
          className="card card-pad"
          style={{ maxWidth: 460, textAlign: 'center', display: 'grid', gap: 14 }}
        >
          <h2 style={{ margin: 0, fontSize: 22 }}>
            {isDuplicateTab ? '다른 탭에서 교사 콘솔이 열려 있어요' : '교사 세션 오류'}
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15, lineHeight: 1.55 }}>
            {error}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              className="btn btn-agree"
              onClick={() => {
                resetTransportModeCache();
                retryConnection();
              }}
            >
              다시 연결 시도
            </button>
            <button className="btn btn-dark" onClick={onExit}>
              처음으로
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--ink-secondary)' }}>
          교사 제어 화면 불러오는 중...
        </div>
      </div>
    );
  }

  const pub = view.publicBoard;
  const usageMb = usageBytes !== null ? (usageBytes / (1024 * 1024)).toFixed(2) : null;
  const isPairPreview =
    pub.pairingMode === 'pair' || (pub.pairingMode === 'auto' && view.participants.length >= 16);

  const tutSync = pub.tutorialSync ?? { active: false, stepIdx: 0, beatIdx: 0 };
  const currentMaxBeat = Math.max(
    0,
    (TUTORIAL_STEP_BEATS[Math.min(TUTORIAL_STEP_COUNT - 1, tutSync.stepIdx)] ?? 1) - 1,
  );
  const startDisplayBriefing = () => {
    soundEngine.playClick();
    send('teacher:setTutorialSync', { active: true, stepIdx: 0, beatIdx: 0 });
  };
  const stopDisplayBriefing = () => {
    soundEngine.playClick();
    send('teacher:setTutorialSync', { active: false });
  };
  const stepBriefingNext = () => {
    soundEngine.playClick();
    if (tutSync.beatIdx < currentMaxBeat) {
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: tutSync.stepIdx,
        beatIdx: tutSync.beatIdx + 1,
      });
    } else if (tutSync.stepIdx < TUTORIAL_STEP_COUNT - 1) {
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: tutSync.stepIdx + 1,
        beatIdx: 0,
      });
    } else {
      send('teacher:setTutorialSync', { active: false });
    }
  };
  const stepBriefingPrev = () => {
    soundEngine.playClick();
    if (tutSync.beatIdx > 0) {
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: tutSync.stepIdx,
        beatIdx: tutSync.beatIdx - 1,
      });
    } else if (tutSync.stepIdx > 0) {
      const prevStep = tutSync.stepIdx - 1;
      const prevLastBeat = Math.max(0, (TUTORIAL_STEP_BEATS[prevStep] ?? 1) - 1);
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: prevStep,
        beatIdx: prevLastBeat,
      });
    }
  };

  return (
    <div className="lbg-stage">
      {/* B-7: Prominent LOCAL mode warning banner */}
      {transportMode === 'LOCAL' && (
        <div className="local-mode-banner" role="alert">
          <span>
            ⚠️ <strong>한 기기 체험 모드(LOCAL)</strong>로 실행 중이에요. 다른 학생 스마트폰과 연결되지 않습니다.
          </span>
          <button
            type="button"
            className="btn btn-sm btn-dark"
            onClick={() => {
              resetTransportModeCache();
              retryConnection();
            }}
          >
            다시 연결 시도
          </button>
        </div>
      )}

      {/* CALM EDITORIAL TOP BAR */}
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name">분기점 교사 콘솔</span>
          <span className="badge badge-amber mono">#{pub.roomCode}</span>
          <span
            className={`badge ${connected && transportMode === 'FIREBASE' ? 'badge-green' : 'badge-slate'}`}
            title={
              transportMode === 'FIREBASE'
                ? '교사 브라우저가 게임 서버 역할을 합니다. 수업 중에는 이 탭을 열어 두세요.'
                : undefined
            }
          >
            {view.participants.length}명 ·{' '}
            {connected
              ? transportMode
                ? transportModeLabel(transportMode)
                : '연결됨'
              : '재연결'}
          </span>
          {view.csvStats.questionReuseActive && (
            <span
              className="badge badge-amber"
              title="문제팩 문항 수가 부족해 라운드 간 일부 문항이 재사용되고 있어요."
            >
              문항 재사용 중
            </span>
          )}
          {transportMode === 'FIREBASE' && usageMb !== null && (
            <span
              className="badge badge-slate mono"
              title="Firebase Spark 무료 요금제 하루 다운로드 한도(360MB) 대비 추정 사용량"
            >
              {usageMb}MB
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-sm btn-agree" onClick={() => onOpenDisplayWindow(roomCode)}>
            3D 전광판 열기 ↗
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tutSync.active ? 'btn-amber' : 'btn-outline'}`}
            onClick={tutSync.active ? stopDisplayBriefing : startDisplayBriefing}
            title="전광판에 학생과 함께 보는 모션 규칙 브리핑을 켜거나 스킵합니다"
          >
            {tutSync.active ? '전광판 브리핑 스킵' : '📺 전광판 브리핑'}
          </button>
          <button className="btn btn-sm btn-outline" onClick={() => window.open(studentUrl, '_blank')}>
            학생 폰 ↗
          </button>
          <button className="btn btn-sm btn-ghost" onClick={onOpenTutorial}>
            <BookIcon size={15} /> 규칙 · Q&A
          </button>
          <button
            className="btn btn-sm btn-outline"
            style={{ padding: '5px 9px', minHeight: 34 }}
            aria-label="소리 켜기/끄기"
            onClick={() => {
              const next = !muted;
              soundEngine.setMuted(next);
              setMuted(next);
            }}
          >
            <SoundIcon size={15} muted={muted} />
          </button>
          <button className="btn btn-sm btn-ghost" onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      <div className="teacher-shell">
        {/* LIVE CLASSROOM DISPLAY BRIEFING REMOTE (visible whenever active) */}
        {tutSync.active && (
          <div className="briefing-remote-bar fx-float-in" role="region" aria-label="전광판 규칙 브리핑 리모컨">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge badge-amber">전광판 브리핑 송출 중</span>
              <strong style={{ color: '#FFFFFF', fontSize: 14.5 }}>
                장면 {tutSync.stepIdx + 1}/{TUTORIAL_STEP_COUNT} · 문장 {tutSync.beatIdx + 1}/
                {currentMaxBeat + 1}
              </strong>
              <span style={{ fontSize: 12.5, color: '#CBD5E1' }}>
                학생들과 전광판을 함께 보며 문장 단위로 넘겨주세요
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost-dark"
                disabled={tutSync.stepIdx === 0 && tutSync.beatIdx === 0}
                onClick={stepBriefingPrev}
              >
                ◀ 이전
              </button>
              <button type="button" className="btn btn-sm btn-agree" onClick={stepBriefingNext}>
                {tutSync.beatIdx < currentMaxBeat ? '다음 문장 ▶' : '다음 장면 ▶'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
                onClick={stopDisplayBriefing}
              >
                브리핑 스킵 (닫기)
              </button>
            </div>
          </div>
        )}

        {/* LOBBY CONFIGURATION OR LIVE GAME CONTROLS */}
        {pub.phase === 'LOBBY' ? (
          <div className="teacher-layout">
            <div style={{ display: 'grid', gap: 20 }}>
              {/* Step 1: CSV & Pairing Setup */}
              <div className="card card-pad" style={{ display: 'grid', gap: 18 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900, letterSpacing: '-0.02em' }}>
                  1. 수업 설정 및 문제팩
                </h2>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '15px 18px',
                    borderRadius: 14,
                    background: 'var(--surface-ticket)',
                    border: '1.5px solid var(--border-light)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--ink-muted)', fontWeight: 700 }}>
                      적용된 CSV 문제팩
                    </div>
                    <div style={{ fontSize: 16.5, fontWeight: 800, marginTop: 3, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span>
                        {view.csvStats.packName} ({view.csvStats.totalQuestions}문항)
                      </span>
                      {view.csvStats.totalQuestions < 30 && (
                        <span className="badge badge-amber">30문항 미만 · 재사용 가능</span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <a
                      href="./templates/junction-quiz-template.csv"
                      download="분기점-퀴즈-양식.csv"
                      className="btn btn-sm btn-outline"
                    >
                      ⬇ 양식 CSV 다운로드
                    </a>
                    <button className="btn btn-sm btn-dark" onClick={() => setCsvOpen(true)}>
                      CSV 업로드 / 변경
                    </button>
                  </div>
                </div>

                {/* Synced Classroom Display Joint Briefing Card */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '13px 16px',
                    borderRadius: 14,
                    background: tutSync.active ? '#E8F6EF' : '#F8FAFC',
                    border: `1.5px solid ${tutSync.active ? '#8AD0B7' : 'var(--border-light)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-primary)' }}>
                      📺 전광판 합동 규칙 브리핑 (선택 · 언제든 스킵 가능)
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                      처음 하는 반이라면 게임 시작 전 전광판에 모션 가이드를 띄워 한 문장씩 함께 볼 수 있어요.
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${tutSync.active ? 'btn-amber' : 'btn-agree'}`}
                    onClick={tutSync.active ? stopDisplayBriefing : startDisplayBriefing}
                  >
                    {tutSync.active ? '브리핑 스킵 (닫기)' : '전광판에 브리핑 켜기'}
                  </button>
                </div>

                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                    열차 편성 모드 (최소 2명 시작 · 6~30명 학급 권장)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                    {(
                      [
                        { id: 'auto', title: '자동 권장', sub: '15명 이하 개인 / 16+ 페어' },
                        { id: 'solo', title: '1인 1열차', sub: '전원 개인 열차 운영' },
                        { id: 'pair', title: '2인 1조 페어', sub: '기관사↔역장 교대제' },
                      ] as Array<{ id: PairingMode; title: string; sub: string }>
                    ).map((opt) => {
                      const active = pub.pairingMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          onClick={() => send('teacher:setPairingMode', { mode: opt.id })}
                          style={{
                            padding: '13px 15px',
                            borderRadius: 13,
                            textAlign: 'left',
                            border: active ? '2px solid #066E50' : '1.5px solid var(--border-light)',
                            background: active ? 'var(--accent-emerald-soft)' : '#FFFFFF',
                            boxShadow: active ? '0 3px 0 #8AD0B7' : '0 2px 0 #E0D7C6',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <div style={{ fontWeight: 800, fontSize: 15, color: active ? '#054F39' : 'var(--ink-primary)' }}>
                            {opt.title}
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 4, lineHeight: 1.4 }}>
                            {opt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Step 2: Participants & Start */}
              <div className="card card-pad" style={{ display: 'grid', gap: 16 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900, letterSpacing: '-0.02em' }}>
                      2. 참가자 ({view.participants.length} / 30명)
                    </h2>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 3 }}>
                      {isPairPreview
                        ? '↑/↓ 버튼으로 페어(2인 1조) 짝 순서를 직접 조정할 수 있어요. PIN은 길게 눌러 확인해요.'
                        : 'PIN은 화면 노출 방지를 위해 숨겨져 있어요. 길게 눌러 확인하세요.'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 4 })}>
                      +4 가상 봇
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 10 })}>
                      +10 가상 봇
                    </button>
                  </div>
                </div>

                {view.participants.length === 0 ? (
                  <div
                    style={{
                      padding: 26,
                      textAlign: 'center',
                      color: 'var(--ink-secondary)',
                      background: 'var(--surface-ticket)',
                      border: '1.5px dashed var(--border-strong)',
                      borderRadius: 14,
                      fontSize: 14.5,
                    }}
                  >
                    학생들이 QR을 찍어 입장하거나, 위 <strong>+4 가상 봇</strong> 버튼으로 바로 시뮬레이션할 수 있어요.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 8, maxHeight: 290, overflowY: 'auto', paddingRight: 4 }}>
                    {view.participants.map((p, idx) => {
                      const prev = idx > 0 ? view.participants[idx - 1] : null;
                      const next = idx < view.participants.length - 1 ? view.participants[idx + 1] : null;
                      const isRevealed = revealedPinId === p.id;
                      const pairIdx = Math.floor(idx / 2) + 1;

                      return (
                        <div
                          key={p.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 9,
                            padding: '8px 12px',
                            borderRadius: 11,
                            background: p.isBot ? 'var(--surface-subtle)' : 'var(--accent-emerald-soft)',
                            border: `1px solid ${p.isBot ? 'var(--border-light)' : 'var(--accent-emerald-border)'}`,
                            fontSize: 14,
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            {isPairPreview && (
                              <span className="badge badge-slate mono" style={{ fontSize: 11.5, padding: '2px 7px' }}>
                                {pairIdx}조
                              </span>
                            )}
                            <strong>{p.name}</strong>
                            <button
                              type="button"
                              className="pin-reveal-btn mono"
                              onPointerDown={() => setRevealedPinId(p.id)}
                              onPointerUp={() => setRevealedPinId(null)}
                              onPointerLeave={() => setRevealedPinId(null)}
                              onBlur={() => setRevealedPinId(null)}
                              onKeyDown={(e) => {
                                if (e.key === ' ' || e.key === 'Enter') setRevealedPinId(p.id);
                              }}
                              onKeyUp={() => setRevealedPinId(null)}
                              title="길게 누르면 PIN이 잠시 표시돼요"
                            >
                              PIN {isRevealed ? p.pin : '••••'}
                            </button>
                          </span>

                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{ padding: '2px 7px', minHeight: 28, fontSize: 12 }}
                              disabled={!prev}
                              title="위로 이동"
                              onClick={() =>
                                prev &&
                                send('teacher:swapParticipants', {
                                  playerIdA: p.id,
                                  playerIdB: prev.id,
                                })
                              }
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{ padding: '2px 7px', minHeight: 28, fontSize: 12 }}
                              disabled={!next}
                              title="아래로 이동"
                              onClick={() =>
                                next &&
                                send('teacher:swapParticipants', {
                                  playerIdA: p.id,
                                  playerIdB: next.id,
                                })
                              }
                            >
                              ↓
                            </button>

                            {/* U-1: Two-step confirmation for lobby kick */}
                            {confirmLobbyKickId === p.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger"
                                  style={{ padding: '2px 8px', minHeight: 28, fontSize: 12 }}
                                  onClick={() => {
                                    send('teacher:kickParticipant', { playerId: p.id });
                                    setConfirmLobbyKickId(null);
                                  }}
                                >
                                  퇴장 확인
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  style={{ padding: '2px 6px', minHeight: 28, fontSize: 12 }}
                                  onClick={() => setConfirmLobbyKickId(null)}
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmLobbyKickId(p.id)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: 'var(--accent-crimson)',
                                  fontWeight: 900,
                                  fontSize: 16,
                                  padding: '0 4px',
                                }}
                                title="퇴장"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="cta-row">
                  <button
                    className="btn btn-lg btn-outline"
                    disabled={view.participants.length < 2}
                    onClick={() => send('teacher:startGame', { practice: true })}
                  >
                    연습 1라운드 시작 (점수 미반영)
                  </button>
                  <button
                    className="btn btn-lg btn-agree"
                    disabled={view.participants.length < 2}
                    onClick={() => send('teacher:startGame', { practice: false, totalRounds: 5 })}
                  >
                    본 게임 5라운드 시작
                    <ArrowRightIcon size={17} />
                  </button>
                </div>
              </div>
            </div>

            {/* Right: QR Code & Teacher Tip */}
            <div className="ticket-card" style={{ padding: '26px 26px', textAlign: 'center', display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gap: 12, justifyItems: 'center' }}>
                <h2 className="jx-teacher-qr-title">휴대폰으로 입장하세요</h2>
                <div className="jx-code is-compact" aria-label={`방 코드 ${pub.roomCode}`}>
                  {pub.roomCode.split('').map((d, i) => (
                    <span key={i} className="jx-code-digit mono" style={{ ['--i' as string]: i }}>
                      {d}
                    </span>
                  ))}
                </div>
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="입장 QR"
                  style={{
                    width: 240,
                    height: 240,
                    borderRadius: 18,
                    border: '1.5px solid var(--border-light)',
                    margin: '0 auto',
                    display: 'block',
                    background: '#FFF',
                  }}
                />
              )}
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
                {studentUrl}
              </div>
              <div
                style={{
                  padding: 15,
                  borderRadius: 12,
                  background: '#FFFFFF',
                  border: '1px solid var(--border-light)',
                  textAlign: 'left',
                  fontSize: 13.5,
                  color: 'var(--ink-secondary)',
                  lineHeight: 1.6,
                }}
              >
                <strong style={{ color: 'var(--ink-primary)' }}>운영 팁:</strong> 교실 전자칠판에는 상단의{' '}
                <strong>[3D 전광판 열기]</strong> 창을 띄우세요. 전광판에는 비밀 거래액이 절대 표시되지 않고, 공개 운행과 통과/대기만 표시됩니다.
              </div>
            </div>
          </div>
        ) : (
          /* LIVE GAME TEACHER CONTROL DECK */
          <div className="teacher-layout">
            <div style={{ display: 'grid', gap: 18 }}>
              <div className="card card-pad">
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                    <span className="badge badge-dark">
                      {pub.isPractice ? '연습 R' : `${pub.round} / ${pub.totalRounds} 라운드`}
                    </span>
                    <span className="badge badge-amber">{PHASE_NAMES_KR[pub.phase] ?? pub.phase}</span>
                    <span className="mono" style={{ fontSize: 28, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--ink-primary)' }}>
                      <ClockIcon size={22} color="#435263" />
                      {Math.floor(pub.timerRemainingSec / 60)}:{String(pub.timerRemainingSec % 60).padStart(2, '0')}
                    </span>
                    {pub.paused && <span className="badge badge-red">일시정지</span>}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:togglePause')}>
                      {pub.paused ? '재개' : '일시정지'}
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:adjustTimer', { deltaSec: -30 })}>
                      -30초
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:adjustTimer', { deltaSec: 30 })}>
                      +30초
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:runBotsNow')}>
                      봇 즉시 행동
                    </button>
                    <button className="btn btn-sm btn-agree" onClick={() => send('teacher:advancePhase')}>
                      {pub.phase === 'FINALIZE'
                        ? '강제 마감 & 운행 정산'
                        : pub.phase === 'RESOLVE'
                          ? '다음 라운드 진행'
                          : '강제 다음 단계'}
                      <ArrowRightIcon size={15} />
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => setConfirmReturnLobby(true)}>
                      로비로
                    </button>
                  </div>
                </div>

                {/* U-1: Confirmation banner before irreversible returnToLobby */}
                {confirmReturnLobby && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: '12px 16px',
                      borderRadius: 12,
                      background: 'var(--accent-crimson-soft)',
                      border: '1.5px solid var(--accent-crimson-border)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--accent-crimson-ink)' }}>
                      ⚠️ {pub.round}라운드 점수와 지갑이 모두 초기화돼요. 정말 로비로 돌아갈까요?
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn btn-sm btn-outline"
                        onClick={() => setConfirmReturnLobby(false)}
                      >
                        취소
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setConfirmReturnLobby(false);
                          send('teacher:returnToLobby');
                        }}
                      >
                        로비로 초기화
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Live Public 3D Board Preview (Lazy-loaded) */}
              <div className="card" style={{ padding: 14 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink-secondary)', padding: '2px 6px 10px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>3D 전광판 미리보기 (드래그 회전 · 확대)</span>
                  <span>맵 {pub.map.preset} · 열차 {pub.trains.length}대</span>
                </div>
                <div style={{ height: 480, borderRadius: 16, overflow: 'hidden' }}>
                  <LazyTransitBoard3D board={pub} />
                </div>
              </div>
            </div>

            {/* RIGHT: Student Credit/Penalty Management, Readiness & Audit Log */}
            <div style={{ display: 'grid', gap: 18 }}>
              <div className="card card-pad">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900, letterSpacing: '-0.02em' }}>
                    열차 운영 · 크레딧 / 벌점 조정
                  </h3>
                  <span className="badge badge-slate">{view.trainOps.length}대</span>
                </div>

                <input
                  className="input-field"
                  style={{ minHeight: 42, padding: '9px 13px', fontSize: 14, marginBottom: 12 }}
                  placeholder="조정 사유 입력 (예: 협동 보너스 / 수업 태도 벌점)"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                />

                <div style={{ display: 'grid', gap: 10, maxHeight: 490, overflowY: 'auto', paddingRight: 4 }}>
                  {view.trainOps.map((tr) => (
                    <div
                      key={tr.trainId}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 13,
                        background: 'var(--surface-ticket)',
                        border: '1.5px solid var(--border-light)',
                        display: 'grid',
                        gap: 9,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <span className="train-swatch" style={{ background: tr.color, width: 15, height: 15 }} />
                          <strong style={{ fontSize: 15.5 }}>{tr.numberLabel}호</strong>
                          <span style={{ fontSize: 14, color: 'var(--ink-secondary)', fontWeight: 600 }}>{tr.displayName}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ fontSize: 12.5, color: 'var(--ink-muted)', fontWeight: 700 }}>
                            경로 {tr.hasDraftRoute ? '✓' : '대기'} · 선로 {tr.hasBuildChoice ? '✓' : '−'}
                          </span>
                          <span className="mono" style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)' }}>
                            {tr.score}점 · {tr.credits}C
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '5px 10px', minHeight: 33 }}
                          onClick={() =>
                            send('teacher:adjustTrain', {
                              trainId: tr.trainId,
                              creditDelta: 1,
                              scoreDelta: 0,
                              reason: adjustReason || '교사 크레딧 +1C 부여',
                            })
                          }
                        >
                          +1C
                        </button>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '5px 10px', minHeight: 33 }}
                          onClick={() =>
                            send('teacher:adjustTrain', {
                              trainId: tr.trainId,
                              creditDelta: -1,
                              scoreDelta: 0,
                              reason: adjustReason || '교사 크레딧 -1C 차감',
                            })
                          }
                        >
                          -1C
                        </button>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '5px 10px', minHeight: 33, color: '#066E50' }}
                          onClick={() =>
                            send('teacher:adjustTrain', {
                              trainId: tr.trainId,
                              creditDelta: 0,
                              scoreDelta: 1,
                              reason: adjustReason || '교사 가산점 +1점',
                            })
                          }
                        >
                          +1점
                        </button>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '5px 10px', minHeight: 33, color: 'var(--accent-crimson)' }}
                          onClick={() =>
                            send('teacher:adjustTrain', {
                              trainId: tr.trainId,
                              creditDelta: 0,
                              scoreDelta: -1,
                              reason: adjustReason || '교사 벌점 -1점',
                            })
                          }
                        >
                          벌점 -1
                        </button>
                        <button
                          className={`btn btn-sm ${tr.partnerTakeoverEnabled ? 'btn-amber' : 'btn-outline'}`}
                          style={{ padding: '5px 10px', minHeight: 33 }}
                          onClick={() => send('teacher:toggleTakeover', { trainId: tr.trainId })}
                          title="파트너 오프라인 시 대리 입력 허용"
                        >
                          {tr.partnerTakeoverEnabled ? '대리입력 ON' : '대리입력'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Participant PIN (masked hold-to-reveal) & Disconnect Monitor */}
              <div className="card card-pad">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 900 }}>
                    학생 접속 · 재입장 PIN 목록
                  </h3>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)', fontWeight: 600 }}>
                    PIN 길게 눌러 확인
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 7, maxHeight: 280, overflowY: 'auto' }}>
                  {view.participants.map((p) => {
                    const isRevealed = revealedPinId === p.id;
                    return (
                      <div
                        key={p.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          fontSize: 13.5,
                          padding: '8px 11px',
                          borderRadius: 10,
                          background: p.kicked ? '#FCECEF' : 'var(--surface-ticket)',
                          border: `1px solid ${p.kicked ? '#F0A8B4' : 'var(--border-light)'}`,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 99,
                              background: p.kicked
                                ? '#C52840'
                                : p.connected || p.isBot
                                  ? '#066E50'
                                  : '#94A3B8',
                              display: 'inline-block',
                            }}
                            title={p.kicked ? '퇴장 처리됨' : p.connected || p.isBot ? '접속 중' : '자리비움'}
                          />
                          <strong>{p.trainNumber ? `${p.trainNumber}호` : p.isSpectator ? '관전' : '-'}</strong> {p.name}
                          <span className="badge badge-slate" style={{ padding: '2px 8px', fontSize: 12 }}>
                            {p.isSpectator
                              ? '관전'
                              : p.role === 'driver'
                                ? '기관사'
                                : p.role === 'stationmaster'
                                  ? '역장'
                                  : '1인'}
                          </span>
                          {p.kicked && (
                            <span className="badge badge-red" style={{ padding: '2px 7px', fontSize: 11.5 }}>
                              차단됨
                            </span>
                          )}
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="pin-reveal-btn mono"
                            onPointerDown={() => setRevealedPinId(p.id)}
                            onPointerUp={() => setRevealedPinId(null)}
                            onPointerLeave={() => setRevealedPinId(null)}
                            onBlur={() => setRevealedPinId(null)}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') setRevealedPinId(p.id);
                            }}
                            onKeyUp={() => setRevealedPinId(null)}
                            title="길게 누르면 학생의 PIN이 잠시 표시돼요"
                          >
                            PIN {isRevealed ? p.pin : '••••'}
                          </button>
                          {!p.isBot && p.kicked ? (
                            <button
                              className="btn btn-sm btn-agree"
                              style={{ padding: '4px 9px', minHeight: 30, fontSize: 12 }}
                              onClick={() => send('teacher:unkickParticipant', { playerId: p.id })}
                            >
                              재입장 허용
                            </button>
                          ) : (
                            !p.isBot && (
                              <>
                                <button
                                  className="btn btn-sm btn-outline"
                                  style={{ padding: '4px 8px', minHeight: 30, fontSize: 12 }}
                                  title="새 4자리 PIN으로 재발급"
                                  onClick={() => send('teacher:resetPin', { playerId: p.id })}
                                >
                                  PIN 재발급
                                </button>
                                {confirmKickId === p.id ? (
                                  <>
                                    <button
                                      className="btn btn-sm btn-danger"
                                      style={{ padding: '4px 9px', minHeight: 30, fontSize: 12 }}
                                      onClick={() => {
                                        send('teacher:kickParticipant', { playerId: p.id });
                                        setConfirmKickId(null);
                                      }}
                                    >
                                      퇴장 확인
                                    </button>
                                    <button
                                      className="btn btn-sm btn-ghost"
                                      style={{ padding: '4px 6px', minHeight: 30, fontSize: 12 }}
                                      onClick={() => setConfirmKickId(null)}
                                    >
                                      취소
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    className="btn btn-sm btn-outline"
                                    style={{ padding: '4px 9px', minHeight: 30, fontSize: 12 }}
                                    onClick={() => setConfirmKickId(p.id)}
                                  >
                                    퇴장
                                  </button>
                                )}
                              </>
                            )
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {view.adjustmentLogs.length > 0 && (
                  <div style={{ marginTop: 14, borderTop: '1.5px dashed var(--border-strong)', paddingTop: 12 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-secondary)', marginBottom: 6 }}>
                      교사 조정 기록
                    </div>
                    {view.adjustmentLogs.slice(0, 4).map((log) => (
                      <div key={log.id} style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 4 }}>
                        R{log.round} · <strong style={{ color: 'var(--ink-primary)' }}>{log.trainLabel}</strong> ({log.creditDelta >= 0 ? `+${log.creditDelta}C` : `${log.creditDelta}C`},{' '}
                        {log.scoreDelta >= 0 ? `+${log.scoreDelta}점` : `${log.scoreDelta}점`}) — {log.reason}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <CsvUploadModal
        open={csvOpen}
        currentPackName={view.csvStats.packName}
        onClose={() => setCsvOpen(false)}
        onApplySample={(packId) => send('teacher:selectSamplePack', { packId })}
        onApplyCustomCsv={(packName, csvText) =>
          send('teacher:uploadCsv', { packName, csvText })
        }
      />

      {toast && <div className="toast-banner fx-float-in">{toast}</div>}
    </div>
  );
};
