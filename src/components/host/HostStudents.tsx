// 경기 중 학생 관리 창: 접속 상태, 재입장 PIN, 내보내기.
import { useEffect, useRef, useState } from 'react';
import type { TeacherControlView } from '@junction/shared/types.js';
import { Tag, type Board, type Send } from '../relay/RelayParts.js';

export type Roster = TeacherControlView['participants'];

/** 학생이 함께 보는 화면이라 누르고 있는 동안에만 PIN을 보여 준다. */
export function PinPeek({ pin }: { pin: string }) {
  const [shown, setShown] = useState(false);
  const hide = () => setShown(false);
  return (
    <button
      type="button"
      className="hs-pin"
      onPointerDown={() => setShown(true)}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setShown(true)}
      onKeyUp={hide}
      onBlur={hide}
    >
      {shown ? 'PIN ' + pin : 'PIN 누르고 보기'}
    </button>
  );
}

export function HostStudents({
  b,
  roster,
  send,
  onClose,
}: {
  b: Board;
  roster: Roster;
  send: Send;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => ref.current?.showModal(), []);
  const people = roster.filter((p) => !p.isBot);
  // 끊긴 학생을 먼저, 그다음은 열차 번호 순서로 둔다.
  const order = (p: Roster[number]) => (p.connected ? 1 : 0) + (p.kicked ? 2 : 0);
  const sorted = [...people].sort(
    (x, y) => order(x) - order(y) || (x.trainNumber ?? '99').localeCompare(y.trainNumber ?? '99'),
  );
  return (
    <dialog
      ref={ref}
      className="hs-dialog"
      aria-labelledby="hs-students"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="hs-dialog-body">
        <header>
          <h2 id="hs-students">학생 관리</h2>
          <button type="button" className="hs-close" aria-label="닫기" onClick={() => ref.current?.close()}>
            ✕
          </button>
        </header>
        <p>다른 휴대폰으로 들어오는 학생은 이름과 PIN을 넣어요.</p>
        {sorted.length === 0 && <p>들어온 학생이 없어요.</p>}
        <ul className="hs-people">
          {sorted.map((p) => {
            const train = b.trains.find((t) => t.numberLabel === p.trainNumber);
            return (
              <li key={p.id}>
                {train ? <Tag b={b} id={train.id} /> : <small>관전</small>}
                <b>{p.name}</b>
                <span className={p.kicked || !p.connected ? 'is-off' : ''}>
                  {p.kicked ? '내보냄' : p.connected ? '접속 중' : '끊김'}
                </span>
                {p.kicked ? (
                  <button type="button" onClick={() => send('teacher:unkickParticipant', { playerId: p.id })}>
                    다시 허용
                  </button>
                ) : asking === p.id ? (
                  <>
                    <button
                      type="button"
                      className="is-danger"
                      onClick={() => {
                        send('teacher:kickParticipant', { playerId: p.id });
                        setAsking(null);
                      }}
                    >
                      정말 내보내기
                    </button>
                    <button type="button" onClick={() => setAsking(null)}>
                      취소
                    </button>
                  </>
                ) : (
                  <>
                    <PinPeek pin={p.pin} />
                    <button type="button" onClick={() => setAsking(p.id)}>
                      내보내기
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
