import { soundEngine, type MusicTrack } from '../../platform/audio/soundEngine.js';
import type { PublicBoardView } from '../../games/junction/shared/types.js';
import { useMusic, useOnChange } from './useAudio.js';

/** 분기점 단계 → 배경음악. 마지막 라운드는 처음부터 긴장 곡. */
export function junctionTrackFor(view: Pick<PublicBoardView, 'phase' | 'round' | 'totalRounds' | 'isPractice'> | null): MusicTrack | null {
  if (!view) return null;
  switch (view.phase) {
    case 'LOBBY':
    case 'PRACTICE_INTRO':
      return 'junction-lobby';
    case 'DEBRIEF':
      return 'junction-result';
    case 'FINALIZE':
    case 'RESOLVE':
      return 'junction-tense';
    default: {
      const lastRound = !view.isPractice && view.totalRounds > 0 && view.round >= view.totalRounds;
      return lastRound ? 'junction-tense' : 'junction-play';
    }
  }
}

/**
 * 분기점 교사 화면·전광판용 배경음악과 진행 효과음.
 * 단계 전환 효과음(기적, 팡파르)은 useRoomConnection이 이미 내므로 여기서는 겹치지 않는 것만 낸다.
 */
export function useJunctionAudio(view: PublicBoardView | null, priority: number): void {
  useMusic(junctionTrackFor(view), priority);

  // 로비에 학생이 들어오면 '퐁'
  const rosterCount = view?.phase === 'LOBBY' ? (view.lobbyRoster?.length ?? view.trains.length) : -1;
  useOnChange(rosterCount, (next, prev) => {
    if (prev >= 0 && next > prev) soundEngine.play('join');
    else if (prev > 0 && next >= 0 && next < prev) soundEngine.play('leave');
  });

  // 결과 발표: 축하 효과음 + 음악 살짝 줄이기 (전광판 우선 창에서만)
  useOnChange(view?.phase ?? null, (next, prev) => {
    // 창을 새로 열거나 다시 연결한 순간(null → 첫 단계)에는 울리지 않는다
    // 릴레이 배송은 시상대 순서에 맞춘 효과음을 useRelayAudio가 낸다.
    if (priority < 2 || prev === null || view?.relay) return;
    if (next === 'DEBRIEF') {
      soundEngine.duck(3);
      soundEngine.play('confetti', { delay: 0.5 });
      soundEngine.play('applause', { delay: 0.9 });
    } else if (next === 'QUIZ') {
      soundEngine.play('whoosh');
    }
  });
}
