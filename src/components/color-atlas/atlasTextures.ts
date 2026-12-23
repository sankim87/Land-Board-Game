// ============================================================================
// 떠 있는 섬 3D 보드의 질감 (2026-12-09, San 요청 "3D 월드 객체가 밋밋하다").
// - 이미지를 새로 만들지 않고 캔버스로 그린다. 결과는 좌표 난수라 매번 같다.
// - 모든 질감은 색 지도(map)와 요철 지도(bumpMap)를 함께 돌려준다. 빛을 받으면 결이 보인다.
// - 육각 기둥(CylinderGeometry)의 UV 기준:
//   1) 옆면: u = 둘레(0~1), v = 아래(0) → 위(1)
//   2) 윗면: 캔버스 전체가 원에 맞춰 들어간다 (육각은 원 안에 내접)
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

// ---------------------------------------------------------------------------
// 섬 몸체
// ---------------------------------------------------------------------------

/** 풀밭: 얼룩진 초록 + 풀잎 결. */
export function grassTexture(size = 256): SurfaceTex {
  const base = hexToRgb('#7CC65A');
  const dark = hexToRgb('#4E9A3A');
  const light = hexToRgb('#A6DE73');
  const { color, bump } = paintPixels(size, size, (x, y) => {
    const n = fbm(x, y, 3, 64);
    const blade = valueNoise(x * 3, y * 0.6, 6, 9);
    let c = n < 0.45 ? mix(dark, base, n / 0.45) : mix(base, light, (n - 0.45) / 0.55);
    c = shade(c, 0.9 + blade * 0.18);
    return [...c, clamp255(90 + n * 90 + blade * 70)];
  });
  // 작은 꽃·풀포기
  for (let i = 0; i < 46; i++) {
    const x = hash01(i, 1, 4) * size;
    const y = hash01(i, 2, 4) * size;
    color.g.fillStyle = i % 5 === 0 ? 'rgba(255,248,220,.9)' : i % 7 === 0 ? 'rgba(255,214,102,.9)' : 'rgba(60,120,40,.55)';
    color.g.beginPath();
    color.g.arc(x, y, i % 5 === 0 || i % 7 === 0 ? 2.2 : 3.2, 0, Math.PI * 2);
    color.g.fill();
    bump.g.fillStyle = 'rgba(255,255,255,.8)';
    bump.g.beginPath();
    bump.g.arc(x, y, 3, 0, Math.PI * 2);
    bump.g.fill();
  }
  return finish(color.c, bump.c);
}

/** 흙 단면: 가로 지층 + 자갈. 옆면에 둘러 감기므로 가로로 반복한다. */
export function soilTexture(dark = false): SurfaceTex {
  const w = 256;
  const h = 128;
  const a = hexToRgb(dark ? '#6E4A2B' : '#A0703F');
  const b = hexToRgb(dark ? '#55381F' : '#8A5C33');
  const { color, bump } = paintPixels(w, h, (x, y) => {
    const band = Math.sin((y + valueNoise(x, y, 24, 5) * 14) * 0.22) * 0.5 + 0.5;
    const n = fbm(x, y, 7, 32);
    const c = shade(mix(a, b, band * 0.7), 0.86 + n * 0.28);
    return [...c, clamp255(70 + band * 60 + n * 100)];
  });
  for (let i = 0; i < 60; i++) {
    const x = hash01(i, 3, 6) * w;
    const y = hash01(i, 4, 6) * h;
    const r = 1.5 + hash01(i, 5, 6) * 3.5;
    color.g.fillStyle = i % 3 ? 'rgba(210,180,140,.55)' : 'rgba(60,40,25,.45)';
    color.g.beginPath();
    color.g.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2);
    color.g.fill();
    bump.g.fillStyle = 'rgba(255,255,255,.9)';
    bump.g.beginPath();
    bump.g.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2);
    bump.g.fill();
  }
  return finish(color.c, bump.c, 3);
}

/** 바위: 회색 얼룩 + 금 간 결. */
export function rockTexture(dark = false): SurfaceTex {
  const w = 256;
  const h = 256;
  const a = hexToRgb(dark ? '#6B7480' : '#9AA1A9');
  const b = hexToRgb(dark ? '#4B535D' : '#7A828C');
  const { color, bump } = paintPixels(w, h, (x, y) => {
    const n = fbm(x, y, 11, 40);
    const vein = Math.abs(valueNoise(x, y * 0.5, 18, 13) - 0.5) < 0.03 ? 0.55 : 1;
    const c = shade(mix(a, b, n), vein * (0.9 + valueNoise(x, y, 6, 14) * 0.2));
    return [...c, clamp255(n * 200 * vein + 30)];
  });
  return finish(color.c, bump.c, 2);
}

/** 석호 바닥 모래. */
export function sandTexture(): SurfaceTex {
  const a = hexToRgb('#E9D6A6');
  const b = hexToRgb('#D8BF86');
  const { color, bump } = paintPixels(128, 128, (x, y) => {
    const n = fbm(x, y, 17, 24);
    const grain = hash01(x, y, 18);
    const c = shade(mix(a, b, n), 0.94 + grain * 0.1);
    return [...c, clamp255(100 + n * 80 + grain * 60)];
  });
  return finish(color.c, bump.c);
}

// ---------------------------------------------------------------------------
// 게임 타일
// ---------------------------------------------------------------------------

/** 중립 지형 윗면. 지형마다 결을 다르게 그린다. */
export function terrainTopTexture(terrain: string, baseHex: string): SurfaceTex {
  const size = 256;
  const base = hexToRgb(baseHex);
  const cx = size / 2;
  const edge = (x: number, y: number) => Math.min(1, Math.hypot(x - cx, y - cx) / cx);
  if (terrain === 'MEADOW') {
    const g = grassTexture(size);
    return g;
  }
  if (terrain === 'CRYSTAL') {
    // 얼음 결정: 각진 면 + 밝은 줄
    const { color, bump } = paintPixels(size, size, (x, y) => {
      const facet = Math.floor(valueNoise(x, y, 40, 21) * 5) / 5;
      const n = fbm(x, y, 22, 32);
      const c = shade(mix(base, [255, 255, 255], facet * 0.45), 0.88 + n * 0.2);
      return [...c, clamp255(facet * 230 + 20)];
    });
    color.g.strokeStyle = 'rgba(255,255,255,.75)';
    color.g.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      color.g.beginPath();
      color.g.moveTo(hash01(i, 1, 23) * size, hash01(i, 2, 23) * size);
      color.g.lineTo(hash01(i, 3, 23) * size, hash01(i, 4, 23) * size);
      color.g.stroke();
    }
    return finish(color.c, bump.c);
  }
  if (terrain === 'CAPITAL' || terrain === 'LANDMARK') {
    // 돌 포장길: 엇갈린 벽돌
    const brickW = terrain === 'CAPITAL' ? 40 : 34;
    const brickH = brickW * 0.55;
    const { color, bump } = paintPixels(size, size, (x, y) => {
      const row = Math.floor(y / brickH);
      const off = row % 2 ? brickW / 2 : 0;
      const bx = (x + off) % brickW;
      const by = y % brickH;
      const mortar = bx < 2.5 || by < 2.5;
      const id = Math.floor((x + off) / brickW) * 31 + row;
      const tint = 0.86 + hash01(id, row, 25) * 0.2;
      const n = fbm(x, y, 26, 16);
      const c = mortar ? shade(base, 0.68) : shade(base, tint * (0.95 + n * 0.1));
      return [...c, mortar ? 30 : clamp255(170 + n * 60)];
    });
    if (terrain === 'CAPITAL') {
      // 금빛 테두리 고리
      color.g.strokeStyle = 'rgba(234,179,8,.85)';
      color.g.lineWidth = 7;
      color.g.beginPath();
      color.g.arc(cx, cx, cx * 0.86, 0, Math.PI * 2);
      color.g.stroke();
    }
    return finish(color.c, bump.c);
  }
  if (terrain === 'HARBOR') {
    // 나무 갑판
    const { color, bump } = paintPixels(size, size, (x, y) => {
      const plank = Math.floor(y / 22);
      const seam = y % 22 < 2;
      const grain = Math.sin(x * 0.09 + valueNoise(x, y, 20, 30 + plank) * 6) * 0.5 + 0.5;
      const c = seam ? shade(base, 0.6) : shade(base, 0.86 + grain * 0.16 + hash01(plank, 0, 31) * 0.08);
      return [...c, seam ? 20 : clamp255(140 + grain * 80)];
    });
    return finish(color.c, bump.c);
  }
  // 그 밖(안개 유적 등): 이끼 낀 돌
  const moss = hexToRgb('#9CC48A');
  const { color, bump } = paintPixels(size, size, (x, y) => {
    const n = fbm(x, y, 40, 36);
    const e = edge(x, y);
    const c = shade(mix(base, moss, Math.max(0, n - 0.55) * 1.6 * e), 0.9 + n * 0.16);
    return [...c, clamp255(80 + n * 150)];
  });
  return finish(color.c, bump.c);
}

/** 색각 보조 무늬: 색을 구별하기 어려워도 팀을 알아볼 수 있게 한다. */
function drawTeamPattern(g: CanvasRenderingContext2D, size: number, pattern: string | undefined, ink?: string) {
  g.fillStyle = ink ? `rgba(${hexToRgb(ink).join(',')},0.3)` : 'rgba(255,255,255,0.34)';
  g.strokeStyle = ink ? `rgba(${hexToRgb(ink).join(',')},0.34)` : 'rgba(255,255,255,0.38)';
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
  drawTeamPattern(g, size, pattern);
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

/**
 * 타일 옆면: 위쪽 띠는 풀(중립) 또는 팀 물감이 흘러내린 모양, 아래는 흙 지층.
 * 옆면 v는 아래(0)→위(1)이므로 캔버스 위쪽이 기둥 윗부분이다.
 */
export function tileSideTexture(topHex: string, paint: boolean): SurfaceTex {
  const w = 256;
  const h = 128;
  const top = hexToRgb(topHex);
  const soilA = hexToRgb('#A0703F');
  const soilB = hexToRgb('#8A5C33');
  const lipH = paint ? 30 : 22;
  const drip = (x: number) => (paint ? lipH + Math.max(0, Math.sin(x * 0.11) * 18 + Math.sin(x * 0.037 + 1) * 14 - 6) : lipH + valueNoise(x, 0, 12, 60) * 6);
  const { color, bump } = paintPixels(w, h, (x, y) => {
    const n = fbm(x, y, 61, 24);
    if (y < drip(x)) {
      const c = shade(top, (paint ? 0.86 : 0.78) + n * 0.18 - (y / h) * 0.15);
      return [...c, clamp255(paint ? 210 : 150 + n * 80)];
    }
    const band = Math.sin((y + valueNoise(x, y, 24, 62) * 12) * 0.26) * 0.5 + 0.5;
    const c = shade(mix(soilA, soilB, band * 0.7), 0.82 + n * 0.26);
    return [...c, clamp255(60 + band * 50 + n * 100)];
  });
  return finish(color.c, bump.c, 3);
}

/**
 * 초원 칸 풍경별 윗면 (2026-12-10, San 요청 "평지·산지·강 등 자연스러운 구역").
 * 1. PLAINS   밝은 연두 풀밭, 잔잔한 풀결
 * 2. FOREST   짙은 이끼색 숲 바닥, 낙엽 얼룩
 * 3. HIGHLAND 마른 풀 + 바위가 드러난 등고선 무늬
 */
export function biomeTopTexture(biome: 'PLAINS' | 'FOREST' | 'HIGHLAND'): SurfaceTex {
  const size = 256;
  const pal =
    biome === 'FOREST'
      ? { dark: hexToRgb('#3F7F3A'), base: hexToRgb('#5E9A45'), light: hexToRgb('#7DB357') }
      : biome === 'HIGHLAND'
        ? { dark: hexToRgb('#8C9A5A'), base: hexToRgb('#AEB774'), light: hexToRgb('#D6C79B') }
        : { dark: hexToRgb('#78BC55'), base: hexToRgb('#98D26A'), light: hexToRgb('#BDE48C') };
  const salt = biome === 'FOREST' ? 61 : biome === 'HIGHLAND' ? 71 : 81;
  const { color, bump } = paintPixels(size, size, (x, y) => {
    const n = fbm(x, y, salt, 64);
    const blade = valueNoise(x * 3, y * 0.6, 6, salt + 5);
    let c = n < 0.45 ? mix(pal.dark, pal.base, n / 0.45) : mix(pal.base, pal.light, (n - 0.45) / 0.55);
    let ht = 90 + n * 90 + blade * 60;
    if (biome === 'HIGHLAND') {
      // 등고선: 잡음 높이를 띠로 끊어 계단 느낌을 낸다
      const band = (n * 7) % 1;
      if (band < 0.08) c = shade(c, 0.86);
      ht = Math.floor(n * 7) * 30 + 40;
    }
    c = shade(c, 0.92 + blade * 0.14);
    return [...c, clamp255(ht)];
  });
  const dots = biome === 'PLAINS' ? 18 : biome === 'FOREST' ? 30 : 14;
  for (let i = 0; i < dots; i++) {
    const x = hash01(i, 1, salt + 7) * size;
    const y = hash01(i, 2, salt + 7) * size;
    color.g.fillStyle =
      biome === 'PLAINS'
        ? i % 3 === 0 ? 'rgba(255,250,230,.85)' : 'rgba(255,214,102,.8)'
        : biome === 'FOREST'
          ? i % 2 ? 'rgba(40,90,40,.45)' : 'rgba(160,110,50,.35)'
          : 'rgba(150,140,120,.65)';
    color.g.beginPath();
    color.g.arc(x, y, biome === 'HIGHLAND' ? 4 : 2.4, 0, Math.PI * 2);
    color.g.fill();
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

/** 붓으로 칠한 풍경 칸 윗면. */
export function paintedBiomeTexture(biome: 'PLAINS' | 'FOREST' | 'HIGHLAND'): SurfaceTex {
  const base = biomeTopTexture(biome);
  if (biome === 'FOREST') return dabStrokes(base, ['#3E8E4A', '#5DB058', '#2F7A4C', '#86C85A', '#4FA06B'], { count: 95, length: 40, width: 17, seed: 301 });
  if (biome === 'HIGHLAND') return dabStrokes(base, ['#D9C07A', '#C8A56A', '#E8D79B', '#A8B565', '#C9907A'], { count: 85, length: 44, width: 18, seed: 302 });
  return dabStrokes(base, ['#A8DD5E', '#8FD062', '#C9EC79', '#74C46A', '#E9EE86'], { count: 95, length: 40, width: 17, seed: 303 });
}

/** 섬 둘레 풀밭: 붓 자국 + 들꽃 점. */
export function paintedGrassTexture(size = 256): SurfaceTex {
  return dabStrokes(grassTexture(size), ['#8BD05A', '#6DBD52', '#B5E46C', '#4FA654', '#D3EC7A'], { count: 90, length: 40, width: 17, seed: 304 });
}

export function paintedTerrainTexture(terrain: string, baseHex: string): SurfaceTex {
  const base = terrainTopTexture(terrain, baseHex);
  const pal: Record<string, string[]> = {
    CRYSTAL: ['#B9DBFF', '#8FC2FF', '#E6F3FF', '#C5B8FF', '#7FD6F0'],
    CAPITAL: ['#FFE08A', '#F6C453', '#FFF0B8', '#E9A93C'],
    LANDMARK: ['#F7DDA0', '#EBC27C', '#FFEFC4', '#E3A977'],
    HARBOR: ['#BDEBF0', '#8FD8E6', '#E2F8F7', '#F2D9A8'],
    FOG_RUINS: ['#D6CBF2', '#B9A9E3', '#EFE6FF', '#A9CBB0'],
  };
  return dabStrokes(base, pal[terrain] ?? [baseHex], { count: 48, length: 36, width: 14, seed: 305, alpha: 0.45 });
}

/** 팀 물감 윗면: 두껍게 바른 붓 자국 위에 색각 보조 무늬를 올린다. */
export function thickPaintTexture(main: string, border: string, pattern: string | undefined, ink?: string): SurfaceTex {
  const rgb = hexToRgb(main);
  const tone = (k: number) => '#' + shade(rgb, k).map((v) => v.toString(16).padStart(2, '0')).join('');
  const s = teamTopTexture(main, border, undefined);
  const cv = s.map.image as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  dabStrokes(s, [main, tone(1.16), tone(0.86), tone(1.06)], { count: 70, length: 58, width: 24, seed: 306, alpha: 0.42 });
  drawTeamPattern(g, cv.width, pattern, ink);
  const cx = cv.width / 2;
  const grd = g.createRadialGradient(cx, cx, cx * 0.7, cx, cx, cx);
  grd.addColorStop(0, `rgba(${hexToRgb(border).join(',')},0)`);
  grd.addColorStop(1, `rgba(${hexToRgb(border).join(',')},.22)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, cv.width, cv.height);
  return s;
}
