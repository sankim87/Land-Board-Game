// ============================================================================
// 3D 전광판 팀 색 또렷하게 하기 시안 (2026-12-23, San: "팀 색이 약해서 타일과 구분이 모호하다").
// 원인: 아직 아무도 칠하지 않은 땅이 팀 물감만큼 진하고 밝다. 그 위에 흰 무늬와 윤기가 팀 색을 옅게 만든다.
// 주소에 ?atlasLook=paper|border|crest|mix 를 붙이면 시안이 켜진다. 없으면 지금 화면 그대로다.
//   paper   칠하지 않은 땅을 밑그림 종이처럼 옅게 둔다. 팀이 칠한 곳만 진한 색이 된다
//   border  다른 팀·빈 땅과 맞닿은 변에만 국경 띠를 세운다
//   crest   팀 칸을 옆면까지 칠하고 윗면에 팀 문양을 크게 찍는다
//   mix     paper + border
// ============================================================================
import * as THREE from 'three';
import type { SurfaceTex } from './atlasTextures.js';

export interface TeamLook {
  paper: boolean;
  border: boolean;
  crest: boolean;
}

export function readTeamLook(search = typeof window === 'undefined' ? '' : window.location.search): TeamLook {
  const v = new URLSearchParams(search).get('atlasLook');
  return { paper: v === 'paper' || v === 'mix', border: v === 'border' || v === 'mix', crest: v === 'crest' };
}

/** 시안에서 쓰는 팀 물감 색. 코발트는 어둡게, 바이올렛은 밝은 자주 쪽으로 벌려 색각이 달라도 밝기로 나뉜다. */
export const LOOK_COLOR: Record<string, { top: string; rim: string }> = {
  coral: { top: '#FF2F56', rim: '#7A0B2B' },
  cobalt: { top: '#1650EA', rim: '#0B1F66' },
  gold: { top: '#FFC20A', rim: '#8A4300' },
  emerald: { top: '#00A67E', rim: '#00453C' },
  violet: { top: '#B26BFF', rim: '#43127F' },
};

const PAPER = new THREE.Color('#F4F5EE');

/** 색을 종이 쪽으로 가라앉힌다. keep은 남길 채도(0~1), wash는 종이 색을 섞는 정도(0~1). sRGB 값으로 계산한다. */
function quiet(r: number, g: number, b: number, keep: number, wash: number, paper: readonly [number, number, number]): [number, number, number] {
  const l = r * 0.299 + g * 0.587 + b * 0.114;
  const one = (v: number, p: number) => (l + (v - l) * keep) * (1 - wash) + p * wash;
  return [one(r, paper[0]), one(g, paper[1]), one(b, paper[2])];
}
const PAPER_RGB = (() => {
  const c = PAPER.clone().convertLinearToSRGB();
  return [c.r, c.g, c.b] as const;
})();

export function quietSurface(s: SurfaceTex, keep: number, wash: number): SurfaceTex {
  const cv = s.map.image as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  const im = g.getImageData(0, 0, cv.width, cv.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const c = quiet(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, keep, wash, PAPER_RGB);
    d[i] = c[0] * 255;
    d[i + 1] = c[1] * 255;
    d[i + 2] = c[2] * 255;
  }
  g.putImageData(im, 0, 0);
  s.map.needsUpdate = true;
  return s;
}

export function quietHex(hex: string, keep: number, wash: number): string {
  const c = new THREE.Color(hex).convertLinearToSRGB();
  const q = quiet(c.r, c.g, c.b, keep, wash, PAPER_RGB);
  return '#' + new THREE.Color().setRGB(q[0], q[1], q[2], THREE.SRGBColorSpace).getHexString();
}

/** 꼭짓점 색으로 칠한 소품(나무·꽃·봉우리)도 땅과 같은 비율로 가라앉힌다. */
export function quietGeometry(geo: THREE.BufferGeometry, keep: number, wash: number): THREE.BufferGeometry {
  const col = geo.attributes.color as THREE.BufferAttribute | undefined;
  if (!col) return geo;
  const c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).convertLinearToSRGB();
    const q = quiet(c.r, c.g, c.b, keep, wash, PAPER_RGB);
    c.setRGB(q[0], q[1], q[2], THREE.SRGBColorSpace);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return geo;
}

/**
 * 국경 띠. sides는 다른 주인과 맞닿은 변 번호(HEX_DIRS)다.
 * 폭 from~to 만큼 칸 안쪽에 세우고, 이웃한 같은 팀 칸의 띠와 모서리에서 이어지게 끝을 맞춘다.
 */
export function borderGeometry(sides: number[], r: number, from: number, to: number, base: number, high: number): THREE.BufferGeometry {
  const has = new Set(sides);
  const corner = (i: number) => {
    const a = (i * Math.PI) / 3;
    return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r);
  };
  const cos30 = Math.cos(Math.PI / 6);
  const pos: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const at = (p: THREE.Vector2, y: number) => new THREE.Vector3(p.x, y, p.y);
  for (const s of sides) {
    // 변 s의 두 꼭짓점: 번호가 하나 늘면 60도 돈다
    const i0 = s + 1;
    const point = (i: number, away: number, w: number) => {
      const c = corner(i);
      // 옆 변에도 띠가 있으면 모서리를 비스듬히 잇고, 없으면 옆 변을 따라 끝낸다
      return has.has((((s + away) % 6) + 6) % 6) ? c.clone().multiplyScalar(1 - w / cos30 / r) : c.clone().lerp(corner(i + away), w / cos30 / r);
    };
    const oa = point(i0, -1, from);
    const ob = point(i0 + 1, 1, from);
    const ia = point(i0, -1, to);
    const ib = point(i0 + 1, 1, to);
    quad(at(oa, high), at(ob, high), at(ib, high), at(ia, high));
    quad(at(oa, base), at(ob, base), at(ob, high), at(oa, high));
    quad(at(ib, base), at(ia, base), at(ia, high), at(ib, high));
    quad(at(ia, base), at(oa, base), at(oa, high), at(ia, high));
    quad(at(ob, base), at(ib, base), at(ib, high), at(ob, high));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 팀 문양만 흰색으로 오려 낸다 (원판 테두리는 뺀다). 그림을 다 읽으면 ready를 부른다. */
export function crestTexture(url: string, rim: string, ready: () => void): THREE.CanvasTexture {
  const n = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const img = new Image();
  img.onload = () => {
    const cut = document.createElement('canvas');
    cut.width = cut.height = n;
    const c = cut.getContext('2d', { willReadFrequently: true })!;
    c.drawImage(img, 66, 62, 124, 124, 0, 0, n, n);
    const im = c.getImageData(0, 0, n, n);
    for (let i = 0; i < im.data.length; i += 4) {
      const x = ((i / 4) % n) - n / 2;
      const y = Math.floor(i / 4 / n) - n / 2;
      const white = Math.min(im.data[i], im.data[i + 1], im.data[i + 2]);
      const inside = Math.hypot(x, y) < n * 0.62 ? 1 : 0;
      im.data[i + 3] = Math.max(0, Math.min(1, (white - 170) / 60)) * inside * (im.data[i + 3] / 255) * 255;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
    }
    c.putImageData(im, 0, 0);
    const g = cv.getContext('2d')!;
    g.shadowColor = rim;
    g.shadowBlur = 10;
    for (let k = 0; k < 4; k++) g.drawImage(cut, 8, 8, n - 16, n - 16);
    t.needsUpdate = true;
    ready();
  };
  // PNG 문양은 가는 선이라 멀리서 사라진다. 속이 찬 SVG 문양을 쓴다
  img.src = url.replace(/\.png$/, '.svg');
  return t;
}
