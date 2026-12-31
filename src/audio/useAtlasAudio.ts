import { FINALE_BEATS } from '../components/color-atlas/atlasFinaleBeats.js';
import { FLIGHT_MS, FLIP_WAIT_MS, THROW_WAIT_MS } from '../components/color-atlas/atlasRevealTiming.js';
import { METEOR_LAND_MS, duelPaintMs, duelVerdictMs } from '../../games/color-atlas/engine/revealStage.js';
import { useEffect } from 'react';
import { soundEngine, type MusicTrack, type SfxCue } from '../../platform/audio/soundEngine.js';
import type { AtlasPhase, AtlasPrivateView, AtlasPublicView } from '../../games/color-atlas/engine/atlasGame.js';
import { COUNTDOWN_FROM_SEC, countdownSeries } from './countdownCue.js';
import { useMusic, useOnChange } from './useAudio.js';

/** 컬러 아틀라스 단계 → 배경음악. 마지막 라운드·피버 라운드는 빠른 곡. */
export function atlasTrackFor(pub: Pick<AtlasPublicView, 'phase' | 'round' | 'maxRounds' | 'feverRound'> | null): MusicTrack | null {
  if (!pub) return null;
  if (pub.phase === 'LOBBY') return 'atlas-lobby';
  if (pub.phase === 'RESULT') return 'atlas-result';
  const finalStretch = pub.feverRound || (pub.maxRounds > 0 && pub.round >= pub.maxRounds);
  return finalStretch ? 'atlas-tense' : 'atlas-play';
}

const PHASE_CUE: Partial<Record<AtlasPhase, () => void>> = {
  CHARGE: () => soundEngine.play('phase'),
  DEPLOY: () => soundEngine.play('phase'),
  LIGHTNING: () => {
    soundEngine.duck(1.6);
    soundEngine.play('lightning');
  },
  REVEAL: () => {
    soundEngine.duck(1.6);
    soundEngine.play('phase-big');
  },
  RESULT: () => soundEngine.play('result'),
};

// Only schedule cues while the finale is actually visible. Skipping it cancels future beats.
export function useFinaleAudio(teamCount: number) {
  useEffect(() => {
    soundEngine.duck(FINALE_BEATS.end);
    const timers: number[] = [];
    const cue = (name: SfxCue, at: number, gain = 1) => {
      timers.push(window.setTimeout(() => soundEngine.play(name, { gain }), at * 1000));
    };
    for (let i = 0; i < teamCount; i++)
      cue('coin', FINALE_BEATS.bars + i * FINALE_BEATS.barGap + 0.5, 0.6);
    cue('fanfare', FINALE_BEATS.winner);
    cue('confetti', FINALE_BEATS.winner + 0.3);
    cue('applause', FINALE_BEATS.winner + 0.7);
    return () => {
      timers.forEach(id => window.clearTimeout(id));
      soundEngine.duck(0.12, 1);
    };
  }, [teamCount]);
}

const HOST_SFX: SfxCue[] = [
  'ui-tap', 'ui-toggle', 'phase', 'phase-big', 'lightning', 'result', 'confetti', 'applause', 'coin', 'fanfare',
  'join', 'leave', 'whoosh', 'blocked', 'capture', 'card-flip', 'crate', 'tick', 'tick-urgent', 'time-up',
];
const STUDENT_SFX: SfxCue[] = [
  'ui-tap', 'correct', 'wrong', 'mission', 'coins-pour', 'sos', 'drone', 'whoosh', 'result', 'lightning', 'blocked',
];

/** 소리를 미리 걸어 두는 여유(ms). 이만큼 화면이 멈춰도 10초 알림이 제때 난다. */
const COUNTDOWN_LEAD_MS = 3000;

/** 마감 10초 전부터 센다. 음악을 줄여 초 세는 소리가 앞에 나오게 한다. timerEndsAt을 기기 시계로 센다. */
function useCountdownTicks(pub: AtlasPublicView | null): void {
  const endsAt = pub && !pub.paused ? pub.timerEndsAt : null;
  const phase = pub?.phase;
  useEffect(() => {
    if (!endsAt || !phase) return undefined;
    const leftMs = () => endsAt - Date.now();
    let cancel = () => undefined as void;
    let ducked = false;
    const book = window.setTimeout(() => {
      cancel = soundEngine.playSeries(countdownSeries(phase, leftMs()));
    }, Math.max(0, leftMs() - COUNTDOWN_FROM_SEC * 1000 - COUNTDOWN_LEAD_MS));
    const duck = phase === 'REVEAL' ? 0 : window.setTimeout(() => {
      if (leftMs() <= 0) return;
      ducked = true;
      soundEngine.duck(leftMs() / 1000, 0.4);
    }, Math.max(0, leftMs() - COUNTDOWN_FROM_SEC * 1000));
    return () => {
      window.clearTimeout(book);
      window.clearTimeout(duck);
      // 교사가 일찍 넘기거나 멈추면 남은 소리를 거두고 줄였던 음악을 되돌린다
      cancel();
      if (ducked) soundEngine.duck(0.12, 1);
    };
  }, [endsAt, phase]);
}

/** 컬러 아틀라스 교사(전광판) 화면 */
export function useAtlasHostAudio(pub: AtlasPublicView | null): void {
  useEffect(() => soundEngine.preferSfx(HOST_SFX), []);
  useMusic(atlasTrackFor(pub), 2);

  useOnChange(pub ? `${pub.round}:${pub.phase}` : null, (_next, prev) => {
    if (pub && prev !== null) PHASE_CUE[pub.phase]?.();
  });

  const lobbyCount = pub?.phase === 'LOBBY' ? pub.playerCount : -1;
  useOnChange(lobbyCount, (next, prev) => {
    if (prev >= 0 && next > prev) soundEngine.play('join');
    else if (prev > 0 && next >= 0 && next < prev) soundEngine.play('leave');
  });

  // 리빌 장면마다 한 번씩. 이미 끝난 방을 다시 열었을 때는 조용히 있는다.
  const step = pub?.phase === 'REVEAL' ? pub.lastReveal?.steps?.[pub.revealStep] : undefined;
  useOnChange(pub ? `${pub.round}:${pub.phase}:${pub.revealStep}` : null, (_next, prev) => {
    if (prev === null || !step) return;
    // 물감이 칸에 터지는 순간과 포위 칸이 뒤집히는 순간에 소리를 맞춘다
    if (step.kind === 'team' && step.captures?.length) soundEngine.play('capture', { delay: (THROW_WAIT_MS.plain + FLIGHT_MS) / 1000 });
    else if (step.kind === 'duel') {
      soundEngine.duck(duelPaintMs(step.ms) / 1000);
      soundEngine.play('lightning', { gain: 0.6 });
      const duel = step.duels?.[0];
      soundEngine.play(duel?.winner ? 'fanfare' : 'card-flip', { delay: duelVerdictMs(step.ms) / 1000 });
      if (duel?.changed) soundEngine.play('capture', { delay: (duelPaintMs(step.ms) + THROW_WAIT_MS.contested + FLIGHT_MS) / 1000 });
    } else if (step.kind === 'flip') soundEngine.play('card-flip', { delay: FLIP_WAIT_MS / 1000 });
    else if (step.kind === 'meteor' && step.meteor) {
      const land = METEOR_LAND_MS / 1000;
      if (step.meteor.act === 'AWARD') return soundEngine.play(step.meteor.teamId || step.meteor.bits?.some((b) => b.teamId) ? 'fanfare' : 'card-flip');
      soundEngine.duck(land + 1);
      soundEngine.play('whoosh', { delay: Math.max(0, land - 0.8) });
      if (step.meteor.act === 'STAR') soundEngine.play('crate', { delay: land });
      else {
        soundEngine.play('phase-big', { delay: land });
        soundEngine.play('lightning', { delay: land });
      }
    } else if (step.kind === 'score') soundEngine.play('coin');
  });

  // 운석 경보가 울릴 때와 학급이 막아 냈을 때
  const alarm = pub ? (pub.phase === 'CHARGE' && pub.meteor?.round === pub.round ? (pub.meteor.broken ? 'broken' : 'alarm') : 'none') : null;
  useOnChange(alarm, (next, prev) => {
    if (prev === null || next === 'none') return;
    if (next === 'broken') {
      soundEngine.play('blocked', { gain: 0.8 });
      soundEngine.play('fanfare', { delay: 0.2 });
    } else [1.9, 2.5, 3.1].forEach((delay) => soundEngine.play('time-up', { delay, gain: 0.8 }));
  });

  // 언더독 보급 상자
  useOnChange(pub?.lastCrate ? `${pub.lastCrate.round}:${pub.lastCrate.teamIds.join(',')}` : null, (next) => {
    if (next) soundEngine.play('crate', { delay: 0.4 });
  });

  // 외교 신호(목표 지정·평화 제안)가 바뀌면
  const sosStamp = pub ? pub.teams.map((t) => t.diplomacy?.kind ?? '').join('|') : '';
  useOnChange(sosStamp, (next) => {
    if (next.replace(/\|/g, '')) soundEngine.play('ui-toggle');
  });

  useCountdownTicks(pub);
}

/** 컬러 아틀라스 학생 폰 (음악 없음, 내 행동에만 반응) */
export function useAtlasStudentAudio(pub: AtlasPublicView | null, priv: AtlasPrivateView | null): void {
  useEffect(() => soundEngine.preferSfx(STUDENT_SFX), []);
  // 모든 반응은 '이미 받은 상태에서 바뀐 것'에만 낸다. 재입장 때 지난 결과가 다시 울리지 않게.
  useOnChange(priv ? (priv.lastResult?.at ?? 0) : null, (_next, prev) => {
    if (prev === null || !priv?.lastResult) return;
    if (priv.lastResult.correct) soundEngine.playCorrect();
    else soundEngine.playWrong();
  });

  useOnChange(priv ? Boolean(priv.mission?.done) : null, (done, prev) => {
    if (prev === false && done) {
      soundEngine.play('mission');
      if (typeof navigator !== 'undefined') navigator.vibrate?.([30, 40, 30]);
    }
  });

  useOnChange(priv ? (priv.sos.teamPing?.at ?? 0) : null, (next, prev) => {
    if (prev !== null && next) soundEngine.play('sos');
  });

  useOnChange(priv ? priv.drone.usedThisRound : null, (next, prev) => {
    if (prev !== null && next !== null && next > prev) soundEngine.play('drone');
  });

  // 마감 10초 전 진동 (진동을 지원하는 폰만). 소리는 교실 스피커 하나로만 낸다.
  const endsAt = pub && !pub.paused && (pub.phase === 'CHARGE' || pub.phase === 'DEPLOY') ? pub.timerEndsAt : null;
  useEffect(() => {
    const wait = endsAt ? endsAt - COUNTDOWN_FROM_SEC * 1000 - Date.now() : -1;
    if (wait <= 0) return undefined;
    const id = window.setTimeout(() => navigator.vibrate?.([120, 80, 120]), wait);
    return () => window.clearTimeout(id);
  }, [endsAt]);

  // 우리 노선 판정: 점수 장면에서만 (엔진이 그 전에는 routes를 보내지 않는다)
  const route = pub?.phase === 'REVEAL' && priv ? pub.lastReveal?.routes?.[priv.me.teamId] : undefined;
  useOnChange(pub && priv ? (route ? pub.round : 0) : null, (next, prev) => {
    if (prev === null || !next || !route) return;
    if (route.after < route.before) {
      soundEngine.play('blocked');
      navigator.vibrate?.([200, 80, 60]);
    } else if (route.after > 0) soundEngine.play('coins-pour', { gain: 0.7 });
  });

  useOnChange(pub ? `${pub.round}:${pub.phase}` : null, (_next, prev) => {
    // 처음 입장해 공개 상태를 받는 순간(null → 첫 값)은 단계 전환이 아니다
    if (!pub || prev === null) return;
    if (pub.phase === 'RESULT') soundEngine.play('result');
    else if (pub.phase === 'LIGHTNING') soundEngine.play('lightning', { gain: 0.6 });
    else soundEngine.play('whoosh');
  });
}
