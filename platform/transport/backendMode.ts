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

export function resetTransportModeCache(): void {
  cachedMode = null;
  inflight = null;
}

async function probeHealthOnce(timeoutMs: number): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${CONFIGURED_BASE}/api/health`, {
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (data?.ok) return true;
    }
  } catch {
    // timeout or unreachable
  } finally {
    window.clearTimeout(timer);
  }
  return false;
}

export async function detectTransportMode(): Promise<TransportMode> {
  if (cachedMode) return cachedMode;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      if (isFirebaseConfigured()) {
        cachedMode = 'FIREBASE';
        return 'FIREBASE';
      }

      if (!CONFIGURED_BASE && typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) {
        cachedMode = 'LOCAL';
        return 'LOCAL';
      }

      // B-7: Allow up to 5000ms per attempt with 1 retry for congested school Wi-Fi
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const ok = await probeHealthOnce(5000);
        if (ok) {
          cachedMode = 'SERVER';
          return 'SERVER';
        }
        if (attempt === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 400));
        }
      }

      cachedMode = 'LOCAL';
      return 'LOCAL';
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

export function transportModeLabel(mode: TransportMode): string {
  // 화면에는 접속 방식(Firebase·서버) 이름 대신 교사·학생이 알아야 할 결과만 쓴다.
  if (mode === 'FIREBASE' || mode === 'SERVER') return '여러 기기 실시간 연결';
  return '한 기기 체험 모드';
}
