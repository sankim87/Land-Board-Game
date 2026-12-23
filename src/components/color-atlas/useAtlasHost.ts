// ============================================================================
// 교사 호스트 훅: 게임 엔진 상태를 들고, 전송 계층으로 공개/비밀 상태를 내보낸다.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CsvQuestion } from '../../../platform/plugin.js';
import {
  addBots,
  addPlayer,
  addSeconds,
  advancePhase,
  capQuestions,
  applyAction,
  createAtlasGame,
  projectPrivate,
  projectPublic,
  removePlayer,
  setConnected,
  setMaxRounds,
  setMeteorOn,
  setPace,
  tick,
  togglePause,
  type AtlasPublicView,
  type AtlasState,
  type TimePace,
} from '../../../games/color-atlas/engine/atlasGame.js';
import {
  createAtlasHost,
  loadAtlasSnapshot,
  type AtlasHostTransport,
  type AtlasTransportMode,
} from '../../../platform/transport/atlas/atlasTransport.js';

const HOST_ROOM_KEY = 'lbg_atlas_host_room';

export interface AtlasHostApi {
  status: 'connecting' | 'ready' | 'error';
  error: string | null;
  roomCode: string | null;
  mode: AtlasTransportMode | null;
  pub: AtlasPublicView | null;
  state: AtlasState | null;
  next: () => void;
  pause: () => void;
  addTime: (sec: number) => void;
  addBotPlayers: (n: number) => void;
  kick: (id: string) => void;
  setQuestions: (qs: CsvQuestion[]) => void;
  restart: () => void;
  /** 교사 설정: 라운드 수 (로비·진행 중) */
  setRounds: (n: number) => void;
  /** 교사 설정: 단계 시간 배율 */
  setPace: (pace: TimePace) => void;
  setMeteorOn: (on: boolean) => void;
}

export function useAtlasHost(initialQuestions: CsvQuestion[], resumeRoom?: string | null): AtlasHostApi {
  const gameRef = useRef<AtlasState | null>(null);
  const transportRef = useRef<AtlasHostTransport | null>(null);
  const [pub, setPub] = useState<AtlasPublicView | null>(null);
  const [status, setStatus] = useState<AtlasHostApi['status']>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mode, setMode] = useState<AtlasTransportMode | null>(null);
  const [, force] = useState(0);

  const publish = useCallback(() => {
    const g = gameRef.current;
    const tr = transportRef.current;
    if (!g) return;
    const now = Date.now();
    const p = projectPublic(g, now);
    setPub(p);
    force((x) => x + 1);
    if (tr) {
      const privs = new Map<string, NonNullable<ReturnType<typeof projectPrivate>>>();
      for (const id of Object.keys(g.players)) {
        if (g.players[id].isBot) continue;
        const priv = projectPrivate(g, id);
        if (priv) privs.set(id, priv);
      }
      tr.publish(p, privs, JSON.stringify(g));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let restored: AtlasState | null = null;
        const savedRoom = resumeRoom ?? (() => {
          try {
            return sessionStorage.getItem(HOST_ROOM_KEY);
          } catch {
            return null;
          }
        })();
        if (savedRoom) {
          const snap = await loadAtlasSnapshot(savedRoom).catch(() => null);
          if (snap) {
            try {
              restored = JSON.parse(snap) as AtlasState;
            } catch {
              restored = null;
            }
          }
        }
        gameRef.current = restored ?? createAtlasGame(initialQuestions);
        const tr = await createAtlasHost(
          {
            onJoin: ({ uid, name }) => {
              const g = gameRef.current!;
              if (!g.players[uid] && Object.keys(g.players).length >= 30) {
                return { ok: false, error: '30명이 모두 찼어요.' };
              }
              const p = addPlayer(g, uid, name, { now: Date.now() });
              queueMicrotask(publish);
              return { ok: true, playerName: p.name };
            },
            onAction: (uid, action) => {
              const g = gameRef.current!;
              const res = applyAction(g, uid, action, Date.now());
              queueMicrotask(publish);
              return res;
            },
            onPresence: (uid, connected) => {
              const g = gameRef.current!;
              setConnected(g, uid, connected);
              queueMicrotask(publish);
            },
          },
          { roomCode: restored && savedRoom ? savedRoom : undefined },
        );
        if (!alive) {
          tr.close();
          return;
        }
        transportRef.current = tr;
        try {
          sessionStorage.setItem(HOST_ROOM_KEY, tr.roomCode);
        } catch {
          // ignore
        }
        setRoomCode(tr.roomCode);
        // 게임 전환(App)이 새 방 코드를 알 수 있게 알린다.
        window.dispatchEvent(new CustomEvent('lbg:atlas-room', { detail: tr.roomCode }));
        setMode(tr.mode);
        setStatus('ready');
        publish();
      } catch (e) {
        if (!alive) return;
        setStatus('error');
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
      transportRef.current?.close();
      transportRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 0.5초마다 시간·봇 처리, 1초마다 공개 상태 갱신 (타이머 표시)
  useEffect(() => {
    let n = 0;
    const id = window.setInterval(() => {
      const g = gameRef.current;
      if (!g) return;
      const changed = tick(g, Date.now());
      n += 1;
      if (changed || n % 2 === 0) publish();
    }, 500);
    return () => window.clearInterval(id);
  }, [publish]);

  const mutate = (fn: (g: AtlasState) => void) => {
    const g = gameRef.current;
    if (!g) return;
    fn(g);
    publish();
  };

  return {
    status,
    error,
    roomCode,
    mode,
    pub,
    state: gameRef.current,
    next: () => mutate((g) => advancePhase(g, Date.now())),
    pause: () => mutate((g) => togglePause(g, Date.now())),
    addTime: (sec) => mutate((g) => addSeconds(g, sec, Date.now())),
    addBotPlayers: (n) => mutate((g) => addBots(g, n, Date.now())),
    kick: (id) => mutate((g) => removePlayer(g, id)),
    setQuestions: (qs) => mutate((g) => {
      if (qs.length) g.questions = capQuestions(qs);
    }),
    setRounds: (n) => mutate((g) => setMaxRounds(g, n, Date.now())),
    setPace: (pace) => mutate((g) => setPace(g, pace)),
    setMeteorOn: (on) => mutate((g) => setMeteorOn(g, on)),
    restart: () =>
      mutate((g) => {
        // 같은 인원·같은 설정으로 다시 (지도는 새로 랜덤)
        const fresh = createAtlasGame(g.questions, { maxRounds: g.maxRounds, pace: g.pace ?? 'normal', meteor: g.meteorOn });
        for (const p of Object.values(g.players)) addPlayer(fresh, p.id, p.name, { isBot: p.isBot });
        gameRef.current = fresh;
      }),
  };
}
