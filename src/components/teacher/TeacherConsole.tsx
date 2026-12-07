import React, { useEffect, useState } from 'react';
import type { PairingMode, TeacherControlView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import {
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

export const TeacherConsole: React.FC<TeacherConsoleProps> = ({
  roomCode,
  hostToken,
  onOpenDisplayWindow,
  onOpenTutorial,
  onExit,
}) => {
  const { view, connected, error, toast, send } = useRoomConnection<TeacherControlView>({
    roomCode,
    role: 'teacher',
    hostToken,
  });

  const [csvOpen, setCsvOpen] = useState(false);
  const [qrData, setQrData] = useState<{ joinUrl: string; dataUrl: string } | null>(null);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [adjustReason, setAdjustReason] = useState('');
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  useEffect(() => {
    if (view?.publicBoard.phase !== 'LOBBY' || qrData) return;
    const base = window.location.origin;
    fetch(`/api/rooms/${roomCode}/qr?baseUrl=${encodeURIComponent(base)}`)
      .then((r) => r.json())
      .then((d: { ok?: boolean; joinUrl?: string; dataUrl?: string }) => {
        if (d.ok && d.joinUrl && d.dataUrl) {
          setQrData({ joinUrl: d.joinUrl, dataUrl: d.dataUrl });
        }
      })
      .catch(() => {});
  }, [roomCode, view?.publicBoard.phase, qrData]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card card-pad" style={{ maxWidth: 420, textAlign: 'center' }}>
          <h2>교사 세션 오류</h2>
          <p style={{ color: '#475569' }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontWeight: 800, fontSize: 16 }}>교사 제어 화면 불러오는 중...</div>
      </div>
    );
  }

  const pub = view.publicBoard;
  const studentUrl = `${window.location.origin}/?view=student&room=${roomCode}`;

  return (
    <div className="lbg-stage">
      <div className="teacher-shell">
        {/* TOP TEACHER COMMAND BAR */}
        <header className="teacher-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 11,
                background: '#047857',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <TrainIcon size={22} color="#FFF" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 18 }}>분기점 · 교사 제어 콘솔</strong>
                <span className="badge badge-amber mono">방 코드 {pub.roomCode}</span>
                <span className={`badge ${connected ? 'badge-green' : 'badge-red'}`}>
                  {connected ? '실시간 연결' : '재연결 중'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 2 }}>
                문제팩: {view.csvStats.packName} ({view.csvStats.totalQuestions}문항) · 참가자 {view.participants.length}명
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-sm btn-amber" onClick={() => onOpenDisplayWindow(roomCode)}>
              교실 전광판 열기 ↗
            </button>
            <button
              className="btn btn-sm btn-outline"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
              onClick={() => window.open(studentUrl, '_blank')}
            >
              학생 폰 새 창 ↗
            </button>
            <button
              className="btn btn-sm btn-outline"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
              onClick={onOpenTutorial}
            >
              <BookIcon size={15} /> 규칙 가이드
            </button>
            <button
              className="btn btn-sm btn-outline"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
              aria-label="소리 켜기/끄기"
              onClick={() => {
                const next = !muted;
                soundEngine.setMuted(next);
                setMuted(next);
              }}
            >
              <SoundIcon size={15} muted={muted} />
            </button>
            <button
              className="btn btn-sm btn-outline"
              style={{ background: 'transparent', color: '#CBD5E1', borderColor: 'rgba(255,255,255,0.22)' }}
              onClick={onExit}
            >
              나가기
            </button>
          </div>
        </header>

        {/* LOBBY CONFIGURATION OR LIVE GAME CONTROLS */}
        {pub.phase === 'LOBBY' ? (
          <div className="teacher-layout">
            <div style={{ display: 'grid', gap: 16 }}>
              {/* Step 1: CSV & Pairing Setup */}
              <div className="card card-pad">
                <h2 style={{ margin: '0 0 14px', fontSize: 17, fontWeight: 900 }}>1. 수업 설정 및 문제팩</h2>
                <div style={{ display: 'grid', gap: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: 12, background: '#FAF8F4', border: '1px solid #E2DCD0' }}>
                    <div>
                      <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>적용된 CSV 문제팩</div>
                      <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>
                        {view.csvStats.packName} ({view.csvStats.totalQuestions}문항)
                      </div>
                    </div>
                    <button className="btn btn-sm btn-dark" onClick={() => setCsvOpen(true)}>
                      CSV 업로드 / 변경
                    </button>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#475569', marginBottom: 8 }}>
                      열차 편성 모드 (30명 학급은 2인 1조 페어 권장)
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      {(
                        [
                          { id: 'auto', title: '자동 권장', sub: '15명 이하 개인 / 16+ 페어' },
                          { id: 'solo', title: '1인 1열차', sub: '전원 개인 열차 운영' },
                          { id: 'pair', title: '2인 1조 페어', sub: '기관사↔역장 교대제' },
                        ] as Array<{ id: PairingMode; title: string; sub: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => send('teacher:setPairingMode', { mode: opt.id })}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 11,
                            textAlign: 'left',
                            border: pub.pairingMode === opt.id ? '2px solid #047857' : '1.5px solid #E2DCD0',
                            background: pub.pairingMode === opt.id ? '#ECFDF5' : '#FFF',
                          }}
                        >
                          <div style={{ fontWeight: 800, fontSize: 13.5 }}>{opt.title}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 3 }}>{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 2: Start Buttons & Bot Spawner */}
              <div className="card card-pad">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
                    2. 참가자 ({view.participants.length} / 30명)
                  </h2>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 4 })}>
                      +4 가상 봇
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 10 })}>
                      +10 가상 봇
                    </button>
                  </div>
                </div>

                {view.participants.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: '#64748B', background: '#FAF8F4', borderRadius: 12 }}>
                    학생들이 QR을 찍어 입장하거나, 위 <strong>+4 가상 봇</strong> 버튼으로 바로 체험할 수 있어요.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                    {view.participants.map((p) => (
                      <div
                        key={p.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 10px',
                          borderRadius: 10,
                          background: p.isBot ? '#F1F5F9' : '#ECFDF5',
                          border: '1px solid #CBD5E1',
                          fontSize: 13,
                        }}
                      >
                        <strong>{p.name}</strong>
                        <span className="mono" style={{ fontSize: 11, color: '#64748B' }}>PIN {p.pin}</span>
                        <button
                          onClick={() => send('teacher:kickParticipant', { playerId: p.id })}
                          style={{ border: 'none', background: 'transparent', color: '#E11D48', fontWeight: 800, padding: '0 2px' }}
                          title="퇴장"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="cta-row" style={{ marginTop: 18 }}>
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
                    본 게임 5라운드 시작 ▶
                  </button>
                </div>
              </div>
            </div>

            {/* Right: QR Code & Quick Links */}
            <div className="card card-pad" style={{ textAlign: 'center' }}>
              <span className="badge badge-green">학생 스마트폰 입장 QR</span>
              <div className="mono" style={{ fontSize: 36, fontWeight: 900, letterSpacing: '0.1em', color: '#047857', margin: '8px 0' }}>
                {pub.roomCode}
              </div>
              {qrData && (
                <img
                  src={qrData.dataUrl}
                  alt="입장 QR"
                  style={{ width: 200, height: 200, borderRadius: 12, border: '1px solid #E2DCD0', margin: '0 auto', display: 'block' }}
                />
              )}
              <div style={{ marginTop: 10, fontSize: 12, color: '#64748B', wordBreak: 'break-all' }}>
                {studentUrl}
              </div>
              <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: '#FAF8F4', textAlign: 'left', fontSize: 12.5, color: '#475569', lineHeight: 1.55 }}>
                <strong>운영 팁:</strong> 교실 전자칠판에는 상단의 <strong>[교실 전광판 열기]</strong> 창을 띄우세요. 전광판에는 비밀 거래액이 절대 표시되지 않고, 공개 운행과 통과/대기만 표시됩니다.
              </div>
            </div>
          </div>
        ) : (
          /* LIVE GAME TEACHER CONTROL DECK */
          <div className="teacher-layout">
            {/* LEFT: Live Phase/Timer Control + Public Map Preview */}
            <div style={{ display: 'grid', gap: 16 }}>
              <div className="card card-pad">
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="badge badge-dark">
                      {pub.isPractice ? '연습 R' : `${pub.round} / ${pub.totalRounds} 라운드`}
                    </span>
                    <span className="badge badge-amber">{pub.phase}</span>
                    <span className="mono" style={{ fontSize: 24, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <ClockIcon size={20} color="#475569" />
                      {Math.floor(pub.timerRemainingSec / 60)}:{String(pub.timerRemainingSec % 60).padStart(2, '0')}
                    </span>
                    {pub.paused && <span className="badge badge-red">일시정지</span>}
                  </div>

                  {/* Teacher Live Fluidity Controls: Pause, -30s, +30s, Force Next Phase */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:togglePause')}>
                      {pub.paused ? '▶ 재개' : '⏸ 일시정지'}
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
                        ? '강제 마감 & 운행 정산 ▶'
                        : pub.phase === 'RESOLVE'
                          ? '다음 라운드 진행 ▶'
                          : '강제 다음 단계 ▶'}
                    </button>
                    <button className="btn btn-sm btn-outline" onClick={() => send('teacher:returnToLobby')}>
                      로비로
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Public Board Preview */}
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B', padding: '2px 8px 6px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>전광판 미리보기 (공개 정보 전용)</span>
                  <span>맵 {pub.map.preset} · 열차 {pub.trains.length}대</span>
                </div>
                <div style={{ height: 420 }}>
                  <TransitBoardCanvas board={pub} />
                </div>
              </div>
            </div>

            {/* RIGHT: Student Credit/Penalty Management, Readiness & Audit Log */}
            <div style={{ display: 'grid', gap: 16 }}>
              <div className="card card-pad">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                    열차 운영 · 크레딧 / 벌점 즉시 조정
                  </h3>
                  <span className="badge badge-slate">{view.trainOps.length}대</span>
                </div>

                <input
                  className="input-field"
                  style={{ padding: '8px 11px', fontSize: 13, marginBottom: 10 }}
                  placeholder="조정 사유 입력 (예: 협동 보너스 / 수업 태도 벌점)"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                />

                <div style={{ display: 'grid', gap: 8, maxHeight: 480, overflowY: 'auto', paddingRight: 2 }}>
                  {view.trainOps.map((tr) => (
                    <div
                      key={tr.trainId}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 11,
                        background: '#FAF8F4',
                        border: '1px solid #E2DCD0',
                        display: 'grid',
                        gap: 7,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ width: 12, height: 12, borderRadius: 4, background: tr.color }} />
                          <strong>{tr.numberLabel}호</strong>
                          <span style={{ fontSize: 13, color: '#475569' }}>{tr.displayName}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>
                            경로 {tr.hasDraftRoute ? '✓' : '대기'} · 선로 {tr.hasBuildChoice ? '✓' : '-'}
                          </span>
                          <span className="mono" style={{ fontSize: 13, fontWeight: 800 }}>
                            {tr.score}점 · {tr.credits}C
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '4px 9px' }}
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
                          style={{ padding: '4px 9px' }}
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
                          style={{ padding: '4px 9px', color: '#047857' }}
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
                          style={{ padding: '4px 9px', color: '#E11D48' }}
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
                          className="btn btn-sm btn-outline"
                          style={{ padding: '4px 9px', background: tr.partnerTakeoverEnabled ? '#FEF3C7' : '#FFF' }}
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
                <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 900 }}>
                  학생 접속 · 재입장 PIN 목록
                </h3>
                <div style={{ display: 'grid', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
                  {view.participants.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 12.5,
                        padding: '6px 9px',
                        borderRadius: 8,
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 99,
                            background: p.connected || p.isBot ? '#10B981' : '#94A3B8',
                            display: 'inline-block',
                          }}
                          title={p.connected || p.isBot ? '접속 중' : '자리비움'}
                        />
                        <strong>{p.trainNumber ? `${p.trainNumber}호` : '-'}</strong> {p.name}{' '}
                        <span className="badge badge-slate" style={{ fontSize: 11 }}>
                          {p.role === 'driver' ? '기관사' : p.role === 'stationmaster' ? '역장' : '1인'}
                        </span>
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="mono" style={{ color: '#475569' }}>PIN {p.pin}</span>
                        {!p.isBot && (
                          confirmKickId === p.id ? (
                            <button
                              className="btn btn-sm btn-danger"
                              style={{ padding: '3px 7px', fontSize: 11 }}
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
                              style={{ padding: '3px 7px', fontSize: 11 }}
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
                  <div style={{ marginTop: 12, borderTop: '1px solid #E2DCD0', paddingTop: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', marginBottom: 6 }}>
                      교사 조정 기록
                    </div>
                    {view.adjustmentLogs.slice(0, 4).map((log) => (
                      <div key={log.id} style={{ fontSize: 12, color: '#475569', marginBottom: 3 }}>
                        R{log.round} · <strong>{log.trainLabel}</strong> ({log.creditDelta >= 0 ? `+${log.creditDelta}C` : `${log.creditDelta}C`},{' '}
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
