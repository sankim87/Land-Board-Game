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
import { GUESS_MVP, GUESS_PAINT } from '../../../games/color-atlas/engine/atlasGame.js';
import { duelVerdictMs } from '../../../games/color-atlas/engine/revealStage.js';
import { OUT_TEXT, duelSides } from './DuelArena.js';
import type { DuelStage } from './useDuelStage.js';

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
    const step = steps?.[pub.revealStep];
    // 장면 도중에 다시 들어온 학생은 기다리지 않고 바로 열 수 있다
    const id = window.setTimeout(() => {
      setDue(arrived);
      if (first) return;
      setFlash(arrived);
      navigator.vibrate?.([80, 60, 80]);
    }, first ? 0 : step?.kind === 'duel' ? duelVerdictMs(step.ms) : LAND_MS);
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
  if (step?.kind === 'duel') return step.duels?.[0]?.teams.includes(teamId) ? '우리 팀의 번개 승부예요!' : '번개 승부가 벌어져요!';
  if (step?.kind === 'flip') return '포위된 칸이 뒤집혀요!';
  if (step?.kind === 'meteor') return step.meteor?.act === 'HIT' ? '운석이 떨어져요!' : step.meteor?.act === 'STAR' ? '별조각이 떨어져요!' : '별조각의 주인을 발표해요!';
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

/** 번개 퀴즈 관전자: 이길 팀을 하나 고른다. 맞히면 다음 라운드에 물감을 받는다. */
export const GuessPicker: React.FC<{ pub: AtlasPublicView; guess: string | null; onPick: (teamId: string) => void }> = ({ pub, guess, onPick }) => {
  const duel = pub.duel;
  if (!duel) return null;
  return (
    <section className="st-guess" aria-label="대결 승자 투표">
      <h2>{duel.label} 번개 승부!</h2>
      <p>어느 팀이 이길까요?</p>
      <div role="radiogroup" aria-label="이길 팀">
        {duel.teams.map((id, i) => {
          const t = pub.teams.find((x) => x.id === id);
          return (
            <button key={id} type="button" role="radio" aria-checked={guess === id} className={guess === id ? 'is-on' : ''} style={{ ['--team' as string]: t?.main }} onClick={() => onPick(id)}>
              <img src={emblemAsset(id)} onError={svgFallback} alt="" />
              <b>{t?.name}</b>
              {duel.members && <span>{duel.owner === id ? '땅 주인 · ' : ''}{duel.members[i]}명</span>}
            </button>
          );
        })}
      </div>
      <small className="st-guess-prize">{lastRound(pub) ? `맞히면 개인 MVP 점수 +${GUESS_MVP}` : `맞히면 다음 라운드 물감 +${GUESS_PAINT}`}</small>
      {guess && <small>골랐어요! 끝나기 전까지 바꿀 수 있어요.</small>}
    </section>
  );
};

const lastRound = (pub: AtlasPublicView) => pub.round >= pub.maxRounds;

/** 전광판이 승자를 발표한 뒤에 내 투표가 맞았는지 알린다. */
export function guessResult(pub: AtlasPublicView, guess: string | null, stage: DuelStage): { hit: boolean; text: string; prize?: string } | null {
  if (!guess || pub.phase !== 'REVEAL') return null;
  const at = pub.lastReveal?.steps?.findIndex((s) => s.kind === 'duel' && s.duels?.some((d) => d.guessed)) ?? -1;
  if (at < 0 || pub.revealStep < at || (pub.revealStep === at && stage === 'fight')) return null;
  const step = pub.lastReveal!.steps![at];
  const main = step.kind === 'duel' ? step.duels!.find((d) => d.guessed)! : null;
  if (!main?.winner) return { hit: false, text: '승자 투표: 이긴 팀이 없었어요' };
  if (main.winner !== guess) return { hit: false, text: '승자 투표는 빗나갔어요' };
  return { hit: true, text: '승자 투표 적중!', prize: lastRound(pub) ? `개인 MVP 점수 +${GUESS_MVP}` : `다음 라운드 물감 +${GUESS_PAINT}` };
}

export const GuessNote: React.FC<{ note: NonNullable<ReturnType<typeof guessResult>> }> = ({ note }) => {
  useEffect(() => {
    if (!note.hit) return;
    soundEngine.play('coins-pour', { gain: 0.8 });
    navigator.vibrate?.([60, 40, 120]);
  }, [note.hit]);
  return <p className={`st-guess-note ${note.hit ? 'is-hit' : ''}`} role="status">{note.text}{note.prize && <span>{note.prize}</span>}</p>;
};

/** 내가 싸운 승부의 결과. 봉투를 연 뒤에만 그린다. */
export const DuelCard: React.FC<{ pub: AtlasPublicView; teamId: string; tileKey: string | undefined }> = ({ pub, teamId, tileKey }) => {
  if (pub.phase !== 'REVEAL') return null;
  const duel = pub.lastReveal?.steps?.flatMap((s) => (s.kind === 'duel' ? s.duels ?? [] : [])).find((d) => d.key === tileKey);
  if (!duel || !duel.teams.includes(teamId)) return null;
  const win = duel.winner === teamId;
  return (
    <section className={`st-duel ${win ? 'is-win' : ''}`} aria-label="번개 승부 결과">
      <h2>{win ? (duel.changed ? '번개 승부 승리!' : '방어 성공!') : duel.winner ? '번개 승부에서 졌어요' : duel.tie ? '동점이에요' : '승자가 없어요'}</h2>
      <ul>
        {duelSides(duel).map((x) => {
          const t = pub.teams.find((v) => v.id === x.teamId);
          const parts = [['물감', x.bet], ['협동', x.coop], ['번개 정답', x.quiz]].filter(([, v]) => Number(v) > 0);
          return (
            <li key={x.teamId} style={{ ['--team-head' as string]: t?.header, ['--team-ink' as string]: t?.headerText }}>
              <img src={emblemAsset(x.teamId)} onError={svgFallback} alt="" />
              <span>{t?.name}</span>
              <b>{x.power || '–'}</b>
              <small>{parts.length ? parts.map(([k, v]) => `${k} ${v}`).join(' + ') : x.out ? OUT_TEXT[x.out] : ''}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
