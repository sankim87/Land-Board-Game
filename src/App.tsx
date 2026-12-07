import React, { useEffect, useState } from 'react';
import { PLATFORM_GAME_MODES } from '../platform/plugin.js';
import {
  clearHostSession,
  clearStudentSession,
  loadHostSession,
  loadStudentSession,
  saveHostSession,
  saveStudentSession,
} from '../platform/shell/safeStorage.js';
import { ClassroomDisplay } from './components/display/ClassroomDisplay.js';
import {
  ArrowRightIcon,
  BoltIcon,
  BookIcon,
  CompassIcon,
  TrainIcon,
} from './components/icons/GameIcons.js';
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

const JUNCTION_HIGHLIGHTS = [
  {
    color: '#0A6E52',
    title: '유료 다리 3칸 vs 공용 5칸',
    desc: '1턴 먼저 도착하기 위한 통행권 협상 딜레마',
  },
  {
    color: '#1B2632',
    title: '비밀 거래액 완전 비노출',
    desc: '전광판엔 통과·대기만, 정산은 당사자 영수증에',
  },
  {
    color: '#2154B3',
    title: '16~30명 기관사↔역장 페어',
    desc: '라운드마다 역할을 교대해 모두가 능동 참여',
  },
  {
    color: '#C98316',
    title: '광장 포위 공동 무료 개방',
    desc: '4변 완공 시 참여자 전원 통행표 없이 직행',
  },
];

export const App: React.FC = () => {
  const [active, setActive] = useState<ActiveView>({ kind: 'portal' });
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [demoCtx, setDemoCtx] = useState<DemoSwitchContext | null>(null);

  // Student join form state
  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [displayCode, setDisplayCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Read URL query params for QR scan / projector window launch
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

  const launchInstantDemo = async (botCount = 5, pairingMode: 'auto' | 'pair' = 'auto') => {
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
      setActive({
        kind: 'student',
        roomCode: ctx.roomCode,
        playerId: ctx.playerId,
        pin: ctx.pin,
      });
    };

    try {
      if (isStaticModeEnabled()) {
        applyDemoData(
          localRoomRuntime.createDemoRoom({
            studentName: '지우(나)',
            botCount,
            pairingMode,
            autoStart: true,
          }),
        );
        return;
      }
      const res = await fetch('/api/rooms/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName: '지우(나)', botCount, pairingMode, autoStart: true }),
      });
      if (!res.ok) {
        applyDemoData(
          localRoomRuntime.createDemoRoom({
            studentName: '지우(나)',
            botCount,
            pairingMode,
            autoStart: true,
          }),
        );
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

  // Floating 3-Screen Demo Switcher
  const demoBar = demoCtx && active.kind !== 'portal' && (
    <div
      className="demo-switcher-dock"
      style={active.kind === 'display' ? { right: 18 } : { left: 18 }}
    >
      <span
        style={{
          fontSize: 12,
          fontWeight: 800,
          color: '#F2C96B',
          paddingLeft: 8,
          paddingRight: 4,
          letterSpacing: '-0.01em',
        }}
      >
        체험 전환
      </span>
      <button
        className={`btn btn-sm ${active.kind === 'teacher' ? 'btn-amber' : 'btn-ghost-dark'}`}
        onClick={() => setActive({ kind: 'teacher', roomCode: demoCtx.roomCode, hostToken: demoCtx.hostToken })}
      >
        교사 콘솔
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'display' ? 'btn-amber' : 'btn-ghost-dark'}`}
        onClick={() => setActive({ kind: 'display', roomCode: demoCtx.roomCode })}
      >
        전광판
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

  const junctionMeta = PLATFORM_GAME_MODES[0];
  const atlasMeta = PLATFORM_GAME_MODES[1];

  return (
    <div className="lbg-stage">
      <div className="portal-wrap">
        <header className="portal-topbar">
          <div className="brand-lockup">
            <div className="brand-mark">
              <TrainIcon size={27} color="#FAF6EE" />
            </div>
            <div>
              <h1 className="brand-title">Land Board Game</h1>
              <p className="brand-sub">교사 CSV 퀴즈 × 학급 실시간 2.5D 전략·협상 보드게임 플랫폼</p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button className="btn btn-outline" onClick={() => setTutorialOpen(true)}>
              <BookIcon size={17} /> 1분 규칙 가이드
            </button>
            <button
              className="btn btn-amber"
              disabled={busy}
              onClick={() => void launchInstantDemo(5, 'auto')}
            >
              <BoltIcon size={16} color="#18222D" /> 3화면 즉시 체험 (봇 5명)
            </button>
          </div>
        </header>

        <div className="portal-grid">
          {/* LEFT: Featured Game #2 분기점 (Active) + #1 컬러 아틀라스 (Platform Slot) */}
          <div style={{ display: 'grid', gap: 22 }}>
            <section className="hero-card">
              <div className="hero-art-wrap">
                <img src={junctionMeta.bannerImage} alt="분기점 2.5D 철도 협상 보드게임 디오라마" />
                <div className="hero-art-scrim">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <span
                      className="badge"
                      style={{
                        background: 'rgba(6, 110, 80, 0.92)',
                        color: '#FFFFFF',
                        border: '1px solid rgba(255,255,255,0.22)',
                      }}
                    >
                      플레이 가능 · v1.4
                    </span>
                    <span
                      className="badge"
                      style={{
                        background: 'rgba(24, 34, 45, 0.86)',
                        color: '#F2C96B',
                        border: '1px solid rgba(242, 201, 107, 0.35)',
                      }}
                    >
                      6~30명 · 45분 수업
                    </span>
                  </div>
                  <h2>{junctionMeta.title}</h2>
                  <p>{junctionMeta.subtitle}</p>
                </div>
              </div>

              <div className="hero-body">
                <div className="feature-spec-grid">
                  {JUNCTION_HIGHLIGHTS.map((item) => (
                    <div key={item.title} className="feature-spec-item">
                      <span className="feature-spec-dot" style={{ background: item.color }} />
                      <div>
                        <div className="feature-spec-title">{item.title}</div>
                        <div className="feature-spec-desc">{item.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="cta-row">
                  <button className="btn btn-lg btn-agree" disabled={busy} onClick={() => void createTeacherRoom()}>
                    교사 방 개설하기 (호스트)
                    <ArrowRightIcon size={17} />
                  </button>
                  <button
                    className="btn btn-lg btn-outline"
                    disabled={busy}
                    onClick={() => void launchInstantDemo(15, 'pair')}
                  >
                    16명 페어 모드 시뮬 체험
                  </button>
                </div>
              </div>
            </section>

            {/* Shared Platform Roadmap Card: Color Atlas */}
            <section
              className="card"
              style={{
                overflow: 'hidden',
                display: 'grid',
                gridTemplateColumns: '210px 1fr',
                alignItems: 'stretch',
              }}
            >
              <img
                src={atlasMeta.bannerImage}
                alt="컬러 아틀라스 2.5D 페이퍼크래프트 보드게임 배너"
                style={{ width: '100%', height: '100%', objectFit: 'cover', minHeight: 132, display: 'block' }}
              />
              <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 18, fontWeight: 900, letterSpacing: '-0.02em' }}>{atlasMeta.title}</strong>
                  <span className="badge badge-slate">2차 플러그인 탑재 예정</span>
                </div>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                  동일한 교사 CSV·QR 접속·전광판 뼈대 위에 2호 게임으로 바로 탑재될 2.5D 육각 대륙 팀 영토전이에요.
                </p>
              </div>
            </section>
          </div>

          {/* RIGHT: Student Mobile Join Ticket & Classroom Display Launcher */}
          <div style={{ display: 'grid', gap: 20 }}>
            <form className="ticket-card" onSubmit={handleStudentJoin} style={{ padding: '24px 26px', display: 'grid', gap: 16 }}>
              <div>
                <span className="badge badge-green">학생 모바일 입장</span>
                <h3 style={{ margin: '10px 0 4px', fontSize: 22, fontWeight: 900, letterSpacing: '-0.025em' }}>
                  방 코드로 바로 참가하기
                </h3>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                  교실 전광판의 6자리 코드를 입력하거나 QR을 스캔하세요.
                </p>
              </div>

              <div>
                <label htmlFor="portal-room-code" style={{ display: 'block', fontSize: 13.5, fontWeight: 800, marginBottom: 6, color: 'var(--ink-primary)' }}>
                  방 코드 (6자리)
                </label>
                <input
                  id="portal-room-code"
                  className="input-field mono"
                  style={{ fontSize: 19, letterSpacing: '0.12em', fontWeight: 800 }}
                  placeholder="123456"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  required
                />
              </div>

              <div>
                <label htmlFor="portal-student-name" style={{ display: 'block', fontSize: 13.5, fontWeight: 800, marginBottom: 6, color: 'var(--ink-primary)' }}>
                  내 이름 (닉네임)
                </label>
                <input
                  id="portal-student-name"
                  className="input-field"
                  placeholder="예: 김지우"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label htmlFor="portal-student-pin" style={{ display: 'block', fontSize: 13.5, fontWeight: 800, marginBottom: 6, color: 'var(--ink-primary)' }}>
                  재입장 PIN <span style={{ color: 'var(--ink-muted)', fontWeight: 500, fontSize: 13 }}>(중간에 끊겼을 때만 입력)</span>
                </label>
                <input
                  id="portal-student-pin"
                  className="input-field mono"
                  placeholder="4자리 PIN (선택)"
                  value={joinPin}
                  onChange={(e) => setJoinPin(e.target.value)}
                />
              </div>

              {formError && (
                <div
                  style={{
                    padding: '11px 14px',
                    borderRadius: 11,
                    background: 'var(--accent-crimson-soft)',
                    border: '1px solid var(--accent-crimson-border)',
                    color: 'var(--accent-crimson-ink)',
                    fontSize: 13.5,
                    fontWeight: 700,
                  }}
                >
                  {formError}
                </div>
              )}

              <button type="submit" className="btn btn-lg btn-dark" disabled={busy}>
                학생 화면으로 입장
                <ArrowRightIcon size={17} />
              </button>
            </form>

            {/* Projector / Classroom Display Quick Connect */}
            <div className="card card-pad" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CompassIcon size={20} color="#066E50" />
                <div style={{ fontWeight: 900, fontSize: 17, letterSpacing: '-0.02em' }}>교실 대형 전광판 연결</div>
              </div>
              <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                전자칠판·프로젝터 브라우저에서 방 코드를 입력하면 비공개 거래액이 완전히 분리된 공개 보드 화면이 열려요.
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  className={`input-field ${displayCode ? 'mono' : ''}`}
                  placeholder="6자리 방 코드"
                  value={displayCode}
                  onChange={(e) => setDisplayCode(e.target.value)}
                />
                <button
                  className="btn btn-outline"
                  style={{ flexShrink: 0 }}
                  disabled={!displayCode.trim()}
                  onClick={() => setActive({ kind: 'display', roomCode: displayCode.trim() })}
                >
                  전광판 열기
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
};
