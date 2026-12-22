import { describe, expect, it } from 'vitest';
import { placeAudioPanel } from './audioPanelPlace.js';

const view = { width: 1366, height: 768 };

describe('소리 설정 창 위치', () => {
  it('자리가 넉넉하면 버튼 오른쪽 끝에 맞춘다', () => {
    expect(placeAudioPanel({ right: 498, bottom: 65 }, 264, view)).toEqual({ left: 234, top: 73, maxHeight: 687 });
  });

  it('버튼이 화면 왼쪽에 있어도 창이 왼쪽으로 잘리지 않는다', () => {
    expect(placeAudioPanel({ right: 76, bottom: 129 }, 264, { width: 1024, height: 768 }).left).toBe(8);
  });

  it('버튼이 오른쪽 끝에 있어도 창이 오른쪽으로 잘리지 않는다', () => {
    const { left } = placeAudioPanel({ right: 390, bottom: 60 }, 264, { width: 390, height: 844 });
    expect(left + 264).toBeLessThanOrEqual(382);
  });
});
