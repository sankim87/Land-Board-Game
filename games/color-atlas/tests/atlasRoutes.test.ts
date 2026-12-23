import { describe, expect, it } from 'vitest';
import { SAMPLE_CSV_PACKS, getMixedSampleQuestions, getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { countdownCue, countdownSeries } from '../../../src/audio/countdownCue.js';
import { routeChip } from '../../../src/components/color-atlas/RoutePhone.js';
import {
  addBots, addPlayer, advancePhase, applyAction, createAtlasGame, projectPrivate, projectPublic, startGame, tick, type AtlasState,
} from '../engine/atlasGame.js';
import { routeChange, teamRoutes, type RouteTile } from '../engine/routes.js';

const seeded = (n = 7) => () => {
  n = (n * 16807) % 2147483647;
  return n / 2147483647;
};
/** 한 줄로 늘어선 땅. L=랜드마크, 소문자=초원, 두 번째 글자는 주인 */
const row = (spec: string) =>
  spec.split(' ').map((c, i) => ({ key: `${i},0`, q: i, r: 0, label: `T${i}`, terrain: c[0] === 'L' ? 'LANDMARK' : 'MEADOW', owner: c[1] === '.' ? null : c[1] }));

describe('랜드마크 노선', () => {
  it('노선 점수와 랜드마크를 잇는 선을 구한다', () => {
    const r = teamRoutes(row('La ma La ma') as RouteTile[], 'a', false);
    expect(r).toEqual({ points: 15, linked: 2, links: expect.any(Array) });
    expect(r.links.flat().sort()).toEqual(['0,0', '1,0', '1,0', '2,0']);
    expect(teamRoutes(row('La mb La'), 'a', false)).toEqual({ points: 0, linked: 1, links: [] });
    expect(teamRoutes(row('La La La'), 'a', true).points).toBe(60);
  });

  it('끊긴 노선은 끊은 칸과 가져간 팀을 알려 준다', () => {
    const cut = routeChange(row('La ma La ma'), row('La mb La mb'), 'a', false);
    expect(cut).toMatchObject({ before: 15, after: 0, lost: [{ label: 'T1', to: 'b' }], single: true });
    const two = routeChange(row('La ma ma La'), row('La mb mb La'), 'a', false);
    expect(two).toMatchObject({ single: false, lost: [{ label: 'T1' }, { label: 'T2' }] });
    expect(routeChange(row('La ma La'), row('La ma La'), 'a', false)).toMatchObject({ before: 15, after: 15, lost: [] });
  });

  it('노선이 끊긴 사실은 점수 장면 전에 어느 기기로도 나가지 않는다', () => {
    const rng = seeded();
    const g = createAtlasGame(getMixedSampleQuestions(), { maxRounds: 5 });
    addPlayer(g, 'p1', '지우');
    addBots(g, 11, 0);
    startGame(g, 0, rng);
    advancePhase(g, 1000, rng);
    const [a, b] = g.teams.map((t) => t.id);
    g.players.p1.teamId = a;
    // a팀 노선 한가운데를 b팀이 칠한다
    const mid = Object.values(g.tiles).find((t) => t.terrain === 'MEADOW' && !t.isBase && ['1,0', '-1,0'].every((d) => {
      const [q, r] = d.split(',').map(Number);
      return g.tiles[`${t.q + q},${t.r + r}`] && !g.tiles[`${t.q + q},${t.r + r}`].isBase;
    }))!;
    for (const t of Object.values(g.tiles)) if (!t.isBase) Object.assign(t, { ownerTeamId: null, terrain: 'MEADOW', treasure: false });
    const ends = [`${mid.q + 1},${mid.r}`, `${mid.q - 1},${mid.r}`];
    for (const k of ends) Object.assign(g.tiles[k], { terrain: 'LANDMARK', ownerTeamId: a });
    mid.ownerTeamId = a;
    for (const p of Object.values(g.players)) Object.assign(p, { botNextAt: Infinity, deployment: null, paint: 40 });
    const foe = Object.values(g.players).find((p) => p.teamId === b)!;
    foe.deployment = { action: 'CAPTURE', tileKey: mid.key, paint: 40, gateQuestionId: null, gateCorrect: true, updatedAt: 1 };
    expect(routeChip(projectPublic(g, 2000), a)).toEqual({ text: '노선 +15', tone: 'on' });

    advancePhase(g, 2000, rng);
    expect(g.phase).toBe('REVEAL');
    const steps = g.lastReveal!.steps!;
    let sawHeld = false;
    for (let ms = 0; ms <= 24000; ms += 250) {
      tick(g, 2000 + ms, rng);
      const pub = projectPublic(g, 2000 + ms);
      if (pub.revealStep < steps.length - 1) {
        sawHeld = true;
        expect(JSON.stringify([pub, projectPrivate(g, 'p1')])).not.toContain('"routes"');
      } else expect(pub.lastReveal!.routes![a]).toMatchObject({ before: 15, after: 0, single: true, lost: [{ key: mid.key, to: b }] });
    }
    expect(sawHeld).toBe(true);
    advancePhase(g, 30000, rng);
    expect(routeChip(projectPublic(g, 30000), a)).toEqual({ text: '노선 끊김', tone: 'cut' });
  });
});

describe('출격 뒤 퀴즈', () => {
  const pack = () => getSamplePackQuestions(SAMPLE_CSV_PACKS[0].id);
  /** 충전 시간에 hard 문제를 n개 풀고, 크리스탈에 출격해 관문 퀴즈를 받는다 */
  function gateAfter(seed: number, n: number) {
    const rng = seeded(seed);
    const g: AtlasState = createAtlasGame(pack());
    addPlayer(g, 'p1', '지우');
    addBots(g, 5, 0);
    startGame(g, 0, rng);
    const p = g.players.p1;
    const solved: string[] = [];
    for (let i = 0; i < n; i++) {
      p.cooldownUntil = 0;
      applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'hard' }, 1000 + i, rng);
      solved.push(p.currentQuestionId!);
      applyAction(g, 'p1', { type: 'quiz:answer', questionId: p.currentQuestionId!, answer: 'x' }, 1000 + i, rng);
    }
    advancePhase(g, 5000, rng);
    p.paint = 80;
    const key = projectPrivate(g, 'p1')!.legal.CAPTURE[0];
    Object.assign(g.tiles[key], { terrain: 'CRYSTAL', firstCaptured: false });
    return { g, p, key, solved, rng };
  }

  it('어려움 문제를 모두 풀었어도 관문 퀴즈로 다시 나오지 않는다', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { g, p, key, solved, rng } = gateAfter(seed, 6);
      expect(projectPrivate(g, 'p1')!.gateKeys).toContain(key);
      expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: key, action: 'CAPTURE', paint: 30 }, 6000, rng).ok).toBe(true);
      expect(solved).not.toContain(p.deployment!.gateQuestionId);
    }
  });

  it('관문 퀴즈는 취소했다가 다시 출격해도 같은 문제이고, 푼 뒤에는 다시 나오지 않는다', () => {
    const { g, p, key, rng } = gateAfter(3, 2);
    const go = () => applyAction(g, 'p1', { type: 'deploy:set', tileKey: key, action: 'CAPTURE', paint: 30 }, 6000, rng);
    go();
    const first = p.deployment!.gateQuestionId;
    applyAction(g, 'p1', { type: 'deploy:clear' }, 6000, rng);
    go();
    expect(p.deployment!.gateQuestionId).toBe(first);
    applyAction(g, 'p1', { type: 'deploy:gate', answer: 'x' }, 6000, rng);
    applyAction(g, 'p1', { type: 'deploy:clear' }, 6000, rng);
    expect(projectPrivate(g, 'p1')!.gateKeys).not.toContain(key);
    go();
    expect(projectPrivate(g, 'p1')!.deployment!.gateQuestion).toBeNull();
  });
});

describe('마감 소리', () => {
  it('10초에 알리고 1초까지 매초 센다. 리빌은 5초만 센다', () => {
    expect(countdownCue('DEPLOY', 11)).toBeNull();
    expect(countdownCue('DEPLOY', 10)).toMatchObject({ kind: 'warn' });
    expect([9, 8, 7, 6].map((s) => countdownCue('CHARGE', s)?.kind)).toEqual(Array(4).fill('tick'));
    expect([5, 4, 3, 2, 1].map((s) => countdownCue('CHARGE', s)?.kind)).toEqual(Array(5).fill('urgent'));
    expect(countdownCue('CHARGE', 0)).toEqual({ kind: 'end' });
    expect(countdownCue('REVEAL', 8)).toBeNull();
    const all = countdownSeries('CHARGE', 13_000);
    expect(all.map((x) => x.delay.toFixed(2))).toEqual(['3.00', '3.22', '4.00', '5.00', '6.00', '7.00', '8.00', '9.00', '10.00', '11.00', '12.00', '13.00']);
    // 시간을 줄여 4.5초만 남으면 4초부터 센다
    expect(countdownSeries('CHARGE', 4_500).map((x) => x.delay)).toEqual([0.5, 1.5, 2.5, 3.5, 4.5]);
  });
});
