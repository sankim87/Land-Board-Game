// 교사용 화면: 단계 띠, 단계 안내, 모둠 표, 관람 중계.
import { useRef } from 'react';
import { ActPanel, RacePanel, TurnResults } from './TurnShow.js';
import { liveRace } from '../board/actScene.js';
import {
  BARRIER_COST,
  ACCIDENTS,
  BLOCK_POINTS,
  BREAK_COST,
  HAZARDS,
  TURN_STAGES,
  wholeCoal,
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

/** 이번 관람에서 길을 막는 것. '사고 2곳(공사·낙석) · 바리케이드 3곳' */
function obstacles(b: Board) {
  const list = b.relay!.turn.barriers;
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
    turn = r.turn;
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
            <p className="tn-solved">
              우리 반이 맞힌 문제 <strong key={turn.solved}>{turn.solved ?? 0}</strong>
            </p>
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
            <p>그 {BREAK_COST}칸은 막은 모둠이 받아요.</p>
            {b.trains.some((t) => t.score > 0) && (
              <p>
                우리보다 점수가 높은 열차가 뚫으면 <b>+{BLOCK_POINTS}점</b>도 받아요.
              </p>
            )}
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
            <b>{turn.race ? '첫 턴은 모두 함께 출발해요' : '한 모둠씩 차례로 보여 줘요'}</b>
            <p>점수는 모든 열차가 동시에 달린 결과로 정해요.</p>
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
        <span>{done ? '모둠원' : '목적지'}</span>
        <span>{last}</span>
        <span>총점</span>
      </div>
      {sorted.map((t) => {
        const team = r.teams.find((x) => x.id === t.id)!;
        const x = r.turn.teams.find((v) => v.id === t.id)!;
        const left = x.destination ? bestPath(b.map, t.stationId, [x.destination]).length : 0;
        return (
          <div
            data-flip-id={t.id}
            className={'rl-row ' + (mine === t.id ? 'rl-mine ' : '') + (delta[t.id] ? 'rl-gain' : '')}
            key={t.id}
          >
            <b>{competitionRank(sorted.map(value), value(t))}</b>
            <strong style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</strong>
            <span className="tn-dest">
              {!done && (
                <span>
                  {x.destination ? (
                    <>
                      <b className="tn-goal" style={{ background: t.color, color: t.textOnColor }}>
                        ⚑ {code(b, x.destination)}
                      </b>{' '}
                      {left}칸
                    </>
                  ) : r.stage === 'meet' ? (
                    (team.goals ?? [])
                      .filter((id) => id !== t.stationId)
                      .map((id) => code(b, id))
                      .join('·') + ' 고르는 중'
                  ) : r.stage === 'watch' ? (
                    '도착'
                  ) : (
                    '–'
                  )}
                </span>
              )}
              <small>{t.memberNames.join(' ')}</small>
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
            <b className="tn-total">
              {t.score}
              <small>점</small>
              {delta[t.id] > 0 && <span className="rl-pop">+{delta[t.id]}</span>}
            </b>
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
        {railName(b, ev.edge)} {ev.hazard && HAZARDS[ev.hazard] + (ev.owners.length ? ' · ' : ' ')}
        {ev.owners.length > 0 && '막은 '}
        {ev.owners.map((id) => (
          <Tag key={id} b={b} id={id} />
        ))}
        {ev.scorers && (
          <>
            {' '}
            {ev.scorers.length < ev.owners.length && ev.scorers.map((id) => <Tag key={id} b={b} id={id} />)}{' '}
            <b style={{ whiteSpace: 'nowrap' }}>막기 +{BLOCK_POINTS}점</b>
          </>
        )}
      </span>
    </>
  );
}
/** 관람 중 지도 위 중계: 동선 공개 → 모둠별 장면 → 이번 턴 결과 */
export function TurnFeed({ b }: { b: Board }) {
  const r = b.relay!,
    turn = r.turn;
  if (r.stage !== 'watch') return null;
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
      ) : turn.act ? (
        <ActPanel b={b} act={turn.act} />
      ) : liveRace(turn) ? (
        <RacePanel b={b} race={turn.race!} />
      ) : (
        <TurnResults b={b} />
      )}
    </div>
  );
}
