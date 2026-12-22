import { describe, expect, it } from 'vitest';
import { placeAudioPanel } from './audioPanelPlace.js';

const panel = { width: 264, height: 260 };
const view = { width: 1366, height: 768 };

describe('소리 설정 창 위치', () => {
  it('자리가 넉넉하면 버튼 아래, 버튼 오른쪽 끝에 맞춘다', () => {
    expect(placeAudioPanel({ top: 17, right: 498, bottom: 65 }, panel, view)).toEqual({ left: 234, top: 73, maxHeight: 687 });
  });

  it('버튼이 화면 왼쪽에 있어도 창이 왼쪽으로 잘리지 않는다', () => {
    expect(placeAudioPanel({ top: 81, right: 76, bottom: 129 }, panel, { width: 1024, height: 768 }).left).toBe(8);
  });

  it('버튼이 오른쪽 끝에 있어도 창이 오른쪽으로 잘리지 않는다', () => {
    const { left } = placeAudioPanel({ top: 12, right: 390, bottom: 60 }, panel, { width: 390, height: 844 });
    expect(left + panel.width).toBeLessThanOrEqual(382);
  });

  it('아래 공간이 없으면 버튼 위로 열고 화면 안에 표시한다', () => {
    // 화면 높이 320px, 버튼 하단 310px
    const button = { top: 266, right: 498, bottom: 310 };
    const { top, maxHeight } = placeAudioPanel(button, panel, { width: 1366, height: 320 });
    const height = Math.min(panel.height, maxHeight);
    expect(height).toBe(250);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + height).toBeLessThanOrEqual(button.top - 8);
  });

  it('위로 열 때 내용이 다 들어가면 버튼 바로 위에 붙인다', () => {
    const { top } = placeAudioPanel({ top: 700, right: 498, bottom: 744 }, panel, view);
    expect(top + panel.height).toBe(692);
  });

  it('양쪽 모두 모자라면 더 넓은 쪽을 쓴다', () => {
    const place = placeAudioPanel({ top: 40, right: 498, bottom: 84 }, panel, { width: 1366, height: 320 });
    expect(place).toMatchObject({ top: 92, maxHeight: 220 });
  });
});
