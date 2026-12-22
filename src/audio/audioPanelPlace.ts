// 소리 설정 창의 위치 계산. 버튼 아래에 붙이고, 아래가 부족하면 위로 연다.
// 어느 쪽이든 화면 밖으로 나가지 않게 한다.
export interface PanelPlace {
  left: number;
  top: number;
  maxHeight: number;
}

/** 버튼과 창 사이 간격 */
const GAP = 8;
/** 화면 가장자리에서 떼는 거리 */
const EDGE = 8;

/** panel.height는 스크롤 없이 내용이 다 보일 때의 높이다. */
export function placeAudioPanel(
  button: { top: number; right: number; bottom: number },
  panel: { width: number; height: number },
  view: { width: number; height: number },
): PanelPlace {
  // 기본은 버튼 오른쪽 끝에 맞춘다. 왼쪽이나 오른쪽으로 넘치면 화면 안으로 민다.
  const maxLeft = Math.max(EDGE, view.width - panel.width - EDGE);
  const left = Math.min(Math.max(button.right - panel.width, EDGE), maxLeft);

  const belowTop = Math.max(EDGE, button.bottom + GAP);
  const aboveBottom = Math.min(view.height - EDGE, button.top - GAP);
  const below = Math.max(0, view.height - EDGE - belowTop);
  const above = Math.max(0, aboveBottom - EDGE);
  // 아래에 다 들어가면 아래로 연다. 모자라면 더 넓은 쪽으로 열고, 넘치는 내용은 창 안에서 스크롤한다.
  if (panel.height <= below || below >= above) return { left, top: belowTop, maxHeight: below };
  return { left, top: aboveBottom - Math.min(panel.height, above), maxHeight: above };
}
