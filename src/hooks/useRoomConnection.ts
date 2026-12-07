import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../games/junction/shared/types.js';
import { soundEngine } from '../../platform/audio/soundEngine.js';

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
  send: (action: string, payload?: Record<string, unknown>) => void;
  clearToast: () => void;
}

export function useRoomConnection<T extends AnyRoleView>(
  params: ConnectionParams | null,
): RoomConnectionState<T> {
  const [view, setView] = useState<T | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevResolutionRoundRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!params?.roomCode) return;

    let cancelled = false;
    let retryTimer: number | null = null;
    setView(null);
    setError(null);

    const qs = new URLSearchParams({
      room: params.roomCode,
      role: params.role,
    });
    if (params.hostToken) qs.set('hostToken', params.hostToken);
    if (params.playerId) qs.set('playerId', params.playerId);
    if (params.pin) qs.set('pin', params.pin);

    let wsStartTimer: number | null = null;
    const fetchSnapshot = () => {
      fetch(`/api/rooms/${encodeURIComponent(params.roomCode)}/snapshot?${qs.toString()}`, {
        cache: 'no-store',
      })
        .then((r) => r.json())
        .then((data: { ok?: boolean; view?: T; error?: string }) => {
          if (cancelled) return;
          if (data.ok && data.view) {
            setView(data.view);
            setError(null);
          } else if (data.error) {
            setError(data.error);
          }
        })
        .catch(() => {});
    };

    // Fetch immediate authenticated snapshot first so view transitions render in <20ms
    fetchSnapshot();

    // Gentle fallback sync if WS is unavailable (e.g. restrictive school Wi-Fi)
    const pollTimer = window.setInterval(() => {
      if (cancelled) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        fetchSnapshot();
      }
    }, 1200);

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws?${qs.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        setError(null);
      };

      ws.onmessage = (ev) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(ev.data as string) as Record<string, unknown>;
          if (msg.type === 'state' && msg.view) {
            const nextView = msg.view as T;
            setView(nextView);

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

            if (
              pub.lastResolution &&
              prevResolutionRoundRef.current !== pub.lastResolution.round
            ) {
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
          } else if (msg.type === 'action_result') {
            if (msg.ok && typeof msg.notice === 'string' && msg.notice) {
              showToast(msg.notice);
              if (msg.notice.includes('예약 완료') || msg.notice.includes('동의')) {
                soundEngine.playAgree();
              } else {
                soundEngine.playClick();
              }
            } else if (!msg.ok && typeof msg.error === 'string') {
              showToast(msg.error);
              soundEngine.playWrong();
            }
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

    // Defer WS handshake slightly so rapid view switches don't collide with closing sockets
    wsStartTimer = window.setTimeout(connect, 250);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      if (wsStartTimer) window.clearTimeout(wsStartTimer);
      if (retryTimer) window.clearTimeout(retryTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const sock = wsRef.current;
      wsRef.current = null;
      if (sock && (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING)) {
        sock.close();
      }
    };
  }, [params?.roomCode, params?.role, params?.hostToken, params?.playerId, params?.pin, showToast]);

  const send = useCallback(
    (action: string, payload: Record<string, unknown> = {}) => {
      if (!params?.roomCode) return;
      const actionId = `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action, actionId, ...payload }));
        return;
      }

      // Seamless HTTP fallback if WS is still handshaking -> zero dropped clicks!
      fetch(`/api/rooms/${encodeURIComponent(params.roomCode)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          role: params.role,
          hostToken: params.hostToken,
          playerId: params.playerId,
          pin: params.pin,
          action,
          actionId,
          ...payload,
        }),
      })
        .then((r) => r.json())
        .then((res: { ok?: boolean; notice?: string; error?: string; view?: T }) => {
          if (res.view) setView(res.view);
          if (res.ok && res.notice) {
            showToast(res.notice);
            soundEngine.playClick();
          } else if (!res.ok && res.error) {
            showToast(res.error);
            soundEngine.playWrong();
          }
        })
        .catch(() => {
          showToast('서버와 연결 중이에요. 잠시 후 다시 시도해 주세요.');
        });
    },
    [params?.roomCode, params?.role, params?.hostToken, params?.playerId, params?.pin, showToast],
  );

  return { view, connected, error, toast, send, clearToast };
}
