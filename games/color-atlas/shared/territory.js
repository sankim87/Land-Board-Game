// 영토 모양 계산 (보기 전용). 같은 주인과 닿은 변은 잇고, 나머지 변에는 국경을 세운다.
import { HEX_DIRS, hexKey } from './hexGrid.js';

/**
 * 칸 하나의 여섯 변을 나눈다. 번호는 HEX_DIRS 순서다.
 * @param {number} q
 * @param {number} r
 * @param {string} owner 이 칸의 주인
 * @param {(key: string) => string | null | undefined} ownerAt 칸의 주인. 빈 땅·호수·바다는 null이나 undefined
 * @returns {{ border: number[], join: number[] }}
 */
export function territoryEdges(q, r, owner, ownerAt) {
  /** @type {number[]} */
  const border = [];
  /** @type {number[]} */
  const join = [];
  HEX_DIRS.forEach(([dq, dr], d) => (ownerAt(hexKey(q + dq, r + dr)) === owner ? join : border).push(d));
  return { border, join };
}
