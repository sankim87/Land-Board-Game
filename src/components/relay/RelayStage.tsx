// ============================================================================
// 릴레이 배송의 무대 연출: 최종 시상대, 라운드 결과 스팅어, 숨 고르기 카드, 효과음.
// - 시상대는 3위 → 2위 → 1위 순서로 단이 올라오고 그 위에 모둠 열차가 내려앉는다.
// - 효과음은 같은 브라우저에서 음악을 맡은 창(보통 전광판) 한 곳에서만 낸다.
// ============================================================================
import { useEffect, useRef, useState } from 'react';
import { soundEngine, type SfxCue } from '@platform/audio/soundEngine.js';
import type { PublicBoardView } from '@junction/shared/types.js';
import { regroupSeconds } from '@junction/shared/relay.js';
import { WORK_TOLL } from '@junction/shared/relayWorks.js';
import { cueOf } from '../board/actScene.js';
import { useAudioSnapshot, useOnChange } from '../../audio/useAudio.js';

type Board = PublicBoardView;
type Train = Board['trains'][number];

/** 공동 순위: 점수가 같으면 같은 순위, 다음 순위는 건너뛴다 (1, 1, 3). */
export function competitionRank(scores: number[], score: number) {
  return 1 + scores.filter((s) => s > score).length;
}

/** 턴제는 총점이 같으면 남은 석탄 칸 수로 순위를 가른다. 석탄은 1점을 넘지 못한다. */
export function finalScore(b: Board, t: Train) {
  return t.score + (b.relay?.turn?.teams.find((x) => x.id === t.id)?.coal ?? 0) / 10000;
}
/** 각 단이 올라오는 시각(초). 효과음과 CSS 지연이 같은 표를 쓴다. */
export const PODIUM_BEATS = { 3: 0.5, 2: 1.6, 1: 2.9, rest: 4.2 } as const;

function TrainToken({ t, small }: { t: Train; small?: boolean }) {
  return (
    <span className={'rl-token' + (small ? ' is-small' : '')}>
      <svg viewBox="0 0 96 62" aria-hidden>
        <path d="M16 15h12V7h8v8h28V9h20v35H10V27l6-12Z" fill={t.color} stroke="#0f2431" strokeWidth="3" strokeLinejoin="round" />
        <rect x="68" y="15" width="12" height="11" rx="2" fill="#dff4ff" stroke="#0f2431" strokeWidth="2.5" />
        <path d="M4 44h88" stroke="#0f2431" strokeWidth="4" strokeLinecap="round" />
        <circle cx="26" cy="49" r="8" fill="#22313a" stroke="#fff" strokeWidth="2.5" />
        <circle cx="50" cy="49" r="8" fill="#22313a" stroke="#fff" strokeWidth="2.5" />
        <circle cx="74" cy="49" r="8" fill="#22313a" stroke="#fff" strokeWidth="2.5" />
        <path d="M30 4c-4-6 6-6 3-1" fill="none" stroke="#ffffffb0" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
    </span>
  );
}

const CONFETTI = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 10) / 10,
  hue: ['#ffd24a', '#ff7a59', '#5fd3ff', '#9cff8a', '#ffffff', '#c68bff'][i % 6],
  spin: (i % 2 ? 1 : -1) * (240 + ((i * 47) % 300)),
}));

/** 최종 도착 순위 시상대. mine이 있으면 학생 폰용으로 우리 모둠을 강조한다. */
export function RelayPodium({ b, mine }: { b: Board; mine?: string }) {
  const trains = [...b.trains].sort((a, c) => finalScore(b, c) - finalScore(b, a));
  const scores = trains.map((t) => finalScore(b, t));
  const rankOf = (t: Train) => competitionRank(scores, finalScore(b, t));
  const coalOf = (t: Train) =>
    trains.some((o) => o !== t && o.score === t.score)
      ? b.relay?.turn?.teams.find((x) => x.id === t.id)?.coal
      : null;
  const rest = trains.filter((t) => rankOf(t) > 3);
  const me = trains.find((t) => t.id === mine);
  const myRank = me ? rankOf(me) : null;
  return (
    <section className={'rl-podium' + (mine ? ' is-phone' : '')} aria-label="최종 총점 시상대">
      <div className="rl-spot" aria-hidden />
      <div className="rl-confetti" aria-hidden>
        {CONFETTI.map((c, i) => (
          <i
            key={i}
            style={{
              left: c.left + '%',
              background: c.hue,
              animationDelay: PODIUM_BEATS[1] + 0.25 + c.delay + 's',
              ['--spin' as string]: c.spin + 'deg',
            }}
          />
        ))}
      </div>
      <div className="rl-cup">
        <img src="./assets/png/trophy-train.png" alt="" />
        최종 도착 순위
      </div>
      <div className="rl-steps">
        {([2, 1, 3] as const).map((rank) => {
          const group = trains.filter((t) => rankOf(t) === rank);
          if (!group.length) return <div key={rank} className={'rl-place is-empty place-' + rank} />;
          const at = PODIUM_BEATS[rank];
          return (
            <div
              key={rank}
              className={'rl-place place-' + rank + (group.some((t) => t.id === mine) ? ' is-mine' : '')}
              style={{ ['--at' as string]: at + 's' }}
            >
              <div className="rl-winners">
                {group.map((t) => (
                  <TrainToken key={t.id} t={t} small={group.length > (mine ? 1 : 2)} />
                ))}
              </div>
              <div className="rl-block">
                <span className="rl-medal">{rank}</span>
                {group.length > 1 && <small>공동 {rank}위</small>}
                <strong>{group[0].score}점</strong>
                {coalOf(group[0]) != null && <small>남은 석탄 {coalOf(group[0])}칸</small>}
              </div>
            </div>
          );
        })}
      </div>
      {rest.length > 0 && (
        <ol className="rl-rest" style={{ ['--at' as string]: PODIUM_BEATS.rest + 's' }}>
          {rest.map((t) => (
            <li key={t.id} className={t.id === mine ? 'is-mine' : ''}>
              <span>{rankOf(t)}위</span>
              <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
              <strong>{t.score}점</strong>
            </li>
          ))}
        </ol>
      )}
      {me && myRank && (
        <p className="rl-mine-rank" style={{ ['--at' as string]: PODIUM_BEATS.rest + 's' }}>
          우리 {me.numberLabel}호 · {myRank}위 · {me.score}점 · 배송 {me.deliveriesCompleted}건
        </p>
      )}
    </section>
  );
}

interface Highlight {
  key: string;
  label: string;
  trains: Train[];
  value: string;
}

/** 이번 라운드에서 가장 많이 번 모둠, 순위가 가장 많이 오른 모둠, 현재 선두. */
export function roundHighlights(b: Board, unit = '라운드'): Highlight[] {
  const r = b.relay!;
  const earned = (t: Train) => r.teams.find((x) => x.id === t.id)?.earned ?? 0;
  const now = b.trains.map((t) => t.score);
  const before = b.trains.map((t) => t.score - earned(t));
  const climb = (t: Train) =>
    competitionRank(before, t.score - earned(t)) - competitionRank(now, t.score);
  const out: Highlight[] = [];
  const bestGain = Math.max(0, ...b.trains.map(earned));
  if (bestGain > 0)
    out.push({
      key: 'gain',
      label: '이번 ' + unit + ' 최다 득점',
      trains: b.trains.filter((t) => earned(t) === bestGain),
      value: '+' + bestGain + '점',
    });
  const bestClimb = Math.max(0, ...b.trains.map(climb));
  if (bestClimb > 0)
    out.push({
      key: 'climb',
      label: '순위 상승',
      trains: b.trains.filter((t) => climb(t) === bestClimb),
      value: '▲ ' + bestClimb + '계단',
    });
  const workEarned = new Map<string, number>();
  for (const w of r.lastWorks ?? []) {
    if (w.paid.length > 0) {
      workEarned.set(w.team, (workEarned.get(w.team) ?? 0) + w.paid.length * WORK_TOLL);
    }
  }
  const bestWork = Math.max(0, ...workEarned.values());
  if (bestWork > 0)
    out.push({
      key: 'work',
      label: '역 공사 수확',
      trains: b.trains.filter((t) => (workEarned.get(t.id) ?? 0) === bestWork),
      value: '🚧 +' + bestWork + '점',
    });
  const top = Math.max(...now);
  out.push({
    key: 'lead',
    label: top > 0 ? '현재 선두' : '아직 모두 0점',
    trains: top > 0 ? b.trains.filter((t) => t.score === top) : [],
    value: top + '점',
  });
  return out;
}

/** 숨 고르기 동안 전광판 지도 위에 뜨는 라운드 결과. 처음 2.6초는 큰 스팅어, 이후 위쪽 띠로 줄어든다. */
export function RoundReport({ b }: { b: Board }) {
  const left = regroupSeconds(b);
  if (!left) return null;
  return <RoundReportCard b={b} left={left} key={'report-' + b.round} />;
}
function RoundReportCard({ b, left }: { b: Board; left: number }) {
  const [docked, setDocked] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const id = window.setTimeout(() => setDocked(true), 2800);
    return () => window.clearTimeout(id);
  }, []);
  const items = roundHighlights(b);
  return (
    <div className={'rl-report' + (docked ? ' is-docked' : '')} role="status">
      <div className="rl-report-title">
        <small>{b.round === b.totalRounds - 1 ? '마지막 라운드 전' : '다음 라운드 준비'}</small>
        <strong>{b.round}라운드 종료</strong>
      </div>
      <div className="rl-report-cards">
        {items.map((h, i) => (
          <div className={'rl-report-card is-' + h.key} key={h.key} style={{ ['--i' as string]: i }}>
            <small>{h.label}</small>
            <div>
              {h.trains.slice(0, 3).map((t) => (
                <b key={t.id} style={{ background: t.color, color: t.textOnColor }}>
                  {t.numberLabel}호
                </b>
              ))}
              {h.trains.length > 3 && <em>외 {h.trains.length - 3}</em>}
              <strong>{h.value}</strong>
            </div>
          </div>
        ))}
      </div>
      <p>
        지도에서 우리 열차를 찾아보세요 · <b>{left}초</b> 뒤 작전 회의
      </p>
    </div>
  );
}

/** 숨 고르기 동안 학생 폰: 폰을 내려놓고 전광판에서 찾을 것만 크게 보여 준다. */
export function RegroupCard({ b, mine }: { b: Board; mine: string }) {
  const t = b.trains.find((x) => x.id === mine);
  const team = b.relay!.teams.find((x) => x.id === mine);
  if (!t || !team) return null;
  const scores = b.trains.map((x) => x.score);
  const rank = competitionRank(scores, t.score);
  const top = Math.max(...scores);
  const workGain = (b.relay!.lastWorks ?? [])
    .filter((w) => w.team === mine)
    .reduce((sum, w) => sum + w.paid.length * WORK_TOLL, 0);
  return (
    <section className="rl-regroup" aria-label="우리 모둠 라운드 결과">
      <div className="rl-regroup-head">
        <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
        <strong>{b.round}라운드 결과</strong>
      </div>
      <div className="rl-regroup-grid">
        <div>
          <small>순위</small>
          <strong>{rank}위</strong>
        </div>
        <div>
          <small>이번 라운드</small>
          <strong>+{team.earned}점</strong>
        </div>
        <div>
          <small>총점</small>
          <strong>{t.score}점</strong>
        </div>
        <div>
          <small>현재 역</small>
          <strong>{b.map.stations[t.stationId]?.code ?? '-'}</strong>
        </div>
      </div>
      {workGain > 0 && (
        <div className="rl-regroup-work">
          🚧 우리 역 공사로 통행료 +{workGain}점 수확!
        </div>
      )}
      <p>
        {top > t.score ? '선두와 ' + (top - t.score) + '점 차이예요. ' : '지금 선두예요. '}
        폰을 내려놓고 전광판에서 <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b> 열차를 찾아보세요.
      </p>
    </section>
  );
}

/**
 * 릴레이 단계·득점·시상대 효과음. 음악을 맡은 창에서만 울린다.
 * 음악을 끈 경우에는 교사 조작 화면이 아닌 전광판(display)만 울린다.
 */
export function useRelayAudio(b: Board | null, display: boolean): void {
  const audio = useAudioSnapshot();
  const owner = audio.nowPlaying !== null || (audio.musicOff && display);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const play = (cue: SfxCue, delay = 0) => {
    if (ownerRef.current) soundEngine.play(cue, { delay });
  };
  const r = b?.relay;
  const regroup = b ? regroupSeconds(b) > 0 : false;
  const stageKey = r ? b!.round + ':' + r.stage + (regroup ? ':regroup' : '') : null;
  useOnChange(stageKey, (next, prev) => {
    if (!prev || !next || !r || !ownerRef.current) return;
    if (r.stage === 'drive') soundEngine.playWhistle();
    else if (regroup) {
      play('time-up');
      play('result', 0.5);
    } else if (r.stage === 'plan') play('phase');
    else if (r.stage === 'vote') play('card-flip');
    else if (r.stage === 'reveal') play('blocked');
    else if (r.stage === 'meet') play('phase');
    else if (r.stage === 'mine') play('phase-big');
    else if (r.stage === 'commit') play('card-flip');
    else if (r.stage === 'watch') play('phase-big');
    else if (r.stage === 'finish') {
      soundEngine.duck(6);
      play('phase-big');
      play('pass', PODIUM_BEATS[3]);
      play('agree', PODIUM_BEATS[2]);
      play('fanfare', PODIUM_BEATS[1]);
      play('confetti', PODIUM_BEATS[1] + 0.25);
      play('applause', PODIUM_BEATS[1] + 0.6);
    }
  });
  // 남은 5초: 운행과 회의 끝을 째깍 소리로 알린다.
  const sec = b && !b.paused && r && ['drive', 'plan', 'meet', 'mine', 'commit'].includes(r.stage) ? b.timerRemainingSec : -1;
  useOnChange(sec, (next) => {
    if (next > 0 && next <= 5) play(next <= 3 ? 'tick-urgent' : 'tick');
  });
  // 운행 중 어느 모둠이든 배송하면 전광판에서 팡.
  const total = b ? b.trains.reduce((a, t) => a + t.score, 0) : 0;
  useOnChange(total, (next, prev) => {
    if (r?.stage === 'drive' && next > prev && ownerRef.current) soundEngine.playDelivery();
  });
  // 관람 장면: 서버 시계가 1초 갈 때마다 다음 1초 안에 터질 소리를 화면과 같은 때에 예약한다.
  // 1초씩만 예약하므로 일시 정지하거나 건너뛰어도 소리가 남지 않는다.
  const beat = r?.stage === 'watch' && !b!.paused ? (r.turn?.clock ?? null) : null;
  useOnChange(beat, (next) => {
    const act = r?.turn?.act;
    if (next === null || !act) return;
    const t = next - act.start;
    if (t === 0) play('whoosh');
    for (const step of act.steps) {
      const wait = cueOf(step) - t;
      if (step.kind === 'move' || wait < 0 || wait >= 1) continue;
      if (step.kind === 'deliver') {
        play('fanfare', wait);
        if (step.first) play('confetti', wait + 0.2);
      } else {
        play('blocked', wait);
        if (step.kind === 'break' && step.owners.length) play('coin', wait + 1);
      }
    }
  });
  // 동선 공개: 동선이 켜지고 바리케이드가 떨어진 뒤 기적 소리와 함께 출발한다.
  const reveal = r?.stage === 'watch' ? !!r.turn?.reveal : null;
  useOnChange(reveal, (next, prev) => {
    if (next) {
      play('whoosh', 0.4);
      if (r?.turn?.barriers.length) play('crate', 2.7);
    } else if (prev && next === false && ownerRef.current) soundEngine.playWhistle();
  });
  // 운행 중 역 공사 통행료가 발생하면 배송음 직후 코인 소리.
  const tollCount = (r?.works ?? []).reduce((sum, w) => sum + w.paid.length, 0);
  useOnChange(tollCount, (next, prev) => {
    if (r?.stage === 'drive' && next > prev) play('coin', 0.24);
  });
  // 작전 회의 중 공사가 새로 놓이거나 옮겨지면 가벼운 상자 소리.
  const workPlanSig = r?.stage === 'plan'
    ? (r.works ?? []).map((w) => w.team + ':' + w.station).join('|')
    : '';
  useOnChange(workPlanSig, (next, prev) => {
    if (r?.stage === 'plan' && next && next !== prev) play('crate');
  });
}
