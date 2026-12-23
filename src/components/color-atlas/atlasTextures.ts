// ============================================================================
// 떠 있는 섬 3D 보드의 팀 물감 질감. 섬과 빈 땅은 그림 없이 꼭짓점 색만 쓴다 (2026-12-23).
// - 이미지를 새로 만들지 않고 캔버스로 그린다. 결과는 좌표 난수라 매번 같다.
// - 모든 질감은 색 지도(map)와 요철 지도(bumpMap)를 함께 돌려준다. 빛을 받으면 결이 보인다.
// ============================================================================
import * as THREE from 'three';

export interface SurfaceTex {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

/** 같은 입력이면 같은 값 (0~1). */
export function hash01(a: number, b: number, salt = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** 부드러운 값 노이즈 (0~1). 칸 크기 cell 픽셀. */
function valueNoise(x: number, y: number, cell: number, salt: number) {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  const fx = x / cell - gx;
  const fy = y / cell - gy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash01(gx, gy, salt);
  const b = hash01(gx + 1, gy, salt);
  const c = hash01(gx, gy + 1, salt);
  const d = hash01(gx + 1, gy + 1, salt);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x: number, y: number, salt: number, base = 48) {
  return valueNoise(x, y, base, salt) * 0.55 + valueNoise(x, y, base / 2, salt + 1) * 0.28 + valueNoise(x, y, base / 4, salt + 2) * 0.17;
}

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function finish(color: HTMLCanvasElement, bump: HTMLCanvasElement, repeatS = 1): SurfaceTex {
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const b = new THREE.CanvasTexture(bump);
  b.anisotropy = 4;
  if (repeatS !== 1) {
    map.wrapS = b.wrapS = THREE.RepeatWrapping;
    map.repeat.set(repeatS, 1);
    b.repeat.set(repeatS, 1);
  }
  return { map, bump: b };
}

/** 픽셀 단위로 색·높이를 칠한다. fn은 [r,g,b,height(0~255)]를 돌려준다. */
function paintPixels(w: number, h: number, fn: (x: number, y: number) => [number, number, number, number]) {
  const color = makeCanvas(w, h);
  const bump = makeCanvas(w, h);
  const ci = color.g.createImageData(w, h);
  const bi = bump.g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, ht] = fn(x, y);
      const i = (y * w + x) * 4;
      ci.data[i] = r;
      ci.data[i + 1] = g;
      ci.data[i + 2] = b;
      ci.data[i + 3] = 255;
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = ht;
      bi.data[i + 3] = 255;
    }
  }
  color.g.putImageData(ci, 0, 0);
  bump.g.putImageData(bi, 0, 0);
  return { color, bump };
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const shade = (rgb: readonly [number, number, number], k: number): [number, number, number] => [clamp255(rgb[0] * k), clamp255(rgb[1] * k), clamp255(rgb[2] * k)];
const mix = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
  clamp255(a[0] + (b[0] - a[0]) * t),
  clamp255(a[1] + (b[1] - a[1]) * t),
  clamp255(a[2] + (b[2] - a[2]) * t),
];

/** 색각 보조 무늬: 색을 구별하기 어려워도 팀을 알아볼 수 있게 한다. 흰색은 팀 색을 옅게 해서, 같은 팀의 진한 색(ink)으로 그린다. */
function drawTeamPattern(g: CanvasRenderingContext2D, size: number, pattern: string | undefined, ink: string) {
  const rgb = hexToRgb(ink).join(',');
  g.fillStyle = `rgba(${rgb},0.3)`;
  g.strokeStyle = `rgba(${rgb},0.34)`;
  if (pattern === 'diag') {
    g.lineWidth = 12;
    for (let i = -size; i < size * 2; i += 34) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + size, size);
      g.stroke();
    }
  } else if (pattern === 'wave') {
    g.lineWidth = 7;
    for (let y = 14; y < size; y += 30) {
      g.beginPath();
      for (let x = 0; x <= size; x += 4) g.lineTo(x, y + Math.sin((x / size) * Math.PI * 6) * 6);
      g.stroke();
    }
  } else if (pattern === 'dots') {
    for (let y = 16; y < size; y += 32)
      for (let x = 16; x < size; x += 32) {
        g.beginPath();
        g.arc(x + ((y / 32) % 2 ? 16 : 0), y, 6, 0, Math.PI * 2);
        g.fill();
      }
  } else if (pattern === 'check') {
    for (let y = 0; y < size; y += 32) for (let x = 0; x < size; x += 32) if (((x + y) / 32) % 2 === 0) g.fillRect(x, y, 32, 32);
  } else if (pattern === 'diamond') {
    for (let y = 0; y < size; y += 40)
      for (let x = 0; x < size; x += 40) {
        g.beginPath();
        g.moveTo(x + 20, y + 6);
        g.lineTo(x + 34, y + 20);
        g.lineTo(x + 20, y + 34);
        g.lineTo(x + 6, y + 20);
        g.closePath();
        g.fill();
      }
  }
}

/** 팀이 칠한 윗면: 물감 붓결 + 색각 보조 무늬 + 가장자리 진한 테. */
export function teamTopTexture(main: string, border: string, pattern: string | undefined): SurfaceTex {
  const size = 256;
  const base = hexToRgb(main);
  const rim = hexToRgb(border);
  const cx = size / 2;
  const { color, bump } = paintPixels(size, size, (x, y) => {
    // 붓결: 한 방향으로 길게 늘어진 노이즈
    const stroke = valueNoise(x * 0.35, y * 2.2, 10, 50);
    const n = fbm(x, y, 51, 40);
    const d = Math.hypot(x - cx, y - cx) / cx;
    const rimK = d > 0.8 ? Math.min(1, (d - 0.8) / 0.12) : 0;
    let c = shade(base, 0.92 + stroke * 0.12 + (n - 0.5) * 0.08);
    c = mix(c, rim, rimK * 0.55);
    return [...c, clamp255(120 + stroke * 90 - rimK * 60)];
  });
  const g = color.g;
  drawTeamPattern(g, size, pattern, border);
  // 물감 튄 자국 몇 개
  for (let i = 0; i < 7; i++) {
    const x = cx + (hash01(i, 1, base[0]) - 0.5) * size * 0.9;
    const y = cx + (hash01(i, 2, base[1]) - 0.5) * size * 0.9;
    g.fillStyle = `rgba(${shade(base, 1.18).join(',')},0.8)`;
    g.beginPath();
    g.arc(x, y, 4 + hash01(i, 3) * 7, 0, Math.PI * 2);
    g.fill();
  }
  return finish(color.c, bump.c);
}

// ---------------------------------------------------------------------------
// 붓 자국 (2026-12-22, San: "물감이 칠한 듯한 화면")
// ---------------------------------------------------------------------------

/**
 * 색 지도와 요철 지도에 같은 붓질을 겹쳐 그린다.
 * 붓질 하나는 가는 털 여러 가닥이다. 가닥마다 밝기가 달라 물감 결이 보이고, 요철이 있어 빛을 받으면 두께가 보인다.
 */
function dabStrokes(
  s: SurfaceTex,
  palette: string[],
  opts: { count: number; length: number; width: number; seed: number; alpha?: number; angle?: number },
): SurfaceTex {
  const cv = s.map.image as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  const b = (s.bump.image as HTMLCanvasElement).getContext('2d')!;
  const size = cv.width;
  g.lineCap = b.lineCap = 'round';
  for (let i = 0; i < opts.count; i++) {
    const x = hash01(i, 1, opts.seed) * size;
    const y = hash01(i, 2, opts.seed) * cv.height;
    const swirl = (hash01(i, 3, opts.seed) - 0.5) * 1.5 + Math.sin(x * 0.018) + Math.cos(y * 0.021);
    const a = (opts.angle ?? 0) + swirl;
    const len = opts.length * (0.6 + hash01(i, 4, opts.seed) * 0.8);
    const rgb = hexToRgb(palette[Math.floor(hash01(i, 5, opts.seed) * palette.length)]);
    const hairs = 7;
    for (let h = 0; h < hairs; h++) {
      const off = (h / (hairs - 1) - 0.5) * opts.width;
      const k = 0.86 + hash01(i, h, opts.seed + 9) * 0.3;
      const ox = x - Math.sin(a) * off;
      const oy = y + Math.cos(a) * off;
      const bend = a + 0.5;
      const path = (c: CanvasRenderingContext2D) => {
        c.lineWidth = (opts.width / hairs) * 1.25;
        c.beginPath();
        c.moveTo(ox, oy);
        c.quadraticCurveTo(ox + Math.cos(a) * len * 0.5, oy + Math.sin(a) * len * 0.5, ox + Math.cos(bend) * len, oy + Math.sin(bend) * len);
        c.stroke();
      };
      g.strokeStyle = `rgba(${shade(rgb, k).join(',')},${opts.alpha ?? 0.7})`;
      path(g);
      const ht = clamp255(95 + hash01(h, i, opts.seed + 3) * 150);
      b.strokeStyle = `rgba(${ht},${ht},${ht},.75)`;
      path(b);
    }
  }
  s.map.needsUpdate = true;
  s.bump.needsUpdate = true;
  return s;
}

/** 팀 물감 윗면: 두껍게 바른 붓 자국 위에 색각 보조 무늬를 올린다. */
export function thickPaintTexture(main: string, border: string, pattern: string | undefined): SurfaceTex {
  const rgb = hexToRgb(main);
  const tone = (k: number) => '#' + shade(rgb, k).map((v) => v.toString(16).padStart(2, '0')).join('');
  const s = teamTopTexture(main, border, undefined);
  const cv = s.map.image as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  dabStrokes(s, [main, tone(1.16), tone(0.86), tone(1.06)], { count: 70, length: 58, width: 24, seed: 306, alpha: 0.42 });
  drawTeamPattern(g, cv.width, pattern, border);
  const cx = cv.width / 2;
  const grd = g.createRadialGradient(cx, cx, cx * 0.7, cx, cx, cx);
  grd.addColorStop(0, `rgba(${hexToRgb(border).join(',')},0)`);
  grd.addColorStop(1, `rgba(${hexToRgb(border).join(',')},.22)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, cv.width, cv.height);
  return s;
}
