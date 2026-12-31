import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import {
  GUESS_PAINT, addBots, addPlayer, addSeconds, advancePhase, applyAction, createAtlasGame, projectPrivate, projectPublic,
  startGame, tick, togglePause, type AtlasState,
} from '../engine/atlasGame.js';
import { LAND_MS } from '../../../src/components/color-atlas/atlasRevealTiming.js';
import { buildRevealSteps, duelPaintMs, duelVerdictMs, revealStepAt } from '../engine/revealStage.js';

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
        teams, captures: { a: [cap('1'), cap('2')], b: [cap('3')] }, mainDuelKey: '9',
        duels: [{ key: '9', teams: ['a', 'b'], winner: 'a', changed: true, names: [] }],
        flips: [{ teamId: 'a', anchor: '1', keys: ['8'] }], totalMs: 25000,
      });
      expect(steps.reduce((s, x) => s + x.ms, 0)).toBeLessThanOrEqual(26000);
      expect(steps[1].kind).toBe('duel');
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
    for (let ms = 0; ms <= 24500; ms += 500) {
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
    expect(projectPublic(g, T + 24500).tiles.map((t) => t.owner)).toEqual(final);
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
    expect(g.revealHold!.players[ids[0]].openAt).toBeGreaterThan(duelAt);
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
  it('문제를 풀지 않는 학생만 대결하는 팀에서 고르고, 맞히면 다음 라운드에 물감을 받는다', () => {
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
    // 리빌 동안에는 물감이 그대로라서 폰이 결과를 먼저 알려 주지 않는다
    expect(fan.paint).toBe(paint);
    expect(step.kind === 'duel' && step.duels![0].sides!.map((x) => x.votes)).toEqual([0, 1]);
    expect(applyAction(g, fan.id, { type: 'lightning:guess', teamId: g.teams[1].id }, T).ok).toBe(false);
    fan.paint = 80;
    advancePhase(g, T, rng);
    const support = projectPrivate(g, fan.id)!.support?.amount ?? 0;
    expect(fan.paint).toBe(30 + GUESS_PAINT + support);
    expect(projectPrivate(g, fan.id)!.guessBonus).toBe(GUESS_PAINT);
    while (g.phase !== 'REVEAL') advancePhase(g, T, rng);
    advancePhase(g, T, rng);
    expect(projectPrivate(g, fan.id)!.guessBonus).toBe(0);
  });

  it('빗나가면 보상이 없고, 마지막 라운드에 맞히면 맞힌 기록만 남는다', () => {
    const { g, rng } = deployed((s) => {
      const y = meadow(s)[0];
      capture(s, member(s, s.teams[0].id).id, y.key, 20);
      capture(s, member(s, s.teams[1].id).id, y.key, 35);
      s.round = s.maxRounds;
    });
    advancePhase(g, T, rng);
    const [miss, hit] = Object.values(g.players).filter((p) => !p.lightningQuestionId);
    applyAction(g, miss.id, { type: 'lightning:guess', teamId: g.teams[0].id }, T);
    applyAction(g, hit.id, { type: 'lightning:guess', teamId: g.teams[1].id }, T);
    expect(projectPublic(g, T).duelVotes).toMatchObject({ voted: 2 });
    advancePhase(g, T, rng);
    expect(miss.stats.guessHits).toBe(0);
    expect(hit.stats.guessHits).toBe(1);
    advancePhase(g, T, rng);
    expect(g.phase).toBe('RESULT');
  });
});

describe('번개 승부 장면', () => {
  const fight = (edit?: (s: AtlasState, key: string) => void) => {
    const { g, rng } = deployed((s) => {
      const y = meadow(s)[0];
      const [a, b] = s.teams.map((t) => t.id);
      capture(s, member(s, a).id, y.key, 20);
      capture(s, member(s, a, 1).id, y.key, 10);
      capture(s, member(s, b).id, y.key, 35);
      edit?.(s, y.key);
    });
    advancePhase(g, T, rng);
    for (const p of Object.values(g.players)) if (p.lightningQuestionId) p.lightningCorrect = p.teamId === g.teams[1].id;
    advancePhase(g, T, rng);
    const step = g.lastReveal!.steps!.find((x) => x.kind === 'duel');
    return { g, duel: step?.kind === 'duel' ? step.duels![0] : undefined };
  };

  it('전투력 내역의 합이 전투력과 같다', () => {
    const { duel } = fight();
    expect(duel!.sides).toMatchObject([
      { bet: 30, coop: 10, quiz: 0, power: 40, members: 2 },
      { bet: 35, coop: 0, quiz: 20, power: 55, members: 1 },
    ]);
    expect(duel).toMatchObject({ from: null, changed: true, tie: false });
  });

  it('방어 코팅에 막혀 싸우지 못해도 번개 퀴즈를 연 칸은 결과를 보여 준다', () => {
    const { g, duel } = fight((s, key) => {
      s.tiles[key].ownerTeamId = s.teams[2].id;
      s.tiles[key].shield = { teamId: s.teams[2].id, expiresAfterRound: 9 };
    });
    expect(duel).toMatchObject({ winner: null, changed: false, sides: [{ out: 'SHIELD' }, { out: 'SHIELD' }] });
    // 방패가 사라진 것도 장면보다 먼저 보이지 않는다
    expect(projectPublic(g, T).tiles.find((t) => t.key === duel!.key)!.shield).toBe(true);
  });

  it('물감이 모자란 팀이 있으면 남은 팀이 이긴다', () => {
    const { g, duel } = fight((s) => {
      member(s, s.teams[1].id).deployment!.paint = 1;
    });
    expect(duel).toMatchObject({ winner: g.teams[0].id, sides: [{ power: 40 }, { power: 0, out: 'SHORT' }] });
  });

  it('승부가 여럿이면 대표 대결을 마지막에 보여 주고, 점수 장면까지 리빌이 이어진다', () => {
    const { g, rng } = deployed((s) => {
      const [x, y, z] = meadow(s);
      [x, y, z].forEach((t, i) => {
        capture(s, member(s, s.teams[0].id, i).id, t.key, 20);
        capture(s, member(s, s.teams[1].id, i).id, t.key, 30);
      });
      capture(s, member(s, s.teams[2].id).id, y.key, 25);
    });
    advancePhase(g, T, rng);
    const main = g.duel!.key;
    advancePhase(g, T, rng);
    const steps = g.lastReveal!.steps!;
    const keys = steps.flatMap((x) => (x.kind === 'duel' ? x.duels!.map((d) => d.key) : []));
    expect(keys).toHaveLength(3);
    expect(keys[2]).toBe(main);
    expect(g.phaseEndsAt! - T).toBe(steps.reduce((sum, x) => sum + x.ms, 0));
  });
});

describe('번개 승부 박자', () => {
  it('승부가 몇 건이든 물감이 칸에 떨어지고 1초는 본 뒤에 다음 승부로 넘어간다', () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const duels = Array.from({ length: n }, (_, i) => ({ key: `${i}`, teams: ['a', 'b'], winner: 'a', changed: true, names: [] }));
      const steps = buildRevealSteps({ teams: ['a', 'b'], captures: {}, duels, mainDuelKey: `${n - 1}`, flips: [], totalMs: 25000 }).filter((s) => s.kind === 'duel');
      expect(steps).toHaveLength(n);
      for (const s of steps) {
        expect(s.kind === 'duel' && s.duels).toHaveLength(1);
        expect(s.ms - duelPaintMs(s.ms)).toBeGreaterThanOrEqual(LAND_MS + 1000);
        expect(duelPaintMs(s.ms) - duelVerdictMs(s.ms)).toBeGreaterThanOrEqual(1000);
        expect(duelVerdictMs(s.ms)).toBeGreaterThanOrEqual(2000);
      }
    }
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
