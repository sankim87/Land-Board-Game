import React, { useEffect, useState } from 'react';
import {
  clearHostSession,
  clearStudentSession,
  loadHostSession,
  loadStudentSession,
  saveHostSession,
  saveStudentSession,
} from '../platform/shell/safeStorage.js';
import { ClassroomDisplay } from './components/display/ClassroomDisplay.js';
import { ArrowRightIcon, BookIcon } from './components/icons/GameIcons.js';
import { StudentMobile } from './components/student/StudentMobile.js';
import { TeacherConsole } from './components/teacher/TeacherConsole.js';
import { GuidedTutorial } from './components/tutorial/GuidedTutorial.js';
import { getAppBaseUrl, isStaticModeEnabled, localRoomRuntime } from './runtime/localRoomRuntime.js';

type ActiveView =
  | { kind: 'portal' }
  | { kind: 'teacher'; roomCode: string; hostToken: string }
  | { kind: 'display'; roomCode: string }
  | { kind: 'student'; roomCode: string; playerId: string; pin: string };

interface DemoSwitchContext {
  roomCode: string;
  hostToken: string;
  playerId: string;
  pin: string;
}

type JoinTrayTab = 'student' | 'display' | 'pair';

export const App: React.FC = () => {
  const [active, setActive] = useState<ActiveView>({ kind: 'portal' });
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [demoCtx, setDemoCtx] = useState<DemoSwitchContext | null>(null);
  const [joinTab, setJoinTab] = useState<JoinTrayTab>('student');
  const [showPinField, setShowPinField] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [displayCode, setDisplayCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view');
    const r = params.get('room') ?? '';

    if (v === 'display' && r) {
      setActive({ kind: 'display', roomCode: r });
      return;
    }
    if (v === 'student' && r) {
      setJoinCode(r);
      const saved = loadStudentSession();
      if (saved && saved.roomCode === r) {
        if (isStaticModeEnabled()) {
          if (localRoomRuntime.reconnect(r, saved.playerId, saved.pin)) {
            setActive({
              kind: 'student',
              roomCode: saved.roomCode,
              playerId: saved.playerId,
              pin: saved.pin,
            });
          }
          return;
        }
        fetch(`/api/rooms/${r}/reconnect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: saved.playerId, pin: saved.pin }),
        })
          .then((res) => res.json())
          .then((d: { ok?: boolean }) => {
            if (d.ok) {
              setActive({
                kind: 'student',
                roomCode: saved.roomCode,
                playerId: saved.playerId,
                pin: saved.pin,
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

  const createTeacherRoom = async () => {
    setBusy(true);
    setFormError(null);
    const openLocalRoom = () => {
      const data = localRoomRuntime.createRoom();
      saveHostSession({ roomCode: data.roomCode, hostToken: data.hostToken, savedAt: Date.now() });
      setDemoCtx(null);
      setActive({ kind: 'teacher', roomCode: data.roomCode, hostToken: data.hostToken });
    };
    try {
      if (isStaticModeEnabled()) {
        openLocalRoom();
        return;
      }
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (!res.ok) {
        openLocalRoom();
        return;
      }
      const data = (await res.json()) as { roomCode: string; hostToken: string };
      saveHostSession({ roomCode: data.roomCode, hostToken: data.hostToken, savedAt: Date.now() });
      setDemoCtx(null);
      setActive({ kind: 'teacher', roomCode: data.roomCode, hostToken: data.hostToken });
    } catch {
      openLocalRoom();
    } finally {
      setBusy(false);
    }
  };

  const launchInstantDemo = async (
    botCount = 5,
    pairingMode: 'auto' | 'pair' = 'auto',
    initialScreen: 'display' | 'student' = 'display',
  ) => {
    setBusy(true);
    setFormError(null);
    const applyDemoData = (data: {
      roomCode: string;
      hostToken: string;
      demoStudent: { id: string; name: string; pin: string };
    }) => {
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
      if (initialScreen === 'display') {
        setActive({ kind: 'display', roomCode: ctx.roomCode });
      } else {
        setActive({
          kind: 'student',
          roomCode: ctx.roomCode,
          playerId: ctx.playerId,
          pin: ctx.pin,
        });
      }
    };

    try {
      const localDemoOpts = {
        studentName: '지우(나)',
        botCount,
        pairingMode,
        autoStart: true,
        startNegotiate: initialScreen === 'display',
      };

      if (isStaticModeEnabled()) {
        applyDemoData(localRoomRuntime.createDemoRoom(localDemoOpts));
        return;
      }

      const res = await fetch('/api/rooms/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localDemoOpts),
      });
      if (!res.ok) {
        applyDemoData(localRoomRuntime.createDemoRoom(localDemoOpts));
        return;
      }
      const data = (await res.json()) as {
        roomCode: string;
        hostToken: string;
        demoStudent: { id: string; name: string; pin: string };
      };
      applyDemoData(data);
    } catch {
      applyDemoData(
        localRoomRuntime.createDemoRoom({
          studentName: '지우(나)',
          botCount,
          pairingMode,
          autoStart: true,
          startNegotiate: initialScreen === 'display',
        }),
      );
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
      if (isStaticModeEnabled() || localRoomRuntime.hasLocalRoom(code)) {
        const data = localRoomRuntime.joinParticipant(code, joinName, joinPin || undefined);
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
        return;
      }

      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: joinName, pin: joinPin || undefined }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        roomCode?: string;
        playerId?: string;
        playerName?: string;
        pin?: string;
      };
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
    } catch {
      setFormError('서버 연결에 실패했어요.');
    } finally {
      setBusy(false);
    }
  };

  const openDisplayWindow = (code: string) => {
    window.open(`${getAppBaseUrl()}?view=display&room=${encodeURIComponent(code)}`, '_blank');
  };

  // Compact Floating 3-Screen Switcher during Demo Sessions (bottom-right in 3D Display so bottom-left camera bar is 100% unobstructed!)
  const demoBar = demoCtx && active.kind !== 'portal' && (
    <div
      className="demo-switcher-dock"
      style={active.kind === 'display' ? { right: 20 } : { left: 18 }}
    >
      <button
        className={`btn btn-sm ${active.kind === 'display' ? 'btn-amber' : 'btn-ghost-dark'}`}
        onClick={() => setActive({ kind: 'display', roomCode: demoCtx.roomCode })}
      >
        3D 전광판
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'student' ? 'btn-amber' : 'btn-ghost-dark'}`}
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
      <button
        className={`btn btn-sm ${active.kind === 'teacher' ? 'btn-amber' : 'btn-ghost-dark'}`}
        onClick={() => setActive({ kind: 'teacher', roomCode: demoCtx.roomCode, hostToken: demoCtx.hostToken })}
      >
        교사 콘솔
      </button>
    </div>
  );

  if (active.kind === 'display') {
    return (
      <>
        <ClassroomDisplay key={`disp-${active.roomCode}`} roomCode={active.roomCode} onExit={() => setActive({ kind: 'portal' })} />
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
          onExit={() => {
            clearHostSession();
            setActive({ kind: 'portal' });
          }}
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
          onExit={() => {
            clearStudentSession();
            setActive({ kind: 'portal' });
          }}
        />
        <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        {demoBar}
      </>
    );
  }

  return (
    <div className="lbg-stage">
      {/* Ultra-Minimal Header (Strictly 2 elements: Emblem + Guide) */}
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img
            src="./assets/png/locomotive-icon.png"
            alt=""
            className="atelier-brand-img"
          />
          <span className="atelier-brand-name">분기점</span>
        </div>

        <button className="btn btn-sm btn-ghost" onClick={() => setTutorialOpen(true)}>
          <BookIcon size={16} /> 1분 규칙
        </button>
      </header>

      {/* Calm Focused Centerpiece (Minimum Information Hierarchy) */}
      <main className="portal-minimal">
        <div className="portal-hero-box">
          {/* Transparent-PNG 3D Sculpted Miniature Showcase */}
          <div className="portal-sculpture-stage" aria-hidden="true">
            <div className="portal-sculpture-glow" />
            <img
              src="./assets/png/stone-bridge.png"
              alt=""
              className="portal-png-side is-left"
            />
            <img
              src="./assets/png/fountain-plaza.png"
              alt=""
              className="portal-png-side is-right"
            />
            <img
              src="./assets/png/locomotive-hero.png"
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
      </main>

      <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
};
