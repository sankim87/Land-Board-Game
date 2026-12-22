import { expect, it } from 'vitest';
import { TURN_SCENE_BEATS } from '../../../games/junction/shared/briefing.js';
import { beatDuration } from '../rules-theater/RulesTheater.js';
import { turnScenes } from './turnRuleScenes.js';

it('턴제 브리핑은 리모컨 박자와 맞고 약 88초 뒤 연습에서 멈춘다', () => {
  expect(turnScenes.map((s) => s.lines.length)).toEqual(TURN_SCENE_BEATS);
  expect(turnScenes.at(-1)?.interactive).toBe(true);
  const ms = turnScenes
    .slice(0, -1)
    .reduce((sum, s) => sum + (s.lines.length - 1) * beatDuration(false) + beatDuration(true), 0);
  expect(Math.round(ms / 1000)).toBe(88);
});
