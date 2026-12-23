// 학생 폰 조각: 우리 열차 소개, 관람 중 이동 띠, 끊김 안내.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { PublicTrainSummary } from '@junction/shared/types.js';
import type { TurnPublic } from '@junction/shared/relayTurns.js';
import { FlagIcon } from '../icons/GameIcons.js';
import { TrainArt, trainColorName, trainNumber } from './TrainArt.js';

const teamStyle = (t: PublicTrainSummary) =>
  ({ '--team': t.color, '--team-ink': t.textOnColor, '--team-dark': t.darkColor }) as CSSProperties;

/** 경기를 시작할 때와 다시 들어왔을 때 우리 열차를 화면 가득 보여 준다. 5초 뒤 저절로 닫힌다. */
export function TeamIntro({
  auto,
  t,
  here,
  me,
  goal,
  onClose,
}: {
  auto: boolean;
  t: PublicTrainSummary;
  here: string;
  me: string;
  /** 이미 고른 목적지. 다시 들어온 학생이 바로 알 수 있게 보여 준다. */
  goal?: string;
  onClose: () => void;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const timer = auto ? window.setTimeout(() => close.current(), 5000) : undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [auto]);
  return (
    <div className="tn-intro" role="dialog" aria-modal="true" aria-label="우리 열차" style={teamStyle(t)} onClick={onClose}>
      <p>우리 열차는</p>
      <TrainArt t={t} />
      <h1>
        {trainColorName(t)} {trainNumber(t)}호
      </h1>
      <p>
        지금 <b>{here}</b>역에 있어요
      </p>
      {goal && (
        <p className="tn-intro-goal">
          목적지는 <b>{goal}</b>역이에요
        </p>
      )}
      <ul>
        {t.memberNames.map((name, i) => (
          <li key={i} className={name === me ? 'is-me' : ''}>
            {name}
          </li>
        ))}
      </ul>
      <button ref={button} onClick={onClose}>
        알겠어요
      </button>
    </div>
  );
}

/** 모든 단계에서 같은 자리에 우리 목적지를 크게 보여 준다. */
export function GoalBar({
  goal,
  points,
  left,
  arrived,
  picking,
}: {
  goal?: string;
  points: number;
  left: number;
  /** 이번 관람에서 도착했으면 역과 받은 점수 */
  arrived?: { station: string; points: number };
  /** 아직 고르지 않았을 때의 안내 */
  picking: string;
}) {
  return (
    <section className={'tp-goal' + (arrived ? ' is-done' : goal ? '' : ' is-empty')} aria-label="우리 목적지">
      <FlagIcon size={26} />
      {arrived ? (
        <>
          <strong>{arrived.station} 도착!</strong>
          <span className="rl-fill" />
          <b>+{arrived.points}점</b>
        </>
      ) : goal ? (
        <>
          <small>우리 목적지</small>
          <strong>{goal}</strong>
          <span className="rl-fill" />
          <span>{left}칸 남음</span>
          <b>{points}점</b>
        </>
      ) : (
        <span>{picking}</span>
      )}
    </section>
  );
}

/** 관람 때 우리 열차가 목적지까지 몇 칸 남았는지 띠로 보여 준다. */
export function TrainTrack({
  t,
  here,
  goal,
  team,
}: {
  t: PublicTrainSummary;
  here: string;
  goal?: string;
  team: TurnPublic['teams'][number];
}) {
  const total = Math.max(1, team.route.length);
  const part = goal ? team.done / total : 1;
  return (
    <div className="tp-track" style={{ ...teamStyle(t), '--part': part } as CSSProperties}>
      <div className="tp-run">
        <TrainArt t={t} />
      </div>
      <div className="tp-rail" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <i key={i} className={i < team.done || !goal ? 'is-done' : ''} />
        ))}
      </div>
      <div className="tp-ends">
        <span>
          지금 <b>{here}</b>
        </span>
        <span>{goal ? <>목적지 <b>{goal}</b></> : <b>도착!</b>}</span>
      </div>
    </div>
  );
}

/** 연결이 끊기면 바로 알리고, 돌아오면 2.5초 동안 알려 준다. */
export function OfflineBar({
  connected,
  name,
  onRetry,
}: {
  connected: boolean;
  name: string;
  onRetry?: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [back, setBack] = useState(false);
  const wasOff = useRef(false);
  useEffect(() => {
    if (!connected) {
      wasOff.current = true;
      setBack(false);
      const since = Date.now();
      setSeconds(0);
      const timer = window.setInterval(() => setSeconds(Math.round((Date.now() - since) / 1000)), 1000);
      return () => window.clearInterval(timer);
    }
    if (!wasOff.current) return undefined;
    wasOff.current = false;
    setBack(true);
    const timer = window.setTimeout(() => setBack(false), 2500);
    return () => window.clearTimeout(timer);
  }, [connected]);
  if (connected)
    return back ? (
      <div className="tp-back" role="status">
        ✓ 다시 연결됐어요
      </div>
    ) : null;
  return (
    <div className="tp-off" role="alert">
      <b>연결이 끊겼어요{seconds > 0 && ` · ${seconds}초`}</b>
      <span>
        {seconds < 8
          ? '자동으로 다시 연결하고 있어요.'
          : `와이파이를 확인하거나 QR을 다시 찍어요. ${name} 자리는 그대로 있어요.`}
      </span>
      {onRetry && <button onClick={onRetry}>다시 연결</button>}
    </div>
  );
}
