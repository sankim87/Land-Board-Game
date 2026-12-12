import React, { useEffect, useRef, useState } from 'react';
import type { StudentPrivateView, TrainMovementPublic } from '../../../games/junction/shared/types.js';
import { TravelledRoute } from './RouteTicket.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import {
  CheckCircleIcon,
  StopGateIcon,
  TrainIcon,
  TrophyIcon,
  XCircleIcon,
} from '../icons/GameIcons.js';

/**
 * 학생 폰 순간 연출.
 * 1. 퀴즈 답을 내면 화면 가득 정답/오답 플래시 (1.1초).
 * 2. 운행 단계에 들어서면 내 열차 결과 카드 (도착 +4 / 멈춤 / 전진, 3.6초, 눌러서 닫기).
 * 글 대신 큰 아이콘·숫자·색으로 결과를 먼저 보여 주고, 자세한 영수증은 아래 화면에 그대로 둔다.
 */

type ResultIconKind = 'trophy' | 'blocked' | 'train';

type Moment =
  | { id: number; kind: 'quiz'; correct: boolean; answer?: string }
  | {
      id: number;
      kind: 'result';
      tone: 'gold' | 'emerald' | 'slate' | 'crimson';
      iconKind: ResultIconKind;
      title: string;
      lines: string[];
    };

function renderMomentIcon(kind: ResultIconKind) {
  switch (kind) {
    case 'trophy': return <TrophyIcon size={54} color="#D97706" />;
    case 'blocked': return <StopGateIcon size={54} color="#DC2626" />;
    case 'train': return <TrainIcon size={54} color="#059669" />;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    // 진동을 지원하지 않는 기기는 조용히 넘어간다
  }
}

export const StudentMoments: React.FC<{
  view: StudentPrivateView | null;
  movement: TrainMovementPublic | null;
}> = ({ view, movement }) => {
  const [moment, setMoment] = useState<Moment | null>(null);
  const attemptsRef = useRef<number | null>(null);
  const receiptKeyRef = useRef<string | null>(null);

  // 1) 퀴즈 정답/오답
  const attempts = view?.myQuiz?.attempts ?? null;
  const round = view?.publicBoard.round ?? 0;
  useEffect(() => {
    if (!attempts) {
      attemptsRef.current = null;
      return;
    }
    const prev = attemptsRef.current;
    attemptsRef.current = attempts.length;
    if (prev === null || attempts.length <= prev) return;
    const last = attempts[attempts.length - 1];
    if (last.correct) {
      soundEngine.playCorrect();
      buzz(35);
    } else {
      soundEngine.playWrong();
      buzz([70, 50, 70]);
    }
    setMoment({ id: Date.now(), kind: 'quiz', correct: last.correct, answer: last.correctAnswer });
  }, [attempts?.length, round]);

  // 2) 운행 결과 (운행 중에 새로고침해 들어온 경우에는 띄우지 않는다)
  const phase = view?.publicBoard.phase;
  const receipt = view?.myReceipt ?? null;
  const sawEarlierPhaseRef = useRef(false);
  useEffect(() => {
    if (phase && phase !== 'RESOLVE') sawEarlierPhaseRef.current = true;
  }, [phase]);
  useEffect(() => {
    if (phase !== 'RESOLVE' || !receipt || receipt.round !== round) return;
    const key = `${receipt.round}:${receipt.trainId}`;
    if (receiptKeyRef.current === key) return;
    receiptKeyRef.current = key;
    if (!sawEarlierPhaseRef.current) return;

    const received = receipt.tollTransactions
      .filter((t) => t.direction === 'received')
      .reduce((a, t) => a + t.amount, 0);
    const paid = receipt.tollTransactions.filter((t) => t.direction === 'paid').reduce((a, t) => a + t.amount, 0);
    const lines: string[] = [];
    if (receipt.passContributionPoints > 0) lines.push(`통행 기여 +${receipt.passContributionPoints}점`);
    if (received > 0) lines.push(`통행료 +${received}C`);
    if (paid > 0) lines.push(`통행료 −${paid}C`);
    if (receipt.maintenanceCreditEarned > 0) lines.push(`정비 +${receipt.maintenanceCreditEarned}C`);
    if (receipt.boxSummary) lines.push(`물음표 상자: ${receipt.boxSummary}`);
    if ((receipt.secretMissionPoints ?? 0) > 0) lines.push(`비밀 미션 달성 +${receipt.secretMissionPoints}점`);

    // 기차 기적 소리가 먼저 나므로 결과 소리는 조금 늦게 낸다 (화면을 떠나면 취소)
    let soundTimer: number | undefined;
    const later = (fn: () => void) => {
      soundTimer = window.setTimeout(fn, 700);
    };
    if (receipt.delivered) {
      later(() => soundEngine.playDelivery());
      buzz([40, 60, 40, 60, 120]);
      setMoment({
        id: Date.now(),
        kind: 'result',
        tone: 'gold',
        iconKind: 'trophy',
        title: `목적지 도착! +${receipt.deliveryPointsEarned || 4}점`,
        lines,
      });
    } else if (receipt.stoppedReason) {
      later(() => soundEngine.playBlocked());
      buzz([80, 60, 80]);
      setMoment({
        id: Date.now(),
        kind: 'result',
        tone: 'crimson',
        iconKind: 'blocked',
        title: '이번 턴은 멈췄어요',
        lines: [receipt.stoppedReason, ...lines],
      });
    } else {
      if (received > 0) later(() => soundEngine.playCoin());
      buzz(40);
      setMoment({
        id: Date.now(),
        kind: 'result',
        tone: lines.length > 0 ? 'emerald' : 'slate',
        iconKind: 'train',
        title: '출발 완료!',
        lines: lines.length > 0 ? lines : [receipt.movementSummary],
      });
    }
    // 상자·비밀 미션 소리는 결과 소리 뒤에 차례로 낸다.
    const extraTimers: number[] = [];
    if (receipt.boxSummary) extraTimers.push(window.setTimeout(() => soundEngine.play('crate', {}, () => soundEngine.playCoin()), 1500));
    if ((receipt.secretMissionPoints ?? 0) > 0) {
      extraTimers.push(window.setTimeout(() => soundEngine.play('mission', {}, () => soundEngine.playDelivery()), receipt.boxSummary ? 2400 : 1500));
    }
    return () => {
      if (soundTimer !== undefined) window.clearTimeout(soundTimer);
      extraTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [phase, round, receipt?.round, receipt?.trainId]);

  // 3) 숨은 동전 발견 · 도전 문제 채점 (내 폰에서만)
  const coinFound = Boolean(view?.secretCoinFound);
  const coinRef = useRef<boolean | null>(null);
  useEffect(() => {
    const prev = coinRef.current;
    coinRef.current = coinFound;
    if (prev === false && coinFound) {
      soundEngine.playCoin();
      buzz([30, 40, 30]);
    }
  }, [coinFound]);

  const bonusAnswered = view?.myBonusQuiz?.answered ?? null;
  const bonusCorrect = view?.myBonusQuiz?.correct ?? null;
  const bonusRef = useRef<boolean | null>(null);
  useEffect(() => {
    const prev = bonusRef.current;
    bonusRef.current = bonusAnswered;
    if (prev === false && bonusAnswered) {
      if (bonusCorrect) {
        soundEngine.playCorrect();
        window.setTimeout(() => soundEngine.playCoin(), 350);
      } else {
        soundEngine.playWrong();
      }
    }
  }, [bonusAnswered, bonusCorrect]);

  useEffect(() => {
    if (!moment) return;
    const ms = moment.kind === 'quiz' ? 1100 : 3600;
    const t = window.setTimeout(() => setMoment((cur) => (cur?.id === moment.id ? null : cur)), ms);
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoment(null);
    };
    window.addEventListener('keydown', close);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', close);
    };
  }, [moment]);

  if (!moment) return null;
  const reduced = prefersReducedMotion();

  if (moment.kind === 'quiz') {
    return (
      <div
        key={moment.id}
        className={`jx-moment jx-moment-quiz ${moment.correct ? 'is-correct' : 'is-wrong'} ${reduced ? 'is-reduced' : ''}`}
        role="status"
        aria-live="assertive"
        onClick={() => setMoment(null)}
      >
        <div className="jx-moment-mark">
          {moment.correct ? <CheckCircleIcon size={64} color="#FFFFFF" /> : <XCircleIcon size={64} color="#FFFFFF" />}
        </div>
        <div className="jx-moment-title">{moment.correct ? '정답!' : '아쉬워요'}</div>
        {!moment.correct && moment.answer && <div className="jx-moment-sub">정답 · {moment.answer}</div>}
      </div>
    );
  }

  if (!view || phase !== 'RESOLVE') return null;
  const waiting = moment.iconKind === 'train' && movement?.steps.length === 0;
  return (
    <div
      key={moment.id}
      className={`jx-moment jx-moment-result is-${moment.tone} ${reduced ? 'is-reduced' : ''}`}
      role="status"
      aria-live="assertive"
      onClick={() => setMoment(null)}
    >
      {moment.tone === 'gold' && !reduced && (
        <div className="jx-burst" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ ['--a' as string]: `${(360 / 14) * i}deg`, ['--d' as string]: `${i % 3}` }} />
          ))}
        </div>
      )}
      <div className="jx-moment-card">
        <div className="jx-moment-icon">{renderMomentIcon(moment.iconKind)}</div>
        <div className="jx-moment-title">{waiting ? '이번 턴은 대기' : moment.title}</div>
        {movement && <TravelledRoute map={view.publicBoard.map} movement={movement} replay />}
        {moment.lines.map((l, i) => (
          <div key={i} className="jx-moment-line">
            {l}
          </div>
        ))}
        <button type="button" className="jx-moment-tap">눌러서 닫기</button>
      </div>
    </div>
  );
};
