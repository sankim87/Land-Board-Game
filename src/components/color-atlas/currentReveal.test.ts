import { expect, it } from 'vitest';
import { currentReveal, visibleReceipt } from './currentReveal.js';

const old = { round: 1 };
const latest = { round: 2 };
const board = { phase: 'REVEAL', round: 2, lastReveal: latest } as const;

it('waits for the public reveal when the private receipt arrives first', () => {
  const stale = { ...board, lastReveal: old };
  expect(currentReveal(stale)).toBeNull();
  expect(visibleReceipt(stale, latest)).toBeNull();
  expect(visibleReceipt({ ...board, phase: 'DEPLOY' }, latest)).toBeNull();
});

it('does not pair an earlier receipt with a newer public reveal', () => {
  expect(currentReveal(board)).toBe(latest);
  expect(visibleReceipt(board, old)).toBeNull();
  expect(visibleReceipt(board, latest)).toBe(latest);
  expect(visibleReceipt({ ...board, phase: 'CHARGE' }, old)).toBe(old);
  expect(visibleReceipt({ ...board, phase: 'RESULT' }, latest)).toBe(latest);
});
