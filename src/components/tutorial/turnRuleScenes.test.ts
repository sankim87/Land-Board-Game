import { expect, it } from 'vitest';
import { beatDuration } from '../rules-theater/RulesTheater.js';
import { turnScenes } from './turnRuleScenes.js';

it('턴제 설명은 약 88초 뒤 연습에서 멈춘다', () => {
  expect(turnScenes.at(-1)?.interactive).toBe(true);
  const ms = turnScenes
    .slice(0, -1)
    .reduce((sum, s) => sum + (s.lines.length - 1) * beatDuration(false) + beatDuration(true), 0);
  expect(Math.round(ms / 1000)).toBe(88);
});
