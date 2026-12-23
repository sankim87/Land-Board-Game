// ============================================================================
// 리빌 자막(전광판): 지금 장면의 팀과 학생 이름을 크게 부른다.
// 장면 순서와 내용은 엔진(revealStage.ts)이 정하고, 여기서는 그리기만 한다.
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import type { AtlasPublicView, RevealStep } from '../../../games/color-atlas/engine/atlasGame.js';
import { emblemAsset, svgFallback } from './atlasAssets.js';
import { nameLine } from './atlasReadout.js';

type Team = AtlasPublicView['teams'][number];

/** 장면마다 카메라가 바라볼 칸 */
export function stepFocus(step: RevealStep | null, tiles: AtlasPublicView['tiles']): string | undefined {
  if (step?.kind === 'team') return step.captures?.[0]?.key ?? tiles.find((t) => t.base && t.owner === step.teamId)?.key;
  if (step?.kind === 'duel') return step.duels?.[0]?.key;
  if (step?.kind === 'flip') return step.flips?.[0]?.anchor ?? step.flips?.[0]?.keys[0];
  return undefined;
}

export const RevealCaption: React.FC<{ pub: AtlasPublicView; step: RevealStep; landed: boolean }> = ({ pub, step, landed }) => {
  const team = (id: string | null | undefined): Team | undefined => pub.teams.find((t) => t.id === id);
  const label = (key: string) => pub.tiles.find((t) => t.key === key)?.label ?? key;
  const emblem = (id: string) => <img key={id} src={emblemAsset(id)} onError={svgFallback} alt="" />;
  const skin = (t?: Team) => (t ? ({ ['--team' as string]: t.main, ['--team-head' as string]: t.header, ['--team-ink' as string]: t.headerText } as React.CSSProperties) : undefined);

  if (step.kind === 'open') {
    return <div className="atlas-act is-open"><div><strong>물감이 날아갑니다</strong><p>어느 팀이 어디를 칠했을까요?</p></div></div>;
  }
  if (step.kind === 'team') {
    const t = team(step.teamId);
    const captures = step.captures ?? [];
    const land = pub.tiles.filter((x) => x.owner === step.teamId).length;
    return (
      <div className={`atlas-act is-team ${captures.length ? '' : 'is-quiet'}`} style={skin(t)}>
        {emblem(step.teamId)}
        <div>
          <strong>{t?.name} <em>{captures.length ? `${captures.length}칸 점령!` : `우리 땅 ${land}칸`}</em></strong>
          <p>{captures.length ? nameLine(captures.flatMap((c) => c.names)) : '이번에는 새로 칠한 칸이 없어요'}</p>
        </div>
        {step.duelAhead && <span className="atlas-act-tag">물감 대결이 남았어요</span>}
      </div>
    );
  }
  if (step.kind === 'duel') {
    const [main, ...rest] = step.duels ?? [];
    if (!main) return null;
    const winner = landed ? team(main.winner) : undefined;
    const short = (id: string | null) => team(id)?.name.split(' ')[0] ?? '';
    return (
      <div className="atlas-act is-duel" style={skin(winner)}>
        <span className="atlas-act-emblems">{main.teams.map(emblem)}</span>
        <div>
          <strong>
            {label(main.key)} 물감 대결{' '}
            <em>{!landed ? main.teams.map(short).join(' 대 ') : winner ? `${winner.name} ${main.changed ? '승리!' : '방어 성공!'}` : '무승부! 칸은 그대로예요'}</em>
          </strong>
          {landed && main.names.length > 0 && <p>{nameLine(main.names)}</p>}
          {landed && rest.length > 0 && (
            <p className="atlas-act-more">
              {rest.slice(0, 3).map((d) => `${label(d.key)} ${d.winner ? `${short(d.winner)} ${d.changed ? '승리' : '방어'}` : '무승부'}`).join(' · ')}
              {rest.length > 3 && ` · 외 ${rest.length - 3}곳`}
            </p>
          )}
        </div>
        {landed && Boolean(main.guessed) && <span className="atlas-act-tag">승자를 맞힌 학생 {main.hits} / {main.guessed}명</span>}
      </div>
    );
  }
  if (step.kind === 'flip') {
    const flips = step.flips ?? [];
    return (
      <div className="atlas-act is-flip" style={skin(team(flips[0]?.teamId))}>
        <span className="atlas-act-emblems">{[...new Set(flips.map((f) => f.teamId))].map(emblem)}</span>
        <div>
          <strong>포위 성공! <em>{flips.map((f) => `${team(f.teamId)?.name.split(' ')[0]} ${f.keys.length}칸`).join(' · ')}</em></strong>
          <p>둘러싼 칸이 한꺼번에 뒤집혀요</p>
        </div>
      </div>
    );
  }
  const routes = pub.teams.flatMap((t) => {
    const r = pub.lastReveal?.routes?.[t.id];
    return r && (r.after || r.before) ? [{ t, r }] : [];
  });
  const changed = (pub.lastReveal?.capturedKeys.length ?? 0) + (pub.lastReveal?.flippedKeys.length ?? 0);
  return (
    <div className="atlas-act is-score">
      <div>
        <strong>{changed ? `이번 라운드에 ${changed}칸이 바뀌었어요` : '이번에는 바뀐 칸이 없어요'}</strong>
        {routes.length > 0 ? (
          <ul className="atlas-act-routes" aria-label="랜드마크 노선 점수">
            {routes.map(({ t, r }) => {
              const cut = r.after < r.before;
              return (
                <li key={t.id} className={cut ? 'is-cut' : ''} style={{ ['--team' as string]: t.main }}>
                  <img src={emblemAsset(t.id)} onError={svgFallback} alt="" />
                  <span>{t.name.split(' ')[0]} {cut ? (r.after ? '노선이 짧아졌어요' : '노선이 끊겼어요') : '노선'}</span>
                  <b>{cut ? `${r.before - r.after}점 놓침` : `+${r.after}점`}</b>
                </li>
              );
            })}
          </ul>
        ) : <p>{pub.blindRanking ? '점수는 결산에서 공개해요' : '점수판을 확인하세요'}</p>}
      </div>
    </div>
  );
};

/** 팀 차례표: 지나간 팀은 점령 수, 지금 팀은 강조, 남은 팀은 물음표 */
export const RevealOrder: React.FC<{ pub: AtlasPublicView; steps: RevealStep[] }> = ({ pub, steps }) => (
  <ol className="atlas-act-order" aria-label="팀 발표 순서">
    {steps.map((s, i) => {
      if (s.kind !== 'team') return null;
      const t = pub.teams.find((x) => x.id === s.teamId);
      return (
        <li key={s.teamId} className={i === pub.revealStep ? 'is-now' : i < pub.revealStep ? 'is-done' : ''} style={{ ['--team' as string]: t?.main }}>
          <img src={emblemAsset(s.teamId)} onError={svgFallback} alt="" />
          <span>{t?.name.split(' ')[0]}</span>
          <b>{i <= pub.revealStep ? `+${s.captures?.length ?? 0}` : '?'}</b>
        </li>
      );
    })}
  </ol>
);

/** 점수가 바뀌면 짧게 세어 올라간다. */
export const CountUp: React.FC<{ value: number }> = ({ value }) => {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return undefined;
    }
    const t0 = performance.now();
    const id = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 900);
      setShown(Math.round(start + (value - start) * (1 - (1 - k) ** 3)));
      if (k === 1) window.clearInterval(id);
    }, 40);
    return () => window.clearInterval(id);
  }, [value]);
  return <>{shown}</>;
};
