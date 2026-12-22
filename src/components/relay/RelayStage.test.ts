import { expect, it } from 'vitest';
import { competitionRank } from './RelayStage';

it('keeps tied places together and skips the occupied ranks', () => {
  const scores = [21, 17, 17, 12, 9, 9];
  expect(scores.map(score => competitionRank(scores, score))).toEqual([1, 2, 2, 4, 5, 5]);
  expect(competitionRank(Array(8).fill(0), 0)).toBe(1);
});
