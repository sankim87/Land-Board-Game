/** 별길: 나보다 앞선 모둠이 지난 관람에서 마지막으로 지난 선로 */
export function starRails(teams: { score: number; lastRail?: string }[], score: number) {
  return [
    ...new Set(teams.filter((x) => x.score > score).flatMap((x) => (x.lastRail ? [x.lastRail] : []))),
  ];
}
export const STAR_POINTS = 2;
