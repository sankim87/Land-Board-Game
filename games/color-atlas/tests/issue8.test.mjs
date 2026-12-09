import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAtlasBoard, hexKey } from '../shared/hexGrid.js';
import { evaluateLayout } from '../shared/layoutMetrics.js';
import { BOARD_LAYOUTS } from '../shared/boardLayouts.js';
import { resolvePhase3Round, findEncirclements } from '../engine/boardResolver.js';

const blankTiles = () => {
  const { tiles } = generateAtlasBoard(16, { teamCount: 4 });
  for (const t of tiles.values()) {
    if (!t.isBase) { t.terrain = 'MEADOW'; t.ownerTeamId = null; t.firstCaptured = false; }
  }
  return tiles;
};
const run = (tiles, deployments, extra = {}) =>
  resolvePhase3Round({ tiles, deployments, prevRoundRanks: new Map(), currentRound: 1, teamIds: ['coral', 'cobalt', 'gold', 'emerald'], ...extra });

test('R-1: NaN, negative, string paint never throws and is rejected', () => {
  const tiles = blankTiles();
  const bad = [NaN, -50, '30', Infinity, 1.5];
  for (const p of bad) {
    const res = run(tiles, [
      { tileKey: '0,1', teamId: 'coral', investedPaint: 20, memberCount: 1 },
      { tileKey: '0,1', teamId: 'cobalt', investedPaint: p, memberCount: 1 },
    ]);
    assert.ok(res.events.some((e) => e.type === 'DEPLOYMENT_REJECTED'));
  }
});

test('R-1: paint above balance is rejected when caps are given', () => {
  const tiles = blankTiles();
  const res = run(tiles, [{ tileKey: '0,1', teamId: 'coral', investedPaint: 99, memberCount: 1 }], { maxPaintByTeam: new Map([['coral', 40]]) });
  assert.equal(res.events[0].reason, 'PAINT_OVER_BALANCE');
  assert.equal(tiles.get('0,1').ownerTeamId, null);
});

test('R-2: 3/4/5-team boards: every fairness metric differs by at most 1 between teams', () => {
  for (const n of [3, 4, 5]) {
    const { tiles, teams } = generateAtlasBoard(n === 3 ? 9 : n === 4 ? 16 : 28);
    assert.equal(teams.length, n);
    const L = BOARD_LAYOUTS[n];
    const m = evaluateLayout({ land: [...tiles.keys()], bases: L.bases, landmarks: L.landmarks, crystals: L.crystals });
    for (const [k, v] of Object.entries(m.spread)) assert.ok(v <= 1, `${n} teams ${k} spread ${v}`);
    assert.equal(tiles.get('0,0').terrain, 'CAPITAL');
    assert.equal([...tiles.values()].filter((t) => t.isBase).length, n);
  }
});

test('R-3: below-minimum investment cannot capture neutral land', () => {
  const tiles = blankTiles();
  tiles.get('0,1').terrain = 'CRYSTAL';
  const res = run(tiles, [{ tileKey: '0,1', teamId: 'coral', investedPaint: 0, memberCount: 1, gateQuizCorrect: true }]);
  assert.equal(tiles.get('0,1').ownerTeamId, null);
  assert.equal(res.events[0].type, 'BELOW_MIN_INVEST');
  run(tiles, [{ tileKey: '0,1', teamId: 'coral', investedPaint: 25, memberCount: 1, gateQuizCorrect: true }]);
  assert.equal(tiles.get('0,1').ownerTeamId, 'coral');
});

test('R-4: encirclement flip removes the previous owner shield', () => {
  const tiles = blankTiles();
  const ring = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  for (const [q, r] of ring) tiles.get(hexKey(q, r)).ownerTeamId = 'gold';
  tiles.get('0,0').ownerTeamId = 'coral';
  tiles.get('0,0').shield = { teamId: 'coral', expiresAfterRound: 5 };
  run(tiles, []);
  assert.equal(tiles.get('0,0').ownerTeamId, 'gold');
  assert.equal(tiles.get('0,0').shield, null);
});

test('R-5: two deployments from the same team are summed into one', () => {
  const tiles = blankTiles();
  const res = run(tiles, [
    { tileKey: '0,1', teamId: 'coral', investedPaint: 10, memberCount: 1, playerId: 'a' },
    { tileKey: '0,1', teamId: 'coral', investedPaint: 10, memberCount: 1, playerId: 'b' },
  ]);
  assert.equal(tiles.get('0,1').ownerTeamId, 'coral');
  assert.equal(res.events.at(-1).type === 'SOLO_CAPTURE' || res.events.some((e) => e.type === 'SOLO_CAPTURE'), true);
});

test('R-6: ink trap owner still captures after the trap removes the enemy', () => {
  const tiles = blankTiles();
  tiles.get('0,1').inkTrap = { teamId: 'coral', expiresAfterRound: 2 };
  const res = run(tiles, [
    { tileKey: '0,1', teamId: 'coral', investedPaint: 30, memberCount: 1 },
    { tileKey: '0,1', teamId: 'gold', investedPaint: 40, memberCount: 1 },
  ]);
  assert.ok(res.events.some((e) => e.type === 'INK_TRAP_TRIGGERED'));
  assert.equal(tiles.get('0,1').ownerTeamId, 'coral');
});

test('R-8: an encirclement group with any contested tile is not flipped at all', () => {
  // 작은 섬: 코랄의 포위 후보 {-1,-1, 0,-1, -1,0}와 골드의 포위 후보 {-1,-1, 0,-2}가 -1,-1에서 겹친다.
  const layout = [
    ['-2,1', 'coral'], ['-1,-1', null], ['-1,0', 'gold'], ['-1,1', 'coral'], ['0,-2', 'coral'],
    ['0,-1', 'gold'], ['0,0', 'coral'], ['1,-1', 'coral'], ['1,1', 'coral'], ['2,0', 'gold'],
  ];
  const tiles = new Map(layout.map(([key, owner]) => {
    const [q, r] = key.split(',').map(Number);
    return [key, { key, q, r, label: key, terrain: 'MEADOW', ownerTeamId: owner, isBase: false, shield: null, inkTrap: null }];
  }));
  const encs = findEncirclements(tiles, ['coral', 'gold']);
  // 예전 방식이면 코랄이 겹치지 않은 0,-1과 -1,0 두 칸만 뒤집었다.
  assert.equal(encs.find((e) => e.teamId === 'coral'), undefined);
  for (const e of encs) assert.ok(!e.flippedTileKeys.includes('-1,-1'));
  assert.ok(encs.some((e) => e.teamId === 'gold' && e.flippedTileKeys.length === 4));
});
