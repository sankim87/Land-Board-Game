import { getScalingConfig } from './scaling.js';
import { TEAM_PALETTES } from './themeTokens.js';
import { BOARD_LAYOUTS } from './boardLayouts.js';
import { buildLandKeys } from './layoutMetrics.js';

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
 * 팀 수별 고정 배치표(boardLayouts.js)로 대칭 보드를 만든다 (이슈 #8 R-2).
 * 본부·랜드마크·크리스탈 좌표는 손으로 검증한 표를 쓰고, 중앙(0,0)은 항상 황금 수도다.
 */
export function generateAtlasBoard(studentCount = 16, options = {}) {
  const cfg = getScalingConfig(studentCount);
  const teamCount = options.teamCount ?? cfg.teamCount;
  const layout = BOARD_LAYOUTS[teamCount];
  if (!layout) throw new Error(`지원하지 않는 팀 수: ${teamCount}`);
  const R = layout.radius;
  const advancedMode = Boolean(options.advancedMode);

  const tiles = new Map();
  for (const key of buildLandKeys(R, layout.trimCorners)) {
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
    teams,
    tiles,
  };
}
