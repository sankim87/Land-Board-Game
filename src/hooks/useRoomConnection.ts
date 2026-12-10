import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyError } from '../components/shell/friendlyError.js';
import type {
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../games/junction/shared/types.js';
import { soundEngine } from '../../platform/audio/soundEngine.js';
import {
  detectTransportMode,
  getApiBase,
  getWsUrl,
  type TransportMode,
} from '../../platform/transport/backendMode.js';
import type { FirebaseHostSession } from '../../platform/transport/firebase/hostSession.js';

export type AnyRoleView = PublicBoardView | StudentPrivateView | TeacherControlView;

export interface ConnectionParams {
  roomCode: string;
  role: 'display' | 'teacher' | 'student';
  hostToken?: string;
  playerId?: string;
  pin?: string;
}

export interface RoomConnectionState<T extends AnyRoleView> {
  view: T | null;
  connected: boolean;
  error: string | null;
  toast: string | null;
  transportMode: TransportMode | null;
  /** Firebase 모드에서 학생·전광판이 내려받았을 것으로 추정되는 누적 전송량 (바이트) */
  usageBytes: number | null;
  send: (action: string, payload?: Record<string, unknown>) => void;
  clearToast: () => void;
  retryConnection: () => void;
}

function withComputedTimer<T extends AnyRoleView>(
  view: T,
  nextSec: number,
  timerEndsAt?: number | null,
  paused?: boolean,
): T {
  const applyPub = (pub: PublicBoardView): PublicBoardView => {
    const nextEndsAt = timerEndsAt !== undefined ? timerEndsAt : pub.timerEndsAt;
    const nextPaused = paused !== undefined ? paused : pub.paused;
    if (
      pub.timerRemainingSec === nextSec &&
      pub.timerEndsAt === nextEndsAt &&
      pub.paused === nextPaused
    ) {
      return pub;
    }
    return {
      ...pub,
      timerRemainingSec: nextSec,
      timerEndsAt: nextEndsAt,
      paused: nextPaused,
    };
  };
  if (view.viewKind === 'public') {
    const updated = applyPub(view);
    return (updated === view ? view : updated) as T;
  }
  const updated = applyPub(view.publicBoard);
  if (updated === view.publicBoard) return view;
  return {
    ...view,
    publicBoard: updated,
  };
}

export function useRoomConnection<T extends AnyRoleView>(
  params: ConnectionParams | null,
): RoomConnectionState<T> {
  const [view, setView] = useState<T | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setErrorRaw] = useState<string | null>(null);
  // 내부 오류 문구(Firebase·네트워크 등)는 화면에 그대로 내보내지 않는다.
  const setError = useCallback((msg: string | null) => setErrorRaw(msg === null ? null : friendlyError(msg)), []);
  const [toast, setToast] = useState<string | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode | null>(null);
  const [usageBytes, setUsageBytes] = useState<number | null>(null);
  const [reconnectSeq, setReconnectSeq] = useState(0);

  const modeRef = useRef<TransportMode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const fbHostRef = useRef<FirebaseHostSession | null>(null);
  const localSendRef = useRef<((action: string, payload: Record<string, unknown>) => void) | null>(
    null,
  );
  const toastTimerRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevResolutionRoundRef = useRef<number | null>(null);

  const retryConnection = useCallback(() => {
    setReconnectSeq((n) => n + 1);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(friendlyError(msg));
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  const applyIncomingView = useCallback((nextView: T) => {
    setView(nextView);
    setError(null);

    const roleView = nextView as AnyRoleView;
    const pub: PublicBoardView =
      roleView.viewKind === 'public' ? roleView : roleView.publicBoard;

    if (prevPhaseRef.current && prevPhaseRef.current !== pub.phase) {
      if (pub.phase === 'RESOLVE') {
        soundEngine.playWhistle();
      } else if (pub.phase === 'FINALIZE') {
        soundEngine.playTick(true);
      } else if (pub.phase === 'DEBRIEF') {
        soundEngine.playDelivery();
      }
    }
    prevPhaseRef.current = pub.phase;

    if (pub.lastResolution && prevResolutionRoundRef.current !== pub.lastResolution.round) {
      prevResolutionRoundRef.current = pub.lastResolution.round;
      if (pub.lastResolution.newlySurroundedPlazas.length > 0) {
        setTimeout(() => soundEngine.playPlazaBloom(), 450);
      }
      if (pub.lastResolution.movements.some((m) => m.delivered)) {
        setTimeout(() => soundEngine.playDelivery(), 700);
      }
      if (nextView.viewKind === 'student' && nextView.myReceipt) {
        const hasToll = nextView.myReceipt.tollTransactions.some(
          (tx) => tx.direction === 'paid' || tx.direction === 'received',
        );
        if (hasToll) {
          setTimeout(() => soundEngine.playCoin(), 600);
        }
      }
    }
  }, []);

  const handleActionNotice = useCallback(
    (ok: boolean, notice?: string, errMsg?: string) => {
      if (ok && notice) {
        showToast(notice);
        if (notice.includes('예약 완료') || notice.includes('동의')) {
          soundEngine.playAgree();
        } else {
          soundEngine.playClick();
        }
      } else if (!ok && errMsg) {
        showToast(errMsg);
        soundEngine.playWrong();
      }
    },
    [showToast],
  );

  // Firebase 모드(전광판·학생)에서 1초마다 DB 쓰기 없이 부드러운 로컬 카운트다운 유지
  const currentPub: PublicBoardView | null = view
    ? (() => {
        const rv = view as AnyRoleView;
        return rv.viewKind === 'public' ? rv : rv.publicBoard;
      })()
    : null;
  const activeEndsAt = currentPub?.timerEndsAt ?? null;
  const activePaused = currentPub?.paused ?? false;
  const activePhase = currentPub?.phase ?? 'LOBBY';

  useEffect(() => {
    if (transportMode !== 'FIREBASE' || params?.role === 'teacher') return;
    if (!activeEndsAt || activePaused || activePhase === 'LOBBY' || activePhase === 'DEBRIEF') {
      return;
    }
    const syncTimer = () => {
      const nextSec = Math.max(0, Math.ceil((activeEndsAt - Date.now()) / 1000));
      setView((prev) => (prev ? withComputedTimer(prev, nextSec) : prev));
    };
    syncTimer();
    const id = window.setInterval(syncTimer, 500);
    return () => window.clearInterval(id);
  }, [transportMode, params?.role, activeEndsAt, activePaused, activePhase]);

  useEffect(() => {
    if (!params?.roomCode) return;

    let cancelled = false;
    let cleanupMode: (() => void) | null = null;

    setView(null);
    setError(null);
    setConnected(false);
    setUsageBytes(null);
    prevPhaseRef.current = null;
    prevResolutionRoundRef.current = null;

    detectTransportMode().then(async (detected) => {
      if (cancelled) return;
      modeRef.current = detected;
      setTransportMode(detected);

      // -------------------- MODE 1: FIREBASE REALTIME DATABASE --------------------
      if (detected === 'FIREBASE') {
        const offs: Array<() => void> = [];
        cleanupMode = () => {
          for (const off of offs) off();
          fbHostRef.current = null;
        };

        try {
          const fb = await import('../../platform/transport/firebase/index.js');
          if (cancelled) return;

          if (params.role === 'teacher') {
            if (!params.hostToken) {
              setError('교사 인증 토큰이 없어요. 방을 다시 개설해 주세요.');
              return;
            }
            const session = await fb.fbAcquireHost(params.roomCode, params.hostToken);
            if (cancelled) {
              fb.fbReleaseHost(params.roomCode);
              return;
            }
            fbHostRef.current = session;
            offs.push(() => fb.fbReleaseHost(params.roomCode));

            offs.push(
              session.subscribeHost((msg) => {
                if (cancelled) return;
                if (msg.type === 'state') {
                  applyIncomingView(msg.view as unknown as T);
                } else if (msg.type === 'action_result') {
                  handleActionNotice(msg.ok, msg.notice, msg.error);
                } else if (msg.type === 'error') {
                  showToast(msg.message);
                }
              }),
            );
            offs.push(
              session.watchConnection((ok) => {
                if (!cancelled) setConnected(ok);
              }),
            );
            setUsageBytes(session.getUsageBytes());
            const usageTimer = window.setInterval(() => {
              if (!cancelled) setUsageBytes(session.getUsageBytes());
            }, 5000);
            offs.push(() => window.clearInterval(usageTimer));

            const onVisible = () => {
              if (document.visibilityState === 'visible') session.tickNow();
            };
            const onHide = () => {
              void session.flushNow();
            };
            document.addEventListener('visibilitychange', onVisible);
            window.addEventListener('pagehide', onHide);
            offs.push(() => document.removeEventListener('visibilitychange', onVisible));
            offs.push(() => window.removeEventListener('pagehide', onHide));
          } else if (params.role === 'display') {
            const off = await fb.fbSubscribeDisplay(params.roomCode, {
              onState: (pub) => {
                if (cancelled || !pub) return;
                applyIncomingView(pub as unknown as T);
              },
              onError: (message) => {
                if (!cancelled) setError(message);
              },
              onConnection: (ok) => {
                if (!cancelled) setConnected(ok);
              },
            });
            if (cancelled) off();
            else offs.push(off);
          } else {
            const off = await fb.fbSubscribePlayer(params.roomCode, {
              onState: (studentView) => {
                if (cancelled) return;
                if (studentView) {
                  applyIncomingView(studentView as unknown as T);
                }
              },
              onToast: (ok, message) => {
                if (!cancelled) {
                  handleActionNotice(ok, ok ? message : undefined, ok ? undefined : message);
                }
              },
              onConnection: (ok) => {
                if (!cancelled) setConnected(ok);
              },
              onError: (message) => {
                if (!cancelled) setError(message);
              },
            });
            if (cancelled) off();
            else offs.push(off);
          }
        } catch (err) {
          if (!cancelled) {
            const message = err instanceof Error ? err.message : 'Firebase 연결에 실패했어요.';
            setError(message);
            showToast(message);
          }
        }
        return;
      }

      // -------------------- MODE 2: LOCAL BROWSER ENGINE --------------------
      if (detected === 'LOCAL') {
        const local = await import('../../platform/transport/localHost.js');
        if (cancelled) return;
        const handle = local.localSubscribe(params, {
          onPacket: (pkt) => {
            if (cancelled) return;
            if (pkt.type === 'state' && pkt.view) {
              applyIncomingView(pkt.view as T);
            } else if (pkt.type === 'timer_tick' && typeof pkt.timerRemainingSec === 'number') {
              setView((prev) =>
                prev
                  ? withComputedTimer(
                      prev,
                      pkt.timerRemainingSec!,
                      pkt.timerEndsAt,
                      pkt.paused,
                    )
                  : prev,
              );
            } else if (pkt.type === 'action_result') {
              handleActionNotice(Boolean(pkt.ok), pkt.notice, pkt.error);
            } else if (pkt.type === 'error' && pkt.message) {
              setError(pkt.message);
              showToast(pkt.message);
            }
          },
          onConnection: (ok) => {
            if (!cancelled) setConnected(ok);
          },
        });
        localSendRef.current = handle.send;
        cleanupMode = () => {
          localSendRef.current = null;
          handle.close();
        };
        return;
      }

      // -------------------- MODE 3: NODE WEBSOCKET + REST SERVER --------------------
      let retryTimer: number | null = null;
      let wsStartTimer: number | null = null;

      // B-6 #3: Never expose hostToken / playerId / pin in URL query strings!
      const publicQs = new URLSearchParams({
        room: params.roomCode,
        role: params.role,
      });

      const authHeaders: Record<string, string> = {};
      if (params.hostToken) authHeaders['X-Host-Token'] = params.hostToken;
      if (params.playerId) authHeaders['X-Player-Id'] = params.playerId;
      if (params.pin) authHeaders['X-Student-Pin'] = params.pin;

      const apiBase = getApiBase();
      let inflightCtrl: AbortController | null = null;
      const fetchSnapshot = () => {
        if (cancelled) return;
        inflightCtrl?.abort();
        const ctrl = new AbortController();
        inflightCtrl = ctrl;
        fetch(
          `${apiBase}/api/rooms/${encodeURIComponent(params.roomCode)}/snapshot?${publicQs.toString()}`,
          {
            cache: 'no-store',
            headers: authHeaders,
            signal: ctrl.signal,
          },
        )
          .then((r) => r.json())
          .then((data: { ok?: boolean; view?: T; error?: string }) => {
            if (cancelled) return;
            if (data.ok && data.view) {
              applyIncomingView(data.view);
            } else if (data.error) {
              setError(data.error);
            }
          })
          .catch(() => {});
      };

      fetchSnapshot();

      const pollTimer = window.setInterval(() => {
        if (cancelled) return;
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          fetchSnapshot();
        }
      }, 1200);

      const connect = () => {
        if (cancelled) return;
        const ws = new WebSocket(getWsUrl(publicQs.toString()));
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          if (params.role === 'teacher' || params.role === 'student') {
            ws.send(
              JSON.stringify({
                type: 'auth',
                room: params.roomCode,
                role: params.role,
                hostToken: params.hostToken ?? '',
                playerId: params.playerId ?? '',
                pin: params.pin ?? '',
              }),
            );
          }
          setConnected(true);
          setError(null);
        };

        ws.onmessage = (ev) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(ev.data as string) as Record<string, unknown>;
            if (msg.type === 'state' && msg.view) {
              applyIncomingView(msg.view as T);
            } else if (msg.type === 'timer_tick' && typeof msg.timerRemainingSec === 'number') {
              setView((prev) =>
                prev
                  ? withComputedTimer(
                      prev,
                      msg.timerRemainingSec as number,
                      typeof msg.timerEndsAt === 'number' ? msg.timerEndsAt : null,
                      typeof msg.paused === 'boolean' ? msg.paused : undefined,
                    )
                  : prev,
              );
            } else if (msg.type === 'action_result') {
              handleActionNotice(
                Boolean(msg.ok),
                typeof msg.notice === 'string' ? msg.notice : undefined,
                typeof msg.error === 'string' ? msg.error : undefined,
              );
            } else if (msg.type === 'error' && typeof msg.message === 'string') {
              setError(msg.message);
              showToast(msg.message);
            }
          } catch {
            // ignore malformed packet
          }
        };

        ws.onclose = (ev) => {
          if (cancelled) return;
          setConnected(false);
          if (ev.code === 4004 || ev.code === 4001) {
            setError(ev.reason || '연결이 종료되었어요.');
            return;
          }
          retryTimer = window.setTimeout(connect, 1800);
        };
      };

      wsStartTimer = window.setTimeout(connect, 50);

      cleanupMode = () => {
        inflightCtrl?.abort();
        window.clearInterval(pollTimer);
        if (wsStartTimer) window.clearTimeout(wsStartTimer);
        if (retryTimer) window.clearTimeout(retryTimer);
        const sock = wsRef.current;
        wsRef.current = null;
        if (sock && (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING)) {
          sock.close();
        }
      };
    });

    return () => {
      cancelled = true;
      cleanupMode?.();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [
    params?.roomCode,
    params?.role,
    params?.hostToken,
    params?.playerId,
    params?.pin,
    reconnectSeq,
    applyIncomingView,
    handleActionNotice,
    showToast,
  ]);

  const send = useCallback(
    (action: string, payload: Record<string, unknown> = {}) => {
      if (!params?.roomCode) return;
      const actionId = `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const mode = modeRef.current;

      if (mode === 'FIREBASE') {
        if (params.role === 'teacher') {
          fbHostRef.current?.sendTeacherCommand(action, { ...payload, actionId });
          return;
        }
        if (params.role === 'student') {
          import('../../platform/transport/firebase/index.js')
            .then((fb) => fb.fbSendPlayerAction(params.roomCode, action, { ...payload, actionId }))
            .catch((err: Error) => {
              showToast(`보내지 못했어요. ${friendlyError(err)}`);
              soundEngine.playWrong();
            });
          return;
        }
        return;
      }

      if (mode === 'LOCAL') {
        localSendRef.current?.(action, { ...payload, actionId });
        return;
      }

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action, actionId, ...payload }));
        return;
      }

      // Seamless HTTP fallback if WS is still handshaking -> zero dropped clicks!
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (params.hostToken) headers['X-Host-Token'] = params.hostToken;
      if (params.playerId) headers['X-Player-Id'] = params.playerId;
      if (params.pin) headers['X-Student-Pin'] = params.pin;

      fetch(`${getApiBase()}/api/rooms/${encodeURIComponent(params.roomCode)}/action`, {
        method: 'POST',
        headers,
        cache: 'no-store',
        body: JSON.stringify({
          role: params.role,
          action,
          actionId,
          ...payload,
        }),
      })
        .then((r) => r.json())
        .then((res: { ok?: boolean; notice?: string; error?: string; view?: T }) => {
          if (res.view) applyIncomingView(res.view);
          handleActionNotice(Boolean(res.ok), res.notice, res.error);
        })
        .catch(() => {
          showToast('서버와 연결 중이에요. 잠시 후 다시 시도해 주세요.');
        });
    },
    [
      params?.roomCode,
      params?.role,
      params?.hostToken,
      params?.playerId,
      params?.pin,
      applyIncomingView,
      handleActionNotice,
      showToast,
    ],
  );

  return {
    view,
    connected,
    error,
    toast,
    transportMode,
    usageBytes,
    send,
    clearToast,
    retryConnection,
  };
}
