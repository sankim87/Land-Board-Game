import React, { useEffect, useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { ArrowRightIcon } from '../icons/GameIcons.js';

interface GuidedTutorialProps {
  open: boolean;
  context?: 'portal' | 'teacher' | 'student';
  onClose: () => void;
}

interface MiniQuizItem {
  id: string;
  question: string;
  options: string[];
  correctIdx: number;
  feedback: string;
}

const CHECK_QUESTIONS: MiniQuizItem[] = [
  {
    id: 'q1',
    question: '열차는 한 라운드에 최대 몇 칸까지 이동할 수 있나요?',
    options: ['2칸', '3칸', '5칸'],
    correctIdx: 1,
    feedback: '정확해요! 최대 3칸 이동이므로 3칸 유료 지름길(1턴) vs 5칸 무료 공용선(2턴)의 시간 차이가 핵심 딜레마예요.',
  },
  {
    id: 'q2',
    question: '2C 조건에 동의해 예약금이 걸렸는데, 상대가 마감 때 다른 사람에게 통행표를 줬다면 내 2C는?',
    options: ['그대로 잃는다', '절반만 돌려받는다', '100% 안전 환불된다'],
    correctIdx: 2,
    feedback: '맞아요! 에스크로 예약금은 통행표가 발행되고 실제로 통과할 때만 결제되며, 미발행 시 100% 환불돼요.',
  },
  {
    id: 'q3',
    question: '분수 광장 4변이 2명 이상의 선로로 둘러싸이면 어떤 일이 생기나요?',
    options: [
      '가장 먼저 지은 1명만 무료 통과',
      '둘러싼 참여자 전원이 통행표 없이 무료 개방',
      '광장이 폐쇄되어 통행 불가',
    ],
    correctIdx: 1,
    feedback: '완벽해요! 협력해서 광장 4변을 닫으면 독점 다리를 흔드는 공동 무료 구간이 열려요 (1~4R 다음 턴, 5R 즉시)!',
  },
];

const STEP_META = [
  {
    num: 1,
    tag: '승리 목표',
    shortLabel: '점수 공식',
    title: '5라운드 동안 가장 높은 점수를 모아요',
    guide:
      '목적지에 도착하면 +4점, 내 선로로 남이 통과하도록 도우면 +1점, 마지막에 남은 크레딧은 3C당 +1점(최대 +2점)으로 환산돼요.',
    tip: '배송(+4점)이 가장 크지만, 통행 기여(+1점)와 크레딧 관리가 순위를 갈라요.',
    beacon: '여기를 보세요! 점수를 얻는 3가지 길',
  },
  {
    num: 2,
    tag: '핵심 딜레마 · 직접 눌러보기',
    shortLabel: '3칸 vs 5칸',
    title: '유료 다리 3칸(1턴) vs 공용선 5칸(2턴)',
    guide:
      '열차는 한 라운드에 최대 3칸 이동해요. 아래 두 경로 버튼을 직접 눌러 07호 열차가 어떻게 움직이는지 비교해 보세요!',
    tip: '2C의 진짜 가치는 “한 턴 먼저 배송해 +4점을 선점하는 시간”이에요.',
    beacon: '경로 버튼을 눌러 열차를 출발시켜 보세요!',
  },
  {
    num: 3,
    tag: '라운드 흐름 · 역할 교대',
    shortLabel: '4단계·페어',
    title: '퀴즈 → 협상 → 확정 → 정산, 4단계로 달려요',
    guide:
      '매 라운드 4단계를 순서대로 진행해요. 16명 이상(또는 페어 모드)에서는 2명이 한 열차를 맡아 홀·짝 라운드마다 기관사↔역장을 번갈아 해요.',
    tip: '짝이 15초 이상 자리를 비우면 자동으로 대리 입력이 열려 진행이 멈추지 않아요.',
    beacon: '홀수/짝수 라운드 전환을 눌러 역할 교대를 확인하세요!',
  },
  {
    num: 4,
    tag: '1단계 · 퀴즈',
    shortLabel: '퀴즈 보상',
    title: '교과 퀴즈 3문항으로 전략 보상을 챙겨요',
    guide:
      '정답 수에 따라 티어 1~3 보상을 받아요. 페어 모드에선 짝과 서로 다른 3문항씩(총 6문항) 풀고 합산해 티어가 올라가요.',
    tip: '오답이어도 벌점은 없어요! 선로 건설·협상·운행은 모두 정상 진행합니다.',
    beacon: '정답 수에 따라 열리는 3단계 보상 사다리',
  },
  {
    num: 5,
    tag: '2단계 · 선로 건설 · 직접 눌러보기',
    shortLabel: '건설 vs 정비',
    title: '점선 후보지에 내 선로 짓기 또는 정비(+1C)',
    guide:
      '내 열차에서 3구간 이내의 점선 선로를 눌러 건설을 예약하거나, 크레딧이 필요하면 [정비 +1C]를 고르세요. 아래 지도의 빛나는 점선을 직접 눌러보세요!',
    tip: '같은 자리에 2명이 겹치면 우선권 부스트 → 순번 순으로 낙찰되고, 밀린 열차는 자동으로 정비(+1C)를 받아요.',
    beacon: '지도의 반짝이는 점선 선로를 클릭해 건설해 보세요!',
  },
  {
    num: 6,
    tag: '2단계 · 협상 & 심리전 · 직접 눌러보기',
    shortLabel: '통행표 1장',
    title: '약속은 여러 개, 최종 통행표는 딱 1장!',
    guide:
      '전광판 공개 요청이나 1:1 제안(구매·맞교환·교환+차액)에 동의하면 예약금(에스크로)이 잡혀요. 하지만 마감 때 선로 주인은 딱 1명에게만 통행표를 발행해요!',
    tip: '통행표를 받지 못하면 예약 크레딧은 100% 환불되지만, 열차는 다리 앞에서 멈춰요.',
    beacon: '04호 주인이 되어 07호·09호 중 1명에게 표를 줘 보세요!',
  },
  {
    num: 7,
    tag: '3·4단계 · 비밀 정산 & 역전 장치',
    shortLabel: '정산·광장',
    title: '가격은 비밀! 광장 4변을 닫으면 공동 무료 개방',
    guide:
      '전광판엔 통과·대기만 뜨고, 실제 거래액은 당사자 스마트폰 영수증에만 표시돼요. 아래 분수 광장의 마지막 4번째 점선을 눌러 역전 장치를 발동해 보세요!',
    tip: '최근 2라운드 내 같은 상대와 반복 거래(담합) 시 통행료는 정산되지만 기여 +1점은 제한돼요.',
    beacon: '분수 광장의 마지막 점선(3/4 → 4/4)을 눌러 완성해 보세요!',
  },
  {
    num: 8,
    tag: '최종 규칙 점검',
    shortLabel: '이해 체크',
    title: '3문항만 맞히면 분기점 규칙 완전 정복!',
    guide:
      '지금까지 따라온 핵심 규칙 3가지를 바로 확인해 볼게요. 모두 맞히면 바로 게임에 투입될 준비 완료예요!',
    tip: '잘 기억나지 않으면 위 단계 바에서 언제든 이전 화면을 다시 볼 수 있어요.',
    beacon: '3가지 핵심 규칙 퀴즈를 선택해 보세요!',
  },
];

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({
  open,
  context = 'portal',
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  // Interactive demo states per step
  const [routeChoice, setRouteChoice] = useState<'bridge' | 'public'>('bridge');
  const [pairRoundParity, setPairRoundParity] = useState<'odd' | 'even'>('odd');
  const [buildAction, setBuildAction] = useState<'none' | 'built' | 'maint'>('none');
  const [passWinner, setPassWinner] = useState<'07' | '09'>('07');
  const [plazaClosed, setPlazaClosed] = useState(false);
  const [quizPicks, setQuizPicks] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!open) {
      setStepIdx(0);
      setRouteChoice('bridge');
      setPairRoundParity('odd');
      setBuildAction('none');
      setPassWinner('07');
      setPlazaClosed(false);
      setQuizPicks({});
    }
  }, [open]);

  // Keyboard navigation (ArrowLeft, ArrowRight, Escape)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(STEP_META.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const step = STEP_META[stepIdx];
  const progressPct = (stepIdx / (STEP_META.length - 1)) * 100;
  const correctQuizCount = CHECK_QUESTIONS.filter(
    (q) => quizPicks[q.id] === q.correctIdx,
  ).length;
  const allQuizMastered = correctQuizCount === CHECK_QUESTIONS.length;

  const goStep = (next: number) => {
    soundEngine.playClick();
    setStepIdx(Math.max(0, Math.min(STEP_META.length - 1, next)));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel tutorial-guided-panel fx-float-in"
        role="dialog"
        aria-modal="true"
        aria-label="분기점 시각 가이드 튜토리얼"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER + MOVING LOCOMOTIVE STEP RAIL */}
        <div className="tut-header">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge badge-amber mono" style={{ fontSize: 13 }}>
                STEP {step.num} / {STEP_META.length}
              </span>
              <strong style={{ fontSize: 17, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
                분기점 따라가기 튜토리얼
              </strong>
              {context !== 'portal' && (
                <span className="badge badge-dark" style={{ border: '1px solid rgba(255,255,255,0.22)' }}>
                  {context === 'teacher' ? '교사 안내 모드' : '학생 탑승 안내'}
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost-dark"
              onClick={onClose}
              style={{ minHeight: 34 }}
            >
              건너뛰기 / 닫기
            </button>
          </div>

          {/* Interactive Step Rail with Sliding Train */}
          <div className="tut-rail-wrap" role="tablist" aria-label="튜토리얼 단계">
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
              {STEP_META.map((s, idx) => {
                const isActive = idx === stepIdx;
                const isDone = idx < stepIdx;
                return (
                  <button
                    key={s.num}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`tut-stop-btn ${isActive ? 'is-active' : isDone ? 'is-done' : ''}`}
                    onClick={() => goStep(idx)}
                  >
                    <span className="tut-stop-dot mono">{s.num}</span>
                    <span className="tut-stop-label">{s.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* MAIN SPLIT BODY: VISUAL SPOTLIGHT STAGE + COACH GUIDE DOCK */}
        <div className="tut-body">
          {/* LEFT: VISUAL SPOTLIGHT DIORAMA STAGE */}
          <div className="tut-stage">
            <div className="tut-beacon-pill">
              <span className="tut-beacon-dot" aria-hidden="true" />
              <span>{step.beacon}</span>
            </div>

            {/* STEP 1: SCORE FORMULA SPOTLIGHT */}
            {stepIdx === 0 && (
              <div className="tut-scene-card">
                <div className="tut-score-grid">
                  <div className="tut-spotlight-box is-focus">
                    <div className="tut-score-badge" style={{ background: '#066E50', color: '#FFF' }}>
                      배송 완료
                    </div>
                    <div className="mono tut-big-num" style={{ color: '#066E50' }}>+4점</div>
                    <div className="tut-sub-note">목적지 역 도착 즉시 획득 + 새 목적지 카드 지급</div>
                  </div>
                  <div className="tut-spotlight-box is-focus-brass">
                    <div className="tut-score-badge" style={{ background: '#C48417', color: '#FFF' }}>
                      통행 기여
                    </div>
                    <div className="mono tut-big-num" style={{ color: '#9A6309' }}>+1점</div>
                    <div className="tut-sub-note">내 선로에 통행표를 내고 다른 열차가 통과할 때</div>
                  </div>
                  <div className="tut-spotlight-box">
                    <div className="tut-score-badge" style={{ background: '#1B2632', color: '#FCE49C' }}>
                      잔여 크레딧
                    </div>
                    <div className="mono tut-big-num" style={{ color: '#1B2632' }}>3C → +1</div>
                    <div className="tut-sub-note">게임 종료 시 남은 크레딧 3C당 +1점 (최대 +2점)</div>
                  </div>
                </div>

                <div className="tut-example-bar">
                  <span>예시 우승 점수:</span>
                  <span className="mono">
                    배송 2회(<strong>+8</strong>) + 통행 기여 2회(<strong>+2</strong>) + 잔액 6C(<strong>+2</strong>) ={' '}
                    <strong style={{ color: '#066E50', fontSize: 17 }}>12점 우승!</strong>
                  </span>
                </div>
              </div>
            )}

            {/* STEP 2: INTERACTIVE 3-STEP BRIDGE vs 5-STEP PUBLIC DETOUR */}
            {stepIdx === 1 && (
              <div className="tut-scene-card" style={{ gap: 12 }}>
                <div className="tut-toggle-row">
                  <button
                    type="button"
                    className={`btn btn-sm ${routeChoice === 'bridge' ? 'btn-agree' : 'btn-outline'}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      soundEngine.playAgree();
                      setRouteChoice('bridge');
                    }}
                  >
                    ① 유료 동쪽 다리 (3칸 · 1턴 도착!)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${routeChoice === 'public' ? 'btn-dark' : 'btn-outline'}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      soundEngine.playClick();
                      setRouteChoice('public');
                    }}
                  >
                    ② 무료 공용선 우회 (5칸 · 2턴 소요)
                  </button>
                </div>

                <svg viewBox="0 0 520 220" className="tut-svg-board" role="img" aria-label="3칸 유료 다리 대 5칸 공용선 우회 비교 지도">
                  {/* Board surface */}
                  <rect x="8" y="8" width="504" height="204" rx="16" fill="#FBF7EE" stroke="#DDD2BE" strokeWidth="2" />
                  {/* River */}
                  <path d="M250 10 C235 70, 270 150, 250 210 L292 210 C312 150, 277 70, 292 10 Z" fill="#BCE3EE" />
                  <text x="271" y="198" textAnchor="middle" fontSize="11" fontWeight="800" fill="#2A6D82">강</text>

                  {/* Public detour track (5 steps: A->B->C->D->E->Goal) */}
                  <path
                    d="M72 110 L72 44 L172 44 L366 44 L444 44 L444 110"
                    fill="none"
                    stroke={routeChoice === 'public' ? '#1B2632' : '#94A3B8'}
                    strokeWidth={routeChoice === 'public' ? 8 : 5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={routeChoice === 'public' ? undefined : '6 5'}
                    opacity={routeChoice === 'public' ? 1 : 0.45}
                  />
                  <rect x="206" y="25" width="128" height="22" rx="11" fill="#1B2632" opacity={routeChoice === 'public' ? 1 : 0.4} />
                  <text x="270" y="40" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFF">
                    무료 공용선 (5칸)
                  </text>

                  {/* Private shortcut track (3 steps across East Bridge) */}
                  <line
                    x1="72"
                    y1="110"
                    x2="196"
                    y2="110"
                    stroke={routeChoice === 'bridge' ? '#066E50' : '#CBD5E1'}
                    strokeWidth={routeChoice === 'bridge' ? 8 : 5}
                    strokeLinecap="round"
                  />
                  <line
                    x1="196"
                    y1="110"
                    x2="344"
                    y2="110"
                    stroke={routeChoice === 'bridge' ? '#D4961A' : '#CBD5E1'}
                    strokeWidth={routeChoice === 'bridge' ? 10 : 6}
                    strokeLinecap="round"
                  />
                  <line
                    x1="344"
                    y1="110"
                    x2="444"
                    y2="110"
                    stroke={routeChoice === 'bridge' ? '#066E50' : '#CBD5E1'}
                    strokeWidth={routeChoice === 'bridge' ? 8 : 5}
                    strokeLinecap="round"
                  />

                  {/* Spotlight ring around East Bridge when bridge is chosen */}
                  {routeChoice === 'bridge' && (
                    <rect
                      x="188"
                      y="86"
                      width="164"
                      height="48"
                      rx="24"
                      fill="none"
                      stroke="#E5AA2B"
                      strokeWidth="3"
                      className="tut-svg-pulse"
                    />
                  )}
                  <rect x="196" y="130" width="148" height="24" rx="12" fill="#FDF4DC" stroke="#C48417" strokeWidth="1.5" />
                  <text x="270" y="146" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#6A4205">
                    동쪽 다리 (04호 소유 · 2C)
                  </text>

                  {/* Stations */}
                  {[
                    { x: 72, y: 110, label: '출발역', dy: 26 },
                    { x: 196, y: 110, label: '1칸', dy: -16 },
                    { x: 344, y: 110, label: '2칸', dy: -16 },
                    { x: 444, y: 110, label: '목적지 (+4점)', dy: 28 },
                    { x: 72, y: 44, label: '', dy: 0 },
                    { x: 172, y: 44, label: '', dy: 0 },
                    { x: 366, y: 44, label: '3칸째 정지', dy: 22 },
                    { x: 444, y: 44, label: '', dy: 0 },
                  ].map((st, idx) => (
                    <g key={idx}>
                      <circle
                        cx={st.x}
                        cy={st.y}
                        r={idx === 3 ? 11 : 7}
                        fill={idx === 3 ? '#E5AA2B' : '#FFFDF9'}
                        stroke="#1B2632"
                        strokeWidth="2.5"
                      />
                      {st.label && (
                        <text
                          x={st.x}
                          y={st.y + st.dy}
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight="800"
                          fill={idx === 3 ? '#066E50' : '#334155'}
                        >
                          {st.label}
                        </text>
                      )}
                    </g>
                  ))}

                  {/* Animated Train Token Position after 1 turn (max 3 steps) */}
                  <g
                    className="tut-train-token"
                    style={{
                      transform:
                        routeChoice === 'bridge'
                          ? 'translate(444px, 84px)'
                          : 'translate(366px, 24px)',
                    }}
                  >
                    <rect x="-24" y="-14" width="48" height="24" rx="12" fill="#066E50" stroke="#FFF" strokeWidth="2.5" />
                    <text x="0" y="2" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FFF">07호</text>
                  </g>
                </svg>

                <div
                  className="tut-result-pill"
                  style={{
                    background: routeChoice === 'bridge' ? '#E6F5EF' : '#FCECEF',
                    color: routeChoice === 'bridge' ? '#054F39' : '#891629',
                    borderColor: routeChoice === 'bridge' ? '#8AD0B7' : '#F0A8B4',
                  }}
                >
                  {routeChoice === 'bridge'
                    ? '✓ 3칸 이동으로 이번 라운드 즉시 배송 (+4점)! 2C 내고 1턴을 벌었어요.'
                    : '⏳ 3칸 한계로 강 위에서 정지! 다음 라운드까지 1턴 더 걸려요.'}
                </div>
              </div>
            )}

            {/* STEP 3: 4-PHASE TIMELINE + PAIR ROLE SWAP */}
            {stepIdx === 2 && (
              <div className="tut-scene-card" style={{ gap: 14 }}>
                <div className="tut-phase-strip">
                  {[
                    { n: '1단계', name: '퀴즈', desc: '3문항 보상' },
                    { n: '2단계', name: '협상·건설', desc: '선로+거래' },
                    { n: '3단계', name: '최종 확정', desc: '경로+표1장' },
                    { n: '4단계', name: '운행 정산', desc: '통과·점수' },
                  ].map((ph, i) => (
                    <div key={ph.n} className="tut-phase-pill">
                      <span className="badge badge-dark mono" style={{ fontSize: 11.5 }}>{ph.n}</span>
                      <strong style={{ fontSize: 15 }}>{ph.name}</strong>
                      <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{ph.desc}</span>
                      {i < 3 && <span className="tut-phase-arrow" aria-hidden="true">→</span>}
                    </div>
                  ))}
                </div>

                <div className="tut-spotlight-box is-focus" style={{ textAlign: 'left', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15.5 }}>2인 1조 페어 모드 (홀·짝 라운드 자동 교대)</strong>
                    <button
                      type="button"
                      className="btn btn-sm btn-agree"
                      onClick={() => {
                        soundEngine.playClick();
                        setPairRoundParity((p) => (p === 'odd' ? 'even' : 'odd'));
                      }}
                    >
                      {pairRoundParity === 'odd' ? '현재: 홀수 라운드 (1,3,5R) · 교대해보기 ⇄' : '현재: 짝수 라운드 (2,4R) · 교대해보기 ⇄'}
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div className="tut-role-card" style={{ borderColor: pairRoundParity === 'odd' ? '#066E50' : '#C48417' }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)' }}>학생 A (민수)</div>
                      <div style={{ fontSize: 16, fontWeight: 900, marginTop: 4, color: pairRoundParity === 'odd' ? '#066E50' : '#9A6309' }}>
                        {pairRoundParity === 'odd' ? '🚂 기관사' : '🎫 역장'}
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 3 }}>
                        {pairRoundParity === 'odd' ? '선로 건설·정비 + 3구간 경로 확정' : '공개 요청·1:1 협상 + 통행표 1장 발행'}
                      </div>
                    </div>
                    <div className="tut-role-card" style={{ borderColor: pairRoundParity === 'even' ? '#066E50' : '#C48417' }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)' }}>학생 B (지우)</div>
                      <div style={{ fontSize: 16, fontWeight: 900, marginTop: 4, color: pairRoundParity === 'even' ? '#066E50' : '#9A6309' }}>
                        {pairRoundParity === 'even' ? '🚂 기관사' : '🎫 역장'}
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 3 }}>
                        {pairRoundParity === 'even' ? '선로 건설·정비 + 3구간 경로 확정' : '공개 요청·1:1 협상 + 통행표 1장 발행'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 4: QUIZ REWARD LADDER */}
            {stepIdx === 3 && (
              <div className="tut-scene-card" style={{ gap: 10 }}>
                <div className="tut-tier-row">
                  <span className="badge badge-slate mono">0정답</span>
                  <strong>기본 진행 (벌점 없음)</strong>
                  <span style={{ color: 'var(--ink-secondary)', fontSize: 13.5 }}>선로 건설·협상·운행 모두 정상!</span>
                </div>
                <div className="tut-tier-row is-lit">
                  <span className="badge badge-green mono">티어 1 (1정답 / 페어 1~2)</span>
                  <strong>다음 목적지 미리보기 OR +1C</strong>
                  <span style={{ color: '#054F39', fontSize: 13.5 }}>전략에 맞춰 1개 선택</span>
                </div>
                <div className="tut-tier-row is-lit">
                  <span className="badge badge-green mono">티어 2 (2정답 / 페어 3~4)</span>
                  <strong>미리보기 + 1C OR 즉시 +2C</strong>
                  <span style={{ color: '#054F39', fontSize: 13.5 }}>통행료 예산 확보에 유리</span>
                </div>
                <div className="tut-tier-row is-gold">
                  <span className="badge badge-amber mono">티어 3 (3정답 / 페어 5~6)</span>
                  <strong>티어 2 + ⚡ 건설 우선권 부스트</strong>
                  <span style={{ color: '#6A4205', fontSize: 13.5 }}>
                    경합 선로 우선 낙찰! (이미 보유 중이면 자동으로 +1C 지급)
                  </span>
                </div>
              </div>
            )}

            {/* STEP 5: INTERACTIVE BUILD vs MAINTENANCE */}
            {stepIdx === 4 && (
              <div className="tut-scene-card" style={{ gap: 12 }}>
                <svg viewBox="0 0 520 185" className="tut-svg-board" role="img" aria-label="선로 건설 예약 실습 지도">
                  <rect x="8" y="8" width="504" height="169" rx="16" fill="#FBF7EE" stroke="#DDD2BE" strokeWidth="2" />
                  <line x1="90" y1="95" x2="220" y2="95" stroke="#3B4D61" strokeWidth="7" strokeLinecap="round" />
                  <line x1="360" y1="95" x2="450" y2="95" stroke="#3B4D61" strokeWidth="7" strokeLinecap="round" />

                  {/* Interactive clickable candidate edge */}
                  <g
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      soundEngine.playAgree();
                      setBuildAction('built');
                    }}
                  >
                    <line
                      x1="220"
                      y1="95"
                      x2="360"
                      y2="95"
                      stroke={buildAction === 'built' ? '#066E50' : '#D4961A'}
                      strokeWidth={buildAction === 'built' ? 10 : 8}
                      strokeDasharray={buildAction === 'built' ? undefined : '10 8'}
                      strokeLinecap="round"
                    />
                    {buildAction !== 'built' && (
                      <rect
                        x="216"
                        y="70"
                        width="148"
                        height="50"
                        rx="25"
                        fill="none"
                        stroke="#E5AA2B"
                        strokeWidth="3"
                        className="tut-svg-pulse"
                      />
                    )}
                    <rect
                      x="222"
                      y="112"
                      width="136"
                      height="26"
                      rx="13"
                      fill={buildAction === 'built' ? '#066E50' : '#FDF4DC'}
                      stroke={buildAction === 'built' ? '#054F39' : '#C48417'}
                      strokeWidth="1.5"
                    />
                    <text
                      x="290"
                      y="129"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="900"
                      fill={buildAction === 'built' ? '#FFFFFF' : '#6A4205'}
                    >
                      {buildAction === 'built' ? '✓ 07호 건설 예약 완료!' : '👆 클릭해서 건설 예약'}
                    </text>
                  </g>

                  {[90, 220, 360, 450].map((x, idx) => (
                    <circle key={idx} cx={x} cy={95} r="8" fill="#FFFDF9" stroke="#1B2632" strokeWidth="2.5" />
                  ))}
                  <g transform="translate(90, 62)">
                    <rect x="-24" y="-12" width="48" height="24" rx="12" fill="#066E50" stroke="#FFF" strokeWidth="2" />
                    <text x="0" y="4" textAnchor="middle" fontSize="12" fontWeight="900" fill="#FFF">07호</text>
                  </g>
                </svg>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${buildAction === 'built' ? 'btn-agree' : 'btn-outline'}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      soundEngine.playAgree();
                      setBuildAction('built');
                    }}
                  >
                    점선 선로 건설 예약 (내 개인 선로 확장)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${buildAction === 'maint' ? 'btn-amber' : 'btn-outline'}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      soundEngine.playCoin();
                      setBuildAction('maint');
                    }}
                  >
                    🔧 정비 선택 (즉시 +1C 확보)
                  </button>
                </div>

                {buildAction !== 'none' && (
                  <div className="tut-result-pill" style={{ background: '#E6F5EF', color: '#054F39', borderColor: '#8AD0B7' }}>
                    {buildAction === 'built'
                      ? '✓ 선로 건설이 예약됐어요! 다른 열차와 겹쳐 밀리더라도 자동으로 +1C 정비를 받아요.'
                      : '✓ 정비를 선택해 +1C를 안전하게 확보했어요! 통행료 협상 자금으로 쓸 수 있어요.'}
                  </div>
                )}
              </div>
            )}

            {/* STEP 6: INTERACTIVE SINGLE PASS TICKET & ESCROW */}
            {stepIdx === 5 && (
              <div className="tut-scene-card" style={{ gap: 12 }}>
                <div className="tut-spotlight-box is-focus-brass" style={{ textAlign: 'left', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 15 }}>04호 동쪽 다리 주인 — 단 1장의 통행표를 누구에게?</strong>
                    <span className="badge badge-dark">에스크로 2C씩 예약 중</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <button
                      type="button"
                      className={`btn ${passWinner === '07' ? 'btn-agree' : 'btn-outline'}`}
                      onClick={() => {
                        soundEngine.playAgree();
                        setPassWinner('07');
                      }}
                    >
                      {passWinner === '07' ? '🎫 07호에게 발행 선택됨' : '07호에게 통행표 주기 (2C)'}
                    </button>
                    <button
                      type="button"
                      className={`btn ${passWinner === '09' ? 'btn-agree' : 'btn-outline'}`}
                      onClick={() => {
                        soundEngine.playAgree();
                        setPassWinner('09');
                      }}
                    >
                      {passWinner === '09' ? '🎫 09호에게 발행 선택됨' : '09호에게 통행표 주기 (2C)'}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div
                    className="tut-outcome-card"
                    style={{
                      background: passWinner === '07' ? '#E6F5EF' : '#FCECEF',
                      borderColor: passWinner === '07' ? '#8AD0B7' : '#F0A8B4',
                    }}
                  >
                    <strong style={{ color: passWinner === '07' ? '#054F39' : '#891629' }}>
                      07호: {passWinner === '07' ? '✓ 다리 통과!' : '✕ 다리 앞 대기'}
                    </strong>
                    <div style={{ fontSize: 13, marginTop: 4, color: 'var(--ink-secondary)' }}>
                      {passWinner === '07' ? '예약금 2C 결제 → 04호(+2C, 기여 +1점)' : '예약금 2C 100% 환불 · 이동 멈춤'}
                    </div>
                  </div>
                  <div
                    className="tut-outcome-card"
                    style={{
                      background: passWinner === '09' ? '#E6F5EF' : '#FCECEF',
                      borderColor: passWinner === '09' ? '#8AD0B7' : '#F0A8B4',
                    }}
                  >
                    <strong style={{ color: passWinner === '09' ? '#054F39' : '#891629' }}>
                      09호: {passWinner === '09' ? '✓ 다리 통과!' : '✕ 다리 앞 대기'}
                    </strong>
                    <div style={{ fontSize: 13, marginTop: 4, color: 'var(--ink-secondary)' }}>
                      {passWinner === '09' ? '예약금 2C 결제 → 04호(+2C, 기여 +1점)' : '예약금 2C 100% 환불 · 이동 멈춤'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 7: PRIVATE RECEIPT vs PUBLIC BOARD + INTERACTIVE PLAZA SURROUND */}
            {stepIdx === 6 && (
              <div className="tut-scene-card" style={{ gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="tut-role-card" style={{ borderColor: '#3B4D61' }}>
                    <span className="badge badge-slate">교실 전광판 (전체 공개)</span>
                    <div style={{ fontSize: 14, fontWeight: 800, marginTop: 8 }}>07호 ✓ 통과 · 09호 ✕ 대기</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 3 }}>
                      비공개 거래 금액은 절대 안 보여요!
                    </div>
                  </div>
                  <div className="tut-role-card" style={{ borderColor: '#066E50' }}>
                    <span className="badge badge-green">내 폰 영수증 (당사자만)</span>
                    <div style={{ fontSize: 14, fontWeight: 800, marginTop: 8, color: '#066E50' }}>
                      04호와 정산: −2C · 배송 +4점
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 3 }}>
                      가격·환불·기여 내역은 내 폰에서만 확인!
                    </div>
                  </div>
                </div>

                {/* Interactive Fountain Plaza 4-side completion */}
                <div className={`tut-spotlight-box ${plazaClosed ? 'is-focus' : 'is-focus-brass'}`} style={{ gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ textAlign: 'left' }}>
                      <strong style={{ fontSize: 15 }}>
                        ⛲ 분수 광장 포위 역전 ({plazaClosed ? '4/4 완성! 공동 무료 개방 ✨' : '3/4 진행 중 — 마지막 변을 눌러보세요!'})
                      </strong>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 3 }}>
                        2명 이상이 4변을 모두 닫으면 참여자 전원 통행표 없이 무료 통과 (1~4R 다음 턴 · 5R 즉시 무료)
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${plazaClosed ? 'btn-agree' : 'btn-amber'}`}
                      onClick={() => {
                        soundEngine.playPlazaBloom();
                        setPlazaClosed((v) => !v);
                      }}
                    >
                      {plazaClosed ? '✓ 광장 개방 완료 (다시 체험)' : '마지막 4번째 선로 닫기!'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 8: 3-QUESTION INTERACTIVE RULE MASTERY CHECK */}
            {stepIdx === 7 && (
              <div className="tut-scene-card" style={{ gap: 8 }}>
                {allQuizMastered && (
                  <div
                    className="tut-result-pill"
                    style={{ background: '#E6F5EF', color: '#054F39', borderColor: '#066E50', padding: '8px 12px' }}
                  >
                    🏆 분기점 규칙 완전 이해 완료! 기관사 면허를 취득했어요. 이제 게임을 시작해 볼까요?
                  </div>
                )}
                {CHECK_QUESTIONS.map((q, qIdx) => {
                  const picked = quizPicks[q.id];
                  const answered = picked !== undefined;
                  const isCorrect = picked === q.correctIdx;
                  return (
                    <div
                      key={q.id}
                      style={{
                        padding: '9px 12px',
                        borderRadius: 12,
                        background: '#FFFFFF',
                        border: `1.5px solid ${!answered ? '#E4DCCB' : isCorrect ? '#8AD0B7' : '#F0A8B4'}`,
                        display: 'grid',
                        gap: 6,
                        textAlign: 'left',
                      }}
                    >
                      <strong style={{ fontSize: 14 }}>
                        Q{qIdx + 1}. {q.question}
                      </strong>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {q.options.map((opt, optIdx) => {
                          const isSelected = picked === optIdx;
                          const btnClass = !isSelected
                            ? 'btn-outline'
                            : optIdx === q.correctIdx
                              ? 'btn-agree'
                              : 'btn-danger';
                          return (
                            <button
                              key={opt}
                              type="button"
                              className={`btn btn-sm ${btnClass}`}
                              style={{ fontSize: 13, minHeight: 32, padding: '4px 10px' }}
                              onClick={() => {
                                if (optIdx === q.correctIdx) soundEngine.playAgree();
                                else soundEngine.playWrong();
                                setQuizPicks((prev) => ({ ...prev, [q.id]: optIdx }));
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
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: isCorrect ? '#054F39' : '#891629',
                            lineHeight: 1.35,
                          }}
                        >
                          {isCorrect ? `✓ ${q.feedback}` : '✕ 다시 한 번 골라볼까요? 위 핵심 규칙을 떠올려 보세요!'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT/BOTTOM: COACH NARRATION & NAVIGATION */}
          <div className="tut-coach-dock">
            <div style={{ display: 'grid', gap: 10 }}>
              <span className="badge badge-green" style={{ justifySelf: 'start' }}>
                {step.tag}
              </span>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: '-0.025em', lineHeight: 1.3 }}>
                {step.title}
              </h2>
              <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-secondary)', lineHeight: 1.65 }}>
                {step.guide}
              </p>
              <div className="editorial-verdict-box" style={{ fontSize: 14 }}>
                💡 {step.tip}
              </div>
            </div>

            <div className="tut-nav-footer">
              <button
                type="button"
                className="btn btn-outline"
                disabled={stepIdx === 0}
                onClick={() => goStep(stepIdx - 1)}
              >
                ← 이전 단계
              </button>

              <span className="mono" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink-muted)' }}>
                {step.num} / {STEP_META.length}
              </span>

              {stepIdx < STEP_META.length - 1 ? (
                <button
                  type="button"
                  className="btn btn-agree"
                  onClick={() => goStep(stepIdx + 1)}
                >
                  다음 안내
                  <ArrowRightIcon size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-agree"
                  onClick={() => {
                    soundEngine.playAgree();
                    onClose();
                  }}
                >
                  {allQuizMastered ? '면허 취득 · 게임 시작!' : '이해했어요 · 시작하기'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
