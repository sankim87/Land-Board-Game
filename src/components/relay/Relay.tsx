// 턴제 배송 화면: 교사용 화면, 학생 폰 입구.
import { useState } from 'react';
import type { StudentPrivateView } from '@junction/shared/types.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { FlagIcon } from '../icons/GameIcons.js';
import { HostControls } from '../host/HostControls.js';
import type { Roster } from '../host/HostStudents.js';
import { Clock, headings, type Board, type Send } from './RelayParts.js';
import { RelayPodium, useRelayAudio } from './RelayStage.js';
import { TurnFeed, TurnNotice, TurnScores, TurnSteps } from './TurnHost.js';
import { TurnPhone } from './TurnPhone.js';
import './relay.css';
import './turns.css';
const img = (name: string) => <img src={'./assets/png/' + name + '.png'} alt="" />;
/** 교사용 화면. send가 없으면 관전 학생 폰이라 진행 막대와 소리를 뺀다. */
export function RelayHost({
  b,
  send,
  roster = [],
  error,
  connected = true,
}: {
  b: Board;
  send?: Send;
  roster?: Roster;
  error?: string | null;
  connected?: boolean;
}) {
  const [three, setThree] = useState(true);
  const r = b.relay!,
    done = r.stage === 'finish';
  useRelayAudio(b, Boolean(send));
  return (
    <main className={'rl rl-host' + (done ? ' is-finish' : '') + (r.stage === 'watch' ? ' is-watch' : '')}>
      <header>
        {img(done ? 'trophy-train' : 'locomotive-icon')}
        <div>
          <small>
            {done ? '분기점' : b.round + ' / ' + b.totalRounds + '턴'} · 방 {b.roomCode}
          </small>
          <h1 key={b.round + r.stage}>{headings[r.stage]}</h1>
        </div>
        <span className="rl-fill" />
        {!done && <TurnSteps b={b} />}
        <AudioControls buttonClassName="rl-audio-btn" iconSize={18} />
        <Clock b={b} />
      </header>
      {!connected && (
        <div role="alert" className="rl-offline">
          연결이 잠시 끊겼어요. 자동으로 다시 연결하고 있어요…
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="rl-layout">
        {done ? (
          <RelayPodium b={b} />
        ) : (
          <section className="rl-sheet rl-map">
            <TurnFeed b={b} />
            {three ? (
              <LazyTransitBoard3D board={b} />
            ) : (
              <TransitBoardCanvas board={b} />
            )}
          </section>
        )}
        <aside>
          <section className="rl-sheet">
            <h2>
              <FlagIcon /> 모둠별 운행 기록 <span className="rl-fill" />
              <small>
                {r.stage === 'watch'
                  ? '연료 공개'
                  : done
                    ? '남은 석탄 공개'
                    : r.stage === 'commit'
                      ? '확정 현황'
                      : '석탄 ' + (r.teams[0]?.energy == null ? '비공개' : '공개')}
              </small>
            </h2>
            <TurnScores b={b} />
          </section>
          <TurnNotice b={b} />
        </aside>
      </div>
      {send && <HostControls b={b} send={send} roster={roster} three={three} setThree={setThree} />}
    </main>
  );
}
type PhoneProps = {
  view: StudentPrivateView;
  send: Send;
  error?: string | null;
  connected?: boolean;
};
/** 모둠이 있으면 작전 폰, 관전 학생이면 교실 화면과 같은 판을 본다. */
export function RelayPhone(props: PhoneProps) {
  return props.view.relay ? (
    <TurnPhone {...props} />
  ) : (
    <RelayHost b={props.view.publicBoard} error={props.error} connected={props.connected} />
  );
}
