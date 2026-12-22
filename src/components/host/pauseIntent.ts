/**
 * 교사가 마지막으로 원한 일시 정지 상태를 기억한다.
 * 방 상태는 서버를 거쳐 늦게 돌아오므로, 규칙 설명을 열고 닫을 때 화면의 paused만 믿으면
 * 설명이 끝났는데 시간이 멈춘 채 남을 수 있다. 그래서 뒤집기 대신 원하는 상태를 그대로 보낸다.
 */
export function createPauseIntent(emit: (paused: boolean) => void, paused: boolean) {
  let seen = paused;
  /** 보냈지만 방 상태로 아직 돌아오지 않은 요청 */
  let asked: boolean | null = null;
  let resumeAfterGuide = false;
  const set = (on: boolean) => {
    asked = on;
    emit(on);
  };
  return {
    set,
    /** 방 상태가 도착했을 때 */
    sync(on: boolean) {
      seen = on;
      if (asked === on) asked = null;
    },
    openGuide() {
      resumeAfterGuide = !(asked ?? seen);
      if (resumeAfterGuide) set(true);
    },
    closeGuide() {
      if (resumeAfterGuide) set(false);
      resumeAfterGuide = false;
    },
  };
}
