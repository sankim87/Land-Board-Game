// ============================================================================
// 컬러 아틀라스 육각 보드 (SVG). 확대·축소·이동·회전·기울이기를 지원한다.
// - 마우스: 끌어서 이동, 휠 확대/축소, Shift+휠 회전
// - 터치: 한 손가락 이동, 두 손가락 확대/축소·회전
// - 키보드: + / - 확대, ← → 회전, 0 맞춤
// 3D 보기는 AtlasIsland3D(떠 있는 섬)가 맡는다. 예전 CSS 기울이기는 없앴다.
// 지형 모형·좌표 라벨은 보드를 돌려도 항상 똑바로 선다.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicTile } from '../../../games/color-atlas/engine/atlasGame.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset, svgFallback } from './atlasAssets.js';
import { computeBiomes, HEX_DIRS, type Biome, type BiomeInfo } from './atlasBiomes.js';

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
  selectedKey?: string | null;
  highlightKeys?: string[];
  trapKeys?: string[];
  markers?: BoardMarker[];
  capturedKeys?: string[];
  flippedKeys?: string[];
  anchorKeys?: string[];
  onTileClick?: (key: string) => void;
  compact?: boolean;
  showLabels?: boolean;
  initialRotation?: number;
  className?: string;
  /** 3D(떠 있는 섬) 보기로 바꾸는 버튼 동작. 없으면 버튼을 숨긴다. */
  onSwitchTo3D?: () => void;
  /** 좌표 라벨(D3, D4…) 켜기/끄기 버튼. 없으면 버튼을 숨긴다. */
  onToggleLabels?: () => void;
  /** 공개 외교 표적 핀 (전광판·학생 공통) */
  pings?: BoardPing[];
  /** 호수 칸 좌표 (공개 상태 pub.lakes). 없으면 타일 반경 안의 빈 칸으로 계산한다. */
  lakeKeys?: string[];
}

export interface BoardPing {
  tileKey: string;
  color: string;
  text: string;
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
const TreasureMark: React.FC = () => (
  <g className="atlas-treasure" transform={`translate(${SIZE * 0.4} ${SIZE * 0.12})`} style={{ pointerEvents: 'none' }} aria-label="보물 상자">
    <ellipse cx={0} cy={8} rx={17} ry={4.5} fill="#0F172A" opacity=".22" />
    <g className="atlas-treasure-bob">
      <image onError={svgFallback} href={atlasAsset('item-treasure')} x={-30} y={-41} width={60} height={60} />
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

/** 칸 안의 강 물길. 드나드는 변의 가운데를 부드러운 곡선으로 잇는다. */
function riverPath(info: BiomeInfo): string {
  const mid = (d: number, f = 0.5) => {
    const [dq, dr] = HEX_DIRS[d];
    return { x: SIZE * SQ3 * (dq + dr / 2) * f, y: SIZE * 1.5 * dr * f };
  };
  // 물로 빠지는 변은 해안선 밖까지 조금 더 그린다
  const end = (d: number) => mid(d, d === info.mouth ? 0.64 : 0.5);
  const sway = (info.jitter - 0.5) * SIZE * 0.3;
  if (info.river.length === 1) {
    const a = end(info.river[0]);
    return `M${(sway * 0.4).toFixed(1)} ${(-sway * 0.3).toFixed(1)} Q${(a.x * 0.4 + sway).toFixed(1)} ${(a.y * 0.4).toFixed(1)} ${a.x.toFixed(1)} ${a.y.toFixed(1)}`;
  }
  const [d0, d1] = info.river;
  const a = end(d0);
  const b = end(d1);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${sway.toFixed(1)} ${(-sway * 0.5).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** 풍경 소품 그림. 평지는 비워 두어 보드가 숨 쉴 공간을 남긴다 (풀결 무늬만). */
function biomeStamp(info: BiomeInfo): { href: string; w: number; dx: number; dy: number } | null {
  const side = info.jitter < 0.5 ? -1 : 1;
  if (info.biome === 'FOREST') return { href: atlasAsset('biome-forest'), w: SIZE * 1.36, dx: side * SIZE * 0.1, dy: -SIZE * 0.92 };
  if (info.biome === 'HIGHLAND') return { href: atlasAsset('biome-hills'), w: SIZE * 1.4, dx: side * SIZE * 0.08, dy: -SIZE * 0.86 };
  return null;
}

const clampZoom = (z: number) => Math.min(4, Math.max(0.5, z));

export const AtlasBoard: React.FC<AtlasBoardProps> = ({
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
  onSwitchTo3D,
  onToggleLabels,
  pings = [],
  lakeKeys,
}) => {
  const baseZoom = compact ? 1.08 : 1;
  const [cam, setCam] = useState<Camera>({ zoom: baseZoom, panX: 0, panY: 0, rot: initialRotation });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; startDist?: number; startAngle?: number; startCam?: Camera; tileKey?: string | null; captured?: boolean } | null>(null);

  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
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
            <filter id="atlas-soft" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#0f172a" floodOpacity=".25" />
            </filter>
          </defs>

          <rect x={bounds.minX * 3} y={bounds.minY * 3} width={bounds.w * 3} height={bounds.h * 3} fill="url(#atlas-ocean)" />

          <g transform={`translate(${cam.panX} ${cam.panY}) rotate(${cam.rot}) scale(${cam.zoom})`}>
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
              const anim = captured.has(t.key) ? 'is-captured' : flipped.has(t.key) ? 'is-flipped' : '';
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
                  aria-label={`${t.label} ${owner ? owner.name : '중립'}`}
                >
                  <g className="atlas-tile-body">
                    <polygon points={hex} transform={`translate(${sideDx} ${sideDy})`} fill={side} />
                    <polygon points={hex} fill={base} stroke={owner ? owner.border : bio ? BIOME_STROKE[bio.biome] : '#C9D6B8'} strokeWidth={owner ? 3 : 1.5} />
                    {!owner && bio?.biome === 'HIGHLAND' && <polygon points={hexInner} fill="url(#pt-contour)" />}
                    {!owner && bio?.biome === 'FOREST' && <polygon points={hexInner} fill="url(#pt-moss)" />}
                    {!owner && bio?.biome === 'PLAINS' && <polygon points={hexInner} fill="url(#pt-grass)" />}
                    {pattern && <polygon points={hexInner} fill={`url(#pt-${pattern})`} />}
                    {bio && bio.river.length > 0 && (
                      <g className="atlas-river" aria-hidden>
                        <path d={riverPath(bio)} fill="none" stroke="#3E95C4" strokeWidth={15} strokeLinecap="round" opacity={owner ? 0.55 : 0.9} />
                        <path d={riverPath(bio)} fill="none" stroke="#8FD3F2" strokeWidth={10} strokeLinecap="round" />
                        <path d={riverPath(bio)} fill="none" stroke="#FFFFFF" strokeOpacity=".7" strokeWidth={2} strokeDasharray="5 11" strokeLinecap="round" />
                        {bio.spring && <circle r={8} fill="#8FD3F2" stroke="#3E95C4" strokeWidth={2.5} />}
                      </g>
                    )}
                    {t.terrain === 'CAPITAL' && <polygon points={hexPoints(SIZE - 12)} fill="#1E293B" opacity={owner ? 0.85 : 0.12} />}
                    {isHi && (
                      <>
                        <polygon points={hexPoints(SIZE - 5)} fill="#fff" opacity=".35" />
                        <polygon points={hexPoints(SIZE - 5)} fill="none" stroke="#1E293B" strokeWidth="4" strokeDasharray="9 7" className="atlas-legal-ring" />
                      </>
                    )}
                    {anchors.has(t.key) && <polygon points={hexPoints(SIZE - 2)} fill="none" stroke="#1E293B" strokeWidth="7" />}
                    {isSel && (
                      <>
                        <polygon points={hexPoints(SIZE - 3)} fill="none" stroke="#fff" strokeWidth="11" />
                        <polygon points={hexPoints(SIZE - 3)} fill="none" stroke="#1E293B" strokeWidth="6" className="atlas-selected-ring" />
                      </>
                    )}
                  </g>
                  {/* 항상 똑바로 서는 레이어 */}
                  <g transform={`rotate(${-cam.rot}) scale(${cam.zoom < 0.8 ? 1 : 1})`}>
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
                    {t.treasure && <TreasureMark />}
                    {traps.has(t.key) && (
                      <image onError={svgFallback} href={atlasAsset('action-ink-trap')} x={-SIZE * 0.82} y={-SIZE * 0.82} width={30} height={30} />
                    )}
                    {tileMarkers.slice(0, 4).map((mk, i) => (
                      <g key={i} transform={`translate(${-24 + i * 16} ${SIZE * 0.1})`}>
                        <image onError={svgFallback} href={mk.kind === 'CAPTURE' ? emblemAsset(mk.teamId) : atlasAsset(mk.kind === 'SHIELD' ? 'action-shield' : 'action-ink-trap')} x={-13} y={-13} width={26} height={26} filter="url(#atlas-soft)" />
                      </g>
                    ))}
                    {(pingByTile.get(t.key) ?? []).slice(0, 2).map((pg, i) => (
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
                    {showLabels && (
                      <g transform={`translate(0 ${SIZE * 0.6})`} style={{ pointerEvents: 'none' }}>
                        <rect x={-19} y={-11} width={38} height={21} rx={10} fill="#fff" opacity=".92" />
                        <text textAnchor="middle" y={5} className="atlas-tile-label">
                          {t.label}
                        </text>
                      </g>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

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
    </div>
  );
};
