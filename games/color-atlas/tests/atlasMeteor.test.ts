import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import {
  addBots, addPlayer, advancePhase, createAtlasGame, legalTargets, projectPublic, setMaxRounds, setMeteorOn, spreadTargets, startGame, tick,
  type AtlasState,
} from '../engine/atlasGame.js';
import { BIT_POINTS, METEOR_SPOTS, METEOR_SPOT_TILES, STAR_POINTS, meteorGoal, meteorRound } from '../engine/meteor.js';

const seeded = (n = 7) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
const T = 100_000;

function game(opts: { maxRounds?: number; meteor?: boolean; seed?: number } = {}) {
  const rng = seeded(opts.seed);
  const g = createAtlasGame(getMixedSampleQuestions(), opts);
  addPlayer(g, 'p0', '지우');
  addBots(g, 14, 0);
  startGame(g, 0, rng);
  for (const p of Object.values(g.players)) p.botNextAt = Infinity;
  return { g, rng };
}
/** 충전 단계에서 다음 라운드 충전 단계까지 넘긴다. solved는 이번 라운드 학급 정답 수. */
function round(g: AtlasState, rng: () => number, solved = 40) {
  g.roundSolved = solved;
  toReveal(g, rng);
  advancePhase(g, T, rng);
}
function toReveal(g: AtlasState, rng: () => number) {
  while (g.phase !== 'REVEAL') advancePhase(g, T, rng);
}
const alarm = (opts: Parameters<typeof game>[0] = {}) => {
  const x = game(opts);
  while (x.g.round < 3) round(x.g, x.rng);
  return x;
};
const meteorStep = (g: AtlasState) => {
  const i = g.lastReveal!.steps!.findIndex((s) => s.kind === 'meteor');
  const step = g.lastReveal!.steps![i];
  return { i, meteor: step?.kind === 'meteor' ? step.meteor! : null };
};
const owned = (g: AtlasState) => Object.fromEntries(Object.values(g.tiles).map((t) => [t.key, t.ownerTeamId]));

describe('운석 경보', () => {
  it('3라운드 충전에 한 번 울리고, 겹치지 않는 그림자 3곳과 직전 정답 수의 90% 목표를 알린다', () => {
    const { g } = alarm();
    const m = projectPublic(g, T).meteor!;
    expect(m).toMatchObject({ round: 3, goal: 36, solved: 0, broken: false, star: null });
    expect(m.spots.map((x) => x.length)).toEqual(Array(METEOR_SPOTS).fill(METEOR_SPOT_TILES));
    const keys = m.spots.flat();
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.some((k) => g.tiles[k].isBase)).toBe(false);
  });

  it('목표는 적어도 한 명에 한 문제다', () => {
    expect(meteorGoal(0, 15)).toBe(15);
    expect(meteorGoal(60, 15)).toBe(54);
  });

  it('3라운드 게임은 2라운드에 울린다', () => {
    expect([3, 4, 5, 12].map(meteorRound)).toEqual([2, 3, 3, 3]);
    const { g, rng } = game({ maxRounds: 3 });
    round(g, rng);
    expect(projectPublic(g, T).meteor?.round).toBe(2);
  });

  it('교사가 끄면 울리지 않고, 시작한 뒤에는 바꿀 수 없다', () => {
    const { g } = alarm({ meteor: false });
    expect(projectPublic(g, T).meteor).toBeNull();
    expect(setMeteorOn(g, true).ok).toBe(false);
    const lobby = createAtlasGame(getMixedSampleQuestions());
    expect(lobby.meteorOn).toBe(true);
    expect(setMeteorOn(lobby, false).ok).toBe(true);
    expect(projectPublic(lobby, T).meteorOn).toBe(false);
  });

  it('못 막으면 그림자 1곳만 빈 땅이 되고 점수와 다음 순위에 바로 반영된다', () => {
    const { g, rng } = alarm();
    const [a, b] = g.teams;
    for (const k of g.meteor!.spots.flat()) g.tiles[k].ownerTeamId = a.id;
    g.tiles[g.meteor!.spots[0][0]].shield = { teamId: a.id, expiresAfterRound: 9 };
    const before = owned(g);
    g.roundSolved = g.meteor!.goal - 1;
    toReveal(g, rng);
    const { meteor } = meteorStep(g);
    expect(meteor?.act).toBe('HIT');
    expect(g.meteor!.spots).toContainEqual(meteor!.keys);
    const after = owned(g);
    expect(Object.keys(after).filter((k) => after[k] !== before[k]).sort()).toEqual(meteor!.keys.slice().sort());
    for (const k of meteor!.keys) expect(g.tiles[k]).toMatchObject({ ownerTeamId: null, shield: null });
    expect(g.scores[a.id].tiles).toBe(Object.values(after).filter((o) => o === a.id).length);
    expect(g.scores[b.id].starBonus).toBe(0);
  });

  it('이미 점령됐던 크리스탈 산맥과 황금 수도가 빈 땅이 돼도 번질 수 없다', () => {
    const { g } = game();
    const near = (a: string, b: string) => {
      const [x, y] = [g.tiles[a], g.tiles[b]];
      return Math.max(Math.abs(x.q - y.q), Math.abs(x.r - y.r), Math.abs(x.q + x.r - y.q - y.r)) === 1;
    };
    const team = g.teams[0].id;
    const keys = Object.keys(g.tiles).filter((k) => !g.tiles[k].isBase);
    const spreads = (terrain: string) => {
      const target = keys.find((k) => g.tiles[k].terrain === terrain)!;
      const main = keys.find((k) => near(k, target))!;
      const ours = keys.find((k) => k !== main && near(k, target))!;
      g.tiles[ours].ownerTeamId = team;
      Object.assign(g.tiles[target], { ownerTeamId: null, firstCaptured: true });
      expect(legalTargets(g, team).CAPTURE).toContain(target);
      return spreadTargets(g, main, team).includes(target);
    };
    expect(spreads('CRYSTAL')).toBe(false);
    expect(spreads('CAPITAL')).toBe(false);
    expect(spreads('MEADOW')).toBe(true);
  });

  it('운석 장면 전에는 떨어진 자리를 어디에도 알리지 않는다', () => {
    const { g, rng } = alarm();
    const team = g.teams[0].id;
    for (const k of g.meteor!.spots.flat()) g.tiles[k].ownerTeamId = team;
    g.roundSolved = 0;
    toReveal(g, rng);
    const { i, meteor } = meteorStep(g);
    g.revealStep = i - 1;
    const early = projectPublic(g, T);
    expect(early.meteor!.spots).toHaveLength(METEOR_SPOTS);
    expect(early.lastReveal!.steps![i]).toEqual({ kind: 'meteor', ms: g.lastReveal!.steps![i].ms });
    expect(early.tiles.filter((t) => meteor!.keys.includes(t.key)).every((t) => t.owner === team)).toBe(true);
    expect(JSON.stringify(early.log)).not.toContain('떨어져');
    g.revealStep = i;
    const now = projectPublic(g, T);
    expect(now.tiles.filter((t) => meteor!.keys.includes(t.key)).every((t) => t.owner === null)).toBe(true);
    g.revealStep = i + 1;
    expect(projectPublic(g, T).meteor!.spots).toEqual([]);
  });

  it('막으면 땅은 그대로고 별조각이 떨어지며, 다음 라운드 끝에 가진 팀이 30점을 받는다', () => {
    const { g, rng } = alarm();
    const before = owned(g);
    g.roundSolved = g.meteor!.goal;
    expect(projectPublic(g, T).meteor).toMatchObject({ broken: true, spots: [] });
    toReveal(g, rng);
    const { i, meteor } = meteorStep(g);
    expect(meteor?.act).toBe('STAR');
    expect(owned(g)).toEqual(before);
    const star = g.meteor!.star!;
    expect(g.tiles[star].isBase).toBe(false);
    expect(projectPublic(g, T).meteor!.star).toBeNull();
    g.revealStep = i;
    expect(projectPublic(g, T).meteor!.star).toBe(star);

    advancePhase(g, T, rng);
    expect(projectPublic(g, T).meteor!.star).toBe(star);
    const team = g.teams[1].id;
    for (const k of g.meteor!.bits!) g.tiles[k].ownerTeamId = null;
    g.tiles[star].ownerTeamId = team;
    toReveal(g, rng);
    expect(meteorStep(g).meteor).toMatchObject({ act: 'AWARD', teamId: team });
    expect(g.scores[team].starBonus).toBe(STAR_POINTS);
    const s = g.scores[team];
    expect(s.total).toBe(s.tilePoints + s.routeBonus + s.encircleBonus + s.bountyBonus + STAR_POINTS);
    advancePhase(g, T, rng);
    expect(projectPublic(g, T).meteor).toBeNull();
    toReveal(g, rng);
    expect(g.scores[team].starBonus).toBe(STAR_POINTS);
    expect(meteorStep(g).i).toBe(-1);
  });

  it('작은 별은 팀마다 하나씩 그 팀 땅에서 가장 가까운 빈 칸에 흩어진다', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { g, rng } = alarm({ seed });
      round(g, rng, 99);
      const { star, bits } = g.meteor!;
      expect(bits).toHaveLength(g.teams.length);
      expect(new Set([star, ...bits!]).size).toBe(g.teams.length + 1);
      for (const k of bits!) expect(g.tiles[k]).toMatchObject({ isBase: false, ownerTeamId: null });
      expect(projectPublic(g, T).meteor!.bits).toEqual(bits);
    }
  });

  it('별이 떨어진 칸에는 보물 상자가 겹치지 않는다', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { g, rng } = alarm({ seed });
      round(g, rng, 99);
      expect(g.phase).toBe('CHARGE');
      expect([g.meteor!.star!, ...g.meteor!.bits!].filter((k) => g.tiles[k].treasure)).toEqual([]);
    }
  });

  it('작은 별은 운석 장면 전에는 알리지 않고, 가진 팀마다 점수를 더한다', () => {
    const { g, rng } = alarm();
    g.roundSolved = g.meteor!.goal;
    toReveal(g, rng);
    const { i } = meteorStep(g);
    g.revealStep = i - 1;
    expect(projectPublic(g, T).meteor!.bits).toEqual([]);
    advancePhase(g, T, rng);
    const [a, b] = g.teams;
    const bits = g.meteor!.bits!;
    g.tiles[g.meteor!.star!].ownerTeamId = a.id;
    for (const k of bits) g.tiles[k].ownerTeamId = null;
    g.tiles[bits[0]].ownerTeamId = a.id;
    g.tiles[bits[1]].ownerTeamId = b.id;
    g.tiles[bits[2]].ownerTeamId = b.id;
    toReveal(g, rng);
    expect(g.scores[a.id].starBonus).toBe(STAR_POINTS + BIT_POINTS);
    expect(g.scores[b.id].starBonus).toBe(2 * BIT_POINTS);
    expect(meteorStep(g).meteor!.bits!.map((x) => x.teamId).slice(0, 4)).toEqual([a.id, b.id, b.id, null]);
  });

  it('아무도 별조각을 갖지 못하면 점수를 주지 않는다', () => {
    const { g, rng } = alarm();
    round(g, rng, 99);
    for (const k of [g.meteor!.star!, ...g.meteor!.bits!]) g.tiles[k].ownerTeamId = null;
    toReveal(g, rng);
    expect(meteorStep(g).meteor).toMatchObject({ act: 'AWARD', teamId: null });
    expect(Object.values(g.scores).every((s) => s.starBonus === 0)).toBe(true);
  });

  it('교사가 라운드를 줄여 지금이 마지막이 되면 운석을 거둔다', () => {
    const { g, rng } = alarm();
    setMaxRounds(g, 3, T);
    expect(projectPublic(g, T).meteor).toBeNull();
    toReveal(g, rng);
    expect(meteorStep(g).i).toBe(-1);
  });

  it('리빌 중에 라운드를 줄이면 이미 떨어진 운석을 비껴갔다고 하지 않는다', () => {
    const { g, rng } = alarm();
    g.roundSolved = g.meteor!.goal;
    toReveal(g, rng);
    setMaxRounds(g, 3, T);
    expect(g.log.some((l) => l.text.includes('비껴갔어요'))).toBe(false);
    setMaxRounds(g, 5, T);
    advancePhase(g, T, rng);
    expect(projectPublic(g, T).meteor!.star).toBe(g.meteor!.star);
  });

  it('옛 저장본도 이어서 진행한다', () => {
    const { g, rng } = game();
    round(g, rng);
    round(g, rng);
    round(g, rng);
    const old = JSON.parse(JSON.stringify(g)) as AtlasState;
    delete old.meteor;
    delete old.meteorOn;
    delete old.starTotals;
    toReveal(old, rng);
    expect(projectPublic(old, T).meteor).toBeNull();
  });

  it('봇 경기 20판이 끝까지 가고, 학급이 막기도 하고 못 막기도 한다', () => {
    const acts: string[] = [];
    // 못 막는 판은 열에 하나쯤이라 세 장면이 모두 나오는 시드를 쓴다
    for (let seed = 101; seed <= 120; seed++) {
      const { g, rng } = game({ seed });
      for (const p of Object.values(g.players)) p.botNextAt = 0;
      let now = 0;
      const seen = new Set<string>();
      while (g.phase !== 'RESULT') {
        now += 1000;
        tick(g, now, rng);
        const step = g.phase === 'REVEAL' ? meteorStep(g).meteor : null;
        if (step && !seen.has(step.act)) {
          seen.add(step.act);
          acts.push(step.act);
        }
      }
    }
    expect(acts.filter((a) => a !== 'AWARD')).toHaveLength(20);
    expect(acts.filter((a) => a === 'AWARD')).toHaveLength(acts.filter((a) => a === 'STAR').length);
    expect(new Set(acts).size).toBe(3);
  });
});
