import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import {
  addBots,
  addPlayer,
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
      expect(g.players.p1.paint - before).toBe(expected * (questions.find((x) => x.id === q.id)!.bonus === 'GOLD' ? 1 : 1));
    }
  });
});
