// 교사용 대기실. 학생이 함께 보는 화면이라 QR·방 코드·모둠 편성을 크게 두고,
// PIN은 이름을 고른 뒤 누르고 있는 동안에만 보여 준다.
import { useState } from 'react';
import type { TeacherControlView } from '@junction/shared/types.js';
import { teamCount } from '@junction/shared/relay.js';
import { getTrainTheme } from '@junction/shared/themes.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { BookIcon } from '../icons/GameIcons.js';
import type { Send } from '../relay/RelayParts.js';
import { ConfirmDialog } from '../shell/ConfirmDialog.js';
import { ReducedMotionNotice } from '../shell/ReducedMotionNotice.js';
import { CsvUploadModal } from '../teacher/CsvUploadModal.js';
import { LaunchSettings, launchSummary, useLaunch } from './LaunchSettings.js';
import { PinPeek } from './HostStudents.js';
import '../junction/junction-polish.css';
import './host.css';

export function HostLobby({
  view,
  connected,
  busyData,
  send,
  onOpenTutorial,
  onExit,
}: {
  view: TeacherControlView;
  connected: boolean;
  /** 무료 사용량이 하루 한도에 가까울 때만 알린다 */
  busyData: boolean;
  send: Send;
  onOpenTutorial: () => void;
  onExit: () => void;
}) {
  const pub = view.publicBoard;
  const { joinUrl, dataUrl } = useRoomJoinQr(pub.roomCode, 420);
  const { launch, change } = useLaunch(view.csvStats.packName);
  const [settings, setSettings] = useState(false);
  const [csv, setCsv] = useState(false);
  const [pickedId, setPicked] = useState<string | null>(null);
  const [kicking, setKicking] = useState(false);

  // 엔진(start)과 같은 순서로 나눠 출발할 때의 모둠을 그대로 보여 준다.
  const people = view.participants.filter((p) => !p.kicked && !p.isSpectator);
  const count = people.length >= 2 ? teamCount(people.length) : 1;
  const teams = Array.from({ length: count }, (_, i) => people.filter((_, j) => j % count === i));
  const teamIndex = (id: string) => people.findIndex((p) => p.id === id) % count;
  const picked = people.find((p) => p.id === pickedId);
  const tap = (id: string) => {
    if (id === pickedId) setPicked(null);
    else if (picked && teamIndex(picked.id) !== teamIndex(id)) {
      send('teacher:swapParticipants', { playerIdA: picked.id, playerIdB: id });
      setPicked(null);
    } else setPicked(id);
  };

  return (
    <div className="hl">
      <header className="atelier-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name">분기점</span>
        </div>
        {!connected ? (
          <span className="badge badge-amber">다시 연결 중</span>
        ) : (
          busyData && <span className="badge badge-amber">오늘 데이터 사용량 많음</span>
        )}
        <div className="hl-tools">
          <button type="button" className="btn btn-sm btn-outline" onClick={onOpenTutorial}>
            <BookIcon size={16} /> 규칙 설명
          </button>
          <AudioControls buttonStyle={{ padding: '6px 10px', minHeight: 38 }} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={onExit}>
            나가기
          </button>
        </div>
      </header>
      <ReducedMotionNotice className="hl-notice" />

      <main className="hl-main">
        <section className="hl-join" aria-label="학생 입장 방법">
          <h1>휴대폰 카메라로 QR을 찍어요</h1>
          <div className="hl-qr">{dataUrl && <img src={dataUrl} alt="학생 입장 QR 코드" />}</div>
          <div className="jx-code" aria-label={'방 코드 ' + pub.roomCode}>
            {pub.roomCode.split('').map((d, i) => (
              <span key={i} className="jx-code-digit mono" style={{ ['--i' as string]: i }}>
                {d}
              </span>
            ))}
          </div>
          <span className="hl-url mono">{joinUrl.replace(/^https?:\/\//, '')}</span>
        </section>

        <section className="hl-teams" aria-label="모둠 편성">
          <header>
            <h2>
              <strong>{people.length}</strong>명 탑승
              {people.length >= 2 && (
                <>
                  {' '}
                  · <strong>{count}</strong>모둠
                </>
              )}
            </h2>
            {people.length >= 4 && !picked && <small>이름 두 개를 차례로 누르면 자리를 바꿔요</small>}
          </header>
          {people.length === 0 ? (
            <div className="hl-empty">
              <img src="./assets/png/locomotive-hero.png" alt="" aria-hidden="true" />
              <p>이름을 넣은 학생이 여기에 나타나요</p>
            </div>
          ) : (
            <div className="hl-grid" style={{ ['--cols' as string]: count }}>
              {teams.map((team, i) => {
                const theme = getTrainTheme(i);
                return (
                  <section
                    key={theme.numberLabel}
                    style={{ ['--team' as string]: theme.color, ['--on' as string]: theme.textOnColor }}
                  >
                    <h3>{theme.numberLabel}호</h3>
                    {team.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={p.id === pickedId}
                        className={p.connected || p.isBot ? '' : 'is-off'}
                        onClick={() => tap(p.id)}
                      >
                        {p.name}
                        {!p.connected && !p.isBot && <small>끊김</small>}
                      </button>
                    ))}
                  </section>
                );
              })}
            </div>
          )}
          {picked && (
            <div className="hl-picked" role="status">
              <span>
                <b>{picked.name}</b> 학생과 바꿀 이름을 눌러요
              </span>
              <PinPeek pin={picked.pin} />
              <button type="button" onClick={() => setKicking(true)}>
                내보내기
              </button>
              <button type="button" onClick={() => setPicked(null)}>
                취소
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="hl-foot">
        <button type="button" className="hl-settings" onClick={() => setSettings(true)}>
          <b>경기 설정</b>
          <span>{launchSummary(launch, view.csvStats.packName, view.csvStats.totalQuestions).join(' · ')}</span>
        </button>
        <button
          type="button"
          className="hl-go"
          disabled={people.length < 2}
          onClick={() => send('teacher:startRelay', { ...launch })}
        >
          {people.length < 2 ? '2명부터 출발할 수 있어요' : count + '모둠 출발하기 →'}
        </button>
      </footer>

      {settings && (
        <LaunchSettings
          launch={launch}
          change={change}
          pack={view.csvStats.packName}
          packCount={view.csvStats.totalQuestions}
          studentUrl={joinUrl}
          send={send}
          onPickPack={() => {
            setSettings(false);
            setCsv(true);
          }}
          onClose={() => setSettings(false)}
        />
      )}
      <CsvUploadModal
        open={csv}
        currentPackName={view.csvStats.packName}
        onClose={() => setCsv(false)}
        onApplySample={(packId) => send('teacher:selectSamplePack', { packId })}
        onApplyCustomCsv={(packName, csvText) => send('teacher:uploadCsv', { packName, csvText })}
      />
      <ConfirmDialog
        open={kicking && Boolean(picked)}
        title={(picked?.name ?? '') + ' 학생을 내보낼까요?'}
        lines={['QR을 다시 찍으면 다시 들어올 수 있어요.']}
        confirmLabel="내보내기"
        onCancel={() => setKicking(false)}
        onConfirm={() => {
          if (picked) send('teacher:kickParticipant', { playerId: picked.id });
          setKicking(false);
          setPicked(null);
        }}
      />
    </div>
  );
}
