import { PaintBurst } from './PaintBurst.js';
// ============================================================================
// 컬러 아틀라스 3D 보드: 하늘에 떠 있는 섬 디오라마 (San 선택 시안 B, 2026-12-09).
// - 게임 타일(반경 R)은 높이가 다른 육각 기둥이다. 지형마다 높이가 다르다.
// - 섬 몸체(둑·절벽·물·폭포)는 atlasIslandBody.ts, 게임 칸의 땅과 소품은 atlasTileMeshes.ts가 만든다.
// - 지형 모형·본부는 기존 나노바나나 PNG를 스프라이트로 세운다 (항상 카메라를 본다).
// - 좌표 라벨은 HTML 칩을 화면 위에 덧그린다 (선명도·한글 폰트 유지).
// - 붓 터치 필터는 교사가 켤 때만 씌운다 (atlasPaintFx.ts). 느린 기기는 선명도를 자동으로 낮춘다.
// - 점령은 본부에서 날아간 물감이 칸에 터지고, 그 자리에 물감이 퍼져 옆면으로 흘러내린다 (atlasSplash.ts).
// 조작: 끌어서 돌리기, 오른쪽 끌기/두 손가락 이동, 휠 확대. 버튼: 확대·축소·30° 회전·맞춤·평면 보기.
// ============================================================================
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AtlasBoardProps } from './AtlasBoard.js';
import { MeteorMark } from './Meteor.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset } from './atlasAssets.js';
import { computeBiomes, HEX_DIRS, riverPiece, type Biome } from './atlasBiomes.js';
import { TargetIcon } from '../icons/GameIcons.js';
import { buildIsland, WATER_Y, SEABED_Y } from './atlasIslandBody.js';
import { tileGeometry } from './atlasTileMeshes.js';
import { thickPaintTexture, type SurfaceTex } from './atlasTextures.js';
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
import { balloonGeometry, cloudGeometry, cloudMaterial, paintCapGeometry } from './atlasPaintMeshes.js';
import { FLIGHT_MS, revealDelay } from './atlasRevealTiming.js';
import { PaintSplash } from './atlasSplash.js';
import { borderGeometry, tintGeometry } from './atlasTerritory.js';
import { territoryEdges } from '../../../games/color-atlas/shared/territory.js';

export interface AtlasIsland3DProps extends AtlasBoardProps {
  /** 평면(2D) 보기로 바꾸는 버튼 동작. 없으면 버튼을 숨긴다. */
  onSwitchTo2D?: () => void;
  /** WebGL을 만들 수 없을 때 호출된다. */
  onWebGLError?: () => void;
}

const SQ3 = Math.sqrt(3);
const TILE_R = 0.97; // 게임 타일 반지름 (틈 0.03)
const CELL_R = 1.0; // 국경 띠가 서는 칸 반지름 (틈 없음)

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

/**
 * 3D 섬에서 팀이 칠한 칸 색 (2026-12-18, San: "3D에서 그린·선샤인이 잘 안 보인다").
 * 원인: 칸 위 테두리(collar) 원기둥이 뚜껑째 윗면을 덮어, 팀 칸이 진한 border 색으로만 보였다.
 *   골드 border #92400E는 흙색, 에메랄드 border #065F46은 숲색과 거의 같았다.
 * 1. 팀 칸 테두리는 뚜껑 없는 띠(bevelRimGeo)로 바꿔 팀 색·무늬 윗면이 보이게 한다.
 * 2. 에메랄드는 풀·숲과 색상이 가까워 청록 쪽으로, 골드는 흙과 멀어지게 밝은 노랑으로 조금 옮긴다.
 * 3. 2D 보드·점수판 색은 바꾸지 않는다.
 *
 * 2026-12-23, San: "팀 색이 약해서 타일과 구분이 모호하다".
 * 1. 다섯 팀 모두 채도를 올린다. 코발트는 어둡게, 바이올렛은 밝게 벌려 색각이 다른 학생도 밝기로 나눠 본다.
 * 2. 칠하지 않은 땅은 연하게, 영토 둘레에는 국경 띠를 둔다 (atlasTerritory.ts).
 */
export const TEAM_3D_COLOR: Record<string, { top: string; rim: string }> = {
  coral: { top: '#FF2F56', rim: '#7A0B2B' },
  cobalt: { top: '#1650EA', rim: '#0B1F66' },
  gold: { top: '#FFC20A', rim: '#8A4300' },
  emerald: { top: '#00A67E', rim: '#00453C' },
  violet: { top: '#B26BFF', rim: '#43127F' },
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

/** 그릴 픽셀 수의 상한. 4K 전광판에서도 그리는 양이 늘 비슷하다 */
const MAX_DRAW_PIXELS = 2_800_000;
/** 화면 크기와 화질 단계에 맞는 선명도 배율. 단계 0은 가로·세로를 70%로 줄여 그린다. */
function pixelRatioFor(w: number, h: number, level: number) {
  return Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_DRAW_PIXELS / Math.max(1, w * h))) * (level === 0 ? 0.7 : 1);
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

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
// 컴포넌트
// ---------------------------------------------------------------------------
interface TileRuntime {
  key: string;
  group: THREE.Group;
  selGroup: THREE.Group;
  top: number;
  baseY: number;
  label: string;
  anim: 'captured' | 'flipped' | null;
  /** 지금 주인의 물감 덮개와, 새 물감이 다 퍼질 때까지 밑에 남는 예전 물감 */
  cap?: THREE.Mesh;
  oldCap?: THREE.Mesh;
  q: number;
  r: number;
  owner: string | null;
  /** 지금 화면에 칠해져 보이는 주인. 새 물감이 다 퍼질 때까지는 예전 주인이다 */
  shown: string | null;
  height: number;
  borders: THREE.Mesh[];
  /** 국경 띠가 솟기 시작한 시각 */
  riseFrom?: number;
  /** 물감이 퍼지기 시작하는 시각. Infinity면 아직 기다린다 (포위 칸은 뒤집힐 때 칠한다) */
  pourAt?: number;
}

/** 물감이 퍼지는 시간(ms) */
const POUR_MS = 760;
/** 물감이 다 퍼진 뒤 국경 띠가 솟는 시간(ms) */
const RISE_MS = 340;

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
  /** 지금 화면에 적용된 화질 단계. 렌더 루프가 자동으로 낮추면 함께 바뀐다 */
  const [fxLevel, setFxLevel] = useState(() => (readPaintFx() === 'on' ? 2 : 1));
  const paintButton = paintFxButton(fxLevel);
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
    /** 화질 단계 (atlasPaintFx.ts). 2 붓 터치, 1 기본, 0 선명도 낮춤 */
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
    /** 칸이 바뀌어도 다시 쓰는 모양. 장면을 닫을 때 한꺼번에 비운다 */
    geoCache: Map<string, THREE.BufferGeometry>;
    /** 지금 단계(fxLevel)에 맞춰 화면 선명도를 바꾼다 */
    applyQuality?: () => void;
    loader: THREE.TextureLoader;
    shadowDirty: boolean;
    dirty: boolean;
    labelsDirty: boolean;
    labelEls: Map<string, HTMLElement>;
    pingEls: Map<string, HTMLElement>;
    pulseMats: THREE.MeshBasicMaterial[];
    animatedDecor: Array<{ obj: THREE.Object3D; kind: 'dome' | 'chest'; baseY: number; phase: number }>;
    wake?: () => void;
    /** 칸 하나의 국경 띠를 지금 보이는 주인에 맞춰 다시 세운다 */
    dressBorder?: (tr: TileRuntime) => void;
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
    geoCache: new Map(),
    loader: new THREE.TextureLoader(),
    shadowDirty: true,
    dirty: true,
    labelsDirty: true,
    labelEls: new Map(),
    pingEls: new Map(),
    pulseMats: [],
    animatedDecor: [],
    fxLevel: readPaintFx() === 'on' ? 2 : 1,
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
    renderer.setPixelRatio(pixelRatioFor(width, height, R.fxLevel));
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

    // 조명: 하늘빛 반구광 + 왼쪽 위 따뜻한 햇빛 + 반대쪽의 옅은 보조광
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
    const island = buildIsland(radius);
    scene.add(island.group);

    // 하늘과 분위기 색 (단계가 바뀌면 서서히 섞인다)
    const sky = createPaintedSky();
    scene.add(sky.mesh);
    const mood = moodColors(R.mood);
    sky.update(0, mood, 0);
    const painter = createPainter(renderer);
    painter.resize(width, height);
    R.applyQuality = () => {
      const w = host.clientWidth || 800;
      const h = host.clientHeight || 600;
      renderer.setPixelRatio(pixelRatioFor(w, h, R.fxLevel));
      renderer.setSize(w, h);
      painter.resize(w, h);
      R.dirty = true;
    };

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
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Mesh(cloudGeos[i % 3], cloudMat);
      g.scale.setScalar(0.75 + hash01(i, 8) * 0.45);
      const c = {
        g,
        a: (i / 6) * Math.PI * 2 + hash01(i, 2) * 0.5,
        r: island.radiusWorld + 4.2 + hash01(i, 3) * 6.5,
        y: -6.4 + hash01(i, 4) * 3.4,
        speed: 0.011 + hash01(i, 5) * 0.011,
      };
      g.position.set(Math.cos(c.a) * c.r, c.y, Math.sin(c.a) * c.r);
      g.rotation.y = -c.a + Math.PI / 2;
      scene.add(g);
      clouds.push(c);
    }

    // 열기구 두 대
    const toyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const balloonGeos = [balloonGeometry('#F43F5E', '#FFF3DC'), balloonGeometry('#7C5CFF', '#FFD24A')];
    const balloons = balloonGeos.map((geo, i) => {
      const g = new THREE.Mesh(geo, toyMat);
      g.scale.setScalar(1.05 - i * 0.2);
      scene.add(g);
      return { g, a: 3.9 + i * 1.75, r: island.radiusWorld + 2.6 + i * 1.6, y: 1.6 + i * 0.5 };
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
      const needV = (rw * 0.83) / Math.tan(vfov / 2);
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
      R.applyQuality?.();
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
        R.applyQuality?.();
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
          if (tr.oldCap) {
            tr.group.remove(tr.oldCap);
            tr.oldCap = undefined;
          }
          // 칠이 끝난 칸과 그 이웃의 국경을 새 영토에 맞춘다
          tr.shown = tr.owner;
          R.dressBorder?.(tr);
          for (const [dq, dr] of HEX_DIRS) {
            const next = R.tiles.get(`${tr.q + dq},${tr.r + dr}`);
            if (next) R.dressBorder?.(next);
          }
          tr.riseFrom = now;
          R.shadowDirty = true;
        } else animating = true;
      }
      for (const tr of R.tiles.values()) {
        if (tr.riseFrom === undefined) continue;
        const k = Math.min(1, (now - tr.riseFrom) / RISE_MS);
        for (const m of tr.borders) m.scale.y = Math.max(0.02, 1 - (1 - k) ** 3);
        if (k >= 1) tr.riseFrom = undefined;
        else animating = true;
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
          m.sprite.position.y = m.baseY + Math.sin(t * 0.8 + m.phase) * 0.12;
          m.sprite.scale.setScalar(m.baseScale * (1 + Math.sin(t * 1.1 + m.phase) * 0.06));
        }
        for (const isle of island.isles) isle.mesh.position.y = isle.baseY + Math.sin(t * 0.7 + isle.phase) * 0.2;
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
        for (const d of R.animatedDecor) {
          if (d.kind === 'chest') {
            d.obj.position.y = d.baseY + Math.abs(Math.sin(t * 2.2 + d.phase)) * 0.06;
          } else {
            const mat = (d.obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
            mat.opacity = 0.13 + Math.sin(t * 3.0 + d.phase) * 0.05;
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
            // 운석과 별 표시는 어느 칸인지 헷갈리지 않게 땅에 붙이고, 나머지 핀은 칸 위에 띄운다
            const ground = pin.dataset.ground === 'on';
            v.y += tr.top + (ground ? 0.05 : 1.5);
            p0.copy(v).project(camera);
            const x = (p0.x * 0.5 + 0.5) * w;
            const y = (-p0.y * 0.5 + 0.5) * h;
            pin.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, ${ground ? '-50%' : '-100%'})`;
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
      for (const d of [sky, painter, splash, envTarget, cloudMat, toyMat, ...cloudGeos, ...balloonGeos]) d.dispose();
      R.splash = undefined;
      R.env = undefined;
      R.camTween = undefined;
      disposeGroup(tileLayer, R.matCache);
      R.geoCache.forEach((g) => g.dispose());
      R.geoCache.clear();
      R.applyQuality = undefined;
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
    disposeGroup(layer, R.matCache);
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

    const getGeo = (id: string, make: () => THREE.BufferGeometry) => {
      let g = R.geoCache.get(id);
      if (!g) {
        g = make();
        R.geoCache.set(id, g);
      }
      return g;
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

    // 모양은 처음 한 번만 만들고, 보드가 바뀔 때는 다시 쓴다 (리빌 순간에 화면이 멈칫하지 않게)
    const pickGeo = getGeo('pick', () => new THREE.CylinderGeometry(TILE_R, TILE_R, 1, 6, 1));
    // 물감 덮개 3종: 흘러내린 모양이 서로 다르다
    const capGeos = [1, 2, 3].map((n) => getGeo(`cap-${n}`, () => paintCapGeometry(TILE_R, n)));
    const ringSel = getGeo('ring-sel', () => hexRingGeometry(TILE_R * 1.02, TILE_R * 0.8));
    const ringSelInner = getGeo('ring-sel-in', () => hexRingGeometry(TILE_R * 0.98, TILE_R * 0.86));
    const ringLegal = getGeo('ring-legal', () => hexRingGeometry(TILE_R * 0.92, TILE_R * 0.78));
    const ringAnchor = getGeo('ring-anchor', () => hexRingGeometry(TILE_R * 1.04, TILE_R * 0.86));
    const domeGeo = getGeo('dome', () => new THREE.SphereGeometry(TILE_R * 0.84, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52));
    const trapRingGeo = getGeo('ring-trap', () => hexRingGeometry(TILE_R * 0.86, TILE_R * 0.56));
    // 접지 그림자: 세워 둔 그림(스프라이트) 밑에 눕히는 흐린 타원. 그림이 칸 위에 앉아 보이게 한다.
    const groundGeo = getGeo('ground', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

    // 공유 재질 (R.matCache로 보드 갱신마다 재생성하지 않는다)
    // 풍경 소품 (작은 숲·언덕·풀꽃·강)
    const biomes = computeBiomes(tiles, lakeKey ? lakeKey.split('|') : []);
    // 강 조각: 1024px 그림 안 육각형 외접 반지름 500px → 칸 반지름에 맞춘 판 크기
    const riverPlaneGeo = getGeo('river', () => new THREE.PlaneGeometry((1024 / 500) * TILE_R, (1024 / 500) * TILE_R).rotateX(-Math.PI / 2));
    const fallStripGeo = getGeo('river-fall', () => new THREE.PlaneGeometry(0.29, 1));
    const landMat = getMat('land', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
    /** 칠한 물감: 젖은 듯 윤이 나고, 붓 자국 두께가 빛을 받는다. */
    const capMat = (o: { id: string; main: string; border: string }) => {
      const look = team3d(o);
      return getMat(`cap-${o.id}-${look.top}`, () => {
        const surf = genSurf(`team-${o.id}-${look.top}`, () => thickPaintTexture(look.top, look.rim, PATTERN_BY_TEAM[o.id]));
        return new THREE.MeshStandardMaterial({
          map: surf.map,
          // 햇빛과 하늘 반사가 겹쳐 팀 색이 하얗게 뜨지 않도록 조금 눌러 둔다
          color: '#EEEEEE',
          bumpMap: surf.bump,
          bumpScale: 1.4,
          roughness: 0.5,
          envMap: R.env ?? null,
          envMapIntensity: 0.12,
          emissive: look.top,
          emissiveIntensity: 0.14,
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

    for (const t of tiles) {
      const { x, z } = axialToWorld(t.q, t.r);
      const owner = t.owner ? teamById.get(t.owner) : undefined;
      const bio = biomes.get(t.key);
      const height = t.base ? BASE_HEIGHT : bio ? BIOME_HEIGHT[bio.biome] : TERRAIN_HEIGHT[t.terrain] ?? 0.3;
      const g = new THREE.Group();
      const isSelected = activeSel === t.key;
      g.position.set(x, isSelected ? 0.12 : 0, z);

      // 땅은 연한 색으로 두고, 팀이 칠한 색은 그 위에 물감 덮개로 얹는다. 땅과 소품은 한 덩어리다.
      const look = { q: t.q, r: t.r, kind: bio?.biome ?? t.terrain, height, owned: Boolean(owner), bare: Boolean(bio?.river.length || t.treasure || t.base), jitter: bio?.jitter ?? 0 };
      const land = new THREE.Mesh(getGeo(`land-${t.key}-${look.kind}-${height}-${look.owned}-${look.bare}`, () => tileGeometry(look, TILE_R, SEABED_Y)), landMat);
      land.castShadow = true;
      land.receiveShadow = true;
      g.add(land);
      // 눌렀는지 판정할 때만 쓰는 보이지 않는 기둥 (나무를 눌러 옆 칸이 골라지지 않게)
      const pick = new THREE.Mesh(pickGeo, landMat);
      pick.visible = false;
      pick.scale.y = height - SEABED_Y;
      pick.position.y = (height + SEABED_Y) / 2;
      pick.userData.tileKey = t.key;
      g.add(pick);
      R.pickables.push(pick);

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
      // 물감 두께만큼 위에 표식·강·소품을 올린다
      const ground = owner ? height + 0.05 : height;
      // 칸을 가리키는 고리는 국경 띠에 묻히지 않게 띠보다 위에 띄운다
      const ringY = owner ? height + 0.16 : ground;

      // 지형별 입체 3D 미니어처 디테일 (공유 지오메트리·재질 재사용)
      if (bio) {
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
            color: '#EAF8FF',
            emissive: '#BDE9FF',
            emissiveIntensity: 0.4,
            roughness: 0.15,
            metalness: 0.1,
            transparent: true,
            opacity: 0.13, // 보호막 아래에서도 팀 색이 보이게 옅게 둔다 (방패 그림이 함께 선다)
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
        const chestMat = getMat(`sp-${chestUrl}`, () => new THREE.SpriteMaterial({ map: tex(chestUrl), transparent: true, alphaTest: 0.08 }));
        const chestSp = new THREE.Sprite(chestMat);
        chestSp.scale.set(0.95, 0.95, 1);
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
        q.scale.set(0.3, 0.3, 1);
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
        trapRing.position.y = ringY + 0.025;
        trapRing.renderOrder = 3;
        g.add(trapRing);
      }

      if (anchors.has(t.key)) {
        const m = new THREE.Mesh(ringAnchor, anchorRingMat);
        m.position.y = ringY + 0.012;
        m.renderOrder = 2;
        g.add(m);
      }
      if (highlight.has(t.key)) {
        const m = new THREE.Mesh(ringLegal, legalRingMat);
        m.position.y = ringY + 0.014;
        m.renderOrder = 2;
        g.add(m);
      }

      // 선택 고리 (selectedKey가 바뀌어도 보드 재생성 없이 visible만 토글)
      const selGroup = new THREE.Group();
      const sOuter = new THREE.Mesh(ringSel, selWhiteMat);
      sOuter.position.y = ringY + 0.016;
      sOuter.renderOrder = 2;
      const sInner = new THREE.Mesh(ringSelInner, selDarkMat);
      sInner.position.y = ringY + 0.018;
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
        sp.position.set(0, ground, -0.12);
        sp.renderOrder = 3;
        g.add(sp);
        groundShadow(g, 0, ground, -0.1, size * 0.54, size * 0.3);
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
      const tr: TileRuntime = { key: t.key, group: g, selGroup, top: ground, baseY: g.position.y, label: t.label, anim: null, cap, oldCap, pourAt, q: t.q, r: t.r, owner: t.owner, shown: pourAt === undefined ? t.owner : before ?? null, height, borders: [] };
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

    // 국경 띠: 바깥은 팀의 진한 색, 안쪽은 흰색. 같은 팀 칸 사이 틈은 팀 색으로 메워 영토가 한 덩어리로 보이게 한다.
    // 메운 자리는 조금 진해서 칸 수를 셀 수 있다. 이웃 배치가 같은 칸은 모양을 함께 쓴다.
    const borderMat = getMat('border', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
    const white = new THREE.Color(1.12, 1.12, 1.12);
    R.dressBorder = (tr) => {
      tr.group.remove(...tr.borders);
      tr.borders = [];
      const team = teamById.get(tr.shown ?? '');
      if (!team) return;
      const look = team3d(team);
      const { border, join } = territoryEdges(tr.q, tr.r, team.id, (key) => R.tiles.get(key)?.shown);
      if (!border.length && !join.length) return;
      const geo = getGeo(`border-${look.top}-${join.join('')}-${border.join('')}`, () => {
        const parts: THREE.BufferGeometry[] = [];
        if (join.length) parts.push(tintGeometry(borderGeometry(join, CELL_R, 0, 0.05, -0.1, 0.03), new THREE.Color(look.top).multiplyScalar(0.7)));
        if (border.length) {
          parts.push(tintGeometry(borderGeometry(border, CELL_R, 0, 0.075, -0.1, 0.15), new THREE.Color(look.rim)));
          parts.push(tintGeometry(borderGeometry(border, CELL_R, 0.075, 0.175, -0.1, 0.12), white));
        }
        const merged = mergeGeometries(parts)!;
        parts.forEach((part) => part.dispose());
        return merged;
      });
      const m = new THREE.Mesh(geo, borderMat);
      m.position.y = tr.height;
      m.castShadow = true;
      m.receiveShadow = true;
      tr.group.add(m);
      tr.borders.push(m);
    };
    for (const tr of R.tiles.values()) R.dressBorder(tr);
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
      // 승부가 난 칸은 물감이 덮이는 모습이 보이게 더 바짝 다가간다
      const close = framed(sceneCue.duel ? 0.52 : 0.74, 50, 0.16);
      close.at.lerp(spot, sceneCue.duel ? 0.85 : 0.5);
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
    const next = R.fxLevel < 2;
    savePaintFx(next ? 'on' : 'auto');
    R.fxLevel = next ? 2 : 1;
    R.fxAuto = !next;
    setFxLevel(R.fxLevel);
    R.applyQuality?.();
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
        ).map(([key, list]) => {
          const marks = list.filter((p) => p.kind);
          // 이름 핀만 2개로 줄인다. 별 칸에 여러 팀이 몰려도 별은 늘 보여야 한다.
          const names = list.filter((p) => !p.kind).slice(0, 2).map((p, i) => (
            <b key={i} style={{ borderColor: p.color }}><TargetIcon size={13} color={p.color} /> {p.text}</b>
          ));
          return (
          <span
            key={`ping-${key}`}
            ref={(el) => {
              if (el) rt.current.pingEls.set(key, el);
              else rt.current.pingEls.delete(key);
            }}
            data-ground={marks.length ? 'on' : undefined}
            className={`atlas-island-ping ${marks.length ? 'is-meteor' : ''}`}
          >
            {marks.map((p) => <svg key={p.kind} viewBox="-50 -50 100 100"><MeteorMark kind={p.kind!} delay={p.delay} /></svg>)}
            {marks.length && names.length ? <span className="atlas-ping-names">{names}</span> : names}
          </span>
          );
        })}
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

/** 칸 묶음을 비운다. 모양은 geoCache, 함께 쓰는 재질은 matCache가 들고 있으므로 여기서는 그 밖의 재질만 버린다. */
function disposeGroup(g: THREE.Group, sharedMats: Map<string, THREE.Material>) {
  const shared = new Set(sharedMats.values());
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh && !(o as THREE.Sprite).isSprite) return;
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m && !shared.has(m) && m.dispose());
  });
  g.clear();
}

export default AtlasIsland3D;
