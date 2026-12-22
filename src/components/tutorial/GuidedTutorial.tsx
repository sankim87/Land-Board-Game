// ============================================================================
// 분기점 게임 설명 (전체 화면 규칙 극장)
// - 그림 설명: 장면은 turnRuleScenes.tsx. 자막은 무대 아래에 한 줄씩 상황을 따라간다.
// - Q&A 탭: 자주 묻는 질문.
// - projectorMode: 교사용 화면에서 학생과 함께 볼 때 글자를 키운다.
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
  /** 교사용 화면에서 함께 보는 설명 */
  projectorMode?: boolean;
  initialTab?: 'guide' | 'faq';
  onClose: () => void;
}

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  practice = false,
  projectorMode = false,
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
    projector={projectorMode}
    onTick={() => soundEngine.playClick()}
  />
);
