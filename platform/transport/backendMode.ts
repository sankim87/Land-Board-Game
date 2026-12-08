// ============================================================================
// Land Board Game — 3-Tier Transport Mode Detector
// 우선순위:
//   1) FIREBASE (GitHub Pages + Firebase 무료 Spark 요금제, 교사 브라우저 권위 + RTDB 실시간 동기화)
//   2) SERVER   (Node Express + WebSocket 서버)
//   3) LOCAL    (정적 호스팅 로컬 브라우저 체험 모드 — BroadcastChannel 다중 탭 지원)
// ============================================================================
import { isFirebaseConfigured } from './firebase/config.js';

export type TransportMode = 'FIREBASE' | 'SERVER' | 'LOCAL';

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
const CONFIGURED_BASE = (metaEnv?.VITE_BACKEND_URL ?? '').trim().replace(/\/$/, '');

let cachedMode: TransportMode | null = null;
let inflight: Promise<TransportMode> | null = null;

export function getApiBase(): string {
  return CONFIGURED_BASE;
}

export function getWsUrl(queryString: string): string {
  if (CONFIGURED_BASE) {
    return `${CONFIGURED_BASE.replace(/^http/i, 'ws')}/ws?${queryString}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?${queryString}`;
}

export function getCachedTransportMode(): TransportMode | null {
  return cachedMode;
}

export async function detectTransportMode(): Promise<TransportMode> {
  if (cachedMode) return cachedMode;
  if (inflight) return inflight;

  inflight = (async () => {
    if (isFirebaseConfigured()) {
      cachedMode = 'FIREBASE';
      return 'FIREBASE';
    }

    if (!CONFIGURED_BASE && typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) {
      cachedMode = 'LOCAL';
      return 'LOCAL';
    }

    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 1400);
      const res = await fetch(`${CONFIGURED_BASE}/api/health`, {
        signal: ctrl.signal,
        cache: 'no-store',
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (data?.ok) {
          cachedMode = 'SERVER';
          return 'SERVER';
        }
      }
    } catch {
      // 정적 호스팅 fallback
    }

    cachedMode = 'LOCAL';
    return 'LOCAL';
  })();

  return inflight;
}

export function transportModeLabel(mode: TransportMode): string {
  if (mode === 'FIREBASE') return 'Firebase 실시간 연결';
  if (mode === 'SERVER') return '로컬 서버 연결';
  return '브라우저 체험 모드';
}
