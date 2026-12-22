import React, { useEffect, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { useJunctionAudio } from '../../audio/useJunctionAudio.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { MonitorIcon } from '../icons/GameIcons.js';
import { RelayHost } from '../relay/Relay.js';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import { DisplayLobby } from './DisplayLobby.js';
import '../junction/junction-polish.css';

interface ClassroomDisplayProps {
  roomCode: string;
  onExit: () => void;
}

/** 전광판: 대기실에서는 QR과 입장 명단·규칙 브리핑, 경기 중에는 RelayHost를 보여 준다. */
export const ClassroomDisplay: React.FC<ClassroomDisplayProps> = ({ roomCode, onExit }) => {
  const { view, connected, error } = useRoomConnection<PublicBoardView>({
    roomCode,
    role: 'display',
  });
  const { dataUrl: qrUrl } = useRoomJoinQr(roomCode, 420);
  useJunctionAudio(view, 2);

  // Local briefing open / skip override (syncs with teacher tutorialSync)
  const [localBriefingOpen, setLocalBriefingOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const sync = view?.tutorialSync;
  const syncActive = Boolean(sync?.active);
  useEffect(() => {
    if (!syncActive) setDismissed(false);
  }, [syncActive]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="editorial-card" style={{ maxWidth: 460, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>전광판 연결 실패</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 20 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink-secondary)' }}>
          3D 교실 전광판 불러오는 중...
        </div>
      </div>
    );
  }

  if (view.relay) return <RelayHost b={view} error={error} connected={connected} />;

  const openBriefing = () => {
    soundEngine.playClick();
    setLocalBriefingOpen(true);
  };

  return (
    <div className="display-editorial-shell">
      <header className="atelier-topbar display-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name" style={{ fontSize: 22 }}>분기점</span>
          <span className="badge badge-slate mono" style={{ marginLeft: 4, fontSize: 20, padding: '4px 12px' }}>
            #{view.roomCode}
          </span>
        </div>
        <span className="jx-topbar-status">입장 받는 중</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            style={{ minHeight: 38, fontSize: 15 }}
            onClick={openBriefing}
            title="학생들과 전광판에서 함께 보는 모션 규칙 브리핑을 엽니다"
          >
            <MonitorIcon size={16} /> 규칙 브리핑
          </button>
          <AudioControls buttonStyle={{ padding: '5px 9px', minHeight: 38 }} />
          <button className="btn btn-sm btn-ghost" style={{ minHeight: 38, fontSize: 15 }} onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      <DisplayLobby view={view} qrUrl={qrUrl} onOpenBriefing={openBriefing} />

      <GuidedTutorial
        open={localBriefingOpen || (syncActive && !dismissed)}
        projectorMode
        syncedStepIdx={localBriefingOpen ? undefined : (sync?.stepIdx ?? 0)}
        syncedBeatIdx={localBriefingOpen ? undefined : (sync?.beatIdx ?? 0)}
        onClose={() => {
          setLocalBriefingOpen(false);
          if (syncActive) setDismissed(true);
        }}
      />
    </div>
  );
};
