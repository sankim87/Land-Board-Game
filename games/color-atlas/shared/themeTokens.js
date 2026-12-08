/**
 * A2 Vivid Paper Atlas + Luminous FX Layer (Issue #1 v1.4 WCAG AA Confirmed)
 */
export const STAGE_TOKENS = Object.freeze({
  bgStage: '#F5EFE4',
  surfaceCard: '#FFFFFF',
  surfaceSubtle: '#FAF8F4',
  inkPrimary: '#1E293B',
  inkMuted: '#475569',
  atlasOceanStart: '#38BDF8',
  atlasOceanEnd: '#0EA5E9',
  atlasRim: '#F5EAD6',
  capitalPedestal: '#1E293B',
});

export const TEAM_PALETTES = Object.freeze([
  {
    id: 'coral',
    name: '코랄 파이어',
    main: '#F43F5E',
    header: '#E11D48',
    headerText: '#FFFFFF', // WCAG AA >= 4.5:1
    border: '#9F1239',
    pattern: 'diagonal',
    emblem: 'team-coral.svg',
  },
  {
    id: 'cobalt',
    name: '코발트 웨이브',
    main: '#2563EB',
    header: '#2563EB',
    headerText: '#FFFFFF',
    border: '#1E3A8A',
    pattern: 'wave',
    emblem: 'team-cobalt.svg',
  },
  {
    id: 'gold',
    name: '선샤인 골드',
    main: '#F59E0B',
    header: '#F59E0B',
    headerText: '#1E293B', // Dark ink for WCAG AA contrast on gold
    border: '#92400E',
    pattern: 'dots',
    emblem: 'team-gold.svg',
  },
  {
    id: 'emerald',
    name: '에메랄드 리프',
    main: '#10B981',
    header: '#10B981',
    headerText: '#1E293B', // Dark ink for WCAG AA contrast on emerald
    border: '#065F46',
    pattern: 'check',
    emblem: 'team-emerald.svg',
  },
  {
    id: 'violet',
    name: '바이올렛 스타',
    main: '#8B5CF6',
    header: '#7C3AED',
    headerText: '#FFFFFF',
    border: '#4C1D95',
    pattern: 'diamond',
    emblem: 'team-violet.svg',
  },
]);

export const TERRAIN_META = Object.freeze({
  MEADOW: { id: 'MEADOW', label: '초원', points: 10, difficulty: 'EASY', icon: 'terrain-meadow.svg' },
  CRYSTAL: { id: 'CRYSTAL', label: '크리스탈 산맥', points: 25, difficulty: 'HARD', icon: 'terrain-crystal.svg', crystalBonus: 30 },
  LANDMARK: { id: 'LANDMARK', label: '고대 랜드마크', points: 20, difficulty: 'MEDIUM', icon: 'terrain-landmark.svg' },
  CAPITAL: { id: 'CAPITAL', label: '황금 수도', points: 40, feverPoints: 80, difficulty: 'HARD', icon: 'terrain-capital.svg' },
  HARBOR: { id: 'HARBOR', label: '항구', points: 15, difficulty: 'MEDIUM', icon: 'terrain-harbor.svg' },
  FOG_RUINS: { id: 'FOG_RUINS', label: '안개 유적', points: 15, difficulty: 'MEDIUM', icon: 'terrain-fog-ruins.svg' },
  BASE: { id: 'BASE', label: '팀 본부', points: 10, difficulty: 'NONE', icon: 'terrain-base.svg' },
});
