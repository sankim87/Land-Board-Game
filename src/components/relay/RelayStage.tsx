// ============================================================================
// 턴제 배송의 무대 연출: 최종 시상대, 턴 하이라이트, 효과음.
// - 시상대는 3위 → 2위 → 1위 순서로 단이 올라오고 그 위에 모둠 열차가 내려앉는다.
// - 효과음은 같은 브라우저에서 음악을 맡은 창(보통 전광판) 한 곳에서만 낸다.
// ============================================================================
import { useRef } from 'react';
import { soundEngine, type SfxCue } from '@platform/audio/soundEngine.js';
import type { PublicBoardView } from '@junction/shared/types.js';
import { useAudioSnapshot, useOnChange } from '../../audio/useAudio.js';

type Board = PublicBoardView;
type Train = Board['trains'][number];

/** 공동 순위: 점수가 같으면 같은 순위, 다음 순위는 건너뛴다 (1, 1, 3). */
export function competitionRank(scores: number[], score: number) {
  return 1 + scores.filter((s) => s > score).length;
}

/** 턴제는 총점이 같으면 남은 석탄 칸 수로 순위를 가른다. 석탄은 1점을 넘지 못한다. */
export function finalScore(b: Board, t: Train) {
  return t.score + (b.relay?.turn.teams.find((x) => x.id === t.id)?.coal ?? 0) / 10000;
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
      ? b.relay?.turn.teams.find((x) => x.id === t.id)?.coal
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

/** 이번 턴에서 가장 많이 번 모둠, 순위가 가장 많이 오른 모둠, 현재 선두. */
export function roundHighlights(b: Board): Highlight[] {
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
      label: '이번 턴 최다 득점',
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
  const top = Math.max(...now);
  out.push({
    key: 'lead',
    label: top > 0 ? '현재 선두' : '아직 모두 0점',
    trains: top > 0 ? b.trains.filter((t) => t.score === top) : [],
    value: top + '점',
  });
  return out;
}

/**
 * 단계·득점·시상대 효과음. 음악을 맡은 창에서만 울린다.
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
  const stageKey = r ? b!.round + ':' + r.stage : null;
  useOnChange(stageKey, (next, prev) => {
    if (!prev || !next || !r || !ownerRef.current) return;
    if (r.stage === 'meet') play('phase');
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
  // 남은 5초: 단계 끝을 째깍 소리로 알린다.
  const sec = b && !b.paused && r && ['meet', 'mine', 'commit'].includes(r.stage) ? b.timerRemainingSec : -1;
  useOnChange(sec, (next) => {
    if (next > 0 && next <= 5) play(next <= 3 ? 'tick-urgent' : 'tick');
  });
  // 관람 중 어느 모둠이든 배송하면 전광판에서 팡.
  const total = b ? b.trains.reduce((a, t) => a + t.score, 0) : 0;
  useOnChange(total, (next, prev) => {
    if (r?.stage === 'watch' && next > prev && ownerRef.current) soundEngine.playDelivery();
  });
  // 관람 중 열차가 바리케이드에 부딪히면 쿵.
  const crashes = r?.stage === 'watch' ? r.turn.log.filter((x) => x.kind !== 'deliver').length : 0;
  useOnChange(crashes, (next, prev) => {
    if (next > prev) play('blocked');
  });
  // 동선 공개: 동선이 켜지고 바리케이드가 떨어진 뒤 기적 소리와 함께 출발한다.
  const reveal = r?.stage === 'watch' ? r.turn.reveal : null;
  useOnChange(reveal, (next, prev) => {
    if (next) {
      play('whoosh', 0.4);
      if (r?.turn.barriers.length) play('crate', 2.7);
    } else if (prev && next === false && ownerRef.current) soundEngine.playWhistle();
  });
  const firsts = r?.stage === 'watch' ? r.turn.log.filter((x) => x.kind === 'deliver' && x.first).length : 0;
  useOnChange(firsts, (next, prev) => {
    if (next > prev) play('confetti', 0.2);
  });
}
