import { describe, expect, it } from 'vitest';
import { buildJunctionScenes } from './junctionRuleScenes.js';
import { BRIEFING_SCENE_BEATS } from '../../../games/junction/shared/briefing.js';

describe('분기점 규칙 극장', () => {
  it('장면별 문장 수가 엔진의 전광판 브리핑 표와 같다 (교사 리모컨이 끝까지 넘어가야 한다)', () => {
    const scenes = buildJunctionScenes([]);
    expect(scenes.map((s) => s.lines.length)).toEqual([...BRIEFING_SCENE_BEATS]);
  });
});

import { relayScenes } from './relayRuleScenes.js';
import { RELAY_SCENE_BEATS } from '../../../games/junction/shared/briefing.js';
it('릴레이 브리핑은 연습 운전까지 교사용 리모컨과 박자가 일치한다', () => {
  expect(relayScenes.map((s) => s.lines.length)).toEqual(RELAY_SCENE_BEATS);
  expect(relayScenes.at(-1)?.interactive).toBe(true);
});

import { beatDuration } from '../rules-theater/RulesTheater.js';
it('릴레이 기본 설명은 30~40초, 역 공사 장면은 한 문장 뒤 직접 운전으로 끝난다', () => {
  const works = relayScenes.find((scene) => scene.id === 'works');
  expect(works?.lines.length).toBe(1);
  expect(relayScenes.at(-2)?.id).toBe('works');
  const lessons = relayScenes.slice(0, -1).filter((scene) => scene.id !== 'works');
  expect(lessons.every((scene) => !scene.interactive)).toBe(true);
  const ms = lessons.reduce(
    (sum, scene) => sum + (scene.lines.length - 1) * beatDuration(false) + beatDuration(true),
    0,
  );
  expect(ms).toBeGreaterThanOrEqual(30000);
  expect(ms).toBeLessThanOrEqual(40000);
  expect(relayScenes.at(-1)?.id).toBe('try');
});

import { turnScenes } from './turnRuleScenes.js';
import { TURN_SCENE_BEATS } from '../../../games/junction/shared/briefing.js';
it('턴제 브리핑은 리모컨 박자와 맞고 약 88초 뒤 연습에서 멈춘다', () => {
  expect(turnScenes.map((s) => s.lines.length)).toEqual(TURN_SCENE_BEATS);
  expect(turnScenes.at(-1)?.interactive).toBe(true);
  const ms = turnScenes
    .slice(0, -1)
    .reduce((sum, s) => sum + (s.lines.length - 1) * beatDuration(false) + beatDuration(true), 0);
  expect(Math.round(ms / 1000)).toBe(88);
});
