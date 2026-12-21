import { useHops } from './useHops';
import { STAR_POINTS } from '@junction/shared/relayRoutes';
import { routeChoices } from './routeChoices.js';
import React, { useState, useEffect, useRef } from 'react';
import { soundEngine } from '@platform/audio/soundEngine.js';
import type { PublicBoardView, StudentPrivateView } from '@junction/shared/types.js';
import { getAdjacentEdges, getOtherStation } from '@junction/shared/maps.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import {
  regroupSeconds,
  RELAY_ROUND_LIMIT,
  teamCount,
  departureEnergy,
  relayRates,
  type EnergyVisibility,
  type QuizOrder,
} from '@junction/shared/relay.js';
import { bestPath } from '@junction/shared/relayMap.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { FlameIcon, DriverCapIcon, BoltIcon, FlagIcon, ClockIcon } from '../icons/GameIcons.js';
import { useRankFlip, useScoreDeltas } from '../display/DisplayEffects.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { createPortal } from 'react-dom';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import { WORK_COST, WORK_LEADER_COST, WORK_TOLL } from '@junction/shared/relayWorks.js';
import { WorkPlanner, WorkChips, WorkToast } from './RelayWorks.js';
import { competitionRank, RelayPodium, RoundReport, RegroupCard, useRelayAudio } from './RelayStage.js';
import './relay.css';
type Send = (action: string, payload?: Record<string, unknown>) => void;
type Board = PublicBoardView;
const headings = {
  drive: '배송 운행',
  plan: '모둠 작전 회의',
  vote: '빨간불 투표',
  reveal: '신호 발표',
  finish: '최종 도착 순위',
};
const img = (name: string) => <img src={'./assets/png/' + name + '.png'} alt="" />;
function Scope({ value, change }: { value: EnergyVisibility; change: (v: EnergyVisibility) => void }) {
  return (
    <label>
      상대 에너지{' '}
      <select value={value} onChange={(ev) => change(ev.target.value as EnergyVisibility)}>
        <option value="private">비공개</option>
        <option value="meeting">회의·투표·발표만</option>
        <option value="live">항상 공개</option>
      </select>
    </label>
  );
}
export function RelayLaunch({ send, count, pack }: { send: Send; count: number; pack: string }) {
  const [size, set] = useState('10x10'),
    [balanced, setBalanced] = useState(true),
    [visibility, setScope] = useState<EnergyVisibility>('private'),
    [signals, toggle] = useState(false),
    [mixed, change] = useState(false),
    [quizOrder, setOrder] = useState<QuizOrder>('tiered'),
    [shuffleChoices, setShuffle] = useState(true),
    [roadworks, setWorks] = useState(true);
  useEffect(() => change(false), [pack]);
  const orderText = { tiered: '난이도별', random: '전체 무작위', sequence: '순서대로' }[quizOrder];
  const scopeText = { private: '비공개', meeting: '회의만 공개', live: '항상 공개' }[visibility];
  return (
    <div className="rl-launch">
      <strong>동력은 퀴즈로, 운전은 한 칸씩 교대로</strong>
      <div className="rl-launch-meta">60초 × 4라운드 · 선착 5점 / 이후 3점 · 매 라운드 역할 교대</div>
      <div className="rl-picks">
        {['6x6', '8x8', '10x10'].map((s) => (
          <button key={s} aria-pressed={s === size} onClick={() => set(s)}>
            {s.replace('x', ' × ')}
          </button>
        ))}
      </div>
      <label className="rl-launch-row">
        문제팩{' '}
        <select value={+mixed} onChange={(e) => change(e.target.value === '1')}>
          <option value={0}>{pack}</option>
          <option value={1}>통합 샘플 90문항</option>
        </select>
      </label>
      <div className="rl-launch-rules">
        <label className={'rl-launch-rule' + (balanced ? ' is-on' : '')}>
          <input type="checkbox" checked={balanced} onChange={(e) => setBalanced(e.target.checked)} />
          <span>
            <strong>추격 지원</strong>
            <small>1점 차마다 +20 E · ★길 +{STAR_POINTS}점</small>
          </span>
        </label>
        <label className={'rl-launch-rule' + (roadworks ? ' is-on' : '')}>
          <input type="checkbox" checked={roadworks} onChange={(e) => setWorks(e.target.checked)} />
          <span>
            <strong>역 공사</strong>
            <small>{WORK_COST}·{WORK_LEADER_COST} E로 견제 · 배송 시 {WORK_TOLL}점</small>
          </span>
        </label>
        <label className={'rl-launch-rule' + (signals ? ' is-on' : '')}>
          <input type="checkbox" checked={signals} onChange={(e) => toggle(e.target.checked)} />
          <span>
            <strong>빨간불 투표</strong>
            <small>2R 뒤 선착 무료 · 뒤따르면 −1점</small>
          </span>
        </label>
      </div>
      <details className="rl-launch-more">
        <summary>
          <span>출제 · 공개 설정</span>
          <em>
            {orderText} · 보기 {shuffleChoices ? '섞기' : '유지'} · 에너지 {scopeText}
          </em>
        </summary>
        <div className="rl-launch-more-body">
          <label className="rl-launch-row">
            출제 방식
            <select value={quizOrder} onChange={(e) => setOrder(e.target.value as QuizOrder)}>
              <option value="tiered">라운드 난이도별 무작위</option>
              <option value="random">전체 문항 무작위</option>
              <option value="sequence">문제팩 순서대로</option>
            </select>
          </label>
          <label className="rl-launch-check">
            <input type="checkbox" checked={shuffleChoices} onChange={(e) => setShuffle(e.target.checked)} />
            객관식 보기 섞기 · OX 순서 유지
          </label>
          <Scope value={visibility} change={setScope} />
        </div>
      </details>
      <button
        className="rl-go"
        disabled={count < 2}
        onClick={() =>
          send('teacher:startRelay', {
            size,
            signals,
            roadworks,
            mixed,
            quizOrder,
            shuffleChoices,
            balanced,
            visibility,
          })
        }
      >
        {count < 2 ? '2명부터 출발 가능' : teamCount(count) + '모둠 출발하기 →'}
      </button>
    </div>
  );
}
function Clock({ b }: { b: Board }) {
  const sec = Math.max(0, Math.floor(b.timerRemainingSec));
  return (
    <strong className={'rl-clock' + (!b.paused && sec > 0 && sec <= 10 ? ' rl-last' : '')}>
      <ClockIcon />
      {b.paused && b.relay!.stage !== 'finish'
        ? '정지 ' + sec + '초'
        : b.relay!.stage === 'finish'
          ? '완료'
          : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}
    </strong>
  );
}
/** 공사 구간을 놓을 수 있는 회의인가 (마지막 운행 뒤에는 없다) */
function worksOpen(b: Board) {
  return b.round < b.totalRounds;
}
function signalList(b: Board, ids: string[]) {
  return ids
    .map((id) => {
      const e = b.map.edges[id];
      return b.map.stations[e.from].code + '–' + b.map.stations[e.to].code;
    })
    .join(' · ');
}
function Notice({ b }: { b: Board }) {
  const r = b.relay!;
  if (r.stage === 'finish') {
    const top = Math.max(...b.trains.map((t) => t.score));
    return (
      <>
        {'우승 열차 · '}
        {b.trains
          .filter((t) => t.score === top)
          .map((t) => t.numberLabel + '호')
          .join(' · ')}
        {' · '}
        {top}점
      </>
    );
  }
  if (r.stage === 'vote')
    return (
      <>
        대표가 한 표를 골라요. 다음 운행 때 선착은 무료, 뒤따르면 다음 배송 한 번만 −1점. 동점이면 신호가
        없어요.
      </>
    );
  if (r.stage === 'reveal')
    return (
      <>
        A {r.votes[0]}표　B {r.votes[1]}표 · {r.red.length ? signalList(b, r.red) : '동점으로 신호 없음'}
      </>
    );
  if (regroupSeconds(b))
    return (
      <>
        {b.round}라운드 종료 · 폰을 내려놓고 우리 열차의 위치와 점수를 확인해요. {regroupSeconds(b)}초 뒤
        작전 회의
      </>
    );
  if (r.stage === 'plan')
    return (
      <>
        역할 교대! 점수와 위치를 보고 다음 길을 정하세요.
        {r.roadworks && worksOpen(b) && (
          <> 🚧 대표 폰에서 남은 에너지로 배송역 공사를 걸 수 있어요.</>
        )}
        {r.paired && r.balanced && r.teams.length > 1 && (
          <> 앞선 모둠의 마지막 선로가 ★길 (+{STAR_POINTS}점).</>
        )}
        {b.round === 2 ? ' 다음 운행부터 선착 5점이 다시 열려요.' : ''}
        {r.options[0]?.length ? ' 곧 빨간불 후보 A·B를 투표해요.' : ''}
      </>
    );
  if (r.red.length)
    return (
      <>
        초록 구간은 선착 무료 · 빨간길은 다음 배송 −1점, 열차당 한 번
        <div className="rl-signals">
          {r.red.map((id) => (
            <span key={id} className={r.owners[id] ? 'taken' : ''}>
              {signalList(b, [id])} ·{' '}
              {r.owners[id]
                ?.map((owner) => b.trains.find((t) => t.id === owner)?.numberLabel + '호')
                .join('·') ?? '선착'}
            </span>
          ))}
        </div>
      </>
    );
  if (b.round === 1 && !r.claimed.length)
    return (
      <>
        {r.paired ? '두 역 중 한 곳을 골라요.' : '중앙 네 곳 중 한 역을 골라요.'} 운전은 미리 한 칸
        예약하고 동력은 문제를 풀어요.
      </>
    );
  if (b.round === b.totalRounds) return <>마지막 운행이에요. 총점이 같으면 함께 우승해요.</>;
  return <>도착하면 중앙과 외곽이 바뀌어요. 3점 역도 배송할 수 있어요.</>;
}
function Scores({ b, mine }: { b: Board; mine?: string }) {
  const sorted = [...b.trains].sort((a, c) => c.score - a.score);
  const ref = useRef<HTMLDivElement>(null);
  useRankFlip(ref, sorted.map((t) => t.id).join('|'));
  const delta = useScoreDeltas(sorted.map((t) => ({ trainId: t.id, score: t.score })));
  const scores = sorted.map(t => t.score);
  const publicEnergy = b.relay!.teams[0]?.energy != null;
  return (
    <div ref={ref} className="rl-scores">
      <div className="rl-row rl-label">
        <span>순위</span>
        <span>열차</span>
        <span>현재 역</span>
        <span>{publicEnergy ? '에너지' : '배송'}</span>
        <span>이번</span>
        <span>총점</span>
        <span>선두차</span>
      </div>
      {sorted.map((t) => {
        const team = b.relay!.teams.find((x) => x.id === t.id)!;
        const gap = sorted[0].score - t.score;
        return (
          <div
            data-flip-id={t.id}
            className={'rl-row ' + (mine === t.id ? 'rl-mine ' : '') + (delta[t.id] ? 'rl-gain' : '')}
            key={t.id}
          >
            <b>{competitionRank(scores, t.score)}</b>
            <strong style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</strong>
            <b>{b.map.stations[t.stationId].code}</b>
            <span>
              {team.energy == null ? t.deliveriesCompleted + '건' : team.energy + ' E'}
              {team.pending && b.relay!.stage !== 'finish' && <small className="rl-debt">다음 −1</small>}
            </span>
            <span>{delta[t.id] ? <b className="rl-pop">+{delta[t.id]}점!</b> : '+' + team.earned}</span>
            <b>{t.score}</b>
            <span>{gap ? '−' + gap : '선두'}</span>
          </div>
        );
      })}
    </div>
  );
}
export function RelayHost({
  b,
  send,
  open,
  error,
  connected = true,
}: {
  b: Board;
  send?: Send;
  open?: () => void;
  error?: string | null;
  connected?: boolean;
}) {
  const [three, setThree] = useState(true),
    [guide, setGuide] = useState(false);
  useEffect(() => {
    if (!b.paused) setGuide(false);
  }, [b.paused]);
  const r = b.relay!,
    done = r.stage === 'finish';
  useRelayAudio(b, !send);
  return (
    <main className={'rl rl-host' + (done ? ' is-finish' : '') + (!send ? ' is-display' : '')}>
      <header>
        {img(done ? 'trophy-train' : 'locomotive-icon')}
        <div>
          <small>분기점　/　릴레이 배송　·　방 {b.roomCode}</small>
          <h1 key={b.round + r.stage}>{regroupSeconds(b) ? '숨 고르기' : headings[r.stage]}</h1>
        </div>
        <span className="rl-fill" />
        {!done && (
          <div className="rl-view" role="group" aria-label="지도 보기">
            <button aria-pressed={three} onClick={() => setThree(true)}>
              3D
            </button>
            <button aria-pressed={!three} onClick={() => setThree(false)}>
              평면
            </button>
          </div>
        )}
        <AudioControls buttonClassName="rl-audio-btn" iconSize={18} />
        <b>
          {b.round} / {b.totalRounds} 라운드
        </b>
        <Clock b={b} />
      </header>
      {!connected && (
        <div role="alert" className="rl-offline">
          연결이 잠시 끊겼어요. 자동으로 다시 연결하고 있어요…
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="rl-layout">
        {done ? (
          <RelayPodium b={b} />
        ) : (
          <section className="rl-sheet rl-map">
            <RoundReport b={b} />
            <WorkToast b={b} />
            {three ? (
              <LazyTransitBoard3D board={b} />
            ) : (
              <TransitBoardCanvas board={b} fill phone rulers={false} defaultTilted={false} />
            )}
          </section>
        )}
        <aside>
          <section className="rl-sheet">
            <h2>
              <FlagIcon /> 모둠별 운행 기록 <span className="rl-fill" />
              <small>{r.teams[0]?.energy == null ? '에너지 비공개' : '에너지 공개'}</small>
            </h2>
            <Scores b={b} />
          </section>
          <section className="rl-info">
            <b>
              {r.stage === 'plan'
                ? '전광판을 함께 보세요'
                : r.stage === 'finish'
                  ? '배송 완료'
                  : '중앙 ↔ 외곽 · 역마다 선착 5점, 이후 3점'}
            </b>
            <div key={b.round + r.stage}>
              <Notice b={b} />
              {!regroupSeconds(b) &&
                r.stage === 'plan' &&
                r.balanced &&
                ' 다음 출발 때 선두와 1점 차마다 20 E씩, 최대 100 E를 더 받아요.'}
            </div>
            {!regroupSeconds(b) &&
              r.options.map((g, i) =>
                g.length ? (
                  <div key={i} className={'rl-option opt' + i}>
                    {i ? 'B' : 'A'}　{signalList(b, g)}
                  </div>
                ) : null,
              )}
            <WorkChips b={b} />
          </section>
        </aside>
      </div>
      {send && (
        <footer>
          <span className="rl-quiz-mode">
            {b.csvQuestionCount}문항 ·{' '}
            {{ tiered: '난이도별 무작위', random: '전체 무작위', sequence: '순서대로' }[r.quizOrder]} ·
            보기 {r.shuffleChoices ? '섞기' : '유지'}
          </span>
          {!done && (
            <Scope
              value={r.visibility}
              change={(visibility) => send('teacher:energyVisibility', { visibility })}
            />
          )}
          {b.paused && <button onClick={() => setGuide(true)}>규칙 보기</button>}
          <button onClick={open}>전광판 열기</button>
          {!done && (
            <>
              <button onClick={() => send('teacher:togglePause')}>
                {b.paused ? '계속하기' : '일시 정지'}
              </button>
              {[-15, 15].map((deltaSec) => (
                <button
                  key={deltaSec}
                  className="rl-time"
                  disabled={deltaSec < 0 ? b.timerRemainingSec <= 1 : b.timerRemainingSec >= 600}
                  onClick={() =>
                    send('teacher:adjustTimer', { deltaSec, round: b.round, stage: r.stage })
                  }
                >
                  {deltaSec < 0 ? '−15초' : '+15초'}
                </button>
              ))}
              <button
                disabled={b.totalRounds >= RELAY_ROUND_LIMIT}
                onClick={() => send('teacher:setTotalRounds', { totalRounds: b.totalRounds + 1 })}
              >
                {b.totalRounds >= RELAY_ROUND_LIMIT ? '최대 12R' : '라운드 +1'}
              </button>
              <button onClick={() => send('teacher:advancePhase')}>다음 단계 →</button>
            </>
          )}
          <button
            onClick={() => {
              if (done || window.confirm('현재 경기를 종료하고 대기실로 돌아갈까요?'))
                send('teacher:returnToLobby');
            }}
          >
            대기실
          </button>
        </footer>
      )}
      {guide &&
        b.paused &&
        createPortal(<GuidedTutorial relay open onClose={() => setGuide(false)} />, document.body)}
    </main>
  );
}
export function RelayPhone({
  view,
  send,
  error,
  connected = true,
}: {
  view: StudentPrivateView;
  send: Send;
  error?: string | null;
  connected?: boolean;
}) {
  const b = view.publicBoard,
    r = b.relay!,
    me = view.relay,
    t = b.trains.find((t) => t.id === me?.id),
    team = r.teams.find((x) => x.id === me?.id);
  const [guide, setGuide] = useState(false);
  const [pendingSerial, setPendingSerial] = useState<number | null>(null);
  const [pendingDestSteps, setPendingDestSteps] = useState<number | null>(null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.scrollTo(0, 0);
    setGuide(false);
  }, [r.stage, b.round, b.paused]);
  useEffect(() => {
    setPendingSerial(null);
  }, [me?.question?.serial, me?.question?.feedback, error]);
  useEffect(() => {
    if (pendingSerial === null) return undefined;
    const timer = window.setTimeout(() => setPendingSerial(null), 2500);
    return () => window.clearTimeout(timer);
  }, [pendingSerial]);
  useEffect(() => {
    setPendingDestSteps(null);
  }, [me?.destination, team?.steps, b.round, error]);
  useEffect(() => {
    if (pendingDestSteps === null) return undefined;
    const timer = window.setTimeout(() => setPendingDestSteps(null), 2500);
    return () => window.clearTimeout(timer);
  }, [pendingDestSteps]);

  const [refit, setRefit] = useState(0);
  const hop = useHops(b).find((h) => h.id === me?.id);
  const prev = useRef({ steps: team?.steps, score: t?.score });
  useEffect(() => {
    if (prev.current.score !== undefined && t && t.score > prev.current.score) {
      if (prev.current.steps !== undefined && team && team.steps > prev.current.steps)
        soundEngine.playDelivery();
      else soundEngine.play('coin');
    } else if (prev.current.steps !== undefined && team && team.steps > prev.current.steps)
      soundEngine.playRailClack();
    prev.current = { steps: team?.steps, score: t?.score };
  }, [team?.steps, t?.score]);
  if (!me || !t || !team) return <RelayHost b={b} error={error} connected={connected} />;
  const at = b.map.stations[t.stationId],
    q = me.question;
  const edges = getAdjacentEdges(b.map, t.stationId);
  const playing = r.stage === 'drive',
    choosing = r.paired && !me.destination,
    canAct = me.myTurn && playing && !b.paused,
    driving = canAct && !choosing;
  const marks = me.star ? [] : (me.marks ?? []);
  const workAt = (id: string) => (r.works ?? []).find((w) => w.station === id);
  const workToll = (id: string) => {
    const w = workAt(id);
    return w && w.team !== t.id && !w.paid.includes(t.id) ? WORK_TOLL : 0;
  };
  const points = (id: string, cost = Number(team.pending), star = me.star) =>
    Math.max(0, (r.claimed.includes(id) ? 3 : 5) - cost - workToll(id) + (star ? STAR_POINTS : 0));
  const closer = (goal: string, distance: number) =>
    r.teams.filter(
      (o) =>
        o.id !== t.id &&
        o.goals.includes(goal) &&
        bestPath(b.map, b.trains.find((x) => x.id === o.id)!.stationId, [goal]).length < distance,
    ).length;
  const { blocked, direct, rivalEdge, detour } = routeChoices(b, t.id, me.destination);
  const pick = (edge: string | null) =>
    send('student:relayDrive', {
      edge,
      round: b.round,
      steps: team.steps,
      acceptRed: !!edge && blocked.includes(edge),
    });
  const answer = (a: string) => {
    if (!q || b.paused || pendingSerial === q.serial) return;
    const trimmed = a.trim();
    if (!trimmed) return;
    setPendingSerial(q.serial);
    send('student:relayAnswer', { answer: trimmed, serial: q.serial, round: b.round });
  };
  const chooseDestination = (station: string) => {
    if (!canAct || pendingDestSteps === team.steps) return;
    setPendingDestSteps(team.steps);
    send('student:relayDestination', {
      round: b.round,
      steps: team.steps,
      station,
    });
  };
  const queued = me.queued && b.map.edges[me.queued];
  const goals = (me.destination ? [me.destination] : team.goals)
    .map((id) => ({ id, dist: bestPath(b.map, at.id, [id]).length }))
    .sort((a, c) => a.dist - c.dist);
  const summarize = (path: string[], cost: number) => {
    const split = direct.findIndex((edge, i) => edge !== detour[i]);
    const first = path
      .slice(0, split + 1)
      .reduce((pos, id) => getOtherStation(b.map.edges[id], pos), at.id);
    const next = b.map.stations[first];
    const end = path.reduce((pos, id) => getOtherStation(b.map.edges[id], pos), at.id);
    const hasStar = !!me.star || path.some((id) => marks.includes(id));
    return (
      <>
        <b>
          {next.code} 쪽 · {path.length}칸
        </b>
        <span>
          {b.map.stations[end].code} 도착 · {!r.claimed.includes(end) && '선착 '}
          {points(end, cost, hasStar)}점{hasStar && ' ★'}
        </span>
      </>
    );
  };
  const zone = r.inner.includes(team.goals[0]) ? '중앙' : '외곽';
  const nearby = goals
    .slice(0, 2)
    .map((g) => b.map.stations[g.id].code + ' ' + g.dist + '칸')
    .join(' · ');
  const energy = Math.floor(me.energy),
    assist =
      r.balanced && r.stage !== 'finish' && !playing
        ? departureEnergy(
            Math.max(...b.trains.map((x) => x.score)) - t.score,
            relayRates.balanced.assist,
          )
        : 0;
  const goal = me.destination ? b.map.stations[me.destination] : null;
  const bearing = goal
    ? ['↖', '↑', '↗', '←', '•', '→', '↙', '↓', '↘'][
        4 + 3 * Math.sign(goal.row - at.row) + Math.sign(goal.col - at.col)
      ]
    : '';
  const location = (
    <div className="rl-locator">
      <b>현재 {at.code}</b>
      {goal ? (
        <span>
          ⚑ {goal.code} {bearing} · {goals[0].dist}칸
        </span>
      ) : (
        <span>{nearby}</span>
      )}
    </div>
  );
  const power = me.role === 'power';
  return (
    <main ref={page} className={'rl rl-mobile' + (r.stage === 'finish' ? ' is-finish' : '')}>
      {guide &&
        createPortal(<GuidedTutorial relay open onClose={() => setGuide(false)} />, document.body)}
      <div className="rl-device">
        <header>
          <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
          <strong>
            {playing
              ? power
                ? '동력 담당'
                : '운전 담당'
              : regroupSeconds(b)
                ? '숨 고르기'
                : headings[r.stage]}
          </strong>
          <span className="rl-fill" />
          <span>
            {b.round}/{b.totalRounds}
          </span>
          <Clock b={b} />
        </header>
        {!connected && (
          <div role="alert" className="rl-offline">
            연결이 잠시 끊겼어요. 자동으로 다시 연결하고 있어요…
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        <div className="rl-body">
          {(b.paused || r.stage === 'finish') && (
            <button onClick={() => setGuide(true)}>모션 규칙 다시 보기</button>
          )}

          {!regroupSeconds(b) && r.stage !== 'finish' && (
            <div className={'rl-meter ' + (energy >= 100 ? 'rl-ready' : '')}>
              <div>
                <strong>
                  <BoltIcon />
                  {energy} E
                </strong>
                <span>
                  {hop ? (
                    <b className="rl-hop" role="status" key={hop.steps}>
                      {hop.number}호 · {b.map.stations[hop.from]?.code ?? hop.from} →{' '}
                      {b.map.stations[hop.at]?.code ?? at.code}
                      {hop.gain > 0 && ' · 배송 +' + hop.gain + '점'}
                    </b>
                  ) : !playing ? (
                    assist ? (
                      '추격 +' + assist + ' E · 합계 ' + (energy + assist) + ' E'
                    ) : (
                      '다음 운행에 그대로 이월'
                    )
                  ) : energy >= 100 ? (
                    (() => {
                      const readySteps = Math.floor(energy / 100);
                      const readyUnit = readySteps === 1 ? '한 칸 준비' : `${readySteps}칸 준비`;
                      if (me.queued) return '예약 완료 · 출발 준비';
                      if (choosing) return `${readyUnit} · 배송역 선택`;
                      if (power && !me.myTurn) return `${readyUnit} · 운전 선택 대기`;
                      return `${readyUnit} · 방향 선택`;
                    })()
                  ) : (
                    100 - energy + ' E 더 모으면 한 칸'
                  )}
                </span>
              </div>
              <progress max={100} value={Math.min(energy, 100)} />
            </div>
          )}
          <WorkToast b={b} mine={me.id} />
          {team.pending && r.stage !== 'finish' && (
            <div role="status" className="rl-warn">
              빨간길 통과 · 다음 배송 한 번만 −1점
            </div>
          )}
          {!playing ? (
            (() => {
              const worksActive = !regroupSeconds(b) && r.stage === 'plan' && !!r.roadworks && worksOpen(b);
              return (
                <>
                  {worksActive && <WorkPlanner b={b} me={me} send={send} />}
                  {!worksActive && (
                    <div className="rl-info">
                      <Notice b={b} />
                    </div>
                  )}
                  {!regroupSeconds(b) && r.stage !== 'finish' && (
                    <section className="rl-sheet rl-plan">
                      <h2>다음은 {power ? '운전' : '동력'} 담당</h2>
                      <p>
                        현재 {at.code} · {zone} 목표{' '}
                        {goals.map((g) => b.map.stations[g.id].code + ' ' + g.dist + '칸').join(' / ')}
                      </p>
                      {r.stage === 'plan' && me.star && <p>★ 다음 배송 +{STAR_POINTS}점 확보</p>}
                      {r.stage === 'plan' && r.options[0]?.length > 0 && <b>곧 투표할 빨간불 후보</b>}
                      {r.stage === 'vote' && (
                        <b>
                          {me.representative
                            ? '모둠의 의견을 모아 선택하세요'
                            : team.driver + ' 님이 투표해요'}
                        </b>
                      )}
                      {!regroupSeconds(b) &&
                        r.options.map((g, i) =>
                          g.length ? (
                            <button
                              className={'rl-option opt' + i}
                              key={i}
                              disabled={b.paused || !me.representative || r.stage !== 'vote'}
                              onClick={() => send('student:relayVote', { vote: i, round: b.round })}
                            >
                              {me.vote === i ? '✓ ' : ''}
                              {i ? 'B' : 'A'}　{signalList(b, g)}
                            </button>
                          ) : null,
                        )}
                    </section>
                  )}
                  {worksActive && (
                    <div className="rl-info">
                      <Notice b={b} />
                    </div>
                  )}
                  {r.stage === 'finish' && <RelayPodium b={b} mine={me.id} />}
                  {regroupSeconds(b) > 0 && <RegroupCard b={b} mine={me.id} />}
                  <Scores b={b} mine={me.id} />
                  {!regroupSeconds(b) && r.stage !== 'finish' && r.paired && !worksActive && (
                    <div className="rl-sheet rl-track">
                      <div className="rl-location">우리 모둠 작전 지도</div>
                      <TransitBoardCanvas
                        board={b}
                        relayRoute={me}
                        phone
                        fill
                        rulers={false}
                        defaultTilted={false}
                        highlightTrainId={t.id}
                      />
                    </div>
                  )}
                </>
              );
            })()
          ) : (
            <>
              {power && !me.myTurn && location}
              {q && (
                <section className="rl-sheet rl-quiz" key={q.serial}>
                  <div className="rl-sub">
                    <FlameIcon /> {q.category || '퀴즈'}
                    <span className="rl-fill" />
                    {q.feedback !== undefined
                      ? '다음 문제 준비 중'
                      : q.charging
                        ? '자동 충전 ' + q.charging + '초'
                        : '충전 멈춤'}
                  </div>
                  {!q.charging && q.feedback === undefined && (
                    <div role="status" className="rl-warn">
                      답을 보내면 다음 문제에서 다시 충전돼요.
                    </div>
                  )}
                  <h2>{q.question}</h2>
                  {q.feedback !== undefined ? (
                    <div className={'rl-feedback ' + (q.feedback ? '' : 'wrong')} role="status">
                      {q.feedback
                        ? '정답! 에너지를 더 채웠어요.'
                        : '정답은 ' + q.correctAnswer + '예요.'}
                    </div>
                  ) : q.type === 'short' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        answer(String(new FormData(e.currentTarget).get('answer') ?? ''));
                      }}
                    >
                      <input
                        name="answer"
                        aria-label="정답"
                        placeholder="답 입력"
                        required
                        maxLength={512}
                        disabled={b.paused || pendingSerial === q.serial}
                      />
                      <button disabled={b.paused || pendingSerial === q.serial}>보내기</button>
                    </form>
                  ) : (
                    q.choices.map((c, i) => (
                      <button
                        key={i}
                        disabled={b.paused || pendingSerial === q.serial}
                        onClick={() => answer(c)}
                      >
                        <span>{i + 1}</span>
                        {c}
                      </button>
                    ))
                  )}
                </section>
              )}
              {(!power || me.myTurn) && (
                <>
                  {me.reroute && (
                    <div role="status" className="rl-warn">
                      예약한 길이 빨간불로 바뀌었어요. 다시 골라 주세요.
                    </div>
                  )}
                  {rivalEdge && detour.length > 0 ? (
                    <section className="rl-choice" aria-label="직진과 우회 비교">
                      <strong>
                        {r.owners[rivalEdge]
                          .map((id) => b.trains.find((x) => x.id === id)?.numberLabel + '호')
                          .join('·')}
                        가 먼저 통과했어요
                      </strong>
                      <div>
                        <div>
                          <small>직진 · −1점</small>
                          {summarize(direct, 1)}
                        </div>
                        <div>
                          <small>우회 · 현재 무료</small>
                          {summarize(detour, 0)}
                        </div>
                      </div>
                    </section>
                  ) : (
                    !choosing &&
                    r.red.length > 0 &&
                    !team.pending && (
                      <div className="rl-tip">
                        {team.passed
                          ? '이제 어느 신호든 무료예요'
                          : '초록은 선착 무료 · 빨간길은 다음 배송 −1점'}
                      </div>
                    )
                  )}
                  <div className="rl-sheet rl-track">
                    <button
                      type="button"
                      className="rl-location"
                      aria-label={'현재 ' + at.code + ' · ' + nearby + ' · 지도 다시 맞추기'}
                      onClick={() => setRefit((n) => n + 1)}
                    >
                      {location}
                      <small>
                        {me.star
                          ? '★ +' + STAR_POINTS + '점 확보'
                          : goal
                            ? (r.claimed.includes(goal.id) ? '도착 ' : '선착 ') + points(goal.id) + '점'
                            : '목적지 후보'}{' '}
                        · 다시 찾기
                      </small>
                    </button>
                    <TransitBoardCanvas
                      board={b}
                      relayRoute={me}
                      phone
                      fill
                      rulers={false}
                      defaultTilted={false}
                      highlightTrainId={t.id}
                      fitStationIds={[
                        at.id,
                        ...goals.map((g) => g.id),
                        ...edges.map((e) => getOtherStation(e, at.id)),
                      ]}
                      cameraKey={
                        refit +
                        ':' +
                        b.round +
                        ':' +
                        t.deliveriesCompleted +
                        ':' +
                        (me.destination ?? '')
                      }
                      routeArrows
                      routeStartStationId={at.id}
                      routeOptionEdgeIds={new Set(driving ? edges.map((e) => e.id) : [])}
                      selectedEdgeId={me.queued}
                      onEdgeClick={
                        driving
                          ? (e) => {
                              if (edges.some((x) => x.id === e.id))
                                pick(me.queued === e.id ? null : e.id);
                            }
                          : undefined
                      }
                    />
                  </div>
                  <strong
                    role="status"
                    className={'rl-turn' + (canAct ? ' rl-active' : '')}
                    key={team.steps}
                  >
                    {choosing
                      ? me.myTurn
                        ? '배송할 역을 고르세요 · 도착까지 고정'
                        : team.driver + ' 님이 배송역 선택 중'
                      : me.myTurn
                        ? queued
                          ? b.map.stations[getOtherStation(queued, at.id)].code + ' 방향 예약됨'
                          : energy < 100
                            ? '내 차례 · 한 칸 미리 예약하기'
                            : '내 차례 · 한 칸을 고르세요'
                        : team.driver + ' 운전 중 · 다음은 내 차례'}
                  </strong>
                  <div className="rl-dirs">
                    {choosing
                      ? goals.map((g) => {
                          const claimed = r.claimed.includes(g.id);
                          const rivals = claimed ? 0 : closer(g.id, g.dist);
                          const w = workAt(g.id);
                          const toll = workToll(g.id);
                          const ownerLabel = w
                            ? b.trains.find((x) => x.id === w.team)?.numberLabel
                            : '';
                          return (
                            <button
                              key={g.id}
                              className={'rl-destination' + (toll > 0 ? ' has-work' : '')}
                              disabled={!canAct || pendingDestSteps === team.steps}
                              onClick={() => chooseDestination(g.id)}
                            >
                              <b>
                                {b.map.stations[g.id].code} · {g.dist}칸
                              </b>
                              <small>
                                {!claimed && '선착 '}
                                {points(g.id)}점{rivals > 0 && ' · 더 가까운 ' + rivals + '팀'}
                              </small>
                              {toll > 0 && (
                                <small className="rl-dest-work">
                                  🚧 {ownerLabel}호 공사 −{toll}
                                </small>
                              )}
                            </button>
                          );
                        })
                      : edges.map((e) => {
                          const s = b.map.stations[getOtherStation(e, at.id)];
                          return (
                            <button
                              key={e.id}
                              disabled={!driving}
                              aria-pressed={me.queued === e.id}
                              onClick={() => pick(me.queued === e.id ? null : e.id)}
                            >
                              {s.row < at.row ? '↑' : s.row > at.row ? '↓' : s.col < at.col ? '←' : '→'}{' '}
                              {s.code}
                              {marks.includes(e.id) && <span aria-label="별길">★</span>}
                              {blocked.includes(e.id) ? (
                                <small className="rl-debt">−1점</small>
                              ) : r.red.includes(e.id) && !r.owners[e.id] ? (
                                <small> 선착</small>
                              ) : null}
                            </button>
                          );
                        })}
                  </div>
                </>
              )}
              <section className="rl-ticket">
                <b>
                  {view.me.playerName} · 우리 모둠 {t.score}점 ·{' '}
                  {r.teams[0]?.energy == null ? '에너지 비공개' : '에너지 공개 중'}
                </b>
                {t.deliveriesCompleted > 0 && (
                  <b className="rl-done">
                    배송 {t.deliveriesCompleted}건 완료 · 다음은 {zone}역
                  </b>
                )}
                <strong>
                  <DriverCapIcon /> {at.code} · 운전 {team.driver}
                </strong>
                <div>
                  동력　{team.miners.join(' · ')}
                  <br />
                  운전　{team.drivers.join(' · ')}
                </div>
                <b>
                  {zone} 배송역{goals.length === 1 ? '으로 가세요' : ' 중 한 곳을 골라요'}
                  {goals.some(({ id }) => r.claimed.includes(id))
                    ? ' · 선착이 끝나도 배송 가능해요'
                    : ''}
                </b>
                <div className="rl-goals">
                  {goals.map((g) => (
                    <span key={g.id}>
                      {b.map.stations[g.id].code} <b>{g.dist}칸</b> · {points(g.id)}점
                    </span>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
