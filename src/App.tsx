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
import { BookIcon, TrainIcon } from './components/icons/GameIcons.js';
import { StudentMobile } from './components/student/StudentMobile.js';
import { TeacherConsole } from './components/teacher/TeacherConsole.js';
import { GuidedTutorial } from './components/tutorial/GuidedTutorial.js';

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
        // Attempt automatic seamless PIN recovery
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
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
      }
      const data = (await res.json()) as { roomCode: string; hostToken: string };
      saveHostSession({ roomCode: data.roomCode, hostToken: data.hostToken, savedAt: Date.now() });
      setDemoCtx(null);
      setActive({ kind: 'teacher', roomCode: data.roomCode, hostToken: data.hostToken });
    } catch (err) {
      setFormError(`방 생성 실패 (${err instanceof Error ? err.message : '서버 연결 오류'})`);
    } finally {
      setBusy(false);
    }
  };

  const launchInstantDemo = async (botCount = 5, pairingMode: 'auto' | 'pair' = 'auto') => {
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch('/api/rooms/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName: '지우(나)', botCount, pairingMode, autoStart: true }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
      }
      const data = (await res.json()) as {
        roomCode: string;
        hostToken: string;
        demoStudent: { id: string; name: string; pin: string };
      };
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
    window.open(`${window.location.origin}/?view=display&room=${code}`, '_blank');
  };

  // Floating 3-Screen Demo Switcher (bottom-right on Display so left HUD stays unobstructed; bottom-left on Teacher/Mobile)
  const demoBar = demoCtx && active.kind !== 'portal' && (
    <div
      style={{
        position: 'fixed',
        bottom: 14,
        ...(active.kind === 'display' ? { right: 14 } : { left: 14 }),
        zIndex: 90,
        background: '#1E293B',
        color: '#FFF',
        padding: '6px 8px',
        borderRadius: 999,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        boxShadow: '0 10px 28px rgba(15,23,42,0.35)',
        border: '1px solid rgba(255,255,255,0.18)',
      }}
    >
      <span style={{ fontSize: 11, fontWeight: 800, color: '#FDE68A', paddingLeft: 6 }}>
        체험 전환
      </span>
      <button
        className={`btn btn-sm ${active.kind === 'teacher' ? 'btn-amber' : 'btn-outline'}`}
        style={active.kind === 'teacher' ? undefined : { background: 'transparent', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
        onClick={() => setActive({ kind: 'teacher', roomCode: demoCtx.roomCode, hostToken: demoCtx.hostToken })}
      >
        교사 콘솔
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'display' ? 'btn-amber' : 'btn-outline'}`}
        style={active.kind === 'display' ? undefined : { background: 'transparent', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
        onClick={() => setActive({ kind: 'display', roomCode: demoCtx.roomCode })}
      >
        전광판
      </button>
      <button
        className={`btn btn-sm ${active.kind === 'student' ? 'btn-amber' : 'btn-outline'}`}
        style={active.kind === 'student' ? undefined : { background: 'transparent', color: '#FFF', borderColor: 'rgba(255,255,255,0.28)' }}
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
              <TrainIcon size={25} color="#FFF" />
            </div>
            <div>
              <h1 className="brand-title">Land Board Game</h1>
              <p className="brand-sub">교사 CSV 퀴즈 × 학급 실시간 전략·심리 보드게임 플랫폼</p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-outline" onClick={() => setTutorialOpen(true)}>
              <BookIcon size={17} /> 1분 그림 규칙 가이드
            </button>
            <button
              className="btn btn-amber"
              disabled={busy}
              onClick={() => void launchInstantDemo(5, 'auto')}
            >
              ⚡ 1클릭 3화면 즉시 체험 (봇 5명)
            </button>
          </div>
        </header>

        <div className="portal-grid">
          {/* LEFT: Featured Game #2 분기점 (Active) + #1 컬러 아틀라스 (Shared Platform Slot) */}
          <div style={{ display: 'grid', gap: 18 }}>
            <section className="hero-card">
              <div className="hero-art-wrap">
                <img src={junctionMeta.bannerImage} alt="분기점 철도 협상 보드게임 배너" />
                <div className="hero-art-scrim">
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <span className="badge badge-green">플레이 가능 · v1.4</span>
                    <span className="badge badge-dark">6~30명 · 45분</span>
                  </div>
                  <h2>{junctionMeta.title}</h2>
                  <p>{junctionMeta.subtitle}</p>
                </div>
              </div>

              <div className="hero-body">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12.5, color: '#475569', fontWeight: 700 }}>
                  <span className="badge badge-slate">유료 다리 3칸 vs 공용 5칸</span>
                  <span className="badge badge-slate">비밀 거래액 비노출</span>
                  <span className="badge badge-slate">16~30명 기관사↔역장 페어</span>
                  <span className="badge badge-slate">광장 포위 무료 통행</span>
                </div>

                <div className="cta-row">
                  <button className="btn btn-lg btn-agree" disabled={busy} onClick={() => void createTeacherRoom()}>
                    교사 방 개설하기 (호스트)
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
            <section className="card" style={{ overflow: 'hidden', display: 'grid', gridTemplateColumns: '170px 1fr', alignItems: 'center' }}>
              <img
                src={atlasMeta.bannerImage}
                alt="컬러 아틀라스 예정 배너"
                style={{ width: '100%', height: '100%', objectFit: 'cover', minHeight: 112, display: 'block' }}
              />
              <div style={{ padding: '14px 18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 16 }}>{atlasMeta.title}</strong>
                  <span className="badge badge-slate">2차 플러그인 탑재 예정</span>
                </div>
                <p style={{ margin: '5px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.45 }}>
                  동일한 교사 CSV·QR 접속·전광판 뼈대 위에 2호 게임으로 바로 탑재될 육각 대륙 팀 영토전이에요.
                </p>
              </div>
            </section>
          </div>

          {/* RIGHT: Student Mobile Join & Public Display Launcher */}
          <div style={{ display: 'grid', gap: 16 }}>
            <form className="card card-pad" onSubmit={handleStudentJoin} style={{ display: 'grid', gap: 12 }}>
              <div>
                <span className="badge badge-green">학생 모바일 입장</span>
                <h3 style={{ margin: '8px 0 2px', fontSize: 19, fontWeight: 900 }}>
                  방 코드로 바로 참가하기
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
                  교실 전광판의 6자리 코드를 입력하거나 QR을 스캔하세요.
                </p>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 800, marginBottom: 5 }}>
                  방 코드 (6자리)
                </label>
                <input
                  className="input-field mono"
                  placeholder="예: 123456"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 800, marginBottom: 5 }}>
                  내 이름 (닉네임)
                </label>
                <input
                  className="input-field"
                  placeholder="예: 김지우"
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 800, marginBottom: 5 }}>
                  재입장 PIN <span style={{ color: '#64748B', fontWeight: 500 }}>(중간에 끊겼을 때만 입력)</span>
                </label>
                <input
                  className="input-field mono"
                  placeholder="4자리 PIN (선택)"
                  value={joinPin}
                  onChange={(e) => setJoinPin(e.target.value)}
                />
              </div>

              {formError && (
                <div style={{ padding: '9px 12px', borderRadius: 10, background: '#FFF1F2', color: '#BE123C', fontSize: 13, fontWeight: 700 }}>
                  {formError}
                </div>
              )}

              <button type="submit" className="btn btn-lg btn-dark" disabled={busy}>
                학생 화면으로 입장 ▶
              </button>
            </form>

            {/* Projector / Classroom Display Quick Connect */}
            <div className="card card-pad" style={{ display: 'grid', gap: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 15.5 }}>교실 대형 전광판 연결</div>
              <div style={{ fontSize: 12.5, color: '#64748B' }}>
                전자칠판·프로젝터 브라우저에서 방 코드를 입력하면 공개 보드 전용 화면이 열려요.
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input-field mono"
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
