// 턴제 전광판·교사 화면: 단계 띠, 단계 안내, 모둠 표, 관람 중계.
import { useRef } from 'react';
import {
  BARRIER_COST,
  BREAK_COST,
  mineYield,
  TURN_STAGES,
  type TurnEvent,
} from '@junction/shared/relayTurns.js';
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import { bestPath } from '@junction/shared/relayMap.js';
import { useRankFlip, useScoreDeltas } from '../display/DisplayEffects.js';
import { competitionRank, finalScore } from './RelayStage.js';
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

export function TurnNotice({ b }: { b: Board }) {
  const r = b.relay!,
    turn = r.turn!;
  const text = () => {
    switch (r.stage) {
      case 'meet':
        return (
          <>
            <b>목적지를 고르고 동선을 그려요</b>
            <p>목적지는 모두에게 보여요. 동선은 관람 때까지 비밀이에요.</p>
            {b.round === turn.reopen && b.round > 1 && <p>모든 역의 선착 5점이 다시 열렸어요.</p>}
            {b.round === b.totalRounds && (
              <p>마지막 턴이에요. 총점이 같으면 석탄이 많이 남은 모둠이 앞서요.</p>
            )}
          </>
        );
      case 'mine':
        return (
          <>
            <b>모두 함께 석탄을 캐요</b>
            <p>문제를 맞히면 모둠에 {mineYield(b.map.rows).bonus} E를 인원수로 나눠 더해요.</p>
            <p>100 E가 석탄 1칸이에요. 석탄 1칸으로 열차가 한 칸 가요.</p>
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
            <b>모든 동선과 바리케이드를 공개해요</b>
            <p>
              {turn.barriers.length
                ? '바리케이드 ' + turn.barriers.length + '곳을 지도에서 찾아보세요.'
                : '이번 턴에는 바리케이드가 없어요.'}
            </p>
          </>
        ) : (
          <>
            <b>모든 열차가 동시에 한 칸씩 가요</b>
            <p>가장 먼저 도착하면 5점, 그다음부터 3점이에요. ★길을 지났으면 {STAR_POINTS}점을 더해요.</p>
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
                ? x.ready === x.members
                  ? '✓'
                  : x.ready + '/' + x.members
                : last === '연료'
                  ? x.halted && x.destination
                    ? '멈춤'
                    : x.fuel + '칸'
                  : last === '석탄'
                    ? (done ? x.coal : Math.floor((team.energy ?? 0) / 100)) + '칸'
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
        {railName(b, ev.edge)} 막은{' '}
        {ev.owners.map((id) => (
          <Tag key={id} b={b} id={id} />
        ))}
      </span>
    </>
  );
}
/** 관람 중 전광판 지도 위 중계. 최근 네 가지 사건만 남긴다. */
export function TurnFeed({ b }: { b: Board }) {
  const r = b.relay!,
    turn = r.turn!;
  if (r.stage !== 'watch') return null;
  if (turn.reveal)
    return (
      <div className="tn-curtain" role="status">
        <strong>동선 공개</strong>
        <span>
          {turn.barriers.length
            ? '🚧 ' + turn.barriers.map((x) => railName(b, x.edge)).join(' · ')
            : '바리케이드 없음'}
        </span>
      </div>
    );
  const shown = turn.log.slice(-4);
  return (
    <ul className="tn-feed" aria-live="polite">
      {shown.map((ev, i) => (
        <li key={turn.log.length - shown.length + i} className={'is-' + ev.kind}>
          <EventLine b={b} ev={ev} />
        </li>
      ))}
    </ul>
  );
}
