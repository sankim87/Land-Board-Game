// ============================================================================
// 컬러 아틀라스 v2 에셋 목록 (객체별 1파일).
// 나노바나나 이미지(투명 PNG)를 쓴다. 다시 만들 때는 같은 이름으로 덮어쓴다.
// 규격: docs/color-atlas/nano-banana-prompts.md
// ============================================================================
const BASE = `${import.meta.env.BASE_URL}color-atlas/assets/v2/`;

export const TEAM_IDS = ['coral', 'cobalt', 'gold', 'emerald', 'violet'] as const;
export type AtlasTeamId = (typeof TEAM_IDS)[number];

const FILES = {
  'terrain-meadow': 'terrain-meadow.png',
  'terrain-crystal': 'terrain-crystal.png',
  'terrain-landmark': 'terrain-landmark.png',
  'terrain-capital': 'terrain-capital.png',
  'terrain-harbor': 'terrain-harbor.png',
  'terrain-fog-ruins': 'terrain-fog-ruins.png',
  'hq-coral': 'hq-coral.png',
  'hq-cobalt': 'hq-cobalt.png',
  'hq-gold': 'hq-gold.png',
  'hq-emerald': 'hq-emerald.png',
  'hq-violet': 'hq-violet.png',
  'emblem-coral': 'emblem-coral.png',
  'emblem-cobalt': 'emblem-cobalt.png',
  'emblem-gold': 'emblem-gold.png',
  'emblem-emerald': 'emblem-emerald.png',
  'emblem-violet': 'emblem-violet.png',
  'action-capture': 'action-capture.png',
  'action-shield': 'action-shield.png',
  'action-ink-trap': 'action-ink-trap.png',
  'ui-paint': 'ui-paint.png',
  'ui-trophy': 'ui-trophy.png',
  'board-ocean': 'board-ocean.png',
  'item-treasure': 'item-treasure.png',
  'biome-forest': 'biome-forest.png',
  'biome-hills': 'biome-hills.png',
  'biome-plains': 'biome-plains.png',
  'river-spring': 'river-spring.png',
  'river-straight': 'river-straight.png',
  'river-bend': 'river-bend.png',
  'river-sharp': 'river-sharp.png',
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

/**
 * PNG를 못 불러오면 같은 이름의 SVG 대체본으로 바꾼다.
 * (나노바나나 PNG를 교체하는 중이거나 파일이 빠졌을 때도 화면이 비지 않도록)
 */
export function svgFallback(e: { currentTarget: Element }): void {
  const el = e.currentTarget;
  const attr = el.tagName.toLowerCase() === 'img' ? 'src' : 'href';
  const url = el.getAttribute(attr);
  if (url && url.endsWith('.png')) el.setAttribute(attr, url.replace(/\.png$/, '.svg'));
}
