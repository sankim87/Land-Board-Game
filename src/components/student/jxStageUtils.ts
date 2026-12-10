import { getAdjacentEdges, getOtherStation } from '../../../games/junction/shared/maps.js';
import type { JunctionMapState } from '../../../games/junction/shared/types.js';

/**
 * 지금 놓인 선로(공용·개인)만 따라 목적지까지 가장 짧은 길의 선로 id 목록.
 * 학생 폰 지도에 노란 점선으로 그린다. 길이 없으면 빈 배열.
 */
export function shortestBuiltPath(map: JunctionMapState, fromId: string, toId: string): string[] {
  if (!map.stations[fromId] || !map.stations[toId] || fromId === toId) return [];
  const prev = new Map<string, { st: string; edgeId: string }>();
  const seen = new Set<string>([fromId]);
  const queue: string[] = [fromId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toId) break;
    for (const e of getAdjacentEdges(map, cur)) {
      if (e.kind === 'candidate') continue;
      const nxt = getOtherStation(e, cur);
      if (seen.has(nxt)) continue;
      seen.add(nxt);
      prev.set(nxt, { st: cur, edgeId: e.id });
      queue.push(nxt);
    }
  }
  if (!prev.has(toId)) return [];
  const path: string[] = [];
  let at = toId;
  while (at !== fromId) {
    const p = prev.get(at);
    if (!p) return [];
    path.unshift(p.edgeId);
    at = p.st;
  }
  return path;
}

/** 단계 바에 쓰는 4칸. 엔진 단계 이름 → 칸 번호(없으면 -1). */
export const STAGE_STEPS = [
  { phase: 'QUIZ', label: '퀴즈' },
  { phase: 'NEGOTIATE', label: '협상' },
  { phase: 'FINALIZE', label: '확정' },
  { phase: 'RESOLVE', label: '출발' },
] as const;

export function stageIndexOf(phase: string): number {
  if (phase === 'DEBRIEF') return STAGE_STEPS.length;
  return STAGE_STEPS.findIndex((s) => s.phase === phase);
}

/** 단계가 바뀔 때 화면을 지나가는 띠의 글 */
export const STAGE_STINGER: Record<string, string> = {
  QUIZ: '1단계 · 퀴즈',
  NEGOTIATE: '2단계 · 협상·건설',
  FINALIZE: '3단계 · 경로 확정',
  RESOLVE: '4단계 · 동시 출발',
  DEBRIEF: '게임 끝!',
};

export const PHONE_RULER_KEY = 'junction.board.rulers.phone';
