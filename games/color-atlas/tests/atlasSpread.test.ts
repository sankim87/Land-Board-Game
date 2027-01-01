import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import {
  SPREAD_COST, addBots, addPlayer, advancePhase, applyAction, createAtlasGame, legalTargets, projectPrivate, spreadTargets, startGame, tick,
  type AtlasState,
} from '../engine/atlasGame.js';

const seeded = (n = 7) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const T = 100_000;

/** 비밀 출격 단계. 모든 학생의 물감은 60이고 봇은 움직이지 않는다. */
function deploy() {
  const rng = seeded();
  const g = createAtlasGame(getMixedSampleQuestions());
  addPlayer(g, 'p0', '지우');
  addBots(g, 14, 0);
  startGame(g, 0, rng);
  advancePhase(g, T, rng);
  for (const p of Object.values(g.players)) {
    p.paint = 60;
    p.botNextAt = Infinity;
  }
  const me = g.players.p0;
  // 번짐 칸이 있는 초원에서 시작한다
  const main = legalTargets(g, me.teamId).CAPTURE.find((k) => g.tiles[k].terrain === 'MEADOW' && spreadTargets(g, k, me.teamId).length)!;
  const side = spreadTargets(g, main, me.teamId)[0];
  g.tiles[main].treasure = g.tiles[side].treasure = false;
  const mates = Object.values(g.players).filter((p) => p.teamId === me.teamId && p !== me);
  const rivals = Object.values(g.players).filter((p) => p.teamId !== me.teamId);
  return { g, rng, me, main, side, mates, rivals };
}
const set = (g: AtlasState, id: string, tileKey: string, paint: number, spread?: string | null) =>
  applyAction(g, id, { type: 'deploy:set', tileKey, action: 'CAPTURE', paint, spread }, T + 1);
/** 규칙 검사를 거치지 않고 다른 팀 출격을 바로 넣는다 (멀리 있는 팀도 부딪히게) */
const force = (p: AtlasState['players'][string], tileKey: string, paint: number, spread: string | null = null) => {
  p.deployment = { tileKey, action: 'CAPTURE', paint, gateQuestionId: null, gateCorrect: null, updatedAt: T, spread };
};
const resolve = (g: AtlasState, rng: () => number) => {
  advancePhase(g, T + 2, rng);
  const lightning = g.phase === 'LIGHTNING';
  if (lightning) advancePhase(g, T + 3, rng);
  return lightning;
};

describe('번짐', () => {
  it('고른 칸과 옆 빈 땅을 함께 칠하고 물감 20을 더 쓴다', () => {
    const { g, rng, me, main, side } = deploy();
    expect(set(g, 'p0', main, 25, side).ok).toBe(true);
    resolve(g, rng);
    expect(g.tiles[main].ownerTeamId).toBe(me.teamId);
    expect(g.tiles[side].ownerTeamId).toBe(me.teamId);
    expect(me.paint).toBe(60 - 25 - SPREAD_COST);
    expect(me.receipt).toMatchObject({ ok: true, paintSpent: 45, spread: { ok: true } });
    expect(me.stats).toMatchObject({ captures: 2, landCaptures: 1 });
  });

  it('물감이 모자라거나, 맞닿지 않거나, 주인이 있거나, 관문이 남은 칸은 거절한다', () => {
    const { g, me, main, side, rivals } = deploy();
    expect(set(g, 'p0', main, 41, side).ok).toBe(false);
    expect(set(g, 'p0', main, 40, side).ok).toBe(true);
    expect(set(g, 'p0', main, 10, main).ok).toBe(false);
    const far = Object.keys(g.tiles).find((k) => !legalTargets(g, me.teamId).CAPTURE.includes(k))!;
    expect(set(g, 'p0', main, 10, far).ok).toBe(false);
    g.tiles[side].terrain = 'CRYSTAL';
    expect(set(g, 'p0', main, 10, side).ok).toBe(false);
    g.tiles[side].terrain = 'MEADOW';
    g.tiles[side].ownerTeamId = rivals[0].teamId;
    expect(set(g, 'p0', main, 10, side).ok).toBe(false);
  });

  it('부딪히면 20으로 싸우고, 내 번개 정답은 번짐 칸에 붙지 않는다', () => {
    for (const [paint, wins] of [[25, false], [19, true]] as const) {
      const { g, rng, me, main, side, rivals } = deploy();
      set(g, 'p0', main, 30, side);
      force(rivals[0], side, paint);
      advancePhase(g, T + 2, rng);
      expect(g.phase).toBe('LIGHTNING');
      expect(g.duel?.key).toBe(side);
      expect(rivals[0].lightningQuestionId).not.toBeNull();
      expect(me.lightningQuestionId).toBeNull(); // 직접 고른 칸은 충돌하지 않았다
      me.lightningCorrect = true;
      advancePhase(g, T + 3, rng);
      expect(g.tiles[side].ownerTeamId === me.teamId).toBe(wins);
      expect(g.tiles[main].ownerTeamId).toBe(me.teamId);
      expect(me.receipt?.spread?.ok).toBe(wins);
    }
  });

  it('번짐끼리만 부딪히면 번개 퀴즈를 열지 않고, 첫 라운드 동점은 빈 땅으로 남는다', () => {
    const { g, rng, main, side, rivals } = deploy();
    set(g, 'p0', main, 10, side);
    const other = Object.values(g.tiles).find((t) => t.terrain === 'MEADOW' && !t.ownerTeamId && t.key !== main && t.key !== side)!;
    force(rivals[0], other.key, 10, side);
    expect(resolve(g, rng)).toBe(false);
    expect(g.tiles[side].ownerTeamId).toBeNull();
  });

  it('같은 칸에 온 팀원과는 물감과 협동 보너스를 합친다', () => {
    const { g, rng, me, main, side, mates, rivals } = deploy();
    set(g, 'p0', main, 10, side);
    force(mates[0], side, 10);
    force(rivals[0], side, 39);
    resolve(g, rng);
    expect(g.tiles[side].ownerTeamId).toBe(me.teamId); // 20 + 10 + 협동 10 = 40
    expect(me.stats.coop).toBe(0);
    expect(mates[0].stats.coop).toBe(1);
  });

  it('함정에 걸린 번짐은 20의 절반만 더 잃는다', () => {
    const { g, rng, me, main, side, rivals } = deploy();
    set(g, 'p0', main, 10, side);
    g.tiles[side].inkTrap = { teamId: rivals[0].teamId, expiresAfterRound: 2 };
    resolve(g, rng);
    expect(g.tiles[side].ownerTeamId).toBeNull();
    expect(me.paint).toBe(60 - 10 - 20 - 10);
  });

  it('부자 상점에서 물감을 써도 번짐 값은 남는다', () => {
    const { g, me, main, side, rivals } = deploy();
    set(g, 'p0', main, 40, side);
    expect(applyAction(g, 'p0', { type: 'rich:scout', teamId: rivals[0].teamId }, T + 1).ok).toBe(true);
    expect(me.deployment).toMatchObject({ paint: 10, spread: side });
  });

  it('물감 폭탄은 번짐 칸을 건너뛰어 협동 보너스가 거저 붙지 않는다', () => {
    const { g, rng, me, main, side } = deploy();
    g.bags[me.teamId] = [{ kind: 'BOMB' }];
    expect(applyAction(g, 'p0', { type: 'deploy:set', tileKey: main, action: 'CAPTURE', paint: 10, card: 'BOMB', spread: side }, T + 1).ok).toBe(true);
    resolve(g, rng);
    const power = g.lastReveal!.events.find((e) => e.tileKey === side)!.contenders[0].power;
    expect(power).toBe(SPREAD_COST);
  });

  it('두 칸이 다른 장면에 나오면 늦은 장면까지 영수증을 감춘다', () => {
    const { g, rng, main, side, rivals } = deploy();
    set(g, 'p0', main, 30, side);
    force(rivals[0], main, 10); // 고른 칸은 대결(앞 장면), 번짐 칸은 우리 팀 장면(뒤)
    resolve(g, rng);
    const steps = g.lastReveal!.steps!;
    const duelAt = steps.findIndex((s) => s.kind === 'duel');
    const teamAt = steps.findIndex((s) => s.kind === 'team' && s.captures?.some((c) => c.key === side));
    expect(teamAt).toBeGreaterThan(duelAt);
    g.revealStep = teamAt - 1;
    expect(projectPrivate(g, 'p0')!.receipt).toBeNull();
    g.revealStep = teamAt;
    expect(projectPrivate(g, 'p0')!.receipt?.spread?.ok).toBe(true);
  });

  it('학생 폰에는 번질 수 있는 칸을 비밀 출격 때만 보낸다', () => {
    const { g, rng, main, side } = deploy();
    expect(projectPrivate(g, 'p0')!.spreadTargets[main]).toContain(side);
    resolve(g, rng);
    expect(projectPrivate(g, 'p0')!.spreadTargets).toEqual({});
  });

  it('봇 경기가 끝까지 가고 봇도 번짐을 쓴다', () => {
    const rng = seeded(11);
    const g = createAtlasGame(getMixedSampleQuestions());
    addBots(g, 26, 0);
    startGame(g, 0, rng);
    let used = 0;
    for (let now = 0; g.phase !== 'RESULT' && now < 3_000_000; now += 1000) {
      const before = g.phase;
      tick(g, now, rng);
      if (before === 'DEPLOY' && g.phase !== 'DEPLOY') used += Object.values(g.players).filter((p) => p.deployment?.spread).length;
      expect(Object.values(g.players).every((p) => Number.isInteger(p.paint) && p.paint >= 0)).toBe(true);
    }
    expect(g.phase).toBe('RESULT');
    expect(used).toBeGreaterThan(5);
  });
});
