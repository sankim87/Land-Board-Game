import { PaintBurst, type Ink } from './PaintBurst.js';
import { MeteorMark, type MeteorMarkKind } from './Meteor.js';
// ============================================================================
// 컬러 아틀라스 육각 보드 (SVG). 확대·축소·이동·회전·기울이기를 지원한다.
// - 마우스: 끌어서 이동, 휠 확대/축소, Shift+휠 회전
// - 터치: 한 손가락 이동, 두 손가락 확대/축소·회전
// - 키보드: + / - 확대, ← → 회전, 0 맞춤
// 3D 보기는 AtlasIsland3D(떠 있는 섬)가 맡는다. 예전 CSS 기울이기는 없앴다.
// 지형 모형·좌표 라벨은 보드를 돌려도 항상 똑바로 선다.
// ============================================================================
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicTile } from '../../../games/color-atlas/engine/atlasGame.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset, svgFallback } from './atlasAssets.js';
import { computeBiomes, riverPiece, type Biome, type BiomeInfo } from './atlasBiomes.js';

export interface BoardTeam {
  id: string;
  name: string;
  main: string;
  border: string;
}

export interface BoardMarker {
  tileKey: string;
  teamId: string;
  kind: 'CAPTURE' | 'SHIELD' | 'INK_TRAP';
  label?: string;
}

export interface AtlasBoardProps {
  tiles: PublicTile[];
  teams: BoardTeam[];
  focusKey?: string | null;
  selectedKey?: string | null;
  highlightKeys?: string[];
  trapKeys?: string[];
  markers?: BoardMarker[];
  ink?: Ink[];
  freezeCamera?: boolean;
  /** 3D 보기에서 조작이 없을 때 자동 회전을 시작하기까지 기다리는 시간(ms). 기본 6000. */
  orbitDelayMs?: number;
  capturedKeys?: string[];
  flippedKeys?: string[];
  anchorKeys?: string[];
  /** 3D 장면 연출. key가 바뀔 때마다 하늘 분위기와 카메라 구도가 바뀐다 (평면 보드는 쓰지 않는다). */
  scene?: BoardScene;
  /** 여러 팀이 부딪힌 칸. 3D에서 물감 던지기를 조금 늦춘다. */
  clashKeys?: string[];
  /** 아직 칠하지 않고 기다릴 칸 (포위 칸은 뒤집힐 때 칠한다). */
  pendingKeys?: string[];
  /** 엔딩 물감 폭죽 색. 3D 보기에서만 터진다. */
  celebrate?: string[];
  onTileClick?: (key: string) => void;
  /** 고른 칸을 칠할 색 (학생 폰: 내 팀 색). 없으면 진한 남색 테두리만 쓴다. */
  selectColor?: string;
  compact?: boolean;
  showLabels?: boolean;
  /** 좌표 끄기와 상관없이 좌표를 적을 칸 */
  labelKeys?: string[];
  initialRotation?: number;
  className?: string;
  /** 3D(떠 있는 섬) 보기로 바꾸는 버튼 동작. 없으면 버튼을 숨긴다. */
  onSwitchTo3D?: () => void;
  /** 좌표 라벨(D3, D4…) 켜기/끄기 버튼. 없으면 버튼을 숨긴다. */
  onToggleLabels?: () => void;
  /** 공개 외교 표적 핀 (전광판·학생 공통) */
  pings?: BoardPing[];
  /** 우리 팀 랜드마크 노선 (학생 폰의 평면 보드만 그린다) */
  routes?: BoardRoute[];
  /** 호수 칸 좌표 (공개 상태 pub.lakes). 없으면 타일 반경 안의 빈 칸으로 계산한다. */
  lakeKeys?: string[];
}

export interface BoardScene {
  key: string;
  mood: 'CHARGE' | 'DEPLOY' | 'LIGHTNING' | 'REVEAL' | 'FINALE';
  /** 카메라가 다가갈 칸 (리빌) */
  focusKey?: string;
  /** 전환 커튼이 보드를 다 덮는 시각(ms). 카메라는 그때 자리를 바꾼다. */
  coverMs?: number;
  /** 번개 승부가 난 칸. 이 칸으로 바짝 다가가 물감이 덮이는 모습을 보여 준다. from은 물감이 떨어지기 전까지 둘 주인. */
  duel?: { key: string; from?: string | null };
}

/** 랜드마크 노선. broken이면 끊긴 노선을 점선으로 그리고 끊긴 칸에 ×를 붙인다. */
export interface BoardRoute {
  links: Array<[string, string]>;
  broken?: string[];
}

export interface BoardPing {
  tileKey: string;
  color: string;
  text: string;
  /** 운석 경보 표시. 없으면 표적 핀을 그린다. */
  kind?: MeteorMarkKind;
  /** 표시의 연출을 늦추는 시간(ms) */
  delay?: number;
}

const SIZE = 50;
const SQ3 = Math.sqrt(3);
const PATTERN_BY_TEAM: Record<string, string> = {
  coral: 'diag',
  cobalt: 'wave',
  gold: 'dots',
  emerald: 'check',
  violet: 'diamond',
};

const hexPoints = (size: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(size * Math.cos(a)).toFixed(2)},${(size * Math.sin(a)).toFixed(2)}`;
  }).join(' ');

const hexCorners = (size: number): Array<[number, number]> =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return [size * Math.cos(a), size * Math.sin(a)];
  });

const toXY = (q: number, r: number) => ({ x: SIZE * SQ3 * (q + r / 2), y: SIZE * 1.5 * r });

interface Camera {
  zoom: number;
  panX: number;
  panY: number;
  rot: number;
}

/** 타일 반경 안에서 타일이 없는 칸 = 호수 */
export function lakeCells(tiles: Array<{ key: string; q: number; r: number }>) {
  const R = tiles.reduce((m, t) => Math.max(m, Math.abs(t.q), Math.abs(t.r), Math.abs(t.q + t.r)), 0);
  const have = new Set(tiles.map((t) => t.key));
  const out: Array<{ key: string; q: number; r: number }> = [];
  if (!tiles.length) return out;
  for (let q = -R; q <= R; q++) {
    for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) {
      const key = `${q},${r}`;
      if (!have.has(key)) out.push({ key, q, r });
    }
  }
  return out;
}

/** 보물 상자 표식: 나노바나나 보물 상자 그림 + 작은 물음표 배지 (열기 전까지 내용은 비밀) */
/** 세워 둔 그림 밑 접지 그림자. 그림의 바닥(cy)에 흐린 타원을 깔아 칸 위에 앉아 보이게 한다. */
const GroundShadow: React.FC<{ cx?: number; cy: number; rx: number; ry?: number }> = ({ cx = 0, cy, rx, ry }) => (
  <ellipse cx={cx} cy={cy} rx={rx} ry={ry ?? rx * 0.34} fill="url(#atlas-ground)" style={{ pointerEvents: 'none' }} />
);

const TreasureMark: React.FC = () => (
  <g className="atlas-treasure" transform={`translate(0 -4)`} style={{ pointerEvents: 'none' }} aria-label="보물 상자">
    <GroundShadow cy={7} rx={24} ry={7} />
    <image onError={svgFallback} href={atlasAsset('item-treasure')} x={-30} y={-41} width={60} height={60} />
    <g className="atlas-treasure-bob">
      <g transform="translate(19 -28)">
        <circle r={8} fill="#FFFBEB" stroke="#B45309" strokeWidth={2} />
        <text y={4} textAnchor="middle" fontSize={11} fontWeight={900} fill="#B45309">?</text>
      </g>
    </g>
  </g>
);

/** 풍경별 중립 칸 바탕색 (팀 색이 잘 보이도록 옅은 색만 쓴다) */
const BIOME_FILL: Record<Biome, string> = {
  PLAINS: '#E6F1D2',
  FOREST: '#D3E6BE',
  HIGHLAND: '#EDE4CB',
};
const BIOME_STROKE: Record<Biome, string> = {
  PLAINS: '#C5D8AA',
  FOREST: '#B2CC97',
  HIGHLAND: '#D3C39D',
};

/** 방향 번호 → 화면 각도(도). atlasBiomes HEX_DIRS 순서. */
const DIR_DEG = [0, -60, -120, 180, 120, 60];
/** 강 조각 그림은 1024px 안에 외접 반지름 500px 육각형이다 → 칸 크기에 맞춘 폭 */
const RIVER_IMG = (1024 / 500) * SIZE;

/** 미리 만든 강 조각을 골라 돌려 놓는다. 물로 빠지는 변에는 짧은 물길을 덧댄다. */
const RiverPiece: React.FC<{ info: BiomeInfo }> = ({ info }) => {
  const piece = riverPiece(info);
  if (!piece) return null;
  const ap = (SIZE * SQ3) / 2;
  return (
    <g className="atlas-river" aria-hidden style={{ pointerEvents: 'none' }}>
      {info.mouth >= 0 && (
        <g transform={`rotate(${DIR_DEG[info.mouth]})`}>
          <rect x={ap - 4} y={-10.2} width={16} height={20.4} fill="#D6C79E" />
          <rect x={ap - 4} y={-7.5} width={16} height={15} fill="#57B6E4" />
        </g>
      )}
      <image
        href={atlasAsset(`river-${piece.kind}` as const)}
        x={-RIVER_IMG / 2}
        y={-RIVER_IMG / 2}
        width={RIVER_IMG}
        height={RIVER_IMG}
        transform={`rotate(${-60 * piece.rot})`}
      />
    </g>
  );
};

/** 풍경 소품 그림. 평지는 대부분 비워 두어 보드가 숨 쉴 공간을 남긴다. */
function biomeStamp(info: BiomeInfo): { href: string; w: number; dx: number; dy: number } | null {
  const side = info.jitter < 0.5 ? -1 : 1;
  // 강 조각이 놓인 칸은 물길이 가려지지 않게 소품을 두지 않는다
  if (info.river.length) return null;
  if (info.biome === 'FOREST') return { href: atlasAsset('biome-forest'), w: SIZE * 1.36, dx: side * SIZE * 0.1, dy: -SIZE * 0.92 };
  if (info.biome === 'HIGHLAND') return { href: atlasAsset('biome-hills'), w: SIZE * 1.4, dx: side * SIZE * 0.08, dy: -SIZE * 0.86 };
  // 평지 10칸 중 약 3칸에만 예전 나무 그림을 작게, 칸 한쪽 구석에 둔다
  if (info.jitter < 0.3 && !info.river.length) return { href: atlasAsset('terrain-meadow'), w: SIZE * 0.9, dx: side * SIZE * 0.34, dy: -SIZE * 0.78 };
  return null;
}

const DUEL_ZOOM = 1.9;
const clampZoom = (z: number) => Math.min(4, Math.max(0.5, z));

export const AtlasBoard: React.FC<AtlasBoardProps> = ({
  tiles: givenTiles,
  teams,
  focusKey,selectedKey,
  highlightKeys = [],
  trapKeys = [],
  markers = [],
  ink = [],
  capturedKeys = [],
  flippedKeys = [],
  anchorKeys = [],
  onTileClick,
  compact = false,
  showLabels = false,
  labelKeys = [],
  initialRotation = 0,
  className,
  onSwitchTo3D,
  onToggleLabels,
  pings = [],
  routes = [],
  lakeKeys,
  selectColor,
  scene,
}) => {
  const duel = scene?.duel;
  const tiles = useMemo(
    () => (duel && duel.from !== undefined ? givenTiles.map((t) => (t.key === duel.key ? { ...t, owner: duel.from ?? null } : t)) : givenTiles),
    [givenTiles, duel?.key, duel?.from],
  );
  const baseZoom = compact ? 1.08 : 1;
  const [cam, setCam] = useState<Camera>({ zoom: baseZoom, panX: 0, panY: 0, rot: initialRotation });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; startDist?: number; startAngle?: number; startCam?: Camera; tileKey?: string | null; captured?: boolean } | null>(null);

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const selectedTile = selectedKey ? tiles.find((t) => t.key === selectedKey) ?? null : null;
  const highlight = useMemo(() => new Set(highlightKeys), [highlightKeys]);
  const traps = useMemo(() => new Set(trapKeys), [trapKeys]);
  const captured = useMemo(() => new Set(capturedKeys), [capturedKeys]);
  const flipped = useMemo(() => new Set(flippedKeys), [flippedKeys]);
  const anchors = useMemo(() => new Set(anchorKeys), [anchorKeys]);
  const pingByTile = useMemo(() => {
    const m = new Map<string, BoardPing[]>();
    for (const p of pings) m.set(p.tileKey, [...(m.get(p.tileKey) ?? []), p]);
    return m;
  }, [pings]);

  const bounds = useMemo(() => {
    if (!tiles.length) return { minX: -200, minY: -200, w: 400, h: 400 };
    const xs = tiles.map((t) => toXY(t.q, t.r).x);
    const ys = tiles.map((t) => toXY(t.q, t.r).y);
    const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + SIZE * 1.6;
    // 회전해도 잘리지 않도록 정사각 영역
    return { minX: -ext, minY: -ext, w: ext * 2, h: ext * 2 };
  }, [tiles]);

  const focus = tiles.find((t) => t.key === focusKey);
  const hadFocusRef = useRef(false);
  useEffect(() => {
    if (focus) {
      hadFocusRef.current = true;
      const { x, y } = toXY(focus.q, focus.r);
      setCam({ panX: -2 * x, panY: -2 * y, rot: 0, zoom: 2 });
    } else if (hadFocusRef.current) {
      hadFocusRef.current = false;
      setCam({ zoom: baseZoom, panX: 0, panY: 0, rot: initialRotation });
    }
  }, [focus?.key, baseZoom, initialRotation]);
  // 화면 좌표(px) → SVG 단위 비율
  const unitsPerPx = useCallback(() => {
    const el = svgRef.current;
    if (!el) return 1;
    const r = el.getBoundingClientRect();
    return bounds.w / Math.min(r.width || 1, r.height || 1);
  }, [bounds.w]);

  const reset = () => setCam((c) => ({ zoom: baseZoom, panX: 0, panY: 0, rot: initialRotation }));
  const zoomBy = (f: number) => setCam((c) => ({ ...c, zoom: clampZoom(c.zoom * f) }));
  const rotateBy = (d: number) => setCam((c) => ({ ...c, rot: c.rot + d }));

  // 휠: 확대/축소, Shift+휠: 회전 (passive 해제가 필요해 직접 등록)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey) {
        setCam((c) => ({ ...c, rot: c.rot + (e.deltaY > 0 ? 15 : -15) }));
      } else {
        setCam((c) => ({ ...c, zoom: clampZoom(c.zoom * (e.deltaY > 0 ? 0.9 : 1.1)) }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts;
      gesture.current = {
        moved: 99,
        startDist: Math.hypot(a.x - b.x, a.y - b.y),
        startAngle: Math.atan2(b.y - a.y, b.x - a.x),
        startCam: cam,
      };
    } else {
      const hit = (e.target as Element).closest?.('[data-key]');
      gesture.current = { moved: 0, tileKey: hit?.getAttribute('data-key') ?? null };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !gesture.current) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    const pts = [...pointers.current.values()];
    if (pts.length >= 2 && gesture.current.startDist && gesture.current.startCam) {
      const [a, b] = pts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const sc = gesture.current.startCam;
      setCam({
        ...sc,
        zoom: clampZoom(sc.zoom * (dist / gesture.current.startDist)),
        rot: sc.rot + ((ang - (gesture.current.startAngle ?? 0)) * 180) / Math.PI,
      });
      return;
    }
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    gesture.current.moved += Math.abs(dx) + Math.abs(dy);
    if (gesture.current.moved > 6) {
      // 끌기를 시작한 뒤에만 포인터를 붙잡는다 (탭 선택이 SVG로 빼앗기지 않도록)
      if (!gesture.current.captured) {
        gesture.current.captured = true;
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      }
      const k = unitsPerPx();
      setCam((c) => ({ ...c, panX: c.panX + dx * k, panY: c.panY + dy * k }));
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (e.type === 'pointerup' && pointers.current.size === 1 && g && g.moved <= 6 && g.tileKey) {
      onTileClick?.(g.tileKey);
    }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      window.setTimeout(() => {
        gesture.current = null;
      }, 0);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoomBy(1.15);
    else if (e.key === '-') zoomBy(1 / 1.15);
    else if (e.key === 'ArrowLeft') rotateBy(-15);
    else if (e.key === 'ArrowRight') rotateBy(15);
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  };

  const rad = (cam.rot * Math.PI) / 180;
  // 종이 두께(옆면)는 화면 아래쪽을 향해야 하므로 회전을 되돌린 방향으로 그린다.
  const sideDx = 7 * Math.sin(rad);
  const sideDy = 7 * Math.cos(rad);
  // 승부가 난 칸은 자막에 가리지 않게 화면 가운데에 크게 둔다. 교사가 맞춰 둔 화면(cam)은 그대로 남는다.
  const duelTile = duel && tiles.find((t) => t.key === duel.key);
  const at = duelTile && toXY(duelTile.q, duelTile.r);
  const shot = at ? { zoom: DUEL_ZOOM, panX: -DUEL_ZOOM * (at.x * Math.cos(rad) - at.y * Math.sin(rad)), panY: -DUEL_ZOOM * (at.x * Math.sin(rad) + at.y * Math.cos(rad)) } : cam;
  const hex = hexPoints(SIZE - 1.5);
  const hexInner = hexPoints(SIZE - 7);

  const sorted = useMemo(() => tiles.slice().sort((a, b) => a.r - b.r || a.q - b.q), [tiles]);
  // 호수: 섬 반경 안인데 타일이 없는 칸 (판마다 랜덤으로 생긴다)
  const lakes = useMemo(
    () => (lakeKeys ? lakeKeys.map((key) => { const [q, r] = key.split(',').map(Number); return { key, q, r }; }) : lakeCells(tiles)),
    [tiles, lakeKeys],
  );
  // 초원 칸 풍경(평지·숲·산지)과 강. 지도 모양이 같으면 결과도 같다.
  const biomes = useMemo(() => computeBiomes(tiles, lakes.map((c) => c.key)), [tiles, lakes]);
  const markersByTile = useMemo(() => {
    const m = new Map<string, BoardMarker[]>();
    for (const mk of markers) {
      if (!m.has(mk.tileKey)) m.set(mk.tileKey, []);
      m.get(mk.tileKey)!.push(mk);
    }
    return m;
  }, [markers]);

  return (
    <div
      ref={wrapRef}
      className={`atlas-board ${compact ? 'is-compact' : ''} ${className ?? ''}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label="육각 대륙 보드. 끌어서 이동, 휠로 확대, Shift+휠로 회전"
      role="application"
    >
      <div className="atlas-board-stage">
        <svg
          ref={svgRef}
          viewBox={`${bounds.minX} ${bounds.minY} ${bounds.w} ${bounds.h}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          style={{ touchAction: 'none' }}
        >
          <defs>
            <pattern id="atlas-ocean" width="256" height="256" patternUnits="userSpaceOnUse">
              <image onError={svgFallback} href={atlasAsset('board-ocean')} width="256" height="256" />
            </pattern>
            <pattern id="pt-diag" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="12" fill="#fff" opacity=".22" />
            </pattern>
            <pattern id="pt-wave" width="24" height="12" patternUnits="userSpaceOnUse">
              <path d="M0 8c6-6 12-6 18 0s12 6 18 0" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="2.5" />
            </pattern>
            <pattern id="pt-dots" width="12" height="12" patternUnits="userSpaceOnUse">
              <circle cx="6" cy="6" r="2.4" fill="#fff" opacity=".32" />
            </pattern>
            <pattern id="pt-check" width="16" height="16" patternUnits="userSpaceOnUse">
              <rect width="8" height="8" fill="#fff" opacity=".2" />
              <rect x="8" y="8" width="8" height="8" fill="#fff" opacity=".2" />
            </pattern>
            <pattern id="pt-diamond" width="14" height="14" patternUnits="userSpaceOnUse">
              <path d="M7 1l6 6-6 6-6-6z" fill="#fff" opacity=".24" />
            </pattern>
            <pattern id="pt-contour" width="40" height="22" patternUnits="userSpaceOnUse">
              <path d="M0 16c10-9 20-9 30-2s14 4 10 0M-4 5c8-5 18-5 26 0" fill="none" stroke="#B9A57B" strokeOpacity=".45" strokeWidth="1.6" />
            </pattern>
            <pattern id="pt-grass" width="26" height="20" patternUnits="userSpaceOnUse">
              <path d="M5 14l2-6 2 6M17 6l1.6-5 1.6 5" fill="none" stroke="#86B865" strokeOpacity=".45" strokeWidth="1.4" strokeLinecap="round" />
            </pattern>
            <pattern id="pt-moss" width="18" height="18" patternUnits="userSpaceOnUse">
              <circle cx="4" cy="5" r="2.2" fill="#7FAF5E" opacity=".28" />
              <circle cx="13" cy="13" r="1.6" fill="#5E9446" opacity=".25" />
            </pattern>
            <radialGradient id="atlas-ground">
              <stop offset="0" stopColor="#0F172A" stopOpacity=".42" />
              <stop offset=".55" stopColor="#0F172A" stopOpacity=".2" />
              <stop offset="1" stopColor="#0F172A" stopOpacity="0" />
            </radialGradient>
            <filter id="atlas-sel-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="5" floodColor="#FFFFFF" floodOpacity=".95" />
            </filter>
            <filter id="atlas-soft" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#0f172a" floodOpacity=".25" />
            </filter>
          </defs>

          <rect x={bounds.minX * 3} y={bounds.minY * 3} width={bounds.w * 3} height={bounds.h * 3} fill="url(#atlas-ocean)" />

          <g transform={`translate(${shot.panX} ${shot.panY}) rotate(${cam.rot}) scale(${shot.zoom})`}>
            {/* 호수 (육지가 아닌 칸) */}
            {lakes.map((c) => {
              const { x, y } = toXY(c.q, c.r);
              return (
                <g key={`lake-${c.key}`} transform={`translate(${x} ${y})`} className="atlas-lake" aria-hidden>
                  <polygon points={hexPoints(SIZE + 7)} fill="#F5EAD6" />
                  <polygon points={hexPoints(SIZE - 6)} fill="#7DC8E8" stroke="#4FA8CF" strokeWidth={3} />
                  <path d="M-22 -4c7-6 14-6 21 0s14 6 21 0M-16 12c6-5 12-5 18 0s12 5 18 0" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth={3} strokeLinecap="round" />
                </g>
              );
            })}
            {/* 대륙 해안선 림 */}
            {sorted.map((t) => {
              const { x, y } = toXY(t.q, t.r);
              return <polygon key={`rim-${t.key}`} points={hexPoints(SIZE + 7)} transform={`translate(${x} ${y})`} fill="#F5EAD6" />;
            })}
            {sorted.map((t) => {
              const { x, y } = toXY(t.q, t.r);
              const owner = t.owner ? teamById.get(t.owner) : null;
              const bio = biomes.get(t.key);
              const base = owner?.main ?? (bio ? BIOME_FILL[bio.biome] : t.terrain === 'CRYSTAL' ? '#DBEAFE' : t.terrain === 'CAPITAL' ? '#E2E8F0' : '#E9F0DE');
              const side = owner?.border ?? '#B9C7A8';
              const isSel = selectedKey === t.key;
              const isHi = highlight.has(t.key);
              const anim = flipped.has(t.key) ? 'is-flipped' : captured.has(t.key) ? 'is-captured' : '';
              const pattern = owner ? PATTERN_BY_TEAM[owner.id] : null;
              const img = t.base && t.owner ? hqAsset(t.owner) : bio ? null : terrainAsset(t.terrain);
              const stamp = bio ? biomeStamp(bio) : null;
              const tileMarkers = markersByTile.get(t.key) ?? [];
              return (
                <g
                  key={t.key}
                  className={`atlas-tile ${anim} ${isHi ? 'is-legal' : ''} ${onTileClick ? 'is-clickable' : ''}`}
                  transform={`translate(${x} ${y})`}
                  data-key={t.key}
                  onKeyDown={(e) => {
                    if (onTileClick && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onTileClick(t.key);
                    }
                  }}
                  tabIndex={onTileClick && isHi ? 0 : undefined}
                  role={onTileClick ? 'button' : undefined}
                  aria-pressed={onTileClick ? isSel : undefined}
                  aria-label={`${t.label} ${owner ? owner.name : '중립'}${isHi ? ' · 선택 가능' : ''}${anim ? (flipped.has(t.key) ? ' · 포위' : ' · 점령') : ''}`}
                >
                  <g className="atlas-tile-body">
                    <polygon points={hex} transform={`translate(${sideDx} ${sideDy})`} fill={side} />
                    <polygon points={hex} fill={base} stroke={owner ? owner.border : bio ? BIOME_STROKE[bio.biome] : '#C9D6B8'} strokeWidth={owner ? 3 : 1.5} />
                    {!owner && bio?.biome === 'HIGHLAND' && <polygon points={hexInner} fill="url(#pt-contour)" />}
                    {!owner && bio?.biome === 'FOREST' && <polygon points={hexInner} fill="url(#pt-moss)" />}
                    {!owner && bio?.biome === 'PLAINS' && <polygon points={hexInner} fill="url(#pt-grass)" />}
                    {pattern && <polygon points={hexInner} fill={`url(#pt-${pattern})`} />}
                    {bio && bio.river.length > 0 && <RiverPiece info={bio} />}
                    {t.terrain === 'CAPITAL' && <polygon points={hexPoints(SIZE - 12)} fill="#1E293B" opacity={owner ? 0.85 : 0.12} />}
                    {isHi && (
                      <>
                        <polygon points={hexPoints(SIZE - 5)} fill="#fff" opacity=".35" />
                        <polygon points={hexPoints(SIZE - 5)} fill="none" stroke="#1E293B" strokeWidth="4" strokeDasharray="9 7" className="atlas-legal-ring" />
                      </>
                    )}
                    {anchors.has(t.key) && <polygon points={hexPoints(SIZE - 2)} fill="none" stroke="#1E293B" strokeWidth="7" />}
                    {isSel && <polygon points={hexPoints(SIZE - 2)} fill={selectColor ?? '#1E293B'} opacity={selectColor ? 0.34 : 0.14} className="atlas-selected-fill" />}
                    {onTileClick && <polygon points={hexPoints(SIZE - 4)} fill="none" stroke="#F59E0B" strokeWidth="6" className="atlas-focus-ring" />}
                  </g>
                  {/* 항상 똑바로 서는 레이어 */}
                  <g transform={`rotate(${-cam.rot}) scale(${cam.zoom < 0.8 ? 1 : 1})`}>
                    {img && <GroundShadow cy={SIZE * 0.27} rx={SIZE * 0.5} />}
                    {stamp && <GroundShadow cx={stamp.dx} cy={stamp.dy + stamp.w * 0.79} rx={stamp.w * 0.36} />}
                    {img && (
                      <image onError={svgFallback}
                        href={img}
                        x={-SIZE * 0.78}
                        y={-SIZE * 0.98}
                        width={SIZE * 1.56}
                        height={SIZE * 1.56}
                        style={{ pointerEvents: 'none' }}
                      />
                    )}
                    {stamp && (
                      <image onError={svgFallback}
                        href={stamp.href}
                        x={stamp.dx - stamp.w / 2}
                        y={stamp.dy}
                        width={stamp.w}
                        height={stamp.w}
                        opacity={owner ? 0.92 : 1}
                        style={{ pointerEvents: 'none' }}
                      />
                    )}
                    {t.shield && (
                      <image onError={svgFallback} href={atlasAsset('action-shield')} x={SIZE * 0.22} y={-SIZE * 0.82} width={30} height={30} />
                    )}

                    {traps.has(t.key) && (
                      <image onError={svgFallback} href={atlasAsset('action-ink-trap')} x={-SIZE * 0.82} y={-SIZE * 0.82} width={30} height={30} />
                    )}
                    {tileMarkers.slice(0, 4).map((mk, i) => (
                      <g key={i} transform={`translate(${-24 + i * 16} ${SIZE * 0.1})`}>
                        <image onError={svgFallback} href={mk.kind === 'CAPTURE' ? emblemAsset(mk.teamId) : atlasAsset(mk.kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap')} x={-13} y={-13} width={26} height={26} filter="url(#atlas-soft)" />
                      </g>
                    ))}
                    {(pingByTile.get(t.key) ?? []).filter((pg) => !pg.kind).slice(0, 2).map((pg, i) => (
                      <g key={`ping-${i}`} transform={`translate(${i * 22} ${-SIZE * 1.02})`} style={{ pointerEvents: 'none' }} className="atlas-ping">
                        <circle r={17} fill="#0F172A" stroke={pg.color} strokeWidth={4} />
                        <circle r={9} fill="none" stroke="#FFFFFF" strokeWidth={2} />
                        <circle r={3.2} fill={pg.color} />
                        <line x1={0} y1={-12} x2={0} y2={-6} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
                        <line x1={0} y1={6} x2={0} y2={12} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
                        <line x1={-12} y1={0} x2={-6} y2={0} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
                        <line x1={6} y1={0} x2={12} y2={0} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
                      </g>
                    ))}
                    {(showLabels || isSel || anim || labelKeys.includes(t.key)) && (
                      <g className="atlas-coordinate" transform={`translate(0 ${SIZE * 0.55})`} style={{ pointerEvents: 'none' }}>
                        <rect x={-21} y={-12} width={42} height={23} rx={10} fill="#fff" opacity=".96" />
                        <text textAnchor="middle" y={5} className="atlas-tile-label">
                          {t.label}
                        </text>
                      </g>
                    )}
                  </g>
                </g>
              );
            })}
            {routes.map((route, i) => (
              <g key={`route-${i}`} className={`atlas-route ${route.broken ? 'is-broken' : ''}`} pointerEvents="none" aria-hidden>
                {(['is-edge', 'is-line'] as const).map((cls) => (
                  <path key={cls} className={cls} d={route.links.map(([a, b]) => {
                    const [p, q] = [a, b].map((k) => { const [x, y] = k.split(',').map(Number); return toXY(x, y); });
                    return `M${p.x} ${p.y}L${q.x} ${q.y}`;
                  }).join('')} />
                ))}
                {tiles.filter((t) => t.terrain === 'LANDMARK' && route.links.some((l) => l.includes(t.key))).map((t) => {
                  const p = toXY(t.q, t.r);
                  return <circle key={t.key} cx={p.x} cy={p.y} r={11} />;
                })}
                {(route.broken ?? []).map((key) => {
                  const [q, r] = key.split(',').map(Number);
                  const p = toXY(q, r);
                  return (
                    <g key={key} transform={`translate(${p.x} ${p.y}) rotate(${-cam.rot})`} className="atlas-route-cut">
                      <circle r={20} />
                      <path d="M-8 -8L8 8M8 -8L-8 8" />
                    </g>
                  );
                })}
              </g>
            ))}
            {tiles.filter(t => t.treasure).map(t => {
              const pos = toXY(t.q, t.r);
              return <g key={'chest-' + t.key} transform={`translate(${pos.x} ${pos.y}) rotate(${-cam.rot})`} pointerEvents="none"><TreasureMark /></g>;
            })}
            {pings.map((pg) => {
              const t = pg.kind && tiles.find((x) => x.key === pg.tileKey);
              if (!t) return null;
              const pos = toXY(t.q, t.r);
              return <g key={`${pg.kind}-${pg.tileKey}`} transform={`translate(${pos.x} ${pos.y}) rotate(${-cam.rot})`} pointerEvents="none" aria-hidden><MeteorMark kind={pg.kind!} delay={pg.delay} /></g>;
            })}
            {ink.map(effect => {
              const tile = tiles.find(t => t.key === effect.key);
              if (!tile) return null;
              const pos = toXY(tile.q, tile.r);
              return <svg key={effect.key} x={pos.x - 60} y={pos.y - 60} width={120} height={120} pointerEvents="none"><PaintBurst ink={effect} /></svg>;
            })}
            {/* 고른 칸: 이웃 칸보다 위에 육각형 테두리를 한 번 더 그려 칸 모양 그대로 또렷하게 보이게 한다 */}
            {selectedTile && (() => {
              const { x, y } = toXY(selectedTile.q, selectedTile.r);
              const ring = selectColor ?? '#1E293B';
              return (
                <g key={`sel-${selectedTile.key}`} transform={`translate(${x} ${y})`} className="atlas-sel-overlay" aria-hidden style={{ pointerEvents: 'none' }}>
                  <polygon points={hexPoints(SIZE + 1)} fill="none" stroke="#fff" strokeWidth="12" strokeLinejoin="round" filter="url(#atlas-sel-glow)" />
                  <polygon points={hexPoints(SIZE + 1)} fill="none" stroke={ring} strokeWidth="6" strokeLinejoin="round" className="atlas-selected-ring" />
                  <polygon points={hexPoints(SIZE + 1)} fill="none" stroke={ring} strokeWidth="4" strokeLinejoin="round" className="atlas-sel-ripple" />
                  {hexCorners(SIZE + 1).map(([cx, cy], i) => (
                    <circle key={i} cx={cx} cy={cy} r={5} fill="#fff" stroke={ring} strokeWidth={3} />
                  ))}
                </g>
              );
            })()}
          </g>
        </svg>
      </div>

      <BoardToolDrawer compact={compact} label="보드 보기 도구">
      <div className="atlas-cam" role="toolbar" aria-label="보드 보기 조절">
        <button type="button" onClick={() => zoomBy(1.2)} aria-label="확대">＋</button>
        <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="축소">－</button>
        <span className="atlas-cam-sep" />
        <button type="button" onClick={() => rotateBy(-30)} aria-label="왼쪽으로 30도 회전">⟲</button>
        <button type="button" onClick={() => rotateBy(30)} aria-label="오른쪽으로 30도 회전">⟳</button>
        <button type="button" onClick={reset} aria-label="처음 보기로 맞춤">
          맞춤
        </button>
        {onToggleLabels && (
          <button type="button" className={`atlas-cam-coord ${showLabels ? 'is-on' : ''}`} onClick={onToggleLabels} aria-pressed={showLabels} aria-label={`좌표 ${showLabels ? '끄기' : '켜기'}`}>
            좌표 {showLabels ? 'ON' : 'OFF'}
          </button>
        )}
        {onSwitchTo3D && (
          <>
            <span className="atlas-cam-sep" />
            <button type="button" onClick={onSwitchTo3D} aria-label="떠 있는 섬 3D로 보기">3D</button>
          </>
        )}
        {!compact && <span className="atlas-cam-zoom">{Math.round(cam.zoom * 100)}% · {((Math.round(cam.rot) % 360) + 360) % 360}°</span>}
      </div>
      </BoardToolDrawer>
    </div>
  );
};
