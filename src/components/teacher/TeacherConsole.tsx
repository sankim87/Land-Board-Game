import {RelayLaunch, RelayHost} from '../relay/Relay.js';
import {teamCount} from '@junction/shared/relay.js';
import { beatDuration } from '../rules-theater/RulesTheater.js';
import React, { useState, useEffect } from 'react';
import type { TeacherControlView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import {
  resetTransportModeCache,
} from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { useAnnounceHostStage } from '../shell/hostPhase.js';
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  DownloadIcon,
  MonitorIcon,
  UsersIcon,
} from '../icons/GameIcons.js';
import { TURN_SCENE_BEATS } from '@junction/shared/briefing.js';
import { CsvUploadModal } from './CsvUploadModal.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { useJunctionAudio } from '../../audio/useJunctionAudio.js';
import '../junction/junction-polish.css';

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
  const { view, connected, error, toast, transportMode, usageBytes, send, retryConnection } =
    useRoomConnection<TeacherControlView>({
      roomCode,
      role: 'teacher',
      hostToken,
    });

  useJunctionAudio(view?.publicBoard ?? null, 1);
  const stagePhase = view?.publicBoard.phase;
  useAnnounceHostStage(!stagePhase ? null : stagePhase === 'LOBBY' ? 'lobby' : stagePhase === 'DEBRIEF' ? 'result' : 'playing');
  const [autoGuide, setAutoGuide] = useState(false);
  const sync = view?.publicBoard.tutorialSync;
  useEffect(() => {
    if (!autoGuide || !sync?.active || sync.stepIdx >= TURN_SCENE_BEATS.length - 1) return;
    const last = sync.beatIdx + 1 >= TURN_SCENE_BEATS[sync.stepIdx];
    const timer = window.setTimeout(() => send('teacher:setTutorialSync', {
      active: true, stepIdx: sync.stepIdx + Number(last), beatIdx: last ? 0 : sync.beatIdx + 1,
    }), beatDuration(last));
    return () => window.clearTimeout(timer);
  }, [autoGuide, sync?.active, sync?.stepIdx, sync?.beatIdx, send]);
  const [csvOpen, setCsvOpen] = useState(false);
  const { joinUrl: studentUrl, dataUrl: qrDataUrl } = useRoomJoinQr(roomCode, 220);
  const [confirmLobbyKickId, setConfirmLobbyKickId] = useState<string | null>(null);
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
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 16, lineHeight: 1.55 }}>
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
        <div style={{ fontWeight: 700, fontSize: 18, color: 'var(--ink-secondary)' }}>
          교사 제어 화면 불러오는 중...
        </div>
      </div>
    );
  }

  const pub = view.publicBoard;
  if (pub.relay) {
    return (
      <RelayHost
        b={pub}
        send={send}
        error={error || toast}
        connected={connected}
        open={() => onOpenDisplayWindow(roomCode)}
      />
    );
  }

  const usageMb = usageBytes !== null ? (usageBytes / (1024 * 1024)).toFixed(2) : null;
  const tutSync = pub.tutorialSync ?? { active: false, stepIdx: 0, beatIdx: 0 };
  const currentMaxBeat = Math.max(
    0,
    (TURN_SCENE_BEATS[Math.min(TURN_SCENE_BEATS.length - 1, tutSync.stepIdx)] ?? 1) - 1,
  );
  const startDisplayBriefing = () => {
    setAutoGuide(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    soundEngine.playClick();
    send('teacher:setTutorialSync', { active: true, stepIdx: 0, beatIdx: 0 });
  };
  const stopDisplayBriefing = () => {
    setAutoGuide(false);
    soundEngine.playClick();
    send('teacher:setTutorialSync', { active: false });
  };
  const stepBriefingNext = () => {
    setAutoGuide(false);
    soundEngine.playClick();
    if (tutSync.beatIdx < currentMaxBeat) {
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: tutSync.stepIdx,
        beatIdx: tutSync.beatIdx + 1,
      });
    } else if (tutSync.stepIdx < TURN_SCENE_BEATS.length - 1) {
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
    setAutoGuide(false);
    soundEngine.playClick();
    if (tutSync.beatIdx > 0) {
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: tutSync.stepIdx,
        beatIdx: tutSync.beatIdx - 1,
      });
    } else if (tutSync.stepIdx > 0) {
      const prevStep = tutSync.stepIdx - 1;
      const prevLastBeat = Math.max(0, (TURN_SCENE_BEATS[prevStep] ?? 1) - 1);
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: prevStep,
        beatIdx: prevLastBeat,
      });
    }
  };

  const shortJoinUrl = studentUrl.replace(/^https?:\/\//, '');

  return (
    <div className="lbg-stage">
      {/* LOCAL mode warning banner */}
      {transportMode === 'LOCAL' && (
        <div className="local-mode-banner" role="alert">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <AlertIcon size={17} />
            <span>
              <strong>한 기기 체험 모드</strong>로 실행 중이에요. 학생 휴대폰과 연결되지 않아요.
            </span>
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

      {/* TOP BAR */}
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name">분기점 교사 콘솔</span>
          <span className="badge badge-amber mono">#{pub.roomCode}</span>
          <span
            className={`badge ${connected ? 'badge-green' : 'badge-slate'}`}
            title={transportMode === 'FIREBASE' ? '수업 중에는 이 탭을 닫지 마세요. 이 탭이 게임을 진행해요.' : undefined}
          >
            {connected ? `접속 ${view.participants.filter((p) => p.connected && !p.isBot).length}명` : '다시 연결 중'}
          </span>
          {/* 무료 사용량(하루 360MB)의 80%를 넘을 때만 알린다. 평소에는 내부 숫자를 보여 주지 않는다. */}
          {transportMode === 'FIREBASE' && usageMb !== null && Number(usageMb) >= 288 && (
            <span className="badge badge-amber" title={`오늘 추정 데이터 사용량 ${usageMb}MB / 하루 한도 360MB`}>
              오늘 데이터 사용량 많음
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-sm btn-agree" onClick={() => onOpenDisplayWindow(roomCode)}>
            <MonitorIcon size={16} /> 3D 전광판 열기
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tutSync.active ? 'btn-amber' : 'btn-outline'}`}
            onClick={tutSync.active ? stopDisplayBriefing : startDisplayBriefing}
            title="전광판에 학생과 함께 보는 모션 규칙 브리핑을 켜거나 스킵합니다"
          >
            <MonitorIcon size={15} /> {tutSync.active ? '브리핑 닫기' : '전광판 브리핑'}
          </button>
          <button className="btn btn-sm btn-outline" onClick={() => window.open(studentUrl, '_blank')}>
            학생 폰
          </button>
          <button className="btn btn-sm btn-ghost" onClick={onOpenTutorial}>
            <BookIcon size={15} /> 규칙·Q&amp;A
          </button>
          <AudioControls buttonStyle={{ padding: '6px 10px', minHeight: 38 }} />
          <button className="btn btn-sm btn-ghost" onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      <div className="teacher-shell jx-director-shell">
        {/* LIVE CLASSROOM DISPLAY BRIEFING REMOTE */}
        {tutSync.active && (
          <div className="briefing-remote-bar fx-float-in" role="region" aria-label="전광판 규칙 브리핑 리모컨">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span className="badge badge-amber">전광판 브리핑 송출 중</span>
              <strong style={{ color: '#FFFFFF', fontSize: 16 }}>
                장면 {tutSync.stepIdx + 1}/{TURN_SCENE_BEATS.length} · 문장 {tutSync.beatIdx + 1}/{currentMaxBeat + 1}
              </strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {tutSync.stepIdx < TURN_SCENE_BEATS.length - 1 && <button type="button" className="btn btn-sm btn-ghost-dark" onClick={() => setAutoGuide(!autoGuide)}>{autoGuide ? '자동 재생 멈춤' : '자동 재생'}</button>}
              <button
                type="button"
                className="btn btn-sm btn-ghost-dark"
                disabled={tutSync.stepIdx === 0 && tutSync.beatIdx === 0}
                onClick={stepBriefingPrev}
              >
                이전
              </button>
              <button type="button" className="btn btn-sm btn-agree" onClick={stepBriefingNext}>
                {tutSync.beatIdx < currentMaxBeat ? '다음 문장' : tutSync.stepIdx === TURN_SCENE_BEATS.length - 1 ? '설명 끝내기' : '다음 장면'}
                <ArrowRightIcon size={15} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
                onClick={stopDisplayBriefing}
              >
                브리핑 스킵
              </button>
            </div>
          </div>
        )}

          <div className="jx-lobby-deck">
            {/* LEFT: QR + BIG ROOM CODE + PRIMARY START LAUNCHPAD (ZERO SCROLL) */}
            <section className="jx-launchpad-card" aria-label="입장 코드 및 게임 시작">
              <div className="jx-launchpad-top">
                <div className="jx-launchpad-qr">
                  {qrDataUrl && <img src={qrDataUrl} alt="학생 입장 QR" />}
                </div>
                <div className="jx-launchpad-code">
                  <span className="jx-launchpad-kicker">학생 폰으로 QR 스캔 또는 코드 입력</span>
                  <div className="jx-code is-compact" aria-label={`방 코드 ${pub.roomCode}`}>
                    {pub.roomCode.split('').map((d, i) => (
                      <span key={i} className="jx-code-digit mono" style={{ ['--i' as string]: i }}>
                        {d}
                      </span>
                    ))}
                  </div>
                  <div className="jx-launchpad-url mono">{shortJoinUrl}</div>
                </div>
              </div>

              <RelayLaunch count={view.participants.length} send={send} pack={view.csvStats.packName} />
            </section>

            {/* RIGHT: BOARDING ROSTER + QUIZ PACK STRIP */}
            <section className="jx-roster-deck" aria-label="탑승 대기자 및 문제팩">
              {/* QUIZ PACK COMPACT STRIP */}
              <div className="jx-pack-strip">
                <div className="jx-pack-meta">
                  <BookIcon size={20} color="#066E50" />
                  <div>
                    <strong>{view.csvStats.packName}</strong>
                    <span className="mono">{view.csvStats.totalQuestions}문항</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a
                    href="./templates/junction-quiz-template.csv"
                    download="분기점-퀴즈-양식.csv"
                    className="btn btn-sm btn-outline"
                  >
                    <DownloadIcon size={15} /> 양식 CSV
                  </a>
                  <button className="btn btn-sm btn-dark" onClick={() => setCsvOpen(true)}>
                    문제 변경
                  </button>
                </div>
              </div>

              {/* PARTICIPANTS HEADER */}
              <div className="jx-roster-bar">
                <div className="jx-roster-count">
                  <UsersIcon size={20} color="#1C5D8F" />
                  <h2>
                    탑승 대기 <strong className="mono">{view.participants.length}</strong> / 30명
                  </h2>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 4 })}>
                    +4 봇
                  </button>
                  <button className="btn btn-sm btn-outline" onClick={() => send('teacher:spawnBots', { count: 10 })}>
                    +10 봇
                  </button>
                </div>
              </div>
              {view.participants.length > 0 && (
                <div className="jx-roster-hint">
                  지금 보이는 모둠으로 출발해요 · ↑/↓로 모둠을 바꿔요 · PIN은 길게 눌러 확인해요
                </div>
              )}

              {/* PARTICIPANT GRID */}
              {view.participants.length === 0 ? (
                <div className="jx-roster-empty">
                  <img src="./assets/png/locomotive-hero.png" alt="" aria-hidden="true" />
                  <div>
                    <strong>아직 탑승한 학생이 없어요</strong>
                    <p>학생이 QR로 입장하거나 [+4 봇]으로 바로 시작해보세요.</p>
                  </div>
                </div>
              ) : (
                <div className="jx-roster-list">
                  {view.participants.map((p, idx) => {
                    const prev = idx > 0 ? view.participants[idx - 1] : null;
                    const next = idx < view.participants.length - 1 ? view.participants[idx + 1] : null;
                    const isRevealed = revealedPinId === p.id;

                    return (
                      <div key={p.id} className={`jx-student-row ${p.isBot ? 'is-bot' : ''}`}>
                        <span className="jx-student-id">
                          <span className="jx-pair-tag mono">{(idx % teamCount(view.participants.length)) + 1}호</span>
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
                            title="길게 눌러 PIN 확인"
                          >
                            PIN {isRevealed ? p.pin : '••••'}
                          </button>
                        </span>

                        <span className="jx-student-tools">
                          <button
                            type="button"
                            className="jx-mini-btn"
                            disabled={!prev}
                            title="위로"
                            aria-label={`${p.name} 위로`}
                            onClick={() =>
                              prev && send('teacher:swapParticipants', { playerIdA: p.id, playerIdB: prev.id })
                            }
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="jx-mini-btn"
                            disabled={!next}
                            title="아래로"
                            aria-label={`${p.name} 아래로`}
                            onClick={() =>
                              next && send('teacher:swapParticipants', { playerIdA: p.id, playerIdB: next.id })
                            }
                          >
                            ↓
                          </button>
                          {confirmLobbyKickId === p.id ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                style={{ padding: '4px 10px', minHeight: 32, fontSize: 13 }}
                                onClick={() => {
                                  send('teacher:kickParticipant', { playerId: p.id });
                                  setConfirmLobbyKickId(null);
                                }}
                              >
                                퇴장
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                style={{ padding: '4px 8px', minHeight: 32, fontSize: 13 }}
                                onClick={() => setConfirmLobbyKickId(null)}
                              >
                                취소
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="jx-mini-btn is-kick"
                              onClick={() => setConfirmLobbyKickId(p.id)}
                              title="퇴장"
                              aria-label={`${p.name} 퇴장`}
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
            </section>
          </div>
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
