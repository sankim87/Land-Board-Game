// ============================================================================
// 운석 경보 화면: 전광판의 커다란 운석, 보드 위 표시, 학생 폰 띠와 결과.
// 규칙은 엔진(meteor.ts)이 정하고, 여기서는 그리기만 한다.
// ============================================================================
import React from 'react';
import type { AtlasPublicView, RevealMeteor } from '../../../games/color-atlas/engine/atlasGame.js';
import { BIT_POINTS, STAR_POINTS } from '../../../games/color-atlas/engine/meteor.js';
import './meteor.css';

/** 정답이 쌓일수록 하나씩 드러나는 금 */
const CRACKS = [
  'M4 -50L-4 -26L8 -10L0 6',
  'M-48 4L-26 0L-14 12L0 6',
  'M46 -14L26 -8L18 8L0 6',
  'M-20 46L-14 26L-14 12',
  'M34 38L22 22L18 8',
  'M-34 -36L-18 -24L-4 -26',
  'M46 18L30 14L22 22',
  'M-42 28L-28 18L-14 12',
];
const ROCK = '-14,-54 18,-52 42,-34 55,-6 48,24 30,46 2,55 -28,48 -50,26 -55,-4 -42,-34';
const STAR = '0,-30 8.5,-10.5 29,-9 13,4.5 18,25 0,14 -18,25 -13,4.5 -29,-9 -8.5,-10.5';

const Rock: React.FC<{ progress?: number }> = ({ progress = 0 }) => (
  <g>
    <polygon points={ROCK} fill="#6B4A3F" stroke="#2A1A16" strokeWidth={5} strokeLinejoin="round" />
    <polygon points="-14,-54 18,-52 42,-34 20,-24 -16,-30 -42,-34" fill="#8D6555" />
    <polygon points="48,24 30,46 2,55 -28,48 -10,34 24,26" fill="#4A302A" />
    <g fill="#3B2621">
      <ellipse cx={-22} cy={-8} rx={12} ry={9} />
      <ellipse cx={18} cy={-22} rx={8} ry={6} />
      <ellipse cx={26} cy={18} rx={10} ry={8} />
      <ellipse cx={-10} cy={30} rx={7} ry={5} />
    </g>
    {CRACKS.map((d, i) => (
      <path key={d} d={d} className={`meteor-crack ${progress * CRACKS.length > i ? 'is-on' : ''}`} pathLength={1} />
    ))}
  </g>
);

const Tail: React.FC = () => (
  <g className="meteor-tail">
    <path d="M-30 -48L64 -128L46 -84L112 -104L74 -56L118 -50L46 34Z" fill="#F97316" />
    <path d="M-10 -46L58 -98L46 -62L92 -70L50 14Z" fill="#FACC15" />
  </g>
);

export const MeteorIcon: React.FC<{ size: number }> = ({ size }) => (
  <svg viewBox="-70 -135 200 200" width={size} height={size} aria-hidden><Tail /><Rock progress={0.6} /></svg>
);

export type MeteorMarkKind = 'shadow' | 'impact' | 'star' | 'star-fall' | 'bit' | 'bit-fall';

/** 보드 한 칸 위의 표시. 3D 섬의 이름표와 평면 보드의 SVG가 함께 쓴다. 가운데가 칸 한가운데다. */
export const MeteorMark: React.FC<{ kind: MeteorMarkKind; delay?: number }> = ({ kind, delay = 0 }) => {
  if (kind === 'shadow') {
    return (
      <g className="meteor-shadow">
        <ellipse rx={36} ry={22} fill="#0F172A" opacity={0.55} />
        <ellipse rx={36} ry={22} fill="none" stroke="#FB923C" strokeWidth={4} strokeDasharray="10 7" />
      </g>
    );
  }
  if (kind === 'impact') {
    return (
      <g className="meteor-impact">
        <circle r={40} className="meteor-blast" fill="#FDE68A" />
        <circle r={40} className="meteor-ring" fill="none" stroke="#F97316" strokeWidth={9} />
        <g className="meteor-drop"><Tail /><Rock progress={0.4} /></g>
      </g>
    );
  }
  if (kind === 'bit' || kind === 'bit-fall') {
    return (
      <g className={kind === 'bit-fall' ? 'meteor-bit is-falling' : 'meteor-bit'} style={{ animationDelay: `${delay}ms` }}>
        <polygon points={STAR} fill="#FDE047" stroke="#1E293B" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" transform="translate(0 -6) scale(.82)" />
        <g transform="translate(0 30)">
          <rect x={-23} y={-11} width={46} height={22} rx={11} fill="#1E293B" />
          <text textAnchor="middle" y={5.5} fontSize={16} fontWeight={900} fill="#FDE047">+{BIT_POINTS}</text>
        </g>
      </g>
    );
  }
  return (
    <g className={kind === 'star-fall' ? 'meteor-star is-falling' : 'meteor-star'}>
      <circle r={34} fill="#1E293B" stroke="#FACC15" strokeWidth={4} />
      <polygon points={STAR} fill="#FACC15" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" transform="scale(.82)" />
      <g transform="translate(0 40)">
        <rect x={-26} y={-12} width={52} height={24} rx={12} fill="#FACC15" />
        <text textAnchor="middle" y={6} fontSize={17} fontWeight={900} fill="#422006">+{STAR_POINTS}</text>
      </g>
    </g>
  );
};

const labelOf = (pub: AtlasPublicView, key: string) => pub.tiles.find((t) => t.key === key)?.label ?? key;
const labels = (pub: AtlasPublicView, keys: string[]) => keys.map((k) => labelOf(pub, k)).join('·');

/** 충전 시간의 전광판: 학급이 문제를 맞힐수록 금이 가고, 목표를 채우면 부서진다. */
export const MeteorAlarm: React.FC<{ pub: AtlasPublicView }> = ({ pub }) => {
  const m = pub.meteor;
  if (!m || pub.phase !== 'CHARGE' || m.round !== pub.round) return null;
  const share = Math.min(1, m.solved / m.goal);
  return (
    <section className={`meteor-alarm ${m.broken ? 'is-broken' : ''}`} aria-label="운석 경보">
      <svg viewBox="-80 -140 210 210" aria-hidden>
        {m.broken ? (
          <g className="meteor-shards" transform="translate(25 -35)">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <polygon key={i} points="-14,-10 10,-16 16,6 -4,16" fill={i % 2 ? '#6B4A3F' : '#8D6555'} stroke="#2A1A16" strokeWidth={3} style={{ ['--a' as string]: `${i * 45 + 12}deg` }} />)}
            <polygon points={STAR} fill="#FACC15" stroke="#fff" strokeWidth={3} strokeLinejoin="round" className="meteor-prize" />
          </g>
        ) : (
          <g className="meteor-hover"><Tail /><g key={m.solved} className={m.solved ? 'meteor-hit' : ''}><Rock progress={share} /></g></g>
        )}
      </svg>
      <div>
        <strong role="status">{m.broken ? '운석을 부쉈어요!' : '운석 경보!'}</strong>
        <p>{m.broken ? '리빌 때 별조각이 섬에 떨어져요' : `우리 반이 ${m.goal}문제를 맞히면 막아요`}</p>
        <div className="meteor-bar" role="img" aria-label={`우리 반 정답 ${m.solved}, 목표 ${m.goal}`}><i style={{ transform: `scaleX(${share})` }} /><b>{m.solved} / {m.goal}</b></div>
      </div>
    </section>
  );
};

/** 충전이 끝난 뒤 남은 할 일 한 줄. 전광판 현황판과 학생 폰이 함께 쓴다. */
export function meteorNote(pub: AtlasPublicView): { tone: 'danger' | 'star'; text: string } | null {
  const m = pub.meteor;
  if (!m || pub.phase === 'REVEAL') return null;
  if (m.star) return { tone: 'star', text: `이번 라운드 끝에 가진 팀 점수: 별조각 ${labelOf(pub, m.star)} +${STAR_POINTS}${m.bits?.length ? ` · 작은 별 ${m.bits.length}개 +${BIT_POINTS}씩` : ''}` };
  if (m.broken) return { tone: 'star', text: '운석을 부쉈어요! 리빌 때 별조각이 떨어져요' };
  if (pub.phase !== 'CHARGE') return { tone: 'danger', text: `운석이 그림자 ${m.spots.length}곳 중 1곳에 떨어져요` };
  return null;
}

export const MeteorNote: React.FC<{ pub: AtlasPublicView; className?: string }> = ({ pub, className = '' }) => {
  const note = meteorNote(pub);
  return note && <p className={`meteor-note is-${note.tone} ${className}`}>{note.text}</p>;
};

/** 학생 폰: 충전 중에는 학급 진행을, 그 뒤에는 할 일을 보여 준다. */
export const MeteorStrip: React.FC<{ pub: AtlasPublicView }> = ({ pub }) => {
  const m = pub.meteor;
  if (!m || pub.phase !== 'CHARGE' || m.broken) return <MeteorNote pub={pub} className="is-phone" />;
  return (
    <div className="st-meteor" aria-label={`운석 경보. 우리 반 정답 ${m.solved}, 목표 ${m.goal}`}>
      <MeteorIcon size={34} />
      <span><b>운석 경보!</b> 우리 반이 함께 막아요</span>
      <strong>{m.solved}/{m.goal}</strong>
      <i aria-hidden><i style={{ transform: `scaleX(${Math.min(1, m.solved / m.goal)})` }} /></i>
    </div>
  );
};

/** 리빌 자막 문구. 땅에 닿기 전에는 결과를 말하지 않는다. */
export function meteorCaption(pub: AtlasPublicView, m: RevealMeteor, landed: boolean): { title: string; em?: string; text: string } {
  const bits = m.bits ?? [];
  if (m.act === 'AWARD') {
    const team = pub.teams.find((t) => t.id === m.teamId);
    const got = pub.teams.flatMap((t) => {
      const n = bits.filter((b) => b.teamId === t.id).length;
      return n ? [`${t.name.split(' ')[0]} +${n * BIT_POINTS}`] : [];
    });
    const small = got.length ? ` · 작은 별 ${got.join(', ')}` : '';
    return team
      ? { title: team.name, em: `별조각 +${STAR_POINTS}점!`, text: `${labels(pub, m.keys)} 칸을 가지고 있었어요${small}` }
      : { title: '별조각의 주인이 없어요', text: `${labels(pub, m.keys)} 칸을 칠한 팀이 없었어요${small}` };
  }
  if (!landed) return m.act === 'HIT' ? { title: '운석이 떨어져요!', text: '어디에 떨어질까요?' } : { title: '별조각이 떨어져요!', text: '우리 반이 운석을 막아 냈어요' };
  if (m.act === 'STAR') return { title: '별조각', em: labels(pub, m.keys), text: `다음 라운드 끝에 가진 팀이 +${STAR_POINTS}점${bits.length ? ` · 흩어진 작은 별 ${bits.length}개는 +${BIT_POINTS}점씩` : ''}` };
  const lost = pub.teams.flatMap((t) => {
    const n = m.keys.filter((k) => m.from?.[k] === t.id).length;
    return n ? [`${t.name.split(' ')[0]} ${n}칸`] : [];
  });
  return { title: '운석 충돌', em: labels(pub, m.keys), text: lost.length ? `빈 땅이 됐어요 · ${lost.join(' · ')}` : '주인 없는 땅이라 잃은 팀이 없어요' };
}

/** 학생 폰 리빌: 우리 팀에 무슨 일이 생겼는지 */
export const MeteorResult: React.FC<{ pub: AtlasPublicView; teamId: string; meteor: RevealMeteor }> = ({ pub, teamId, meteor: m }) => {
  const lost = m.keys.filter((k) => m.from?.[k] === teamId);
  const bits = m.bits ?? [];
  const small = bits.filter((b) => b.teamId === teamId).length * BIT_POINTS;
  const big = m.act === 'AWARD' && m.teamId === teamId;
  const mine = big || (m.act === 'AWARD' && small > 0);
  const [title, text] =
    m.act === 'HIT' ? (lost.length ? [`운석이 우리 땅 ${lost.length}칸을 지웠어요`, `빈 땅이 된 칸: ${labels(pub, lost)}`] : ['우리 땅은 무사해요', `운석이 ${labels(pub, m.keys)}에 떨어졌어요`])
    : m.act === 'STAR' ? [`별조각이 ${labels(pub, m.keys)}에 떨어졌어요`, `다음 라운드 끝에 가진 팀이 +${STAR_POINTS}점을 받아요${bits.length ? ` · 작은 별 ${bits.length}개는 +${BIT_POINTS}점씩` : ''}`]
    : big ? [`별조각은 우리 것! +${STAR_POINTS + small}점`, small ? `작은 별 +${small}점도 함께 받았어요` : '팀 점수에 더해졌어요']
    : small ? [`작은 별 +${small}점!`, '큰 별조각은 놓쳤어요']
    : ['별조각을 놓쳤어요', m.teamId ? `${pub.teams.find((t) => t.id === m.teamId)?.name} 팀이 가져갔어요` : '가진 팀이 없었어요'];
  return <p role="status" className={`st-guess-note st-meteor-result ${mine || m.act === 'STAR' ? 'is-hit' : lost.length ? 'is-lost' : ''}`}>{title}<span>{text}</span></p>;
};
