import {RelayLaunch, RelayHost} from '../relay/Relay.js';
import {teamCount} from '@junction/shared/relay.js';
import { beatDuration } from '../rules-theater/RulesTheater.js';
import React, { useState, useEffect } from 'react';
import type { PairingMode, TeacherControlView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import {
  resetTransportModeCache,
} from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { SidePanel } from '../shell/SidePanel.js';
import { ConfirmDialog } from '../shell/ConfirmDialog.js';
import { LiveJoinDock } from '../shell/LiveJoinDock.js';
import { useAnnounceHostStage } from '../shell/hostPhase.js';
import { JunctionSettingsPanel, MAX_ROUNDS_UI } from './JunctionSettingsPanel.js';
import { defaultJunctionSettings } from '../../../games/junction/engine/junctionEngine.js';
import {
  AlertIcon,
  ArrowRightIcon,
  BookIcon,
  ClockIcon,
  DownloadIcon,
  MonitorIcon,
  PauseIcon,
  PlayIcon,
  TrainIcon,
  UsersIcon,
} from '../icons/GameIcons.js';
import { RELAY_SCENE_BEATS, TURN_SCENE_BEATS } from '@junction/shared/briefing.js';
import { TUTORIAL_STEP_BEATS as CLASSIC_BEATS } from '../tutorial/GuidedTutorial.js';
import { CsvUploadModal } from './CsvUploadModal.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { useJunctionAudio } from '../../audio/useJunctionAudio.js';
import '../junction/junction-polish.css';

interface TeacherConsoleProps {
  roomCode: string;
  hostToken: string;
  onOpenDisplayWindow: (roomCode: string) => void;
  onOpenTutorial: (relay?: boolean, turns?: boolean) => void;
  onExit: () => void;
}

const PHASE_STEPS: Array<{ id: string; label: string }> = [
  { id: 'QUIZ', label: '1 퀴즈' },
  { id: 'NEGOTIATE', label: '2 협상' },
  { id: 'FINALIZE', label: '3 확정' },
  { id: 'RESOLVE', label: '4 운행' },
];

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

  useJunctionAudio(view?.publicBoard ?? null, 1);
  const stagePhase = view?.publicBoard.phase;
  useAnnounceHostStage(!stagePhase ? null : stagePhase === 'LOBBY' ? 'lobby' : stagePhase === 'DEBRIEF' ? 'result' : 'playing');
  const [classic3D, setClassic3D] = useState(false);
  const live = view?.publicBoard.phase === 'LOBBY' && view.publicBoard.relayLobby !== false;
  const turns = view?.publicBoard.relayTurns !== false;
  const setLive = (live: boolean, nextTurns = turns) => {
    setAutoGuide(false);
    send('teacher:setRelayLobby', { live, turns: nextTurns });
  };
  const TUTORIAL_STEP_BEATS = !live ? CLASSIC_BEATS : turns ? TURN_SCENE_BEATS : RELAY_SCENE_BEATS;
  const TUTORIAL_STEP_COUNT = TUTORIAL_STEP_BEATS.length;
  const [autoGuide, setAutoGuide] = useState(false);
  const sync = view?.publicBoard.tutorialSync;
  useEffect(() => {
    if (!live || !autoGuide || !sync?.active || sync.stepIdx >= TUTORIAL_STEP_BEATS.length - 1) return;
    const last = sync.beatIdx + 1 >= TUTORIAL_STEP_BEATS[sync.stepIdx];
    const timer = window.setTimeout(() => send('teacher:setTutorialSync', {
      active: true, stepIdx: sync.stepIdx + Number(last), beatIdx: last ? 0 : sync.beatIdx + 1,
    }), beatDuration(last));
    return () => window.clearTimeout(timer);
  }, [live, turns, autoGuide, sync?.active, sync?.stepIdx, sync?.beatIdx, send]);
  const [csvOpen, setCsvOpen] = useState(false);
  const { joinUrl: studentUrl, dataUrl: qrDataUrl } = useRoomJoinQr(roomCode, 220);
  const [adjustReason, setAdjustReason] = useState('');
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [confirmLobbyKickId, setConfirmLobbyKickId] = useState<string | null>(null);
  const [confirmReturnLobby, setConfirmReturnLobby] = useState(false);
  const [revealedPinId, setRevealedPinId] = useState<string | null>(null);
  const [opsTab, setOpsTab] = useState<'trains' | 'students'>('trains');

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

  const settings = pub.settings ?? defaultJunctionSettings();
  const usageMb = usageBytes !== null ? (usageBytes / (1024 * 1024)).toFixed(2) : null;
  const isPairPreview =
    pub.pairingMode === 'pair' || (pub.pairingMode === 'auto' && view.participants.length >= 16);

  const tutSync = pub.tutorialSync ?? { active: false, stepIdx: 0, beatIdx: 0 };
  const currentMaxBeat = Math.max(
    0,
    (TUTORIAL_STEP_BEATS[Math.min(TUTORIAL_STEP_COUNT - 1, tutSync.stepIdx)] ?? 1) - 1,
  );
  const startDisplayBriefing = () => {
    setAutoGuide(live && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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
      const prevLastBeat = Math.max(0, (TUTORIAL_STEP_BEATS[prevStep] ?? 1) - 1);
      send('teacher:setTutorialSync', {
        active: true,
        stepIdx: prevStep,
        beatIdx: prevLastBeat,
      });
    }
  };

  const readyTrainsCount = view.trainOps.filter((tr) => tr.hasDraftRoute).length;
  const phaseStepIdx = PHASE_STEPS.findIndex((s) => s.id === pub.phase);
  const shortJoinUrl = studentUrl.replace(/^https?:\/\//, '');

  return (
    <div className={`lbg-stage ${pub.phase !== 'LOBBY' ? 'jx-console-live' : ''}`}>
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
          {view.csvStats.questionReuseActive && (
            <span className="badge badge-amber" title="문제팩 문항 수가 부족해 라운드 간 일부 문항이 재사용되고 있어요.">
              문항 재사용 중
            </span>
          )}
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
          <button className="btn btn-sm btn-ghost" onClick={() => onOpenTutorial(live, turns)}>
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
                장면 {tutSync.stepIdx + 1}/{TUTORIAL_STEP_COUNT} · 문장 {tutSync.beatIdx + 1}/{currentMaxBeat + 1}
              </strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {live && tutSync.stepIdx < TUTORIAL_STEP_COUNT - 1 && <button type="button" className="btn btn-sm btn-ghost-dark" onClick={() => setAutoGuide(!autoGuide)}>{autoGuide ? '자동 재생 멈춤' : '자동 재생'}</button>}
              <button
                type="button"
                className="btn btn-sm btn-ghost-dark"
                disabled={tutSync.stepIdx === 0 && tutSync.beatIdx === 0}
                onClick={stepBriefingPrev}
              >
                이전
              </button>
              <button type="button" className="btn btn-sm btn-agree" onClick={stepBriefingNext}>
                {tutSync.beatIdx < currentMaxBeat ? '다음 문장' : tutSync.stepIdx === TUTORIAL_STEP_COUNT - 1 ? '설명 끝내기' : '다음 장면'}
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

        {/* ================================================================ */}
        {/* LOBBY: ABOVE-THE-FOLD 2-COLUMN GAME LAUNCHPAD                    */}
        {/* ================================================================ */}
        {pub.phase === 'LOBBY' ? (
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

              <div className="rl-mode"><button aria-pressed={live} onClick={()=>setLive(true)}>릴레이 배송</button><button aria-pressed={!live} onClick={()=>setLive(false)}>철도 협상</button></div>
              {live ? <RelayLaunch turns={turns} setTurns={(v) => setLive(true, v)} count={view.participants.length} send={send} pack={view.csvStats.packName}/> : <>
              {/* PAIRING MODE PILLS */}
              <div className="jx-mode-strip" role="radiogroup" aria-label="열차 편성 모드">
                {(
                  [
                    { id: 'auto', title: '자동 편성', sub: '16명+ 페어' },
                    { id: 'solo', title: '1인 1열차', sub: '개인전' },
                    { id: 'pair', title: '2인 1조', sub: '기관사·역장' },
                  ] as Array<{ id: PairingMode; title: string; sub: string }>
                ).map((opt) => {
                  const active = pub.pairingMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`jx-mode-pill ${active ? 'is-on' : ''}`}
                      onClick={() => send('teacher:setPairingMode', { mode: opt.id })}
                    >
                      <strong>{opt.title}</strong>
                      <span>{opt.sub}</span>
                    </button>
                  );
                })}
              </div>

              <JunctionSettingsPanel settings={settings} send={send} />

              {/* PRIMARY START CTA RIGHT AT EYE LEVEL */}
              <div className="jx-launch-actions">
                <button
                  type="button"
                  className="btn btn-lg btn-agree jx-start-main"
                  disabled={view.participants.length < 2}
                  onClick={() => send('teacher:startGame', { practice: false, totalRounds: settings.rounds })}
                >
                  본 게임 {settings.rounds}라운드 시작
                  <ArrowRightIcon size={19} />
                </button>
                <button
                  type="button"
                  className="btn btn-outline jx-start-sub"
                  disabled={view.participants.length < 2}
                  onClick={() => send('teacher:startGame', { practice: true })}
                >
                  <strong>연습 1라운드</strong>
                  <small>점수 미반영</small>
                </button>
              </div>
              {view.participants.length < 2 && (
                <div className="jx-launch-hint">최소 2명 이상 탑승하면 시작할 수 있어요</div>
              )}
              </>}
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
                  {live ? '지금 보이는 모둠으로 출발해요 · 맨 처음 역할은 무작위' : isPairPreview
                    ? '↑/↓ 버튼으로 2인 1조 짝 순서를 바꿀 수 있어요 · PIN은 길게 눌러 확인'
                    : 'PIN은 길게 눌러 확인해요'}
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
                    const pairIdx = Math.floor(idx / 2) + 1;

                    return (
                      <div key={p.id} className={`jx-student-row ${p.isBot ? 'is-bot' : ''}`}>
                        <span className="jx-student-id">
                          {live ? <span className="jx-pair-tag mono">{idx % teamCount(view.participants.length)+1}호</span> : isPairPreview && <span className="jx-pair-tag mono">{pairIdx}조</span>}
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
        ) : (
          /* ================================================================ */
          /* LIVE GAME: FULL-WIDTH DIRECTOR COMMAND BAR + EYE-LEVEL 2-COL     */
          /* ================================================================ */
          <div className="jx-live-deck">
            {/* FULL-WIDTH DARK-BRASS COMMAND STRIP AT TOP */}
            <section className="jx-director-bar" aria-label="라운드 진행 제어">
              <div className="jx-director-left">
                <span className="jx-round-pill mono">
                  {pub.isPractice ? '연습 R' : `${pub.round} / ${pub.totalRounds}R`}
                </span>
                {!pub.isPractice && pub.phase !== 'DEBRIEF' && (
                  <span className="jx-round-adjust" role="group" aria-label="총 라운드 조정">
                    <button
                      type="button"
                      className="jx-cmd-btn mono"
                      disabled={pub.totalRounds <= pub.round}
                      title="총 라운드 1 줄이기"
                      onClick={() => send('teacher:setTotalRounds', { totalRounds: pub.totalRounds - 1 })}
                    >
                      −R
                    </button>
                    <button
                      type="button"
                      className="jx-cmd-btn mono"
                      disabled={pub.totalRounds >= MAX_ROUNDS_UI}
                      title="총 라운드 1 늘리기"
                      onClick={() => send('teacher:setTotalRounds', { totalRounds: pub.totalRounds + 1 })}
                    >
                      +R
                    </button>
                  </span>
                )}
                <div className="jx-phase-rail" aria-label="진행 단계">
                  {PHASE_STEPS.map((st, idx) => (
                    <span
                      key={st.id}
                      className={`jx-phase-pip ${
                        pub.phase === 'DEBRIEF' || idx < phaseStepIdx
                          ? 'is-done'
                          : idx === phaseStepIdx
                            ? 'is-now'
                            : ''
                      }`}
                    >
                      {st.label}
                    </span>
                  ))}
                  {pub.phase === 'DEBRIEF' && <span className="jx-phase-pip is-now">결산</span>}
                </div>
                {pub.phase !== 'DEBRIEF' && (
                  <div className={`jx-clock-readout mono ${pub.paused ? 'is-paused' : pub.timerRemainingSec <= 15 ? 'is-urgent' : ''}`}>
                    <ClockIcon size={20} color="currentColor" />
                    <span>
                      {Math.floor(pub.timerRemainingSec / 60)}:{String(pub.timerRemainingSec % 60).padStart(2, '0')}
                    </span>
                  </div>
                )}
                {(pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE') && (
                  <span className="jx-ready-pill mono">
                    확정 {readyTrainsCount}/{view.trainOps.length}
                  </span>
                )}
              </div>

              <div className="jx-director-actions">
                {pub.phase !== 'DEBRIEF' && (
                  <>
                    <button
                      type="button"
                      className="jx-cmd-btn"
                      onClick={() => send('teacher:togglePause')}
                    >
                      {pub.paused ? <PlayIcon size={15} /> : <PauseIcon size={15} />}
                      {pub.paused ? '재개' : '일시정지'}
                    </button>
                    <button
                      type="button"
                      className="jx-cmd-btn mono"
                      onClick={() => send('teacher:adjustTimer', { deltaSec: -15 })}
                    >
                      −15초
                    </button>
                    <button
                      type="button"
                      className="jx-cmd-btn mono"
                      onClick={() => send('teacher:adjustTimer', { deltaSec: 15 })}
                    >
                      +15초
                    </button>
                    <button
                      type="button"
                      className="jx-cmd-btn"
                      onClick={() => send('teacher:runBotsNow')}
                    >
                      봇 실행
                    </button>
                    <button
                      type="button"
                      className="jx-cmd-btn is-primary"
                      onClick={() => send('teacher:advancePhase')}
                    >
                      {pub.phase === 'FINALIZE'
                        ? readyTrainsCount < view.trainOps.length
                          ? `강제 마감 (${readyTrainsCount}/${view.trainOps.length})`
                          : '운행 시작'
                        : pub.phase === 'RESOLVE'
                          ? pub.round >= pub.totalRounds
                            ? '최종 결산'
                            : '다음 라운드'
                          : '강제 다음 단계'}
                      <ArrowRightIcon size={16} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`jx-cmd-btn ${pub.phase === 'DEBRIEF' ? 'is-primary' : 'is-subtle'}`}
                  onClick={() => setConfirmReturnLobby(true)}
                >
                  {pub.phase === 'DEBRIEF' ? '대기실로' : '게임 종료'}
                </button>
              </div>
            </section>

            {/* 게임 종료 확인 팝업 (두 게임 공통) */}
            <ConfirmDialog
              open={confirmReturnLobby}
              title={pub.phase === 'DEBRIEF' ? '대기실로 돌아갈까요?' : '게임을 끝내고 대기실로 돌아갈까요?'}
              lines={
                pub.phase === 'DEBRIEF'
                  ? ['학생들은 그대로 방에 남아요.', '같은 학생들과 새 게임을 시작할 수 있어요.']
                  : [
                      `지금 ${pub.round}라운드까지의 점수와 크레딧이 모두 사라져요.`,
                      '학생들은 그대로 방에 남아요.',
                      '되돌릴 수 없어요.',
                    ]
              }
              icon={<AlertIcon size={28} color="#B91C1C" />}
              tone={pub.phase === 'DEBRIEF' ? 'primary' : 'danger'}
              confirmLabel={pub.phase === 'DEBRIEF' ? '대기실로' : '게임 종료'}
              cancelLabel="계속 진행"
              onCancel={() => setConfirmReturnLobby(false)}
              onConfirm={() => {
                setConfirmReturnLobby(false);
                send('teacher:returnToLobby');
              }}
            />

            <LiveJoinDock
              roomCode={pub.roomCode}
              qrSrc={qrDataUrl}
              joinHint={shortJoinUrl}
              people={view.participants
                .filter((p) => !p.isBot && !p.kicked)
                .map((p) => ({
                  id: p.id,
                  name: p.name,
                  connected: p.connected,
                  group: p.trainNumber ? `${p.trainNumber}호` : undefined,
                }))}
              rejoinNote="다른 기기라면 이름과 PIN으로 들어와요. PIN은 열차·학생 관리 탭에 있어요."
              quiet={pub.phase === 'DEBRIEF'}
            />

            {/* VIEWPORT-FITTED 2-COLUMN STAGE (BOARD LEFT + TABBED OPS DRAWER RIGHT) */}
            <div className="jx-live-grid is-board-first has-side-dock">
              {/* LEFT: FULL-HEIGHT LIVE 3D BOARD AT EYE LEVEL */}
              <section className="jx-board-stage" aria-label="실시간 철도 지도">
                <div className="jx-board-stage-head">
                  <span className="jx-board-stage-title">
                    <TrainIcon size={18} color="#066E50" />
                    {PHASE_NAMES_KR[pub.phase] ?? pub.phase} · 열차 {pub.trains.length}대
                  </span>
                  <button className="btn btn-sm btn-outline" onClick={() => setClassic3D(v => !v)}>
                    {classic3D ? '평면 보기' : '3D 보기'}
                  </button>
                  <span className="jx-board-stage-sub">
                    맵 {pub.map.preset}
                    {pub.map.variation && pub.map.variation !== 'classic' ? ' · 이번 판 새 지도' : ''}
                    {(pub.map.mysteryBoxes?.length ?? 0) > 0 ? ` · 물음표 상자 ${pub.map.mysteryBoxes!.length}개` : ''}
                  </span>
                </div>
                <div className={classic3D ? "jx-board-stage-canvas" : "jx-board-stage-canvas jx-board-stage-2d"}>
                  {classic3D ? <LazyTransitBoard3D board={pub} /> : <TransitBoardCanvas board={pub} />}
                </div>
              </section>

              {/* 열차·학생 관리: 넓은 화면에서는 지도 옆 칸에 붙어 있다(지도를 가리지 않음). 좁은 화면에서는 오른쪽 탭으로 연다. */}
              <SidePanel
                title="열차 · 학생 관리"
                tabLabel="열차·학생 관리"
                tabIcon={<UsersIcon size={18} color="#F2C96B" />}
                storageKey="junction.teacher.dock"
                width={440}
                dock
                defaultOpen
                className="jx-ops-side"
              >
                <div className="jx-ops-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={opsTab === 'trains'}
                    className={`jx-ops-tab ${opsTab === 'trains' ? 'is-on' : ''}`}
                    onClick={() => setOpsTab('trains')}
                  >
                    <TrainIcon size={16} /> 열차 · 점수 ({view.trainOps.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={opsTab === 'students'}
                    className={`jx-ops-tab ${opsTab === 'students' ? 'is-on' : ''}`}
                    onClick={() => setOpsTab('students')}
                  >
                    <UsersIcon size={16} /> 학생 · PIN ({view.participants.length})
                  </button>
                </div>

                {opsTab === 'trains' ? (
                  <div className="jx-ops-body">
                    <input
                      className="input-field jx-ops-reason"
                      placeholder="조정 사유 (선택 · 예: 협동 보너스)"
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value)}
                    />
                    <div className="jx-ops-scroll">
                      {view.trainOps.map((tr) => (
                        <div key={tr.trainId} className="jx-train-op-card" style={{ borderLeftColor: tr.color }}>
                          <div className="jx-train-op-head">
                            <div className="jx-train-op-id">
                              <span className="train-swatch" style={{ background: tr.color, width: 14, height: 14 }} />
                              <strong>{tr.numberLabel}호</strong>
                              <span>{tr.displayName}</span>
                            </div>
                            <div className="jx-train-op-stats mono">
                              <span className={`jx-dot-chip ${tr.hasDraftRoute ? 'is-done' : ''}`}>경로</span>
                              <span className={`jx-dot-chip ${tr.hasBuildChoice ? 'is-done' : ''}`}>선로</span>
                              <strong>
                                {tr.score}점 · {tr.credits}C
                              </strong>
                            </div>
                          </div>

                          <div className="jx-train-op-btns">
                            <button
                              type="button"
                              className="jx-op-pill"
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
                              type="button"
                              className="jx-op-pill"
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
                              type="button"
                              className="jx-op-pill is-green"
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
                              type="button"
                              className="jx-op-pill is-red"
                              onClick={() =>
                                send('teacher:adjustTrain', {
                                  trainId: tr.trainId,
                                  creditDelta: 0,
                                  scoreDelta: -1,
                                  reason: adjustReason || '교사 벌점 -1점',
                                })
                              }
                            >
                              -1점
                            </button>
                            <button
                              type="button"
                              className={`jx-op-pill ${tr.partnerTakeoverEnabled ? 'is-amber' : ''}`}
                              onClick={() => send('teacher:toggleTakeover', { trainId: tr.trainId })}
                              title="파트너 오프라인 시 대리 입력 허용"
                            >
                              {tr.partnerTakeoverEnabled ? '대리 ON' : '대리'}
                            </button>
                          </div>
                        </div>
                      ))}
                      {view.adjustmentLogs.length > 0 && (
                        <div className="jx-log-box">
                          <div className="jx-log-title">최근 교사 조정 기록</div>
                          {view.adjustmentLogs.slice(0, 4).map((log) => (
                            <div key={log.id} className="jx-log-item">
                              R{log.round} · <strong>{log.trainLabel}</strong> (
                              {log.creditDelta >= 0 ? `+${log.creditDelta}C` : `${log.creditDelta}C`},{' '}
                              {log.scoreDelta >= 0 ? `+${log.scoreDelta}점` : `${log.scoreDelta}점`}) — {log.reason}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="jx-ops-body">
                    <div className="jx-ops-scroll">
                      {view.participants.map((p) => {
                        const isRevealed = revealedPinId === p.id;
                        return (
                          <div key={p.id} className={`jx-student-row ${p.kicked ? 'is-kicked' : ''}`}>
                            <span className="jx-student-id">
                              <span
                                className="jx-online-dot"
                                style={{
                                  background: p.kicked
                                    ? '#C52840'
                                    : p.connected || p.isBot
                                      ? '#066E50'
                                      : '#94A3B8',
                                }}
                                title={p.kicked ? '퇴장됨' : p.connected || p.isBot ? '접속 중' : '자리비움'}
                              />
                              <strong>{p.trainNumber ? `${p.trainNumber}호` : p.isSpectator ? '관전' : '-'}</strong>
                              <span>{p.name}</span>
                              <span className="jx-pair-tag">
                                {p.isSpectator
                                  ? '관전'
                                  : p.role === 'driver'
                                    ? '기관사'
                                    : p.role === 'stationmaster'
                                      ? '역장'
                                      : '1인'}
                              </span>
                              {p.kicked && (
                                <span
                                  className="badge badge-red"
                                  style={{ padding: '2px 8px', fontSize: 13 }}
                                >
                                  퇴장됨
                                </span>
                              )}
                            </span>

                            <span className="jx-student-tools">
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
                              {!p.isBot && p.kicked ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-agree"
                                  style={{ padding: '4px 10px', minHeight: 32, fontSize: 13 }}
                                  onClick={() => send('teacher:unkickParticipant', { playerId: p.id })}
                                >
                                  복귀
                                </button>
                              ) : (
                                !p.isBot && (
                                  <>
                                    <button
                                      type="button"
                                      className="jx-mini-btn"
                                      title="새 4자리 PIN 재발급"
                                      onClick={() => send('teacher:resetPin', { playerId: p.id })}
                                    >
                                      재발급
                                    </button>
                                    {confirmKickId === p.id ? (
                                      <>
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-danger"
                                          style={{ padding: '4px 10px', minHeight: 32, fontSize: 13 }}
                                          onClick={() => {
                                            send('teacher:kickParticipant', { playerId: p.id });
                                            setConfirmKickId(null);
                                          }}
                                        >
                                          확인
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-ghost"
                                          style={{ padding: '4px 8px', minHeight: 32, fontSize: 13 }}
                                          onClick={() => setConfirmKickId(null)}
                                        >
                                          취소
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        className="jx-mini-btn is-kick"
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
                  </div>
                )}
              </SidePanel>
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
