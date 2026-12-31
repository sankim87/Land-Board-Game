import { describe, expect, it } from 'vitest';
import type { DuelSide } from '../../../games/color-atlas/engine/revealStage.js';
import { duelTug, tugFloor, verdictShares } from './duelTug.js';

const side = (teamId: string, bet: number, coop = 0, quiz = 0): DuelSide => ({ teamId, bet, coop, quiz, power: bet + coop + quiz, members: 1 });

describe('번개 승부 색 밀기', () => {
  it('팀 수와 상관없이 폭의 합은 1이고, 이름이 들어갈 폭은 늘 남는다', () => {
    for (const sides of [[side('a', 90, 20, 20), side('b', 5)], [side('a', 20), side('b', 0), side('c', 70)], ['a', 'b', 'c', 'd', 'e'].map((id, i) => side(id, i * 20))]) {
      for (const winner of [-1, 0, sides.length - 1]) {
        for (const b of duelTug(sides, winner)) {
          expect(b.shares.reduce((x, y) => x + y, 0)).toBeCloseTo(1);
          expect(Math.min(...b.shares)).toBeGreaterThanOrEqual(tugFloor(sides.length) - 1e-9);
        }
      }
    }
  });

  it('두 팀의 경계는 박자마다 방향을 바꾸고, 마지막에는 질 팀이 민다', () => {
    const b = duelTug([side('a', 30, 10), side('b', 35, 0, 20)], 1).map((x) => x.shares[0]);
    const moves = b.map((v, i) => Math.sign(v - (i ? b[i - 1] : 0.5)));
    expect(moves.filter((m, i) => i && m !== moves[i - 1]).length).toBeGreaterThanOrEqual(4);
    expect(b.at(-1)!).toBeGreaterThan(b.at(-2)!);
  });

  it('전투력을 다 더하면 센 팀의 색이 더 넓고, 발표 때는 이긴 팀만 남는다', () => {
    const full = duelTug([side('a', 30, 10), side('b', 35, 0, 20)], 1).find((x) => x.added === 3)!;
    expect(full.shares[1]).toBeGreaterThan(full.shares[0]);
    expect(verdictShares(3, 1)).toEqual([0, 1, 0]);
    expect(verdictShares(2, -1)).toEqual([0.5, 0.5]);
  });
});
