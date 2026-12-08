// ============================================================================
// Firebase 모드 전송 코덱
// - Set·Map을 그대로 보존하는 JSON (교사 새로고침 복구용 방 스냅숏)
// - zlib 압축 + base64 문자열 (Firebase 무료 요금제 하루 다운로드 360MB를 아끼기 위해 사용)
// Realtime Database는 빈 배열·null을 지워 버리므로 상태는 항상 문자열 한 덩어리로 저장한다.
// ============================================================================
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';

export function richStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v instanceof Set) return { __lbgSet: [...v] };
    if (v instanceof Map) return { __lbgMap: [...v.entries()] };
    return v;
  });
}

export function richParse<T = unknown>(text: string): T {
  return JSON.parse(text, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (Array.isArray(v.__lbgSet) && Object.keys(v).length === 1) return new Set(v.__lbgSet);
      if (Array.isArray(v.__lbgMap) && Object.keys(v).length === 1) return new Map(v.__lbgMap);
    }
    return v;
  }) as T;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** 객체 → "z:" + base64(zlib(JSON)) */
export function packWire(value: unknown, rich = false): string {
  const json = rich ? richStringify(value) : JSON.stringify(value);
  return 'z:' + bytesToBase64(zlibSync(strToU8(json), { level: 9 }));
}

/** packWire의 반대. 압축하지 않은 JSON 문자열도 받아 준다. */
export function unpackWire<T = unknown>(text: string, rich = false): T {
  const json = text.startsWith('z:') ? strFromU8(unzlibSync(base64ToBytes(text.slice(2)))) : text;
  return rich ? richParse<T>(json) : (JSON.parse(json) as T);
}
