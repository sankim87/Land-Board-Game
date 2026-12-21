// ============================================================================
// 역 공사 (작전 회의·통행료 알림):
// - 모둠 대표가 남은 에너지로 배송역 하나에 공사를 건다.
// - 다음 운행 동안 다른 모둠이 그 역에 배송하면 배송 점수 중 1점이 공사 모둠으로 넘어온다.
// - 고를 때 각 역을 후보로 받은 모둠을 보여 줘서 "누가 어디로 갈까"를 읽게 한다.
// ============================================================================
import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '@platform/audio/soundEngine.js';
import type { PublicBoardView } from '@junction/shared/types.js';
import type { RelayPrivate } from '@junction/shared/relay.js';
import { workableStations, workCost, WORK_TOLL } from '@junction/shared/relayWorks.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';

type Board = PublicBoardView;
type Send = (action: string, payload?: Record<string, unknown>) => void;

const code = (b: Board, id: string) => b.map.stations[id]?.code ?? id;

export interface WorkTollEvent {
  id: string;
  station: string;
  ownerId: string;
  payerId: string;
  until: number;
}

interface FreshStation {
  station: string;
  until: number;
}

/** 연속된 공개 스냅샷을 비교해 새 통행료 사건과 방금 놓인/옮긴 공사 역을 감지한다. */
export function useWorkEvents(b: Board) {
  const works = b.relay?.works ?? [];
  const stage = b.relay?.stage;
  const sig = works.map((w) => `${w.station}:${w.team}:${w.paid.join(',')}`).join('|');
  const prevRef = useRef<{
    room: string;
    round: number;
    works: { station: string; team: string; paid: string[] }[];
  } | null>(null);
  const [tolls, setTolls] = useState<WorkTollEvent[]>([]);
  const [fresh, setFresh] = useState<FreshStation[]>([]);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = {
      room: b.roomCode,
      round: b.round,
      works: works.map((w) => ({ station: w.station, team: w.team, paid: [...w.paid] })),
    };
    if (!prev || prev.room !== b.roomCode || prev.round !== b.round) {
      if (prev && (prev.room !== b.roomCode || prev.round !== b.round)) {
        setTolls([]);
        setFresh([]);
      }
      return;
    }
    const now = Date.now();
    if (stage === 'drive') {
      const added: WorkTollEvent[] = [];
      for (const w of works) {
        const old = prev.works.find((x) => x.station === w.station && x.team === w.team);
        const oldPaid = new Set(old?.paid ?? []);
        for (const payerId of w.paid) {
          if (!oldPaid.has(payerId)) {
            added.push({
              id: `${b.round}:${w.station}:${payerId}`,
              station: w.station,
              ownerId: w.team,
              payerId,
              until: now + 3200,
            });
          }
        }
      }
      if (added.length) {
        setTolls((cur) => [
          ...cur.filter((e) => e.until > now && !added.some((n) => n.id === e.id)),
          ...added,
        ]);
      }
    } else if (stage === 'plan') {
      const placed: FreshStation[] = [];
      for (const w of works) {
        const old = prev.works.find((x) => x.team === w.team);
        if (!old || old.station !== w.station) {
          placed.push({ station: w.station, until: now + 1400 });
        }
      }
      if (placed.length) {
        setFresh((cur) => [
          ...cur.filter((f) => f.until > now && !placed.some((n) => n.station === f.station)),
          ...placed,
        ]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.roomCode, b.round, stage, sig]);

  useEffect(() => {
    if (!tolls.length) return;
    const timers = tolls.map((e) =>
      window.setTimeout(
        () => setTolls((cur) => cur.filter((x) => x !== e)),
        Math.max(0, e.until - Date.now()),
      ),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [tolls]);

  useEffect(() => {
    if (!fresh.length) return;
    const timers = fresh.map((f) =>
      window.setTimeout(
        () => setFresh((cur) => cur.filter((x) => x !== f)),
        Math.max(0, f.until - Date.now()),
      ),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [fresh]);

  return {
    tolls,
    recentStations: new Set(fresh.map((f) => f.station)),
  };
}

/** 운행 중 통행료 발생 알림 배너 (전광판 지도 상단 오버레이 / 학생 폰 인라인) */
export function WorkToast({ b, mine }: { b: Board; mine?: string }) {
  const { tolls } = useWorkEvents(b);
  if (b.relay?.stage !== 'drive' || !tolls.length) return null;
  const ev = mine
    ? [...tolls].reverse().find((e) => e.ownerId === mine || e.payerId === mine)
    : tolls[tolls.length - 1];
  if (!ev) return null;
  const owner = b.trains.find((t) => t.id === ev.ownerId);
  const payer = b.trains.find((t) => t.id === ev.payerId);
  const st = code(b, ev.station);

  if (mine) {
    const gained = ev.ownerId === mine;
    return (
      <div
        key={ev.id}
        role="status"
        className={'rl-work-alert ' + (gained ? 'is-gain' : 'is-loss')}
      >
        <i aria-hidden>🚧</i>
        <span>
          {gained
            ? `우리 ${st} 공사 적중! ${payer?.numberLabel ?? ''}호 배송 → +${WORK_TOLL}점`
            : `${st} 공사 통행료 −${WORK_TOLL}점 → ${owner?.numberLabel ?? ''}호`}
        </span>
      </div>
    );
  }

  return (
    <div key={ev.id} role="status" className="rl-work-toast">
      <i aria-hidden>🚧</i>
      <b style={{ background: payer?.color, color: payer?.textOnColor }}>
        {payer?.numberLabel}호
      </b>
      <span>{st} 배송</span>
      <span className="rl-work-arrow" aria-hidden>→</span>
      <b style={{ background: owner?.color, color: owner?.textOnColor }}>
        {owner?.numberLabel}호
      </b>
      <strong>공사 +{WORK_TOLL}점!</strong>
    </div>
  );
}

/** 공사 목록 한 줄 (전광판·폰 공용) */
export function WorkChips({ b, mine }: { b: Board; mine?: string }) {
  const { recentStations } = useWorkEvents(b);
  const works = b.relay?.works ?? [];
  if (!works.length) return null;
  return (
    <div className="rl-work-chips" aria-label="역 공사">
      {works.map((w) => {
        const t = b.trains.find((x) => x.id === w.team);
        const cls =
          (w.team === mine ? 'is-mine ' : '') +
          (recentStations.has(w.station) ? 'is-fresh' : '');
        return (
          <span key={w.station} className={cls.trim() || undefined}>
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
  const myTrain = b.trains.find((t) => t.id === me.id);
  const repName = r.teams.find((x) => x.id === me.id)?.driver ?? '대표';
  const cost = mine ? null : workCost(b.trains, me.id);
  const energy = Math.floor(me.energy);
  const afford = !!mine || energy >= (cost ?? 0);
  const can = me.representative && afford && !b.paused;
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => setPick(null), [b.round, mine?.station]);
  const delivery = [...r.inner, ...r.outer];
  const occupiedIds = b.trains.map((t) => t.stationId);
  const occupiedSet = new Set(occupiedIds);
  const legal = new Set(workableStations(delivery, occupiedIds, works, me.id));
  // 각 역을 다음 후보로 받은 다른 모둠 (공개 정보)
  const rivalsAt = (id: string) =>
    b.trains.filter((t) => t.id !== me.id && r.teams.find((x) => x.id === t.id)?.goals.includes(id));
  const place = (station: string | null) => {
    soundEngine.play(station === null ? 'ui-toggle' : 'crate');
    send('student:relayWork', { station, round: b.round });
  };
  const choose = (id: string) => {
    if (!can || !legal.has(id) || mine?.station === id) return;
    soundEngine.play('ui-tap');
    setPick(id);
  };
  const options = delivery
    .map((id) => ({
      id,
      rivals: rivalsAt(id),
      ok: legal.has(id),
      occupied: occupiedSet.has(id),
      taken: works.find((w) => w.station === id),
    }))
    .sort((a, c) => Number(c.ok) - Number(a.ok) || c.rivals.length - a.rivals.length);
  const pickedOption = pick ? options.find((o) => o.id === pick) : undefined;
  const fitIds = pick
    ? myTrain
      ? [myTrain.stationId, pick]
      : [pick]
    : [...delivery, ...(myTrain ? [myTrain.stationId] : [])];

  return (
    <section className="rl-sheet rl-works" aria-label="역 공사">
      <div className="rl-works-head">
        <strong>🚧 역 공사</strong>
        <span className="rl-fill" />
        <span>
          남은 {energy} E{cost !== null && ' · ' + cost + ' E'}
        </span>
      </div>
      <p className="rl-works-help">
        {mine ? (
          <>
            우리 공사 <b>{code(b, mine.station)}</b> · 다른 모둠 배송마다 +{WORK_TOLL}점
            {me.representative && ' (다른 역 탭해 이동)'}
          </>
        ) : !me.representative ? (
          <>대표({repName}) 폰에서 역을 골라요 · 어디를 막을지 함께 정해요</>
        ) : !afford ? (
          <>{(cost ?? 0) - energy} E 부족해요 · 다음 운행 끝에 에너지를 남겨 보세요</>
        ) : (
          '경쟁 모둠이 노리는 배송역 1곳을 탭하세요'
        )}
      </p>
      <div className="rl-works-grid" role="group" aria-label="공사를 걸 역">
        {options.map((o) => {
          const isMine = mine?.station === o.id;
          const label = isMine
            ? '우리 공사'
            : o.taken
              ? (b.trains.find((t) => t.id === o.taken!.team)?.numberLabel ?? '') + '호 공사'
              : o.occupied
                ? '열차 정차'
                : o.rivals.length > 0
                  ? o.rivals.length === 1
                    ? o.rivals[0].numberLabel + '호 후보'
                    : o.rivals.length === 2
                      ? o.rivals.map((t) => t.numberLabel).join('·') + '호'
                      : '후보 ' + o.rivals.length + '팀'
                  : '후보 없음';
          return (
            <button
              type="button"
              key={o.id}
              className={(pick === o.id ? 'is-pick ' : '') + (isMine ? 'is-mine' : '')}
              disabled={!can || !o.ok || isMine}
              onClick={() => choose(o.id)}
              aria-pressed={pick === o.id}
            >
              <strong>{code(b, o.id)}</strong>
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      {pick && pickedOption ? (
        <div className="rl-works-confirm" role="group" aria-label="공사 확인">
          <div className="rl-works-confirm-info">
            <span>
              <b>{code(b, pick)}</b> {mine ? '역으로 옮기기' : `공사 · ${cost} E`}
            </span>
            <div className="rl-works-rivals">
              {pickedOption.rivals.length ? (
                <>
                  {pickedOption.rivals.map((t) => (
                    <b key={t.id} style={{ background: t.color, color: t.textOnColor }}>
                      {t.numberLabel}호
                    </b>
                  ))}
                  <em>후보</em>
                </>
              ) : (
                <em>경쟁 후보 없음</em>
              )}
            </div>
          </div>
          <div className="rl-works-confirm-actions">
            <button type="button" className="is-go" onClick={() => place(pick)}>
              {mine ? '옮기기' : `공사 걸기 · ${cost} E`}
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.play('ui-tap');
                setPick(null);
              }}
            >
              다시 고르기
            </button>
          </div>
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
        <div className="rl-works-map-hint">
          {can ? '지도 역을 탭해도 골라요' : '공사·후보 지도'}
        </div>
        <TransitBoardCanvas
          board={b}
          relayRoute={me}
          phone
          fill
          rulers={false}
          defaultTilted={false}
          highlightTrainId={me.id}
          labelStationIds={new Set(delivery)}
          fitStationIds={fitIds}
          cameraKey={'work:' + b.round + ':' + (pick ?? 'all')}
          pickableStationIds={can ? legal : undefined}
          pickedStationId={pick}
          onStationClick={can ? choose : undefined}
        />
      </div>
      <WorkChips b={b} mine={me.id} />
    </section>
  );
}
