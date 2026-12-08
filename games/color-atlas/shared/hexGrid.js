import { getScalingConfig } from './scaling.js';
import { TEAM_PALETTES } from './themeTokens.js';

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
 * Generates a balanced hexagonal continent map with symmetric outer-ring Bases,
 * central Golden Capital, Crystal Mountains, and Ancient Landmarks.
 */
export function generateAtlasBoard(studentCount = 16, options = {}) {
  const cfg = getScalingConfig(studentCount);
  const { hexRadius: R, teamCount, landmarkCount, crystalCount } = cfg;
  const advancedMode = Boolean(options.advancedMode);

  const tiles = new Map();
  for (let q = -R; q <= R; q++) {
    const r1 = Math.max(-R, -q - R);
    const r2 = Math.min(R, -q + R);
    for (let r = r1; r <= r2; r++) {
      // For radius 4 (61 total), trim outer 12 edge tiles slightly to hit ~49 land tiles if requested
      const dist = hexDistance({ q: 0, r: 0 }, { q, r });
      if (R === 4 && dist === 4 && (Math.abs(q) === 2 && Math.abs(r) === 2 || Math.abs(q) === 1 && Math.abs(r) === 3 || Math.abs(q) === 3 && Math.abs(r) === 1)) {
        continue;
      }
      const key = hexKey(q, r);
      tiles.set(key, {
        key,
        q,
        r,
        label: formatCoordLabel(q, r, R),
        terrain: 'MEADOW',
        ownerTeamId: null,
        isBase: false,
        shield: null,   // { teamId, expiresAfterRound }
        inkTrap: null,  // { teamId, expiresAfterRound }
        firstCaptured: false,
      });
    }
  }

  // Center tile = Golden Capital
  const center = tiles.get(hexKey(0, 0));
  if (center) {
    center.terrain = 'CAPITAL';
  }

  // Place team bases symmetrically on outer ring
  const outerTiles = [...tiles.values()]
    .filter((t) => hexDistance({ q: 0, r: 0 }, t) === R)
    .sort((a, b) => Math.atan2(a.r + a.q * 0.5, a.q) - Math.atan2(b.r + b.q * 0.5, b.q));

  const teams = TEAM_PALETTES.slice(0, teamCount);
  const baseKeys = new Set();
  for (let i = 0; i < teamCount; i++) {
    const idx = Math.floor((i * outerTiles.length) / teamCount);
    const baseTile = outerTiles[idx];
    if (baseTile) {
      baseTile.terrain = 'BASE';
      baseTile.ownerTeamId = teams[i].id;
      baseTile.isBase = true;
      baseTile.firstCaptured = true;
      baseKeys.add(baseTile.key);
    }
  }

  // Place Landmarks on ring 2 (balanced angular spread)
  const ring2 = [...tiles.values()]
    .filter((t) => hexDistance({ q: 0, r: 0 }, t) === 2 && !baseKeys.has(t.key))
    .sort((a, b) => Math.atan2(a.r + a.q * 0.5, a.q) - Math.atan2(b.r + b.q * 0.5, b.q));
  for (let i = 0; i < landmarkCount && ring2.length > 0; i++) {
    const idx = Math.floor((i * ring2.length) / landmarkCount);
    ring2[idx].terrain = 'LANDMARK';
  }

  // Place Crystal Mountains on ring 1 (and ring 2 gaps)
  const ring1 = [...tiles.values()]
    .filter((t) => hexDistance({ q: 0, r: 0 }, t) === 1)
    .sort((a, b) => Math.atan2(a.r + a.q * 0.5, a.q) - Math.atan2(b.r + b.q * 0.5, b.q));
  for (let i = 0; i < crystalCount && ring1.length > 0; i++) {
    const idx = Math.floor((i * ring1.length) / crystalCount);
    ring1[idx].terrain = 'CRYSTAL';
  }

  // Optional advanced terrain (Harbor / Fog Ruins)
  if (advancedMode) {
    const meadows = [...tiles.values()].filter((t) => t.terrain === 'MEADOW');
    if (meadows.length >= 4) {
      meadows[0].terrain = 'HARBOR';
      meadows[Math.floor(meadows.length / 2)].terrain = 'HARBOR';
      meadows[Math.floor(meadows.length / 3)].terrain = 'FOG_RUINS';
      meadows[Math.floor((meadows.length * 2) / 3)].terrain = 'FOG_RUINS';
    }
  }

  return { config: cfg, teams, tiles };
}
