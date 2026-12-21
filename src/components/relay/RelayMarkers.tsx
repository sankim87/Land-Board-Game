import { useHops } from './useHops';
import { TurnMarkers } from './TurnMarkers.js';
import { STAR_POINTS } from '@junction/shared/relayRoutes';
import { WORK_TOLL } from '@junction/shared/relayWorks';
import type { RelayPrivate } from '@junction/shared/relay';
import { routeChoices } from './routeChoices.js';
import type { PublicBoardView } from '@junction/shared/types';
type Props = Parameters<typeof DriveMarkers>[0];
export function RelayMarkers(props: Props) {
  return props.board.relay!.turn ? (
    <TurnMarkers board={props.board} posOf={props.posOf} mine={props.mine} me={props.route} />
  ) : (
    <DriveMarkers {...props} />
  );
}
function DriveMarkers({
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
  const works = r.works ?? [];
  const workByStation = new Map(works.map((w) => [w.station, w]));
  const arrowTouches = (id: string) =>
    Boolean(
      current &&
        [...(arrows ?? [])].some((edgeId) => {
          const e = board.map.edges[edgeId];
          return Boolean(e && (e.from === id || e.to === id));
        }),
    );
  const goalIds = route?.destination ? [route.destination] : (team?.goals ?? [...r.inner, ...r.outer]);
  const visibleGoals = goalIds.filter((id) => !arrowTouches(id));
  const goalSet = new Set(visibleGoals);
  const renderWorkPill = (w: (typeof works)[number], yOffset: number) => {
    const owner = board.trains.find((t) => t.id === w.team);
    const own = mine === w.team;
    const paid = !!mine && w.paid.includes(mine);
    const text = own
      ? '🚧 우리'
      : !mine
        ? '🚧 ' + (owner?.numberLabel ?? '') + '호'
        : paid
          ? '🚧 ✓'
          : '🚧 −' + WORK_TOLL;
    return (
      <g transform={`translate(0 ${yOffset})`}>
        <rect
          x={-42}
          y={-12}
          width={84}
          height={24}
          rx={8}
          fill={owner?.color ?? '#1d1d1d'}
          stroke="#ffffff"
          strokeWidth={2.5}
        />
        <text y={5.5} fill={owner?.textOnColor ?? 'white'} fontSize={15}>
          {text}
        </text>
      </g>
    );
  };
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
      {works.map((w) => {
        if (!board.map.stations[w.station]) return null;
        const p = posOf(w.station);
        const occupied = board.trains.some((t) => t.stationId === w.station);
        const standalone = !goalSet.has(w.station) && !arrowTouches(w.station);
        return (
          <g key={'work-' + w.station} className="rl-work-mark" transform={`translate(${p.x} ${p.y})`}>
            <circle r={33} fill="none" stroke="#1d1d1d" strokeWidth={8} />
            <circle r={33} fill="none" stroke="#ff9f1c" strokeWidth={8} strokeDasharray="12 10" />
            {standalone && renderWorkPill(w, occupied ? 34 : 0)}
          </g>
        );
      })}
      {visibleGoals.map((id) => {
        const p = posOf(id),
          claimed = r.claimed.includes(id),
          occupied = board.trains.some((t) => t.stationId === id),
          work = workByStation.get(id),
          toll = mine && work && work.team !== mine && !work.paid.includes(mine) ? WORK_TOLL : 0,
          pts = Math.max(0, (claimed ? 3 : 5) - Number(!!team?.pending) - toll + (route?.star ? STAR_POINTS : 0));
        const topRowClip = Boolean(route && p.y < 115);
        const plaqueY = work
          ? occupied
            ? -38
            : -11
          : occupied
            ? topRowClip
              ? 38
              : -38
            : 0;
        const plaqueH = work && !occupied ? 34 : 40;
        const plaqueRx = work && !occupied ? 10 : 12;
        const textY = work && !occupied ? 7 : 8;
        return (
          <g key={id} transform={`translate(${p.x} ${p.y})`}>
            <g transform={`translate(0 ${plaqueY})`}>
              {route && (
                <path
                  d={
                    work && !occupied
                      ? 'M-27 -16 V-50 H20 L8 -38 L20 -26 H-27'
                      : 'M-27 -19 V-58 H22 L10 -44 L22 -30 H-27'
                  }
                  fill="#ffc43d"
                  stroke="#183c49"
                  strokeWidth={4}
                />
              )}
              <rect
                x={-42}
                y={-plaqueH / 2}
                width={84}
                height={plaqueH}
                rx={plaqueRx}
                fill={claimed ? '#9aebd7' : '#ffcc54'}
                stroke="#183c49"
                strokeWidth={3}
              />
              <text fontSize={work && !occupied ? 22 : 24} y={textY} fill="#112f40">
                {board.map.stations[id].code}·{pts}
              </text>
            </g>
            {work && renderWorkPill(work, occupied ? 34 : 17)}
          </g>
        );
      })}
    </g>
  );
}
