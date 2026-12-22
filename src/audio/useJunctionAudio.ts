import { soundEngine, type MusicTrack } from '../../platform/audio/soundEngine.js';
import type { PublicBoardView } from '../../games/junction/shared/types.js';
import { useMusic, useOnChange } from './useAudio.js';

/** 분기점 단계 → 배경음악. 마지막 턴은 처음부터 긴장 곡. */
export function junctionTrackFor(view: Pick<PublicBoardView, 'phase' | 'round' | 'totalRounds'> | null): MusicTrack | null {
  if (!view) return null;
  if (view.phase === 'LOBBY') return 'junction-lobby';
  if (view.phase === 'DEBRIEF') return 'junction-result';
  return view.round >= view.totalRounds ? 'junction-tense' : 'junction-play';
}

/**
 * 분기점 교사 화면·전광판용 배경음악과 대기실 입장음.
 * 경기 중·결과 발표 효과음은 화면 순서에 맞춰 useRelayAudio가 낸다.
 */
export function useJunctionAudio(view: PublicBoardView | null, priority: number): void {
  useMusic(junctionTrackFor(view), priority);

  // 로비에 학생이 들어오면 '퐁'
  const rosterCount = view?.phase === 'LOBBY' ? (view.lobbyRoster?.length ?? view.trains.length) : -1;
  useOnChange(rosterCount, (next, prev) => {
    if (prev >= 0 && next > prev) soundEngine.play('join');
    else if (prev > 0 && next >= 0 && next < prev) soundEngine.play('leave');
  });
}
