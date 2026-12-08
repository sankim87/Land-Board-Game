import React, { useState } from 'react';
import type { PairingMode, TeacherControlView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import { transportModeLabel } from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import {
  ArrowRightIcon,
  BookIcon,
  ClockIcon,
  SoundIcon,
  TrainIcon,
} from '../icons/GameIcons.js';
import { CsvUploadModal } from './CsvUploadModal.js';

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
  const { view, connected, error, toast, transportMode, usageBytes, send } =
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

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="card card-pad" style={{ maxWidth: 440, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>교사 세션 오류</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontWeight: 800, fontSize: 18 }}>교사 제어 화면 불러오는 중...</div>
      </div>
    );
  }

  const pub = view.publicBoard;
  const usageMb = usageBytes !== null ? (usageBytes / (1024 * 1024)).toFixed(2) : null;

  return (
    <div className="lbg-stage">
      <div className="teacher-shell">
        {/* TOP TEACHER COMMAND BAR */}
        <header className="teacher-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 15 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 13,
                background: 'linear-gradient(145deg, #09825F 0%, #055840 100%)',
                display: 'grid',
                placeItems: 'center',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 3px 0 #033D2C',
                flexShrink: 0,
              }}
            >
              <TrainIcon size={24} color="#FFF" />
            </div>
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 20, fontWeight: 900, letterSpacing: '-0.025em' }}>
                  분기점 · 교사 제어 콘솔
                </strong>
                <span
                  className="badge mono"
                  style={{
                    background: 'rgba(224, 164, 46, 0.18)',
                    color: '#FCE49C',
                    border: '1px solid rgba(224, 164, 46, 0.40)',
                  }}
                >
                  방 코드 {pub.roomCode}
                </span>
                <span
                  className="badge"
                  style={{
                    background: connected ? 'rgba(16, 185, 129, 0.18)' : 'rgba(244, 63, 94, 0.22)',
                    color: connected ? '#A7F3D0' : '#FECDD3',
                    border: `1px solid ${connected ? 'rgba(16, 185, 129, 0.36)' : 'rgba(244, 63, 94, 0.42)'}`,
                  }}
                  title={
                    transportMode === 'FIREBASE'
                      ? '교사 브라우저가 게임 서버 역할을 합니다. 수업 중에는 이 탭을 열어 두세요.'
                      : undefined
                  }
                >
                  {connected
                    ? transportMode
                      ? transportModeLabel(transportMode)
                      : '실시간 연결'
                    : '재연결 중'}
                </span>
                {transportMode === 'FIREBASE' && usageMb !== null && (
                  <span
                    className="badge mono"
                    style={{
                      background: 'rgba(148, 163, 184, 0.16)',
                      color: '#E2E8F0',
                      border: '1px solid rgba(148, 163, 184, 0.32)',
                      fontSize: 12,
                    }}
                    title="Firebase Spark 무료 요금제 하루 다운로드 한도(360MB) 대비 추정 사용량"
                  >
                    예상 전송 {usageMb}MB
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13.5, color: '#CBD5E1', marginTop: 4 }}>
                문제팩: <strong style={{ color: '#F8FAFC' }}>{view.csvStats.packName}</strong> ({view.csvStats.totalQuestions}문항) · 참가자 {view.participants.length}명
                {transportMode === 'FIREBASE' && (
                  <span style={{ color: '#94A3B8' }}> · 수업 중 이 탭을 유지하세요 (새로고침 복구 지원)</span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, alignItems: 'center' }}>
            <button className="btn btn-sm btn-amber" onClick={() => onOpenDisplayWindow(roomCode)}>
              교실 전광판 열기 ↗
            </button>
            <button className="btn btn-sm btn-ghost-dark" onClick={() => window.open(studentUrl, '_blank')}>
              학생 폰 새 창 ↗
            </button>
            <button className="btn btn-sm btn-ghost-dark" onClick={onOpenTutorial}>
              <BookIcon size={15} /> 규칙 가이드
            </button>
            <button
              className="btn btn-sm btn-ghost-dark"
              style={{ padding: '7px 10px' }}
              aria-label="소리 켜기/끄기"
              onClick={() => {
                const next = !muted;
                soundEngine.setMuted(next);
                setMuted(next);
              }}
            >
              <SoundIcon size={16} muted={muted} />
            </button>
            <button className="btn btn-sm btn-ghost-dark" onClick={onExit}>
              나가기
            </button>
          </div>
        </header>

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
                    <div style={{ fontSize: 13, color: 'var(--ink-muted)', fontWeight: 700 }}>적용된 CSV 문제팩</div>
                    <div style={{ fontSize: 16.5, fontWeight: 800, marginTop: 3 }}>
                      {view.csvStats.packName} ({view.csvStats.totalQuestions}문항)
                    </div>
                  </div>
                  <button className="btn btn-sm btn-dark" onClick={() => setCsvOpen(true)}>
                    CSV 업로드 / 변경
                  </button>
                </div>

                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                    열차 편성 모드 (30명 학급은 2인 1조 페어 권장)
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
                  <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900, letterSpacing: '-0.02em' }}>
                    2. 참가자 ({view.participants.length} / 30명)
                  </h2>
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
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, maxHeight: 240, overflowY: 'auto' }}>
                    {view.participants.map((p) => (
                      <div
                        key={p.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                          padding: '7px 12px',
                          borderRadius: 11,
                          background: p.isBot ? 'var(--surface-subtle)' : 'var(--accent-emerald-soft)',
                          border: `1px solid ${p.isBot ? 'var(--border-light)' : 'var(--accent-emerald-border)'}`,
                          fontSize: 14,
                        }}
                      >
                        <strong>{p.name}</strong>
                        <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>PIN {p.pin}</span>
                        <button
                          onClick={() => send('teacher:kickParticipant', { playerId: p.id })}
                          style={{ border: 'none', background: 'transparent', color: 'var(--accent-crimson)', fontWeight: 900, fontSize: 16, padding: '0 2px' }}
                          title="퇴장"
                        >
                          ×
                        </button>
                      </div>
                    ))}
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
              <div>
                <span className="badge badge-green">학생 스마트폰 입장 QR</span>
                <div
                  className="mono"
                  style={{ fontSize: 42, fontWeight: 900, letterSpacing: '0.1em', color: '#066E50', marginTop: 8, lineHeight: 1.1 }}
                >
                  {pub.roomCode}
                </div>
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="입장 QR"
                  style={{
                    width: 214,
                    height: 214,
                    borderRadius: 14,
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
                <strong>[교실 전광판 열기]</strong> 창을 띄우세요. 전광판에는 비밀 거래액이 절대 표시되지 않고, 공개 운행과 통과/대기만 표시됩니다.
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
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:returnToLobby')}>
                      로비로
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Public 2.5D Board Preview */}
              <div className="card" style={{ padding: 14 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink-secondary)', padding: '2px 8px 10px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>전광판 미리보기 (공개 정보 전용)</span>
                  <span>맵 {pub.map.preset} · 열차 {pub.trains.length}대</span>
                </div>
                <div style={{ height: 470, borderRadius: 16, overflow: 'hidden' }}>
                  <TransitBoardCanvas board={pub} defaultTilted />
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

              {/* Participant PIN & Disconnect Monitor */}
              <div className="card card-pad">
                <h3 style={{ margin: '0 0 10px', fontSize: 16.5, fontWeight: 900 }}>
                  학생 접속 · 재입장 PIN 목록
                </h3>
                <div style={{ display: 'grid', gap: 7, maxHeight: 260, overflowY: 'auto' }}>
                  {view.participants.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 13.5,
                        padding: '8px 11px',
                        borderRadius: 10,
                        background: 'var(--surface-ticket)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 99,
                            background: p.connected || p.isBot ? '#066E50' : '#94A3B8',
                            display: 'inline-block',
                          }}
                          title={p.connected || p.isBot ? '접속 중' : '자리비움'}
                        />
                        <strong>{p.trainNumber ? `${p.trainNumber}호` : '-'}</strong> {p.name}
                        <span className="badge badge-slate" style={{ padding: '2px 8px', fontSize: 12 }}>
                          {p.role === 'driver' ? '기관사' : p.role === 'stationmaster' ? '역장' : '1인'}
                        </span>
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="mono" style={{ color: 'var(--ink-secondary)', fontWeight: 700 }}>PIN {p.pin}</span>
                        {!p.isBot && (
                          confirmKickId === p.id ? (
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
                          ) : (
                            <button
                              className="btn btn-sm btn-outline"
                              style={{ padding: '4px 9px', minHeight: 30, fontSize: 12 }}
                              onClick={() => setConfirmKickId(p.id)}
                            >
                              연결해제
                            </button>
                          )
                        )}
                      </span>
                    </div>
                  ))}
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
