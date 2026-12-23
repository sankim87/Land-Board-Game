// 관람 때 학생 폰. 장면을 보기 전에 한 번 고르고, 우리 장면에서 한 번 누른다.
import { useEffect, useRef, useState } from 'react';
import type { StudentPrivateView } from '@junction/shared/types.js';
import { BLOCK_POINTS, BREAK_COST } from '@junction/shared/relayTurns.js';
import { Tag } from './RelayParts.js';

type Board = StudentPrivateView['publicBoard'];

// 아이폰 사파리에는 진동 기능이 없다.
const buzz = (pattern: number | number[]) => navigator.vibrate?.(pattern);

export function GuessPicker({
  b,
  mine,
  picked,
  onPick,
}: {
  b: Board;
  mine: string;
  picked: string | null;
  onPick: (team: string) => void;
}) {
  return (
    <section className="tn-card tp-guess" aria-label="예측 고르기">
      <h2>이번 턴에 가장 멀리 갈 열차는?</h2>
      <div>
        {b.relay!.teams.map(({ id }) => {
          const train = b.trains.find((x) => x.id === id)!;
          return (
            <button
              key={id}
              aria-pressed={picked === id}
              style={{ background: train.color, color: train.textOnColor }}
              onClick={() => onPick(id)}
            >
              {picked === id && '✓ '}
              {train.numberLabel}호{id === mine && <small>우리</small>}
            </button>
          );
        })}
      </div>
      <p>{picked ? '출발하기 전까지 바꿀 수 있어요' : '한 대를 골라요. 맞혀도 점수는 없어요'}</p>
    </section>
  );
}

export function GuessResult({ b, picked }: { b: Board; picked: string | null }) {
  const verdict = b.relay!.turn.verdict;
  if (!verdict?.best.length || !picked) return null;
  return (
    <p className="tp-verdict" role="status">
      {verdict.best.includes(picked) ? '🎯 예측이 맞았어요! ' : ''}가장 멀리 간 열차는{' '}
      {verdict.best.map((id) => (
        <Tag key={id} b={b} id={id} />
      ))}{' '}
      {verdict.far}칸
    </p>
  );
}

/** 우리 장면이 시작되면 화면이 모둠 색으로 번쩍이고 기적 버튼이 나온다. */
export function Whistle({ blown, onBlow }: { blown: boolean; onBlow: () => void }) {
  useEffect(() => void buzz([90, 60, 90]), []);
  return (
    <>
      <i className="tp-flash" aria-hidden />
      <button
        className="tp-whistle"
        disabled={blown}
        onClick={() => {
          buzz(200);
          onBlow();
        }}
      >
        {blown ? '빵! 울렸어요' : '기적 울리기'}
        <small>{blown ? '교실 화면에 내 이름이 나와요' : '누르면 교실 화면에 내 이름이 나와요'}</small>
      </button>
    </>
  );
}

/** 우리 바리케이드에 다른 열차가 걸리면 4초 동안 알린다. */
export function useCaught(b: Board, mine: string) {
  const { stage, turn } = b.relay!;
  const log = stage === 'watch' ? turn.log : [];
  const seen = useRef(log.length);
  const [caught, setCaught] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    const fresh = log.slice(seen.current);
    seen.current = log.length;
    const hit = fresh.filter((ev) => ev.kind !== 'deliver' && ev.owners.includes(mine)).at(-1);
    if (!hit || hit.kind === 'deliver') return;
    const who = b.trains.find((x) => x.id === hit.team)!.numberLabel + '호';
    setCaught({
      key: b.round + '-' + log.length,
      text:
        hit.kind === 'break'
          ? who + '가 부딪혔어요. 석탄 +' + +(BREAK_COST / hit.owners.length).toFixed(1) + '칸' + (hit.scorers?.includes(mine) ? ' · 막기 +' + BLOCK_POINTS + '점' : '')
          : who + '가 우리 바리케이드 앞에 멈췄어요',
    });
    buzz([60, 40, 60, 40, 160]);
    // 관람 중에는 화면 정보가 매초 새로 오므로 기록의 개수로만 비교한다.
  }, [log.length]);
  useEffect(() => {
    if (!caught) return undefined;
    const timer = window.setTimeout(() => setCaught(null), 4000);
    return () => window.clearTimeout(timer);
  }, [caught]);
  return stage === 'watch' ? caught : null;
}
