import { useEffect } from 'react';
import { soundEngine, type MusicTrack } from '../../platform/audio/soundEngine.js';
import type { AtlasPhase, AtlasPrivateView, AtlasPublicView } from '../../games/color-atlas/engine/atlasGame.js';
import { useMusic, useOnChange } from './useAudio.js';

/** 컬러 아틀라스 단계 → 배경음악. 마지막 라운드·피버 라운드는 전투 곡. */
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
  RESULT: () => {
    soundEngine.duck(3.5);
    soundEngine.play('result');
    soundEngine.play('confetti', { delay: 0.6 });
    soundEngine.play('applause', { delay: 1.1 });
  },
};

/** 남은 초 (멈춤이면 null). timerEndsAt을 기기 시계로 센다. */
function useCountdownTicks(pub: AtlasPublicView | null): void {
  const endsAt = pub && !pub.paused ? pub.timerEndsAt : null;
  useEffect(() => {
    if (!endsAt) return undefined;
    let lastSec = Math.ceil((endsAt - Date.now()) / 1000);
    const id = window.setInterval(() => {
      const sec = Math.ceil((endsAt - Date.now()) / 1000);
      if (sec === lastSec) return;
      lastSec = sec;
      if (sec <= 5 && sec >= 1) soundEngine.playTick(sec <= 3);
      else if (sec === 0) soundEngine.play('time-up');
    }, 200);
    return () => window.clearInterval(id);
  }, [endsAt]);
}

/** 컬러 아틀라스 교사(전광판) 화면 */
export function useAtlasHostAudio(pub: AtlasPublicView | null): void {
  useMusic(atlasTrackFor(pub), 2);

  useOnChange(pub ? `${pub.round}:${pub.phase}` : null, () => {
    if (pub) PHASE_CUE[pub.phase]?.();
  });

  const lobbyCount = pub?.phase === 'LOBBY' ? pub.playerCount : -1;
  useOnChange(lobbyCount, (next, prev) => {
    if (prev >= 0 && next > prev) soundEngine.play('join');
    else if (prev > 0 && next >= 0 && next < prev) soundEngine.play('leave');
  });

  // 공개 결과: 점령한 칸 수만큼 '퐁'을 짧게 이어서
  const reveal = pub?.phase === 'REVEAL' ? pub.lastReveal : null;
  useOnChange(reveal ? reveal.round : null, () => {
    const n = Math.min(8, reveal?.capturedKeys?.length ?? 0);
    for (let i = 0; i < n; i += 1) soundEngine.play('capture', { delay: 0.9 + i * 0.14, rate: 1 + i * 0.04 });
    const flips = Math.min(4, reveal?.flippedKeys?.length ?? 0);
    for (let i = 0; i < flips; i += 1) soundEngine.play('card-flip', { delay: 0.9 + n * 0.14 + i * 0.18 });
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
  useOnChange(priv?.lastResult?.at ?? null, () => {
    if (!priv?.lastResult) return;
    if (priv.lastResult.correct) soundEngine.playCorrect();
    else soundEngine.playWrong();
  });

  useOnChange(Boolean(priv?.mission?.done), (done) => {
    if (done) {
      soundEngine.play('mission');
      if (typeof navigator !== 'undefined') navigator.vibrate?.([30, 40, 30]);
    }
  });

  useOnChange(priv?.receipt?.round ?? null, (next) => {
    if (next !== null) soundEngine.play('coins-pour', { gain: 0.8 });
  });

  useOnChange(priv?.sos.teamPing?.at ?? null, (next) => {
    if (next) soundEngine.play('sos');
  });

  useOnChange(priv?.drone.usedThisRound ?? 0, (next, prev) => {
    if (next > prev) soundEngine.play('drone');
  });

  useOnChange(pub ? `${pub.round}:${pub.phase}` : null, () => {
    if (!pub) return;
    if (pub.phase === 'RESULT') soundEngine.play('result');
    else if (pub.phase === 'LIGHTNING') soundEngine.play('lightning', { gain: 0.6 });
    else soundEngine.play('whoosh');
  });
}
