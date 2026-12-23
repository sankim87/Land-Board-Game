// ============================================================================
// 번개 승부 화면(전광판): 맞붙은 팀이 화면을 나눠 갖고, 전투력이 물감 → 협동 → 번개 순서로 쌓인 뒤 승자를 발표한다.
// 움직임은 transform과 opacity만 쓴다. 교실 컴퓨터에서도 3D 섬 위에 얹어 그릴 수 있어야 한다.
// ============================================================================
import React, { useEffect, useState } from 'react';
import type { AtlasPublicView, RevealDuel } from '../../../games/color-atlas/engine/atlasGame.js';
import { duelVerdictMs, type DuelSide } from '../../../games/color-atlas/engine/revealStage.js';
import { TERRAIN_META } from '../../../games/color-atlas/shared/themeTokens.js';
import { BoltIcon } from '../icons/GameIcons.js';
import { emblemAsset, svgFallback } from './atlasAssets.js';
import { nameLine } from './atlasReadout.js';
import { CountUp } from './RevealCaption.js';
import './duel.css';

export const OUT_TEXT: Record<NonNullable<DuelSide['out']>, string> = {
  SHIELD: '방어 코팅에 막혔어요',
  TRAP: '먹물 함정에 걸렸어요',
  SHORT: '물감이 모자랐어요',
  GATE: '관문 퀴즈를 못 넘었어요',
};
/** 전투력 한 덩어리씩 더하는 때 (승자 발표 시각에 대한 비율) */
const ADD_AT = [0.26, 0.48, 0.7];

/** 옛 저장본의 대결에는 전투력 내역이 없다. */
export const duelSides = (d: RevealDuel): DuelSide[] =>
  d.sides ?? d.teams.map((teamId) => ({ teamId, bet: 0, coop: 0, quiz: 0, power: 0, members: 0 }));

export function duelHeadline(pub: AtlasPublicView, d: RevealDuel): string {
  const name = pub.teams.find((t) => t.id === d.winner)?.name;
  if (name) return `${name} ${d.changed ? '승리!' : '방어 성공!'}`;
  if (d.tie) return '동점! 칸은 그대로예요';
  const owner = pub.teams.find((t) => t.id === d.from)?.name;
  return owner ? `${owner} 땅은 그대로예요` : '아무도 차지하지 못했어요';
}

export const DuelArena: React.FC<{ pub: AtlasPublicView; duel: RevealDuel; ms: number; verdict: boolean }> = ({ pub, duel, ms, verdict }) => {
  const [added, setAdded] = useState(0);
  useEffect(() => {
    const timers = ADD_AT.map((k, i) => window.setTimeout(() => setAdded(i + 1), duelVerdictMs(ms) * k));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [ms]);
  const tile = pub.tiles.find((t) => t.key === duel.key);
  const terrain = tile && TERRAIN_META[tile.terrain as keyof typeof TERRAIN_META];
  const sides = duelSides(duel);
  const voted = duel.guessed !== undefined && duel.guessed > 0;
  return (
    <div className={`duel-arena ${verdict ? 'is-verdict' : ''} ${duel.winner ? '' : 'is-draw'}`} role="status" aria-label="번개 승부">
      <header>
        <BoltIcon size={36} color="#FACC15" />
        <strong>{tile?.label} {terrain?.label} 번개 승부</strong>
      </header>
      <div className="duel-sides" data-count={sides.length}>
        {sides.map((x, i) => {
          const team = pub.teams.find((t) => t.id === x.teamId);
          const parts: Array<[string, number]> = [['물감', x.bet], ['협동', x.coop], ['번개 정답', x.quiz]];
          const power = parts.slice(0, added).reduce((sum, [, v]) => sum + v, 0);
          const result = !verdict ? '' : duel.winner === x.teamId ? 'is-winner' : 'is-loser';
          return (
            <section
              key={x.teamId}
              className={`duel-side ${result}`}
              style={{ ['--team' as string]: team?.main, ['--team-head' as string]: team?.header, ['--team-ink' as string]: team?.headerText, ['--from' as string]: i < sides.length / 2 ? -1 : 1 }}
            >
              <img src={emblemAsset(x.teamId)} onError={svgFallback} alt="" />
              <h3>{team?.name}</h3>
              {x.power > 0 ? (
                <>
                  <b className="duel-power"><CountUp value={verdict ? x.power : power} ms={420} from={0} /></b>
                  <ul>
                    {parts.map(([label, v], n) => (v > 0 && (n < added || verdict) ? <li key={label} className={n === 2 ? 'is-bolt' : ''}>{label} +{v}</li> : null))}
                  </ul>
                </>
              ) : (
                <>
                  <b className="duel-power">{verdict ? '–' : '?'}</b>
                  {verdict && <p className="duel-out">{x.out ? OUT_TEXT[x.out] : duel.winner === x.teamId ? '방어 코팅으로 막았어요' : ''}</p>}
                </>
              )}
              {voted && <span className="duel-votes">투표 {x.votes ?? 0}명</span>}
            </section>
          );
        })}
        {!verdict && <span className="duel-vs" aria-hidden>VS</span>}
      </div>
      <footer>
        {verdict && (
          <div className="duel-stamp">
            <strong>{duelHeadline(pub, duel)}</strong>
            {duel.winner && duel.tie && <p>전투력이 같아서 동점 규칙으로 정했어요</p>}
            <div>
              {duel.names.length > 0 && <p>{nameLine(duel.names)}</p>}
              {voted && duel.winner && <p className="duel-hits">승자를 맞힌 학생 {duel.hits} / {duel.guessed}명</p>}
            </div>
          </div>
        )}
      </footer>
    </div>
  );
};
