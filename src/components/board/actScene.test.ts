import { describe, expect, it } from 'vitest';
import { relayMap } from '@junction/shared/relayMap';
import { planRoute, type TurnAct } from '@junction/shared/relayTurns';
import { actPlace, actStatus } from './actScene';

const { map } = relayMap('10x10');
const id = (code: string) => Object.values(map.stations).find((s) => s.code === code)!.id;
const [a, b] = planRoute(map, id('B2'), [], id('E2'))!;
const act: TurnAct = {
  team: 't',
  from: id('B2'),
  goal: id('E2'),
  start: 4,
  len: 9,
  fuel: 5,
  distance: 3,
  steps: [
    { kind: 'move', edge: a, at: 2, dur: 1 },
    { kind: 'break', edge: b, owners: ['u'], lost: 5, at: 3, dur: 1 },
    { kind: 'move', edge: b, at: 4, dur: 1 },
  ],
};
describe('관람 장면', () => {
  it('상황판은 움직인 칸과 돌파 값을 때맞춰 뺀다', () => {
    expect(actStatus(act, 1)).toMatchObject({ done: 0, fuel: 5, phase: 'intro' });
    expect(actStatus(act, 3)).toMatchObject({ done: 1, fuel: 4, phase: 'run' });
    expect(actStatus(act, 3.5)).toMatchObject({ done: 1, fuel: 2 });
    expect(actStatus(act, 5)).toMatchObject({ done: 2, fuel: 1, phase: 'end' });
  });
  it('열차는 바리케이드 앞에서 멈췄다가 그 자리에서 이어 달린다', () => {
    expect(actPlace(map, act, 2.5)).toEqual({ from: id('B2'), to: id('C2'), part: 0.5 });
    const held = actPlace(map, act, 3.99);
    expect(held).toMatchObject({ from: id('C2'), to: id('D2') });
    expect(actPlace(map, act, 4).part).toBeCloseTo(held.part);
    expect(actPlace(map, act, 9)).toEqual({ from: id('D2'), to: id('D2'), part: 0 });
  });
  it('석탄이 없어 출발하지 못한 장면도 결과까지 간다', () => {
    const none = { ...act, fuel: 0, steps: [] };
    expect(actStatus(none, 0.5).phase).toBe('intro');
    expect(actStatus(none, 1.5)).toMatchObject({ phase: 'end', done: 0 });
    expect(actPlace(map, none, 3)).toEqual({ from: id('B2'), to: id('B2'), part: 0 });
  });
});
