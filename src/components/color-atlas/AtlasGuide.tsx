// ============================================================================
// 컬러 아틀라스 게임 설명창. 기존 나노바나나 에셋으로 규칙을 그림처럼 보여 준다.
// - 7장: 목표 → 땅의 종류 → 한 라운드 4단계 → 출격 행동 3가지 → 부딪히면? → 점수 → 역전 장치
// - Q&A 탭: 중학생 눈높이 자주 묻는 질문 (이슈 #15 2장, 분기점 Q&A와 같은 형식)
// - 전광판(큰 화면)과 학생 휴대폰에서 같이 쓴다. ← → 로 넘기고 Esc로 닫는다.
// - 숫자는 엔진 상수에서 가져온다 (규칙이 바뀌면 설명도 같이 바뀐다).
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import {
  BOUNTY_CAPITAL,
  BOUNTY_TILE,
  COMBO_BONUS,
  DIPLOMACY_FROM_ROUND,
  DRONE_MS,
  DRONE_REWARD,
  MAX_ROUNDS,
  MISSIONS,
  MISSION_ORDER,
  PHASE_SECONDS,
  QUIZ_REWARD,
  TREASURE_PAINT,
  UNDERDOG_FROM_ROUND,
} from '../../../games/color-atlas/engine/atlasGame.js';
import {
  COOP_BONUS,
  PAINT_CARRYOVER_CAP,
  ENCIRCLE_BONUS_PER_TILE,
  INK_TRAP_COST,
  LIGHTNING_QUIZ_BONUS,
  MIN_INVEST_BY_TERRAIN,
  SHIELD_COST,
} from '../../../games/color-atlas/engine/boardResolver.js';
import { TEAM_PALETTES, TERRAIN_META } from '../../../games/color-atlas/shared/themeTokens.js';
import { atlasAsset, emblemAsset, hqAsset, terrainAsset, svgFallback } from './atlasAssets.js';
import {
  BoltIcon,
  BombIcon,
  BookIcon,
  ChatIcon,
  CoinIcon,
  DroneIcon,
  GiftIcon,
  LockIcon,
  TargetIcon,
} from '../icons/GameIcons.js';

const TEAM = Object.fromEntries(TEAM_PALETTES.map((t) => [t.id, t])) as Record<string, (typeof TEAM_PALETTES)[number]>;

// ---------------------------------------------------------------------------
// 작은 육각 지도 그림 (축 좌표 q,r)
// ---------------------------------------------------------------------------
interface MiniTile {
  q: number;
  r: number;
  team?: string;
  img?: string | null;
  mark?: 'flip' | 'route';
  text?: string;
}

const MiniHexes: React.FC<{ tiles: MiniTile[]; size?: number; label: string }> = ({ tiles, size = 34, label }) => {
  const S3 = Math.sqrt(3);
  const pos = tiles.map((t) => ({ ...t, x: size * S3 * (t.q + t.r / 2), y: size * 1.5 * t.r }));
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const pad = size * 1.15;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - Math.min(...xs) + pad * 2;
  const h = Math.max(...ys) - Math.min(...ys) + pad * 2;
  const hex = (r: number) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 180) * (60 * i - 30);
      return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
  return (
    <svg className="ag-mini" viewBox={`${minX} ${minY} ${w} ${h}`} role="img" aria-label={label}>
      {pos.map((p, i) => {
        const team = p.team ? TEAM[p.team] : null;
        return (
          <g key={i} transform={`translate(${p.x} ${p.y})`}>
            <polygon points={hex(size - 1)} transform="translate(0 4)" fill={team ? team.border : '#6FAE4A'} />
            <polygon points={hex(size - 1)} fill={team ? team.main : '#A7DB7A'} stroke={p.mark === 'flip' ? '#1E293B' : '#fff'} strokeWidth={p.mark === 'flip' ? 4 : 2} strokeDasharray={p.mark === 'flip' ? '7 5' : undefined} />
            {p.img && <image href={p.img} x={-size * 0.8} y={-size * 0.95} width={size * 1.6} height={size * 1.6} />}
            {p.text && (
              <text y={size * 0.62} textAnchor="middle" className="ag-mini-text">
                {p.text}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

// ---------------------------------------------------------------------------
// 장(페이지)
// ---------------------------------------------------------------------------
const TERRAIN_ORDER = ['CAPITAL', 'CRYSTAL', 'LANDMARK', 'HARBOR', 'FOG_RUINS', 'MEADOW'] as const;
const TERRAIN_NOTE: Record<string, string> = {
  CAPITAL: `섬 한가운데 땅이에요. 처음 차지할 때 관문 퀴즈를 맞혀야 해요. 마지막 라운드에는 ${TERRAIN_META.CAPITAL.feverPoints}점이에요.`,
  CRYSTAL: '처음 차지할 때 관문 퀴즈를 맞혀야 해요. 1곳마다 다음 라운드에 팀 물감 +30을 나눠 받아요.',
  LANDMARK: '이어진 우리 땅에 2곳 이상 모이면 노선 보너스를 받아요.',
  HARBOR: '바닷가에 있는 땅이에요.',
  FOG_RUINS: '안개 속 옛 유적이에요.',
  MEADOW: '가장 흔한 땅이에요. 적은 물감으로 차지할 수 있어요.',
};

function PageGoal() {
  return (
    <div className="ag-page ag-goal">
      <div className="ag-visual">
        <MiniHexes
          label="세 팀 본부가 섬을 나누어 칠한 모습"
          size={40}
          tiles={[
            { q: -1, r: 0, team: 'coral', img: hqAsset('coral') },
            { q: -2, r: 1, team: 'coral' },
            { q: 0, r: -1, team: 'cobalt', img: hqAsset('cobalt') },
            { q: 1, r: -2, team: 'cobalt' },
            { q: 0, r: 0, img: terrainAsset('CAPITAL') },
            { q: 1, r: 0, team: 'gold', img: hqAsset('gold') },
            { q: 0, r: 1, team: 'gold' },
            { q: -1, r: 1, img: terrainAsset('MEADOW') },
            { q: 1, r: -1, img: terrainAsset('CRYSTAL') },
          ]}
        />
        <span className="ag-arrow" aria-hidden>→</span>
        <img onError={svgFallback} className="ag-big-icon" src={atlasAsset('ui-trophy')} alt="우승 트로피" />
      </div>
      <ol className="ag-list">
        <li>반 친구들이 3~5팀으로 나뉘어요.</li>
        <li>팀마다 섬 가장자리에 본부 1칸을 가지고 시작해요.</li>
        <li>지도는 판마다 새로 섞여요. 본부 자리·호수·특별한 땅·보물 상자 위치가 매번 달라요.</li>
        <li>퀴즈로 물감을 모아 육각 땅을 우리 팀 색으로 칠해요.</li>
        <li>선생님이 정한 라운드(기본 {MAX_ROUNDS}라운드)가 끝났을 때 점수가 가장 높은 팀이 우승해요.</li>
      </ol>
    </div>
  );
}

function PageTerrain() {
  return (
    <div className="ag-page">
      <ul className="ag-terrain">
        {TERRAIN_ORDER.map((id) => {
          const meta = TERRAIN_META[id];
          return (
            <li key={id}>
              <img onError={svgFallback} src={terrainAsset(id) ?? ''} alt="" />
              <div>
                <b>{meta.label}</b>
                <span className="ag-tags">
                  <em>{meta.points}점</em>
                  <em className="is-paint">최소 물감 {MIN_INVEST_BY_TERRAIN[id]}</em>
                </span>
                <p>{TERRAIN_NOTE[id]}</p>
              </div>
            </li>
          );
        })}
        <li>
          <img onError={svgFallback} src={hqAsset('coral')} alt="" />
          <div>
            <b>{TERRAIN_META.BASE.label}</b>
            <span className="ag-tags"><em>{TERRAIN_META.BASE.points}점</em><em className="is-lock">빼앗을 수 없음</em></span>
            <p>팀이 출발하는 땅이에요. 다른 팀이 공격할 수 없어요.</p>
          </div>
        </li>
      </ul>
    </div>
  );
}

function PageRound() {
  const steps = [
    {
      img: atlasAsset('ui-paint'),
      title: '퀴즈 충전',
      sec: PHASE_SECONDS.CHARGE,
      lines: [
        `난이도를 골라 문제를 풀어요.`,
        `맞히면 물감을 받아요. 쉬움 +${QUIZ_REWARD.easy}, 보통 +${QUIZ_REWARD.medium}, 어려움 +${QUIZ_REWARD.hard}.`,
        `2문제 연속으로 맞히면 +${COMBO_BONUS}을 더 받아요.`,
      ],
    },
    {
      img: atlasAsset('action-capture'),
      title: '비밀 출격',
      sec: PHASE_SECONDS.DEPLOY,
      lines: ['휴대폰에서 땅 → 행동 → 물감 순서로 고르고 확정해요.', '다른 팀은 내 출격을 볼 수 없어요.'],
    },
    {
      img: null,
      title: '번개 퀴즈',
      sec: PHASE_SECONDS.LIGHTNING,
      lines: ['두 팀 이상이 같은 땅에 출격하면 열려요.', `그 땅에 출격한 학생만 풀고, 맞히면 전투력 +${LIGHTNING_QUIZ_BONUS}.`],
    },
    {
      img: atlasAsset('ui-trophy'),
      title: '리빌',
      sec: PHASE_SECONDS.REVEAL,
      lines: ['모든 출격을 한꺼번에 판정해요.', '차지한 땅이 위에서 떨어지고, 포위된 땅은 뒤집혀요.'],
    },
  ];
  return (
    <div className="ag-page">
      <ol className="ag-steps">
        {steps.map((s, i) => (
          <li key={s.title}>
            <span className="ag-step-no">{i + 1}</span>
            {s.img ? <img onError={svgFallback} src={s.img} alt="" /> : <span className="ag-bolt" aria-hidden><BoltIcon size={24} /></span>}
            <b>{s.title}</b>
            <span className="ag-sec">{s.sec}초</span>
            <ul>
              {s.lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </li>
        ))}
      </ol>
      <p className="atlas-note">쓰고 남은 물감은 다음 라운드로 최대 {PAINT_CARRYOVER_CAP}까지 넘어가요.</p>
    </div>
  );
}

function PageActions() {
  const acts = [
    {
      img: atlasAsset('action-capture'),
      title: '점령',
      cost: '물감을 건 만큼',
      lines: ['우리 땅과 붙어 있는 칸을 노려요.', '땅마다 정해진 최소 물감 이상을 걸어야 해요.', `같은 팀 2명 이상이 같은 칸에 모이면 협동 +${COOP_BONUS}.`],
    },
    {
      img: atlasAsset('action-shield'),
      title: '방어 코팅',
      cost: `물감 ${SHIELD_COST}`,
      lines: ['우리 땅 1칸에 씌워요.', '다음 리빌에서 이 땅으로 오는 공격을 모두 막고 사라져요.'],
    },
    {
      img: atlasAsset('action-ink-trap'),
      title: '먹물 함정',
      cost: `물감 ${INK_TRAP_COST}`,
      lines: ['우리 땅이나 바로 옆 빈 땅에 숨겨요.', '들어온 다른 팀은 실패하고, 건 물감의 50%를 더 잃어요.'],
    },
  ];
  return (
    <div className="ag-page">
      <ul className="ag-actions">
        {acts.map((a) => (
          <li key={a.title}>
            <img onError={svgFallback} src={a.img} alt="" />
            <b>{a.title}</b>
            <span className="ag-cost">{a.cost}</span>
            <ul>
              {a.lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PageClash() {
  const rows = [
    { team: 'coral', paint: 30, coop: COOP_BONUS, light: 0 },
    { team: 'cobalt', paint: 25, coop: 0, light: LIGHTNING_QUIZ_BONUS },
  ];
  const max = Math.max(...rows.map((r) => r.paint + r.coop + r.light));
  return (
    <div className="ag-page ag-clash">
      <div className="ag-visual">
        <img onError={svgFallback} className="ag-mid-icon" src={emblemAsset('coral')} alt="코랄 파이어" />
        <MiniHexes label="두 팀이 부딪힌 크리스탈 땅" size={44} tiles={[{ q: 0, r: 0, img: terrainAsset('CRYSTAL') }]} />
        <img onError={svgFallback} className="ag-mid-icon" src={emblemAsset('cobalt')} alt="코발트 웨이브" />
      </div>
      <p className="ag-formula">
        전투력 = <b>건 물감</b> + <b>협동 +{COOP_BONUS}</b> + <b>번개 퀴즈 +{LIGHTNING_QUIZ_BONUS}</b>
      </p>
      <ul className="ag-bars">
        {rows.map((r) => {
          const total = r.paint + r.coop + r.light;
          const t = TEAM[r.team];
          return (
            <li key={r.team} style={{ ['--team' as string]: t.main }}>
              <span className="ag-bar-name">{t.name}</span>
              <span className="ag-bar">
                <i style={{ width: `${(r.paint / max) * 100}%` }} title="물감" />
                {r.coop > 0 && <i className="is-coop" style={{ width: `${(r.coop / max) * 100}%` }} title="협동" />}
                {r.light > 0 && <i className="is-light" style={{ width: `${(r.light / max) * 100}%` }} title="번개 퀴즈" />}
              </span>
              <b>{total}{total === max ? ' 승' : ''}</b>
            </li>
          );
        })}
      </ul>
      <ol className="ag-list">
        <li>전투력이 가장 높은 팀이 땅을 차지해요.</li>
        <li>동점이면 원래 주인이 땅을 지켜요.</li>
        <li>원래 주인이 없으면 지난 라운드 순위가 더 낮은 팀이 이겨요.</li>
      </ol>
    </div>
  );
}

function PageScore() {
  return (
    <div className="ag-page">
      <ul className="ag-score">
        <li>
          <MiniHexes
            label="영토 점수 예시"
            size={26}
            tiles={[
              { q: 0, r: 0, team: 'gold', img: terrainAsset('CRYSTAL'), text: '25' },
              { q: 1, r: 0, team: 'gold', img: terrainAsset('MEADOW'), text: '10' },
              { q: 0, r: 1, team: 'gold', img: terrainAsset('LANDMARK'), text: '20' },
            ]}
          />
          <div>
            <b>영토 점수</b>
            <p>가진 땅의 점수를 모두 더해요.</p>
            <p>그림 예시: 25 + 10 + 20 = 55점.</p>
          </div>
        </li>
        <li>
          <MiniHexes
            label="랜드마크 노선 예시"
            size={26}
            tiles={[
              { q: 0, r: 0, team: 'emerald', img: terrainAsset('LANDMARK') },
              { q: 1, r: 0, team: 'emerald' },
              { q: 2, r: 0, team: 'emerald', img: terrainAsset('LANDMARK') },
            ]}
          />
          <div>
            <b>랜드마크 노선</b>
            <p>이어진 우리 땅 안에 랜드마크가 2곳이면 +15, 3곳이면 +30, 4곳 이상이면 +50.</p>
            <p>리빌마다 쌓이고, 마지막 라운드에는 2배예요.</p>
          </div>
        </li>
        <li>
          <MiniHexes
            label="포위 예시: 가운데 칸이 뒤집힘"
            size={26}
            tiles={[
              { q: 0, r: 0, team: 'cobalt', mark: 'flip', img: terrainAsset('MEADOW') },
              { q: 1, r: 0, team: 'violet' },
              { q: -1, r: 0, team: 'violet' },
              { q: 0, r: 1, team: 'violet' },
              { q: 0, r: -1, team: 'violet' },
              { q: 1, r: -1, team: 'violet' },
              { q: -1, r: 1, team: 'violet' },
            ]}
          />
          <div>
            <b>포위</b>
            <p>우리 땅(과 바다)이 다른 땅 1~4칸을 빙 둘러싸면, 그 칸이 우리 색으로 뒤집혀요.</p>
            <p>뒤집힌 칸마다 +{ENCIRCLE_BONUS_PER_TILE}. 본부가 낀 묶음은 뒤집히지 않아요.</p>
          </div>
        </li>
      </ul>
      <p className="atlas-note">{MAX_ROUNDS - 1}라운드부터는 총점을 가리고, 결산에서 한꺼번에 공개해요.</p>
    </div>
  );
}

function PageComeback() {
  return (
    <div className="ag-page">
      <ul className="ag-comeback">
        <li>
          <span className="ag-cb-icon" aria-hidden><LockIcon size={22} color="#4F46E5" /></span>
          <div>
            <b>비밀 미션 <em>개인</em></b>
            <p>시작할 때 1장씩 받아요. 내 폰에서만 보여요.</p>
            <p>달성하면 개인 점수 +30~40. 결산 MVP에 더해져요.</p>
          </div>
        </li>
        <li>
          <span className="ag-cb-icon" aria-hidden><CoinIcon size={22} color="#D97706" /></span>
          <div>
            <b>1등 현상금 <em>2라운드부터</em></b>
            <p>지난 라운드 단독 1등 팀의 땅을 빼앗으면 팀 점수 +{BOUNTY_TILE}.</p>
            <p>황금 수도를 빼앗으면 +{BOUNTY_CAPITAL}.</p>
          </div>
        </li>
        <li>
          <span className="ag-cb-icon" aria-hidden><GiftIcon size={22} color="#E11D48" /></span>
          <div>
            <b>언더독 상자 <em>{UNDERDOG_FROM_ROUND}·{UNDERDOG_FROM_ROUND + 1}라운드</em></b>
            <p>점수가 낮은 2팀이 역전 카드 1장을 받아요.</p>
            <p className="ag-inline-ic"><BoltIcon size={15} color="#D97706" /> 급행 점프: 2칸 떨어진 땅에도 출격해요.</p>
            <p className="ag-inline-ic"><BombIcon size={15} color="#7C3AED" /> 물감 폭탄: 고른 칸 + 이웃 2칸을 한 번에 칠해요.</p>
          </div>
        </li>
        <li>
          <span className="ag-cb-icon" aria-hidden><TargetIcon size={22} color="#0284C7" /></span>
          <div>
            <b>공개 외교 배지 <em>{DIPLOMACY_FROM_ROUND}라운드부터</em></b>
            <p>팀마다 라운드에 1번, 전광판에 표적이나 불가침을 띄워요.</p>
            <p>약속일 뿐이에요. 함께 쳐도 전투력은 팀마다 따로 계산해요.</p>
          </div>
        </li>
        <li>
          <span className="ag-cb-icon" aria-hidden><DroneIcon size={22} color="#0D9488" /></span>
          <div>
            <b>보급 드론 · 팀 SOS <em>퀴즈 충전</em></b>
            <p>드론: {DRONE_MS / 1000}초 기다리면 물감 +{DRONE_REWARD}. 라운드에 2번까지.</p>
            <p>SOS: 라운드에 1번, 보기 2개를 지워 줘요.</p>
          </div>
        </li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Q&A (중학생 눈높이)
// ---------------------------------------------------------------------------
interface FaqItem {
  q: string;
  short: string;
  detail: string;
  cat: 'basic' | 'clash' | 'comeback';
}
const FAQ_CATS: Array<{ id: FaqItem['cat'] | 'all'; label: string }> = [
  { id: 'all', label: '전체' },
  { id: 'basic', label: '기본·물감' },
  { id: 'clash', label: '출격·충돌' },
  { id: 'comeback', label: '역전·미션' },
];
export const ATLAS_FAQ: FaqItem[] = [
  {
    cat: 'basic',
    q: '퀴즈를 다 틀리면 물감이 0이라 아무것도 못 하나요?',
    short: `아니요. 보급 드론으로 물감 +${DRONE_REWARD}를 먼저 받고, 그다음 팀원 칸에 합류해요.`,
    detail: `물감 0으로는 출격을 확정할 수 없어요. 확정에는 물감이 1 이상 필요해요. 오답은 물감을 깎지 않아요. 3초만 쉬면 다시 풀 수 있어요. 보급 드론을 보내면 ${DRONE_MS / 1000}초 뒤 물감 +${DRONE_REWARD}을 받아요. 받은 물감으로 팀원과 같은 칸에 출격하면 물감을 합쳐 계산해요.`,
    },
  {
    cat: 'clash',
    q: '같은 칸에 우리 팀원이 같이 출격하면 어떤 보너스가 있나요?',
    short: `물감을 합치고, 전투력 +${COOP_BONUS}을 더 받아요.`,
    detail: `우리 팀 2명 이상이 같은 칸에 가면 물감이 모두 더해져요. 여기에 합류 보너스 +${COOP_BONUS}이 붙어요. 번개 퀴즈는 우리 팀 1명만 맞혀도 +${LIGHTNING_QUIZ_BONUS}을 받아요.`,
  },
  {
    cat: 'clash',
    q: '방어 코팅과 먹물 함정은 상대에게 미리 보이나요?',
    short: '먹물 함정은 우리 팀만 봐요. 방어 코팅은 모두가 봐요.',
    detail: '먹물 함정은 우리 팀 폰에만 표시돼요. 전광판에는 터질 때만 나와요. 방어 코팅은 설치된 다음부터 전광판에 방패로 보여요. 둘 다 다음 라운드가 끝나면 사라져요.',
  },
  {
    cat: 'clash',
    q: '포위 점령(◇)은 정확히 어떤 조건에서 발동하나요?',
    short: '우리 땅과 바다가 1~4칸을 빙 둘러싸면 뒤집혀요.',
    detail: `둘러싼 칸이 1~4칸이어야 해요. 우리 땅 2칸 이상이 닿아 있어야 해요. 본부가 낀 묶음은 뒤집히지 않아요. 두 팀이 같은 칸을 동시에 둘러싸면 아무도 못 뒤집어요. 뒤집힌 칸마다 +${ENCIRCLE_BONUS_PER_TILE}점이에요.`,
  },
  {
    cat: 'basic',
    q: '남은 물감은 다음 라운드로 넘어가나요?',
    short: `네. ${PAINT_CARRYOVER_CAP}까지만 넘어가요.`,
    detail: `라운드가 바뀔 때 ${PAINT_CARRYOVER_CAP}보다 많은 물감은 사라져요. 크리스탈을 가진 팀은 라운드마다 크리스탈 1곳당 +30을 팀원끼리 나눠 받아요.`,
  },
  {
    cat: 'basic',
    q: '좌표(D4 같은 글자)가 안 보여요.',
    short: '보드 오른쪽 아래 [좌표 OFF]를 누르면 켜져요.',
    detail: '처음에는 색깔로 판세를 먼저 보도록 좌표를 꺼 두었어요. 팀원과 칸 이름으로 작전을 짤 때 켜면 편해요. 전광판과 내 폰은 따로 켜고 꺼요.',
  },
  {
    cat: 'comeback',
    q: '비밀 미션을 달성하면 팀 점수도 오르나요?',
    short: '아니요. 개인 점수로 결산 MVP에 더해져요.',
    detail: '비밀 미션은 내 폰의 [미션] 탭에서 꾹 눌러 볼 수 있어요. 달성하면 전광판에 "미션 달성"만 뜨고 누가 무엇을 했는지는 숨겨요.',
  },
  {
    cat: 'comeback',
    q: '1등 팀은 계속 이기기만 하나요?',
    short: '아니요. 현상금과 언더독 상자가 따라붙어요.',
    detail: `2라운드부터 단독 1등 팀의 땅을 빼앗으면 현상금 +${BOUNTY_TILE}(수도 +${BOUNTY_CAPITAL})을 받아요. ${UNDERDOG_FROM_ROUND}라운드부터 마지막 전 라운드까지 하위 팀이 역전 카드를 받아요. 마지막 2라운드는 점수를 가려 끝까지 모르게 해요.`,
  },
  {
    cat: 'basic',
    q: '지도에 있는 물음표 상자는 뭔가요?',
    short: '보물 상자예요. 그 칸을 처음 차지한 팀이 열어요.',
    detail: `상자 안에는 4가지 중 하나가 들어 있어요. 물감 보따리는 직접 칠한 학생마다 물감 +${TREASURE_PAINT}이에요. 방어 코팅은 그 칸에 저절로 설치돼요. 역전 카드는 팀에 1장 더해져요. 꽝도 있어요. 열린 상자 수만큼 라운드가 시작될 때 중립 초원에 새 상자가 떨어져요.`,
  },
  {
    cat: 'basic',
    q: '섬 안에 물이 있는 칸은 뭔가요?',
    short: '호수예요. 칠할 수 없고 바다처럼 취급해요.',
    detail: '호수는 판마다 1~5곳이 무작위로 생겨요. 호수 옆 칸은 포위 점령을 할 때 바다처럼 막아 줘요. 호수가 생겨도 팀마다 본부에서 가까운 땅·특별한 땅까지 거리는 1칸 넘게 차이 나지 않게 맞춰요.',
  },
  {
    cat: 'comeback',
    q: '외교 배지로 약속하면 꼭 지켜야 하나요?',
    short: '아니요. 약속일 뿐이에요.',
    detail: '출격은 비밀로 동시에 정해요. 약속을 지킬지 뒤집을지는 팀이 정해요. 같은 칸에 함께 들어가도 전투력은 팀마다 따로 비교해요.',
  },
];

const FaqPanel: React.FC = () => {
  const [cat, setCat] = useState<(typeof FAQ_CATS)[number]['id']>('all');
  const [open, setOpen] = useState(0);
  const list = ATLAS_FAQ.filter((f) => cat === 'all' || f.cat === cat);
  return (
    <div className="ag-page ag-faq">
      <div className="ag-faq-cats" role="tablist" aria-label="질문 분류">
        {FAQ_CATS.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={cat === c.id ? 'is-on' : ''} onClick={() => { setCat(c.id); setOpen(0); }}>
            {c.label}
          </button>
        ))}
      </div>
      <ul className="ag-faq-list">
        {list.map((f, i) => (
          <li key={f.q} className={open === i ? 'is-open' : ''}>
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
              <span className="ag-faq-q">Q</span>
              <span className="ag-faq-text">
                <b>{f.q}</b>
                <em>{f.short}</em>
              </span>
              <span className="ag-faq-chev" aria-hidden>{open === i ? '−' : '+'}</span>
            </button>
            {open === i && <p className="ag-faq-detail">{f.detail}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** 비밀 미션 목록 (교사·설명용). 학생 개인 미션은 학생 폰에서만 보인다. */
export const MISSION_POOL_TEXT = MISSION_ORDER.map((id) => `${MISSIONS[id].title}: ${MISSIONS[id].text} (+${MISSIONS[id].reward})`);

const PAGES: Array<{ title: string; render: () => React.ReactNode }> = [
  { title: '섬을 우리 팀 색으로 칠해요', render: PageGoal },
  { title: '땅의 종류', render: PageTerrain },
  { title: '한 라운드는 4단계', render: PageRound },
  { title: '출격 행동 3가지', render: PageActions },
  { title: '같은 땅에서 부딪히면?', render: PageClash },
  { title: '점수 계산', render: PageScore },
  { title: '역전 장치 5가지', render: PageComeback },
];

// ---------------------------------------------------------------------------
// 모달
// ---------------------------------------------------------------------------
export const AtlasGuide: React.FC<{ open: boolean; onClose: () => void; startPage?: number; initialTab?: 'guide' | 'faq' }> = ({
  open,
  onClose,
  startPage = 0,
  initialTab = 'guide',
}) => {
  const [page, setPage] = useState(startPage);
  const [tab, setTab] = useState<'guide' | 'faq'>(initialTab);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  // onClose가 렌더마다 새 함수여도 효과를 다시 돌리지 않도록 ref에 보관한다
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 열릴 때(false → true)만 첫 장으로 맞춘다
  useEffect(() => {
    if (open) {
      setPage(startPage);
      setTab(initialTab);
    }
  }, [open, startPage, initialTab]);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') setPage((p) => Math.min(PAGES.length - 1, p + 1));
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage((p) => Math.max(0, p - 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  const cur = PAGES[page];
  const last = page === PAGES.length - 1;
  return (
    <div className="ag-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="ag-modal" role="dialog" aria-modal="true" aria-labelledby="ag-title">
        <header className="ag-head">
          <img onError={svgFallback} src={atlasAsset('terrain-capital')} alt="" />
          <div>
            <span className="ag-kicker">{tab === 'guide' ? `게임 설명 ${page + 1} / ${PAGES.length}` : `자주 묻는 질문 ${ATLAS_FAQ.length}개`}</span>
            <h2 id="ag-title">{tab === 'guide' ? cur.title : '규칙 Q&A'}</h2>
          </div>
          <button ref={closeRef} type="button" className="ag-close" onClick={onClose} aria-label="설명 닫기">×</button>
        </header>
        <div className="ag-tabs" role="tablist" aria-label="설명 종류">
          <button type="button" role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'is-on' : ''} onClick={() => setTab('guide')}><BookIcon size={16} /> 그림 설명</button>
          <button type="button" role="tab" aria-selected={tab === 'faq'} className={tab === 'faq' ? 'is-on' : ''} onClick={() => setTab('faq')}><ChatIcon size={16} /> 규칙 Q&amp;A</button>
        </div>
        {tab === 'faq' ? (
          <div className="ag-body" key="faq"><FaqPanel /></div>
        ) : (
          <div className="ag-body" key={page}>{cur.render()}</div>
        )}
        {tab === 'guide' && (
        <footer className="ag-foot">
          <button type="button" className="atlas-btn is-ghost" onClick={() => setPage((p) => p - 1)} disabled={page === 0}>← 이전</button>
          <ol className="ag-dots" aria-label="설명 장">
            {PAGES.map((p, i) => (
              <li key={p.title}>
                <button type="button" className={i === page ? 'is-now' : ''} onClick={() => setPage(i)} aria-label={`${i + 1}장 ${p.title}`} aria-current={i === page ? 'step' : undefined} />
              </li>
            ))}
          </ol>
          {last ? (
            <button type="button" className="atlas-btn is-primary" onClick={onClose}>시작하기 ✓</button>
          ) : (
            <button type="button" className="atlas-btn is-primary" onClick={() => setPage((p) => p + 1)}>다음 →</button>
          )}
        </footer>
        )}
      </section>
    </div>
  );
};
