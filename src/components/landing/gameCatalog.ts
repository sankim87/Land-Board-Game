// ============================================================================
// 첫 화면·게임 전환 화면이 함께 쓰는 게임 소개 정보.
// 그림은 이미 만들어 둔 에셋만 쓴다 (분기점: public/assets, 컬러 아틀라스: v2 투명 PNG).
// ============================================================================
export type GameId = 'junction' | 'color-atlas';

const BASE = import.meta.env.BASE_URL;

export interface GamePiece {
  src: string;
  /** 패널 안 위치(%)와 크기(패널 높이 대비 %) */
  x: number;
  y: number;
  size: number;
  /** 등장 순서 (0부터) */
  order: number;
  /** 둥실 움직임 위상 */
  float?: number;
}

export interface GameInfo {
  id: GameId;
  index: string;
  name: string;
  english: string;
  tagline: string;
  chips: string[];
  banner: string;
  icon: string;
  pieces: GamePiece[];
}

export const GAMES: Record<GameId, GameInfo> = {
  junction: {
    id: 'junction',
    index: 'GAME 01',
    name: '분기점',
    english: 'Junction',
    tagline: '통행권과 크레딧으로 노선을 여는 3D 철도 협상 보드게임',
    chips: ['최대 30명', '짝 협상', '3D 철도 보드'],
    banner: `${BASE}assets/junction-banner.jpg`,
    icon: `${BASE}assets/png/locomotive-icon.png`,
    pieces: [
      { src: `${BASE}assets/png/locomotive-hero.png`, x: 50, y: 40, size: 34, order: 0, float: 0 },
      { src: `${BASE}assets/png/stone-bridge.png`, x: 20, y: 24, size: 17, order: 1, float: 1 },
      { src: `${BASE}assets/png/fountain-plaza.png`, x: 80, y: 22, size: 16, order: 2, float: 2 },
      { src: `${BASE}assets/png/harbor-lighthouse.png`, x: 14, y: 52, size: 15, order: 3, float: 3 },
      { src: `${BASE}assets/png/station-grand.png`, x: 86, y: 50, size: 16, order: 4, float: 1 },
    ],
  },
  'color-atlas': {
    id: 'color-atlas',
    index: 'GAME 02',
    name: '컬러 아틀라스',
    english: 'Color Atlas',
    tagline: '퀴즈로 물감을 모아 육각 대륙을 팀 색으로 칠하는 영토 보드게임',
    chips: ['최대 30명', '팀 영토전', '번개 퀴즈'],
    banner: `${BASE}assets/atlas-banner.jpg`,
    icon: `${BASE}color-atlas/assets/v2/ui-paint.png`,
    pieces: [
      { src: `${BASE}color-atlas/assets/v2/terrain-capital.png`, x: 50, y: 38, size: 28, order: 0, float: 0 },
      { src: `${BASE}color-atlas/assets/v2/terrain-crystal.png`, x: 19, y: 24, size: 16, order: 1, float: 2 },
      { src: `${BASE}color-atlas/assets/v2/hq-coral.png`, x: 81, y: 22, size: 16, order: 2, float: 1 },
      { src: `${BASE}color-atlas/assets/v2/terrain-landmark.png`, x: 14, y: 52, size: 15, order: 3, float: 3 },
      { src: `${BASE}color-atlas/assets/v2/ui-paint.png`, x: 86, y: 50, size: 13, order: 4, float: 2 },
    ],
  },
};

export const otherGame = (g: GameId): GameId => (g === 'junction' ? 'color-atlas' : 'junction');
