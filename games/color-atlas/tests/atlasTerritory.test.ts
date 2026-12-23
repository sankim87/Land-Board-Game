import { describe, expect, it } from 'vitest';
import { HEX_DIRS, hexKey } from '../shared/hexGrid.js';
import { territoryEdges } from '../shared/territory.js';

const lookup = (owners: Record<string, string | null>) => (key: string) => owners[key];

describe('국경 띠를 세울 변', () => {
  it('외딴 칸은 여섯 변 모두 국경이다', () => {
    expect(territoryEdges(0, 0, 'coral', lookup({ '0,0': 'coral' }))).toEqual({ border: [0, 1, 2, 3, 4, 5], join: [] });
  });

  it('같은 팀과 닿은 변만 잇고, 빈 땅과 다른 팀 쪽에는 국경을 둔다', () => {
    const at = lookup({ '0,0': 'coral', '1,0': 'coral', '1,-1': 'gold', '0,-1': null });
    expect(territoryEdges(0, 0, 'coral', at)).toEqual({ border: [1, 2, 3, 4, 5], join: [0] });
  });

  it('맞닿은 두 칸은 서로 마주 보는 변을 똑같이 판단한다', () => {
    const owners: Record<string, string> = { '0,0': 'violet', '1,0': 'violet', '0,1': 'cobalt', '1,-1': 'violet', '-1,0': 'gold' };
    const at = lookup(owners);
    for (const [key, owner] of Object.entries(owners)) {
      const [q, r] = key.split(',').map(Number);
      const mine = territoryEdges(q, r, owner, at);
      HEX_DIRS.forEach(([dq, dr], d) => {
        const other = hexKey(q + dq, r + dr);
        if (!owners[other]) return;
        const theirs = territoryEdges(q + dq, r + dr, owners[other], at);
        expect(theirs.join.includes((d + 3) % 6)).toBe(mine.join.includes(d));
      });
    }
  });
});
