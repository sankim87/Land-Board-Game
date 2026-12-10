// ============================================================================
// 교사가 보여 주는 화면의 공통 연출 (두 게임).
// 1. UrgencyFrame: 마감 10초 전부터 화면 테두리가 붉게 숨 쉰다. 5초 전부터는 더 빨라진다.
// 2. BigCountdown: 마감 5초 전부터 가운데에 큰 숫자 (분기점 전광판은 자체 숫자가 있어 끈다).
// 3. ConfettiBurst: burstKey 가 바뀔 때마다 색종이가 한 번 터진다 (판정·결산).
// 4. RoundSweep: 라운드가 바뀌면 빛줄기가 화면을 한 번 가로지른다.
// 모두 pointer-events 없음 · prefers-reduced-motion 에서는 그리지 않는다.
// ============================================================================
import React, { useEffect, useMemo, useState } from 'react';
import './game-shell.css';

function reducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 남은 초를 0.25초마다 다시 센다. endsAt 이 null 이면 fallbackSec 를 쓴다. */
export function useRemainingSec(endsAt: number | null | undefined, fallbackSec: number, paused: boolean): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (paused || !endsAt) return undefined;
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [endsAt, paused]);
  if (paused || !endsAt) return Math.max(0, Math.round(fallbackSec));
  return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
}

export interface StageFlairProps {
  /** 남은 초. 시간 제한이 없는 단계면 null */
  sec: number | null;
  paused?: boolean;
  /** 가운데 큰 숫자를 띄울지 (기본 true) */
  bigCountdown?: boolean;
  /** 바뀔 때마다 색종이 */
  burstKey?: string | null;
  /** 색종이 색 (팀 색 등). 없으면 기본 무지개 */
  burstColors?: string[];
  /** 바뀔 때마다 빛줄기 (라운드 번호 등) */
  sweepKey?: string | number | null;
  sweepLabel?: string;
  /** 처음 그릴 때도 색종이를 터뜨린다 (결산 화면) */
  burstOnMount?: boolean;
}

const DEFAULT_COLORS = ['#F59E0B', '#EF4444', '#3B82F6', '#10B981', '#A855F7', '#F472B6'];

export const StageFlair: React.FC<StageFlairProps> = ({
  sec,
  paused,
  bigCountdown = true,
  burstKey,
  burstColors,
  sweepKey,
  sweepLabel,
  burstOnMount,
}) => {
  const reduced = reducedMotion();
  const live = sec !== null && !paused && sec > 0;
  const urgent = live && sec! <= 10;
  const hot = live && sec! <= 5;

  // 처음 값에는 터지지 않게, 바뀐 뒤부터 연출한다.
  const [burst, setBurst] = useState<string | null>(null);
  const [firstBurst] = useState(burstOnMount ? null : burstKey ?? null);
  useEffect(() => {
    if (!burstKey || burstKey === firstBurst) return undefined;
    setBurst(burstKey);
    const id = window.setTimeout(() => setBurst(null), 2600);
    return () => window.clearTimeout(id);
  }, [burstKey, firstBurst]);

  const [sweep, setSweep] = useState<string | null>(null);
  const [firstSweep] = useState(sweepKey ?? null);
  useEffect(() => {
    if (sweepKey === null || sweepKey === undefined || sweepKey === firstSweep) return undefined;
    setSweep(String(sweepKey));
    const id = window.setTimeout(() => setSweep(null), 1800);
    return () => window.clearTimeout(id);
  }, [sweepKey, firstSweep]);

  if (reduced) return null;
  return (
    <div className="lbg-flair" aria-hidden>
      {urgent && <div className={`lbg-urgency ${hot ? 'is-hot' : ''}`} />}
      {bigCountdown && hot && (
        <div className="lbg-bigcount">
          <span key={sec!} className={sec! <= 3 ? 'is-hot' : ''}>{sec}</span>
        </div>
      )}
      {sweep && (
        <div key={sweep} className="lbg-sweep">
          {sweepLabel && <span>{sweepLabel}</span>}
        </div>
      )}
      {burst && <Confetti key={burst} colors={burstColors?.length ? burstColors : DEFAULT_COLORS} />}
    </div>
  );
};

const Confetti: React.FC<{ colors: string[] }> = ({ colors }) => {
  const pieces = useMemo(
    () =>
      Array.from({ length: 56 }, (_, i) => ({
        left: (i * 37) % 100,
        delay: (i % 8) * 0.06,
        dur: 1.6 + ((i * 7) % 10) / 10,
        drift: ((i * 53) % 160) - 80,
        spin: ((i * 97) % 720) - 360,
        color: colors[i % colors.length],
        w: 8 + (i % 3) * 4,
        round: i % 4 === 0,
      })),
    [colors],
  );
  return (
    <div className="lbg-confetti">
      {pieces.map((p, i) => (
        <i
          key={i}
          style={{
            left: `${p.left}%`,
            width: p.w,
            height: p.round ? p.w : p.w * 0.5,
            borderRadius: p.round ? '50%' : 2,
            background: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.dur}s`,
            ['--drift' as string]: `${p.drift}px`,
            ['--spin' as string]: `${p.spin}deg`,
          }}
        />
      ))}
    </div>
  );
};
