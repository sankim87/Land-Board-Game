import React, { useEffect, useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { ArrowRightIcon, SparkIcon, TicketIcon } from '../icons/GameIcons.js';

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
    keyTip: '2C의 가치는 곧 “한 턴 먼저 배송하는 시간”이에요.',
    renderVisual: () => (
      <svg
        viewBox="0 0 580 232"
        style={{
          width: '100%',
          height: 'auto',
          borderRadius: 16,
          background: '#F6F2E7',
          border: '1.5px solid #D8CEBC',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), 0 4px 0 #D6CBB7',
        }}
      >
        <defs>
          <linearGradient id="tutRiver1" x1="0%" y1="0%" x2="100%" y2="10%">
            <stop offset="0%" stopColor="#6BA5CE" />
            <stop offset="50%" stopColor="#A5D4EE" />
            <stop offset="100%" stopColor="#6BA5CE" />
          </linearGradient>
          <linearGradient id="tutStone1" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FAF6EC" />
            <stop offset="65%" stopColor="#E4D9C4" />
            <stop offset="100%" stopColor="#C3B49A" />
          </linearGradient>
        </defs>
        {/* Recessed River */}
        <path d="M 366 0 Q 348 116 372 232 L 444 232 Q 426 116 438 0 Z" fill="url(#tutRiver1)" stroke="#C7BBA4" strokeWidth="4" />
        {/* Public detour 5 steps */}
        <path d="M 88 128 L 88 48 L 492 48 L 492 128" fill="none" stroke="#3B4D61" strokeWidth="10.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M 88 128 L 88 48 L 492 48 L 492 128" fill="none" stroke="#E7EEF5" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="200" y="18" width="168" height="27" rx="13.5" fill="#3B4D61" />
        <text x="284" y="36" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FFF">공용선 무료 · 5칸 (2턴)</text>
        {/* 2.5D Arched Stone Bridge */}
        <rect x="352" y="114" width="98" height="34" rx="8" fill="#2A587B" opacity="0.26" />
        <path d="M 352 134 L 450 134 L 450 148 L 434 148 A 14 11 0 0 0 406 148 L 396 148 A 14 11 0 0 0 368 148 L 352 148 Z" fill="#B9AB92" stroke="#7E715B" strokeWidth="1.4" />
        <rect x="352" y="109" width="98" height="34" rx="8" fill="url(#tutStone1)" stroke="#7E715B" strokeWidth="1.8" />
        <line x1="88" y1="126" x2="492" y2="126" stroke="#FFFDF9" strokeWidth="12.5" strokeLinecap="round" />
        <line x1="88" y1="126" x2="492" y2="126" stroke="#BF2E3A" strokeWidth="8.2" strokeLinecap="round" />
        <rect x="358" y="83" width="86" height="23" rx="11.5" fill="#FFFDF9" stroke="#3B4D61" strokeWidth="1.6" />
        <text x="401" y="99" textAnchor="middle" fontSize="11.8" fontWeight="800" fill="#18222D">동쪽 다리</text>
        <rect x="362" y="150" width="78" height="22" rx="11" fill="#FDF4DC" stroke="#BF2E3A" strokeWidth="1.8" />
        <text x="401" y="165" textAnchor="middle" fontSize="11" fontWeight="800" fill="#18222D">12호 소유</text>
        <rect x="150" y="148" width="172" height="27" rx="13.5" fill="#066E50" />
        <text x="236" y="166" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FFF">다리 지름길 · 3칸 (1턴!)</text>
        {/* 2.5D Train 07 */}
        <g transform="translate(88, 126)">
          <rect x="-22" y="-12" width="44" height="30" rx="8" fill="#16397D" stroke="#FFF" strokeWidth="2.2" />
          <rect x="8" y="-22" width="8" height="8" rx="2" fill="#16397D" stroke="#FFF" strokeWidth="1.4" />
          <rect x="7" y="-23" width="10" height="3" rx="1.4" fill="#E0A42E" />
          <rect x="-22" y="-17" width="44" height="28" rx="8" fill="#2154B3" stroke="#FFF" strokeWidth="2.2" />
          <text y="2" textAnchor="middle" fontSize="15" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">07</text>
        </g>
        {/* Destination Harbor */}
        <circle cx="492" cy="126" r="28" fill="#FDF3D4" stroke="#C48417" strokeWidth="3" />
        <text x="492" y="131" textAnchor="middle" fontSize="14.5" fontWeight="900" fill="#6A4205">항구</text>
        <text x="492" y="172" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#066E50">도착 +4점!</text>
      </svg>
    ),
  },
  {
    stepNum: 2,
    tag: '1단계 · 퀴즈 & 역할',
    title: '퀴즈 3문항 보상 + 2인 1조 역할 교대',
    oneLine: '매 라운드 3문항에 도전해 다음 목적지 미리보기·크레딧·건설 우선권 부스트를 얻어요. 오답이어도 모든 보드 행동은 정상 진행해요.',
    keyTip: '16명 이상 페어 모드에서는 홀수/짝수 라운드마다 [기관사(경로·건설)] ↔ [역장(협상·통행표)]을 교대해요.',
    renderVisual: () => (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        {[
          { tier: '1단계 보상', req: '개인 1정답 / 페어 합 2', reward: '다음 목적지 미리보기\n또는 즉시 +1C', bg: 'var(--accent-cerulean-soft)', border: 'var(--accent-cerulean-border)', ink: 'var(--accent-cerulean-ink)' },
          { tier: '2단계 보상', req: '개인 2정답 / 페어 합 4', reward: '미리보기 + 1C\n(또는 즉시 +2C)', bg: 'var(--accent-emerald-soft)', border: 'var(--accent-emerald-border)', ink: 'var(--accent-emerald-ink)' },
          { tier: '3단계 보상', req: '개인 3정답 / 페어 합 5~6', reward: '2단계 보상 +\n건설 우선권 부스트!', bg: 'var(--accent-brass-soft)', border: '#E6C477', ink: 'var(--accent-brass-ink)' },
        ].map((item) => (
          <div
            key={item.tier}
            style={{
              background: item.bg,
              border: `2px solid ${item.border}`,
              borderRadius: 15,
              padding: '16px 14px',
              textAlign: 'center',
              boxShadow: '0 3px 0 rgba(24,34,45,0.08)',
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 900, color: item.ink }}>{item.tier}</div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 5 }}>{item.req}</div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)', marginTop: 12, whiteSpace: 'pre-line', lineHeight: 1.45 }}>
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
    oneLine: '[2C 조건에 동의]를 누르면 2C가 안전하게 예약돼요. 하지만 상대가 마감 직전 더 비싼 제안으로 갈아탈 수도 있어요.',
    keyTip: '약속이 깨지면 내 2C 예약금은 100% 돌아오지만, 내 열차는 다리 앞에서 멈춰요.',
    renderVisual: () => (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div className="ticket-card" style={{ padding: 18 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)' }}>동의 직후 내 폰 화면</div>
          <div style={{ fontSize: 17, fontWeight: 900, marginTop: 6 }}>동쪽 다리 사용 · 2C</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <span className="badge badge-slate">사용 가능 2C</span>
            <span className="badge badge-amber">예약 2C</span>
          </div>
          <div
            style={{
              marginTop: 12,
              padding: '9px 12px',
              borderRadius: 10,
              background: '#1B2632',
              color: '#FCE49C',
              fontSize: 13,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <TicketIcon size={14} color="#FCE49C" />
            <span>2C 예약 · 통행표는 마감 때 공개</span>
          </div>
        </div>
        <div className="ticket-card" style={{ padding: 18, background: '#FFFFFF' }}>
          <div style={{ fontSize: 13.5, fontWeight: 900, color: '#066E50' }}>협상 3가지 방식</div>
          <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 14, lineHeight: 1.8, color: 'var(--ink-primary)', fontWeight: 600 }}>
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
      <svg
        viewBox="0 0 580 212"
        style={{
          width: '100%',
          height: 'auto',
          borderRadius: 16,
          background: '#F6F2E7',
          border: '1.5px solid #D8CEBC',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), 0 4px 0 #D6CBB7',
        }}
      >
        <rect x="242" y="0" width="96" height="212" fill="#8DC0E3" />
        <rect x="220" y="76" width="140" height="44" rx="10" fill="#EAE1CE" stroke="#7E715B" strokeWidth="2" />
        <line x1="60" y1="98" x2="520" y2="98" stroke="#FFFDF9" strokeWidth="12" strokeLinecap="round" />
        <line x1="60" y1="98" x2="520" y2="98" stroke="#BF2E3A" strokeWidth="8" strokeLinecap="round" />
        <rect x="250" y="116" width="80" height="23" rx="11.5" fill="#FDF4DC" stroke="#BF2E3A" strokeWidth="1.8" />
        <text x="290" y="132" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#18222D">12호 소유</text>
        {/* 07 Passed */}
        <g transform="translate(426, 98)">
          <rect x="-22" y="-12" width="44" height="30" rx="8" fill="#16397D" stroke="#FFF" strokeWidth="2.2" />
          <rect x="-22" y="-17" width="44" height="28" rx="8" fill="#2154B3" stroke="#FFF" strokeWidth="2.2" />
          <text y="2" textAnchor="middle" fontSize="15" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">07</text>
        </g>
        <rect x="380" y="38" width="92" height="27" rx="13.5" fill="#066E50" stroke="#FFF" strokeWidth="2" />
        <text x="426" y="56" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FFF">07 ✓ 통과</text>
        {/* 09 Stopped */}
        <circle cx="206" cy="98" r="11" fill="#C52840" stroke="#FFF" strokeWidth="2" />
        <line x1="202" y1="94" x2="210" y2="102" stroke="#FFF" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="210" y1="94" x2="202" y2="102" stroke="#FFF" strokeWidth="2.4" strokeLinecap="round" />
        <g transform="translate(152, 98)">
          <rect x="-22" y="-12" width="44" height="30" rx="8" fill="#144B29" stroke="#FFF" strokeWidth="2.2" />
          <rect x="-22" y="-17" width="44" height="28" rx="8" fill="#1F6D3D" stroke="#FFF" strokeWidth="2.2" />
          <text y="2" textAnchor="middle" fontSize="15" fontWeight="900" fill="#FFF" fontFamily="var(--font-mono)">09</text>
        </g>
        <rect x="106" y="38" width="92" height="27" rx="13.5" fill="#C52840" stroke="#FFF" strokeWidth="2" />
        <text x="152" y="56" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FFF">09 ✕ 대기</text>
        {/* Bottom Privacy Reminder */}
        <rect x="80" y="164" width="420" height="32" rx="16" fill="#1B2632" />
        <text x="290" y="185" textAnchor="middle" fontSize="12.8" fontWeight="700" fill="#F8FAFC">
          전광판엔 가격 비노출 · 구매자 폰 [−2C] / 판매자 폰 [+2C]
        </text>
      </svg>
    ),
  },
  {
    stepNum: 5,
    tag: '역전 장치 · 광장 포위',
    title: '광장 4변을 닫으면 공동 무료 지름길 개방!',
    oneLine: '광장 테두리 4변이 모두 선로가 되고 서로 다른 2명 이상이 참여하면 포위 발동! 참여자 전원이 테두리를 통행표 없이 달려요.',
    keyTip: '1~4라운드 포위는 [다음 운행 무료], 마지막 5라운드 포위는 [이번 운행 즉시 무료]로 판을 뒤집어요.',
    renderVisual: () => (
      <svg
        viewBox="0 0 580 212"
        style={{
          width: '100%',
          height: 'auto',
          borderRadius: 16,
          background: '#F6F2E7',
          border: '1.5px solid #D8CEBC',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), 0 4px 0 #D6CBB7',
        }}
      >
        <rect x="206" y="34" width="168" height="122" rx="18" fill="#FEF4C0" stroke="#D4961A" strokeWidth="4" />
        <line x1="206" y1="34" x2="374" y2="34" stroke="#3B4D61" strokeWidth="9" strokeLinecap="round" />
        <line x1="206" y1="34" x2="206" y2="156" stroke="#3B4D61" strokeWidth="9" strokeLinecap="round" />
        <line x1="374" y1="34" x2="374" y2="156" stroke="#BF2E3A" strokeWidth="9" strokeLinecap="round" />
        <line x1="206" y1="156" x2="374" y2="156" stroke="#0A6E52" strokeWidth="9" strokeLinecap="round" />
        {/* 2.5D Marble Fountain */}
        <ellipse cx="290" cy="94" rx="28" ry="22" fill="#C6BEAD" />
        <ellipse cx="290" cy="90" rx="28" ry="22" fill="#FFFDF8" stroke="#A79F90" strokeWidth="1.5" />
        <ellipse cx="290" cy="90" rx="21" ry="16" fill="#7BC8EC" />
        <ellipse cx="290" cy="88" rx="9" ry="6.5" fill="#FFFDF8" stroke="#9EA6AE" strokeWidth="1.2" />
        <rect x="150" y="168" width="280" height="29" rx="14.5" fill="#1B2632" stroke="#E0A42E" strokeWidth="1.8" />
        <text x="290" y="187" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FCE49C">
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
        {/* Progress Header Bar */}
        <div
          style={{
            padding: '16px 22px',
            background: 'linear-gradient(135deg, #213040 0%, #16202B 100%)',
            color: '#FFF',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <span
              className="badge"
              style={{
                background: 'rgba(224, 164, 46, 0.22)',
                color: '#FCE49C',
                border: '1px solid rgba(224, 164, 46, 0.45)',
              }}
            >
              단계별 가이드 {step.stepNum} / {STEPS.length}
            </span>
            <strong style={{ fontSize: 16.5, whiteSpace: 'nowrap' }}>분기점 1분 규칙 투어</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            <button
              className={`btn btn-sm ${autoPlay ? 'btn-amber' : 'btn-ghost-dark'}`}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? '자동 재생 중' : '자동 넘기기'}
            </button>
            <button className="btn btn-sm btn-ghost-dark" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>

        {/* Step progress bars */}
        <div style={{ display: 'flex', gap: 7, padding: '14px 24px 0' }}>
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
                height: 8,
                borderRadius: 99,
                border: 'none',
                background: idx <= stepIdx ? '#066E50' : '#DFD5C3',
                transition: 'background 0.2s ease',
              }}
            />
          ))}
        </div>

        <div style={{ padding: '20px 26px 26px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <span className="badge badge-green">{step.tag}</span>
            <h2 style={{ margin: '10px 0 6px', fontSize: 23, fontWeight: 900, letterSpacing: '-0.025em' }}>
              {step.title}
            </h2>
            <p style={{ margin: 0, fontSize: 15.5, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
              {step.oneLine}
            </p>
          </div>

          <div>{step.renderVisual()}</div>

          <div
            style={{
              background: 'var(--accent-brass-soft)',
              border: '1.5px solid #E6C477',
              borderRadius: 13,
              padding: '12px 16px',
              fontSize: 14.5,
              fontWeight: 700,
              color: 'var(--accent-brass-ink)',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
            }}
          >
            <SparkIcon size={17} color="#8C5A09" />
            <span>핵심 포인트: {step.keyTip}</span>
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
              ← 이전 단계
            </button>
            {stepIdx < STEPS.length - 1 ? (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playClick();
                  setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
                }}
              >
                다음 단계
                <ArrowRightIcon size={16} />
              </button>
            ) : (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playAgree();
                  onClose();
                }}
              >
                규칙 이해 완료 · 시작하기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
