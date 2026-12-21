// ============================================================================
// 역 공사 (작전 회의): 모둠 대표가 남은 에너지로 배송역 하나에 공사를 건다.
// 다음 운행 동안 다른 모둠이 그 역에 배송하면 배송 점수 중 1점이 우리 모둠으로 넘어온다.
// 고를 때 각 역을 후보로 받은 모둠을 보여 줘서 "누가 어디로 갈까"를 읽게 한다.
// ============================================================================
import { useEffect, useState } from 'react';
import type { PublicBoardView } from '@junction/shared/types.js';
import type { RelayPrivate } from '@junction/shared/relay.js';
import { workableStations, workCost, WORK_TOLL } from '@junction/shared/relayWorks.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';

type Board = PublicBoardView;
type Send = (action: string, payload?: Record<string, unknown>) => void;

const code = (b: Board, id: string) => b.map.stations[id]?.code ?? id;

/** 공사 목록 한 줄 (전광판·폰 공용) */
export function WorkChips({ b, mine }: { b: Board; mine?: string }) {
  const works = b.relay?.works ?? [];
  if (!works.length) return null;
  return (
    <div className="rl-work-chips" aria-label="역 공사">
      {works.map((w) => {
        const t = b.trains.find((x) => x.id === w.team);
        return (
          <span key={w.station} className={w.team === mine ? 'is-mine' : ''}>
            <i aria-hidden>🚧</i>
            <b style={{ background: t?.color, color: t?.textOnColor }}>{t?.numberLabel}호</b>
            {code(b, w.station)} 공사
            {w.paid.length > 0 && <em>+{w.paid.length * WORK_TOLL}점</em>}
          </span>
        );
      })}
    </div>
  );
}

export function WorkPlanner({ b, me, send }: { b: Board; me: RelayPrivate; send: Send }) {
  const r = b.relay!;
  const works = r.works ?? [];
  const mine = works.find((w) => w.team === me.id);
  const cost = mine ? null : workCost(b.trains, me.id);
  const energy = Math.floor(me.energy);
  const afford = !!mine || energy >= (cost ?? 0);
  const can = me.representative && afford && !b.paused;
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => setPick(null), [b.round, mine?.station]);
  const delivery = [...r.inner, ...r.outer];
  const legal = new Set(
    workableStations(
      delivery,
      b.trains.map((t) => t.stationId),
      works,
      me.id,
    ),
  );
  // 각 역을 다음 후보로 받은 다른 모둠 (공개 정보)
  const rivalsAt = (id: string) =>
    b.trains.filter((t) => t.id !== me.id && r.teams.find((x) => x.id === t.id)?.goals.includes(id));
  const place = (station: string | null) => send('student:relayWork', { station, round: b.round });
  const options = delivery
    .map((id) => ({ id, rivals: rivalsAt(id), ok: legal.has(id), taken: works.find((w) => w.station === id) }))
    .sort((a, c) => c.rivals.length - a.rivals.length);
  return (
    <section className="rl-sheet rl-works" aria-label="역 공사">
      <div className="rl-works-head">
        <strong>🚧 역 공사</strong>
        <span className="rl-fill" />
        <span>
          남은 {energy} E{cost !== null && ' · 값 ' + cost + ' E'}
        </span>
      </div>
      <p className="rl-works-help">
        {mine ? (
          <>
            우리 공사 <b>{code(b, mine.station)}</b> · 다음 운행에 다른 모둠이 여기 배송하면 모둠마다 +{WORK_TOLL}점
            {me.representative && ' · 다른 역을 누르면 옮겨요'}
          </>
        ) : !me.representative ? (
          '모둠 대표 폰에서 역을 골라요. 어느 모둠이 어디로 갈지 함께 읽어 봐요.'
        ) : !afford ? (
          '에너지가 ' + ((cost ?? 0) - energy) + ' E 모자라요. 다음 운행 끝에 에너지를 남겨 보세요.'
        ) : (
          '다른 모둠이 배송할 것 같은 역을 골라요. 아래 번호는 그 역을 후보로 받은 모둠이에요.'
        )}
      </p>
      <div className="rl-works-grid" role="group" aria-label="공사를 걸 역">
        {options.map((o) => (
          <button
            type="button"
            key={o.id}
            className={(pick === o.id ? 'is-pick ' : '') + (mine?.station === o.id ? 'is-mine' : '')}
            disabled={!can || !o.ok || mine?.station === o.id}
            onClick={() => setPick(o.id)}
            aria-pressed={pick === o.id}
          >
            <strong>{code(b, o.id)}</strong>
            <span>
              {o.taken
                ? (b.trains.find((t) => t.id === o.taken!.team)?.numberLabel ?? '') + '호 공사'
                : o.rivals.length
                  ? o.rivals.map((t) => t.numberLabel).join('·') + '호 후보'
                  : '후보 없음'}
            </span>
          </button>
        ))}
      </div>
      {pick ? (
        <div className="rl-works-confirm" role="group" aria-label="공사 확인">
          <span>
            <b>{code(b, pick)}</b> {mine ? '역으로 옮기기' : '역에 공사 걸기 · ' + cost + ' E'}
          </span>
          <button type="button" className="is-go" onClick={() => place(pick)}>
            {mine ? '옮기기' : '공사 걸기'}
          </button>
          <button type="button" onClick={() => setPick(null)}>
            다시 고르기
          </button>
        </div>
      ) : (
        mine &&
        me.representative && (
          <div className="rl-works-confirm">
            <span>공사를 거두면 낸 에너지를 돌려받아요.</span>
            <button type="button" onClick={() => place(null)}>
              공사 취소
            </button>
          </div>
        )
      )}
      <div className="rl-track rl-works-map">
        <TransitBoardCanvas
          board={b}
          relayRoute={me}
          phone
          fill
          rulers={false}
          defaultTilted={false}
          highlightTrainId={me.id}
          fitStationIds={pick ? [pick] : undefined}
          cameraKey={'work:' + (pick ?? '')}
        />
      </div>
      <WorkChips b={b} mine={me.id} />
    </section>
  );
}
