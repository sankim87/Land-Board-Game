import { expect, it } from 'vitest';
import { revealSpotlight } from './atlasGame';
const event = { type: 'ENCIRCLEMENT', anchorTileKey: 'D4', flippedTileKeys: ['D5'], teamId: 'secret' };

it('shows a single public event without combining simultaneous captures', () => {
  const other = { ...event, anchorTileKey: 'B3', flippedTileKeys: ['A2', 'A3'] };
  expect(revealSpotlight([event, other], ['B3', 'D4'])).toEqual({ anchor: 'D4', flipped: ['D5'] });
});

it('does not invent a decision on an empty turn or a resolver fallback', () => {
  expect(revealSpotlight([], [])).toBeUndefined();
  expect(revealSpotlight([event], [])).toBeUndefined();
  expect(revealSpotlight([{ ...event, anchorTileKey: 'D5' }], ['D5'])).toBeUndefined();
});
