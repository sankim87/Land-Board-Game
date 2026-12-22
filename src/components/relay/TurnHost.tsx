// 턴제 전광판·교사 화면: 단계 띠, 단계 안내, 모둠 표, 관람 중계.
import { useRef } from 'react';
import {
  BARRIER_COST,
  ACCIDENTS,
  BREAK_COST,
  HAZARDS,
  TURN_STAGES,
  wholeCoal,
  type TurnEvent,
} from '@junction/shared/relayTurns.js';
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import { bestPath } from '@junction/shared/relayMap.js';
import { useRankFlip, useScoreDeltas } from '../display/DisplayEffects.js';
import { competitionRank, finalScore, roundHighlights } from './RelayStage.js';
import { code, railName, Tag, type Board } from './RelayParts.js';

const STEP = { meet: '회의', mine: '채굴', commit: '확정', watch: '관람' } as const;
/** 지금이 네 단계 가운데 어디인지 */
export function TurnSteps({ b }: { b: Board }) {
  const now = TURN_STAGES.indexOf(b.relay!.stage as (typeof TURN_STAGES)[number]);
  return (
    <ol className="tn-steps" aria-label="이번 턴 단계">
      {TURN_STAGES.map((s, i) => (
        <li key={s} aria-current={i === now ? 'step' : undefined} className={i < now ? 'is-past' : ''}>
          {STEP[s]}
        </li>
      ))}
    </ol>
  );
}

/** 이번 관람에서 길을 막는 것. '사고 2곳(공사·낙석) · 바리케이드 3곳' */
function obstacles(b: Board) {
  const list = b.relay!.turn!.barriers;
  const accidents = list.flatMap((x) => (x.hazard ? [HAZARDS[x.hazard]] : []));
  const walls = list.filter((x) => x.teams.length).length;
  return (
    [
      accidents.length && '사고 ' + accidents.length + '곳(' + [...new Set(accidents)].join('·') + ')',
      walls && '바리케이드 ' + walls + '곳',
    ]
      .filter(Boolean)
      .join(' · ') || '이번 턴에는 막힌 길이 없어요'
  );
}
export function TurnNotice({ b }: { b: Board }) {
  const r = b.relay!,
    turn = r.turn!;
  const text = () => {
    switch (r.stage) {
      case 'meet':
        return (
          <>
            <b>목적지를 고르고 동선을 그려요</b>
            <p>역에 적힌 점수는 먼저 도착한 모둠이 모두 받아요. 늦으면 절반이에요.</p>
            {!!turn.forecasts?.length && (
              <p>
                ⚠ {turn.forecasts.length}곳 가운데 {Math.min(ACCIDENTS, turn.forecasts.length)}곳에서 사고가 나요.
              </p>
            )}
            {b.round === turn.reopen && b.round > 1 && <p>모든 역의 화물 점수를 새로 섞었어요.</p>}
            {b.round === b.totalRounds && (
              <p>마지막 턴이에요. 총점이 같으면 석탄이 많이 남은 모둠이 앞서요.</p>
            )}
          </>
        );
      case 'mine':
        return (
          <>
            <b>모두 함께 석탄을 캐요</b>
            <p>석탄 1칸이면 열차가 한 칸 가요.</p>
            <p>석탄은 저절로 쌓이고, 문제를 맞히면 더 빨리 쌓여요.</p>
          </>
        );
      case 'commit':
        return (
          <>
            <b>이동에 다 쓸까요, 길을 막을까요?</b>
            <p>
              석탄 {BARRIER_COST}칸으로 선로 한 곳을 막아요. 부딪힌 열차는 {BREAK_COST}칸을 내고 뚫어요.
            </p>
            <p>그 {BREAK_COST}칸은 막은 모둠이 받아요. 모두 확정하면 바로 출발해요.</p>
          </>
        );
      case 'watch':
        return turn.reveal ? (
          <>
            <b>모든 동선과 막힌 길을 공개해요</b>
            <p>{obstacles(b)}</p>
          </>
        ) : (
          <>
            <b>모든 열차가 동시에 한 칸씩 가요</b>
            <p>먼저 도착하면 역에 적힌 점수를 모두 받고 늦으면 절반이에요. ★길을 지났으면 {STAR_POINTS}점을 더해요.</p>
          </>
        );
      default: {
        const best = Math.max(...b.trains.map((t) => finalScore(b, t)));
        const top = b.trains.filter((t) => finalScore(b, t) === best);
        return (
          <>
            <b>
              우승 {top.map((t) => t.numberLabel + '호').join(' · ')} · {top[0].score}점
            </b>
            <p>총점이 같으면 남은 석탄이 많은 모둠이 앞서요.</p>
          </>
        );
      }
    }
  };
  return (
    <section className="rl-info tn-notice" key={b.round + r.stage}>
      {text()}
    </section>
  );
}

export function TurnScores({ b, mine }: { b: Board; mine?: string }) {
  const r = b.relay!,
    done = r.stage === 'finish';
  const value = (t: Board['trains'][number]) => (done ? finalScore(b, t) : t.score);
  const sorted = [...b.trains].sort((a, c) => value(c) - value(a));
  const ref = useRef<HTMLDivElement>(null);
  useRankFlip(ref, sorted.map((t) => t.id).join('|'));
  const delta = useScoreDeltas(sorted.map((t) => ({ trainId: t.id, score: t.score })));
  const last = done
    ? '석탄'
    : r.stage === 'commit'
      ? '확정'
      : r.stage === 'watch'
        ? '연료'
        : r.teams[0]?.energy == null
          ? '배송'
          : '석탄';
  return (
    <div ref={ref} className="rl-scores tn-scores">
      <div className="rl-row rl-label">
        <span>순위</span>
        <span>열차</span>
        <span>현재 역</span>
        <span>목적지</span>
        <span>{last}</span>
        <span>{r.stage === 'watch' || done ? '이번' : '지난 턴'}</span>
        <span>총점</span>
      </div>
      {sorted.map((t) => {
        const team = r.teams.find((x) => x.id === t.id)!;
        const x = r.turn!.teams.find((v) => v.id === t.id)!;
        const left = x.destination ? bestPath(b.map, t.stationId, [x.destination]).length : 0;
        return (
          <div
            data-flip-id={t.id}
            className={'rl-row ' + (mine === t.id ? 'rl-mine ' : '') + (delta[t.id] ? 'rl-gain' : '')}
            key={t.id}
          >
            <b>{competitionRank(sorted.map(value), value(t))}</b>
            <strong style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</strong>
            <b>{code(b, t.stationId)}</b>
            <span className="tn-dest">
              {x.destination ? (
                <>
                  <b>{code(b, x.destination)}</b> <small>{left}칸</small>
                </>
              ) : r.stage === 'meet' ? (
                <small>고르는 중</small>
              ) : r.stage === 'watch' ? (
                <small>도착</small>
              ) : (
                '–'
              )}
            </span>
            <span>
              {last === '확정'
                ? x.members === 0
                  ? '–'
                  : x.ready === x.members
                    ? '✓'
                    : x.ready + '/' + x.members
                : last === '연료'
                  ? x.halted && x.destination
                    ? '멈춤'
                    : x.fuel + '칸'
                  : last === '석탄'
                    ? (done ? x.coal : wholeCoal(team.energy ?? 0)) + '칸'
                    : t.deliveriesCompleted + '건'}
            </span>
            <span>{delta[t.id] ? <b className="rl-pop">+{delta[t.id]}점!</b> : '+' + team.earned}</span>
            <b>{t.score}</b>
          </div>
        );
      })}
    </div>
  );
}

export function EventLine({ b, ev }: { b: Board; ev: TurnEvent }) {
  if (ev.kind === 'deliver')
    return (
      <>
        <Tag b={b} id={ev.team} /> {code(b, ev.station)} {ev.first ? '첫 도착' : '도착'} <b>+{ev.points}점</b>
        {ev.star && ' ★'}
      </>
    );
  return (
    <>
      <Tag b={b} id={ev.team} />{' '}
      {ev.kind === 'break' ? '−' + BREAK_COST + '칸 내고 돌파' : '석탄이 모자라 멈춤'}{' '}
      <span className="tn-by">
        {railName(b, ev.edge)} {ev.hazard && HAZARDS[ev.hazard] + ' '}
        {ev.owners.length > 0 && '막은 '}
        {ev.owners.map((id) => (
          <Tag key={id} b={b} id={id} />
        ))}
      </span>
    </>
  );
}
function Numbers({ trains }: { trains: Board['trains'] }) {
  return (
    <>
      {trains.slice(0, 3).map((t) => (
        <b key={t.id} className="tn-tag" style={{ background: t.color, color: t.textOnColor }}>
          {t.numberLabel}호
        </b>
      ))}
      {trains.length > 3 && <em>외 {trains.length - 3}</em>}
    </>
  );
}
/** 이번 관람에서 길막기로 석탄을 가장 많이 받은 모둠 */
function bestBlock(b: Board) {
  const got = new Map<string, number>();
  for (const ev of b.relay!.turn!.log)
    if (ev.kind === 'break')
      for (const id of ev.owners) got.set(id, (got.get(id) ?? 0) + BREAK_COST / ev.owners.length);
  const most = Math.max(0, ...got.values());
  return most
    ? { trains: b.trains.filter((t) => got.get(t.id) === most), value: '석탄 +' + +most.toFixed(1) + '칸' }
    : null;
}
/** 관람이 끝난 뒤 다음 회의 전까지 보여 주는 이번 턴의 장면 */
function TurnReport({ b }: { b: Board }) {
  const block = bestBlock(b);
  const cards = [
    ...roundHighlights(b, '턴').filter((h) => h.key !== 'work'),
    ...(block ? [{ key: 'block', label: '길막기 성공', ...block }] : []),
  ];
  return (
    <div className="tn-report" role="status">
      <strong>{b.round === b.totalRounds ? '마지막 운행 끝!' : b.round + '턴의 장면'}</strong>
      <div>
        {cards.map((h, i) => (
          <section key={h.key} className={'is-' + h.key} style={{ ['--i' as string]: i }}>
            <small>{h.label}</small>
            <p>
              <Numbers trains={h.trains} />
            </p>
            <b>{h.value}</b>
          </section>
        ))}
      </div>
    </div>
  );
}
/** 관람 중 지도 위 중계: 동선 공개 → 출발 → 그 박자의 사건 → 이번 턴의 장면 */
export function TurnFeed({ b }: { b: Board }) {
  const r = b.relay!,
    turn = r.turn!;
  // 사건은 한 박자(1초)만 전송된다. 읽을 수 있도록 다음 사건이 올 때까지 붙들고 CSS가 2.6초 뒤 지운다.
  const held = useRef<{ key: string; events: TurnEvent[] }>({ key: '', events: [] });
  if (turn.events.length) held.current = { key: b.round + ':' + turn.log.length, events: turn.events };
  if (r.stage !== 'watch') return null;
  const over =
    !turn.events.length &&
    turn.teams.every(
      (x) => x.halted || !x.destination || x.done >= x.route.length || (x.fuel ?? 0) < 1,
    );
  // 첫 도착을 맨 위에 보여 준다.
  const rank = (ev: TurnEvent) => (ev.kind === 'deliver' ? (ev.first ? 0 : 1) : 2);
  const shown = (held.current.key.startsWith(b.round + ':') ? [...held.current.events] : []).sort((x, y) => rank(x) - rank(y));
  return (
    <div className="tn-show">
      {turn.reveal ? (
        <div className="tn-title" role="status" key="reveal">
          <strong>동선 공개!</strong>
          <span>
            {turn.barriers.length > 0 && '🚧 '}
            {obstacles(b)}
          </span>
        </div>
      ) : (
        <>
          <div className="tn-title is-go" key="go" aria-hidden>
            <strong>출발!</strong>
          </div>
          <ul className={'tn-calls' + (over ? ' is-over' : '')} aria-live="polite" key={held.current.key}>
            {shown.slice(0, 2).map((ev) => (
              <li key={ev.team} className={'is-' + ev.kind + (ev.kind === 'deliver' && ev.first ? ' is-first' : '')}>
                <EventLine b={b} ev={ev} />
              </li>
            ))}
            {shown.length > 2 && <li>외 {shown.length - 2}팀</li>}
          </ul>
          {over && <TurnReport b={b} />}
        </>
      )}
    </div>
  );
}
