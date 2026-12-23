// ============================================================================
// 3D 섬에서 팀 영토를 또렷하게 보이는 도구 (2026-12-23, San: "팀 색이 약해서 타일과 구분이 모호하다").
// 원인: 아직 아무도 칠하지 않은 땅이 팀 물감만큼 진했다. 흰 무늬와 하늘 반사는 팀 색을 더 옅게 했다.
// 1. quiet*          칠하지 않은 땅을 밑그림처럼 연하게 가라앉힌다. 팀이 칠한 곳만 진한 색이 된다
// 2. borderGeometry  다른 팀·빈 땅과 맞닿은 변에 세우는 국경 띠
// ============================================================================
import * as THREE from 'three';
import type { SurfaceTex } from './atlasTextures.js';

/** keep: 남길 채도(0~1), wash: 종이 색을 섞는 정도(0~1) */
export interface Quiet {
  keep: number;
  wash: number;
}
/** 게임 칸 */
export const QUIET_LAND: Quiet = { keep: 0.4, wash: 0.6 };
/** 섬 둘레 풀밭. 게임 칸이 아니라서 풀빛을 더 남긴다 */
export const QUIET_RIM: Quiet = { keep: 0.82, wash: 0.16 };

/** 밑그림 종이 색 #F4F5EE (0~1) */
const PAPER = [244 / 255, 245 / 255, 238 / 255] as const;

/** 화면 색(sRGB, 0~1) 하나를 종이 쪽으로 가라앉힌다. */
export function quietRgb(r: number, g: number, b: number, { keep, wash }: Quiet): [number, number, number] {
  const l = r * 0.299 + g * 0.587 + b * 0.114;
  const one = (v: number, paper: number) => (l + (v - l) * keep) * (1 - wash) + paper * wash;
  return [one(r, PAPER[0]), one(g, PAPER[1]), one(b, PAPER[2])];
}

export function quietHex(hex: string, q: Quiet): string {
  const n = parseInt(hex.slice(1), 16);
  const c = quietRgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, q);
  return '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

export function quietSurface(s: SurfaceTex, q: Quiet): SurfaceTex {
  const cv = s.map.image as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  const im = g.getImageData(0, 0, cv.width, cv.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const c = quietRgb(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, q);
    d[i] = c[0] * 255;
    d[i + 1] = c[1] * 255;
    d[i + 2] = c[2] * 255;
  }
  g.putImageData(im, 0, 0);
  s.map.needsUpdate = true;
  return s;
}

/** 꼭짓점 색으로 칠한 소품(나무·꽃·봉우리)도 땅과 같은 비율로 가라앉힌다. */
export function quietGeometry(geo: THREE.BufferGeometry, q: Quiet): THREE.BufferGeometry {
  const col = geo.getAttribute('color');
  const c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).convertLinearToSRGB();
    const [r, g, b] = quietRgb(c.r, c.g, c.b, q);
    c.setRGB(r, g, b, THREE.SRGBColorSpace);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return geo;
}

/**
 * 육각 칸의 변을 따라 세우는 띠. 원점은 칸 윗면 가운데다.
 * sides는 띠를 세울 변 번호(HEX_DIRS), from~to는 변에서 안쪽으로 잰 폭, low~high는 높이다.
 * 옆 변에도 띠가 있으면 모서리를 비스듬히 맞추고, 없으면 그 변을 따라 끝내 이웃한 같은 팀 칸의 띠와 이어지게 한다.
 */
export function borderGeometry(sides: number[], r: number, from: number, to: number, low: number, high: number): THREE.BufferGeometry {
  const has = new Set(sides);
  const slant = Math.cos(Math.PI / 6) * r;
  const corner = (i: number) => new THREE.Vector2(Math.sin((i * Math.PI) / 3) * r, Math.cos((i * Math.PI) / 3) * r);
  const pos: number[] = [];
  const at = (p: THREE.Vector2, y: number) => [p.x, y, p.y];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const s of sides) {
    /** 변 s의 꼭짓점 i에서 폭 w만큼 들어온 점. next는 그 꼭짓점을 나누는 옆 변 쪽(-1 또는 1)이다. */
    const point = (i: number, next: 1 | -1, w: number) =>
      has.has((s + next + 6) % 6) ? corner(i).multiplyScalar(1 - w / slant) : corner(i).lerp(corner(i + next), w / slant);
    const oa = point(s + 1, -1, from);
    const ob = point(s + 2, 1, from);
    const ia = point(s + 1, -1, to);
    const ib = point(s + 2, 1, to);
    quad(at(oa, high), at(ob, high), at(ib, high), at(ia, high)); // 윗면
    quad(at(oa, low), at(ob, low), at(ob, high), at(oa, high)); // 바깥면
    quad(at(ib, low), at(ia, low), at(ia, high), at(ib, high)); // 안쪽 면
    quad(at(ia, low), at(oa, low), at(oa, high), at(ia, high)); // 양 끝
    quad(at(ob, low), at(ib, low), at(ib, high), at(ob, high));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
