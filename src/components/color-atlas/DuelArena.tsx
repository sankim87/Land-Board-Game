// ============================================================================
// 번개 승부 화면(전광판): 맞붙은 팀의 색이 화면을 나눠 갖고 서로 밀고 밀린다.
// 전투력이 물감 → 협동 → 번개 순서로 쌓인 뒤, 이긴 팀 색이 화면을 덮는다. 폭은 duelTug.ts가 정한다.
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
import { duelTug, evenShares, verdictShares } from './duelTug.js';
import './duel.css';

export const OUT_TEXT: Record<NonNullable<DuelSide['out']>, string> = {
  SHIELD: '방어 코팅에 막혔어요',
  TRAP: '먹물 함정에 걸렸어요',
  SHORT: '물감이 모자랐어요',
  GATE: '관문 퀴즈를 못 넘었어요',
};
/** 지금 더하는 전투력. 색이 왜 움직이는지 아래에 적는다. */
const ADD_TEXT = ['누가 이길까요?', '건 물감을 더해요', '협동 보너스를 더해요', '번개 퀴즈 정답을 더해요'];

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

/** 이번 리빌의 승부 가운데 몇 번째인지. 하나뿐이면 null. */
export function duelTurn(pub: AtlasPublicView): string | null {
  const at = (pub.lastReveal?.steps ?? []).flatMap((x, i) => (x.kind === 'duel' ? [i] : []));
  const pos = at.indexOf(pub.revealStep);
  return at.length > 1 && pos >= 0 ? `${pos + 1} / ${at.length}` : null;
}

/** 물감이 흘러내린 듯한 경계선. 오른쪽 팀 색의 왼쪽 끝에 붙는다. */
const Edge: React.FC = () => (
  <svg className="duel-edge" viewBox="0 0 40 400" preserveAspectRatio="none" aria-hidden>
    <path d="M41 0 H22 Q2 25 20 50 T20 100 T20 150 T20 200 T20 250 T20 300 T20 350 T20 400 H41Z" fill="var(--team-head)" />
    <path d="M22 0 Q2 25 20 50 T20 100 T20 150 T20 200 T20 250 T20 300 T20 350 T20 400" fill="none" stroke="#fff" strokeWidth="5" vectorEffect="non-scaling-stroke" />
  </svg>
);

export const DuelArena: React.FC<{ pub: AtlasPublicView; duel: RevealDuel; ms: number; verdict: boolean }> = ({ pub, duel, ms, verdict }) => {
  const sides = duelSides(duel);
  const n = sides.length;
  const winnerAt = sides.findIndex((x) => x.teamId === duel.winner);
  const [beat, setBeat] = useState({ added: 0, shares: evenShares(n) });
  useEffect(() => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // 움직임을 줄인 화면에서는 흔들지 않고 전투력이 더해질 때만 폭을 바꾼다
    const beats = duelTug(sides, winnerAt).filter((b, i, all) => !calm || b.added > (all[i - 1]?.added ?? 0));
    const timers = beats.map((b) => window.setTimeout(() => setBeat(b), duelVerdictMs(ms) * b.at));
    return () => timers.forEach((id) => window.clearTimeout(id));
    // 승부마다 새로 그린다(key). 내용은 장면 도중에 바뀌지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms]);
  const { added } = beat;
  const shares = verdict ? verdictShares(n, winnerAt) : beat.shares;
  const lefts = shares.map((_, i) => shares.slice(0, i).reduce((a, b) => a + b, 0));
  const skin = (id: string) => {
    const t = pub.teams.find((x) => x.id === id);
    return { ['--team' as string]: t?.main, ['--team-head' as string]: t?.header, ['--team-ink' as string]: t?.headerText };
  };
  // 물결 경계가 화면 끝에 걸려 남지 않게 양 끝에서는 조금 더 밀어낸다 (.duel-color의 여유 폭과 같은 값)
  const slide = (left: number) => `translateX(calc(${left} * (100% - 48px) + ${(left * 2 - 1) * 48}px))`;
  const tile = pub.tiles.find((t) => t.key === duel.key);
  const terrain = tile && TERRAIN_META[tile.terrain as keyof typeof TERRAIN_META];
  const voted = duel.guessed !== undefined && duel.guessed > 0;
  const turn = duelTurn(pub);
  const losers = verdict && winnerAt >= 0 ? sides.filter((x) => x.teamId !== duel.winner) : [];
  return (
    <div className={`duel-arena ${verdict ? 'is-verdict' : ''} ${winnerAt >= 0 ? '' : 'is-draw'}`} role="status" aria-label="번개 승부">
      <header>
        <BoltIcon size={36} color="#FACC15" />
        <strong>{tile?.label} {terrain?.label} 번개 승부</strong>
        {turn && <span className="duel-turn">{turn}</span>}
      </header>
      <div className="duel-sides" data-count={n} style={{ ['--n' as string]: n }}>
        {sides.map((x, i) => (
          <div key={x.teamId} className="duel-color" style={{ ...skin(x.teamId), transform: i ? slide(lefts[i]) : 'none' }}>
            {i > 0 && <Edge />}
          </div>
        ))}
        {sides.map((x, i) => {
          const team = pub.teams.find((t) => t.id === x.teamId);
          const parts: Array<[string, number]> = [['물감', x.bet], ['협동', x.coop], ['번개 정답', x.quiz]];
          const power = parts.slice(0, added).reduce((sum, [, v]) => sum + v, 0);
          const result = !verdict || winnerAt < 0 ? '' : i === winnerAt ? 'is-winner' : 'is-loser';
          const center = lefts[i] + shares[i] / 2;
          return (
            <section
              key={x.teamId}
              className={`duel-side ${result}`}
              style={{ ...skin(x.teamId), transform: `translateX(${(center * n - 0.5) * 100}%) scale(${result === 'is-loser' ? 0.6 : result && !voted ? 1.08 : 1})` }}
            >
              <img src={emblemAsset(x.teamId)} onError={svgFallback} alt="" />
              <h3>{team?.name}</h3>
              {x.power > 0 ? (
                <>
                  <b className="duel-power"><CountUp value={verdict ? x.power : power} ms={420} from={0} /></b>
                  <ul>
                    {parts.map(([label, v], k) => (v > 0 && (k < added || verdict) ? <li key={label} className={k === 2 ? 'is-bolt' : ''}>{label} +{v}</li> : null))}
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
        {!verdict && n === 2 && <div className="duel-vs-track" style={{ transform: `translateX(${lefts[1] * 100}%)` }} aria-hidden><span className="duel-vs">VS</span></div>}
      </div>
      <footer>
        {verdict ? (
          <div className="duel-stamp">
            <strong>{duelHeadline(pub, duel)}</strong>
            {duel.winner && duel.tie && <p>전투력이 같아서 동점 규칙으로 정했어요</p>}
            <div>
              {losers.map((x) => (
                <span key={x.teamId} className="duel-loser" style={skin(x.teamId)}>
                  <img src={emblemAsset(x.teamId)} onError={svgFallback} alt="" />
                  {pub.teams.find((t) => t.id === x.teamId)?.name} {x.out ? OUT_TEXT[x.out] : x.power}
                </span>
              ))}
              {duel.names.length > 0 && <p>{nameLine(duel.names)}</p>}
              {voted && duel.winner && <p className="duel-hits">승자를 맞힌 학생 {duel.hits} / {duel.guessed}명</p>}
            </div>
          </div>
        ) : <p key={added} className="duel-adding">{ADD_TEXT[added]}</p>}
      </footer>
    </div>
  );
};
