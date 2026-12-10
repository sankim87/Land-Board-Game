import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { StudentPrivateView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { EyeOffIcon, MysteryBoxIcon, TargetIcon } from '../icons/GameIcons.js';

type Send = (action: string, payload?: Record<string, unknown>) => void;

/** 물음표 상자에서 받은 도전 문제(퀴즈 단계에만 보인다) */
export const BonusQuizCard: React.FC<{
  bonus: NonNullable<StudentPrivateView['myBonusQuiz']>;
  send: Send;
}> = ({ bonus, send }) => {
  const [text, setText] = useState('');
  const q = bonus.question;
  return (
    <section className="jx-bonus-card" aria-label="물음표 상자 도전 문제">
      <h4>
        <MysteryBoxIcon size={20} color="#6D28D9" /> 상자에서 나온 도전 문제
      </h4>
      <div className="jx-bonus-q">{q.question}</div>
      {bonus.answered ? (
        <div className={`jx-bonus-result ${bonus.correct ? 'is-ok' : 'is-no'}`}>
          {bonus.correct ? '정답! +2C, +1점을 받았어요.' : '아쉽게 틀렸어요.'}
        </div>
      ) : q.choices.length > 0 ? (
        <div className="jx-bonus-choices">
          {q.choices.map((ch) => (
            <button key={ch} type="button" onClick={() => send('student:submitBonusQuiz', { answer: ch })}>
              {ch}
            </button>
          ))}
        </div>
      ) : (
        <form
          style={{ display: 'flex', gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send('student:submitBonusQuiz', { answer: text.trim() });
          }}
        >
          <input
            className="input-field"
            style={{ flex: 1 }}
            value={text}
            placeholder="정답을 입력하세요"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn btn-agree">
            제출
          </button>
        </form>
      )}
      {!bonus.answered && <small style={{ color: '#6D28D9', fontWeight: 700 }}>한 번만 낼 수 있어요. 맞히면 +2C, +1점.</small>}
    </section>
  );
};

/**
 * 비밀 미션. 평소에는 한 줄 칩으로 접혀 있어 화면을 덜 차지하고, 옆 친구가 보지 못한다.
 * 손가락으로 꾹 누르거나(포인터) Space/Enter 를 누르고 있는 동안만 내용이 펼쳐진다.
 * 달성하면 칩에 결과만 보인다.
 */
export const SecretMissionCard: React.FC<{ mission: NonNullable<StudentPrivateView['mySecretMission']> }> = ({
  mission,
}) => {
  const [peek, setPeek] = useState(false);
  const pct = Math.round((Math.min(mission.progress, mission.target) / Math.max(1, mission.target)) * 100);
  const show = () => setPeek(true);
  const hide = () => setPeek(false);
  return (
    <div>
      <button
        type="button"
        className={`jx-sm-chip ${mission.completed ? 'is-done' : ''}`}
        aria-expanded={peek}
        aria-label={`비밀 미션 ${mission.progress}/${mission.target}. 누르고 있으면 내용이 보여요.`}
        onPointerDown={show}
        onPointerUp={hide}
        onPointerLeave={hide}
        onPointerCancel={hide}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            show();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') hide();
        }}
        onBlur={hide}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {peek ? <TargetIcon size={16} color="currentColor" /> : <EyeOffIcon size={16} color="currentColor" />}
          {mission.completed ? `비밀 미션 달성 +${mission.reward}점` : '비밀 미션 · 꾹 눌러 보기'}
        </span>
        <span className="mono">
          {Math.min(mission.progress, mission.target)}/{mission.target}
        </span>
      </button>
      {peek && (
        <section className="jx-secret-mission" aria-live="polite" style={{ marginTop: 6 }}>
          <strong>{mission.title}</strong>
          <p>{mission.detail}</p>
          <div className="jx-sm-bar" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </div>
        </section>
      )}
    </div>
  );
};

/**
 * 열차 번호판 숨은 기믹.
 * - 3초 안에 7번 두드리면 숨은 동전(열차당 한 번 +1C, 그 뒤로는 장난 반응)
 * - 0.6초 꾹 누르면 경적: 번호판이 흔들리고 폰이 짧게 진동
 * 반환값을 번호판 요소에 펼쳐 붙인다.
 */
export function useSecretTrainBadge(send: Send, enabled: boolean) {
  const tapsRef = useRef<number[]>([]);
  const holdTimerRef = useRef<number | null>(null);
  /** 경적이 울린 뒤 손을 뗄 때 나오는 pointerup 한 번은 탭으로 세지 않는다. */
  const honkedRef = useRef(false);
  const [honking, setHonking] = useState(false);
  const honkOffRef = useRef<number | null>(null);

  const clearHold = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      clearHold();
      if (honkOffRef.current) window.clearTimeout(honkOffRef.current);
    },
    [clearHold],
  );

  const onPointerDown = useCallback(() => {
    if (!enabled) return;
    clearHold();
    honkedRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      honkedRef.current = true;
      tapsRef.current = [];
      // 클래스만 껐다 켜서 흔들기(요소를 다시 만들지 않음)
      setHonking(false);
      window.requestAnimationFrame(() => setHonking(true));
      if (honkOffRef.current) window.clearTimeout(honkOffRef.current);
      honkOffRef.current = window.setTimeout(() => setHonking(false), 650);
      soundEngine.playWhistle();
      try {
        navigator.vibrate?.([60, 40, 120]);
      } catch {
        /* 진동이 없는 기기 */
      }
    }, 600);
  }, [enabled, clearHold]);

  const onPointerUp = useCallback(() => {
    clearHold();
    if (!enabled) return;
    if (honkedRef.current) {
      honkedRef.current = false;
      return;
    }
    const now = Date.now();
    tapsRef.current = [...tapsRef.current.filter((t) => now - t < 3000), now];
    if (tapsRef.current.length >= 7) {
      tapsRef.current = [];
      send('student:secretTap');
      try {
        navigator.vibrate?.(30);
      } catch {
        /* 무시 */
      }
    }
  }, [enabled, send, clearHold]);

  /** 스크롤·제스처로 취소되면 타이머만 멈추고 탭으로 세지 않는다. */
  const onPointerCancel = useCallback(() => {
    clearHold();
    honkedRef.current = false;
  }, [clearHold]);

  return {
    badgeProps: {
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onPointerLeave: onPointerCancel,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      style: {
        touchAction: 'manipulation' as const,
        userSelect: 'none' as const,
        WebkitTouchCallout: 'none' as const,
        cursor: 'default',
      },
    },
    honking,
  };
}
