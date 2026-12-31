// ============================================================================
// 번개 승부의 색 밀기: 팀 색이 화면을 얼마나 차지하는지 박자마다 정한다.
// 전투력이 더해질 때는 실제 비율로 서고, 그 사이에는 번갈아 밀고 밀린다. 승자 발표 때 이긴 팀 색이 화면을 덮는다.
// ============================================================================
import type { DuelSide } from '../../../games/color-atlas/engine/revealStage.js';

export interface TugBeat {
  /** 승자 발표 시각에 대한 비율 (0~1) */
  at: number;
  /** 지금까지 더한 전투력 덩어리 수 (물감 → 협동 → 번개 정답) */
  added: number;
  /** 팀마다 차지하는 폭. 합은 1이다. */
  shares: number[];
}
/** 덩어리를 더하는 박자 사이마다 한 팀이 크게 밀어 본다. */
const BEATS: Array<{ at: number; added: number; push: boolean }> = [
  { at: 0.12, added: 0, push: true },
  { at: 0.26, added: 1, push: false },
  { at: 0.37, added: 1, push: true },
  { at: 0.48, added: 2, push: false },
  { at: 0.59, added: 2, push: true },
  { at: 0.7, added: 3, push: false },
  { at: 0.84, added: 3, push: true },
];
/** 물감을 적게 걸어도 색이 한 번에 쏠리지 않게 더해 두는 값 */
const BASE = 15;
const PUSH = 5;
/** 팀 이름과 전투력이 들어갈 만큼은 늘 남긴다 (똑같이 나눈 폭에 대한 비율) */
export const tugFloor = (n: number) => (n > 3 ? 0.78 : 0.56) / n;

export const evenShares = (n: number): number[] => Array.from({ length: n }, () => 1 / n);

function toShares(weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const floor = tugFloor(weights.length);
  return weights.map((w) => floor + (1 - floor * weights.length) * (w / sum));
}

export function duelTug(sides: DuelSide[], winnerAt: number): TugBeat[] {
  const n = sides.length;
  let turn = 0;
  return BEATS.map(({ at, added, push }, i) => {
    const weights = sides.map((x) => BASE + [x.bet, x.coop, x.quiz].slice(0, added).reduce((a, b) => a + b, 0));
    if (push) {
      // 마지막에는 질 팀이 한 번 더 밀어붙인다. 바로 뒤에 이긴 팀 색이 화면을 덮는다.
      const last = i === BEATS.length - 1;
      const who = last && winnerAt >= 0 ? (winnerAt + 1) % n : turn % n;
      turn += 1;
      weights[who] *= PUSH;
    }
    return { at, added, shares: toShares(weights) };
  });
}

/** 승자를 발표한 뒤의 폭. 승자가 없으면 똑같이 나눈 채로 멈춘다. */
export const verdictShares = (n: number, winnerAt: number): number[] =>
  winnerAt < 0 ? evenShares(n) : Array.from({ length: n }, (_, i) => (i === winnerAt ? 1 : 0));
