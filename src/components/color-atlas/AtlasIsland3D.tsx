import { PaintBurst } from './PaintBurst.js';
// ============================================================================
// 컬러 아틀라스 3D 보드: 하늘에 떠 있는 섬 디오라마 (San 선택 시안 B, 2026-12-09).
// - 게임 타일(반경 R)은 높이가 다른 육각 기둥이다. 지형마다 높이가 다르다.
// - 반경 R+1은 섬 안쪽 석호(물), 반경 R+2는 풀이 덮인 둑이다.
// - 섬 아래는 흙·바위 단면이 보이고, 가운데로 갈수록 깊어져 뾰족하게 끝난다.
// - 둑 3곳이 끊겨 폭포가 아래로 쏟아진다. 구름이 섬 주변을 천천히 지나간다.
// - 지형 모형·본부는 기존 나노바나나 PNG를 스프라이트로 세운다 (항상 카메라를 본다).
// - 좌표 라벨은 HTML 칩을 화면 위에 덧그린다 (선명도·한글 폰트 유지).
// 조작: 끌어서 돌리기, 오른쪽 끌기/두 손가락 이동, 휠 확대. 버튼: 확대·축소·30° 회전·맞춤·평면 보기.
// ============================================================================
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildTree3D } from '../board/board3dModels.js';
import type { AtlasBoardProps } from './AtlasBoard.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset } from './atlasAssets.js';
import { computeBiomes, HEX_DIRS, riverPiece, type Biome } from './atlasBiomes.js';
import { TargetIcon } from '../icons/GameIcons.js';
import {
  biomeTopTexture,
  grassTexture,
  rockTexture,
  sandTexture,
  soilTexture,
  teamTopTexture as paintedTopTexture,
  terrainTopTexture,
  tileSideTexture,
  type SurfaceTex,
} from './atlasTextures.js';

export interface AtlasIsland3DProps extends AtlasBoardProps {
  /** 평면(2D) 보기로 바꾸는 버튼 동작. 없으면 버튼을 숨긴다. */
  onSwitchTo2D?: () => void;
  /** WebGL을 만들 수 없을 때 호출된다. */
  onWebGLError?: () => void;
}

const SQ3 = Math.sqrt(3);
const TILE_R = 0.97; // 게임 타일 반지름 (틈 0.03)
const CELL_R = 1.0; // 섬 몸체 칸 반지름 (틈 없음)
const WATER_Y = -0.06;
const SOIL_BOTTOM = -0.9;
const RIM_PULL = 0.6; // 둑을 섬 안쪽으로 당기는 거리

const TERRAIN_HEIGHT: Record<string, number> = {
  MEADOW: 0.3,
  HARBOR: 0.24,
  FOG_RUINS: 0.38,
  LANDMARK: 0.46,
  CRYSTAL: 0.6,
  CAPITAL: 0.78,
};
const BASE_HEIGHT = 0.5;
/** 초원 칸 풍경별 높이: 산지는 한 층 높게 솟는다 */
const BIOME_HEIGHT: Record<Biome, number> = { PLAINS: 0.28, FOREST: 0.32, HIGHLAND: 0.5 };
const BIOME_LIP: Record<Biome, string> = { PLAINS: '#6FAE4A', FOREST: '#4E8A3C', HIGHLAND: '#9C9A62' };

const TERRAIN_TOP: Record<string, string> = {
  MEADOW: '#9BD46A',
  HARBOR: '#BDE6EE',
  FOG_RUINS: '#D9D2EE',
  LANDMARK: '#F0D9A8',
  CRYSTAL: '#CFE1FF',
  CAPITAL: '#F4E3A6',
};

/**
 * 3D 섬에서 팀이 칠한 칸 색 (2026-12-18, San: "3D에서 그린·선샤인이 잘 안 보인다").
 * 원인: 칸 위 테두리(collar) 원기둥이 뚜껑째 윗면을 덮어, 팀 칸이 진한 border 색으로만 보였다.
 *   골드 border #92400E는 흙색, 에메랄드 border #065F46은 숲색과 거의 같았다.
 * 1. 팀 칸 테두리는 뚜껑 없는 띠(bevelRimGeo)로 바꿔 팀 색·무늬 윗면이 보이게 한다.
 * 2. 에메랄드는 풀·숲과 색상이 가까워 청록 쪽으로, 골드는 흙과 멀어지게 밝은 노랑으로 조금 옮긴다.
 * 3. 2D 보드·점수판 색은 바꾸지 않는다.
 */
export const TEAM_3D_COLOR: Record<string, { top: string; rim: string }> = {
  emerald: { top: '#009D83', rim: '#003F49' },
  gold: { top: '#FFC21A', rim: '#B45309' },
};
const team3d = (o: { id: string; main: string; border: string }) => TEAM_3D_COLOR[o.id] ?? { top: o.main, rim: o.border };

const PATTERN_BY_TEAM: Record<string, string> = {
  coral: 'diag',
  cobalt: 'wave',
  gold: 'dots',
  emerald: 'check',
  violet: 'diamond',
};

const axialToWorld = (q: number, r: number) => ({ x: SQ3 * (q + r / 2), z: 1.5 * r });
const hexDist = (q: number, r: number) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;

/** 결과가 늘 같도록 좌표로 만든 난수 (0~1). */
function hash01(a: number, b: number, salt = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// 캔버스 텍스처 & 커스텀 GLSL 셰이더 (생동감 있는 석호 물결 · 곡면 폭포)
// ---------------------------------------------------------------------------
function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 물보라·안개용 부드러운 원 텍스처. */
function softDiscTexture() {
  return canvasTexture(128, (g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,0.92)');
    grd.addColorStop(0.55, 'rgba(232,248,255,0.48)');
    grd.addColorStop(1, 'rgba(224,242,254,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });
}

/**
 * 석호 커스텀 GLSL 셰이더:
 * - 중심 섬 해안가·바깥 둑 해안가는 맑은 청록(Shallow Turquoise), 중간 수로는 깊은 세룰리안 블루
 * - 다중 방향 정점 파도 + 수중 코스틱스(빛망울) + 해안선 흰 물거품(Foam) + 태양 스페큘러 반짝임
 */
function createLagoonShaderMaterial(innerR: number, outerR: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uInnerR: { value: innerR },
      uOuterR: { value: outerR },
      uSunDir: { value: new THREE.Vector3(-9, 16, 8).normalize() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float wave =
          sin(wp.x * 1.15 + wp.z * 0.65 + uTime * 1.7) * 0.024 +
          cos(wp.x * 0.75 - wp.z * 1.25 - uTime * 1.3) * 0.020;
        wp.y += wave;
        vWorldPos = wp.xyz;
        vWave = wave;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uInnerR;
      uniform float uOuterR;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec2 xz = vWorldPos.xz;
        float ang = atan(xz.y, xz.x);
        float hexMod = cos(mod(ang + 0.523598, 1.047197) - 0.523598);
        float r = length(xz) * hexMod;

        float span = max(0.8, uOuterR - uInnerR);
        float tNorm = clamp((r - uInnerR) / span, 0.0, 1.0);
        float depthFactor = sin(tNorm * 3.14159265);

        vec3 shallowCol = vec3(0.30, 0.89, 0.91);
        vec3 midCol     = vec3(0.10, 0.68, 0.89);
        vec3 deepCol    = vec3(0.04, 0.44, 0.74);
        vec3 col = mix(shallowCol, midCol, smoothstep(0.0, 0.52, depthFactor));
        col = mix(col, deepCol, smoothstep(0.46, 1.0, depthFactor));

        // 고속 아날리틱 수중 코스틱스 빛망울
        float c1 = sin(xz.x * 1.9 + uTime * 1.15) * cos(xz.y * 1.8 - uTime * 0.95);
        float c2 = sin((xz.x - xz.y) * 1.45 - uTime * 1.05) * cos((xz.x + xz.y) * 1.35 + uTime * 0.85);
        float caust = smoothstep(0.45, 0.96, abs(c1 + c2) * 0.55);
        col += vec3(0.28, 0.58, 0.66) * caust * (0.28 + 0.30 * (1.0 - depthFactor));

        // 파도 높낮이 음영
        col += vec3(0.07, 0.15, 0.20) * (vWave * 14.0);

        // 해안선 흰 물거품 (안쪽 섬 + 바깥 둑)
        float foamWave = 0.5 + 0.5 * sin(xz.x * 2.8 + xz.y * 2.4 + uTime * 2.1);
        float innerEdge = 1.0 - smoothstep(0.0, 0.52, abs(r - uInnerR));
        float outerEdge = 1.0 - smoothstep(0.0, 0.48, abs(uOuterR - r));
        float pulse = 0.5 + 0.5 * sin(uTime * 2.4 - r * 3.6 + foamWave * 2.2);
        float shoreFoam = max(innerEdge, outerEdge) * smoothstep(0.26, 0.74, foamWave * 0.62 + pulse * 0.48);

        // 수면 잔물결 반짝임 & 스페큘러
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 nrm = normalize(vec3(
          cos(xz.x * 1.35 + uTime * 1.7) * 0.16,
          1.0,
          sin(xz.y * 1.35 - uTime * 1.4) * 0.16
        ));
        vec3 halfDir = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(nrm, halfDir), 0.0), 42.0);
        float fresnel = pow(1.0 - max(dot(nrm, viewDir), 0.0), 3.0);
        col += vec3(0.96, 0.99, 1.0) * spec * 0.68;
        col = mix(col, vec3(0.76, 0.94, 1.0), fresnel * 0.24);
        col = mix(col, vec3(0.97, 0.995, 1.0), clamp(shoreFoam * 0.9, 0.0, 0.94));

        float alpha = mix(0.82, 0.94, depthFactor);
        alpha = max(alpha, shoreFoam * 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 곡면 폭포 커스텀 GLSL 셰이더 (고속 삼각함수 포말 줄기):
 */
function createWaterfallShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float s1 = 0.5 + 0.5 * sin(vUv.x * 26.0 + sin(vUv.y * 9.0 + uTime * 4.5) * 1.2);
        float s2 = 0.5 + 0.5 * cos(vUv.x * 14.0 - vUv.y * 12.0 - uTime * 6.5);
        float streaks = smoothstep(0.28, 0.85, s1 * 0.62 + s2 * 0.48);

        float edgeMask = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float bottomFade = smoothstep(0.0, 0.26, vUv.y);
        float topCrest = smoothstep(0.75, 0.99, vUv.y);

        vec3 waterCol = mix(vec3(0.20, 0.78, 0.96), vec3(0.74, 0.96, 1.0), streaks);
        waterCol = mix(waterCol, vec3(0.98, 0.995, 1.0), topCrest * 0.85 + smoothstep(0.68, 0.96, s2) * 0.5);

        float alpha = edgeMask * bottomFade * (0.70 + 0.28 * streaks + topCrest * 0.18);
        gl_FragColor = vec4(waterCol, clamp(alpha, 0.0, 0.96));
      }
    `,
  });
}

/** 세분화된 육각 석호 수면 지오메트리 (정점 파동 + 정확한 해안선). */
function buildSubdividedLagoonGeometry(hull: THREE.Vector2[], rings = 14, segs = 72): THREE.BufferGeometry {
  // 각도별 볼록 껍질 반지름 보간
  const hullRadiusAt = (angle: number) => {
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    let best = 0;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      // 광선 (0,0) + t*(dx,dz) 와 선분 a→b 교차
      const ex = b.x - a.x;
      const ez = b.y - a.y;
      const denom = dx * ez - dz * ex;
      if (Math.abs(denom) < 1e-6) continue;
      const t = (a.x * ez - a.y * ex) / denom;
      const u = (a.x * dz - a.y * dx) / denom;
      if (t > 0 && u >= -1e-4 && u <= 1.0001) {
        best = Math.max(best, t);
      }
    }
    return best || 6;
  };

  const positions: number[] = [0, 0, 0];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let ri = 1; ri <= rings; ri++) {
    const frac = ri / rings;
    for (let si = 0; si < segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const r = hullRadiusAt(a) * frac;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions.push(x, 0, z);
      uvs.push(x / 8 + 0.5, z / 8 + 0.5);
    }
  }

  // 중심 팬
  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    indices.push(0, 1 + next, 1 + si);
  }
  // 동심 링 쿼드
  for (let ri = 1; ri < rings; ri++) {
    const ringStart = 1 + (ri - 1) * segs;
    const nextStart = 1 + ri * segs;
    for (let si = 0; si < segs; si++) {
      const next = (si + 1) % segs;
      const a = ringStart + si;
      const b = ringStart + next;
      const c = nextStart + si;
      const d = nextStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 둑에서 중력 곡선으로 휘어져 쏟아지는 3D 폭포 시트. */
function buildCurvedWaterfallGeometry(width: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 10, 20);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i); // +height/2 (top) → -height/2 (bottom)
    const t = (height / 2 - y) / height; // 0 at lip → 1 at bottom
    // 위쪽에서 둑 가장자리를 감싸듯 앞(+z)으로 부드럽게 휘어지며 떨어짐
    const forward = Math.sin(Math.min(1, t * 2.2) * (Math.PI / 2)) * 0.52 + t * t * 0.22;
    const x = pos.getX(i);
    // 폭포 가운데가 살짝 볼록한 입체 단면
    const arch = Math.cos((x / (width * 0.5)) * (Math.PI / 2)) * 0.14;
    pos.setZ(i, forward + arch);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 육각 테두리 고리 (선택·합법 칸·기준점 표시). */
function hexRingGeometry(rOuter: number, rInner: number) {
  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 2;
    const p = [rOuter * Math.cos(a), rOuter * Math.sin(a)] as const;
    const h = [rInner * Math.cos(a), rInner * Math.sin(a)] as const;
    if (i === 0) {
      shape.moveTo(p[0], p[1]);
      hole.moveTo(h[0], h[1]);
    } else {
      shape.lineTo(p[0], p[1]);
      hole.lineTo(h[0], h[1]);
    }
  }
  shape.closePath();
  hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// ---------------------------------------------------------------------------
// 섬 몸체 (게임 상태와 무관하게 한 번만 만든다)
// ---------------------------------------------------------------------------
interface MistPuff {
  sprite: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  baseScale: number;
}

interface FloatingShard {
  mesh: THREE.Object3D;
  baseY: number;
  amp: number;
  speed: number;
  phase: number;
  spinY: number;
}

interface IslandBuild {
  group: THREE.Group;
  lagoonMat: THREE.ShaderMaterial;
  fallMat: THREE.ShaderMaterial;
  mistPuffs: MistPuff[];
  floatingShards: FloatingShard[];
  dispose: () => void;
  radiusWorld: number;
}

function buildIsland(R: number, lakeKeys: Set<string> = new Set()): IslandBuild {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T) => {
    disposables.push(o);
    return o;
  };

  const RIM = R + 2;
  type Cell = { q: number; r: number; d: number; x: number; z: number };
  const cells: Cell[] = [];
  for (let q = -RIM; q <= RIM; q++) {
    for (let r = Math.max(-RIM, -q - RIM); r <= Math.min(RIM, -q + RIM); r++) {
      const d = hexDist(q, r);
      let { x, z } = axialToWorld(q, r);
      if (d === RIM) {
        // 둑을 안쪽으로 당겨 석호를 좁힌다 (이웃 둑끼리 겹쳐 틈이 없다)
        const len = Math.hypot(x, z);
        const k = (len - RIM_PULL) / len;
        x *= k;
        z *= k;
      }
      cells.push({ q, r, d, x, z });
    }
  }

  // 폭포 자리: 바깥 둑 중 세 방향 (앞쪽 왼·오른쪽, 뒤쪽 오른쪽)
  const fallDirs = [
    { q: -RIM + 1, r: RIM },
    { q: RIM, r: -1 },
    { q: 1, r: -RIM },
  ];
  const isFall = (c: Cell) => fallDirs.some((f) => f.q === c.q && f.r === c.r);

  const hexGeo = track(new THREE.CylinderGeometry(CELL_R, CELL_R, 1, 6, 1));
  const taperGeo = track(new THREE.CylinderGeometry(CELL_R, CELL_R * 0.78, 1, 6, 1));
  // 질감: 풀·흙 지층·바위 결·모래 (atlasTextures.ts, 캔버스로 그림)
  const texMat = (t: SurfaceTex, opts: THREE.MeshStandardMaterialParameters = {}) => {
    track(t.map);
    track(t.bump);
    return track(new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 2.2, roughness: 0.92, ...opts }));
  };
  const grassTop = texMat(grassTexture(), { roughness: 0.85 });
  const grassSide = texMat(grassTexture(128), { color: '#CFE6C0', roughness: 0.9 });
  const soilSide = texMat(soilTexture(false));
  const soilDarkSide = texMat(soilTexture(true));
  const rockSide = texMat(rockTexture(false), { flatShading: true });
  const rockDarkSide = texMat(rockTexture(true), { flatShading: true });
  const sandTop = texMat(sandTexture(), { roughness: 0.95 });
  // 육각 기둥 재질 순서: [옆면, 윗면, 아랫면]
  const grassMat = [grassSide, grassTop, grassTop];
  const grassLipMat = [texMat(grassTexture(128), { color: '#9CC98A' }), grassTop, grassTop];
  const soilMat = [soilSide, grassTop, soilSide];
  const soilDarkMat = [soilDarkSide, soilDarkSide, soilDarkSide];
  const rockMat = rockSide;
  const rockDarkMat = rockDarkSide;
  const sandMat = [sandTop, sandTop, sandTop];

  const m4 = new THREE.Matrix4();
  const addInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: Array<{ x: number; z: number; top: number; bottom: number; sx?: number }>, shadow = true) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      const h = Math.max(0.01, it.top - it.bottom);
      const s = it.sx ?? 1;
      m4.compose(new THREE.Vector3(it.x, (it.top + it.bottom) / 2, it.z), new THREE.Quaternion(), new THREE.Vector3(s, h, s));
      mesh.setMatrixAt(i, m4);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const grass: Array<{ x: number; z: number; top: number; bottom: number; sx?: number }> = [];
  const lip: typeof grass = [];
  const soil: typeof grass = [];
  const soilDark: typeof grass = [];
  const rock: typeof grass = [];
  const rockDark: typeof grass = [];
  const sand: typeof grass = [];

  for (const c of cells) {
    const n = hash01(c.q, c.r);
    // 섬 바닥 깊이: 가운데 깊고 바깥 얕게 + 들쭉날쭉
    const depth = -2.4 - (RIM - c.d) * 0.78 - n * 0.9;
    if (c.d <= R && lakeKeys.has(`${c.q},${c.r}`)) {
      // 섬 안쪽 호수 (판마다 랜덤): 석호처럼 모래 바닥 위로 물이 보인다
      sand.push({ x: c.x, z: c.z, top: -0.32, bottom: -0.42 });
      soil.push({ x: c.x, z: c.z, top: -0.42, bottom: SOIL_BOTTOM });
    } else if (c.d <= R) {
      // 게임 타일 아래 받침 흙
      soil.push({ x: c.x, z: c.z, top: -0.2, bottom: SOIL_BOTTOM });
    } else if (c.d === R + 1 || isFall(c)) {
      // 석호 바닥 (모래) + 흙
      sand.push({ x: c.x, z: c.z, top: -0.32, bottom: -0.42 });
      soil.push({ x: c.x, z: c.z, top: -0.42, bottom: SOIL_BOTTOM });
    } else {
      // 둑: 풀 + 아래 흙 (높이 조금씩 다르게)
      const top = 0.12 + n * 0.14;
      grass.push({ x: c.x, z: c.z, top, bottom: top - 0.16 });
      lip.push({ x: c.x, z: c.z, top: top - 0.16, bottom: top - 0.26, sx: 1.0 });
      soil.push({ x: c.x, z: c.z, top: top - 0.26, bottom: SOIL_BOTTOM - 0.1 * n });
    }
    // 흙 아래 진한 흙 띠 → 바위 (바깥에서 단면이 층으로 보인다)
    soilDark.push({ x: c.x, z: c.z, top: SOIL_BOTTOM - 0.1 * n, bottom: SOIL_BOTTOM - 0.38 });
    const rockSplit = (SOIL_BOTTOM - 0.38 + depth) / 2;
    rock.push({ x: c.x, z: c.z, top: SOIL_BOTTOM - 0.38, bottom: rockSplit });
    rockDark.push({ x: c.x, z: c.z, top: rockSplit, bottom: depth });
  }
  addInstanced(hexGeo, grassMat, grass);
  addInstanced(hexGeo, grassLipMat, lip);
  addInstanced(hexGeo, soilMat, soil);
  addInstanced(hexGeo, soilDarkMat, soilDark);
  addInstanced(taperGeo, rockMat, rock);
  addInstanced(taperGeo, rockDarkMat, rockDark);
  addInstanced(hexGeo, sandMat, sand, false);

  // 섬 맨 아래 바위 끝 (뾰족한 덩어리 몇 개)
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const rr = i === 0 ? 0 : 1.6 + hash01(i, 3) * 1.6;
    const h = 1.6 + hash01(i, 4) * 1.6;
    const cone = new THREE.Mesh(track(new THREE.ConeGeometry(1.3 + hash01(i, 5) * 0.6, h, 6)), rockDarkMat);
    cone.rotation.x = Math.PI;
    const bottomY = -2.4 - (RIM - (i === 0 ? 0 : 1.2)) * 0.78 - 0.5;
    cone.position.set(Math.cos(a) * rr, bottomY - h / 2 + 0.3, Math.sin(a) * rr);
    group.add(cone);
  }

  // 섬 아래 떠다니는 작은 바위 파편들 (부유감 강조)
  const floatingShards: FloatingShard[] = [];
  const shardGeo = track(new THREE.DodecahedronGeometry(0.42, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.55;
    const rr = 3.2 + hash01(i, 19) * 3.8;
    const baseY = -4.3 - hash01(i, 21) * 2.1;
    const shard = new THREE.Mesh(shardGeo, i % 2 === 0 ? rockMat : rockDarkMat);
    shard.scale.set(0.75 + hash01(i, 22) * 0.7, 0.9 + hash01(i, 23) * 0.8, 0.7 + hash01(i, 24) * 0.6);
    shard.position.set(Math.cos(a) * rr, baseY, Math.sin(a) * rr);
    shard.rotation.set(hash01(i, 25) * 2, hash01(i, 26) * 3, hash01(i, 27) * 2);
    group.add(shard);
    floatingShards.push({
      mesh: shard,
      baseY,
      amp: 0.14 + hash01(i, 28) * 0.12,
      speed: 0.9 + hash01(i, 29) * 0.6,
      phase: i * 1.15,
      spinY: (i % 2 === 0 ? 1 : -1) * (0.14 + hash01(i, 30) * 0.12),
    });
  }

  // 석호 물: 세분화된 육각 수면 + 커스텀 GLSL 파도·수심 그라데이션·코스틱스·해안선 포말
  const pts: THREE.Vector2[] = [];
  for (const c of cells) {
    if (c.d > R + 1) continue;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      pts.push(new THREE.Vector2(c.x + CELL_R * Math.sin(a), c.z + CELL_R * Math.cos(a)));
    }
  }
  const hull = convexHull(pts);
  const waterGeo = track(buildSubdividedLagoonGeometry(hull, 8, 42));
  const innerShoreR = (R + 0.48) * SQ3 * 0.866;
  const outerShoreR = (R + 1.56) * SQ3 * 0.866;
  const lagoonMat = track(createLagoonShaderMaterial(innerShoreR, outerShoreR));
  const water = new THREE.Mesh(waterGeo, lagoonMat);
  water.position.y = WATER_Y;
  water.renderOrder = 1;
  group.add(water);

  // 곡면 3D 폭포 + 상단 포말 띠 + 양쪽 젖은 절벽 바위 + 피어오르는 물보라 안개
  const fallMat = track(createWaterfallShaderMaterial());
  const mistTex = track(softDiscTexture());
  const mistPuffs: MistPuff[] = [];
  const foamSphereGeo = track(new THREE.IcosahedronGeometry(0.24, 1));
  const foamMat = track(new THREE.MeshStandardMaterial({ color: '#F0FBFF', roughness: 0.55, metalness: 0.05, transparent: true, opacity: 0.92 }));
  const wetRockMat = track(new THREE.MeshStandardMaterial({ color: '#586675', roughness: 0.42, metalness: 0.08, flatShading: true }));
  const cliffBoulderGeo = track(new THREE.DodecahedronGeometry(0.42, 0));

  for (const f of fallDirs) {
    const fc = cells.find((c) => c.q === f.q && c.r === f.r)!;
    const { x, z } = fc;
    const len = Math.hypot(x, z);
    const nx = x / len;
    const nz = z / len;
    const tx = -nz;
    const tz = nx;

    // 끊긴 둑 칸 위 수면 연결 (같은 GLSL 셰이더 사용 → 이음매 없음)
    const pool = new THREE.Mesh(track(new THREE.CylinderGeometry(CELL_R * 1.04, CELL_R * 1.04, 0.02, 12)), lagoonMat);
    pool.position.set(x, WATER_Y, z);
    pool.renderOrder = 1;
    group.add(pool);

    // 폭포 입구 양쪽 젖은 절벽 바위
    for (const sideSign of [-1, 1]) {
      const boulder = new THREE.Mesh(cliffBoulderGeo, wetRockMat);
      boulder.scale.set(0.95, 1.15, 0.85);
      boulder.position.set(
        x + nx * (CELL_R * 0.65) + tx * sideSign * 0.72,
        WATER_Y + 0.08,
        z + nz * (CELL_R * 0.65) + tz * sideSign * 0.72,
      );
      boulder.rotation.set(0.3 * sideSign, sideSign * 1.1, 0.2);
      boulder.castShadow = true;
      group.add(boulder);
    }

    // 폭포 상단 물넘이 거품 띠
    for (let j = -2; j <= 2; j++) {
      const puff = new THREE.Mesh(foamSphereGeo, foamMat);
      const s = 0.72 + (2 - Math.abs(j)) * 0.16;
      puff.scale.set(s * 1.2, s * 0.65, s);
      puff.position.set(
        x + nx * (CELL_R * 0.84) + tx * j * 0.27,
        WATER_Y - 0.02,
        z + nz * (CELL_R * 0.84) + tz * j * 0.27,
      );
      group.add(puff);
    }

    // 중력 곡선으로 휘어져 쏟아지는 메인 폭포 + 얇은 앞쪽 물보라 커튼
    const h = 4.6 + hash01(f.q, f.r) * 1.3;
    const fallGeo = track(buildCurvedWaterfallGeometry(1.44, h));
    const fall = new THREE.Mesh(fallGeo, fallMat);
    fall.position.set(x + nx * (CELL_R * 0.68), WATER_Y - h / 2 + 0.06, z + nz * (CELL_R * 0.68));
    fall.lookAt(fall.position.x + nx, fall.position.y, fall.position.z + nz);
    fall.renderOrder = 2;
    group.add(fall);

    // 하단 피어오르는 다층 물보라 안개 (루프에서 호흡·상승)
    const splashX = x + nx * (CELL_R * 1.38);
    const splashZ = z + nz * (CELL_R * 1.38);
    for (let k = 0; k < 5; k++) {
      const mist = new THREE.Sprite(
        track(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.62, depthWrite: false })),
      );
      const bx = splashX + tx * ((k - 2) * 0.34) + nx * (hash01(f.q + k, f.r, 17) * 0.25);
      const by = WATER_Y - h + 0.35 + (k % 3) * 0.22;
      const bz = splashZ + tz * ((k - 2) * 0.34) + nz * (hash01(f.q, f.r + k, 18) * 0.25);
      const baseScale = 1.25 + (k % 3) * 0.32;
      mist.position.set(bx, by, bz);
      mist.scale.setScalar(baseScale);
      mist.renderOrder = 3;
      group.add(mist);
      mistPuffs.push({ sprite: mist, baseX: bx, baseY: by, baseZ: bz, phase: k * 1.25 + f.q, baseScale });
    }
  }

  // 둑 장식: 나무·바위·작은 야생화 군락
  const pebbleGeo = track(new THREE.DodecahedronGeometry(0.28, 0));
  const flowerGeo = track(new THREE.OctahedronGeometry(0.085, 0));
  const flowerColors = ['#FDE047', '#FB7185', '#FFFFFF', '#FBBF24', '#C084FC'];
  const flowerMats = flowerColors.map((col) =>
    track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.65, emissive: col, emissiveIntensity: 0.12 })),
  );
  for (const c of cells) {
    if (c.d !== RIM || isFall(c)) continue;
    const n = hash01(c.q, c.r, 2);
    const top = 0.12 + hash01(c.q, c.r) * 0.14;
    if (n < 0.3) {
      const tree = buildTree3D(0.34 + hash01(c.q, c.r, 3) * 0.16, Math.floor(n * 10) % 3);
      tree.position.set(c.x + (hash01(c.q, c.r, 4) - 0.5) * 0.58, top, c.z + (hash01(c.q, c.r, 5) - 0.5) * 0.58);
      tree.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      group.add(tree);
    } else if (n < 0.66) {
      const rockM = new THREE.Mesh(pebbleGeo, rockMat);
      rockM.scale.set(1 + n, 0.8 + n * 0.8, 1 + n * 0.5);
      rockM.rotation.y = n * 6;
      rockM.position.set(c.x + (hash01(c.q, c.r, 6) - 0.5) * 0.5, top + 0.12, c.z);
      rockM.castShadow = true;
      group.add(rockM);
    }
    // 작은 야생화 포인트 (둑 곳곳)
    if (hash01(c.q, c.r, 13) > 0.45) {
      const fMat = flowerMats[Math.floor(hash01(c.q, c.r, 14) * flowerMats.length)];
      for (let fi = 0; fi < 3; fi++) {
        const fl = new THREE.Mesh(flowerGeo, fMat);
        fl.position.set(
          c.x + (hash01(c.q + fi, c.r, 15) - 0.5) * 0.9,
          top + 0.05,
          c.z + (hash01(c.q, c.r + fi, 16) - 0.5) * 0.9,
        );
        group.add(fl);
      }
    }
  }

  // 부유 위성 미니 섬 3개 (본섬 바깥 하늘에 천천히 떠다님 → 입체적 하늘섬 스케일감 완성)
  const radiusWorld = (RIM + 0.3) * SQ3;
  const satCrystalMat = track(
    new THREE.MeshStandardMaterial({ color: '#7DD3FC', emissive: '#0284C7', emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.15 }),
  );
  const satConfigs = [
    { ang: 0.58, dist: radiusWorld + 2.7, y: 0.4, scale: 1.05, kind: 'tree' as const },
    { ang: 2.68, dist: radiusWorld + 3.1, y: -1.1, scale: 0.9, kind: 'crystal' as const },
    { ang: 4.55, dist: radiusWorld + 2.5, y: 0.85, scale: 0.82, kind: 'tree' as const },
  ];
  satConfigs.forEach((scfg, idx) => {
    const sat = new THREE.Group();
    const s = scfg.scale;
    // 풀 상판 + 흙 띠 + 뾰족 바위 하단
    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(1.15 * s, 1.05 * s, 0.24 * s, 6)), grassMat);
    cap.position.y = 0.12 * s;
    cap.castShadow = true;
    cap.receiveShadow = true;
    sat.add(cap);
    const dirt = new THREE.Mesh(track(new THREE.CylinderGeometry(1.04 * s, 0.78 * s, 0.42 * s, 6)), soilDarkMat);
    dirt.position.y = -0.21 * s;
    sat.add(dirt);
    const tail = new THREE.Mesh(track(new THREE.ConeGeometry(0.76 * s, 1.65 * s, 6)), rockDarkMat);
    tail.rotation.x = Math.PI;
    tail.position.y = -1.24 * s;
    sat.add(tail);

    if (scfg.kind === 'tree') {
      const t1 = buildTree3D(0.62 * s, idx % 3);
      t1.position.set(-0.22 * s, 0.24 * s, 0.1 * s);
      sat.add(t1);
      const b1 = new THREE.Mesh(pebbleGeo, rockMat);
      b1.scale.setScalar(0.75 * s);
      b1.position.set(0.38 * s, 0.32 * s, -0.2 * s);
      sat.add(b1);
    } else {
      for (let ci = 0; ci < 3; ci++) {
        const spire = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.24 * s, 0)), satCrystalMat);
        spire.scale.set(0.7, 2.2 - ci * 0.45, 0.7);
        spire.position.set((ci - 1) * 0.24 * s, 0.24 * s + (0.36 - ci * 0.08) * s, (ci === 1 ? -0.15 : 0.16) * s);
        spire.rotation.z = (ci - 1) * 0.24;
        sat.add(spire);
      }
    }

    sat.position.set(Math.cos(scfg.ang) * scfg.dist, scfg.y, Math.sin(scfg.ang) * scfg.dist);
    group.add(sat);
    floatingShards.push({
      mesh: sat,
      baseY: scfg.y,
      amp: 0.26,
      speed: 0.75 + idx * 0.18,
      phase: idx * 2.1,
      spinY: 0.04 * (idx % 2 === 0 ? 1 : -1),
    });
  });

  return {
    group,
    lagoonMat,
    fallMat,
    mistPuffs,
    floatingShards,
    radiusWorld,
    dispose: () => {
      // 나무 모형(buildTree3D)처럼 호출마다 새로 만든 재질까지 모두 해제한다
      const mats = new Set<THREE.Material>();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh || (o as THREE.Sprite).isSprite) {
          if (mesh.isMesh) mesh.geometry?.dispose?.();
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m && mats.add(m));
        }
      });
      mats.forEach((m) => m.dispose());
      disposables.forEach((d) => d.dispose());
    },
  };
}

function convexHull(points: THREE.Vector2[]) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: THREE.Vector2[] = [];
  for (const pt of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
    lower.push(pt);
  }
  const upper: THREE.Vector2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const pt = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
    upper.push(pt);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** 입체 3D 뭉게구름 (따뜻한 햇빛 윗면 + 부드러운 그림자 로우폴리 볼륨). */
function buildCloud3D(seed: number, puffGeo: THREE.BufferGeometry, mat: THREE.Material) {
  const g = new THREE.Group();
  const n = 5 + Math.floor(hash01(seed, 1) * 3);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(puffGeo, mat);
    const centerBias = 1 - Math.abs(i / Math.max(1, n - 1) - 0.5) * 1.1;
    const sc = (0.85 + hash01(seed, i + 2) * 0.65) * (0.75 + centerBias * 0.55);
    m.scale.set(sc * 1.28, sc * 0.72, sc * 1.05);
    m.position.set(
      (i - (n - 1) / 2) * 0.82 + (hash01(seed, i + 9) - 0.5) * 0.35,
      centerBias * 0.32 + hash01(seed, i + 20) * 0.22,
      (hash01(seed, i + 30) - 0.5) * 0.68,
    );
    g.add(m);
  }
  return g;
}

// ---------------------------------------------------------------------------
// 컴포넌트
// ---------------------------------------------------------------------------
interface TileRuntime {
  key: string;
  group: THREE.Group;
  body: THREE.Mesh;
  selGroup: THREE.Group;
  top: number;
  baseY: number;
  label: string;
  anim: 'captured' | 'flipped' | null;
}

const MIN_POLAR = THREE.MathUtils.degToRad(18);
const MAX_POLAR = THREE.MathUtils.degToRad(66);
const START_POLAR = THREE.MathUtils.degToRad(54);

export const AtlasIsland3D: React.FC<AtlasIsland3DProps> = ({
  tiles,
  lakeKeys,
  teams,
  selectedKey,
  highlightKeys = [],
  trapKeys = [],
  markers = [],
  ink = [],
  freezeCamera = false,
  orbitDelayMs = 6000,
  capturedKeys = [],
  flippedKeys = [],
  anchorKeys = [],
  onTileClick,
  compact = false,
  showLabels = false,
  initialRotation = 0,
  className,
  onSwitchTo2D,
  onWebGLError,
  onToggleLabels,
  pings = [],
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const inkEls = useRef(new Map<string, HTMLDivElement>());
  const [orbit, setOrbit] = useState(() => !prefersReducedMotion());
  const idle = useRef({ enabled: false, since: 0, dragging: false, delay: 6000 });
  idle.current.delay = orbitDelayMs;
  idle.current.enabled = orbit && !freezeCamera && !onTileClick && !selectedKey && !capturedKeys.length && !flippedKeys.length && !ink.length;
  const [zoomPct, setZoomPct] = useState(100);
  const selectedKeyRef = useRef<string | null | undefined>(selectedKey);
  selectedKeyRef.current = selectedKey;

  // three 객체는 ref에 보관 (렌더마다 다시 만들지 않는다)
  const rt = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    tileLayer?: THREE.Group;
    tiles: Map<string, TileRuntime>;
    pickables: THREE.Object3D[];
    fitDistance: number;
    target: THREE.Vector3;
    camTween?: { from: THREE.Spherical; to: THREE.Spherical; t0: number; dur: number };
    animUntil: number;
    textures: Map<string, THREE.Texture>;
    surfaces: Map<string, SurfaceTex>;
    matCache: Map<string, THREE.Material>;
    loader: THREE.TextureLoader;
    shadowDirty: boolean;
    dirty: boolean;
    labelsDirty: boolean;
    labelEls: Map<string, HTMLElement>;
    pingEls: Map<string, HTMLElement>;
    pulseMats: THREE.MeshBasicMaterial[];
    animatedDecor: Array<{ obj: THREE.Object3D; kind: 'halo' | 'boat' | 'dome' | 'chest'; baseY: number; phase: number }>;
    wake?: () => void;
    onTileClick?: (key: string) => void;
  }>({
    tiles: new Map(),
    pickables: [],
    fitDistance: 20,
    target: new THREE.Vector3(0, -1.2, 0),
    animUntil: 0,
    textures: new Map(),
    surfaces: new Map(),
    matCache: new Map(),
    loader: new THREE.TextureLoader(),
    shadowDirty: true,
    dirty: true,
    labelsDirty: true,
    labelEls: new Map(),
    pingEls: new Map(),
    pulseMats: [],
    animatedDecor: [],
  });
  rt.current.onTileClick = onTileClick;

  const radius = useMemo(() => tiles.reduce((m, t) => Math.max(m, hexDist(t.q, t.r)), 0) || 3, [tiles]);
  // 호수 칸: 반경 안인데 타일이 없는 칸. 판이 바뀌어 호수가 달라지면 섬을 다시 만든다.
  const lakeKey = useMemo(() => {
    if (lakeKeys) return lakeKeys.slice().sort().join('|');
    const have = new Set(tiles.map((t) => t.key));
    const out: string[] = [];
    for (let q = -radius; q <= radius; q++) {
      for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) if (!have.has(`${q},${r}`)) out.push(`${q},${r}`);
    }
    return tiles.length ? out.join('|') : '';
  }, [tiles, radius, lakeKeys]);

  // ------------------------------------------------------------ 장면 준비 (반경이 바뀔 때만)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const R = rt.current;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      onWebGLError?.();
      return undefined;
    }
    const width = host.clientWidth || 800;
    const height = host.clientHeight || 600;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'atlas-island-canvas';
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 200);

    // 조명: 하늘빛 반구광 + 왼쪽 위 따뜻한 햇빛 + 은은한 역광 림라이트
    scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x7a5c3e, 1.32));
    const sun = new THREE.DirectionalLight(0xfff4de, 2.2);
    sun.position.set(-9, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -15;
    sc.right = 15;
    sc.top = 15;
    sc.bottom = -15;
    sc.near = 1;
    sc.far = 52;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xbbe6ff, 0.65);
    fill.position.set(11, 7, -8);
    scene.add(fill);
    const rimLight = new THREE.DirectionalLight(0xffeed4, 0.45);
    rimLight.position.set(4, -5, -12);
    scene.add(rimLight);

    const island = buildIsland(radius, new Set(lakeKey ? lakeKey.split('|') : []));
    scene.add(island.group);

    // 입체 3D 뭉게구름 (섬 둘레를 천천히 궤도 비행)
    const cloudPuffGeo = new THREE.IcosahedronGeometry(1, 1);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      emissive: '#E0F2FE',
      emissiveIntensity: 0.22,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
      transparent: true,
      opacity: 0.92,
    });
    const clouds: Array<{ g: THREE.Group; a: number; r: number; y: number; speed: number }> = [];
    for (let i = 0; i < 8; i++) {
      const g = buildCloud3D(i + 1, cloudPuffGeo, cloudMat);
      const c = {
        g,
        a: (i / 8) * Math.PI * 2 + hash01(i, 2),
        r: island.radiusWorld + 2.8 + hash01(i, 3) * 6.5,
        y: -4.2 + hash01(i, 4) * 6.2,
        speed: 0.011 + hash01(i, 5) * 0.011,
      };
      g.position.set(Math.cos(c.a) * c.r, c.y, Math.sin(c.a) * c.r);
      g.rotation.y = -c.a + Math.PI / 2;
      scene.add(g);
      clouds.push(c);
    }

    const tileLayer = new THREE.Group();
    scene.add(tileLayer);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !prefersReducedMotion();
    controls.dampingFactor = 0.09;
    controls.minPolarAngle = MIN_POLAR;
    controls.maxPolarAngle = MAX_POLAR;
    controls.screenSpacePanning = false;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.9;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    // 맞춤 거리: 섬 전체(아래 바위 끝 포함)가 화면에 들어오게
    const fit = () => {
      const w = host.clientWidth || 800;
      const h = host.clientHeight || 600;
      camera.aspect = w / h;
      const vfov = THREE.MathUtils.degToRad(camera.fov);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      // 게임 타일 + 석호까지 화면을 채우고, 바깥 둑·섬 아래는 살짝 잘려도 된다.
      const rw = (radius + 1.7) * SQ3;
      const needV = (rw * 0.95) / Math.tan(vfov / 2);
      const needH = (rw * 1.05) / Math.tan(hfov / 2);
      R.fitDistance = Math.max(needV, needH) * (compact ? 0.92 : 1);
      controls.minDistance = R.fitDistance * 0.35;
      controls.maxDistance = R.fitDistance * 1.6;
      camera.updateProjectionMatrix();
    };
    fit();
    R.target.set(0, compact ? -0.4 : -0.9, 0.3);
    controls.target.copy(R.target);
    const startAz = THREE.MathUtils.degToRad(initialRotation);
    const sph = new THREE.Spherical(R.fitDistance, START_POLAR, startAz);
    camera.position.setFromSpherical(sph).add(R.target);
    camera.lookAt(R.target);
    controls.update();

    Object.assign(R, { renderer, scene, camera, controls, tileLayer });
    R.shadowDirty = true;

    // 클릭(탭) 판정: 거의 움직이지 않은 포인터만
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      // 왼쪽 버튼(또는 터치·펜)만 타일 선택에 쓴다. 오른쪽 버튼은 이동 전용
      down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    };
    const onUp = (e: PointerEvent) => {
      if (!down || !R.onTileClick) return;
      const moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(R.pickables, false)[0];
      const key = hit?.object.userData.tileKey as string | undefined;
      if (key) R.onTileClick(key);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const ro = new ResizeObserver(() => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      const prev = R.fitDistance;
      fit();
      // 창 크기가 바뀌면 같은 비율의 거리를 유지
      const off = camera.position.clone().sub(controls.target);
      off.setLength(off.length() * (R.fitDistance / prev));
      camera.position.copy(controls.target).add(off);
      R.dirty = true;
    });
    ro.observe(host);

    // 렌더 루프
    // - 조작/트윈/타일 낙하 시 60fps, 평소 대기 물결·구름 연출은 ~24fps로 부드럽게 페이싱하여
    //   교실 크롬북·태블릿·소프트웨어 WebGL에서도 부하 없이 쾌적하게 동작한다.
    const reduced = prefersReducedMotion();
    let raf = 0;
    let elapsed = 0;
    let lastT = performance.now();
    let lastRenderAt = 0;
    const v = new THREE.Vector3();
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const right = new THREE.Vector3();
    const tmpSph = new THREE.Spherical();
    const lastCam = new THREE.Matrix4();
    let lastW = 0;
    let lastH = 0;
    let lastZoom = 100;
    const onControlsChange = () => {
      R.dirty = true;
    };
    controls.addEventListener('change', onControlsChange);
    const idleStart = () => { idle.current.dragging = true; };
    const idleEnd = () => { idle.current.dragging = false; idle.current.since = performance.now(); };
    idleEnd();
    controls.addEventListener('start', idleStart);
    controls.addEventListener('end', idleEnd);
    let orbitAt = performance.now();
    R.dirty = true;

    const loop = () => {
      raf = 0;
      if (document.hidden) return; // visibilitychange에서 다시 시작
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastT) / 1000); // 화면 주사율과 무관한 속도
      lastT = now;
      elapsed += dt;
      const t = elapsed;

      // 카메라 버튼 이동 (부드럽게)
      const tw = R.camTween;
      if (tw) {
        const k = reduced ? 1 : Math.min(1, (now - tw.t0) / tw.dur);
        const e = 1 - Math.pow(1 - k, 3);
        tmpSph.set(
          THREE.MathUtils.lerp(tw.from.radius, tw.to.radius, e),
          THREE.MathUtils.lerp(tw.from.phi, tw.to.phi, e),
          THREE.MathUtils.lerp(tw.from.theta, tw.to.theta, e),
        );
        camera.position.setFromSpherical(tmpSph).add(controls.target);
        camera.lookAt(controls.target);
        if (k >= 1) R.camTween = undefined;
        R.dirty = true;
      }
      const motion = idle.current;
      if (!motion.enabled || motion.dragging || tw) motion.since = now;
      const idleMs = now - motion.since - motion.delay;
      const spinning = !reduced && idleMs > 0;
      if (!spinning || now - orbitAt >= 40) {
        controls.autoRotate = spinning;
        controls.autoRotateSpeed = 0.34 * Math.min(1, Math.max(0, idleMs / 1600));
        controls.update(Math.min(0.1, (now - orbitAt) / 1000));
        orbitAt = now;
      }

      // 타일 애니메이션 (점령: 위에서 떨어져 튕김, 포위 뒤집기: 한 바퀴 뒤집힘)
      let animating = false;
      for (const tr of R.tiles.values()) {
        if (!tr.anim) continue;
        const start = tr.group.userData.animStart as number;
        const dur = tr.anim === 'captured' ? 900 : 1000;
        const k = reduced ? 1 : Math.max(0, Math.min(1, (now - start) / dur));
        if (tr.anim === 'captured') {
          const drop = k < 0.45 ? 1 - Math.pow(k / 0.45, 2) : Math.abs(Math.sin(((k - 0.45) / 0.55) * Math.PI * 2)) * 0.18 * (1 - k);
          tr.group.position.y = tr.baseY + drop * 2.2;
        } else {
          tr.group.rotation.x = (1 - (1 - k) ** 3) * Math.PI * 2;
          tr.group.position.y = tr.baseY + Math.sin(k * Math.PI) * 0.6;
        }
        if (k >= 1) {
          tr.anim = null;
          tr.group.position.y = tr.baseY;
          tr.group.rotation.x = 0;
        } else animating = true;
      }
      if (animating) R.shadowDirty = true;

      const shadow = R.shadowDirty;
      const highPriority = R.dirty || shadow || animating || Boolean(tw);
      if (reduced && !highPriority) return;
      if (!highPriority && now - lastRenderAt < 42) return; // 대기 물결 연출 ~24fps 페이싱

      if (!reduced) {
        island.lagoonMat.uniforms.uTime.value = t;
        island.fallMat.uniforms.uTime.value = t;
        for (const m of island.mistPuffs) {
          const cyc = (t * 0.55 + m.phase) % 1;
          m.sprite.position.set(
            m.baseX + Math.sin(t * 1.1 + m.phase) * 0.14,
            m.baseY + cyc * 0.85,
            m.baseZ + Math.cos(t * 0.9 + m.phase) * 0.14,
          );
          m.sprite.scale.setScalar(m.baseScale * (0.78 + cyc * 0.65));
          (m.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(cyc * Math.PI) * 0.62;
        }
        for (const sh of island.floatingShards) {
          sh.mesh.position.y = sh.baseY + Math.sin(t * sh.speed + sh.phase) * sh.amp;
          sh.mesh.rotation.y += sh.spinY * 0.04;
        }
        for (const c of clouds) {
          c.a += c.speed * (highPriority ? dt : 0.042);
          c.g.position.set(Math.cos(c.a) * c.r, c.y + Math.sin(t * 0.35 + c.a) * 0.18, Math.sin(c.a) * c.r);
          c.g.rotation.y = -c.a + Math.PI / 2;
        }
        for (const d of R.animatedDecor) {
          if (d.kind === 'halo') {
            d.obj.rotation.z = t * 0.65;
            d.obj.position.y = d.baseY + Math.sin(t * 1.8) * 0.03;
          } else if (d.kind === 'boat') {
            d.obj.position.y = d.baseY + Math.sin(t * 2.1 + d.phase) * 0.03;
            d.obj.rotation.z = Math.sin(t * 1.7 + d.phase) * 0.08;
            d.obj.rotation.x = Math.cos(t * 1.3 + d.phase) * 0.05;
          } else if (d.kind === 'chest') {
            d.obj.position.y = d.baseY + Math.abs(Math.sin(t * 2.2 + d.phase)) * 0.06;
          } else if (d.kind === 'dome') {
            const mat = (d.obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
            mat.opacity = 0.24 + Math.sin(t * 3.0 + d.phase) * 0.07;
          }
        }
        for (const m of R.pulseMats) m.opacity = 0.55 + Math.sin(t * 4) * 0.3;
      }

      if (shadow) {
        renderer.shadowMap.needsUpdate = true;
        R.shadowDirty = animating;
      }
      renderer.render(scene, camera);
      lastRenderAt = now;
      R.dirty = false;

      // HTML 라벨 위치: 카메라·크기·타일이 바뀐 프레임에만
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;
      const camMoved = !lastCam.equals(camera.matrixWorld) || w !== lastW || h !== lastH;
      if (camMoved || animating || R.labelsDirty) {
        lastCam.copy(camera.matrixWorld);
        lastW = w;
        lastH = h;
        R.labelsDirty = false;
        right.setFromMatrixColumn(camera.matrixWorld, 0);
        for (const tr of R.tiles.values()) {
          const pin = R.pingEls.get(tr.key);
          if (pin) {
            tr.group.getWorldPosition(v);
            v.y += tr.top + 1.5;
            p0.copy(v).project(camera);
            const x = (p0.x * 0.5 + 0.5) * w;
            const y = (-p0.y * 0.5 + 0.5) * h;
            pin.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
            pin.style.visibility = p0.z < 1 ? 'visible' : 'hidden';
          }
          const el = R.labelEls.get(tr.key);
          const splash = inkEls.current.get(tr.key);
          if (!el && !splash) continue;
          tr.group.getWorldPosition(v);
          v.y += tr.top;
          p0.copy(v).project(camera);
          p1.copy(v).add(right).project(camera);
          const pxPerUnit = Math.abs(p1.x - p0.x) * (w / 2);
          const x = (p0.x * 0.5 + 0.5) * w;
          const y = (-p0.y * 0.5 + 0.5) * h + pxPerUnit * 0.42;
          if (splash) {
            splash.style.width = Math.max(54, pxPerUnit * 2.7) + 'px';
            splash.style.transform = `translate(${x}px, ${y - pxPerUnit * 0.42}px) translate(-50%, -50%)`;
            splash.style.visibility = p0.z < 1 ? 'visible' : 'hidden';
          }
          if (!el) continue;
          const fs = Math.max(13, Math.min(26, pxPerUnit * 0.34));
          el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
          el.style.fontSize = `${fs.toFixed(1)}px`;
          el.style.visibility = p0.z < 1 ? 'visible' : 'hidden';
        }
        const zp = Math.round((R.fitDistance / camera.position.distanceTo(controls.target)) * 100);
        if (zp !== lastZoom) {
          lastZoom = zp;
          setZoomPct(zp);
        }
      }
    };
    const onVisibility = () => {
      if (!document.hidden && !raf) {
        lastT = performance.now();
        R.dirty = true;
        loop();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    R.wake = () => {
      R.dirty = true;
    };

    // 실행 중 WebGL 컨텍스트를 잃으면 평면 보드로 돌아간다
    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      raf = 0;
      onWebGLError?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    loop();

    return () => {
      cancelAnimationFrame(raf);
      raf = -1;
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.removeEventListener('change', onControlsChange);
      controls.removeEventListener('start', idleStart);
      controls.removeEventListener('end', idleEnd);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      island.dispose();
      cloudPuffGeo.dispose();
      cloudMat.dispose();
      disposeGroup(tileLayer, false, R.matCache);
      R.tiles.clear();
      R.pickables = [];
      R.animatedDecor = [];
      R.matCache.forEach((m) => m.dispose());
      R.matCache.clear();
      R.textures.forEach((t) => t.dispose());
      R.textures.clear();
      R.surfaces.forEach((t) => {
        t.map.dispose();
        t.bump.dispose();
      });
      R.surfaces.clear();
      renderer.dispose();
      renderer.domElement.remove();
      R.renderer = undefined;
      R.scene = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radius, compact, lakeKey]);

  // ------------------------------------------------------------ 타일 층 (게임 상태가 바뀔 때마다)
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const stateKey = JSON.stringify([
    tiles.map((t) => [t.key, t.owner, t.base, t.shield, t.terrain, t.treasure]),
    teams.map((t) => t.id + t.main),
    highlightKeys,
    trapKeys,
    markers,
    anchorKeys,
    radius,
    compact,
    lakeKey,
  ]);
  const overlayKey = JSON.stringify([showLabels, pings, capturedKeys, flippedKeys, ink]);
  useEffect(() => {
    rt.current.labelsDirty = true;
    rt.current.dirty = true;
  }, [overlayKey]);
  const prevOwner = useRef(new Map<string, string | null>());
  const flippedKey = flippedKeys.join('|');
  const prevFlippedRef = useRef<Set<string>>(new Set(flippedKeys));
  useEffect(() => {
    const prev = prevFlippedRef.current;
    const next = new Set(flippedKeys);
    prevFlippedRef.current = next;
    const R = rt.current;
    if (R.tiles.size === 0 || next.size === 0) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const now = performance.now();
    let changed = false;
    for (const key of next) {
      if (prev.has(key)) continue;
      const tr = R.tiles.get(key);
      if (tr && tr.anim !== 'flipped') {
        tr.anim = 'flipped';
        tr.group.userData.animStart = now + Math.random() * 180;
        changed = true;
      }
    }
    if (changed) {
      R.shadowDirty = true;
      R.dirty = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flippedKey]);

  // 선택 칸 변경은 보드 전체를 다시 만들지 않고 선택 고리 visible과 높이만 즉시 토글한다
  useEffect(() => {
    const R = rt.current;
    if (R.tiles.size === 0) return;
    for (const tr of R.tiles.values()) {
      const isSel = tr.key === selectedKey;
      tr.selGroup.visible = isSel;
      const nextY = isSel ? 0.12 : 0;
      tr.baseY = nextY;
      if (!tr.anim) tr.group.position.y = nextY;
    }
    R.shadowDirty = true;
    R.labelsDirty = true;
    R.dirty = true;
  }, [selectedKey]);

  useEffect(() => {
    const R = rt.current;
    const layer = R.tileLayer;
    if (!layer) return;
    disposeGroup(layer, false, R.matCache);
    R.tiles.clear();
    R.pickables = [];
    R.pulseMats = [];
    R.animatedDecor = [];

    const tex = (url: string) => {
      let t = R.textures.get(url);
      if (!t) {
        t = R.loader.load(url, () => {
          R.shadowDirty = true;
        });
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        R.textures.set(url, t);
      }
      return t;
    };
    const genSurf = (id: string, make: () => SurfaceTex) => {
      let t = R.surfaces.get(id);
      if (!t) {
        t = make();
        R.surfaces.set(id, t);
      }
      return t;
    };
    const getMat = <T extends THREE.Material>(id: string, make: () => T): T => {
      let m = R.matCache.get(id) as T | undefined;
      if (!m) {
        m = make();
        R.matCache.set(id, m);
      }
      return m;
    };

    let groundTex = R.textures.get('ground-blob');
    if (!groundTex) {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 128;
      const cx = cv.getContext('2d');
      if (cx) {
        const g = cx.createRadialGradient(64, 64, 4, 64, 64, 62);
        g.addColorStop(0, 'rgba(15,23,42,0.62)');
        g.addColorStop(0.45, 'rgba(15,23,42,0.36)');
        g.addColorStop(1, 'rgba(15,23,42,0)');
        cx.fillStyle = g;
        cx.fillRect(0, 0, 128, 128);
      }
      groundTex = new THREE.CanvasTexture(cv);
      R.textures.set('ground-blob', groundTex);
    }
    const groundMat = getMat('ground-blob', () => new THREE.MeshBasicMaterial({ map: R.textures.get('ground-blob')!, transparent: true, depthWrite: false, opacity: 0.9 }));
    /** 칸 윗면(y)에 너비 w·깊이 d의 접지 그림자를 눕힌다. */
    const groundShadow = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, d = w * 0.62) => {
      const m = new THREE.Mesh(groundGeo, groundMat);
      m.scale.set(w, 1, d);
      m.position.set(x, y + 0.008, z);
      m.renderOrder = 2;
      parent.add(m);
      return m;
    };

    const highlight = new Set(highlightKeys);
    const traps = new Set(trapKeys);
    const anchors = new Set(anchorKeys);
    const markersByTile = new Map<string, typeof markers>();
    for (const mk of markers) {
      if (!markersByTile.has(mk.tileKey)) markersByTile.set(mk.tileKey, []);
      markersByTile.get(mk.tileKey)!.push(mk);
    }

    const prismGeo = new THREE.CylinderGeometry(TILE_R, TILE_R, 1, 6, 1);
    const bevelCollarGeo = new THREE.CylinderGeometry(TILE_R * 0.94, TILE_R * 0.985, 0.042, 6, 1);
    // 팀 칸용 테두리: 뚜껑 없는 띠. 뚜껑이 있으면 칠한 윗면(팀 색·무늬)을 덮어서
    // 팀 칸이 테두리 색(진한 border)으로만 보였다. 그래서 골드는 갈색, 에메랄드는 짙은 숲색이 됐다.
    const bevelRimGeo = new THREE.CylinderGeometry(TILE_R * 0.94, TILE_R * 0.985, 0.042, 6, 1, true);
    const ringSel = hexRingGeometry(TILE_R * 1.02, TILE_R * 0.8);
    const ringSelInner = hexRingGeometry(TILE_R * 0.98, TILE_R * 0.86);
    const ringLegal = hexRingGeometry(TILE_R * 0.92, TILE_R * 0.78);
    const ringAnchor = hexRingGeometry(TILE_R * 1.04, TILE_R * 0.86);
    const marblePlinthGeo = new THREE.CylinderGeometry(TILE_R * 0.68, TILE_R * 0.74, 0.08, 6);
    const goldTrimGeo = new THREE.CylinderGeometry(TILE_R * 0.52, TILE_R * 0.58, 0.06, 6);
    const crystalSpireGeo = new THREE.OctahedronGeometry(0.16, 0);
    const pierGeo = new THREE.BoxGeometry(0.46, 0.06, 0.22);
    const boatHullGeo = new THREE.BoxGeometry(0.32, 0.09, 0.15);
    const boatMastGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.34, 6);
    const boatSailGeo = new THREE.ConeGeometry(0.14, 0.28, 3);
    const pillarGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.44, 6);
    const bushGeo = new THREE.DodecahedronGeometry(0.13, 0);
    const domeGeo = new THREE.SphereGeometry(TILE_R * 0.84, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const trapRingGeo = hexRingGeometry(TILE_R * 0.86, TILE_R * 0.56);
    const haloGeo = new THREE.TorusGeometry(TILE_R * 0.72, 0.032, 8, 36);
    // 접지 그림자: 세워 둔 그림(스프라이트) 밑에 눕히는 흐린 타원. 그림이 칸 위에 앉아 보이게 한다.
    const groundGeo = new THREE.PlaneGeometry(1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    layer.userData.geos = [
      groundGeo,
      prismGeo,
      bevelCollarGeo,
      ringSel,
      ringSelInner,
      ringLegal,
      ringAnchor,
      marblePlinthGeo,
      goldTrimGeo,
      crystalSpireGeo,
      pierGeo,
      boatHullGeo,
      boatMastGeo,
      boatSailGeo,
      pillarGeo,
      bushGeo,
      domeGeo,
      trapRingGeo,
      haloGeo,
    ];

    // 공유 재질 (R.matCache로 보드 갱신마다 재생성하지 않는다)
    const goldTrimMat = getMat('decor-gold-trim', () => new THREE.MeshStandardMaterial({ color: '#F59E0B', emissive: '#D97706', emissiveIntensity: 0.22, roughness: 0.3, metalness: 0.65 }));
    const haloMat = getMat('decor-halo', () => new THREE.MeshStandardMaterial({ color: '#FDE047', emissive: '#F59E0B', emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.7, transparent: true, opacity: 0.85 }));
    const crystalMat = getMat('decor-crystal', () => new THREE.MeshStandardMaterial({ color: '#7DD3FC', emissive: '#0EA5E9', emissiveIntensity: 0.42, roughness: 0.16, metalness: 0.2, transparent: true, opacity: 0.9 }));
    const woodMat = getMat('decor-wood', () => new THREE.MeshStandardMaterial({ color: '#8B5A2B', roughness: 0.88 }));
    const sailMat = getMat('decor-sail', () => new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.75 }));
    const stoneMat = getMat('decor-stone', () => new THREE.MeshStandardMaterial({ color: '#E8D5B0', roughness: 0.72 }));
    const mossMat = getMat('decor-moss', () => new THREE.MeshStandardMaterial({ color: '#7E8799', roughness: 0.86, flatShading: true }));
    const bushMat = getMat('decor-bush', () => new THREE.MeshStandardMaterial({ color: '#5DA644', roughness: 0.85, flatShading: true }));
    // 풍경 소품 (작은 숲·언덕·풀꽃·강)
    const biomes = computeBiomes(tiles, lakeKey ? lakeKey.split('|') : []);
    const treeTrunkGeo = new THREE.CylinderGeometry(0.022, 0.03, 0.1, 6);
    const pineGeo = new THREE.ConeGeometry(0.1, 0.18, 7);
    const crownGeo = new THREE.DodecahedronGeometry(0.1, 0);
    const hillGeo = new THREE.ConeGeometry(0.3, 0.26, 7, 1);
    hillGeo.translate(0, 0.13, 0);
    const hillCapGeo = new THREE.ConeGeometry(0.135, 0.1, 7, 1);
    hillCapGeo.translate(0, 0.04, 0);
    const flowerSmallGeo = new THREE.OctahedronGeometry(0.035, 0);
    // 강 조각: 1024px 그림 안 육각형 외접 반지름 500px → 칸 반지름에 맞춘 판 크기
    const riverPlaneGeo = new THREE.PlaneGeometry((1024 / 500) * TILE_R, (1024 / 500) * TILE_R);
    riverPlaneGeo.rotateX(-Math.PI / 2);
    const fallStripGeo = new THREE.PlaneGeometry(0.29, 1);
    layer.userData.geos.push(treeTrunkGeo, pineGeo, crownGeo, hillGeo, hillCapGeo, flowerSmallGeo, riverPlaneGeo, fallStripGeo);
    const treeTrunkMat = getMat('decor-tree-trunk', () => new THREE.MeshStandardMaterial({ color: '#7A5436', roughness: 0.9 }));
    const pineMat = getMat('decor-pine', () => new THREE.MeshStandardMaterial({ color: '#2F7D4F', roughness: 0.82, flatShading: true }));
    const leafMat = getMat('decor-leaf', () => new THREE.MeshStandardMaterial({ color: '#4C9A45', roughness: 0.82, flatShading: true }));
    const leafLightMat = getMat('decor-leaf-light', () => new THREE.MeshStandardMaterial({ color: '#76B852', roughness: 0.82, flatShading: true }));
    const hillMat = getMat('decor-hill', () => new THREE.MeshStandardMaterial({ color: '#7FA24A', roughness: 0.9, flatShading: true }));
    const hillRockMat = getMat('decor-hill-rock', () => new THREE.MeshStandardMaterial({ color: '#B59A6E', roughness: 0.9, flatShading: true }));
    const flowerWhiteMat = getMat('decor-flower-w', () => new THREE.MeshStandardMaterial({ color: '#FFFBEB', roughness: 0.6 }));
    const flowerYellowMat = getMat('decor-flower-y', () => new THREE.MeshStandardMaterial({ color: '#FCD34D', roughness: 0.6 }));
    const riverFallMat = getMat('decor-river-fall', () =>
      new THREE.MeshStandardMaterial({ color: '#BFE9FA', emissive: '#38BDF8', emissiveIntensity: 0.25, roughness: 0.2, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    const trapRingMat = getMat('ring-trap', () => new THREE.MeshBasicMaterial({ color: '#312E81', transparent: true, opacity: 0.55, depthWrite: false }));
    const anchorRingMat = getMat('ring-anchor', () => new THREE.MeshBasicMaterial({ color: '#1E293B', transparent: true, opacity: 1, depthWrite: false }));
    const legalRingMat = getMat('ring-legal', () => new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.8, depthWrite: false }));
    const selWhiteMat = getMat('ring-sel-white', () => new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 1, depthWrite: false }));
    const selDarkMat = getMat('ring-sel-dark', () => new THREE.MeshBasicMaterial({ color: '#1E293B', transparent: true, opacity: 1, depthWrite: false }));
    R.pulseMats.push(legalRingMat);

    const now = performance.now();
    const captured = new Set(capturedKeys);
    const flipped = new Set(flippedKeys);
    const activeSel = selectedKeyRef.current;

    for (const t of tiles) {
      const { x, z } = axialToWorld(t.q, t.r);
      const owner = t.owner ? teamById.get(t.owner) : undefined;
      const bio = biomes.get(t.key);
      const height = t.base ? BASE_HEIGHT : bio ? BIOME_HEIGHT[bio.biome] : TERRAIN_HEIGHT[t.terrain] ?? 0.3;
      const bottom = -0.25;
      const g = new THREE.Group();
      const isSelected = activeSel === t.key;
      g.position.set(x, isSelected ? 0.12 : 0, z);

      // 윗면·옆면 재질 캐싱 (팀/지형별 한 번만 생성)
      const look = owner ? team3d(owner) : null;
      const topKey = owner ? `team-${owner.id}-${look!.top}` : bio ? `biome-${bio.biome}` : `terrain-${t.terrain}`;
      const top = owner
        ? genSurf(topKey, () => paintedTopTexture(look!.top, look!.rim, PATTERN_BY_TEAM[owner.id]))
        : bio
          ? genSurf(topKey, () => biomeTopTexture(bio.biome))
          : genSurf(topKey, () => terrainTopTexture(t.terrain, TERRAIN_TOP[t.terrain] ?? '#A7DB7A'));
      const lipColor = owner ? look!.top : bio ? BIOME_LIP[bio.biome] : t.terrain === 'MEADOW' ? '#6FAE4A' : t.terrain === 'CRYSTAL' ? '#9DB8E8' : '#B49A74';
      const sideKey = `side-${lipColor}-${owner ? 1 : 0}`;
      const side = genSurf(sideKey, () => tileSideTexture(lipColor, Boolean(owner)));

      const sideMat = getMat(`mat-${sideKey}`, () => new THREE.MeshStandardMaterial({ map: side.map, bumpMap: side.bump, bumpScale: 2, roughness: 0.88 }));
      const bottomMat = getMat(`mat-bot-${sideKey}`, () => new THREE.MeshStandardMaterial({ map: side.map, roughness: 0.95 }));
      const topMat = getMat(`mat-top-${topKey}-${t.terrain}-${owner ? 1 : 0}`, () =>
        new THREE.MeshStandardMaterial({
          map: top.map,
          bumpMap: top.bump,
          bumpScale: owner ? 1.4 : 2.4,
          emissive: look?.top ?? '#000000',
          emissiveIntensity: 0.17,
          roughness: t.terrain === 'CRYSTAL' ? 0.32 : owner ? 0.56 : 0.82,
          metalness: t.terrain === 'CAPITAL' && !owner ? 0.18 : 0.02,
        }),
      );
      const body = new THREE.Mesh(prismGeo, [sideMat, topMat, bottomMat]);
      body.scale.y = height - bottom;
      body.position.y = (height + bottom) / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData.tileKey = t.key;
      g.add(body);
      R.pickables.push(body);

      // 입체 보드피스 느낌을 살리는 상단 베벨 칼라 (테두리 림)
      const collarColor = owner ? look!.rim : t.terrain === 'CAPITAL' ? '#D97706' : t.terrain === 'CRYSTAL' ? '#60A5FA' : bio?.biome === 'HIGHLAND' ? '#A89A6A' : bio?.biome === 'FOREST' ? '#4F7F3A' : '#7C9B5A';
      const collarMat = getMat(`mat-collar-${collarColor}-${t.terrain === 'CAPITAL' ? 1 : 0}`, () =>
        new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.55, metalness: t.terrain === 'CAPITAL' ? 0.35 : 0.08 }),
      );
      const collar = new THREE.Mesh(owner ? bevelRimGeo : bevelCollarGeo, collarMat);
      collar.position.y = height - 0.015;
      collar.receiveShadow = true;
      g.add(collar);
      if (owner && look) {
        // A high-contrast enamel band keeps the player colour legible in shadow.
        const band = new THREE.Mesh(ringSelInner, getMat('owner-' + owner.id, () =>
          new THREE.MeshBasicMaterial({ color: look.top, side: THREE.DoubleSide, toneMapped: false })));
        band.position.y = height + 0.012;
        g.add(band);
      }

      // 지형별 입체 3D 미니어처 디테일 (공유 지오메트리·재질 재사용)
      if (t.terrain === 'CAPITAL') {
        const plinthColor = owner ? owner.border : '#1E293B';
        const plinthMat = getMat(`mat-plinth-${plinthColor}`, () =>
          new THREE.MeshStandardMaterial({ color: plinthColor, roughness: 0.42, metalness: 0.25 }),
        );
        const marblePlinth = new THREE.Mesh(marblePlinthGeo, plinthMat);
        marblePlinth.position.y = height + 0.04;
        marblePlinth.castShadow = true;
        marblePlinth.receiveShadow = true;
        g.add(marblePlinth);

        const goldTrim = new THREE.Mesh(goldTrimGeo, goldTrimMat);
        goldTrim.position.y = height + 0.11;
        g.add(goldTrim);

        // 회전하는 황금 왕관 후광 링
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.y = height + 0.24;
        g.add(halo);
        R.animatedDecor.push({ obj: halo, kind: 'halo', baseY: height + 0.24, phase: 0 });
      } else if (t.terrain === 'CRYSTAL') {
        const angles = [0.6, 2.5, 4.3];
        angles.forEach((ang, idx) => {
          const spire = new THREE.Mesh(crystalSpireGeo, crystalMat);
          const sc = 0.75 + (idx === 0 ? 0.35 : idx * 0.1);
          spire.scale.set(sc * 0.75, sc * 2.1, sc * 0.75);
          spire.position.set(Math.cos(ang) * 0.56, height + 0.16 * sc, Math.sin(ang) * 0.56);
          spire.rotation.set(Math.sin(ang) * 0.22, ang, -Math.cos(ang) * 0.22);
          spire.castShadow = true;
          g.add(spire);
        });
      } else if (t.terrain === 'HARBOR') {
        const pier = new THREE.Mesh(pierGeo, woodMat);
        pier.position.set(0.42, height + 0.03, 0.36);
        pier.rotation.y = -0.5;
        g.add(pier);

        const boat = new THREE.Group();
        boat.add(new THREE.Mesh(boatHullGeo, woodMat));
        const mast = new THREE.Mesh(boatMastGeo, woodMat);
        mast.position.y = 0.18;
        boat.add(mast);
        const sail = new THREE.Mesh(boatSailGeo, sailMat);
        sail.position.set(0.04, 0.2, 0);
        sail.rotation.y = Math.PI / 4;
        boat.add(sail);
        const boatY = height + 0.08;
        boat.position.set(-0.46, boatY, 0.42);
        boat.rotation.y = hash01(t.q, t.r, 41) * Math.PI * 2;
        g.add(boat);
        R.animatedDecor.push({ obj: boat, kind: 'boat', baseY: boatY, phase: t.q * 1.3 + t.r });
      } else if (t.terrain === 'LANDMARK') {
        for (const sideSign of [-1, 1]) {
          const p = new THREE.Mesh(pillarGeo, stoneMat);
          p.position.set(sideSign * 0.54, height + 0.22, -0.34);
          p.castShadow = true;
          g.add(p);
        }
      } else if (t.terrain === 'FOG_RUINS') {
        for (let mi = 0; mi < 2; mi++) {
          const ob = new THREE.Mesh(pillarGeo, mossMat);
          ob.scale.set(1.05, 0.8 + mi * 0.35, 1.05);
          ob.position.set(mi === 0 ? -0.52 : 0.52, height + 0.16, mi === 0 ? -0.26 : 0.24);
          ob.rotation.z = mi === 0 ? 0.12 : -0.15;
          ob.castShadow = true;
          g.add(ob);
        }
      } else if (bio) {
        // 풍경 소품: 작게, 칸 가장자리 쪽에 모아 가운데(표식·배지 자리)를 비운다.
        // 팀이 칠한 칸에도 숲·언덕은 남긴다 (땅 모양은 그대로, 색만 바뀐다).
        const side = bio.jitter * Math.PI * 2;
        if (bio.river.length) {
          // 강 칸은 물길이 잘 보이게 소품을 두지 않는다
        } else if (bio.biome === 'FOREST') {
          // 팀 칸에는 나무를 1그루만 두어 칠한 색이 넓게 보이게 한다
          const n = owner ? 1 : 5;
          for (let k = 0; k < n; k++) {
            const ang = side + (k - (n - 1) / 2) * 0.62;
            const dist = 0.5 + hash01(t.q + k, t.r, 61) * 0.2;
            const s2 = 1.25 + hash01(t.q, t.r + k, 62) * 0.6;
            const pine = (k + Math.floor(bio.jitter * 10)) % 2 === 0;
            const tr = new THREE.Group();
            const trunk = new THREE.Mesh(treeTrunkGeo, treeTrunkMat);
            trunk.position.y = 0.05;
            tr.add(trunk);
            if (pine) {
              const c1 = new THREE.Mesh(pineGeo, pineMat);
              c1.position.y = 0.17;
              const c2 = new THREE.Mesh(pineGeo, pineMat);
              c2.scale.setScalar(0.72);
              c2.position.y = 0.26;
              tr.add(c1, c2);
            } else {
              const crown = new THREE.Mesh(crownGeo, k % 3 === 0 ? leafLightMat : leafMat);
              crown.position.y = 0.19;
              tr.add(crown);
            }
            tr.scale.setScalar(s2);
            tr.position.set(Math.cos(ang) * dist, height, Math.sin(ang) * dist);
            tr.rotation.y = hash01(t.q, t.r, 63 + k) * Math.PI;
            tr.traverse((o) => {
              if ((o as THREE.Mesh).isMesh) o.castShadow = true;
            });
            g.add(tr);
          }
        } else if (bio.biome === 'HIGHLAND') {
          const n = owner ? 1 : 2;
          for (let k = 0; k < n; k++) {
            const ang = side + k * 0.95;
            const dist = 0.36 + k * 0.16;
            const hill = new THREE.Mesh(hillGeo, owner ? hillRockMat : hillMat);
            const hs = k === 0 ? 1.35 : 0.95;
            hill.scale.set(hs, hs * (0.9 + bio.jitter * 0.3), hs);
            hill.position.set(Math.cos(ang) * dist, height, Math.sin(ang) * dist);
            hill.rotation.y = bio.jitter * 3;
            hill.castShadow = true;
            hill.receiveShadow = true;
            g.add(hill);
            const cap = new THREE.Mesh(hillCapGeo, hillRockMat);
            cap.scale.copy(hill.scale);
            cap.position.copy(hill.position);
            cap.position.y += 0.17 * hill.scale.y;
            cap.rotation.y = hill.rotation.y;
            g.add(cap);
          }
          if (!owner) {
            const rk = new THREE.Mesh(bushGeo, hillRockMat);
            rk.scale.set(0.8, 0.55, 0.7);
            rk.position.set(Math.cos(side + 2.6) * 0.58, height + 0.03, Math.sin(side + 2.6) * 0.58);
            g.add(rk);
          }
        } else if (!owner) {
          // 평지: 작은 풀꽃 몇 송이만
          for (let k = 0; k < 4; k++) {
            const ang = side + k * 1.4;
            const dist = 0.38 + hash01(t.q + k, t.r, 71) * 0.3;
            const fl = new THREE.Mesh(flowerSmallGeo, k % 2 ? flowerWhiteMat : flowerYellowMat);
            fl.position.set(Math.cos(ang) * dist, height + 0.03, Math.sin(ang) * dist);
            g.add(fl);
          }
          // 평지 10칸 중 약 3칸에만 예전 나무 그림을 작게 칸 구석에 세운다 (2D와 같은 칸)
          if (bio.jitter < 0.3 && !bio.river.length) {
            const url = atlasAsset('terrain-meadow');
            const tMat = getMat(`sp-${url}`, () => new THREE.SpriteMaterial({ map: tex(url), transparent: true, alphaTest: 0.08 }));
            const ts = new THREE.Sprite(tMat);
            ts.scale.set(0.82, 0.82, 1);
            ts.center.set(0.5, 0.16);
            ts.position.set(Math.cos(side) * 0.42, height, Math.sin(side) * 0.42);
            ts.renderOrder = 3;
            g.add(ts);
            groundShadow(g, Math.cos(side) * 0.42, height, Math.sin(side) * 0.42 + 0.02, 0.5);
          } else if (bio.jitter < 0.5) {
            const b = new THREE.Mesh(bushGeo, bushMat);
            b.scale.setScalar(0.6);
            b.position.set(Math.cos(side + 3) * 0.6, height + 0.05, Math.sin(side + 3) * 0.6);
            g.add(b);
          }
        }
        // 강: 칸 위에 물길 띠, 낮은 칸·물로 넘어가는 변에는 작은 폭포
        if (bio.river.length) {
          // 미리 만든 강 조각 그림을 칸 윗면에 눕혀 60도 단위로 돌린다 (2D와 같은 그림)
          const piece = riverPiece(bio);
          if (piece) {
            const url = atlasAsset(`river-${piece.kind}` as const);
            const rMat = getMat(`river-piece-${url}`, () =>
              new THREE.MeshStandardMaterial({
                map: tex(url),
                transparent: true,
                alphaTest: 0.04,
                roughness: 0.35,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2,
              }),
            );
            const rv = new THREE.Mesh(riverPlaneGeo, rMat);
            rv.rotation.y = (piece.rot * Math.PI) / 3;
            rv.position.y = height + 0.006;
            rv.renderOrder = 1;
            rv.receiveShadow = true;
            g.add(rv);
          }
          for (const d of bio.river) {
            const [dq, dr] = HEX_DIRS[d];
            const nKey = `${t.q + dq},${t.r + dr}`;
            const nInfo = biomes.get(nKey);
            const lower = d === bio.mouth ? WATER_Y : nInfo ? BIOME_HEIGHT[nInfo.biome] : height;
            if (lower >= height - 0.01) continue;
            const ex = SQ3 * (dq + dr / 2) * 0.5;
            const ez = 1.5 * dr * 0.5;
            const drop = height - lower;
            const fall = new THREE.Mesh(fallStripGeo, riverFallMat);
            fall.scale.set(1, drop, 1);
            fall.position.set(ex * (d === bio.mouth ? 1.03 : 1.0), lower + drop / 2, ez * (d === bio.mouth ? 1.03 : 1.0));
            fall.lookAt(fall.position.x + ex, fall.position.y, fall.position.z + ez);
            fall.renderOrder = 1;
            g.add(fall);
          }
        }
      }

      // 3D 방어 코팅 에너지 돔 & 먹물 함정 소용돌이 고리
      if (t.shield) {
        // 돔은 개별 위상으로 opacity를 호흡시키므로 타일마다 고유 재질 사용
        const dome = new THREE.Mesh(
          domeGeo,
          new THREE.MeshStandardMaterial({
            color: '#38BDF8',
            emissive: '#0EA5E9',
            emissiveIntensity: 0.4,
            roughness: 0.15,
            metalness: 0.1,
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
          }),
        );
        dome.position.y = height + 0.01;
        dome.renderOrder = 4;
        g.add(dome);
        R.animatedDecor.push({ obj: dome, kind: 'dome', baseY: height + 0.01, phase: t.q + t.r });
      }
      // 보물 상자 (랜덤 배치 아이템): 금속 띠 두른 나무 상자 + 위에 떠 있는 물음표
      if (t.treasure) {
        const chest = new THREE.Group();
        // 나노바나나 보물 상자 그림 (2026-12-10 교체: 예전 상자 도형은 어설프다는 의견)
        const chestUrl = atlasAsset('item-treasure');
        const chestMat = getMat(`sp-${chestUrl}`, () => new THREE.SpriteMaterial({ map: tex(chestUrl), transparent: true, alphaTest: 0.08, depthTest: false, depthWrite: false, toneMapped: false }));
        const chestSp = new THREE.Sprite(chestMat);
        chestSp.scale.set(1.05, 1.05, 1);
        chestSp.center.set(0.5, 0.16);
        chestSp.renderOrder = 15;
        chest.add(chestSp);
        let qTex = R.textures.get('treasure-q');
        if (!qTex) {
          const cv = document.createElement('canvas');
          cv.width = 128;
          cv.height = 128;
          const cx = cv.getContext('2d');
          if (cx) {
            cx.fillStyle = '#FFFBEB';
            cx.beginPath();
            cx.arc(64, 64, 54, 0, Math.PI * 2);
            cx.fill();
            cx.lineWidth = 10;
            cx.strokeStyle = '#B45309';
            cx.stroke();
            cx.fillStyle = '#B45309';
            cx.font = '900 80px system-ui, sans-serif';
            cx.textAlign = 'center';
            cx.textBaseline = 'middle';
            cx.fillText('?', 64, 70);
          }
          qTex = new THREE.CanvasTexture(cv);
          qTex.colorSpace = THREE.SRGBColorSpace;
          R.textures.set('treasure-q', qTex);
        }
        const qMat = getMat('sp-treasure-q2', () => new THREE.SpriteMaterial({ map: R.textures.get('treasure-q')!, transparent: true, depthTest: false }));
        const q = new THREE.Sprite(qMat);
        q.scale.set(0.2, 0.2, 1);
        q.position.set(0.34, 0.82, 0);
        q.renderOrder = 16;
        chest.add(q);
        chest.position.set(0, height + 0.18, 0);
        g.add(chest);
        groundShadow(g, 0, height, 0, 0.78);
        // 상자는 칸 위에 그대로 앉아 있고, 물음표만 살짝 떠다닌다.
        R.animatedDecor.push({ obj: q, kind: 'chest', baseY: q.position.y, phase: t.q * 0.7 + t.r });
      }
      if (traps.has(t.key)) {
        const trapRing = new THREE.Mesh(trapRingGeo, trapRingMat);
        trapRing.position.y = height + 0.025;
        trapRing.renderOrder = 3;
        g.add(trapRing);
      }

      if (anchors.has(t.key)) {
        const m = new THREE.Mesh(ringAnchor, anchorRingMat);
        m.position.y = height + 0.012;
        m.renderOrder = 2;
        g.add(m);
      }
      if (highlight.has(t.key)) {
        const m = new THREE.Mesh(ringLegal, legalRingMat);
        m.position.y = height + 0.014;
        m.renderOrder = 2;
        g.add(m);
      }

      // 선택 고리 (selectedKey가 바뀌어도 보드 재생성 없이 visible만 토글)
      const selGroup = new THREE.Group();
      const sOuter = new THREE.Mesh(ringSel, selWhiteMat);
      sOuter.position.y = height + 0.016;
      sOuter.renderOrder = 2;
      const sInner = new THREE.Mesh(ringSelInner, selDarkMat);
      sInner.position.y = height + 0.018;
      sInner.renderOrder = 2;
      selGroup.add(sOuter, sInner);
      selGroup.visible = isSelected;
      g.add(selGroup);

      // 지형 모형 / 본부 스프라이트 (URL별 SpriteMaterial 캐싱)
      const img = t.base && t.owner ? hqAsset(t.owner) : bio ? null : terrainAsset(t.terrain);
      if (img) {
        const spMat = getMat(`sp-${img}`, () => new THREE.SpriteMaterial({ map: tex(img), transparent: true, alphaTest: 0.08 }));
        const sp = new THREE.Sprite(spMat);
        const size = t.base || t.terrain === 'CAPITAL' ? 1.95 : owner ? 1.35 : 1.7;
        sp.scale.set(size, size, 1);
        sp.center.set(0.5, 0.16);
        sp.position.set(0, height + (t.terrain === 'CAPITAL' ? 0.1 : 0), -0.12);
        sp.renderOrder = 3;
        g.add(sp);
        if (t.terrain !== 'CAPITAL') groundShadow(g, 0, height, -0.1, size * 0.54, size * 0.3);
      }
      const small = (url: string, dx: number, dz: number, s = 0.62) => {
        const spMat = getMat(`sp-sm-${url}`, () => new THREE.SpriteMaterial({ map: tex(url), transparent: true, alphaTest: 0.08, depthTest: false }));
        const sp = new THREE.Sprite(spMat);
        sp.scale.set(s, s, 1);
        sp.center.set(0.5, 0.06);
        sp.position.set(dx, height + 0.01, dz);
        sp.renderOrder = 5;
        g.add(sp);
        groundShadow(g, dx, height, dz + 0.02, s * 0.7);
      };
      if (t.shield) small(atlasAsset('action-shield'), 0.5, 0.1);
      if (traps.has(t.key)) small(atlasAsset('action-ink-trap'), -0.5, 0.1);
      (markersByTile.get(t.key) ?? []).slice(0, 4).forEach((mk, i) => {
        const url = mk.kind === 'CAPTURE' ? emblemAsset(mk.teamId) : atlasAsset(mk.kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap');
        small(url, -0.45 + i * 0.3, 0.45, 0.46);
      });

      layer.add(g);
      const tr: TileRuntime = { key: t.key, group: g, body, selGroup, top: height, baseY: g.position.y, label: t.label, anim: null };
      // 이번 리빌에서 주인이 바뀐 칸만 애니메이션 (같은 리빌을 다시 그려도 반복하지 않는다)
      const before = prevOwner.current.get(t.key);
      const changed = prevOwner.current.size > 0 && before !== undefined && before !== t.owner;
      if (changed && captured.has(t.key)) tr.anim = 'captured';
      else if (changed && flipped.has(t.key)) tr.anim = 'flipped';
      if (tr.anim) g.userData.animStart = now + Math.random() * 180;
      R.tiles.set(t.key, tr);
    }
    prevOwner.current = new Map(tiles.map((t) => [t.key, t.owner]));
    R.shadowDirty = true;
    R.labelsDirty = true;
    R.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey]);

  // ------------------------------------------------------------ 카메라 버튼
  const tweenTo = (mut: (s: THREE.Spherical) => void) => {
    const R = rt.current;
    if (!R.camera || !R.controls) return;
    const from = new THREE.Spherical().setFromVector3(R.camera.position.clone().sub(R.controls.target));
    const to = from.clone();
    mut(to);
    to.phi = THREE.MathUtils.clamp(to.phi, MIN_POLAR, MAX_POLAR);
    to.radius = THREE.MathUtils.clamp(to.radius, R.controls.minDistance, R.controls.maxDistance);
    R.camTween = { from, to, t0: performance.now(), dur: 520 };
  };
  const zoomBy = (f: number) => tweenTo((s) => (s.radius /= f));
  const rotateBy = (deg: number) => tweenTo((s) => (s.theta += THREE.MathUtils.degToRad(deg)));
  const reset = () => {
    const R = rt.current;
    if (!R.controls) return;
    R.controls.target.copy(R.target);
    tweenTo((s) => {
      s.radius = R.fitDistance;
      s.phi = START_POLAR;
      s.theta = Math.round(s.theta / (Math.PI * 2)) * Math.PI * 2 + THREE.MathUtils.degToRad(initialRotation);
    });
  };
  const topView = () => tweenTo((s) => (s.phi = MIN_POLAR));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoomBy(1.2);
    else if (e.key === '-') zoomBy(1 / 1.2);
    else if (e.key === 'ArrowLeft') rotateBy(-30);
    else if (e.key === 'ArrowRight') rotateBy(30);
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={hostRef}
      className={`atlas-board atlas-island ${compact ? 'is-compact' : ''} ${onTileClick ? 'is-clickable' : ''} ${className ?? ''}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDownCapture={() => { idle.current.since = performance.now(); }}
      onKeyDownCapture={() => { idle.current.since = performance.now(); }}
      role="application"
      aria-label="떠 있는 섬 3D 보드. 끌어서 돌리기, 휠로 확대, 오른쪽 버튼으로 끌어 이동"
    >
      <div className="atlas-island-sky" aria-hidden />
      <div ref={labelLayerRef} className="atlas-island-labels" aria-hidden>
        {ink.map(effect => (
          <div key={effect.key} className="atlas-ink-pin" ref={el => {
            if (el) inkEls.current.set(effect.key, el);
            else inkEls.current.delete(effect.key);
          }}><PaintBurst ink={effect} /></div>
        ))}
        {tiles.map((t) => {
          const change = flippedKeys.includes(t.key) ? 'is-flipped' : capturedKeys.includes(t.key) ? 'is-captured' : '';
          if (!showLabels && !change) return null;
          const owner = t.owner ? teamById.get(t.owner) : null;
          return (
            <span
              key={t.key}
              ref={(el) => {
                if (el) rt.current.labelEls.set(t.key, el);
                else rt.current.labelEls.delete(t.key);
              }}
              className={`atlas-island-label ${change} ${selectedKey === t.key ? 'is-selected' : ''}`} style={owner ? { borderColor: owner.border } : undefined}>
              {t.label}
            </span>
          );
        })}
        {Object.entries(
          pings.reduce<Record<string, typeof pings>>((m, p) => ({ ...m, [p.tileKey]: [...(m[p.tileKey] ?? []), p] }), {}),
        ).map(([key, list]) => (
          <span
            key={`ping-${key}`}
            ref={(el) => {
              if (el) rt.current.pingEls.set(key, el);
              else rt.current.pingEls.delete(key);
            }}
            className="atlas-island-ping"
          >
            {list.slice(0, 2).map((p, i) => (
              <b key={i} style={{ borderColor: p.color }}><TargetIcon size={13} color={p.color} /> {p.text}</b>
            ))}
          </span>
        ))}
      </div>
      {/* 화면 낭독기용 타일 목록 */}
      <ul className="atlas-sr-only">
        {tiles.map((t) => (
          <li key={t.key}>
            {onTileClick ? (
              <button type="button" onClick={() => onTileClick(t.key)}>
                {t.label} {t.owner ? teamById.get(t.owner)?.name : '중립'}
              </button>
            ) : (
              `${t.label} ${t.owner ? teamById.get(t.owner)?.name : '중립'}`
            )}
          </li>
        ))}
      </ul>

      <BoardToolDrawer compact={compact} label="보드 보기 도구">
      <div className="atlas-cam" role="toolbar" aria-label="보드 보기 조절">
        <button type="button" onClick={() => zoomBy(1.2)} aria-label="확대">＋</button>
        <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="축소">－</button>
        <span className="atlas-cam-sep" />
        {!onTileClick && !prefersReducedMotion() && <button type="button" className={'atlas-cam-coord' + (orbit ? ' is-on' : '')}
          aria-pressed={orbit} onClick={() => setOrbit(!orbit)}>자동 회전</button>}
        <button type="button" onClick={() => rotateBy(-30)} aria-label="왼쪽으로 30도 돌리기">⟲</button>
        <button type="button" onClick={() => rotateBy(30)} aria-label="오른쪽으로 30도 돌리기">⟳</button>
        <button type="button" onClick={topView} aria-label="위에서 내려다보기">위</button>
        <button type="button" onClick={reset} aria-label="처음 보기로 맞춤">맞춤</button>
        {onToggleLabels && (
          <button type="button" className={`atlas-cam-coord ${showLabels ? 'is-on' : ''}`} onClick={onToggleLabels} aria-pressed={showLabels} aria-label={`좌표 ${showLabels ? '끄기' : '켜기'}`}>
            좌표 {showLabels ? 'ON' : 'OFF'}
          </button>
        )}
        {onSwitchTo2D && (
          <>
            <span className="atlas-cam-sep" />
            <button type="button" onClick={onSwitchTo2D} aria-label="평면 지도로 보기">평면</button>
          </>
        )}
        {!compact && <span className="atlas-cam-zoom">{zoomPct}%</span>}
      </div>
      </BoardToolDrawer>
    </div>
  );
};

function disposeGroup(
  g: THREE.Group,
  disposeTextures = false,
  sharedMats?: Map<string, THREE.Material>,
) {
  const geos = (g.userData.geos as THREE.BufferGeometry[] | undefined) ?? [];
  const sharedSet = sharedMats ? new Set(sharedMats.values()) : null;
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh || (o as THREE.Sprite).isSprite) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if (!m || sharedSet?.has(m)) return;
        if (disposeTextures) (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
      if (mesh.isMesh && !geos.includes(mesh.geometry)) mesh.geometry.dispose();
    }
  });
  geos.forEach((geo) => geo.dispose());
  g.clear();
}

export default AtlasIsland3D;
