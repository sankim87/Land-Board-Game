// ============================================================================
// 컬러 아틀라스 엔딩 시퀀스: 결과 리포트로 넘어가기 전 약 8초 동안 보여 주는 무대.
// 1) 마지막 판세의 섬이 천천히 돌고, 2) 하위 팀부터 점수 막대가 차오르며,
// 3) 우승 팀 문장이 크게 떠오른 뒤 리포트로 넘어간다. 아무 때나 건너뛸 수 있다.
// ============================================================================
import React, { useEffect, useState } from 'react';
import type { AtlasPublicView } from '../../../games/color-atlas/engine/atlasGame.js';
import { AtlasBoardView } from './AtlasBoardView.js';
import { emblemAsset, svgFallback } from './atlasAssets.js';
import { FINALE_BEATS } from './atlasFinaleBeats.js';

import { useFinaleAudio } from '../../audio/useAtlasAudio.js';


function useCountUp(target: number, startSec: number, durSec = 0.7) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + startSec * 1000;
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / (durSec * 1000)));
      setV(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, startSec, durSec]);
  return v;
}

type Team = AtlasPublicView['teams'][number];

function Bar({ t, max, at, winner }: { t: Team; max: number; at: number; winner: boolean }) {
  const shown = useCountUp(t.score.total, at);
  return (
    <li
      className={'af-bar' + (winner ? ' is-winner' : '')}
      style={{ ['--team' as string]: t.main, ['--at' as string]: at + 's', ['--w' as string]: Math.max(6, (t.score.total / max) * 100) + '%' }}
    >
      <img onError={svgFallback} src={emblemAsset(t.id)} alt="" />
      <div className="af-track">
        <i />
        <span>
          {t.name} · 영토 {t.score.tiles}칸
        </span>
      </div>
      <strong>{shown}</strong>
      <em>{t.rank}위</em>
    </li>
  );
}

const FINALE_SCENE = { key: 'finale', mood: 'FINALE' as const };

export function AtlasFinale({ pub, onDone }: { pub: AtlasPublicView; onDone: () => void }) {
  useFinaleAudio(pub.teams.length);
  useEffect(() => {
    const id = window.setTimeout(onDone, FINALE_BEATS.end * 1000);
    return () => window.clearTimeout(id);
  }, [onDone]);
  // 우승 팀이 떠오르는 순간부터 섬 위로 그 팀 색 물감 폭죽이 터진다
  const [won, setWon] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWon(true), FINALE_BEATS.winner * 1000);
    return () => window.clearTimeout(id);
  }, []);
  const teams = pub.teams.slice().sort((a, b) => b.rank - a.rank || a.score.total - b.score.total);
  const max = Math.max(1, ...teams.map((t) => t.score.total));
  const top = pub.teams.filter((t) => t.rank === 1);
  const teamsForBoard = pub.teams.map((t) => ({ id: t.id, name: t.name, main: t.main, border: t.border }));
  return (
    <div className={`atlas-finale ${won ? 'is-won' : ''}`} role="dialog" aria-label="최종 판세 공개" style={{ ['--team' as string]: top[0]?.main ?? '#F59E0B' }}>
      <div className="af-board" aria-hidden>
        <AtlasBoardView tiles={pub.tiles} lakeKeys={pub.lakes} teams={teamsForBoard} orbitDelayMs={0} defaultView="3d"
          scene={FINALE_SCENE} celebrate={won ? top.map((t) => t.main) : undefined} />
      </div>
      <div className="af-title">
        <small>{pub.round}라운드 종료{pub.blindRanking ? ' · 숨겨 둔 순위 공개' : ''}</small>
        <strong>최종 판세</strong>
      </div>
      <ol className="af-bars">
        {teams.map((t, i) => (
          <Bar key={t.id} t={t} max={max} at={FINALE_BEATS.bars + i * FINALE_BEATS.barGap} winner={t.rank === 1} />
        ))}
      </ol>
      <div className="af-winner" style={{ ['--at' as string]: FINALE_BEATS.winner + 's' }}>
        <div className="af-rays" aria-hidden />
        <div className="af-emblems">
          {top.map((t) => (
            <img key={t.id} onError={svgFallback} src={emblemAsset(t.id)} alt="" />
          ))}
        </div>
        <strong>{top.map((t) => t.name).join(' · ')}</strong>
        <span>{top.length > 1 ? '공동 우승!' : '대륙 패권 차지!'}</span>
      </div>
      <button type="button" className="af-skip" onClick={onDone}>
        결과 리포트 보기 →
      </button>
    </div>
  );
}
