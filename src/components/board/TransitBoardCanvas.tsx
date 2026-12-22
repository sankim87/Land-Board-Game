import { TurnMarkers } from '../relay/TurnMarkers.js';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PublicBoardView, RailEdge } from '../../../games/junction/shared/types.js';

interface TransitBoardCanvasProps {
  board: PublicBoardView;
  highlightTrainId?: string | null;
  relayRoute?: import('@junction/shared/relay').RelayPrivate;
  selectedEdgeId?: string | null;
  onEdgeClick?: (edge: RailEdge) => void;
  /** 지도가 부모 높이를 꽉 채운다(viewBox 비율을 화면 비율에 맞춘다). */
  fill?: boolean;
  /** 자동 카메라: 이 역들이 모두 보이게 확대·이동한다. 손으로 옮기면 멈춘다. */
  fitStationIds?: string[];
  /** 값이 바뀌면 자동 카메라를 다시 켠다(단계가 바뀔 때 등). */
  cameraKey?: string;
  /** 정찰한 상대가 지난 턴에 지나간 길(노란 점선) */
  ghostPathEdgeIds?: string[];
  /** 역 직접 탭 선택 콜백 (들를 역 고르기) */
  onStationClick?: (stationId: string) => void;
  /** 직접 탭해 고를 수 있는 역 집합 */
  pickableStationIds?: Set<string>;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.2;
/** 평면(2.5D) 지도: 도시 블록·강·다리 위에 선로와 열차를 그리고, 규칙 표시는 TurnMarkers가 얹는다. */
export const TransitBoardCanvas: React.FC<TransitBoardCanvasProps> = ({
  board,
  highlightTrainId,
  relayRoute,
  selectedEdgeId,
  onEdgeClick,
  fill = false,
  fitStationIds,
  cameraKey,
  ghostPathEdgeIds,
  onStationClick,
  pickableStationIds,
}) => {
  const uid = useId().replace(/:/g, '');
  const { map, trains, phase } = board;

  const cell = 98;
  const padX = 74;
  const padY = 74;
  const width = padX * 2 + (map.cols - 1) * cell;
  const height = padY * 2 + (map.rows - 1) * cell;

  const posOf = (stationId: string) => {
    const s = map.stations[stationId];
    return {
      x: padX + (s?.col ?? 0) * cell,
      y: padY + (s?.row ?? 0) * cell,
    };
  };

  // ---------- 확대·이동 (viewBox) ----------
  // zoom 1 = 지도 전체. 확대하면 viewBox 가 작아지고, center 가 보이는 영역의 가운데다.
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<{ x: number; y: number } | null>(null);
  /** 자동 카메라가 켜져 있는지(손으로 지도를 옮기면 꺼진다) */
  const [following, setFollowing] = useState(false);
  /** fill 모드: 지도 칸의 세로/가로 비율(화면에 맞춰 viewBox 를 늘린다) */
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    if (!fill) return undefined;
    const el = surfaceRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setAspect(h / w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill]);
  /** fill 모드에서 지도 전체(두 축 모두)가 들어가는 배율. 가로 화면·큰 시트에서는 1보다 작다. */
  const minZoom = fill && aspect ? Math.min(MIN_ZOOM, (width * aspect) / height) : MIN_ZOOM;
  const vbWOf = (z: number) => width / z;
  const vbHOf = (z: number) => (fill && aspect ? (width / z) * aspect : height / z);
  const vbW = vbWOf(zoom);
  const vbH = vbHOf(zoom);
  const clampCenter = (c: { x: number; y: number }, z = zoom) => {
    const w = vbWOf(z);
    const h = vbHOf(z);
    return {
      x: w >= width ? width / 2 : Math.min(width - w / 2, Math.max(w / 2, c.x)),
      y: h >= height ? height / 2 : Math.min(height - h / 2, Math.max(h / 2, c.y)),
    };
  };
  const c0 = clampCenter(center ?? { x: width / 2, y: height / 2 });
  const vb = { x: c0.x - vbW / 2, y: c0.y - vbH / 2, w: vbW, h: vbH };
  const fitSig = (fitStationIds ?? []).filter((id) => map.stations[id]).join(',');
  const [refit, setRefit] = useState(0);
  // 단계가 바뀌면(cameraKey) 자동 카메라를 다시 켠다.
  useEffect(() => {
    if (!fitSig) return;
    setFollowing(true);
    setRefit((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraKey]);
  useEffect(() => {
    if (!fitSig || !following) return;
    const pts = fitSig.split(',').map((id) => posOf(id));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const margin = cell * 0.85;
    const bw = Math.max(...xs) - Math.min(...xs) + margin * 2;
    const bh = Math.max(...ys) - Math.min(...ys) + margin * 2;
    const ar = fill && aspect ? aspect : height / width;
    const z = Math.min(MAX_ZOOM, Math.max(minZoom, width / Math.max(bw, bh / ar, cell * 2.6)));
    const c = { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
    setZoom(z);
    setCenter(clampCenter(c, z));
    // posOf·clampCenter 는 지도 크기와 비율이 바뀔 때만 달라진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSig, following, aspect, refit, cell, padX, padY]);
  const zoomBy = (factor: number) => {
    setZoom((z) => {
      const nz = Math.min(MAX_ZOOM, Math.max(minZoom, z * factor));
      setCenter((c) => clampCenter(c ?? { x: width / 2, y: height / 2 }, nz));
      return nz;
    });
  };
  const showAll = () => {
    setZoom(minZoom);
    setCenter(null);
    setFollowing(false);
  };
  // 끌어서 옮기기 + 두 손가락 확대. 조금만 움직였으면 탭(선로 고르기)으로 본다.
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{ startX: number; startY: number; cx: number; cy: number; moved: boolean; pinch0?: number; zoom0?: number } | null>(null);
  const suppressClickRef = useRef(false);
  const unitsPerPx = () => {
    const el = svgRef.current;
    const w = el?.clientWidth || 1;
    const h = el?.clientHeight || 1;
    // preserveAspectRatio meet: 더 많이 줄어든 쪽 기준
    return Math.max(vb.w / w, vb.h / h);
  };
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    suppressClickRef.current = false;
    if (pointersRef.current.size === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      dragRef.current = { startX: 0, startY: 0, cx: c0.x, cy: c0.y, moved: true, pinch0: Math.hypot(a.x - b.x, a.y - b.y), zoom0: zoom };
      return;
    }
    dragRef.current = { startX: e.clientX, startY: e.clientY, cx: c0.x, cy: c0.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = dragRef.current;
    if (!d) return;
    if (d.pinch0 && pointersRef.current.size >= 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const nz = Math.min(MAX_ZOOM, Math.max(minZoom, (d.zoom0 ?? 1) * (dist / Math.max(1, d.pinch0))));
      setZoom(nz);
      setCenter((c) => clampCenter(c ?? { x: d.cx, y: d.cy }, nz));
      setFollowing(false);
      suppressClickRef.current = true;
      return;
    }
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 8) return;
    if (vb.w >= width - 0.5 && vb.h >= height - 0.5) return;
    if (!d.moved) {
      d.moved = true;
      suppressClickRef.current = true;
      setFollowing(false);
      try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      } catch {
        /* 일부 브라우저는 캡처를 막는다 */
      }
    }
    const k = unitsPerPx();
    setCenter(clampCenter({ x: d.cx - dx * k, y: d.cy - dy * k }));
  };
  const onPointerEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) dragRef.current = null;
  };

  // 마우스 휠로 확대·축소
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      zoomBy(ev.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  const trainsByStation = useMemo(() => {
    const m = new Map<string, typeof trains>();
    for (const t of trains) {
      const list = m.get(t.stationId) ?? [];
      list.push(t);
      m.set(t.stationId, list);
    }
    return m;
  }, [trains]);

  // River geometry between riverAfterCol and riverAfterCol + 1
  const riverCenterX = padX + (map.riverAfterCol + 0.5) * cell;
  const riverHalfW = cell * 0.35;

  const riverLeftPath = `
    M ${riverCenterX - riverHalfW + 8} -4
    C ${riverCenterX - riverHalfW - 14} ${height * 0.28},
      ${riverCenterX - riverHalfW + 18} ${height * 0.65},
      ${riverCenterX - riverHalfW - 10} ${height + 4}
  `;

  const riverPath = `
    ${riverLeftPath}
    L ${riverCenterX + riverHalfW + 16} ${height + 4}
    C ${riverCenterX + riverHalfW + 26} ${height * 0.65},
      ${riverCenterX + riverHalfW - 8} ${height * 0.28},
      ${riverCenterX + riverHalfW + 18} -4
    Z
  `;

  // Shaded west embankment wall giving recessed 2.5D depth drop from city deck into water
  const riverBankWallPath = `
    M ${riverCenterX - riverHalfW + 8} -4
    C ${riverCenterX - riverHalfW - 14} ${height * 0.28},
      ${riverCenterX - riverHalfW + 18} ${height * 0.65},
      ${riverCenterX - riverHalfW - 10} ${height + 4}
    L ${riverCenterX - riverHalfW - 1} ${height + 4}
    C ${riverCenterX - riverHalfW + 27} ${height * 0.65},
      ${riverCenterX - riverHalfW - 5} ${height * 0.28},
      ${riverCenterX - riverHalfW + 17} -4
    Z
  `;

  const idBoardGrad = `${uid}_boardGrad`;
  const idPaperGrain = `${uid}_grain`;
  const idRiverGrad = `${uid}_riverGrad`;
  const idStoneGrad = `${uid}_stoneGrad`;
  const idTokenShadow = `${uid}_tokenShadow`;

  const harborX = riverCenterX + riverHalfW * 0.12;
  const harborY = height - padY * 0.85;

  const roster = useRef<HTMLDialogElement>(null);
  const rosterTrigger = useRef<Element | null>(null);
  const [groupAt, setGroupAt] = useState('');
  const groupTrains = board.trains.filter((t) => t.stationId === groupAt);
  return (
    <div
      className={`board-25d-wrapper is-phone ${fill ? 'is-fill' : ''}`}
      data-phase={phase}
    >
      <dialog
        ref={roster}
        className="rl-roster"
        aria-label="함께 있는 열차"
        onClick={(e) => {
          if (e.target === e.currentTarget) roster.current?.close();
        }}
        onClose={() => {
          const t = rosterTrigger.current;
          if (t && t.isConnected && 'focus' in t) (t as HTMLElement).focus();
        }}
      >
        <strong>{map.stations[groupAt]?.code}역 · 현재 열차</strong>
        {groupTrains.length > 0 ? (
          groupTrains.map((t) => (
            <div key={t.id}>
              <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>{' '}
              {t.memberNames.join(' · ')}
            </div>
          ))
        ) : (
          <p className="rl-roster-empty">현재 머문 열차가 없어요.</p>
        )}
        <button type="button" onClick={() => roster.current?.close()}>닫기</button>
      </dialog>
      <div className="jx-zoom-cluster is-phone" role="group" aria-label="지도 확대·축소">
        <button type="button" onClick={() => zoomBy(1.3)} disabled={zoom >= MAX_ZOOM - 0.01} aria-label="확대">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.3)} disabled={zoom <= minZoom + 0.01} aria-label="축소">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
        <button type="button" className={zoom <= minZoom + 0.01 ? 'is-on' : ''} onClick={showAll} aria-label="지도 전체 보기">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="4 9 4 4 9 4" /><polyline points="15 4 20 4 20 9" /><polyline points="20 15 20 20 15 20" /><polyline points="9 20 4 20 4 15" /></svg>
        </button>
      </div>

      <div className="board-25d-slab">
        <div className="board-25d-surface" ref={surfaceRef}>
          <svg
            ref={svgRef}
            viewBox={`${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`}
            style={{
              width: '100%',
              height: '100%',
              maxHeight: fill ? 'none' : 'calc(100vh - 46px)',
              display: 'block',
              userSelect: 'none',
              // 확대했을 때는 손가락으로 지도를 옮긴다(페이지 스크롤 대신)
              touchAction: fill || zoom > 1.01 ? 'none' : 'pan-y',
              cursor: zoom > 1.01 ? 'grab' : undefined,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onClickCapture={(e) => {
              if (suppressClickRef.current) {
                e.stopPropagation();
                e.preventDefault();
                suppressClickRef.current = false;
              }
            }}
            role={onStationClick || onEdgeClick ? 'group' : 'img'}
            aria-label="분기점 2.5D 도시 철도 지도"
          >
            <defs>
              {/* Warm sunlit archival board stock (4-stop linearRGB) */}
              <linearGradient id={idBoardGrad} x1="0%" y1="0%" x2="100%" y2="100%" colorInterpolation="linearRGB">
                <stop offset="0%" stopColor="#FBF8F0" />
                <stop offset="38%" stopColor="#F5F0E4" />
                <stop offset="76%" stopColor="#EFE8D9" />
                <stop offset="100%" stopColor="#E9E0CE" />
              </linearGradient>

              {/* Subtle tactile paper grain (breaks synthetic vector flatness) */}
              <filter id={idPaperGrain} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="linearRGB">
                <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" stitchTiles="stitch" result="noise" />
                <feColorMatrix type="saturate" values="0" in="noise" result="gray" />
                <feComponentTransfer in="gray" result="soft">
                  <feFuncA type="linear" slope="0.042" />
                </feComponentTransfer>
                <feMerge>
                  <feMergeNode in="SourceGraphic" />
                  <feMergeNode in="soft" />
                </feMerge>
              </filter>

              {/* Cerulean river 5-stop depth gradient */}
              <linearGradient id={idRiverGrad} x1="0%" y1="0%" x2="100%" y2="12%" colorInterpolation="linearRGB">
                <stop offset="0%" stopColor="#65A1CB" />
                <stop offset="22%" stopColor="#86BFE2" />
                <stop offset="52%" stopColor="#A6D4EE" />
                <stop offset="82%" stopColor="#7EB7DC" />
                <stop offset="100%" stopColor="#5F9AC5" />
              </linearGradient>

              {/* Carved sandstone bridge gradient */}
              <linearGradient id={idStoneGrad} x1="0%" y1="0%" x2="0%" y2="100%" colorInterpolation="linearRGB">
                <stop offset="0%" stopColor="#FAF6EC" />
                <stop offset="35%" stopColor="#ECE3D0" />
                <stop offset="78%" stopColor="#D7CAB3" />
                <stop offset="100%" stopColor="#BFB097" />
              </linearGradient>

              {/* Colored slate-navy lifted token shadow (NEVER pure black!) */}
              <filter id={idTokenShadow} x="-35%" y="-35%" width="170%" height="185%" colorInterpolationFilters="linearRGB">
                <feGaussianBlur in="SourceAlpha" stdDeviation="3" result="blur" />
                <feOffset in="blur" dx="2.5" dy="5" result="offset" />
                <feFlood floodColor="#182B44" floodOpacity="0.28" result="color" />
                <feComposite in="color" in2="offset" operator="in" result="shadow" />
                <feMerge>
                  <feMergeNode in="shadow" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

            </defs>

            {/* 1. ARCHITECTURAL TABLETOP BOARD GROUND WITH SUBTLE PAPER GRAIN */}
            <rect x="0" y="0" width={width} height={height} fill={`url(#${idBoardGrad})`} filter={`url(#${idPaperGrain})`} />

            {/* Subtle inset architectural hairline mat frame */}
            <rect
              x="12"
              y="12"
              width={width - 24}
              height={height - 24}
              rx={14}
              fill="none"
              stroke="#D8CEBC"
              strokeWidth={1.2}
              opacity={0.75}
            />

            {/* 2. LAYERED 2.5D BOTANICAL PARKS & MINIATURE TREES */}
            <g opacity={0.92}>
              {/* Southwest Botanical Park */}
              <rect
                x={padX - 28}
                y={padY + (map.rows - 2.35) * cell}
                width={cell * 2.15}
                height={cell * 2.05}
                rx={22}
                fill="#C4D8B9"
                transform="translate(0, 3.5)"
              />
              <rect
                x={padX - 28}
                y={padY + (map.rows - 2.35) * cell}
                width={cell * 2.15}
                height={cell * 2.05}
                rx={22}
                fill="#D8E8CE"
                stroke="#BDD2B1"
                strokeWidth={1.2}
              />
              {/* Miniature 2.5D trees in SW Park */}
              {[
                { x: padX - 10, y: padY + (map.rows - 2.05) * cell, r: 9 },
                { x: padX + 12, y: padY + (map.rows - 1.92) * cell, r: 7.5 },
                { x: padX + 0.35 * cell, y: padY + (map.rows - 0.85) * cell, r: 8.5 },
              ].map((tree, idx) => (
                <g key={`sw_tree_${idx}`}>
                  <ellipse cx={tree.x + 3.5} cy={tree.y + 4.5} rx={tree.r} ry={tree.r * 0.72} fill="#8CA884" opacity={0.42} />
                  <circle cx={tree.x} cy={tree.y} r={tree.r} fill="#7AA672" />
                  <circle cx={tree.x - 1.8} cy={tree.y - 2} r={tree.r * 0.68} fill="#9BC291" />
                  <circle cx={tree.x - 3} cy={tree.y - 3.2} r={tree.r * 0.28} fill="#CBE2C3" />
                </g>
              ))}

              {/* Northwest Courtyard Park */}
              <rect
                x={padX + 0.22 * cell}
                y={padY - 26}
                width={cell * 2.25}
                height={cell * 1.45}
                rx={20}
                fill="#CADBC0"
                transform="translate(0, 3)"
              />
              <rect
                x={padX + 0.22 * cell}
                y={padY - 26}
                width={cell * 2.25}
                height={cell * 1.45}
                rx={20}
                fill="#DFECDA"
                stroke="#C5D7BC"
                strokeWidth={1.2}
              />
              {[
                { x: padX + 0.52 * cell, y: padY - 10, r: 7.5 },
                { x: padX + 1.92 * cell, y: padY - 8, r: 8.5 },
                { x: padX + 2.15 * cell, y: padY + 4, r: 6.5 },
              ].map((tree, idx) => (
                <g key={`nw_tree_${idx}`}>
                  <ellipse cx={tree.x + 3} cy={tree.y + 4} rx={tree.r} ry={tree.r * 0.7} fill="#8CA884" opacity={0.38} />
                  <circle cx={tree.x} cy={tree.y} r={tree.r} fill="#7CA874" />
                  <circle cx={tree.x - 1.5} cy={tree.y - 1.8} r={tree.r * 0.65} fill="#A1C798" />
                </g>
              ))}
            </g>

            {/* 3. 2.5D EXTRUDED ARCHITECTURAL CITY BLOCKS (With cast shadow, side walls & sunlit roof!) */}
            {Array.from({ length: map.rows - 1 }).map((_, r) =>
              Array.from({ length: map.cols - 1 }).map((__, c) => {
                if (c === map.riverAfterCol) return null;
                if ((r * 2 + c) % 3 !== 0) return null;

                const bx = padX + c * cell + cell * 0.19;
                const by = padY + r * cell + cell * 0.20;
                const w1 = cell * 0.30;
                const h1 = cell * 0.24;
                const ext1 = 7;

                const bx2 = bx + cell * 0.35;
                const by2 = by + cell * 0.13;
                const w2 = cell * 0.24;
                const h2 = cell * 0.33;
                const ext2 = 9;

                return (
                  <g key={`blk_${r}_${c}`} opacity={0.86}>
                    {/* Building 1: Ground shadow + 2.5D front/side extrusion + sunlit roof */}
                    <rect x={bx + 5} y={by + 7} width={w1} height={h1} rx={3} fill="#C7BDA9" opacity={0.55} />
                    <rect x={bx} y={by} width={w1} height={h1 + ext1} rx={3.5} fill="#D5CBB7" stroke="#BFB39C" strokeWidth={0.9} />
                    <rect x={bx} y={by} width={w1} height={h1} rx={3.5} fill="#F4EFE3" stroke="#CFC4AE" strokeWidth={1} />
                    <rect x={bx + 4} y={by + 4} width={w1 - 8} height={h1 - 8} rx={2} fill="#EAE3D3" opacity={0.8} />

                    {/* Building 2: Taller 2.5D tower block */}
                    <rect x={bx2 + 6} y={by2 + 8} width={w2} height={h2} rx={3} fill="#C4B9A4" opacity={0.55} />
                    <rect x={bx2} y={by2 - 2} width={w2} height={h2 + ext2} rx={3.5} fill="#CEC3AE" stroke="#B6A891" strokeWidth={0.9} />
                    <rect x={bx2} y={by2 - 2} width={w2} height={h2} rx={3.5} fill="#F7F3E9" stroke="#CFC4AE" strokeWidth={1} />
                    <rect x={bx2 + 3.5} y={by2 + 2} width={w2 - 7} height={h2 - 8} rx={1.5} fill="#E6DFCE" />
                  </g>
                );
              }),
            )}

            {/* 4. RECESSED 2.5D CERULEAN RIVER, SHADED EMBANKMENT & HARBOR PIER */}
            <g>
              {/* Soft outer embankment lip */}
              <path d={riverPath} fill="#7CAFD4" stroke="#C5B9A3" strokeWidth={6} strokeLinejoin="round" />
              {/* Main luminous water fill */}
              <path d={riverPath} fill={`url(#${idRiverGrad})`} />
              {/* Recessed vertical embankment shadow wall along west shore (gives 2.5D height drop!) */}
              <path d={riverBankWallPath} fill="#4D7FA3" opacity={0.42} />
              {/* Animated flowing river currents */}
              <path
                d={`M ${riverCenterX - 6} 18 Q ${riverCenterX + 8} ${height * 0.34}, ${riverCenterX - 7} ${height * 0.68} T ${riverCenterX + 5} ${height - 14}`}
                fill="none"
                stroke="#D8F0FF"
                strokeWidth={2.4}
                strokeDasharray="12 14"
                strokeLinecap="round"
                opacity={0.78}
                className="fx-river-drift"
              />
              <path
                d={`M ${riverCenterX + 12} 44 Q ${riverCenterX + 2} ${height * 0.45}, ${riverCenterX + 14} ${height * 0.78}`}
                fill="none"
                stroke="#E8F7FF"
                strokeWidth={1.6}
                strokeDasharray="7 17"
                strokeLinecap="round"
                opacity={0.62}
                className="fx-river-drift"
              />

              {/* 2.5D Waterfront Wooden Harbor Pier & Miniature Sailboat (matching B2 diorama!) */}
              <g transform={`translate(${harborX}, ${harborY})`} opacity={0.94}>
                {/* Pier water shadow */}
                <rect x={2} y={6} width={28} height={11} rx={2} fill="#3C7196" opacity={0.35} />
                {/* Wooden pier pilings */}
                <rect x={4} y={9} width={3} height={7} fill="#7B5E3F" />
                <rect x={14} y={9} width={3} height={7} fill="#7B5E3F" />
                <rect x={24} y={9} width={3} height={7} fill="#7B5E3F" />
                {/* Wooden pier deck */}
                <rect x={0} y={2} width={30} height={9} rx={2} fill="#C9A678" stroke="#8C6B43" strokeWidth={1.1} />
                <line x1={8} y1={2} x2={8} y2={11} stroke="#9E7B4F" strokeWidth={0.9} />
                <line x1={16} y1={2} x2={16} y2={11} stroke="#9E7B4F" strokeWidth={0.9} />
                <line x1={23} y1={2} x2={23} y2={11} stroke="#9E7B4F" strokeWidth={0.9} />
                {/* Miniature Sailboat moored beside pier */}
                <g transform="translate(-18, -6)">
                  <ellipse cx="7" cy="14" rx="10" ry="3.2" fill="#3D769E" opacity={0.35} />
                  <path d="M 0 11 L 14 11 L 11.5 14.5 L 2.5 14.5 Z" fill="#8C5230" stroke="#5E331A" strokeWidth={0.9} />
                  <line x1="7" y1="11" x2="7" y2="-4" stroke="#5E331A" strokeWidth={1.2} />
                  <polygon points="7,-3 14.5,9 7,9" fill="#FFFDF8" stroke="#CBD5E1" strokeWidth={0.7} />
                  <polygon points="6.5,-1 1.5,9 6.5,9" fill="#F3EFE4" stroke="#CBD5E1" strokeWidth={0.7} />
                </g>
              </g>
            </g>

            {/* 턴제 지도의 호수. 이 자리에는 역과 선로가 없다. */}
            {map.lakes?.map(({ row, col }) => (
              <g key={`lake_${row}_${col}`} transform={`translate(${padX + col * cell} ${padY + row * cell})`}>
                <ellipse rx={cell * 0.56} ry={cell * 0.47} fill="#C5B9A3" />
                <ellipse rx={cell * 0.52} ry={cell * 0.43} fill="#4D7FA3" />
                <ellipse cy={3} rx={cell * 0.5} ry={cell * 0.4} fill="#7CC4E4" />
                <path
                  d={`M ${-cell * 0.26} ${-cell * 0.06} q 9 -7 18 0 t 18 0 M ${-cell * 0.04} ${cell * 0.16} q 8 -6 16 0 t 16 0`}
                  fill="none"
                  stroke="#E8F7FF"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
              </g>
            ))}

            {/* 5. RAIL EDGES + 2.5D STONE BRIDGES */}
            {Object.values(map.edges).map((edge) => {
              const p1 = posOf(edge.from);
              const p2 = posOf(edge.to);
              const mx = (p1.x + p2.x) / 2;
              const my = (p1.y + p2.y) / 2;
              const isSelected = selectedEdgeId === edge.id;

              return (
                <g
                  key={edge.id}
                  className="board-edge-group"
                  data-edge-id={edge.id}
                  onClick={() => onEdgeClick?.(edge)}
                  style={{ cursor: onEdgeClick ? 'pointer' : 'default' }}
                >
                  {/* Generous invisible hit area for effortless desktop & touch tapping */}
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={40} />

                  {/* Hover highlight halo */}
                  {onEdgeClick && (
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#1B2632"
                      strokeWidth={18}
                      strokeLinecap="round"
                      opacity={0}
                      className="edge-hover-halo"
                    />
                  )}

                  {/* 2.5D SCULPTED ARCHED SANDSTONE BRIDGE */}
                  {edge.isBridge && (
                    <g>
                      {/* Bridge shadow cast onto river below */}
                      <rect
                        x={mx - cell * 0.37}
                        y={my - 9}
                        width={cell * 0.74}
                        height={30}
                        rx={8}
                        fill="#2A587B"
                        opacity={0.32}
                      />
                      {/* Lower arched stone piers (2.5D elevation above river!) */}
                      <path
                        d={`
                          M ${mx - cell * 0.36} ${my + 8}
                          L ${mx + cell * 0.36} ${my + 8}
                          L ${mx + cell * 0.36} ${my + 20}
                          L ${mx + cell * 0.24} ${my + 20}
                          A ${cell * 0.11} 10 0 0 0 ${mx + cell * 0.04} ${my + 20}
                          L ${mx - cell * 0.04} ${my + 20}
                          A ${cell * 0.11} 10 0 0 0 ${mx - cell * 0.24} ${my + 20}
                          L ${mx - cell * 0.36} ${my + 20}
                          Z
                        `}
                        fill="#B9AB92"
                        stroke="#7D705B"
                        strokeWidth={1.3}
                      />
                      {/* Bridge main carved sandstone deck */}
                      <rect
                        x={mx - cell * 0.37}
                        y={my - 15}
                        width={cell * 0.74}
                        height={28}
                        rx={7}
                        fill={`url(#${idStoneGrad})`}
                        stroke="#7E725E"
                        strokeWidth={1.8}
                      />
                      {/* Parapet top stone rim highlight */}
                      <line
                        x1={mx - cell * 0.33}
                        y1={my - 12}
                        x2={mx + cell * 0.33}
                        y2={my - 12}
                        stroke="#FFFDF9"
                        strokeWidth={2}
                        strokeLinecap="round"
                        opacity={0.85}
                      />
                      <line
                        x1={mx - cell * 0.33}
                        y1={my + 10}
                        x2={mx + cell * 0.33}
                        y2={my + 10}
                        stroke="#A89B84"
                        strokeWidth={1.6}
                        strokeLinecap="round"
                      />
                    </g>
                  )}

                  {/* DOUBLE RAIL — High-contrast #3B4D61 (>4.4:1 over cerulean river!) */}
                    <g>
                      {/* Subtle rail ground shadow */}
                      <line
                        x1={p1.x}
                        y1={p1.y + 2.5}
                        x2={p2.x}
                        y2={p2.y + 2.5}
                        stroke="#182B44"
                        strokeWidth={10.5}
                        strokeLinecap="round"
                        opacity={0.14}
                      />
                      {/* Dark slate rail bed */}
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#3B4D61"
                        strokeWidth={10}
                        strokeLinecap="round"
                      />
                      {/* Silver-ivory twin track core */}
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#E7EEF5"
                        strokeWidth={4.6}
                        strokeLinecap="round"
                      />
                      {/* Cross-tie sleeper cadence */}
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#3B4D61"
                        strokeWidth={6}
                        strokeDasharray="2.2 7.5"
                      />
                    </g>

                  {/* Selected Edge Active Ring */}
                  {isSelected && (
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#18222D"
                      strokeWidth={15}
                      strokeLinecap="round"
                      opacity={0.22}
                    />
                  )}
                </g>
              );
            })}

            {/* 6. 정찰한 상대가 지난 턴에 지나간 길: 노란 점선 */}
            {ghostPathEdgeIds && ghostPathEdgeIds.length > 0 && (
              <g pointerEvents="none" className="jx-ghost-path">
                {ghostPathEdgeIds.map((eid) => {
                  const e = map.edges[eid];
                  if (!e) return null;
                  const a = posOf(e.from);
                  const b = posOf(e.to);
                  return (
                    <g key={`gh_${eid}`}>
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#FFFDF9" strokeWidth={9} strokeLinecap="round" opacity={0.8} />
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#E0A42E" strokeWidth={5} strokeLinecap="round" strokeDasharray="2 9" className="fx-route-march" />
                    </g>
                  );
                })}
              </g>
            )}

            {/* 7. 2.5D CERAMIC STATION TILES (역 코드는 TurnMarkers가 필요한 역에만 쓴다) */}
            {Object.values(map.stations).map((st) => {
              const { x, y } = posOf(st.id);
              return (
                <g key={st.id}>
                  <rect x={x - 7.5} y={y - 4.3} width={15} height={15} rx={6.5} fill="#2F3E4F" opacity={0.82} />
                  <rect x={x - 7.5} y={y - 7.5} width={15} height={15} rx={6.5} fill="#FFFDF8" stroke="#324254" strokeWidth={1.9} />
                </g>
              );
            })}

            {/* 8. HANDCRAFTED 2.5D MINIATURE LACQUERED LOCOMOTIVE TOKENS */}
            {board.relay && <TurnMarkers under board={board} posOf={posOf} mine={highlightTrainId} me={relayRoute} />}
            {Array.from(trainsByStation.entries()).map(([stId, stationTrains]) => {
              const base = posOf(stId);
              const folded = stationTrains.length > 1;
              const showGroup = (ev?: React.SyntheticEvent) => {
                ev?.stopPropagation();
                rosterTrigger.current = document.activeElement;
                setGroupAt(stId);
                if (roster.current && !roster.current.open) roster.current.showModal();
              };
              // 같은 역에 여러 대가 있으면 한 대만 그리고 +N을 붙인다. 누르면 명단이 열린다.
              const train = stationTrains.find((t) => t.id === highlightTrainId) ?? stationTrains[0];
              const tx = base.x;
              const ty = base.y - (folded ? 2 : 5);
              const isMine = highlightTrainId === train.id;

              return (
                  <g
                    key={train.id}
                    className="train-token-group"
                    {...(folded ? { role: 'button', tabIndex: 0, 'aria-label': map.stations[stId].code + '역 열차 ' + stationTrains.length + '대 보기', style: { cursor: 'pointer', pointerEvents: 'all' as const }, onClick: showGroup, onKeyDown: (ev: React.KeyboardEvent) => { if (['Enter', ' '].includes(ev.key)) { ev.preventDefault(); showGroup(ev); } } } : {})}
                    transform={`translate(${tx}, ${ty}) scale(${isMine ? 1.9 : 1.45})`}
                    filter={`url(#${idTokenShadow})`}
                  >
                    {/* Player Ownership Ground Halo */}
                    {isMine && (
                      <ellipse
                        cx={0}
                        cy={4}
                        rx={23}
                        ry={17}
                        fill="none"
                        stroke={train.color}
                        strokeWidth={2.6}
                        strokeDasharray="4 3"
                        opacity={0.9}
                      />
                    )}

                    {/* Animated Steam Puff from Smokestack */}
                    {isMine && (
                      <g className="fx-steam-puff">
                        <circle cx={11} cy={-18} r={3.6} fill="#FFFFFF" opacity={0.85} />
                        <circle cx={14.5} cy={-22} r={2.4} fill="#F1F5F9" opacity={0.7} />
                      </g>
                    )}

                    {/* 2.5D Dark-Lacquer Chassis Extrusion Base (Gives true physical piece height!) */}
                    <rect
                      x={-18}
                      y={-7.5}
                      width={36}
                      height={23}
                      rx={7.5}
                      fill={train.darkColor}
                      stroke="#FFFDF9"
                      strokeWidth={2}
                    />
                    {/* Miniature Brass Wheels Accent */}
                    <circle cx={-9.5} cy={14.5} r={2.8} fill="#1B2632" stroke="#E0A42E" strokeWidth={1.1} />
                    <circle cx={0} cy={14.5} r={2.8} fill="#1B2632" stroke="#E0A42E" strokeWidth={1.1} />
                    <circle cx={9.5} cy={14.5} r={2.8} fill="#1B2632" stroke="#E0A42E" strokeWidth={1.1} />

                    {/* Sculpted Smokestack with Brass Rim */}
                    <rect
                      x={7.5}
                      y={-17.5}
                      width={7}
                      height={7.5}
                      rx={2}
                      fill={train.darkColor}
                      stroke="#FFFDF9"
                      strokeWidth={1.4}
                    />
                    <rect x={6.8} y={-18.5} width={8.4} height={2.5} rx={1.2} fill="#E0A42E" />

                    {/* Main Glossy Enamel Locomotive Body */}
                    <rect
                      x={-18}
                      y={-12}
                      width={36}
                      height={23}
                      rx={7.5}
                      fill={train.color}
                      stroke="#FFFDF9"
                      strokeWidth={2.1}
                    />
                    {/* Top Specular Lacquer Sheen Strip */}
                    <rect
                      x={-14}
                      y={-9.6}
                      width={28}
                      height={4}
                      rx={2}
                      fill="#FFFFFF"
                      opacity={0.28}
                    />
                    {/* Brass Headlamp Dot */}
                    <circle cx={14.5} cy={-1} r={2.2} fill="#FEF08A" stroke={train.darkColor} strokeWidth={0.8} />

                    {/* Crisp Locomotive Number */}
                    <text
                      x={-1}
                      y={4.2}
                      textAnchor="middle"
                      fontSize={12.5}
                      fontWeight={900}
                      fill={train.textOnColor}
                      fontFamily="var(--font-mono)"
                    >
                      {train.numberLabel}
                    </text>
                    {folded && <g transform="translate(15 -17)"><circle r="10" fill="#14374b" stroke="white" strokeWidth="1.5"/><text textAnchor="middle" y="4" fontSize="10" fontWeight="900" fill="white">+{stationTrains.length-1}</text></g>}
                  </g>
                );
            })}

            {board.relay && <TurnMarkers board={board} posOf={posOf} mine={highlightTrainId} me={relayRoute} />}
            {onStationClick && pickableStationIds && pickableStationIds.size > 0 && (
              <g className="jx-station-picks">
                {Array.from(pickableStationIds).map((sid) => {
                  const st = map.stations[sid];
                  if (!st) return null;
                  const p = posOf(sid);
                  return (
                    <g
                      key={`pick_${sid}`}
                      transform={`translate(${p.x}, ${p.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${st.code}역 선택`}
                      style={{ cursor: 'pointer' }}
                      onClick={(ev) => {
                        if (suppressClickRef.current) return;
                        ev.stopPropagation();
                        onStationClick(sid);
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          onStationClick(sid);
                        }
                      }}
                    >
                      <circle r={42} fill="transparent" />
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};
