import React, { useEffect, useState } from 'react';
import {
  buildAppUrl,
  buildDisplayUrl,
  buildTeacherUrl,
  getAppBaseUrl,
} from '../platform/shell/joinUrl.js';
import {
  clearHostSession,
  clearStudentSession,
  loadHostSession,
  loadStudentSession,
  saveHostSession,
  saveStudentSession,
} from '../platform/shell/safeStorage.js';
import {
  detectTransportMode,
  transportModeLabel,
  type TransportMode,
} from '../platform/transport/backendMode.js';
import type { RoomPeekResult } from '../platform/transport/firebase/roomOps.js';
import {
  createDemoRoom,
  createRoom,
  joinRoom,
  peekRoom,
  reconnectRoom,
} from '../platform/transport/roomClient.js';
import { ColorAtlasStage } from './components/color-atlas/ColorAtlasStage.js';
import { ClassroomDisplay } from './components/display/ClassroomDisplay.js';
import { ArrowRightIcon, BookIcon } from './components/icons/GameIcons.js';
import { StudentMobile } from './components/student/StudentMobile.js';
import { TeacherConsole } from './components/teacher/TeacherConsole.js';
import { GuidedTutorial } from './components/tutorial/GuidedTutorial.js';

type ActiveView =
  | { kind: 'portal' }
  | { kind: 'color-atlas' }
  | { kind: 'teacher'; roomCode: string; hostToken: string }
  | { kind: 'display'; roomCode: string }
  | { kind: 'student'; roomCode: string; playerId: string; pin: string };

interface DemoSwitchContext {
  roomCode: string;
  hostToken: string;
  playerId: string;
  pin: string;
}

function replaceBrowserUrl(url: string): void {
  try {
    window.history.replaceState(null, '', url);
  } catch {
    // ignore history restriction
  }
}

export const App: React.FC = () => {
  const [active, setActive] = useState<ActiveView>({ kind: 'portal' });
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [demoCtx, setDemoCtx] = useState<DemoSwitchContext | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode | null>(null);
  const [joinTab, setJoinTab] = useState<'student' | 'display' | 'pair'>('student');
  const [showPinField, setShowPinField] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [roomPeek, setRoomPeek] = useState<RoomPeekResult | 'NOT_FOUND' | null>(null);
  const [displayCode, setDisplayCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detect active transport mode on startup (FIREBASE -> SERVER -> LOCAL)
  useEffect(() => {
    let alive = true;
    void detectTransportMode().then((mode) => {
      if (alive) setTransportMode(mode);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Live room peek when student enters a 6-digit code
  useEffect(() => {
    const clean = joinCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      setRoomPeek(null);
      return;
    }
    let alive = true;
    void peekRoom(clean).then((res) => {
      if (alive) setRoomPeek(res);
    });
    return () => {
      alive = false;
    };
  }, [joinCode]);

  // Read URL query params for direct game selection / QR scan / projector / teacher reload recovery
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get('game');
    const v = params.get('view');
    const r = (params.get('room') ?? '').trim();

    if (g === 'color-atlas') {
      setActive({ kind: 'color-atlas' });
      return;
    }
    if (v === 'display' && r) {
      setActive({ kind: 'display', roomCode: r });
      return;
    }
    if (v === 'student' && r) {
      setJoinCode(r);
      const saved = loadStudentSession();
      if (saved && saved.roomCode === r) {
        void reconnectRoom(saved.roomCode, saved.playerId, saved.pin, saved.playerName)
          .then((d) => {
            if (d.ok) {
              setActive({
                kind: 'student',
                roomCode: saved.roomCode,
                playerId: d.playerId ?? saved.playerId,
                pin: d.pin ?? saved.pin,
              });
            }
          })
          .catch(() => {});
      }
      return;
    }
    if (v === 'teacher' && r) {
      const savedHost = loadHostSession();
      if (savedHost && savedHost.roomCode === r) {
        setActive({ kind: 'teacher', roomCode: r, hostToken: savedHost.hostToken });
      }
    }
  }, []);

  const exitToPortal = async (opts?: { clearHost?: boolean; clearStudent?: boolean }) => {
    const prevRoomCode =
      active.kind === 'teacher' || active.kind === 'display' || active.kind === 'student'
        ? active.roomCode
        : null;
    if (opts?.clearHost) {
      clearHostSession();
      setDemoCtx(null);
    }
    if (opts?.clearStudent) {
      clearStudentSession();
    }
    if (prevRoomCode && (opts?.clearHost || demoCtx?.roomCode === prevRoomCode)) {
      if (transportMode === 'FIREBASE') {
        import('../platform/transport/firebase/index.js')
          .then((fb) => fb.fbReleaseHost(prevRoomCode, true))
          .catch(() => {});
      }
      setDemoCtx(null);
    }
    replaceBrowserUrl(getAppBaseUrl());
    setActive({ kind: 'portal' });
  };

  const openColorAtlas = () => {
    replaceBrowserUrl(buildAppUrl({ game: 'color-atlas' }));
    setActive({ kind: 'color-atlas' });
  };

  const createTeacherRoom = async () => {
    setBusy(true);
    setFormError(null);
    try {
      const data = await createRoom();
      saveHostSession({ roomCode: data.roomCode, hostToken: data.hostToken, savedAt: Date.now() });
      setDemoCtx(null);
      replaceBrowserUrl(buildTeacherUrl(data.roomCode));
      setActive({ kind: 'teacher', roomCode: data.roomCode, hostToken: data.hostToken });
    } catch (err) {
      setFormError(`방 생성 실패 (${err instanceof Error ? err.message : '서버 연결 오류'})`);
    } finally {
      setBusy(false);
    }
  };

  const launchInstantDemo = async (
    botCount = 5,
    pairingMode: 'auto' | 'pair' = 'auto',
    initialRole: 'display' | 'student' | 'teacher' = 'display',
  ) => {
    setBusy(true);
    setFormError(null);
    try {
      const data = await createDemoRoom({
        studentName: '지우(나)',
        botCount,
        pairingMode,
        autoStart: true,
        startNegotiate: initialRole === 'display',
      });
      const ctx: DemoSwitchContext = {
        roomCode: data.roomCode,
        hostToken: data.hostToken,
        playerId: data.demoStudent.id,
        pin: data.demoStudent.pin,
      };
      setDemoCtx(ctx);
      saveHostSession({ roomCode: ctx.roomCode, hostToken: ctx.hostToken, savedAt: Date.now() });
      saveStudentSession({
        roomCode: ctx.roomCode,
        playerId: ctx.playerId,
        playerName: data.demoStudent.name,
        pin: ctx.pin,
        savedAt: Date.now(),
      });
      if (initialRole === 'display') {
        setActive({ kind: 'display', roomCode: ctx.roomCode });
      } else if (initialRole === 'teacher') {
        setActive({ kind: 'teacher', roomCode: ctx.roomCode, hostToken: ctx.hostToken });
      } else {
        setActive({
          kind: 'student',
          roomCode: ctx.roomCode,
          playerId: ctx.playerId,
          pin: ctx.pin,
        });
      }
    } catch (err) {
      setFormError(`체험 방 생성 실패 (${err instanceof Error ? err.message : '서버 연결 오류'})`);
    } finally {
      setBusy(false);
    }
  };

  const handleStudentJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const code = joinCode.trim();
      const data = await joinRoom(code, joinName, joinPin || undefined);
      if (!data.ok || !data.roomCode || !data.playerId || !data.pin) {
        setFormError(data.error ?? '입장에 실패했어요.');
        return;
      }
      saveStudentSession({
        roomCode: data.roomCode,
        playerId: data.playerId,
        playerName: data.playerName ?? joinName,
        pin: data.pin,
        savedAt: Date.now(),
      });
      setActive({
        kind: 'student',
        roomCode: data.roomCode,
        playerId: data.playerId,
        pin: data.pin,
      });
    } catch (err) {
      setFormError(
        err instanceof Error ? `연결 실패: ${err.message}` : '서버 연결에 실패했어요.',
      );
    } finally {
      setBusy(false);
    }
  };

  const openDisplayWindow = (code: string) => {
    window.open(buildDisplayUrl(code), '_blank');
  };

  // Floating 3-Screen Demo Switcher
  const demoBar = demoCtx && active.kind !== 'portal' && active.kind !== 'color-atlas' && (
    <div
      className="demo-switcher-dock"
      style={active.kind === 'display' ? { right: 18 } : { left: 18 }}
    >
      <span
        style={{
          fontSize: 12,
          fontWeight: 700,
          color: '#64748B',
          paddingLeft: 8,
          paddingRight: 4,
        }}
      >
        화면 전환
      </span>
      <button
        className={`btn btn-sm ${active.kind === 'display' ? 'btn-agree' : 'btn-ghost'}`}
        onClick={() => setActive({ kind: 'display', roomCode: demoCtx.roomCode })}
      >
        3D 전광판
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'teacher' ? 'btn-agree' : 'btn-ghost'}`}
        onClick={() =>
          setActive({ kind: 'teacher', roomCode: demoCtx.roomCode, hostToken: demoCtx.hostToken })
        }
      >
        교사 콘솔
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'student' ? 'btn-agree' : 'btn-ghost'}`}
        onClick={() =>
          setActive({
            kind: 'student',
            roomCode: demoCtx.roomCode,
            playerId: demoCtx.playerId,
            pin: demoCtx.pin,
          })
        }
      >
        학생 폰
      </button>
    </div>
  );

  if (active.kind === 'color-atlas') {
    return <ColorAtlasStage onExit={() => void exitToPortal()} />;
  }

  if (active.kind === 'display') {
    return (
      <>
        <ClassroomDisplay
          key={`disp-${active.roomCode}`}
          roomCode={active.roomCode}
          onExit={() => void exitToPortal()}
        />
        {demoBar}
      </>
    );
  }

  if (active.kind === 'teacher') {
    return (
      <>
        <TeacherConsole
          key={`teach-${active.roomCode}`}
          roomCode={active.roomCode}
          hostToken={active.hostToken}
          onOpenDisplayWindow={openDisplayWindow}
          onOpenTutorial={() => setTutorialOpen(true)}
          onExit={() => void exitToPortal({ clearHost: true })}
        />
        <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        {demoBar}
      </>
    );
  }

  if (active.kind === 'student') {
    return (
      <>
        <StudentMobile
          key={`stu-${active.roomCode}-${active.playerId}`}
          roomCode={active.roomCode}
          playerId={active.playerId}
          pin={active.pin}
          onOpenTutorial={() => setTutorialOpen(true)}
          onExit={() => void exitToPortal({ clearStudent: true })}
        />
        <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        {demoBar}
      </>
    );
  }

  const savedHost = loadHostSession();

  return (
    <div className="lbg-stage">
      {/* Ultra-Minimal Editorial Header */}
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img
            src={`${import.meta.env.BASE_URL}assets/png/locomotive-icon.png`}
            alt=""
            className="atelier-brand-img"
          />
          <span className="atelier-brand-name">Land Board Game</span>
          {transportMode && (
            <span
              className={`badge ${
                transportMode === 'FIREBASE'
                  ? 'badge-green'
                  : transportMode === 'SERVER'
                    ? 'badge-dark'
                    : 'badge-amber'
              }`}
              style={{ fontSize: 11.5 }}
            >
              {transportModeLabel(transportMode)}
            </span>
          )}
        </div>

        <button className="btn btn-sm btn-ghost" onClick={() => setTutorialOpen(true)}>
          <BookIcon size={16} /> 1분 규칙
        </button>
      </header>

      {/* Calm Focused Centerpiece — Primary Game #1: 분기점 (PR #6 3D Diorama + Firebase Realtime) */}
      <main className="portal-minimal">
        <div className="portal-hero-box">
          {/* Transparent-PNG 3D Sculpted Miniature Showcase */}
          <div className="portal-sculpture-stage" aria-hidden="true">
            <div className="portal-sculpture-glow" />
            <img
              src={`${import.meta.env.BASE_URL}assets/png/stone-bridge.png`}
              alt=""
              className="portal-png-side is-left"
            />
            <img
              src={`${import.meta.env.BASE_URL}assets/png/fountain-plaza.png`}
              alt=""
              className="portal-png-side is-right"
            />
            <img
              src={`${import.meta.env.BASE_URL}assets/png/locomotive-hero.png`}
              alt="분기점 에메랄드 브라스 증기 기관차 미니어처"
              className="portal-png-main"
            />
          </div>

          <div>
            <h1 className="portal-h1">분기점</h1>
            <p className="portal-lead">
              통행권과 크레딧으로 노선을 여는 3D 철도 협상 보드게임
            </p>
          </div>

          {/* Strictly 2 Primary Actions */}
          <div className="portal-primary-actions">
            <button
              className="btn btn-lg btn-agree"
              disabled={busy}
              onClick={() => void launchInstantDemo(5, 'auto', 'display')}
            >
              3D 보드 바로 체험하기
              <ArrowRightIcon size={17} />
            </button>
            <button
              className="btn btn-lg btn-outline"
              disabled={busy}
              onClick={() => void createTeacherRoom()}
            >
              교사 방 만들기
            </button>
          </div>

          {savedHost && transportMode === 'FIREBASE' && (
            <div
              style={{
                width: '100%',
                maxWidth: 480,
                padding: '9px 14px',
                borderRadius: 12,
                background: '#fffdf9',
                border: '1px dashed #d6cbb5',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 13,
              }}
            >
              <span style={{ color: 'var(--ink-secondary)' }}>
                이전 교사 방 <strong className="mono">#{savedHost.roomCode}</strong> 복구 가능
              </span>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  replaceBrowserUrl(buildTeacherUrl(savedHost.roomCode));
                  setActive({
                    kind: 'teacher',
                    roomCode: savedHost.roomCode,
                    hostToken: savedHost.hostToken,
                  });
                }}
              >
                이어서 열기
              </button>
            </div>
          )}

          {/* Single Compact Join Tray (1 active flow at a time) */}
          <div className="portal-join-tray">
            <div className="portal-join-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={joinTab === 'student'}
                className={`portal-join-tab ${joinTab === 'student' ? 'is-active' : ''}`}
                onClick={() => {
                  setJoinTab('student');
                  setFormError(null);
                }}
              >
                학생 입장
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={joinTab === 'display'}
                className={`portal-join-tab ${joinTab === 'display' ? 'is-active' : ''}`}
                onClick={() => {
                  setJoinTab('display');
                  setFormError(null);
                }}
              >
                전광판 연결
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={joinTab === 'pair'}
                className={`portal-join-tab ${joinTab === 'pair' ? 'is-active' : ''}`}
                onClick={() => {
                  setJoinTab('pair');
                  setFormError(null);
                }}
              >
                16명 페어 체험
              </button>
            </div>

            {joinTab === 'student' && (
              <form onSubmit={handleStudentJoin} style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input
                    className={`input-field ${joinCode ? 'mono' : ''}`}
                    placeholder="방 코드 6자리"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    required
                  />
                  <input
                    className="input-field"
                    placeholder="내 이름"
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    required
                  />
                </div>

                {roomPeek === 'NOT_FOUND' && (
                  <div style={{ fontSize: 12.5, color: 'var(--accent-crimson)', fontWeight: 700 }}>
                    해당 6자리 방을 찾을 수 없어요.
                  </div>
                )}
                {roomPeek && roomPeek !== 'NOT_FOUND' && (
                  <div style={{ fontSize: 12.5, color: '#066E50', fontWeight: 700 }}>
                    방 확인됨 · 현재 {roomPeek.participantsCount}/30명 ·{' '}
                    {roomPeek.phase === 'LOBBY' ? '입장 대기 중' : '진행 중 (PIN 재입장)'}
                  </div>
                )}

                {showPinField ? (
                  <input
                    className={`input-field ${joinPin ? 'mono' : ''}`}
                    placeholder="재입장 PIN 4자리 (선택)"
                    value={joinPin}
                    onChange={(e) => setJoinPin(e.target.value)}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ justifySelf: 'start', padding: '2px 4px', minHeight: 24, fontSize: 12.5 }}
                    onClick={() => setShowPinField(true)}
                  >
                    끊긴 방 재입장 PIN 입력
                  </button>
                )}

                {formError && (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: 9,
                      background: 'var(--accent-crimson-soft)',
                      color: 'var(--accent-crimson-ink)',
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    {formError}
                  </div>
                )}

                <button type="submit" className="btn btn-dark" disabled={busy}>
                  입장하기
                </button>
              </form>
            )}

            {joinTab === 'display' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className={`input-field ${displayCode ? 'mono' : ''}`}
                  placeholder="교실 방 코드 6자리"
                  value={displayCode}
                  onChange={(e) => setDisplayCode(e.target.value)}
                />
                <button
                  className="btn btn-dark"
                  style={{ flexShrink: 0 }}
                  disabled={!displayCode.trim()}
                  onClick={() => setActive({ kind: 'display', roomCode: displayCode.trim() })}
                >
                  열기
                </button>
              </div>
            )}

            {joinTab === 'pair' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 13.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
                  기관사↔역장 2인 1조 교대 모드로 8×8 대형 맵 체험
                </span>
                <button
                  className="btn btn-sm btn-dark"
                  style={{ flexShrink: 0 }}
                  disabled={busy}
                  onClick={() => void launchInstantDemo(15, 'pair', 'display')}
                >
                  시작
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Lower Game Selection Section — Game #2: 컬러 아틀라스 (PR #5) */}
        <section className="portal-secondary-games" aria-label="다른 게임 선택">
          <div className="portal-secondary-label">함께 즐길 수 있는 다른 보드게임</div>
          <div className="atlas-game-card">
            <div className="atlas-game-thumb" aria-hidden="true">
              <img
                src={`${import.meta.env.BASE_URL}color-atlas/assets/images/hero-key-art.webp`}
                alt=""
                className="atlas-game-thumb-bg"
              />
              <img
                src={`${import.meta.env.BASE_URL}color-atlas/assets/pieces/capital.webp`}
                alt=""
                className="atlas-game-thumb-piece"
              />
            </div>

            <div style={{ display: 'grid', gap: 4 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 18, fontWeight: 900, letterSpacing: '-0.025em', color: 'var(--ink-primary)' }}>
                  컬러 아틀라스 (Color Atlas)
                </strong>
                <span className="badge badge-amber" style={{ fontSize: 11.5 }}>
                  플레이 가능 · A2 v1.4
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                육각 대륙 팀 영토전 · 포위 반전 · 랜드마크 노선 · 입체 보드 스튜디오 (교사/학생 화면 전환 지원)
              </p>
            </div>

            <button
              type="button"
              className="btn btn-dark atlas-game-action"
              onClick={openColorAtlas}
            >
              게임 선택
              <ArrowRightIcon size={16} />
            </button>
          </div>
        </section>
      </main>

      <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
};
