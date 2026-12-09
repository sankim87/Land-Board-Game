// ============================================================================
// 컬러 아틀라스 v2 에셋 목록 (객체별 1파일).
// 나노바나나 이미지로 바꿀 때는 파일을 같은 이름으로 넣고 이 표의 확장자만 바꾼다.
// 규격: docs/color-atlas/nano-banana-prompts.md
// ============================================================================
const BASE = `${import.meta.env.BASE_URL}color-atlas/assets/v2/`;

export const TEAM_IDS = ['coral', 'cobalt', 'gold', 'emerald', 'violet'] as const;
export type AtlasTeamId = (typeof TEAM_IDS)[number];

const FILES = {
  'terrain-meadow': 'terrain-meadow.svg',
  'terrain-crystal': 'terrain-crystal.svg',
  'terrain-landmark': 'terrain-landmark.svg',
  'terrain-capital': 'terrain-capital.svg',
  'terrain-harbor': 'terrain-harbor.svg',
  'terrain-fog-ruins': 'terrain-fog-ruins.svg',
  'hq-coral': 'hq-coral.svg',
  'hq-cobalt': 'hq-cobalt.svg',
  'hq-gold': 'hq-gold.svg',
  'hq-emerald': 'hq-emerald.svg',
  'hq-violet': 'hq-violet.svg',
  'emblem-coral': 'emblem-coral.svg',
  'emblem-cobalt': 'emblem-cobalt.svg',
  'emblem-gold': 'emblem-gold.svg',
  'emblem-emerald': 'emblem-emerald.svg',
  'emblem-violet': 'emblem-violet.svg',
  'action-capture': 'action-capture.svg',
  'action-shield': 'action-shield.svg',
  'action-ink-trap': 'action-ink-trap.svg',
  'ui-paint': 'ui-paint.svg',
  'ui-trophy': 'ui-trophy.svg',
  'board-ocean': 'board-ocean.svg',
} as const;

export type AtlasAssetKey = keyof typeof FILES;

export function atlasAsset(key: AtlasAssetKey): string {
  return BASE + FILES[key];
}

export function terrainAsset(terrain: string): string | null {
  switch (terrain) {
    case 'MEADOW': return atlasAsset('terrain-meadow');
    case 'CRYSTAL': return atlasAsset('terrain-crystal');
    case 'LANDMARK': return atlasAsset('terrain-landmark');
    case 'CAPITAL': return atlasAsset('terrain-capital');
    case 'HARBOR': return atlasAsset('terrain-harbor');
    case 'FOG_RUINS': return atlasAsset('terrain-fog-ruins');
    default: return null;
  }
}

export const hqAsset = (team: string) => atlasAsset(`hq-${team}` as AtlasAssetKey);
export const emblemAsset = (team: string) => atlasAsset(`emblem-${team}` as AtlasAssetKey);
