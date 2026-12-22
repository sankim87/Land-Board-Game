// 교사용 화면 아래 진행 막대. 매 턴 쓰는 버튼만 밖에 두고 나머지는 '더보기'에 모은다.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RELAY_ROUND_LIMIT } from '@junction/shared/relay.js';
import { TURN_STAGES } from '@junction/shared/relayTurns.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import type { Board, Send } from '../relay/RelayParts.js';
import { ConfirmDialog } from '../shell/ConfirmDialog.js';
import { LiveJoinDock } from '../shell/LiveJoinDock.js';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import { HostStudents, type Roster } from './HostStudents.js';
import { EnergyScope } from './LaunchSettings.js';
import { createPauseIntent } from './pauseIntent.js';
import './host.css';

const NEXT = { meet: '회의', mine: '채굴', commit: '확정', watch: '관람' } as const;
function nextLabel(b: Board) {
  const i = TURN_STAGES.indexOf(b.relay!.stage as (typeof TURN_STAGES)[number]);
  if (i < TURN_STAGES.length - 1) return NEXT[TURN_STAGES[i + 1]] + ' 시작';
  return b.round < b.totalRounds ? b.round + 1 + '턴 시작' : '결과 보기';
}

export function HostControls({
  b,
  send,
  roster,
  three,
  setThree,
}: {
  b: Board;
  send: Send;
  roster: Roster;
  three: boolean;
  setThree: (on: boolean) => void;
}) {
  const r = b.relay!,
    done = r.stage === 'finish';
  const { dataUrl, joinUrl } = useRoomJoinQr(b.roomCode, 420);
  const [more, setMore] = useState(false),
    [guide, setGuide] = useState(false),
    [students, setStudents] = useState(false),
    [leaving, setLeaving] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const away = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setMore(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [more]);
  // 설명을 보는 동안 시간이 흐르지 않게 멈추고, 닫으면 멈추기 전 상태로 돌린다.
  const latestSend = useRef(send);
  latestSend.current = send;
  const [pause] = useState(() =>
    createPauseIntent((paused) => latestSend.current('teacher:togglePause', { paused }), b.paused),
  );
  useEffect(() => pause.sync(b.paused), [pause, b.paused]);
  const openGuide = () => {
    pause.openGuide();
    setGuide(true);
  };
  const closeGuide = () => {
    if (!done) pause.closeGuide();
    setGuide(false);
  };
  const pick = (act: () => void) => () => {
    setMore(false);
    act();
  };
  return (
    <footer className="hc">
      {!done && (
        <LiveJoinDock
          roomCode={b.roomCode}
          qrSrc={dataUrl}
          joinHint={joinUrl.replace(/^https?:\/\//, '')}
          people={(b.presence ?? []).map((p) => ({
            id: p.id,
            name: p.name,
            connected: p.connected,
            group: p.trainNumber ? p.trainNumber + '호' : undefined,
          }))}
          rejoinNote="QR을 다시 찍고 자기 이름을 누르면 돌아와요."
        />
      )}
      {done ? (
        <button className="hc-next" onClick={() => send('teacher:returnToLobby')}>
          대기실로 돌아가기
        </button>
      ) : (
        <>
          <button onClick={() => pause.set(!b.paused)}>{b.paused ? '▶ 계속하기' : '일시 정지'}</button>
          {r.stage !== 'watch' &&
            [-15, 15].map((deltaSec) => (
              <button
                key={deltaSec}
                disabled={deltaSec < 0 ? b.timerRemainingSec <= 1 : b.timerRemainingSec >= 600}
                onClick={() => send('teacher:adjustTimer', { deltaSec, round: b.round, stage: r.stage })}
              >
                {deltaSec < 0 ? '−15초' : '+15초'}
              </button>
            ))}
          <button className="hc-next" onClick={() => send('teacher:advancePhase')}>
            {nextLabel(b)} →
          </button>
          <div className="hc-more" ref={menu}>
            <button aria-expanded={more} onClick={() => setMore(!more)}>
              더보기
            </button>
            {more && (
              <div className="hc-menu">
                <div className="hs-seg" role="group" aria-label="지도 보기">
                  <button aria-pressed={three} onClick={() => setThree(true)}>
                    3D 지도
                  </button>
                  <button aria-pressed={!three} onClick={() => setThree(false)}>
                    평면 지도
                  </button>
                </div>
                <label>
                  상대 석탄
                  <EnergyScope
                    value={r.visibility}
                    change={(visibility) => send('teacher:energyVisibility', { visibility })}
                  />
                </label>
                <button
                  disabled={b.totalRounds >= RELAY_ROUND_LIMIT}
                  onClick={() => send('teacher:setTotalRounds', { totalRounds: b.totalRounds + 1 })}
                >
                  {b.totalRounds >= RELAY_ROUND_LIMIT
                    ? RELAY_ROUND_LIMIT + '턴까지 할 수 있어요'
                    : '한 턴 늘리기 · 모두 ' + (b.totalRounds + 1) + '턴'}
                </button>
                <button onClick={pick(() => setStudents(true))}>학생 관리</button>
                <button onClick={pick(openGuide)}>규칙 설명</button>
                <button className="is-danger" onClick={pick(() => setLeaving(true))}>
                  경기 끝내기
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {createPortal(
        <>
          {students && <HostStudents b={b} roster={roster} send={send} onClose={() => setStudents(false)} />}
          <GuidedTutorial open={guide} projectorMode onClose={closeGuide} />
          <ConfirmDialog
            open={leaving}
            title="경기를 끝내고 대기실로 갈까요?"
            lines={['지금까지의 점수는 사라져요.', '학생 명단과 문제팩은 남아요.']}
            confirmLabel="경기 끝내기"
            onCancel={() => setLeaving(false)}
            onConfirm={() => {
              setLeaving(false);
              send('teacher:returnToLobby');
            }}
          />
        </>,
        document.body,
      )}
    </footer>
  );
}
