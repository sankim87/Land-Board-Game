// 실시간 운행과 턴제 화면이 함께 쓰는 조각.
import type { ReactNode } from 'react';
import type { PublicBoardView } from '@junction/shared/types.js';
import type { RelayStage } from '@junction/shared/relay.js';
import { ClockIcon } from '../icons/GameIcons.js';

export type Send = (action: string, payload?: Record<string, unknown>) => void;
export type Board = PublicBoardView;
export const headings: Record<RelayStage, string> = {
  drive: '배송 운행',
  plan: '모둠 작전 회의',
  vote: '빨간불 투표',
  reveal: '신호 발표',
  meet: '작전 회의',
  mine: '석탄 채굴',
  commit: '최종 확정',
  watch: '운행 관람',
  finish: '최종 도착 순위',
};
export function Clock({ b }: { b: Board }) {
  const sec = Math.max(0, Math.floor(b.timerRemainingSec));
  return (
    <strong className={'rl-clock' + (!b.paused && b.relay!.stage !== 'watch' && sec > 0 && sec <= 10 ? ' rl-last' : '')}>
      <ClockIcon />
      {b.paused && b.relay!.stage !== 'finish'
        ? '정지 ' + sec + '초'
        : b.relay!.stage === 'finish'
          ? '완료'
          : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}
    </strong>
  );
}
export const code = (b: Board, id: string) => b.map.stations[id]?.code ?? id;
export const railName = (b: Board, id: string) => {
  const e = b.map.edges[id];
  return e ? code(b, e.from) + '–' + code(b, e.to) : id;
};
/** 모둠 색 이름표 */
export function Tag({ b, id, children }: { b: Board; id: string; children?: ReactNode }) {
  const t = b.trains.find((x) => x.id === id);
  return (
    <b className="tn-tag" style={{ background: t?.color, color: t?.textOnColor }}>
      {children ?? (t?.numberLabel ?? '') + '호'}
    </b>
  );
}
