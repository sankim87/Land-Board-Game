// 학생 폰: 입장 확인(대기실)까지는 여기서, 경기가 시작되면 RelayPhone이 맡는다.
import React, { Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudentPrivateView } from '../../../games/junction/shared/types.js';
import { resetTransportModeCache } from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { useKeepAwake } from '../../hooks/useKeepAwake.js';
import { AlertIcon, BookIcon, TrainIcon } from '../icons/GameIcons.js';
import { TurnPhone } from '../relay/TurnPhone.js';
import '../junction/junction-polish.css';
import './student-lobby.css';
import { lazyView } from '../../lazyView.js';

const RelayHost = lazyView(async () => (await import('../relay/Relay.js')).RelayHost);
// 규칙 설명은 누를 때만 내려받는다.
const GuidedTutorial = lazyView(async () => (await import('../tutorial/GuidedTutorial.js')).GuidedTutorial);

interface StudentMobileProps {
  roomCode: string;
  playerId: string;
  pin: string;
  onExit: () => void;
}

export const StudentMobile: React.FC<StudentMobileProps> = ({ roomCode, playerId, pin, onExit }) => {
  const { view, connected, error, toast, toastId, transportMode, send, retryConnection } =
    useRoomConnection<StudentPrivateView>({
      roomCode,
      role: 'student',
      playerId,
      pin,
    });
  const [lesson, setLesson] = useState<'rules' | 'practice' | null>(null);
  const pub = view?.publicBoard ?? null;
  useKeepAwake(!!pub && pub.relay?.stage !== 'finish');
  // 규칙을 보던 중에 경기가 시작되면 설명을 닫는다.
  useEffect(() => {
    setLesson(null);
  }, [pub?.phase]);

  if (error) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 28, justifyContent: 'center', textAlign: 'center', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>연결 오류</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>다시 입장하기</button>
        </div>
      </div>
    );
  }

  if (!view || !pub) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 28, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
          <TrainIcon size={40} color="#066E50" />
          <div style={{ fontWeight: 800, fontSize: 16 }}>방 {roomCode}에 연결 중...</div>
        </div>
      </div>
    );
  }

  if (pub.relay && view.relay)
    return <TurnPhone view={view} send={send} error={error || toast} toastId={toastId} connected={connected} onRetry={retryConnection} />;
  // 결과 화면에 새로 온 학생은 모둠이 없어서 교실 화면과 같은 판을 본다.
  if (pub.relay)
    return (
      <Suspense fallback={null}>
        <RelayHost b={pub} error={error} connected={connected} />
      </Suspense>
    );

  const { me } = view;

  return (
    <div className="mobile-frame-outer">
      <div className="mobile-app jx-app">
        {transportMode === 'LOCAL' && (
          <div className="local-mode-banner" role="alert" style={{ padding: '8px 12px', fontSize: 13.5 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertIcon size={15} /> 선생님 화면과 연결 안 됨 (한 기기 체험)
            </span>
            <button
              type="button"
              className="btn btn-sm btn-dark"
              style={{ minHeight: 32, padding: '3px 10px' }}
              onClick={() => {
                resetTransportModeCache();
                retryConnection();
              }}
            >
              재시도
            </button>
          </div>
        )}
        {!connected && <div className="jx-offline" role="status">연결이 끊겼어요 · 다시 잇는 중…</div>}

        <header className="jx-top">
          <TrainIcon size={20} color="currentColor" />
          <span className="jx-top-name">{me.playerName}</span>
          <button type="button" className="jx-top-exit" onClick={onExit}>
            방 나가기
          </button>
        </header>

        <div className="jx-scroll">
          <div className="ticket-card" style={{ textAlign: 'center', padding: '26px 22px', display: 'grid', gap: 14 }}>
            <img
              src="./assets/png/locomotive-small.webp"
              alt="분기점 브라스 기관차"
              style={{
                width: 112,
                height: 'auto',
                objectFit: 'contain',
                margin: '0 auto',
                filter: 'drop-shadow(0 12px 16px rgba(24,34,45,0.20))',
              }}
            />
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 900, letterSpacing: '-0.025em' }}>
                입장 완료!
              </h2>
              <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>
                <strong style={{ color: 'var(--ink-primary)' }}>{me.playerName}</strong>님, 방{' '}
                <strong className="mono">{pub.roomCode}</strong>에 연결되었어요.
              </p>
            </div>

            <div
              style={{
                padding: '13px 14px',
                borderRadius: 12,
                background: '#FFFFFF',
                border: '1.5px dashed var(--border-strong)',
                fontSize: 14,
              }}
            >
              재입장 PIN:{' '}
              <strong className="mono" style={{ fontSize: 19, color: '#066E50', letterSpacing: '0.08em' }}>
                {me.pin}
              </strong>
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 4 }}>
                연결이 끊기면 QR을 다시 찍고 내 이름을 눌러요. 폰을 바꿀 때만 이 번호를 써요
              </div>
            </div>

            <button className="btn btn-lg btn-agree" style={{ width: '100%' }} onClick={() => setLesson('rules')}>
              <BookIcon size={17} /> 1분 30초 규칙 보기
            </button>
            <button className="btn btn-lg btn-outline" onClick={() => setLesson('practice')}>
              바로 석탄 쓰기 연습
            </button>
          </div>
        </div>
      </div>

      {lesson &&
        createPortal(
          <Suspense fallback={null}>
            <GuidedTutorial open practice={lesson === 'practice'} onClose={() => setLesson(null)} />
          </Suspense>,
          document.body,
        )}
      {toast && <div className="toast-banner fx-float-in">{toast}</div>}
    </div>
  );
};
