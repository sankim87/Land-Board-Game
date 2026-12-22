/**
 * 전광판 규칙 브리핑(규칙 극장) 장면별 문장 수.
 * 엔진(setTutorialSync 범위 제한)과 화면(junctionRuleScenes.tsx)이 같은 값을 쓴다.
 * 장면 문장을 늘리거나 줄이면 이 표도 같이 고친다. (junctionRuleScenes.test.ts가 확인)
 */
export const BRIEFING_SCENE_BEATS: readonly number[] = [4, 6, 5, 4, 5, 7, 3, 3, 2];
export const BRIEFING_SCENE_COUNT = BRIEFING_SCENE_BEATS.length;

export const RELAY_SCENE_BEATS: readonly number[] = [3, 2, 3, 1, 1];
export const TURN_SCENE_BEATS: readonly number[] = [4, 2, 2, 3, 2, 2, 2, 2, 1];
