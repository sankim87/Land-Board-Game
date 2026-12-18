// 2026-12-18: 90문항 · 가중 랜덤 출제 · 보기 섞기 · 시간 줄이기 · 물감 부자 상점
import { describe, expect, it } from 'vitest';
import { getMixedSampleQuestions, getSamplePackQuestions } from '../../../platform/csv/samples.js';
import {
  GIFT_AMOUNT,
  MAX_QUESTIONS,
  MIN_LEFT_MS,
  RICH_THRESHOLD,
  SCOUT_COST,
  addBots,
  addPlayer,
  addSeconds,
  advancePhase,
  applyAction,
  createAtlasGame,
  pickQuestion,
  projectPrivate,
  shuffleChoices,
  startGame,
} from '../engine/atlasGame.js';

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function game(qs = getMixedSampleQuestions()) {
  const rng = seeded(7);
  const g = createAtlasGame(qs);
  addPlayer(g, 'p1', '지우');
  addBots(g, 5, 0);
  startGame(g, 0, rng);
  return { g, rng };
}

describe('문제팩 90문항', () => {
  it('샘플 3팩 섞기는 90문항이고 id가 겹치지 않는다', () => {
    const qs = getMixedSampleQuestions();
    expect(qs).toHaveLength(90);
    expect(new Set(qs.map((q) => q.id)).size).toBe(90);
  });
  it('90문항을 넘으면 앞 90문항만 쓴다', () => {
    const qs = getMixedSampleQuestions();
    const more = [...qs, ...qs.map((q) => ({ ...q, id: `x-${q.id}` }))];
    expect(createAtlasGame(more).questions).toHaveLength(MAX_QUESTIONS);
  });
});

describe('가중 랜덤 출제', () => {
  it('본 문제는 덜 나온다: 60번 뽑으면 아예 무작위(약 63%)보다 훨씬 많은 문항이 나온다', () => {
    const { g, rng } = game();
    const p = g.players.p1;
    const counts = new Map<string, number>();
    for (let i = 0; i < 60; i++) {
      const res = applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'easy' }, 1000 + i, rng);
      expect(res.ok).toBe(true);
      const id = p.currentQuestionId!;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      p.currentQuestionId = null;
    }
    const easy = g.questions.filter((q) => q.difficulty === 'easy').length;
    // 그냥 무작위라면 60번 중 서로 다른 문항은 약 63%. 가중치가 있으면 75% 이상, 한 문제가 몰리지 않는다
    expect(counts.size).toBeGreaterThanOrEqual(Math.floor(Math.min(easy, 60) * 0.75));
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(3);
  });
  it('방금 받은 3문제는 바로 다시 나오지 않는다', () => {
    const { g, rng } = game(getSamplePackQuestions('science-eco'));
    const p = g.players.p1;
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) {
      const q = pickQuestion(g, p, 'easy', rng)!;
      expect(seen.slice(-3)).not.toContain(q.id);
      seen.push(q.id);
      p.seenQuestionIds.push(q.id);
      p.seenCounts = { ...(p.seenCounts ?? {}), [q.id]: (p.seenCounts?.[q.id] ?? 0) + 1 };
    }
  });
});

describe('보기 섞기', () => {
  it('같은 시드는 같은 순서, 원래 보기를 모두 담는다', () => {
    const c = ['산소', '질소', '이산화 탄소', '아르곤'];
    const a = shuffleChoices(c, 'p1|q1|1');
    expect(shuffleChoices(c, 'p1|q1|1')).toEqual(a);
    expect([...a].sort()).toEqual([...c].sort());
  });
  it('학생·시드가 달라지면 순서가 달라질 수 있다 (20개 시드 중 여러 순서)', () => {
    const c = ['A', 'B', 'C', 'D'];
    const orders = new Set(Array.from({ length: 20 }, (_, i) => shuffleChoices(c, `p${i}|q1|1`).join('')));
    expect(orders.size).toBeGreaterThan(5);
  });
  it('OX 문제는 O·X 순서를 그대로 둔다', () => {
    expect(shuffleChoices(['O', 'X'], 'any')).toEqual(['O', 'X']);
  });
  it('학생 화면 보기는 상태가 다시 전송돼도 순서가 같다', () => {
    const { g, rng } = game();
    applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'medium' }, 1000, rng);
    const a = projectPrivate(g, 'p1')!.question!.choices;
    const b = projectPrivate(g, 'p1')!.question!.choices;
    expect(b).toEqual(a);
  });
});

describe('교사 시간 줄이기', () => {
  it('−15초는 남은 시간을 줄이되 5초 아래로는 내리지 않는다', () => {
    const { g } = game();
    const now = 10_000;
    g.phaseEndsAt = now + 30_000;
    addSeconds(g, -15, now);
    expect(g.phaseEndsAt - now).toBe(15_000);
    addSeconds(g, -15, now);
    expect(g.phaseEndsAt - now).toBe(MIN_LEFT_MS);
    addSeconds(g, -15, now);
    expect(g.phaseEndsAt - now).toBe(MIN_LEFT_MS);
  });
  it('멈춘 상태에서도 줄일 수 있다', () => {
    const { g } = game();
    g.phaseEndsAt = null;
    g.pausedRemainingMs = 40_000;
    addSeconds(g, -15, 0);
    expect(g.pausedRemainingMs).toBe(25_000);
  });
});

describe('물감 부자 상점', () => {
  it('물감이 기준보다 적으면 닫혀 있다', () => {
    const { g, rng } = game();
    g.players.p1.paint = RICH_THRESHOLD - 1;
    expect(projectPrivate(g, 'p1')!.rich.open).toBe(false);
    expect(applyAction(g, 'p1', { type: 'rich:gift' }, 1, rng).ok).toBe(false);
  });
  it('후원: 팀에서 물감이 가장 적은 친구에게 30을 보낸다, 라운드 1번', () => {
    const { g, rng } = game();
    const me = g.players.p1;
    me.paint = 80;
    const mates = Object.values(g.players).filter((p) => p.teamId === me.teamId && p.id !== me.id);
    expect(mates.length).toBeGreaterThan(0);
    mates.forEach((m, i) => (m.paint = 10 + i));
    const poorest = mates[0];
    const res = applyAction(g, 'p1', { type: 'rich:gift' }, 1, rng);
    expect(res.ok).toBe(true);
    expect(me.paint).toBe(80 - GIFT_AMOUNT);
    expect(poorest.paint).toBe(10 + GIFT_AMOUNT);
    me.paint = 90;
    expect(applyAction(g, 'p1', { type: 'rich:gift' }, 2, rng).ok).toBe(false);
  });
  it('정찰 망원경: 비밀 출격 때만, 다른 팀 등록 칸 수를 보여 준다', () => {
    const { g, rng } = game();
    const me = g.players.p1;
    me.paint = 100;
    const other = g.teams.find((t) => t.id !== me.teamId)!;
    expect(applyAction(g, 'p1', { type: 'rich:scout', teamId: other.id }, 1, rng).ok).toBe(false);
    advancePhase(g, 2, rng); // → DEPLOY
    expect(g.phase).toBe('DEPLOY');
    const rival = Object.values(g.players).find((p) => p.teamId === other.id)!;
    const key = Object.keys(g.tiles)[0];
    rival.deployment = { tileKey: key, action: 'CAPTURE', paint: 5, gateQuestionId: null, gateCorrect: null, updatedAt: 3 };
    const res = applyAction(g, 'p1', { type: 'rich:scout', teamId: other.id }, 4, rng);
    expect(res.ok).toBe(true);
    expect(me.paint).toBe(100 - SCOUT_COST);
    const view = projectPrivate(g, 'p1')!.rich;
    expect(view.scoutUsed).toBe(true);
    expect(view.scout?.tiles).toEqual([{ tileKey: key, label: g.tiles[key].label, count: 1 }]);
    expect(applyAction(g, 'p1', { type: 'rich:scout', teamId: other.id }, 5, rng).ok).toBe(false);
    expect(applyAction(g, 'p1', { type: 'rich:scout', teamId: me.teamId }, 5, rng).ok).toBe(false);
  });
});

describe('연속 조작과 작은 문제팩', () => {
  it('난이도를 연달아 눌러도 첫 문제와 보기, 보상 난이도를 유지한다', () => {
    const { g, rng } = game();
    applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'easy' }, 1, rng);
    const first = projectPrivate(g, 'p1')!.question!;
    expect(first.id).toBe(g.players.p1.currentQuestionId);
    applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'hard' }, 2, rng);
    expect(projectPrivate(g, 'p1')!.question).toEqual(first);
    expect(g.players.p1.currentDifficulty).toBe('easy');
    expect(g.players.p1.seenQuestionIds).toEqual([first.id]);
    expect(g.players.p1.seenCounts).toEqual({ [first.id]: 1 });
  });

  it('두세 문제만 있어도 직전 문제부터 제외하고 한 문제면 재사용한다', () => {
    const { g } = game();
    const [a, b, c] = g.questions;
    const p = g.players.p1;
    p.seenQuestionIds = [c.id, b.id, a.id];
    for (const [i, expected] of [a, b, c].entries()) {
      g.questions = [a, b, c].slice(0, i + 1);
      expect(pickQuestion(g, p, null, () => 0)?.id).toBe(expected.id);
    }
  });

  it('시간 줄이기로 종료 직전이나 일시정지 중 남은 시간이 늘지 않는다', () => {
    const { g } = game();
    g.phaseEndsAt = 10400;
    addSeconds(g, -15, 10000);
    expect(g.phaseEndsAt).toBe(10400);
    addSeconds(g, -15, 10500);
    expect(g.phaseEndsAt).toBe(10400);
    g.phaseEndsAt = null;
    g.pausedRemainingMs = 400;
    addSeconds(g, -15, 10000);
    expect(g.pausedRemainingMs).toBe(400);
  });

  it('후원 대상이 바뀌면 차감하지 않고 새 대상 확인 후 한 번만 전송한다', () => {
    const { g, rng } = game();
    const p = g.players.p1;
    const [a, b] = Object.values(g.players).filter((m) => m.id !== p.id);
    a.teamId = b.teamId = p.teamId;
    for (const m of Object.values(g.players)) m.paint = 80;
    a.paint = 0;
    b.paint = 10;
    const recipientId = projectPrivate(g, p.id)!.rich.giftToId!;
    expect(recipientId).toBe(a.id);
    a.paint += 30;
    expect(applyAction(g, p.id, { type: 'rich:gift', recipientId }, 1, rng).ok).toBe(false);
    expect([p.paint, a.paint, b.paint]).toEqual([80, 30, 10]);
    expect(projectPrivate(g, p.id)!.rich.giftUsed).toBe(false);
    expect(applyAction(g, p.id, { type: 'rich:gift', recipientId: b.id }, 2, rng).ok).toBe(true);
    expect([p.paint, a.paint, b.paint]).toEqual([50, 30, 40]);
  });

  it('정찰은 구매 순간의 위치와 수만 구매자에게 남긴다', () => {
    const { g, rng } = game();
    advancePhase(g, 1, rng);
    const me = g.players.p1;
    const rival = Object.values(g.players).find((m) => m.teamId !== me.teamId)!;
    const [key] = Object.keys(g.tiles);
    rival.deployment = { tileKey: key, action: 'SHIELD', paint: 15, gateQuestionId: null, gateCorrect: null, updatedAt: 2 };
    me.paint = 60;
    me.deployment = { ...rival.deployment, action: 'CAPTURE', paint: 60 };
    expect(applyAction(g, me.id, { type: 'rich:scout', teamId: rival.teamId }, 3, rng).ok).toBe(true);
    rival.deployment = null;
    expect(me.deployment.paint).toBe(30);
    expect(projectPrivate(g, me.id)!.rich.scout?.tiles).toEqual([{ tileKey: key, label: g.tiles[key].label, count: 1 }]);
    for (const other of Object.values(g.players).filter((m) => m.id !== me.id)) {
      expect(projectPrivate(g, other.id)!.rich.scout).toBe(null);
    }
  });
});
