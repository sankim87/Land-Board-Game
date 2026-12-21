// 공사 구간 (San 선택 A안, 2026-12-21. 모의경기 뒤 '역 공사'로 조정)
// 작전 회의 때 모둠 대표가 남은 에너지로 배송역 하나에 공사를 건다.
// 다음 운행 동안 다른 모둠이 그 역에 배송하면 배송 점수 중 1점이 공사 모둠으로 넘어간다. 지나가기만 하면 내지 않는다.
// 선로 하나만 막으면 격자 지도에서는 같은 거리의 다른 길로 피해 가서(모의경기 통행료 한 판 0.1회) 역으로 바꿨다.
// 지나가기만 해도 내게 하면 중앙 교차역이 지나치게 유리해져 배송할 때만 받는다.

/** 공사 한 곳 값 (남은 에너지에서 낸다) */
export const WORK_COST = 60;
/** 현재 선두 모둠(점수 1점 이상)이 내는 값. 앞선 모둠이 견제를 독점하지 않게 비싸게 받는다. */
export const WORK_LEADER_COST = 90;
/** 다른 모둠이 공사 역에 배송할 때 공사 모둠으로 넘어가는 점수 */
export const WORK_TOLL = 1;

export interface RelayWork {
  /** 공사 중인 배송역 */
  station: string;
  /** 공사를 건 모둠 */
  team: string;
  /** 낸 에너지 (취소하면 그대로 돌려준다) */
  cost: number;
  /** 이미 통행료를 낸 모둠 (공사 한 곳에 모둠마다 한 번) */
  paid: string[];
}

/** 이 모둠이 지금 공사 한 곳에 내야 하는 에너지 */
export function workCost(scores: { id: string; score: number }[], team: string) {
  const top = Math.max(0, ...scores.map((t) => t.score));
  const me = scores.find((t) => t.id === team);
  return top > 0 && me?.score === top ? WORK_LEADER_COST : WORK_COST;
}

/**
 * 공사를 걸 수 없는 이유. 걸 수 있으면 null.
 * - 배송역(중앙·외곽)만 고를 수 있다.
 * - 열차가 지금 서 있는 역은 안 된다 (출발하자마자 통행료를 내지 않게).
 * - 다른 모둠이 이미 공사 중인 역은 안 된다.
 */
export function workBlockReason(
  station: string,
  delivery: string[],
  occupied: string[],
  works: { station: string; team: string }[],
  team: string,
): string | null {
  if (!delivery.includes(station)) return '배송역에만 공사를 걸 수 있어요.';
  if (occupied.includes(station)) return '열차가 서 있는 역에는 걸 수 없어요.';
  if (works.some((w) => w.station === station && w.team !== team)) return '이미 다른 모둠이 공사 중인 역이에요.';
  return null;
}

/** 지금 공사를 걸 수 있는 역 전체 */
export function workableStations(
  delivery: string[],
  occupied: string[],
  works: { station: string; team: string }[],
  team: string,
) {
  return delivery.filter((id) => !workBlockReason(id, delivery, occupied, works, team));
}
