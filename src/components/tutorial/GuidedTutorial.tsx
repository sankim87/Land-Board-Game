import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { ArrowRightIcon } from '../icons/GameIcons.js';

export interface GuidedTutorialProps {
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

interface MiniQuizItem {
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

export const TUTORIAL_STEPS: TutorialStepSpec[] = [
  {
    num: 1,
    tag: '승리 목표',
    shortLabel: '점수 공식',
    title: '5라운드 동안 가장 높은 점수를 모으면 우승해요',
    beats: [
      '목적지 역에 도착하면 가장 큰 +4점을 받아요.',
      '내 색깔 선로로 남이 지나가게 도와주면 +1점이 쌓여요.',
      '끝까지 남은 크레딧은 3C당 +1점(최대 +2점)으로 바뀌어요.',
    ],
    tip: '배송(+4점)이 가장 크지만, 통행 기여(+1점)와 크레딧 관리가 1등을 갈라요.',
    beacon: '점수를 얻는 3가지 황금 공식',
  },
  {
    num: 2,
    tag: '핵심 딜레마 · 직접 눌러보기',
    shortLabel: '3칸 vs 5칸',
    title: '유료 다리 3칸(1턴) vs 무료 공용선 5칸(2턴)',
    beats: [
      '열차는 한 라운드에 최대 3칸까지만 달릴 수 있어요.',
      '유료 다리 지름길은 3칸이라 이번 턴에 바로 도착해요.',
      '무료 공용선은 5칸이라 2턴이 걸려요. 아래 버튼으로 비교해 보세요!',
    ],
    tip: '2C의 진짜 가치는 "한 턴 먼저 도착해 +4점을 선점하는 시간"이에요.',
    beacon: '두 경로 버튼을 눌러 열차 움직임을 비교하세요!',
  },
  {
    num: 3,
    tag: '라운드 흐름 · 역할 교대',
    shortLabel: '4단계·페어',
    title: '퀴즈 → 협상 → 확정 → 운행, 4단계로 달려요',
    beats: [
      '매 라운드는 퀴즈 · 협상 · 확정 · 동시 운행 순서로 진행해요.',
      '2인 1팀(페어)에서는 매 라운드 기관사와 역장을 번갈아 맡아요.',
      '짝이 15초 이상 자리를 비워도 대리 입력이 자동으로 열려요.',
    ],
    tip: '기관사는 이동·제안을, 역장은 선로 건설·통행표 발행을 맡아요.',
    beacon: '홀수/짝수 라운드 전환으로 역할 교대를 확인하세요!',
  },
  {
    num: 4,
    tag: '1단계 · 교과 퀴즈',
    shortLabel: '퀴즈 보상',
    title: '퀴즈 3문항을 풀어 자금과 우선권을 챙겨요',
    beats: [
      '정답 수에 따라 티어 1~3 보상이 차례로 열려요.',
      '다 맞히면 +2C와 함께 선로 선점 [우선권 부스트]를 받아요.',
      '틀려도 감점은 없어요! 다음 단계는 모두 똑같이 참여해요.',
    ],
    tip: '페어 모드에서는 짝과 서로 다른 3문항씩(총 6문항) 합산해요.',
    beacon: '정답 수에 따라 열리는 3단계 보상 사다리',
  },
  {
    num: 5,
    tag: '2단계 · 선로 건설 · 직접 눌러보기',
    shortLabel: '건설 vs 정비',
    title: '점선 후보지에 내 색깔 철길을 지어요',
    beats: [
      '내 열차에서 3구간 안쪽 점선 선로를 눌러 건설을 예약하세요.',
      '지은 선로는 내 팀 색깔로 선명하게 빛나 한눈에 구분돼요.',
      '크레딧이 부족하면 [정비 +1C]로 자금을 모을 수 있어요.',
    ],
    tip: '같은 자리에 겹쳐도 밀린 팀은 자동으로 정비(+1C)를 받아요.',
    beacon: '지도의 반짝이는 점선 선로를 직접 눌러 건설해 보세요!',
  },
  {
    num: 6,
    tag: '2단계 · 통행표 협상 · 직접 눌러보기',
    shortLabel: '통행표 1장',
    title: '약속은 여러 개, 최종 통행표는 딱 1장!',
    beats: [
      '남의 색깔 선로를 건너려면 주인의 통행표가 필요해요.',
      '조건에 동의하면 예약금(에스크로)이 안전하게 잠겨요.',
      '마감 때 표는 딱 1명에게만 발행돼요. 못 받은 팀은 100% 환불돼요!',
    ],
    tip: '공개 요청, 1:1 제안, 선로 맞교환까지 자유롭게 협상하세요.',
    beacon: '04호 주인이 되어 07호·09호 중 1명에게 표를 발행해 보세요!',
  },
  {
    num: 7,
    tag: '3·4단계 · 비밀 정산 & 역전 장치',
    shortLabel: '정산·광장',
    title: '가격은 비밀! 광장 4변을 닫으면 무료 개방',
    beats: [
      '전광판엔 통과·대기만 뜨고, 실제 가격은 당사자 폰에만 보여요.',
      '분수 광장 4변을 2명 이상이 닫으면 모두 무료로 통과해요.',
      '아래 광장의 마지막 4번째 점선을 눌러 역전 장치를 켜 보세요!',
    ],
    tip: '1~4라운드는 다음 턴 무료, 5라운드는 즉시 무료로 열려요.',
    beacon: '분수 광장 마지막 점선(3/4 → 4/4)을 눌러 완성해 보세요!',
  },
  {
    num: 8,
    tag: '최종 규칙 점검',
    shortLabel: '이해 체크',
    title: '3문항만 맞히면 분기점 규칙 완전 정복!',
    beats: [
      '방금 따라온 핵심 규칙 3가지를 바로 확인해 볼게요.',
      '모두 맞히면 분기점 철도에 탑승할 준비 완료예요!',
    ],
    tip: '게임 중에도 화면 위 [규칙 · Q&A] 버튼으로 언제든 다시 볼 수 있어요.',
    beacon: '핵심 규칙 3문항을 선택해 보세요!',
  },
];

export const TUTORIAL_STEP_COUNT = TUTORIAL_STEPS.length;
export const TUTORIAL_STEP_BEATS = TUTORIAL_STEPS.map((s) => s.beats.length);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  context = 'portal',
  projectorMode = false,
  syncedStepIdx,
  syncedBeatIdx,
  onSyncChange,
  initialTab = 'guide',
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'guide' | 'faq'>(initialTab);
  const [localStepIdx, setLocalStepIdx] = useState(0);
  const [localBeatIdx, setLocalBeatIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

  // Interactive demo states per step
  const [routeChoice, setRouteChoice] = useState<'bridge' | 'public'>('bridge');
  const [pairRoundParity, setPairRoundParity] = useState<'odd' | 'even'>('odd');
  const [buildAction, setBuildAction] = useState<'none' | 'built' | 'maint'>('none');
  const [passWinner, setPassWinner] = useState<'07' | '09'>('07');
  const [plazaClosed, setPlazaClosed] = useState(false);
  const [quizPicks, setQuizPicks] = useState<Record<string, number>>({});

  // FAQ filter & accordion state
  const [faqFilter, setFaqFilter] = useState<'all' | 'basic' | 'trade' | 'coop'>('all');
  const [openFaqId, setOpenFaqId] = useState<string>('faq-quiz');

  // 8-A opposing pointer parallax on motion-graphic visual stage
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerRafRef = useRef<number>(0);

  const isExternallySynced = typeof syncedStepIdx === 'number';
  const stepIdx = Math.max(
    0,
    Math.min(TUTORIAL_STEPS.length - 1, isExternallySynced ? syncedStepIdx : localStepIdx),
  );
  const step = TUTORIAL_STEPS[stepIdx];
  const maxBeat = step.beats.length - 1;
  const beatIdx = Math.max(
    0,
    Math.min(maxBeat, typeof syncedBeatIdx === 'number' ? syncedBeatIdx : localBeatIdx),
  );

  // Auto-trigger engaging visual demo beats in projectorMode so Classroom Display comes alive!
  useEffect(() => {
    if (!open || !projectorMode) return;
    if (stepIdx === 1) setRouteChoice(beatIdx >= 2 ? 'public' : 'bridge');
    if (stepIdx === 2) setPairRoundParity(beatIdx >= 1 ? 'even' : 'odd');
    if (stepIdx === 4) setBuildAction(beatIdx === 0 ? 'none' : beatIdx === 1 ? 'built' : 'maint');
    if (stepIdx === 5) setPassWinner(beatIdx >= 2 ? '09' : '07');
    if (stepIdx === 6) setPlazaClosed(beatIdx >= 1);
  }, [open, projectorMode, stepIdx, beatIdx]);

  useEffect(() => {
    if (!open) {
      setActiveTab(initialTab);
      setLocalStepIdx(0);
      setLocalBeatIdx(0);
      setAutoPlay(false);
      setRouteChoice('bridge');
      setPairRoundParity('odd');
      setBuildAction('none');
      setPassWinner('07');
      setPlazaClosed(false);
      setQuizPicks({});
    } else {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const setSceneAndBeat = useCallback(
    (nextStep: number, nextBeat: number) => {
      const clampedStep = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, nextStep));
      const clampedBeat = Math.max(
        0,
        Math.min(TUTORIAL_STEPS[clampedStep].beats.length - 1, nextBeat),
      );
      setLocalStepIdx(clampedStep);
      setLocalBeatIdx(clampedBeat);
      onSyncChange?.(clampedStep, clampedBeat);
    },
    [onSyncChange],
  );

  const handleAdvanceBeat = useCallback(() => {
    soundEngine.playClick();
    if (beatIdx < maxBeat) {
      setSceneAndBeat(stepIdx, beatIdx + 1);
    } else if (stepIdx < TUTORIAL_STEPS.length - 1) {
      setSceneAndBeat(stepIdx + 1, 0);
    }
  }, [beatIdx, maxBeat, setSceneAndBeat, stepIdx]);

  const handlePrevBeat = useCallback(() => {
    soundEngine.playClick();
    if (beatIdx > 0) {
      setSceneAndBeat(stepIdx, beatIdx - 1);
    } else if (stepIdx > 0) {
      const prevStep = stepIdx - 1;
      setSceneAndBeat(prevStep, TUTORIAL_STEPS[prevStep].beats.length - 1);
    }
  }, [beatIdx, setSceneAndBeat, stepIdx]);

  // Optional auto-play motion-graphic beat progression
  useEffect(() => {
    if (!open || !autoPlay || activeTab !== 'guide') return;
    if (prefersReducedMotion()) {
      setAutoPlay(false);
      return;
    }
    const timer = window.setInterval(() => {
      if (beatIdx < maxBeat) {
        setSceneAndBeat(stepIdx, beatIdx + 1);
      } else if (stepIdx < TUTORIAL_STEPS.length - 1) {
        setSceneAndBeat(stepIdx + 1, 0);
      } else {
        setAutoPlay(false);
      }
    }, 3400);
    return () => window.clearInterval(timer);
  }, [open, autoPlay, activeTab, beatIdx, maxBeat, stepIdx, setSceneAndBeat]);

  // Remote & keyboard navigation (Space, ArrowRight, PageDown, ArrowLeft, PageUp, Escape)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (activeTab !== 'guide') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handleAdvanceBeat();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrevBeat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, activeTab, onClose, handleAdvanceBeat, handlePrevBeat]);

  // Subtle 2.5D pointer parallax inside motion-graphic stage (disabled under prefers-reduced-motion)
  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion() || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    if (pointerRafRef.current) window.cancelAnimationFrame(pointerRafRef.current);
    pointerRafRef.current = window.requestAnimationFrame(() => {
      stageRef.current?.style.setProperty('--mx', nx.toFixed(3));
      stageRef.current?.style.setProperty('--my', ny.toFixed(3));
    });
  };

  const handleStagePointerLeave = () => {
    if (!stageRef.current) return;
    stageRef.current.style.setProperty('--mx', '0');
    stageRef.current.style.setProperty('--my', '0');
  };

  useEffect(() => {
    return () => {
      if (pointerRafRef.current) window.cancelAnimationFrame(pointerRafRef.current);
    };
  }, []);

  if (!open) return null;

  const progressPct = (stepIdx / (TUTORIAL_STEPS.length - 1)) * 100;
  const correctQuizCount = CHECK_QUESTIONS.filter(
    (q) => quizPicks[q.id] === q.correctIdx,
  ).length;
  const allQuizMastered = correctQuizCount === CHECK_QUESTIONS.length;
  const isVeryLastBeat = stepIdx === TUTORIAL_STEPS.length - 1 && beatIdx === maxBeat;
  const filteredFaq = FAQ_ITEMS.filter((f) => faqFilter === 'all' || f.category === faqFilter);

  return (
    <div
      className={`modal-backdrop ${projectorMode ? 'is-projector-backdrop' : ''}`}
      onClick={projectorMode ? undefined : onClose}
    >
      <div
        className={`modal-panel tutorial-guided-panel fx-float-in ${
          projectorMode ? 'is-projector-mode' : ''
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="분기점 모션 그래픽 가이드 및 자주 묻는 질문"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER + MODE SWITCH + MOVING LOCOMOTIVE STEP RAIL */}
        <div className="tut-header">
          <div className="tut-header-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge badge-amber mono" style={{ fontSize: projectorMode ? 14 : 12.5 }}>
                {activeTab === 'guide'
                  ? `SCENE ${step.num} / ${TUTORIAL_STEPS.length}`
                  : `Q&A ${FAQ_ITEMS.length}선`}
              </span>
              <strong
                style={{
                  fontSize: projectorMode ? 22 : 17,
                  color: '#FFFFFF',
                  letterSpacing: '-0.02em',
                }}
              >
                {projectorMode ? '전광판 합동 규칙 브리핑' : '분기점 모션 가이드 & Q&A'}
              </strong>
              {!projectorMode && context !== 'portal' && (
                <span className="badge badge-dark" style={{ border: '1px solid rgba(255,255,255,0.22)' }}>
                  {context === 'teacher' ? '교사 안내' : '언제든 다시 보기'}
                </span>
              )}
              {projectorMode && (
                <span className="badge badge-emerald">실시간 교사 동기화</span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {!projectorMode && (
                <div className="tut-mode-tabs" role="tablist" aria-label="안내 보기 전환">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'guide'}
                    className={`tut-mode-tab ${activeTab === 'guide' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setActiveTab('guide');
                    }}
                  >
                    모션 가이드
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'faq'}
                    className={`tut-mode-tab ${activeTab === 'faq' ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setActiveTab('faq');
                      setAutoPlay(false);
                    }}
                  >
                    자주 묻는 질문 (Q&A)
                  </button>
                </div>
              )}

              {activeTab === 'guide' && (
                <button
                  type="button"
                  className={`btn btn-sm ${autoPlay ? 'btn-amber' : 'btn-ghost-dark'}`}
                  onClick={() => {
                    soundEngine.playClick();
                    setAutoPlay((v) => !v);
                  }}
                  style={{ minHeight: 34 }}
                  title="문장별로 자동 재생하거나 멈춥니다"
                >
                  {autoPlay ? '⏸ 자동 재생 중' : '▶ 자동 재생'}
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm btn-ghost-dark"
                onClick={onClose}
                style={{ minHeight: 34 }}
              >
                {projectorMode ? '브리핑 스킵 (닫기)' : '닫기'}
              </button>
            </div>
          </div>

          {/* Interactive Step Rail with Sliding Train (Guide mode) */}
          {activeTab === 'guide' && (
            <div className="tut-rail-wrap" role="tablist" aria-label="모션 가이드 장면">
              <div className="tut-rail-track">
                <div className="tut-rail-fill" style={{ width: `${progressPct}%` }} />
                <div
                  className="tut-rail-train"
                  style={{ left: `${progressPct}%` }}
                  aria-hidden="true"
                >
                  🚂
                </div>
              </div>
              <div className="tut-rail-stops">
                {TUTORIAL_STEPS.map((s, idx) => {
                  const isActive = idx === stepIdx;
                  const isDone = idx < stepIdx;
                  return (
                    <button
                      key={s.num}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`tut-stop-btn ${isActive ? 'is-active' : isDone ? 'is-done' : ''}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setSceneAndBeat(idx, 0);
                      }}
                    >
                      <span className="tut-stop-dot mono">{s.num}</span>
                      <span className="tut-stop-label">{s.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* BODY CONTENT */}
        {activeTab === 'faq' ? (
          <div className="tut-body tut-faq-body">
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
        ) : (
          <div className="tut-body" key={`scene-${step.num}`}>
            {/* SCENE HEADER + KINETIC SENTENCE-BY-SENTENCE NARRATION */}
            <div className="tut-narration">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span className="badge badge-teal">{step.tag}</span>
                <div className="tut-beat-dots" aria-label="문장 진행 순서">
                  {step.beats.map((_, bIdx) => (
                    <button
                      key={bIdx}
                      type="button"
                      className={`tut-beat-dot ${
                        bIdx === beatIdx ? 'is-current' : bIdx < beatIdx ? 'is-seen' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playClick();
                        setSceneAndBeat(stepIdx, bIdx);
                      }}
                      title={`${bIdx + 1}번째 설명 보기`}
                    />
                  ))}
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginLeft: 4 }}>
                    {beatIdx + 1} / {step.beats.length}
                  </span>
                </div>
              </div>

              <h2 className="tut-title">{step.title}</h2>

              {/* Sentence-by-sentence sequential kinetic spotlight (korean-plain-instructions) */}
              <div className="tut-beat-stack" aria-live="polite">
                {step.beats.map((line, bIdx) => {
                  const state =
                    bIdx === beatIdx ? 'is-active' : bIdx < beatIdx ? 'is-past' : 'is-upcoming';
                  if (bIdx > beatIdx) return null;
                  return (
                    <div
                      key={`${step.num}-${bIdx}`}
                      className={`tut-beat-line ${state} fx-beat-enter`}
                      onClick={() => setSceneAndBeat(stepIdx, bIdx)}
                    >
                      <span className="tut-beat-num mono">{bIdx + 1}</span>
                      <span className="tut-beat-text">{line}</span>
                    </div>
                  );
                })}
                {beatIdx < maxBeat && (
                  <button
                    type="button"
                    className="tut-next-beat-inline"
                    onClick={handleAdvanceBeat}
                  >
                    다음 문장 보기 ({beatIdx + 2}/{step.beats.length}) ▶
                  </button>
                )}
              </div>
            </div>

            {/* CINEMATIC 2.5D MOTION-GRAPHIC VISUAL STAGE */}
            <div
              ref={stageRef}
              className={`tut-stage tut-motion-stage ${projectorMode ? 'is-projector-stage' : ''}`}
              onPointerMove={handleStagePointerMove}
              onPointerLeave={handleStagePointerLeave}
            >
              {/* Layered 2.5D Background Plate (opposing pointer parallax via --mx, --my) */}
              <div className="tut-stage-bg-layer" aria-hidden="true">
                <img src="./assets/png/railway-valley-bg.jpg" alt="" className="tut-stage-bg-img" />
                <div className="tut-stage-scrim" />
              </div>

              <div className="tut-beacon">
                <span className="tut-beacon-pulse" aria-hidden="true" />
                <span>{step.beacon}</span>
              </div>

              <div className="tut-stage-content">
                {/* STEP 1: SCORE FORMULA WITH LAYERED 3D OBJECTS */}
                {stepIdx === 0 && (
                  <div className="tut-visual-grid-3">
                    <div className={`tut-score-card is-gold ${beatIdx >= 0 ? 'is-lit' : ''}`}>
                      <img
                        src="./assets/png/station-grand.png"
                        alt="목적지 중앙역"
                        className="tut-asset-layer is-hero"
                      />
                      <span className="tut-score-pts mono">+4점</span>
                      <strong>목적지 배송 완료</strong>
                      <p>내 열차가 지정 역에 도착하면 바로 +4점!</p>
                    </div>
                    <div className={`tut-score-card is-emerald ${beatIdx >= 1 ? 'is-lit' : ''}`}>
                      <img
                        src="./assets/png/golden-pass-crest.png"
                        alt="통행표 인장"
                        className="tut-asset-layer is-hero"
                      />
                      <span className="tut-score-pts mono">+1점</span>
                      <strong>통행 기여 보너스</strong>
                      <p>내 선로로 남이 통과할 때마다 +1점!</p>
                    </div>
                    <div className={`tut-score-card is-blue ${beatIdx >= 2 ? 'is-lit' : ''}`}>
                      <img
                        src="./assets/png/coin-ticket.png"
                        alt="크레딧 코인"
                        className="tut-asset-layer is-hero"
                      />
                      <span className="tut-score-pts mono">+2점</span>
                      <strong>남은 크레딧 환산</strong>
                      <p>종료 시 3C당 +1점 (최대 +2점)!</p>
                    </div>
                  </div>
                )}

                {/* STEP 2: 3-STEP BRIDGE VS 5-STEP PUBLIC MOTION STAGE */}
                {stepIdx === 1 && (
                  <div className="tut-interactive-box">
                    <div className="tut-toggle-row" role="group" aria-label="이동 경로 비교">
                      <button
                        type="button"
                        className={`tut-choice-btn ${routeChoice === 'bridge' ? 'is-selected-emerald' : ''}`}
                        onClick={() => {
                          soundEngine.playClick();
                          setRouteChoice('bridge');
                        }}
                      >
                        유료 다리 지름길 (3칸 · 1턴 도착!)
                      </button>
                      <button
                        type="button"
                        className={`tut-choice-btn ${routeChoice === 'public' ? 'is-selected-slate' : ''}`}
                        onClick={() => {
                          soundEngine.playClick();
                          setRouteChoice('public');
                        }}
                      >
                        무료 공용선 우회 (5칸 · 2턴 소요)
                      </button>
                    </div>

                    <div className="tut-svg-stage">
                      <img
                        src="./assets/png/stone-bridge.png"
                        alt=""
                        aria-hidden="true"
                        className="tut-stage-prop prop-bridge"
                      />
                      <svg viewBox="0 0 600 198" className="tut-svg-canvas" role="img" aria-label="유료 다리 3칸과 무료 공용선 5칸 경로 비교">
                        <rect x="268" y="8" width="64" height="182" rx="14" fill="rgba(56, 189, 248, 0.24)" stroke="rgba(186, 230, 253, 0.45)" strokeWidth="1.5" />
                        <text x="300" y="25" textAnchor="middle" fontSize="11" fontWeight="800" fill="#E0F2FE">
                          중앙 강
                        </text>

                        {/* Top: 5-step public detour */}
                        <path
                          d="M 76 112 L 76 48 L 300 48 L 524 48 L 524 112"
                          fill="none"
                          stroke={routeChoice === 'public' ? '#38BDF8' : 'rgba(203, 213, 225, 0.35)'}
                          strokeWidth={routeChoice === 'public' ? 9 : 6}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={routeChoice === 'public' ? '14 8' : 'none'}
                          className={routeChoice === 'public' ? 'tut-svg-dash-flow' : ''}
                        />
                        <text x="300" y="39" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#F8FAFC">
                          무료 공용 우회선 (5칸 · 1턴에 중간 정차)
                        </text>

                        {/* Middle: 3-step private bridge shortcut */}
                        <line
                          x1="76"
                          y1="128"
                          x2="524"
                          y2="128"
                          stroke={routeChoice === 'bridge' ? '#F59E0B' : 'rgba(245, 158, 11, 0.35)'}
                          strokeWidth={routeChoice === 'bridge' ? 11 : 6}
                          strokeLinecap="round"
                          className={routeChoice === 'bridge' ? 'tut-svg-glow-line' : ''}
                        />
                        <rect x="242" y="109" width="116" height="38" rx="10" fill="#B45309" stroke="#FDE68A" strokeWidth="2" />
                        <text x="300" y="126" textAnchor="middle" fontSize="11" fontWeight="900" fill="#FFFBEB">
                          04호 유료 다리
                        </text>
                        <text x="300" y="140" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FEF3C7">
                          통행표 2C
                        </text>

                        {/* Stations */}
                        <circle cx="76" cy="128" r="17" fill="#0F172A" stroke="#F8FAFC" strokeWidth="3" />
                        <text x="76" y="132" textAnchor="middle" fontSize="11" fontWeight="900" fill="#FFF">
                          출발
                        </text>
                        <circle cx="188" cy="128" r="8" fill="#FFF" stroke="#CBD5E1" strokeWidth="2.5" />
                        <circle cx="412" cy="128" r="8" fill="#FFF" stroke="#CBD5E1" strokeWidth="2.5" />
                        <circle cx="524" cy="128" r="19" fill="#F59E0B" stroke="#FFFBEB" strokeWidth="3" />
                        <text x="524" y="132" textAnchor="middle" fontSize="11" fontWeight="900" fill="#18222D">
                          목적지
                        </text>

                        {/* Animated gliding locomotive token */}
                        <g
                          className="tut-train-glide"
                          style={{
                            transform:
                              routeChoice === 'bridge'
                                ? 'translate(524px, 128px)'
                                : 'translate(335px, 48px)',
                          }}
                        >
                          <circle r="18" fill="#2563EB" stroke="#FFFFFF" strokeWidth="3" />
                          <text y="5" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FFFFFF">
                            07
                          </text>
                        </g>

                        {/* Result callout badge */}
                        {routeChoice === 'bridge' ? (
                          <g transform="translate(445, 160)" className="fx-stamp-pop">
                            <rect x="-78" y="-14" width="156" height="28" rx="14" fill="#10B981" stroke="#FFF" strokeWidth="2" />
                            <text y="4" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FFF">
                              1턴 만에 도착! +4점
                            </text>
                          </g>
                        ) : (
                          <g transform="translate(335, 78)" className="fx-stamp-pop">
                            <rect x="-82" y="-14" width="164" height="28" rx="14" fill="#334155" stroke="#94A3B8" strokeWidth="2" />
                            <text y="4" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#F8FAFC">
                              3칸 제한 → 중간 정차
                            </text>
                          </g>
                        )}
                      </svg>
                    </div>
                  </div>
                )}

                {/* STEP 3: 4 PHASES + PAIR ROLE SWAP */}
                {stepIdx === 2 && (
                  <div className="tut-interactive-box">
                    <div className="tut-phase-flow">
                      {[
                        { num: '1', name: '퀴즈', sub: '3문항 보상', color: '#38BDF8' },
                        { num: '2', name: '협상·건설', sub: '선로·통행표', color: '#F59E0B' },
                        { num: '3', name: '최종 확정', sub: '경로·표 1장', color: '#A78BFA' },
                        { num: '4', name: '동시 운행', sub: '이동·+4점', color: '#10B981' },
                      ].map((ph, idx) => (
                        <React.Fragment key={ph.num}>
                          <div
                            className={`tut-phase-pill ${beatIdx === 0 ? 'is-pulse-lit' : ''}`}
                            style={{ borderColor: ph.color }}
                          >
                            <span className="mono" style={{ background: ph.color, color: '#0F172A' }}>
                              {ph.num}
                            </span>
                            <strong>{ph.name}</strong>
                            <small>{ph.sub}</small>
                          </div>
                          {idx < 3 && <span className="tut-phase-arrow">→</span>}
                        </React.Fragment>
                      ))}
                    </div>

                    <div className="tut-pair-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14, color: '#FFFFFF' }}>
                          2인 1팀(페어) 역할 교대 시뮬레이터
                        </strong>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={`tut-mini-btn ${pairRoundParity === 'odd' ? 'is-active' : ''}`}
                            onClick={() => {
                              soundEngine.playClick();
                              setPairRoundParity('odd');
                            }}
                          >
                            홀수 라운드 (1·3·5R)
                          </button>
                          <button
                            type="button"
                            className={`tut-mini-btn ${pairRoundParity === 'even' ? 'is-active' : ''}`}
                            onClick={() => {
                              soundEngine.playClick();
                              setPairRoundParity('even');
                            }}
                          >
                            짝수 라운드 (2·4R)
                          </button>
                        </div>
                      </div>

                      <div className="tut-pair-roles">
                        <div className="tut-role-box">
                          <span className="badge badge-sky">학생 A</span>
                          <strong style={{ color: '#F8FAFC' }}>
                            {pairRoundParity === 'odd' ? '🚂 기관사 (이동·제안)' : '🏗️ 역장 (건설·표 발행)'}
                          </strong>
                        </div>
                        <div className="tut-role-swap mono" aria-hidden="true">
                          ⇄
                        </div>
                        <div className="tut-role-box">
                          <span className="badge badge-amber">학생 B</span>
                          <strong style={{ color: '#F8FAFC' }}>
                            {pairRoundParity === 'odd' ? '🏗️ 역장 (건설·표 발행)' : '🚂 기관사 (이동·제안)'}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 4: QUIZ TIER LADDER */}
                {stepIdx === 3 && (
                  <div className="tut-tier-ladder">
                    <div className={`tut-tier-card ${beatIdx >= 0 ? 'is-lit' : ''}`}>
                      <span className="badge badge-slate mono">티어 1 · 1~2정답</span>
                      <strong>+1 크레딧 (C)</strong>
                      <p>기본 통행·협상 자금을 확보해요.</p>
                    </div>
                    <div className={`tut-tier-card is-mid ${beatIdx >= 1 ? 'is-lit' : ''}`}>
                      <span className="badge badge-sky mono">티어 2 · 2~3정답</span>
                      <strong>+2 크레딧 (C)</strong>
                      <p>다리 통행표를 바로 협상할 여유가 생겨요.</p>
                    </div>
                    <div className={`tut-tier-card is-top ${beatIdx >= 1 ? 'is-lit' : ''}`}>
                      <span className="badge badge-amber mono">티어 3 · 만점</span>
                      <strong>+2C + 우선권 부스트</strong>
                      <p>건설이 겹쳐도 내가 먼저 선로를 따내요!</p>
                    </div>
                    <div className="tut-tier-note">
                      <span>✓ 오답 벌점 0점</span>
                      <span>·</span>
                      <span>✓ 페어 모드: 서로 다른 3문항씩 합산 (총 6문항)</span>
                    </div>
                  </div>
                )}

                {/* STEP 5: INTERACTIVE TRACK CONSTRUCTION */}
                {stepIdx === 4 && (
                  <div className="tut-interactive-box">
                    <div className="tut-svg-stage">
                      <img
                        src="./assets/png/locomotive-hero.png"
                        alt=""
                        aria-hidden="true"
                        className="tut-stage-prop prop-loco"
                      />
                      <svg viewBox="0 0 560 164" className="tut-svg-canvas" role="img" aria-label="점선 선로 건설 인터랙티브 체험">
                        <line x1="88" y1="84" x2="236" y2="84" stroke="#94A3B8" strokeWidth="9" strokeLinecap="round" />

                        <g
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            soundEngine.playRailClack();
                            setBuildAction('built');
                          }}
                        >
                          <line x1="236" y1="84" x2="430" y2="84" stroke="transparent" strokeWidth="36" />
                          {buildAction === 'built' ? (
                            <>
                              <line x1="236" y1="84" x2="430" y2="84" stroke="#3B82F6" strokeWidth="22" strokeLinecap="round" opacity="0.34" />
                              <line x1="236" y1="84" x2="430" y2="84" stroke="#FFFDF9" strokeWidth="14" strokeLinecap="round" />
                              <line x1="236" y1="84" x2="430" y2="84" stroke="#2563EB" strokeWidth="10" strokeLinecap="round" />
                              <g transform="translate(333, 46)" className="fx-stamp-pop">
                                <rect x="-66" y="-13" width="132" height="26" rx="13" fill="#2563EB" stroke="#FFF" strokeWidth="2" />
                                <text y="4" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#FFF">
                                  내 파란 선로 완성!
                                </text>
                              </g>
                            </>
                          ) : (
                            <>
                              <line
                                x1="236"
                                y1="84"
                                x2="430"
                                y2="84"
                                stroke="#34D399"
                                strokeWidth="7"
                                strokeDasharray="11 9"
                                strokeLinecap="round"
                                className="tut-svg-dash-flow"
                              />
                              <g transform="translate(333, 44)">
                                <rect x="-74" y="-14" width="148" height="28" rx="14" fill="#059669" stroke="#D1FAE5" strokeWidth="1.8" />
                                <text y="4" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#FFF">
                                  👆 여기 점선 클릭!
                                </text>
                              </g>
                            </>
                          )}
                        </g>

                        <circle cx="88" cy="84" r="19" fill="#2563EB" stroke="#FFF" strokeWidth="3" />
                        <text x="88" y="89" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FFF">
                          07
                        </text>
                        <circle cx="236" cy="84" r="11" fill="#FFF" stroke="#334155" strokeWidth="3" />
                        <circle cx="430" cy="84" r="11" fill="#FFF" stroke="#334155" strokeWidth="3" />
                      </svg>
                    </div>

                    <div className="tut-toggle-row">
                      <button
                        type="button"
                        className={`tut-choice-btn ${buildAction === 'built' ? 'is-selected-emerald' : ''}`}
                        onClick={() => {
                          soundEngine.playRailClack();
                          setBuildAction('built');
                        }}
                      >
                        내 색깔 선로 짓기 (무료)
                      </button>
                      <button
                        type="button"
                        className={`tut-choice-btn ${buildAction === 'maint' ? 'is-selected-amber' : ''}`}
                        onClick={() => {
                          soundEngine.playClick();
                          setBuildAction('maint');
                        }}
                      >
                        건설 대신 [정비 +1C] 받기
                      </button>
                    </div>

                    {buildAction === 'maint' && (
                      <div className="tut-inline-feedback is-amber fx-beat-enter">
                        ✓ 크레딧 +1C를 안전하게 챙겼어요! 건설이 겹쳐서 밀려도 자동으로 +1C를 받아요.
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 6: INTERACTIVE SINGLE PASS ISSUANCE & ESCROW REFUND */}
                {stepIdx === 5 && (
                  <div className="tut-interactive-box">
                    <div className="tut-pass-demo">
                      <div className="tut-owner-banner">
                        <img src="./assets/png/golden-pass-crest.png" alt="" className="tut-owner-mini-img" />
                        <div>
                          <span className="badge badge-amber">04호 다리 주인</span>
                          <strong style={{ marginLeft: 8, color: '#FFF' }}>
                            약속은 둘 다 했지만, 최종 표는 딱 1장!
                          </strong>
                        </div>
                      </div>

                      <div className="tut-applicant-grid">
                        <button
                          type="button"
                          className={`tut-applicant-card ${passWinner === '07' ? 'is-winner' : 'is-refunded'}`}
                          onClick={() => {
                            soundEngine.playDelivery();
                            setPassWinner('07');
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ color: '#F8FAFC' }}>07호 열차</strong>
                            <span className="mono" style={{ fontWeight: 800, color: '#FDE68A' }}>
                              제안 2C
                            </span>
                          </div>
                          <span className={`badge ${passWinner === '07' ? 'badge-emerald' : 'badge-rose'}`}>
                            {passWinner === '07' ? '✓ 표 발행! 다리 통과' : '✕ 미발행 · 2C 100% 환불'}
                          </span>
                        </button>

                        <button
                          type="button"
                          className={`tut-applicant-card ${passWinner === '09' ? 'is-winner' : 'is-refunded'}`}
                          onClick={() => {
                            soundEngine.playDelivery();
                            setPassWinner('09');
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ color: '#F8FAFC' }}>09호 열차</strong>
                            <span className="mono" style={{ fontWeight: 800, color: '#FDE68A' }}>
                              제안 3C
                            </span>
                          </div>
                          <span className={`badge ${passWinner === '09' ? 'badge-emerald' : 'badge-rose'}`}>
                            {passWinner === '09' ? '✓ 표 발행! 다리 통과' : '✕ 미발행 · 3C 100% 환불'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 7: INTERACTIVE FOUNTAIN PLAZA SURROUND + SECRET RECEIPT */}
                {stepIdx === 6 && (
                  <div className="tut-interactive-box">
                    <div className="tut-split-demo">
                      <div className="tut-plaza-box">
                        <img
                          src="./assets/png/fountain-plaza.png"
                          alt=""
                          aria-hidden="true"
                          className="tut-stage-prop prop-fountain"
                        />
                        <svg viewBox="0 0 220 176" style={{ width: '100%', maxWidth: 220, display: 'block', margin: '0 auto' }}>
                          <rect
                            x="54"
                            y="34"
                            width="112"
                            height="108"
                            rx="16"
                            fill={plazaClosed ? 'rgba(250, 204, 21, 0.25)' : 'rgba(255,255,255,0.08)'}
                            stroke={plazaClosed ? '#FACC15' : 'rgba(255,255,255,0.28)'}
                            strokeWidth="2.5"
                          />
                          <line x1="54" y1="34" x2="166" y2="34" stroke="#3B82F6" strokeWidth="9" strokeLinecap="round" />
                          <line x1="54" y1="34" x2="54" y2="142" stroke="#10B981" strokeWidth="9" strokeLinecap="round" />
                          <line x1="54" y1="142" x2="166" y2="142" stroke="#F59E0B" strokeWidth="9" strokeLinecap="round" />

                          <g
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              soundEngine.playDelivery();
                              setPlazaClosed((v) => !v);
                            }}
                          >
                            <line x1="166" y1="34" x2="166" y2="142" stroke="transparent" strokeWidth="30" />
                            {plazaClosed ? (
                              <line x1="166" y1="34" x2="166" y2="142" stroke="#EC4899" strokeWidth="9" strokeLinecap="round" />
                            ) : (
                              <line
                                x1="166"
                                y1="34"
                                x2="166"
                                y2="142"
                                stroke="#34D399"
                                strokeWidth="7"
                                strokeDasharray="9 7"
                                strokeLinecap="round"
                                className="tut-svg-dash-flow"
                              />
                            )}
                          </g>

                          <text x="110" y="84" textAnchor="middle" fontSize="13" fontWeight="900" fill="#FFFFFF">
                            {plazaClosed ? '4/4 완성!' : '광장 3/4'}
                          </text>
                          <text
                            x="110"
                            y="104"
                            textAnchor="middle"
                            fontSize="11.5"
                            fontWeight="800"
                            fill={plazaClosed ? '#FDE047' : '#A7F3D0'}
                          >
                            {plazaClosed ? '모두 무료 개방!' : '오른쪽 점선 클릭!'}
                          </text>
                        </svg>
                      </div>

                      <div className="tut-privacy-card">
                        <span className="badge badge-amber">비밀 정산 원칙</span>
                        <div className="tut-privacy-row">
                          <strong>전광판 (전체 공개)</strong>
                          <span>07호 ✓ 통과 · 09호 ✕ 대기 (가격 숨김)</span>
                        </div>
                        <div className="tut-privacy-row">
                          <strong>내 폰 영수증 (당사자만)</strong>
                          <span>04호에게 2C 지불 완료</span>
                        </div>
                        <button
                          type="button"
                          className="tut-choice-btn"
                          onClick={() => {
                            soundEngine.playDelivery();
                            setPlazaClosed((v) => !v);
                          }}
                          style={{ marginTop: 4 }}
                        >
                          {plazaClosed ? '광장 포위 다시 체험하기' : '4번째 선로 닫고 무료 개방 켜기!'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 8: FINAL 3-QUESTION MASTERY CHECK */}
                {stepIdx === 7 && (
                  <div className="tut-quiz-wrap">
                    {CHECK_QUESTIONS.map((q, idx) => {
                      const picked = quizPicks[q.id];
                      const answered = picked !== undefined;
                      const isCorrect = picked === q.correctIdx;
                      return (
                        <div key={q.id} className="tut-check-card">
                          <div style={{ fontWeight: 800, fontSize: 13.5, color: '#F8FAFC', marginBottom: 8 }}>
                            <span className="badge badge-amber mono" style={{ marginRight: 6 }}>
                              Q{idx + 1}
                            </span>
                            {q.question}
                          </div>
                          <div className="tut-check-opts">
                            {q.options.map((opt, oIdx) => {
                              const selected = picked === oIdx;
                              const cls =
                                answered && oIdx === q.correctIdx
                                  ? 'is-correct'
                                  : selected && !isCorrect
                                    ? 'is-wrong'
                                    : '';
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  className={`tut-check-btn ${cls}`}
                                  onClick={() => {
                                    if (oIdx === q.correctIdx) soundEngine.playDelivery();
                                    else soundEngine.playBlocked();
                                    setQuizPicks((prev) => ({ ...prev, [q.id]: oIdx }));
                                  }}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {answered && (
                            <div
                              style={{
                                marginTop: 6,
                                fontSize: 12.5,
                                fontWeight: 700,
                                color: isCorrect ? '#6EE7B7' : '#FDA4AF',
                              }}
                            >
                              {isCorrect ? `✓ ${q.feedback}` : '아쉬워요! 다시 한 번 골라보세요.'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {allQuizMastered && (
                      <div className="tut-mastered-banner fx-stamp-pop">
                        <img src="./assets/png/trophy-train.png" alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} />
                        <span>축하해요! 분기점 규칙 3/3 완전 정복 — 이제 바로 출발하세요!</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ONE-LINE PRO TIP */}
            <div className="tut-tip-bar">
              <span className="badge badge-amber">핵심 팁</span>
              <span>{step.tip}</span>
            </div>
          </div>
        )}

        {/* FOOTER NAVIGATION */}
        <div className="tut-footer">
          {activeTab === 'faq' ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  soundEngine.playClick();
                  setActiveTab('guide');
                }}
              >
                ← 모션 가이드로 돌아가기
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                이해했어요! 게임으로 돌아가기
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={stepIdx === 0 && beatIdx === 0}
                onClick={handlePrevBeat}
              >
                ← 이전
              </button>

              <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-muted)', fontWeight: 700 }}>
                장면 {step.num}/{TUTORIAL_STEPS.length} · 문장 {beatIdx + 1}/{step.beats.length}
                {projectorMode ? ' · Space/→ 다음' : ''}
              </span>

              {!isVeryLastBeat ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAdvanceBeat}
                >
                  {beatIdx < maxBeat ? (
                    <>
                      다음 문장 <ArrowRightIcon size={16} color="#FFFFFF" />
                    </>
                  ) : (
                    <>
                      다음 장면 <ArrowRightIcon size={16} color="#FFFFFF" />
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-emerald"
                  onClick={() => {
                    soundEngine.playDelivery();
                    onClose();
                  }}
                >
                  {allQuizMastered ? '완벽 이해! 출발하기' : '규칙 이해 완료 · 닫기'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
