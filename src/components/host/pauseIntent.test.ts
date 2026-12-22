import { describe, expect, it } from 'vitest';
import { createPauseIntent } from './pauseIntent.js';

/** 명령과 방 상태가 모두 늦게 도착하는 방. deliver()를 부를 때마다 명령 하나가 처리되고 상태가 돌아온다. */
function slowRoom(paused = false) {
  const room = { paused };
  const waiting: boolean[] = [];
  const pause = createPauseIntent((on) => waiting.push(on), paused);
  const deliver = () => {
    room.paused = waiting.shift()!;
    pause.sync(room.paused);
  };
  const settle = () => {
    while (waiting.length) deliver();
  };
  return { room, pause, waiting, deliver, settle };
}

describe('규칙 설명과 일시 정지', () => {
  it('진행 중에 열고, 응답이 오기 전에 닫아도 다시 진행한다', () => {
    const { room, pause, deliver, settle } = slowRoom();
    pause.openGuide();
    pause.closeGuide();
    deliver();
    expect(room.paused).toBe(true);
    settle();
    expect(room.paused).toBe(false);
  });

  it('응답이 온 뒤에 닫아도 다시 진행한다', () => {
    const { room, pause, settle } = slowRoom();
    pause.openGuide();
    settle();
    expect(room.paused).toBe(true);
    pause.closeGuide();
    settle();
    expect(room.paused).toBe(false);
  });

  it('처음부터 멈춰 있었다면 열고 닫아도 멈춘 채로 둔다', () => {
    const { room, pause, waiting } = slowRoom(true);
    pause.openGuide();
    pause.closeGuide();
    expect(waiting).toEqual([]);
    expect(room.paused).toBe(true);
  });

  it('일시 정지를 누르고 응답 전에 열었다 닫아도 멈춘 채로 둔다', () => {
    const { room, pause, settle } = slowRoom();
    pause.set(true);
    pause.openGuide();
    pause.closeGuide();
    settle();
    expect(room.paused).toBe(true);
  });

  it('응답이 밀린 채 다시 열고 닫아도 멈춘 채 남지 않는다', () => {
    const { room, pause, deliver, settle } = slowRoom();
    pause.openGuide();
    pause.closeGuide();
    deliver();
    pause.openGuide();
    pause.closeGuide();
    settle();
    expect(room.paused).toBe(false);
  });
});
