import { expect, it } from 'vitest';
import { confirmed } from './useHops';
const a = { id: 'a', number: '01', steps: 2, at: 'B5', color: 'red', score: 0 };
const b = { ...a, id: 'b', number: '02', at: 'C4' };
it('does not replay initial or skipped snapshots or score edits', () => {
  expect(confirmed([], [a])).toEqual([]);
  expect(confirmed([a], [{ ...a, score: 5 }])).toEqual([]);
  expect(confirmed([a], [{ ...a, steps: 4, at: 'B3' }])).toEqual([]);
});
it('keeps both simultaneous arrivals separate, even at the same station', () => {
  const result = confirmed(
    [a, b],
    [
      { ...b, steps: 3, at: 'B4', score: 3 },
      { ...a, steps: 3, at: 'B4', score: 5 },
    ],
  );
  expect(result).toMatchObject([
    { from: 'C4', number: '02', gain: 3 },
    { from: 'B5', number: '01', gain: 5 },
  ]);
});
it('ignores same-station step changes and records zero-gain single hops', () => {
  expect(confirmed([a], [{ ...a, steps: 3 }])).toEqual([]);
  expect(confirmed([a], [{ ...a, steps: 3, at: 'B4' }])).toMatchObject([
    { from: 'B5', at: 'B4', number: '01', gain: 0 },
  ]);
});
