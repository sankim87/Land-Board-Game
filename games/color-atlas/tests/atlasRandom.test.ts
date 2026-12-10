// 공통 요청: 매 판 랜덤 보드(공정성 유지) · 교사 라운드/시간 설정 · 보물 상자 · 학생 폰 비밀 기믹
import { describe, expect, it } from 'vitest';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import { generateRandomLayout, layoutFairness, symmetricFallback, FAIRNESS_MAX_SPREAD } from '../shared/randomLayout.js';
import { buildLandKeys } from '../shared/layoutMetrics.js';
import {
  ROUND_MAX,
  ROUND_MIN,
  SECRET_BRUSH_PAINT,
  SECRET_LUCKY_MAX,
  addBots,
  addPlayer,
  advancePhase,
  applyAction,
  createAtlasGame,
  projectPrivate,
  projectPublic,
  resolveRound,
  setMaxRounds,
  setPace,
  spawnTreasure,
  startGame,
  type AtlasState,
} from '../engine/atlasGame.js';

function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}
const questions = getSamplePackQuestions('science-eco');

function game(bots = 5, seed = 11, opts: Parameters<typeof createAtlasGame>[1] = {}) {
  const rng = seeded(seed);
  const g = createAtlasGame(questions, opts);
  addPlayer(g, 'p1', '지우');
  addBots(g, bots, 0);
  startGame(g, 0, rng);
  return { g, rng };
}

/** 게임 상태에서 보드 배치를 다시 꺼낸다 (본부는 팀 순서대로) */
function layoutOf(g: AtlasState) {
  const tiles = Object.values(g.tiles);
  return {
    land: tiles.map((t) => t.key),
    bases: g.teams.map((tm) => tiles.find((t) => t.isBase && t.ownerTeamId === tm.id)!.key),
    landmarks: tiles.filter((t) => t.terrain === 'LANDMARK').map((t) => t.key),
    crystals: tiles.filter((t) => t.terrain === 'CRYSTAL').map((t) => t.key),
    treasures: tiles.filter((t) => t.treasure).map((t) => t.key),
  };
}

function connected(keys: string[]) {
  const set = new Set(keys);
  const seen = new Set([keys[0]]);
  const stack = [keys[0]];
  while (stack.length) {
    const [q, r] = stack.pop()!.split(',').map(Number);
    for (const [dq, dr] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) {
      const k = `${q + dq},${r + dr}`;
      if (set.has(k) && !seen.has(k)) {
        seen.add(k);
        stack.push(k);
      }
    }
  }
  return seen.size === set.size;
}

describe('랜덤 보드', () => {
  it.each([3, 4, 5])('%i팀: 여러 판 모두 공정성 지표 차이 1 이하, 육지는 한 덩어리', (teamCount) => {
    const rng = seeded(teamCount * 101);
    const runs = teamCount === 5 ? 60 : 200;
    for (let i = 0; i < runs; i++) {
      const L = generateRandomLayout(teamCount, rng);
      const f = layoutFairness(L);
      for (const [k, v] of Object.entries(f.spread)) expect(v, `${k} (판 ${i})`).toBeLessThanOrEqual(FAIRNESS_MAX_SPREAD);
      expect(connected(L.land)).toBe(true);
      expect(L.land).toContain('0,0');
      for (const lake of L.lakes) expect(L.land).not.toContain(lake);
      expect(L.treasures.length).toBe(teamCount);
      const special = [...L.bases, ...L.landmarks, ...L.crystals, ...L.treasures];
      expect(new Set(special).size).toBe(special.length);
    }
  });

  it('판마다 지도가 달라진다 (같은 인원 50판 중 45판 이상이 서로 다름)', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      const { g } = game(9, seed);
      const L = layoutOf(g);
      seen.add(JSON.stringify([L.bases, L.landmarks.sort(), L.crystals.sort(), L.treasures.sort(), g.lakes.slice().sort()]));
    }
    expect(seen.size).toBeGreaterThanOrEqual(45);
  });

  it('게임 시작 보드도 공정성 기준을 지킨다 (팀 색과 본부 짝 포함)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (const bots of [5, 14, 24]) {
        const { g } = game(bots, seed);
        const f = layoutFairness(layoutOf(g));
        for (const v of Object.values(f.spread)) expect(v).toBeLessThanOrEqual(FAIRNESS_MAX_SPREAD);
        expect(g.layoutSource).toMatch(/random|symmetric/);
      }
    }
  });

  it('대체 배치(고정표 회전·뒤집기)도 공정하다', () => {
    const rng = seeded(5);
    for (const n of [3, 4, 5]) {
      for (let i = 0; i < 24; i++) {
        const L = symmetricFallback(n, rng);
        const f = layoutFairness({ ...L, land: buildLandKeys(L.radius, false) });
        expect(f.spread.voronoi).toBeLessThanOrEqual(1);
        expect(f.spread.nearTreasure).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('교사 라운드·시간 설정', () => {
  it('로비에서 3~12 사이로 정한다', () => {
    const g = createAtlasGame(questions);
    setMaxRounds(g, 8, 0);
    expect(g.maxRounds).toBe(8);
    setMaxRounds(g, 99, 0);
    expect(g.maxRounds).toBe(ROUND_MAX);
    setMaxRounds(g, 1, 0);
    expect(g.maxRounds).toBe(ROUND_MIN);
  });

  it('진행 중에 늘리면 5라운드 뒤에도 게임이 이어진다', () => {
    const { g, rng } = game();
    setMaxRounds(g, 7, 0);
    let now = 0;
    while (g.phase !== 'RESULT' && now < 10_000_000) {
      now += 1000;
      advancePhase(g, now, rng);
    }
    expect(g.round).toBe(7);
    expect(g.log.some((l) => l.text.includes('5 → 7'))).toBe(true);
  });

  it('진행 중에는 지금 라운드보다 줄일 수 없다', () => {
    const { g, rng } = game();
    for (let i = 0; i < 9; i++) advancePhase(g, 1000 * (i + 1), rng); // 3라운드 근처까지
    const r = g.round;
    setMaxRounds(g, 1, 20_000);
    expect(g.maxRounds).toBe(Math.max(ROUND_MIN, r));
  });

  it('시간 배율은 퀴즈 충전·비밀 출격 시간에 곱해진다', () => {
    const g = createAtlasGame(questions, { pace: 'long' });
    addPlayer(g, 'p1', '지우');
    startGame(g, 0, seeded());
    expect(g.phaseEndsAt).toBe(115 * 1000);
    setPace(g, 'short');
    advancePhase(g, 1000, seeded());
    expect(g.phaseEndsAt).toBe(1000 + 40 * 1000);
  });
});

describe('보물 상자', () => {
  it('상자 칸을 점령하면 열리고 리빌·로그에 남는다', () => {
    const { g, rng } = game(0);
    const team = g.players.p1.teamId;
    const box = Object.values(g.tiles).find((t) => t.treasure)!;
    // 상자 칸 옆까지 우리 땅으로 만든 뒤 출격
    box.ownerTeamId = null;
    const nb = Object.values(g.tiles).find((t) => !t.isBase && !t.treasure && Math.max(Math.abs(t.q - box.q), Math.abs(t.r - box.r), Math.abs(t.q + t.r - box.q - box.r)) === 1)!;
    nb.ownerTeamId = team;
    g.phase = 'DEPLOY';
    g.players.p1.paint = 30;
    const res = applyAction(g, 'p1', { type: 'deploy:set', tileKey: box.key, action: 'CAPTURE', paint: 20 }, 1, rng);
    expect(res.ok).toBe(true);
    resolveRound(g, 2, rng);
    expect(g.tiles[box.key].ownerTeamId).toBe(team);
    expect(g.tiles[box.key].treasure).toBe(false);
    expect(g.lastReveal?.treasures?.[0]?.tileKey).toBe(box.key);
    expect(g.players.p1.receipt?.detail).toContain('보물 상자');
  });

  it('열린 만큼 라운드 시작 때 중립 초원에 새로 떨어진다', () => {
    const { g, rng } = game();
    for (const t of Object.values(g.tiles)) t.treasure = false;
    const k = spawnTreasure(g, 0, rng);
    expect(k).not.toBeNull();
    expect(g.tiles[k!].terrain).toBe('MEADOW');
    expect(g.tiles[k!].ownerTeamId).toBeNull();
  });

  it('한 라운드에 여러 개 열리면 다음 라운드 시작 때 그만큼 다시 채운다', () => {
    const { g, rng } = game();
    for (const t of Object.values(g.tiles)) t.treasure = false;
    g.phase = 'REVEAL';
    advancePhase(g, 5000, rng); // 2라운드 시작
    expect(Object.values(g.tiles).filter((t) => t.treasure).length).toBe(g.teams.length);
  });

  it('공개 화면에는 상자 위치만 보이고 내용은 열 때 정해진다', () => {
    const { g } = game();
    const pub = projectPublic(g, 0);
    expect(pub.tiles.filter((t) => t.treasure).length).toBe(g.teams.length);
    expect(JSON.stringify(pub)).not.toMatch(/PAINT|CARD|EMPTY/);
  });
});

describe('학생 폰 비밀 기믹', () => {
  it('황금 붓: 정해진 라운드 충전 중에만 보이고 한 번만 +8', () => {
    const { g, rng } = game();
    const p = g.players.p1;
    p.secret.brushRound = 1;
    expect(projectPrivate(g, 'p1')!.secret.brushSpot).not.toBeNull();
    const before = p.paint;
    expect(applyAction(g, 'p1', { type: 'secret:brush' }, 10, rng).ok).toBe(true);
    expect(p.paint).toBe(before + SECRET_BRUSH_PAINT);
    expect(applyAction(g, 'p1', { type: 'secret:brush' }, 20, rng).ok).toBe(false);
    expect(projectPrivate(g, 'p1')!.secret.brushSpot).toBeNull();
    expect(p.stats.secrets).toBe(1);
  });

  it('황금 붓: 다른 라운드에는 눌러도 아무 일 없다', () => {
    const { g, rng } = game();
    g.players.p1.secret.brushRound = 2;
    expect(projectPrivate(g, 'p1')!.secret.brushSpot).toBeNull();
    expect(applyAction(g, 'p1', { type: 'secret:brush' }, 10, rng).ok).toBe(false);
  });

  it('행운 문제는 한 판 최대 2번', () => {
    const { g } = game();
    const always = () => 0; // 항상 행운
    for (let i = 0; i < 6; i++) {
      applyAction(g, 'p1', { type: 'quiz:pick', difficulty: 'easy' }, 100 + i, always);
      const q = g.questions.find((x) => x.id === g.players.p1.currentQuestionId)!;
      applyAction(g, 'p1', { type: 'quiz:answer', questionId: q.id, answer: q.answer }, 100 + i, always);
    }
    expect(g.players.p1.secret.lucky).toBe(SECRET_LUCKY_MAX);
  });

  it('엠블럼 연타 이스터에그는 한 번만 세고, 결산에 비밀 탐험가로 공개된다', () => {
    const { g, rng } = game();
    applyAction(g, 'p1', { type: 'secret:tap' }, 1, rng);
    applyAction(g, 'p1', { type: 'secret:tap' }, 2, rng);
    expect(g.players.p1.stats.secrets).toBe(1);
    expect(projectPrivate(g, 'p1')!.secret.explorer).toBe(true);
    setMaxRounds(g, 3, 3);
    let now = 10;
    while (g.phase !== 'RESULT') advancePhase(g, (now += 1000), rng);
    const aw = projectPublic(g, now).awards!;
    expect(aw.classAwards.find((a) => a.id === 'explorer')?.name).toBe('지우');
  });

  it('엠블럼 연타는 결산·로비에서 세지 않는다 (어워드 사후 변경 방지)', () => {
    const { g, rng } = game();
    g.phase = 'RESULT';
    applyAction(g, 'p1', { type: 'secret:tap' }, 1, rng);
    expect(g.players.p1.stats.secrets).toBe(0);
  });

  it('공개 상태에는 비밀 기믹 정보가 없다', () => {
    const { g } = game();
    const pub = JSON.stringify(projectPublic(g, 0));
    expect(pub).not.toContain('brush');
    expect(pub).not.toContain('lucky');
  });
});
