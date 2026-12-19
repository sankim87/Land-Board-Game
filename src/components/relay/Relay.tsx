import React, { useState, useEffect, useRef } from 'react';
import { soundEngine } from '@platform/audio/soundEngine.js';
import type { PublicBoardView, StudentPrivateView } from '@junction/shared/types.js';
import { getAdjacentEdges, getOtherStation } from '@junction/shared/maps.js';
import { teamCount } from '@junction/shared/relay.js';
import { bestPath } from '@junction/shared/relayMap.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { FlameIcon, DriverCapIcon, BoltIcon, FlagIcon, ClockIcon } from '../icons/GameIcons.js';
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
export function RelayLaunch({ send, count, pack }: { send: Send; count: number; pack: string }) {
  const [size, set] = useState('10x10'),
    [signals, toggle] = useState(false),
    [mixed, change] = useState(false);
  return (
    <div className="rl-launch">
      <strong>동력은 퀴즈로, 운전은 한 칸씩 교대로</strong>
      <div>100 E마다 한 칸 · 중앙과 외곽을 번갈아 배송해요. 먼저 도착하면 5점, 이후에는 3점이에요.</div>
      <div>60초 운행 × 4회 · 작전 회의 30초 · 매번 역할 교대</div>
      <div className="rl-picks">
        {['6x6', '8x8', '10x10'].map((s) => (
          <button key={s} aria-pressed={s === size} onClick={() => set(s)}>
            {s.replace('x', ' × ')}
          </button>
        ))}
      </div>
      <label>
        문제팩{' '}
        <select value={+mixed} onChange={(e) => change(e.target.value === '1')}>
          <option value={0}>{pack}</option>
          <option value={1}>통합 샘플 90문항</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={signals} onChange={(e) => toggle(e.target.checked)} /> 2라운드 뒤
        빨간불 투표 · 2모둠부터
      </label>
      {signals && <div>두 후보 중 하나를 골라요. 3라운드에 처음 신호를 지날 때만 3초간 멈춰요.</div>}
      <button
        className="rl-go"
        disabled={count < 2}
        onClick={() => send('teacher:startRelay', { size, signals, mixed })}
      >
        {count < 2 ? '2명부터 출발 가능' : teamCount(count) + '모둠 출발하기 →'}
      </button>
    </div>
  );
}
function Clock({ b }: { b: Board }) {
  return (
    <strong className="rl-clock">
      <ClockIcon />
      {b.paused
        ? '일시 정지'
        : b.relay!.stage === 'finish'
          ? '완료'
          : Math.floor(b.timerRemainingSec / 60) +
            ':' +
            String(b.timerRemainingSec % 60).padStart(2, '0')}
    </strong>
  );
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
        우승 열차　
        {b.trains
          .filter((t) => t.score === top)
          .map((t) => t.numberLabel + '호')
          .join(' · ')}
        　{top}점
      </>
    );
  }
  if (r.stage === 'vote') return <>대표가 골라요. 첫 통과만 3초 정차해요. 동점이면 신호가 없어요.</>;
  if (r.stage === 'reveal')
    return (
      <>
        A {r.votes[0]}표　B {r.votes[1]}표 · {r.red.length ? signalList(b, r.red) : '동점으로 신호 없음'}
      </>
    );
  if (r.stage === 'plan')
    return (
      <>
        선두와 몇 점 차이인가요? 다음 배송역과 첫 방향을 정하세요.
        {b.round === 2 ? ' 다음 라운드는 선착 점수가 초기화돼요.' : ''}
      </>
    );
  if (r.red.length) return <>빨간불은 처음 한 번만 3초 정차 · {signalList(b, r.red)}</>;
  return <>동력 담당이 에너지를 채우면 운전 담당이 한 칸씩 번갈아 이동해요.</>;
}
function Scores({ b, mine }: { b: Board; mine?: string }) {
  const sorted = [...b.trains].sort((a, c) => c.score - a.score);
  return (
    <div className="rl-scores">
      <div className="rl-row rl-label">
        <span>순위</span>
        <span>열차</span>
        <span>현재 역</span>
        <span>에너지</span>
        <span>이번</span>
        <span>총점</span>
        <span>차이</span>
      </div>
      {sorted.map((t) => {
        const team = b.relay!.teams.find((x) => x.id === t.id)!;
        const gap = sorted[0].score - t.score;
        return (
          <div className={'rl-row ' + (mine === t.id ? 'rl-mine' : '')} key={t.id}>
            <b>{1 + sorted.findIndex((x) => x.score === t.score)}</b>
            <strong style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</strong>
            <b>{b.map.stations[t.stationId].code}</b>
            <span>{team.stop ? '정차 ' + team.stop : team.energy + ' E'}</span>
            <span>+{team.earned}</span>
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
}: {
  b: Board;
  send?: Send;
  open?: () => void;
  error?: string | null;
}) {
  const r = b.relay!,
    done = r.stage === 'finish';
  return (
    <main className="rl rl-host">
      <header>
        {img(done ? 'trophy-train' : 'locomotive-icon')}
        <div>
          <small>분기점　/　릴레이 배송</small>
          <h1>{headings[r.stage]}</h1>
        </div>
        <span className="rl-fill" />
        <b>{b.round} / 4 라운드</b>
        <Clock b={b} />
      </header>
      {error && <div role="alert">{error}</div>}
      <div className="rl-layout">
        <section className="rl-sheet rl-map">
          <TransitBoardCanvas board={b} fill phone rulers={false} defaultTilted={false} />
        </section>
        <aside>
          <section className="rl-sheet">
            <h2>
              <FlagIcon /> 모둠별 운행 기록
            </h2>
            <Scores b={b} />
          </section>
          <section className="rl-info">
            <b>
              {r.stage === 'plan'
                ? '전광판을 함께 보세요'
                : r.stage === 'finish'
                  ? '배송 완료'
                  : '중앙 ↔ 외곽 · 첫 배송 5점, 이후 3점'}
            </b>
            <div>
              <Notice b={b} />
            </div>
            {r.options.map((g, i) =>
              g.length ? (
                <div key={i} className={'rl-option opt' + i}>
                  {i ? 'B' : 'A'}　{signalList(b, g)}
                </div>
              ) : null,
            )}
          </section>
        </aside>
      </div>
      {send && (
        <footer>
          <button onClick={open}>전광판 열기</button>
          {!done && (
            <>
              <button onClick={() => send('teacher:togglePause')}>
                {b.paused ? '계속하기' : '일시 정지'}
              </button>
              {r.stage === 'plan' && (
                <button onClick={() => send('teacher:adjustTimer')}>회의 +15초</button>
              )}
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
    </main>
  );
}
export function RelayPhone({
  view,
  send,
  error,
}: {
  view: StudentPrivateView;
  send: Send;
  error?: string | null;
}) {
  const b = view.publicBoard,
    r = b.relay!,
    me = view.relay,
    t = b.trains.find((t) => t.id === me?.id),
    team = r.teams.find((x) => x.id === me?.id);
  const prev = useRef({ steps: team?.steps, score: t?.score });
  useEffect(() => {
    if (prev.current.score !== undefined && t && t.score > prev.current.score)
      soundEngine.playDelivery();
    else if (prev.current.steps !== undefined && team && team.steps > prev.current.steps)
      soundEngine.playRailClack();
    prev.current = { steps: team?.steps, score: t?.score };
  }, [team?.steps, t?.score]);
  if (!me || !t || !team) return <RelayHost b={b} />;
  const at = b.map.stations[t.stationId],
    q = me.question;
  const edges = getAdjacentEdges(b.map, t.stationId);
  const playing = r.stage === 'drive',
    driving = me.myTurn && playing && !b.paused && !team.stop;
  const pick = (edge: string | null) =>
    send('student:relayDrive', { edge, round: b.round, steps: team.steps });
  const answer = (a: string) =>
    send('student:relayAnswer', { answer: a, serial: q?.serial, round: b.round });
  const queued = me.queued && b.map.edges[me.queued];
  const goals = team.goals
    .map((id) => ({ id, dist: bestPath(b.map, at.id, [id]).length }))
    .sort((a, c) => a.dist - c.dist);
  const direct = bestPath(b.map, at.id, team.goals);
  const detour = r.red.length && !team.passed ? bestPath(b.map, at.id, team.goals, r.red) : [];
  const freePath = detour.length === direct.length && direct.some((id) => r.red.includes(id));
  const power = me.role === 'power';
  return (
    <main className="rl rl-mobile">
      <div className="rl-device">
        <header>
          <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
          <strong>{playing ? (power ? '동력 담당' : '운전 담당') : headings[r.stage]}</strong>
          <span className="rl-fill" />
          <span>{b.round}/4</span>
          <Clock b={b} />
        </header>
        {error && <div role="alert">{error}</div>}
        <div className="rl-body">
          <div className="rl-meter">
            <div>
              <strong>
                <BoltIcon />
                {team.energy} E
              </strong>
              <span>
                {team.stop
                  ? '신호 대기 ' + team.stop + '초'
                  : team.energy >= 100
                    ? '출발 가능 · ' + Math.floor(team.energy / 100) + '칸'
                    : 100 - team.energy + ' E 더 모으면 한 칸'}
              </span>
            </div>
            <progress max={100} value={Math.min(team.energy, 100)} />
          </div>
          {!playing ? (
            <>
              <div className="rl-info">
                <Notice b={b} />
              </div>
              <Scores b={b} mine={me.id} />
              {r.stage !== 'finish' && (
                <section className="rl-sheet rl-plan">
                  <h2>다음은 {power ? '운전' : '동력'} 담당</h2>
                  <p>
                    현재 {at.code} ·{' '}
                    {goals.map((g) => b.map.stations[g.id].code + ' ' + g.dist + '칸').join(' / ')}
                  </p>
                  {r.stage === 'vote' && (
                    <b>
                      {me.representative
                        ? '모둠의 의견을 모아 선택하세요'
                        : team.driver + ' 님이 투표해요'}
                    </b>
                  )}
                  {r.options.map((g, i) =>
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
            </>
          ) : (
            <>
              {q && (
                <section className="rl-sheet rl-quiz" key={q.serial}>
                  <div className="rl-sub">
                    <FlameIcon /> {q.category || '퀴즈'} · 정답 +{50 / team.miners.length} E
                    <span className="rl-fill" />
                    {q.charging ? '충전 ' + q.charging + '초' : '답해야 다시 충전'}
                  </div>
                  <h2>{q.question}</h2>
                  {q.feedback !== undefined ? (
                    <div className={'rl-feedback ' + (q.feedback ? '' : 'wrong')} role="status">
                      {q.feedback
                        ? '정답! +' + 50 / team.miners.length + ' E'
                        : '정답은 ' + q.correctAnswer + '예요.'}
                    </div>
                  ) : q.type === 'short' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        answer(String(new FormData(e.currentTarget).get('answer')));
                      }}
                    >
                      <input
                        name="answer"
                        aria-label="정답"
                        placeholder="답 입력"
                        required
                        maxLength={512}
                      />
                      <button disabled={b.paused}>보내기</button>
                    </form>
                  ) : (
                    q.choices.map((c, i) => (
                      <button key={i} disabled={b.paused} onClick={() => answer(c)}>
                        <span>{i + 1}</span>
                        {c}
                      </button>
                    ))
                  )}
                </section>
              )}
              {(!power || me.myTurn) && (
                <>
                  {r.red.length > 0 && (
                    <div className="rl-warn">
                      {team.stop
                        ? '신호에서 잠시 정차해요'
                        : team.passed
                          ? '이제 빨간불을 바로 통과해요'
                          : freePath
                            ? '같은 거리로 신호 피하기 · ' +
                              b.map.stations[getOtherStation(b.map.edges[detour[0]], at.id)].code +
                              ' 쪽'
                            : '빨간불은 첫 통과 때 3초 정차'}
                    </div>
                  )}
                  <div className="rl-sheet rl-track">
                    <div className="rl-location">
                      <FlagIcon />
                      현재 역 {at.code}
                    </div>
                    <TransitBoardCanvas
                      board={b}
                      phone
                      fill
                      rulers={false}
                      defaultTilted={false}
                      highlightTrainId={t.id}
                      fitStationIds={[
                        at.id,
                        ...team.goals,
                        ...edges.map((e) => getOtherStation(e, at.id)),
                      ]}
                      cameraKey={String(b.round)}
                      routeArrows
                      routeStartStationId={at.id}
                      routeOptionEdgeIds={new Set(driving ? edges.map((e) => e.id) : [])}
                      selectedEdgeId={me.queued}
                      onEdgeClick={
                        driving
                          ? (e) => {
                              if (edges.some((x) => x.id === e.id)) pick(e.id);
                            }
                          : undefined
                      }
                    />
                  </div>
                  <strong className="rl-turn">
                    {team.stop
                      ? '정차 후 자동으로 출발해요'
                      : me.myTurn
                        ? queued
                          ? b.map.stations[getOtherStation(queued, at.id)].code + ' 방향 예약됨'
                          : '내 차례예요. 한 칸을 고르세요'
                        : team.driver + ' 차례예요. 다음 길을 찾아보세요.'}
                  </strong>
                  <div className="rl-dirs">
                    {edges.map((e) => {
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
                          {!team.passed && r.red.includes(e.id) ? ' +3초' : ''}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <section className="rl-ticket">
                {t.deliveriesCompleted > 0 && (
                  <b className="rl-done">
                    배송 {t.deliveriesCompleted}건 완료 · 다음은{' '}
                    {r.inner.includes(team.goals[0]) ? '중앙' : '외곽'}역
                  </b>
                )}
                <strong>
                  <DriverCapIcon /> {at.code} · {t.score}점　운전 {team.driver}
                </strong>
                <div>
                  동력　{team.miners.join(' · ')}
                  <br />
                  운전　{team.drivers.join(' · ')}
                </div>
                <div className="rl-goals">
                  {goals.map((g) => (
                    <span key={g.id}>
                      {b.map.stations[g.id].code} <b>{g.dist}칸</b> · {r.claimed.includes(g.id) ? 3 : 5}
                      점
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
