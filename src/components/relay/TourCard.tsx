// 결과가 나오기 전, 순회 카메라가 비추는 열차를 소개하는 카드. 공개된 정보만 보여 준다.
import { bestPath } from '@junction/shared/relayMap.js';
import { cargoPoints } from '@junction/shared/relayTurns.js';
import { switchTour, useTour } from '../board/useTrainTour.js';
import { competitionRank } from './RelayStage.js';
import './turn-show.css';
import { code, Tag, type Board } from './RelayParts.js';

export function TourCard({ b }: { b: Board }) {
  const { on, team } = useTour();
  const t = b.trains.find((x) => x.id === team);
  const x = b.relay!.turn.teams.find((v) => v.id === team);
  const crew = b.relay!.teams.find((v) => v.id === team);
  const rivals = b.relay!.turn.teams.filter((v) => v.id !== team && x?.destination && v.destination === x.destination);
  return (
    <div className="tn-tour">
      {t && x && (
        <section key={t.id} style={{ ['--team' as string]: t.color }}>
          <h3>
            <Tag b={b} id={t.id} />
            <span>{crew?.miners.join(' · ')}</span>
          </h3>
          <p>
            <b>{code(b, t.stationId)}</b>
            {x.destination ? (
              <>
                {' → '}
                <b>{code(b, x.destination)}</b> {bestPath(b.map, t.stationId, [x.destination]).length}칸 ·{' '}
                {cargoPoints(b.relay!.turn.cargo, x.destination, !b.relay!.claimed.includes(x.destination))}점 화물
              </>
            ) : (
              ' · 목적지 고르는 중'
            )}
          </p>
          <p>
            {competitionRank(b.trains.map((v) => v.score), t.score)}위 · {t.score}점
          </p>
          {rivals.length > 0 && (
            <p className="is-rival">
              같은 역을 노려요 {rivals.map((v) => <Tag key={v.id} b={b} id={v.id} />)}
            </p>
          )}
        </section>
      )}
      <button type="button" aria-pressed={on} onClick={() => switchTour(!on)}>
        열차 순회 {on ? '켜짐' : '꺼짐'}
      </button>
    </div>
  );
}
