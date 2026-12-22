import { RelayMarkers } from '../relay/RelayMarkers.js';
import { TurnMarkers } from '../relay/TurnMarkers.js';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BoardToolDrawer } from '../shell/BoardToolDrawer.js';
import type {
  PublicBoardView,
  PublicPosting,
  RailEdge,
} from '../../../games/junction/shared/types.js';
import { routeOptionTag } from './routeOption.js';
import { Cube25dIcon } from '../icons/GameIcons.js';

interface TransitBoardCanvasProps {
  board: PublicBoardView;
  highlightTrainId?: string | null;
  stopTrace?: { fromStationId: string; toStationId: string };
  relayRoute?: import('@junction/shared/relay').RelayPrivate;
  selectedEdgeId?: string | null;
  draftRouteEdgeIds?: string[];
  buildableEdgeIds?: Set<string>;
  selectedBuildEdgeId?: string | null;
  compact?: boolean;
  defaultTilted?: boolean;
  onEdgeClick?: (edge: RailEdge) => void;
  onPostingClick?: (posting: PublicPosting) => void;
  /** 이 역을 가운데 두고 확대해서 보여 준다(학생 폰: 내 열차 중심). */
  focusStationId?: string | null;
  /** 지금 고른 선로를 "지으면/지나가면 이렇게 된다"로 미리 그린다. */
  preview?: BoardPreview | null;
  /** 경로 단계에서 다음에 고를 수 있는 선로(빛나는 화살표로 보여 준다) */
  routeOptionEdgeIds?: Set<string>;
  /** 경로가 시작되는 역(번호 1·2·3을 붙일 방향을 정한다) */
  routeStartStationId?: string | null;
  /**
   * 학생 폰 전용 가벼운 지도: 좌표 눈금·역 이름·다리 이름·광장 진행 표·공개 요청 말풍선을 숨기고,
   * 역 코드는 labelStationIds 와 목적지에만, 열차 번호는 내 열차에만 쓴다.
   */
  phone?: boolean;
  /** 지도가 부모 높이를 꽉 채운다(viewBox 비율을 화면 비율에 맞춘다). */
  fill?: boolean;
  /** phone 모드에서 역 코드를 써 줄 역 */
  labelStationIds?: Set<string>;
  /** 자동 카메라: 이 역들이 모두 보이게 확대·이동한다. 손으로 옮기면 멈추고 ◎ 로 돌아온다. */
  fitStationIds?: string[];
  /** 값이 바뀌면 자동 카메라를 다시 켠다(단계가 바뀔 때 등). */
  cameraKey?: string;
  /** 목적지까지 가장 짧은 길(노란 점선) */
  ghostPathEdgeIds?: string[];
  /** 경로 고르기: 다음 칸 후보를 누를 수 있는 큰 화살표 단추로 띄운다. */
  routeArrows?: boolean;
  /** 좌표 눈금을 밖에서 켜고 끈다(주면 보기 도구 서랍의 단추보다 우선). */
  rulers?: boolean;
  /** 역 직접 탭 선택 콜백 (역 공사 고르기 등) */
  onStationClick?: (stationId: string) => void;
  /** 직접 탭해 고를 수 있는 역 집합 */
  pickableStationIds?: Set<string>;
  /** 현재 선택 강조할 역 */
  pickedStationId?: string | null;
}

export interface BoardPreview {
  kind: 'build' | 'route';
  edgeId: string;
  /** 미리보기 선 색(내 열차 색) */
  color: string;
  /** 경로 미리보기에서 열차가 출발하는 역 */
  fromStationId?: string | null;
}

/** 좌표 눈금(체스판식 A·B·C / 1·2·3) 켜짐 여부를 이 브라우저에 기억한다. */
const RULER_KEY = 'junction.board.rulers';
function readRulerPref(fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(RULER_KEY);
    return v === 'on' ? true : v === 'off' ? false : fallback;
  } catch {
    return fallback;
  }
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.2;
/** 학생 폰이 처음 보여 주는 확대 배율 — 내 열차 둘레 약 3~4칸이 보인다 */
const FOCUS_ZOOM = 1.65;

/**
 * B2-v1.4 2.5D Architectural Diorama Transit Board
 * - Multi-stop linearRGB gradients, colored slate-navy shadows, tactile paper grain
 * - 2.5D extruded cityscape blocks, botanical parks, recessed cerulean river with animated flow
 * - Sculpted sandstone arch bridges, tiered marble fountain plaza, wooden harbor pier & sailboat
 * - High-contrast #3B4D61 public double rails (>4.4:1 over river) & enamel private rails
 * - Handcrafted 2.5D lacquered locomotive tokens with chassis extrusion, headlight & steam puffs
 * - STRICTLY ZERO private prices or coin amounts rendered anywhere on this board!
 */
export const TransitBoardCanvas: React.FC<TransitBoardCanvasProps> = ({
  board,
  highlightTrainId,
  relayRoute,stopTrace,
  selectedEdgeId,
  draftRouteEdgeIds = [],
  buildableEdgeIds,
  selectedBuildEdgeId,
  compact = false,
  defaultTilted = false,
  onEdgeClick,
  onPostingClick,
  focusStationId = null,
  preview = null,
  routeOptionEdgeIds,
  routeStartStationId = null,
  phone = false,
  fill = false,
  labelStationIds,
  fitStationIds,
  cameraKey,
  ghostPathEdgeIds,
  routeArrows = false,
  rulers,
  onStationClick,
  pickableStationIds,
  pickedStationId = null,
}) => {
  const uid = useId().replace(/:/g, '');
  const [tilted, setTilted] = useState(!compact && defaultTilted);
  const [showOwnerTags, setShowOwnerTags] = useState(false);
  const [rulerPref, setShowRulers] = useState(() => readRulerPref(true));
  const showRulers = rulers ?? rulerPref;
  const toggleRulers = () => {
    setShowRulers((v) => {
      try {
        window.localStorage.setItem(RULER_KEY, v ? 'off' : 'on');
      } catch {
        /* 저장 못 해도 켜고 끄기는 된다 */
      }
      return !v;
    });
  };
  const { map, trains, publicPostings, hotspotActive, hotspotEdgeIds, lastResolution, phase } = board;

  const cell = compact ? 84 : 98;
  const padX = compact ? 58 : 74;
  const padY = compact ? 58 : 74;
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
  const [zoom, setZoom] = useState(() => (focusStationId ? FOCUS_ZOOM : 1));
  const [center, setCenter] = useState<{ x: number; y: number } | null>(() =>
    focusStationId && map.stations[focusStationId] ? posOf(focusStationId) : null,
  );
  /** 내 열차를 따라가는 중인지(손으로 지도를 옮기면 꺼진다) */
  const [following, setFollowing] = useState(Boolean(focusStationId));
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
  /** 화면에서 글자 크기를 일정하게 유지하려고 확대 배율만큼 나눈다 */
  const ui = 1 / zoom;

  const focusKey = focusStationId && map.stations[focusStationId] ? focusStationId : null;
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
  useEffect(() => {
    if (fitSig || !focusKey || !following) return;
    setCenter(posOf(focusKey));
    // posOf 는 map 이 바뀔 때만 달라진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, following, cell, padX, padY]);

  // 미리보기 선로가 화면 밖이면 그쪽으로 지도를 옮긴다.
  const previewEdgeIdForPan = preview?.edgeId ?? null;
  useEffect(() => {
    if (!previewEdgeIdForPan || zoom <= minZoom + 0.01) return;
    const e = map.edges[previewEdgeIdForPan];
    if (!e) return;
    const a = posOf(e.from);
    const b = posOf(e.to);
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const pad = 30 / zoom;
    const inView = m.x > vb.x + pad && m.x < vb.x + vb.w - pad && m.y > vb.y + pad && m.y < vb.y + vb.h - pad;
    if (inView) return;
    setFollowing(false);
    setCenter(clampCenter(m));
    // 미리보기 선로가 바뀔 때만 움직인다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewEdgeIdForPan]);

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
  const focusMine = () => {
    if (fitSig) {
      setFollowing(true);
      setRefit((n) => n + 1);
      return;
    }
    if (!focusKey) return;
    setZoom((z) => (z < FOCUS_ZOOM ? FOCUS_ZOOM : z));
    setFollowing(true);
    setCenter(posOf(focusKey));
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

  // 교사·전광판(넓은 화면)에서는 마우스 휠로 확대·축소
  useEffect(() => {
    const el = svgRef.current;
    if (!el || compact) return undefined;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      zoomBy(ev.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, width, height]);

  const trainById = useMemo(() => new Map(trains.map((t) => [t.id, t])), [trains]);
  const draftRouteSet = useMemo(() => new Set(draftRouteEdgeIds), [draftRouteEdgeIds]);
  const hotspotSet = useMemo(() => new Set(hotspotEdgeIds), [hotspotEdgeIds]);

  const trainsByStation = useMemo(() => {
    const m = new Map<string, typeof trains>();
    for (const t of trains) {
      const list = m.get(t.stationId) ?? [];
      list.push(t);
      m.set(t.stationId, list);
    }
    return m;
  }, [trains]);

  const postingsByEdge = useMemo(() => {
    const m = new Map<string, PublicPosting[]>();
    for (const p of publicPostings) {
      const list = m.get(p.edgeId) ?? [];
      list.push(p);
      m.set(p.edgeId, list);
    }
    return m;
  }, [publicPostings]);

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

  const highlightedTrain = highlightTrainId ? trainById.get(highlightTrainId) : null;
  const destPos = highlightedTrain?.currentDestinationId ? posOf(highlightedTrain.currentDestinationId) : null;

  const idBoardGrad = `${uid}_boardGrad`;
  const idPaperGrain = `${uid}_grain`;
  const idRiverGrad = `${uid}_riverGrad`;
  const idStoneGrad = `${uid}_stoneGrad`;
  const idFountainGrad = `${uid}_fountainGrad`;
  const idPlazaGold = `${uid}_plazaGold`;
  const idSoftGlow = `${uid}_softGlow`;
  const idTokenShadow = `${uid}_tokenShadow`;
  const idPlaqueShadow = `${uid}_plaqueShadow`;

  // 경로 번호와 다음 선택지를 그리려면 경로 끝 역을 알아야 한다.
  const otherEnd = (e: RailEdge, st: string) => (e.from === st ? e.to : e.from);
  const routeSteps: Array<{ edgeId: string; from: string; to: string }> = [];
  let routeTailId: string | null = routeStartStationId && map.stations[routeStartStationId] ? routeStartStationId : null;
  if (routeTailId) {
    for (const eid of draftRouteEdgeIds) {
      const e = map.edges[eid];
      if (!e) break;
      const to = otherEnd(e, routeTailId);
      routeSteps.push({ edgeId: eid, from: routeTailId, to });
      routeTailId = to;
    }
  }

  const previewEdge = preview ? map.edges[preview.edgeId] : null;
  const previewGeom = (() => {
    if (!preview || !previewEdge) return null;
    const fromId = preview.kind === 'route' && preview.fromStationId ? preview.fromStationId : previewEdge.from;
    const toId = otherEnd(previewEdge, fromId);
    const a = posOf(fromId);
    const b = posOf(toId);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // 화살촉은 도착 역 테두리 바로 앞에
    const tipX = b.x - ux * 24;
    const tipY = b.y - uy * 24;
    const head = [
      `${tipX + ux * 2},${tipY + uy * 2}`,
      `${tipX - ux * 14 - uy * 9},${tipY - uy * 14 + ux * 9}`,
      `${tipX - ux * 14 + uy * 9},${tipY - uy * 14 - ux * 9}`,
    ].join(' ');
    return {
      a,
      b,
      m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      tip: { x: tipX - ux * 10, y: tipY - uy * 10 },
      head,
      isHoriz: Math.abs(a.y - b.y) < 1,
      isBridge: Boolean(previewEdge.isBridge),
    };
  })();

  const destArrow = (() => {
    if (!destPos || zoom <= minZoom + 0.01 || !highlightedTrain) return null;
    const m = 40 * ui;
    const inside = destPos.x > vb.x + m && destPos.x < vb.x + vb.w - m && destPos.y > vb.y + m && destPos.y < vb.y + vb.h - m;
    if (inside) return null;
    const cx = vb.x + vb.w / 2;
    const cy = vb.y + vb.h / 2;
    const dx = destPos.x - cx;
    const dy = destPos.y - cy;
    const pad = 46 * ui;
    const sx = (vb.w / 2 - pad) / Math.max(1e-6, Math.abs(dx));
    const sy = (vb.h / 2 - pad) / Math.max(1e-6, Math.abs(dy));
    const k = Math.min(sx, sy);
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // 이름표는 화살표 반대쪽(화면 안쪽)으로
    const rad = Math.atan2(dy, dx);
    return {
      x: cx + dx * k,
      y: cy + dy * k,
      deg,
      lx: -Math.cos(rad) * 30 + 15,
      ly: -Math.sin(rad) * 26,
      label: map.stations[highlightedTrain.currentDestinationId]?.code ?? '',
    };
  })();

  const harborX = riverCenterX + riverHalfW * 0.12;
  const harborY = height - padY * 0.85;

  const roster = useRef<HTMLDialogElement>(null);
  const rosterTrigger = useRef<Element | null>(null);
  const [groupAt, setGroupAt] = useState('');
  const groupTrains = board.trains.filter((t) => t.stationId === groupAt);
  return (
    <div
      className={`board-25d-wrapper ${compact ? 'is-compact' : ''} ${fill ? 'is-fill' : ''} ${phone ? 'is-phone' : ''}`}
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
      {!phone && (
      <BoardToolDrawer compact={compact} label="보드 보기 도구">
      <div className="board-25d-controls">
        {!compact && (
          <button
            type="button"
            className="board-view-toggle"
            onClick={() => setTilted((v) => !v)}
            aria-pressed={tilted}
            title="2.5D 입체 시점과 평면 시점을 전환합니다"
          >
            <Cube25dIcon size={15} color={tilted ? '#F2C96B' : '#CBD5E1'} />
            <span>{tilted ? '2.5D 입체' : '평면 시점'}</span>
          </button>
        )}
        <button
          type="button"
          className={`board-view-toggle ${showOwnerTags ? 'is-active' : ''}`}
          onClick={() => setShowOwnerTags((v) => !v)}
          aria-pressed={showOwnerTags}
          title="선로 위 팀 번호(#1, #5) 표시를 켜거나 끕니다"
        >
          <span>선로 번호 {showOwnerTags ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          className={`board-view-toggle ${showRulers ? 'is-active' : ''}`}
          onClick={toggleRulers}
          aria-pressed={showRulers}
          title="보드 가장자리에 A·B·C / 1·2·3 좌표 눈금을 크게 보여 줍니다"
        >
          <span>좌표 눈금 {showRulers ? 'ON' : 'OFF'}</span>
        </button>
      </div>
      </BoardToolDrawer>
      )}

      {/* 확대·축소는 서랍에 숨기지 않고 항상 보이게 둔다 */}
      <div className={`jx-zoom-cluster ${compact ? 'is-compact' : ''} ${phone ? 'is-phone' : ''}`} role="group" aria-label="지도 확대·축소">
        <button type="button" onClick={() => zoomBy(1.3)} disabled={zoom >= MAX_ZOOM - 0.01} aria-label="확대">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.3)} disabled={zoom <= minZoom + 0.01} aria-label="축소">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
        {focusKey && (
          <button type="button" className={following && zoom > 1.01 ? 'is-on' : ''} onClick={focusMine} aria-label="내 열차로 이동">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2" fill="currentColor" /><line x1="12" y1="1.5" x2="12" y2="4.5" /><line x1="12" y1="19.5" x2="12" y2="22.5" /><line x1="1.5" y1="12" x2="4.5" y2="12" /><line x1="19.5" y1="12" x2="22.5" y2="12" /></svg>
          </button>
        )}
        <button type="button" className={zoom <= minZoom + 0.01 ? 'is-on' : ''} onClick={showAll} aria-label="지도 전체 보기">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="4 9 4 4 9 4" /><polyline points="15 4 20 4 20 9" /><polyline points="20 15 20 20 15 20" /><polyline points="9 20 4 20 4 15" /></svg>
        </button>
      </div>

      <div className={`board-25d-slab ${tilted && !compact ? 'is-tilted' : ''}`}>
        <div className="board-25d-surface" ref={surfaceRef}>
          <svg
            ref={svgRef}
            viewBox={`${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`}
            style={{
              width: '100%',
              height: '100%',
              maxHeight: fill ? 'none' : compact ? 370 : 'calc(100vh - 46px)',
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
            role={routeArrows ? 'group' : 'img'}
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

              {/* Fountain basin radial water */}
              <radialGradient id={idFountainGrad} cx="38%" cy="34%" r="68%" colorInterpolation="linearRGB">
                <stop offset="0%" stopColor="#E6F7FF" />
                <stop offset="40%" stopColor="#9EDAF6" />
                <stop offset="78%" stopColor="#4BAAD9" />
                <stop offset="100%" stopColor="#2679A8" />
              </radialGradient>

              {/* Golden plaza sanctuary aura */}
              <radialGradient id={idPlazaGold} cx="50%" cy="46%" r="58%" colorInterpolation="linearRGB">
                <stop offset="0%" stopColor="#FFFCE6" />
                <stop offset="55%" stopColor="#FEF2B8" />
                <stop offset="85%" stopColor="#F9DF82" />
                <stop offset="100%" stopColor="#E9BE4B" />
              </radialGradient>

              {/* Warm glow for surrounded plazas */}
              <filter id={idSoftGlow} x="-35%" y="-35%" width="170%" height="170%" colorInterpolationFilters="linearRGB">
                <feGaussianBlur stdDeviation="6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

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

              {/* Crisp architectural plaque shadow */}
              <filter id={idPlaqueShadow} x="-25%" y="-25%" width="150%" height="170%" colorInterpolationFilters="linearRGB">
                <feGaussianBlur in="SourceAlpha" stdDeviation="1.8" result="blur" />
                <feOffset in="blur" dx="1" dy="2.5" result="offset" />
                <feFlood floodColor="#182B44" floodOpacity="0.22" result="color" />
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
                const isPlaza = map.plazas.some((p) => p.row === r && p.col === c);
                if (isPlaza) return null;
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

            {/* 5. 2.5D SCULPTED FOUNTAIN PLAZA BLOCKS (광장 포위 구역 — round-aware badge!) */}
            {map.plazas.map((plaza) => {
              const px = padX + plaza.col * cell + 9;
              const py = padY + plaza.row * cell + 9;
              const pw = cell - 18;
              const ph = cell - 18;
              const cx = px + pw / 2;
              const cy = py + ph / 2 - 7;
              const builtCount = plaza.edgeIds.filter((eid) => map.edges[eid]?.kind !== 'candidate').length;
              const isSurrounded = plaza.surroundedRound !== null;
              const isFreeNow = plaza.freeActiveRound === board.round;
              const isFreeNext = plaza.freeActiveRound === board.round + 1;

              return (
                <g key={plaza.id}>
                  {/* Plaza 2.5D stepped base shadow & thickness */}
                  <rect
                    x={px + 2}
                    y={py + 4.5}
                    width={pw}
                    height={ph}
                    rx={14}
                    fill={isSurrounded ? '#C7921B' : '#C8C2B3'}
                    opacity={isSurrounded ? 0.55 : 0.45}
                  />
                  <rect
                    x={px}
                    y={py}
                    width={pw}
                    height={ph}
                    rx={14}
                    fill={isSurrounded ? `url(#${idPlazaGold})` : '#F6F4EA'}
                    stroke={isSurrounded ? '#C88A14' : builtCount === 3 ? '#D8961C' : '#C9C1B0'}
                    strokeWidth={isSurrounded ? 3 : builtCount === 3 ? 2.4 : 1.6}
                    strokeDasharray={isSurrounded ? 'none' : '6 4'}
                    filter={isSurrounded ? `url(#${idSoftGlow})` : undefined}
                  />

                  {/* Subtle architectural inner paving ring */}
                  <rect
                    x={px + 4.5}
                    y={py + 4.5}
                    width={pw - 9}
                    height={ph - 9}
                    rx={10}
                    fill="none"
                    stroke={isSurrounded ? '#EAB83C' : '#DDD5C4'}
                    strokeWidth={1}
                  />

                  {/* 2.5D Tiered Marble Fountain */}
                  <g>
                    {/* Cast shadow */}
                    <ellipse cx={cx + 2.5} cy={cy + 4.5} rx={compact ? 14 : 17.5} ry={compact ? 11.5 : 14} fill="#182B44" opacity={0.16} />
                    {/* Outer marble rim base thickness */}
                    <ellipse cx={cx} cy={cy + 2.5} rx={compact ? 13.5 : 17} ry={compact ? 11 : 13.5} fill="#C6BEAD" />
                    {/* Outer marble rim top */}
                    <ellipse cx={cx} cy={cy} rx={compact ? 13.5 : 17} ry={compact ? 11 : 13.5} fill="#FAF7F0" stroke="#B7AEA0" strokeWidth={1.2} />
                    {/* Luminous fountain basin water */}
                    <ellipse cx={cx} cy={cy} rx={compact ? 10.5 : 13.2} ry={compact ? 8.2 : 10.2} fill={`url(#${idFountainGrad})`} />
                    {/* Animated water ripple ring */}
                    <ellipse
                      cx={cx}
                      cy={cy}
                      rx={compact ? 6.5 : 8}
                      ry={compact ? 4.8 : 6}
                      fill="none"
                      stroke="#E6F7FF"
                      strokeWidth={1.1}
                      className="fx-fountain-ripple"
                    />
                    {/* Upper marble tier pedestal */}
                    <ellipse cx={cx} cy={cy - 1.5} rx={compact ? 5.2 : 6.4} ry={compact ? 4 : 4.8} fill="#FFFDF8" stroke="#A79F90" strokeWidth={1} />
                    <circle cx={cx} cy={cy - 3.2} r={compact ? 2.4 : 3} fill="#BAE6FD" stroke="#0284C7" strokeWidth={0.9} />
                  </g>

                  {/* Surround Status Plaque or 4-Dot Progress (폰에서는 숨김) */}
                  {phone ? null : isSurrounded ? (
                    <g filter={`url(#${idPlaqueShadow})`}>
                      <rect
                        x={px}
                        y={py + ph - 20}
                        width={pw}
                        height={19}
                        rx={9.5}
                        fill="#1B2632"
                        stroke="#E0A42E"
                        strokeWidth={1.5}
                      />
                      <text
                        x={cx}
                        y={py + ph - 7}
                        textAnchor="middle"
                        fontSize={compact ? 8.8 : 9.8}
                        fontWeight={800}
                        fill="#FCE49C"
                      >
                        {isFreeNow
                          ? '이번 운행 무료'
                          : isFreeNext
                            ? '다음 운행 무료'
                            : '광장 포위 완료'}
                      </text>
                    </g>
                  ) : (
                    <g>
                      <rect
                        x={cx - 28}
                        y={py + ph - 20}
                        width={56}
                        height={17}
                        rx={8.5}
                        fill={builtCount === 3 ? '#FDF2CF' : '#FFFFFF'}
                        stroke={builtCount === 3 ? '#C88A14' : '#C9C0AE'}
                        strokeWidth={1.2}
                      />
                      <text
                        x={cx}
                        y={py + ph - 8.2}
                        textAnchor="middle"
                        fontSize={compact ? 9.5 : 10.5}
                        fontWeight={800}
                        fill={builtCount === 3 ? '#7D4D05' : '#4B5B6D'}
                      >
                        광장 {builtCount}/4
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* 6. RAIL EDGES (Candidate / High-Contrast Public / Enamel Private + 2.5D Stone Bridges) */}
            {Object.values(map.edges).map((edge) => {
              const p1 = posOf(edge.from);
              const p2 = posOf(edge.to);
              const mx = (p1.x + p2.x) / 2;
              const my = (p1.y + p2.y) / 2;
              const isHoriz = Math.abs(p1.y - p2.y) < 1;

              const owner = edge.ownerTrainId ? trainById.get(edge.ownerTrainId) : null;
              const isSelected = selectedEdgeId === edge.id;
              const isDraftRoute = draftRouteSet.has(edge.id);
              const isBuildable = buildableEdgeIds?.has(edge.id) ?? false;
              const isSelectedBuild = selectedBuildEdgeId === edge.id;
              const isHotspot = hotspotActive && hotspotSet.has(edge.id);

              return (
                <g
                  key={edge.id}
                  className="board-edge-group"
                  data-edge-id={edge.id}
                  data-edge-kind={edge.kind}
                  onClick={() => onEdgeClick?.(edge)}
                  style={{ cursor: onEdgeClick ? 'pointer' : 'default' }}
                >
                  {/* Generous invisible hit area for effortless desktop & touch tapping */}
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={phone ? 40 : 28} />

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

                  {/* 30-Second Hotspot Golden Aura */}
                  {isHotspot && (
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#E0A42E"
                      strokeWidth={26}
                      strokeLinecap="round"
                      opacity={0.38}
                      className="fx-hotspot-pulse"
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

                      {/* Elevated Bridge Nameplate */}
                      {edge.bridgeName && !phone && (
                        <g filter={`url(#${idPlaqueShadow})`}>
                          <rect
                            x={mx - 40}
                            y={my - 36}
                            width={80}
                            height={21}
                            rx={10.5}
                            fill="#FFFDF9"
                            stroke="#3B4D61"
                            strokeWidth={1.5}
                          />
                          <text
                            x={mx}
                            y={my - 21.8}
                            textAnchor="middle"
                            fontSize={compact ? 10.5 : 11.8}
                            fontWeight={800}
                            fill="#18222D"
                          >
                            {edge.bridgeName}
                          </text>
                        </g>
                      )}
                    </g>
                  )}

                  {/* CANDIDATE EDGE (Unbuilt Architectural Blueprint Track) */}
                  {edge.kind === 'candidate' && (
                    <g>
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={isSelectedBuild ? '#066E50' : isBuildable ? '#56687A' : '#C8C0B2'}
                        strokeWidth={isSelectedBuild ? 7 : isBuildable ? 4.2 : 2.6}
                        strokeDasharray={isSelectedBuild ? 'none' : '5 5'}
                        strokeLinecap="round"
                      />
                      {isBuildable && !isSelectedBuild && (
                        <circle
                          cx={mx}
                          cy={my}
                          r={4.5}
                          fill="#066E50"
                          stroke="#FFFDF9"
                          strokeWidth={1.6}
                          opacity={0.9}
                        />
                      )}
                    </g>
                  )}

                  {/* FREE PUBLIC DOUBLE RAIL — High-contrast #3B4D61 (>4.4:1 over cerulean river!) */}
                  {edge.kind === 'public' && (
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
                  )}

                  {/* PRIVATE ENAMEL RAIL (Pass Required) — Vivid Color-First Territory + Optional Owner Plaque */}
                  {edge.kind === 'private' && owner && (() => {
                    const isMine = highlightTrainId === owner.id;
                    return (
                      <g>
                        {/* Outer team-color territory aura so line ownership pops at a glance */}
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={owner.color}
                          strokeWidth={isMine ? 21 : 17.5}
                          strokeLinecap="round"
                          opacity={isMine ? 0.34 : 0.24}
                        />
                        {/* Cast rail shadow */}
                        <line
                          x1={p1.x}
                          y1={p1.y + 3}
                          x2={p2.x}
                          y2={p2.y + 3}
                          stroke="#182B44"
                          strokeWidth={14}
                          strokeLinecap="round"
                          opacity={0.18}
                        />
                        {/* Crisp ivory ceramic track trim */}
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke="#FFFDF9"
                          strokeWidth={14}
                          strokeLinecap="round"
                        />
                        {/* High-saturation enamel lacquer track color */}
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={owner.color}
                          strokeWidth={isMine ? 11.2 : 10.2}
                          strokeLinecap="round"
                        />
                        {/* Subtle specular gloss line along track top */}
                        <line
                          x1={p1.x}
                          y1={p1.y - (isHoriz ? 2 : 0)}
                          x2={p2.x - (isHoriz ? 0 : 2)}
                          y2={p2.y - (isHoriz ? 2 : 0)}
                          stroke="#FFFFFF"
                          strokeWidth={1.8}
                          strokeLinecap="round"
                          opacity={0.4}
                        />

                        {/* Optional Owner Plaque (`12호 소유` on bridges, `#12` on regular segments) — toggled by user */}
                        {showOwnerTags && (
                          <g filter={`url(#${idPlaqueShadow})`}>
                            <rect
                              x={mx - (edge.isBridge ? 33 : 18)}
                              y={edge.isBridge ? my + 14 : my - 10}
                              width={edge.isBridge ? 66 : 36}
                              height={20}
                              rx={10}
                              fill={edge.isBridge ? '#FDF4DC' : owner.color}
                              stroke={edge.isBridge ? owner.color : '#FFFDF9'}
                              strokeWidth={1.8}
                            />
                            <text
                              x={mx}
                              y={edge.isBridge ? my + 27.5 : my + 3.8}
                              textAnchor="middle"
                              fontSize={compact ? 10 : 11}
                              fontWeight={800}
                              fill={edge.isBridge ? '#18222D' : owner.textOnColor}
                            >
                              {edge.isBridge ? `${owner.numberLabel}호 소유` : `#${owner.numberLabel}`}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })()}

                  {/* Student Draft Route Animated Marching Trail */}
                  {isDraftRoute && (
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#0EA5E9"
                      strokeWidth={4.5}
                      strokeDasharray="8 6"
                      strokeLinecap="round"
                      className="fx-route-march"
                    />
                  )}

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

                  {/* Selected Build Reservation Marker */}
                  {isSelectedBuild && (
                    <g transform={`translate(${mx}, ${my})`} filter={`url(#${idTokenShadow})`}>
                      <circle r={12.5} fill="#066E50" stroke="#FFFDF9" strokeWidth={2.2} />
                      <text y={4.5} textAnchor="middle" fontSize={14} fontWeight={900} fill="#FFFFFF">
                        +
                      </text>
                    </g>
                  )}

                  {/* Public Posting Callout Sign (Collision-aware: avoids plazas above & landmarks above bridges) */}
                  {phase !== 'RESOLVE' &&
                    !phone &&
                    !isSelectedBuild &&
                    (postingsByEdge.get(edge.id)?.length ?? 0) > 0 && (() => {
                      const st1 = map.stations[edge.from];
                      const st2 = map.stations[edge.to];
                      const minCol = Math.min(st1?.col ?? 0, st2?.col ?? 0);
                      const minRow = Math.min(st1?.row ?? 0, st2?.row ?? 0);
                      const leftSt = (st1?.col ?? 0) <= (st2?.col ?? 0) ? st1 : st2;
                      const rightSt = (st1?.col ?? 0) <= (st2?.col ?? 0) ? st2 : st1;
                      const plazaAbove =
                        isHoriz &&
                        map.plazas.some((pl) => pl.col === minCol && pl.row + 1 === minRow);
                      const landmarkShiftX =
                        !edge.isBridge && isHoriz && plazaAbove
                          ? leftSt?.name && !rightSt?.name
                            ? 16
                            : rightSt?.name && !leftSt?.name
                              ? -16
                              : 0
                          : 0;
                      const offsetX = edge.isBridge ? 0 : isHoriz ? landmarkShiftX : 36;
                      // On bridges, place below the owner plaque over open cerulean river; on bottom edges of plazas, place below rail
                      const offsetY = edge.isBridge
                        ? edge.kind === 'private'
                          ? 46
                          : 32
                        : isHoriz
                          ? plazaAbove
                            ? 24
                            : -23
                          : 0;
                      const edgePostings = postingsByEdge.get(edge.id)!;
                      return (
                        <g
                          transform={`translate(${mx + offsetX}, ${my + offsetY})`}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            const first = edgePostings[0];
                            if (first) onPostingClick?.(first);
                          }}
                          style={{ cursor: onPostingClick ? 'pointer' : 'default' }}
                          filter={`url(#${idPlaqueShadow})`}
                        >
                          <rect
                            x={compact ? -35 : -45}
                            y={-11.5}
                            width={compact ? 70 : 90}
                            height={23}
                            rx={11.5}
                            fill="#FDF3D4"
                            stroke="#C48417"
                            strokeWidth={1.8}
                          />
                          <text
                            y={4}
                            textAnchor="middle"
                            fontSize={compact ? 10 : 11}
                            fontWeight={800}
                            fill="#6A4205"
                          >
                            {compact ? '요청 ' : '공개 요청 '}
                            {edgePostings[0].price}C
                            {edgePostings.length > 1 ? ` +${edgePostings.length - 1}` : ''}
                          </text>
                        </g>
                      );
                    })()}
                </g>
              );
            })}

            {/* 7. RESOLVE PHASE: ANIMATED TRAIN TRAILS & BARRICADE MARKERS */}
            {!stopTrace && phase === 'RESOLVE' && lastResolution && (
              <g>
                {lastResolution.movements.map((mov) => {
                  const train = trainById.get(mov.trainId);
                  if (!train) return null;
                  return (
                    <g key={`mov_${mov.trainId}`}>
                      {mov.steps.map((step, sIdx) => {
                        const p1 = posOf(step.fromStationId);
                        const p2 = posOf(step.toStationId);

                        if (step.outcome === 'blocked') {
                          // Position at 26% from approaching station so midpoint owner badge (#03) stays 100% unobstructed
                          const bx = p1.x + (p2.x - p1.x) * 0.25;
                          const by = p1.y + (p2.y - p1.y) * 0.25;
                          return (
                            <g key={`blk_${mov.trainId}_${sIdx}`} filter={`url(#${idPlaqueShadow})`}>
                              <circle cx={bx} cy={by} r={9.5} fill="#C52840" stroke="#FFFDF9" strokeWidth={2} />
                              <line x1={bx - 3.8} y1={by - 3.8} x2={bx + 3.8} y2={by + 3.8} stroke="#FFF" strokeWidth={2.3} strokeLinecap="round" />
                              <line x1={bx + 3.8} y1={by - 3.8} x2={bx - 3.8} y2={by + 3.8} stroke="#FFF" strokeWidth={2.3} strokeLinecap="round" />
                            </g>
                          );
                        }

                        return (
                          <line
                            key={`st_${mov.trainId}_${sIdx}`}
                            x1={p1.x}
                            y1={p1.y}
                            x2={p2.x}
                            y2={p2.y}
                            stroke={train.color}
                            strokeWidth={4.5}
                            strokeDasharray="9 5"
                            strokeLinecap="round"
                            opacity={0.85}
                            className="fx-route-march"
                          />
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            )}

            {/* 8.6 목적지까지 가장 짧은 길: 노란 점선(글 대신 그림으로 길을 알려 준다) */}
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

            {/* 8.7 경로 고르기: 다음에 갈 수 있는 선로(하늘색 빛) + 이미 고른 경로 번호 1·2·3 */}
            {routeOptionEdgeIds && routeOptionEdgeIds.size > 0 && routeTailId && !routeArrows && (
              <g pointerEvents="none">
                {Array.from(routeOptionEdgeIds).map((eid) => {
                  const e = map.edges[eid];
                  if (!e) return null;
                  const to = otherEnd(e, routeTailId);
                  const a = posOf(routeTailId);
                  const b = posOf(to);
                  const isPreview = preview?.kind === 'route' && preview.edgeId === eid;
                  if (isPreview) return null;
                  return (
                    <g key={`opt_${eid}`}>
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#38BDF8" strokeWidth={17} strokeLinecap="round" opacity={0.28} className="fx-hotspot-pulse" />
                      <circle cx={b.x} cy={b.y} r={compact ? 19 : 21} fill="none" stroke="#0EA5E9" strokeWidth={2.6} strokeDasharray="5 4" />
                    </g>
                  );
                })}
              </g>
            )}
            {routeSteps.length > 0 && (
              <g pointerEvents="none">
                {routeSteps.map((st, i) => {
                  const a = posOf(st.from);
                  const b = posOf(st.to);
                  const mx = a.x + (b.x - a.x) * 0.5;
                  const my = a.y + (b.y - a.y) * 0.5;
                  return (
                    <g key={`rs_${st.edgeId}`} transform={`translate(${mx}, ${my})`} filter={`url(#${idTokenShadow})`}>
                      <circle r={11} fill="#0369A1" stroke="#FFFFFF" strokeWidth={2.2} />
                      <text y={4.6} textAnchor="middle" fontSize={13} fontWeight={900} fill="#FFFFFF" fontFamily="var(--font-mono)">
                        {i + 1}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* 8.8 미리보기: 지금 고른 선로를 지으면/지나가면 어떻게 되는지 내 열차 색으로 미리 그린다 */}
            {previewGeom && (
              <g pointerEvents="none" className="jx-board-preview">
                {preview!.kind === 'build' ? (
                  <>
                    <line x1={previewGeom.a.x} y1={previewGeom.a.y} x2={previewGeom.b.x} y2={previewGeom.b.y} stroke={preview!.color} strokeWidth={24} strokeLinecap="round" opacity={0.25} className="fx-hotspot-pulse" />
                    <line x1={previewGeom.a.x} y1={previewGeom.a.y} x2={previewGeom.b.x} y2={previewGeom.b.y} stroke="#FFFDF9" strokeWidth={14} strokeLinecap="round" opacity={0.9} />
                    <line x1={previewGeom.a.x} y1={previewGeom.a.y} x2={previewGeom.b.x} y2={previewGeom.b.y} stroke={preview!.color} strokeWidth={10} strokeLinecap="round" strokeDasharray="10 6" className="fx-route-march" />
                  </>
                ) : (
                  <>
                    <line x1={previewGeom.a.x} y1={previewGeom.a.y} x2={previewGeom.b.x} y2={previewGeom.b.y} stroke="#0EA5E9" strokeWidth={22} strokeLinecap="round" opacity={0.28} className="fx-hotspot-pulse" />
                    <line x1={previewGeom.a.x} y1={previewGeom.a.y} x2={previewGeom.tip.x} y2={previewGeom.tip.y} stroke="#0369A1" strokeWidth={6} strokeLinecap="round" strokeDasharray="9 6" className="fx-route-march" />
                    <polygon points={previewGeom.head} fill="#0369A1" stroke="#FFFFFF" strokeWidth={1.6} />
                    <circle cx={previewGeom.b.x} cy={previewGeom.b.y} r={22} fill="none" stroke="#0369A1" strokeWidth={3.4} className="fx-hotspot-pulse" />
                  </>
                )}
                {!phone && (
                <g transform={`translate(${previewGeom.m.x}, ${previewGeom.m.y - (previewGeom.isHoriz ? 30 : 0)}) ${previewGeom.isHoriz ? '' : 'translate(0, 0)'}`}>
                  <g transform={previewGeom.isHoriz ? '' : 'translate(44, 0)'}>
                    <rect x={-40} y={-13} width={80} height={26} rx={13} fill={preview!.kind === 'build' ? '#1B2632' : '#0369A1'} stroke="#FFFFFF" strokeWidth={2} />
                    <text y={4.8} textAnchor="middle" fontSize={13} fontWeight={900} fill={preview!.kind === 'build' ? '#FCE49C' : '#FFFFFF'}>
                      {preview!.kind === 'build' ? (previewGeom.isBridge ? '다리 건설' : '선로 건설') : '여기로 이동'}
                    </text>
                  </g>
                </g>
                )}
              </g>
            )}

            {/* 8. 2.5D CERAMIC STATION TILES & LANDMARK PLAQUES */}
            {Object.values(map.stations).map((st) => {
              const { x, y } = posOf(st.id);
              const isHighlightedDest = destPos && highlightedTrain?.currentDestinationId === st.id;
              const showCode = !phone || Boolean(isHighlightedDest) || Boolean(labelStationIds?.has(st.id));
              const tileSize = phone && !showCode ? 15 : compact ? 27 : 30;
              const half = tileSize / 2;

              return (
                <g key={st.id}>
                  {/* Destination Pulsing Brass Compass Beacon */}
                  {isHighlightedDest && (
                    <g>
                      <circle
                        cx={x}
                        cy={y}
                        r={22}
                        fill="#FDF3D4"
                        opacity={0.42}
                        className="fx-hotspot-pulse"
                      />
                      <circle
                        cx={x}
                        cy={y}
                        r={19}
                        fill="none"
                        stroke="#C48417"
                        strokeWidth={3}
                        strokeDasharray="5 3"
                        className="fx-hotspot-pulse"
                      />
                    </g>
                  )}

                  {/* 2.5D Station Tile Extrusion Base */}
                  <rect
                    x={x - half}
                    y={y - half + 3.2}
                    width={tileSize}
                    height={tileSize}
                    rx={6.5}
                    fill={isHighlightedDest ? '#B87810' : '#2F3E4F'}
                    opacity={0.82}
                  />
                  {/* Station Tile Top Ivory Face */}
                  <rect
                    x={x - half}
                    y={y - half}
                    width={tileSize}
                    height={tileSize}
                    rx={6.5}
                    fill={isHighlightedDest ? '#FEF3C7' : '#FFFDF8'}
                    stroke={isHighlightedDest ? '#C48417' : '#324254'}
                    strokeWidth={isHighlightedDest ? 2.4 : 1.9}
                  />
                  {/* Crisp Coordinate Code (Legible!) */}
                  {showCode && <text
                    x={x}
                    y={y + 4.4}
                    textAnchor="middle"
                    fontSize={compact ? 11.5 : 12.5}
                    fontWeight={800}
                    fontFamily="var(--font-mono)"
                    fill={st.name || isHighlightedDest ? '#18222D' : '#4E5F72'}
                  >
                    {st.code}
                  </text>}

                  {/* Named City Landmark Sign Plaque (폰에서는 숨김) */}
                  {st.name && !phone && (() => {
                    const plaque = trainsByStation.has(st.id) ? `${st.code} ${st.name}` : st.name;
                    return (
                    <g transform={`translate(${x}, ${y + 25})`} filter={`url(#${idPlaqueShadow})`}>
                      <rect
                        x={-Math.max(28, plaque.length * 7.5 + 8)}
                        y={-10.5}
                        width={Math.max(56, plaque.length * 15 + 16)}
                        height={21}
                        rx={7.5}
                        fill={isHighlightedDest ? '#1B2632' : '#FFFDF9'}
                        stroke={isHighlightedDest ? '#E0A42E' : '#324254'}
                        strokeWidth={1.6}
                      />
                      <text
                        y={4}
                        textAnchor="middle"
                        fontSize={compact ? 10.5 : 11.8}
                        fontWeight={800}
                        fill={isHighlightedDest ? '#FCE49C' : '#18222D'}
                      >
                        {plaque}
                      </text>
                    </g>
                    );
                  })()}
                </g>
              );
            })}

            {/* 8.5 물음표 상자: 역 오른쪽 위에 떠 있는 보라색 상자. 내용은 열어야 안다. */}
            {(map.mysteryBoxes ?? []).map((box) => {
              if (!map.stations[box.stationId]) return null;
              const { x, y } = posOf(box.stationId);
              const s = phone ? 16 : compact ? 20 : 24;
              // 강변 열(다리 이름표가 오른쪽 위에 붙음)에서는 상자를 왼쪽 위로 옮긴다.
              const onRiverBank = map.stations[box.stationId].col === map.riverAfterCol;
              const bx = onRiverBank ? x - (compact ? 10 : 12) - s : x + (compact ? 10 : 12);
              const by = y - (compact ? 32 : 38);
              return (
                <g key={box.id} className="jx-mystery-box" pointerEvents="none" aria-label="물음표 상자">
                  <title>물음표 상자 · 이 역에 들어가면 열려요</title>
                  <rect x={bx + 2} y={by + 4} width={s} height={s} rx={6} fill="#2E1065" opacity={0.28} />
                  <rect x={bx} y={by} width={s} height={s} rx={6} fill="#7C3AED" stroke="#F5F3FF" strokeWidth={2} />
                  <rect x={bx + 3} y={by + 3} width={s - 6} height={(s - 6) / 2.4} rx={3} fill="#A78BFA" opacity={0.55} />
                  <text
                    x={bx + s / 2}
                    y={by + s / 2 + (phone ? 4.6 : compact ? 6 : 7)}
                    textAnchor="middle"
                    fontSize={phone ? 12.5 : compact ? 16 : 19}
                    fontWeight={900}
                    fill="#FEF3C7"
                    fontFamily="inherit"
                  >
                    ?
                  </text>
                </g>
              );
            })}

            {/* 9. HANDCRAFTED 2.5D MINIATURE LACQUERED LOCOMOTIVE TOKENS */}
            {stopTrace && (() => {
              const a = posOf(stopTrace.fromStationId);
              const b = posOf(stopTrace.toStationId);
              const segment = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
              return (
                <g pointerEvents="none">
                  <line {...segment} stroke="white" strokeWidth={17} />
                  <line {...segment} stroke="#b8291f" strokeWidth={10} strokeDasharray="13 8" />
                  <circle cx={a.x} cy={a.y} r={38} stroke="#047461" strokeWidth={7} fill="none" />
                  <g transform={`translate(${(a.x+b.x)/2} ${(a.y+b.y)/2})`}>
                    <circle r={19} fill="#b8291f" stroke="white" strokeWidth={3} />
                    <path d="M-10 0H10" stroke="white" strokeWidth={6} />
                  </g>
                </g>
              );
            })()}
            {board.relay?.turn && <TurnMarkers under board={board} posOf={posOf} mine={highlightTrainId} me={relayRoute} />}
            {Array.from(trainsByStation.entries()).map(([stId, stationTrains]) => {
              const base = posOf(stId);
              const folded = board.relay && stationTrains.length > 1;
              const showGroup = (ev?: React.SyntheticEvent) => {
                ev?.stopPropagation();
                rosterTrigger.current = document.activeElement;
                setGroupAt(stId);
                if (roster.current && !roster.current.open) roster.current.showModal();
              };
              return (folded ? [stationTrains.find((t) => t.id === highlightTrainId) ?? stationTrains[0]] : stationTrains).map((train, i) => {
                const angle = (i * 2 * Math.PI) / Math.max(1, stationTrains.length);
                const spread = stationTrains.length === 1 || folded ? 0 : 17;
                const tx = base.x + Math.cos(angle) * spread;
                const ty = base.y + Math.sin(angle) * spread - (stationTrains.length === 1 ? 5 : 2);
                const isMine = highlightTrainId === train.id;

                return (
                  <g
                    key={train.id}
                    className="train-token-group"
                    {...(folded ? { role: 'button', tabIndex: 0, 'aria-label': map.stations[stId].code + '역 열차 ' + stationTrains.length + '대 보기', style: { cursor: 'pointer', pointerEvents: 'all' as const }, onClick: showGroup, onKeyDown: (ev: React.KeyboardEvent) => { if (['Enter', ' '].includes(ev.key)) { ev.preventDefault(); showGroup(ev); } } } : {})}
                    transform={`translate(${tx}, ${ty})${board.relay && !spread ? (isMine ? ' scale(1.9)' : ' scale(1.45)') : phone && !board.relay && !isMine ? ' scale(0.72)' : ''}`}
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

                    {/* Animated Steam Puff from Smokestack on Highlighted or Resolve Trains */}
                    {(isMine || phase === 'RESOLVE') && (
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
                      {phone && !board.relay && !isMine ? '' : train.numberLabel}
                    </text>
                    {folded && <g transform="translate(15 -17)"><circle r="10" fill="#14374b" stroke="white" strokeWidth="1.5"/><text textAnchor="middle" y="4" fontSize="10" fontWeight="900" fill="white">+{stationTrains.length-1}</text></g>}
                  </g>
                );
              });
            })}

            {/* 9.5 기차가 올라간 역은 좌표가 가려지므로 왼쪽 위에 좌표 칩을 따로 띄운다 */}
            <g pointerEvents="none">
              {Array.from(trainsByStation.keys()).map((stId) => {
                const st = map.stations[stId];
                // 이름 있는 역은 아래 이름표에 좌표를 붙여 보여 준다(8번 층).
                if (!st || (st.name && !phone)) return null;
                if (phone && !labelStationIds?.has(stId)) return null;
                const { x, y } = posOf(stId);
                const w = compact ? 28 : 30;
                const h = compact ? 18 : 19;
                return (
                  <g key={`cc_${stId}`} transform={`translate(${x - w / 2}, ${y + 26})`}>
                    <rect x={-w / 2 + w / 2} y={-h / 2} width={w} height={h} rx={5} fill="#1B2632" stroke="#FFFDF9" strokeWidth={1.6} />
                    <text x={w / 2} y={4.3} textAnchor="middle" fontSize={compact ? 11.5 : 12.5} fontWeight={900} fill="#FCE49C" fontFamily="var(--font-mono)">
                      {st.code}
                    </text>
                  </g>
                );
              })}
            </g>

            {/* 10. TOP-MOST RESOLVE STAMP OVERLAYS (✓ 통과 / ✕ 대기 / +4점!) — inner <g> animates scale without overriding translate! */}
            {!stopTrace && phase === 'RESOLVE' && lastResolution && (
              <g>
                {lastResolution.movements.map((mov) => {
                  const train = trainById.get(mov.trainId);
                  if (!train) return null;
                  // 폰: 내 열차의 결과 도장만 (다른 열차는 지나간 자취만 남긴다)
                  if (phone && mov.trainId !== highlightTrainId) return null;
                  return (
                    <g key={`res_badges_${mov.trainId}`}>
                      {mov.steps.map((step, sIdx) => {
                        const p1 = posOf(step.fromStationId);
                        const p2 = posOf(step.toStationId);
                        const mx = (p1.x + p2.x) / 2;
                        const my = (p1.y + p2.y) / 2;
                        const edgeObj = map.edges[step.edgeId];
                        const isBridge = Boolean(edgeObj?.isBridge);
                        const isHorizStep = Math.abs(p1.y - p2.y) < 1;
                        const sFrom = map.stations[step.fromStationId];
                        const sTo = map.stations[step.toStationId];
                        const leftSt = (sFrom?.col ?? 0) <= (sTo?.col ?? 0) ? sFrom : sTo;
                        const rightSt = (sFrom?.col ?? 0) <= (sTo?.col ?? 0) ? sTo : sFrom;
                        const landmarkNudgeX =
                          !isBridge && isHorizStep
                            ? leftSt?.name && !rightSt?.name
                              ? 14
                              : rightSt?.name && !leftSt?.name
                                ? -14
                                : 0
                            : 0;
                        const rawBadgeY = isBridge ? my + 48 : my + 27;
                        const badgeY = Math.max(24, Math.min(height - 20, rawBadgeY));
                        const badgeX = Math.max(46, Math.min(width - 46, mx + landmarkNudgeX));

                        if (step.outcome === 'blocked') {
                          return (
                            <g key={`blk_b_${mov.trainId}_${sIdx}`} transform={`translate(${badgeX}, ${badgeY})`}>
                              <g className="fx-stamp-pop" filter={`url(#${idTokenShadow})`}>
                                <rect
                                  x={-39}
                                  y={-12}
                                  width={78}
                                  height={24}
                                  rx={12}
                                  fill="#C52840"
                                  stroke="#FFFDF9"
                                  strokeWidth={2}
                                />
                                <text y={4.2} textAnchor="middle" fontSize={11.5} fontWeight={800} fill="#FFFFFF">
                                  {step.badgeText ?? `${train.numberLabel} ✕ 대기`}
                                </text>
                              </g>
                            </g>
                          );
                        }

                        if (step.outcome === 'pass_ok' || step.outcome === 'plaza_free_ok') {
                          return (
                            <g key={`ok_b_${mov.trainId}_${sIdx}`} transform={`translate(${badgeX}, ${badgeY})`}>
                              <g className="fx-stamp-pop" filter={`url(#${idTokenShadow})`}>
                                <rect
                                  x={-39}
                                  y={-12}
                                  width={78}
                                  height={24}
                                  rx={12}
                                  fill="#066E50"
                                  stroke="#FFFDF9"
                                  strokeWidth={2}
                                />
                                <text y={4.2} textAnchor="middle" fontSize={11.5} fontWeight={800} fill="#FFFFFF">
                                  {step.badgeText ?? `${train.numberLabel} ✓ 통과`}
                                </text>
                              </g>
                            </g>
                          );
                        }
                        return null;
                      })}

                      {/* Delivery +4점 Celebratory Brass Ribbon (clamped cleanly inside SVG viewBox) */}
                      {mov.delivered && mov.deliveredStationId && (() => {
                        const dp = posOf(mov.deliveredStationId);
                        const rx = Math.max(52, Math.min(width - 52, dp.x));
                        const ry = Math.max(26, dp.y - 38);
                        return (
                          <g transform={`translate(${rx}, ${ry})`}>
                            <g className="fx-stamp-pop" filter={`url(#${idTokenShadow})`}>
                              <rect
                                x={-44}
                                y={-13}
                                width={88}
                                height={26}
                                rx={13}
                                fill="#E0A42E"
                                stroke="#1B2632"
                                strokeWidth={2}
                              />
                              <text y={4.5} textAnchor="middle" fontSize={12} fontWeight={900} fill="#18222D">
                                {train.numberLabel}호 +4점!
                              </text>
                            </g>
                          </g>
                        );
                      })()}
                    </g>
                  );
                })}
              </g>
            )}
            {/* 11. 체스판식 좌표 눈금: 지금 보이는 화면의 위·왼쪽(넓은 화면은 네 변) 가장자리에 크게 */}
            {showRulers && (
              <g pointerEvents="none" className="jx-rulers">
                {(() => {
                  // 화면에서 글자 크기가 일정하게: 폰(지도 폭 약 340px)은 16px, 넓은 화면은 확대 배율로 나눈다.
                  const phoneUnit = vb.w / 340;
                  const band = compact ? 25 * phoneUnit : 36 * ui;
                  const fs = compact ? 16 * phoneUnit : 25 * ui;
                  const cols = Array.from({ length: map.cols }, (_, c) => c);
                  const rows = Array.from({ length: map.rows }, (_, r) => r);
                  const letters = 'ABCDEFGHIJ';
                  const four = !compact;
                  const bandFill = 'rgba(27, 38, 50, 0.82)';
                  return (
                    <>
                      <rect x={vb.x} y={vb.y} width={vb.w} height={band} fill={bandFill} />
                      <rect x={vb.x} y={vb.y} width={band} height={vb.h} fill={bandFill} />
                      {four && <rect x={vb.x} y={vb.y + vb.h - band} width={vb.w} height={band} fill={bandFill} />}
                      {four && <rect x={vb.x + vb.w - band} y={vb.y} width={band} height={vb.h} fill={bandFill} />}
                      {cols.map((c) => {
                        const x = padX + c * cell;
                        if (x < vb.x + band * 0.8 || x > vb.x + vb.w - (four ? band * 0.8 : 0)) return null;
                        const label = letters[c] ?? '?';
                        return (
                          <g key={`rc_${c}`}>
                            <text x={x} y={vb.y + band / 2 + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={900} fill="#FCE49C" fontFamily="var(--font-mono)">{label}</text>
                            {four && <text x={x} y={vb.y + vb.h - band / 2 + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={900} fill="#FCE49C" fontFamily="var(--font-mono)">{label}</text>}
                          </g>
                        );
                      })}
                      {rows.map((r) => {
                        const y = padY + r * cell;
                        if (y < vb.y + band * 0.8 || y > vb.y + vb.h - (four ? band * 0.8 : 0)) return null;
                        return (
                          <g key={`rr_${r}`}>
                            <text x={vb.x + band / 2} y={y + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={900} fill="#FFFFFF" fontFamily="var(--font-mono)">{r + 1}</text>
                            {four && <text x={vb.x + vb.w - band / 2} y={y + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={900} fill="#FFFFFF" fontFamily="var(--font-mono)">{r + 1}</text>}
                          </g>
                        );
                      })}
                    </>
                  );
                })()}
              </g>
            )}

            {/* 8.75 폰 경로 고르기: 다음 칸 후보마다 누를 수 있는 큰 화살표 단추 + 통행 조건 */}
            {board.relay && <RelayMarkers board={board} posOf={posOf} mine={highlightTrainId} route={relayRoute} arrows={routeArrows?routeOptionEdgeIds:undefined}/>}
            {onStationClick && pickableStationIds && pickableStationIds.size > 0 && (
              <g className="jx-station-picks">
                {Array.from(pickableStationIds).map((sid) => {
                  const st = map.stations[sid];
                  if (!st) return null;
                  const p = posOf(sid);
                  const picked = pickedStationId === sid;
                  return (
                    <g
                      key={`pick_${sid}`}
                      transform={`translate(${p.x}, ${p.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${st.code}역 선택`}
                      aria-pressed={picked}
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
                      {picked && (
                        <circle
                          r={42}
                          fill="#ff9f1c33"
                          stroke="#ff9f1c"
                          strokeWidth={6}
                        />
                      )}
                      <circle r={42} fill="transparent" />
                    </g>
                  );
                })}
              </g>
            )}
            {routeArrows && routeOptionEdgeIds && routeOptionEdgeIds.size > 0 && routeTailId && (
              <g className="jx-route-arrows">
                {Array.from(routeOptionEdgeIds).map((eid) => {
                  const e = map.edges[eid];
                  if (!e) return null;
                  const from = routeTailId!;
                  const to = otherEnd(e, from);
                  const a = posOf(from);
                  const b = posOf(to);
                  const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
                  const occupied = board.relay && trainsByStation.has(to);
                  const origin = occupied ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : b;
                  const relayTeam = board.relay?.teams.find((t) => t.id === highlightTrainId);
                  const relayBlocked = Boolean(
                    board.relay &&
                      relayTeam &&
                      !relayTeam.passed &&
                      board.relay.red.includes(eid) &&
                      board.relay.owners[eid] &&
                      !board.relay.owners[eid].includes(relayTeam.id),
                  );
                  const relayStar = Boolean(
                    board.relay && !relayRoute?.star && relayRoute?.marks?.includes(eid),
                  );
                  const relayGoal = Boolean(
                    board.relay &&
                      (relayRoute?.destination
                        ? relayRoute.destination === to
                        : relayTeam?.goals.includes(to)),
                  );
                  const relayWork = Boolean(
                    board.relay &&
                      relayGoal &&
                      relayTeam &&
                      board.relay.works?.some(
                        (w) =>
                          w.station === to &&
                          w.team !== relayTeam.id &&
                          !w.paid.includes(relayTeam.id),
                      ),
                  );
                  const tag = board.relay
                    ? {
                        text:
                          map.stations[to].code +
                          (relayGoal ? '⚑' : '') +
                          (relayWork ? '🚧' : '') +
                          (relayStar ? '★' : '') +
                          (relayBlocked
                            ? ' −1'
                            : board.relay.red.includes(eid)
                              ? board.relay.owners[eid]
                                ? ' ✓'
                                : ' ○'
                              : ''),
                        fill: relayBlocked ? '#c52f22' : '#00695c',
                        ink: '#fff',
                      }
                    : routeOptionTag(board, e, highlightTrainId, selectedBuildEdgeId);
                  const r = board.relay ? (occupied ? 24 : 32) : 24 * Math.min(1.2, Math.max(0.75, ui * 1.4));
                  const tagW = board.relay ? Math.max(56, tag.text.length * 11 + 18) : 54;
                  const sideOffset = r + tagW / 2 + 6;
                  const tagX = occupied && a.x === b.x ? (origin.x + r + tagW + 10 > width ? -sideOffset : sideOffset) : 0;
                  const tagY = occupied && a.x === b.x ? 0 : r + 12 * (r / 24);
                  return (
                    <g
                      key={`arr_${eid}`}
                      transform={`translate(${origin.x}, ${origin.y})`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onEdgeClick?.(e);
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          onEdgeClick?.(e);
                        }
                      }}
                      tabIndex={0}
                      className="jx-route-arrow"
                      style={{ cursor: 'pointer' }}
                      role="button"
                      aria-label={`${map.stations[to]?.code ?? to} 쪽으로 · ${tag.text}`}
                    >
                      <line pointerEvents="none" x1={a.x - origin.x} y1={a.y - origin.y} x2={0} y2={0} stroke={relayBlocked ? '#F87171' : '#38BDF8'} strokeWidth={16} strokeLinecap="round" opacity={0.35} />
                      <circle r={r} fill="#FFFFFF" stroke={relayBlocked ? '#C52F22' : '#2563EB'} strokeWidth={3.2} filter={`url(#${idTokenShadow})`} />
                      <g transform={`rotate(${deg}) scale(${r / 24})`}>
                        <path d="M -9 0 L 8 0 M 1 -7 L 8 0 L 1 7" fill="none" stroke={relayBlocked ? '#C52F22' : '#1D4ED8'} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
                      </g>
                      <g transform={`translate(${tagX}, ${tagY}) scale(${r / 24})`}>
                        <rect x={-tagW / 2} y={-10} width={tagW} height={20} rx={10} fill={tag.fill} stroke="#FFFFFF" strokeWidth={1.5} />
                        <text y={4.5} textAnchor="middle" fontSize={12} fontWeight={900} fill={tag.ink}>
                          {tag.text}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </g>
            )}

            {/* 12. 확대해서 목적지가 화면 밖이면 가장자리에 목적지 방향 화살표를 띄운다 */}
            {destArrow && (
              <g pointerEvents="none" transform={`translate(${destArrow.x}, ${destArrow.y})`} className="jx-dest-arrow">
                <g transform={`scale(${ui})`}>
                  <g transform={`rotate(${destArrow.deg})`}>
                    <polygon points="22,0 6,-12 6,12" fill="#C48417" stroke="#FFFFFF" strokeWidth={2} />
                  </g>
                  <rect x={-44} y={-15} width={58} height={30} rx={15} fill="#1B2632" stroke="#E0A42E" strokeWidth={2} transform={`translate(${destArrow.lx}, ${destArrow.ly})`} />
                  <text x={-15 + destArrow.lx} y={5.5 + destArrow.ly} textAnchor="middle" fontSize={14} fontWeight={900} fill="#FCE49C" fontFamily="var(--font-mono)">
                    {destArrow.label}
                  </text>
                </g>
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};
