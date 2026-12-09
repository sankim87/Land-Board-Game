import React, { useCallback, useRef, useState } from 'react';
import type { StudentPrivateView } from '../../../games/junction/shared/types.js';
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
            className="input"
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
 * 비밀 미션 카드. 옆 친구가 보지 못하게 평소에는 흐리게 두고, 누르고 있는 동안만 보인다.
 */
export const SecretMissionCard: React.FC<{ mission: NonNullable<StudentPrivateView['mySecretMission']> }> = ({
  mission,
}) => {
  const [peek, setPeek] = useState(false);
  const pct = Math.round((Math.min(mission.progress, mission.target) / Math.max(1, mission.target)) * 100);
  const hidden = !peek && !mission.completed;
  return (
    <section
      className={`jx-secret-mission ${mission.completed ? 'is-done' : ''} ${hidden ? 'is-hidden' : ''}`}
      aria-label="비밀 미션"
      onPointerDown={() => setPeek(true)}
      onPointerUp={() => setPeek(false)}
      onPointerLeave={() => setPeek(false)}
      onPointerCancel={() => setPeek(false)}
      style={{ touchAction: 'manipulation', userSelect: 'none', cursor: 'pointer' }}
    >
      <div className="jx-sm-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {hidden ? <EyeOffIcon size={15} color="currentColor" /> : <TargetIcon size={15} color="currentColor" />}
          비밀 미션 {hidden ? '· 꾹 누르면 보여요' : ''}
        </span>
        <span className="mono">
          {mission.completed ? `달성 +${mission.reward}점` : `${mission.progress}/${mission.target}`}
        </span>
      </div>
      <strong>{mission.title}</strong>
      <p>{mission.detail}</p>
      <div className="jx-sm-bar" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
    </section>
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
  const [honk, setHonk] = useState(0);

  const onPointerDown = useCallback(() => {
    if (!enabled) return;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      setHonk((n) => n + 1);
      try {
        navigator.vibrate?.([60, 40, 120]);
      } catch {
        /* 진동이 없는 기기 */
      }
      tapsRef.current = [];
    }, 600);
  }, [enabled]);

  const onPointerUp = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (!enabled) return;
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
  }, [enabled, send]);

  return {
    badgeProps: {
      onPointerDown,
      onPointerUp,
      onPointerCancel: onPointerUp,
      style: { touchAction: 'manipulation' as const, userSelect: 'none' as const, cursor: 'default' },
    },
    honkKey: honk,
  };
}
