import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import {
  FountainIcon,
  MegaphoneIcon,
  MysteryBoxIcon,
  RailIcon,
  StopGateIcon,
  TicketIcon,
  TrophyIcon,
} from '../icons/GameIcons.js';

/**
 * 전광판 게임 중 연출 모음.
 * - RoundCallouts: 운행 단계에 들어서면 이번 라운드 공개 사건을 큰 카드로 하나씩 띄운다.
 * - FinalCountdown: 단계 마감 5초 전부터 보드 가운데에 큰 숫자를 띄운다.
 * - useRankFlip / useScoreDeltas: 순위표 행이 자리를 바꿀 때 미끄러지고, 오른 점수를 +N으로 띄운다.
 * 모든 연출은 prefers-reduced-motion 에서 멈춘다.
 */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type PublicEvent = NonNullable<PublicBoardView['lastResolution']>['publicEvents'][number];

const EVENT_STYLE: Record<PublicEvent['kind'], { tone: string; order: number }> = {
  delivery: { tone: 'gold', order: 0 },
  plaza: { tone: 'amber', order: 1 },
  blocked: { tone: 'crimson', order: 2 },
  pass: { tone: 'emerald', order: 3 },
  build: { tone: 'blue', order: 4 },
  teacher: { tone: 'slate', order: 5 },
  box: { tone: 'violet', order: 1 },
};

function renderEventIcon(kind: PublicEvent['kind']) {
  switch (kind) {
    case 'delivery': return <TrophyIcon size={24} color="#FDE68A" />;
    case 'plaza': return <FountainIcon size={24} color="#FDBA74" />;
    case 'blocked': return <StopGateIcon size={24} color="#FCA5A5" />;
    case 'pass': return <TicketIcon size={24} color="#6EE7B7" />;
    case 'build': return <RailIcon size={24} color="#93C5FD" />;
    case 'teacher': return <MegaphoneIcon size={24} color="#CBD5E1" />;
    case 'box': return <MysteryBoxIcon size={24} color="#C4B5FD" />;
  }
}

const CALLOUT_START_MS = 1500; // 단계 전환 막(1.45초)이 걷힌 뒤 시작
const CALLOUT_EACH_MS = 1900;
const CALLOUT_MAX = 6;

export const RoundCallouts: React.FC<{ view: PublicBoardView }> = ({ view }) => {
  const [current, setCurrent] = useState<{ ev: PublicEvent; idx: number; total: number } | null>(null);
  /** 이미 띄운 라운드 키. 연습 R1 → 본게임 R1, 로비 복귀 후 새 게임 R1을 서로 다른 라운드로 본다. */
  const shownKeyRef = useRef<string | null>(null);
  const res = view.lastResolution;
  const active = view.phase === 'RESOLVE' && res !== null;

  const roundKey = res ? `${view.isPractice ? 'P' : 'R'}:${res.round}:${res.publicEvents[0]?.id ?? ''}` : null;

  useEffect(() => {
    if (view.phase === 'LOBBY') shownKeyRef.current = null;
  }, [view.phase]);

  useEffect(() => {
    if (!active || !res || !roundKey) return;
    if (shownKeyRef.current === roundKey) return;
    shownKeyRef.current = roundKey;
    if (prefersReducedMotion()) return;

    const queue = [...res.publicEvents]
      .sort((a, b) => EVENT_STYLE[a.kind].order - EVENT_STYLE[b.kind].order)
      .slice(0, CALLOUT_MAX);
    if (queue.length === 0) return;

    const timers: number[] = [];
    queue.forEach((ev, idx) => {
      timers.push(
        window.setTimeout(() => {
          setCurrent({ ev, idx, total: queue.length });
          if (ev.kind === 'delivery') soundEngine.playDelivery();
          else if (ev.kind === 'blocked') soundEngine.playBlocked();
          else if (ev.kind === 'pass') soundEngine.playPass();
          else if (ev.kind === 'plaza') soundEngine.playPlazaBloom();
          else if (ev.kind === 'box') soundEngine.play('crate');
          else soundEngine.playRailClack();
        }, CALLOUT_START_MS + idx * CALLOUT_EACH_MS),
      );
    });
    timers.push(
      window.setTimeout(() => setCurrent(null), CALLOUT_START_MS + queue.length * CALLOUT_EACH_MS),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [active, roundKey]);

  useEffect(() => {
    if (!active) setCurrent(null);
  }, [active]);

  if (!current) return null;
  const style = EVENT_STYLE[current.ev.kind];
  const train = current.ev.trainId ? view.trains.find((t) => t.id === current.ev.trainId) : undefined;

  return (
    <div className="jx-callout-wrap" aria-live="polite">
      <div
        key={`${current.ev.id}-${current.idx}`}
        className={`jx-callout is-${style.tone}`}
        style={{ ['--train' as string]: train?.color ?? 'transparent' }}
      >
        <span className="jx-callout-icon" aria-hidden="true">
          {renderEventIcon(current.ev.kind)}
        </span>
        <span className="jx-callout-text">{current.ev.text}</span>
        <span className="jx-callout-count mono">
          {current.idx + 1}/{current.total}
        </span>
      </div>
    </div>
  );
};

const COUNTDOWN_PHASES = new Set<PublicBoardView['phase']>(['QUIZ', 'NEGOTIATE', 'FINALIZE']);

export const FinalCountdown: React.FC<{ view: PublicBoardView }> = ({ view }) => {
  const sec = view.timerRemainingSec;
  const show = COUNTDOWN_PHASES.has(view.phase) && !view.paused && sec > 0 && sec <= 5;

  useEffect(() => {
    if (show) soundEngine.playTick(sec <= 3);
  }, [show, sec]);

  if (!show || prefersReducedMotion()) return null;
  return (
    <div className="jx-countdown" aria-hidden="true">
      <span key={sec} className={`jx-countdown-num mono ${sec <= 3 ? 'is-hot' : ''}`}>
        {sec}
      </span>
    </div>
  );
};

/** 순위표 행이 자리를 바꾸면 이전 위치에서 새 위치로 미끄러지게 한다 (FLIP). */
export function useRankFlip(container: React.RefObject<HTMLElement | null>, orderKey: string): void {
  const prevTops = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const rows = Array.from(el.querySelectorAll<HTMLElement>('[data-flip-id]'));
    const nextTops = new Map<string, number>();
    rows.forEach((row) => nextTops.set(row.dataset.flipId!, row.getBoundingClientRect().top));
    if (!prefersReducedMotion()) {
      rows.forEach((row) => {
        const id = row.dataset.flipId!;
        const before = prevTops.current.get(id);
        const after = nextTops.get(id);
        if (before === undefined || after === undefined) return;
        const dy = before - after;
        if (Math.abs(dy) < 2) return;
        row.animate(
          [
            { transform: `translateY(${dy}px)`, boxShadow: '0 12px 24px rgba(24,34,45,0.18)' },
            { transform: 'translateY(0)', boxShadow: '0 0 0 rgba(0,0,0,0)' },
          ],
          { duration: 650, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
      });
    }
    prevTops.current = nextTops;
  }, [orderKey]);
}

/** 열차별 점수가 오르면 {trainId: 오른 점수}를 잠깐 돌려준다 (2.4초). */
export function useScoreDeltas(rows: Array<{ trainId: string; score: number }>): Record<string, number> {
  const prev = useRef<Map<string, number> | null>(null);
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const scoreKey = rows.map((r) => `${r.trainId}:${r.score}`).join('|');

  useEffect(() => {
    const next = new Map(rows.map((r) => [r.trainId, r.score]));
    const before = prev.current;
    prev.current = next;
    if (!before) return;
    const gained: Record<string, number> = {};
    next.forEach((score, id) => {
      const old = before.get(id);
      if (old !== undefined && score > old) gained[id] = score - old;
    });
    if (Object.keys(gained).length === 0) return;
    setDeltas(gained);
    const t = window.setTimeout(() => setDeltas({}), 2400);
    return () => window.clearTimeout(t);
  }, [scoreKey]);

  return deltas;
}
