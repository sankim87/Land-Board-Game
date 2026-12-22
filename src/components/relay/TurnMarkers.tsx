// 턴제 평면 지도 표시: 배송역과 노리는 모둠, 동선, 들를 역, 별길, 바리케이드.
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import { cargoPoints, stationsOn } from '@junction/shared/relayTurns.js';
import type { RelayPrivate } from '@junction/shared/relay.js';
import type { Board } from './RelayParts.js';

type Pos = (id: string) => { x: number; y: number };
/** 같은 선로를 지나는 동선이 겹치지 않도록 옆으로 비켜 그린다. */
export function laneOf(routes: { id: string; route: string[] }[], id: string, edge: string) {
  const here = routes.filter((t) => t.route.includes(edge)).map((t) => t.id);
  return here.indexOf(id) - (here.length - 1) / 2;
}
export function TurnMarkers({
  board: b,
  posOf,
  mine,
  me,
  under,
}: {
  board: Board;
  posOf: Pos;
  mine?: string | null;
  me?: RelayPrivate;
  /** 동선은 열차 번호를 가리지 않도록 열차 아래 층에 따로 그린다. */
  under?: boolean;
}) {
  const r = b.relay!,
    turn = r.turn,
    own = me?.turn,
    watch = r.stage === 'watch';
  const train = (id: string) => b.trains.find((t) => t.id === id);
  const self = mine ? train(mine) : undefined;
  const ends = (edge: string) => {
    const e = b.map.edges[edge];
    return [posOf(e.from), posOf(e.to)] as const;
  };
  const middle = (edge: string) => {
    const [a, c] = ends(edge);
    return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
  };
  const barrier = (
    edge: string,
    teams: string[],
    opts: { faded?: boolean; broken?: boolean; hazard?: boolean } = {},
  ) => {
    const [a, c] = ends(edge),
      m = middle(edge),
      upright = Math.abs(a.x - c.x) < 1,
      owner = train(teams[0]);
    return (
      <g key={'wall-' + edge} transform={`translate(${m.x} ${m.y})`} opacity={opts.faded ? 0.55 : 1}>
        <g
          transform={upright ? undefined : 'rotate(90)'}
          className={opts.broken ? 'tn-wall-broken' : 'tn-wall'}
        >
          <rect
            x={-30}
            y={-10}
            width={60}
            height={20}
            rx={4}
            fill={opts.hazard ? '#ff7a45' : '#ffc43d'}
            stroke="#1d1d1d"
            strokeWidth={3}
          />
          {[-20, -4, 12].map((x) => (
            <path key={x} d={`M${x} 9 L${x + 8} -9 h8 L${x + 8} 9 Z`} fill="#1d1d1d" />
          ))}
        </g>
        {owner && (
          <g transform={upright ? 'translate(0 27)' : 'translate(0 41)'}>
            <rect
              x={-10 - 13 * teams.length}
              y={-12}
              width={20 + 26 * teams.length}
              height={24}
              rx={8}
              fill={owner.color}
              stroke="#fff"
              strokeWidth={2.5}
            />
            <text y={6} fontSize={16} fill={owner.textOnColor}>
              {teams.map((id) => train(id)?.numberLabel).join('·')}호
            </text>
          </g>
        )}
      </g>
    );
  };
  const goals = own
    ? me?.destination
      ? [me.destination, ...(r.stage === 'meet' ? (r.teams.find((t) => t.id === mine)?.goals ?? []) : [])]
      : (r.teams.find((t) => t.id === mine)?.goals ?? [])
    : r.ring;
  const routes = watch ? turn.teams : [];
  const reach = own && r.stage === 'commit' ? Math.max(0, own.coal - (own.payer ? 1 : 0)) : Infinity;
  const stops = self && own?.route.length ? stationsOn(b.map, self.stationId, own.route) : [];
  if (under)
    return (
      <g pointerEvents="none">
        {routes.flatMap((t) =>
          t.route.map((edge, i) => {
            const [a, c] = ends(edge),
              shift = laneOf(routes, t.id, edge) * 9,
              upright = Math.abs(a.x - c.x) < 1,
              dx = upright ? shift : 0,
              dy = upright ? 0 : shift;
            const line = { x1: a.x + dx, y1: a.y + dy, x2: c.x + dx, y2: c.y + dy };
            return (
              <g key={t.id + edge} opacity={(i < t.done ? 0.28 : 1) * (turn.act && turn.act.team !== t.id ? 0.18 : 1)}>
                <line {...line} stroke="#fff" strokeWidth={9} strokeLinecap="round" />
                <line {...line} stroke={train(t.id)?.color} strokeWidth={6} strokeLinecap="round" />
              </g>
            );
          }),
        )}
        {own &&
          !watch &&
          own.route.map((edge, i) => {
            const [a, c] = ends(edge);
            const line = { x1: a.x, y1: a.y, x2: c.x, y2: c.y };
            return (
              <g key={'mine-' + edge}>
                <line {...line} stroke="#fff" strokeWidth={17} strokeLinecap="round" />
                <line
                  {...line}
                  stroke={self?.color}
                  strokeWidth={11}
                  strokeLinecap={i < reach ? 'round' : 'butt'}
                  strokeDasharray={i < reach ? undefined : '7 11'}
                />
              </g>
            );
          })}
      </g>
    );
  return (
    <g pointerEvents="none" fontWeight="900" textAnchor="middle">
      {own?.stars.map((edge) => {
        const m = middle(edge);
        return (
          <g key={'star-' + edge} transform={`translate(${m.x} ${m.y})`}>
            <circle r={20} fill="#ffc644" stroke="#61360a" strokeWidth={3} />
            <text y={9} fontSize={26} fill="#452709">
              ★
            </text>
          </g>
        );
      })}
      {own?.vias.map((id) => {
        const p = posOf(id);
        return (
          <g key={'via-' + id} transform={`translate(${p.x} ${p.y})`}>
            <circle r={20} fill="#fff" stroke={self?.color} strokeWidth={8} />
            <text y={7} fontSize={19} fill="#133344">
              ✓
            </text>
          </g>
        );
      })}
      {own?.signal && !watch && turn.lastBarriers.map((x) => barrier(x.edge, x.teams, { faded: true }))}
      {own?.barrier && !watch && barrier(own.barrier, [mine!])}
      {turn.barriers.map((x) =>
        barrier(x.edge, x.teams, { broken: x.brokenAt !== undefined, hazard: !!x.hazard }),
      )}
      {turn.forecasts?.map(({ edge }) => {
        const m = middle(edge),
          safe = own?.safe === edge;
        return (
          <g key={'forecast-' + edge} transform={`translate(${m.x} ${m.y})`}>
            <path
              d="M0 -25 L27 20 H-27 Z"
              fill={safe ? '#9aebd7' : '#ffc83d'}
              stroke="#3a2500"
              strokeWidth={4}
              strokeLinejoin="round"
            />
            <text y={14} fontSize={26} fill="#3a2500">
              {safe ? '✓' : '!'}
            </text>
          </g>
        );
      })}
      {watch &&
        turn.events.map((ev) => {
          const p = ev.kind === 'deliver' ? posOf(ev.station) : middle(ev.edge);
          const text = ev.kind === 'deliver' ? '+' + ev.points : ev.kind === 'break' ? '−2칸' : '멈춤';
          return (
            <g key={ev.team + ev.kind} transform={`translate(${p.x} ${p.y - 46})`} className="tn-burst">
              <rect
                x={-44}
                y={-22}
                width={88}
                height={40}
                rx={20}
                fill={ev.kind === 'deliver' ? '#00695c' : '#c52f22'}
                stroke="#fff"
                strokeWidth={4}
              />
              <text y={7} fontSize={25} fill="#fff">
                {text}
              </text>
            </g>
          );
        })}
      {self && own && (
        <circle
          cx={posOf(self.stationId).x}
          cy={posOf(self.stationId).y}
          r={38}
          fill="none"
          stroke={self.color}
          strokeWidth={6}
        />
      )}
      {reach < Infinity && reach > 0 && reach < stops.length - 1 && (
        <g transform={`translate(${posOf(stops[reach]).x} ${posOf(stops[reach]).y})`}>
          <rect x={-46} y={-52} width={92} height={32} rx={10} fill="#133344" stroke="#fff" strokeWidth={3} />
          <text y={-29} fontSize={19} fill="#fff">
            여기까지
          </text>
          <circle r={14} fill="#133344" stroke="#fff" strokeWidth={4} />
        </g>
      )}
      {[...new Set(goals)].map((id) => {
        const p = posOf(id),
          claimed = r.claimed.includes(id),
          chosen = !own || me?.destination === id,
          aim = turn.teams.filter((t) => t.destination === id && t.id !== mine),
          occupied = b.trains.some((t) => t.stationId === id),
          pts = cargoPoints(turn.cargo, id, !claimed) + (me?.star && chosen ? STAR_POINTS : 0);
        return (
          <g
            key={'goal-' + id}
            transform={`translate(${p.x} ${p.y + (occupied ? -40 : 0)})`}
            opacity={chosen || !me?.destination ? 1 : 0.6}
          >
            {own && chosen && (
              <path
                d="M-27 -19 V-56 H22 L10 -43 L22 -30 H-27"
                fill="#ffc43d"
                stroke="#183c49"
                strokeWidth={4}
              />
            )}
            <rect
              x={-44}
              y={-20}
              width={88}
              height={40}
              rx={12}
              fill={claimed ? '#9aebd7' : '#ffcc54'}
              stroke="#183c49"
              strokeWidth={3}
            />
            <text y={8} fontSize={24} fill="#112f40">
              {b.map.stations[id].code}·{pts}
            </text>
            {!watch &&
              aim.map((t, i) => (
                <g key={t.id} transform={`translate(${(i - (aim.length - 1) / 2) * 25} 33)`}>
                  <circle r={13} fill={train(t.id)?.color} stroke="#fff" strokeWidth={3} />
                  <text y={5.5} fontSize={15} fill={train(t.id)?.textOnColor}>
                    {train(t.id)?.numberLabel.replace(/^0/, '')}
                  </text>
                </g>
              ))}
          </g>
        );
      })}
    </g>
  );
}
