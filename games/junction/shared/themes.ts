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
 * 15 curated architectural-enamel train themes with WCAG AA contrast and
 * colorblind-friendly geometric emblems (harmonious board-game token palette).
 */
export const TRAIN_THEMES: TrainVisualTheme[] = [
  { index: 1, numberLabel: '01', color: '#2154B3', darkColor: '#16397D', softBg: '#E6EFFC', textOnColor: '#FFFFFF', emblem: 'circle', namePrefix: '코발트' },
  { index: 2, numberLabel: '02', color: '#BF2E3A', darkColor: '#8B1E28', softBg: '#FBEAED', textOnColor: '#FFFFFF', emblem: 'diamond', namePrefix: '버밀리온' },
  { index: 3, numberLabel: '03', color: '#0A6E52', darkColor: '#064B37', softBg: '#E4F4EE', textOnColor: '#FFFFFF', emblem: 'triangle', namePrefix: '에메랄드' },
  { index: 4, numberLabel: '04', color: '#C98316', darkColor: '#8F5A08', softBg: '#FDF3DC', textOnColor: '#18222D', emblem: 'square', namePrefix: '브라스' },
  { index: 5, numberLabel: '05', color: '#683F9E', darkColor: '#482873', softBg: '#F0EBF9', textOnColor: '#FFFFFF', emblem: 'star', namePrefix: '플럼' },
  { index: 6, numberLabel: '06', color: '#0F6A7D', darkColor: '#094957', softBg: '#E3F3F6', textOnColor: '#FFFFFF', emblem: 'hex', namePrefix: '페트롤' },
  { index: 7, numberLabel: '07', color: '#A5275C', darkColor: '#761840', softBg: '#F9E8F0', textOnColor: '#FFFFFF', emblem: 'pentagon', namePrefix: '멀베리' },
  { index: 8, numberLabel: '08', color: '#384399', darkColor: '#252C6C', softBg: '#E9ECFA', textOnColor: '#FFFFFF', emblem: 'cross', namePrefix: '인디고' },
  { index: 9, numberLabel: '09', color: '#1F6D3D', darkColor: '#144B29', softBg: '#E5F3EA', textOnColor: '#FFFFFF', emblem: 'circle', namePrefix: '파인' },
  { index: 10, numberLabel: '10', color: '#B4491F', darkColor: '#7F3012', softBg: '#FAECE6', textOnColor: '#FFFFFF', emblem: 'diamond', namePrefix: '테라코타' },
  { index: 11, numberLabel: '11', color: '#16608F', darkColor: '#0E4263', softBg: '#E6F1F8', textOnColor: '#FFFFFF', emblem: 'triangle', namePrefix: '하버' },
  { index: 12, numberLabel: '12', color: '#8A2788', darkColor: '#5F185E', softBg: '#F6E9F6', textOnColor: '#FFFFFF', emblem: 'square', namePrefix: '오키드' },
  { index: 13, numberLabel: '13', color: '#52701B', darkColor: '#384E10', softBg: '#EEF3E4', textOnColor: '#FFFFFF', emblem: 'star', namePrefix: '모스' },
  { index: 14, numberLabel: '14', color: '#9C1F2F', darkColor: '#6D131F', softBg: '#F8E7E9', textOnColor: '#FFFFFF', emblem: 'hex', namePrefix: '가넷' },
  { index: 15, numberLabel: '15', color: '#394858', darkColor: '#242F3B', softBg: '#EAEFF4', textOnColor: '#FFFFFF', emblem: 'pentagon', namePrefix: '그래파이트' },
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
