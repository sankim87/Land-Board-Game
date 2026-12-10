import { getScalingConfig } from './scaling.js';
import { TEAM_PALETTES } from './themeTokens.js';
import { BOARD_LAYOUTS } from './boardLayouts.js';
import { buildLandKeys } from './layoutMetrics.js';
import { generateRandomLayout } from './randomLayout.js';

export const HEX_DIRS = Object.freeze([
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
]);

export function hexKey(q, r) {
  return `${q},${r}`;
}

export function hexDistance(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = (-a.q - a.r) - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

export function getNeighbors(q, r) {
  return HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr, key: hexKey(q + dq, r + dr) }));
}

export function formatCoordLabel(q, r, radius) {
  const rowIdx = r + radius; // 0..2*radius
  const colIdx = q + radius + 1;
  const rowChar = String.fromCharCode(65 + Math.max(0, Math.min(25, rowIdx)));
  return `${rowChar}${colIdx}`;
}

/**
 * 보드를 만든다. 중앙(0,0)은 항상 황금 수도다.
 * - options.rng가 있으면 매 판 랜덤 보드 (randomLayout.js: 호수·본부·랜드마크·크리스탈·보물 상자 위치가 바뀜, 공정성 지표 통과)
 * - options.layout으로 미리 만든 배치를 넘길 수도 있다.
 * - 둘 다 없으면 팀 수별 고정 배치표(boardLayouts.js, 이슈 #8 R-2)
 */
export function generateAtlasBoard(studentCount = 16, options = {}) {
  const cfg = getScalingConfig(studentCount);
  const teamCount = options.teamCount ?? cfg.teamCount;
  const fixed = BOARD_LAYOUTS[teamCount];
  if (!fixed) throw new Error(`지원하지 않는 팀 수: ${teamCount}`);
  const layout =
    options.layout ??
    (options.rng
      ? generateRandomLayout(teamCount, options.rng)
      : { ...fixed, land: buildLandKeys(fixed.radius, fixed.trimCorners), lakes: [], treasures: [], source: 'fixed' });
  const R = layout.radius;
  const advancedMode = Boolean(options.advancedMode);
  const treasureSet = new Set(layout.treasures ?? []);

  const tiles = new Map();
  for (const key of layout.land) {
    const [q, r] = key.split(',').map(Number);
    tiles.set(key, {
      key,
      q,
      r,
      label: formatCoordLabel(q, r, R),
      terrain: 'MEADOW',
      ownerTeamId: null,
      isBase: false,
      shield: null, // { teamId, expiresAfterRound }
      inkTrap: null, // { teamId, expiresAfterRound }
      firstCaptured: false,
      treasure: treasureSet.has(key), // 보물 상자: 처음 점령한 팀이 연다 (내용은 열 때 정해진다)
    });
  }

  tiles.get(hexKey(0, 0)).terrain = 'CAPITAL';

  const teams = TEAM_PALETTES.slice(0, teamCount);
  layout.bases.forEach((key, i) => {
    const t = tiles.get(key);
    t.terrain = 'BASE';
    t.ownerTeamId = teams[i].id;
    t.isBase = true;
    t.firstCaptured = true;
  });
  for (const key of layout.landmarks) tiles.get(key).terrain = 'LANDMARK';
  for (const key of layout.crystals) tiles.get(key).terrain = 'CRYSTAL';

  if (advancedMode) {
    // 심화 지형: 본부에서 같은 거리(3)에 있는 초원 중 첫 칸들을 항구/안개 유적으로 (실험용)
    const meadows = [...tiles.values()].filter((t) => t.terrain === 'MEADOW');
    if (meadows.length >= 4) {
      meadows[0].terrain = 'HARBOR';
      meadows[meadows.length - 1].terrain = 'HARBOR';
      meadows[Math.floor(meadows.length / 3)].terrain = 'FOG_RUINS';
      meadows[Math.floor((meadows.length * 2) / 3)].terrain = 'FOG_RUINS';
    }
  }

  return {
    config: { ...cfg, teamCount, hexRadius: R, landmarkCount: layout.landmarks.length, crystalCount: layout.crystals.length, landTiles: tiles.size },
    layout: { source: layout.source ?? 'fixed', lakes: layout.lakes ?? [], treasures: [...treasureSet] },
    teams,
    tiles,
  };
}
