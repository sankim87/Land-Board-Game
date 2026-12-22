// 모둠 열차 그림. 폰 어디에서나 같은 모양·같은 색으로 나와 "우리 열차"를 바로 알아보게 한다.
import type { PublicTrainSummary } from '@junction/shared/types.js';

/** 색 이름. 번호와 함께 말로 부를 수 있게 쉬운 말로 쓴다. */
const COLOR_NAMES = ['파란', '빨간', '초록', '황금', '보라', '청록', '자주', '남색'];
export const trainNumber = (t: Pick<PublicTrainSummary, 'numberLabel'>) => String(Number(t.numberLabel));
export const trainColorName = (t: Pick<PublicTrainSummary, 'numberLabel'>) =>
  COLOR_NAMES[(Number(t.numberLabel) - 1) % COLOR_NAMES.length] ?? '';

type Look = Pick<PublicTrainSummary, 'numberLabel' | 'color' | 'darkColor' | 'textOnColor'>;

/** 옆에서 본 기관차. 원점은 바퀴 아래 가운데이고 폭은 약 120이다. */
export function TrainShape({ t }: { t: Look }) {
  return (
    <g strokeLinejoin="round">
      {/* 굴뚝과 지붕 */}
      <path d="M30 -58 h16 l4 -20 h-24 z" fill={t.darkColor} stroke="#fff" strokeWidth={4} />
      <path d="M-58 -88 h48 v10 h-48 z" fill={t.darkColor} stroke="#fff" strokeWidth={4} />
      {/* 몸통 */}
      <path
        d="M-54 -78 h40 v18 h60 q14 0 14 14 v30 h-114 z"
        fill={t.color}
        stroke="#fff"
        strokeWidth={5}
      />
      <path d="M56 -18 l14 12 h-22 z" fill={t.darkColor} stroke="#fff" strokeWidth={3} />
      <circle cx={57} cy={-42} r={6} fill="#ffe28a" stroke="#fff" strokeWidth={2} />
      {/* 번호판 */}
      <text
        x={0}
        y={-23}
        textAnchor="middle"
        fontSize={42}
        fontWeight={900}
        fill={t.textOnColor}
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {trainNumber(t)}
      </text>
      {[-36, -4, 30].map((x) => (
        <g key={x}>
          <circle cx={x} cy={-9} r={12} fill="#20303a" stroke="#fff" strokeWidth={3} />
          <circle cx={x} cy={-9} r={4} fill="#c9d6db" />
        </g>
      ))}
    </g>
  );
}

export function TrainArt({ t, className }: { t: Look; className?: string }) {
  return (
    <svg className={className} viewBox="-66 -92 142 98" role="img" aria-label={trainNumber(t) + '호 열차'}>
      <TrainShape t={t} />
    </svg>
  );
}
