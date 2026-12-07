import React, { useEffect, useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';

interface GuidedTutorialProps {
  open: boolean;
  onClose: () => void;
}

interface TutorialStep {
  stepNum: number;
  tag: string;
  title: string;
  oneLine: string;
  keyTip: string;
  renderVisual: () => React.ReactNode;
}

const STEPS: TutorialStep[] = [
  {
    stepNum: 1,
    tag: '핵심 고민',
    title: '유료 다리 3칸(1턴) vs 공용선 5칸(2턴)',
    oneLine: '열차는 한 라운드에 최대 3칸 이동해요. 남의 다리를 쓰면 1턴 만에 도착(+4점), 공용선으로 돌아가면 2턴이 걸려요.',
    keyTip: '2C의 가치는 곧 “한 턴 먼저 배송하는 시간”이에요!',
    renderVisual: () => (
      <svg viewBox="0 0 560 220" style={{ width: '100%', height: 'auto', borderRadius: 14, background: '#F6F4EC', border: '1px solid #E2DCD0' }}>
        {/* River */}
        <path d="M 355 0 Q 340 110 360 220 L 425 220 Q 410 110 420 0 Z" fill="#9AC7E8" />
        {/* Public detour 5 steps (top arc) */}
        <path d="M 90 120 L 90 45 L 470 45 L 470 120" fill="none" stroke="#475569" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M 90 120 L 90 45 L 470 45 L 470 120" fill="none" stroke="#E2E8F0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="210" y="20" width="142" height="24" rx="12" fill="#475569" />
        <text x="281" y="36" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFF">공용선 무료 · 5칸 (2턴)</text>
        {/* Private Bridge 3 steps (direct) */}
        <rect x="342" y="102" width="90" height="36" rx="10" fill="#EFE9DB" stroke="#78716C" strokeWidth="2" />
        <line x1="90" y1="120" x2="470" y2="120" stroke="#DC2626" strokeWidth="8" strokeLinecap="round" />
        <rect x="348" y="84" width="78" height="20" rx="10" fill="#FFFFFF" stroke="#475569" strokeWidth="1.5" />
        <text x="387" y="98" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#1E293B">동쪽 다리</text>
        <rect x="352" y="138" width="70" height="20" rx="10" fill="#FEF3C7" stroke="#DC2626" strokeWidth="1.6" />
        <text x="387" y="152" textAnchor="middle" fontSize="10" fontWeight="800" fill="#1E293B">12호 소유</text>
        <rect x="165" y="134" width="146" height="24" rx="12" fill="#047857" />
        <text x="238" y="150" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFF">다리 지름길 · 3칸 (1턴!)</text>
        {/* Train 07 & Harbor */}
        <rect x="68" y="104" width="44" height="30" rx="8" fill="#2563EB" stroke="#FFF" strokeWidth="2.5" />
        <text x="90" y="124" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">07</text>
        <circle cx="470" cy="120" r="24" fill="#FEF3C7" stroke="#D97706" strokeWidth="2.5" />
        <text x="470" y="125" textAnchor="middle" fontSize="13" fontWeight="900" fill="#78350F">항구</text>
        <text x="470" y="160" textAnchor="middle" fontSize="11" fontWeight="800" fill="#047857">도착 +4점!</text>
      </svg>
    ),
  },
  {
    stepNum: 2,
    tag: '1단계 · 퀴즈 & 역할',
    title: '퀴즈 3문항 보상 + 2인 1조 역할 교대',
    oneLine: '매 라운드 3문항에 도전해 다음 목적지 미리보기·크레딧·건설 우선권 부스트를 얻어요. 오답이어도 모든 보드 행동은 정상 진행해요!',
    keyTip: '16명 이상 페어 모드에서는 홀수/짝수 라운드마다 [기관사(경로·건설)] ↔ [역장(협상·통행표)]을 교대해요.',
    renderVisual: () => (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        {[
          { tier: '1단계', req: '개인 1정답 / 페어 합 2', reward: '다음 목적지 미리보기\n또는 즉시 +1C', bg: '#E0F2FE', border: '#38BDF8', ink: '#0C4A6E' },
          { tier: '2단계', req: '개인 2정답 / 페어 합 4', reward: '미리보기 + 1C\n(또는 즉시 +2C)', bg: '#D1FAE5', border: '#10B981', ink: '#065F46' },
          { tier: '3단계', req: '개인 3정답 / 페어 합 5~6', reward: '2단계 보상 +\n건설 우선권 부스트!', bg: '#FEF3C7', border: '#F59E0B', ink: '#78350F' },
        ].map((item) => (
          <div
            key={item.tier}
            style={{
              background: item.bg,
              border: `2px solid ${item.border}`,
              borderRadius: 14,
              padding: '14px 12px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 900, color: item.ink }}>{item.tier}</div>
            <div style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>{item.req}</div>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#1E293B', marginTop: 10, whiteSpace: 'pre-line', lineHeight: 1.4 }}>
              {item.reward}
            </div>
          </div>
        ))}
      </div>
    ),
  },
  {
    stepNum: 3,
    tag: '2단계 · 협상과 예약금',
    title: '약속은 여러 개, 최종 통행표는 단 1장!',
    oneLine: '[2C 조건에 동의]를 누르면 2C가 안전하게 예약돼요. 하지만 상대가 마감 직전 더 비싼 제안으로 갈아탈 수도 있어요!',
    keyTip: '약속이 깨지면 내 2C 예약금은 100% 돌아오지만, 내 열차는 다리 앞에서 멈춰요.',
    renderVisual: () => (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="ticket-card">
          <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B' }}>동의 직후 내 폰 화면</div>
          <div style={{ fontSize: 15, fontWeight: 900, marginTop: 6 }}>동쪽 다리 사용 · 2C</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 12.5, fontWeight: 700 }}>
            <span className="badge badge-slate">사용 가능 2C</span>
            <span className="badge badge-amber">예약 2C</span>
          </div>
          <div style={{ marginTop: 10, padding: '7px 10px', borderRadius: 8, background: '#1E293B', color: '#FDE68A', fontSize: 12, fontWeight: 800, textAlign: 'center' }}>
            2C 예약 · 통행표는 마감 때 공개
          </div>
        </div>
        <div className="ticket-card" style={{ background: '#FFF' }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#047857' }}>협상 3가지 방식</div>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, lineHeight: 1.75, color: '#1E293B', fontWeight: 600 }}>
            <li><strong>통행권 판매:</strong> 실제 통과 시 0~3C 지급</li>
            <li><strong>표 맞교환:</strong> 둘 다 선택해야 동시 개통</li>
            <li><strong>맞교환 + 차액:</strong> 교환에 1~3C 얹기</li>
          </ul>
        </div>
      </div>
    ),
  },
  {
    stepNum: 4,
    tag: '3·4단계 · 공개와 비밀 정산',
    title: '같은 다리라도 07호 통과 · 09호 대기!',
    oneLine: '전광판에는 소유 배지(12호 소유)와 열차별 통과/대기만 떠요. 내가 얼마에 거래했는지는 당사자 폰 영수증에만 표시돼요.',
    keyTip: '같은 상대와 연속으로 통행하면 배송 +4점과 통행료는 정상 정산되지만, 기여 +1점만 한 턴 쉬어요.',
    renderVisual: () => (
      <svg viewBox="0 0 560 200" style={{ width: '100%', height: 'auto', borderRadius: 14, background: '#F6F4EC', border: '1px solid #E2DCD0' }}>
        <rect x="235" y="0" width="90" height="200" fill="#9AC7E8" />
        <rect x="215" y="74" width="130" height="44" rx="10" fill="#EFE9DB" stroke="#78716C" strokeWidth="2" />
        <line x1="60" y1="96" x2="500" y2="96" stroke="#DC2626" strokeWidth="8" strokeLinecap="round" />
        <rect x="242" y="114" width="76" height="20" rx="10" fill="#FEF3C7" stroke="#DC2626" strokeWidth="1.6" />
        <text x="280" y="128" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#1E293B">12호 소유</text>
        {/* 07 Passed */}
        <rect x="392" y="78" width="44" height="32" rx="8" fill="#2563EB" stroke="#FFF" strokeWidth="2.5" />
        <text x="414" y="99" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">07</text>
        <rect x="372" y="42" width="84" height="24" rx="12" fill="#047857" />
        <text x="414" y="58" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFF">07 ✓ 통과</text>
        {/* 09 Stopped */}
        <line x1="205" y1="82" x2="205" y2="110" stroke="#E11D48" strokeWidth="5" strokeLinecap="round" />
        <rect x="130" y="78" width="44" height="32" rx="8" fill="#15803D" stroke="#FFF" strokeWidth="2.5" />
        <text x="152" y="99" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">09</text>
        <rect x="110" y="42" width="84" height="24" rx="12" fill="#E11D48" />
        <text x="152" y="58" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFF">09 ✕ 대기</text>
        {/* Bottom Privacy Reminder */}
        <rect x="85" y="156" width="390" height="28" rx="14" fill="#26323D" />
        <text x="280" y="174" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#F8FAFC">
          전광판엔 가격 비노출 · 구매자 폰 [-2C] / 판매자 폰 [+2C]
        </text>
      </svg>
    ),
  },
  {
    stepNum: 5,
    tag: '역전 장치 · 광장 포위',
    title: '광장 4변을 닫으면 공동 무료 지름길 개방!',
    oneLine: '광장 테두리 4변이 모두 선로가 되고 서로 다른 2명 이상이 참여하면 포위 발동! 참여자 전원이 테두리를 통행표 없이 달려요.',
    keyTip: '1~4라운드 포위는 [다음 운행 무료], 마지막 5라운드 포위는 [이번 운행 즉시 무료]로 판을 뒤집어요!',
    renderVisual: () => (
      <svg viewBox="0 0 560 200" style={{ width: '100%', height: 'auto', borderRadius: 14, background: '#F6F4EC', border: '1px solid #E2DCD0' }}>
        <rect x="200" y="34" width="160" height="118" rx="16" fill="#FEF9C3" stroke="#EAB308" strokeWidth="4" />
        {/* 4 edges: top & left public, right crimson 12, bottom emerald 09 */}
        <line x1="200" y1="34" x2="360" y2="34" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
        <line x1="200" y1="34" x2="200" y2="152" stroke="#475569" strokeWidth="8" strokeLinecap="round" />
        <line x1="360" y1="34" x2="360" y2="152" stroke="#DC2626" strokeWidth="8" strokeLinecap="round" />
        <line x1="200" y1="152" x2="360" y2="152" stroke="#047857" strokeWidth="8" strokeLinecap="round" />
        <circle cx="280" cy="84" r="22" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2.5" />
        <circle cx="280" cy="84" r="10" fill="#7DD3FC" />
        <rect x="160" y="164" width="240" height="24" rx="12" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1.5" />
        <text x="280" y="180" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#713F12">
          12호 + 09호 참여 → 서로 무료 통행!
        </text>
      </svg>
    ),
  },
];

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({ open, onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

  useEffect(() => {
    if (!open || !autoPlay) return;
    const t = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= STEPS.length - 1) {
          setAutoPlay(false);
          return prev;
        }
        return prev + 1;
      });
    }, 5200);
    return () => window.clearInterval(t);
  }, [open, autoPlay]);

  if (!open) return null;

  const step = STEPS[stepIdx];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel fx-float-in"
        role="dialog"
        aria-modal="true"
        aria-label="분기점 1분 규칙 가이드"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Progress Stepper Bar */}
        <div
          style={{
            padding: '14px 18px',
            background: '#26323D',
            color: '#FFF',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-amber" style={{ whiteSpace: 'nowrap' }}>
              단계별 가이드 {step.stepNum} / {STEPS.length}
            </span>
            <strong style={{ fontSize: 15, whiteSpace: 'nowrap' }}>분기점 1분 규칙 투어</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
            <button
              className="btn btn-sm btn-outline"
              style={{
                background: autoPlay ? '#F59E0B' : 'transparent',
                color: autoPlay ? '#1E293B' : '#FFF',
                borderColor: 'rgba(255,255,255,0.35)',
                whiteSpace: 'nowrap',
              }}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? '자동 재생 중' : '자동 넘기기'}
            </button>
            <button
              className="btn btn-sm btn-outline"
              style={{
                background: 'transparent',
                color: '#FFF',
                borderColor: 'rgba(255,255,255,0.35)',
                whiteSpace: 'nowrap',
              }}
              onClick={onClose}
            >
              닫기
            </button>
          </div>
        </div>

        {/* Step dots */}
        <div style={{ display: 'flex', gap: 6, padding: '12px 22px 0' }}>
          {STEPS.map((s, idx) => (
            <button
              key={s.stepNum}
              onClick={() => {
                soundEngine.playClick();
                setStepIdx(idx);
              }}
              aria-label={`${s.stepNum}단계`}
              style={{
                flex: 1,
                height: 7,
                borderRadius: 99,
                border: 'none',
                background: idx <= stepIdx ? '#047857' : '#E2DCD0',
                transition: 'background 0.2s ease',
              }}
            />
          ))}
        </div>

        <div style={{ padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <span className="badge badge-green">{step.tag}</span>
            <h2 style={{ margin: '8px 0 4px', fontSize: 21, fontWeight: 900, letterSpacing: '-0.02em' }}>
              {step.title}
            </h2>
            <p style={{ margin: 0, fontSize: 14.5, color: '#475569', lineHeight: 1.55 }}>
              {step.oneLine}
            </p>
          </div>

          <div>{step.renderVisual()}</div>

          <div
            style={{
              background: '#FEF9C3',
              border: '1px solid #FDE047',
              borderRadius: 12,
              padding: '10px 14px',
              fontSize: 13.5,
              fontWeight: 700,
              color: '#713F12',
            }}
          >
            💡 핵심 포인트: {step.keyTip}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            <button
              className="btn btn-outline"
              disabled={stepIdx === 0}
              onClick={() => {
                soundEngine.playClick();
                setStepIdx((i) => Math.max(0, i - 1));
              }}
            >
              ← 이전
            </button>
            {stepIdx < STEPS.length - 1 ? (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playClick();
                  setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
                }}
              >
                다음 단계 →
              </button>
            ) : (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playAgree();
                  onClose();
                }}
              >
                규칙 이해 완료! 시작하기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
