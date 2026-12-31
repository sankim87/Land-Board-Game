// ============================================================================
// 팀 가방: 보물 상자와 언더독 상자에서 고른 도구를 팀이 함께 모아 두고 쓴다.
// - 도구마다 할 일이 하나다 (지키기·빼앗기·건너뛰기·넓히기).
// - 가방의 도구는 한 라운드에 팀에서 1개만 쓴다.
// - 코팅과 함정은 작동하지 않고 기한이 끝나면 한 번 가방으로 돌아온다.
//   모의경기에서 장치의 80% 이상이 작동하지 않았고, 버티는 시간을 늘려도 거의 달라지지 않았다.
// ============================================================================
export type DeviceKind = 'SHIELD' | 'INK_TRAP';
export type CardKind = 'EXPRESS' | 'BOMB';
export type ToolKind = DeviceKind | CardKind;

export const TOOLS: Record<ToolKind, { name: string; verb: string; text: string }> = {
  SHIELD: { name: '방어 코팅', verb: '지키기', text: '우리 땅 1칸에 오는 공격을 한 번 막아요' },
  INK_TRAP: { name: '먹물 함정', verb: '빼앗기', text: '몰래 숨겨요. 들어온 팀은 실패하고 물감을 잃어요' },
  EXPRESS: { name: '급행 점프', verb: '건너뛰기', text: '2칸 떨어진 땅에도 출격해요' },
  BOMB: { name: '물감 폭탄', verb: '넓히기', text: '고른 칸과 이웃 2칸을 함께 칠해요' },
};
export const TOOL_ORDER: ToolKind[] = ['SHIELD', 'INK_TRAP', 'EXPRESS', 'BOMB'];

/** 팀 가방 칸 수. 상자 운이 승부를 크게 흔들지 않게 작게 둔다. */
export const BAG_SIZE = 2;
/** 코팅이 막거나 함정이 터지면 놓은 학생이 다음 라운드 시작 때 받는 물감. 장치 값과 같다. */
export const DEVICE_REWARD = 15;
/** 마지막 라운드에 연 상자는 도구를 쓸 라운드가 없으므로 팀 점수를 준다. 초원 1칸과 같다. */
export const LAST_BOX_POINTS = 10;

export interface BagTool {
  kind: ToolKind;
  /** 한 번 돌아온 장치. 다시 돌아오지 않는다. */
  returned?: boolean;
}

/** 상자에서 나온 도구 2개. 1개를 고르면 가방에 들어간다. */
export interface ToolOffer {
  id: string;
  teamId: string;
  /** 고를 학생. 없으면 팀원 누구나 고른다 (언더독 상자, 포위로 연 상자). */
  playerId: string | null;
  tools: ToolKind[];
  from: 'BOX' | 'CRATE';
}

export const isDevice = (k: ToolKind): k is DeviceKind => k === 'SHIELD' || k === 'INK_TRAP';

/** 서로 다른 도구 2개를 뽑는다. */
export function drawTools(rng: () => number): ToolKind[] {
  const pool = TOOL_ORDER.slice();
  const take = () => pool.splice(Math.floor(rng() * pool.length), 1)[0];
  return [take(), take()];
}
