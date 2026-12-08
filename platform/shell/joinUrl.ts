import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * GitHub Pages 서브패스(/Land-Board-Game/)와 로컬 루트(/) 모두에서 동작하는 앱 기준 URL을 반환한다.
 */
export function getAppBaseUrl(): string {
  const path = window.location.pathname.replace(/\/index\.html$/, '/');
  const normalized = path.endsWith('/') ? path : `${path}/`;
  return `${window.location.origin}${normalized}`;
}

export function buildAppUrl(params: Record<string, string>): string {
  const url = new URL(getAppBaseUrl());
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

export function buildStudentJoinUrl(roomCode: string): string {
  return buildAppUrl({ view: 'student', room: roomCode });
}

export function buildDisplayUrl(roomCode: string): string {
  return buildAppUrl({ view: 'display', room: roomCode });
}

export function buildTeacherUrl(roomCode: string): string {
  return buildAppUrl({ view: 'teacher', room: roomCode });
}

/**
 * 클라이언트(브라우저)에서 직접 학생 입장 QR data URL을 생성한다.
 * 서버 API 없이도 Firebase / GitHub Pages / 로컬 체험 모드에서 즉시 동작한다.
 */
export function useRoomJoinQr(
  roomCode: string,
  width = 240,
): { joinUrl: string; dataUrl: string | null } {
  const joinUrl = buildStudentJoinUrl(roomCode);
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(joinUrl, {
      margin: 1,
      width,
      color: { dark: '#1E293B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (alive) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [joinUrl, width]);

  return { joinUrl, dataUrl };
}
