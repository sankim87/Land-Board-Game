import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { roundHexRadius, shoreline } from './atlasIslandBody.js';
import { LAND_COLOR, landGeometry, tileGeometry, tileProps, type TileLook } from './atlasTileMeshes.js';
import { TEAM_3D_COLOR } from './AtlasIsland3D.js';

const tile = (over: Partial<TileLook>): TileLook => ({ q: 1, r: 0, kind: 'FOREST', height: 0.32, owned: false, bare: false, jitter: 0.4, ...over });
const saturation = (hex: string) => {
  const c = new THREE.Color(hex);
  c.convertLinearToSRGB();
  return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
};

describe('섬 물가', () => {
  it('판 크기가 달라져도 게임 칸이 둑에 닿지 않는다', () => {
    for (const R of [2, 3, 4, 5, 6]) {
      const { inner, outer } = shoreline(R);
      expect(outer).toBeGreaterThan(inner);
      for (let q = -R; q <= R; q++) {
        for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) {
          for (let i = 0; i < 6; i++) {
            const x = Math.sqrt(3) * (q + r / 2) + Math.sin((i * Math.PI) / 3);
            const z = 1.5 * r + Math.cos((i * Math.PI) / 3);
            expect(Math.hypot(x, z)).toBeLessThan(roundHexRadius(Math.atan2(z, x), inner) - 0.2);
          }
        }
      }
    }
  });
});

describe('게임 칸 모양', () => {
  it('땅은 칸 밖으로 나가지 않고 윗면이 위를 본다', () => {
    const geo = landGeometry('PLAINS', 0.97, 0.28, -0.42);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      expect(Math.hypot(pos.getX(i), pos.getZ(i))).toBeLessThanOrEqual(0.97 + 1e-6);
      expect(nrm.getY(i)).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('소품은 모든 풍경에서 땅과 한 덩어리로 합쳐진다', () => {
    for (const kind of ['FOREST', 'HIGHLAND', 'PLAINS']) {
      const look = tile({ kind, jitter: 0.1 });
      expect(tileGeometry(look, 0.97, -0.42).getAttribute('position').count).toBeGreaterThan(landGeometry(kind, 0.97, 0.32, -0.42).getAttribute('position').count);
    }
  });

  it('강과 보물 상자 칸은 비우고, 팀이 칠한 칸은 소품을 줄인다', () => {
    expect(tileProps(tile({ bare: true }))).toHaveLength(0);
    for (const kind of ['FOREST', 'HIGHLAND']) expect(tileProps(tile({ kind, owned: true })).length).toBeLessThan(tileProps(tile({ kind })).length);
  });

  it('빈 땅은 어느 팀 물감보다 훨씬 연하다', () => {
    const land = Math.max(...Object.values(LAND_COLOR).map((c) => saturation(c.top)));
    const team = Math.min(...Object.values(TEAM_3D_COLOR).map((c) => saturation(c.top)));
    expect(land).toBeLessThan(team * 0.5);
  });
});
