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
  expect(relayScenes.map(s => s.lines.length)).toEqual(RELAY_SCENE_BEATS);
  expect(relayScenes.at(-1)?.interactive).toBe(true);
});
