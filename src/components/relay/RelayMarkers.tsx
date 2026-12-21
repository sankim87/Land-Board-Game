import { useHops } from './useHops';
import { STAR_POINTS } from '@junction/shared/relayRoutes';
import type { RelayPrivate } from '@junction/shared/relay';
import { routeChoices } from './routeChoices.js';
import type { PublicBoardView } from '@junction/shared/types';
export function RelayMarkers({
  board,
  posOf,
  mine,
  route,
  arrows,
}: {
  board: PublicBoardView;
  posOf: (id: string) => { x: number; y: number };
  arrows?: Set<string>;
  route?: RelayPrivate;
  mine?: string | null;
}) {
  const hops = useHops(board);
  const r = board.relay!;
  const team = r.teams.find((t) => t.id === mine);
  const { direct, detour } = routeChoices(board, mine, route?.destination);
  const current = board.trains.find((t) => t.id === mine)?.stationId;
  const groups = r.red.length ? [r.red] : r.options;
  return (
    <g pointerEvents="none" fontWeight="900" textAnchor="middle">
      {current && route && (
        <g transform={`translate(${posOf(current).x} ${posOf(current).y})`}>
          <circle r={38} fill="none" stroke="#fff" strokeWidth={10} />
          <circle r={38} fill="none" stroke="#124f66" strokeWidth={5} />
          <g transform="translate(-40 38)">
            <circle r={22} fill="#124f66" stroke="white" strokeWidth={3} />
            <text y={9} fontSize={26} fill="white">
              나
            </text>
          </g>
        </g>
      )}
      {hops.map((h) => {
        const a = posOf(h.from),
          b = posOf(h.at);
        return (
          <line
            key={h.id + h.steps}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={h.color}
            strokeWidth={10}
            strokeDasharray="3 15"
            strokeLinecap="round"
            className="rl-trail"
          />
        );
      })}
      {detour.length > 0 &&
        [direct, detour].map((path, i) =>
          path.map((id) => {
            const edge = board.map.edges[id],
              a = posOf(edge.from),
              b = posOf(edge.to);
            const shared = direct.includes(id) && detour.includes(id);
            if (shared && i) return null;
            return (
              <line
                key={i + id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={shared ? '#28649a' : i ? '#008669' : '#de4d2e'}
                strokeWidth={10}
                strokeDasharray={i ? '13 5' : undefined}
                strokeLinecap="round"
              />
            );
          }),
        )}
      {!route?.star &&
        route?.marks
          ?.filter((id) => !arrows?.has(id))
          .map((id) => {
            const e = board.map.edges[id],
              a = posOf(e.from),
              b = posOf(e.to);
            const overlap = groups.some((g) => g.includes(id));
            const offset = overlap || (route.destination && (current === e.from || current === e.to));
            return (
              <g key={'star-' + id}>
                {!overlap && (
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="#f8b81e"
                    strokeWidth={10}
                    strokeDasharray="9 5"
                  />
                )}
                <g
                  transform={`translate(${(a.x + b.x) / 2 + (offset && a.x === b.x ? 56 : 0)} ${(a.y + b.y) / 2 - (offset && a.y === b.y ? 36 : 0)})`}
                >
                  <circle r={17} fill="#ffc644" stroke="#61360a" strokeWidth={3} />
                  <text y={9} fontSize={26} fill="#452709">
                    ★
                  </text>
                </g>
              </g>
            );
          })}
      {groups.map((ids, i) =>
        ids
          .filter((id) => !arrows?.has(id))
          .map((id) => {
            const edge = board.map.edges[id],
              a = posOf(edge.from),
              b = posOf(edge.to),
              occupied = !!r.owners[id],
              free = team && (team.passed || r.owners[id]?.includes(team.id)),
              fill = r.red.length
                ? !occupied || free
                  ? '#007560'
                  : '#c52f22'
                : i
                  ? '#663dc2'
                  : '#cf361d';
            return (
              <g key={id}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={fill}
                  strokeWidth={13}
                  strokeDasharray="16 5"
                />
                <g transform={'translate(' + (a.x + b.x) / 2 + ' ' + (a.y + b.y) / 2 + ')'}>
                  <circle r={19} fill={fill} stroke="white" strokeWidth={4} />
                  <text y={8} fill="white" fontSize={24}>
                    {r.red.length ? (!occupied ? '○' : free ? '✓' : '−1') : i ? 'B' : 'A'}
                  </text>
                </g>
              </g>
            );
          }),
      )}
      {(r.works ?? []).map((w) => {
        if (!board.map.stations[w.station]) return null;
        const p = posOf(w.station),
          owner = board.trains.find((t) => t.id === w.team),
          own = mine === w.team,
          paid = !!mine && w.paid.includes(mine);
        return (
          <g key={'work-' + w.station} className="rl-work-mark" transform={'translate(' + p.x + ' ' + p.y + ')'}>
            <circle r={46} fill="none" stroke="#1d1d1d" strokeWidth={14} />
            <circle r={46} fill="none" stroke="#ff9f1c" strokeWidth={14} strokeDasharray="14 12" />
            <g transform="translate(44 34)">
              <rect x={-34} y={-20} width={68} height={38} rx={10} fill={owner?.color ?? '#333'} stroke="white" strokeWidth={4} />
              <path d="M-26 10 L-18 -12 L-10 10 Z" fill="#ff9f1c" stroke="#1d1d1d" strokeWidth={2.5} />
              <text x={10} y={8} fill={owner?.textOnColor ?? 'white'} fontSize={21}>
                {own ? '우리' : !mine ? owner?.numberLabel : paid ? '✓' : '−1'}
              </text>
            </g>
          </g>
        );
      })}
      {(route?.destination ? [route.destination] : (team?.goals ?? [...r.inner, ...r.outer])).map(
        (id) => {
          if (
            current &&
            [...(arrows ?? [])].some((edgeId) => {
              const e = board.map.edges[edgeId];
              return Boolean(e && (e.from === id || e.to === id));
            })
          )
            return null;
          const p = posOf(id),
            claimed = r.claimed.includes(id),
            occupied = board.trains.some((t) => t.stationId === id);
          return (
            <g key={id} transform={'translate(' + p.x + ' ' + (p.y - (occupied ? 39 : 0)) + ')'}>
              {route && (
                <path
                  d="M-27 -19 V-58 H22 L10 -44 L22 -30 H-27"
                  fill="#ffc43d"
                  stroke="#183c49"
                  strokeWidth={4}
                />
              )}
              <rect
                x={-42}
                y={-20}
                width={84}
                height={40}
                rx={12}
                fill={claimed ? '#9aebd7' : '#ffcc54'}
                stroke="#183c49"
                strokeWidth={3}
              />
              <text fontSize={24} y={8} fill="#112f40">
                {board.map.stations[id].code}·
                {(claimed ? 3 : 5) - Number(!!team?.pending) + (route?.star ? STAR_POINTS : 0)}
              </text>
            </g>
          );
        },
      )}
    </g>
  );
}
