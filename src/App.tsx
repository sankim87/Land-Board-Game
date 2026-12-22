import React, { Suspense, useEffect, useRef, useState } from 'react';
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
import { AlertIcon, ArrowRightIcon, BookIcon } from './components/icons/GameIcons.js';
import {
  GameSwitchConfirm,
  GameSwitchDock,
  GameSwitchScene,
  type SwitchSceneState,
} from './components/landing/GameSwitch.js';
import { otherGame, type GameId } from './components/landing/gameCatalog.js';
import {
  announceHandoff,
  rememberAtlasStudentName,
  rememberedStudentName,
  watchHandoff,
  type GameHandoff,
} from '../platform/transport/handoff.js';
import { probeAtlasRoom } from '../platform/transport/atlas/atlasTransport.js';
import { HOST_STAGE_EVENT, type HostStage } from './components/shell/hostPhase.js';
import './rejoin.css';
import { soundEngine } from '../platform/audio/soundEngine.js';
import { useRefreshGuard } from './components/shell/useRefreshGuard.js';
import { friendlyError } from './components/shell/friendlyError.js';
import { lazyView } from './lazyView.js';

const openStudent = () => import('./components/student/StudentMobile.js');
const AtlasHost = lazyView(async () => (await import('./components/color-atlas/AtlasHost.js')).AtlasHost);
const AtlasStudent = lazyView(async () => (await import('./components/color-atlas/AtlasStudent.js')).AtlasStudent);
const ClassroomDisplay = lazyView(async () => (await import('./components/display/ClassroomDisplay.js')).ClassroomDisplay);
const StudentMobile = lazyView(async () => (await openStudent()).StudentMobile);
const TeacherConsole = lazyView(async () => (await import('./components/teacher/TeacherConsole.js')).TeacherConsole);
const GameLanding = lazyView(async () => (await import('./components/landing/GameLanding.js')).GameLanding);
const LazyTutorial = lazyView(async () => (await import('./components/tutorial/GuidedTutorial.js')).GuidedTutorial);
/** 규칙 설명은 처음 열 때 내려받는다. */
const GuidedTutorial: React.FC<React.ComponentProps<typeof LazyTutorial>> = (props) =>
  props.open ? (
    <Suspense fallback={null}>
      <LazyTutorial {...props} />
    </Suspense>
  ) : null;

// QR로 들어온 학생: 이름을 적는 동안 학생 화면을 미리 받아 둔다.
if (typeof window !== 'undefined' && /[?&]view=student(&|$)/.test(window.location.search)) void openStudent().catch(() => undefined);

type ActiveView =
  | { kind: 'landing' }
  | { kind: 'portal' }
  | { kind: 'color-atlas'; resumeRoom?: string | null }
  | { kind: 'atlas-student'; roomCode: string }
  | { kind: 'teacher'; roomCode: string; hostToken: string }
  | { kind: 'display'; roomCode: string }
  | { kind: 'student'; roomCode: string; playerId: string; pin: string };

interface DemoSwitchContext {
  roomCode: string;
  hostToken: string;
  playerId: string;
  pin: string;
}

const ATLAS_HOST_ROOM_KEY = 'lbg_atlas_host_room';
const SCENE_MIN_MS = 1400;
const SCENE_OUT_MS = 600;

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** 주소에 게임·화면 지정이 없으면 첫 화면(게임 선택)부터 보여 준다. */
function initialView(): ActiveView {
  try {
    const p = new URLSearchParams(window.location.search);
    if (p.get('game') || p.get('view')) return { kind: 'portal' };
  } catch {
    // ignore
  }
  return { kind: 'landing' };
}

/** 학생 QR 주소(?view=student&room=…)에 적힌 방 코드 */
function qrRoom(): string | null {
  try {
    const p = new URLSearchParams(window.location.search);
    return p.get('view') === 'student' && p.get('game') !== 'color-atlas' ? (p.get('room') ?? '').trim() || null : null;
  } catch {
    return null;
  }
}

function replaceBrowserUrl(url: string): void {
  try {
    window.history.replaceState(null, '', url);
  } catch {
    // ignore history restriction
  }
}

export const App: React.FC = () => (
  <Suspense
    fallback={
      <div className="lbg-stage" role="status" style={{ display: 'grid', placeContent: 'center', minHeight: '100dvh', fontWeight: 800 }}>
        화면을 여는 중이에요…
      </div>
    }
  >
    <AppViews />
  </Suspense>
);

const AppViews: React.FC = () => {
  const [active, setActive] = useState<ActiveView>(initialView);
  // 게임 전환 (교사)
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switchCount, setSwitchCount] = useState<number | null>(null);
  const [scene, setScene] = useState<SwitchSceneState | null>(null);
  // 지금 열린 컬러 아틀라스 교사 방 코드 (방이 정해지기 전에는 null → 전환 독을 숨긴다)
  const [atlasRoom, setAtlasRoom] = useState<string | null>(null);
  /** 전환이 화면을 바꾼 뒤에 생긴 오류 (확인 창 대신 떠 있는 안내로 보여 준다) */
  const [switchNotice, setSwitchNotice] = useState<string | null>(null);
  const atlasRoomWaiters = useRef<Array<(code: string) => void>>([]);
  /** 교사 화면이 대기실·게임 중·결산 중 어디인지 (게임 중에는 "게임 바꾸기" 독을 숨긴다) */
  const [hostStage, setHostStage] = useState<HostStage>('lobby');
  const followingRef = useRef(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [demoCtx, setDemoCtx] = useState<DemoSwitchContext | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode | null>(null);
  const [retryingMode, setRetryingMode] = useState(false);
  const [joinTab, setJoinTab] = useState<'student' | 'display' | 'demo'>('student');
  const [showPinField, setShowPinField] = useState(false);
  // QR로 들어오면 첫 그림부터 입장 화면이다. 큰 첫 화면 그림을 헛되이 받지 않는다.
  const [directStudentRoom, setDirectStudentRoom] = useState<string | null>(qrRoom);
  /** 저장된 자리로 다시 들어가는 중 */
  const [resuming, setResuming] = useState(false);
  const directNameInputRef = useRef<HTMLInputElement | null>(null);

  const [joinCode, setJoinCode] = useState(() => qrRoom() ?? '');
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
    const look = () =>
      void peekRoom(clean).then((res) => {
        if (alive) setRoomPeek(res);
      });
    look();
    // 입장 화면을 보는 동안 끊긴 자리 목록을 3초마다 새로 읽는다.
    const timer = active.kind === 'portal' ? window.setInterval(() => { if (!document.hidden) look(); }, 3000) : 0;
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [joinCode, transportMode, active.kind]);

  // Read URL query params for direct game selection / QR scan / projector / teacher reload recovery
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get('game');
    const v = params.get('view');
    const r = (params.get('room') ?? '').trim();

    if (g === 'color-atlas') {
      if (v === 'student') {
        setActive({ kind: 'atlas-student', roomCode: r });
        return;
      }
      setActive({ kind: 'color-atlas', resumeRoom: r || null });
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
        setResuming(true);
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
          .catch(() => {})
          .finally(() => setResuming(false));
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
    setActive({ kind: 'landing' });
  };

  const openJunctionPortal = () => {
    replaceBrowserUrl(buildAppUrl({ game: 'junction' }));
    setDirectStudentRoom(null);
    setActive({ kind: 'portal' });
  };

  const backToLanding = () => {
    setDirectStudentRoom(null);
    replaceBrowserUrl(getAppBaseUrl());
    setActive({ kind: 'landing' });
  };

  useEffect(() => {
    const onStage = (ev: Event) => {
      const st = (ev as CustomEvent<HostStage>).detail;
      if (st === 'lobby' || st === 'playing' || st === 'result') setHostStage(st);
    };
    window.addEventListener(HOST_STAGE_EVENT, onStage);
    return () => window.removeEventListener(HOST_STAGE_EVENT, onStage);
  }, []);

  // 분기점 학생 폰: 실수로 새로고침하지 않게 한 번 더 묻는다 (체험 방은 화면 전환이 잦아 뺀다).
  const refreshGuard = useRefreshGuard(active.kind === 'student' && !demoCtx);
  // 학생 폰은 자주 나는 소리 5개만 미리 받는다. 30명이 한꺼번에 받는 양을 줄인다.
  const onPhone = !!directStudentRoom || active.kind === 'student';
  useEffect(() => {
    if (onPhone) soundEngine.preferSfx(['ui-tap', 'correct', 'wrong', 'coin', 'fanfare']);
  }, [onPhone]);

  // 컬러 아틀라스 교사 화면이 방 코드를 정하면 알려 준다 (useAtlasHost).
  useEffect(() => {
    const onRoom = (ev: Event) => {
      const code = (ev as CustomEvent<string>).detail;
      if (typeof code !== 'string') return;
      setAtlasRoom(code);
      const waiters = atlasRoomWaiters.current;
      atlasRoomWaiters.current = [];
      for (const w of waiters) w(code);
    };
    window.addEventListener('lbg:atlas-room', onRoom);
    return () => window.removeEventListener('lbg:atlas-room', onRoom);
  }, []);

  const hostGame: GameId | null =
    active.kind === 'teacher' ? 'junction' : active.kind === 'color-atlas' ? 'color-atlas' : null;

  // 컬러 아틀라스 화면을 떠나면 예전 방 코드를 지운다 (다시 들어왔을 때 예전 방에 표지를 쓰지 않도록).
  useEffect(() => {
    if (active.kind !== 'color-atlas') setAtlasRoom(null);
  }, [active.kind]);

  const hostRoom = (): string | null =>
    active.kind === 'teacher' ? active.roomCode : active.kind === 'color-atlas' ? atlasRoom : null;

  const openSwitch = () => {
    setSwitchError(null);
    setSwitchCount(null);
    setSwitchOpen(true);
    const room = hostRoom();
    if (room) {
      void peekRoom(room)
        .then((res) => {
          if (res && res !== 'NOT_FOUND') setSwitchCount(res.participantsCount);
        })
        .catch(() => undefined);
    }
  };

  const endScene = async (startedAt: number) => {
    const left = SCENE_MIN_MS - (Date.now() - startedAt);
    if (left > 0) await wait(left);
    setScene((s) => (s ? { ...s, leaving: true } : s));
    await wait(SCENE_OUT_MS);
    setScene(null);
  };

  /** 교사: 지금 게임에서 다른 게임으로 바꾸고, 예전 방 학생들에게 새 방을 알린다. */
  const switchGame = async () => {
    if (!hostGame) return;
    const target = otherGame(hostGame);
    const fromRoom = hostRoom();
    if (!fromRoom) return;
    setSwitchBusy(true);
    setSwitchError(null);
    setSwitchNotice(null);
    // 화면을 새 게임으로 바꾼 뒤에는 확인 창을 다시 열지 않는다 (제목이 반대로 바뀌기 때문).
    let screenSwitched = false;
    let readyTimer: number | null = null;
    let readyResolve: ((code: string) => void) | null = null;
    const startedAt = Date.now();
    setSwitchOpen(false);
    setScene({
      target,
      kicker: '게임을 바꾸는 중이에요',
      sub: '들어와 있는 학생 기기도 함께 이동해요',
      leaving: false,
    });
    try {
      if (target === 'color-atlas') {
        try {
          sessionStorage.removeItem(ATLAS_HOST_ROOM_KEY);
        } catch {
          // ignore
        }
        setAtlasRoom(null);
        const roomReady = new Promise<string>((resolve, reject) => {
          readyResolve = resolve;
          atlasRoomWaiters.current.push(resolve);
          readyTimer = window.setTimeout(
            () => reject(new Error('컬러 아틀라스 방을 여는 데 20초가 넘게 걸려 학생 기기에 이동을 알리지 못했어요.')),
            20_000,
          );
        });
        replaceBrowserUrl(buildAppUrl({ game: 'color-atlas' }));
        setActive({ kind: 'color-atlas', resumeRoom: null });
        screenSwitched = true;
        const code = await roomReady;
        await announceHandoff(fromRoom, { game: 'color-atlas', room: code });
      } else {
        const data = await createRoom();
        saveHostSession({ roomCode: data.roomCode, hostToken: data.hostToken, savedAt: Date.now() });
        setDemoCtx(null);
        replaceBrowserUrl(buildTeacherUrl(data.roomCode));
        setActive({ kind: 'teacher', roomCode: data.roomCode, hostToken: data.hostToken });
        screenSwitched = true;
        await announceHandoff(fromRoom, { game: 'junction', room: data.roomCode });
      }
    } catch (err) {
      const message = friendlyError(err);
      if (screenSwitched) {
        setSwitchNotice(message);
      } else {
        setSwitchError(message);
        setSwitchOpen(true);
      }
    } finally {
      if (readyTimer !== null) window.clearTimeout(readyTimer);
      if (readyResolve) atlasRoomWaiters.current = atlasRoomWaiters.current.filter((w) => w !== readyResolve);
      setSwitchBusy(false);
      void endScene(startedAt);
    }
  };

  /** 학생: 선생님이 게임을 바꾸면 QR 없이 같은 이름으로 새 방에 들어간다. */
  const followHandoff = async (next: GameHandoff) => {
    if (followingRef.current) return;
    followingRef.current = true;
    const startedAt = Date.now();
    // 지금 하고 있는 게임(= 이동할 게임의 반대편)에 저장된 이름을 먼저 쓴다.
    const name = rememberedStudentName(otherGame(next.game)) || joinName.trim();
    setScene({
      target: next.game,
      kicker: '선생님이 게임을 바꿨어요',
      sub: name ? `${name} 이름으로 새 게임에 들어가는 중이에요` : '새 게임으로 이동하는 중이에요',
      leaving: false,
    });
    try {
      if (next.game === 'color-atlas') {
        if (name) rememberAtlasStudentName(name);
        await wait(Math.max(0, SCENE_MIN_MS - (Date.now() - startedAt)));
        setDirectStudentRoom(null);
        replaceBrowserUrl(buildAppUrl({ game: 'color-atlas', view: 'student', room: next.room }));
        setActive({ kind: 'atlas-student', roomCode: next.room });
        return;
      }
      let joined: Awaited<ReturnType<typeof joinRoom>> | null = null;
      if (name) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const res = await joinRoom(next.room, name);
            if (res.ok && res.playerId && res.pin) {
              joined = res;
              break;
            }
          } catch {
            // 다시 시도
          }
          await wait(1500);
        }
      }
      replaceBrowserUrl(buildAppUrl({ view: 'student', room: next.room }));
      if (joined?.playerId && joined.pin) {
        saveStudentSession({
          roomCode: next.room,
          playerId: joined.playerId,
          playerName: joined.playerName ?? name,
          pin: joined.pin,
          savedAt: Date.now(),
        });
        setDirectStudentRoom(null);
        setActive({ kind: 'student', roomCode: next.room, playerId: joined.playerId, pin: joined.pin });
      } else {
        // 자동 입장에 실패하면 새 방 코드가 채워진 입장 화면을 보여 준다.
        setJoinCode(next.room);
        if (name) setJoinName(name);
        setDirectStudentRoom(next.room);
        setActive({ kind: 'portal' });
      }
    } finally {
      followingRef.current = false;
      void endScene(startedAt);
    }
  };

  const studentRoom =
    active.kind === 'student' || active.kind === 'atlas-student'
      ? active.roomCode
      : active.kind === 'portal' && directStudentRoom
        ? directStudentRoom
        : null;

  useEffect(() => {
    if (!studentRoom) return undefined;
    return watchHandoff(studentRoom, (next) => void followHandoff(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentRoom]);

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
      setFormError(`방을 만들지 못했어요. ${friendlyError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 봇 7명과 바로 시작하는 체험 방을 만들고 전광판을 연다. */
  const launchInstantDemo = async () => {
    setBusy(true);
    setFormError(null);
    try {
      const data = await createDemoRoom({
        studentName: '지우(나)',
        autoStart: true,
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
      setActive({ kind: 'display', roomCode: ctx.roomCode });
    } catch (err) {
      setFormError(`체험 방을 만들지 못했어요. ${friendlyError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStudentJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    await enterRoom();
  };

  /** 새로 입장하거나, seat가 있으면 끊긴 그 자리로 돌아간다. */
  const enterRoom = async (seat?: { id: string; name: string }) => {
    setBusy(true);
    setFormError(null);
    try {
      const code = joinCode.trim();
      // 컬러 아틀라스 방이면 아틀라스 학생 화면으로 보낸다.
      const isAtlasRoom =
        (roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.game === 'color-atlas') ||
        (transportMode !== 'FIREBASE' && (await probeAtlasRoom(code)));
      if (isAtlasRoom) {
        // 방금 입력한 이름을 아틀라스 학생 화면이 바로 쓰게 한다 (두 번 입력·예전 이름 사용 방지).
        if (joinName.trim()) rememberAtlasStudentName(joinName);
        replaceBrowserUrl(buildAppUrl({ game: 'color-atlas', view: 'student', room: code }));
        setActive({ kind: 'atlas-student', roomCode: code });
        return;
      }
      const shouldLateJoin =
        Boolean(roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.phase !== 'LOBBY') && !joinPin.trim();
      const data = await joinRoom(code, seat?.name ?? joinName, seat ? undefined : joinPin || undefined, {
        allowLateJoin: shouldLateJoin,
        seatId: seat?.id,
      });
      if (!data.ok || !data.roomCode || !data.playerId || !data.pin) {
        setFormError(friendlyError(data.error ?? '입장에 실패했어요.'));
        return;
      }
      saveStudentSession({
        roomCode: data.roomCode,
        playerId: data.playerId,
        playerName: data.playerName ?? joinName,
        pin: data.pin,
        savedAt: Date.now(),
      });
      // 새로고침해도 같은 방으로 바로 다시 들어오게 주소에 방 코드를 남긴다.
      replaceBrowserUrl(buildAppUrl({ view: 'student', room: data.roomCode }));
      setActive({
        kind: 'student',
        roomCode: data.roomCode,
        playerId: data.playerId,
        pin: data.pin,
      });
    } catch (err) {
      setFormError(
        friendlyError(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const openDisplayWindow = (code: string) => {
    window.open(buildDisplayUrl(code), '_blank');
  };

  const overlays = (
    <>
      {hostGame && hostRoom() && !scene && hostStage !== 'playing' && <GameSwitchDock current={hostGame} onClick={openSwitch} />}
      {switchNotice && !scene && (
        <div className="gs-error gs-error-float" role="alert">
          <span>{switchNotice}</span>
          <button type="button" onClick={() => setSwitchNotice(null)} aria-label="닫기">
            ✕
          </button>
        </div>
      )}
      {hostGame && switchOpen && (
        <GameSwitchConfirm
          current={hostGame}
          studentCount={switchCount}
          busy={switchBusy}
          error={switchError}
          onCancel={() => setSwitchOpen(false)}
          onConfirm={() => void switchGame()}
        />
      )}
      {scene && <GameSwitchScene scene={scene} />}
    </>
  );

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

  if (active.kind === 'landing') {
    return (
      <>
        <GameLanding
          onSelect={(g) => (g === 'junction' ? openJunctionPortal() : openColorAtlas())}
          onStudentCode={async (code) => {
            if (transportMode !== 'FIREBASE' && (await probeAtlasRoom(code))) {
              replaceBrowserUrl(buildAppUrl({ game: 'color-atlas', view: 'student', room: code }));
              setActive({ kind: 'atlas-student', roomCode: code });
              return;
            }
            setJoinCode(code);
            setDirectStudentRoom(code);
            replaceBrowserUrl(buildAppUrl({ view: 'student', room: code }));
            setActive({ kind: 'portal' });
          }}
          modeBadge={
            transportMode === 'LOCAL' ? (
              <span className="badge badge-amber" style={{ fontSize: 12 }}>
                {transportModeLabel(transportMode)}
              </span>
            ) : null
          }
        />
        {overlays}
      </>
    );
  }

  if (active.kind === 'color-atlas') {
    return (
      <>
        <AtlasHost resumeRoom={active.resumeRoom} onExit={() => void exitToPortal()} />
        {overlays}
      </>
    );
  }

  if (active.kind === 'atlas-student') {
    return (
      <>
        <AtlasStudent key={`atlas-stu-${active.roomCode}`} roomCode={active.roomCode} onExit={() => void exitToPortal()} />
        {overlays}
      </>
    );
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
        {overlays}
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
        {overlays}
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
          onExit={() => void exitToPortal({ clearStudent: true })}
        />
        {refreshGuard}
        {demoBar}
        {overlays}
      </>
    );
  }

  const savedHost = loadHostSession();
  const awaySeats = (roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.away) || [];
  const isInProgressRoom = Boolean(roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.phase !== 'LOBBY');

  // U-3: Dedicated focused Student Join screen when scanned via QR (?view=student&room=XXXXXX)
  if (directStudentRoom) {
    return (
      <div className="lbg-stage">
        {transportMode === 'LOCAL' && (
          <div className="local-mode-banner" role="alert">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertIcon size={17} /> 선생님 화면과 연결되지 않았어요 · 한 기기 체험 모드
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

        <header className="atelier-topbar">
          <div className="atelier-brand">
            <img
              src={`${import.meta.env.BASE_URL}assets/png/locomotive-icon.png`}
              alt=""
              className="atelier-brand-img"
            />
            <span className="atelier-brand-name">
              {roomPeek && roomPeek !== 'NOT_FOUND' && roomPeek.game === 'color-atlas' ? '컬러 아틀라스' : '분기점'} 학생 입장
            </span>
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
                {awaySeats.length > 0 ? '다시 왔군요!' : '이름을 입력하고 바로 입장해요'}
              </h1>
              {roomPeek === 'NOT_FOUND' && (
                <div style={{ fontSize: 14, color: 'var(--accent-crimson)', fontWeight: 700 }}>
                  해당 6자리 방을 찾을 수 없어요. 선생님께 코드를 다시 확인해 주세요.
                </div>
              )}
              {roomPeek && roomPeek !== 'NOT_FOUND' && (
                <div style={{ fontSize: 14, color: '#066E50', fontWeight: 700 }}>
                  방 확인됨 · 현재 {roomPeek.participantsCount}/30명 ·{' '}
                  {roomPeek.phase === 'LOBBY' ? '입장 대기 중' : '게임 중'}
                </div>
              )}
            </div>

            {resuming && (
              <div className="rejoin-now" role="status">
                내 자리로 다시 들어가는 중이에요…
              </div>
            )}
            {awaySeats.length > 0 && !resuming && (
              <section className="rejoin" aria-label="끊긴 자리로 돌아가기">
                <h2>하던 게임으로 돌아가요</h2>
                <p>내 이름을 누르면 바로 이어서 해요.</p>
                <div>
                  {awaySeats.map((p) => (
                    <button key={p.id} type="button" disabled={busy} onClick={() => void enterRoom(p)}>
                      <b>{p.name}</b>
                      {p.train && <small>{Number(p.train)}호 열차</small>}
                    </button>
                  ))}
                </div>
              </section>
            )}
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

              {showPinField ? (
                <label style={{ display: 'grid', gap: 6, fontSize: 14, fontWeight: 800 }}>
                  <span>재입장 PIN 4자리</span>
                  <input
                    className={`input-field ${joinPin ? 'mono' : ''}`}
                    inputMode="numeric"
                    value={joinPin}
                    onChange={(e) => setJoinPin(e.target.value)}
                    maxLength={4}
                  />
                </label>
              ) : (
                isInProgressRoom && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ justifySelf: 'start', minHeight: 44, fontSize: 14 }}
                    onClick={() => setShowPinField(true)}
                  >
                    다른 폰에서 PIN으로 옮겨 오기
                  </button>
                )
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
                {busy ? '입장 중...' : isInProgressRoom && !joinPin ? '새로 온 학생으로 타기' : '열차에 탑승하기'}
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
                onClick={backToLanding}
              >
                게임 선택 화면으로
              </button>
            </div>
          </div>
        </main>

        <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
        {overlays}
      </div>
    );
  }

  return (
    <div className="lbg-stage">
      {/* B-7: Prominent LOCAL mode warning banner */}
      {transportMode === 'LOCAL' && (
        <div className="local-mode-banner" role="alert">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <AlertIcon size={17} /> <strong>선생님 화면과 연결되지 않았어요</strong> · 지금은 이 기기 안에서만 체험할 수 있어요.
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
      <header className="atelier-topbar jx-portal-topbar">
        <div className="atelier-brand">
          <img
            src={`${import.meta.env.BASE_URL}assets/png/locomotive-icon.png`}
            alt=""
            className="atelier-brand-img"
          />
          <span className="atelier-brand-name">Land Board Game</span>
          {transportMode === 'LOCAL' && (
            <span
              className="badge badge-amber"
              style={{ fontSize: 12 }}
            >
              {transportModeLabel(transportMode)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-sm btn-ghost" onClick={backToLanding}>
            ← 게임 선택
          </button>
          <button className="btn btn-sm btn-agree" onClick={() => setTutorialOpen(true)}>
            <BookIcon size={16} /> 규칙 · Q&A
          </button>
        </div>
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
              모둠이 회의로 길을 정하고, 퀴즈로 석탄을 캐고, 상대 길을 막으며 배송해요
            </p>
          </div>

          {/* 실제 수업 흐름이 먼저: 교사가 방을 만들고 학생이 QR로 들어온다. 체험은 아래 '체험하기' 탭으로 옮겼다. */}
          <div className="portal-primary-actions">
            <button
              className="btn btn-lg btn-agree"
              disabled={busy}
              onClick={() => void createTeacherRoom()}
            >
              교사 방 만들기
              <ArrowRightIcon size={17} />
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
                aria-selected={joinTab === 'demo'}
                className={`portal-join-tab ${joinTab === 'demo' ? 'is-active' : ''}`}
                onClick={() => {
                  setJoinTab('demo');
                  setFormError(null);
                }}
              >
                체험하기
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
                    {roomPeek.phase === 'LOBBY' ? '입장 대기 중' : '게임 중'}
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

            {joinTab === 'demo' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 14, color: 'var(--ink-secondary)', fontWeight: 600 }}>
                  봇 7명과 4모둠 경기 둘러보기 (혼자 체험)
                </span>
                <button
                  className="btn btn-sm btn-dark"
                  style={{ flexShrink: 0 }}
                  disabled={busy}
                  onClick={() => void launchInstantDemo()}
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

      </main>

      <GuidedTutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
      {overlays}
    </div>
  );
};
