// ============================================================================
// 분기점 게임 설명 (전체 화면 규칙 극장)
// - 그림 설명: 화면 전체를 무대로 쓰고, 기관차·역·다리·통행표가 움직이며 규칙을 보여 준다.
//   장면은 junctionRuleScenes.tsx. 자막은 무대 아래에 한 줄씩 상황을 따라간다.
// - Q&A 탭: 자주 묻는 질문.
// - 전광판 브리핑(projectorMode): 교사 콘솔 리모컨이 장면·문장(syncedStepIdx/syncedBeatIdx)을 넘긴다.
// ============================================================================
import React, { useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { RulesTheater } from '../rules-theater/RulesTheater.js';
import {relayScenes,RelayFaq} from './relayRuleScenes.js';
import { turnScenes, TurnFaq } from './turnRuleScenes.js';
import { buildJunctionScenes } from './junctionRuleScenes.js';
import { BRIEFING_SCENE_BEATS, BRIEFING_SCENE_COUNT } from '../../../games/junction/shared/briefing.js';
import '../junction/junction-polish.css';

export interface GuidedTutorialProps {
  relay?: boolean;
  /** 턴제 배송 규칙을 보여 준다 */
  turns?: boolean;
  practice?: boolean;
  open: boolean;
  context?: 'portal' | 'teacher' | 'student' | 'display';
  /** Full-screen Classroom Display joint briefing mode */
  projectorMode?: boolean;
  /** Externally synced step index (from Teacher Console -> Classroom Display) */
  syncedStepIdx?: number;
  /** Externally synced sentence beat index */
  syncedBeatIdx?: number;
  /** Called when user navigates steps/beats locally (or teacher syncs) */
  onSyncChange?: (stepIdx: number, beatIdx: number) => void;
  initialTab?: 'guide' | 'faq';
  onClose: () => void;
}

export interface MiniQuizItem {
  id: string;
  question: string;
  options: string[];
  correctIdx: number;
  feedback: string;
}

interface FaqItem {
  id: string;
  category: 'basic' | 'trade' | 'coop';
  categoryLabel: string;
  question: string;
  shortAnswer: string;
  detail: string;
  takeaway: string;
}

interface TutorialStepSpec {
  num: number;
  tag: string;
  shortLabel: string;
  title: string;
  beats: string[];
  tip: string;
  beacon: string;
}

const CHECK_QUESTIONS: MiniQuizItem[] = [
  {
    id: 'q1',
    question: '열차는 한 라운드에 최대 몇 칸까지 이동할 수 있나요?',
    options: ['2칸', '3칸', '5칸'],
    correctIdx: 1,
    feedback: '정확해요! 최대 3칸 이동이라 3칸 지름길(1턴)과 5칸 공용선(2턴)의 시간 차이가 핵심이에요.',
  },
  {
    id: 'q2',
    question: '2C 예약금이 걸렸는데 상대가 다른 팀에게 표를 줬다면 내 2C는?',
    options: ['그대로 잃어요', '절반만 돌려받아요', '100% 안전 환불돼요'],
    correctIdx: 2,
    feedback: '맞아요! 예약금(에스크로)은 실제로 통과할 때만 결제되고, 표를 못 받으면 100% 환불돼요.',
  },
  {
    id: 'q3',
    question: '분수 광장 4변을 2명 이상의 선로로 둘러싸면 어떤 일이 생기나요?',
    options: [
      '가장 먼저 지은 1명만 무료예요',
      '참여자 모두가 통행표 없이 무료 통과해요',
      '광장이 닫혀서 못 지나가요',
    ],
    correctIdx: 1,
    feedback: '완벽해요! 함께 4변을 닫으면 공동 무료 구간이 열려 독점 다리를 흔들 수 있어요.',
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-quiz',
    category: 'basic',
    categoryLabel: '기본·점수',
    question: '퀴즈를 다 틀리면 이번 라운드에 아무것도 못 하나요?',
    shortAnswer: '아니요, 감점 없이 똑같이 플레이해요!',
    detail:
      '퀴즈는 보너스 크레딧(C)과 우선권 부스트를 얻는 기회예요. 다 틀려도 선로 건설, 정비(+1C), 통행표 협상, 열차 이동은 모두 정상적으로 진행해요.',
    takeaway: '오답 벌점 0! 틀려도 정비(+1C)와 협상으로 얼마든지 역전해요.',
  },
  {
    id: 'faq-escrow',
    category: 'trade',
    categoryLabel: '돈·거래',
    question: '약속해서 크레딧이 걸렸는데, 마감 때 표를 못 받으면 돈을 날리나요?',
    shortAnswer: '아니요, 100% 내 지갑으로 돌아와요!',
    detail:
      '약속할 때 잠깐 묶이는 돈은 안전한 예약금(에스크로)이에요. 통행표를 받아 실제로 선로를 통과할 때만 결제돼요. 표를 못 받으면 전액 환불되지만 열차는 다리 앞에서 멈춰요.',
    takeaway: '표 미발행 시 크레딧 100% 자동 환불! 대신 한 턴 멈춤은 주의하세요.',
  },
  {
    id: 'faq-public',
    category: 'basic',
    categoryLabel: '기본·점수',
    question: '거래 안 하고 공용선(무료)만 타고도 이길 수 있나요?',
    shortAnswer: '갈 수는 있지만 1턴씩 늦어져요.',
    detail:
      '열차는 한 라운드에 최대 3칸만 움직여요. 무료 공용선은 5칸이라 2턴이 걸리지만, 유료 다리 지름길은 3칸이라 1턴 만에 도착(+4점)해요. 꼭 필요한 순간엔 협상하는 편이 유리해요.',
    takeaway: '2C는 선로 값이 아니라 "1턴 먼저 도착하는 시간"을 사는 거예요.',
  },
  {
    id: 'faq-plaza',
    category: 'coop',
    categoryLabel: '협동·역전',
    question: '분수 광장 4변을 나 혼자 다 둘러싸도 무료가 되나요?',
    shortAnswer: '아니요, 2명 이상이 함께 닫아야 열려요!',
    detail:
      '분수 광장은 서로 협력해 독점 다리를 견제하는 장치예요. 2명 이상의 선로로 4변이 닫히면 참여한 모든 팀이 통행표 없이 무료로 지나가요. (1~4라운드는 다음 턴, 5라운드는 즉시 무료)',
    takeaway: '광장 무료 개방 조건 = 4변 완성 + 최소 2팀 이상 참여!',
  },
  {
    id: 'faq-collusion',
    category: 'trade',
    categoryLabel: '돈·거래',
    question: '같은 친구와 계속 거래하면 왜 통행 기여 +1점이 안 오르나요?',
    shortAnswer: '점수 몰아주기(담합)를 막는 규칙이에요.',
    detail:
      '최근 2라운드 안에 같은 상대와 다시 거래하면 통행료(C)는 정상 정산되지만, 기여 보너스(+1점)는 잠시 쉬어가요. 다양한 팀과 거래하면 매 라운드 +1점을 챙길 수 있어요.',
    takeaway: '여러 친구와 돌아가며 거래해야 통행 기여 +1점이 계속 쌓여요.',
  },
  {
    id: 'faq-pair',
    category: 'coop',
    categoryLabel: '협동·역전',
    question: '2인 1팀(페어)에서 짝이 잠깐 튕기면 우리 열차는 망하나요?',
    shortAnswer: '걱정 마세요! 15초 뒤 대리 입력이 열려요.',
    detail:
      '페어 모드에서는 홀·짝 라운드마다 기관사(이동·거래)와 역장(건설·발행)을 번갈아 맡아요. 짝의 연결이 15초 이상 끊기면 내 화면에 자동으로 대리 입력 버튼이 열려 혼자서도 이어갈 수 있어요.',
    takeaway: '짝 부재 시 15초 후 자동 대리 입력 전환으로 끊김 Zero!',
  },
  {
    id: 'faq-credit',
    category: 'basic',
    categoryLabel: '기본·점수',
    question: '마지막 라운드에 남은 크레딧(C)은 쓸모없나요?',
    shortAnswer: '아니요, 3C당 +1점(최대 +2점)으로 바뀌어요!',
    detail:
      '5라운드가 끝나면 남은 크레딧 3C마다 자동으로 1점이 더해져요(최대 +2점). 게다가 총점이 같을 때는 남은 크레딧이 많은 팀이 앞 순위를 차지해요.',
    takeaway: '남은 6C = 보너스 +2점 + 동점 타이브레이커 우위!',
  },
  {
    id: 'faq-color',
    category: 'basic',
    categoryLabel: '기본·점수',
    question: '지도에서 내 선로와 남의 선로를 제일 빨리 구분하는 법은?',
    shortAnswer: '선로 색깔이 곧 주인이에요! 번호도 켤 수 있어요.',
    detail:
      '진한 회색 철길은 누구나 무료인 공용선이에요. 팀 색깔로 선명하게 빛나는 철길은 그 팀의 사유 선로예요. 정확한 팀 번호(#1, #5)까지 보고 싶으면 지도 구석의 [선로 번호 ON]을 누르세요.',
    takeaway: '색깔로 한눈에 파악하고, 필요할 때만 [선로 번호 ON]!',
  },
];


const JUNCTION_SCENES = buildJunctionScenes(CHECK_QUESTIONS);

/** 교사 콘솔 리모컨이 쓰는 장면 수와 장면별 문장 수. 엔진 범위 제한과 같은 표(shared/briefing.ts)를 쓴다. */
export const TUTORIAL_STEP_COUNT = BRIEFING_SCENE_COUNT;
export const TUTORIAL_STEP_BEATS = BRIEFING_SCENE_BEATS;

const FaqPanel: React.FC = () => {
  const [faqFilter, setFaqFilter] = useState<'all' | 'basic' | 'trade' | 'coop'>('all');
  const [openFaqId, setOpenFaqId] = useState<string>('faq-quiz');
  const filteredFaq = FAQ_ITEMS.filter((f) => faqFilter === 'all' || f.category === faqFilter);
  return (
          <div className="tut-faq-body">
            <div className="tut-faq-hero">
              <div>
                <span className="badge badge-teal">중학생도 3초 만에 이해하는 핵심 Q&A</span>
                <h2 style={{ fontSize: 20, margin: '6px 0 4px', color: 'var(--ink)' }}>
                  게임하다 헷갈릴 때 바로 눌러 보세요!
                </h2>
                <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', margin: 0 }}>
                  질문을 누르면 짧은 답과 한 줄 요약을 바로 확인할 수 있어요.
                </p>
              </div>
              <div className="tut-faq-filters" role="group" aria-label="질문 분류 필터">
                {(
                  [
                    { id: 'all', label: '전체 보기' },
                    { id: 'basic', label: '기본·점수' },
                    { id: 'trade', label: '돈·거래' },
                    { id: 'coop', label: '협동·역전' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`tut-faq-chip ${faqFilter === cat.id ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setFaqFilter(cat.id);
                    }}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="tut-faq-list">
              {filteredFaq.map((item) => {
                const isOpen = openFaqId === item.id;
                return (
                  <div key={item.id} className={`tut-faq-card ${isOpen ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="tut-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => {
                        soundEngine.playClick();
                        setOpenFaqId(isOpen ? '' : item.id);
                      }}
                    >
                      <span className="tut-faq-qmark mono">Q</span>
                      <div className="tut-faq-qtext">
                        <span className="tut-faq-cat">{item.categoryLabel}</span>
                        <strong>{item.question}</strong>
                      </div>
                      <span className="tut-faq-chevron" aria-hidden="true">
                        {isOpen ? '−' : '+'}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="tut-faq-answer fx-beat-enter">
                        <div className="tut-faq-short">
                          <span className="tut-faq-amark mono">A</span>
                          <strong>{item.shortAnswer}</strong>
                        </div>
                        <p>{item.detail}</p>
                        <div className="tut-faq-takeaway">
                          <span className="badge badge-amber">핵심 요약</span>
                          <span>{item.takeaway}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
  );
};

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  relay = false,
  turns = false,
  practice = false,
  projectorMode = false,
  syncedStepIdx,
  syncedBeatIdx,
  onSyncChange,
  initialTab = 'guide',
  onClose,
}) => {
  const live = turns ? turnScenes : relayScenes;
  return (
  <RulesTheater
    open={open}
    onClose={onClose}
    theme="junction"
    brandIcon="./assets/png/locomotive-icon.png"
    key={relay ? (turns ? "turns" : "relay") : "classic"}
    brandName={relay ? (turns ? "턴제 배송" : "릴레이 배송") : "분기점"}
    initialScene={relay && practice ? live.length - 1 : 0}
    scenes={relay ? live : JUNCTION_SCENES}
    faq={relay ? (turns ? <TurnFaq /> : <RelayFaq />) : <FaqPanel />}
    faqCount={relay?undefined:FAQ_ITEMS.length}
    initialTab={projectorMode ? 'guide' : initialTab}
    syncedScene={syncedStepIdx}
    syncedBeat={syncedBeatIdx}
    onNavigate={onSyncChange}
    projector={projectorMode}
    onTick={() => soundEngine.playClick()}
  />
  );
};
