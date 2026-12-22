// 턴제 배송 화면: 대기실 출발 설정, 교실 화면(전광판·교사), 학생 폰 입구.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudentPrivateView } from '@junction/shared/types.js';
import { STAR_POINTS } from '@junction/shared/relayRoutes.js';
import {
  RELAY_ROUND_LIMIT,
  teamCount,
  type EnergyVisibility,
  type QuizOrder,
} from '@junction/shared/relay.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { FlagIcon } from '../icons/GameIcons.js';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import { Clock, headings, type Board, type Send } from './RelayParts.js';
import { RelayPodium, useRelayAudio } from './RelayStage.js';
import { TurnFeed, TurnNotice, TurnScores, TurnSteps } from './TurnHost.js';
import { TurnPhone } from './TurnPhone.js';
import './relay.css';
import './turns.css';
const img = (name: string) => <img src={'./assets/png/' + name + '.png'} alt="" />;
function Scope({ value, change }: { value: EnergyVisibility; change: (v: EnergyVisibility) => void }) {
  return (
    <label>
      상대 석탄{' '}
      <select value={value} onChange={(ev) => change(ev.target.value as EnergyVisibility)}>
        <option value="private">비공개</option>
        <option value="meeting">회의·확정만</option>
        <option value="live">항상 공개</option>
      </select>
    </label>
  );
}
export function RelayLaunch({ send, count, pack }: { send: Send; count: number; pack: string }) {
  const [size, set] = useState('10x10'),
    [balanced, setBalanced] = useState(true),
    [visibility, setScope] = useState<EnergyVisibility>('private'),
    [mixed, change] = useState(false),
    [quizOrder, setOrder] = useState<QuizOrder>('tiered'),
    [shuffleChoices, setShuffle] = useState(true);
  useEffect(() => change(false), [pack]);
  const orderText = { tiered: '난이도별', random: '전체 무작위', sequence: '순서대로' }[quizOrder];
  const scopeText = { private: '비공개', meeting: '회의만 공개', live: '항상 공개' }[visibility];
  return (
    <div className="rl-launch">
      <strong>회의 → 채굴 → 확정 → 관람을 5턴 반복해요</strong>
      <div className="rl-launch-meta">한 턴 약 2분 45초 · 전체 약 14분 · 역마다 3~9점 · 최대 5모둠</div>
      <div className="rl-picks" role="group" aria-label="지도 크기">
        {['8x8', '10x10'].map((s) => (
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
            <small>{'1점 차마다 석탄 +0.2칸 · ★길 +' + STAR_POINTS + '점'}</small>
          </span>
        </label>
      </div>
      <details className="rl-launch-more">
        <summary>
          <span>출제 · 공개 설정</span>
          <em>
            {orderText} · 보기 {shuffleChoices ? '섞기' : '유지'} · 석탄 {scopeText}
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
    <main className={'rl rl-host' + (done ? ' is-finish' : '') + (!send ? ' is-display' : '') + (r.stage === 'watch' ? ' is-watch' : '')}>
      <header>
        {img(done ? 'trophy-train' : 'locomotive-icon')}
        <div>
          <small>분기점　/　턴제 배송　·　방 {b.roomCode}</small>
          <h1 key={b.round + r.stage}>{headings[r.stage]}</h1>
        </div>
        <span className="rl-fill" />
        {!done && <TurnSteps b={b} />}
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
          {b.round} / {b.totalRounds} 턴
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
            <TurnFeed b={b} />
            {three ? (
              <LazyTransitBoard3D board={b} />
            ) : (
              <TransitBoardCanvas board={b} fill={r.stage !== 'watch'} />
            )}
          </section>
        )}
        <aside>
          <section className="rl-sheet">
            <h2>
              <FlagIcon /> 모둠별 운행 기록 <span className="rl-fill" />
              <small>
                {r.stage === 'watch'
                  ? '연료 공개'
                  : done
                    ? '남은 석탄 공개'
                    : r.stage === 'commit'
                      ? '확정 현황'
                      : '석탄 ' + (r.teams[0]?.energy == null ? '비공개' : '공개')}
              </small>
            </h2>
            <TurnScores b={b} />
          </section>
          <TurnNotice b={b} />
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
              {r.stage !== 'watch' && [-15, 15].map((deltaSec) => (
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
                {b.totalRounds >= RELAY_ROUND_LIMIT ? '최대 12' : '턴 +1'}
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
        createPortal(<GuidedTutorial open onClose={() => setGuide(false)} />, document.body)}
    </main>
  );
}
type PhoneProps = {
  view: StudentPrivateView;
  send: Send;
  error?: string | null;
  connected?: boolean;
};
/** 모둠이 있으면 작전 폰, 관전 학생이면 교실 화면과 같은 판을 본다. */
export function RelayPhone(props: PhoneProps) {
  return props.view.relay ? (
    <TurnPhone {...props} />
  ) : (
    <RelayHost b={props.view.publicBoard} error={props.error} connected={props.connected} />
  );
}
