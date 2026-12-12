import React, { useId, useRef, useState } from 'react';
import { getOtherStation } from '../../../games/junction/shared/maps.js';
import type { JunctionMapState, PublicBoardView, RailEdge, StudentPrivateView, TrainMovementPublic } from '../../../games/junction/shared/types.js';
import { routeOptionTag } from '../board/routeOption.js';
import { AnchorIcon, TrainIcon } from '../icons/GameIcons.js';

type MyTrain = NonNullable<StudentPrivateView['myTrain']>;

type Stop = {
  code: string;
  label: string;
  risk?: boolean;
  goal?: boolean;
};

/** 확정 전에는 예정 노선, 운행 후에는 실제로 지나간 역만 같은 문법으로 그린다. */
function RailDiagram({ stops, replay = false }: { stops: Stop[]; replay?: boolean }) {
  return (
    <div
      className="jx-rail"
      style={{ '--hops': stops.length - 1 } as React.CSSProperties}
    >
      {stops.map(({ code, label, risk, goal }, i) => (
        <span
          key={i}
          className={`jx-rail-stop ${!code ? 'is-empty' : ''} ${risk ? 'is-risk' : ''} ${goal ? 'is-goal' : ''}`}
        >
          <i className="jx-rail-pin" aria-hidden="true">{risk ? '!' : null}</i>
          <b className="mono" aria-hidden={!code}>{code || '···'}</b>
          <small>{goal && <AnchorIcon size={12} />}{label}</small>
        </span>
      ))}
      {replay && stops.length > 1 && (
        <span className="jx-rail-engine" aria-hidden="true"><TrainIcon size={18} /></span>
      )}
    </div>
  );
}

/** 막힌 구간은 방문한 역이 아니다. 이후 상자의 순풍·역풍 구간은 4번째여도 보인다. */
export function TravelledRoute({
  map, movement, replay = false,
}: { map: JunctionMapState; movement: TrainMovementPublic; replay?: boolean }) {
  const visits = [movement.startStationId, ...movement.steps.filter((s) => s.outcome !== 'blocked').map((s) => s.toStationId)];
  const stops = visits.map((id, i) => {
    const last = i === visits.length - 1;
    const goal = last && movement.delivered;
    return {
      code: map.stations[id]?.code ?? id,
      label: goal ? '배송 완료' : last ? (i === 0 ? '대기' : '현재') : i === 0 ? '출발' : '통과',
      goal,
    };
  });
  return <RailDiagram stops={stops} replay={replay} />;
}

export function RoutePlan({
  board, train, stationIds, canBuild, options, onChoose,
}: {
  board: PublicBoardView;
  train: MyTrain;
  stationIds: string[];
  canBuild: boolean;
  options: RailEdge[];
  onChoose: (edge: RailEdge) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const title = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const { routeEdgeIds: steps, routeLocked: locked, buildChoice } = train.draft;
  const tail = stationIds[stationIds.length - 1];
  const codeOf = (id: string) => board.map.stations[id]?.code ?? id;
  const warnings = new Map(train.routeRiskWarnings.map((w) => [w.edgeId, w]));
  const showOptions = canBuild && !locked && options.length > 0;
  const status = locked
    ? (steps.length ? '경로 확정' : '대기 확정')
    : canBuild ? '경로 선택' : '기관사 선택 중';
  const stops: Stop[] = stationIds.map((id, i) => {
    const goal = id === train.currentDestinationId;
    return {
      code: codeOf(id),
      label: goal ? '목적지' : i === 0 ? (locked && !steps.length ? '대기' : '출발') : `${i}칸`,
      risk: i > 0 && warnings.has(steps[i - 1]),
      goal,
    };
  });
  if (!locked) {
    for (let i = stationIds.length; i <= 3; i++) {
      stops.push({ code: '', label: i === stationIds.length ? '다음 역' : `${i}칸` });
    }
  }

  return (
    <>
      <div className="jx-sheet-head jx-route-head">
        <strong className="jx-sheet-title" tabIndex={-1} ref={title}>{status} <span className="mono">{steps.length}/3</span></strong>
        {canBuild && !showOptions && (
          <span className="jx-sheet-sub">{locked ? '마감 전 수정 가능' : '확정해 주세요'}</span>
        )}
        {showOptions && (
          <button
            type="button"
            className="jx-picker-toggle"
            aria-expanded={pickerOpen}
            aria-controls={pickerId}
            ref={toggle}
            onClick={() => setPickerOpen(!pickerOpen)}
          >
            {pickerOpen ? '목록 닫기' : '역 목록'} <span aria-hidden="true">{pickerOpen ? '▴' : '▾'}</span>
          </button>
        )}
      </div>
      {showOptions && (
        <div className="jx-picker" id={pickerId} hidden={!pickerOpen} role="group" aria-label={`${codeOf(tail)}에서 갈 수 있는 역`}>
          {options.map((edge) => {
            const station = getOtherStation(edge, tail);
            const tag = routeOptionTag(board, edge, train.id, buildChoice.kind === 'build' ? buildChoice.edgeId : null);
            return (
              <button
                type="button"
                key={edge.id}
                style={{ color: tag.ink, background: tag.fill }}
                onClick={() => {
                  // 세 번째 선택 후 사라지는 단추에 키보드 초점을 남기지 않는다.
                  (steps.length === 2 ? title : toggle).current?.focus();
                  setPickerOpen(false);
                  onChoose(edge);
                }}
              >
                <b className="mono">
                  {codeOf(station)}
                  {station === train.currentDestinationId && <><AnchorIcon size={13} /><span className="sr-only">목적지</span></>}
                </b>
                {tag.text}
              </button>
            );
          })}
        </div>
      )}
      <div role="status" aria-atomic="true">
        <span className="sr-only">{status} · {steps.length}칸</span>
        <RailDiagram stops={stops} />
        {warnings.size > 0 && (
          <ul className="jx-risk-list" aria-label="막힐 수 있는 구간">
            {Array.from(warnings.values(), (w) => {
              const i = steps.indexOf(w.edgeId);
              return (
                <li key={w.edgeId}>
                  <b>
                    {i >= 0 && stationIds[i + 1] && `${codeOf(stationIds[i])}–${codeOf(stationIds[i + 1])} · `}
                    {w.ownerLabel}
                  </b>{' '}
                  {w.reason}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
