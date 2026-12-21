import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { getNeighbors } from '../shared/hexGrid.js';
import {
  addBots,
  addPlayer,
  competitionRanks,
  recomputeScores,
  resolveRound,
  setConnected,
  advancePhase,
  applyAction,
  createAtlasGame,
  projectPrivate,
  projectPublic,
  startGame,
  tick,
} from '../engine/atlasGame.js';

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

describe('color atlas game flow', () => {
  const questions = getSamplePackQuestions('science-eco');

  it('balances teams and starts on a symmetric board', () => {
    const g = createAtlasGame(questions);
    addBots(g, 14, 0);
    expect(startGame(g, 0, seeded()).ok).toBe(true);
    expect(g.teamCount).toBe(4);
    const sizes = g.teams.map((t) => Object.values(g.players).filter((p) => p.teamId === t.id).length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });

  it('runs 5 bot rounds to RESULT without throwing and never leaks ink traps publicly', () => {
    const rng = seeded(7);
    const g = createAtlasGame(questions);
    addBots(g, 23, 0);
    startGame(g, 0, rng);
    let now = 0;
    let guard = 0;
    while (g.phase !== 'RESULT' && guard++ < 5000) {
      now += 1000;
      tick(g, now, rng);
      const pub = JSON.stringify(projectPublic(g, now));
      expect(pub.includes('inkTrap')).toBe(false);
      expect(pub.includes('"paint"')).toBe(false);
    }
    expect(g.phase).toBe('RESULT');
    const pub = projectPublic(g, now);
    expect(pub.awards?.winnerTeamId).toBeTruthy();
    const totalOwned = pub.tiles.filter((t) => t.owner && !t.base).length;
    expect(totalOwned).toBeGreaterThan(0);
  });

  it('only exposes actual contest colours after resolution, without private actions', () => {
    const g = createAtlasGame(questions);
    addBots(g, 12, 0);
    startGame(g, 0, seeded());
    const tile = Object.values(g.tiles).find(t => t.terrain === 'MEADOW' && !t.isBase)!;
    const teams = g.teams.slice(0, 2).map(t => t.id);
    for (const [i, id] of teams.entries()) {
      const player = Object.values(g.players).find(p => p.teamId === id)!;
      player.paint = 20;
      player.deployment = {
        action: 'CAPTURE', tileKey: tile.key, paint: 10 + 5 * i,
        gateQuestionId: null, gateCorrect: null, updatedAt: 10,
      };
    }
    expect(projectPublic(g, 10).lastReveal).toBeNull();
    resolveRound(g, 20, seeded());
    const result = projectPublic(g, 20).lastReveal!;
    expect(result.events).toEqual([]);
    expect(result.clashes).toEqual([{ key: tile.key, teams: expect.arrayContaining(teams) }]);
    expect(g.tiles[tile.key].ownerTeamId).toBe(teams[1]);
  });

  it('rejects invalid paint and late actions', () => {
    const rng = seeded(3);
    const g = createAtlasGame(questions);
    addPlayer(g, 'p1', '지우');
    addBots(g, 5, 0);
    startGame(g, 0, rng);
    advancePhase(g, 1000, rng); // → DEPLOY
    const priv = projectPrivate(g, 'p1')!;
    const target = priv.legal.CAPTURE[0];
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: Number.NaN }, 1500).ok).toBe(false);
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 999 }, 1500).ok).toBe(false);
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 1 }, 1000 + 51_000).ok).toBe(false);
  });

  it('gate quiz cannot be rerolled by cancel and redeploy', () => {
    const rng = seeded(5);
    const g = createAtlasGame(questions);
    addPlayer(g, 'p1', '지우');
    startGame(g, 0, rng);
    g.players.p1.paint = 60;
    // 크리스탈을 출격 가능 칸으로 만든다
    const crystal = Object.values(g.tiles).find((t) => t.terrain === 'CRYSTAL')!;
        for (const n of getNeighbors(crystal.q, crystal.r)) if (g.tiles[n.key] && !g.tiles[n.key].isBase) { g.tiles[n.key].ownerTeamId = g.players.p1.teamId; break; }
    advancePhase(g, 1000, rng); // DEPLOY
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: crystal.key, action: 'CAPTURE', paint: 25 }, 1100, rng).ok).toBe(true);
    const firstQ = g.players.p1.deployment!.gateQuestionId;
    applyAction(g, 'p1', { type: 'deploy:gate', answer: '틀린답' }, 1200, rng);
    applyAction(g, 'p1', { type: 'deploy:clear' }, 1300, rng);
    applyAction(g, 'p1', { type: 'deploy:set', tileKey: crystal.key, action: 'CAPTURE', paint: 25 }, 1400, rng);
    expect(g.players.p1.deployment!.gateQuestionId).toBe(firstQ);
    expect(g.players.p1.deployment!.gateCorrect).toBe(false);
    expect(applyAction(g, 'p1', { type: 'deploy:gate', answer: 'x' }, 1500, rng).ok).toBe(false);
  });

  it('carryover cap 30 applies to disconnected players and ties share a rank', () => {
    const rng = seeded(9);
    const g = createAtlasGame(questions);
    addPlayer(g, 'p1', '지우');
    addBots(g, 5, 0);
    startGame(g, 0, rng);
    g.players.p1.paint = 80;
    setConnected(g, 'p1', false);
    for (let i = 0; i < 4; i++) advancePhase(g, 1000 * (i + 1), rng); // → 다음 라운드 CHARGE
    expect(g.round).toBe(2);
    expect(g.players.p1.paint).toBeLessThanOrEqual(30 + 30 * 3);
    expect(g.players.p1.paint).not.toBe(80);
    const ranks = competitionRanks(g);
    const totals = g.teams.map((t) => g.scores[t.id].total);
    for (const t of g.teams) for (const o of g.teams) if (g.scores[t.id].total === g.scores[o.id].total) expect(ranks[t.id]).toBe(ranks[o.id]);
    expect(totals.length).toBe(3);
  });

  it('public view has no per-second timer field (no write every second)', () => {
    const g = createAtlasGame(questions);
    addPlayer(g, 'p1', '지우');
    startGame(g, 0);
    expect(JSON.stringify(projectPublic(g, 1000))).toBe(JSON.stringify(projectPublic(g, 9000)));
  });

  it('capital is worth 80 in the fever (last) round', () => {
    const g = createAtlasGame(questions, { maxRounds: 1 });
    addPlayer(g, 'p1', '지우');
    startGame(g, 0);
    g.tiles['0,0'].ownerTeamId = g.players.p1.teamId;
    recomputeScores(g);
    expect(g.scores[g.players.p1.teamId].tilePoints).toBe(80 + 10);
  });

  it('quiz reward: medium correct gives 15, second correct adds combo 10', () => {
    const rng = seeded(1);
    const g = createAtlasGame(questions);
    addPlayer(g, 'p1', '지우');
    startGame(g, 0, rng);
    for (const expected of [15, 25]) {
      applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'medium' }, 10, rng);
      const q = projectPrivate(g, 'p1')!.question!;
      const answer = questions.find((x) => x.id === q.id)!.answer;
      const before = g.players.p1.paint;
      applyAction(g, 'p1', { type: 'quiz:answer', questionId: q.id, answer }, 20, rng);
      const gold = questions.find((x) => x.id === q.id)!.bonus === 'GOLD';
      // 황금 문제는 기본 보상만 2배 (콤보 +10은 그대로)
      expect(g.players.p1.paint - before).toBe(gold ? expected + 15 : expected);
    }
  });
});
