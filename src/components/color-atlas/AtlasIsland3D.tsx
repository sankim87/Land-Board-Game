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
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildTree3D } from '../board/board3dModels.js';
import type { AtlasBoardProps } from './AtlasBoard.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset } from './atlasAssets.js';
import {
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
const WATER_Y = -0.08;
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

const TERRAIN_TOP: Record<string, string> = {
  MEADOW: '#9BD46A',
  HARBOR: '#BDE6EE',
  FOG_RUINS: '#D9D2EE',
  LANDMARK: '#F0D9A8',
  CRYSTAL: '#CFE1FF',
  CAPITAL: '#F4E3A6',
};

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
// 캔버스 텍스처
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

/** 석호 물결 (월드 좌표로 깔리므로 이음매가 없다). */
function lagoonTexture() {
  const t = canvasTexture(256, (g, s) => {
    const grd = g.createLinearGradient(0, 0, s, s);
    grd.addColorStop(0, '#5CD3F0');
    grd.addColorStop(1, '#38BDF8');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = hash01(i, 7) * s;
      const y = hash01(i, 9) * s;
      const w = 14 + hash01(i, 11) * 22;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + w / 2, y - 6, x + w, y);
      g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 폭포 줄무늬 (세로로 흘러내린다). */
function waterfallTexture() {
  const t = canvasTexture(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let x = 0; x < s; x += 4) {
      const a = 0.45 + hash01(x, 5) * 0.45;
      g.fillStyle = `rgba(${200 + Math.floor(hash01(x, 6) * 55)},245,255,${a})`;
      g.fillRect(x, 0, 3, s);
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.fillRect(hash01(i, 8) * s, hash01(i, 9) * s, 2, 10 + hash01(i, 10) * 18);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 아래로 갈수록 투명해지는 구름 덩어리용 부드러운 원. */
function softDiscTexture() {
  return canvasTexture(128, (g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });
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
interface IslandBuild {
  group: THREE.Group;
  lagoonTex: THREE.Texture;
  fallTex: THREE.Texture;
  dispose: () => void;
  radiusWorld: number;
}

function buildIsland(R: number): IslandBuild {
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
    if (c.d <= R) {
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

  // 석호 물: 반경 R+1 칸 꼭짓점들의 볼록 껍질 (둑이 가장자리를 덮는다)
  const pts: THREE.Vector2[] = [];
  for (const c of cells) {
    if (c.d > R + 1) continue;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      pts.push(new THREE.Vector2(c.x + CELL_R * Math.sin(a), c.z + CELL_R * Math.cos(a)));
    }
  }
  const hull = convexHull(pts);
  const waterShape = new THREE.Shape(hull.map((p) => new THREE.Vector2(p.x, -p.y)));
  const waterGeo = track(new THREE.ShapeGeometry(waterShape));
  waterGeo.rotateX(-Math.PI / 2);
  // UV = 월드 xz / 4
  const pos = waterGeo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / 4;
    uv[i * 2 + 1] = pos.getZ(i) / 4;
  }
  waterGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const lagoonTex = track(lagoonTexture());
  const waterMat = track(
    new THREE.MeshStandardMaterial({ map: lagoonTex, transparent: true, opacity: 0.9, roughness: 0.25, metalness: 0.05 }),
  );
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = WATER_Y;
  water.receiveShadow = true;
  group.add(water);

  // 폭포
  const fallTex = track(waterfallTexture());
  const fallMat = track(
    new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }),
  );
  const mistTex = track(softDiscTexture());
  for (const f of fallDirs) {
    const fc = cells.find((c) => c.q === f.q && c.r === f.r)!;
    const { x, z } = fc;
    const len = Math.hypot(x, z);
    const nx = x / len;
    const nz = z / len;
    // 끊긴 둑 칸 위 물
    const pool = new THREE.Mesh(track(new THREE.CylinderGeometry(CELL_R, CELL_R, 0.02, 6)), waterMat);
    pool.position.set(x, WATER_Y, z);
    group.add(pool);
    const h = 4.2 + hash01(f.q, f.r) * 1.4;
    const fallGeo = track(new THREE.PlaneGeometry(1.25, h, 1, 1));
    const fall = new THREE.Mesh(fallGeo, fallMat);
    fall.position.set(x + nx * (CELL_R * 1.02), WATER_Y - h / 2, z + nz * (CELL_R * 1.02));
    fall.lookAt(fall.position.x + nx, fall.position.y, fall.position.z + nz);
    group.add(fall);
    // 물보라
    for (let k = 0; k < 3; k++) {
      const mist = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.7, depthWrite: false })));
      mist.position.set(fall.position.x + (k - 1) * 0.35, WATER_Y - h + 0.1 + k * 0.08, fall.position.z);
      mist.scale.setScalar(1.3 + k * 0.25);
      group.add(mist);
    }
  }

  // 둑 장식: 나무·바위 (분기점 나무 모형 재사용)
  const pebbleGeo = track(new THREE.DodecahedronGeometry(0.28, 0));
  for (const c of cells) {
    if (c.d !== RIM || isFall(c)) continue;
    const n = hash01(c.q, c.r, 2);
    const top = 0.12 + hash01(c.q, c.r) * 0.14;
    if (n < 0.38) {
      const tree = buildTree3D(0.55 + hash01(c.q, c.r, 3) * 0.25, Math.floor(n * 10) % 3);
      tree.position.set(c.x + (hash01(c.q, c.r, 4) - 0.5) * 0.6, top, c.z + (hash01(c.q, c.r, 5) - 0.5) * 0.6);
      tree.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      group.add(tree);
    } else if (n < 0.62) {
      const rockM = new THREE.Mesh(pebbleGeo, rockMat);
      rockM.scale.set(1 + n, 0.8 + n * 0.8, 1 + n * 0.5);
      rockM.rotation.y = n * 6;
      rockM.position.set(c.x + (hash01(c.q, c.r, 6) - 0.5) * 0.5, top + 0.12, c.z);
      rockM.castShadow = true;
      group.add(rockM);
    }
  }

  const radiusWorld = (RIM + 0.3) * SQ3;
  return {
    group,
    lagoonTex,
    fallTex,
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

/** 구름: 부드러운 원 스프라이트 묶음. */
function buildCloud(seed: number, tex: THREE.Texture) {
  const g = new THREE.Group();
  const n = 5 + Math.floor(hash01(seed, 1) * 4);
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false }));
    const sc = 1.6 + hash01(seed, i + 2) * 1.8;
    s.scale.set(sc * 1.4, sc, 1);
    s.position.set((i - n / 2) * 0.9 + hash01(seed, i + 9) * 0.4, hash01(seed, i + 20) * 0.5, hash01(seed, i + 30) * 0.6);
    g.add(s);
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
  teams,
  selectedKey,
  highlightKeys = [],
  trapKeys = [],
  markers = [],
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
  const [zoomPct, setZoomPct] = useState(100);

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
    loader: THREE.TextureLoader;
    shadowDirty: boolean;
    dirty: boolean;
    labelsDirty: boolean;
    labelEls: Map<string, HTMLElement>;
    pingEls: Map<string, HTMLElement>;
    pulseMats: THREE.MeshBasicMaterial[];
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
    loader: new THREE.TextureLoader(),
    shadowDirty: true,
    dirty: true,
    labelsDirty: true,
    labelEls: new Map(),
    pingEls: new Map(),
    pulseMats: [],
  });
  rt.current.onTileClick = onTileClick;

  const radius = useMemo(() => tiles.reduce((m, t) => Math.max(m, hexDist(t.q, t.r)), 0) || 3, [tiles]);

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
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'atlas-island-canvas';
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.5, 200);

    // 조명: 하늘빛 반구광 + 왼쪽 위 햇빛 (그림자)
    scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x8a6a48, 1.25));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.1);
    sun.position.set(-9, 16, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -14;
    sc.right = 14;
    sc.top = 14;
    sc.bottom = -14;
    sc.near = 1;
    sc.far = 50;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xcfe8ff, 0.55);
    fill.position.set(10, 6, -6);
    scene.add(fill);

    const island = buildIsland(radius);
    scene.add(island.group);

    // 구름 (섬 둘레를 천천히 돈다)
    const cloudTex = softDiscTexture();
    const clouds: Array<{ g: THREE.Group; a: number; r: number; y: number; speed: number }> = [];
    for (let i = 0; i < 7; i++) {
      const g = buildCloud(i + 1, cloudTex);
      const c = { g, a: (i / 7) * Math.PI * 2 + hash01(i, 2), r: island.radiusWorld + 2 + hash01(i, 3) * 6, y: -5 + hash01(i, 4) * 7, speed: 0.012 + hash01(i, 5) * 0.012 };
      g.position.set(Math.cos(c.a) * c.r, c.y, Math.sin(c.a) * c.r);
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
    // - 물·폭포·구름이 움직이는 동안만 매 프레임 그린다. 움직임 줄이기 설정이면 바뀔 때만 그린다.
    // - 탭이 숨겨지면 멈춘다. 라벨은 카메라나 타일이 바뀐 프레임에만 옮긴다.
    const reduced = prefersReducedMotion();
    let raf = 0;
    let elapsed = 0;
    let lastT = performance.now();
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
      if (!reduced) {
        island.lagoonTex.offset.set(t * 0.012, t * 0.008);
        island.fallTex.offset.y = t * 0.9;
        for (const c of clouds) {
          c.a += c.speed * dt;
          c.g.position.set(Math.cos(c.a) * c.r, c.y + Math.sin(t * 0.3 + c.a) * 0.15, Math.sin(c.a) * c.r);
        }
      }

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
      controls.update();

      // 타일 애니메이션 (점령: 위에서 떨어져 튕김, 포위 뒤집기: 한 바퀴 뒤집힘)
      let animating = false;
      for (const tr of R.tiles.values()) {
        if (!tr.anim) continue;
        const start = tr.group.userData.animStart as number;
        const dur = tr.anim === 'captured' ? 900 : 1000;
        const k = reduced ? 1 : Math.max(0, Math.min(1, (now - start) / dur));
        if (tr.anim === 'captured') {
          // 떨어진 뒤 두 번 튕김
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

      // 선택·합법 칸 고리 반짝임
      if (!reduced) {
        for (const m of R.pulseMats) m.opacity = 0.55 + Math.sin(t * 4) * 0.3;
      }

      const shadow = R.shadowDirty;
      const needRender = !reduced || R.dirty || shadow || animating;
      if (!needRender) return;
      if (shadow) {
        renderer.shadowMap.needsUpdate = true;
        R.shadowDirty = animating;
      }
      renderer.render(scene, camera);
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
          if (!el) continue;
          tr.group.getWorldPosition(v);
          v.y += tr.top;
          p0.copy(v).project(camera);
          p1.copy(v).add(right).project(camera);
          const pxPerUnit = Math.abs(p1.x - p0.x) * (w / 2);
          const x = (p0.x * 0.5 + 0.5) * w;
          const y = (-p0.y * 0.5 + 0.5) * h + pxPerUnit * 0.42;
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
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      island.dispose();
      cloudTex.dispose();
      clouds.forEach((c) => c.g.traverse((o) => ((o as THREE.Sprite).material as THREE.Material | undefined)?.dispose?.()));
      disposeGroup(tileLayer);
      R.tiles.clear();
      R.pickables = [];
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
  }, [radius, compact]);

  // ------------------------------------------------------------ 타일 층 (게임 상태가 바뀔 때마다)
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const stateKey = JSON.stringify([
    tiles.map((t) => [t.key, t.owner, t.base, t.shield, t.terrain]),
    teams.map((t) => t.id + t.main),
    selectedKey,
    highlightKeys,
    trapKeys,
    markers,
    anchorKeys,
    radius,
    compact,
  ]);
  const overlayKey = JSON.stringify([showLabels, pings]);
  useEffect(() => {
    rt.current.labelsDirty = true;
    rt.current.dirty = true;
  }, [overlayKey]);
  const prevOwner = useRef(new Map<string, string | null>());

  useEffect(() => {
    const R = rt.current;
    const layer = R.tileLayer;
    if (!layer) return;
    disposeGroup(layer, false);
    R.tiles.clear();
    R.pickables = [];
    R.pulseMats = [];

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

    const highlight = new Set(highlightKeys);
    const traps = new Set(trapKeys);
    const anchors = new Set(anchorKeys);
    const markersByTile = new Map<string, typeof markers>();
    for (const mk of markers) {
      if (!markersByTile.has(mk.tileKey)) markersByTile.set(mk.tileKey, []);
      markersByTile.get(mk.tileKey)!.push(mk);
    }

    const prismGeo = new THREE.CylinderGeometry(TILE_R, TILE_R, 1, 6, 1);
    const ringSel = hexRingGeometry(TILE_R * 1.02, TILE_R * 0.8);
    const ringLegal = hexRingGeometry(TILE_R * 0.92, TILE_R * 0.78);
    const ringAnchor = hexRingGeometry(TILE_R * 1.04, TILE_R * 0.86);
    layer.userData.geos = [prismGeo, ringSel, ringLegal, ringAnchor];

    const now = performance.now();
    const captured = new Set(capturedKeys);
    const flipped = new Set(flippedKeys);

    for (const t of tiles) {
      const { x, z } = axialToWorld(t.q, t.r);
      const owner = t.owner ? teamById.get(t.owner) : undefined;
      const height = t.base ? BASE_HEIGHT : TERRAIN_HEIGHT[t.terrain] ?? 0.3;
      const bottom = -0.25;
      const g = new THREE.Group();
      g.position.set(x, 0, z);

      // 윗면: 팀 물감 붓결 / 지형별 결 (풀·돌길·얼음·갑판·이끼돌), 옆면: 물감이 흘러내린 흙 지층
      const top = owner
        ? genSurf(`team-${owner.id}-${owner.main}`, () => paintedTopTexture(owner.main, owner.border, PATTERN_BY_TEAM[owner.id]))
        : genSurf(`terrain-${t.terrain}`, () => terrainTopTexture(t.terrain, TERRAIN_TOP[t.terrain] ?? '#A7DB7A'));
      const lipColor = owner ? owner.main : t.terrain === 'MEADOW' ? '#6FAE4A' : t.terrain === 'CRYSTAL' ? '#9DB8E8' : '#B49A74';
      const side = genSurf(`side-${lipColor}-${owner ? 1 : 0}`, () => tileSideTexture(lipColor, Boolean(owner)));
      const mats = [
        new THREE.MeshStandardMaterial({ map: side.map, bumpMap: side.bump, bumpScale: 2, roughness: 0.88 }),
        new THREE.MeshStandardMaterial({
          map: top.map,
          bumpMap: top.bump,
          bumpScale: owner ? 1.4 : 2.4,
          roughness: t.terrain === 'CRYSTAL' ? 0.35 : owner ? 0.6 : 0.82,
          metalness: t.terrain === 'CAPITAL' && !owner ? 0.15 : 0,
        }),
        new THREE.MeshStandardMaterial({ map: side.map, roughness: 0.95 }),
      ];
      const body = new THREE.Mesh(prismGeo, mats);
      body.scale.y = height - bottom;
      body.position.y = (height + bottom) / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData.tileKey = t.key;
      g.add(body);
      R.pickables.push(body);

      // 수도 받침: 어두운 육각 단
      if (t.terrain === 'CAPITAL') {
        const plinth = new THREE.Mesh(
          new THREE.CylinderGeometry(TILE_R * 0.62, TILE_R * 0.66, 0.08, 6),
          new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.5, transparent: !owner, opacity: owner ? 1 : 0.25 }),
        );
        plinth.position.y = height + 0.04;
        plinth.receiveShadow = true;
        g.add(plinth);
      }

      const addRing = (geo: THREE.BufferGeometry, color: string, y: number, pulse = false, opacity = 1) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
        m.position.y = y;
        m.renderOrder = 2;
        if (pulse) R.pulseMats.push(m.material as THREE.MeshBasicMaterial);
        g.add(m);
      };
      if (anchors.has(t.key)) addRing(ringAnchor, '#1E293B', height + 0.012);
      if (highlight.has(t.key)) addRing(ringLegal, '#FFFFFF', height + 0.014, true);
      if (selectedKey === t.key) {
        addRing(ringSel, '#FFFFFF', height + 0.016);
        addRing(hexRingGeometry(TILE_R * 0.98, TILE_R * 0.86), '#1E293B', height + 0.018);
        g.position.y += 0.12;
      }

      // 지형 모형 / 본부 스프라이트 (기존 PNG)
      const img = t.base && t.owner ? hqAsset(t.owner) : terrainAsset(t.terrain);
      if (img) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(img), transparent: true, alphaTest: 0.08 }));
        const size = t.base || t.terrain === 'CAPITAL' ? 1.95 : 1.7;
        sp.scale.set(size, size, 1);
        sp.center.set(0.5, 0.16);
        sp.position.set(0, height, -0.12);
        sp.renderOrder = 3;
        g.add(sp);
      }
      const small = (url: string, dx: number, dz: number, s = 0.62) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(url), transparent: true, alphaTest: 0.08, depthTest: false }));
        sp.scale.set(s, s, 1);
        sp.center.set(0.5, 0);
        sp.position.set(dx, height + 0.05, dz);
        sp.renderOrder = 5;
        g.add(sp);
      };
      if (t.shield) small(atlasAsset('action-shield'), 0.5, 0.1);
      if (traps.has(t.key)) small(atlasAsset('action-ink-trap'), -0.5, 0.1);
      (markersByTile.get(t.key) ?? []).slice(0, 4).forEach((mk, i) => {
        const url = mk.kind === 'CAPTURE' ? emblemAsset(mk.teamId) : atlasAsset(mk.kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap');
        small(url, -0.45 + i * 0.3, 0.45, 0.46);
      });

      layer.add(g);
      const tr: TileRuntime = { key: t.key, group: g, body, top: height, baseY: g.position.y, label: t.label, anim: null };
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
      role="application"
      aria-label="떠 있는 섬 3D 보드. 끌어서 돌리기, 휠로 확대, 오른쪽 버튼으로 끌어 이동"
    >
      <div className="atlas-island-sky" aria-hidden />
      <div ref={labelLayerRef} className="atlas-island-labels" aria-hidden>
        {showLabels &&
          tiles.map((t) => {
            const owner = t.owner ? teamById.get(t.owner) : null;
            return (
              <span
                key={t.key}
                ref={(el) => {
                  if (el) rt.current.labelEls.set(t.key, el);
                  else rt.current.labelEls.delete(t.key);
                }}
                className={`atlas-island-label ${selectedKey === t.key ? 'is-selected' : ''}`} style={owner ? { borderColor: owner.border } : undefined}>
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
              <b key={i} style={{ borderColor: p.color }}>🎯 {p.text}</b>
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

      <div className="atlas-cam" role="toolbar" aria-label="보드 보기 조절">
        <button type="button" onClick={() => zoomBy(1.2)} aria-label="확대">＋</button>
        <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="축소">－</button>
        <span className="atlas-cam-sep" />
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
    </div>
  );
};

function disposeGroup(g: THREE.Group, disposeTextures = false) {
  const geos = (g.userData.geos as THREE.BufferGeometry[] | undefined) ?? [];
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh || (o as THREE.Sprite).isSprite) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if (!m) return;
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
