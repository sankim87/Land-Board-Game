// 지원 물감: 인원이 적은 팀에 부족한 1명당 60을 매 라운드 시작 때 나눠 준다
import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import {
  SUPPORT_PAINT_PER_MISSING,
  addPlayer,
  advancePhase,
  createAtlasGame,
  normalize,
  projectPrivate,
  projectPublic,
  setConnected,
  startGame,
  type AtlasState,
} from '../engine/atlasGame.js';

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}
let rng = seeded();
function game(n: number) {
  rng = seeded();
  const g = createAtlasGame(getSamplePackQuestions('science-eco'));
  for (let i = 0; i < n; i++) addPlayer(g, `p${i}`, `학생${i}`);
  startGame(g, 0, rng);
  return g;
}
const members = (g: AtlasState, teamId: string) => Object.values(g.players).filter((p) => p.teamId === teamId);
const smallest = (g: AtlasState) => g.teams.slice().sort((a, b) => members(g, a.id).length - members(g, b.id).length)[0].id;
/** 리빌 단계로 옮긴 뒤 다음 라운드를 시작한다 */
function nextRound(g: AtlasState, now: number) {
  g.phase = 'REVEAL';
  advancePhase(g, now, rng);
}

describe('지원 물감', () => {
  it('인원이 같으면 주지 않는다', () => {
    const g = game(12);
    expect(g.lastSupport).toBeNull();
    expect(Object.values(g.players).every((p) => p.paint === 0)).toBe(true);
    expect(projectPublic(g, 0).lastSupport).toBeNull();
    expect(projectPrivate(g, 'p0')!.support).toBeNull();
  });

  it('15명(4·4·4·3)이면 3명 팀만 1라운드부터 20씩 받고, 번 물감 기록은 그대로다', () => {
    const g = game(15);
    const id = smallest(g);
    expect(members(g, id)).toHaveLength(3);
    for (const p of Object.values(g.players)) {
      expect(p.paint).toBe(p.teamId === id ? 20 : 0);
      expect(p.paintEarned).toBe(0);
    }
    expect(projectPublic(g, 0).lastSupport).toEqual({ round: 1, teams: [{ teamId: id, missing: 1, total: SUPPORT_PAINT_PER_MISSING }] });
    expect(projectPrivate(g, members(g, id)[0].id)!.support).toEqual({ missing: 1, amount: 20 });
  });

  it('다음 라운드에는 이월 상한 30을 적용한 뒤 더한다', () => {
    const g = game(15);
    const id = smallest(g);
    for (const p of Object.values(g.players)) p.paint = 100;
    nextRound(g, 1000);
    expect(g.round).toBe(2);
    for (const p of Object.values(g.players)) expect(p.paint).toBe(p.teamId === id ? 50 : 30);
  });

  it('이탈한 학생은 인원에서 빼고 지원 물감도 받지 않으며, 돌아오면 다음 라운드부터 멈춘다', () => {
    const g = game(12);
    const id = g.teams[0].id;
    const [gone, ...rest] = members(g, id);
    setConnected(g, gone.id, false);
    nextRound(g, 1000);
    expect(rest.map((p) => p.paint)).toEqual([30, 30]);
    expect(gone.paint).toBe(0);
    expect(projectPrivate(g, gone.id)!.support).toBeNull();
    setConnected(g, gone.id, true);
    nextRound(g, 2000);
    expect(g.lastSupport).toBeNull();
  });

  it('나누어떨어지지 않아도 팀 합계는 정확히 60 × 부족 인원이다', () => {
    const g = game(35); // 7명 팀 5개
    const id = g.teams[0].id;
    // 다른 팀에 1명을 더해 7명 팀들이 1명씩 부족하게 만든다
    const extra = addPlayer(g, 'late', '늦은 학생');
    extra.teamId = g.teams[1].id;
    nextRound(g, 1000);
    const shares = members(g, id).map((p) => p.paint);
    expect(shares).toHaveLength(7);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(60);
    expect(Math.max(...shares) - Math.min(...shares)).toBe(1);
  });

  it('모두 나간 팀이 있어도 멈추지 않고, 옛 저장본도 불러온다', () => {
    const g = game(6);
    for (const p of members(g, g.teams[0].id)) setConnected(g, p.id, false);
    nextRound(g, 1000);
    expect(g.lastSupport).toBeNull();
    delete (g as Partial<AtlasState>).lastSupport;
    expect(normalize(g).lastSupport).toBeNull();
  });
});
