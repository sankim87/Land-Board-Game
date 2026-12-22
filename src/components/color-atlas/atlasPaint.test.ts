import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLIGHT_MS, THROW_WAIT_MS, revealDelay } from './atlasRevealTiming.js';
import { paintCapGeometry } from './atlasPaintMeshes.js';
import { createFxGovernor, paintFxButton } from './atlasPaintFx.js';
import { PaintSplash } from './atlasSplash.js';

describe('물감 던지기 박자', () => {
  it('어느 칸이든 포위 칸을 뒤집기 전에 물감이 도착한다', () => {
    for (const contested of [false, true]) {
      const flipAt = (contested ? THROW_WAIT_MS.contested : THROW_WAIT_MS.plain) + FLIGHT_MS + 650; // AtlasHost의 beat 1
      for (let q = -5; q <= 5; q++) for (let r = -5; r <= 5; r++) expect(revealDelay(`${q},${r}`, contested) + FLIGHT_MS).toBeLessThan(flipAt);
    }
  });
});

describe('물감 덮개', () => {
  it('흘러내린 물감이 옆 칸(중심 거리 √3)으로 넘어가지 않는다', () => {
    for (const seed of [1, 2, 3]) {
      const pos = paintCapGeometry(0.97, seed).attributes.position;
      for (let i = 0; i < pos.count; i++) {
        for (let d = 0; d < 6; d++) {
          const a = (d * Math.PI) / 3;
          expect(pos.getX(i) * Math.cos(a) + pos.getZ(i) * Math.sin(a)).toBeLessThan(Math.sqrt(3) / 2);
        }
      }
    }
  });
});

describe('느린 기기에서 붓 필터 낮추기', () => {
  it('화면 간격의 가운데 값이 기준보다 길 때만 낮춘다', () => {
    const g = createFxGovernor(48);
    const feed = (ms: number) => Array.from({ length: 45 }, () => g.push(ms)).some(Boolean);
    expect(feed(17)).toBe(false);
    expect(feed(70)).toBe(true);
    expect(feed(5000)).toBe(false); // 다른 탭에 다녀온 구간은 세지 않는다
  });

  it('버튼은 실제로 적용된 단계를 보여 준다', () => {
    const g = createFxGovernor();
    let level = 2;
    const seen = [paintFxButton(level, true)];
    for (let i = 0; i < 90; i += 1) {
      if (g.push(60)) {
        level -= 1;
        seen.push(paintFxButton(level, true));
      }
    }
    expect(level).toBe(0);
    expect(seen.map((b) => b.on)).toEqual([true, true, false]);
    expect(new Set(seen.map((b) => b.title)).size).toBe(3);
    expect(paintFxButton(0, true).title).not.toBe(paintFxButton(0, false).title);
  });
});

describe('물감 방울', () => {
  it('터진 뒤 시간이 지나면 모두 사라진다', () => {
    // 얼룩 그림은 캔버스가 필요하므로 최소한의 대역을 쓴다
    const pen = new Proxy({}, { get: () => () => undefined, set: () => true });
    (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => pen }) };
    const splash = new PaintSplash(() => 0.3, null);
    let landed = 0;
    splash.throwBlob(new THREE.Vector3(3, 1, 0), new THREE.Vector3(0, 0.4, 0), '#ff0000', 0, 0, () => {
      landed += 1;
      splash.burst(new THREE.Vector3(0, 0.4, 0), '#ff0000', 40);
    });
    for (let t = 0; t <= 9000; t += 50) splash.step(t, 0.05);
    expect(landed).toBe(1);
    expect(splash.active).toBe(false);
  });
});
