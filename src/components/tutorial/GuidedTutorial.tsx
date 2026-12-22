// ============================================================================
// 분기점 게임 설명 (전체 화면 규칙 극장)
// - 그림 설명: 장면은 turnRuleScenes.tsx. 자막은 무대 아래에 한 줄씩 상황을 따라간다.
// - Q&A 탭: 자주 묻는 질문.
// - 전광판 브리핑(projectorMode): 교사 콘솔 리모컨이 장면·문장(syncedStepIdx/syncedBeatIdx)을 넘긴다.
// ============================================================================
import React from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { RulesTheater } from '../rules-theater/RulesTheater.js';
import { turnScenes, TurnFaq } from './turnRuleScenes.js';
import '../junction/junction-polish.css';

export interface GuidedTutorialProps {
  open: boolean;
  /** 마지막 연습 장면부터 연다 */
  practice?: boolean;
  /** 전광판에서 함께 보는 브리핑 */
  projectorMode?: boolean;
  /** 교사 리모컨이 정한 장면·문장 */
  syncedStepIdx?: number;
  syncedBeatIdx?: number;
  onSyncChange?: (stepIdx: number, beatIdx: number) => void;
  initialTab?: 'guide' | 'faq';
  onClose: () => void;
}

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  practice = false,
  projectorMode = false,
  syncedStepIdx,
  syncedBeatIdx,
  onSyncChange,
  initialTab = 'guide',
  onClose,
}) => (
  <RulesTheater
    open={open}
    onClose={onClose}
    theme="junction"
    brandIcon="./assets/png/locomotive-icon.png"
    brandName="분기점"
    initialScene={practice ? turnScenes.length - 1 : 0}
    scenes={turnScenes}
    faq={<TurnFaq />}
    initialTab={projectorMode ? 'guide' : initialTab}
    syncedScene={syncedStepIdx}
    syncedBeat={syncedBeatIdx}
    onNavigate={onSyncChange}
    projector={projectorMode}
    onTick={() => soundEngine.playClick()}
  />
);
