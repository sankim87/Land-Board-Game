import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import {
  addBots, addPlayer, addSeconds, advancePhase, applyAction, createAtlasGame, projectPrivate, projectPublic,
  startGame, tick, togglePause, type AtlasState,
} from '../engine/atlasGame.js';
import { buildRevealSteps, revealStepAt } from '../engine/revealStage.js';

const seeded = (n = 7) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const T = 100_000;
function deployed(edit: (g: AtlasState) => void, rounds = 5) {
  const rng = seeded();
  const g = createAtlasGame(getMixedSampleQuestions(), { maxRounds: rounds });
  addPlayer(g, 'p1', '지우');
  addBots(g, 27, 0);
  startGame(g, 0, rng);
  advancePhase(g, 1000, rng);
  for (const p of Object.values(g.players)) {
    p.paint = 40;
    p.deployment = null;
    p.botNextAt = Infinity;
  }
  edit(g);
  return { g, rng };
}
const capture = (g: AtlasState, id: string, tileKey: string, paint: number) => {
  g.players[id].deployment = { action: 'CAPTURE', tileKey, paint, gateQuestionId: null, gateCorrect: true, updatedAt: 1 } as never;
};
const member = (g: AtlasState, team: string, n = 0) => Object.values(g.players).filter((p) => p.teamId === team)[n];
const meadow = (g: AtlasState) => Object.values(g.tiles).filter((t) => t.terrain === 'MEADOW' && !t.ownerTeamId);

describe('리빌 무대', () => {
  it('장면 시간의 합은 리빌 시간과 같고, 적게 점령한 팀부터 부른다', () => {
    const cap = (key: string) => ({ key, names: [] });
    for (const n of [2, 3, 4, 5]) {
      const teams = ['a', 'b', 'c', 'd', 'e'].slice(0, n);
      const steps = buildRevealSteps({
        teams, captures: { a: [cap('1'), cap('2')], b: [cap('3')] },
        duels: [{ key: '9', teams: ['a', 'b'], winner: 'a', changed: true, names: [] }],
        flips: [{ teamId: 'a', anchor: '1', keys: ['8'] }], totalMs: 25000,
      });
      expect(steps.reduce((s, x) => s + x.ms, 0)).toBeLessThanOrEqual(25400);
      expect(steps.at(-1)!.ms).toBeGreaterThanOrEqual(2500);
      expect(steps.filter((s) => s.kind === 'team').map((s) => s.kind === 'team' && s.teamId)).toEqual([...teams.slice(2), 'b', 'a']);
      expect(revealStepAt(steps, 0)).toBe(0);
      expect(revealStepAt(steps, 99999)).toBe(steps.length - 1);
    }
  });

  it('어느 화면도 자기 장면보다 먼저 결과를 받지 않는다', () => {
    const { g, rng } = deployed((s) => {
      const [x, y] = meadow(s);
      const [a, b] = s.teams.map((t) => t.id);
      capture(s, member(s, a).id, x.key, 30);
      capture(s, member(s, a, 1).id, y.key, 20);
      capture(s, member(s, b).id, y.key, 35);
    });
    const before = projectPublic(g, T);
    advancePhase(g, T, rng); // 번개
    advancePhase(g, T, rng); // 리빌
    const steps = g.lastReveal!.steps!;
    const final = Object.values(g.tiles).map((t) => t.ownerTeamId);
    let last = -1;
    for (let ms = 0; ms <= 24000; ms += 500) {
      tick(g, T + ms, rng);
      const pub = projectPublic(g, T + ms);
      expect(pub.revealStep).toBe(revealStepAt(steps, ms));
      expect(pub.revealStep).toBeGreaterThanOrEqual(last);
      last = pub.revealStep;
      const done = pub.revealStep === steps.length - 1;
      if (pub.revealStep === 0) expect(pub.tiles).toEqual(before.tiles);
      if (!done) {
        expect(pub.teams.map((t) => t.score.total)).toEqual(before.teams.map((t) => t.score.total));
        expect(pub.lastReveal!.lines).toEqual([]);
        expect(pub.log[0]).toEqual(expect.not.objectContaining({ text: expect.stringContaining('점령') }));
        // 뒤 장면의 칸 이름이 공개 자료 어디에도 없다
        const ahead = JSON.stringify(pub.lastReveal!.steps!.slice(pub.revealStep + 1));
        expect(ahead).not.toMatch(/captures|duels|flips|names/);
      }
      for (const p of Object.values(g.players)) {
        const open = pub.revealStep >= g.revealHold!.players[p.id].openAt;
        expect(projectPrivate(g, p.id)!.receipt === null).toBe(!open);
      }
    }
    expect(projectPublic(g, T + 24000).tiles.map((t) => t.owner)).toEqual(final);
  });

  it('성공한 학생의 이름만 적고, 대결한 학생의 봉투는 대결 장면에서 열린다', () => {
    let ids: string[] = [];
    const { g, rng } = deployed((s) => {
      const [x, y] = meadow(s);
      const [a, b] = s.teams.map((t) => t.id);
      ids = [member(s, a).id, member(s, a, 1).id, member(s, b).id];
      capture(s, ids[0], x.key, 30);
      capture(s, ids[1], y.key, 20);
      capture(s, ids[2], y.key, 35);
    });
    advancePhase(g, T, rng);
    advancePhase(g, T, rng);
    const steps = g.lastReveal!.steps!;
    const duelAt = steps.findIndex((s) => s.kind === 'duel');
    expect(g.revealHold!.players[ids[0]].openAt).toBeLessThan(duelAt);
    expect(g.revealHold!.players[ids[1]].openAt).toBe(duelAt);
    expect(g.revealHold!.players[ids[2]].openAt).toBe(duelAt);
    const names = JSON.stringify(steps);
    expect(names).toContain(g.players[ids[0]].name);
    expect(names).toContain(g.players[ids[2]].name);
    expect(names).not.toContain(g.players[ids[1]].name);
  });

  it('멈추면 장면도 멈추고, 시간을 늘려도 장면이 되돌아가지 않는다', () => {
    const { g, rng } = deployed((s) => capture(s, member(s, s.teams[0].id).id, meadow(s)[0].key, 30));
    advancePhase(g, T, rng);
    tick(g, T + 2500, rng);
    expect(g.revealStep).toBe(1);
    togglePause(g, T + 2500);
    tick(g, T + 60000, rng);
    expect(g.revealStep).toBe(1);
    togglePause(g, T + 60000);
    tick(g, T + 60100, rng);
    expect(g.revealStep).toBe(1);
    addSeconds(g, 15, T + 60100);
    tick(g, T + 60200, rng);
    expect(g.revealStep).toBe(1);
  });

  it('장면 도중에 다음 라운드로 넘기면 모두 공개한다', () => {
    const { g, rng } = deployed((s) => capture(s, member(s, s.teams[0].id).id, meadow(s)[0].key, 30));
    advancePhase(g, T, rng);
    advancePhase(g, T + 500, rng);
    const pub = projectPublic(g, T + 500);
    expect(pub.phase).toBe('CHARGE');
    expect(pub.tiles.map((t) => t.owner)).toEqual(Object.values(g.tiles).map((t) => t.ownerTeamId));
    expect(pub.teams[0].score).toEqual(g.scores[g.teams[0].id]);
  });

  it('장면 정보가 없는 옛 저장본은 한꺼번에 공개한다', () => {
    const { g, rng } = deployed((s) => capture(s, member(s, s.teams[0].id).id, meadow(s)[0].key, 30));
    advancePhase(g, T, rng);
    delete g.lastReveal!.steps;
    delete g.revealHold;
    delete g.revealStep;
    tick(g, T + 500, rng);
    expect(projectPublic(g, T + 500).lastReveal!.lines.length).toBeGreaterThan(0);
    expect(projectPrivate(g, 'p1')!.receipt).not.toBeNull();
  });
});

describe('번개 퀴즈 관전자 예측', () => {
  it('문제를 풀지 않는 학생만 대결하는 팀에서 고르고, 점수는 그대로다', () => {
    let fighter = '';
    const { g, rng } = deployed((s) => {
      const y = meadow(s)[0];
      const [a, b] = s.teams.map((t) => t.id);
      fighter = member(s, a).id;
      capture(s, fighter, y.key, 20);
      capture(s, member(s, b).id, y.key, 35);
    });
    advancePhase(g, T, rng);
    const duel = projectPublic(g, T).duel!;
    expect(duel.teams).toHaveLength(2);
    expect(projectPrivate(g, fighter)!.guessOpen).toBe(false);
    expect(applyAction(g, fighter, { type: 'lightning:guess', teamId: duel.teams[0] }, T).ok).toBe(false);
    const fan = Object.values(g.players).find((p) => !p.lightningQuestionId)!;
    const other = g.teams.find((t) => !duel.teams.includes(t.id))!.id;
    expect(applyAction(g, fan.id, { type: 'lightning:guess', teamId: other }, T).ok).toBe(false);
    expect(applyAction(g, fan.id, { type: 'lightning:guess', teamId: g.teams[1].id }, T).ok).toBe(true);
    const paint = fan.paint;
    advancePhase(g, T, rng);
    const step = g.lastReveal!.steps!.find((s) => s.kind === 'duel')!;
    expect(step.kind === 'duel' && step.duels![0]).toMatchObject({ winner: g.teams[1].id, guessed: 1, hits: 1 });
    expect(fan.paint).toBe(paint);
    expect(applyAction(g, fan.id, { type: 'lightning:guess', teamId: g.teams[1].id }, T).ok).toBe(false);
  });
});

describe('학급이 맞힌 문제 수', () => {
  it('충전 시간에만 학급 합계를 보내고 라운드마다 0부터 센다', () => {
    const rng = seeded();
    const g = createAtlasGame(getMixedSampleQuestions());
    addPlayer(g, 'p1', '지우');
    addPlayer(g, 'p2', '유나');
    startGame(g, 0, rng);
    const solve = (id: string, ok: boolean) => {
      applyAction(g, id, { type: 'quiz:pick', difficulty: 'easy' }, 1000, rng);
      const q = g.questions.find((x) => x.id === g.players[id].currentQuestionId)!;
      applyAction(g, id, { type: 'quiz:answer', questionId: q.id, answer: ok ? q.answer : '틀린 답' }, 1000, rng);
    };
    solve('p1', true);
    solve('p2', true);
    solve('p1', false);
    expect(projectPublic(g, 1000).classSolved).toBe(2);
    advancePhase(g, 2000, rng);
    expect(projectPublic(g, 2000).classSolved).toBeNull();
    while (g.round === 1) advancePhase(g, 3000, rng);
    expect(projectPublic(g, 3000).classSolved).toBe(0);
  });
});
