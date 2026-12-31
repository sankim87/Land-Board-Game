// 팀 가방: 상자에서 고르기 · 담기 · 놓기 · 보상 · 돌려받기
import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { getNeighbors } from '../shared/hexGrid.js';
import {
  addBots, addPlayer, advancePhase, applyAction, createAtlasGame, legalTargets, projectPrivate, projectPublic, resolveRound, setConnected, startGame, tick,
  type AtlasState,
} from '../engine/atlasGame.js';
import { BAG_SIZE, DEVICE_REWARD, LAST_BOX_POINTS } from '../engine/toolbag.js';

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}
/** p0~p11을 넣고 1라운드 비밀 출격까지 간다. */
function deploy() {
  const rng = seeded(7);
  const g = createAtlasGame(getSamplePackQuestions('science-eco'), { meteor: false });
  for (let i = 0; i < 12; i++) addPlayer(g, `p${i}`, `학생${i}`);
  startGame(g, 0, rng);
  advancePhase(g, 1000, rng);
  const me = g.players.p0;
  const mate = Object.values(g.players).find((p) => p.teamId === me.teamId && p.id !== 'p0')!;
  const rival = Object.values(g.players).find((p) => p.teamId !== me.teamId)!;
  // 우리 땅 1칸
  const mine = legalTargets(g, me.teamId).CAPTURE.find((k) => g.tiles[k].terrain === 'MEADOW')!;
  g.tiles[mine].ownerTeamId = me.teamId;
  g.tiles[mine].treasure = false;
  return { g, rng, me, mate, rival, mine };
}
const attack = (g: AtlasState, id: string, tileKey: string, paint = 20) => {
  g.players[id].paint = Math.max(paint, g.players[id].paint);
  g.players[id].deployment = { tileKey, action: 'CAPTURE', paint, gateQuestionId: null, gateCorrect: null, updatedAt: 0 };
};
const nextCharge = (g: AtlasState, rng: () => number) => {
  g.phase = 'REVEAL';
  advancePhase(g, 9000, rng);
};
const openBox = (g: AtlasState, id: string, mine: string) => {
  const t = g.tiles[mine];
  t.ownerTeamId = null;
  t.treasure = true;
  attack(g, id, mine);
  expect(getNeighbors(t.q, t.r).some((n: { key: string }) => g.tiles[n.key]?.ownerTeamId === g.players[id].teamId)).toBe(true);
};

describe('상자에서 고르기', () => {
  it('상자를 연 학생이 서로 다른 도구 2개 중 1개를 골라 팀 가방에 넣는다', () => {
    const { g, rng, me, mate, mine } = deploy();
    openBox(g, 'p0', mine);
    resolveRound(g, 2000, rng);
    nextCharge(g, rng);
    const offer = projectPrivate(g, 'p0')!.offer!;
    expect(new Set(offer.tools).size).toBe(2);
    expect(projectPrivate(g, mate.id)!.offer).toBeNull();
    expect(projectPrivate(g, mate.id)!.offerWaiting).toBe(me.name);
    expect(applyAction(g, mate.id, { type: 'tool:pick', offerId: offer.id, tool: offer.tools[0] }, 9100, rng).ok).toBe(false);
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: offer.id, tool: offer.tools[1] }, 9100, rng).ok).toBe(true);
    expect(g.bags[me.teamId]).toEqual([{ kind: offer.tools[1] }]);
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: offer.id, tool: offer.tools[0] }, 9200, rng).ok).toBe(false);
    // 다른 팀에는 개수만 보인다
    expect(projectPublic(g, 9200).teams.find((t) => t.id === me.teamId)!.tools).toBe(1);
  });

  it('연 학생이 나가면 팀원이 대신 고르고, 아무도 안 고르면 첫 번째 도구가 들어간다', () => {
    const { g, rng, me, mate, mine } = deploy();
    openBox(g, 'p0', mine);
    resolveRound(g, 2000, rng);
    nextCharge(g, rng);
    const tools = g.offers[0].tools;
    setConnected(g, 'p0', false);
    expect(projectPrivate(g, mate.id)!.offer?.tools).toEqual(tools);
    advancePhase(g, 10_000, rng);
    expect(g.bags[me.teamId]).toEqual([{ kind: tools[0] }]);
    expect(g.offers).toEqual([]);
  });

  it('가방이 가득 차면 바꿀 도구를 고르거나 그대로 둔다', () => {
    const { g, rng, me } = deploy();
    g.phase = 'CHARGE';
    g.bags[me.teamId] = [{ kind: 'SHIELD' }, { kind: 'BOMB' }];
    g.offers = [{ id: 'a', teamId: me.teamId, playerId: null, tools: ['EXPRESS', 'INK_TRAP'], from: 'CRATE' }];
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: 'a', tool: 'EXPRESS' }, 1, rng).ok).toBe(false);
    expect(g.bags[me.teamId]).toHaveLength(BAG_SIZE);
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: 'a', tool: 'EXPRESS', drop: 0 }, 1, rng).ok).toBe(true);
    expect(g.bags[me.teamId].map((t) => t.kind)).toEqual(['BOMB', 'EXPRESS']);
    g.offers = [{ id: 'b', teamId: me.teamId, playerId: null, tools: ['EXPRESS', 'INK_TRAP'], from: 'CRATE' }];
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: 'b', tool: null }, 1, rng).ok).toBe(true);
    expect(g.bags[me.teamId].map((t) => t.kind)).toEqual(['BOMB', 'EXPRESS']);
  });

  it('마지막 라운드에 연 상자는 팀 점수를 준다', () => {
    const { g, rng, me, mine } = deploy();
    g.round = g.maxRounds;
    openBox(g, 'p0', mine);
    resolveRound(g, 2000, rng);
    expect(g.offers).toEqual([]);
    expect(g.scores[me.teamId].boxBonus).toBe(LAST_BOX_POINTS);
    expect(g.lastReveal!.treasures![0].kind).toBe('POINTS');
  });

  it('리빌 장면이 끝나기 전에는 상자에서 나온 도구를 알리지 않는다', () => {
    const { g, rng, mine } = deploy();
    openBox(g, 'p0', mine);
    advancePhase(g, 2000, rng);
    expect(g.phase).toBe('REVEAL');
    expect(g.offers).toHaveLength(1);
    expect(projectPrivate(g, 'p0')!.offer).toBeNull();
    g.revealStep = g.lastReveal!.steps!.length - 1;
    expect(projectPrivate(g, 'p0')!.offer).not.toBeNull();
  });
});

describe('가방의 코팅과 함정', () => {
  it('물감 없이 점령 출격과 함께 놓고, 도구는 라운드에 팀에서 1개만 쓴다', () => {
    const { g, rng, me, mate, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'SHIELD' }, { kind: 'BOMB' }];
    const target = legalTargets(g, me.teamId).CAPTURE.find((k) => g.tiles[k].terrain === 'MEADOW')!;
    me.paint = mate.paint = 20;
    expect(applyAction(g, 'p0', { type: 'tool:place', kind: 'SHIELD', tileKey: mine }, 1, rng).ok).toBe(true);
    expect(applyAction(g, 'p0', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 20, card: 'BOMB' }, 1, rng).ok).toBe(false);
    expect(applyAction(g, mate.id, { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 20, card: 'BOMB' }, 1, rng).ok).toBe(false);
    expect(applyAction(g, 'p0', { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: 20 }, 1, rng).ok).toBe(true);
    resolveRound(g, 2000, rng);
    expect(g.tiles[mine].shield?.placedBy).toBe('p0');
    expect(g.tiles[target].ownerTeamId).toBe(me.teamId);
    expect(me.paint).toBe(0);
    expect(g.bags[me.teamId]).toEqual([{ kind: 'BOMB' }]);
  });

  it('같은 칸에 산 장치가 먼저 있으면 도구는 가방에 남는다', () => {
    const { g, rng, me, mate, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'INK_TRAP' }];
    mate.paint = 15;
    applyAction(g, mate.id, { type: 'deploy:set', tileKey: mine, action: 'SHIELD', paint: 15 }, 1, rng);
    applyAction(g, 'p0', { type: 'tool:place', kind: 'INK_TRAP', tileKey: mine }, 1, rng);
    resolveRound(g, 2000, rng);
    expect(g.tiles[mine].shield).not.toBeNull();
    expect(g.bags[me.teamId]).toEqual([{ kind: 'INK_TRAP' }]);
    expect(me.receipt?.tools?.[0].result).toBe('KEPT');
  });

  it('작동하면 놓은 학생에게 알리고 다음 라운드에 물감을 준다', () => {
    for (const kind of ['SHIELD', 'INK_TRAP'] as const) {
      const { g, rng, me, rival, mine } = deploy();
      g.bags[me.teamId] = [{ kind }];
      me.paint = 30;
      applyAction(g, 'p0', { type: 'tool:place', kind, tileKey: mine }, 1, rng);
      attack(g, rival.id, mine);
      resolveRound(g, 2000, rng);
      expect(g.tiles[mine].ownerTeamId).toBe(me.teamId);
      expect(me.receipt?.tools?.[0].result).toBe('WORKED');
      expect(g.bags[me.teamId]).toEqual([]);
      nextCharge(g, rng);
      // 이월 상한 30을 적용한 다음에 더한다
      expect(me.paint).toBe(30 + DEVICE_REWARD);
      expect(projectPrivate(g, 'p0')!.deviceBonus).toBe(DEVICE_REWARD);
      nextCharge(g, rng);
      expect(me.paint).toBe(30);
    }
  });

  it('작동하지 않은 장치는 한 번 가방으로 돌아오고, 두 번째에는 사라진다', () => {
    const { g, rng, me, mine } = deploy();
    me.paint = 15;
    applyAction(g, 'p0', { type: 'deploy:set', tileKey: mine, action: 'INK_TRAP', paint: 15 }, 1, rng);
    const round = () => {
      resolveRound(g, 2000, rng);
      nextCharge(g, rng);
      advancePhase(g, 9500, rng);
    };
    round();
    expect(g.bags[me.teamId]).toEqual([]);
    resolveRound(g, 3000, rng);
    expect(g.tiles[mine].inkTrap).toBeNull();
    expect(g.bags[me.teamId]).toEqual([{ kind: 'INK_TRAP', returned: true }]);
    expect(me.receipt?.tools?.[0].result).toBe('BACK');
    nextCharge(g, rng);
    g.maxRounds = 9;
    advancePhase(g, 9500, rng);
    expect(applyAction(g, 'p0', { type: 'tool:place', kind: 'INK_TRAP', tileKey: mine }, 1, rng).ok).toBe(true);
    round();
    resolveRound(g, 4000, rng);
    expect(g.bags[me.teamId]).toEqual([]);
    expect(me.receipt?.tools?.[0].result).toBe('GONE');
  });

  it('가방이 가득 차 있으면 돌아오지 않는다', () => {
    const { g, rng, me, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'BOMB' }, { kind: 'BOMB' }];
    g.tiles[mine].shield = { teamId: me.teamId, expiresAfterRound: g.round, placedBy: 'p0' };
    resolveRound(g, 2000, rng);
    expect(g.bags[me.teamId]).toHaveLength(BAG_SIZE);
    expect(me.receipt?.tools?.[0].result).toBe('GONE');
  });
});

describe('리뷰에서 나온 문제', () => {
  it('같은 도구가 2개면 한 번 돌아온 것부터 쓴다', () => {
    const { g, rng, me, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'SHIELD' }, { kind: 'SHIELD', returned: true }];
    expect(applyAction(g, 'p0', { type: 'tool:place', kind: 'SHIELD', tileKey: mine }, 1, rng).ok).toBe(true);
    resolveRound(g, 2000, rng);
    expect(g.bags[me.teamId]).toEqual([{ kind: 'SHIELD' }]);
    expect(g.tiles[mine].shield?.returned).toBe(true);
  });

  it('장치만 놓아도 영수증에 나오고, 팀원과 겹쳐 못 놓은 학생에게도 알린다', () => {
    const { g, rng, me, mate, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'SHIELD' }, { kind: 'INK_TRAP' }];
    me.bagPlace = { kind: 'SHIELD', tileKey: mine };
    mate.bagPlace = { kind: 'INK_TRAP', tileKey: mine };
    resolveRound(g, 2000, rng);
    const [won, lost] = [me, mate].sort((a, b) => Number(b.receipt!.ok) - Number(a.receipt!.ok));
    expect(won.receipt!.headline).toContain('놓았어요');
    expect(lost.receipt!.ok).toBe(false);
    expect(lost.receipt!.tools?.[0].result).toBe('KEPT');
    expect(g.bags[me.teamId]).toHaveLength(1);
  });

  it('봇은 접속한 사람이 있으면 팀 모두의 상자를 고르지 않는다', () => {
    for (const connected of [true, false]) {
      const { g, rng, me, mate } = deploy();
      nextCharge(g, rng);
      for (const p of Object.values(g.players)) if (p.teamId === me.teamId && p !== me) p.connected = false;
      Object.assign(mate, { isBot: true, connected: true, botNextAt: 0 });
      me.connected = connected;
      g.offers = [{ id: 'crate', teamId: me.teamId, playerId: null, tools: ['EXPRESS', 'BOMB'], from: 'CRATE' }];
      tick(g, 9100, rng);
      expect(g.offers).toHaveLength(connected ? 1 : 0);
    }
  });

  it('리빌 중에 들어온 학생에게 판정 뒤의 가방을 보여 주지 않는다', () => {
    const { g, rng, me, mine } = deploy();
    g.bags[me.teamId] = [{ kind: 'SHIELD' }];
    applyAction(g, 'p0', { type: 'tool:place', kind: 'SHIELD', tileKey: mine }, 1, rng);
    advancePhase(g, 2000, rng);
    if (g.phase === 'LIGHTNING') advancePhase(g, 2100, rng);
    expect(g.phase).toBe('REVEAL');
    expect(g.bags[me.teamId]).toEqual([]);
    addPlayer(g, 'late', '늦은학생');
    g.players.late.teamId = me.teamId;
    expect(projectPrivate(g, 'late')!.bag).toEqual([{ kind: 'SHIELD' }]);
    g.revealStep = g.lastReveal!.steps!.length - 1;
    expect(projectPrivate(g, 'late')!.bag).toEqual([]);
  });
});

it('봇 경기 내내 가방은 2칸을 넘지 않고, 공개 화면에 도구 종류가 나오지 않는다', () => {
  const rng = seeded(5);
  const g = createAtlasGame(getSamplePackQuestions('science-eco'));
  addBots(g, 20, 0);
  startGame(g, 0, rng);
  for (let now = 1000; g.phase !== 'RESULT' && now < 2_000_000; now += 1000) {
    tick(g, now, rng);
    for (const b of Object.values(g.bags)) expect(b.length).toBeLessThanOrEqual(BAG_SIZE);
    const pub = projectPublic(g, now) as unknown as Record<string, unknown>;
    expect(pub).not.toHaveProperty('bags');
    expect(pub).not.toHaveProperty('offers');
  }
  expect(g.phase).toBe('RESULT');
});

describe('말없이 사라지는 도구가 없다', () => {
  it('함정을 숨긴 빈 땅을 우리 팀이 칠해도 함정은 남아 다음 공격에 터진다', () => {
    const { g, rng, me, rival, mine } = deploy();
    g.tiles[mine].ownerTeamId = null;
    g.bags[me.teamId] = [{ kind: 'INK_TRAP' }];
    expect(applyAction(g, 'p0', { type: 'tool:place', kind: 'INK_TRAP', tileKey: mine }, 1, rng).ok).toBe(true);
    attack(g, 'p0', mine);
    resolveRound(g, 2000, rng);
    expect(g.tiles[mine].ownerTeamId).toBe(me.teamId);
    expect(g.tiles[mine].inkTrap?.placedBy).toBe('p0');
    nextCharge(g, rng);
    advancePhase(g, 9500, rng);
    attack(g, rival.id, mine);
    resolveRound(g, 9600, rng);
    expect(me.receipt?.tools?.[0].result).toBe('WORKED');
  });

  it('함정을 숨긴 빈 땅을 우리 팀이 포위해도 함정은 남는다', () => {
    const { g, rng, me, mine } = deploy();
    const t = g.tiles[mine];
    t.ownerTeamId = null;
    t.inkTrap = { teamId: me.teamId, expiresAfterRound: 9, placedBy: 'p0' };
    for (const n of getNeighbors(t.q, t.r) as { key: string }[]) if (g.tiles[n.key]) Object.assign(g.tiles[n.key], { ownerTeamId: me.teamId, isBase: false });
    resolveRound(g, 2000, rng);
    expect(g.tiles[mine].ownerTeamId).toBe(me.teamId);
    expect(g.tiles[mine].inkTrap?.placedBy).toBe('p0');
    expect(me.receipt?.tools).toBeUndefined();
  });

  it('운석에 맞거나 포위로 넘어간 칸의 도구는 놓은 학생에게 알린다', () => {
    const hit = deploy();
    hit.g.tiles[hit.mine].shield = { teamId: hit.me.teamId, expiresAfterRound: 9, placedBy: 'p0' };
    hit.g.meteor = { round: hit.g.round, spots: [[hit.mine]], solved: 0, goal: 99, star: null } as unknown as AtlasState['meteor'];
    resolveRound(hit.g, 2000, hit.rng);
    expect(hit.g.lastReveal!.steps!.some((x) => x.kind === 'meteor' && x.meteor?.act === 'HIT')).toBe(true);
    expect(hit.me.receipt?.tools?.[0].text).toContain('운석');

    const { g, rng, me, rival, mine } = deploy();
    g.tiles[mine].shield = { teamId: me.teamId, expiresAfterRound: 9, placedBy: 'p0' };
    const t = g.tiles[mine];
    for (const n of getNeighbors(t.q, t.r) as { key: string }[]) if (g.tiles[n.key]) Object.assign(g.tiles[n.key], { ownerTeamId: rival.teamId, isBase: false });
    resolveRound(g, 2000, rng);
    expect(g.tiles[mine].ownerTeamId).toBe(rival.teamId);
    expect(me.receipt?.tools?.[0].text).toContain('포위');
  });

  it('고르는 사이 팀원이 가방을 바꿨으면 엉뚱한 도구를 버리지 않는다', () => {
    const { g, rng, me } = deploy();
    g.phase = 'CHARGE';
    g.bags[me.teamId] = [{ kind: 'BOMB' }, { kind: 'EXPRESS' }];
    g.offers = [{ id: 'a', teamId: me.teamId, playerId: 'p0', tools: ['INK_TRAP', 'SHIELD'], from: 'BOX' }];
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: 'a', tool: 'INK_TRAP', drop: 0, dropKind: 'SHIELD' }, 1, rng).ok).toBe(false);
    expect(g.bags[me.teamId].map((t) => t.kind)).toEqual(['BOMB', 'EXPRESS']);
    expect(g.offers).toHaveLength(1);
    // 종류가 같아도 새 도구와 마지막 도구는 구별한다
    g.bags[me.teamId][0] = { kind: 'SHIELD' };
    expect(applyAction(g, 'p0', { type: 'tool:pick', offerId: 'a', tool: 'INK_TRAP', drop: 0, dropKind: 'SHIELD', dropReturned: true }, 1, rng).ok).toBe(false);
  });
});
