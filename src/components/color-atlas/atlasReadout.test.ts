import { describe, expect, it } from 'vitest';
import { deployBlocker, paintPreview, submissionLabel } from './atlasReadout.js';

describe('컬러 아틀라스 작전판', () => {
  it('같은 칸의 점령 물감만 합산하고 협동 전투력을 물감으로 더하지 않는다', () => {
    const preview = paintPreview([
      { name: '가', id: '1', deployment: { tileKey: 'a', action: 'CAPTURE', paint: 10 } },
      { name: '나', id: '2', deployment: { tileKey: 'a', action: 'INK_TRAP', paint: 15 } },
      { name: '다', id: '3', deployment: { tileKey: 'b', action: 'CAPTURE', paint: 7 } },
      { name: '라', id: '4', deployment: null },
    ], 'a', 5, 25);
    expect(preview).toEqual({ others: 10, total: 15, shortfall: 10 });
    expect(deployBlocker('CAPTURE', ['a'], 'a', 5, 5)).toBeNull();
    expect(paintPreview([], 'a', 20, 10).shortfall).toBe(0);
  });

  it('빈 선택, 행동 전환 후의 무효 칸, 물감 부족을 구별한다', () => {
    expect(deployBlocker('CAPTURE', ['b'], null, 1, 1)).toBe('점선 칸을 골라요');
    expect(deployBlocker('SHIELD', ['b'], 'a', 15, 15)).toBe('점선 칸으로 바꿔요');
    expect(deployBlocker('SHIELD', [], 'a', 15, 15)).toBe('다른 행동을 골라요');
    expect(deployBlocker('INK_TRAP', ['a'], 'a', 14, 15)).toBe('물감 부족');
    expect(deployBlocker('CAPTURE', ['a'], 'a', 0, 0)).toBe('물감 부족');
  });

  it('출격 등록과 충돌한 일부 학생의 답변을 구분한다', () => {
    expect(submissionLabel('DEPLOY', 3, 15)).toBe('등록 3 / 15명');
    expect(submissionLabel('LIGHTNING', 3, 15)).toBe('답변 3명');
    expect(submissionLabel('REVEAL', 0, 15)).toBeNull();
  });
});
