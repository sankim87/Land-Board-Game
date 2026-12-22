// 턴제 결과표: 모둠 순위 아래에 학생 이름과 장점을 함께 싣는다.
import type { ComponentType } from 'react';
import type { Strength, StrengthId, StudentCard } from '@junction/shared/turnReport.js';
import {
  BoltIcon,
  BookIcon,
  BulbIcon,
  CompassIcon,
  FlameIcon,
  GiftIcon,
  ShieldIcon,
  SparkIcon,
  TargetIcon,
  TrophyIcon,
  UsersIcon,
} from '../icons/GameIcons.js';
import { competitionRank, finalScore } from './RelayStage.js';
import type { Board } from './RelayParts.js';
import './turn-result.css';

const ICON: Record<StrengthId, ComponentType<{ size?: number; color?: string }>> = {
  guide: CompassIcon,
  block: ShieldIcon,
  star: SparkIcon,
  sharp: TargetIcon,
  hard: BulbIcon,
  streak: BoltIcon,
  grow: TrophyIcon,
  dig: FlameIcon,
  pay: GiftIcon,
  steady: BookIcon,
  crew: UsersIcon,
};
function Badge({ s }: { s: Strength }) {
  const Icon = ICON[s.id];
  return (
    <span className="tr-icon" aria-hidden>
      <Icon size={20} color="currentColor" />
    </span>
  );
}
function Student({ card }: { card: StudentCard }) {
  const s = card.strength;
  return (
    <li className={'tr-student' + (s.best ? ' is-best' : '')}>
      <Badge s={s} />
      <div>
        <p>
          <b>{card.name}</b> <strong>{s.title}</strong>
        </p>
        <small>
          {s.proof}{' '}
          {s.best && <em>학급 최고</em>}
        </small>
      </div>
    </li>
  );
}

/** 교사용 화면: 순위대로 모둠 카드를 놓고 카드마다 학생을 모두 싣는다. */
export function TurnResultBoard({ b }: { b: Board }) {
  const crews = b.relay!.turn.teams;
  const trains = [...b.trains].sort((a, c) => finalScore(b, c) - finalScore(b, a));
  const scores = trains.map((t) => finalScore(b, t));
  // 두 줄로 놓은 모둠 카드의 학생 줄 수. 많으면 이름과 장점을 한 줄에 붙여 한 화면에 담는다.
  const rows = trains.reduce((sum, t, i) => {
    if (i % 2) return sum;
    const size = (id?: string) => crews.find((c) => c.id === id)?.crew?.length ?? 0;
    return sum + (trains[i + 1] ? Math.ceil(Math.max(size(t.id), size(trains[i + 1].id)) / 2) : Math.ceil(size(t.id) / 4));
  }, 0);
  return (
    <section className={'tr-board' + (rows > 7 ? ' is-dense' : '')} aria-label="모둠별 결과와 학생 장점">
      {trains.map((t) => {
        const x = crews.find((c) => c.id === t.id);
        if (!x) return null;
        return (
          <article key={t.id} className="tr-team" style={{ ['--team' as string]: t.color }}>
            <h2>
              <span>{competitionRank(scores, finalScore(b, t))}위</span>
              <b style={{ background: t.color, color: t.textOnColor }}>{t.numberLabel}호</b>
              <small>
                배송 {t.deliveriesCompleted}건 · 남은 석탄 {x.coal}칸
              </small>
              <strong>{t.score}점</strong>
            </h2>
            <ul>
              {(x.crew ?? []).map((card) => (
                <Student key={card.name} card={card} />
              ))}
            </ul>
          </article>
        );
      })}
    </section>
  );
}

/** 학생 폰: 내 장점을 크게, 그 아래에 우리 모둠 친구들의 장점을 싣는다. */
export function TurnResultPhone({ b, mine, strengths }: { b: Board; mine: string; strengths: Strength[] }) {
  const crew = b.relay!.turn.teams.find((x) => x.id === mine)?.crew ?? [];
  return (
    <div className="tr-phone">
      {strengths.length > 0 && (
        <section className="tr-me" aria-label="나의 장점">
          <h2>나의 장점</h2>
          <ul>
            {strengths.map((s) => (
              <li key={s.id} className={'tr-student' + (s.best ? ' is-best' : '')}>
                <Badge s={s} />
                <div>
                  <strong>{s.title}</strong>
                  <small>
                    {s.proof}{' '}
                    {s.best && <em>학급 최고</em>}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {crew.length > 1 && (
        <section className="tr-crew" aria-label="우리 모둠의 장점">
          <h2>우리 모둠의 장점</h2>
          <ul>
            {crew.map((card) => (
              <Student key={card.name} card={card} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
