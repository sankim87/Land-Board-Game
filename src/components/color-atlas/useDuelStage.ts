// ============================================================================
// 번개 승부 장면의 박자: fight(전투력이 쌓인다) → verdict(승자 발표) → paint(섬의 칸을 칠한다)
// 엔진은 장면이 시작될 때 결과를 함께 보낸다. 승자를 발표하기 전에는 전광판도 폰도 칸을 대결 전 색으로 둔다.
// ============================================================================
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AtlasPublicView, RevealDuel } from '../../../games/color-atlas/engine/atlasGame.js';
import { duelPaintMs, duelVerdictMs } from '../../../games/color-atlas/engine/revealStage.js';
import { currentReveal } from './currentReveal.js';

export type DuelStage = 'fight' | 'verdict' | 'paint';

export function useDuelStage(pub: AtlasPublicView | null) {
  const reveal = currentReveal(pub);
  const step = reveal?.steps?.[pub!.revealStep];
  const duel: RevealDuel | null = (step?.kind === 'duel' && step.duels?.[0]) || null;
  const ms = duel ? step!.ms : 0;
  const key = duel ? `${reveal!.round}-${pub!.revealStep}` : null;
  const seen = useRef(false);
  const [at, setAt] = useState<{ key: string | null; stage: DuelStage }>({ key: null, stage: 'paint' });
  // 화면을 막 열었을 때는 연출 없이 결과만 보여 준다
  const stage: DuelStage = !duel ? 'paint' : at.key === key ? at.stage : seen.current ? 'fight' : 'paint';
  useLayoutEffect(() => {
    if (!pub) return undefined;
    const first = !seen.current;
    seen.current = true;
    if (!key) return undefined;
    setAt({ key, stage: first ? 'paint' : 'fight' });
    if (first) return undefined;
    const timers = [
      window.setTimeout(() => setAt({ key, stage: 'verdict' }), duelVerdictMs(ms)),
      window.setTimeout(() => setAt({ key, stage: 'paint' }), duelPaintMs(ms)),
    ];
    return () => timers.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(pub), key]);

  const before = duel?.changed && stage !== 'paint' ? duel : null;
  const tiles = useMemo(
    () => (before ? pub!.tiles.map((t) => (t.key === before.key ? { ...t, owner: before.from ?? null } : t)) : pub?.tiles ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pub?.tiles, before?.key],
  );
  return { duel, ms, key, stage, tiles };
}
