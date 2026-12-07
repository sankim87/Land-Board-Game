export type EmblemShape =
  | 'circle'
  | 'diamond'
  | 'triangle'
  | 'square'
  | 'star'
  | 'hex'
  | 'pentagon'
  | 'cross';

export interface TrainVisualTheme {
  index: number;
  numberLabel: string;
  color: string;
  darkColor: string;
  softBg: string;
  textOnColor: string;
  emblem: EmblemShape;
  namePrefix: string;
}

/**
 * 15 distinct high-contrast train themes with WCAG AA text colors and
 * colorblind-friendly geometric emblems (supports up to 15 solo or 30 pair students cleanly).
 */
export const TRAIN_THEMES: TrainVisualTheme[] = [
  { index: 1, numberLabel: '01', color: '#2563EB', darkColor: '#1D4ED8', softBg: '#DBEAFE', textOnColor: '#FFFFFF', emblem: 'circle', namePrefix: '코발트' },
  { index: 2, numberLabel: '02', color: '#DC2626', darkColor: '#B91C1C', softBg: '#FEE2E2', textOnColor: '#FFFFFF', emblem: 'diamond', namePrefix: '크림슨' },
  { index: 3, numberLabel: '03', color: '#047857', darkColor: '#065F46', softBg: '#D1FAE5', textOnColor: '#FFFFFF', emblem: 'triangle', namePrefix: '에메랄드' },
  { index: 4, numberLabel: '04', color: '#D97706', darkColor: '#B45309', softBg: '#FEF3C7', textOnColor: '#1E293B', emblem: 'square', namePrefix: '앰버' },
  { index: 5, numberLabel: '05', color: '#7C3AED', darkColor: '#6D28D9', softBg: '#EDE9FE', textOnColor: '#FFFFFF', emblem: 'star', namePrefix: '바이올렛' },
  { index: 6, numberLabel: '06', color: '#0E7490', darkColor: '#155E75', softBg: '#CFFAFE', textOnColor: '#FFFFFF', emblem: 'hex', namePrefix: '시안' },
  { index: 7, numberLabel: '07', color: '#BE185D', darkColor: '#9D174D', softBg: '#FCE7F3', textOnColor: '#FFFFFF', emblem: 'pentagon', namePrefix: '로즈' },
  { index: 8, numberLabel: '08', color: '#4338CA', darkColor: '#3730A3', softBg: '#E0E7FF', textOnColor: '#FFFFFF', emblem: 'cross', namePrefix: '인디고' },
  { index: 9, numberLabel: '09', color: '#15803D', darkColor: '#166534', softBg: '#DCFCE7', textOnColor: '#FFFFFF', emblem: 'circle', namePrefix: '포레스트' },
  { index: 10, numberLabel: '10', color: '#C2410C', darkColor: '#9A3412', softBg: '#FFEDD5', textOnColor: '#FFFFFF', emblem: 'diamond', namePrefix: '테라코타' },
  { index: 11, numberLabel: '11', color: '#0369A1', darkColor: '#075985', softBg: '#E0F2FE', textOnColor: '#FFFFFF', emblem: 'triangle', namePrefix: '오션' },
  { index: 12, numberLabel: '12', color: '#A21CAF', darkColor: '#86198F', softBg: '#FAE8FF', textOnColor: '#FFFFFF', emblem: 'square', namePrefix: '마젠타' },
  { index: 13, numberLabel: '13', color: '#4D7C0F', darkColor: '#3F6212', softBg: '#ECFCCB', textOnColor: '#FFFFFF', emblem: 'star', namePrefix: '올리브' },
  { index: 14, numberLabel: '14', color: '#B91C1C', darkColor: '#991B1B', softBg: '#FEE2E2', textOnColor: '#FFFFFF', emblem: 'hex', namePrefix: '루비' },
  { index: 15, numberLabel: '15', color: '#334155', darkColor: '#1E293B', softBg: '#F1F5F9', textOnColor: '#FFFFFF', emblem: 'pentagon', namePrefix: '슬레이트' },
];

export function getTrainTheme(indexZeroBased: number): TrainVisualTheme {
  const base = TRAIN_THEMES[indexZeroBased % TRAIN_THEMES.length];
  const num = indexZeroBased + 1;
  return {
    ...base,
    index: num,
    numberLabel: String(num).padStart(2, '0'),
  };
}
