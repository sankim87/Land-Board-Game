import { describe, expect, it } from 'vitest';
import { runBotActionsForPhase, spawnBots } from '../engine/bots.js';
import { JunctionEngine } from '../engine/junctionEngine.js';
import { MYSTERY_BOX_TABLE, rollMysteryBox, targetBoxCount } from '../engine/surprises.js';
import {
  computeDistanceMap,
  createJunctionMap,
  edgeIdOf,
  validateJunctionMap,
} from '../shared/maps.js';

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function edgeSignature(engine: JunctionEngine): string {
  return Object.values(engine.map.edges)
    .map((e) => `${e.id}:${e.kind[0]}`)
    .sort()
    .join('|');
}

function playRound(engine: JunctionEngine, rng: () => number) {
  runBotActionsForPhase(engine, rng);
  engine.advancePhase(); // QUIZ -> NEGOTIATE
  runBotActionsForPhase(engine, rng);
  engine.advancePhase(); // -> FINALIZE
  runBotActionsForPhase(engine, rng);
  engine.advancePhase(); // -> RESOLVE
}

describe('판마다 달라지는 맵', () => {
  it('shuffle·chaos 맵은 세 크기 모두 연결·공용 연결·막다른 역 없음 검사를 통과한다', () => {
    for (const preset of ['6x6', '8x8', '10x10'] as const) {
      for (const variation of ['shuffle', 'chaos'] as const) {
        for (let i = 0; i < 40; i += 1) {
          const map = createJunctionMap(preset, { variation, rng: mulberry32(i * 31 + preset.length) });
          expect(map.variation).toBe(variation);
          expect(validateJunctionMap(map)).toEqual({ ok: true, problems: [] });
        }
      }
    }
  });

  it('shuffle 맵에는 끊긴(어긋난) 선로가 있고 판마다 배치가 다르다', () => {
    const sigs = new Set<string>();
    for (let i = 0; i < 12; i += 1) {
      const map = createJunctionMap('8x8', { variation: 'shuffle', rng: mulberry32(100 + i) });
      const full = 8 * 7 * 2 - 6 * 1; // 격자 선로 수 - 다리 없는 강 칸(다리 4개)
      expect(Object.keys(map.edges).length).toBeLessThan(full);
      sigs.add(Object.values(map.edges).map((e) => `${e.id}:${e.kind}`).sort().join('|'));
    }
    expect(sigs.size).toBe(12);
  });

  it('classic 맵은 예전과 같고 검증도 통과한다', () => {
    const a = createJunctionMap('8x8');
    const b = createJunctionMap('8x8', { variation: 'classic' });
    expect(Object.keys(a.edges)).toEqual(Object.keys(b.edges));
    expect(validateJunctionMap(a).ok).toBe(true);
  });

  it('새 게임마다 맵과 시작역이 바뀌고, 모든 시작역·목적지는 공용 선로만으로 갈 수 있다', () => {
    const maps = new Set<string>();
    const starts = new Set<string>();
    for (let g = 0; g < 8; g += 1) {
      const engine = new JunctionEngine(`M${g}`, 'host');
      spawnBots(engine, 6);
      expect(engine.startGame({ totalRounds: 5, rng: mulberry32(g + 7) }).ok).toBe(true);
      maps.add(edgeSignature(engine));
      for (const t of engine.trains.values()) {
        starts.add(t.stationId);
        const dist = computeDistanceMap(engine.map, t.stationId, (e) => e.kind === 'public');
        expect(dist.has(t.currentDelivery.destinationStationId)).toBe(true);
      }
    }
    expect(maps.size).toBe(8);
    // 예전에는 6명 게임 20판에서 시작역이 8곳뿐이었다.
    expect(starts.size).toBeGreaterThan(12);
  });
});

describe('물음표 상자', () => {
  it('확률표 합은 100이고 모든 결과가 실제로 나온다', () => {
    expect(MYSTERY_BOX_TABLE.reduce((s, r) => s + r.weight, 0)).toBe(100);
    const rng = mulberry32(5);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i += 1) seen.add(rollMysteryBox(rng).effect);
    expect(seen.size).toBe(MYSTERY_BOX_TABLE.length);
  });

  it('시작할 때 상자가 놓이고, 열차 시작역·목적지 위에는 없다', () => {
    const engine = new JunctionEngine('B1', 'host');
    spawnBots(engine, 8);
    engine.startGame({ totalRounds: 5, rng: mulberry32(11) });
    const boxes = engine.map.mysteryBoxes ?? [];
    expect(boxes.length).toBe(targetBoxCount('normal', engine.trains.size, Object.keys(engine.map.stations).length));
    for (const t of engine.trains.values()) {
      expect(boxes.some((b) => b.stationId === t.stationId)).toBe(false);
      expect(boxes.some((b) => b.stationId === t.currentDelivery.destinationStationId)).toBe(false);
    }
    // 공개 보드에 상자 위치는 있지만 내용은 없다.
    const pub = engine.projectPublicBoard();
    expect(pub.map.mysteryBoxes?.length).toBe(boxes.length);
    expect(JSON.stringify(pub.map.mysteryBoxes)).not.toMatch(/effect|credits|points/);
  });

  it('상자를 끄면 하나도 없다', () => {
    const engine = new JunctionEngine('B2', 'host');
    spawnBots(engine, 6);
    expect(engine.updateSettings({ mysteryBoxes: 'off' }).ok).toBe(true);
    engine.startGame({ totalRounds: 3, rng: mulberry32(3) });
    expect(engine.map.mysteryBoxes).toEqual([]);
  });

  it('열차가 상자 역에 들어가면 상자가 열리고 공개 사건·영수증에 남는다', () => {
    const engine = new JunctionEngine('B3', 'host');
    spawnBots(engine, 4);
    engine.startGame({ totalRounds: 5, rng: mulberry32(21) });
    const train = Array.from(engine.trains.values())[0];
    // 시작역 옆 공용 선로 끝에 상자를 직접 놓고, 그 한 칸만 운행하게 한다.
    const edge = Object.values(engine.map.edges).find(
      (e) =>
        e.kind === 'public' &&
        (e.from === train.stationId || e.to === train.stationId) &&
        (e.from === train.stationId ? e.to : e.from) !== train.currentDelivery.destinationStationId,
    )!;
    const target = edge.from === train.stationId ? edge.to : edge.from;
    engine.map.mysteryBoxes = [{ id: 'box_test', stationId: target, spawnedRound: 0 }];
    engine.advancePhase();
    engine.advancePhase();
    train.draft.routeEdgeIds = [edge.id];
    engine.advancePhase(); // RESOLVE
    const res = engine.lastResolution!;
    expect(res.openedBoxes?.map((b) => b.boxId)).toContain('box_test');
    expect(res.publicEvents.some((e) => e.kind === 'box' && e.trainId === train.id)).toBe(true);
    expect(train.lastReceipt?.boxSummary).toBeTruthy();
    expect(train.stats?.boxesOpened).toBe(1);
    expect((engine.map.mysteryBoxes ?? []).some((b) => b.id === 'box_test')).toBe(false);
  });

  it('도전 문제 상자는 다음 퀴즈 단계에서 한 번만 풀 수 있고, 정답이면 +2C +1점', () => {
    const engine = new JunctionEngine('B4', 'host');
    const me = engine.joinParticipant('지우').participant!;
    spawnBots(engine, 3);
    engine.startGame({ totalRounds: 5, rng: mulberry32(8) });
    const train = engine.trains.get(engine.playerToTrainId.get(me.id)!)!;
    train.pendingBonusQuiz = true;
    engine.advancePhase();
    engine.advancePhase();
    engine.advancePhase();
    engine.advancePhase(); // R2 QUIZ
    const view = engine.projectStudentPrivate(me.id)!;
    expect(view.myBonusQuiz?.question.question).toBeTruthy();
    expect(JSON.stringify(view.myBonusQuiz)).not.toContain('"answer"');
    const before = { c: train.credits, s: train.score };
    const res = engine.submitBonusQuiz(me.id, train.bonusQuiz!.question.answer);
    expect(res.ok && res.correct).toBe(true);
    expect(train.credits).toBe(before.c + 2);
    expect(train.score).toBe(before.s + 1);
    expect(engine.submitBonusQuiz(me.id, 'x').ok).toBe(false);
  });

  it('200판 봇 게임에서 크레딧 음수·점수 NaN이 없고 상자가 실제로 열린다', () => {
    let opened = 0;
    for (let g = 0; g < 40; g += 1) {
      const rng = mulberry32(500 + g);
      const engine = new JunctionEngine(`S${g}`, 'host');
      spawnBots(engine, 6 + (g % 3) * 6);
      engine.updateSettings({ mysteryBoxes: g % 2 ? 'many' : 'normal', mapVariation: g % 4 === 0 ? 'chaos' : 'shuffle' });
      engine.startGame({ totalRounds: 5, rng });
      for (let r = 1; r <= 5; r += 1) {
        playRound(engine, rng);
        opened += engine.lastResolution?.openedBoxes?.length ?? 0;
        for (const t of engine.trains.values()) {
          expect(t.credits).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(t.score)).toBe(true);
          expect(engine.map.stations[t.stationId]).toBeTruthy();
        }
        engine.advancePhase();
      }
      expect(engine.phase).toBe('DEBRIEF');
    }
    expect(opened).toBeGreaterThan(40);
  });
});

describe('교사 라운드·시간 설정', () => {
  it('로비에서 고른 라운드 수와 단계 시간이 게임에 적용된다', () => {
    const engine = new JunctionEngine('R1', 'host');
    spawnBots(engine, 4);
    expect(engine.updateSettings({ rounds: 8, quizSec: 90, negotiateSec: 999 }).ok).toBe(true);
    expect(engine.settings.negotiateSec).toBe(300);
    engine.startGame({});
    expect(engine.totalRounds).toBe(8);
    expect(engine.phaseDurationSec).toBe(90);
    engine.advancePhase();
    expect(engine.phaseDurationSec).toBe(300);
  });

  it('게임 중 라운드를 늘리고 줄일 수 있지만, 지난 라운드보다 적게는 못 줄인다', () => {
    const engine = new JunctionEngine('R2', 'host');
    spawnBots(engine, 4);
    engine.startGame({ totalRounds: 3, rng: mulberry32(2) });
    const rng = mulberry32(9);
    playRound(engine, rng);
    engine.advancePhase(); // R2 QUIZ
    expect(engine.setTotalRounds(1).ok).toBe(false);
    expect(engine.setTotalRounds(6).ok).toBe(true);
    expect(engine.totalRounds).toBe(6);
    expect(engine.setTotalRounds(2).ok).toBe(true); // 이번 라운드가 마지막
    playRound(engine, rng);
    engine.advancePhase();
    expect(engine.phase).toBe('DEBRIEF');
  });

  it('게임 중에는 맵 변형·상자 설정을 못 바꾼다', () => {
    const engine = new JunctionEngine('R3', 'host');
    spawnBots(engine, 4);
    engine.startGame({ totalRounds: 3 });
    expect(engine.updateSettings({ mapVariation: 'chaos' }).ok).toBe(false);
    expect(engine.updateSettings({ mysteryBoxes: 'off' }).ok).toBe(false);
    expect(engine.updateSettings({ quizSec: 45 }).ok).toBe(true);
  });
});

describe('학생 폰 몰래 기믹', () => {
  it('비밀 미션은 내 폰에만 보이고 달성하면 +3점', () => {
    const engine = new JunctionEngine('G1', 'host');
    const me = engine.joinParticipant('지우').participant!;
    spawnBots(engine, 5);
    engine.startGame({ totalRounds: 5, rng: mulberry32(4) });
    const view = engine.projectStudentPrivate(me.id)!;
    expect(view.mySecretMission?.title).toBeTruthy();
    expect(JSON.stringify(engine.projectPublicBoard())).not.toContain(view.mySecretMission!.title);

    const train = engine.trains.get(engine.playerToTrainId.get(me.id)!)!;
    train.stats = {
      bridgesCrossed: 9,
      boxesOpened: 9,
      edgesBuilt: 9,
      passesGiven: 9,
      landmarksVisited: Object.keys(engine.map.stations).slice(0, 9),
      quizCorrect: 99,
    };
    const before = train.score;
    engine.advancePhase();
    engine.advancePhase();
    engine.advancePhase();
    expect(train.secretMission?.completed).toBe(true);
    expect(train.lastReceipt?.secretMissionPoints).toBe(3);
    expect(train.score).toBeGreaterThanOrEqual(before + 3);
  });

  it('숨은 동전은 열차당 한 번만 +1C', () => {
    const engine = new JunctionEngine('G2', 'host');
    const me = engine.joinParticipant('지우').participant!;
    spawnBots(engine, 3);
    engine.startGame({ totalRounds: 5 });
    const train = engine.trains.get(engine.playerToTrainId.get(me.id)!)!;
    const c = train.credits;
    expect(engine.secretTap(me.id).found).toBe(true);
    expect(engine.secretTap(me.id).found).toBe(false);
    expect(train.credits).toBe(c + 1);
  });
});

describe('스냅샷', () => {
  it('설정·상자·미션이 내보내기/복원 뒤에도 남는다', () => {
    const engine = new JunctionEngine('Z1', 'host');
    spawnBots(engine, 4);
    engine.updateSettings({ rounds: 7, mysteryBoxes: 'many' });
    engine.startGame({ rng: mulberry32(1) });
    const restored = JunctionEngine.fromSnapshot(structuredClone(engine.exportSnapshot()));
    expect(restored.settings.mysteryBoxes).toBe('many');
    expect(restored.totalRounds).toBe(7);
    expect(restored.map.mysteryBoxes?.length).toBe(engine.map.mysteryBoxes?.length);
    expect(restored.map.edges[edgeIdOf('s_0_0', 's_0_1')]).toBeTruthy();
  });
});

describe('광장 공정성', () => {
  it('섞인 맵에서는 시작하자마자 포위된 광장이 없다(각 광장에 건설할 변이 남는다)', () => {
    for (let g = 0; g < 30; g += 1) {
      const engine = new JunctionEngine(`P${g}`, 'host');
      spawnBots(engine, 6 + (g % 4) * 6);
      engine.startGame({ totalRounds: 5, rng: mulberry32(300 + g) });
      for (const plaza of engine.map.plazas) {
        const open = plaza.edgeIds.filter((id) => engine.map.edges[id]?.kind === 'candidate').length;
        expect(open).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('리뷰 반영: 게임 중 설정 묶음 변경', () => {
  it('게임 중 rounds와 단계 시간을 함께 넘기면 둘 다 적용된다', () => {
    const engine = new JunctionEngine('U1', 'host');
    spawnBots(engine, 4);
    engine.startGame({ totalRounds: 3, rng: mulberry32(12) });
    const res = engine.updateSettings({ rounds: 6, quizSec: 90, negotiateSec: 150 });
    expect(res.ok).toBe(true);
    expect(engine.totalRounds).toBe(6);
    expect(engine.settings.rounds).toBe(6);
    expect(engine.settings.quizSec).toBe(90);
    expect(engine.settings.negotiateSec).toBe(150);
  });

  it('게임 중 잘못된 rounds면 단계 시간도 바뀌지 않는다', () => {
    const engine = new JunctionEngine('U2', 'host');
    spawnBots(engine, 4);
    engine.startGame({ totalRounds: 3, rng: mulberry32(13) });
    const before = engine.settings.quizSec;
    expect(engine.updateSettings({ rounds: 0, quizSec: 90 }).ok).toBe(false);
    expect(engine.settings.quizSec).toBe(before);
  });
});
