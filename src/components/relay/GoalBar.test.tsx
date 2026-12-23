import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GoalBar } from './TurnPhoneParts.js';

const text = (props: Partial<Parameters<typeof GoalBar>[0]>) =>
  renderToStaticMarkup(<GoalBar points={0} left={0} picking="목적지를 한 곳 골라요" {...props} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('우리 목적지 띠', () => {
  it('고르기 전에는 할 일을 알려 준다', () => {
    expect(text({})).toBe('목적지를 한 곳 골라요');
  });
  it('고른 뒤에는 역, 남은 칸, 점수를 보여 준다', () => {
    expect(text({ goal: 'H8', points: 3, left: 9 })).toMatch(/우리 목적지 H8 .*9.*칸 남음 .*3.*점/);
  });
  it('도착하면 받은 점수를 보여 준다', () => {
    expect(text({ arrived: { station: 'B2', points: 2 } })).toMatch(/B2.* 도착! .*2.*점/);
  });
});
