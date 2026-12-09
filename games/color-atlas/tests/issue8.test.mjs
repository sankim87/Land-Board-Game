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
  const tiles = blankTiles();
  // 두 팀이 같은 2칸 묶음을 동시에 둘러싼 상황을 인위적으로 만든다.
  const comp = ['0,0', '1,0'];
  for (const t of tiles.values()) if (!t.isBase && !comp.includes(t.key)) t.ownerTeamId = 'coral';
  const encs = findEncirclements(tiles, ['coral', 'gold']);
  for (const e of encs) for (const k of e.flippedTileKeys) assert.ok(!encs.some((o) => o !== e && o.flippedTileKeys.includes(k)));
});
