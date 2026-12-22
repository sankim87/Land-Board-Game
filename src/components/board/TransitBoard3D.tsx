import { useHops } from '../relay/useHops';
import { useWatchShow } from './useWatchShow.js';
import { isTourStage, useTrainTour } from './useTrainTour.js';
import { TourCard } from '../relay/TourCard.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import { HAZARDS, cargoPoints } from '@junction/shared/relayTurns.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { TransitBoardCanvas } from './TransitBoardCanvas.js';
import {
  buildLandmark3D,
  buildLocomotive3D,
  buildMiniatureTownhouse3D,
  buildSailboat3D,
  buildStoneArchBridge3D,
  buildTree3D,
} from './board3dModels.js';
import {
  createDetailedBoardSurfaceTextures,
  createMeadowTexture,
  createSandstoneTexture,
  createTableContactShadowTexture,
  createTurquoiseWaterTexture,
  createWoodTableTextures,
  type DetailedBoardTextureSet,
  type WoodTableTextureSet,
} from './board3dTextures.js';

interface TransitBoard3DProps {
  board: PublicBoardView;
}

interface LabelAnchor {
  id: string;
  worldPos: THREE.Vector3;
  kind: 'train' | 'landmark' | 'relayMarker' | 'stationCode';
  text: string;
  color?: string;
  textColor?: string;
  subText?: string;
  subColor?: string;
  subTextColor?: string;
  accent?: boolean;
}

type CameraPreset = 'diorama' | 'aerial' | 'bridge';

const CELL = 2.15;

function detectWebGLSupport(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGL2RenderingContext && c.getContext('webgl2'));
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const TransitBoard3D: React.FC<TransitBoard3DProps> = (props) => {
  const [webglSupported] = useState(() => (typeof window !== 'undefined' ? detectWebGLSupport() : false));
  const [contextLost, setContextLost] = useState(false);

  if (!webglSupported || contextLost) {
    return <>
      <TransitBoardCanvas {...props} fill />
      <span className="b3d-unavailable" role="status">3D를 사용할 수 없어 평면 지도로 표시합니다</span>
    </>;
  }
  return <TransitBoard3DInner {...props} onContextLost={() => setContextLost(true)} />;
};

const TransitBoard3DInner: React.FC<TransitBoard3DProps & { onContextLost: () => void }> = ({
  board,
  onContextLost,
}) => {
  const { map, trains, phase } = board;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('diorama');
  const [showCoords, setShowCoords] = useState(false);
  /** 보드 가장자리에 박힌 체스판식 좌표 눈금(A·B·C / 1·2·3). 2D 지도와 같은 키로 기억한다. */
  const [showRulers, setShowRulers] = useState(() => {
    try {
      return window.localStorage.getItem('junction.board.rulers') !== 'off';
    } catch {
      return true;
    }
  });
  const toggleRulers = () => {
    setShowRulers((v) => {
      try {
        window.localStorage.setItem('junction.board.rulers', v ? 'off' : 'on');
      } catch {
        /* 저장 못 해도 켜고 끄기는 된다 */
      }
      return !v;
    });
  };
  const rulerGroupRef = useRef<THREE.Group | null>(null);
  const showRulersRef = useRef(showRulers);
  showRulersRef.current = showRulers;
  useEffect(() => {
    if (rulerGroupRef.current) {
      rulerGroupRef.current.visible = showRulers;
      if (rendererRef.current) rendererRef.current.shadowMap.needsUpdate = true;
      requestRenderRef.current();
    }
  }, [showRulers]);
  const rulerTexturesRef = useRef<THREE.Texture[]>([]);

  // Refs for persistent Three.js objects across state updates
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const staticGroupRef = useRef<THREE.Group | null>(null);
  const liveTrainPosRef = useRef<Map<string, THREE.Vector3>>(new Map());

  const waterTexRef = useRef<THREE.CanvasTexture | null>(null);
  const sandstoneTexRef = useRef<THREE.CanvasTexture | null>(null);
  const woodTexRef = useRef<WoodTableTextureSet | null>(null);
  const meadowTexRef = useRef<THREE.CanvasTexture | null>(null);
  const shadowTexRef = useRef<THREE.CanvasTexture | null>(null);
  const boardSurfaceTexRef = useRef<DetailedBoardTextureSet | null>(null);

  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});

  const boardW = (map.cols - 1) * CELL;
  const boardD = (map.rows - 1) * CELL;

  const worldOf = useCallback(
    (col: number, row: number, y = 0): THREE.Vector3 => {
      return new THREE.Vector3(
        col * CELL - boardW / 2,
        y,
        row * CELL - boardD / 2,
      );
    },
    [boardW, boardD],
  );

  const stationWorld = useCallback(
    (stationId: string, y = 0): THREE.Vector3 => {
      const s = map.stations[stationId];
      return worldOf(s?.col ?? 0, s?.row ?? 0, y);
    },
    [map.stations, worldOf],
  );

  // Structural keys decouple Three.js scene rebuilds from 1-second server clock ticks!
  const staticLayoutKey = useMemo(() => {
    const bridges = Object.values(map.edges)
      .filter((e) => e.isBridge)
      .map((e) => e.id)
      .sort()
      .join(',');
    const landmarks = Object.values(map.stations)
      .filter((s) => Boolean(s.name))
      .map((s) => `${s.id}:${s.name}`)
      .sort()
      .join(',');
    const lakes = map.lakes?.map((l) => `${l.col},${l.row}`).join('|') ?? '';
    return `${map.cols}x${map.rows}:r${map.riverAfterCol}:w[${lakes}]:b[${bridges}]:l[${landmarks}]`;
  }, [map]);

  const relay = board.relay;
  const relayFleet = useRef(new Map<string, THREE.Group>());
  const relayHeadingRef = useRef(new Map<string, number>());
  const relayPosRef = useRef(new Map<string, THREE.Vector3>());
  const fleetKey = relay ? trains.map(t => t.stationId).join('|') : '';
  const scoreKey = relay && [JSON.stringify(relay.turn.cargo), relay.claimed.join('|'), relay.turn.teams.map(x => x.destination).join('|'), relay.turn.forecasts?.map(x => x.edge).join('|'), relay.turn.events.length, relay.turn.log.length, relay.stage].join('/');
  // 선로·역·열차 모형을 다시 만드는 조건. 열차 이동은 fleetKey가 따로 처리한다.
  const dynamicSceneKey = `${phase}##${board.round}##${trains.map((t) => `${t.id}:${t.color}`).join('|')}`;

  // Keep fresh state in a ref so structural-key effects read current values without firing on clock ticks
  const latestStateRef = useRef({ map, trains, worldOf, stationWorld });
  latestStateRef.current = { map, trains, worldOf, stationWorld };

  // Compute screen-projected 3D label anchors
  const labelAnchors = useMemo<LabelAnchor[]>(() => {
    const {
      map: curMap,
      trains: curTrains,
      worldOf: curWorldOf,
      stationWorld: curStationWorld,
    } = latestStateRef.current;
    const list: LabelAnchor[] = [];

    if (relay) {
      const deliveryIds = relay.ring;
      const deliverySet = new Set(deliveryIds);
      for (const id of deliveryIds) {
        const claimed = relay.claimed.includes(id);
        list.push({
          id: 'goal-' + id, kind: 'relayMarker', worldPos: curStationWorld(id, 0.38),
          text: curMap.stations[id].code + ' · ' + cargoPoints(relay.turn.cargo, id, !claimed),
          color: claimed ? '#9aebd7' : '#ffcf61', textColor: '#143849',
          // 이 역을 노리는 모둠을 모두에게 보여 준다.
          ...(relay.stage !== 'watch' && relay.turn.teams.some(x => x.destination === id) ? {
            subText: '← ' + relay.turn.teams.filter(x => x.destination === id)
              .map(x => curTrains.find(t => t.id === x.id)?.numberLabel).join('·') + '호',
            subColor: '#143849',
            subTextColor: '#fff',
          } : {}),
        });
      }
      const railMid = (edgeId: string, y: number) => {
        const edge = curMap.edges[edgeId];
        return curStationWorld(edge.from, y).lerp(curStationWorld(edge.to, y), 0.5);
      };
      for (const x of relay.turn.forecasts ?? []) {
        list.push({
          id: 'forecast-' + x.edge, kind: 'relayMarker', worldPos: railMid(x.edge, 0.45),
          text: '⚠ ' + HAZARDS[x.kind], color: '#ffc83d', textColor: '#3a2500', accent: true,
        });
      }
      for (const x of relay.turn.barriers) {
        if (x.brokenAt !== undefined) continue;
        const owner = curTrains.find(t => t.id === x.teams[0]);
        // 배송역 이름표를 가리지 않도록 반대쪽 역으로 붙인다.
        const { from, to } = curMap.edges[x.edge];
        const lean = deliverySet.has(from) ? 0.85 : deliverySet.has(to) ? 0.15 : 0.5;
        list.push({
          id: 'wall-' + x.edge, kind: 'relayMarker',
          worldPos: curStationWorld(from, 0.7).lerp(curStationWorld(to, 0.7), lean),
          text: [
            x.hazard && '⚠ ' + HAZARDS[x.hazard],
            x.teams.length && '🚧 ' + x.teams.map(id => curTrains.find(t => t.id === id)?.numberLabel).join('·') + '호',
          ].filter(Boolean).join(' '),
          color: owner?.color ?? '#ff9f1c', textColor: owner?.textOnColor ?? '#fff', accent: true,
        });
      }
      for (const ev of relay.turn.events) {
        list.push({
          id: 'event-' + ev.team, kind: 'relayMarker',
          worldPos: ev.kind === 'deliver' ? curStationWorld(ev.station, 1.7) : railMid(ev.edge, 1.7),
          text: ev.kind === 'deliver' ? '+' + ev.points + '점!' : ev.kind === 'break' ? '−2칸!' : '멈춤!',
          color: ev.kind === 'deliver' ? '#00695c' : '#c52f22', textColor: '#fff', accent: true,
        });
      }
    }

    // 1. Named Landmarks & Optional Station Coordinates
    for (const st of Object.values(curMap.stations)) {
      const base = curWorldOf(st.col, st.row, 0);
      if (st.name && !relay) {
        list.push({
          id: `lm_${st.id}`,
          worldPos: new THREE.Vector3(base.x, 0.25, base.z + 0.52),
          kind: 'landmark',
          // 좌표를 켜면 이름 앞에 좌표도 붙인다(이름 있는 역도 몇 행·몇 열인지 보이게)
          text: showCoords ? `${st.code} ${st.name}` : st.name,
        });
      } else if (showCoords) {
        // 기차가 서 있는 역은 기차 이름표에 좌표가 가려지기 쉬워 우선순위를 높이고 역 아래쪽에 둔다.
        const occupied = curTrains.some((t) => t.stationId === st.id);
        list.push({
          id: `cd_${st.id}`,
          worldPos: new THREE.Vector3(base.x, 0.14, base.z + (occupied ? 0.62 : 0.38)),
          kind: 'stationCode',
          text: st.code,
          accent: occupied,
        });
      }
    }

    // 2. Train Number Badges hovering right above each 3D locomotive
    const byStation = new Map<string, typeof curTrains>();
    for (const t of curTrains) {
      const arr = byStation.get(t.stationId) ?? [];
      arr.push(t);
      byStation.set(t.stationId, arr);
    }
    for (const [stId, groupTrains] of byStation.entries()) {
      const base = curStationWorld(stId, 0);
      groupTrains.forEach((tr, i) => {
        const angle = (i * 2 * Math.PI) / Math.max(1, groupTrains.length);
        const spread = groupTrains.length === 1 ? 0 : 0.42;
        list.push({
          id: `tr_${tr.id}`,
          worldPos: new THREE.Vector3(
            base.x + Math.cos(angle) * spread,
            1.08,
            base.z + Math.sin(angle) * spread,
          ),
          kind: 'train',
          text: `${tr.numberLabel}`,
          color: tr.color,
          textColor: tr.textOnColor,
        });
      });
    }

    return list;
  }, [staticLayoutKey, dynamicSceneKey, showCoords, fleetKey, scoreKey]);

  const labelAnchorsRef = useRef<LabelAnchor[]>(labelAnchors);
  labelAnchorsRef.current = labelAnchors;

  useEffect(() => {
    requestRenderRef.current();
  }, [labelAnchors]);

  // Compute preset camera poses cleanly scaled to map size (6x6 or 8x8)
  const computePresetCamera = useCallback(
    (preset: CameraPreset): { pos: THREE.Vector3; target: THREE.Vector3 } => {
      const span = Math.max(boardW, boardD);
      const riverX = (map.riverAfterCol + 0.5) * CELL - boardW / 2;

      if (preset === 'aerial') {
        return {
          pos: new THREE.Vector3(0, span * 2.02, span * 0.28),
          target: new THREE.Vector3(0, 0, 0.08),
        };
      }
      if (preset === 'bridge') {
        return {
          pos: new THREE.Vector3(riverX - 4.1, 4.5, 5.8),
          target: new THREE.Vector3(riverX, 0.15, -0.2),
        };
      }
      const host = canvasHostRef.current;
      const aspect = host?.clientWidth && host.clientHeight ? host.clientWidth / host.clientHeight : 1;
      const scale = (span + 2.6) * Math.max(1, 1.03 / aspect);
      return {
        pos: new THREE.Vector3(-scale * 0.17, scale * 1.52, scale * 1.12),
        target: new THREE.Vector3(0, 0, 0.65),
      };
    },
    [boardW, boardD, map.riverAfterCol],
  );

  const selectCameraPreset = useCallback(
    (preset: CameraPreset) => {
      setCameraPreset(preset);
      restTour();
      const goal = computePresetCamera(preset);
      if (prefersReducedMotion() && cameraRef.current && controlsRef.current) {
        cameraRef.current.position.copy(goal.pos);
        controlsRef.current.target.copy(goal.target);
        controlsRef.current.update();
        cameraGoalRef.current = null;
      } else {
        cameraGoalRef.current = goal;
      }
      requestRenderRef.current();
    },
    [computePresetCamera],
  );

  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;

  // -------------------- 1. INITIALIZE THREE.JS SCENE & DEMAND-DRIVEN LOOP --------------------
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 260);

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 120);
    const initialPose = computePresetCamera('diorama');
    camera.position.copy(initialPose.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Bake shadows only when board meshes actually change — zero per-frame shadow re-render cost!
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialPose.target);
    controls.enableDamping = !prefersReducedMotion();
    controls.dampingFactor = 0.095;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 4.6;
    controls.maxDistance = 74;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI / 2.22;
    controls.update();
    controlsRef.current = controls;

    // Sunlit Museum Tabletop Lighting Rig (fast directional specular sheen on satin wood, zero PMREM overhead)
    const hemi = new THREE.HemisphereLight(0xf6f9ff, 0xcab08a, 1.05);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e0, 1.75);
    sun.position.set(-10, 17, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 48;
    const d = 13.5;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    // Clean angled skylight dedicated to smooth specular reflection gliding across the varnished wood planks
    const specularSkylight = new THREE.DirectionalLight(0xfffaf0, 1.55);
    specularSkylight.position.set(6, 9.5, -14);
    scene.add(specularSkylight);

    // Procedural Tactile PBR Textures
    const woodTex = createWoodTableTextures();
    const waterTex = createTurquoiseWaterTexture();
    const sandstoneTex = createSandstoneTexture();
    const meadowTex = createMeadowTexture();
    const shadowTex = createTableContactShadowTexture();
    woodTexRef.current = woodTex;
    waterTexRef.current = waterTex;
    sandstoneTexRef.current = sandstoneTex;
    meadowTexRef.current = meadowTex;
    shadowTexRef.current = shadowTex;

    const staticGroup = new THREE.Group();
    const dynamicGroup = new THREE.Group();
    scene.add(staticGroup);
    scene.add(dynamicGroup);
    staticGroupRef.current = staticGroup;
    dynamicGroupRef.current = dynamicGroup;

    // True On-Demand Render Loop: silky 60fps while dragging/zooming/gliding, 0% GPU/CPU when settled!
    let rafId = 0;
    let disposed = false;
    let needsRender = true;
    let inControlsUpdate = false;
    let lastFrameMs = performance.now();
    const prevCamPos = new THREE.Vector3();
    const prevTarget = new THREE.Vector3();
    const projVec = new THREE.Vector3();

    const LABEL_PRIORITY: Record<LabelAnchor['kind'], number> = {
      relayMarker: 9,
      train: 8,
      landmark: 4,
      stationCode: 1,
    };

    // 확대하면 좌표·이름표 글씨도 함께 커지게: 처음 카메라 거리 대비 배율을 CSS 변수로 넘긴다.
    const baseCamDist = Math.max(1, initialPose.pos.distanceTo(initialPose.target));
    let lastZoomVar = '';
    const projectLabels = () => {
      const cw = renderer.domElement.clientWidth;
      const ch = renderer.domElement.clientHeight;
      if (cw <= 0 || ch <= 0) return;
      const camDist = camera.position.distanceTo(controls.target);
      const zoomVar = Math.min(2.4, Math.max(0.9, baseCamDist / Math.max(0.5, camDist))).toFixed(2);
      if (zoomVar !== lastZoomVar && containerRef.current) {
        lastZoomVar = zoomVar;
        containerRef.current.style.setProperty('--b3d-zoom', zoomVar);
      }

      // U-4: Project and resolve 2D screen-space overlaps in priority order so badges stay legible.
      const items: Array<{
        anchor: LabelAnchor;
        el: HTMLElement;
        sx: number;
        sy: number;
        w: number;
        h: number;
        prio: number;
      }> = [];

      for (const anchor of labelAnchorsRef.current) {
        const el = labelRefs.current.get(anchor.id);
        if (!el) continue;
        const livePos = anchor.kind === 'train' ? liveTrainPosRef.current.get(anchor.id) : undefined;
        projVec.copy(livePos ?? anchor.worldPos).project(camera);
        if (projVec.z > 1) {
          el.style.opacity = '0';
          continue;
        }
        const sx = (projVec.x * 0.5 + 0.5) * cw;
        const sy = (-projVec.y * 0.5 + 0.5) * ch;
        const inView = sx > -40 && sx < cw + 40 && sy > -30 && sy < ch + 30;
        if (!inView) {
          el.style.opacity = '0';
          continue;
        }
        const w = Math.max(
          24,
          el.offsetWidth ||
            (anchor.text.length + (anchor.subText?.length ?? 0)) * 8 + (anchor.subText ? 26 : 14),
        );
        const h = Math.max(18, el.offsetHeight || 22);
        const prio =
          anchor.kind === 'stationCode' && anchor.accent
            ? 8.7 // 기차가 서 있는 역 좌표는 기차 번호표보다 먼저 자리를 잡는다
            : LABEL_PRIORITY[anchor.kind] + (anchor.accent ? 0.5 : 0);
        items.push({ anchor, el, sx, sy, w, h, prio });
      }

      items.sort((a, b) => b.prio - a.prio);

      const placed: Array<{ l: number; r: number; t: number; b: number }> = [];
      const pad = 3;
      const overlaps = (x: number, y: number, w: number, h: number) => {
        const l = x - w / 2 - pad;
        const r = x + w / 2 + pad;
        const t = y - h / 2 - pad;
        const b = y + h / 2 + pad;
        for (const box of placed) {
          if (l < box.r && r > box.l && t < box.b && b > box.t) return true;
        }
        return false;
      };

      const offsets: Array<[number, number]> = [
        [0, 0],
        [0, -24],
        [0, 24],
        [34, -18],
        [-34, -18],
        [34, 18],
        [-34, 18],
        [0, -44],
        [0, 44],
        [52, 0],
        [-52, 0],
      ];

      for (const item of items) {
        let finalX = item.sx;
        let finalY = item.sy;
        let found = false;

        for (const [dx, dy] of offsets) {
          const cx = Math.max(item.w / 2 + 4, Math.min(cw - item.w / 2 - 4, item.sx + dx));
          const cy = Math.max(item.h / 2 + 4, Math.min(ch - item.h / 2 - 44, item.sy + dy));
          if (!overlaps(cx, cy, item.w, item.h)) {
            finalX = cx;
            finalY = cy;
            found = true;
            break;
          }
        }

        const isLowPriority =
          item.anchor.kind === 'stationCode' && !item.anchor.accent;
        if (!found && isLowPriority) {
          item.el.style.opacity = '0';
          continue;
        }

        placed.push({
          l: finalX - item.w / 2 - pad,
          r: finalX + item.w / 2 + pad,
          t: finalY - item.h / 2 - pad,
          b: finalY + item.h / 2 + pad,
        });
        item.el.style.opacity = '1';
        item.el.style.transform = `translate3d(${finalX.toFixed(1)}px, ${finalY.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    };

    const renderStep = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const dt = Math.min(Math.max((now - lastFrameMs) / 1000, 0.008), 0.05);
      lastFrameMs = now;
      needsRender = false;

      // Smooth preset camera glide (snaps instantly when prefers-reduced-motion is set)
      if (cameraGoalRef.current) {
        if (prefersReducedMotion()) {
          camera.position.copy(cameraGoalRef.current.pos);
          controls.target.copy(cameraGoalRef.current.target);
          cameraGoalRef.current = null;
        } else {
          camera.position.lerp(cameraGoalRef.current.pos, Math.min(1, dt * 7));
          controls.target.lerp(cameraGoalRef.current.target, Math.min(1, dt * 7));
          if (
            camera.position.distanceTo(cameraGoalRef.current.pos) < 0.03 &&
            controls.target.distanceTo(cameraGoalRef.current.target) < 0.03
          ) {
            camera.position.copy(cameraGoalRef.current.pos);
            controls.target.copy(cameraGoalRef.current.target);
            cameraGoalRef.current = null;
          }
        }
      }

      prevCamPos.copy(camera.position);
      prevTarget.copy(controls.target);
      inControlsUpdate = true;
      controls.update();
      inControlsUpdate = false;

      const cameraStillMoving =
        camera.position.distanceToSquared(prevCamPos) > 1e-5 ||
        controls.target.distanceToSquared(prevTarget) > 1e-5;

      renderer.render(scene, camera);
      projectLabels();

      if (cameraGoalRef.current !== null || cameraStillMoving || needsRender) {
        rafId = window.requestAnimationFrame(renderStep);
      }
    };

    const requestRender = () => {
      if (disposed || inControlsUpdate) return;
      needsRender = true;
      if (!rafId) {
        lastFrameMs = performance.now();
        rafId = window.requestAnimationFrame(renderStep);
      }
    };
    requestRenderRef.current = requestRender;

    // Cancel automatic preset glide if user manually drags/zooms
    const onControlStart = () => {
      cameraGoalRef.current = null;
      requestRender();
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    const handlePointerMove = (ev: PointerEvent) => {
      if (ev.buttons > 0) {
        requestRender();
      }
    };

    const handlePointerDown = () => {
      requestRender();
    };

    const handlePointerUp = () => {
      requestRender();
    };

    const handleWheel = () => {
      requestRender();
    };

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      onContextLostRef.current();
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('wheel', handleWheel, { passive: true });
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    // Responsive ResizeObserver
    const ro = new ResizeObserver(() => {
      const w = Math.max(host.clientWidth, 300);
      const h = Math.max(host.clientHeight, 240);
      if (Math.abs(camera.aspect - w / h) > 0.02 && camera.position.distanceTo(controls.target) > boardW) {
        const pose = computePresetCamera('diorama');
        camera.position.setLength(pose.pos.length());
        controls.update();
      }
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(host);

    requestRender();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      woodTex.map.dispose();
      woodTex.bumpMap.dispose();
      woodTex.roughnessMap.dispose();
      waterTex.dispose();
      sandstoneTex.dispose();
      meadowTex.dispose();
      shadowTex.dispose();
      if (boardSurfaceTexRef.current) {
        boardSurfaceTexRef.current.westMap.dispose();
        boardSurfaceTexRef.current.westBump.dispose();
        boardSurfaceTexRef.current.westRough.dispose();
        boardSurfaceTexRef.current.eastMap.dispose();
        boardSurfaceTexRef.current.eastBump.dispose();
        boardSurfaceTexRef.current.eastRough.dispose();
        boardSurfaceTexRef.current = null;
      }
      renderer.dispose();
    };
  }, [computePresetCamera]);

  // -------------------- 2. BUILD WOOD TABLETOP, DETAILED BOARD DECK, CANAL, BRIDGES & LANDMARKS --------------------
  useEffect(() => {
    const group = staticGroupRef.current;
    const woodTex = woodTexRef.current;
    const waterTex = waterTexRef.current;
    const sandstoneTex = sandstoneTexRef.current;
    const meadowTex = meadowTexRef.current;
    const shadowTex = shadowTexRef.current;
    if (!group || !woodTex || !waterTex || !sandstoneTex || !meadowTex || !shadowTex) return;

    group.clear();
    if (boardSurfaceTexRef.current) {
      boardSurfaceTexRef.current.westMap.dispose();
      boardSurfaceTexRef.current.westBump.dispose();
      boardSurfaceTexRef.current.westRough.dispose();
      boardSurfaceTexRef.current.eastMap.dispose();
      boardSurfaceTexRef.current.eastBump.dispose();
      boardSurfaceTexRef.current.eastRough.dispose();
      boardSurfaceTexRef.current = null;
    }

    const riverX = (map.riverAfterCol + 0.5) * CELL - boardW / 2;
    const riverW = CELL * 0.72;
    const marginX = 1.45;
    const marginZ = 1.35;
    const totalW = boardW + marginX * 2;
    const totalD = boardD + marginZ * 2;

    const leftEdge = -totalW / 2;
    const rightEdge = totalW / 2;
    const westWidth = riverX - riverW / 2 - leftEdge;
    const eastWidth = rightEdge - (riverX + riverW / 2);

    // 1. Clean Light-Reflecting Satin Wood Tabletop Floor (zero scrolling water overload!)
    const woodTablePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(totalW * 4.8, totalD * 4.8),
      new THREE.MeshStandardMaterial({
        map: woodTex.map,
        bumpMap: woodTex.bumpMap,
        bumpScale: 0.016,
        roughnessMap: woodTex.roughnessMap,
        roughness: 0.96,
        metalness: 0.06,
        envMapIntensity: 1.25,
      }),
    );
    woodTablePlane.rotation.x = -Math.PI / 2;
    woodTablePlane.position.y = -0.56;
    woodTablePlane.receiveShadow = true;
    group.add(woodTablePlane);

    // Soft grounded contact shadow resting on the polished wood tabletop beneath the board plinth
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(totalW + 1.8, totalD + 1.8),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -0.552;
    group.add(contactShadow);

    // 2. Handcrafted Walnut & Brushed-Brass Tabletop Diorama Plinth Frame
    const walnutFrameMat = new THREE.MeshStandardMaterial({
      color: 0x5c3e26,
      roughness: 0.36,
      metalness: 0.08,
      envMapIntensity: 1.1,
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xd9a742,
      roughness: 0.28,
      metalness: 0.80,
      envMapIntensity: 1.25,
    });

    const frameThick = 0.24;
    const frameH = 0.58;
    const outerW = totalW + frameThick * 2;
    const outerD = totalD + frameThick * 2;

    // Solid bottom plinth base tray supporting both land slabs and the recessed canal
    const baseTray = new THREE.Mesh(new THREE.BoxGeometry(outerW, 0.14, outerD), walnutFrameMat);
    baseTray.position.set(0, -0.49, 0);
    baseTray.castShadow = true;
    baseTray.receiveShadow = true;
    group.add(baseTray);

    // Four beveled walnut perimeter moldings enclosing the board cleanly on the table
    const northFrame = new THREE.Mesh(new THREE.BoxGeometry(outerW, frameH, frameThick), walnutFrameMat);
    northFrame.position.set(0, -0.27, -totalD / 2 - frameThick / 2);
    northFrame.castShadow = true;
    northFrame.receiveShadow = true;
    group.add(northFrame);

    const southFrame = northFrame.clone();
    southFrame.position.z = totalD / 2 + frameThick / 2;
    group.add(southFrame);

    const westFrame = new THREE.Mesh(new THREE.BoxGeometry(frameThick, frameH, totalD), walnutFrameMat);
    westFrame.position.set(-totalW / 2 - frameThick / 2, -0.27, 0);
    westFrame.castShadow = true;
    westFrame.receiveShadow = true;
    group.add(westFrame);

    const eastFrame = westFrame.clone();
    eastFrame.position.x = totalW / 2 + frameThick / 2;
    group.add(eastFrame);

    // Subtle brushed-brass inlay strips along top of walnut perimeter frame
    const brassNS = new THREE.BoxGeometry(outerW - 0.08, 0.025, 0.045);
    const brassEW = new THREE.BoxGeometry(0.045, 0.025, outerD - 0.08);
    for (const bz of [-totalD / 2 - frameThick / 2, totalD / 2 + frameThick / 2]) {
      const trim = new THREE.Mesh(brassNS, brassTrimMat);
      trim.position.set(0, 0.03, bz);
      group.add(trim);
    }
    for (const bx of [-totalW / 2 - frameThick / 2, totalW / 2 + frameThick / 2]) {
      const trim = new THREE.Mesh(brassEW, brassTrimMat);
      trim.position.set(bx, 0.03, 0);
      group.add(trim);
    }

    // 3. Calm Glassy Resin River Canal (confined strictly inside the recessed board channel!)
    const canalWater = new THREE.Mesh(
      new THREE.PlaneGeometry(riverW + 0.16, totalD - 0.02),
      new THREE.MeshStandardMaterial({
        map: waterTex,
        color: 0x45c4d4,
        roughness: 0.18,
        metalness: 0.10,
        envMapIntensity: 1.25,
      }),
    );
    canalWater.rotation.x = -Math.PI / 2;
    canalWater.position.set(riverX, -0.18, 0);
    canalWater.receiveShadow = true;
    group.add(canalWater);

    // 4. Board-Aligned High-Detail Architectural & Cartographic Surface Slabs
    const boardSurfaces = createDetailedBoardSurfaceTextures({
      cols: map.cols,
      rows: map.rows,
      riverAfterCol: map.riverAfterCol,
      cellSize: CELL,
      marginX,
      marginZ,
      westWidth,
      eastWidth,
    });
    boardSurfaceTexRef.current = boardSurfaces;

    const westTopMat = new THREE.MeshStandardMaterial({
      map: boardSurfaces.westMap,
      bumpMap: boardSurfaces.westBump,
      bumpScale: 0.022,
      roughnessMap: boardSurfaces.westRough,
      roughness: 0.94,
      metalness: 0.03,
      envMapIntensity: 0.72,
    });
    const eastTopMat = new THREE.MeshStandardMaterial({
      map: boardSurfaces.eastMap,
      bumpMap: boardSurfaces.eastBump,
      bumpScale: 0.022,
      roughnessMap: boardSurfaces.eastRough,
      roughness: 0.94,
      metalness: 0.03,
      envMapIntensity: 0.72,
    });
    const cliffSideMat = new THREE.MeshStandardMaterial({
      map: sandstoneTex,
      color: 0xe6d6b8,
      roughness: 0.86,
    });

    const slabH = 0.44;
    const westSlab = new THREE.Mesh(
      new THREE.BoxGeometry(westWidth, slabH, totalD),
      [cliffSideMat, cliffSideMat, westTopMat, cliffSideMat, cliffSideMat, cliffSideMat],
    );
    westSlab.position.set(leftEdge + westWidth / 2, -slabH / 2, 0);
    westSlab.receiveShadow = true;
    westSlab.castShadow = true;
    group.add(westSlab);

    const eastSlab = new THREE.Mesh(
      new THREE.BoxGeometry(eastWidth, slabH, totalD),
      [cliffSideMat, cliffSideMat, eastTopMat, cliffSideMat, cliffSideMat, cliffSideMat],
    );
    eastSlab.position.set(riverX + riverW / 2 + eastWidth / 2, -slabH / 2, 0);
    eastSlab.receiveShadow = true;
    eastSlab.castShadow = true;
    group.add(eastSlab);

    // Carved Sandstone Embankment Coping Stones along the river shores
    const copingMat = new THREE.MeshStandardMaterial({ color: 0xeae0cc, roughness: 0.72 });
    const copingGeom = new THREE.BoxGeometry(0.11, 0.05, totalD);
    for (const sx of [riverX - riverW / 2 + 0.04, riverX + riverW / 2 - 0.04]) {
      const coping = new THREE.Mesh(copingGeom, copingMat);
      coping.position.set(sx, 0.025, 0);
      coping.receiveShadow = true;
      group.add(coping);
    }

    // 턴제 지도의 호수: 돌 테두리를 두른 얕은 물. 이 자리에는 역과 선로가 없다.
    for (const lake of map.lakes ?? []) {
      const p = worldOf(lake.col, lake.row, 0);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(CELL * 0.5, CELL * 0.54, 0.09, 36), copingMat);
      rim.position.set(p.x, 0.045, p.z);
      rim.receiveShadow = true;
      const water = new THREE.Mesh(new THREE.CircleGeometry(CELL * 0.45, 36), canalWater.material);
      water.rotation.x = -Math.PI / 2;
      water.position.set(p.x, 0.095, p.z);
      water.receiveShadow = true;
      group.add(rim, water);
    }

    // 5. Raised Layered Botanical Parks + Sculpted Miniature Trees
    const parkMat = new THREE.MeshStandardMaterial({
      map: meadowTex,
      color: 0xc8e4b6,
      roughness: 0.88,
      envMapIntensity: 0.55,
    });
    const parkCurbMat = new THREE.MeshStandardMaterial({ color: 0xe0d5bf, roughness: 0.78 });

    // 공원과 나무의 바닥 면적이 강이나 호수 테두리에 닿으면 배치하지 않는다.
    const dry = (x: number, z: number, halfW: number, halfD: number) =>
      Math.abs(x - riverX) > riverW / 2 + halfW && !(map.lakes ?? []).some((lake) => {
        const p = worldOf(lake.col, lake.row, 0);
        return Math.hypot(Math.max(0, Math.abs(x - p.x) - halfW), Math.max(0, Math.abs(z - p.z) - halfD)) <= CELL * 0.54;
      });
    // Southwest Botanical Park
    const swParkW = CELL * 2.1;
    const swParkD = CELL * 1.95;
    const swPark = new THREE.Mesh(
      new THREE.BoxGeometry(swParkW, 0.06, swParkD),
      [parkCurbMat, parkCurbMat, parkMat, parkCurbMat, parkCurbMat, parkCurbMat],
    );
    swPark.position.set(-boardW / 2 + CELL * 0.85, 0.03, boardD / 2 - CELL * 0.78);
    swPark.receiveShadow = true;
    if (dry(swPark.position.x, swPark.position.z, swParkW / 2, swParkD / 2)) group.add(swPark);

    // Northwest Meadow Terrace
    const nwParkW = CELL * 2.15;
    const nwParkD = CELL * 1.25;
    const nwPark = new THREE.Mesh(
      new THREE.BoxGeometry(nwParkW, 0.06, nwParkD),
      [parkCurbMat, parkCurbMat, parkMat, parkCurbMat, parkCurbMat, parkCurbMat],
    );
    nwPark.position.set(-boardW / 2 + CELL * 1.45, 0.03, -boardD / 2 + CELL * 0.35);
    nwPark.receiveShadow = true;
    if (dry(nwPark.position.x, nwPark.position.z, nwParkW / 2, nwParkD / 2)) group.add(nwPark);

    // Cluster charming 3D trees in both parks (kept outside rail grid lines!)
    const treeSpots: Array<[number, number, number, number]> = [
      [-boardW / 2 - 0.55, boardD / 2 - 0.45, 1.05, 0],
      [-boardW / 2 - 0.32, boardD / 2 - 1.25, 0.88, 1],
      [-boardW / 2 + 0.45, boardD / 2 - 1.45, 0.92, 0],
      [-boardW / 2 + 1.45, boardD / 2 - 0.55, 1.0, 2],
      [-boardW / 2 + 0.52, -boardD / 2 - 0.52, 0.95, 1],
      [-boardW / 2 + 2.52, -boardD / 2 - 0.45, 0.86, 0],
      [boardW / 2 + 0.58, -boardD / 2 + 0.82, 0.9, 2],
      [boardW / 2 + 0.55, boardD / 2 - 1.15, 0.85, 1],
    ];
    for (const [tx, tz, sc, variant] of treeSpots) {
      if (!dry(tx, tz, 0.5 * sc, 0.5 * sc)) continue;
      const tree = buildTree3D(sc, variant);
      tree.position.set(tx, 0.05, tz);
      group.add(tree);
    }

    // 6. Sculpted Miniature Townhouses inside blocks
    for (let r = 0; r < map.rows - 1; r += 1) {
      for (let c = 0; c < map.cols - 1; c += 1) {
        if (c === map.riverAfterCol) continue;
        if (map.lakes?.some(({ row, col }) => (row === r || row === r + 1) && (col === c || col === c + 1))) continue;
        if ((r * 3 + c) % 2 !== 0) continue;

        const cx = (c + 0.5) * CELL - boardW / 2;
        const cz = (r + 0.5) * CELL - boardD / 2;
        const h1 = buildMiniatureTownhouse3D(r * 7 + c * 3);
        h1.position.set(cx - 0.24, 0, cz - 0.16);
        h1.rotation.y = ((r + c) % 4) * (Math.PI / 2);
        group.add(h1);

        const h2 = buildMiniatureTownhouse3D(r * 11 + c * 5 + 1);
        h2.position.set(cx + 0.24, 0, cz + 0.18);
        h2.rotation.y = ((r * 2 + c) % 4) * (Math.PI / 2);
        group.add(h2);

        if ((r + c) % 3 === 0) {
          const miniTree = buildTree3D(0.62, r + c);
          miniTree.position.set(cx + 0.26, 0, cz - 0.24);
          group.add(miniTree);
        }
      }
    }

    // 7. Waterfront Wooden Pier + Moored Miniature Sailboat in the Calm Canal
    const pierZ = boardD / 2 - CELL * 1.45;
    const pierMat = new THREE.MeshStandardMaterial({ color: 0xb98d5c, roughness: 0.82 });
    const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.34), pierMat);
    pierDeck.position.set(riverX + riverW / 2 - 0.22, -0.04, pierZ);
    pierDeck.castShadow = true;
    pierDeck.receiveShadow = true;
    group.add(pierDeck);

    const sailboat = buildSailboat3D();
    sailboat.position.set(riverX - 0.05, -0.15, pierZ + 0.36);
    sailboat.rotation.y = 0.45;
    group.add(sailboat);

    // 8. 3D Carved Stone Arch Bridges across the river
    for (const edge of Object.values(map.edges)) {
      if (!edge.isBridge) continue;
      const p1 = stationWorld(edge.from, 0);
      const p2 = stationWorld(edge.to, 0);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      const bridge = buildStoneArchBridge3D(CELL, sandstoneTex);
      bridge.position.set(mid.x, 0, mid.z);
      group.add(bridge);
    }

    // 9. Bespoke 3D Architectural Landmarks beside Named Stations
    for (const st of Object.values(map.stations)) {
      if (!st.name) continue;
      const p = worldOf(st.col, st.row, 0);
      const landmark = buildLandmark3D(st.name);
      // Offset cleanly onto an open corner beside the station intersection so tracks stay clear
      const ox = st.col >= map.cols - 1 ? 0.68 : st.col === 0 ? -0.68 : 0.56;
      const oz = st.row === 0 ? -0.64 : st.row >= map.rows - 1 ? 0.64 : -0.54;
      landmark.position.set(p.x + ox, 0.02, p.z + oz);
      group.add(landmark);
    }

    // 10. 체스판식 좌표 눈금: 보드 가장자리(여백)에 박힌 큼직한 글자 타일. 위·아래에 A·B·C, 왼쪽·오른쪽에 1·2·3.
    for (const t of rulerTexturesRef.current) t.dispose();
    rulerTexturesRef.current = [];
    const rulerGroup = new THREE.Group();
    rulerGroup.name = 'coord-rulers';
    const tileGeom = new THREE.BoxGeometry(0.74, 0.05, 0.74);
    const tileSideMat = new THREE.MeshStandardMaterial({ color: 0x1b2632, roughness: 0.5 });
    const makeRulerTile = (label: string, x: number, z: number) => {
      const cvs = document.createElement('canvas');
      cvs.width = 128;
      cvs.height = 128;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#1b2632';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#e0a42e';
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, 116, 116);
      ctx.fillStyle = '#fce49c';
      ctx.font = '900 92px "JetBrains Mono", "SFMono-Regular", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 64, 70);
      const tex = new THREE.CanvasTexture(cvs);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      rulerTexturesRef.current.push(tex);
      const topMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
      const tile = new THREE.Mesh(tileGeom, [tileSideMat, tileSideMat, topMat, tileSideMat, tileSideMat, tileSideMat]);
      tile.position.set(x, 0.026, z);
      tile.receiveShadow = true;
      rulerGroup.add(tile);
    };
    const letters = 'ABCDEFGHIJ';
    const zNorth = -boardD / 2 - marginZ * 0.62;
    const zSouth = boardD / 2 + marginZ * 0.62;
    const xWest = -boardW / 2 - marginX * 0.62;
    const xEast = boardW / 2 + marginX * 0.62;
    for (let c = 0; c < map.cols; c += 1) {
      const p = worldOf(c, 0, 0);
      makeRulerTile(letters[c] ?? '?', p.x, zNorth);
      makeRulerTile(letters[c] ?? '?', p.x, zSouth);
    }
    for (let r = 0; r < map.rows; r += 1) {
      const p = worldOf(0, r, 0);
      makeRulerTile(String(r + 1), xWest, p.z);
      makeRulerTile(String(r + 1), xEast, p.z);
    }
    rulerGroup.visible = showRulersRef.current;
    group.add(rulerGroup);
    rulerGroupRef.current = rulerGroup;

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [staticLayoutKey]);

  // -------------------- 3. UPDATE RAILS, STATIONS & 3D LOCOMOTIVES --------------------
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;

    group.clear();

    // 1. 3D Ceramic Station Platform Tiles (shared geometries & materials)
    const stationTileGeom = new THREE.CylinderGeometry(0.28, 0.32, 0.09, 8);
    const stationRimGeom = new THREE.CylinderGeometry(0.32, 0.35, 0.06, 8);
    const stationMatNormal = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.45 });
    const rimMatNormal = new THREE.MeshStandardMaterial({ color: 0x334558, roughness: 0.55 });

    for (const st of Object.values(map.stations)) {
      const p = worldOf(st.col, st.row, 0);

      const rim = new THREE.Mesh(stationRimGeom, rimMatNormal);
      rim.position.set(p.x, 0.03, p.z);
      rim.receiveShadow = true;
      group.add(rim);

      const tile = new THREE.Mesh(stationTileGeom, stationMatNormal);
      tile.position.set(p.x, 0.055, p.z);
      tile.castShadow = true;
      tile.receiveShadow = true;
      group.add(tile);
    }

    // 2. 3D Railway Tracks
    const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x4f3c2c, roughness: 0.85 });
    const steelRailMat = new THREE.MeshStandardMaterial({
      color: 0xd5dfe8,
      roughness: 0.30,
      metalness: 0.78,
      envMapIntensity: 1.2,
    });
    const publicBedMat = new THREE.MeshStandardMaterial({ color: 0x3b4d61, roughness: 0.62 });
    // Shared unit & standard geometries to eliminate hundreds of per-edge allocations
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const tieGeom = new THREE.BoxGeometry(0.06, 0.025, 0.25);

    for (const edge of Object.values(map.edges)) {
      const p1 = stationWorld(edge.from, 0);
      const p2 = stationWorld(edge.to, 0);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      const dx = p2.x - p1.x;
      const dz = p2.z - p1.z;
      const len = Math.hypot(dx, dz);
      const angleY = -Math.atan2(dz, dx);

      const railGroup = new THREE.Group();
      railGroup.position.set(mid.x, edge.isBridge ? 0.05 : 0.01, mid.z);
      railGroup.rotation.y = angleY;
      // Raised Dark Slate Ballast Bed + Wooden Sleepers + Twin Brushed Steel Rails
      const bed = new THREE.Mesh(unitBox, publicBedMat);
      bed.scale.set(len * 0.88, 0.045, 0.28);
      bed.position.y = 0.025;
      bed.receiveShadow = true;
      railGroup.add(bed);

      const tieCount = 8;
      for (let t = 0; t < tieCount; t += 1) {
        const tx = -len * 0.39 + (t / (tieCount - 1)) * (len * 0.78);
        const tie = new THREE.Mesh(tieGeom, sleeperMat);
        tie.position.set(tx, 0.055, 0);
        railGroup.add(tie);
      }

      for (const rz of [-0.075, 0.075]) {
        const rail = new THREE.Mesh(unitBox, steelRailMat);
        rail.scale.set(len * 0.88, 0.036, 0.034);
        rail.position.set(0, 0.075, rz);
        rail.castShadow = true;
        railGroup.add(rail);
      }
      group.add(railGroup);
    }

    // 3. Handcrafted 3D Lacquered Steam Locomotives
    liveTrainPosRef.current.clear();

    const byStation = new Map<string, typeof trains>();
    for (const t of trains) {
      const arr = byStation.get(t.stationId) ?? [];
      arr.push(t);
      byStation.set(t.stationId, arr);
    }

    relayFleet.current.clear();
    let tIndex = 0;
    for (const [stId, stationTrains] of byStation.entries()) {
      const base = stationWorld(stId, 0);
      stationTrains.forEach((train, i) => {
        const loco = buildLocomotive3D(train.color, train.darkColor, tIndex * 1.17);
        tIndex += 1;

        const angle = (i * 2 * Math.PI) / Math.max(1, stationTrains.length);
        const spread = stationTrains.length === 1 ? 0 : 0.42;
        const tx = base.x + Math.cos(angle) * spread;
        const tz = base.z + Math.sin(angle) * spread;

        const savedPos = relayPosRef.current.get(train.id);
        if (savedPos) {
          loco.group.position.set(savedPos.x, loco.baseY, savedPos.z);
        } else {
          loco.group.position.set(tx, loco.baseY, tz);
        }

        const aimAngle = relayHeadingRef.current.get(train.id) ?? Math.atan2(-tx, -tz);
        loco.group.rotation.y = aimAngle;
        group.add(loco.group);
        relayFleet.current.set(train.id, loco.group);
        if (!savedPos) relayPosRef.current.set(train.id, loco.group.position.clone());
        relayHeadingRef.current.set(train.id, aimAngle);
      });
    }

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [dynamicSceneKey, staticLayoutKey]);

  const hops = useHops(board);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !hops.length) return;
    const meshes: THREE.Mesh[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    for (const h of hops) {
      const a = stationWorld(h.from, 0.24);
      const b = stationWorld(h.at, 0.24);
      const diff = b.clone().sub(a);
      const len = diff.length();
      if (len < 0.01) continue;
      const count = 5;
      const dashLen = len / (count * 1.8);
      const geo = new THREE.BoxGeometry(0.11, 0.045, dashLen);
      const mat = new THREE.MeshStandardMaterial({
        color: h.color,
        emissive: h.color,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      });
      geos.push(geo);
      mats.push(mat);
      const yaw = Math.atan2(diff.x, diff.z);
      for (let i = 0; i < count; i += 1) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.lerpVectors(a, b, (i + 0.5) / count);
        mesh.rotation.y = yaw;
        mesh.renderOrder = 10;
        scene.add(mesh);
        meshes.push(mesh);
      }
    }
    requestRenderRef.current();
    return () => {
      for (const mesh of meshes) scene.remove(mesh);
      for (const geo of geos) geo.dispose();
      for (const mat of mats) mat.dispose();
      requestRenderRef.current();
    };
  }, [hops, staticLayoutKey]);
  // Live moves should not rebuild the rails, scenery, or locomotive meshes.
  useEffect(() => {
    // 관람 중에는 useWatchShow가 장면 대본대로 열차를 옮긴다.
    if (relay?.stage === 'watch') return;
    if (!fleetKey) {
      relayHeadingRef.current.clear();
      relayPosRef.current.clear();
      return;
    }
    const moves: Array<(progress: number) => void> = [];
    for (const t of trains) {
      const model = relayFleet.current.get(t.id);
      if (!model) continue;
      const here = trains.filter(x => x.stationId === t.stationId);
      const angle = 2 * Math.PI * here.indexOf(t) / here.length;
      const spread = here.length > 1 ? 0.42 : 0;
      const to = stationWorld(t.stationId, model.position.y);
      to.x += Math.cos(angle) * spread;
      to.z += Math.sin(angle) * spread;
      if (to.distanceTo(model.position) > 0.8) {
        model.rotation.y = Math.atan2(to.x - model.position.x, to.z - model.position.z);
        relayHeadingRef.current.set(t.id, model.rotation.y);
      }
      const from = model.position.clone();
      if (from.distanceTo(to) < 0.001) {
        relayPosRef.current.set(t.id, to.clone());
        continue;
      }
      const anchor = new THREE.Vector3();
      moves.push(progress => {
        model.position.lerpVectors(from, to, progress);
        relayPosRef.current.set(t.id, model.position.clone());
        anchor.set(model.position.x, 1.08, model.position.z);
        liveTrainPosRef.current.set('tr_' + t.id, anchor);
      });
    }
    if (!moves.length) return;
    const started = performance.now();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const draw = (time: number) => {
      const p = reduce ? 1 : Math.min(1, Math.max(0, (time - started) / 480));
      for (const move of moves) move(p * p * (3 - 2 * p));
      if (p < 1) frame = requestAnimationFrame(draw);
      else {
        liveTrainPosRef.current.clear();
        if (rendererRef.current) rendererRef.current.shadowMap.needsUpdate = true;
      }
      requestRenderRef.current();
    };
    draw(started);
    return () => {
      cancelAnimationFrame(frame);
      liveTrainPosRef.current.clear();
    };
  }, [fleetKey, dynamicSceneKey, relay?.stage === 'watch']);

  useWatchShow({
    board,
    scene: sceneRef,
    camera: cameraRef,
    controls: controlsRef,
    cameraGoal: cameraGoalRef,
    host: canvasHostRef,
    render: requestRenderRef,
    fleet: relayFleet,
    moved: (id, model) => {
      if (!model) return void liveTrainPosRef.current.delete('tr_' + id);
      relayPosRef.current.set(id, model.position.clone());
      relayHeadingRef.current.set(id, model.rotation.y);
      liveTrainPosRef.current.set('tr_' + id, new THREE.Vector3(model.position.x, 1.08, model.position.z));
    },
    stationWorld,
    homePose: computePresetCamera,
  });
  const { restTour, ...tour } = useTrainTour({
    board,
    camera: cameraRef,
    controls: controlsRef,
    cameraGoal: cameraGoalRef,
    render: requestRenderRef,
    fleet: relayFleet,
    homePose: computePresetCamera,
  });

  const accessibleSummary = useMemo(() => {
    const trainSummary = trains
      .slice(0, 12)
      .map((t) => {
        const st = map.stations[t.stationId];
        return `${t.numberLabel}호(${t.displayName}): 현재 ${st?.name ?? st?.code ?? t.stationId}, 점수 ${t.score}점`;
      })
      .join(', ');
    return `분기점 철도 지도 (${map.preset}, 열차 ${trains.length}대). ${trainSummary}`;
  }, [map.preset, map.stations, trains]);

  return (
    <div
      ref={containerRef}
      className="board-3d-stage"
      data-phase={phase}
      role="region"
      aria-label="분기점 3D 철도 보드"
    >
      <div className="sr-only" aria-live="polite">
        {accessibleSummary}
      </div>
      {/* Hardware-Accelerated WebGL Three.js Canvas */}
      <div ref={canvasHostRef} className="board-3d-canvas-host" />

      {/* Screen-Space Projected Sharp Korean Labels */}
      <div className="board-3d-labels" aria-hidden={false}>
        {labelAnchors.map((a) => {
          const bindRef = (el: HTMLElement | null) => {
            if (el) labelRefs.current.set(a.id, el);
            else labelRefs.current.delete(a.id);
          };

          if (a.kind === 'relayMarker') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className={`b3d-tag rl-marker${a.subText ? ' has-work' : ''}${a.id.startsWith('wall-') ? ' is-wall' : ''}`}
                style={{ background: a.color, color: a.textColor }}
              >
                <span>{a.text}</span>
                {a.subText && (
                  <b className="rl-marker-work" style={{ background: a.subColor, color: a.subTextColor }}>
                    {a.subText}
                  </b>
                )}
              </div>
            );
          }
          if (a.kind === 'train') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className="b3d-tag b3d-train"
                style={{ background: a.color, color: a.textColor }}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'stationCode') {
            return (
              <div key={a.id} ref={bindRef} className="b3d-tag b3d-coord">
                {a.text}
              </div>
            );
          }

          return (
            <div key={a.id} ref={bindRef} className="b3d-tag b3d-landmark">
              {a.text}
            </div>
          );
        })}
      </div>

      {isTourStage(board) && <TourCard b={board} {...tour} />}

      {/* 보기 도구: 평소엔 버튼 1개, 누르면 서랍처럼 펼쳐진다 */}
      <BoardToolDrawer label="보드 보기 도구">
      <div className="board-3d-toolbar">
        <div className="board-3d-presets" role="group" aria-label="3D 카메라 시점">
          {(
            [
              { id: 'diorama', label: '3D 디오라마' },
              { id: 'aerial', label: '항공 뷰' },
              { id: 'bridge', label: '다리 확대' },
            ] as Array<{ id: CameraPreset; label: string }>
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              className={`b3d-ctrl-btn ${cameraPreset === p.id ? 'is-active' : ''}`}
              onClick={() => selectCameraPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="board-3d-meta">
          <span className="b3d-hint">드래그 회전 · 휠 확대/축소</span>
          <button
            type="button"
            className={`b3d-ctrl-btn ${showCoords ? 'is-active' : ''}`}
            onClick={() => setShowCoords((v) => !v)}
            aria-pressed={showCoords}
          >
            좌표 {showCoords ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            className={`b3d-ctrl-btn ${showRulers ? 'is-active' : ''}`}
            onClick={toggleRulers}
            aria-pressed={showRulers}
            title="보드 가장자리에 A·B·C / 1·2·3 좌표 눈금을 크게 보여 줍니다"
          >
            좌표 눈금 {showRulers ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>
      </BoardToolDrawer>
    </div>
  );
};
