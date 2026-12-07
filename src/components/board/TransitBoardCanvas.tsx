import React, { useMemo } from 'react';
import type {
  PublicBoardView,
  PublicPosting,
  RailEdge,
} from '../../../games/junction/shared/types.js';

interface TransitBoardCanvasProps {
  board: PublicBoardView;
  highlightTrainId?: string | null;
  selectedEdgeId?: string | null;
  draftRouteEdgeIds?: string[];
  buildableEdgeIds?: Set<string>;
  selectedBuildEdgeId?: string | null;
  compact?: boolean;
  onEdgeClick?: (edge: RailEdge) => void;
  onPostingClick?: (posting: PublicPosting) => void;
}

/**
 * B2-v1.4 Modern Transit Map — Razor-sharp SVG Architectural Board
 * - High-contrast #475569 public double rails (4.22:1 over river #9AC7E8!)
 * - Fixed owner color + owner plaque (`12호 소유`) on private rails & bridges
 * - Per-train pass/stop tags (`07 ✓ 통과`, `09 ✕ 대기`) — NEVER turning whole bridge green
 * - Round-aware Plaza surround badges (`다음 운행 무료` R1-4 / `이번 운행 무료` R5)
 * - STRICTLY ZERO private prices or coin amounts rendered on this board!
 */
export const TransitBoardCanvas: React.FC<TransitBoardCanvasProps> = ({
  board,
  highlightTrainId,
  selectedEdgeId,
  draftRouteEdgeIds = [],
  buildableEdgeIds,
  selectedBuildEdgeId,
  compact = false,
  onEdgeClick,
  onPostingClick,
}) => {
  const { map, trains, publicPostings, hotspotActive, hotspotEdgeIds, lastResolution, phase } = board;

  const cell = compact ? 74 : 88;
  const padX = compact ? 54 : 68;
  const padY = compact ? 48 : 60;
  const width = padX * 2 + (map.cols - 1) * cell;
  const height = padY * 2 + (map.rows - 1) * cell;

  const posOf = (stationId: string) => {
    const s = map.stations[stationId];
    return {
      x: padX + (s?.col ?? 0) * cell,
      y: padY + (s?.row ?? 0) * cell,
    };
  };

  const trainById = useMemo(() => {
    const m = new Map(trains.map((t) => [t.id, t]));
    return m;
  }, [trains]);

  const draftRouteSet = useMemo(() => new Set(draftRouteEdgeIds), [draftRouteEdgeIds]);
  const hotspotSet = useMemo(() => new Set(hotspotEdgeIds), [hotspotEdgeIds]);

  // Group trains at same station so overlapping tokens fan out cleanly
  const trainsByStation = useMemo(() => {
    const m = new Map<string, typeof trains>();
    for (const t of trains) {
      const list = m.get(t.stationId) ?? [];
      list.push(t);
      m.set(t.stationId, list);
    }
    return m;
  }, [trains]);

  // Group public postings by edge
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
  const riverHalfW = cell * 0.34;
  const riverPath = `
    M ${riverCenterX - riverHalfW + 8} 0
    C ${riverCenterX - riverHalfW - 14} ${height * 0.28},
      ${riverCenterX - riverHalfW + 16} ${height * 0.65},
      ${riverCenterX - riverHalfW - 10} ${height}
    L ${riverCenterX + riverHalfW + 14} ${height}
    C ${riverCenterX + riverHalfW + 24} ${height * 0.65},
      ${riverCenterX + riverHalfW - 8} ${height * 0.28},
      ${riverCenterX + riverHalfW + 16} 0
    Z
  `;

  const highlightedTrain = highlightTrainId ? trainById.get(highlightTrainId) : null;
  const destPos = highlightedTrain ? posOf(highlightedTrain.currentDestinationId) : null;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        padding: compact ? 4 : 12,
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: '100%',
          height: '100%',
          maxHeight: compact ? 340 : 'calc(100vh - 24px)',
          borderRadius: compact ? 14 : 18,
          background: '#F6F4EC',
          boxShadow: 'inset 0 0 0 1px #E2DCD0',
          userSelect: 'none',
        }}
        role="img"
        aria-label="분기점 도시 철도 지도"
      >
        <defs>
          <filter id="softGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="tokenShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2.5" stdDeviation="2.2" floodColor="#0F172A" floodOpacity="0.24" />
          </filter>
        </defs>

        {/* 1. ARCHITECTURAL CITY BACKDROP (Low-saturation so tracks pop!) */}
        <rect x="0" y="0" width={width} height={height} fill="#F6F4EC" />

        {/* Subtle Park & Eco Districts */}
        <rect
          x={padX - 24}
          y={padY + (map.rows - 2.3) * cell}
          width={cell * 2.1}
          height={cell * 2.0}
          rx={18}
          fill="#DCE9D5"
          opacity={0.75}
        />
        <rect
          x={padX + 0.3 * cell}
          y={padY - 22}
          width={cell * 2.2}
          height={cell * 1.4}
          rx={16}
          fill="#E4ECDC"
          opacity={0.65}
        />

        {/* Subtle architectural city blocks inside non-plaza cells */}
        {Array.from({ length: map.rows - 1 }).map((_, r) =>
          Array.from({ length: map.cols - 1 }).map((__, c) => {
            if (c === map.riverAfterCol) return null;
            const isPlaza = map.plazas.some((p) => p.row === r && p.col === c);
            if (isPlaza) return null;
            if ((r + c) % 3 !== 0) return null;
            const bx = padX + c * cell + cell * 0.22;
            const by = padY + r * cell + cell * 0.22;
            return (
              <g key={`blk_${r}_${c}`} opacity={0.65}>
                <rect
                  x={bx}
                  y={by}
                  width={cell * 0.32}
                  height={cell * 0.26}
                  rx={4}
                  fill="#E7E2D5"
                  stroke="#D7D0BE"
                  strokeWidth={1}
                />
                <rect
                  x={bx + cell * 0.36}
                  y={by + cell * 0.14}
                  width={cell * 0.22}
                  height={cell * 0.34}
                  rx={4}
                  fill="#ECE7DC"
                  stroke="#D7D0BE"
                  strokeWidth={1}
                />
              </g>
            );
          }),
        )}

        {/* 2. SKY-BLUE RIVER & HARBOR WATERFRONT */}
        <path d={riverPath} fill="#9AC7E8" stroke="#7FB3D9" strokeWidth={2.5} />
        {/* Gentle river flow lines */}
        <path
          d={`M ${riverCenterX - 4} 24 Q ${riverCenterX + 8} ${height * 0.35}, ${riverCenterX - 6} ${height * 0.72} T ${riverCenterX + 4} ${height - 20}`}
          fill="none"
          stroke="#CBE3F5"
          strokeWidth={2.2}
          strokeDasharray="10 14"
          strokeLinecap="round"
        />

        {/* 3. PLAZA BLOCKS (광장 포위 구역 — round-aware badge!) */}
        {map.plazas.map((plaza) => {
          const px = padX + plaza.col * cell + 8;
          const py = padY + plaza.row * cell + 8;
          const pw = cell - 16;
          const ph = cell - 16;
          const builtCount = plaza.edgeIds.filter((eid) => map.edges[eid]?.kind !== 'candidate').length;
          const isSurrounded = plaza.surroundedRound !== null;
          const isFreeNow = plaza.freeActiveRound === board.round;
          const isFreeNext = plaza.freeActiveRound === board.round + 1;

          return (
            <g key={plaza.id}>
              <rect
                x={px}
                y={py}
                width={pw}
                height={ph}
                rx={12}
                fill={isSurrounded ? '#FEF9C3' : '#F4F7EE'}
                stroke={isSurrounded || builtCount === 3 ? '#EAB308' : '#CBD5E1'}
                strokeWidth={isSurrounded ? 3 : builtCount === 3 ? 2.4 : 1.5}
                strokeDasharray={isSurrounded ? 'none' : '6 4'}
                filter={isSurrounded ? 'url(#softGlow)' : undefined}
              />
              {/* Fountain Icon in Center of Plaza */}
              <circle
                cx={px + pw / 2}
                cy={py + ph / 2 - 4}
                r={compact ? 11 : 14}
                fill="#E0F2FE"
                stroke="#0284C7"
                strokeWidth={1.8}
              />
              <circle cx={px + pw / 2} cy={py + ph / 2 - 4} r={compact ? 5 : 6.5} fill="#7DD3FC" />
              {/* Progress or Surround Badge */}
              {isSurrounded ? (
                <g>
                  <rect
                    x={px - 6}
                    y={py + ph - 16}
                    width={pw + 12}
                    height={19}
                    rx={9.5}
                    fill="#FEF08A"
                    stroke="#CA8A04"
                    strokeWidth={1.4}
                  />
                  <text
                    x={px + pw / 2}
                    y={py + ph - 3}
                    textAnchor="middle"
                    fontSize={compact ? 9 : 10}
                    fontWeight={800}
                    fill="#713F12"
                  >
                    {isFreeNow
                      ? '이번 운행 무료'
                      : isFreeNext
                        ? '다음 운행 무료'
                        : '포위 완료'}
                  </text>
                </g>
              ) : (
                <text
                  x={px + pw / 2}
                  y={py + ph - 4}
                  textAnchor="middle"
                  fontSize={compact ? 9 : 10}
                  fontWeight={700}
                  fill={builtCount === 3 ? '#B45309' : '#64748B'}
                >
                  광장 {builtCount}/4
                </text>
              )}
            </g>
          );
        })}

        {/* 4. RAIL EDGES (Candidate / High-Contrast Public / Vivid Private + Fixed Bridges) */}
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
              onClick={() => onEdgeClick?.(edge)}
              style={{ cursor: onEdgeClick ? 'pointer' : 'default' }}
            >
              {/* Invisible wide hit-area for effortless mobile tapping */}
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="transparent"
                strokeWidth={24}
              />

              {/* 30-Second Hotspot Amber Spotlight Glow */}
              {isHotspot && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#F59E0B"
                  strokeWidth={22}
                  strokeLinecap="round"
                  opacity={0.34}
                  className="fx-hotspot-pulse"
                />
              )}

              {/* Architectural Stone Bridge Backdrop */}
              {edge.isBridge && (
                <g>
                  <rect
                    x={mx - cell * 0.36}
                    y={my - 14}
                    width={cell * 0.72}
                    height={28}
                    rx={8}
                    fill="#EFE9DB"
                    stroke="#78716C"
                    strokeWidth={2}
                  />
                  {/* Bridge name banner */}
                  {edge.bridgeName && (
                    <g>
                      <rect
                        x={mx - 36}
                        y={my - 32}
                        width={72}
                        height={18}
                        rx={9}
                        fill="#FFFFFF"
                        stroke="#475569"
                        strokeWidth={1.3}
                      />
                      <text
                        x={mx}
                        y={my - 19.5}
                        textAnchor="middle"
                        fontSize={compact ? 9.5 : 10.5}
                        fontWeight={800}
                        fill="#1E293B"
                      >
                        {edge.bridgeName}
                      </text>
                    </g>
                  )}
                </g>
              )}

              {/* CANDIDATE EDGE (Unbuilt) */}
              {edge.kind === 'candidate' && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isSelectedBuild ? '#047857' : isBuildable ? '#64748B' : '#CBD5E1'}
                  strokeWidth={isSelectedBuild ? 6 : isBuildable ? 4 : 2.5}
                  strokeDasharray={isSelectedBuild ? 'none' : '5 5'}
                  strokeLinecap="round"
                />
              )}

              {/* FREE PUBLIC DOUBLE RAIL — High-contrast #475569 outer stroke (4.22:1 over river!) */}
              {edge.kind === 'public' && (
                <g>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#475569"
                    strokeWidth={9}
                    strokeLinecap="round"
                  />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#E2E8F0"
                    strokeWidth={4.2}
                    strokeLinecap="round"
                  />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#475569"
                    strokeWidth={5.5}
                    strokeDasharray="2 7"
                  />
                </g>
              )}

              {/* PRIVATE RAIL (Pass Required) — Fixed Owner Color & Fixed Owner Plaque! */}
              {edge.kind === 'private' && owner && (
                <g>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#FFFFFF"
                    strokeWidth={11.5}
                    strokeLinecap="round"
                  />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={owner.color}
                    strokeWidth={7.5}
                    strokeLinecap="round"
                  />
                  {/* Fixed owner badge (e.g., 12호 소유 on bridges, #12 on regular tracks) */}
                  <g>
                    <rect
                      x={mx - (edge.isBridge ? 28 : 16)}
                      y={edge.isBridge ? my + 12 : my - 9}
                      width={edge.isBridge ? 56 : 32}
                      height={17}
                      rx={8.5}
                      fill={edge.isBridge ? '#FEF3C7' : owner.color}
                      stroke={edge.isBridge ? owner.color : '#FFFFFF'}
                      strokeWidth={1.6}
                    />
                    <text
                      x={mx}
                      y={edge.isBridge ? my + 24 : my + 3}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={800}
                      fill={edge.isBridge ? '#1E293B' : owner.textOnColor}
                    >
                      {edge.isBridge ? `${owner.numberLabel}호 소유` : `#${owner.numberLabel}`}
                    </text>
                  </g>
                </g>
              )}

              {/* Student Draft Route Overlay */}
              {isDraftRoute && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#0EA5E9"
                  strokeWidth={4}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
              )}

              {/* Selected Edge Ring */}
              {isSelected && (
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#1E293B"
                  strokeWidth={13}
                  strokeLinecap="round"
                  opacity={0.22}
                />
              )}

              {/* Selected Build Hammer Marker */}
              {isSelectedBuild && (
                <g transform={`translate(${mx}, ${my})`}>
                  <circle r={11} fill="#047857" stroke="#fff" strokeWidth={2} />
                  <text y={4} textAnchor="middle" fontSize={11} fontWeight={900} fill="#fff">
                    +
                  </text>
                </g>
              )}

              {/* Public Posting Callout Tag (voluntarily broadcast by players) */}
              {!isSelectedBuild && (postingsByEdge.get(edge.id)?.length ?? 0) > 0 && (
                <g
                  transform={`translate(${mx + (isHoriz ? 0 : 28)}, ${my + (edge.isBridge ? 36 : isHoriz ? -18 : 0)})`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const first = postingsByEdge.get(edge.id)?.[0];
                    if (first) onPostingClick?.(first);
                  }}
                  style={{ cursor: onPostingClick ? 'pointer' : 'default' }}
                >
                  <rect
                    x={-38}
                    y={-10}
                    width={76}
                    height={20}
                    rx={10}
                    fill="#FEF3C7"
                    stroke="#D97706"
                    strokeWidth={1.6}
                    filter="url(#tokenShadow)"
                  />
                  <text y={3.5} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="#78350F">
                    공개 요청 {postingsByEdge.get(edge.id)![0].price}C
                    {(postingsByEdge.get(edge.id)?.length ?? 0) > 1
                      ? ` +${postingsByEdge.get(edge.id)!.length - 1}`
                      : ''}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* 5. RESOLVE PHASE: TRAIN MOTION TRAILS & PER-TRAIN PASS/STOP BADGES */}
        {phase === 'RESOLVE' && lastResolution && (
          <g>
            {lastResolution.movements.map((mov) => {
              const train = trainById.get(mov.trainId);
              if (!train) return null;
              return (
                <g key={`mov_${mov.trainId}`}>
                  {mov.steps.map((step, sIdx) => {
                    const p1 = posOf(step.fromStationId);
                    const p2 = posOf(step.toStationId);
                    const mx = (p1.x + p2.x) / 2;
                    const my = (p1.y + p2.y) / 2;
                    const offsetY = (sIdx % 2 === 0 ? -1 : 1) * 20;

                    if (step.outcome === 'blocked') {
                      // Draw crisp red stop bar & per-train `09 ✕ 대기` tag!
                      const bx = p1.x + (p2.x - p1.x) * 0.25;
                      const by = p1.y + (p2.y - p1.y) * 0.25;
                      return (
                        <g key={`blk_${mov.trainId}_${sIdx}`}>
                          <line
                            x1={bx - 8}
                            y1={by - 8}
                            x2={bx + 8}
                            y2={by + 8}
                            stroke="#E11D48"
                            strokeWidth={3.5}
                            strokeLinecap="round"
                          />
                          <line
                            x1={bx + 8}
                            y1={by - 8}
                            x2={bx - 8}
                            y2={by + 8}
                            stroke="#E11D48"
                            strokeWidth={3.5}
                            strokeLinecap="round"
                          />
                          <g transform={`translate(${bx}, ${by + 20})`}>
                            <rect
                              x={-32}
                              y={-10}
                              width={64}
                              height={20}
                              rx={10}
                              fill="#E11D48"
                              stroke="#FFFFFF"
                              strokeWidth={1.5}
                              filter="url(#tokenShadow)"
                            />
                            <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#FFFFFF">
                              {step.badgeText ?? `${train.numberLabel} ✕ 대기`}
                            </text>
                          </g>
                        </g>
                      );
                    }

                    return (
                      <g key={`st_${mov.trainId}_${sIdx}`}>
                        {/* Sleek colored motion trail */}
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={train.color}
                          strokeWidth={4}
                          strokeDasharray="8 5"
                          opacity={0.75}
                        />
                        {/* Per-train `07 ✓ 통과` or `07 ✓ 무료` tag on other-owned crossings */}
                        {(step.outcome === 'pass_ok' || step.outcome === 'plaza_free_ok') && (
                          <g transform={`translate(${mx}, ${my + offsetY})`}>
                            <rect
                              x={-32}
                              y={-10}
                              width={64}
                              height={20}
                              rx={10}
                              fill="#047857"
                              stroke="#FFFFFF"
                              strokeWidth={1.5}
                              filter="url(#tokenShadow)"
                            />
                            <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#FFFFFF">
                              {step.badgeText ?? `${train.numberLabel} ✓ 통과`}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Delivery +4점 Golden Ribbon Stamp */}
                  {mov.delivered && mov.deliveredStationId && (() => {
                    const dp = posOf(mov.deliveredStationId);
                    return (
                      <g transform={`translate(${dp.x}, ${dp.y - 26})`}>
                        <rect
                          x={-34}
                          y={-11}
                          width={68}
                          height={22}
                          rx={11}
                          fill="#F59E0B"
                          stroke="#FFFFFF"
                          strokeWidth={1.8}
                          filter="url(#tokenShadow)"
                        />
                        <text y={4} textAnchor="middle" fontSize={10.5} fontWeight={900} fill="#1E293B">
                          {train.numberLabel}호 +4점!
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })}
          </g>
        )}

        {/* 6. STATIONS & NAMED CITY LANDMARKS */}
        {Object.values(map.stations).map((st) => {
          const { x, y } = posOf(st.id);
          const isHighlightedDest = destPos && highlightedTrain?.currentDestinationId === st.id;
          return (
            <g key={st.id}>
              {isHighlightedDest && (
                <circle
                  cx={x}
                  cy={y}
                  r={18}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth={3.5}
                  className="fx-hotspot-pulse"
                />
              )}
              <rect
                x={x - 9}
                y={y - 9}
                width={18}
                height={18}
                rx={5}
                fill={isHighlightedDest ? '#FEF3C7' : '#FFFFFF'}
                stroke={isHighlightedDest ? '#D97706' : '#334155'}
                strokeWidth={isHighlightedDest ? 2.6 : 2}
              />
              {!st.name && !compact && (
                <text
                  x={x}
                  y={y + 3.2}
                  textAnchor="middle"
                  fontSize={7.8}
                  fontWeight={700}
                  fill="#64748B"
                >
                  {st.code}
                </text>
              )}
              {st.name && (
                <g transform={`translate(${x}, ${y + 20})`}>
                  <rect
                    x={-Math.max(24, st.name.length * 6.5)}
                    y={-9}
                    width={Math.max(48, st.name.length * 13)}
                    height={18}
                    rx={6}
                    fill="#FFFFFF"
                    stroke="#334155"
                    strokeWidth={1.4}
                  />
                  <text
                    y={3.5}
                    textAnchor="middle"
                    fontSize={compact ? 9.5 : 10.5}
                    fontWeight={800}
                    fill="#1E293B"
                  >
                    {st.name}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* 7. TRAIN LOCOMOTIVE TOKENS */}
        {Array.from(trainsByStation.entries()).map(([stId, stationTrains]) => {
          const base = posOf(stId);
          return stationTrains.map((train, i) => {
            const angle = (i * 2 * Math.PI) / Math.max(1, stationTrains.length);
            const spread = stationTrains.length === 1 ? 0 : 14;
            const tx = base.x + Math.cos(angle) * spread;
            const ty = base.y + Math.sin(angle) * spread - (stationTrains.length === 1 ? 3 : 0);
            const isMine = highlightTrainId === train.id;

            return (
              <g key={train.id} transform={`translate(${tx}, ${ty})`} filter="url(#tokenShadow)">
                {isMine && (
                  <circle r={19} fill="none" stroke={train.color} strokeWidth={2.6} opacity={0.85} />
                )}
                {/* Stylized Locomotive Silhouette */}
                <rect
                  x={-15}
                  y={-11}
                  width={30}
                  height={21}
                  rx={6}
                  fill={train.color}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                {/* Chimney accent */}
                <rect x={6} y={-15} width={6} height={5} rx={1.5} fill={train.darkColor} stroke="#fff" strokeWidth={1.2} />
                <text
                  y={3.5}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={900}
                  fill={train.textOnColor}
                  fontFamily="var(--font-mono)"
                >
                  {train.numberLabel}
                </text>
              </g>
            );
          });
        })}
      </svg>
    </div>
  );
};
