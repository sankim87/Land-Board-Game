import { routeChoices } from './routeChoices.js';
import type { PublicBoardView } from '@junction/shared/types';
export function RelayMarkers({
  board,
  posOf,
  mine,
}: {
  board: PublicBoardView;
  posOf: (id: string) => { x: number; y: number };
  mine?: string | null;
}) {
  const r = board.relay!;
  const team = r.teams.find((t) => t.id === mine);
  const { direct, detour } = routeChoices(board, mine);
  const groups = r.red.length ? [r.red] : r.options;
  return (
    <g pointerEvents="none" fontWeight="900" textAnchor="middle">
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
      {groups.map((ids, i) =>
        ids.map((id) => {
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
                  {r.red.length ? (!occupied ? '★' : free ? '✓' : '−1') : i ? 'B' : 'A'}
                </text>
              </g>
            </g>
          );
        }),
      )}
      {(team?.goals ?? [...r.inner, ...r.outer]).map((id) => {
        const p = posOf(id),
          claimed = r.claimed.includes(id),
          occupied = board.trains.some((t) => t.stationId === id);
        return (
          <g key={id} transform={'translate(' + p.x + ' ' + (p.y - (occupied ? 39 : 0)) + ')'}>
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
              {board.map.stations[id].code}·{(claimed ? 3 : 5) - Number(!!team?.pending)}
            </text>
          </g>
        );
      })}
    </g>
  );
}
