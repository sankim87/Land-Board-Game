import { useHops } from '../relay/useHops';
import { useWatchShow } from './useWatchShow.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import { HAZARDS, cargoPoints } from '@junction/shared/relayTurns.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  PublicBoardView,
  PublicPosting,
  RailEdge,
} from '../../../games/junction/shared/types.js';
import { TransitBoardCanvas } from './TransitBoardCanvas.js';
import {
  buildFountainPlaza3D,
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
  highlightTrainId?: string | null;
  selectedEdgeId?: string | null;
  draftRouteEdgeIds?: string[];
  buildableEdgeIds?: Set<string>;
  selectedBuildEdgeId?: string | null;
  compact?: boolean;
  animateResolve?: boolean;
  onEdgeClick?: (edge: RailEdge) => void;
  onPostingClick?: (posting: PublicPosting) => void;
}

interface LabelAnchor {
  id: string;
  worldPos: THREE.Vector3;
  kind:
    | 'train'
    | 'landmark'
    | 'relayMarker'
    | 'stationCode'
    | 'bridge'
    | 'ownerBridge'
    | 'ownerRail'
    | 'plaza'
    | 'posting'
    | 'resolveStep'
    | 'resolveDelivery';
  text: string;
  color?: string;
  textColor?: string;
  borderColor?: string;
  subText?: string;
  subColor?: string;
  subTextColor?: string;
  accent?: boolean;
  posting?: PublicPosting;
}

interface SteamPuff3D {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  vx: number;
  vy: number;
  vz: number;
}

interface ResolveBurst3D {
  group: THREE.Group;
  age: number;
  maxAge: number;
  kind: 'pass' | 'delivery' | 'blocked';
}

interface TrainMotionTrack {
  trainId: string;
  anchorId: string;
  color: string;
  locoGroup: THREE.Group;
  baseY: number;
  startPos: THREE.Vector3;
  finalPos: THREE.Vector3;
  finalAim: number;
  steps: Array<{
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    outcome: string;
    triggeredFx: boolean;
  }>;
  delivered: boolean;
  deliveredPos: THREE.Vector3 | null;
  deliveredFxTriggered: boolean;
  steamCooldown: number;
}

interface ResolveAnimationState {
  active: boolean;
  elapsed: number;
  leadIn: number;
  stepDuration: number;
  totalDuration: number;
  tracks: TrainMotionTrack[];
  puffs: SteamPuff3D[];
  bursts: ResolveBurst3D[];
  fxGroup: THREE.Group;
  steamGeom: THREE.SphereGeometry;
  steamMat: THREE.MeshStandardMaterial;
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
      <TransitBoardCanvas
        {...props}
        phone={!!props.board.relay}
        fill={!!props.board.relay}
        rulers={props.board.relay ? false : undefined}
        defaultTilted={props.board.relay ? false : undefined}
      />
      <span className="b3d-unavailable" role="status">3D를 사용할 수 없어 평면 지도로 표시합니다</span>
    </>;
  }
  return <TransitBoard3DInner {...props} onContextLost={() => setContextLost(true)} />;
};

const TransitBoard3DInner: React.FC<TransitBoard3DProps & { onContextLost: () => void }> = ({
  board,
  highlightTrainId,
  selectedEdgeId,
  draftRouteEdgeIds = [],
  buildableEdgeIds,
  selectedBuildEdgeId,
  compact = false,
  animateResolve = false,
  onEdgeClick,
  onPostingClick,
  onContextLost,
}) => {
  const { map, trains, publicPostings, hotspotActive, hotspotEdgeIds, lastResolution, phase } = board;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Map<string, HTMLElement>>(new Map());
  const hoveredEdgeRef = useRef<string | null>(null);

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
  const [showOwnerTags, setShowOwnerTags] = useState(false);
  const [resolveReplayNonce, setResolveReplayNonce] = useState(0);
  const [hoveredEdgeLabel, setHoveredEdgeLabel] = useState<string | null>(null);

  // Refs for persistent Three.js objects across state updates
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const staticGroupRef = useRef<THREE.Group | null>(null);
  const edgeHitMeshesRef = useRef<THREE.Mesh[]>([]);
  const hoverHighlightRef = useRef<THREE.Mesh | null>(null);
  const resolveAnimRef = useRef<ResolveAnimationState | null>(null);
  const liveTrainPosRef = useRef<Map<string, THREE.Vector3>>(new Map());

  const waterTexRef = useRef<THREE.CanvasTexture | null>(null);
  /** 물음표 상자 텍스처·재질·형상: 한 번만 만들고 언마운트 때 해제(장면을 다시 그릴 때마다 새로 만들면 GPU 메모리가 샌다) */
  const mysteryBoxAssetsRef = useRef<{
    tex: THREE.CanvasTexture;
    sideMat: THREE.MeshStandardMaterial;
    topMat: THREE.MeshStandardMaterial;
    geom: THREE.BoxGeometry;
  } | null>(null);
  const sandstoneTexRef = useRef<THREE.CanvasTexture | null>(null);
  const woodTexRef = useRef<WoodTableTextureSet | null>(null);
  const meadowTexRef = useRef<THREE.CanvasTexture | null>(null);
  const shadowTexRef = useRef<THREE.CanvasTexture | null>(null);
  const boardSurfaceTexRef = useRef<DetailedBoardTextureSet | null>(null);

  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const onEdgeClickRef = useRef(onEdgeClick);
  onEdgeClickRef.current = onEdgeClick;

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

  const trainById = useMemo(() => new Map(trains.map((t) => [t.id, t])), [trains]);
  const draftRouteSet = useMemo(() => new Set(draftRouteEdgeIds), [draftRouteEdgeIds]);
  const hotspotSet = useMemo(() => new Set(hotspotEdgeIds), [hotspotEdgeIds]);

  const postingsByEdge = useMemo(() => {
    const m = new Map<string, PublicPosting[]>();
    for (const p of publicPostings) {
      const list = m.get(p.edgeId) ?? [];
      list.push(p);
      m.set(p.edgeId, list);
    }
    return m;
  }, [publicPostings]);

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
    const plazas = map.plazas.map((p) => `${p.col},${p.row}`).join('|');
    const lakes = map.lakes?.map((l) => `${l.col},${l.row}`).join('|') ?? '';
    return `${map.cols}x${map.rows}:r${map.riverAfterCol}:w[${lakes}]:b[${bridges}]:l[${landmarks}]:p[${plazas}]`;
  }, [map]);

  const relay = board.relay;
  const relayFleet = useRef(new Map<string, THREE.Group>());
  const relayHeadingRef = useRef(new Map<string, number>());
  const relayPosRef = useRef(new Map<string, THREE.Vector3>());
  const fleetKey = relay ? trains.map(t => t.stationId).join('|') : '';
  const routeKey = relay ? JSON.stringify([relay.red, relay.owners, relay.options, relay.works]) : '';
  const scoreKey = relay && [relay.claimed.join('|'), relay.turn?.teams.map(x => x.destination).join('|'), relay.turn?.forecasts?.map(x => x.edge).join('|'), relay.turn?.events.length, relay.turn?.log.length, relay.stage].join('/');
  const dynamicSceneKey = useMemo(() => {
    const edgeSig = Object.values(map.edges)
      .map((e) => `${e.id}:${e.kind}:${e.ownerTrainId ?? ''}`)
      .join('|');
    const trainSig = trains
      .map((t) => `${t.id}:${relay ? 'live' : t.stationId}:${t.currentDestinationId}:${t.color}`)
      .join('|');
    const plazaSig = map.plazas
      .map((p) => `${p.id}:${p.surroundedRound ?? ''}:${p.freeActiveRound ?? ''}`)
      .join('|');
    const buildSig = buildableEdgeIds ? Array.from(buildableEdgeIds).sort().join(',') : '';
    const boxSig = (map.mysteryBoxes ?? []).map((b) => `${b.id}@${b.stationId}`).join(',');
    const resolveSig =
      phase === 'RESOLVE' && lastResolution
        ? lastResolution.movements
            .map((m) => `${m.trainId}:${m.deliveredStationId ?? ''}:${m.steps.map((s) => `${s.fromStationId}-${s.toStationId}:${s.outcome}`).join(',')}`)
            .join('|')
        : '';
    return [
      phase,
      board.round,
      highlightTrainId ?? '',
      selectedEdgeId ?? '',
      selectedBuildEdgeId ?? '',
      hotspotActive ? hotspotEdgeIds.join(',') : '',
      draftRouteEdgeIds.join(','),
      buildSig,
      edgeSig,
      routeKey,
      trainSig,
      plazaSig,
      boxSig,
      resolveSig,
    ].join('##');
  }, [
    map,
    trains,
    phase,
    routeKey,
    board.round,
    highlightTrainId,
    selectedEdgeId,
    selectedBuildEdgeId,
    hotspotActive,
    hotspotEdgeIds,
    draftRouteEdgeIds,
    buildableEdgeIds,
    lastResolution,
  ]);

  const postingsSig = useMemo(
    () => publicPostings.map((p) => `${p.id}:${p.edgeId}:${p.price}`).join('|'),
    [publicPostings],
  );

  // Keep fresh state in a ref so structural-key effects read current values without firing on clock ticks
  const latestStateRef = useRef({
    map,
    trains,
    phase,
    round: board.round,
    lastResolution,
    highlightTrainId,
    selectedEdgeId,
    draftRouteSet,
    buildableEdgeIds,
    selectedBuildEdgeId,
    hotspotActive,
    hotspotSet,
    trainById,
    postingsByEdge,
    worldOf,
    stationWorld,
    boardW,
    boardD,
  });
  latestStateRef.current = {
    map,
    trains,
    phase,
    round: board.round,
    lastResolution,
    highlightTrainId,
    selectedEdgeId,
    draftRouteSet,
    buildableEdgeIds,
    selectedBuildEdgeId,
    hotspotActive,
    hotspotSet,
    trainById,
    postingsByEdge,
    worldOf,
    stationWorld,
    boardW,
    boardD,
  };

  // Compute screen-projected 3D label anchors (strictly ZERO private prices!)
  const labelAnchors = useMemo<LabelAnchor[]>(() => {
    const {
      map: curMap,
      trains: curTrains,
      phase: curPhase,
      round: curRound,
      lastResolution: curResolution,
      highlightTrainId: curHighlight,
      trainById: curTrainById,
      postingsByEdge: curPostingsByEdge,
      worldOf: curWorldOf,
      stationWorld: curStationWorld,
      boardW: curBoardW,
      boardD: curBoardD,
    } = latestStateRef.current;
    const list: LabelAnchor[] = [];

    if (relay) {
      const deliveryIds = [...relay.inner, ...relay.outer];
      const deliverySet = new Set(deliveryIds);
      for (const id of deliveryIds) {
        const claimed = relay.claimed.includes(id);
        const w = (relay.works ?? []).find(x => x.station === id);
        const owner = w ? curTrains.find(t => t.id === w.team) : undefined;
        list.push({
          id: 'goal-' + id, kind: 'relayMarker', worldPos: curStationWorld(id, w ? 0.52 : 0.38),
          text: curMap.stations[id].code + ' · ' + (relay.turn ? cargoPoints(relay.turn.cargo, id, !claimed) : claimed ? 3 : 5),
          color: claimed ? '#9aebd7' : '#ffcf61', textColor: '#143849',
          ...(w ? {
            subText: '🚧 ' + (owner?.numberLabel ?? '') + '호' + (w.paid.length ? ' +' + w.paid.length : ''),
            subColor: owner?.color ?? '#ff9f1c',
            subTextColor: owner?.textOnColor ?? '#fff',
            accent: true,
          } : {}),
          // 턴제: 이 역을 노리는 모둠을 모두에게 보여 준다.
          ...(relay.turn && relay.stage !== 'watch' && relay.turn.teams.some(x => x.destination === id) ? {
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
      for (const x of relay.turn?.forecasts ?? []) {
        list.push({
          id: 'forecast-' + x.edge, kind: 'relayMarker', worldPos: railMid(x.edge, 0.45),
          text: '⚠ ' + HAZARDS[x.kind], color: '#ffc83d', textColor: '#3a2500', accent: true,
        });
      }
      for (const x of relay.turn?.barriers ?? []) {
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
      for (const ev of relay.turn?.events ?? []) {
        list.push({
          id: 'event-' + ev.team, kind: 'relayMarker',
          worldPos: ev.kind === 'deliver' ? curStationWorld(ev.station, 1.7) : railMid(ev.edge, 1.7),
          text: ev.kind === 'deliver' ? '+' + ev.points + '점!' : ev.kind === 'break' ? '−2칸!' : '멈춤!',
          color: ev.kind === 'deliver' ? '#00695c' : '#c52f22', textColor: '#fff', accent: true,
        });
      }
      for (const w of relay.works ?? []) {
        if (deliverySet.has(w.station) || !curMap.stations[w.station]) continue;
        const owner = curTrains.find(t => t.id === w.team);
        list.push({
          id: 'work-' + w.station, kind: 'relayMarker',
          worldPos: curStationWorld(w.station, 0.72),
          text: '🚧 ' + curMap.stations[w.station].code + ' ' + (owner?.numberLabel ?? '') + '호',
          color: owner?.color ?? '#ff9f1c', textColor: owner?.textOnColor ?? '#fff', accent: true,
        });
      }
      const bundles = relay.red.length ? [relay.red] : relay.options;
      bundles.forEach((ids, i) => ids.forEach(id => {
        const edge = curMap.edges[id];
        const owners = relay.owners[id];
        list.push({
          id: 'signal-' + id, kind: 'relayMarker',
          worldPos: curStationWorld(edge.from, 0.35).lerp(curStationWorld(edge.to, 0.35), 0.5),
          text: relay.red.length ? (owners ? '−1' : '선착') : i ? 'B' : 'A',
          color: relay.red.length ? (owners ? '#c52f22' : '#007560') : i ? '#663dc2' : '#c73922',
          textColor: '#fff', accent: true,
        });
      }));
    }

    // 1. Named Landmarks & Optional Station Coordinates
    for (const st of Object.values(curMap.stations)) {
      const base = curWorldOf(st.col, st.row, 0);
      if (st.name && !relay) {
        const isDest = curHighlight && curTrainById.get(curHighlight)?.currentDestinationId === st.id;
        list.push({
          id: `lm_${st.id}`,
          worldPos: new THREE.Vector3(base.x, 0.25, base.z + 0.52),
          kind: 'landmark',
          // 좌표를 켜면 이름 앞에 좌표도 붙인다(이름 있는 역도 몇 행·몇 열인지 보이게)
          text: showCoords ? `${st.code} ${st.name}` : st.name,
          accent: Boolean(isDest),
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

    // 2. Plazas
    for (const plaza of curMap.plazas) {
      const cx = (plaza.col + 0.5) * CELL - curBoardW / 2;
      const cz = (plaza.row + 0.5) * CELL - curBoardD / 2;
      const builtCount = plaza.edgeIds.filter((eid) => curMap.edges[eid]?.kind !== 'candidate').length;
      const isSurrounded = plaza.surroundedRound !== null;
      const isFreeNow = plaza.freeActiveRound === curRound;
      const isFreeNext = plaza.freeActiveRound === curRound + 1;
      list.push({
        id: `plz_${plaza.id}`,
        worldPos: new THREE.Vector3(cx, 0.42, cz + 0.28),
        kind: 'plaza',
        text: isSurrounded
          ? isFreeNow
            ? '이번 운행 무료'
            : isFreeNext
              ? '다음 운행 무료'
              : '광장 포위'
          : `광장 ${builtCount}/4`,
        accent: isSurrounded || builtCount === 3,
      });
    }

    // Build set of edges currently displaying a RESOLVE movement step badge
    const edgesWithResolveStep = new Set<string>();
    if (curPhase === 'RESOLVE' && curResolution) {
      for (const mov of curResolution.movements) {
        for (const step of mov.steps) {
          if (step.outcome === 'blocked' || step.outcome === 'pass_ok' || step.outcome === 'plaza_free_ok') {
            const pairKey = [step.fromStationId, step.toStationId].sort().join('|');
            edgesWithResolveStep.add(pairKey);
          }
        }
      }
    }

    // 3. Bridges, Private Owners & Public Postings
    for (const edge of Object.values(curMap.edges)) {
      const p1 = curStationWorld(edge.from, 0);
      const p2 = curStationWorld(edge.to, 0);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      const owner = edge.ownerTrainId ? curTrainById.get(edge.ownerTrainId) : null;
      const pairKey = [edge.from, edge.to].sort().join('|');
      const edgePostings = curPhase !== 'RESOLVE' ? curPostingsByEdge.get(edge.id) : undefined;
      const hasPosting = Boolean(edgePostings && edgePostings.length > 0);
      const hasResolveStep = edgesWithResolveStep.has(pairKey);

      if (!relay && edge.isBridge && edge.bridgeName) {
        list.push({
          id: `br_${edge.id}`,
          worldPos: new THREE.Vector3(mid.x, 0.58, mid.z - 0.44),
          kind: 'bridge',
          text: edge.bridgeName,
        });
      }

      if (showOwnerTags && edge.kind === 'private' && owner) {
        if (edge.isBridge) {
          list.push({
            id: `own_${edge.id}`,
            worldPos: new THREE.Vector3(mid.x, 0.36, mid.z + 0.48),
            kind: 'ownerBridge',
            text: `${owner.numberLabel}호 소유`,
            borderColor: owner.color,
          });
        } else if (!compact && !hasPosting && !hasResolveStep) {
          list.push({
            id: `own_${edge.id}`,
            worldPos: new THREE.Vector3(mid.x, 0.24, mid.z),
            kind: 'ownerRail',
            text: `#${owner.numberLabel}`,
            color: owner.color,
            textColor: owner.textOnColor,
          });
        }
      }

      if (hasPosting && edgePostings) {
        list.push({
          id: `post_${edge.id}`,
          worldPos: new THREE.Vector3(mid.x, edge.isBridge ? 0.96 : 0.80, edge.isBridge ? mid.z + 0.08 : mid.z),
          kind: 'posting',
          text: `${compact ? '요청 ' : '공개 요청 '}${edgePostings[0].price}C${edgePostings.length > 1 ? ` +${edgePostings.length - 1}` : ''}`,
          posting: edgePostings[0],
        });
      }
    }

    // 4. Train Number Badges hovering right above each 3D locomotive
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
          accent: curHighlight === tr.id,
        });
      });
    }

    // 5. RESOLVE Stamps (✓ 통과 / ✕ 대기 / +4점!)
    if (curPhase === 'RESOLVE' && curResolution) {
      const deliveryCountByStation = new Map<string, number>();
      for (const mov of curResolution.movements) {
        const tr = curTrainById.get(mov.trainId);
        if (!tr) continue;
        mov.steps.forEach((step, idx) => {
          if (step.outcome === 'blocked' || step.outcome === 'pass_ok' || step.outcome === 'plaza_free_ok') {
            const p1 = curStationWorld(step.fromStationId, 0);
            const p2 = curStationWorld(step.toStationId, 0);
            const mid = p1.clone().add(p2).multiplyScalar(0.5);
            const isBlocked = step.outcome === 'blocked';
            list.push({
              id: `rst_${mov.trainId}_${idx}`,
              worldPos: new THREE.Vector3(mid.x, 0.88, mid.z),
              kind: 'resolveStep',
              text: step.badgeText ?? (isBlocked ? `${tr.numberLabel} ✕ 대기` : `${tr.numberLabel} ✓ 통과`),
              color: isBlocked ? '#C52840' : '#066E50',
              textColor: '#FFFFFF',
            });
          }
        });
        if (mov.delivered && mov.deliveredStationId) {
          const dp = curStationWorld(mov.deliveredStationId, 0);
          const stackIdx = deliveryCountByStation.get(mov.deliveredStationId) ?? 0;
          deliveryCountByStation.set(mov.deliveredStationId, stackIdx + 1);
          list.push({
            id: `del_${mov.trainId}`,
            worldPos: new THREE.Vector3(dp.x, 2.08 + stackIdx * 0.56, dp.z),
            kind: 'resolveDelivery',
            text: `${tr.numberLabel}호 +4점!`,
          });
        }
      }
    }

    return list;
  }, [staticLayoutKey, dynamicSceneKey, postingsSig, showCoords, showOwnerTags, compact, fleetKey, scoreKey]);

  const labelAnchorsRef = useRef<LabelAnchor[]>(labelAnchors);
  labelAnchorsRef.current = labelAnchors;

  useEffect(() => {
    requestRenderRef.current();
  }, [labelAnchors]);

  // Compute preset camera poses cleanly scaled to map size (6x6 or 8x8)
  const liveBoard = Boolean(relay);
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
      if (liveBoard) {
        const host = canvasHostRef.current;
        const aspect = host?.clientWidth && host.clientHeight ? host.clientWidth / host.clientHeight : 1;
        const scale = (span + 2.6) * Math.max(1, 1.03 / aspect);
        return {
          pos: new THREE.Vector3(-scale * 0.17, scale * 1.52, scale * 1.12),
          target: new THREE.Vector3(0, 0, 0.65),
        };
      }
      // Hero 3/4 Diorama Angle — sculpted depth, walnut tabletop framing & rich board detail
      if (compact) {
        return {
          pos: new THREE.Vector3(-span * 0.22, span * 1.28, span * 1.42),
          target: new THREE.Vector3(0, -0.08, 0.10),
        };
      }
      return {
        pos: new THREE.Vector3(-span * 0.24, span * 1.19, span * 1.32),
        target: new THREE.Vector3(0, -0.08, 0.10),
      };
    },
    [boardW, boardD, map.riverAfterCol, compact, liveBoard],
  );

  const selectCameraPreset = useCallback(
    (preset: CameraPreset) => {
      setCameraPreset(preset);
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
    controls.enablePan = !compact;
    controls.minDistance = 4.6;
    controls.maxDistance = liveBoard ? 74 : Math.max(32, boardW * 2.1);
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

    // Hover indicator ribbon for interactive 3D rails
    const hoverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.08, 0.36),
      new THREE.MeshStandardMaterial({
        color: 0xf7c954,
        emissive: 0xe69c18,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.55,
      }),
    );
    hoverMesh.visible = false;
    scene.add(hoverMesh);
    hoverHighlightRef.current = hoverMesh;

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
      resolveDelivery: 10,
      resolveStep: 9,
      train: 8,
      posting: 7,
      bridge: 6,
      ownerBridge: 5,
      landmark: 4,
      plaza: 3,
      ownerRail: 2,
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
          item.anchor.kind === 'ownerRail' || (item.anchor.kind === 'stationCode' && !item.anchor.accent);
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

    const spawnBurst3D = (
      anim: ResolveAnimationState,
      pos: THREE.Vector3,
      kind: 'pass' | 'delivery' | 'blocked',
      hexColor: string,
    ) => {
      const grp = new THREE.Group();
      grp.position.set(pos.x, 0.24, pos.z);
      if (kind === 'pass') {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.045, 8, 24),
          new THREE.MeshBasicMaterial({
            color: 0xf4c44e,
            transparent: true,
            opacity: 0.95,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        grp.add(ring);
      } else if (kind === 'blocked') {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.28, 0.055, 8, 18),
          new THREE.MeshBasicMaterial({
            color: 0xd9304c,
            transparent: true,
            opacity: 0.95,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        grp.add(ring);
      } else {
        // Delivery golden starburst + celebratory rising confetti prisms
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.45, 0.06, 8, 28),
          new THREE.MeshBasicMaterial({
            color: 0xf4c44e,
            transparent: true,
            opacity: 0.95,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        grp.add(ring);
        const confettiColors = [0xf4c44e, 0x10b981, 0x38bdf8, new THREE.Color(hexColor).getHex()];
        const pieceGeom = new THREE.BoxGeometry(0.11, 0.11, 0.05);
        for (let i = 0; i < 12; i += 1) {
          const ang = (i / 12) * Math.PI * 2;
          const spd = 0.7 + (i % 3) * 0.35;
          const piece = new THREE.Mesh(
            pieceGeom,
            new THREE.MeshBasicMaterial({
              color: confettiColors[i % confettiColors.length],
              transparent: true,
              opacity: 1,
            }),
          );
          piece.userData = {
            vx: Math.cos(ang) * spd,
            vy: 1.55 + (i % 4) * 0.32,
            vz: Math.sin(ang) * spd,
          };
          grp.add(piece);
        }
      }
      anim.fxGroup.add(grp);
      anim.bursts.push({
        group: grp,
        age: 0,
        maxAge: kind === 'delivery' ? 1.35 : 0.72,
        kind,
      });
    };

    const stepResolveAnim = (dt: number): boolean => {
      const anim = resolveAnimRef.current;
      if (!anim || !anim.active) return false;

      anim.elapsed += dt;
      const tAnim = anim.elapsed - anim.leadIn;

      for (const track of anim.tracks) {
        if (track.steps.length === 0) {
          track.locoGroup.position.set(track.finalPos.x, track.baseY, track.finalPos.z);
          track.locoGroup.rotation.y = track.finalAim;
          track.locoGroup.rotation.z = 0;
          liveTrainPosRef.current.set(
            track.anchorId,
            new THREE.Vector3(track.finalPos.x, 1.08, track.finalPos.z),
          );
          continue;
        }

        const trackTotal = track.steps.length * anim.stepDuration;
        if (tAnim < 0) {
          // Anticipation gentle steam idle at start station
          const idleBob = Math.abs(Math.sin(anim.elapsed * 9)) * 0.025;
          track.locoGroup.position.set(track.startPos.x, track.baseY + idleBob, track.startPos.z);
          const first = track.steps[0];
          track.locoGroup.rotation.y = Math.atan2(
            first.toPos.x - first.fromPos.x,
            first.toPos.z - first.fromPos.z,
          );
          liveTrainPosRef.current.set(
            track.anchorId,
            new THREE.Vector3(track.startPos.x, 1.08 + idleBob, track.startPos.z),
          );
          continue;
        }

        if (tAnim >= trackTotal) {
          // Settled at final position (with brief celebratory bounce if delivered)
          const sinceDone = tAnim - trackTotal;
          if (track.delivered && !track.deliveredFxTriggered && track.deliveredPos) {
            track.deliveredFxTriggered = true;
            spawnBurst3D(anim, track.deliveredPos, 'delivery', track.color);
          }
          const hop =
            track.delivered && sinceDone < 0.75
              ? Math.abs(Math.sin((sinceDone / 0.75) * Math.PI * 2)) * 0.22 * (1 - sinceDone / 0.75)
              : 0;
          track.locoGroup.position.set(track.finalPos.x, track.baseY + hop, track.finalPos.z);
          track.locoGroup.rotation.y = track.finalAim;
          track.locoGroup.rotation.z = 0;
          liveTrainPosRef.current.set(
            track.anchorId,
            new THREE.Vector3(track.finalPos.x, 1.08 + hop, track.finalPos.z),
          );
          continue;
        }

        const stepIdx = Math.min(track.steps.length - 1, Math.floor(tAnim / anim.stepDuration));
        const step = track.steps[stepIdx];
        const rawU = (tAnim - stepIdx * anim.stepDuration) / anim.stepDuration;
        const heading = Math.atan2(step.toPos.x - step.fromPos.x, step.toPos.z - step.fromPos.z);

        let px = step.fromPos.x;
        let pz = step.fromPos.z;
        let py = track.baseY;
        let roll = 0;

        if (step.outcome === 'blocked') {
          // Charge toward red crossing gate, hit, jolt & recoil back to fromPos
          if (rawU < 0.42) {
            const p = rawU / 0.42;
            const ease = p * p * (3 - 2 * p);
            px = step.fromPos.x + (step.toPos.x - step.fromPos.x) * (0.34 * ease);
            pz = step.fromPos.z + (step.toPos.z - step.fromPos.z) * (0.34 * ease);
            py = track.baseY + Math.abs(Math.sin(p * Math.PI * 3)) * 0.03;
          } else {
            if (!step.triggeredFx) {
              step.triggeredFx = true;
              const hitPos = step.fromPos.clone().lerp(step.toPos, 0.34);
              spawnBurst3D(anim, hitPos, 'blocked', '#C52840');
            }
            const back = (rawU - 0.42) / 0.58;
            const recoil = 1 - Math.min(1, back * 1.45);
            const easeBack = Math.max(0, recoil * recoil);
            px = step.fromPos.x + (step.toPos.x - step.fromPos.x) * (0.34 * easeBack);
            pz = step.fromPos.z + (step.toPos.z - step.fromPos.z) * (0.34 * easeBack);
            roll = Math.sin(back * Math.PI * 6) * 0.14 * (1 - back);
          }
        } else {
          // Smooth driving along track with rhythmic steam-locomotive chug!
          const smooth = rawU * rawU * (3 - 2 * rawU);
          px = step.fromPos.x + (step.toPos.x - step.fromPos.x) * smooth;
          pz = step.fromPos.z + (step.toPos.z - step.fromPos.z) * smooth;
          py = track.baseY + Math.abs(Math.sin(rawU * Math.PI * 5)) * 0.045;
          roll = Math.sin(rawU * Math.PI * 5) * 0.045;

          if (
            !step.triggeredFx &&
            rawU >= 0.48 &&
            (step.outcome === 'pass_ok' || step.outcome === 'plaza_free_ok')
          ) {
            step.triggeredFx = true;
            const midPos = step.fromPos.clone().lerp(step.toPos, 0.5);
            spawnBurst3D(anim, midPos, 'pass', track.color);
          }

          // Emit crisp miniature white steam puffs from locomotive funnel while moving
          track.steamCooldown -= dt;
          if (track.steamCooldown <= 0 && anim.puffs.length < 48) {
            track.steamCooldown = 0.13;
            const puff = new THREE.Mesh(anim.steamGeom, anim.steamMat.clone());
            puff.position.set(
              px + Math.sin(heading) * 0.22,
              py + 0.62,
              pz + Math.cos(heading) * 0.22,
            );
            puff.scale.setScalar(0.55);
            anim.fxGroup.add(puff);
            anim.puffs.push({
              mesh: puff,
              age: 0,
              maxAge: 0.72,
              vx: -Math.sin(heading) * 0.22 + (Math.random() - 0.5) * 0.12,
              vy: 0.75 + Math.random() * 0.25,
              vz: -Math.cos(heading) * 0.22 + (Math.random() - 0.5) * 0.12,
            });
          }
        }

        track.locoGroup.position.set(px, py, pz);
        track.locoGroup.rotation.y = heading;
        track.locoGroup.rotation.z = roll;
        liveTrainPosRef.current.set(track.anchorId, new THREE.Vector3(px, 1.08 + (py - track.baseY), pz));
      }

      // Advance steam puffs
      for (let i = anim.puffs.length - 1; i >= 0; i -= 1) {
        const p = anim.puffs[i];
        p.age += dt;
        const frac = p.age / p.maxAge;
        if (frac >= 1) {
          anim.fxGroup.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          anim.puffs.splice(i, 1);
          continue;
        }
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const sc = 0.55 + frac * 1.45;
        p.mesh.scale.setScalar(sc);
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = (1 - frac) * 0.68;
      }

      // Advance pass / blocked / delivery bursts
      for (let i = anim.bursts.length - 1; i >= 0; i -= 1) {
        const b = anim.bursts[i];
        b.age += dt;
        const frac = b.age / b.maxAge;
        if (frac >= 1) {
          b.group.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const m = child as THREE.Mesh;
              m.geometry.dispose();
              if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
              else m.material.dispose();
            }
          });
          anim.fxGroup.remove(b.group);
          anim.bursts.splice(i, 1);
          continue;
        }
        b.group.children.forEach((child, cIdx) => {
          const mesh = child as THREE.Mesh;
          if (cIdx === 0) {
            const sc = 0.65 + frac * (b.kind === 'delivery' ? 2.5 : 1.7);
            mesh.scale.setScalar(sc);
            (mesh.material as THREE.MeshBasicMaterial).opacity = (1 - frac) * 0.92;
          } else if (mesh.userData.vx !== undefined) {
            mesh.position.x += (mesh.userData.vx as number) * dt;
            mesh.position.y += (mesh.userData.vy as number) * dt;
            mesh.position.z += (mesh.userData.vz as number) * dt;
            mesh.userData.vy = (mesh.userData.vy as number) - 3.6 * dt;
            mesh.rotation.x += dt * 7;
            mesh.rotation.y += dt * 9;
            (mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - frac * 1.05);
          }
        });
      }

      if (anim.elapsed >= anim.totalDuration && anim.puffs.length === 0 && anim.bursts.length === 0) {
        anim.active = false;
        liveTrainPosRef.current.clear();
        return false;
      }
      return true;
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

      const resolveAnimating = stepResolveAnim(dt);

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

      if (cameraGoalRef.current !== null || cameraStillMoving || resolveAnimating || needsRender) {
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

    // Raycasting for 3D Hover & Click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const getHitEdge = (clientX: number, clientY: number): RailEdge | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(edgeHitMeshesRef.current, false);
      if (hits.length === 0) return null;
      return (hits[0].object.userData.edge as RailEdge) ?? null;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      if (ev.buttons > 0) {
        requestRender();
      }
      if (!onEdgeClickRef.current) return;
      const edge = getHitEdge(ev.clientX, ev.clientY);
      if (edge) {
        renderer.domElement.style.cursor = 'pointer';
        if (hoveredEdgeRef.current !== edge.id) {
          hoveredEdgeRef.current = edge.id;
          const hitMesh = edgeHitMeshesRef.current.find((m) => (m.userData.edge as RailEdge)?.id === edge.id);
          if (hitMesh && hoverHighlightRef.current) {
            hoverHighlightRef.current.visible = true;
            hoverHighlightRef.current.position.copy(hitMesh.position);
            hoverHighlightRef.current.position.y = 0.13;
            hoverHighlightRef.current.rotation.copy(hitMesh.rotation);
            hoverHighlightRef.current.scale.set(
              (hitMesh.userData.edgeLen as number) ?? CELL,
              1,
              1,
            );
          }
          setHoveredEdgeLabel(edge.bridgeName ?? `${edge.from}–${edge.to}`);
          requestRender();
        }
      } else if (hoveredEdgeRef.current !== null) {
        renderer.domElement.style.cursor = 'grab';
        hoveredEdgeRef.current = null;
        if (hoverHighlightRef.current) hoverHighlightRef.current.visible = false;
        setHoveredEdgeLabel(null);
        requestRender();
      }
    };

    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
      requestRender();
    };

    const handlePointerUp = (ev: PointerEvent) => {
      requestRender();
      if (!onEdgeClickRef.current) return;
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist > 6) return; // User orbited/panned, not clicked
      const edge = getHitEdge(ev.clientX, ev.clientY);
      if (edge) {
        onEdgeClickRef.current(edge);
      }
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
      if (liveBoard && Math.abs(camera.aspect - w / h) > 0.02 && camera.position.distanceTo(controls.target) > boardW) {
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
      if (mysteryBoxAssetsRef.current) {
        mysteryBoxAssetsRef.current.tex.dispose();
        mysteryBoxAssetsRef.current.sideMat.dispose();
        mysteryBoxAssetsRef.current.topMat.dispose();
        mysteryBoxAssetsRef.current.geom.dispose();
        mysteryBoxAssetsRef.current = null;
      }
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
  }, [compact, computePresetCamera]);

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
      plazas: map.plazas,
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

    // Southwest Botanical Park
    const swParkW = CELL * 2.1;
    const swParkD = CELL * 1.95;
    const swPark = new THREE.Mesh(
      new THREE.BoxGeometry(swParkW, 0.06, swParkD),
      [parkCurbMat, parkCurbMat, parkMat, parkCurbMat, parkCurbMat, parkCurbMat],
    );
    swPark.position.set(-boardW / 2 + CELL * 0.85, 0.03, boardD / 2 - CELL * 0.78);
    swPark.receiveShadow = true;
    group.add(swPark);

    // Northwest Meadow Terrace
    const nwParkW = CELL * 2.15;
    const nwParkD = CELL * 1.25;
    const nwPark = new THREE.Mesh(
      new THREE.BoxGeometry(nwParkW, 0.06, nwParkD),
      [parkCurbMat, parkCurbMat, parkMat, parkCurbMat, parkCurbMat, parkCurbMat],
    );
    nwPark.position.set(-boardW / 2 + CELL * 1.45, 0.03, -boardD / 2 + CELL * 0.35);
    nwPark.receiveShadow = true;
    group.add(nwPark);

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
      const tree = buildTree3D(sc, variant);
      tree.position.set(tx, 0.05, tz);
      group.add(tree);
    }

    // 6. Sculpted Miniature Townhouses inside non-plaza blocks
    for (let r = 0; r < map.rows - 1; r += 1) {
      for (let c = 0; c < map.cols - 1; c += 1) {
        if (c === map.riverAfterCol) continue;
        if (map.plazas.some((p) => p.row === r && p.col === c)) continue;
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
  }, [staticLayoutKey, compact]);

  // -------------------- 3. UPDATE DYNAMIC RAILS, PLAZAS, STATIONS & 3D LOCOMOTIVES --------------------
  useEffect(() => {
    const group = dynamicGroupRef.current;
    const waterTex = waterTexRef.current;
    if (!group || !waterTex) return;

    group.clear();
    edgeHitMeshesRef.current = [];

    // 1. Fountain Plazas (updates golden glow & ring when surrounded!)
    for (const plaza of map.plazas) {
      const cx = (plaza.col + 0.5) * CELL - boardW / 2;
      const cz = (plaza.row + 0.5) * CELL - boardD / 2;
      const builtCount = plaza.edgeIds.filter((eid) => map.edges[eid]?.kind !== 'candidate').length;
      const isSurrounded = plaza.surroundedRound !== null;
      const { group: pGroup } = buildFountainPlaza3D(
        CELL,
        isSurrounded,
        builtCount / 4,
        waterTex,
      );
      pGroup.position.set(cx, 0, cz);
      group.add(pGroup);
    }

    // 2. 3D Ceramic Station Platform Tiles (shared geometries & materials)
    const destStationId = highlightTrainId ? trainById.get(highlightTrainId)?.currentDestinationId : null;
    const stationTileGeom = new THREE.CylinderGeometry(0.28, 0.32, 0.09, 8);
    const stationRimGeom = new THREE.CylinderGeometry(0.32, 0.35, 0.06, 8);
    const stationMatNormal = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.45 });
    const stationMatDest = new THREE.MeshStandardMaterial({
      color: 0xfef0b3,
      emissive: 0xd99014,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    const rimMatNormal = new THREE.MeshStandardMaterial({ color: 0x334558, roughness: 0.55 });
    const rimMatDest = new THREE.MeshStandardMaterial({ color: 0xd4961a, roughness: 0.3, metalness: 0.7 });

    for (const st of Object.values(map.stations)) {
      const p = worldOf(st.col, st.row, 0);
      const isDest = st.id === destStationId;

      const rim = new THREE.Mesh(stationRimGeom, isDest ? rimMatDest : rimMatNormal);
      rim.position.set(p.x, 0.03, p.z);
      rim.receiveShadow = true;
      group.add(rim);

      const tile = new THREE.Mesh(stationTileGeom, isDest ? stationMatDest : stationMatNormal);
      tile.position.set(p.x, 0.055, p.z);
      tile.castShadow = true;
      tile.receiveShadow = true;
      group.add(tile);

      if (isDest) {
        const beacon = new THREE.Mesh(
          new THREE.TorusGeometry(0.42, 0.038, 8, 24),
          new THREE.MeshStandardMaterial({
            color: 0xffc63a,
            emissive: 0xe89c14,
            emissiveIntensity: 0.9,
          }),
        );
        beacon.rotation.x = Math.PI / 2;
        beacon.position.set(p.x, 0.11, p.z);
        group.add(beacon);
      }
    }

    // 2.2 역 공사 3D 해저드 링 + 미니 안전콘 2개
    if (relay?.works?.length) {
      const segCount = 10;
      const segArc = (Math.PI * 2) / segCount;
      const segGeom = new THREE.TorusGeometry(0.46, 0.042, 6, 6, segArc * 0.86);
      const amberMat = new THREE.MeshStandardMaterial({
        color: 0xff9f1c,
        emissive: 0xc26c00,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 0.7 });
      const coneBaseGeom = new THREE.BoxGeometry(0.16, 0.035, 0.16);
      const coneBodyGeom = new THREE.ConeGeometry(0.068, 0.22, 10);
      const coneBandGeom = new THREE.CylinderGeometry(0.036, 0.052, 0.055, 10);
      const coneOrangeMat = new THREE.MeshStandardMaterial({
        color: 0xff6b00,
        emissive: 0x993300,
        emissiveIntensity: 0.35,
        roughness: 0.4,
      });
      const coneWhiteMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x444444,
        emissiveIntensity: 0.2,
        roughness: 0.3,
      });
      const ownerRingGeom = new THREE.RingGeometry(0.35, 0.42, 24);
      const coneOffsets: Array<[number, number]> = [
        [0.44, 0.36],
        [-0.44, -0.34],
      ];

      for (const w of relay.works) {
        const st = map.stations[w.station];
        if (!st) continue;
        const p = worldOf(st.col, st.row, 0);
        const owner = trainById.get(w.team);
        const wGroup = new THREE.Group();
        wGroup.position.set(p.x, 0, p.z);

        const ownerRing = new THREE.Mesh(
          ownerRingGeom,
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(owner?.color ?? '#ff9f1c'),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
          }),
        );
        ownerRing.rotation.x = -Math.PI / 2;
        ownerRing.position.y = 0.085;
        wGroup.add(ownerRing);

        for (let s = 0; s < segCount; s += 1) {
          const arc = new THREE.Mesh(segGeom, s % 2 === 0 ? amberMat : darkMat);
          arc.rotation.x = Math.PI / 2;
          arc.rotation.z = s * segArc;
          arc.position.y = 0.125;
          wGroup.add(arc);
        }

        for (const [cx, cz] of coneOffsets) {
          const cone = new THREE.Group();
          cone.position.set(cx, 0.06, cz);
          const base = new THREE.Mesh(coneBaseGeom, darkMat);
          base.position.y = 0.017;
          cone.add(base);
          const body = new THREE.Mesh(coneBodyGeom, coneOrangeMat);
          body.position.y = 0.14;
          body.castShadow = true;
          cone.add(body);
          const band = new THREE.Mesh(coneBandGeom, coneWhiteMat);
          band.position.y = 0.135;
          cone.add(band);
          wGroup.add(cone);
        }

        group.add(wGroup);
      }
    }

    // 2.5 물음표 상자: 역 옆에 떠 있는 보라색 큐브(네 옆면에 "?")
    const boxes = map.mysteryBoxes ?? [];
    if (boxes.length > 0) {
      if (!mysteryBoxAssetsRef.current) {
        const qCanvas = document.createElement('canvas');
        qCanvas.width = 128;
        qCanvas.height = 128;
        const qx = qCanvas.getContext('2d');
        if (qx) {
          qx.fillStyle = '#7C3AED';
          qx.fillRect(0, 0, 128, 128);
          qx.strokeStyle = '#F5F3FF';
          qx.lineWidth = 10;
          qx.strokeRect(5, 5, 118, 118);
          qx.fillStyle = '#FEF3C7';
          qx.font = '900 92px system-ui, sans-serif';
          qx.textAlign = 'center';
          qx.textBaseline = 'middle';
          qx.fillText('?', 64, 70);
        }
        const tex = new THREE.CanvasTexture(qCanvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        mysteryBoxAssetsRef.current = {
          tex,
          sideMat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: 0x3b0764, emissiveIntensity: 0.25 }),
          topMat: new THREE.MeshStandardMaterial({ color: 0xa78bfa, roughness: 0.35 }),
          geom: new THREE.BoxGeometry(0.42, 0.42, 0.42),
        };
      }
      const { sideMat, topMat, geom: boxGeom } = mysteryBoxAssetsRef.current;
      for (const box of boxes) {
        const st = map.stations[box.stationId];
        if (!st) continue;
        const p = worldOf(st.col, st.row, 0);
        const cube = new THREE.Mesh(boxGeom, [sideMat, sideMat, topMat, topMat, sideMat, sideMat]);
        cube.position.set(p.x + 0.46, 0.4, p.z - 0.46);
        cube.rotation.y = Math.PI / 5;
        cube.castShadow = true;
        group.add(cube);
      }
    }

    // 3. 3D Railway Tracks (Candidate / Public Double Steel / Enamel Private + Hit Meshes)
    const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x4f3c2c, roughness: 0.85 });
    const steelRailMat = new THREE.MeshStandardMaterial({
      color: 0xd5dfe8,
      roughness: 0.30,
      metalness: 0.78,
      envMapIntensity: 1.2,
    });
    const publicBedMat = new THREE.MeshStandardMaterial({ color: 0x3b4d61, roughness: 0.62 });
    const ceramicBedMat = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.45 });
    const candidateMat = new THREE.MeshStandardMaterial({ color: 0xc2b69f, roughness: 0.88 });
    const buildableMat = new THREE.MeshStandardMaterial({
      color: 0x09825f,
      emissive: 0x066e50,
      emissiveIntensity: 0.45,
      roughness: 0.45,
    });
    const draftMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.85,
    });
    const hotspotMat = new THREE.MeshStandardMaterial({
      color: 0xf7b932,
      emissive: 0xe6950e,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.5,
    });
    const selectedHaloMat = new THREE.MeshStandardMaterial({
      color: 0x1b2632,
      transparent: true,
      opacity: 0.28,
    });
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    // Shared unit & standard geometries to eliminate hundreds of per-edge allocations
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const tieGeom = new THREE.BoxGeometry(0.06, 0.025, 0.25);
    const dashNormalGeom = new THREE.BoxGeometry(0.16, 0.025, 0.10);
    const dashSelectedGeom = new THREE.BoxGeometry(0.16, 0.025, 0.20);
    const pinGeom = new THREE.CylinderGeometry(0.15, 0.15, 0.14, 12);
    const collarGeom = new THREE.CylinderGeometry(0.18, 0.21, 0.055, 14);
    const enamelMatCache = new Map<string, THREE.MeshStandardMaterial>();
    const territoryGlowMatCache = new Map<string, THREE.MeshBasicMaterial>();

    const getEnamelMat = (hex: string, emphasized: boolean) => {
      const key = `${hex}_${emphasized ? '1' : '0'}`;
      let mat = enamelMatCache.get(key);
      if (!mat) {
        const col = new THREE.Color(hex);
        mat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: emphasized ? 0.42 : 0.28,
          roughness: 0.20,
          metalness: 0.08,
          envMapIntensity: 1.25,
        });
        enamelMatCache.set(key, mat);
      }
      return mat;
    };

    const getTerritoryGlowMat = (hex: string, emphasized: boolean) => {
      const key = `${hex}_${emphasized ? '1' : '0'}`;
      let mat = territoryGlowMatCache.get(key);
      if (!mat) {
        mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(hex),
          transparent: true,
          opacity: emphasized ? 0.52 : 0.34,
          depthWrite: false,
        });
        territoryGlowMatCache.set(key, mat);
      }
      return mat;
    };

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
      const option = relay?.options.findIndex(ids => ids.includes(edge.id)) ?? -1;
      if (relay && (option >= 0 || relay.red.includes(edge.id))) {
        const color = option >= 0 ? (option ? '#663dc2' : '#cf361d') :
          relay.owners[edge.id] ? '#cf361d' : '#008667';
        const stripe = new THREE.Mesh(unitBox, getEnamelMat(color, true));
        stripe.position.y = 0.16;
        stripe.scale.set(len * 0.74, 0.06, 0.38);
        railGroup.add(stripe);
      }
      const isSelected = selectedEdgeId === edge.id;
      const isDraft = draftRouteSet.has(edge.id);
      const isBuildable = buildableEdgeIds?.has(edge.id) ?? false;
      const isSelectedBuild = selectedBuildEdgeId === edge.id;
      const isHotspot = hotspotActive && hotspotSet.has(edge.id);

      // Invisible clickable hitbox for 3D raycasting
      const hitBox = new THREE.Mesh(unitBox, hitMat);
      hitBox.scale.set(len * 0.86, 0.28, 0.56);
      hitBox.position.set(mid.x, 0.14, mid.z);
      hitBox.rotation.y = angleY;
      hitBox.userData = { edge, edgeLen: len * 0.84 };
      group.add(hitBox);
      edgeHitMeshesRef.current.push(hitBox);

      if (isHotspot) {
        const glow = new THREE.Mesh(unitBox, hotspotMat);
        glow.scale.set(len * 0.88, 0.04, 0.46);
        glow.position.y = 0.03;
        railGroup.add(glow);
      }

      if (edge.kind === 'candidate') {
        const segs = 5;
        const dashGeom = isSelectedBuild ? dashSelectedGeom : dashNormalGeom;
        const dashMat = isSelectedBuild || isBuildable ? buildableMat : candidateMat;
        for (let s = 0; s < segs; s += 1) {
          const sx = -len * 0.34 + (s / (segs - 1)) * (len * 0.68);
          const dash = new THREE.Mesh(dashGeom, dashMat);
          dash.position.set(sx, 0.015, 0);
          railGroup.add(dash);
        }
        if (isSelectedBuild) {
          const pin = new THREE.Mesh(pinGeom, buildableMat);
          pin.position.y = 0.12;
          railGroup.add(pin);
        }
      } else if (edge.kind === 'public') {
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
      } else if (edge.kind === 'private' && edge.ownerTrainId) {
        const owner = trainById.get(edge.ownerTrainId);
        const ownerColor = owner?.color ?? '#2154B3';
        const isMine = highlightTrainId === edge.ownerTrainId;
        const enamelRailMat = getEnamelMat(ownerColor, isMine);
        const territoryGlowMat = getTerritoryGlowMat(ownerColor, isMine);

        // Ground-hugging team color ribbon glow so territory ownership jumps out without needing text tags
        const territoryRibbon = new THREE.Mesh(unitBox, territoryGlowMat);
        territoryRibbon.scale.set(len * 0.90, 0.018, isMine ? 0.50 : 0.44);
        territoryRibbon.position.y = 0.014;
        railGroup.add(territoryRibbon);

        const bed = new THREE.Mesh(unitBox, ceramicBedMat);
        bed.scale.set(len * 0.88, 0.052, 0.37);
        bed.position.y = 0.032;
        bed.receiveShadow = true;
        railGroup.add(bed);

        const enamelDeck = new THREE.Mesh(unitBox, enamelRailMat);
        enamelDeck.scale.set(len * 0.88, 0.068, isMine ? 0.31 : 0.28);
        enamelDeck.position.y = 0.066;
        enamelDeck.castShadow = true;
        railGroup.add(enamelDeck);

        // Colored station-entry junction collars anchor team ownership visually at both ends
        for (const cx of [-len * 0.36, len * 0.36]) {
          const collar = new THREE.Mesh(collarGeom, enamelRailMat);
          collar.position.set(cx, 0.062, 0);
          railGroup.add(collar);
        }

        for (const rz of [-0.082, 0.082]) {
          const rail = new THREE.Mesh(unitBox, steelRailMat);
          rail.scale.set(len * 0.88, 0.022, 0.022);
          rail.position.set(0, 0.106, rz);
          railGroup.add(rail);
        }
      }

      if (isDraft) {
        const draftBar = new THREE.Mesh(unitBox, draftMat);
        draftBar.scale.set(len * 0.84, 0.04, 0.12);
        draftBar.position.y = 0.13;
        railGroup.add(draftBar);
      }

      if (isSelected) {
        const selHalo = new THREE.Mesh(unitBox, selectedHaloMat);
        selHalo.scale.set(len * 0.9, 0.035, 0.42);
        selHalo.position.y = 0.02;
        railGroup.add(selHalo);
      }

      group.add(railGroup);
    }

    // 4. RESOLVE Phase: Luminous 3D Route Arches & Red Crossing Gates on Blocked Moves
    if (phase === 'RESOLVE' && lastResolution) {
      const gateMat = new THREE.MeshStandardMaterial({
        color: 0xc52840,
        emissive: 0x891629,
        emissiveIntensity: 0.4,
      });
      const gateGeom = new THREE.CylinderGeometry(0.04, 0.04, 0.42, 8);
      for (const mov of lastResolution.movements) {
        const tr = trainById.get(mov.trainId);
        if (!tr) continue;
        const trailMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(tr.color),
          emissive: new THREE.Color(tr.color),
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.82,
        });

        for (const step of mov.steps) {
          const p1 = stationWorld(step.fromStationId, 0.15);
          const p2 = stationWorld(step.toStationId, 0.15);
          if (step.outcome === 'blocked') {
            const bPos = p1.clone().lerp(p2, 0.28);
            const gate = new THREE.Mesh(gateGeom, gateMat);
            gate.position.set(bPos.x, 0.22, bPos.z);
            gate.rotation.z = Math.PI / 4;
            group.add(gate);
            const gate2 = gate.clone();
            gate2.rotation.z = -Math.PI / 4;
            group.add(gate2);
          } else {
            const mid = p1.clone().add(p2).multiplyScalar(0.5);
            mid.y = 0.34;
            const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
            const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.042, 8, false), trailMat);
            group.add(tube);
          }
        }
      }
    }

    // 5. Handcrafted 3D Lacquered Steam Locomotives + Classroom Display RESOLVE Motion Choreography
    if (resolveAnimRef.current) {
      resolveAnimRef.current.steamGeom.dispose();
      resolveAnimRef.current.steamMat.dispose();
      resolveAnimRef.current = null;
    }
    liveTrainPosRef.current.clear();

    const byStation = new Map<string, typeof trains>();
    for (const t of trains) {
      const arr = byStation.get(t.stationId) ?? [];
      arr.push(t);
      byStation.set(t.stationId, arr);
    }

    const locoRecords = new Map<
      string,
      {
        train: (typeof trains)[number];
        locoGroup: THREE.Group;
        baseY: number;
        finalPos: THREE.Vector3;
        finalAim: number;
      }
    >();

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

        const savedPos = relay ? relayPosRef.current.get(train.id) : undefined;
        if (savedPos) {
          loco.group.position.set(savedPos.x, loco.baseY, savedPos.z);
        } else {
          loco.group.position.set(tx, loco.baseY, tz);
        }

        // Aim locomotive nose toward its current destination station (or board center in relay mode)
        let aimAngle: number;
        if (relay) {
          const savedHeading = relayHeadingRef.current.get(train.id);
          aimAngle = savedHeading !== undefined ? savedHeading : Math.atan2(-tx, -tz);
        } else {
          const dest = stationWorld(train.currentDestinationId, 0);
          aimAngle = Math.atan2(dest.x - tx, dest.z - tz);
        }
        loco.group.rotation.y = aimAngle;

        // Subtle golden owner aura ring under highlighted player's locomotive
        if (highlightTrainId === train.id) {
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.45, 0.56, 28),
            new THREE.MeshBasicMaterial({
              color: new THREE.Color(train.color),
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.85,
            }),
          );
          halo.rotation.x = -Math.PI / 2;
          halo.position.y = 0.04;
          loco.group.add(halo);
        }

        group.add(loco.group);
        if (relay) {
          relayFleet.current.set(train.id, loco.group);
          if (!savedPos) relayPosRef.current.set(train.id, loco.group.position.clone());
          relayHeadingRef.current.set(train.id, aimAngle);
        }
        locoRecords.set(train.id, {
          train,
          locoGroup: loco.group,
          baseY: loco.baseY,
          finalPos: new THREE.Vector3(tx, loco.baseY, tz),
          finalAim: aimAngle,
        });
      });
    }

    // Build real 3D moving locomotive choreography on Classroom Display during RESOLVE
    if (animateResolve && phase === 'RESOLVE' && lastResolution && !prefersReducedMotion()) {
      const movementsWithSteps = lastResolution.movements.filter((m) => m.steps.length > 0);
      if (movementsWithSteps.length > 0) {
        const startCountByStation = new Map<string, number>();
        const startSlotByTrain = new Map<string, { idx: number; total: number }>();
        for (const m of lastResolution.movements) {
          startCountByStation.set(
            m.startStationId,
            (startCountByStation.get(m.startStationId) ?? 0) + 1,
          );
        }
        const seenAtStart = new Map<string, number>();
        for (const m of lastResolution.movements) {
          const idx = seenAtStart.get(m.startStationId) ?? 0;
          seenAtStart.set(m.startStationId, idx + 1);
          startSlotByTrain.set(m.trainId, {
            idx,
            total: startCountByStation.get(m.startStationId) ?? 1,
          });
        }

        const fxGroup = new THREE.Group();
        group.add(fxGroup);

        const stepDuration = 0.92;
        const leadIn = 0.24;
        let maxSteps = 0;
        const tracks: TrainMotionTrack[] = [];

        for (const mov of lastResolution.movements) {
          const rec = locoRecords.get(mov.trainId);
          if (!rec) continue;

          const startBase = stationWorld(mov.startStationId, 0);
          const slot = startSlotByTrain.get(mov.trainId) ?? { idx: 0, total: 1 };
          const sAng = (slot.idx * 2 * Math.PI) / Math.max(1, slot.total);
          const sSpread = slot.total === 1 ? 0 : 0.36;
          const startPos = new THREE.Vector3(
            startBase.x + Math.cos(sAng) * sSpread,
            rec.baseY,
            startBase.z + Math.sin(sAng) * sSpread,
          );

          const steps = mov.steps.map((s) => ({
            fromPos: stationWorld(s.fromStationId, rec.baseY),
            toPos: stationWorld(s.toStationId, rec.baseY),
            outcome: s.outcome,
            triggeredFx: false,
          }));
          if (steps.length > maxSteps) maxSteps = steps.length;

          // Place locomotive at start station for frame 0 of animation
          if (steps.length > 0) {
            rec.locoGroup.position.copy(startPos);
            rec.locoGroup.rotation.y = Math.atan2(
              steps[0].toPos.x - steps[0].fromPos.x,
              steps[0].toPos.z - steps[0].fromPos.z,
            );
            liveTrainPosRef.current.set(
              `tr_${mov.trainId}`,
              new THREE.Vector3(startPos.x, 1.08, startPos.z),
            );
          }

          tracks.push({
            trainId: mov.trainId,
            anchorId: `tr_${mov.trainId}`,
            color: rec.train.color,
            locoGroup: rec.locoGroup,
            baseY: rec.baseY,
            startPos,
            finalPos: rec.finalPos,
            finalAim: rec.finalAim,
            steps,
            delivered: mov.delivered,
            deliveredPos: mov.deliveredStationId
              ? stationWorld(mov.deliveredStationId, 0)
              : null,
            deliveredFxTriggered: false,
            steamCooldown: 0.05,
          });
        }

        resolveAnimRef.current = {
          active: true,
          elapsed: 0,
          leadIn,
          stepDuration,
          totalDuration: leadIn + maxSteps * stepDuration + 0.9,
          tracks,
          puffs: [],
          bursts: [],
          fxGroup,
          steamGeom: new THREE.SphereGeometry(0.11, 8, 8),
          steamMat: new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.95,
            transparent: true,
            opacity: 0.72,
          }),
        };
      }
    }

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [dynamicSceneKey, staticLayoutKey, compact, animateResolve, resolveReplayNonce]);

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
  }, [fleetKey, dynamicSceneKey]);

  useWatchShow({
    board,
    scene: sceneRef,
    camera: cameraRef,
    controls: controlsRef,
    cameraGoal: cameraGoalRef,
    host: canvasHostRef,
    render: requestRenderRef,
    fleet: relayFleet,
    stationWorld,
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
    return `분기점 철도 지도 (${map.preset}, 열차 ${trains.length}대, 공개 요청 ${publicPostings.length}건). ${trainSummary}`;
  }, [map.preset, map.stations, trains, publicPostings.length]);

  return (
    <div
      ref={containerRef}
      className={`board-3d-stage ${compact ? 'is-compact' : ''}`}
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

          if (a.kind === 'posting' && a.posting) {
            return (
              <button
                key={a.id}
                ref={bindRef}
                type="button"
                className="b3d-tag b3d-posting"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPostingClick?.(a.posting!);
                }}
              >
                {a.text}
              </button>
            );
          }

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
                className={`b3d-tag b3d-train ${a.accent ? 'is-mine' : ''}`}
                style={{ background: a.color, color: a.textColor }}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'bridge') {
            return (
              <div key={a.id} ref={bindRef} className="b3d-tag b3d-bridge">
                {a.text}
              </div>
            );
          }

          if (a.kind === 'ownerBridge') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className="b3d-tag b3d-owner-bridge"
                style={{ borderColor: a.borderColor }}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'ownerRail') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className="b3d-tag b3d-owner-rail"
                style={{ background: a.color, color: a.textColor }}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'plaza') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className={`b3d-tag b3d-plaza ${a.accent ? 'is-lit' : ''}`}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'resolveStep') {
            return (
              <div
                key={a.id}
                ref={bindRef}
                className="b3d-tag b3d-resolve-step"
                style={{ background: a.color, color: a.textColor }}
              >
                {a.text}
              </div>
            );
          }

          if (a.kind === 'resolveDelivery') {
            return (
              <div key={a.id} ref={bindRef} className="b3d-tag b3d-delivery">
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
            <div
              key={a.id}
              ref={bindRef}
              className={`b3d-tag b3d-landmark ${a.accent ? 'is-dest' : ''}`}
            >
              {a.text}
            </div>
          );
        })}
      </div>

      {/* 보기 도구: 평소엔 버튼 1개, 누르면 서랍처럼 펼쳐진다 */}
      <BoardToolDrawer compact={compact} label="보드 보기 도구">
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
          {!compact && (
            <span className="b3d-hint">
              {hoveredEdgeLabel ? `선택 가능: ${hoveredEdgeLabel}` : '드래그 회전 · 휠 확대/축소'}
            </span>
          )}
          {animateResolve && phase === 'RESOLVE' && lastResolution && (
            <button
              type="button"
              className="b3d-ctrl-btn is-replay"
              onClick={() => setResolveReplayNonce((n) => n + 1)}
              title="이번 라운드 열차 이동 연출을 다시 재생합니다"
            >
              ▶ 운행 다시 재생
            </button>
          )}
          <button
            type="button"
            className={`b3d-ctrl-btn ${showOwnerTags ? 'is-active' : ''}`}
            onClick={() => setShowOwnerTags((v) => !v)}
            aria-pressed={showOwnerTags}
            title="선로 위 팀 번호(#1, #5) 표시를 켜거나 끕니다"
          >
            선로 번호 {showOwnerTags ? 'ON' : 'OFF'}
          </button>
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
