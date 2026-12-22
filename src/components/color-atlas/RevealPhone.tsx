// ============================================================================
// 리빌 때 학생 폰: 전광판에서 내 장면이 나온 뒤에 봉투를 눌러 결과를 연다.
// 결과는 엔진이 내 장면 전까지 보내지 않는다. 여기서는 물감이 칸에 떨어질 때까지 조금 더 기다린다.
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import type { AtlasPrivateView, AtlasPublicView } from '../../../games/color-atlas/engine/atlasGame.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { visibleReceipt } from './currentReveal.js';
import { emblemAsset, svgFallback } from './atlasAssets.js';
import { LAND_MS } from './atlasRevealTiming.js';

export type EnvelopeState = 'wait' | 'ready' | 'open';

/** 봉투 상태와 '내 장면' 번쩍임. 점수 장면이 되면 누르지 않은 봉투도 열린다. */
export function useEnvelope(pub: AtlasPublicView | null, priv: AtlasPrivateView | null) {
  const steps = pub?.lastReveal?.steps;
  const inReveal = pub?.phase === 'REVEAL';
  const over = !steps || pub!.revealStep >= steps.length - 1;
  const arrived = pub && inReveal && visibleReceipt(pub, priv?.receipt ?? null) ? pub.round : 0;
  const [due, setDue] = useState(0);
  const [opened, setOpened] = useState(0);
  const [flash, setFlash] = useState(0);
  const firstRef = useRef(true);
  useEffect(() => {
    if (!pub) return undefined;
    const first = firstRef.current;
    firstRef.current = false;
    if (!arrived) return undefined;
    // 장면 도중에 다시 들어온 학생은 기다리지 않고 바로 열 수 있다
    const id = window.setTimeout(() => {
      setDue(arrived);
      if (first) return;
      setFlash(arrived);
      navigator.vibrate?.([80, 60, 80]);
    }, first ? 0 : LAND_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(pub), arrived]);
  useEffect(() => {
    if (!flash) return undefined;
    const id = window.setTimeout(() => setFlash(0), 1000);
    return () => window.clearTimeout(id);
  }, [flash]);
  const state: EnvelopeState = !inReveal ? 'open' : !arrived || due !== arrived ? 'wait' : over || opened === arrived ? 'open' : 'ready';
  const open = () => {
    setOpened(arrived);
    soundEngine.play(priv?.receipt?.ok ? 'coins-pour' : 'ui-tap', { gain: 0.8 });
  };
  return { state, over, flash: flash > 0, open };
}

/** 지금 전광판에 나오는 장면을 한 줄로 알려 고개를 들게 한다. */
function nowShowing(pub: AtlasPublicView, teamId: string): string {
  const step = pub.lastReveal?.steps?.[pub.revealStep];
  if (step?.kind === 'team') return step.teamId === teamId ? '지금 우리 팀 차례예요!' : `지금 ${pub.teams.find((t) => t.id === step.teamId)?.name ?? ''} 차례예요`;
  if (step?.kind === 'duel') return '물감 대결이 벌어져요!';
  if (step?.kind === 'flip') return '포위된 칸이 뒤집혀요!';
  return '물감이 날아가고 있어요';
}

export const RevealEnvelope: React.FC<{
  pub: AtlasPublicView;
  teamId: string;
  state: EnvelopeState;
  onOpen: () => void;
}> = ({ pub, teamId, state, onOpen }) => (
  <div className={`st-envelope is-${state}`}>
    <p className="st-lookup" role="status">{state === 'ready' ? '내 결과가 도착했어요' : nowShowing(pub, teamId)}</p>
    {state !== 'open' && (
      <button type="button" onClick={onOpen} disabled={state !== 'ready'}>
        <span className="st-envelope-paper" aria-hidden><img src={emblemAsset(teamId)} onError={svgFallback} alt="" /></span>
        <b>{state === 'ready' ? '눌러서 봉투 열기' : '전광판을 보세요'}</b>
      </button>
    )}
  </div>
);

/** 번개 퀴즈 관전자: 이길 팀을 하나 고른다. 점수는 없다. */
export const GuessPicker: React.FC<{ pub: AtlasPublicView; guess: string | null; onPick: (teamId: string) => void }> = ({ pub, guess, onPick }) => {
  const duel = pub.duel;
  if (!duel) return null;
  return (
    <section className="st-guess" aria-label="대결 승자 예측">
      <h2>{duel.label} 물감 대결!</h2>
      <p>어느 팀이 이길까요?</p>
      <div role="radiogroup" aria-label="이길 팀">
        {duel.teams.map((id) => {
          const t = pub.teams.find((x) => x.id === id);
          return (
            <button key={id} type="button" role="radio" aria-checked={guess === id} className={guess === id ? 'is-on' : ''} style={{ ['--team' as string]: t?.main }} onClick={() => onPick(id)}>
              <img src={emblemAsset(id)} onError={svgFallback} alt="" />
              <b>{t?.name}</b>
            </button>
          );
        })}
      </div>
      <small>{guess ? '골랐어요! 끝나기 전까지 바꿀 수 있어요.' : '맞혀도 점수는 없어요. 전광판에서 확인해요.'}</small>
    </section>
  );
};

/** 대결 장면이 끝난 뒤에 내 예측이 맞았는지 알린다. */
export function guessResult(pub: AtlasPublicView, guess: string | null): string | null {
  const at = pub.lastReveal?.steps?.findIndex((s) => s.kind === 'duel') ?? -1;
  if (!guess || pub.phase !== 'REVEAL' || at < 0 || pub.revealStep <= at) return null;
  const step = pub.lastReveal!.steps![at];
  const main = step.kind === 'duel' ? step.duels?.find((d) => d.guessed) : undefined;
  if (!main) return null;
  if (!main.winner) return '승자 예측: 무승부로 끝났어요';
  return main.winner === guess ? '승자 예측 적중!' : '승자 예측은 빗나갔어요';
}
