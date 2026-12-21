import { expect, it } from 'vitest';
import type { PublicBoardView } from '@junction/shared/types.js';
import { competitionRank, roundHighlights } from './RelayStage';

it('keeps tied places together and skips the occupied ranks', () => {
  const scores = [21, 17, 17, 12, 9, 9];
  expect(scores.map(score => competitionRank(scores, score))).toEqual([1, 2, 2, 4, 5, 5]);
  expect(competitionRank(Array(8).fill(0), 0)).toBe(1);
});

it('compares ranks before and after the round and reports both leaders', () => {
  const board = {
    trains: [{ id: 'a', score: 10 }, { id: 'b', score: 9 }, { id: 'c', score: 10 }],
    relay: { teams: [{ id: 'c', earned: 6 }, { id: 'a', earned: 0 }, { id: 'b', earned: 1 }] },
  } as unknown as PublicBoardView;
  const highlights = roundHighlights(board);
  expect(highlights.map(h => [h.key, h.trains.map(t => t.id), h.value])).toEqual([
    ['gain', ['c'], '+6점'],
    ['climb', ['c'], '▲ 2계단'],
    ['lead', ['a', 'c'], '10점'],
  ]);
});

it('adds a roadwork toll harvest highlight from lastWorks', () => {
  const board = {
    trains: [{ id: 'a', score: 8 }, { id: 'b', score: 6 }, { id: 'c', score: 4 }],
    relay: {
      teams: [{ id: 'a', earned: 3 }, { id: 'b', earned: 5 }, { id: 'c', earned: 2 }],
      lastWorks: [
        { station: 'D5', team: 'a', paid: ['b', 'c'] },
        { station: 'E4', team: 'c', paid: ['b'] },
      ],
    },
  } as unknown as PublicBoardView;
  const highlights = roundHighlights(board);
  expect(highlights.find(h => h.key === 'work')).toMatchObject({
    key: 'work',
    label: '역 공사 수확',
    value: '🚧 +2점',
  });
  expect(highlights.find(h => h.key === 'work')?.trains.map(t => t.id)).toEqual(['a']);
});
