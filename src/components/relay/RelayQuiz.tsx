import { useEffect, useState } from 'react';
import type { RelayPrivate } from '@junction/shared/relay.js';
import { FlameIcon } from '../icons/GameIcons.js';

/** 문제 한 장. 보낸 뒤 결과가 올 때까지 다시 누르지 못하게 잠근다. */
export function RelayQuiz({
  q,
  paused,
  error,
  right,
  charging,
  onAnswer,
}: {
  q: NonNullable<RelayPrivate['question']>;
  paused: boolean;
  error?: string | null;
  /** 맞혔을 때 문구 */
  right: string;
  /** 자동으로 쌓이는 동안의 이름 (자동 충전, 자동 채굴) */
  charging: string;
  onAnswer: (answer: string, serial: number) => void;
}) {
  const [pending, setPending] = useState<number | null>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => setPending(null), [q.serial, q.feedback, error]);
  useEffect(() => {
    if (pending === null) return undefined;
    const timer = window.setTimeout(() => setPending(null), 2500);
    return () => window.clearTimeout(timer);
  }, [pending]);
  const locked = paused || pending === q.serial;
  const answer = (value: string) => {
    if (locked || !value.trim()) return;
    setPending(q.serial);
    setPicked(value);
    onAnswer(value.trim(), q.serial);
  };
  return (
    <section className="rl-sheet rl-quiz" key={q.serial}>
      <div className="rl-sub">
        <FlameIcon /> {q.category || '퀴즈'}
        <span className="rl-fill" />
        {q.feedback !== undefined
          ? '다음 문제 준비 중'
          : q.charging
            ? charging + ' ' + q.charging + '초'
            : charging.replace('자동 ', '') + ' 멈춤'}
      </div>
      {!q.charging && q.feedback === undefined && (
        <div role="status" className="rl-warn">
          답을 보내면 다음 문제에서 다시 쌓여요.
        </div>
      )}
      <h2>{q.question}</h2>
      {q.feedback !== undefined ? (
        <div className={'rl-feedback ' + (q.feedback ? '' : 'wrong')} role="status">
          {q.feedback ? right : '정답은 ' + q.correctAnswer + '예요.'}
        </div>
      ) : q.type === 'short' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            answer(String(new FormData(e.currentTarget).get('answer') ?? ''));
          }}
        >
          <input name="answer" aria-label="정답" placeholder="답 입력" required maxLength={512} disabled={locked} />
          <button disabled={locked}>보내기</button>
        </form>
      ) : (
        q.choices.map((c, i) => (
          <button key={i} className={pending === q.serial && picked === c ? 'is-sent' : undefined} disabled={locked} onClick={() => answer(c)}>
            <span>{i + 1}</span>
            {c}
          </button>
        ))
      )}
    </section>
  );
}
