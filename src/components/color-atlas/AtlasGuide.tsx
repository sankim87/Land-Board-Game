// ============================================================================
// 컬러 아틀라스 게임 설명창. 기존 나노바나나 에셋으로 규칙을 그림처럼 보여 준다.
// - 6장: 목표 → 땅의 종류 → 한 라운드 4단계 → 출격 행동 3가지 → 부딪히면? → 점수
// - 전광판(큰 화면)과 학생 휴대폰에서 같이 쓴다. ← → 로 넘기고 Esc로 닫는다.
// - 숫자는 엔진 상수에서 가져온다 (규칙이 바뀌면 설명도 같이 바뀐다).
// ============================================================================
import React, { useEffect, useRef, useState } from 'react';
import { COMBO_BONUS, MAX_ROUNDS, PHASE_SECONDS, QUIZ_REWARD } from '../../../games/color-atlas/engine/atlasGame.js';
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
        <li>퀴즈로 물감을 모아 육각 땅을 우리 팀 색으로 칠해요.</li>
        <li>{MAX_ROUNDS}라운드가 끝났을 때 점수가 가장 높은 팀이 우승해요.</li>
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
            {s.img ? <img onError={svgFallback} src={s.img} alt="" /> : <span className="ag-bolt" aria-hidden>⚡</span>}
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

const PAGES: Array<{ title: string; render: () => React.ReactNode }> = [
  { title: '섬을 우리 팀 색으로 칠해요', render: PageGoal },
  { title: '땅의 종류', render: PageTerrain },
  { title: '한 라운드는 4단계', render: PageRound },
  { title: '출격 행동 3가지', render: PageActions },
  { title: '같은 땅에서 부딪히면?', render: PageClash },
  { title: '점수 계산', render: PageScore },
];

// ---------------------------------------------------------------------------
// 모달
// ---------------------------------------------------------------------------
export const AtlasGuide: React.FC<{ open: boolean; onClose: () => void; startPage?: number }> = ({ open, onClose, startPage = 0 }) => {
  const [page, setPage] = useState(startPage);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  // onClose가 렌더마다 새 함수여도 효과를 다시 돌리지 않도록 ref에 보관한다
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 열릴 때(false → true)만 첫 장으로 맞춘다
  useEffect(() => {
    if (open) setPage(startPage);
  }, [open, startPage]);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'ArrowRight') setPage((p) => Math.min(PAGES.length - 1, p + 1));
      else if (e.key === 'ArrowLeft') setPage((p) => Math.max(0, p - 1));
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
            <span className="ag-kicker">게임 설명 {page + 1} / {PAGES.length}</span>
            <h2 id="ag-title">{cur.title}</h2>
          </div>
          <button ref={closeRef} type="button" className="ag-close" onClick={onClose} aria-label="설명 닫기">×</button>
        </header>
        <div className="ag-body" key={page}>{cur.render()}</div>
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
      </section>
    </div>
  );
};
