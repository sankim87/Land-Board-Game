import type { PublicBoardView, RailEdge } from '../../../games/junction/shared/types.js';

/** 지도 화살표와 지도 밖 역 목록이 같은 통행 조건을 안내한다. */
export function routeOptionTag(
  board: Pick<PublicBoardView, 'map' | 'round' | 'trains'>,
  edge: RailEdge,
  trainId?: string | null,
  reservedEdgeId?: string | null,
) {
  const free = { fill: '#DCFCE7', ink: '#14532D' };
  if (edge.kind === 'public') return { ...free, text: '무료' };
  if (edge.kind === 'candidate') {
    return reservedEdgeId === edge.id
      ? { text: '건설 예약', fill: '#DBEAFE', ink: '#1E3A8A' }
      : { text: '미개통', fill: '#E2E8F0', ink: '#334155' };
  }
  if (trainId && edge.ownerTrainId === trainId) return { ...free, text: '내 선로' };
  if (trainId && board.map.plazas.some((plaza) =>
    plaza.freeActiveRound === board.round &&
    plaza.participantTrainIds.includes(trainId) &&
    plaza.edgeIds.includes(edge.id),
  )) return { ...free, text: '광장 무료' };

  const owner = board.trains.find((t) => t.id === edge.ownerTrainId);
  return { text: `${owner?.numberLabel ?? '?'}호 표`, fill: '#FEF3C7', ink: '#78350F' };
}
