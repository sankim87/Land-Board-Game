import { describe, expect, it } from 'vitest';
import { generateAtlasBoard } from '../../../games/color-atlas/shared/hexGrid.js';
import { computeBiomes, HEX_DIRS, riverPiece, type BiomeInfo } from './atlasBiomes.js';

function board(radius: number, lakes: string[]) {
  const tiles = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) {
      const key = `${q},${r}`;
      if (lakes.includes(key)) continue;
      tiles.push({ key, q, r, terrain: key === '0,0' ? 'CAPITAL' : 'MEADOW', base: key === '3,0' });
    }
  }
  return tiles;
}

describe('atlasBiomes', () => {
  const lakes = ['1,-2', '-2,1'];
  const tiles = board(3, lakes);
  const map = computeBiomes(tiles, lakes);

  it('같은 지도는 같은 풍경', () => {
    expect([...computeBiomes(tiles, lakes)]).toEqual([...map]);
  });

  it('초원 칸만 풍경을 받고, 세 풍경이 모두 나온다', () => {
    expect(map.has('0,0')).toBe(false);
    expect(map.has('3,0')).toBe(false);
    const kinds = new Set([...map.values()].map((b) => b.biome));
    expect(kinds).toEqual(new Set(['PLAINS', 'FOREST', 'HIGHLAND']));
  });

  it('강은 산지 샘에서 시작해 물(호수·바다)로 빠진다', () => {
    const have = new Set(tiles.map((t) => t.key));
    const springs = [...map.entries()].filter(([, b]) => b.spring);
    expect(springs.length).toBeGreaterThan(0);
    for (const [, b] of springs) expect(b.biome).toBe('HIGHLAND');
    const mouths = [...map.entries()].filter(([, b]) => b.mouth >= 0);
    expect(mouths.length).toBe(springs.length);
    for (const [key, b] of mouths) {
      const [q, r] = key.split(',').map(Number);
      const [dq, dr] = HEX_DIRS[b.mouth];
      const k = `${q + dq},${r + dr}`;
      expect(lakes.includes(k) || !have.has(k)).toBe(true);
    }
  });

  it('강 조각: 어떤 두 변 조합도 미리 만든 4종 중 하나를 돌려서 맞춘다', () => {
    const base: BiomeInfo = { biome: 'PLAINS', jitter: 0, river: [], spring: false, mouth: -1 };
    const canon = { straight: 0, bend: 1, sharp: 2 } as const;
    for (let a = 0; a < 6; a++) {
      const sp = riverPiece({ ...base, river: [a] })!;
      expect(sp.kind).toBe('spring');
      expect((3 + sp.rot) % 6).toBe(a);
      for (let b = 0; b < 6; b++) {
        if (a === b) continue;
        const p = riverPiece({ ...base, river: [a, b] })!;
        const got = [(3 + p.rot) % 6, (canon[p.kind as keyof typeof canon] + p.rot) % 6].sort();
        expect(got).toEqual([a, b].sort());
      }
    }
  });

  it('기존 강 옆 칸을 피해 돌아가는 두 번째 강도 만든다 (PR #24 리뷰 재현: 시드 281)', () => {
    let seed = 281;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const b = generateAtlasBoard(16, { teamCount: 3, rng });
    const tiles = [...b.tiles.values()].map((t: { key: string; q: number; r: number; terrain: string; isBase: boolean }) => ({
      key: t.key,
      q: t.q,
      r: t.r,
      terrain: t.terrain,
      base: t.isBase,
    }));
    const m = computeBiomes(tiles, b.layout.lakes);
    const springs = [...m.entries()].filter(([, v]) => v.spring).map(([k]) => k).sort();
    expect(springs).toEqual(['-2,0', '0,-3']);
  });
});
