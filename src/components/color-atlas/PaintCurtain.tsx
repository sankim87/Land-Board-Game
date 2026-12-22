// ============================================================================
// 단계 전환 "붓칠 커튼" (2026-12-22, San: "화려한 장면 전환").
// 1. 팀 색 붓질이 보드를 가로지르며 덮는다 (0 ~ 0.45초)
// 2. 단계 색 붓질이 그 위를 덮고 제목이 나타난다 (0.2 ~ 1.7초)
// 3. 물감을 닦아 내듯 걷히며 새 장면이 드러난다 (1.7 ~ 2.5초)
// 캔버스 2D로 그린다. WebGL이 없는 기기와 평면 보드에서도 똑같이 보인다.
// ============================================================================
import React, { useEffect, useRef } from 'react';
import type { AtlasPhase } from '../../../games/color-atlas/engine/atlasGame.js';
import './atlas-paint.css';

export const CURTAIN_MS = 2500;
/** 커튼이 보드를 다 덮는 시각(ms). 카메라는 이때 자리를 바꾼다. */
export const CURTAIN_COVER_MS = 520;

const LOOK: Record<string, { paint: string; deep: string; light: string; tilt: number; rows: number }> = {
  CHARGE: { paint: '#0E7FA8', deep: '#0A5F86', light: '#3FB4D6', tilt: -0.05, rows: 5 },
  DEPLOY: { paint: '#6D3FD0', deep: '#4F2AA6', light: '#A07BFF', tilt: -0.32, rows: 6 },
  LIGHTNING: { paint: '#B4530F', deep: '#8A3B08', light: '#F2A33C', tilt: 0.36, rows: 6 },
  REVEAL: { paint: '#BE1F4B', deep: '#8F1236', light: '#F0668A', tilt: 0.1, rows: 5 },
};

const rand = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const clamp01 = (k: number) => Math.max(0, Math.min(1, k));

/** 납작한 붓으로 한 번 그은 자국. 양 끝은 갈라지고 안쪽에 털 자국이 남는다. */
function strokeSprite(color: string, light: string, seed: number, solid: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 200;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  // 굵고 옅은 바탕 가닥 → 가는 결 순서로 겹친다
  for (let i = 0; i < 150; i++) {
    const base = i < 60;
    const v = base ? i / 59 : rand(seed + i * 7.3);
    const y = 10 + v * 180 + (rand(seed + i) - 0.5) * 5;
    const edge = Math.min(v, 1 - v) * 2;
    const from = 8 + rand(seed + i) * (62 - edge * 40);
    const to = 892 - rand(seed + i * 3.1) * (190 - edge * 110);
    g.lineWidth = base ? 4 + rand(seed + i * 1.7) * 4 : 0.8 + rand(seed + i * 1.7) * 3.2;
    g.strokeStyle = base ? color : light;
    g.globalAlpha = base ? (solid ? 1 : 0.94) : 0.1 + rand(seed + i * 2.3) * 0.34;
    const wave = (rand(seed + i * 5) - 0.5) * 9;
    g.beginPath();
    g.moveTo(from, y);
    g.bezierCurveTo(300, y + wave, 600, y - wave, to, y + wave * 0.4);
    g.stroke();
  }
  return c;
}

export function PaintCurtain({ phase, title, kicker, sub, icon, colors }: {
  phase: AtlasPhase;
  title: string;
  kicker: string;
  sub: string;
  icon: React.ReactNode;
  colors: string[];
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const palette = useRef(colors);
  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return undefined;
    const box = cv.getBoundingClientRect();
    // 붓 자국은 부드러워도 되므로 최대 1100px로 그려 큰 전광판에서도 가볍게 돈다
    const k = Math.min(1, 1100 / Math.max(1, box.width));
    const w = (cv.width = Math.max(2, Math.round(box.width * k)));
    const h = (cv.height = Math.max(2, Math.round(box.height * k)));
    const look = LOOK[phase] ?? LOOK.CHARGE;
    const span = Math.hypot(w, h) * 1.16;
    const rows = look.rows;
    const rowH = (Math.abs(Math.sin(look.tilt)) * w + Math.cos(look.tilt) * h) / rows;
    const team = palette.current.slice(0, 5).map((c, i) => strokeSprite(c, '#ffffff', i * 40 + 3, false));
    const main = [strokeSprite(look.paint, look.deep, 5, true), strokeSprite(look.paint, look.light, 77, true)];
    const wipe = [strokeSprite('#000', '#000', 13, true), strokeSprite('#000', '#000', 91, true)];

    const lay = (sprite: HTMLCanvasElement, row: number, p: number, fat: number) => {
      if (p <= 0) return;
      const y = (row + 0.5 - rows / 2) * rowH;
      const ltr = row % 2 === 0;
      const e = easeOut(clamp01(p));
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(look.tilt);
      if (!ltr) g.scale(-1, 1);
      // 자르지 않고 늘여서, 갈라진 붓끝이 늘 앞에서 달린다
      g.drawImage(sprite, -span * 0.56, y - (rowH * fat) / 2, span * 1.14 * e, rowH * fat);
      g.restore();
    };

    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = now - t0;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < rows && team.length; i++) lay(team[i % team.length], i, (t - i * 34) / 300, 1.75);
      for (let i = 0; i < rows; i++) lay(main[i % 2], i, (t - 150 - i * 40) / 330, 1.62);
      if (t > 1650) {
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < rows; i++) lay(wipe[i % 2], i, (t - 1690 - i * 62) / 430, 2.1);
      }
      if (t < CURTAIN_MS) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  return (
    <div className={`atlas-curtain is-${phase.toLowerCase()}`} aria-hidden>
      <canvas ref={ref} />
      <div className="atlas-curtain-title">
        <span>{kicker}</span>
        <b>{icon}{title}</b>
        <em>{sub}</em>
      </div>
    </div>
  );
}
