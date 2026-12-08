import React, { useEffect, useState } from 'react';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { ArrowRightIcon } from '../icons/GameIcons.js';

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
  pngSrc: string;
  pngAlt: string;
  caption: string;
}

const STEPS: TutorialStep[] = [
  {
    stepNum: 1,
    tag: '핵심 딜레마',
    title: '유료 다리 3칸(1턴) vs 공용선 5칸(2턴)',
    oneLine: '열차는 라운드당 최대 3칸 이동해요. 남의 다리를 쓰면 1턴 만에 도착(+4점), 공용선으로 우회하면 2턴이 걸려요.',
    keyTip: '2C의 가치는 “한 턴 먼저 배송하는 시간”이에요.',
    pngSrc: './assets/png/stone-bridge.png',
    pngAlt: '석조 아치 철교 3D 미니어처',
    caption: '강 위 석조 다리 지름길 · 1턴 선착순 배송',
  },
  {
    stepNum: 2,
    tag: '1단계 · 퀴즈',
    title: '교과 퀴즈 3문항으로 전략 보상 획득',
    oneLine: '정답 수에 따라 다음 목적지 미리보기, 추가 크레딧(+1~2C), 선로 건설 우선권 부스트를 얻어요.',
    keyTip: '오답이어도 선로 건설·협상·운행은 정상 진행해요.',
    pngSrc: './assets/png/station-grand.png',
    pngAlt: '중앙역 3D 미니어처',
    caption: '페어 모드에서는 홀·짝 라운드마다 기관사↔역장을 교대해요',
  },
  {
    stepNum: 3,
    tag: '2단계 · 협상',
    title: '약속은 여러 개, 최종 통행표는 단 1장',
    oneLine: '조건에 동의하면 크레딧이 안전하게 예약되지만, 상대는 마감 때 단 1명에게만 통행표를 발행해요.',
    keyTip: '약속이 취소되면 예약 크레딧은 100% 환불돼요.',
    pngSrc: './assets/png/coin-ticket.png',
    pngAlt: '황동 크레딧 코인과 천공 통행표 미니어처',
    caption: '통행권 구매 · 표 맞교환 · 차액 협상 지원',
  },
  {
    stepNum: 4,
    tag: '3·4단계 · 공개 정산',
    title: '전광판엔 통과·대기만, 가격은 당사자만',
    oneLine: '같은 다리라도 통행표를 받은 07호는 통과, 받지 못한 09호는 대기해요. 거래 금액은 내 영수증에만 표시돼요.',
    keyTip: '3D 보드를 드래그해 회전하고 휠로 확대해 운행 결과를 확인하세요.',
    pngSrc: './assets/png/harbor-lighthouse.png',
    pngAlt: '항구 등대와 범선 3D 미니어처',
    caption: '목적지 도착 시 +4점 · 타인 통과 기여 시 +1점',
  },
  {
    stepNum: 5,
    tag: '역전 장치 · 광장 포위',
    title: '분수 광장 4변을 닫으면 공동 무료 개방',
    oneLine: '광장 둘레 4변이 2명 이상의 선로로 완성되면 참여자 전원이 통행표 없이 무료로 달려요.',
    keyTip: '1~4라운드는 다음 운행 무료, 마지막 5라운드는 즉시 무료!',
    pngSrc: './assets/png/fountain-plaza.png',
    pngAlt: '대리석 분수 광장 3D 미니어처',
    caption: '독점 다리를 흔드는 협력 역전 장치',
  },
];

export const GuidedTutorial: React.FC<GuidedTutorialProps> = ({ open, onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (!open) setStepIdx(0);
  }, [open]);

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
        <div
          style={{
            padding: '15px 22px',
            borderBottom: '1px solid #E6DFD1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-dark">{step.stepNum} / {STEPS.length}</span>
            <strong style={{ fontSize: 16 }}>분기점 규칙</strong>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>닫기</button>
        </div>

        <div style={{ padding: '24px 28px 26px', display: 'grid', gap: 18 }}>
          {/* Transparent-PNG Miniature Stage */}
          <div
            style={{
              height: 224,
              borderRadius: 16,
              background: 'radial-gradient(circle at 50% 60%, #FFFFFF 0%, #F4EFE3 72%, #ECE5D5 100%)',
              border: '1px solid #E5DDD0',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 16,
            }}
          >
            <img
              src={step.pngSrc}
              alt={step.pngAlt}
              style={{
                maxHeight: 158,
                maxWidth: '75%',
                objectFit: 'contain',
                filter: 'drop-shadow(0 14px 20px rgba(24, 34, 45, 0.22))',
              }}
            />
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-secondary)' }}>
              {step.caption}
            </span>
          </div>

          <div>
            <span className="badge badge-green">{step.tag}</span>
            <h2 style={{ margin: '10px 0 6px', fontSize: 22, fontWeight: 900, letterSpacing: '-0.025em' }}>
              {step.title}
            </h2>
            <p style={{ margin: 0, fontSize: 15, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
              {step.oneLine}
            </p>
          </div>

          <div className="editorial-verdict-box">{step.keyTip}</div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            <button
              className="btn btn-outline"
              disabled={stepIdx === 0}
              onClick={() => {
                soundEngine.playClick();
                setStepIdx((i) => Math.max(0, i - 1));
              }}
            >
              이전
            </button>

            <div style={{ display: 'flex', gap: 6 }}>
              {STEPS.map((s, i) => (
                <button
                  key={s.stepNum}
                  aria-label={`${s.stepNum}단계`}
                  onClick={() => setStepIdx(i)}
                  style={{
                    width: i === stepIdx ? 22 : 8,
                    height: 8,
                    borderRadius: 99,
                    border: 'none',
                    background: i === stepIdx ? '#066E50' : '#D8CFC0',
                    transition: 'all 0.18s ease',
                  }}
                />
              ))}
            </div>

            {stepIdx < STEPS.length - 1 ? (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playClick();
                  setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
                }}
              >
                다음
                <ArrowRightIcon size={15} />
              </button>
            ) : (
              <button
                className="btn btn-agree"
                onClick={() => {
                  soundEngine.playAgree();
                  onClose();
                }}
              >
                시작하기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
