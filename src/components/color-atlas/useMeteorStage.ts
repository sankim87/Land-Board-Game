// ============================================================================
// 운석 장면의 박자: 엔진은 장면이 시작될 때 결과를 함께 보낸다.
// 운석이나 별조각이 땅에 닿을 때까지는 전광판도 폰도 떨어지기 전 모습을 그린다.
// ============================================================================
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AtlasPublicView, PublicTile, RevealMeteor } from '../../../games/color-atlas/engine/atlasGame.js';
import { METEOR_LAND_MS } from '../../../games/color-atlas/engine/revealStage.js';
import type { BoardPing } from './AtlasBoard.js';
import { currentReveal } from './currentReveal.js';

/** 첫 작은 별이 떨어지기 시작하는 때와 별 사이 간격 */
const BIT_FALL_MS = 900;
const BIT_GAP_MS = 260;

/** 지금까지 나온 운석 장면. 장면 전이거나 이번 라운드에 없으면 null. */
export function shownMeteor(pub: AtlasPublicView | null): RevealMeteor | null {
  const step = currentReveal(pub)?.steps?.find((s) => s.kind === 'meteor');
  return (step?.kind === 'meteor' && step.meteor) || null;
}

export function useMeteorStage(pub: AtlasPublicView | null, tiles: PublicTile[]) {
  const meteor = shownMeteor(pub);
  const now = currentReveal(pub)?.steps?.[pub!.revealStep]?.kind === 'meteor';
  const key = meteor && now ? `${pub!.round}` : null;
  const seen = useRef(false);
  const [landedKey, setLandedKey] = useState<string | null>(null);
  // 화면을 막 열었을 때는 연출 없이 결과만 보여 준다
  const [skipKey, setSkipKey] = useState<string | null>(null);
  const falling = Boolean(key) && skipKey !== key && (seen.current || skipKey !== null);
  useLayoutEffect(() => {
    if (!pub) return undefined;
    const first = !seen.current;
    seen.current = true;
    if (!key) {
      // "다시 하기"로 새 게임을 열면 같은 라운드 번호가 또 나온다
      setLandedKey(null);
      setSkipKey(null);
      return undefined;
    }
    if (first) {
      setSkipKey(key);
      return undefined;
    }
    const id = window.setTimeout(() => setLandedKey(key), METEOR_LAND_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(pub), key]);
  const landed = Boolean(meteor) && (!falling || landedKey === key);
  const from = meteor?.act === 'HIT' && !landed ? meteor.from : undefined;
  const shown = useMemo(
    () => (from ? tiles.map((t) => (t.key in from ? { ...t, owner: from[t.key] } : t)) : tiles),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tiles, Boolean(from)],
  );
  return { meteor, landed, falling, tiles: shown };
}

/** 보드에 올릴 운석 표시: 그림자 칸, 떨어지는 운석, 별조각 칸 */
export function meteorPings(pub: AtlasPublicView, stage: { meteor: RevealMeteor | null; landed: boolean; falling: boolean }): BoardPing[] {
  const { meteor, landed, falling } = stage;
  const mark = (tileKey: string, kind: BoardPing['kind'], delay = 0): BoardPing => ({ tileKey, kind, delay, text: '', color: kind === 'shadow' || kind === 'impact' ? '#F97316' : '#FACC15' });
  const out = landed ? [] : (pub.meteor?.spots ?? []).flatMap((spot) => spot.map((k) => mark(k, 'shadow')));
  if (meteor?.act === 'HIT' && falling) out.push(mark(meteor.keys[0], 'impact'));
  else if (meteor?.act === 'STAR' && falling) out.push(mark(meteor.keys[0], 'star-fall'));
  else if (pub.meteor?.star) out.push(mark(pub.meteor.star, 'star'));
  // 작은 별은 큰 별조각을 뒤따라 하나씩 흩어진다
  if (meteor?.act === 'STAR' && falling) out.push(...(meteor.bits ?? []).map((b, i) => mark(b.key, 'bit-fall', BIT_FALL_MS + i * BIT_GAP_MS)));
  else out.push(...(pub.meteor?.bits ?? []).map((k) => mark(k, 'bit')));
  return out;
}
