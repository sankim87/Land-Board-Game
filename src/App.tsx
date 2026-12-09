import React, { useEffect, useRef, useState } from 'react';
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
  resetTransportModeCache,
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
  const [retryingMode, setRetryingMode] = useState(false);
  const [joinTab, setJoinTab] = useState<'student' | 'display' | 'pair'>('student');
  const [showPinField, setShowPinField] = useState(false);
  const [directStudentRoom, setDirectStudentRoom] = useState<string | null>(null);
  const [allowLateJoin, setAllowLateJoin] = useState(false);
  const directNameInputRef = useRef<HTMLInputElement | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [roomPeek, setRoomPeek] = useState<RoomPeekResult | 'NOT_FOUND' | null>(null);
  const [displayCode, setDisplayCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const portalStageRef = useRef<HTMLDivElement | null>(null);

  // 8-A Scroll-linked depth parallax (--scroll-p) & subtle opposing pointer tilt (--px, --py)
  useEffect(() => {
    if (active.kind !== 'portal' || directStudentRoom) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;

    const updateScroll = () => {
      rafId = 0;
      const el = portalStageRef.current;
      if (!el) return;
      const p = Math.max(0, Math.min(1, window.scrollY / 420));
      el.style.setProperty('--scroll-p', p.toFixed(3));
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateScroll);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (reduced || !portalStageRef.current) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      portalStageRef.current.style.setProperty('--px', nx.toFixed(3));
      portalStageRef.current.style.setProperty('--py', ny.toFixed(3));
    };

    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    if (!reduced) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [active.kind, directStudentRoom]);

  const retryTransportDetect = async () => {
    setRetryingMode(true);
    try {
      resetTransportModeCache();
      const mode = await detectTransportMode();
      setTransportMode(mode);
    } finally {
      setRetryingMode(false);
    }
  };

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

  // U-3: Auto-focus student name input immediately when landing via QR / direct invite link
  useEffect(() => {
    if (active.kind === 'portal' && directStudentRoom) {
      const id = window.setTimeout(() => {
        directNameInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [active.kind, directStudentRoom]);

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
  }, [joinCode, transportMode]);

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
      setDirectStudentRoom(r);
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
    setDirectStudentRoom(null);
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
      const shouldLateJoin =
        allowLateJoin || (Boolean(roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.phase !== 'LOBBY') && !joinPin.trim());
      const data = await joinRoom(code, joinName, joinPin || undefined, {
        allowLateJoin: shouldLateJoin,
      });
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
      style={active.kind === 'display' ? { left: 26, bottom: 72 } : { left: 18 }}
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
        <GuidedTutorial open={tutorialOpen} context="teacher" onClose={() => setTutorialOpen(false)} />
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
        <GuidedTutorial open={tutorialOpen} context="student" onClose={() => setTutorialOpen(false)} />
        {demoBar}
      </>
    );
  }

  const savedHost = loadHostSession();
  const isInProgressRoom = Boolean(roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.phase !== 'LOBBY');

  // U-3: Dedicated focused Student Join screen when scanned via QR (?view=student&room=XXXXXX)
  if (directStudentRoom) {
    return (
      <div className="lbg-stage">
        {transportMode === 'LOCAL' && (
          <div className="local-mode-banner" role="alert">
            <span>⚠️ 선생님 화면과 연결되지 않았어요 · 한 기기 체험 모드</span>
            <button
              type="button"
              className="btn btn-sm btn-dark"
              disabled={retryingMode}
              onClick={() => void retryTransportDetect()}
            >
              {retryingMode ? '확인 중...' : '다시 연결 시도'}
            </button>
          </div>
        )}

        <header className="atelier-topbar">
          <div className="atelier-brand">
            <img
              src={`${import.meta.env.BASE_URL}assets/png/locomotive-icon.png`}
              alt=""
              className="atelier-brand-img"
            />
            <span className="atelier-brand-name">분기점 학생 입장</span>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => setTutorialOpen(true)}>
            <BookIcon size={16} /> 규칙 보기
          </button>
        </header>

        <main className="portal-minimal" style={{ justifyContent: 'flex-start', paddingTop: 32 }}>
          <div className="ticket-card" style={{ width: '100%', maxWidth: 440, padding: '26px 24px', display: 'grid', gap: 16 }}>
            <div style={{ textAlign: 'center', display: 'grid', gap: 6 }}>
              <span className="badge badge-green" style={{ justifySelf: 'center', fontSize: 14, padding: '5px 14px' }}>
                교실 방 코드 #{joinCode}
              </span>
              <h1 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 900, letterSpacing: '-0.03em' }}>
                이름을 입력하고 바로 입장해요
              </h1>
              {roomPeek === 'NOT_FOUND' && (
                <div style={{ fontSize: 14, color: 'var(--accent-crimson)', fontWeight: 700 }}>
                  해당 6자리 방을 찾을 수 없어요. 선생님께 코드를 다시 확인해 주세요.
                </div>
              )}
              {roomPeek && roomPeek !== 'NOT_FOUND' && (
                <div style={{ fontSize: 14, color: '#066E50', fontWeight: 700 }}>
                  방 확인됨 · 현재 {roomPeek.participantsCount}/30명 ·{' '}
                  {roomPeek.phase === 'LOBBY' ? '입장 대기 중' : '진행 중 (PIN 재입장 또는 지각 합류)'}
                </div>
              )}
            </div>

            <form onSubmit={handleStudentJoin} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 800 }}>
                <span>내 이름</span>
                <input
                  ref={directNameInputRef}
                  className="input-field"
                  style={{ fontSize: 16, minHeight: 48 }}
                  placeholder="예: 민수"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  maxLength={14}
                  required
                />
              </label>

              {showPinField || isInProgressRoom ? (
                <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 800 }}>
                  <span>재입장 PIN 4자리 (끊긴 학생만 입력)</span>
                  <input
                    className={`input-field ${joinPin ? 'mono' : ''}`}
                    inputMode="numeric"
                    placeholder="예: 4821 (처음 입장이면 비워 두세요)"
                    value={joinPin}
                    onChange={(e) => setJoinPin(e.target.value)}
                    maxLength={4}
                  />
                </label>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ justifySelf: 'start', padding: '4px 2px', minHeight: 30, fontSize: 14 }}
                  onClick={() => setShowPinField(true)}
                >
                  끊긴 방 재입장 PIN 입력하기
                </button>
              )}

              {isInProgressRoom && !joinPin.trim() && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--ink-secondary)',
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: 'var(--surface-ticket)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={allowLateJoin}
                    onChange={(e) => setAllowLateJoin(e.target.checked)}
                  />
                  <span>진행 중인 방에 지각 합류 (빈 짝 합류 또는 관전)</span>
                </label>
              )}

              {formError && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    background: 'var(--accent-crimson-soft)',
                    color: 'var(--accent-crimson-ink)',
                    fontSize: 14,
                    fontWeight: 700,
                  }}
                >
                  {formError}
                </div>
              )}

              <button type="submit" className="btn btn-lg btn-agree" disabled={busy}>
                {busy ? '입장 중...' : '열차에 탑승하기'}
                <ArrowRightIcon size={17} />
              </button>
            </form>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px dashed var(--border-light)' }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ fontSize: 13.5 }}
                onClick={() => setTutorialOpen(true)}
              >
                <BookIcon size={15} /> 게임 규칙 배우기
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ fontSize: 13.5 }}
                onClick={() => {
                  setDirectStudentRoom(null);
                  replaceBrowserUrl(getAppBaseUrl());
                }}
              >
                전체 메뉴 보기
              </button>
            </div>
          </div>
        </main>

        <GuidedTutorial open={tutorialOpen} context="student" onClose={() => setTutorialOpen(false)} />
      </div>
    );
  }

  return (
    <div className="lbg-stage">
      {/* B-7: Prominent LOCAL mode warning banner */}
      {transportMode === 'LOCAL' && (
        <div className="local-mode-banner" role="alert">
          <span>
            ⚠️ <strong>선생님 화면과 연결되지 않았어요</strong> · 현재 한 기기 체험 모드(LOCAL)로 동작 중입니다.
          </span>
          <button
            type="button"
            className="btn btn-sm btn-dark"
            disabled={retryingMode}
            onClick={() => void retryTransportDetect()}
          >
            {retryingMode ? '확인 중...' : '다시 연결 시도'}
          </button>
        </div>
      )}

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
              style={{ fontSize: 12 }}
            >
              {transportModeLabel(transportMode)}
            </span>
          )}
        </div>

        <button className="btn btn-sm btn-agree" onClick={() => setTutorialOpen(true)}>
          <BookIcon size={16} /> 모션 가이드 · Q&A
        </button>
      </header>

      {/* Calm Focused Centerpiece — Primary Game #1: 분기점 (PR #6 3D Diorama + Firebase Realtime) */}
      <main className="portal-minimal">
        <div className="portal-hero-box">
          {/* 8-A 4-Layer Object-Separated 2.5D Miniature Diorama (bg < mid < hero < fg) */}
          <div
            ref={portalStageRef}
            className="portal-sculpture-stage is-cinematic-diorama"
            aria-hidden="true"
          >
            <img
              src={`${import.meta.env.BASE_URL}assets/png/railway-valley-bg.jpg`}
              alt=""
              className="portal-bg-plate"
            />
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
            <img
              src={`${import.meta.env.BASE_URL}assets/png/golden-pass-crest.png`}
              alt=""
              className="portal-png-fg"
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
                fontSize: 13.5,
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
                  <div style={{ fontSize: 13.5, color: 'var(--accent-crimson)', fontWeight: 700 }}>
                    해당 6자리 방을 찾을 수 없어요.
                  </div>
                )}
                {roomPeek && roomPeek !== 'NOT_FOUND' && (
                  <div style={{ fontSize: 13.5, color: '#066E50', fontWeight: 700 }}>
                    방 확인됨 · 현재 {roomPeek.participantsCount}/30명 ·{' '}
                    {roomPeek.phase === 'LOBBY' ? '입장 대기 중' : '진행 중 (PIN 재입장 또는 지각 합류)'}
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
                    style={{ justifySelf: 'start', padding: '2px 4px', minHeight: 28, fontSize: 13.5 }}
                    onClick={() => setShowPinField(true)}
                  >
                    끊긴 방 재입장 PIN 입력
                  </button>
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
                <span style={{ fontSize: 14, color: 'var(--ink-secondary)', fontWeight: 600 }}>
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

            {formError && (
              <div
                role="alert"
                style={{
                  padding: '9px 12px',
                  borderRadius: 9,
                  background: 'var(--accent-crimson-soft)',
                  color: 'var(--accent-crimson-ink)',
                  fontSize: 13.5,
                  fontWeight: 700,
                }}
              >
                {formError}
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
                <span className="badge badge-amber" style={{ fontSize: 12 }}>
                  플레이 가능 · A2 v1.4
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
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

      <GuidedTutorial open={tutorialOpen} context="portal" onClose={() => setTutorialOpen(false)} />
    </div>
  );
};
