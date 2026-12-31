// ============================================================================
// 컬러 아틀라스 규칙 극장 장면 (전체 화면 연출)
// - 실제 게임 에셋(나노바나나 PNG)으로 섬·본부·행동을 움직여 규칙을 보여 준다.
// - 숫자는 모두 엔진 상수에서 가져온다. 규칙이 바뀌면 장면 숫자도 같이 바뀐다.
// ============================================================================
import { BAG_SIZE, DEVICE_REWARD, TOOLS, TOOL_ORDER } from '../../../games/color-atlas/engine/toolbag.js';
import React from 'react';
import {
  BOUNTY_CAPITAL,
  BOUNTY_TILE,
  COMBO_BONUS,
  DIPLOMACY_FROM_ROUND,
  DRONE_MAX_PER_ROUND,
  DRONE_MS,
  DRONE_REWARD,
  MAX_ROUNDS,
  MISSIONS,
  PHASE_SECONDS,
  QUIZ_REWARD,
  UNDERDOG_FROM_ROUND,
  WRONG_COOLDOWN_MS,
  SPREAD_COST,
} from '../../../games/color-atlas/engine/atlasGame.js';
import {
  COOP_BONUS,
  ENCIRCLE_BONUS_PER_TILE,
  INK_TRAP_COST,
  LIGHTNING_QUIZ_BONUS,
  MIN_INVEST_BY_TERRAIN,
  PAINT_CARRYOVER_CAP,
  SHIELD_COST,
  calculateLandmarkRouteBonus,
} from '../../../games/color-atlas/engine/boardResolver.js';
import { TEAM_PALETTES, TERRAIN_META } from '../../../games/color-atlas/shared/themeTokens.js';
import { atlasAsset, emblemAsset, hqAsset, svgFallback, terrainAsset } from './atlasAssets.js';
import { Counter, Pop, Spr, StageSvg, Tag, type TheaterScene } from '../rules-theater/RulesTheater.js';
import { BIT_POINTS, METEOR_ROUND, STAR_POINTS } from '../../../games/color-atlas/engine/meteor.js';
import { MeteorIcon } from './Meteor.js';
import './atlas-rules.css';
import { BoltIcon, ChatIcon, CoinIcon, DroneIcon, EyeOffIcon, GiftIcon, LockIcon, MysteryBoxIcon, TargetIcon } from '../icons/GameIcons.js';

const TEAM = Object.fromEntries(TEAM_PALETTES.map((t) => [t.id, t])) as Record<string, (typeof TEAM_PALETTES)[number]>;
type Terrain = 'MEADOW' | 'CRYSTAL' | 'LANDMARK' | 'CAPITAL' | 'HARBOR' | 'FOG_RUINS' | 'BASE';
const pts = (t: Terrain) => TERRAIN_META[t].points;

/** 랜드마크 노선 보너스: 엔진 함수에 랜드마크 n곳이 이어진 줄을 넣어 값을 얻는다. */
function routeBonus(n: number): number {
  const tiles = new Map<string, { key: string; q: number; r: number; terrain: string; ownerTeamId: string }>();
  for (let i = 0; i < n; i += 1) tiles.set(`${i},0`, { key: `${i},0`, q: i, r: 0, terrain: 'LANDMARK', ownerTeamId: 'x' });
  return calculateLandmarkRouteBonus(tiles, 'x').totalBonus;
}
const ROUTE2 = routeBonus(2);
const ROUTE3 = routeBonus(3);
const ROUTE4 = routeBonus(4);

const GROUND: Record<Terrain, string> = {
  MEADOW: '#A7DB7A',
  CRYSTAL: '#DCE6F2',
  LANDMARK: '#EAD7B2',
  CAPITAL: '#F3E2A9',
  HARBOR: '#9ED7E6',
  FOG_RUINS: '#CBD5E1',
  BASE: '#E2E8F0',
};
const GROUND_SIDE: Record<Terrain, string> = {
  MEADOW: '#6FAE4A',
  CRYSTAL: '#94A3B8',
  LANDMARK: '#B08D57',
  CAPITAL: '#C9A23A',
  HARBOR: '#4BA3BD',
  FOG_RUINS: '#8391A6',
  BASE: '#94A3B8',
};

const S3 = Math.sqrt(3);
const hexPts = (r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
const axial = (q: number, r: number, s: number, cx: number, cy: number) => ({ x: cx + s * S3 * (q + r / 2), y: cy + s * 1.5 * r });

interface HexProps {
  x: number;
  y: number;
  s: number;
  terrain: Terrain;
  team?: string | null;
  img?: string | null;
  show?: boolean;
  scale?: number;
  dim?: boolean;
  ring?: 'target' | 'glow' | 'flip' | null;
  z?: number;
  delay?: number;
  className?: string;
  children?: React.ReactNode;
}

/** 두께가 있는 육각 땅 한 칸 */
const Hex: React.FC<HexProps> = ({ x, y, s, terrain, team, img, show = true, scale = 1, dim, ring, z, delay, className = '', children }) => {
  const t = team ? TEAM[team] : null;
  const top = t ? t.main : GROUND[terrain];
  const side = t ? t.border : GROUND_SIDE[terrain];
  const art = img === undefined ? (terrain === 'BASE' ? (team ? hqAsset(team) : null) : terrainAsset(terrain)) : img;
  const w = s * 2.2;
  return (
    <Spr x={x} y={y} w={w} h={w} show={show} scale={scale} z={z ?? Math.round(y / 20)} delay={delay} className={`ca-hex ${dim ? 'is-dim' : ''} ${className}`}>
      <svg viewBox={`${-w / 2} ${-w / 2} ${w} ${w}`} width={w} height={w} style={{ overflow: 'visible' }}>
        <polygon points={hexPts(s - 2)} transform={`translate(0 ${s * 0.16})`} style={{ fill: side }} />
        <polygon
          points={hexPts(s - 2)}
          style={{ fill: top }}
          stroke={ring === 'flip' ? '#0F172A' : 'rgba(255,255,255,.9)'}
          strokeWidth={ring === 'flip' ? 6 : 3}
          strokeDasharray={ring === 'flip' ? '12 8' : undefined}
        />
        {ring === 'target' && <polygon className="ca-target" points={hexPts(s - 8)} fill="none" stroke="#FACC15" strokeWidth={7} strokeDasharray="16 10" />}
        {ring === 'glow' && <polygon className="ca-glow-ring" points={hexPts(s + 4)} fill="none" stroke="#FDE047" strokeWidth={9} />}
        {art && <image href={art} x={-s * 0.82} y={-s * 1.02} width={s * 1.64} height={s * 1.64} onError={svgFallback} />}
      </svg>
      {children}
    </Spr>
  );
};

const Img: React.FC<{ src: string; alt?: string }> = ({ src, alt = '' }) => <img src={src} alt={alt} onError={svgFallback} />;

/** 보물 상자: 새 에셋(item-treasure.png)이 있으면 그것을, 없으면 아이콘을 쓴다. */
const CHEST_URL = `${import.meta.env.BASE_URL}color-atlas/assets/v2/item-treasure.png`;
const Chest: React.FC = () => {
  const [ok, setOk] = React.useState(true);
  return ok ? (
    <img src={CHEST_URL} alt="보물 상자" onError={() => setOk(false)} />
  ) : (
    <span className="ca-chest-fallback">
      <MysteryBoxIcon size={64} color="#78350F" />
    </span>
  );
};

// ---------------------------------------------------------------------------
// 1. 목표: 섬을 우리 팀 색으로
// ---------------------------------------------------------------------------
const ISLAND: Array<[number, number, Terrain, string?]> = [
  [0, 0, 'CAPITAL'],
  [1, 0, 'MEADOW'],
  [1, -1, 'CRYSTAL'],
  [0, -1, 'MEADOW'],
  [-1, 0, 'LANDMARK'],
  [-1, 1, 'MEADOW'],
  [0, 1, 'FOG_RUINS'],
  [2, -2, 'BASE', 'cobalt'],
  [2, -1, 'MEADOW'],
  [2, 0, 'HARBOR'],
  [1, 1, 'MEADOW'],
  [0, 2, 'BASE', 'gold'],
  [-1, 2, 'LANDMARK'],
  [-2, 2, 'HARBOR'],
  [-2, 1, 'MEADOW'],
  [-2, 0, 'BASE', 'coral'],
  [-1, -1, 'MEADOW'],
  [0, -2, 'HARBOR'],
  [1, -2, 'CRYSTAL'],
];
const PAINT_1: Record<string, string> = { '-2,1': 'coral', '-1,0': 'coral', '1,-2': 'cobalt', '2,-1': 'cobalt', '1,1': 'gold', '-1,2': 'gold' };
const PAINT_2: Record<string, string> = { ...PAINT_1, '-1,-1': 'coral', '-1,1': 'coral', '1,-1': 'cobalt', '0,-2': 'cobalt', '0,1': 'gold', '2,0': 'gold', '-2,2': 'gold' };

function ownerAt(key: string, base: string | undefined, beat: number): string | null {
  if (base) return base;
  if (beat >= 4) return null;
  if (beat >= 2) return PAINT_2[key] ?? null;
  if (beat >= 1) return PAINT_1[key] ?? null;
  return null;
}
function teamScore(team: string, beat: number): number {
  return ISLAND.reduce((sum, [q, r, terrain, base]) => (ownerAt(`${q},${r}`, base, beat) === team ? sum + pts(terrain) : sum), 0);
}

function SceneGoal(beat: number) {
  const s = 74;
  const cx = 600;
  const cy = 460;
  const teams = ['coral', 'cobalt', 'gold'];
  const scores = teams.map((t) => teamScore(t, Math.min(beat, 3)));
  const best = Math.max(...scores);
  return (
    <>
      <Spr x={cx} y={cy + 30} w={820} h={760} className="ca-ocean" z={0}>
        <Img src={atlasAsset('board-ocean')} />
      </Spr>
      {ISLAND.map(([q, r, terrain, base], i) => {
        // 4박자: 판마다 섞인다 → 모든 땅이 120° 돌아간 자리로 이동
        const [qq, rr] = beat >= 4 ? [-q - r, q] : [q, r];
        const p = axial(qq, rr, s, cx, cy);
        const key = `${q},${r}`;
        const owner = ownerAt(key, base, beat);
        return (
          <Hex
            key={key}
            x={p.x}
            y={p.y}
            s={s}
            terrain={terrain}
            team={owner}
            delay={beat === 0 ? i * 0.03 : beat >= 4 ? i * 0.02 : 0}
            className={base && beat === 0 ? 'rt-drop' : ''}
          />
        );
      })}
      {beat >= 1 && beat < 3 && (
        <>
          <Tag x={1290} y={745} tone="light" size={25}>점령한 땅의 점수를 더해요</Tag>
        </>
      )}
      {/* 오른쪽 팀 점수판 */}
      <div className="ca-board-panel" style={{ left: 1110, top: 150 }}>
        <div className="ca-round">
          <span>라운드</span>
          <b>
            <Counter value={beat >= 2 ? MAX_ROUNDS : 1} />
          </b>
          <em>/ {MAX_ROUNDS}</em>
        </div>
        {teams.map((t, i) => (
          <div key={t} className={`ca-team-row${beat === 3 && scores[i] === best ? ' is-win' : ''}`} style={{ ['--team' as string]: TEAM[t].main }}>
            <img src={emblemAsset(t)} alt="" onError={svgFallback} />
            <span>{TEAM[t].name}</span>
            <b>
              <Counter value={scores[i]} />점
            </b>
          </div>
        ))}
      </div>
      <Spr x={1290} y={beat === 3 ? 700 : 820} w={220} h={220} show={beat === 3} className="rt-bob" z={50}>
        <Img src={atlasAsset('ui-trophy')} alt="우승 트로피" />
      </Spr>
      <Tag x={1290} y={620} show={beat === 0} tone="light" size={32}>
        3~5팀 · 본부 1칸에서 출발
      </Tag>
      <Tag x={600} y={70} show={beat === 4} tone="dark" size={32}>
        새 판 = 새 지도
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 2. 땅마다 점수
// ---------------------------------------------------------------------------
const GALLERY: Array<{ t: Terrain; note: string }> = [
  { t: 'MEADOW', note: '가장 흔한 땅' },
  { t: 'HARBOR', note: '바닷가 땅' },
  { t: 'FOG_RUINS', note: '안개 속 유적' },
  { t: 'LANDMARK', note: '2곳 이으면 노선 보너스' },
  { t: 'CRYSTAL', note: `다음 라운드 물감 +${TERRAIN_META.CRYSTAL.crystalBonus}` },
  { t: 'CAPITAL', note: `마지막 라운드 ${TERRAIN_META.CAPITAL.feverPoints}점` },
  { t: 'BASE', note: '빼앗을 수 없음' },
];
const MAX_PTS = Math.max(...GALLERY.map((g) => pts(g.t)));

function SceneTerrain(beat: number) {
  const all = beat >= GALLERY.length;
  return (
    <>
      {GALLERY.map((g, i) => {
        const x = 170 + i * 210;
        const on = all || i === beat;
        const seen = all || i <= beat;
        const min = g.t === 'BASE' ? null : MIN_INVEST_BY_TERRAIN[g.t];
        const p = pts(g.t);
        return (
          <React.Fragment key={g.t}>
            <Hex
              x={on && !all ? 800 : x}
              y={on && !all ? 402 : all ? 220 : 120}
              s={on && !all ? 128 : 65}
              terrain={g.t}
              team={g.t === 'BASE' ? 'coral' : null}
              dim={!seen}
              ring={on && !all ? 'glow' : null}
              z={on ? 30 : 5}
            />
            {/* 작은 줄: 지나간 땅은 점수를 단다 */}
            {!all && seen && i !== beat && <Tag x={x} y={223} tone="light" size={26}>{p}점</Tag>}
            {all && (
              <>
                <div className="ca-bar" style={{ left: x - 50, top: 820 - (p / MAX_PTS) * 320, height: (p / MAX_PTS) * 320, ['--d' as string]: `${i * 0.08}s` }}>
                  <b>{p}점</b>
                </div>
                <div className="ca-bar-label" style={{ left: x, top: 305 }}>
                  {TERRAIN_META[g.t].label}
                  {min !== null ? <em>최소 물감 {min}</em> : <em className="is-lock">공격 불가</em>}
                </div>
              </>
            )}
          </React.Fragment>
        );
      })}
      {!all && (
        <>
          <div className="ca-terrain-card" key={`card-${beat}`}>
            <h3>{TERRAIN_META[GALLERY[beat].t].label}</h3>
            <div className="ca-terrain-stats">
              <span className="is-pts">
                <small>땅 점수</small>
                <b>{pts(GALLERY[beat].t)}점</b>
              </span>
              <span className="is-paint">
                <small>최소 물감</small>
                <b>{GALLERY[beat].t === 'BASE' ? '—' : MIN_INVEST_BY_TERRAIN[GALLERY[beat].t]}</b>
              </span>
            </div>
            <p>{GALLERY[beat].note}</p>
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// 3. 한 라운드 4단계
// ---------------------------------------------------------------------------
const PHASES = [
  { id: 'CHARGE', name: '퀴즈 충전', img: atlasAsset('ui-paint'), sub: '문제를 풀어 물감 모으기' },
  { id: 'DEPLOY', name: '비밀 출격', img: atlasAsset('action-capture'), sub: '땅 → 행동 → 물감 고르기' },
  { id: 'LIGHTNING', name: '번개 퀴즈', img: null, sub: '부딪힌 땅만 열려요' },
  { id: 'REVEAL', name: '리빌', img: atlasAsset('ui-trophy'), sub: '모든 출격을 한꺼번에 판정' },
] as const;

function SceneRound(beat: number) {
  const active = Math.min(beat, 3);
  const carry = beat >= 4;
  return (
    <>
      <StageSvg>
        <line x1={230} y1={430} x2={1370} y2={430} stroke="rgba(15,23,42,.15)" strokeWidth={14} strokeLinecap="round" />
        <line x1={230} y1={430} x2={230 + (1140 * active) / 3} y2={430} stroke="#0EA5E9" strokeWidth={14} strokeLinecap="round" />
      </StageSvg>
      {PHASES.map((p, i) => {
        const x = 230 + i * 380;
        const on = i === active && !carry;
        return (
          <React.Fragment key={p.id}>
            <Spr x={x} y={on ? 400 : 430} w={300} h={360} scale={on ? 1.08 : 0.92} z={on ? 20 : 5} className={`ca-phase${on ? ' is-on' : ''}${i < active || carry ? ' is-done' : ''}`}>
              <span className="ca-phase-no">{i + 1}</span>
              <div className="ca-phase-art">{p.img ? <Img src={p.img} /> : <BoltIcon size={110} color="#F59E0B" />}</div>
              <b>{p.name}</b>
              <small>{p.sub}</small>
              <em>{PHASE_SECONDS[p.id]}초</em>
            </Spr>
          </React.Fragment>
        );
      })}
      <Spr x={230 + active * 380} y={carry ? -100 : 170} w={90} h={90} z={30} show={!carry}>
        <Img src={atlasAsset('ui-paint')} />
      </Spr>
      {/* 4박자: 남은 물감 넘기기 */}
      <Spr x={800} y={770} w={760} h={190} show={carry} className="ca-carry">
        <div className="ca-carry-jar">
          <Img src={atlasAsset('ui-paint')} />
          <b>
            <Counter value={carry ? PAINT_CARRYOVER_CAP : 42} />
          </b>
        </div>
        <div className="ca-carry-text">
          <b>다음 라운드로</b>
          <span>최대 {PAINT_CARRYOVER_CAP}까지</span>
        </div>
      </Spr>
      <Pop x={1080} y={690} text={`넘친 ${42 - PAINT_CARRYOVER_CAP} 사라짐`} tone="loss" show={carry} size={36} trigger="carry" />
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. 퀴즈 충전
// ---------------------------------------------------------------------------
function SceneCharge(beat: number) {
  const paint = [0, QUIZ_REWARD.hard, QUIZ_REWARD.hard + QUIZ_REWARD.medium + COMBO_BONUS, QUIZ_REWARD.hard + QUIZ_REWARD.medium + COMBO_BONUS, QUIZ_REWARD.hard + QUIZ_REWARD.medium + COMBO_BONUS + DRONE_REWARD][Math.min(beat, 4)];
  const picked = beat === 1 ? 'hard' : beat === 2 ? 'medium' : beat === 3 ? 'easy' : null;
  const result = beat === 1 || beat === 2 ? 'ok' : beat === 3 ? 'no' : null;
  const levels = [
    { id: 'easy', label: '쉬움', r: QUIZ_REWARD.easy },
    { id: 'medium', label: '보통', r: QUIZ_REWARD.medium },
    { id: 'hard', label: '어려움', r: QUIZ_REWARD.hard },
  ] as const;
  const meterMax = 80;
  return (
    <>
      {/* 학생 폰 */}
      <div className="ca-phone" style={{ left: 330, top: 90 }}>
        <div className="ca-phone-head">퀴즈 충전 · 난이도 고르기</div>
        {levels.map((l) => (
          <div key={l.id} className={`ca-level${picked === l.id ? ' is-picked' : ''}${picked === l.id && result ? ` is-${result}` : ''}`}>
            <span>{l.label}</span>
            <b>+{l.r}</b>
            {picked === l.id && result === 'ok' && <i className="ca-stamp is-ok">정답</i>}
            {picked === l.id && result === 'no' && <i className="ca-stamp is-no">오답</i>}
          </div>
        ))}
        {beat === 3 && (
          <div className="ca-cooldown">
            <span className="ca-cooldown-ring" />
            {WRONG_COOLDOWN_MS / 1000}초 쉬고 다시
          </div>
        )}
        {beat === 4 && (
          <div className="ca-drone-btn">
            <DroneIcon size={34} color="#0D9488" /> 보급 드론 보내기 <em>{DRONE_MAX_PER_ROUND}번까지</em>
          </div>
        )}
      </div>
      {/* 날아가는 물감 */}
      <Spr x={beat === 1 || beat === 2 ? 1150 : 700} y={beat === 1 || beat === 2 ? 470 : 380} w={110} h={110} show={beat === 1 || beat === 2} z={30} key={`fly-${beat}`} className="ca-fly">
        <Img src={atlasAsset('ui-paint')} />
      </Spr>
      {/* 팀 물감 통 */}
      <div className="ca-meter" style={{ left: 1080, top: 140 }}>
        <span className="ca-meter-label">내 물감</span>
        <div className="ca-meter-tube">
          <i style={{ height: `${(paint / meterMax) * 100}%` }} />
        </div>
        <b>
          <Counter value={paint} />
        </b>
      </div>
      <Pop x={1400} y={330} text={`+${QUIZ_REWARD.hard}`} show={beat === 1} size={56} trigger="c1" />
      <Pop x={1400} y={280} text={`+${QUIZ_REWARD.medium}`} show={beat === 2} size={50} trigger="c2a" />
      <Pop x={1420} y={380} text={`연속 정답 +${COMBO_BONUS}`} tone="gold" show={beat === 2} size={42} delay={0.5} trigger="c2b" />
      <Pop x={1400} y={330} text="물감 그대로" tone="info" show={beat === 3} size={40} trigger="c3" />
      <Spr x={beat === 4 ? 1400 : -150} y={beat === 4 ? 160 : 120} w={150} h={150} dur={1.6} z={40} className="ca-drone">
        <DroneIcon size={150} color="#0D9488" />
      </Spr>
      <Pop x={1400} y={290} text={`드론 +${DRONE_REWARD}`} show={beat === 4} size={50} delay={1.2} trigger="c4" />
      <Tag x={800} y={830} tone="light" size={28} show={beat === 4}>
        드론은 {DRONE_MS / 1000}초 기다리면 도착해요
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 5. 비밀 출격
// ---------------------------------------------------------------------------
const DEPLOY_MAP: Array<[number, number, Terrain, string?]> = [
  [-1, 0, 'BASE', 'coral'],
  [-1, 1, 'MEADOW', 'coral'],
  [0, 0, 'MEADOW', 'coral'],
  [0, -1, 'LANDMARK'],
  [1, -1, 'CRYSTAL'],
  [1, 0, 'MEADOW'],
  [0, 1, 'HARBOR'],
  [-1, -1, 'MEADOW'],
  [-2, 1, 'FOG_RUINS'],
  [1, 1, 'MEADOW'],
  [2, -1, 'MEADOW', 'cobalt'],
  [2, 0, 'BASE', 'cobalt'],
  [2, -2, 'MEADOW'],
  [-2, 2, 'MEADOW'],
];
const NEIGHBORS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];
const coralKeys = new Set(DEPLOY_MAP.filter((d) => d[3] === 'coral').map((d) => `${d[0]},${d[1]}`));
const isTarget = (q: number, r: number) => NEIGHBORS.some(([dq, dr]) => coralKeys.has(`${q + dq},${r + dr}`));

function SceneDeploy(beat: number) {
  const s = 96;
  const cx = 520;
  const cy = 490;
  const P = (q: number, r: number) => axial(q, r, s, cx, cy);
  const crystal = P(1, -1);
  const home = P(0, 0);
  const trap = P(1, 0);
  const spread = P(0, -1);
  const step = beat === 0 ? 0 : beat <= 2 ? 1 : beat <= 4 ? 1 : 2;
  return (
    <>
      {DEPLOY_MAP.map(([q, r, terrain, team]) => {
        const p = P(q, r);
        const key = `${q},${r}`;
        const target = !team && isTarget(q, r) && beat === 0;
        return <Hex key={key} x={p.x} y={p.y} s={s} terrain={terrain} team={team} ring={target ? 'target' : null} />;
      })}
      {/* 점령 */}
      <Spr x={crystal.x - 30} y={beat >= 1 ? crystal.y - 60 : -100} w={120} h={120} show={beat >= 1} z={60} className="ca-token">
        <Img src={atlasAsset('action-capture')} />
      </Spr>
      <Tag x={crystal.x - 30} y={crystal.y + 50} tone="dark" size={26} show={beat === 1}>
        25 ≥ 최소 {MIN_INVEST_BY_TERRAIN.CRYSTAL}
      </Tag>
      <Spr x={crystal.x + 50} y={beat >= 2 ? crystal.y - 40 : -100} w={100} h={100} show={beat >= 2} z={61} className="ca-token">
        <Img src={atlasAsset('action-capture')} />
      </Spr>
      <Pop x={crystal.x + 10} y={crystal.y - 150} text={`25 + 15 + 협동 ${COOP_BONUS} = ${25 + 15 + COOP_BONUS}`} show={beat === 2} size={36} trigger="coop" />
      {/* 번짐 */}
      <Spr x={spread.x} y={beat >= 6 ? spread.y - 30 : crystal.y - 60} w={110} h={110} show={beat >= 6} z={64} className="ca-token">
        <Img src={atlasAsset('action-capture')} />
      </Spr>
      <Pop x={spread.x} y={spread.y - 120} text={`번짐 물감 -${SPREAD_COST}`} tone="loss" show={beat === 6} size={34} trigger="spread" />
      {/* 방어 코팅 */}
      <Spr x={home.x} y={home.y - 20} w={130} h={130} show={beat >= 3} z={62} className="ca-token">
        <Img src={atlasAsset('action-shield')} />
      </Spr>
      <Pop x={home.x} y={home.y - 110} text={`물감 -${SHIELD_COST}`} tone="loss" show={beat === 3} size={34} trigger="shield" />
      {/* 먹물 함정 */}
      <Spr x={trap.x} y={trap.y - 20} w={120} h={120} show={beat >= 4} z={63} className="ca-token is-ghost">
        <Img src={atlasAsset('action-ink-trap')} />
      </Spr>
      <Pop x={trap.x} y={trap.y - 110} text={`물감 -${INK_TRAP_COST}`} tone="loss" show={beat === 4} size={34} trigger="trap" />
      <Tag x={trap.x + 10} y={trap.y + 70} tone="light" size={24} show={beat === 4}>
        <EyeOffIcon size={20} /> 우리 팀만 보여요
      </Tag>
      {/* 다른 팀 출격은 안 보인다 */}
      <div className={`ca-fog${beat >= 5 ? ' is-on' : ''}`} style={{ left: 750, top: 110, width: 360, height: 700 }}>
        <span>?</span>
        <span>?</span>
      </div>
      {/* 오른쪽 폰: 출격 3단계 */}
      <div className="ca-phone is-slim" style={{ left: 1170, top: 120 }}>
        <div className="ca-phone-head">비밀 출격 {PHASE_SECONDS.DEPLOY}초</div>
        {['땅 고르기', '행동 고르기', '물감 걸기'].map((l, i) => (
          <div key={l} className={`ca-step${i === step ? ' is-on' : ''}${i < step ? ' is-done' : ''}`}>
            <span>{i + 1}</span>
            {l}
          </div>
        ))}
        <div className="ca-acts">
          <div className={beat === 1 || beat === 2 ? 'is-on' : ''}>
            <Img src={atlasAsset('action-capture')} />
            점령
          </div>
          <div className={beat === 3 ? 'is-on' : ''}>
            <Img src={atlasAsset('action-shield')} />
            방어 {SHIELD_COST}
          </div>
          <div className={beat === 4 ? 'is-on' : ''}>
            <Img src={atlasAsset('action-ink-trap')} />
            함정 {INK_TRAP_COST}
          </div>
        </div>
        <div className={`ca-confirm${beat >= 5 ? ' is-on' : ''}`}>
          <LockIcon size={22} color="#fff" /> 출격 확정
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 6. 부딪히면?
// ---------------------------------------------------------------------------
function SceneClash(beat: number) {
  const coralPow = beat >= 1 ? 30 + COOP_BONUS : 30;
  const cobaltPow = 25 + (beat >= 2 && beat < 4 ? LIGHTNING_QUIZ_BONUS : 0) + (beat >= 4 ? 15 : 0);
  const coral = beat >= 4 ? 40 : coralPow;
  const cobalt = beat >= 4 ? 40 : cobaltPow;
  const tileTeam = beat === 3 || beat === 4 ? 'cobalt' : beat === 5 ? 'coral' : null;
  const max = 60;
  const bar = (v: number) => `${(v / max) * 100}%`;
  return (
    <>
      <Hex x={800} y={360} s={150} terrain="CRYSTAL" team={tileTeam} className={beat === 3 ? 'rt-drop' : ''} z={10} />
      <Spr x={beat >= 0 ? 520 : 200} y={330} w={190} h={190} className={beat === 3 || beat === 4 ? 'ca-lose' : ''} z={20}>
        <Img src={emblemAsset('coral')} alt="코랄 파이어" />
      </Spr>
      <Spr x={1080} y={330} w={190} h={190} z={20} className={beat === 4 ? 'ca-hold' : beat === 5 ? 'ca-lose' : ''}>
        <Img src={emblemAsset('cobalt')} alt="코발트 웨이브" />
      </Spr>
      <div className="ca-spark" style={{ left: 800, top: 170 }} key={`spark-${beat}`}>
        {beat === 0 ? '쾅!' : ''}
      </div>
      <Spr x={1080} y={160} w={120} h={120} show={beat === 2} className="rt-glow" z={30}>
        <BoltIcon size={120} color="#F59E0B" />
      </Spr>
      <Pop x={1200} y={200} text={`번개 퀴즈 정답 +${LIGHTNING_QUIZ_BONUS}`} tone="gold" show={beat === 2} size={34} trigger="lq" />
      {/* 전투력 막대 */}
      <div className="ca-bars" style={{ left: 260, top: 600 }}>
        <div className="ca-bars-formula">
          전투력 = <b>건 물감</b> + <b>협동 +{COOP_BONUS}</b> + <b>번개 퀴즈 +{LIGHTNING_QUIZ_BONUS}</b>
        </div>
        {[
          { t: 'coral', v: coral, parts: beat >= 4 ? [[40, '물감']] : [[30, '물감'], ...(beat >= 1 ? [[COOP_BONUS, '협동']] : [])] },
          { t: 'cobalt', v: cobalt, parts: beat === 4 ? [[40, '주인 수비']] : beat >= 5 ? [[40, '물감']] : [[25, '물감'], ...(beat >= 2 ? [[LIGHTNING_QUIZ_BONUS, '번개']] : [])] },
        ].map((row) => (
          <div key={row.t} className="ca-bar-row" style={{ ['--team' as string]: TEAM[row.t].main }}>
            <span className="ca-bar-name">{TEAM[row.t].name}</span>
            <span className="ca-bar-track">
              {(row.parts as Array<[number, string]>).map(([v, l], i) => (
                <i key={`${l}-${i}`} className={i > 0 ? 'is-bonus' : ''} style={{ width: bar(v) }}>
                  {l} {v}
                </i>
              ))}
            </span>
            <b>
              <Counter value={row.v} />
            </b>
          </div>
        ))}
      </div>
      <Pop x={800} y={130} text={`${cobalt} > ${coral} 코발트 승리`} tone="info" show={beat === 3} size={40} trigger="win" />
      <Pop x={800} y={130} text="40 = 40 · 동점 안에 주인 코발트 → 주인이 지켜요" tone="gold" show={beat === 4} size={36} trigger="tie" />
      <Pop x={800} y={130} text="빈 땅에서 40 = 40 · 지난 순위가 낮은 코랄이 차지" tone="gold" show={beat === 5} size={36} trigger="tie2" />
      <Tag x={520} y={470} tone="light" size={24} show={beat === 5}>지난 라운드 3등</Tag>
      <Tag x={1080} y={470} tone="light" size={24} show={beat === 5}>지난 라운드 1등</Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 7. 리빌: 방어 코팅 · 먹물 함정 · 보물 상자
// ---------------------------------------------------------------------------
function SceneReveal(beat: number) {
  const cols = [300, 800, 1300];
  return (
    <>
      {/* 방어 */}
      <Hex x={cols[0]} y={430} s={120} terrain="MEADOW" team="cobalt" dim={beat !== 0} z={5} />
      <Spr x={cols[0]} y={400} w={150} h={150} z={20} className={beat !== 0 ? 'is-dim' : ''}>
        <Img src={atlasAsset('action-shield')} />
      </Spr>
      <Spr x={beat === 0 ? cols[0] - 60 : cols[0] - 170} y={beat === 0 ? 270 : 200} w={130} h={130} z={30} className={beat === 0 ? 'ca-bounce' : 'is-dim'} key={`b0-${beat}`}>
        <Img src={emblemAsset('coral')} />
      </Spr>
      <Pop x={cols[0]} y={210} text="막힘!" tone="block" show={beat === 0} size={48} delay={0.6} trigger="blk" />
      <Tag x={cols[0]} y={640} tone="light" size={28}>
        방어 코팅
      </Tag>
      {/* 함정 */}
      <Hex x={cols[1]} y={430} s={120} terrain="MEADOW" dim={beat !== 1} z={5} />
      <Spr x={cols[1]} y={410} w={150} h={150} show={beat >= 1} z={20} className={beat === 1 ? 'ca-splat' : 'is-dim'}>
        <Img src={atlasAsset('action-ink-trap')} />
      </Spr>
      <Spr x={beat === 1 ? cols[1] + 40 : cols[1] + 170} y={beat === 1 ? 320 : 200} w={130} h={130} z={30} className={beat !== 1 ? 'is-dim' : 'ca-inked'}>
        <Img src={emblemAsset('violet')} />
      </Spr>
      <Pop x={cols[1]} y={220} text="실패" tone="block" show={beat === 1} size={44} delay={0.5} trigger="fail" />
      <Pop x={cols[1] + 150} y={300} text="건 물감 30 → -15 더" tone="loss" show={beat === 1} size={30} delay={0.9} trigger="lose" />
      <Tag x={cols[1]} y={640} tone="light" size={28}>
        먹물 함정
      </Tag>
      {/* 보물 상자 */}
      <Hex x={cols[2]} y={430} s={120} terrain="MEADOW" team={beat >= 2 ? 'gold' : null} dim={beat !== 2} z={5} />
      <Spr x={cols[2] + 10} y={beat >= 2 ? 300 : 380} w={140} h={140} z={20} className={beat === 2 ? 'rt-glow' : 'is-dim rt-bob'}>
        <Chest />
      </Spr>
      <Spr x={cols[2] - 150} y={250} w={120} h={120} z={30} show={beat >= 2}>
        <Img src={emblemAsset('gold')} />
      </Spr>
      <Tag x={cols[2]} y={640} tone="light" size={28}>
        보물 상자
      </Tag>
      <div className={`ca-chest-odds${beat === 2 ? ' is-on' : ''}`} style={{ left: 300, top: 700 }}>
        {TOOL_ORDER.map((k) => (
          <span key={k}>
            <b>{TOOLS[k].verb}</b>
            {TOOLS[k].name}
          </span>
        ))}
      </div>
      {beat !== 2 && (
        <div className="ca-reveal-note" style={{ left: 200, top: 720 }}>
          {beat === 0 ? `막으면 놓은 학생이 다음 라운드에 물감 +${DEVICE_REWARD}` : '아무도 오지 않으면 한 번 팀 가방으로 돌아와요'}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// 8. 점수 계산
// ---------------------------------------------------------------------------
const SCORE_TILES: Array<[number, number, Terrain]> = [
  [0, 0, 'CRYSTAL'],
  [1, 0, 'MEADOW'],
  [-1, 1, 'LANDMARK'],
  [1, -1, 'HARBOR'],
  [2, -1, 'LANDMARK'],
];
const LAND_SUM = SCORE_TILES.reduce((s, t) => s + pts(t[2]), 0);

function SceneScore(beat: number) {
  const s = 92;
  const cx = 560;
  const cy = 450;
  const P = (q: number, r: number) => axial(q, r, s, cx, cy);
  const showCluster = beat <= 1;
  const showRing = beat === 2;
  const showCapital = beat === 3;
  const total = [LAND_SUM, LAND_SUM + ROUTE2, LAND_SUM + ROUTE2 + ENCIRCLE_BONUS_PER_TILE + pts('MEADOW'), LAND_SUM + ROUTE2 + ENCIRCLE_BONUS_PER_TILE + pts('MEADOW') + TERRAIN_META.CAPITAL.feverPoints][Math.min(beat, 3)];
  const ring = NEIGHBORS.map(([q, r]) => P(q, r));
  const lm1 = P(-1, 1);
  const lm2 = P(2, -1);
  return (
    <>
      {SCORE_TILES.map(([q, r, terrain], i) => {
        const p = P(q, r);
        return (
          <React.Fragment key={`${q},${r}`}>
            <Hex x={p.x} y={p.y} s={s} terrain={terrain} team="gold" show={showCluster} ring={beat === 1 && terrain === 'LANDMARK' ? 'glow' : null} />
            {beat === 0 && (
              <div className="ca-score-chip" style={{ left: 90 + i * 190, animationDelay: `${i * 0.28}s` }}>
                {TERRAIN_META[terrain].label}<b>+{pts(terrain)}점</b>
              </div>
            )}
          </React.Fragment>
        );
      })}
      {beat === 1 && (
        <StageSvg z={100}>
          <path d={`M ${lm1.x} ${lm1.y} L ${P(0, 0).x} ${P(0, 0).y} L ${P(1, -1).x} ${P(1, -1).y} L ${lm2.x} ${lm2.y}`} pathLength={1} className="rt-draw" fill="none" stroke="#FDE047" strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" />
        </StageSvg>
      )}
      <Pop x={P(0.5, -0.5).x} y={145} text={`랜드마크 노선 +${ROUTE2}`} tone="gold" show={beat === 1} size={40} delay={0.9} trigger="route" />
      <div className={`ca-route-table${beat === 1 ? ' is-on' : ''}`} style={{ left: 200, top: 760 }}>
        <span>
          2곳 <b>+{ROUTE2}</b>
        </span>
        <span>
          3곳 <b>+{ROUTE3}</b>
        </span>
        <span>
          4곳 이상 <b>+{ROUTE4}</b>
        </span>
        <span className="is-note">마지막 라운드 2배</span>
      </div>
      {/* 포위 */}
      <Hex x={cx} y={cy} s={s} terrain="MEADOW" team="cobalt" show={showRing} ring="flip" z={20} />
      {showRing && <Hex x={cx} y={cy} s={s} terrain="MEADOW" team="gold" ring="flip" className="ca-flip-in" z={21} />}
      {ring.map((p, i) => (
        <Hex key={`ring-${i}`} x={p.x} y={p.y} s={s} terrain="MEADOW" team="gold" show={showRing} delay={i * 0.05} />
      ))}
      <Pop x={cx} y={cy - 110} text={`포위 +${ENCIRCLE_BONUS_PER_TILE}`} tone="gold" show={showRing} size={40} delay={1} trigger="enc" />
      <Pop x={cx} y={cy + 10} text={`땅 +${pts('MEADOW')}`} show={showRing} size={34} delay={1.4} trigger="enc2" />
      {/* 수도 */}
      <Hex x={cx} y={cy} s={150} terrain="CAPITAL" team={showCapital ? 'gold' : null} show={showCapital} z={25} ring={showCapital ? 'glow' : null} />
      <Pop x={cx - 230} y={cy - 200} text={`평소 ${TERRAIN_META.CAPITAL.points}점`} tone="info" show={showCapital} size={36} trigger="cap1" />
      <Pop x={cx + 170} y={cy - 200} text={`마지막 라운드 ${TERRAIN_META.CAPITAL.feverPoints}점`} tone="gold" show={showCapital} size={40} delay={0.8} trigger="cap2" />
      {/* 점수판 */}
      <div className={`ca-score-board${beat >= 4 ? ' is-hidden' : ''}`} style={{ left: 1110, top: 170 }}>
        <img src={emblemAsset('gold')} alt="" onError={svgFallback} />
        <span>{TEAM.gold.name}</span>
        <b>
          <Counter value={total} />점
        </b>
        <div className="ca-score-curtain">
          <span>?</span>
          결산에서 공개
        </div>
      </div>
      <Tag x={1290} y={520} tone="light" size={26} show={beat === 0}>
        {SCORE_TILES.map((t) => pts(t[2])).join(' + ')} = {LAND_SUM}
      </Tag>
      <Tag x={1290} y={520} tone="dark" size={26} show={beat >= 4}>
        마지막 2라운드는 총점을 가려요
      </Tag>
    </>
  );
}

// ---------------------------------------------------------------------------
// 9. 역전 장치
// ---------------------------------------------------------------------------
const MISSION_MIN = Math.min(...Object.values(MISSIONS).map((m) => m.reward));
const MISSION_MAX = Math.max(...Object.values(MISSIONS).map((m) => m.reward));
const COMEBACK = [
  { icon: <LockIcon size={92} color="#4F46E5" />, title: '비밀 미션', big: `+${MISSION_MIN}~${MISSION_MAX}`, sub: '내 폰에만 보여요 · 개인 점수', when: '시작할 때 1장', tone: '#4F46E5' },
  { icon: <CoinIcon size={92} color="#D97706" />, title: '1등 현상금', big: `+${BOUNTY_TILE}`, sub: `1등 팀 땅을 빼앗으면 · 수도는 +${BOUNTY_CAPITAL}`, when: '2라운드부터', tone: '#D97706' },
  { icon: <GiftIcon size={92} color="#E11D48" />, title: '언더독 상자', big: '도구 고르기', sub: '하위 팀이 급행 점프·물감 폭탄 중 1개', when: `${UNDERDOG_FROM_ROUND}라운드부터`, tone: '#E11D48' },
  { icon: <TargetIcon size={92} color="#0284C7" />, title: '외교 배지', big: '표적 · 불가침', sub: '라운드에 1번 전광판에 띄워요', when: `${DIPLOMACY_FROM_ROUND}라운드부터`, tone: '#0284C7' },
  { icon: <ChatIcon size={92} color="#0D9488" />, title: '팀 SOS', big: '보기 2개 지우기', sub: '퀴즈 충전 중 라운드에 1번', when: '매 라운드', tone: '#0D9488' },
  { icon: <MeteorIcon size={92} />, title: '운석 경보', big: '반 전체가 방어', sub: `막으면 별조각 +${STAR_POINTS}점과 작은 별 +${BIT_POINTS}점 · 못 막으면 3칸이 빈 땅`, when: `${METEOR_ROUND}라운드에 1번`, tone: '#C2410C' },
];

function SceneComeback(beat: number) {
  const all = beat >= COMEBACK.length;
  return (
    <>
      {COMEBACK.map((c, i) => {
        const on = !all && i === beat;
        const x = all ? (1600 / COMEBACK.length) * (i + 0.5) : on ? 800 : i < beat ? 140 + i * 70 : 1460 - (COMEBACK.length - 1 - i) * 70;
        return (
          <Spr key={c.title} x={x} y={on ? 420 : 450} w={280} h={400} scale={on ? 1.45 : all ? 0.86 : 0.62} z={on ? 30 : 10 + i} rot={on || all ? 0 : i < beat ? -6 : 6} className={`ca-card${on ? ' is-on' : ''}${!on && !all ? ' is-side' : ''}`}>
            <div className="ca-card-in" style={{ ['--tone' as string]: c.tone }}>
              <span className="ca-card-when">{c.when}</span>
              <div className="ca-card-icon">{c.icon}</div>
              <b>{c.title}</b>
              <strong>{c.big}</strong>
              <small>{c.sub}</small>
            </div>
          </Spr>
        );
      })}
    </>
  );
}

export const ATLAS_SCENES: TheaterScene[] = [
  {
    id: 'goal',
    chip: '목표',
    title: '섬을 우리 팀 색으로 칠해요',
    lines: [
      '반 친구들이 3~5팀으로 나뉘어요. 팀마다 섬 가장자리 본부 1칸에서 시작해요.',
      '퀴즈로 모은 물감으로 육각 땅을 우리 팀 색으로 칠해요.',
      `선생님이 정한 라운드(기본 ${MAX_ROUNDS}라운드) 동안 이것을 반복해요.`,
      '마지막에 점수가 가장 높은 팀이 우승해요.',
      '지도는 판마다 새로 섞여요. 본부·호수·특별한 땅·보물 상자 자리가 매번 달라요.',
    ],
    render: SceneGoal,
  },
  {
    id: 'terrain',
    chip: '땅 점수',
    title: '땅마다 점수가 달라요',
    lines: [
      `초원은 ${pts('MEADOW')}점이에요. 가장 흔하고, 물감 ${MIN_INVEST_BY_TERRAIN.MEADOW}만 걸어도 노릴 수 있어요.`,
      `항구는 ${pts('HARBOR')}점이에요. 바닷가에 있어요.`,
      `안개 유적은 ${pts('FOG_RUINS')}점이에요. 안개 속 옛 유적이에요.`,
      `고대 랜드마크는 ${pts('LANDMARK')}점이에요. 이어진 우리 땅에 2곳 이상 모이면 노선 보너스를 받아요.`,
      `크리스탈 산맥은 ${pts('CRYSTAL')}점이에요. 처음 차지할 때 관문 퀴즈를 맞혀야 해요. 1곳마다 다음 라운드 물감 +${TERRAIN_META.CRYSTAL.crystalBonus}.`,
      `황금 수도는 ${pts('CAPITAL')}점이에요. 마지막 라운드에는 ${TERRAIN_META.CAPITAL.feverPoints}점이 돼요.`,
      `팀 본부는 ${pts('BASE')}점이에요. 다른 팀이 공격할 수 없어요.`,
      '한눈에 비교해 봐요. 막대가 높을수록 점수가 커요.',
    ],
    render: SceneTerrain,
  },
  {
    id: 'round',
    chip: '라운드',
    title: '한 라운드는 4단계예요',
    lines: [
      `1단계 퀴즈 충전 ${PHASE_SECONDS.CHARGE}초. 문제를 풀어 물감을 모아요.`,
      `2단계 비밀 출격 ${PHASE_SECONDS.DEPLOY}초. 휴대폰에서 땅·행동·물감을 골라요.`,
      `3단계 번개 퀴즈 ${PHASE_SECONDS.LIGHTNING}초. 두 팀 이상이 같은 땅에 출격하면 열려요. 다른 학생은 이길 팀에 투표해요.`,
      `4단계 리빌 ${PHASE_SECONDS.REVEAL}초. 모든 출격을 한꺼번에 판정해요.`,
      `쓰고 남은 물감은 다음 라운드로 ${PAINT_CARRYOVER_CAP}까지만 넘어가요.`,
    ],
    render: SceneRound,
  },
  {
    id: 'charge',
    chip: '퀴즈 충전',
    title: '퀴즈를 맞혀 물감을 모아요',
    lines: [
      `난이도를 골라요. 쉬움 +${QUIZ_REWARD.easy}, 보통 +${QUIZ_REWARD.medium}, 어려움 +${QUIZ_REWARD.hard}.`,
      `어려움 문제를 맞혔어요. 물감 +${QUIZ_REWARD.hard}이 내 물감 통으로 들어가요.`,
      `2문제 연속으로 맞히면 +${COMBO_BONUS}을 더 받아요.`,
      `틀려도 물감은 줄지 않아요. ${WRONG_COOLDOWN_MS / 1000}초만 쉬면 다시 풀어요.`,
      `물감이 모자라면 보급 드론을 보내요. ${DRONE_MS / 1000}초 뒤 +${DRONE_REWARD}, 라운드에 ${DRONE_MAX_PER_ROUND}번까지예요.`,
    ],
    render: SceneCharge,
  },
  {
    id: 'deploy',
    chip: '비밀 출격',
    title: '출격 행동 3가지',
    lines: [
      '우리 땅과 붙어 있는 칸(노란 점선)만 노릴 수 있어요.',
      `점령: 땅마다 최소 물감이 있어요. 크리스탈 산맥은 ${MIN_INVEST_BY_TERRAIN.CRYSTAL} 이상 걸어야 해요.`,
      `같은 팀 2명이 같은 칸에 가면 물감을 합치고 협동 +${COOP_BONUS}을 받아요.`,
      `방어 코팅(물감 ${SHIELD_COST})은 우리 땅 1칸에 씌워요. 다음 리빌의 공격을 모두 막아요.`,
      `먹물 함정(물감 ${INK_TRAP_COST})은 우리 땅이나 바로 옆 빈 땅에 몰래 숨겨요.`,
      '다른 팀은 내 출격을 볼 수 없어요. 모두 동시에 비밀로 정해요.',
      `번짐: 물감 ${SPREAD_COST}을 더 쓰면 고른 칸 옆의 빈 땅 1칸도 함께 칠해요.`,
    ],
    render: SceneDeploy,
  },
  {
    id: 'clash',
    chip: '충돌',
    title: '같은 땅에서 부딪히면?',
    lines: [
      '코랄과 코발트가 같은 크리스탈 산맥에 출격했어요.',
      `전투력은 건 물감에 보너스를 더해요. 코랄은 팀원이 함께 와서 협동 +${COOP_BONUS}.`,
      `부딪힌 땅에는 번개 퀴즈가 열려요. 코발트가 맞혀서 +${LIGHTNING_QUIZ_BONUS}.`,
      '전투력이 더 높은 코발트가 땅을 차지해요.',
      '가장 높은 전투력이 같고 그 안에 원래 주인이 있으면, 주인이 땅을 지켜요.',
      '공격 팀끼리만 같으면 지난 순위가 낮았던 팀이 차지해요. 순위도 같으면 그대로예요.',
    ],
    render: SceneClash,
  },
  {
    id: 'reveal',
    chip: '리빌',
    title: '리빌: 코팅·함정·보물 상자',
    lines: [
      `방어 코팅은 공격을 막고, 놓은 학생에게 물감 +${DEVICE_REWARD}을 벌어 줘요.`,
      '먹물 함정에 들어간 팀은 실패하고, 건 물감의 50%를 더 잃어요. 아무도 안 오면 함정은 가방으로 돌아와요.',
      `보물 상자를 열면 도구 2개 중 1개를 골라 팀 가방에 넣어요. 가방에는 ${BAG_SIZE}개까지 들어가요.`,
    ],
    render: SceneReveal,
  },
  {
    id: 'score',
    chip: '점수',
    title: '점수는 이렇게 쌓여요',
    lines: [
      `가진 땅의 점수를 모두 더해요. 그림 예시는 ${LAND_SUM}점이에요.`,
      `이어진 우리 땅에 랜드마크가 2곳이면 +${ROUTE2}, 3곳이면 +${ROUTE3}, 4곳 이상이면 +${ROUTE4}.`,
      `우리 땅이 다른 땅을 빙 둘러싸면 그 칸이 뒤집혀요. 뒤집힌 칸마다 +${ENCIRCLE_BONUS_PER_TILE}.`,
      `황금 수도는 마지막 라운드에 ${TERRAIN_META.CAPITAL.feverPoints}점이 돼요. 끝까지 뒤집을 수 있어요.`,
      '마지막 2라운드는 총점을 가리고, 결산에서 한꺼번에 공개해요.',
    ],
    render: SceneScore,
  },
  {
    id: 'comeback',
    chip: '역전',
    title: '뒤처져도 역전할 수 있어요',
    lines: [
      `비밀 미션: 시작할 때 1장씩 받아요. 달성하면 개인 점수 +${MISSION_MIN}~${MISSION_MAX}.`,
      `1등 현상금: 단독 1등 팀의 땅을 빼앗으면 +${BOUNTY_TILE}, 수도는 +${BOUNTY_CAPITAL}.`,
      `언더독 상자: ${UNDERDOG_FROM_ROUND}라운드부터 하위 팀이 급행 점프와 물감 폭탄 중 1개를 골라요.`,
      `외교 배지: ${DIPLOMACY_FROM_ROUND}라운드부터 팀마다 라운드에 1번 표적이나 불가침을 띄워요.`,
      '팀 SOS: 퀴즈 충전 중 라운드에 1번, 보기 2개를 지워 줘요.',
      `운석 경보: ${METEOR_ROUND}라운드에 반 전체가 문제를 풀어 운석을 막아요. 막으면 별조각 칸과 작은 별들이 생겨요.`,
      '이제 준비 끝! 섬을 우리 팀 색으로 칠하러 가요.',
    ],
    render: SceneComeback,
  },
];
