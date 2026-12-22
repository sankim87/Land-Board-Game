import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import { addPlayer, advancePhase, applyAction, createAtlasGame, projectPublic, startGame } from '../../../games/color-atlas/engine/atlasGame.js';
import { ClassSolved } from './ClassSolved.js';

describe('전광판의 학급이 맞힌 문제 수', () => {
  it('새 라운드마다 0부터 보여 주고 충전이 끝나면 숨긴다', () => {
    const g = createAtlasGame(getMixedSampleQuestions());
    addPlayer(g, 'p1', '지우');
    addPlayer(g, 'p2', '유나');
    startGame(g, 0);
    const board = (now: number) => renderToStaticMarkup(<ClassSolved solved={projectPublic(g, now).classSolved} hint="할 일" />);
    const zero = '<p class="atlas-class-solved">우리 반이 맞힌 문제 <b>0</b></p><p>할 일</p>';
    const answer = (id: string, ok: boolean) => {
      applyAction(g, id, { type: 'quiz:pick', difficulty: 'easy' }, 1000);
      const q = g.questions.find((x) => x.id === g.players[id].currentQuestionId)!;
      applyAction(g, id, { type: 'quiz:answer', questionId: q.id, answer: ok ? q.answer : '틀린 답' }, 1000);
    };
    expect(board(0)).toBe(zero);
    answer('p1', false);
    expect(board(1000)).toBe(zero);
    answer('p2', true);
    expect(board(1000)).toBe('<p class="atlas-class-solved">우리 반이 맞힌 문제 <b>1</b></p>');
    advancePhase(g, 2000);
    expect(board(2000)).toBe('<p>할 일</p>');
    while (g.round === 1) advancePhase(g, 3000);
    expect(board(3000)).toBe(zero);
  });
});
