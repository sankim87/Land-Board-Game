// ============================================================================
// 분기점 규칙 극장 장면 (전체 화면 연출)
// - 실제 게임 에셋(기관차·역·다리·통행표·광장)이 움직이며 규칙을 보여 준다.
// - 열차 색은 게임과 같은 TRAIN_THEMES를 쓴다.
// - 숫자는 엔진 상수에서 가져온다. 규칙이 바뀌면 장면 숫자도 같이 바뀐다.
// ============================================================================
import React, { useState } from 'react';
import {
  DEFAULT_TOTAL_ROUNDS,
  INITIAL_CREDITS,
  MAX_OFFER_PRICE,
  MAX_ROUTE_STEPS,
  MAX_TOTAL_ROUNDS,
  MIN_TOTAL_ROUNDS,
  OFFLINE_TAKEOVER_GRACE_MS,
  PHASE_DURATIONS_SEC,
} from '../../../games/junction/engine/junctionEngine.js';
import { MYSTERY_BOX_TABLE, SECRET_MISSION_POINTS } from '../../../games/junction/engine/surprises.js';
import { TRAIN_THEMES } from '../../../games/junction/shared/themes.js';
import { Counter, Pop, Spr, StageSvg, Tag, type TheaterScene } from '../rules-theater/RulesTheater.js';
import { DriverCapIcon, LockIcon, MysteryBoxIcon, WrenchIcon } from '../icons/GameIcons.js';
import './junction-rules.css';

const A = (f: string) => `./assets/png/${f}`;
const T = (n: number) => TRAIN_THEMES[n - 1];
/** 배송 완료 점수 (엔진 completeDelivery) */
const DELIVERY_PTS = 4;
/** 통행 기여 점수 (엔진 정산) */
const TOLL_PTS = 1;
/** 남은 크레딧 환산: 3C당 1점, 최대 2점 (엔진 finalCreditBonus) */
const CREDIT_PER_PT = 3;
const CREDIT_BONUS_MAX = 2;
/** 페어 퀴즈 티어 기준: 두 사람 정답 합계 (엔진 getTrainQuizTier) */
const PAIR_TIER_NEED = [2, 4, 5] as const;

type Pt = readonly [number, number];

// ---------------------------------------------------------------------------
// 무대 부품
// ---------------------------------------------------------------------------
type RailKind = 'public' | 'private' | 'candidate' | 'blocked';
export const Rail: React.FC<{ a: Pt; b: Pt; kind: RailKind; color?: string; glow?: boolean; draw?: boolean }> = ({ a, b, kind, color = '#475569', glow, draw }) => {
  const d = `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`;
  if (kind === 'candidate' || kind === 'blocked') {
    return (
      <g>
        {glow && <path d={d} stroke="#FDE047" strokeWidth={30} strokeLinecap="round" opacity={0.55} className="jr-pulse" />}
        <path d={d} stroke={kind === 'blocked' ? '#DC2626' : '#A8977A'} strokeWidth={10} strokeLinecap="round" strokeDasharray="16 14" fill="none" className={glow ? 'rt-flow' : ''} />
      </g>
    );
  }
  const main = kind === 'private' ? color : '#4B5563';
  return (
    <g>
      {glow && <path d={d} stroke={main} strokeWidth={40} strokeLinecap="round" opacity={0.25} />}
      <path d={d} stroke="#3F3324" strokeWidth={26} strokeLinecap="round" opacity={0.25} transform="translate(0 5)" />
      <path d={d} stroke={main} strokeWidth={22} strokeLinecap="round" fill="none" pathLength={draw ? 1 : undefined} className={draw ? 'rt-draw' : ''} />
      <path d={d} stroke="rgba(255,255,255,.75)" strokeWidth={8} strokeDasharray="4 16" fill="none" />
    </g>
  );
};

export const Station: React.FC<{ p: Pt; label?: string; big?: boolean; tone?: 'dest' | 'block' }> = ({ p, label, big, tone }) => (
  <g transform={`translate(${p[0]} ${p[1]})`}>
    <circle r={big ? 34 : 24} fill={tone === 'dest' ? '#F59E0B' : tone === 'block' ? '#FEE2E2' : '#FFFDF8'} stroke={tone === 'block' ? '#DC2626' : '#1F2937'} strokeWidth={7} />
    {label && (
      <text y={big ? 72 : 60} textAnchor="middle" className="jr-st-label">
        {label}
      </text>
    )}
  </g>
);

/** 경로(꺾은선)를 따라 달리는 열차. at = 지나간 구간 수(소수 가능) */
export const Train: React.FC<{ path: Pt[]; at: number; no: number; dy?: number; dim?: boolean; z?: number; className?: string }> = ({ path, at, no, dy = 0, dim, z = 50, className = '' }) => {
  const segs = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  const total = segs.reduce((s, v) => s + v, 0) || 1;
  const whole = Math.floor(at);
  const done = segs.slice(0, whole).reduce((s, v) => s + v, 0) + (segs[whole] ?? 0) * (at - whole);
  const d = `M ${path.map((p) => `${p[0]} ${p[1] + dy}`).join(' L ')}`;
  const th = T(no);
  return (
    <div
      className={`jr-train ${dim ? 'is-dim' : ''} ${className}`}
      style={{ offsetPath: `path('${d}')`, offsetDistance: `${(done / total) * 100}%`, zIndex: z }}
    >
      <img src={A('locomotive-icon.png')} alt="" />
      <span className="jr-train-no" style={{ background: th.color, color: th.textOnColor }}>
        {th.numberLabel}
      </span>
    </div>
  );
};

const Coin: React.FC<{ n: number | string; tone?: 'gold' | 'grey' }> = ({ n, tone = 'gold' }) => <span className={`jr-coin is-${tone}`}>{n}C</span>;

// ---------------------------------------------------------------------------
// 1. 승리 목표
// ---------------------------------------------------------------------------
function SceneGoal(beat: number) {
  const S: Pt = [220, 520];
  const a: Pt = [500, 520];
  const b: Pt = [780, 520];
  const D: Pt = [1060, 520];
  const score = [DELIVERY_PTS, DELIVERY_PTS + TOLL_PTS, DELIVERY_PTS + TOLL_PTS + CREDIT_BONUS_MAX, DELIVERY_PTS + TOLL_PTS + CREDIT_BONUS_MAX][Math.min(beat, 3)];
  return (
    <>
      <StageSvg>
        <Rail a={S} b={a} kind="public" />
        <Rail a={a} b={b} kind="private" color={T(1).color} glow={beat === 1} />
        <Rail a={b} b={D} kind="public" />
        <Station p={S} label="출발" />
        <Station p={a} />
        <Station p={b} />
        <Station p={D} label="목적지" big tone="dest" />
      </StageSvg>
      <Spr x={D[0]} y={D[1] - 120} w={220} h={200} z={10}>
        <img src={A('station-grand.png')} alt="목적지 역" />
      </Spr>
      <Train path={[S, a, b, D]} at={3} no={1} />
      <Train path={[S, a, b, D]} at={beat >= 1 ? 2 : 0} no={2} dy={-70} dim={beat === 0} />
      <Pop x={D[0]} y={D[1] - 250} text={`배송 완료 +${DELIVERY_PTS}점`} show={beat === 0} size={46} delay={1.2} trigger="g0" />
      <Pop x={(a[0] + b[0]) / 2} y={a[1] - 160} text={`01호 통행 기여 +${TOLL_PTS}점`} tone="gold" show={beat === 1} size={40} delay={1.2} trigger="g1" />
      {/* 크레딧 환산 */}
      <Spr x={640} y={beat >= 2 ? 760 : 900} w={620} h={150} show={beat >= 2} className="jr-convert">
        <img src={A('coin-ticket.png')} alt="" />
        <div>
          <b>남은 6C</b>
          <span>
            → {CREDIT_PER_PT}C마다 +1점 = <em>+{CREDIT_BONUS_MAX}점</em>
          </span>
        </div>
      </Spr>
      {/* 점수판 */}
      <div className="jr-score" style={{ left: 1230, top: 170 }}>
        <span className="jr-score-no" style={{ background: T(1).color }}>
          01
        </span>
        <small>01호 점수</small>
        <b>
          <Counter value={score} />점
        </b>
        <ul>
          <li className={beat >= 0 ? 'is-on' : ''}>배송 +{DELIVERY_PTS}</li>
          <li className={beat >= 1 ? 'is-on' : ''}>통행 기여 +{TOLL_PTS}</li>
          <li className={beat >= 2 ? 'is-on' : ''}>크레딧 환산 최대 +{CREDIT_BONUS_MAX}</li>
        </ul>
      </div>
      <Spr x={1360} y={beat === 3 ? 700 : 820} w={200} h={240} show={beat === 3} className="rt-bob" z={40}>
        <img src={A('trophy-train.png')} alt="우승 트로피" />
      </Spr>
      <Tag x={640} y={170} show={beat === 3} tone="dark" size={30}>
        기본 {DEFAULT_TOTAL_ROUNDS}라운드 · 선생님이 {MIN_TOTAL_ROUNDS}~{MAX_TOTAL_ROUNDS}라운드로 바꿀 수 있어요
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 2. 한 라운드 흐름 + 페어 역할 교대
// ---------------------------------------------------------------------------
const PHASES = [
  { id: 'QUIZ', name: '퀴즈', sub: '3문항 · 보상 받기', img: A('champion-laurel-crest.png') },
  { id: 'NEGOTIATE', name: '협상·건설', sub: '선로 짓기 · 통행표 약속', img: A('golden-pass-crest.png') },
  { id: 'FINALIZE', name: '확정', sub: '경로 · 표 1장 발행', img: null },
  { id: 'RESOLVE', name: '동시 운행', sub: '모든 열차가 함께 달려요', img: A('locomotive-hero.png') },
] as const;

function SceneRound(beat: number) {
  const pair = beat >= 4;
  const active = Math.min(beat, 3);
  const even = beat >= 4;
  const off = beat >= 5;
  return (
    <>
      {PHASES.map((p, i) => {
        const x = 230 + i * 380;
        const on = !pair && i === active;
        return (
          <Spr key={p.id} x={x} y={pair ? 200 : on ? 400 : 430} w={300} h={pair ? 150 : 360} scale={pair ? 0.9 : on ? 1.08 : 0.92} className={`jr-phase${on ? ' is-on' : ''}${pair ? ' is-mini' : ''}${!pair && i < active ? ' is-done' : ''}`} z={on ? 20 : 5}>
            <span className="jr-phase-no">{i + 1}</span>
            {!pair && <div className="jr-phase-art">{p.img ? <img src={p.img} alt="" /> : <LockIcon size={110} color="#7C3AED" />}</div>}
            <b>{p.name}</b>
            {!pair && <small>{p.sub}</small>}
            <em>{PHASE_DURATIONS_SEC[p.id]}초</em>
          </Spr>
        );
      })}
      {/* 페어 역할 교대 */}
      <Tag x={800} y={370} show={pair} tone="light" size={34}>
        {even ? '짝수 라운드' : '홀수 라운드'} · 2인 1팀(페어)
      </Tag>
      {[0, 1].map((k) => {
        const isDriver = (k === 0) !== even;
        const lost = off && k === 1;
        return (
          <Spr key={k} x={isDriver ? 560 : 1040} y={pair ? 590 : 1100} w={380} h={260} show={pair} className={`jr-role${lost ? ' is-off' : ''}`}>
            <span className="jr-role-who">학생 {k === 0 ? 'A' : 'B'}</span>
            <div className="jr-role-icon">{isDriver ? <DriverCapIcon size={86} color="#0369A1" /> : <WrenchIcon size={80} color="#B45309" />}</div>
            <b>{isDriver ? '기관사' : '역장'}</b>
            <small>{isDriver ? '이동 · 통행표 제안' : '선로 건설 · 표 발행'}</small>
            {lost && <i className="jr-role-off">연결 끊김</i>}
          </Spr>
        );
      })}
      <Pop x={1040} y={420} text={`${OFFLINE_TAKEOVER_GRACE_MS / 1000}초 뒤 짝이 대신 입력`} tone="info" show={off} size={34} delay={0.6} trigger="off" />
    </>
  );
}

// ---------------------------------------------------------------------------
// 3. 퀴즈 보상 사다리
// ---------------------------------------------------------------------------
function SceneQuiz(beat: number) {
  const correct = beat >= 1 && beat <= 3 ? beat : 0;
  const credits = INITIAL_CREDITS + [0, 1, 2, 2, 0][Math.min(beat, 4)];
  // 엔진 getTrainQuizTier(): 혼자 1·2·3개, 페어(두 사람 합계 6문항) 2·4·5개
  const tiers = [
    { need: 1, pair: PAIR_TIER_NEED[0], title: '티어 1', reward: '+1C 또는 다음 목적지 미리보기' },
    { need: 2, pair: PAIR_TIER_NEED[1], title: '티어 2', reward: '+2C 또는 미리보기 + 1C' },
    { need: 3, pair: PAIR_TIER_NEED[2], title: '티어 3', reward: '티어 2 보상 + 건설 우선권' },
  ];
  return (
    <>
      {[0, 1, 2].map((i) => {
        const state = beat === 4 ? 'no' : i < correct ? 'ok' : 'idle';
        return (
          <Spr key={i} x={210 + i * 230} y={430} w={200} h={280} rot={state === 'idle' ? -3 + i * 3 : 0} className={`jr-qcard is-${state}`}>
            <span>Q{i + 1}</span>
            <b>{state === 'ok' ? '정답' : state === 'no' ? '오답' : '?'}</b>
          </Spr>
        );
      })}
      <div className="jr-ladder" style={{ left: 820, top: 150 }}>
        {[...tiers].reverse().map((t) => (
          <div key={t.need} className={`jr-tier${correct >= t.need ? ' is-on' : ''}${correct === t.need ? ' is-now' : ''}`}>
            <span>{t.title}</span>
            <small>
              혼자 {t.need}개 · 페어 합계 {t.pair}개
            </small>
            <b>{t.reward}</b>
          </div>
        ))}
      </div>
      <div className="jr-wallet" style={{ left: 210, top: 650 }}>
        <img src={A('coin-ticket.png')} alt="" />
        <span>내 크레딧</span>
        <b>
          <Counter value={credits} />C
        </b>
      </div>
      <Pop x={560} y={640} text={beat === 1 ? '+1C' : '+2C'} show={beat === 1 || beat === 2} size={44} trigger={`q-${beat}`} />
      <Pop x={1150} y={110} text="건설 우선권 획득" tone="gold" show={beat === 3} size={40} delay={0.4} trigger="boost" />
      <Pop x={440} y={250} text="감점 0" tone="info" show={beat === 4} size={50} trigger="nopen" />
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. 핵심 딜레마: 유료 다리 3칸 vs 무료 공용선 5칸
// ---------------------------------------------------------------------------
function SceneDilemma(beat: number) {
  const S: Pt = [200, 600];
  const b1: Pt = [600, 600];
  const b2: Pt = [1000, 600];
  const D: Pt = [1400, 600];
  const p1: Pt = [200, 270];
  const p2: Pt = [600, 270];
  const p3: Pt = [1000, 270];
  const p4: Pt = [1400, 270];
  const bridge = [S, b1, b2, D] as Pt[];
  const pub = [S, p1, p2, p3, p4, D] as Pt[];
  const aAt = beat >= 1 ? 3 : 0;
  const bAt = beat >= 3 ? 5 : beat >= 2 ? MAX_ROUTE_STEPS : 0;
  return (
    <>
      <StageSvg>
        <rect x={740} y={150} width={120} height={600} rx={40} fill="#7DD3FC" opacity={0.65} />
        <Rail a={S} b={b1} kind="public" />
        <Rail a={b1} b={b2} kind="private" color={T(4).color} glow={beat === 1} />
        <Rail a={b2} b={D} kind="public" />
        <Rail a={S} b={p1} kind="public" glow={beat >= 2} />
        <Rail a={p1} b={p2} kind="public" glow={beat >= 2} />
        <Rail a={p2} b={p3} kind="public" glow={beat >= 2} />
        <Rail a={p3} b={p4} kind="public" glow={beat >= 2} />
        <Rail a={p4} b={D} kind="public" glow={beat >= 2} />
        {[S, b1, b2, p1, p2, p4].map((p, i) => (
          <Station key={i} p={p} />
        ))}
        <Station p={p3} tone={beat === 2 ? 'block' : undefined} />
        <Station p={D} big tone="dest" />
      </StageSvg>
      <Spr x={800} y={600} w={240} h={230} z={8}>
        <img src={A('stone-bridge.png')} alt="유료 다리" />
      </Spr>
      <Tag x={800} y={740} tone="light" size={26}>
        04호 유료 다리 · 통행표 2C
      </Tag>
      <Spr x={D[0]} y={D[1] - 110} w={190} h={170} z={9}>
        <img src={A('station-grand.png')} alt="" />
      </Spr>
      <Tag x={400} y={200} tone="dark" size={26} show={beat === 0}>
        무료 공용선 5칸
      </Tag>
      <Tag x={400} y={680} tone="dark" size={26} show={beat === 0}>
        유료 다리 지름길 3칸
      </Tag>
      <Train path={bridge} at={aAt} no={1} z={60} />
      <Train path={pub} at={bAt} no={2} z={61} />
      <div className="jr-round-badge" style={{ left: 60, top: 40 }}>
        라운드 <b>{beat >= 3 ? 2 : 1}</b>
      </div>
      <Tag x={800} y={90} show={beat === 0} tone="warn" size={34}>
        열차는 한 라운드에 최대 {MAX_ROUTE_STEPS}칸
      </Tag>
      <Pop x={D[0] - 60} y={D[1] - 220} text={`1라운드 도착 +${DELIVERY_PTS}점`} show={beat === 1} size={40} delay={1.4} trigger="a" />
      <Pop x={p3[0]} y={p3[1] - 90} text={`${MAX_ROUTE_STEPS}칸 끝 · 중간 정차`} tone="block" show={beat === 2} size={36} delay={1.4} trigger="b" />
      <Pop x={D[0] - 60} y={D[1] - 220} text={`한 라운드 늦게 +${DELIVERY_PTS}점`} tone="info" show={beat === 3} size={38} delay={1.2} trigger="c" />
    </>
  );
}

// ---------------------------------------------------------------------------
// 5. 선로 건설 · 막힌 선로 · 정비
// ---------------------------------------------------------------------------
function SceneBuild(beat: number) {
  const P: Pt[] = [
    [250, 440],
    [600, 440],
    [950, 440],
    [1300, 440],
  ];
  const built = beat >= 1;
  const cdBuilt = beat >= 3;
  return (
    <>
      <StageSvg>
        <Rail a={P[0]} b={P[1]} kind={built ? 'private' : 'candidate'} color={T(1).color} glow={beat === 0} draw={beat === 1} />
        <Rail a={P[1]} b={P[2]} kind={beat === 2 ? 'blocked' : 'candidate'} glow={beat === 0} />
        <Rail a={P[2]} b={P[3]} kind={cdBuilt ? 'private' : 'candidate'} color={T(1).color} glow={beat === 3} draw={beat === 3} />
        {P.map((p, i) => (
          <Station key={i} p={p} tone={beat === 2 && i === 1 ? 'block' : undefined} />
        ))}
      </StageSvg>
      <Train path={[P[0], P[1], P[2]]} at={beat === 2 ? 1 : beat >= 3 ? 1 : 0} no={1} />
      <Pop x={(P[0][0] + P[1][0]) / 2} y={P[0][1] - 100} text="01호 선로 개통!" tone="gold" show={beat === 1} size={40} delay={0.8} trigger="b1" />
      <Pop x={(P[1][0] + P[2][0]) / 2} y={P[1][1] - 100} text="✕ 미건설 선로 · 앞 역에서 대기" tone="block" show={beat === 2} size={36} delay={1.4} trigger="b2" />
      {/* 경쟁 건설 */}
      <Spr x={(P[2][0] + P[3][0]) / 2 - 90} y={beat === 3 ? 300 : 200} w={150} h={90} show={beat === 3} className="jr-bid" z={40}>
        <span style={{ background: T(1).color }}>01</span> 우선권
      </Spr>
      <Spr x={(P[2][0] + P[3][0]) / 2 + 90} y={beat === 3 ? 300 : 200} w={150} h={90} show={beat === 3} className="jr-bid is-lose" z={40}>
        <span style={{ background: T(5).color }}>05</span> 밀림
      </Spr>
      <Pop x={(P[2][0] + P[3][0]) / 2 + 120} y={590} text="05호 정비 +1C" show={beat === 3} size={34} delay={1.2} trigger="b3" />
      {/* 정비 */}
      <Spr x={800} y={beat === 4 ? 700 : 900} w={620} h={170} show={beat === 4} className="jr-maint">
        <WrenchIcon size={80} color="#B45309" />
        <div>
          <b>정비 +1C</b>
          <span>짓는 대신 정비를 고르면 다음 라운드 크레딧</span>
        </div>
      </Spr>
    </>
  );
}

// ---------------------------------------------------------------------------
// 6. 통행표 협상과 예약금
// ---------------------------------------------------------------------------
function SceneNegotiate(beat: number) {
  const L: Pt = [200, 560];
  const M: Pt = [560, 560];
  const R: Pt = [1040, 560];
  const D: Pt = [1400, 560];
  const escrow: Pt = [800, 250];
  const issued = beat >= 2;
  const crossed = beat >= 4;
  return (
    <>
      <StageSvg>
        <rect x={740} y={420} width={120} height={300} rx={40} fill="#7DD3FC" opacity={0.6} />
        <Rail a={L} b={M} kind="public" />
        <Rail a={M} b={R} kind="private" color={T(4).color} glow={beat === 0} />
        <Rail a={R} b={D} kind="public" />
        <Station p={L} />
        <Station p={M} tone={beat >= 3 ? 'block' : undefined} />
        <Station p={R} />
        <Station p={D} big tone="dest" />
      </StageSvg>
      <Spr x={800} y={560} w={260} h={250} z={8}>
        <img src={A('stone-bridge.png')} alt="04호 사유 다리" />
      </Spr>
      <Spr x={800} y={470} w={80} h={80} show={!crossed} z={30} className="jr-lock">
        <LockIcon size={60} color="#fff" />
      </Spr>
      <Tag x={800} y={780} tone="light" size={26}>
        04호 선로 · 주인 04호
      </Tag>
      {/* 예약금 상자 */}
      <div className={`jr-escrow${beat >= 1 && beat <= 3 ? ' is-on' : ''}`} style={{ left: escrow[0] - 170, top: escrow[1] - 90 }}>
        <LockIcon size={30} color="#78350F" />
        <b>예약금 보관함</b>
        <div className="jr-escrow-coins">
          {beat >= 1 && beat <= 3 && <Coin n={2} />}
          {beat >= 1 && beat <= 2 && <Coin n={1} tone="grey" />}
        </div>
      </div>
      <Train path={[L, M, R, D]} at={crossed ? 3 : 1} no={1} dy={-50} z={60} />
      <Train path={[L, M, R, D]} at={1} no={2} dy={50} z={61} className={beat >= 3 ? 'jr-wait' : ''} />
      {/* 제안 말풍선 */}
      <Spr x={430} y={360} w={220} h={70} show={beat === 1} className="jr-offer" z={70}>
        <span style={{ background: T(1).color }}>01</span> 2C 제안
      </Spr>
      <Spr x={430} y={760} w={220} h={70} show={beat === 1} className="jr-offer" z={70}>
        <span style={{ background: T(2).color }}>02</span> 1C 제안
      </Spr>
      {/* 통행표 */}
      <Spr x={issued ? 620 : 1100} y={issued ? 400 : 250} w={120} h={140} show={issued && !crossed} z={80} className="rt-glow">
        <img src={A('golden-pass-crest.png')} alt="통행표" />
      </Spr>
      <Spr x={1180} y={250} w={170} h={170} z={20} className="jr-owner">
        <img src={A('locomotive-icon.png')} alt="" />
        <span style={{ background: T(4).color, color: T(4).textOnColor }}>04</span>
      </Spr>
      <Pop x={620} y={300} text="통행표는 딱 1장" tone="gold" show={beat === 2} size={36} delay={0.6} trigger="n2" />
      <Pop x={560} y={700} text="02호 1C 100% 환불 · 다리 앞 대기" tone="info" show={beat === 3} size={32} trigger="n3" />
      <Pop x={1180} y={130} text={`04호 +2C · 기여 +${TOLL_PTS}점`} tone="gold" show={beat === 4} size={36} delay={1.2} trigger="n4" />
      <Pop x={D[0]} y={D[1] - 150} text={`+${DELIVERY_PTS}점`} show={beat === 4} size={42} delay={1.6} trigger="n5" />
      <Tag x={800} y={120} tone="dark" size={28} show={beat === 5}>
        전광판: 통과·대기만 보여요 · 가격은 당사자 폰에만
      </Tag>
      <Tag x={800} y={120} tone="warn" size={28} show={beat === 6}>
        같은 상대와 2라운드 안에 다시 거래하면 기여 +1점은 쉬어요
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 7. 분수 광장 (역전 장치)
// ---------------------------------------------------------------------------
function ScenePlaza(beat: number) {
  const c: Pt[] = [
    [560, 200],
    [1040, 200],
    [1040, 680],
    [560, 680],
  ];
  const closed = beat >= 1;
  return (
    <>
      <StageSvg>
        <Rail a={c[0]} b={c[1]} kind="private" color={T(1).color} glow={beat >= 2} />
        <Rail a={c[1]} b={c[2]} kind="private" color={T(5).color} glow={beat >= 2} />
        <Rail a={c[2]} b={c[3]} kind="public" glow={beat >= 2} />
        <Rail a={c[3]} b={c[0]} kind={closed ? 'private' : 'candidate'} color={T(5).color} glow={!closed || beat >= 2} draw={beat === 1} />
        {c.map((p, i) => (
          <Station key={i} p={p} />
        ))}
      </StageSvg>
      <Spr x={800} y={440} w={330} h={280} className={closed ? 'rt-glow' : ''} z={10}>
        <img src={A('fountain-plaza.png')} alt="분수 광장" />
      </Spr>
      <div className={`jr-plaza-count${closed ? ' is-done' : ''}`} style={{ left: 1180, top: 330 }}>
        광장
        <b>
          <Counter value={closed ? 4 : 3} /> / 4
        </b>
        <small>{closed ? '2팀 참여 · 개방!' : '4번째 변이 남았어요'}</small>
      </div>
      <Train path={[c[3], c[0], c[1], c[2]]} at={beat >= 2 ? 3 : 0} no={1} z={60} />
      <Pop x={800} y={140} text="통행표 없이 무료 통과" tone="gold" show={beat === 2} size={38} delay={1} trigger="p2" />
      <Pop x={460} y={440} text="05호 마지막 변 건설" show={beat === 1} size={34} delay={0.8} trigger="p1" />
    </>
  );
}

// ---------------------------------------------------------------------------
// 8. 물음표 상자 · 비밀 미션
// ---------------------------------------------------------------------------
const BOX_TOTAL = MYSTERY_BOX_TABLE.reduce((s, r) => s + r.weight, 0);
function SceneSurprise(beat: number) {
  const S: Pt = [220, 380];
  const B: Pt = [620, 380];
  const D: Pt = [1020, 380];
  return (
    <>
      <StageSvg>
        <Rail a={S} b={B} kind="public" />
        <Rail a={B} b={D} kind="public" />
        <Station p={S} />
        <Station p={B} />
        <Station p={D} />
      </StageSvg>
      <Spr x={B[0]} y={beat >= 1 ? B[1] - 150 : B[1] - 70} w={110} h={110} className={beat === 0 ? 'rt-bob' : 'rt-glow'} z={30}>
        <span className="jr-box">
          <MysteryBoxIcon size={70} color="#78350F" />
        </span>
      </Spr>
      <Train path={[S, B, D]} at={beat >= 1 ? 2 : 0} no={1} z={50} />
      <div className={`jr-box-table${beat === 1 ? ' is-on' : ''}`} style={{ left: 160, top: 560 }}>
        {MYSTERY_BOX_TABLE.map((r) => (
          <span key={r.effect} className={r.effect === 'headwind' || r.effect === 'reroute' ? 'is-bad' : r.effect === 'dud' ? 'is-dud' : ''}>
            <b>{Math.round((r.weight / BOX_TOTAL) * 100)}%</b>
            {r.label}
          </span>
        ))}
      </div>
      <div className={`jr-mission${beat === 2 ? ' is-on' : ''}`} style={{ left: 1160, top: 150 }}>
        <span className="jr-mission-top">
          <LockIcon size={22} color="#fff" /> 비밀 미션 · 내 폰에만
        </span>
        <b>다리 수집가</b>
        <small>예: 다리를 여러 번 건너기</small>
        <strong>+{SECRET_MISSION_POINTS}점</strong>
      </div>
      <Tag x={620} y={120} tone="light" size={26}>
        선생님이 켠 판에서만 나와요
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 9. 이해 체크 (직접 누르기)
// ---------------------------------------------------------------------------
export interface CheckQuestion {
  id: string;
  question: string;
  options: string[];
  correctIdx: number;
  feedback: string;
}

const CheckQuiz: React.FC<{ questions: CheckQuestion[] }> = ({ questions }) => {
  const [picks, setPicks] = useState<Record<string, number>>({});
  const right = questions.filter((q) => picks[q.id] === q.correctIdx).length;
  return (
    <div className="jr-check">
      {questions.map((q, qi) => {
        const pick = picks[q.id];
        return (
          <div key={q.id} className="jr-check-card">
            <b>
              Q{qi + 1}. {q.question}
            </b>
            <div className="jr-check-opts">
              {q.options.map((o, oi) => (
                <button
                  key={o}
                  type="button"
                  className={pick === oi ? (oi === q.correctIdx ? 'is-ok' : 'is-no') : ''}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPicks((p) => ({ ...p, [q.id]: oi }));
                  }}
                >
                  {o}
                </button>
              ))}
            </div>
            {pick !== undefined && <p className={pick === q.correctIdx ? 'is-ok' : 'is-no'}>{pick === q.correctIdx ? q.feedback : '다시 골라 보세요.'}</p>}
          </div>
        );
      })}
      <div className={`jr-check-done${right === questions.length ? ' is-on' : ''}`}>
        <img src={A('trophy-train.png')} alt="" />
        {right === questions.length ? '규칙 완전 정복! 출발 준비 완료' : `${right} / ${questions.length} 정답`}
      </div>
    </div>
  );
};

export function buildJunctionScenes(questions: CheckQuestion[]): TheaterScene[] {
  return [
    {
      id: 'goal',
      chip: '목표',
      title: '가장 높은 점수를 모으면 우승해요',
      lines: [
        `목적지 역에 도착하면 +${DELIVERY_PTS}점. 가장 큰 점수예요.`,
        `내 색깔 선로로 다른 열차가 지나가면 +${TOLL_PTS}점이 쌓여요.`,
        `끝까지 남은 크레딧은 ${CREDIT_PER_PT}C마다 +1점, 최대 +${CREDIT_BONUS_MAX}점이 돼요.`,
        `선생님이 정한 라운드(기본 ${DEFAULT_TOTAL_ROUNDS}라운드)가 끝나면 점수가 가장 높은 열차가 우승해요.`,
      ],
      render: SceneGoal,
    },
    {
      id: 'round',
      chip: '라운드',
      title: '한 라운드는 4단계예요',
      lines: [
        `1단계 퀴즈 ${PHASE_DURATIONS_SEC.QUIZ}초. 3문항을 풀어 보상을 받아요.`,
        `2단계 협상·건설 ${PHASE_DURATIONS_SEC.NEGOTIATE}초. 선로를 짓고 통행표를 약속해요.`,
        `3단계 확정 ${PHASE_DURATIONS_SEC.FINALIZE}초. 갈 경로와 발행할 통행표 1장을 정해요.`,
        `4단계 동시 운행 ${PHASE_DURATIONS_SEC.RESOLVE}초. 모든 열차가 한꺼번에 달려요.`,
        '2인 1팀(페어)은 라운드마다 기관사와 역장을 번갈아 맡아요.',
        `짝이 ${OFFLINE_TAKEOVER_GRACE_MS / 1000}초 넘게 끊기면 내 화면에 대리 입력이 열려요.`,
      ],
      render: SceneRound,
    },
    {
      id: 'quiz',
      chip: '퀴즈 보상',
      title: '퀴즈를 맞히면 보상 사다리가 열려요',
      lines: [
        `혼자는 3문항, 페어는 두 사람이 3문항씩 풀어 합쳐서 세요. 처음 크레딧은 ${INITIAL_CREDITS}C예요.`,
        `혼자 1개(페어 합계 ${PAIR_TIER_NEED[0]}개)를 맞히면 티어 1. +1C 또는 다음 목적지 미리보기를 골라요.`,
        `혼자 2개(페어 합계 ${PAIR_TIER_NEED[1]}개)면 티어 2. +2C 또는 미리보기와 +1C를 골라요.`,
        `혼자 3개(페어 합계 ${PAIR_TIER_NEED[2]}개)면 티어 3. 건설이 겹쳐도 먼저 짓는 우선권을 받아요.`,
        '틀려도 감점은 없어요. 다음 단계는 모두 똑같이 참여해요.',
      ],
      render: SceneQuiz,
    },
    {
      id: 'dilemma',
      chip: '3칸 vs 5칸',
      title: '유료 다리 3칸 vs 무료 공용선 5칸',
      lines: [
        `열차는 한 라운드에 최대 ${MAX_ROUTE_STEPS}칸까지 달려요.`,
        `01호는 유료 다리 지름길(3칸)로 이번 라운드에 바로 도착해요. +${DELIVERY_PTS}점.`,
        `02호는 무료 공용선(5칸)을 골랐어요. ${MAX_ROUTE_STEPS}칸을 달리고 중간 역에 멈춰요.`,
        '02호는 다음 라운드에야 도착해요. 통행료 2C로 한 라운드를 산 셈이에요.',
      ],
      render: SceneDilemma,
    },
    {
      id: 'build',
      chip: '선로 건설',
      title: '점선 자리에 내 색깔 선로를 지어요',
      lines: [
        '노랗게 빛나는 점선이 내가 지을 수 있는 선로 자리예요.',
        '지은 선로는 내 팀 색깔로 바뀌어요. 이제 내 사유 선로예요.',
        '아직 아무도 짓지 않은 점선으로는 못 지나가요. 열차가 앞 역에서 기다려요.',
        '두 열차가 같은 자리를 지으면 우선권을 가진 열차가 이겨요. 밀린 열차는 정비 +1C.',
        '짓는 대신 정비를 고르면 크레딧 +1C를 받아요.',
      ],
      render: SceneBuild,
    },
    {
      id: 'negotiate',
      chip: '통행표',
      title: '남의 선로는 통행표가 있어야 건너요',
      lines: [
        '04호 선로를 건너려면 주인 04호가 발행한 통행표가 필요해요.',
        `01호는 2C, 02호는 1C를 제안했어요. 제안한 돈은 예약금으로 잠겨요(최대 ${MAX_OFFER_PRICE}C).`,
        '마감 때 주인은 통행표를 딱 1장만 발행해요. 04호는 01호를 골랐어요.',
        '표를 못 받은 02호의 예약금은 100% 돌아와요. 대신 다리 앞에서 멈춰요.',
        `01호가 다리를 건너 도착해요. 주인 04호는 2C와 기여 +${TOLL_PTS}점을 받아요.`,
        '전광판에는 통과·대기만 보여요. 실제 가격은 거래한 두 사람 폰에만 보여요.',
        '같은 상대와 2라운드 안에 다시 거래하면 기여 +1점은 쉬어요. 여러 친구와 거래하세요.',
      ],
      render: SceneNegotiate,
    },
    {
      id: 'plaza',
      chip: '분수 광장',
      title: '분수 광장 4변을 함께 닫으면 무료 개방',
      lines: [
        '분수 광장은 선로 4변으로 둘러싸인 곳이에요. 지금 3변이 닫혔어요.',
        '05호가 마지막 4번째 변을 지었어요. 2팀 이상이 함께 닫아야 열려요.',
        '참여한 팀은 다음 라운드부터 통행표 없이 무료로 지나가요. 마지막 라운드는 바로 열려요.',
      ],
      render: ScenePlaza,
    },
    {
      id: 'surprise',
      chip: '상자·미션',
      title: '물음표 상자와 비밀 미션',
      lines: [
        '선로 위 역에 물음표 상자가 놓여 있어요.',
        '열차가 상자가 있는 역을 지나가면 상자가 열려요. 좋은 결과와 나쁜 결과가 섞여 있어요.',
        `열차마다 비밀 미션 1장을 받아요. 내 폰에만 보이고, 달성하면 +${SECRET_MISSION_POINTS}점이에요.`,
      ],
      render: SceneSurprise,
    },
    {
      id: 'check',
      chip: '이해 체크',
      title: '3문항만 맞히면 규칙 완전 정복!',
      lines: ['방금 본 핵심 규칙 3가지를 골라 보세요.', '모두 맞히면 분기점 철도에 탈 준비 완료예요.'],
      render: () => <CheckQuiz questions={questions} />,
      interactive: true,
    },
  ];
}
