import { SPREAD_COST, type AtlasPrivateView, type AtlasPublicView, type DeployAction } from '../../../games/color-atlas/engine/atlasGame.js';

/** 출격 초안의 예상 합계. 협동 전투력은 물감이 아니며 최소량에 못 미쳐도 합류할 수 있다. */
export function paintPreview(
  teammates: AtlasPrivateView['teammates'],
  tileKey: string,
  draft: number,
  minimum: number,
) {
  const others = teammates.reduce((sum, { deployment: d }) =>
    d?.action !== 'CAPTURE' ? sum : d.tileKey === tileKey ? sum + d.paint : d.spread === tileKey ? sum + SPREAD_COST : sum, 0);
  const total = others + draft;
  return { others, total, shortfall: Math.max(0, minimum - total) };
}

export function deployBlocker(
  action: DeployAction, targets: string[], selected: string | null, available: number, cost: number,
) {
  if (available < (action === 'CAPTURE' ? 1 : cost)) return '물감 부족';
  if (!targets.length) return '다른 행동을 골라요';
  if (!selected) return '점선 칸을 골라요';
  if (!targets.includes(selected)) return '점선 칸으로 바꿔요';
  return null;
}

/** 번개 퀴즈는 충돌 당사자만 푼다. 공개 상태에 대상자 수가 없어 전체 인원으로 나누지 않는다. */
export function submissionLabel(phase: AtlasPublicView['phase'], count: number, size: number) {
  if (phase === 'LIGHTNING') return `답변 ${count}명`;
  if (phase === 'DEPLOY') return `등록 ${count} / ${size}명`;
  return null;
}

/** 자막에 부를 학생 이름. 같은 학생은 한 번만, 다섯 명이 넘으면 나머지는 수로 적는다. */
export function nameLine(names: string[], max = 5) {
  const list = [...new Set(names)];
  return list.length > max ? `${list.slice(0, max).join(' · ')} 외 ${list.length - max}명` : list.join(' · ');
}
