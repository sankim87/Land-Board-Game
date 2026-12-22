// 소리 설정 창의 위치 계산. 버튼 아래에 붙이되 화면 밖으로 나가지 않게 한다.
export interface PanelPlace {
  left: number;
  top: number;
  maxHeight: number;
}

/** 버튼과 창 사이 간격 */
const GAP = 8;
/** 화면 가장자리에서 떼는 거리 */
const EDGE = 8;

export function placeAudioPanel(
  button: { right: number; bottom: number },
  panelWidth: number,
  view: { width: number; height: number },
): PanelPlace {
  // 기본은 버튼 오른쪽 끝에 맞춘다. 왼쪽이나 오른쪽으로 넘치면 화면 안으로 민다.
  const maxLeft = Math.max(EDGE, view.width - panelWidth - EDGE);
  const left = Math.min(Math.max(button.right - panelWidth, EDGE), maxLeft);
  const top = Math.max(EDGE, button.bottom + GAP);
  return { left, top, maxHeight: Math.max(0, view.height - top - EDGE) };
}
