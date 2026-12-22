// 물감 던지기 박자. 3D 화면(AtlasIsland3D)과 효과음(useAtlasAudio)이 함께 쓰며, three.js를 끌어오지 않게 따로 둔다.
/** 물감 덩어리가 본부에서 칸까지 날아가는 시간(ms). */
export const FLIGHT_MS = 620;
/** 던지기 전 기다리는 시간(ms). 충돌 칸은 자막 "물감 대결"을 먼저 읽게 한다. */
export const THROW_WAIT_MS = { plain: 60, contested: 480 } as const;
const STAGGER_MS = 260;

/** 여러 칸이 한꺼번에 바뀔 때 칸마다 조금씩 늦춰 차례로 터지게 한다. 같은 칸은 늘 같은 값이다. */
export function revealDelay(key: string, contested: boolean): number {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 997;
  return (contested ? THROW_WAIT_MS.contested : THROW_WAIT_MS.plain) + (h / 997) * STAGGER_MS;
}

/** 한 장면의 박자(ms). 가장 늦게 던진 물감도 떨어진 뒤에 승자 자막과 학생 봉투를 연다. */
export const LAND_MS = THROW_WAIT_MS.contested + STAGGER_MS + FLIGHT_MS;
/** 포위 칸을 뒤집기 전에 카메라가 다가갈 시간 */
export const FLIP_WAIT_MS = 700;
/** 물감 효과를 화면에 남겨 두는 시간. 장면이 먼저 끝나면 그때 지운다. */
export const PAINT_MS = 1900;
