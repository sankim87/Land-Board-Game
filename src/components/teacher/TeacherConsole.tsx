// 교사용 화면. 학생에게 보여 주는 화면과 진행 버튼이 한 창에 있다.
import { resetTransportModeCache } from '../../../platform/transport/backendMode.js';
import type { TeacherControlView } from '../../../games/junction/shared/types.js';
import { useJunctionAudio } from '../../audio/useJunctionAudio.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { HostLobby } from '../host/HostLobby.js';
import { AlertIcon } from '../icons/GameIcons.js';
import { RelayHost } from '../relay/Relay.js';
import { useAnnounceHostStage } from '../shell/hostPhase.js';

/** 무료 요금제 하루 한도 360MB의 80% */
const BUSY_BYTES = 288 * 1024 * 1024;

export function TeacherConsole({
  roomCode,
  hostToken,
  onOpenTutorial,
  onExit,
}: {
  roomCode: string;
  hostToken: string;
  onOpenTutorial: () => void;
  onExit: () => void;
}) {
  const { view, connected, error, toast, transportMode, usageBytes, send, retryConnection } =
    useRoomConnection<TeacherControlView>({ roomCode, role: 'teacher', hostToken });
  const pub = view?.publicBoard;
  useJunctionAudio(pub ?? null, 1);
  useAnnounceHostStage(
    !pub ? null : pub.phase === 'LOBBY' ? 'lobby' : pub.phase === 'DEBRIEF' ? 'result' : 'playing',
  );
  const retry = () => {
    resetTransportModeCache();
    retryConnection();
  };

  if (error) {
    const elsewhere = error.includes('다른 탭') || error.includes('진행 중');
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="card card-pad" style={{ maxWidth: 460, textAlign: 'center', display: 'grid', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>
            {elsewhere ? '다른 탭에서 교사용 화면이 열려 있어요' : '교사용 화면을 열지 못했어요'}
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 16, lineHeight: 1.55 }}>{error}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-agree" onClick={retry}>
              다시 연결하기
            </button>
            <button className="btn btn-dark" onClick={onExit}>
              처음으로
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!view || !pub)
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 18, color: 'var(--ink-secondary)' }}>교사용 화면을 여는 중…</div>
      </div>
    );
  return (
    <>
      {transportMode === 'LOCAL' && !pub.relay && (
        <div className="local-mode-banner" role="alert">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <AlertIcon size={17} />
            <strong>한 기기 체험 모드</strong> 학생 휴대폰과 연결되지 않아요.
          </span>
          <button type="button" className="btn btn-sm btn-dark" onClick={retry}>
            다시 연결하기
          </button>
        </div>
      )}
      {pub.relay ? (
        <RelayHost b={pub} send={send} roster={view.participants} connected={connected} />
      ) : (
        <HostLobby
          view={view}
          connected={connected}
          busyData={transportMode === 'FIREBASE' && (usageBytes ?? 0) >= BUSY_BYTES}
          send={send}
          onOpenTutorial={onOpenTutorial}
          onExit={onExit}
        />
      )}
      {toast && (
        <div className="toast-banner fx-float-in" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
