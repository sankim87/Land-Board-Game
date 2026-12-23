import { PaintBurst } from './PaintBurst.js';
// ============================================================================
// 컬러 아틀라스 3D 보드: 하늘에 떠 있는 섬 디오라마 (San 선택 시안 B, 2026-12-09).
// - 게임 타일(반경 R)은 높이가 다른 육각 기둥이다. 지형마다 높이가 다르다.
// - 반경 R+1은 섬 안쪽 석호(물), 반경 R+2는 풀이 덮인 둑이다.
// - 섬 아래는 흙·바위 단면이 보이고, 가운데로 갈수록 깊어져 뾰족하게 끝난다.
// - 둑 3곳이 끊겨 폭포가 아래로 쏟아진다. 구름이 섬 주변을 천천히 지나간다.
// - 지형 모형·본부는 기존 나노바나나 PNG를 스프라이트로 세운다 (항상 카메라를 본다).
// - 좌표 라벨은 HTML 칩을 화면 위에 덧그린다 (선명도·한글 폰트 유지).
// - 화면 전체에 붓 터치 필터를 씌운다 (atlasPaintFx.ts). 느린 기기는 필터를 자동으로 낮춘다.
// - 점령은 본부에서 날아간 물감이 칸에 터지고, 그 자리에 물감이 퍼져 옆면으로 흘러내린다 (atlasSplash.ts).
// 조작: 끌어서 돌리기, 오른쪽 끌기/두 손가락 이동, 휠 확대. 버튼: 확대·축소·30° 회전·맞춤·평면 보기.
// ============================================================================
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AtlasBoardProps } from './AtlasBoard.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset } from './atlasAssets.js';
import { computeBiomes, HEX_DIRS, riverPiece, type Biome } from './atlasBiomes.js';
import { TargetIcon } from '../icons/GameIcons.js';
import {
  paintedBiomeTexture,
  paintedGrassTexture,
  paintedTerrainTexture,
  rockTexture,
  sandTexture,
  soilTexture,
  thickPaintTexture,
  tileSideTexture,
  type SurfaceTex,
} from './atlasTextures.js';
import {
  createFxGovernor,
  createPaintedSky,
  createPainter,
  mixMood,
  moodColors,
  paintFxButton,
  readPaintFx,
  savePaintFx,
  type MoodId,
} from './atlasPaintFx.js';
import {
  balloonGeometry,
  birdWingGeometry,
  buildBird,
  buildRainbow,
  cloudGeometry,
  cloudMaterial,
  paintCapGeometry,
  peakGeometry,
  propGeometry,
  type TreeKind,
} from './atlasPaintMeshes.js';
import { FLIGHT_MS, revealDelay } from './atlasRevealTiming.js';
import { PaintSplash } from './atlasSplash.js';
import { borderGeometry, crestTexture, LOOK_COLOR, quietGeometry, quietHex, quietSurface, readTeamLook } from './atlasTeamLook.js';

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
/** 팀 색 시안 (atlasTeamLook.ts). 주소에 ?atlasLook= 이 없으면 모두 꺼져 있다. */
const LOOK = readTeamLook();
const LOOK_ON = LOOK.paper || LOOK.border || LOOK.crest;
/** 칠하지 않은 땅에 남길 채도와 종이 색을 섞는 정도. 섬 둘레는 풀빛을 더 남긴다. */
const LAND = { keep: 0.4, wash: 0.6 };
const RIM_LAND = { keep: 0.82, wash: 0.16 };
const team3d = (o: { id: string; main: string; border: string }) => (LOOK_ON && LOOK_COLOR[o.id]) || (TEAM_3D_COLOR[o.id] ?? { top: o.main, rim: o.border });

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
        // 위 색은 화면 색(sRGB) 기준으로 골랐다. 선형으로 바꿔 두면 필터를 켜도 꺼도 같은 색이 나온다
        gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(2.2)), alpha);
        #include <colorspace_fragment>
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
        gl_FragColor = vec4(pow(waterCol, vec3(2.2)), clamp(alpha, 0.0, 0.96));
        #include <colorspace_fragment>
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
  const rimGrass = (size?: number) => (LOOK.paper ? quietSurface(paintedGrassTexture(size), RIM_LAND.keep, RIM_LAND.wash) : paintedGrassTexture(size));
  const rimProp = (kind: TreeKind) => (LOOK.paper ? quietGeometry(propGeometry(kind), RIM_LAND.keep, RIM_LAND.wash) : propGeometry(kind));
  const grassTop = texMat(rimGrass(), { roughness: 0.85 });
  const grassSide = texMat(rimGrass(128), { color: '#CFE6C0', roughness: 0.9 });
  const soilSide = texMat(soilTexture(false));
  const soilDarkSide = texMat(soilTexture(true));
  const rockSide = texMat(rockTexture(false), { flatShading: true });
  const rockDarkSide = texMat(rockTexture(true), { flatShading: true });
  const sandTop = texMat(sandTexture(), { roughness: 0.95 });
  // 육각 기둥 재질 순서: [옆면, 윗면, 아랫면]
  const grassMat = [grassSide, grassTop, grassTop];
  const grassLipMat = [texMat(rimGrass(128), { color: '#9CC98A' }), grassTop, grassTop];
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

  // 둑 장식: 나무 숲·꽃밭·버섯·이끼 바위. 종류마다 모양 하나를 만들어 여러 자리에 한 번에 그린다.
  const propMat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }));
  const spots = new Map<TreeKind, THREE.Matrix4[]>();
  const place = (kind: TreeKind, x: number, y: number, z: number, scale: number, turn: number) => {
    if (!spots.has(kind)) spots.set(kind, []);
    spots.get(kind)!.push(
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3().setScalar(scale)),
    );
  };
  const RIM_TREES: TreeKind[] = ['pine', 'round', 'blossom', 'pine', 'round', 'autumn'];
  for (const c of cells) {
    if (c.d !== RIM || isFall(c)) continue;
    const n = hash01(c.q, c.r, 2);
    const top = 0.12 + hash01(c.q, c.r) * 0.14;
    const at = (salt: number, spread: number) => [c.x + (hash01(c.q, c.r, salt) - 0.5) * spread, c.z + (hash01(c.q, c.r, salt + 1) - 0.5) * spread] as const;
    if (n < 0.62) {
      // 나무 2~4그루가 모인 숲
      const count = 2 + Math.floor(n * 5);
      for (let i = 0; i < count; i++) {
        const [x, z] = at(100 + i * 2, 1.15);
        place(RIM_TREES[Math.floor(hash01(c.q, c.r, 120 + i) * RIM_TREES.length)], x, top, z, 1.25 + hash01(c.q, c.r, 130 + i) * 0.85, i * 2.1);
      }
    } else if (n < 0.8) {
      const [x, z] = at(140, 0.6);
      place('boulder', x, top, z, 1.3 + n, n * 9);
    } else {
      const [x, z] = at(150, 0.6);
      place('mushroom', x, top, z, 1.7, n * 9);
    }
    for (let i = 0; i < 2; i++) {
      const [x, z] = at(160 + i * 2, 1.25);
      place(hash01(c.q, c.r, 170 + i) > 0.35 ? 'flowers' : 'bush', x, top, z, 1.25 + hash01(c.q, c.r, 172 + i) * 0.5, i * 3 + n);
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

    const dress: Array<[TreeKind, number, number, number]> =
      scfg.kind === 'tree'
        ? [[idx ? 'autumn' : 'blossom', -0.24, 0.1, 2.5], ['pine', 0.34, -0.3, 2], ['round', 0.42, 0.28, 1.5], ['flowers', 0, 0.62, 1.9], ['bush', -0.6, -0.36, 1.7]]
        : [['flowers', 0.1, 0.66, 1.9], ['bush', -0.62, 0.24, 1.7], ['mushroom', 0.6, 0.3, 1.8]];
    dress.forEach(([kind, dx, dz, ds], di) => {
      const prop = new THREE.Mesh(track(rimProp(kind)), propMat);
      prop.position.set(dx * s, 0.24 * s, dz * s);
      prop.scale.setScalar(ds * s);
      prop.rotation.y = di * 1.7;
      prop.castShadow = true;
      sat.add(prop);
    });
    if (scfg.kind === 'crystal') {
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

  for (const [kind, list] of spots) {
    const mesh = new THREE.InstancedMesh(track(rimProp(kind)), propMat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 앞쪽 폭포 물보라에 걸린 무지개
  const mainFall = cells.find((c) => c.q === fallDirs[0].q && c.r === fallDirs[0].r)!;
  const bow = track(buildRainbow(2.7));
  const bowLen = Math.hypot(mainFall.x, mainFall.z);
  bow.mesh.position.set(mainFall.x + (mainFall.x / bowLen) * 1.7, -3, mainFall.z + (mainFall.z / bowLen) * 1.7);
  bow.mesh.lookAt(bow.mesh.position.x + mainFall.x, -3, bow.mesh.position.z + mainFall.z);
  group.add(bow.mesh);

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
  /** 지금 주인의 물감 덮개와, 새 물감이 다 퍼질 때까지 밑에 남는 예전 물감 */
  cap?: THREE.Mesh;
  oldCap?: THREE.Mesh;
  /** 물감이 다 퍼진 뒤에 나타날 국경 띠·문양 (팀 색 시안) */
  late?: THREE.Object3D[];
  /** 물감이 퍼지기 시작하는 시각. Infinity면 아직 기다린다 (포위 칸은 뒤집힐 때 칠한다) */
  pourAt?: number;
}

/** 물감이 퍼지는 시간(ms) */
const POUR_MS = 760;

/** 카메라가 잡는 구도. 바라보는 점(at)과 그 둘레의 위치(off)로 나타낸다. */
interface View { at: THREE.Vector3; off: THREE.Spherical }
interface CamTween { from: View; to: View; t0: number; dur: number; soft?: boolean; next?: CamTween }

/** 붓칠 커튼이 걷히기 시작하는 시각(ms). PaintCurtain의 닦아 내기와 맞춘다. */
const CURTAIN_LIFT_MS = 1750;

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
  scene: sceneCue,
  clashKeys = [],
  pendingKeys = [],
  celebrate,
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
  /** 지금 화면에 적용된 붓 필터 단계. 렌더 루프가 자동으로 낮추면 함께 바뀐다 */
  const [fxLevel, setFxLevel] = useState(() => (readPaintFx() === 'off' ? 0 : 2));
  const [fxAuto, setFxAuto] = useState(() => readPaintFx() === 'auto');
  const paintButton = paintFxButton(fxLevel, fxAuto);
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
    camTween?: CamTween;
    /** 연출이 끝나면 돌아갈 구도 (교사가 마지막으로 맞춘 시점) */
    home?: View;
    splash?: PaintSplash;
    env?: THREE.Texture;
    /** 붓 필터 단계 (atlasPaintFx.ts). 2 붓 터치, 1 종이 질감, 0 필터 없음 */
    fxLevel: number;
    fxAuto: boolean;
    /** 채색 등장이 시작된 시각. 0이면 이미 다 칠해져 있다 */
    revealFrom: number;
    mood: MoodId;
    flashAt: number;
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
    fxLevel: readPaintFx() === 'off' ? 0 : 2,
    fxAuto: readPaintFx() === 'auto',
    revealFrom: 0,
    mood: 'CHARGE',
    flashAt: 0,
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
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      onWebGLError?.();
      return undefined;
    }
    const width = host.clientWidth || 800;
    const height = host.clientHeight || 600;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    // Neutral: 팀 색의 채도를 지킨다 (ACES는 초록·노랑을 탁하게 눌렀다)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'atlas-island-canvas';
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 200);

    // 조명: 하늘빛 반구광 + 왼쪽 위 따뜻한 햇빛 + 은은한 역광 림라이트
    const hemi = new THREE.HemisphereLight(0xf0f9ff, 0x8a6f8e, 1.32);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff4de, 2.2);
    sun.position.set(-9, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 2.5;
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

    // 하늘과 분위기 색 (단계가 바뀌면 서서히 섞인다)
    const sky = createPaintedSky();
    scene.add(sky.mesh);
    const mood = moodColors(R.mood);
    sky.update(0, mood, 0);
    const painter = createPainter(renderer);
    painter.resize(width, height);

    // 젖은 물감·수정에 비치는 하늘. 처음 한 번만 굽는다.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = createPaintedSky();
    envSky.update(0, moodColors('CHARGE'), 0);
    envScene.add(envSky.mesh);
    const envTarget = pmrem.fromScene(envScene, 0.02, 0.1, 120);
    envSky.dispose();
    pmrem.dispose();

    // 뭉게구름: 섬 둘레를 천천히 돈다
    const cloudGeos = [1, 2, 3].map((n) => cloudGeometry(n));
    const cloudMat = cloudMaterial();
    const clouds: Array<{ g: THREE.Object3D; a: number; r: number; y: number; speed: number }> = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Mesh(cloudGeos[i % 3], cloudMat);
      g.scale.setScalar(0.85 + hash01(i, 8) * 0.75);
      const c = {
        g,
        a: (i / 9) * Math.PI * 2 + hash01(i, 2) * 0.5,
        r: island.radiusWorld + 4.2 + hash01(i, 3) * 6.5,
        y: -5.6 + hash01(i, 4) * 5.6,
        speed: 0.011 + hash01(i, 5) * 0.011,
      };
      g.position.set(Math.cos(c.a) * c.r, c.y, Math.sin(c.a) * c.r);
      g.rotation.y = -c.a + Math.PI / 2;
      scene.add(g);
      clouds.push(c);
    }

    // 열기구 두 대와 새 떼
    const toyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const balloonGeos = [balloonGeometry('#F43F5E', '#FFF3DC'), balloonGeometry('#7C5CFF', '#FFD24A')];
    const balloons = balloonGeos.map((geo, i) => {
      const g = new THREE.Mesh(geo, toyMat);
      g.scale.setScalar(1.05 - i * 0.2);
      scene.add(g);
      return { g, a: 3.9 + i * 1.75, r: island.radiusWorld + 2.6 + i * 1.6, y: 1.6 + i * 0.5 };
    });
    const wingGeo = birdWingGeometry();
    const birdMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', side: THREE.DoubleSide, roughness: 0.9 });
    const birds = Array.from({ length: 7 }, (_, i) => {
      const g = buildBird(birdMat, wingGeo);
      scene.add(g);
      return { g, lag: i * 0.075, side: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5 };
    });

    // 물감 방울. 떨어진 자리에 타일이 있으면 그 칸 높이에 얼룩을 남긴다.
    const splash = new PaintSplash((x, z) => {
      const r = z / 1.5;
      const q = x / SQ3 - r / 2;
      let rq = Math.round(q);
      let rr = Math.round(r);
      const rs = Math.round(-q - r);
      if (Math.abs(rq - q) > Math.abs(rr - r) && Math.abs(rq - q) > Math.abs(rs + q + r)) rq = -rr - rs;
      else if (Math.abs(rr - r) > Math.abs(rs + q + r)) rr = -rq - rs;
      const tile = R.tiles.get(`${rq},${rr}`);
      return tile ? tile.top : hexDist(rq, rr) <= radius + 1 ? WATER_Y : null;
    }, envTarget.texture);
    scene.add(splash.group);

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

    Object.assign(R, { renderer, scene, camera, controls, tileLayer, splash, env: envTarget.texture });
    R.home = { at: R.target.clone(), off: sph.clone() };
    // 섬이 처음 나타날 때는 밑그림 위에 색이 칠해지며 드러난다
    R.revealFrom = prefersReducedMotion() ? 0 : performance.now() + 250;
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
      painter.resize(w, h);
      const prev = R.fitDistance;
      fit();
      // 창 크기가 바뀌면 같은 비율의 거리를 유지
      const off = camera.position.clone().sub(controls.target);
      off.setLength(off.length() * (R.fitDistance / prev));
      camera.position.copy(controls.target).add(off);
      // 점수판이 열려 보드가 좁아져도 연출이 새 크기에 맞는 거리에서 끝나게 한다
      const views = new Set<View>(R.home ? [R.home] : []);
      for (let tw = R.camTween; tw; tw = tw.next) views.add(tw.from).add(tw.to);
      for (const view of views) view.off.radius *= R.fitDistance / prev;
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
    const governor = createFxGovernor();
    let slowFrames = false;
    let wantedId = R.mood;
    let wanted = moodColors(wantedId);
    let lastW = 0;
    let lastH = 0;
    let lastZoom = 100;
    const onControlsChange = () => {
      R.dirty = true;
    };
    controls.addEventListener('change', onControlsChange);
    const currentView = (): View => ({ at: controls.target.clone(), off: new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)) });
    let grabbedShot = false;
    const idleStart = () => {
      idle.current.dragging = true;
      // 연출 중에 교사가 보드를 잡으면 카메라를 바로 넘겨준다
      grabbedShot = Boolean(R.camTween);
      R.camTween = undefined;
    };
    const idleEnd = () => {
      idle.current.dragging = false;
      idle.current.since = performance.now();
      if (!grabbedShot) R.home = currentView();
    };
    idle.current.since = performance.now();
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
      if (R.fxAuto && R.fxLevel > 0) slowFrames = governor.push(now - lastT) || slowFrames;
      if (slowFrames) {
        slowFrames = false;
        R.fxLevel -= 1;
        R.dirty = true;
        setFxLevel(R.fxLevel); // 버튼 표시도 실제 단계를 따라간다
      }
      lastT = now;
      elapsed += dt;
      const t = elapsed;

      // 카메라 버튼 이동 (부드럽게)
      const tw = R.camTween;
      if (tw && now >= tw.t0) {
        const k = reduced ? 1 : Math.min(1, (now - tw.t0) / tw.dur);
        // soft: 천천히 출발해 천천히 멈춘다 (장면 연출). 아니면 버튼 조작처럼 바로 움직인다.
        const e = tw.soft ? k * k * k * (k * (k * 6 - 15) + 10) : 1 - Math.pow(1 - k, 3);
        tmpSph.set(
          THREE.MathUtils.lerp(tw.from.off.radius, tw.to.off.radius, e),
          THREE.MathUtils.lerp(tw.from.off.phi, tw.to.off.phi, e),
          THREE.MathUtils.lerp(tw.from.off.theta, tw.to.off.theta, e),
        );
        controls.target.lerpVectors(tw.from.at, tw.to.at, e);
        camera.position.setFromSpherical(tmpSph).add(controls.target);
        camera.lookAt(controls.target);
        if (k >= 1) R.camTween = tw.next;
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
        const dur = tr.anim === 'captured' ? 700 : 1000;
        const k = reduced ? 1 : Math.max(0, Math.min(1, (now - start) / dur));
        if (tr.anim === 'captured') {
          // 물감 덩어리에 맞은 칸이 쑥 눌렸다가 출렁이며 돌아온다
          tr.group.position.y = tr.baseY - Math.sin(k * Math.PI * 3) * 0.2 * (1 - k) ** 1.5;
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
      // 물감이 칸 가운데에서 퍼지고, 가장자리에 닿으면 옆면으로 흘러내린다
      for (const tr of R.tiles.values()) {
        if (!tr.cap || tr.pourAt === undefined || now < tr.pourAt) continue;
        const k = reduced ? 1 : Math.min(1, (now - tr.pourAt) / POUR_MS);
        const spread = 1 - Math.pow(1 - Math.min(1, k / 0.62), 3);
        const drip = Math.max(0, (k - 0.45) / 0.55);
        tr.cap.visible = true;
        tr.cap.scale.set(Math.max(0.02, spread), 0.25 + 0.75 * drip * (2 - drip), Math.max(0.02, spread));
        if (k >= 1) {
          tr.pourAt = undefined;
          tr.cap.scale.setScalar(1);
          for (const o of tr.late ?? []) o.visible = true;
          if (tr.oldCap) {
            tr.group.remove(tr.oldCap);
            tr.oldCap = undefined;
          }
          R.shadowDirty = true;
        } else animating = true;
      }
      if (splash.active) {
        splash.step(now, dt);
        R.dirty = true;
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
        for (const b of balloons) {
          const a = b.a + t * 0.012;
          b.g.position.set(Math.cos(a) * b.r, b.y + Math.sin(t * 0.5 + b.a) * 0.35, Math.sin(a) * b.r);
          b.g.rotation.set(Math.sin(t * 0.6 + b.a) * 0.05, t * 0.06, Math.cos(t * 0.5) * 0.05);
        }
        for (const b of birds) {
          const a = t * 0.11 - b.lag;
          const rr = island.radiusWorld * 1.02 + b.side + Math.sin(t * 0.21) * 0.9;
          b.g.position.set(Math.cos(a) * rr, 3.1 + Math.sin(t * 0.7 + b.lag * 9) * 0.22, Math.sin(a) * rr);
          b.g.rotation.y = -a;
          (b.g.userData.flap as (k: number) => void)(Math.sin(t * 7 + b.lag * 30) * 0.5);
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
      // 분위기 색: 약 1초에 걸쳐 새 단계의 하늘·햇빛으로 옮겨 간다
      if (wantedId !== R.mood) {
        wantedId = R.mood;
        wanted = moodColors(wantedId);
      }
      mixMood(mood, wanted, reduced ? 1 : 1 - Math.exp(-(now - lastRenderAt) / 420));
      sun.color.copy(mood.sun);
      sun.intensity = mood.sunPower;
      hemi.color.copy(mood.hemi);
      hemi.intensity = mood.hemiPower;
      // 번개는 한 번만 부드럽게 번쩍인다 (깜박임을 반복하지 않는다)
      const sinceFlash = R.flashAt ? now - R.flashAt : -1;
      const flash = sinceFlash >= 0 && sinceFlash < 900 ? Math.sin(Math.min(1, sinceFlash / 160) * (Math.PI / 2)) * (1 - sinceFlash / 900) ** 2 : 0;
      sky.update(reduced ? 0 : t, mood, flash);
      cloudMat.uniforms.uLight.value.copy(mood.cloud);
      cloudMat.uniforms.uShade.value.copy(mood.shade);
      cloudMat.uniforms.uFlash.value = flash;
      const paintK = R.revealFrom ? Math.max(0, Math.min(1, (now - R.revealFrom) / 1900)) : 1;
      if (paintK >= 1) R.revealFrom = 0;
      painter.render(scene, camera, R.fxLevel, paintK);
      lastRenderAt = now;
      R.dirty = R.revealFrom > 0 || (sinceFlash >= 0 && sinceFlash < 900);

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
      for (const d of [sky, painter, splash, envTarget, cloudMat, toyMat, wingGeo, birdMat, ...cloudGeos, ...balloonGeos]) d.dispose();
      R.splash = undefined;
      R.env = undefined;
      R.camTween = undefined;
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
  const paintColorAt = (key: string) => {
    const owner = teamById.get(tiles.find((t) => t.key === key)?.owner ?? '');
    return owner ? team3d(owner).top : null;
  };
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
    const spot = new THREE.Vector3();
    let changed = false;
    for (const key of next) {
      if (prev.has(key)) continue;
      const tr = R.tiles.get(key);
      if (tr && tr.anim !== 'flipped') {
        const start = now + Math.random() * 180;
        tr.anim = 'flipped';
        tr.group.userData.animStart = start;
        const color = paintColorAt(key);
        if (color) {
          tr.group.getWorldPosition(spot);
          R.splash?.burst(spot.setY(tr.top + 0.45), color, 16, 0.85);
        }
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
    // 테두리는 뚜껑 없는 띠다. 뚜껑이 있으면 윗면 그림을 덮어 칸이 한 가지 색으로만 보인다.
    const bevelRimGeo = new THREE.CylinderGeometry(TILE_R * 0.94, TILE_R * 0.985, 0.042, 6, 1, true);
    // 물감 덮개 3종: 흘러내린 모양이 서로 다르다
    const capGeos = [1, 2, 3].map((n) => paintCapGeometry(TILE_R, n));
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
    const domeGeo = new THREE.SphereGeometry(TILE_R * 0.84, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const trapRingGeo = hexRingGeometry(TILE_R * 0.86, TILE_R * 0.56);
    const haloGeo = new THREE.TorusGeometry(TILE_R * 0.72, 0.032, 8, 36);
    // 접지 그림자: 세워 둔 그림(스프라이트) 밑에 눕히는 흐린 타원. 그림이 칸 위에 앉아 보이게 한다.
    const groundGeo = new THREE.PlaneGeometry(1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    layer.userData.geos = [
      groundGeo,
      prismGeo,
      bevelRimGeo,
      ...capGeos,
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
      domeGeo,
      trapRingGeo,
      haloGeo,
    ];

    // 공유 재질 (R.matCache로 보드 갱신마다 재생성하지 않는다)
    const goldTrimMat = getMat('decor-gold-trim', () => new THREE.MeshStandardMaterial({ color: '#F59E0B', emissive: '#D97706', emissiveIntensity: 0.22, roughness: 0.3, metalness: 0.65 }));
    const haloMat = getMat('decor-halo', () => new THREE.MeshStandardMaterial({ color: '#FDE047', emissive: '#F59E0B', emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.7, transparent: true, opacity: 0.85 }));
    const crystalMat = getMat('decor-crystal', () => new THREE.MeshStandardMaterial({ color: '#7DD3FC', emissive: '#0EA5E9', emissiveIntensity: 0.42, roughness: 0.08, metalness: 0.1, envMap: R.env ?? null, envMapIntensity: 0.9, transparent: true, opacity: 0.92, flatShading: true }));
    const woodMat = getMat('decor-wood', () => new THREE.MeshStandardMaterial({ color: '#8B5A2B', roughness: 0.88 }));
    const sailMat = getMat('decor-sail', () => new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.75 }));
    const stoneMat = getMat('decor-stone', () => new THREE.MeshStandardMaterial({ color: '#E8D5B0', roughness: 0.72 }));
    const mossMat = getMat('decor-moss', () => new THREE.MeshStandardMaterial({ color: '#7E8799', roughness: 0.86, flatShading: true }));
    // 풍경 소품 (작은 숲·언덕·풀꽃·강)
    const biomes = computeBiomes(tiles, lakeKey ? lakeKey.split('|') : []);
    const propGeos = {
      pine: propGeometry('pine'),
      round: propGeometry('round'),
      blossom: propGeometry('blossom'),
      autumn: propGeometry('autumn'),
      bush: propGeometry('bush'),
      flowers: propGeometry('flowers'),
      mushroom: propGeometry('mushroom'),
      boulder: propGeometry('boulder'),
    } satisfies Record<TreeKind, THREE.BufferGeometry>;
    const peakGeos = [peakGeometry(1), peakGeometry(2)];
    const landPropGeos = LOOK.paper ? (Object.fromEntries(Object.entries(propGeos).map(([k, geo]) => [k, quietGeometry(geo.clone(), LAND.keep, LAND.wash)])) as typeof propGeos) : propGeos;
    const landPeakGeos = LOOK.paper ? peakGeos.map((geo) => quietGeometry(geo.clone(), LAND.keep, LAND.wash)) : peakGeos;
    if (LOOK.paper) layer.userData.geos.push(...Object.values(landPropGeos), ...landPeakGeos);
    // 강 조각: 1024px 그림 안 육각형 외접 반지름 500px → 칸 반지름에 맞춘 판 크기
    const riverPlaneGeo = new THREE.PlaneGeometry((1024 / 500) * TILE_R, (1024 / 500) * TILE_R);
    riverPlaneGeo.rotateX(-Math.PI / 2);
    const fallStripGeo = new THREE.PlaneGeometry(0.29, 1);
    layer.userData.geos.push(...Object.values(propGeos), ...peakGeos, riverPlaneGeo, fallStripGeo);
    const propMat = getMat('decor-prop', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }));
    const peakMat = getMat('decor-peak', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, flatShading: true }));
    /** 칠한 물감: 젖은 듯 윤이 나고, 붓 자국 두께가 빛을 받는다. */
    const capMat = (o: { id: string; main: string; border: string }) => {
      const look = team3d(o);
      return getMat(`cap-${o.id}-${look.top}`, () => {
        const surf = genSurf(`team-${o.id}-${look.top}`, () => thickPaintTexture(look.top, look.rim, PATTERN_BY_TEAM[o.id], LOOK_ON ? look.rim : undefined));
        // 시안: 무늬는 같은 색의 진한 물감으로, 하늘 반사는 줄여 팀 색이 하얗게 뜨지 않게 한다
        if (LOOK_ON) {
          return new THREE.MeshPhysicalMaterial({
            map: surf.map,
            color: '#EEEEEE',
            bumpMap: surf.bump,
            bumpScale: 2.6,
            roughness: 0.55,
            clearcoat: 0.4,
            clearcoatRoughness: 0.3,
            envMap: R.env ?? null,
            envMapIntensity: 0.12,
            emissive: look.top,
            emissiveIntensity: 0.14,
          });
        }
        return new THREE.MeshPhysicalMaterial({
          map: surf.map,
          bumpMap: surf.bump,
          bumpScale: 2.6,
          roughness: 0.5,
          clearcoat: 0.65,
          clearcoatRoughness: 0.22,
          envMap: R.env ?? null,
          envMapIntensity: 0.4,
          emissive: look.top,
          emissiveIntensity: 0.16,
        });
      });
    };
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
    const flipped = new Set(flippedKeys);
    const clashed = new Set(clashKeys);
    const waiting = new Set(pendingKeys);
    const still = prefersReducedMotion();
    const activeSel = selectedKeyRef.current;
    const ownerAt = new Map(tiles.map((t) => [t.key, t.owner]));

    for (const t of tiles) {
      const { x, z } = axialToWorld(t.q, t.r);
      const owner = t.owner ? teamById.get(t.owner) : undefined;
      const bio = biomes.get(t.key);
      const height = t.base ? BASE_HEIGHT : bio ? BIOME_HEIGHT[bio.biome] : TERRAIN_HEIGHT[t.terrain] ?? 0.3;
      const bottom = -0.25;
      const g = new THREE.Group();
      const isSelected = activeSel === t.key;
      g.position.set(x, isSelected ? 0.12 : 0, z);

      // 땅은 늘 원래 지형 그대로 두고, 팀이 칠한 색은 그 위에 물감 덮개로 얹는다
      const topKey = bio ? `biome-${bio.biome}` : `terrain-${t.terrain}`;
      const top = genSurf(topKey, () => {
        const surf = bio ? paintedBiomeTexture(bio.biome) : paintedTerrainTexture(t.terrain, TERRAIN_TOP[t.terrain] ?? '#A7DB7A');
        return LOOK.paper ? quietSurface(surf, LAND.keep, LAND.wash) : surf;
      });
      const wildLip = bio ? BIOME_LIP[bio.biome] : t.terrain === 'MEADOW' ? '#6FAE4A' : t.terrain === 'CRYSTAL' ? '#9DB8E8' : '#B49A74';
      const lipColor = LOOK.crest && owner ? team3d(owner).top : LOOK.paper && !owner ? quietHex(wildLip, LAND.keep, LAND.wash) : wildLip;
      const sideKey = `side-${lipColor}`;
      const side = genSurf(sideKey, () => tileSideTexture(lipColor, false));

      const sideMat = getMat(`mat-${sideKey}`, () => LOOK.crest && owner
          ? new THREE.MeshStandardMaterial({ color: team3d(owner).top, roughness: 0.6, emissive: team3d(owner).top, emissiveIntensity: 0.12 })
          : new THREE.MeshStandardMaterial({ map: side.map, bumpMap: side.bump, bumpScale: 2, roughness: 0.88 }));
      const topMat = getMat(`mat-top-${topKey}`, () =>
        new THREE.MeshStandardMaterial({
          map: top.map,
          bumpMap: top.bump,
          bumpScale: 2.6,
          roughness: t.terrain === 'CRYSTAL' ? 0.3 : 0.76,
          metalness: t.terrain === 'CAPITAL' ? 0.18 : 0.02,
        }),
      );
      const body = new THREE.Mesh(prismGeo, [sideMat, topMat, sideMat]);
      // 칸마다 60도씩 다르게 돌려 같은 그림이 되풀이되어 보이지 않게 한다
      body.rotation.y = Math.floor(hash01(t.q, t.r, 81) * 6) * (Math.PI / 3);
      body.scale.y = height - bottom;
      body.position.y = (height + bottom) / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData.tileKey = t.key;
      g.add(body);
      R.pickables.push(body);

      // 입체 보드피스 느낌을 살리는 상단 베벨 칼라 (테두리 림)
      const wildCollar = t.terrain === 'CAPITAL' ? '#D97706' : t.terrain === 'CRYSTAL' ? '#60A5FA' : bio?.biome === 'HIGHLAND' ? '#A89A6A' : bio?.biome === 'FOREST' ? '#4F7F3A' : '#7C9B5A';
      const collarColor = LOOK.paper && !owner ? quietHex(wildCollar, LAND.keep, LAND.wash) : wildCollar;
      const collarMat = getMat(`mat-collar-${collarColor}`, () =>
        new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.55, metalness: t.terrain === 'CAPITAL' ? 0.35 : 0.08 }),
      );
      const collar = new THREE.Mesh(bevelRimGeo, collarMat);
      collar.position.y = height - 0.015;
      collar.receiveShadow = true;
      g.add(collar);

      // 물감 덮개. 주인이 막 바뀐 칸은 예전 물감을 밑에 남겨 두고 새 물감이 그 위로 퍼진다.
      const before = prevOwner.current.get(t.key);
      const changed = !still && prevOwner.current.size > 0 && before !== undefined && before !== t.owner;
      const capGeo = capGeos[Math.floor(hash01(t.q, t.r, 82) * 3)];
      const capTurn = Math.floor(hash01(t.q, t.r, 83) * 6) * (Math.PI / 3);
      const pour = (o: { id: string; main: string; border: string }, lift: number) => {
        const cap = new THREE.Mesh(capGeo, capMat(o));
        cap.position.y = height + lift;
        cap.rotation.y = capTurn;
        cap.castShadow = true;
        cap.receiveShadow = true;
        g.add(cap);
        return cap;
      };
      const oldTeam = changed && before ? teamById.get(before) : undefined;
      const oldCap = oldTeam && owner ? pour(oldTeam, 0) : undefined;
      const cap = owner ? pour(owner, oldCap ? 0.006 : 0) : undefined;
      let pourAt: number | undefined;
      if (cap && changed) {
        cap.visible = false;
        pourAt = waiting.has(t.key) ? Infinity : now + revealDelay(t.key, clashed.has(t.key)) + (flipped.has(t.key) ? 0 : FLIGHT_MS);
      }
      const late: THREE.Object3D[] = [];
      if (owner && LOOK.border) {
        const sides = HEX_DIRS.flatMap(([dq, dr], d) => (ownerAt.get(`${t.q + dq},${t.r + dr}`) === t.owner ? [] : [d]));
        const inner = HEX_DIRS.map((_, d) => d).filter((d) => !sides.includes(d));
        {
          const look = team3d(owner);
          const wall = (at: number[], from: number, to: number, top: number, mat: THREE.Material) => {
            if (!at.length) return;
            const geo = borderGeometry(at, 1, from, to, height - 0.1, height + top);
            layer.userData.geos.push(geo);
            const m = new THREE.Mesh(geo, mat);
            m.castShadow = true;
            m.receiveShadow = true;
            m.visible = pourAt === undefined;
            late.push(m);
            g.add(m);
          };
          // 같은 팀 칸 사이 틈은 팀 물감으로 메워 영토가 한 덩어리로 보이게 한다. 조금 진하게 두어 칸 수는 셀 수 있다
          wall(inner, 0, 0.05, 0.03, getMat(`border-join-${look.top}`, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(look.top).multiplyScalar(0.62), roughness: 0.6, emissive: look.top, emissiveIntensity: 0.1, side: THREE.DoubleSide })));
          wall(sides, 0, 0.075, 0.15, getMat(`border-out-${look.rim}`, () => new THREE.MeshStandardMaterial({ color: look.rim, roughness: 0.6, side: THREE.DoubleSide })));
          wall(sides, 0.075, 0.185, 0.12, getMat('border-in', () => new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.5, emissive: '#FFFFFF', emissiveIntensity: 0.25, side: THREE.DoubleSide })));
        }
      }
      if (owner && LOOK.crest && !t.base && t.terrain === 'MEADOW' && !t.treasure) {
        const url = emblemAsset(owner.id);
        let crest = R.textures.get(`crest-${owner.id}`);
        if (!crest) {
          crest = crestTexture(url, team3d(owner).rim, () => {
            R.dirty = true;
          });
          R.textures.set(`crest-${owner.id}`, crest);
        }
        const map = crest;
        const m = new THREE.Mesh(groundGeo, getMat(`crest-${owner.id}`, () => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })));
        m.scale.set(1.62, 1, 1.62);
        m.position.y = height + 0.062;
        m.renderOrder = 2;
        m.visible = pourAt === undefined;
        late.push(m);
        g.add(m);
      }
      // 물감 두께만큼 위에 표식·강·소품을 올린다
      const ground = owner ? height + 0.05 : height;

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
        } else {
          const put = (kind: TreeKind, ang: number, dist: number, scale: number, turn: number) => {
            const m = new THREE.Mesh((owner ? propGeos : landPropGeos)[kind], propMat);
            m.scale.setScalar(scale);
            m.position.set(Math.cos(ang) * dist, height, Math.sin(ang) * dist);
            m.rotation.y = turn;
            m.castShadow = true;
            g.add(m);
          };
          if (bio.biome === 'FOREST') {
            // 팀 칸에는 나무를 2그루만 두어 칠한 색이 넓게 보이게 한다
            const n = owner ? 2 : 6;
            for (let k = 0; k < n; k++) {
              const ang = side + (k - (n - 1) / 2) * 0.62;
              const dist = 0.46 + hash01(t.q + k, t.r, 61) * 0.24;
              const pick = hash01(t.q + k, t.r - k, 64);
              put(pick < 0.52 ? 'pine' : pick < 0.86 ? 'round' : pick < 0.94 ? 'autumn' : 'blossom', ang, dist, 1.05 + hash01(t.q, t.r + k, 62) * 0.6, k * 1.9);
            }
            if (!owner) put('mushroom', side + 3.1, 0.5, 0.95, bio.jitter * 6);
          } else if (bio.biome === 'HIGHLAND') {
            const n = owner ? 1 : 2;
            for (let k = 0; k < n; k++) {
              const ang = side + k * 0.95;
              const dist = 0.38 + k * 0.16;
              const peak = new THREE.Mesh((owner ? peakGeos : landPeakGeos)[(k + Math.floor(bio.jitter * 10)) % 2], peakMat);
              const hs = k === 0 ? 1.3 : 0.85;
              peak.scale.set(hs, hs * (0.95 + bio.jitter * 0.4), hs);
              peak.position.set(Math.cos(ang) * dist, height, Math.sin(ang) * dist);
              peak.rotation.y = bio.jitter * 6 + k;
              peak.castShadow = true;
              peak.receiveShadow = true;
              g.add(peak);
            }
            if (!owner) {
              put('boulder', side + 2.6, 0.56, 0.8, bio.jitter * 5);
              put('pine', side + 3.7, 0.6, 0.95, 1);
            }
          } else if (!owner) {
            // 평지: 꽃밭과 덤불. 칸에 따라 꽃나무 한 그루를 세운다
            put('flowers', side, 0.5, 1.35, side);
            put('flowers', side + 2.3, 0.56, 1.1, side + 2);
            if (bio.jitter < 0.42) put(bio.jitter < 0.18 ? 'blossom' : 'round', side + 4.1, 0.5, 1.45, bio.jitter * 9);
            else put('bush', side + 4.1, 0.55, 1.15, bio.jitter * 9);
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
            rv.position.y = ground + 0.006;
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
        R.animatedDecor.push({ obj: dome, kind: 'dome', baseY: ground + 0.01, phase: t.q + t.r });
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
        chest.position.set(0, ground + 0.18, 0);
        g.add(chest);
        groundShadow(g, 0, ground, 0, 0.78);
        // 상자는 칸 위에 그대로 앉아 있고, 물음표만 살짝 떠다닌다.
        R.animatedDecor.push({ obj: q, kind: 'chest', baseY: q.position.y, phase: t.q * 0.7 + t.r });
      }
      if (traps.has(t.key)) {
        const trapRing = new THREE.Mesh(trapRingGeo, trapRingMat);
        trapRing.position.y = ground + 0.025;
        trapRing.renderOrder = 3;
        g.add(trapRing);
      }

      if (anchors.has(t.key)) {
        const m = new THREE.Mesh(ringAnchor, anchorRingMat);
        m.position.y = ground + 0.012;
        m.renderOrder = 2;
        g.add(m);
      }
      if (highlight.has(t.key)) {
        const m = new THREE.Mesh(ringLegal, legalRingMat);
        m.position.y = ground + 0.014;
        m.renderOrder = 2;
        g.add(m);
      }

      // 선택 고리 (selectedKey가 바뀌어도 보드 재생성 없이 visible만 토글)
      const selGroup = new THREE.Group();
      const sOuter = new THREE.Mesh(ringSel, selWhiteMat);
      sOuter.position.y = ground + 0.016;
      sOuter.renderOrder = 2;
      const sInner = new THREE.Mesh(ringSelInner, selDarkMat);
      sInner.position.y = ground + 0.018;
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
        sp.position.set(0, ground + (t.terrain === 'CAPITAL' ? 0.1 : 0), -0.12);
        sp.renderOrder = 3;
        g.add(sp);
        if (t.terrain !== 'CAPITAL') groundShadow(g, 0, ground, -0.1, size * 0.54, size * 0.3);
      }
      const small = (url: string, dx: number, dz: number, s = 0.62) => {
        const spMat = getMat(`sp-sm-${url}`, () => new THREE.SpriteMaterial({ map: tex(url), transparent: true, alphaTest: 0.08, depthTest: false }));
        const sp = new THREE.Sprite(spMat);
        sp.scale.set(s, s, 1);
        sp.center.set(0.5, 0.06);
        sp.position.set(dx, ground + 0.01, dz);
        sp.renderOrder = 5;
        g.add(sp);
        groundShadow(g, dx, ground, dz + 0.02, s * 0.7);
      };
      if (t.shield) small(atlasAsset('action-shield'), 0.5, 0.1);
      if (traps.has(t.key)) small(atlasAsset('action-ink-trap'), -0.5, 0.1);
      (markersByTile.get(t.key) ?? []).slice(0, 4).forEach((mk, i) => {
        const url = mk.kind === 'CAPTURE' ? emblemAsset(mk.teamId) : atlasAsset(mk.kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap');
        small(url, -0.45 + i * 0.3, 0.45, 0.46);
      });

      layer.add(g);
      const tr: TileRuntime = { key: t.key, group: g, body, selGroup, top: ground, baseY: g.position.y, label: t.label, anim: null, cap, oldCap, late, pourAt };
      // 이번 리빌에서 주인이 바뀐 칸만 애니메이션 (같은 리빌을 다시 그려도 반복하지 않는다)
      if (changed && flipped.has(t.key)) {
        tr.anim = 'flipped';
        g.userData.animStart = now + Math.random() * 180;
      } else if (pourAt !== undefined && pourAt !== Infinity) {
        tr.anim = 'captured';
        g.userData.animStart = pourAt;
      }
      R.tiles.set(t.key, tr);
    }
    prevOwner.current = new Map(tiles.map((t) => [t.key, t.owner]));
    R.shadowDirty = true;
    R.labelsDirty = true;
    R.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey]);

  // 기다리던 포위 칸을 놓아 준다: 뒤집히는 순간, 또는 리빌이 도중에 끝난 순간에 물감이 퍼진다
  const pendingKey = pendingKeys.join('|');
  useEffect(() => {
    const R = rt.current;
    const waiting = new Set(pendingKeys);
    for (const tr of R.tiles.values()) if (tr.pourAt === Infinity && !waiting.has(tr.key)) tr.pourAt = performance.now() + 260;
    R.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  // 물감 던지기: 도전한 팀의 본부에서 물감이 날아와 칸에서 터진다
  const inkKey = ink.map((e) => e.key + (e.color ?? '') + e.challengers.join('')).join('|');
  useEffect(() => {
    const R = rt.current;
    if (!R.splash || !ink.length || prefersReducedMotion()) return;
    const now = performance.now();
    const spot = new THREE.Vector3();
    for (const effect of ink) {
      const tile = R.tiles.get(effect.key);
      if (!tile) continue;
      tile.group.getWorldPosition(spot);
      const to = spot.clone().setY(tile.top + 0.1);
      const throwers = effect.challengers.length ? effect.challengers : effect.color ? [effect.color] : [];
      const delay = revealDelay(effect.key, effect.challengers.length > 0);
      throwers.forEach((main, i) => {
        const team = teams.find((t) => t.main === main);
        const paint = team ? team3d(team).top : main;
        const hq = R.tiles.get(tiles.find((t) => t.base && t.owner === team?.id)?.key ?? '');
        const from = new THREE.Vector3(to.x, 6, to.z);
        if (hq && hq !== tile) {
          hq.group.getWorldPosition(from);
          from.y = hq.top + 1.1;
        }
        R.splash!.throwBlob(from, to, paint, now, delay, () => R.splash?.burst(to, paint, i === 0 ? 46 : 26, throwers.length > 1 ? 1.15 : 1));
      });
    }
    R.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inkKey]);

  // 장면 연출: 단계가 바뀌면 하늘 분위기와 카메라 구도를 함께 바꾼다
  const cueKey = sceneCue ? `${sceneCue.key}|${sceneCue.focusKey ?? ''}` : '';
  const firstCue = useRef(true);
  useEffect(() => {
    const R = rt.current;
    if (!sceneCue) return;
    const first = firstCue.current;
    firstCue.current = false;
    R.mood = sceneCue.mood;
    R.dirty = true;
    if (prefersReducedMotion() || !R.camera || !R.controls || !R.home) return;
    const now = performance.now();
    const home = R.home;
    const cover = first ? 0 : sceneCue.coverMs ?? 0;
    // 손대지 않고 돈 만큼은 그대로 이어받아, 연출이 끝날 때 화면이 휙 돌아가지 않게 한다
    if (!R.camTween) home.off.theta = new THREE.Spherical().setFromVector3(R.camera.position.clone().sub(R.controls.target)).theta;
    const framed = (zoom: number, phi: number, turn: number): View => ({
      at: home.at.clone(),
      off: new THREE.Spherical(home.off.radius * zoom, THREE.MathUtils.clamp(THREE.MathUtils.degToRad(phi), MIN_POLAR, MAX_POLAR), home.off.theta + turn),
    });
    const rest = (): View => ({ at: home.at.clone(), off: home.off.clone() });
    if (sceneCue.mood === 'REVEAL') {
      // 장면이 이어지는 동안은 지금 보고 있는 곳에서 바로 다음 칸으로 옮겨 간다
      const here: View = { at: R.controls.target.clone(), off: new THREE.Spherical().setFromVector3(R.camera.position.clone().sub(R.controls.target)) };
      const tile = sceneCue.focusKey ? R.tiles.get(sceneCue.focusKey) : undefined;
      if (!tile) {
        if (R.camTween) R.camTween = { from: here, to: rest(), t0: now, dur: 1400, soft: true };
        return;
      }
      const spot = tile.group.getWorldPosition(new THREE.Vector3());
      const close = framed(0.74, 50, 0.16);
      close.at.lerp(spot, 0.5);
      R.camTween = {
        from: here,
        to: close,
        t0: now,
        dur: 1100,
        soft: true,
        next: { from: close, to: rest(), t0: now + 3900, dur: 1700, soft: true },
      };
      return;
    }
    if (sceneCue.mood === 'LIGHTNING') R.flashAt = now + CURTAIN_LIFT_MS;
    const from =
      sceneCue.mood === 'DEPLOY' ? framed(0.62, 64, 0.95) : sceneCue.mood === 'LIGHTNING' ? framed(0.7, 24, -0.8) : sceneCue.mood === 'FINALE' ? framed(0.6, 62, -1.3) : framed(1.42, 60, -1.0);
    R.camTween = { from, to: rest(), t0: now + cover, dur: sceneCue.mood === 'FINALE' ? 5200 : 3300, soft: true };
    // 새 라운드는 밑그림부터 다시 칠한다
    if (sceneCue.mood === 'CHARGE' && !first) R.revealFrom = now + CURTAIN_LIFT_MS;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cueKey, radius, lakeKey]);

  // 엔딩: 섬 위로 물감 폭죽이 이어진다
  const celebrateKey = celebrate?.join('|') ?? '';
  useEffect(() => {
    if (!celebrateKey || prefersReducedMotion()) return undefined;
    const colors = celebrateKey.split('|');
    let n = 0;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const R = rt.current;
      const a = hash01(n, 1) * Math.PI * 2;
      const r = hash01(n, 2) * radius * 1.3;
      R.splash?.burst(new THREE.Vector3(Math.cos(a) * r, 2.2 + hash01(n, 3) * 1.6, Math.sin(a) * r), colors[n % colors.length], 48, 1.5, 1.7);
      R.dirty = true;
      n += 1;
    }, 380);
    return () => window.clearInterval(id);
  }, [celebrateKey, radius]);

  const togglePaint = () => {
    const R = rt.current;
    // 화면에 적용된 단계가 기준이다. 자동으로 꺼진 뒤에 누르면 다시 켜진다.
    const next = R.fxLevel === 0;
    savePaintFx(next ? 'on' : 'off');
    R.fxLevel = next ? 2 : 0;
    setFxLevel(R.fxLevel);
    setFxAuto(false);
    R.fxAuto = false;
    R.dirty = true;
  };

  // ------------------------------------------------------------ 카메라 버튼
  const tweenTo = (mut: (s: THREE.Spherical) => void) => {
    const R = rt.current;
    if (!R.camera || !R.controls) return;
    const from: View = { at: R.controls.target.clone(), off: new THREE.Spherical().setFromVector3(R.camera.position.clone().sub(R.controls.target)) };
    // 연출 도중에 버튼을 누르면 원래 바라보던 가운데로 돌아가며 움직인다
    const to: View = { at: (R.camTween && R.home ? R.home.at : from.at).clone(), off: from.off.clone() };
    mut(to.off);
    to.off.phi = THREE.MathUtils.clamp(to.off.phi, MIN_POLAR, MAX_POLAR);
    to.off.radius = THREE.MathUtils.clamp(to.off.radius, R.controls.minDistance, R.controls.maxDistance);
    R.camTween = { from, to, t0: performance.now(), dur: 520 };
    R.home = { at: to.at.clone(), off: to.off.clone() };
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
        {/* 물감이 터지는 모습은 3D로 그리고, 여기에는 충돌한 팀의 물감 대결만 얹는다 */}
        {ink.filter(effect => effect.challengers.length > 0).map(effect => (
          <div key={effect.key} className="atlas-ink-pin" ref={el => {
            if (el) inkEls.current.set(effect.key, el);
            else inkEls.current.delete(effect.key);
          }}><PaintBurst ink={{ ...effect, color: undefined }} /></div>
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
        <button type="button" className={'atlas-cam-coord' + (paintButton.on ? ' is-on' : '')} aria-pressed={paintButton.on} onClick={togglePaint}
          title={paintButton.title}>{paintButton.label}</button>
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
