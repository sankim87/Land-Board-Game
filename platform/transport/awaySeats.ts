// 게임 중에 연결이 끊긴 자리. QR을 다시 찍은 학생이 자기 이름을 눌러 돌아온다.
import type { PublicBoardView } from '../../games/junction/shared/types.js';

export interface AwaySeat {
  id: string;
  name: string;
  /** 열차 번호 (예: 03) */
  train: string | null;
}
/** 공개 보드의 접속 목록에서 끊긴 자리만 고른다. */
export const awaySeats = (presence: PublicBoardView['presence']): AwaySeat[] =>
  (presence ?? [])
    .filter((p) => !p.connected)
    .map((p) => ({ id: p.id, name: p.name, train: p.trainNumber }));
