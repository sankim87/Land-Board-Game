// 관람 자막: 지금 장면 모둠의 상황판, 사건 자막, 이번 턴 결과표.
import { useLayoutEffect, useReducer, useRef } from 'react';
import { BLOCK_POINTS, BREAK_COST, HAZARDS, type HazardKind, type TurnAct } from '@junction/shared/relayTurns.js';
import { actStatus, raceStatus } from '../board/actScene.js';
import { competitionRank } from './RelayStage.js';
import './turn-show.css';
import { code, Tag, type Board } from './RelayParts.js';

/** 장면이 시작된 뒤 지난 초. 상황판이 바뀌는 순간에만 다시 그린다. acts는 함께 시작하는 장면들이다. */
function useActTime(b: Board, acts: TurnAct[]) {
  const [act] = acts;
  const { clock } = b.relay!.turn;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const got = useRef({ clock: -1, at: 0, paused: false });
  const paused = b.paused;
  const read = () =>
    Math.max(0, clock - act.start + (paused || got.current.paused || got.current.clock !== clock
      ? 0 : Math.min(1, (performance.now() - got.current.at) / 1000)));
  useLayoutEffect(() => {
    got.current = { clock, paused, at: performance.now() };
  }, [clock, paused, act.team, act.start]);
  useLayoutEffect(() => {
    if (paused) return;
    const key = () => JSON.stringify(acts.map((x) => actStatus(x, read())));
    let last = key();
    const timer = setInterval(() => {
      const next = key();
      if (next !== last) redraw();
      last = next;
    }, 80);
    return () => clearInterval(timer);
  }, [act.team, act.start, clock, paused]);
  return read();
}
const Tags = ({ b, ids }: { b: Board; ids: string[] }) => (
  <>
    {ids.map((id) => (
      <Tag key={id} b={b} id={id} />
    ))}
  </>
);
/** 길을 막은 것의 이름: 사고, 바리케이드, 또는 둘 다 */
const Cause = ({ b, by }: { b: Board; by: { owners: string[]; hazard?: HazardKind } }) => (
  <>
    {by.hazard && HAZARDS[by.hazard]}
    {by.hazard && by.owners.length > 0 && ' · '}
    {by.owners.length > 0 && (
      <>
        <Tags b={b} ids={by.owners} /> 바리케이드
      </>
    )}
  </>
);
const pips = (n: number, className: string) =>
  Array.from({ length: Math.max(0, n) }, (_, i) => <i key={className + i} className={className} />);

/** 모둠원 이름. 기적을 울린 학생은 노랗게 켜진다. */
const Crew = ({ names, blown }: { names: string[]; blown: string[] }) => (
  <span>
    {names.map((name, i) => (
      <span key={i} className={blown.includes(name) ? 'is-blown' : ''}>
        {i > 0 && ' · '}
        {name}
      </span>
    ))}
  </span>
);

/** 첫 턴: 모든 열차가 함께 달리는 동안의 상황판과 자막 */
export function RacePanel({ b, race }: { b: Board; race: TurnAct[] }) {
  const turn = b.relay!.turn;
  const t = useActTime(b, race);
  const { crash, over, far, best } = raceStatus(race, t);
  const arrived = race.flatMap((act) => act.steps.flatMap((x) => (x.kind === 'deliver' && x.at <= t && t < x.at + 2.5 ? [{ act, x }] : [])));
  const caption = () => {
    if (over)
      return {
        tone: 'is-first',
        key: 'over',
        body: !best.length ? (
          '석탄이 없어 모두 쉬어요'
        ) : (
          <>
            가장 멀리 간 열차 <Tags b={b} ids={best.map((a) => a.team)} />
            <small>
              {best.length === 1
                ? best[0].distance + '칸 중 ' + far + '칸 전진! ' + (best[0].distance > far ? '다음 턴에 ' + (best[0].distance - far) + '칸 남았어요' : '목적지에 도착했어요')
                : far + '칸씩 전진했어요'}
            </small>
          </>
        ),
      };
    if (crash.length) {
      const { step } = crash[0];
      return {
        tone: 'is-break',
        key: step.edge,
        body: (
          <>
            <Tags b={b} ids={crash.map((c) => c.act.team)} /> {step.hazard ? '⚠' : '🚧'} <Cause b={b} by={step} />!{' '}
            <b>{crash.every((c) => c.step.kind === 'stop') ? '멈춤' : '석탄 −' + BREAK_COST + '칸'}</b>
            {step.owners.length > 0 && crash.some((c) => c.step.kind === 'break') && (
              <small>
                낸 석탄은 <Tags b={b} ids={step.owners} />가 받아요
              </small>
            )}
          </>
        ),
      };
    }
    if (arrived.length)
      return {
        tone: 'is-deliver',
        key: 'in' + arrived[0].act.team,
        body: arrived.map(({ act, x }) => (
          <span key={act.team}>
            <Tag b={b} id={act.team} /> {code(b, x.station)} {x.first ? '첫 도착!' : '도착!'} <b>+{x.points}점</b>{' '}
          </span>
        )),
      };
    return t < 2 ? { tone: 'is-short', key: 'go', body: '첫 턴! 모두 함께 출발해요' } : null;
  };
  const line = caption();
  return (
    <>
      <section className="tn-race" aria-label="열차별 이동">
        {race.map((act) => {
          const s = actStatus(act, t);
          const left = act.distance - s.done;
          const lead = over && best.includes(act);
          const blown = turn.whistles.filter((w) => w.team === act.team).map((w) => w.name);
          const crew = b.relay!.teams.find((x) => x.id === act.team)!;
          return (
            <div key={act.team} className={lead ? 'is-best' : ''} style={{ ['--team' as string]: b.trains.find((x) => x.id === act.team)!.color }}>
              <p>
                <Tag b={b} id={act.team} />
                {/* 자리가 좁으므로 기적을 울린 학생이 있으면 그 이름만 쓴다. */}
                {blown.length ? <span className="is-blown">빵! {blown.join(' · ')}</span> : <Crew names={crew.miners} blown={[]} />}
                <b>{left > 0 ? left + '칸 남음' : '도착!'}</b>
              </p>
              <div className="tn-way" role="img" aria-label={act.distance + '칸 중 ' + s.done + '칸 이동'}>
                {pips(s.done, 'is-done')}
                {pips(left, '')}
                <em>⚑</em>
              </div>
            </div>
          );
        })}
      </section>
      {line && (
        <div className={'tn-line-up ' + line.tone} role="status" key={line.key}>
          <p>{line.body}</p>
        </div>
      )}
    </>
  );
}

export function ActPanel({ b, act }: { b: Board; act: TurnAct }) {
  const turn = b.relay!.turn;
  const s = actStatus(act, useActTime(b, [act]));
  const train = b.trains.find((t) => t.id === act.team)!;
  const crew = b.relay!.teams.find((t) => t.id === act.team)!;
  const goal = act.goal ? code(b, act.goal) : '';
  const left = act.distance - s.done;
  const lost = Math.max(0, ...act.steps.map((x) => (x.kind === 'break' || x.kind === 'stop' ? x.lost : 0)));
  const arrival = act.steps.find((x) => x.kind === 'deliver');
  const credited = turn.log.some((ev) => ev.team === act.team && ev.kind === 'deliver');
  const score = train.score + (!credited && arrival?.kind === 'deliver' ? arrival.points : 0);
  const caption = () => {
    if (s.phase === 'end') {
      if (arrival?.kind === 'deliver')
        return {
          tone: arrival.first ? 'is-first' : 'is-deliver',
          body: (
            <>
              {goal} {arrival.first ? '첫 도착!' : '도착!'} <b>+{arrival.points}점</b>
              {arrival.star && <small>★길 보너스 포함</small>}
              {lost > 0 && <small>막히지 않았다면 {lost}점을 더 얻었어요</small>}
            </>
          ),
        };
      const stop = act.steps.at(-1);
      return {
        tone: 'is-short',
        body: (
          <>
            {stop?.kind === 'stop' ? (
              <>
                <Cause b={b} by={stop} /> 때문에 막혔어요
              </>
            ) : act.steps.length ? (
              <>
                {act.distance}칸 중 <b>{s.done}칸 전진!</b>
              </>
            ) : (
              '석탄이 없어 쉬어요'
            )}
            <small>
              {goal}까지 {left}칸 남음{lost > 0 && ' · 막히지 않았다면 +' + lost + '점'}
            </small>
          </>
        ),
      };
    }
    if (s.now?.kind === 'break')
      return {
        tone: 'is-break',
        body: (
          <>
            {s.now.hazard ? '⚠' : '🚧'} <Cause b={b} by={s.now} />! <b>석탄 −{BREAK_COST}칸</b>
            {s.now.owners.length > 0 && (
              <small>
                낸 석탄은 <Tags b={b} ids={s.now.owners} />가 받아요
                {s.now.scorers && (
                  <>
                    {' · '}앞선 열차를 막아 <Tags b={b} ids={s.now.scorers} /> <b>+{BLOCK_POINTS}점</b>
                  </>
                )}
              </small>
            )}
          </>
        ),
      };
    if (s.now?.kind === 'stop')
      return {
        tone: 'is-break',
        body: (
          <>
            {s.now.hazard ? '⚠' : '🚧'} <Cause b={b} by={s.now} />! <b>멈춤</b>
            <small>뚫으려면 석탄 {BREAK_COST}칸이 있어야 해요</small>
          </>
        ),
      };
    if (s.now?.kind === 'move' && s.now.cleared)
      return {
        tone: 'is-deliver',
        body: (
          <>
            <Tags b={b} ids={s.now.cleared} />가 먼저 뚫은 길이라 그냥 지나가요
          </>
        ),
      };
    return null;
  };
  const line = caption();
  return (
    <>
      <ol className="tn-cast" aria-label="관람 순서">
        {turn.order.map((id) => {
          const now = id === act.team;
          const past = !now && turn.order.indexOf(id) < turn.order.indexOf(act.team);
          const got = turn.log.find((ev) => ev.team === id && ev.kind === 'deliver');
          return (
            <li key={id} className={now ? 'is-now' : past ? 'is-past' : ''} aria-current={now ? 'step' : undefined}>
              <Tag b={b} id={id} />
              {past && <span>{got?.kind === 'deliver' ? '+' + got.points : turn.teams.find((x) => x.id === id)!.route.length - turn.teams.find((x) => x.id === id)!.done + '칸 남음'}</span>}
            </li>
          );
        })}
      </ol>
      <section className="tn-act" key={act.team} style={{ ['--team' as string]: train.color, ['--ink' as string]: train.textOnColor }}>
        <h3>
          <strong>{train.numberLabel}호</strong>
          <Crew names={crew.miners} blown={turn.whistles.filter((w) => w.team === act.team).map((w) => w.name)} />
        </h3>
        <p>
          {left > 0 ? (
            <>
              목적지 <b>{goal}</b>까지 <b>{left}칸</b>
            </>
          ) : (
            <>
              <b>{goal}</b> 도착
            </>
          )}
        </p>
        <div className="tn-way" role="img" aria-label={act.distance + '칸 중 ' + s.done + '칸 이동'}>
          {pips(s.done, 'is-done')}
          {pips(left, '')}
          <em>⚑</em>
        </div>
        <p>
          남은 석탄 <b>{s.fuel}칸</b>
          {s.phase === 'intro' && s.fuel < act.distance && <span className="tn-lack">{act.distance - s.fuel}칸 모자라요</span>}
        </p>
        <div className="tn-fuel" aria-hidden>
          {pips(s.fuel, 'is-coal')}
          {pips(act.fuel - s.fuel, '')}
        </div>
        {s.phase === 'end' && (
          <p className="tn-rank">
            지금 {b.trains.some((t) => t !== train && t.score === score) && '공동 '}
            <b>{competitionRank(b.trains.map((t) => t === train ? score : t.score), score)}위</b> · 총 {score}점
          </p>
        )}
      </section>
      {line && (
        <div className={'tn-line-up ' + line.tone} role="status" key={act.team + s.phase + (s.now?.at ?? '')}>
          <p>{line.body}</p>
        </div>
      )}
    </>
  );
}

/** 모든 장면이 끝난 뒤: 모둠마다 어디까지 갔고, 막기가 어떤 효과를 냈는지 한 줄씩 */
export function TurnResults({ b }: { b: Board }) {
  const turn = b.relay!.turn;
  const scores = b.trains.map((t) => t.score);
  const rows = [...b.trains].sort((x, y) => y.score - x.score);
  return (
    <div className={'tn-results' + (rows.length > 5 ? ' is-many' : '')} role="status">
      <strong>{b.round === b.totalRounds ? '마지막 운행 끝!' : b.round + '턴 결과'}</strong>
      {!!turn.verdict?.best.length && (
        <p className="tn-verdict">
          가장 멀리 간 열차 <Tags b={b} ids={turn.verdict.best} /> {turn.verdict.far}칸
          {turn.verdict.picks > 0 && (
            <>
              {' · '}예측 적중 {turn.verdict.picks}명 중 <b>{turn.verdict.hits}명</b>
            </>
          )}
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th>순위</th>
            <th>모둠</th>
            <th>우리 열차</th>
            <th>막힌 일</th>
            <th>우리가 막은 효과</th>
            <th>총점</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t, i) => {
            const x = turn.teams.find((v) => v.id === t.id)!;
            const log = turn.log.filter((ev) => ev.team === t.id);
            const got = log.find((ev) => ev.kind === 'deliver');
            const hits = log.flatMap((ev) => (ev.kind === 'deliver' ? [] : [ev]));
            const wall = turn.barriers.find((w) => w.teams.includes(t.id));
            const caught = wall?.hits.filter((id) => !wall.teams.includes(id)) ?? [];
            const coal = turn.log.reduce(
              (sum, ev) => sum + (ev.kind === 'break' && ev.owners.includes(t.id) ? BREAK_COST / ev.owners.length : 0),
              0,
            );
            const bonus = turn.log.filter((ev) => ev.kind === 'break' && ev.scorers?.includes(t.id)).length * BLOCK_POINTS;
            // 사고와 겹친 자리는 누구 때문에 놓쳤는지 나눌 수 없어 적지 않는다.
            const cost = wall?.hazard ? 0 : caught.reduce((sum, id) => sum + (wall?.lost?.[id] ?? 0), 0);
            return (
              <tr key={t.id} style={{ ['--i' as string]: i }}>
                <td>{competitionRank(scores, t.score)}</td>
                <td>
                  <Tag b={b} id={t.id} />
                </td>
                <td>
                  {got?.kind === 'deliver' ? (
                    <b className="is-good">
                      {code(b, got.station)} {got.first ? '첫 도착' : '도착'} +{got.points}점
                    </b>
                  ) : (
                    <>
                      {x.done}칸 이동{x.destination && ' · ' + code(b, x.destination) + '까지 ' + (x.route.length - x.done) + '칸'}
                    </>
                  )}
                </td>
                <td>
                  {hits.length
                    ? hits.map((ev) => (
                        <span key={ev.edge} className="is-bad">
                          {ev.hazard && HAZARDS[ev.hazard] + ' '}
                          <Tags b={b} ids={ev.owners} /> {ev.kind === 'break' ? '−' + BREAK_COST + '칸' : '멈춤'}
                        </span>
                      ))
                    : '–'}
                </td>
                <td>
                  {!wall ? (
                    '막지 않음'
                  ) : caught.length ? (
                    <b className="is-good">
                      <Tags b={b} ids={caught} /> 막음{bonus > 0 && ' +' + bonus + '점'}{coal > 0 && ' · 석탄 +' + +coal.toFixed(1) + '칸'}
                      {cost > 0 && ' · 상대 ' + cost + '점 놓침'}
                    </b>
                  ) : (
                    '아무도 걸리지 않음'
                  )}
                </td>
                <td>
                  <b>{t.score}</b>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
