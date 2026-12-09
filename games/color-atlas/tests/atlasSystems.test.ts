// 이슈 #1 시스템 보강: 보급 드론 · 팀 SOS · 비밀 미션 · 현상금 · 언더독 상자 · 공개 외교 · 영수증 · 어워드
import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { getNeighbors } from '../shared/hexGrid.js';
import {
  DRONE_MS,
  DRONE_REWARD,
  addBots,
  addPlayer,
  advancePhase,
  applyAction,
  bombSplashKeys,
  bountyTarget,
  createAtlasGame,
  normalize,
  projectPrivate,
  projectPublic,
  recomputeScores,
  resolveRound,
  startGame,
  tick,
  type AtlasState,
} from '../engine/atlasGame.js';

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}
const questions = getSamplePackQuestions('science-eco');

function game(extraBots = 5, seed = 11) {
  const rng = seeded(seed);
  const g = createAtlasGame(questions);
  addPlayer(g, 'p1', '지우');
  addBots(g, extraBots, 0);
  startGame(g, 0, rng);
  return { g, rng };
}

describe('보급 드론', () => {
  it('20초 뒤 물감 +15, 날고 있는 동안 퀴즈 금지, 라운드당 2번', () => {
    const { g, rng } = game();
    const before = g.players.p1.paint;
    expect(applyAction(g, 'p1', { type: 'drone:send' }, 1000, rng).ok).toBe(true);
    expect(applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'easy' }, 1100, rng).ok).toBe(false);
    expect(applyAction(g, 'p1', { type: 'drone:send' }, 1200, rng).ok).toBe(false);
    tick(g, 1000 + DRONE_MS - 1, rng);
    expect(g.players.p1.paint).toBe(before);
    tick(g, 1000 + DRONE_MS, rng);
    expect(g.players.p1.paint).toBe(before + DRONE_REWARD);
    expect(applyAction(g, 'p1', { type: 'drone:send' }, 22_000, rng).ok).toBe(true);
    tick(g, 42_000, rng);
    expect(applyAction(g, 'p1', { type: 'drone:send' }, 43_000, rng).ok).toBe(false); // 3번째
  });

  it('남은 시간이 20초보다 짧으면 보낼 수 없다', () => {
    const { g, rng } = game();
    expect(applyAction(g, 'p1', { type: 'drone:send' }, 60_000, rng).ok).toBe(false);
  });
});

describe('팀 SOS', () => {
  it('보기 2개를 지우고 라운드당 1번만 쓴다', () => {
    const { g, rng } = game();
    let q = null as ReturnType<typeof projectPrivate> extends infer P ? any : never;
    for (let i = 0; i < 20; i++) {
      applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'medium' }, 1000, rng);
      q = projectPrivate(g, 'p1')!.question;
      if (q && q.choices.length >= 4) break;
      g.players.p1.currentQuestionId = null;
    }
    expect(q.choices.length).toBeGreaterThanOrEqual(4);
    expect(applyAction(g, 'p1', { type: 'quiz:sos' }, 1100, rng).ok).toBe(true);
    const after = projectPrivate(g, 'p1')!;
    expect(after.question!.choices.length).toBe(q.choices.length - 2);
    const answer = questions.find((x) => x.id === q.id)!.answer;
    expect(after.question!.choices).toContain(answer);
    expect(after.sos.usedThisRound).toBe(true);
    expect(applyAction(g, 'p1', { type: 'quiz:sos' }, 1200, rng).ok).toBe(false);
  });
});

describe('비밀 미션', () => {
  it('시작할 때 모두 1장씩 받고, 공개 상태에는 미션 내용이 없다', () => {
    const { g } = game(11);
    for (const p of Object.values(g.players)) expect(p.mission).not.toBeNull();
    const pub = JSON.stringify(projectPublic(g, 0));
    expect(pub.includes('LAND2')).toBe(false);
    expect(pub.includes('개척자')).toBe(false);
    expect(projectPrivate(g, 'p1')!.mission?.title).toBeTruthy();
  });

  it('QUIZ6 미션은 드론 2번으로도 달성된다', () => {
    const { g, rng } = game();
    g.players.p1.mission = { id: 'QUIZ6', done: false, doneRound: null };
    applyAction(g, 'p1', { type: 'drone:send' }, 1000, rng);
    tick(g, 1000 + DRONE_MS, rng);
    applyAction(g, 'p1', { type: 'drone:send' }, 22_000, rng);
    tick(g, 22_000 + DRONE_MS, rng);
    expect(g.players.p1.mission!.done).toBe(true);
  });
});

describe('현상금', () => {
  it('단독 1등 팀의 땅을 빼앗으면 누적 +15, 수도는 +30', () => {
    const { g, rng } = game();
    const [a, b] = g.teams.map((t) => t.id);
    // 2라운드, a팀이 단독 1등이었다고 둔다
    g.round = 2;
    g.prevRanks = Object.fromEntries(g.teams.map((t, i) => [t.id, i + 1]));
    expect(bountyTarget(g)).toBe(a);
    const cap = g.tiles['0,0'];
    cap.ownerTeamId = a;
    cap.firstCaptured = true;
    const bTile = Object.values(g.tiles).find((t) => t.ownerTeamId === b && t.isBase)!;
    // b팀 땅을 수도 옆에 만든다
    const near = getNeighbors(cap.q, cap.r).map((n: { key: string }) => g.tiles[n.key]).find((t) => t && !t.isBase)!;
    near.ownerTeamId = b;
    void bTile;
    g.phase = 'DEPLOY';
    const attacker = Object.values(g.players).find((p) => p.teamId === b)!;
    attacker.paint = 40;
    attacker.deployment = { tileKey: cap.key, action: 'CAPTURE', paint: 40, gateQuestionId: null, gateCorrect: null, updatedAt: 0 };
    for (const p of Object.values(g.players)) if (p.id !== attacker.id) p.deployment = null;
    resolveRound(g, 5000);
    expect(g.tiles['0,0'].ownerTeamId).toBe(b);
    expect(g.bountyTotals[b]).toBe(30);
    expect(g.scores[b].bountyBonus).toBe(30);
    expect(attacker.stats.bountyTakes).toBe(1);
    void rng;
  });

  it('1라운드나 공동 1등이면 현상금 대상이 없다', () => {
    const { g } = game();
    expect(bountyTarget(g)).toBeNull();
    g.round = 3;
    g.prevRanks = Object.fromEntries(g.teams.map((t) => [t.id, 1]));
    expect(bountyTarget(g)).toBeNull();
  });
});

describe('언더독 상자와 역전 카드', () => {
  function toRound(g: AtlasState, rng: () => number, round: number) {
    let now = 1000;
    while (g.round < round) {
      for (const p of Object.values(g.players)) p.deployment = null;
      advancePhase(g, (now += 1000), rng);
    }
    return now;
  }

  it('3라운드 시작 때 하위 2팀이 카드 1장씩, 5라운드에는 주지 않는다', () => {
    const { g, rng } = game();
    toRound(g, rng, 3);
    expect(g.lastCrate?.teamIds.length).toBe(2);
    const total = Object.values(g.teamCards).reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
    toRound(g, rng, 5);
    expect(g.lastCrate).toBeNull();
  });

  it('카드는 팀에서 한 명만 예약할 수 있고, 물감 폭탄은 이웃 2칸도 함께 칠한다', () => {
    const { g, rng } = game();
    const me = g.players.p1;
    g.teamCards[me.teamId] = 1;
    advancePhase(g, 1000, rng); // DEPLOY
    me.paint = 30;
    const priv = projectPrivate(g, 'p1')!;
    const target = priv.legal.CAPTURE.find((k) => g.tiles[k].terrain === 'MEADOW' && bombSplashKeys(g, k, me.teamId).length === 2)!;
    expect(target).toBeTruthy();
    const splash = bombSplashKeys(g, target, me.teamId);
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 30, card: 'BOMB' }, 1100, rng).ok).toBe(true);
    const mate = Object.values(g.players).find((p) => p.teamId === me.teamId && p.id !== 'p1');
    if (mate) {
      mate.paint = 10;
      const r = applyAction(g, mate.id, { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 10, card: 'EXPRESS' }, 1150, rng);
      expect(r.ok).toBe(false);
    }
    for (const p of Object.values(g.players)) if (p.id !== 'p1') p.deployment = null;
    resolveRound(g, 2000);
    expect(g.tiles[target].ownerTeamId).toBe(me.teamId);
    for (const k of splash) {
      const t = g.tiles[k];
      // 최소 투자량(30 이상이면 모두 통과) · 함정·방어 없으면 칠해진다
      expect(t.ownerTeamId).toBe(me.teamId);
    }
    expect(g.teamCards[me.teamId]).toBe(0);
    expect(me.receipt?.detail).toContain('폭탄');
  });

  it('급행 점프 카드로 2칸 떨어진 칸에 출격할 수 있다', () => {
    const { g, rng } = game();
    const me = g.players.p1;
    advancePhase(g, 1000, rng);
    me.paint = 30;
    const priv = projectPrivate(g, 'p1')!;
    const far = priv.expressTargets.find((k) => !priv.legal.CAPTURE.includes(k))!;
    expect(far).toBeTruthy();
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: far, action: 'CAPTURE', paint: 30 }, 1100, rng).ok).toBe(false);
    g.teamCards[me.teamId] = 1;
    expect(applyAction(g, 'p1', { type: 'deploy:set', tileKey: far, action: 'CAPTURE', paint: 30, card: 'EXPRESS' }, 1200, rng).ok).toBe(true);
  });
});

describe('공개 외교 배지', () => {
  it('3라운드부터 팀당 라운드 1번, 전광판에 보인다', () => {
    const { g, rng } = game();
    advancePhase(g, 1000, rng); // R1 DEPLOY
    const someTile = Object.values(g.tiles).find((t) => !t.isBase)!;
    expect(applyAction(g, 'p1', { type: 'diplo:set', kind: 'TARGET', tileKey: someTile.key }, 1100, rng).ok).toBe(false);
    g.round = 3;
    expect(applyAction(g, 'p1', { type: 'diplo:set', kind: 'TARGET', tileKey: someTile.key }, 1200, rng).ok).toBe(true);
    expect(applyAction(g, 'p1', { type: 'diplo:set', kind: 'TARGET', tileKey: someTile.key }, 1300, rng).ok).toBe(false);
    const other = g.teams.find((t) => t.id !== g.players.p1.teamId)!;
    const mate = Object.values(g.players).find((p) => p.teamId === other.id)!;
    expect(applyAction(g, mate.id, { type: 'diplo:set', kind: 'PEACE', teamId: g.players.p1.teamId }, 1400, rng).ok).toBe(true);
    const pub = projectPublic(g, 1500);
    expect(pub.teams.find((t) => t.id === g.players.p1.teamId)!.diplomacy).toMatchObject({ kind: 'TARGET', tileKey: someTile.key });
    expect(pub.diplomacyOpen).toBe(true);
  });
});

describe('영수증 · 어워드 · 옛 저장본', () => {
  it('5라운드 봇 게임에서 모두 영수증을 받고 어워드가 나온다', () => {
    const rng = seeded(21);
    const g = createAtlasGame(questions);
    addBots(g, 17, 0);
    startGame(g, 0, rng);
    let now = 0;
    let guard = 0;
    let sawReceipt = false;
    while (g.phase !== 'RESULT' && guard++ < 6000) {
      now += 1000;
      tick(g, now, rng);
      if (g.phase === 'REVEAL') sawReceipt ||= Object.values(g.players).every((p) => p.receipt !== null);
      const pub = JSON.stringify(projectPublic(g, now));
      expect(pub.includes('receipt')).toBe(false);
      expect(pub.includes('placedBy')).toBe(false);
    }
    expect(g.phase).toBe('RESULT');
    expect(sawReceipt).toBe(true);
    const aw = projectPublic(g, now).awards!;
    expect(aw.mvpTop3.length).toBe(3);
    expect(aw.mvpTop3[0].score).toBeGreaterThanOrEqual(aw.mvpTop3[2].score);
    expect(aw.classAwards.length).toBeGreaterThan(0);
  });

  it('보강 전 저장본(새 필드 없음)도 그대로 이어서 진행된다', () => {
    const { g, rng } = game();
    const old = JSON.parse(JSON.stringify(g));
    delete old.bountyTotals;
    delete old.teamCards;
    delete old.diplomacy;
    delete old.sosPings;
    for (const p of Object.values(old.players) as any[]) {
      delete p.stats;
      delete p.mission;
      delete p.droneUntil;
      delete p.receipt;
    }
    const restored = normalize(old as AtlasState);
    recomputeScores(restored);
    expect(() => {
      for (let i = 0; i < 8; i++) advancePhase(restored, 1000 * (i + 1), rng);
      projectPublic(restored, 9000);
      projectPrivate(restored, 'p1');
    }).not.toThrow();
  });
});
