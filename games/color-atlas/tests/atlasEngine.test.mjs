import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAtlasBoard, hexKey } from '../shared/hexGrid.js';
import { getScalingConfig } from '../shared/scaling.js';
import {
  distributeCrystalBonus,
  getLegalCaptureTargets,
  placeTacticalDefense,
  findEncirclements,
  calculateLandmarkRouteBonus,
  resolvePhase3Round,
  calculateTeamScore,
} from '../engine/boardResolver.js';
import { parseQuizCsv } from '../../../platform/csv/quizCsvParser.js';

test('Audit #5: Crystal +30 round-robin integer split applied AFTER 30-paint carryover cap', () => {
  // 4 players with [45, 20, 30, 10] -> capped to [30, 20, 30, 10] -> +[8, 8, 7, 7]
  const res1 = distributeCrystalBonus([45, 20, 30, 10], 1, 0);
  assert.deepEqual(res1.paints, [38, 28, 37, 17]);
  assert.equal(res1.nextOffset, 2);

  // Next round cyclic offset starts at index 2 -> +[7, 7, 8, 8]
  const res2 = distributeCrystalBonus([10, 10, 10, 10], 1, res1.nextOffset);
  assert.deepEqual(res2.paints, [17, 17, 18, 18]);
  assert.equal(res2.nextOffset, 0);

  // Zero active players guard
  const empty = distributeCrystalBonus([], 2, 0);
  assert.deepEqual(empty.paints, []);
});

test('Audit #7: Auto-scaling adjusts team count and underdog recipient count (3 teams -> 1 underdog)', () => {
  assert.equal(getScalingConfig(9).teamCount, 3);
  assert.equal(getScalingConfig(9).underdogRecipientCount, 1);
  assert.equal(getScalingConfig(16).teamCount, 4);
  assert.equal(getScalingConfig(16).underdogRecipientCount, 2);
  assert.equal(getScalingConfig(28).teamCount, 5);
  assert.equal(getScalingConfig(28).hexRadius, 4);
});

test('Audit #1 & #2: Encirclement flips surrounded 1..4 tiles, excludes Base components & 1-contact coastline', () => {
  const { tiles } = generateAtlasBoard(16);
  // Surround center (0,0) with coral on all 6 ring-1 neighbors
  const ring1 = [[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
  for (const [q, r] of ring1) {
    tiles.get(hexKey(q, r)).ownerTeamId = 'coral';
  }
  const encs = findEncirclements(tiles, ['coral', 'cobalt', 'gold', 'emerald']);
  const coralEnc = encs.find((e) => e.teamId === 'coral');
  assert.ok(coralEnc, 'Center tile (0,0) should be encircled by coral');
  assert.deepEqual(coralEnc.flippedTileKeys, ['0,0']);
  assert.equal(coralEnc.bonusPoints, 10);

  // Verify Base tiles are NEVER encircled even if surrounded
  const cobaltBase = [...tiles.values()].find((t) => t.isBase && t.ownerTeamId === 'cobalt');
  assert.ok(cobaltBase);
  for (const t of tiles.values()) {
    if (t.key !== cobaltBase.key && !t.isBase) t.ownerTeamId = 'coral';
  }
  const baseCheck = findEncirclements(tiles, ['coral']);
  const flippedBase = baseCheck.some((e) => e.flippedTileKeys.includes(cobaltBase.key));
  assert.equal(flippedBase, false, 'Opponent Base tile must NEVER be encircled');
});

test('Audit #4: Shield Prism blocks all attacks once, Ink Trap evaporates 50% paint & fails capture', () => {
  const { tiles } = generateAtlasBoard(12);
  const target = tiles.get(hexKey(0, 1));
  target.ownerTeamId = 'cobalt';
  target.firstCaptured = true;

  const placed = placeTacticalDefense(target, 'SHIELD', 'cobalt', 2);
  assert.equal(placed.ok, true);
  assert.equal(placed.cost, 15);

  // Duplicate placement rejected (no double charge)
  const dup = placeTacticalDefense(target, 'SHIELD', 'cobalt', 2);
  assert.equal(dup.ok, false);

  const res = resolvePhase3Round({
    tiles,
    deployments: [{ tileKey: target.key, teamId: 'coral', investedPaint: 50, memberCount: 3, lightningQuizCorrect: true }],
    prevRoundRanks: new Map([['coral', 2], ['cobalt', 1]]),
    currentRound: 2,
    teamIds: ['coral', 'cobalt', 'gold', 'emerald'],
  });
  assert.equal(res.events[0].type, 'SHIELD_BLOCKED');
  assert.equal(target.ownerTeamId, 'cobalt');
  assert.equal(target.shield, null, 'Shield expires immediately after blocking');

  // Now test Ink Trap
  const trapPlaced = placeTacticalDefense(target, 'INK_TRAP', 'cobalt', 3);
  assert.equal(trapPlaced.ok, true);
  const res2 = resolvePhase3Round({
    tiles,
    deployments: [{ tileKey: target.key, teamId: 'coral', investedPaint: 30, memberCount: 1, lightningQuizCorrect: false }],
    prevRoundRanks: new Map([['coral', 2], ['cobalt', 1]]),
    currentRound: 3,
    teamIds: ['coral', 'cobalt', 'gold', 'emerald'],
  });
  assert.equal(res2.events[0].type, 'INK_TRAP_TRIGGERED');
  assert.equal(res2.events[0].victims[0].lostPaint, 15);
  assert.equal(target.ownerTeamId, 'cobalt');
});

test('v1.4 Capital first-capture gate & tie-breakers', () => {
  const { tiles } = generateAtlasBoard(12);
  const cap = tiles.get(hexKey(0, 0));
  assert.equal(cap.terrain, 'CAPITAL');

  // Both teams fail gate quiz -> remains neutral
  const failRes = resolvePhase3Round({
    tiles,
    deployments: [
      { tileKey: '0,0', teamId: 'coral', investedPaint: 40, memberCount: 2, lightningQuizCorrect: true, gateQuizCorrect: false },
      { tileKey: '0,0', teamId: 'cobalt', investedPaint: 30, memberCount: 1, lightningQuizCorrect: false, gateQuizCorrect: false },
    ],
    prevRoundRanks: new Map([['coral', 1], ['cobalt', 2]]),
    currentRound: 2,
    teamIds: ['coral', 'cobalt', 'gold', 'emerald'],
  });
  assert.equal(failRes.events[0].type, 'GATE_FAILED_NEUTRAL');
  assert.equal(cap.ownerTeamId, null);

  // Both pass gate quiz with equal combat power -> lower previous rank (rank 3 > rank 1) wins
  const tieRes = resolvePhase3Round({
    tiles,
    deployments: [
      { tileKey: '0,0', teamId: 'coral', investedPaint: 20, memberCount: 1, lightningQuizCorrect: false, gateQuizCorrect: true },
      { tileKey: '0,0', teamId: 'cobalt', investedPaint: 20, memberCount: 1, lightningQuizCorrect: false, gateQuizCorrect: true },
    ],
    prevRoundRanks: new Map([['coral', 1], ['cobalt', 3]]),
    currentRound: 2,
    teamIds: ['coral', 'cobalt', 'gold', 'emerald'],
  });
  assert.equal(cap.ownerTeamId, 'cobalt');
  assert.equal(tieRes.events[0].tieReason, 'UNDERDOG_TIEBREAK');
});

test('Audit #6: Landmark route bonus evaluates connected components independently', () => {
  const { tiles } = generateAtlasBoard(12);
  // Make two separate connected pairs of landmarks (2 + 2 = +15 + +15 = +30, NOT +50)
  for (const t of tiles.values()) {
    t.terrain = 'MEADOW';
    t.ownerTeamId = null;
  }
  const setLm = (q, r) => {
    const t = tiles.get(hexKey(q, r));
    t.terrain = 'LANDMARK';
    t.ownerTeamId = 'emerald';
  };
  setLm(-2, 0); setLm(-1, 0); // Component A (2 landmarks)
  setLm(2, 0);  setLm(1, 0);  // Component B (2 landmarks), separated by (0,0)

  const splitRes = calculateLandmarkRouteBonus(tiles, 'emerald', false);
  assert.equal(splitRes.totalBonus, 30);

  // Bridge (0,0) -> now 1 connected component of 4 landmarks = +50 (5R Fever = +100)
  tiles.get(hexKey(0, 0)).ownerTeamId = 'emerald';
  const mergedRes = calculateLandmarkRouteBonus(tiles, 'emerald', true);
  assert.equal(mergedRes.totalBonus, 100);
});

test('CSV parser handles UTF-8 BOM, quoted commas, GOLD 2x paint, and short-answer fallback', () => {
  const csv = '\uFEFFquestion,answer,choice1,choice2,choice3,choice4,difficulty,bonus\n' +
    '"광합성 산물인 포도당과, 함께 생성되는 기체는?",산소,산소,이산화탄소,질소,수소,HARD,GOLD\n' +
    '대한민국의 수도는?,서울,,,,,EASY,\n';
  const parsed = parseQuizCsv(csv);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].paintReward, 50); // HARD 25 * 2 (GOLD)
  assert.equal(parsed.questions[0].type, 'MULTIPLE_CHOICE');
  assert.equal(parsed.questions[1].type, 'SHORT_ANSWER');
  assert.equal(parsed.questions[1].paintReward, 10);
});
