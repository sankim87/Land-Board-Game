// 턴제 학생 폰. 회의와 확정 때는 담당마다 다른 정보를 보고 말로 나눈다.
import { Suspense, type CSSProperties, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { soundEngine } from '@platform/audio/soundEngine.js';
import type { StudentPrivateView } from '@junction/shared/types.js';
import type { TurnPrivate } from '@junction/shared/relayTurns.js';
import {
  BARRIER_COST,
  BLOCK_POINTS,
  BREAK_COST,
  COAL,
  HAZARDS,
  MAX_VIAS,
  barrierBlockReason,
  planRoute,
  cargoPoints,
  stationsOn,
  wholeCoal,
} from '@junction/shared/relayTurns.js';
import { bestPath } from '@junction/shared/relayMap.js';
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import { FlameIcon } from '../icons/GameIcons.js';
import { RelayPodium } from './RelayStage.js';
import { RelayQuiz } from './RelayQuiz.js';
import { TurnResultPhone } from './TurnResult.js';
import { EventLine, TurnScores, TurnSteps } from './TurnHost.js';
import { Clock, Tag, code, railName, type Send } from './RelayParts.js';
import { PhoneMap } from './PhoneMap.js';
import { TrainArt, trainColorName, trainNumber } from './TrainArt.js';
import { GoalBar, OfflineBar, TeamIntro, TrainTrack } from './TurnPhoneParts.js';
import { GuessPicker, GuessResult, Whistle, useCaught } from './TurnWatchPhone.js';
import { lazyView } from '../../lazyView.js';
import './relay.css';
import './turns.css';
import './turn-phone.css';

// 규칙 설명은 누를 때만 내려받는다.
const GuidedTutorial = lazyView(async () => (await import('../tutorial/GuidedTutorial.js')).GuidedTutorial);

const DUTY = { map: '지도', scout: '정찰', signal: '신호', forecast: '예보' } as const;
type Duty = keyof typeof DUTY;
const dutyNames = (d: Partial<Record<Duty, boolean>>) =>
  (Object.keys(DUTY) as Duty[])
    .filter((k) => d[k])
    .map((k) => DUTY[k])
    .join('·');

/** 내가 누른 결과. 서버가 확인해 주기 전까지만 화면에 먼저 쓴다. */
type Guess = Partial<TurnPrivate> & { destination?: string };
function useGuess(sent: NonNullable<StudentPrivateView['relay']>, stage: string, toastId?: number) {
  const [draft, setDraft] = useState<Guess | null>(null);
  const real: Guess = { ...sent.turn, destination: sent.destination };
  const settled =
    !!draft &&
    (Object.keys(draft) as (keyof Guess)[]).every((k) => JSON.stringify(draft[k]) === JSON.stringify(real[k]));
  useEffect(() => setDraft(null), [stage, toastId, settled]);
  useEffect(() => {
    if (!draft) return undefined;
    const timer = window.setTimeout(() => setDraft(null), 4000);
    return () => window.clearTimeout(timer);
  }, [draft]);
  const { destination, ...rest } = draft ?? {};
  return {
    me: destination ? { ...sent, destination } : sent,
    own: { ...sent.turn, ...rest },
    guess: (after: Guess) => setDraft((d) => ({ ...d, ...after })),
  };
}

export function TurnPhone({
  view,
  send,
  error,
  toastId,
  connected = true,
  onRetry,
}: {
  view: StudentPrivateView;
  send: Send;
  error?: string | null;
  toastId?: number;
  connected?: boolean;
  onRetry?: () => void;
}) {
  const b = view.publicBoard,
    r = b.relay!,
    turn = r.turn,
    sent = view.relay!;
  const { me, own, guess } = useGuess(sent, b.round + r.stage, toastId);
  const t = b.trains.find((x) => x.id === me.id)!,
    team = r.teams.find((x) => x.id === me.id)!,
    shared = turn.teams.find((x) => x.id === me.id)!;
  const here = code(b, t.stationId);
  const readyCount = shared.ready + Number(own.ready) - Number(sent.turn.ready);
  const away = (b.presence ?? []).filter((p) => p.id !== view.me.playerId && !p.connected && p.trainNumber === t.numberLabel);
  const [intro, setIntro] = useState<'auto' | 'manual' | null>(r.stage !== 'finish' ? 'auto' : null);
  const [guide, setGuide] = useState(false);
  const [mode, setMode] = useState<'route' | 'block'>('route');
  const [spy, setSpy] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.scrollTo(0, 0);
    setGuide(false);
    setSpy(null);
    // 혼자 지도와 정찰을 함께 맡으면 회의는 동선부터, 확정은 길막기부터 연다.
    setMode(r.stage === 'commit' ? 'block' : 'route');
  }, [r.stage, b.round, b.paused]);
  const prev = useRef({ steps: team.steps, score: t.score });
  useEffect(() => {
    if (t.score > prev.current.score) soundEngine.playDelivery();
    else if (team.steps > prev.current.steps) soundEngine.playRailClack();
    prev.current = { steps: team.steps, score: t.score };
  }, [team.steps, t.score]);

  // 확정을 누르면 맨 위에 열리는 예측 고르기로 올려 준다.
  const guessing = own.guessOpen || (r.stage === 'commit' && own.ready);
  useEffect(() => {
    if (guessing) page.current?.scrollTo({ top: 0 });
  }, [guessing]);
  const caught = useCaught(b, me.id);

  /** 서버 답을 기다리지 않고 결과(after)를 먼저 보여 준다. 서버가 거절하면 되돌린다. */
  const act = (action: string, more: Record<string, unknown> = {}, after?: Guess) => {
    if (after) guess(after);
    send('student:' + action, { round: b.round, ...more });
  };
  const planning = r.stage === 'meet' || r.stage === 'commit';
  const drawing = planning && own.map && !!me.destination && !b.paused && (!own.scout || mode === 'route');
  const blocking = planning && own.scout && !b.paused && !drawing;
  const stops = stationsOn(b.map, t.stationId, own.route);
  const need = own.route.length;
  const risky = (turn.forecasts ?? []).filter((x) => x.edge !== own.safe && own.route.includes(x.edge)).length;
  const fuel = own.coal - (own.payer ? BARRIER_COST : 0);
  const spied = own.rivals.find((x) => x.id === spy);

  const setVias = (vias: string[]) => {
    const route = me.destination && planRoute(b.map, t.stationId, vias, me.destination);
    act('turnRoute', { vias }, route ? { vias, route, ready: false } : undefined);
  };
  const toggleVia = (station: string) =>
    setVias(
      own.vias.includes(station)
        ? own.vias.filter((v) => v !== station)
        : [...own.vias, station].slice(-MAX_VIAS),
    );
  const goTo = (station: string) =>
    act('turnDestination', { station }, {
      destination: station,
      vias: [],
      route: planRoute(b.map, t.stationId, [], station) ?? [],
      ready: false,
    });
  const setBarrier = (edge: string | null) => {
    const wrong = edge && barrierBlockReason(b.map, edge, b.trains.map((x) => x.stationId));
    act(
      'turnBarrier',
      { edge },
      wrong ? undefined : { barrier: edge, ready: false, ...(edge ? {} : { payer: null, paidByMe: false }) },
    );
  };
  /** 확정 때는 정할 것만 크게 보인다: 고른 상대의 앞길, 아니면 이번 턴에 우리가 닿는 곳 */
  const commitFit = () => {
    if (spied) {
      const at = b.trains.find((x) => x.id === spied.id)!.stationId;
      return spied.destination ? stationsOn(b.map, at, bestPath(b.map, at, [spied.destination])).slice(0, 6) : [at];
    }
    if (drawing) return stops;
    const wall = blocking && own.barrier ? b.map.edges[own.barrier] : null;
    // 목적지까지 5칸 안으로 남으면 목적지까지 함께 보여 준다.
    const seen = need - fuel <= 5 ? stops : stops.slice(0, Math.max(0, fuel) + 1);
    return [...seen, ...(wall ? [wall.from, wall.to] : [])];
  };
  const fit =
    r.stage === 'commit'
      ? commitFit()
      : blocking || spied
        ? Object.keys(b.map.stations)
        : [t.stationId, ...(me.destination ? stops : []), ...team.goals];
  const map = (
    <div className="rl-sheet rl-track tn-map">
      <PhoneMap
        board={b}
        mine={t.id}
        me={me}
        fit={fit}
        cameraKey={b.round + r.stage + mode + (spy ?? '')}
        spyRoute={spied?.lastRoute}
        focus={spied && b.trains.find((x) => x.id === spied.id)?.stationId}
        onStation={drawing ? toggleVia : undefined}
        onEdge={blocking ? (id) => setBarrier(own.barrier === id ? null : id) : undefined}
      />
    </div>
  );
  const modes = own.map && own.scout && planning && !!me.destination && (
    <div className="tn-modes" role="group" aria-label="지도에서 할 일">
      <button aria-pressed={mode === 'route'} onClick={() => setMode('route')}>
        동선 그리기
      </button>
      <button aria-pressed={mode === 'block'} onClick={() => setMode('block')}>
        길막기 고르기
      </button>
    </div>
  );

  const crew = (
    <div className="tn-duty">
      {own.duties.map((d, i) => (
        <span key={i} className={(d.ready ? 'is-ready' : '') + (d.me ? ' is-me' : '')}>
          <b>{dutyNames(d) || '작전'}</b> {d.name}
          {d.me && '(나)'}
          {d.ready && ' ✓'}
        </span>
      ))}
    </div>
  );
  const goalButtons = r.stage === 'meet' && (
    <div className="tn-goals">
      {team.goals.map((id) => {
        const sameHere = id === t.stationId;
        const rivals = turn.teams.filter((x) => x.destination === id && x.id !== t.id);
        return (
          <button
            key={id}
            disabled={!own.map || b.paused || sameHere}
            aria-pressed={me.destination === id}
            onClick={() => goTo(id)}
          >
            <b>
              {code(b, id)} · {sameHere ? '현재 역' : bestPath(b.map, t.stationId, [id]).length + '칸'}
            </b>
            <small>
              {sameHere
                ? '선택 불가'
                : (r.claimed.includes(id)
                    ? cargoPoints(turn.cargo, id, false) + '점 · 이미 배송된 역'
                    : cargoPoints(turn.cargo, id, true) + '점 · 늦으면 ' + cargoPoints(turn.cargo, id, false) + '점') +
                  (rivals.length > 0 ? ' · 경쟁 ' + rivals.length + '팀' : '')}
            </small>
          </button>
        );
      })}
    </div>
  );
  const pilot = own.duties.find((d) => d.map)?.name;
  const have = wholeCoal(Math.max(0, me.energy) + own.assist);
  const needCoal = Math.max(0, need - have);
  const budget = r.stage === 'meet' && me.destination && (
    <p className="tn-budget">
      동선 <b>{need}칸</b> · 지금 석탄 <b>{have}칸</b>
      {own.assist > 0 && ' (추격 지원 포함)'} ·{' '}
      {needCoal ? (
        <>
          이번 턴에 <b>{needCoal}칸</b> 더 캐면 도착
        </>
      ) : (
        <b>지금도 도착할 수 있어요</b>
      )}
      {risky > 0 && (
        <>
          {' '}
          · <span style={{ whiteSpace: 'nowrap' }}>⚠ <b>{risky}곳</b> 지나요</span>
        </>
      )}
    </p>
  );

  const scouting = own.scout && (!own.map || mode === 'block' || !me.destination);
  const hint = (
    <>
      {drawing && (
        <div className="tn-line">
          <span>
            역을 누르면 그 역을 거쳐 가요{' '}
            <b>
              {own.vias.length}/{MAX_VIAS}
            </b>
          </span>
          {own.vias.length > 0 && <button onClick={() => setVias([])}>최단길로</button>}
        </div>
      )}
      {scouting && (
        <div className="tn-line">
          <span>
            {own.barrier ? (
              <>
                막을 선로 <b>{railName(b, own.barrier)}</b>
              </>
            ) : (
              '지도에서 선로를 누르면 막을 곳으로 골라요'
            )}
          </span>
          {own.barrier && <button onClick={() => setBarrier(null)}>지우기</button>}
        </div>
      )}
    </>
  );
  /** 막기 점수를 받을 수 있는 앞선 상대 */
  const ahead = (id: string) => b.trains.find((o) => o.id === id)!.score > t.score;
  const rivals = (
    <div className="tn-rivals">
      {own.rivals.map((x) => (
        <button
          key={x.id}
          className={'tn-rival' + (ahead(x.id) ? ' is-ahead' : '')}
          aria-pressed={spy === x.id}
          disabled={r.stage !== 'commit' && !x.lastRoute.length}
          onClick={() => setSpy(spy === x.id ? null : x.id)}
        >
          <Tag b={b} id={x.id} />
          <span>
            석탄 <b>{x.coal}칸</b>
          </span>
          <span>
            {x.destination ? code(b, x.destination) + '까지 ' + x.distance + '칸' : '목적지 고르는 중'}
          </span>
          <small>{x.lastRoute.length ? (spy === x.id ? '닫기' : '지난 길') : ''}</small>
          {ahead(x.id) && <em className="tn-bounty">막기 +{BLOCK_POINTS}점</em>}
        </button>
      ))}
    </div>
  );
  const pastBarriers = (
    <p>
      지난 바리케이드{' '}
      {turn.lastBarriers.length
        ? turn.lastBarriers.map((x) => (
            <span key={x.edge} className="tn-past">
              {x.teams.map((id) => (
                <Tag key={id} b={b} id={id} />
              ))}{' '}
              {railName(b, x.edge)}
              {x.hits.length ? ' ' + x.hits.length + '팀 막음' : ' 빗나감'}
            </span>
          ))
        : '없었어요'}
    </p>
  );
  const duty = (
    <>
      {scouting && (
        <section className="tn-card" aria-label="정찰 정보">
          <h2>
            정찰 <small>상대를 읽고 막을 선로를 골라요</small>
          </h2>
          {rivals}
        </section>
      )}
      {own.forecast && !!turn.forecasts?.length && (
        <section className="tn-card" aria-label="예보 정보">
          <h2>
            예보 <small>안전한 곳은 내 폰에만 보여요. 말로 알려 주세요</small>
          </h2>
          <p>
            {turn.forecasts.map((x) => (
              <span key={x.edge} className="tn-past">
                {x.edge === own.safe ? '✓ ' : '⚠ '}
                {railName(b, x.edge)} {x.edge === own.safe ? <b>사고 없음</b> : HAZARDS[x.kind]}
              </span>
            ))}
          </p>
        </section>
      )}
      {own.signal && (
        <section className="tn-card" aria-label="신호 정보">
          <h2>
            신호 <small>내 폰에만 보여요. 말로 알려 주세요</small>
          </h2>
          <p>
            ★길{' '}
            {me.star ? (
              <b>확보했어요. 다음 배송 +{STAR_POINTS}점</b>
            ) : own.stars.length ? (
              <>
                <b>{own.stars.map((id) => railName(b, id)).join(' · ')}</b> 지나면 다음 배송 +{STAR_POINTS}점
              </>
            ) : (
              '이번 턴에는 없어요'
            )}
          </p>
          {pastBarriers}
        </section>
      )}
    </>
  );

  const picker = guessing && !b.paused && (
    <GuessPicker b={b} mine={me.id} picked={own.guess} onPick={(team) => act('turnGuess', { team }, { guess: team })} />
  );
  // 확정은 40초뿐이다. 말로 알릴 것은 지도 위에, 확정 단추는 화면 아래에 늘 보이고 긴 설명은 접어 둔다.
  const safe = own.safe && (turn.forecasts ?? []).find((x) => x.edge === own.safe);
  const brief = (
    <>
      {own.forecast && safe && (
        <p className="tn-tell">
          <b>예보</b> ⚠ {railName(b, safe.edge)} 쪽은 <b>안전해요</b>
          {own.duties.length > 1 && '. 말로 알려 주세요'}
        </p>
      )}
      {own.signal && (me.star || own.stars.length > 0) && (
        <p className="tn-tell">
          <b>신호</b>{' '}
          {me.star ? '★길 확보! 다음 배송' : '★길 ' + own.stars.map((id) => railName(b, id)).join(' · ') + ' 지나면'} <b>+{STAR_POINTS}점</b>
        </p>
      )}
      {scouting && (
        <section aria-label="정찰 정보">
          <p className="tn-tell">
            <b>정찰</b> 상대를 누르면 그 열차 둘레가 커져요
          </p>
          {rivals}
        </section>
      )}
    </>
  );
  const scoutName = own.duties.find((d) => d.scout)?.name;
  const block = own.payer ? (
    <div className="tn-line">
      <span>
        🚧 {own.barrier && railName(b, own.barrier)} · {own.payer} 님이 석탄 1칸을 넣었어요
      </span>
      {own.paidByMe && (
        <button disabled={b.paused} onClick={() => act('turnPay', { on: false }, { payer: null, paidByMe: false, ready: false })}>
          빼기
        </button>
      )}
    </div>
  ) : own.barrier ? (
    <div className="tn-line">
      <button
        className="tn-pay"
        disabled={b.paused || own.lumps < BARRIER_COST}
        onClick={() => act('turnPay', {}, { payer: view.me.playerName, paidByMe: true, ready: false })}
      >
        {own.lumps ? '내 석탄 1칸으로 ' + railName(b, own.barrier) + ' 막기' : railName(b, own.barrier) + ' · 내 석탄이 없어요. 친구에게 부탁하세요'}
      </button>
      {scouting && <button onClick={() => setBarrier(null)}>지우기</button>}
    </div>
  ) : (
    <p className="tn-tell">
      🚧 {scouting ? '지도에서 선로를 누르면 막을 곳으로 골라요' : own.scout ? '길막기 고르기를 누르면 막을 선로를 골라요' : (scoutName ?? '정찰') + ' 님이 막을 선로를 골라요'}
    </p>
  );
  const details = (
    <details className="tn-card">
      <summary>석탄 계산과 규칙 보기</summary>
      <div className="tn-coal" aria-hidden>
        {Array.from({ length: Math.min(14, own.coal) }, (_, i) => (
          <i key={i} className={own.payer && i === Math.min(14, own.coal) - 1 ? 'is-wall' : ''} />
        ))}
      </div>
      <p>
        석탄 <b>{own.coal}칸</b> = 이동 <b>{fuel}칸</b> + 길막기 <b>{own.payer ? 1 : 0}칸</b>
      </p>
      <p>
        길막기에는 내가 캔 석탄 1칸을 써요. 내가 캔 석탄은 {own.lumps}칸이에요. 우리 바리케이드에 부딪힌 열차는 {BREAK_COST}칸을 우리에게
        내요. 우리보다 점수가 높은 열차가 뚫으면 {BLOCK_POINTS}점도 받아요.
      </p>
      {risky > 0 && (
        <p>
          우리 길에 ⚠가 {risky}곳 있어요. 사고가 나면 한 곳에 {BREAK_COST}칸을 더 써요.
        </p>
      )}
      {own.signal && pastBarriers}
    </details>
  );
  const bottom = r.stage === 'commit' && (
    <div className="tn-bottom">
      <p>
        {fuel <= 0 ? (
          '석탄이 없어 이번 턴은 쉬어요'
        ) : need > 0 && fuel >= need ? (
          <>
            <b className="tn-good">{code(b, stops[need])} 도착!</b> 석탄 {fuel - need}칸 남음
          </>
        ) : (
          <>
            <b>{code(b, stops[fuel])}</b>까지 이동 · 도착까지 <b>{need - fuel}칸</b> 남음
          </>
        )}
        {risky > 0 && <> · ⚠ {risky}곳</>}
      </p>
      <button
        className="tn-ready"
        aria-pressed={own.ready}
        disabled={b.paused}
        onClick={() => act('turnReady', { on: !own.ready }, { ready: !own.ready })}
      >
        {own.ready ? '✓ 확정했어요' : '이대로 확정'}
        <small>
          {readyCount}/{shared.members}명
        </small>
      </button>
    </div>
  );

  const events = turn.log.filter(
    (ev) => ev.team === me.id || (ev.kind !== 'deliver' && ev.owners.includes(me.id)),
  );
  const watching = r.stage === 'watch' && (
    <section className="tn-watch">
      {picker}
      {own.whistle && !b.paused && (
        <Whistle key={b.round + t.id} blown={own.whistle === 'blown'} onBlow={() => act('turnWhistle', {}, { whistle: 'blown' })} />
      )}
      <GuessResult b={b} picked={own.guess} />
      <strong>
        {own.whistle ? (
          turn.race ? '모든 열차가 함께 달려요!' : '우리 열차 차례예요!'
        ) : turn.act ? (
          <>
            지금 교실 화면은 <Tag b={b} id={turn.act.team} /> 차례예요
          </>
        ) : (
          '고개를 들어 교실 화면을 보세요'
        )}
      </strong>
      <TrainTrack t={t} here={here} team={shared} goal={shared.destination && code(b, shared.destination)} />
      <p>
        {turn.reveal
          ? '모든 동선을 공개하고 있어요'
          : shared.halted && shared.destination
            ? '막힌 길 앞에 멈췄어요'
            : shared.destination
              ? shared.done + '/' + shared.route.length + '칸 이동 · 석탄 ' + shared.fuel + '칸'
              : '배송 완료!'}
      </p>
      {events.length > 0 && (
        <ul>
          {events.map((ev, i) => (
            <li key={i}>
              <EventLine b={b} ev={ev} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  // 관람 때는 장면이 지나간 만큼만 바뀌는 공개 정보를 쓴다. 도착을 미리 알리지 않는다.
  const goalId = r.stage === 'watch' ? shared.destination : me.destination;
  const reached = r.stage === 'watch' && !goalId ? turn.log.find((ev) => ev.team === me.id && ev.kind === 'deliver') : undefined;
  const goalBar = r.stage !== 'finish' && (
    <GoalBar
      goal={goalId && code(b, goalId)}
      points={goalId ? cargoPoints(turn.cargo, goalId, !r.claimed.includes(goalId)) + (me.star ? STAR_POINTS : 0) : 0}
      left={r.stage === 'watch' ? shared.route.length - shared.done : need}
      arrived={reached?.kind === 'deliver' ? { station: code(b, reached.station), points: reached.points } : undefined}
      picking={own.map ? '목적지를 한 곳 골라요' : (pilot ?? '지도 담당') + ' 님이 고르는 중 · 의견을 말해요'}
    />
  );
  const mining = r.stage === 'mine' && (
    <>
      <div className="rl-meter">
        <div>
          <strong>
            <FlameIcon /> 석탄 {own.coal}칸
          </strong>
          <span>
            {own.coal >= need ? '도착할 만큼 모았어요' : '도착까지 ' + (need - own.coal) + '칸 더'} · 내가 캔{' '}
            {(own.dug / COAL).toFixed(1)}칸
          </span>
        </div>
        <progress max={need * COAL} value={Math.min(me.energy, need * COAL)} />
      </div>
      {me.question && (
        <RelayQuiz
          q={me.question}
          paused={b.paused}
          error={error}
          right="정답! 석탄을 더 캤어요."
          charging="자동 채굴"
          onAnswer={(answer, serial) => act('relayAnswer', { answer, serial })}
        />
      )}
    </>
  );
  return (
    <main
      ref={page}
      className={
        'rl rl-mobile tn-phone' + (r.stage === 'finish' || r.stage === 'commit' ? ' is-' + r.stage : '')
      }
    >
      {guide &&
        createPortal(
          <Suspense fallback={null}>
            <GuidedTutorial open onClose={() => setGuide(false)} />
          </Suspense>,
          document.body,
        )}
      {intro && (
        <TeamIntro auto={intro === 'auto'} t={t} here={here} me={view.me.playerName} goal={me.destination && r.stage !== 'watch' ? code(b, me.destination) : undefined} onClose={() => setIntro(null)} />
      )}
      <div className="rl-device" style={{ '--team': t.color, '--team-ink': t.textOnColor, '--team-dark': t.darkColor, '--team-soft': t.softBg } as CSSProperties}>
        <header className="tp-head">
          <button className="tp-mine" onClick={() => setIntro('manual')} aria-label="우리 열차 크게 보기">
            <TrainArt t={t} />
            <span>
              <small>우리 열차</small>
              <strong>
                {trainColorName(t)} {trainNumber(t)}호
              </strong>
            </span>
          </button>
          <span className="rl-fill" />
          <span className="tp-score">
            <b key={t.score}>
              {t.score}
              <i>점</i>
            </b>
            <small>
              {b.round}/{b.totalRounds}턴
            </small>
          </span>
          <Clock b={b} />
        </header>
        {r.stage !== 'finish' && <TurnSteps b={b} />}
        {goalBar}
        <OfflineBar connected={connected} name={view.me.playerName} onRetry={onRetry} />
        {away.length > 0 && r.stage !== 'finish' && (
          <div className="tp-away" role="status">
            {away.map((p) => p.name).join(', ')} 님 연결이 끊겼어요. QR을 다시 찍으면 돌아와요.
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        {caught && (
          <div className="tp-caught" role="status" key={caught.key}>
            <b>걸렸다!</b> {caught.text}
          </div>
        )}
        <div className="rl-body">
          {(b.paused || r.stage === 'finish') && (
            <button onClick={() => setGuide(true)}>모션 규칙 다시 보기</button>
          )}
          {r.stage === 'meet' && (
            <>
              {crew}
              {goalButtons}
              {budget}
              {modes}
              {map}
              {hint}
              {duty}
            </>
          )}
          {r.stage === 'commit' && (
            <>
              {picker}
              {modes}
              {brief}
              {map}
              {drawing && hint}
              {block}
              {crew}
              {details}
            </>
          )}
          {mining}
          {watching}
          {r.stage === 'finish' && (
            <>
              <RelayPodium b={b} mine={me.id} />
              <TurnResultPhone b={b} mine={me.id} strengths={own.strengths ?? []} />
              <TurnScores b={b} mine={me.id} />
            </>
          )}
        </div>
        {bottom}
      </div>
    </main>
  );
}
