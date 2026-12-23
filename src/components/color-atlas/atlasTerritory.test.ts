import { describe, expect, it } from 'vitest';
import { borderGeometry, QUIET_LAND, quietHex, quietRgb } from './atlasTerritory.js';

const chroma = (c: number[]) => Math.max(...c) - Math.min(...c);

describe('칠하지 않은 땅 가라앉히기', () => {
  it('채도를 크게 줄이고 밝은 쪽으로 옮긴다', () => {
    const grass = [0.55, 0.79, 0.27];
    const quiet = quietRgb(grass[0], grass[1], grass[2], QUIET_LAND);
    expect(chroma(quiet)).toBeLessThan(chroma(grass) * 0.3);
    expect(Math.min(...quiet)).toBeGreaterThan(Math.min(...grass));
  });

  it('여섯 자리 색 코드를 돌려준다', () => {
    expect(quietHex('#000000', QUIET_LAND)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('국경 띠 모양', () => {
  const points = (sides: number[]) => {
    const p = borderGeometry(sides, 1, 0, 0.2, 0, 0.1).getAttribute('position');
    return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]);
  };

  it('띠는 칸 밖으로 나가지 않는다', () => {
    for (const [x, , z] of points([0, 1, 2, 3, 4, 5])) expect(Math.hypot(x, z)).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('변 0의 띠는 이웃 [1, 0]이 있는 +x 쪽에 선다', () => {
    for (const [x] of points([0])) expect(x).toBeGreaterThan(0.6);
  });

  it('같은 팀의 이웃 칸과 띠 끝이 만난다', () => {
    // 칸 A(0,0)와 B(1,0)가 같은 팀이고 둘 다 [1,-1]·[0,-1] 쪽이 국경일 때, 맞닿은 변 위의 끝점이 같아야 한다
    const shift = Math.sqrt(3);
    const near = (list: number[][], x: number) => list.filter((p) => Math.abs(p[0] - x) < 1e-6).map((p) => p[2].toFixed(4)).sort();
    const a = near(points([1, 2]), shift / 2);
    const b = near(points([1, 2]).map(([x, y, z]) => [x + shift, y, z]), shift / 2);
    expect(new Set(a)).toEqual(new Set(b));
    expect(a.length).toBeGreaterThan(0);
  });
});
