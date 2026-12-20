import { expect, it } from 'vitest';
import { safeSpot } from './Brush';
const view = { top: 0, left: 0, right: 320, bottom: 568 };
it('preserves the assigned edge when clear, moves away from controls and uses the reserved slot when full', () => {
  const free = safeSpot(0, view, [])!;
  expect(free.left).toBe(274);
  expect(safeSpot(0, view, [{ ...view, left: 160 }])?.left).toBe(10);
  expect(safeSpot(0, view, [view])).toBeUndefined();
});
it('keeps the whole brush in the visual viewport above the keyboard', () => {
  const v = { ...view, top: 180, bottom: 370 };
  for (let i = 0; i < 6; i++) {
    const p = safeSpot(i, v, [])!;
    expect(p.top).toBeGreaterThanOrEqual(v.top);
    expect(p.top + 45).toBeLessThanOrEqual(v.bottom);
  }
});
it('falls back to the reserved header slot when the viewport is too narrow', () => {
  expect(safeSpot(0, { top: 0, left: 0, right: 50, bottom: 568 }, [])).toBeUndefined();
});
