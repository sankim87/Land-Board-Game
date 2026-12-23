// ============================================================================
// 학생 폰의 우리 팀 랜드마크 노선: 지금 걸린 점수, 판정 결과, 끊긴 까닭.
// 지금 노선은 학생이 받은 공개 지도로만 계산한다. 판정 결과(lastReveal.routes)는
// 엔진이 점수 장면 전에는 보내지 않으므로 여기서 먼저 새지 않는다.
// ============================================================================
import React, { useEffect, useState } from 'react';
import type { AtlasPublicView, RouteChange } from '../../../games/color-atlas/engine/atlasGame.js';
import { teamRoutes } from '../../../games/color-atlas/engine/routes.js';
import type { BoardRoute } from './AtlasBoard.js';

const ROUTE_FULL = 4;

/** 리빌 장면이 남았으면 지도가 한 팀씩 바뀌는 중이라 노선을 말하지 않는다. */
function revealing(pub: AtlasPublicView) {
  return pub.phase === 'REVEAL' && !pub.lastReveal?.routes;
}

/** 이번 리빌 또는 바로 앞 라운드에 끊긴 노선 */
export function brokenRoute(pub: AtlasPublicView, teamId: string): RouteChange | null {
  const last = pub.lastReveal;
  const change = last?.routes?.[teamId];
  if (!last || !change || change.after >= change.before) return null;
  if (last.round !== (pub.phase === 'REVEAL' ? pub.round : pub.round - 1)) return null;
  return change;
}

export function boardRoutes(pub: AtlasPublicView, teamId: string): BoardRoute[] {
  if (pub.phase === 'LOBBY' || pub.phase === 'RESULT' || revealing(pub)) return [];
  const { links } = teamRoutes(pub.tiles, teamId, pub.feverRound);
  const cut = brokenRoute(pub, teamId);
  return [
    ...(cut ? [{ links: cut.links, broken: cut.lost.map((t) => t.key) }] : []),
    ...(links.length ? [{ links }] : []),
  ];
}

export function routeChip(pub: AtlasPublicView, teamId: string): { text: string; tone: 'on' | 'cut' } | null {
  if (pub.phase === 'REVEAL') return null;
  const { points } = teamRoutes(pub.tiles, teamId, pub.feverRound);
  if (points) return { text: `노선 +${points}`, tone: 'on' };
  return brokenRoute(pub, teamId) ? { text: '노선 끊김', tone: 'cut' } : null;
}

/** 랜드마크를 역처럼 이은 그림. cutAt 뒤의 줄이 끊어진다. */
const Chain: React.FC<{ linked: number; cut?: boolean }> = ({ linked, cut }) => (
  <span className={`st-chain ${cut ? 'is-cut' : ''}`} aria-hidden>
    {Array.from({ length: Math.max(ROUTE_FULL, linked) }, (_, i) => <i key={i} className={i < linked ? 'is-on' : ''} />)}
  </span>
);

function nextGoal(linked: number, fever: boolean): string {
  const k = fever ? 2 : 1;
  if (linked >= ROUTE_FULL) return '가장 긴 노선이에요. 끊기지 않게 지켜요';
  if (linked === 3) return `랜드마크 1곳을 더 이으면 +${50 * k}점`;
  if (linked === 2) return `랜드마크 1곳을 더 이으면 +${30 * k}점`;
  return `랜드마크 2곳을 우리 땅으로 이으면 라운드마다 +${15 * k}점`;
}

/** 끊은 칸과 팀: "F5를 에메랄드 팀에 빼앗겼어요" */
function lostText(pub: AtlasPublicView, change: RouteChange): string {
  const takers = [...new Set(change.lost.map((t) => t.to))];
  const by = takers.length === 1 ? pub.teams.find((t) => t.id === takers[0])?.name.split(' ')[0] : null;
  const keys = change.lost.map((t) => t.label).join(' · ');
  return by ? `${by} 팀이 ${keys} 칸을 가져갔어요` : `${keys} 칸을 빼앗겼어요`;
}

function takeBackText(change: RouteChange): string {
  const keys = change.lost.map((t) => t.label);
  if (keys.length === 1) return `${keys[0]} 칸을 되찾으면 노선이 다시 이어져요`;
  return change.single ? `${keys.join(' · ')} 가운데 한 칸만 되찾아도 노선 점수가 올라요` : `${keys.join(' · ')} 칸을 되찾아야 노선이 이어져요`;
}

/** 이번 라운드에 걸린 노선 점수. 바로 앞 라운드에 끊겼으면 되찾을 칸을 알려 준다. */
export const RouteStrip: React.FC<{ pub: AtlasPublicView; teamId: string; slim?: boolean }> = ({ pub, teamId, slim }) => {
  if (!teamId || revealing(pub)) return null;
  const { points, linked } = teamRoutes(pub.tiles, teamId, pub.feverRound);
  const cut = brokenRoute(pub, teamId);
  // 문제를 푸는 동안에는 걸린 점수가 있을 때만 한 줄로 남긴다
  if (slim && !points && !cut) return null;
  return (
    <section className={`st-route ${points ? 'is-on' : ''} ${cut ? 'is-cut' : ''} ${slim ? 'is-slim' : ''}`} aria-label="우리 팀 랜드마크 노선">
      <div className="st-route-row">
        <Chain linked={linked} />
        <b>{points ? '우리 노선' : cut ? '노선이 끊겼어요' : '우리 노선'}</b>
        <strong>{points ? `+${points}점` : cut ? `놓친 ${cut.before - cut.after}점` : '아직 없음'}</strong>
      </div>
      {!slim && (
        <p>
          {cut ? takeBackText(cut) : points ? `지키면 이번 라운드가 끝날 때 받아요. ${nextGoal(linked, pub.feverRound)}` : nextGoal(linked, pub.feverRound)}
        </p>
      )}
    </section>
  );
};

/** 점수 장면: 지켰는지, 늘었는지, 끊겼는지 */
export const RouteResult: React.FC<{ pub: AtlasPublicView; teamId: string }> = ({ pub, teamId }) => {
  const change = pub.lastReveal?.routes?.[teamId];
  if (!change || (!change.before && !change.after)) return null;
  const { linked } = teamRoutes(pub.tiles, teamId, pub.feverRound);
  const last = pub.round >= pub.maxRounds;
  if (change.after < change.before) {
    return (
      <section className="st-route-result is-cut" role="status">
        <Chain linked={Math.max(2, linked + 1)} cut />
        <h2>{change.after ? '노선이 짧아졌어요' : '노선이 끊겼어요'}</h2>
        <p className="st-route-score"><s>+{change.before}점</s> <b>+{change.after}점</b></p>
        <p>{lostText(pub, change)}. 지켰다면 {change.before - change.after}점을 더 받았어요.</p>
        {!last && <p className="st-route-next">{takeBackText(change)}</p>}
      </section>
    );
  }
  return (
    <section className="st-route-result is-on" role="status">
      <Chain linked={linked} />
      <h2>{!change.before ? '노선을 이었어요!' : change.after > change.before ? '노선이 길어졌어요!' : '노선을 지켰어요!'}</h2>
      <p className="st-route-score"><b>+{change.after}점</b></p>
      {!last && <p>다음 라운드에도 지키면 또 받아요.</p>}
    </section>
  );
};

/** 출격 마감 10초 전까지 확정하지 않은 학생에게만 보인다. */
export const LastCall: React.FC<{ pub: AtlasPublicView }> = ({ pub }) => {
  const [, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  if (pub.paused || pub.timerEndsAt === null) return null;
  const sec = Math.ceil((pub.timerEndsAt - Date.now()) / 1000);
  if (sec > 10 || sec < 1) return null;
  return <p className="st-lastcall" role="alert">곧 끝나요! 지금 출격을 확정해요</p>;
};
