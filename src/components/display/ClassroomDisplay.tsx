import {RelayHost} from '../relay/Relay.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PublicBoardView } from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { useRoomJoinQr } from '../../../platform/shell/joinUrl.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import {
  ClockIcon,
  CrownIcon,
  EmblemGlyph,
  FlameIcon,
  MedalIcon,
  MonitorIcon,
  TrainIcon,
  TrophyIcon,
} from '../icons/GameIcons.js';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import { SidePanel } from '../shell/SidePanel.js';
import { DisplayLobby } from './DisplayLobby.js';
import { LiveJoinDock } from '../shell/LiveJoinDock.js';
import { StageFlair } from '../shell/StageFlair.js';
import { FinalCountdown, RoundCallouts, useRankFlip, useScoreDeltas } from './DisplayEffects.js';
import { AudioControls } from '../../audio/AudioControls.js';
import { useJunctionAudio } from '../../audio/useJunctionAudio.js';
import '../junction/junction-polish.css';

interface ClassroomDisplayProps {
  roomCode: string;
  onExit: () => void;
}

const PHASE_STEPS: Array<{ key: PublicBoardView['phase']; label: string; idx: number }> = [
  { key: 'QUIZ', label: '퀴즈', idx: 1 },
  { key: 'NEGOTIATE', label: '협상', idx: 2 },
  { key: 'FINALIZE', label: '확정', idx: 3 },
  { key: 'RESOLVE', label: '정산', idx: 4 },
];

const PHASE_INDEX: Record<PublicBoardView['phase'], number> = {
  LOBBY: 0,
  PRACTICE_INTRO: 0,
  QUIZ: 1,
  NEGOTIATE: 2,
  FINALIZE: 3,
  RESOLVE: 4,
  DEBRIEF: 5,
};

const PHASE_STINGERS: Partial<
  Record<PublicBoardView['phase'], { badge: string; title: string; subtitle: string; accent: string }>
> = {
  QUIZ: {
    badge: 'PHASE 01 · QUIZ',
    title: '1단계 · 교과 퀴즈 시작!',
    subtitle: '스마트폰에서 3문항을 풀어 크레딧과 부스트를 챙기세요',
    accent: '#38BDF8',
  },
  NEGOTIATE: {
    badge: 'PHASE 02 · NEGOTIATE',
    title: '2단계 · 협상 및 선로 건설!',
    subtitle: '내 색깔 철길을 짓고 필요한 다리 통행표를 협상하세요',
    accent: '#F59E0B',
  },
  FINALIZE: {
    badge: 'PHASE 03 · FINALIZE',
    title: '3단계 · 최종 경로 & 통행표 확정!',
    subtitle: '이동 경로를 확정하고 최종 통행표 1장을 발행하세요',
    accent: '#A78BFA',
  },
  RESOLVE: {
    badge: 'PHASE 04 · ALL ABOARD!',
    title: '4단계 · 전 열차 동시 출발!',
    subtitle: '3D 철도 위에서 모든 열차가 동시에 달립니다',
    accent: '#10B981',
  },
  DEBRIEF: {
    badge: 'GRAND FINALE',
    title: '최종 결승 · 우승 열차 발표!',
    subtitle: '5라운드 여정의 영광스러운 우승자를 확인하세요',
    accent: '#F4C44E',
  },
};

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Lightweight celebratory confetti canvas for Grand Champion Podium Finale */
const ChampionConfettiCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = (canvas.width = canvas.clientWidth || 960);
    let height = (canvas.height = canvas.clientHeight || 420);

    const colors = ['#F4C44E', '#10B981', '#38BDF8', '#F97316', '#EC4899', '#FFFFFF'];
    const particles = Array.from({ length: 64 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height - height * 0.4,
      w: 7 + (i % 4) * 2.5,
      h: 4 + (i % 3) * 2,
      vx: (Math.random() - 0.5) * 48,
      vy: 52 + Math.random() * 72,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 6,
      color: colors[i % colors.length],
    }));

    let lastMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastMs) / 1000));
      lastMs = now;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        if (p.y > height + 18) {
          p.y = -14;
          p.x = Math.random() * width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.88;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const ro = new ResizeObserver(() => {
      width = canvas.width = Math.max(300, canvas.clientWidth);
      height = canvas.height = Math.max(220, canvas.clientHeight);
    });
    ro.observe(canvas);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="champion-confetti-canvas" aria-hidden="true" />;
};

export const ClassroomDisplay: React.FC<ClassroomDisplayProps> = ({ roomCode, onExit }) => {
  const { view, connected, error } = useRoomConnection<PublicBoardView>({
    roomCode,
    role: 'display',
  });
  const { dataUrl: qrUrl } = useRoomJoinQr(roomCode, 420);
  useJunctionAudio(view, 2);
  const [rotatePage, setRotatePage] = useState(0);

  // Local briefing open / skip override (syncs with teacher tutorialSync)
  const [localBriefingOpen, setLocalBriefingOpen] = useState(false);
  const [dismissedSyncKey, setDismissedSyncKey] = useState<string | null>(null);

  // Cinematic Phase Transition Curtain Stinger
  const prevPhaseKeyRef = useRef<string | null>(null);
  const [stinger, setStinger] = useState<{
    key: string;
    badge: string;
    title: string;
    subtitle: string;
    accent: string;
  } | null>(null);

  const rankedRows = useMemo(() => {
    if (!view) return [];
    if (view.leaderboard.length > 0) return view.leaderboard;
    return view.trains.map((t, idx) => ({
      trainId: t.id,
      rank: idx + 1,
      numberLabel: t.numberLabel,
      displayName: t.displayName,
      color: t.color,
      score: t.score,
      deliveriesCompleted: t.deliveriesCompleted,
      passContributionsCount: 0,
    }));
  }, [view]);

  // 순위가 바뀌면 행이 미끄러지고, 오른 점수는 +N으로 잠깐 뜬다
  const rankListRef = useRef<HTMLDivElement | null>(null);
  useRankFlip(rankListRef, rankedRows.map((r) => r.trainId).join(','));
  const scoreDeltas = useScoreDeltas(rankedRows);
  // 점수가 바뀔 때마다 닫힌 점수판을 잠깐 띄운다.
  const scorePeekKey = rankedRows.map((r) => `${r.trainId}:${r.score}`).join('|');

  const topFive = rankedRows.slice(0, 5);
  const restRows = rankedRows.slice(5);
  const restPageSize = 2;
  const restPageCount = Math.max(1, Math.ceil(restRows.length / restPageSize));

  // U-4: Auto-rotate ranks 6+ every 5s so 12 trains fit in 1280x720 with zero scroll and >=20px font
  useEffect(() => {
    if (restRows.length <= restPageSize) {
      setRotatePage(0);
      return;
    }
    const id = window.setInterval(() => {
      setRotatePage((p) => (p + 1) % restPageCount);
    }, 5000);
    return () => window.clearInterval(id);
  }, [restRows.length, restPageCount]);

  // Trigger dramatic phase scene curtain stinger on phase/round transitions
  const phaseRoundKey = view ? `${view.round}:${view.phase}` : null;
  useEffect(() => {
    if (!view || !phaseRoundKey) return;
    if (prevPhaseKeyRef.current === null) {
      prevPhaseKeyRef.current = phaseRoundKey;
      return;
    }
    if (prevPhaseKeyRef.current === phaseRoundKey) return;
    prevPhaseKeyRef.current = phaseRoundKey;

    const spec = PHASE_STINGERS[view.phase];
    if (!spec || prefersReducedMotion()) return;

    if (view.phase === 'DEBRIEF') soundEngine.playDelivery();
    else if (view.phase === 'RESOLVE') soundEngine.playWhistle();

    setStinger({ key: phaseRoundKey, ...spec });
    const timer = window.setTimeout(() => {
      setStinger((cur) => (cur?.key === phaseRoundKey ? null : cur));
    }, 1450);
    return () => window.clearTimeout(timer);
  }, [phaseRoundKey, view]);

  // Reset local skip dismissal whenever teacher restarts briefing
  const syncActive = Boolean(view?.tutorialSync?.active);
  const syncStepIdx = view?.tutorialSync?.stepIdx ?? 0;
  const syncBeatIdx = view?.tutorialSync?.beatIdx ?? 0;
  const syncKey = syncActive ? `active` : 'inactive';
  useEffect(() => {
    if (!syncActive) {
      setDismissedSyncKey(null);
    }
  }, [syncActive]);

  if (error) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div className="editorial-card" style={{ maxWidth: 460, textAlign: 'center', display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>전광판 연결 실패</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 20 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>처음으로</button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="lbg-stage" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink-secondary)' }}>
          3D 교실 전광판 불러오는 중...
        </div>
      </div>
    );
  }

  if (view.relay) return <RelayHost b={view} error={error} connected={connected} />;

  const stepIdx = PHASE_INDEX[view.phase];
  const isUrgent = view.timerRemainingSec <= 15 && view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF';
  const avgScore =
    rankedRows.length > 0
      ? (rankedRows.reduce((acc, r) => acc + r.score, 0) / rankedRows.length).toFixed(1)
      : '0.0';
  const activeRestPage = rotatePage % restPageCount;
  const visibleRestRows = restRows.slice(
    activeRestPage * restPageSize,
    activeRestPage * restPageSize + restPageSize,
  );

  const showProjectorBriefing =
    localBriefingOpen || (syncActive && dismissedSyncKey !== syncKey);

  // Grand Champion Podium slots (2nd left, 1st center, 3rd right)
  const podiumFirst = rankedRows[0] ?? null;
  const podiumSecond = rankedRows[1] ?? null;
  const podiumThird = rankedRows[2] ?? null;

  return (
    <div className="display-editorial-shell">
      {/* CALM EDITORIAL TOP BAR — Back-of-room legible (>=20px core readouts) */}
      <header className="atelier-topbar display-topbar">
        <div className="atelier-brand">
          <img src="./assets/png/locomotive-icon.png" alt="" className="atelier-brand-img" />
          <span className="atelier-brand-name" style={{ fontSize: 22 }}>분기점</span>
          <span className="badge badge-slate mono" style={{ marginLeft: 4, fontSize: 20, padding: '4px 12px' }}>
            #{view.roomCode}
          </span>
        </div>

        {/* Center 4-Step Phase Strip */}
        {view.phase === 'LOBBY' ? (
          <span className="jx-topbar-status">입장 받는 중</span>
        ) : (
        <div className="atelier-segmented" aria-label="라운드 진행 단계">
          {PHASE_STEPS.map((st) => (
            <span
              key={st.key}
              className={`atelier-seg-item ${
                stepIdx === st.idx ? 'is-active' : stepIdx > st.idx ? 'is-done' : ''
              }`}
              style={{ fontSize: 20, padding: '6px 15px' }}
            >
              {st.label}
            </span>
          ))}
        </div>
        )}

        {/* Right: Briefing + Round + Clock + Sound + Exit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            style={{ minHeight: 38, fontSize: 15 }}
            onClick={() => {
              soundEngine.playClick();
              setLocalBriefingOpen(true);
            }}
            title="학생들과 전광판에서 함께 보는 모션 규칙 브리핑을 엽니다"
          >
            <MonitorIcon size={16} /> 규칙 브리핑
          </button>
          {view.phase !== 'LOBBY' && (
            <span className="badge badge-slate mono" style={{ fontSize: 20, padding: '5px 12px' }}>
              {view.isPractice ? '연습 R' : `R ${view.round}/${view.totalRounds}`}
            </span>
          )}
          {view.phase !== 'LOBBY' && view.phase !== 'DEBRIEF' && (
            <span
              className={`badge mono ${isUrgent ? 'badge-red' : 'badge-amber'}`}
              style={{ fontSize: 22, padding: '5px 14px', fontWeight: 900 }}
            >
              <ClockIcon size={18} color={isUrgent ? '#891629' : '#6A4205'} />
              {view.paused ? '일시정지' : formatClock(view.timerRemainingSec)}
            </span>
          )}
          <AudioControls buttonStyle={{ padding: '5px 9px', minHeight: 38 }} />
          <button className="btn btn-sm btn-ghost" style={{ minHeight: 38, fontSize: 15 }} onClick={onExit}>
            나가기
          </button>
        </div>
      </header>

      {/* BODY: LOBBY / GRAND CHAMPION FINALE / LIVE 3D BOARD + BACK-OF-ROOM LEGIBLE RIGHT RAIL */}
      {view.phase === 'LOBBY' ? (
        <DisplayLobby
          view={view}
          qrUrl={qrUrl}
          onOpenBriefing={() => {
            soundEngine.playClick();
            setLocalBriefingOpen(true);
          }}
        />
      ) : view.phase === 'DEBRIEF' ? (
        <main className="champion-finale-scroll">
          {/* GRAND CHAMPION ANIMATED PODIUM STAGE */}
          <section className="champion-stage fx-float-in" aria-label="최종 우승자 시상대">
            <img
              src="./assets/png/railway-valley-bg.jpg"
              alt=""
              aria-hidden="true"
              className="champion-bg-plate"
            />
            <div className="champion-sunbeams" aria-hidden="true" />
            <ChampionConfettiCanvas />

            <div className="champion-header">
              <span className="badge badge-amber mono" style={{ fontSize: 15, padding: '5px 14px' }}>
                GRAND FINALE · {view.totalRounds} ROUNDS COMPLETE
              </span>
              <h1 className="champion-title">분기점 최종 우승자</h1>
              <p className="champion-sub">
                배송(+4) · 통행 기여(+1) · 잔여 크레딧 합산 · 반 평균 <strong className="mono">{avgScore}점</strong>
              </p>
            </div>

            {/* 3-Tier Animated Podium (2nd - 1st - 3rd) */}
            <div className="champion-podium-grid">
              {/* 2ND PLACE */}
              {podiumSecond && (
                <div className="podium-col is-second">
                  <div className="podium-card" style={{ borderTopColor: podiumSecond.color }}>
                    <span className="podium-medal mono">
                      <MedalIcon size={16} color="#64748B" /> 2위
                    </span>
                    <div className="podium-name">
                      {podiumSecond.numberLabel}호 {podiumSecond.displayName}
                    </div>
                    <div className="podium-score mono">{podiumSecond.score}점</div>
                    <div className="podium-meta">
                      배송 {podiumSecond.deliveriesCompleted} · 기여 {podiumSecond.passContributionsCount}
                    </div>
                  </div>
                  <div className="podium-block is-second-block mono">2</div>
                </div>
              )}

              {/* 1ST PLACE CHAMPION */}
              {podiumFirst && (
                <div className="podium-col is-first">
                  <div className="champion-crest-stack">
                    <span className="fx-gain-ring is-gold" aria-hidden="true" />
                    <img
                      src="./assets/png/champion-laurel-crest.png"
                      alt=""
                      aria-hidden="true"
                      className="champion-laurel-img"
                    />
                    <img
                      src="./assets/png/trophy-train.png"
                      alt="분기점 황금 기관차 트로피"
                      className="champion-trophy-img"
                    />
                    <span className="champion-stamp fx-stamp-pop">우승 기관사!</span>
                  </div>
                  <div className="podium-card is-first-card" style={{ borderTopColor: podiumFirst.color }}>
                    <span className="podium-medal is-gold mono">
                      <CrownIcon size={17} color="#B45309" /> 1위 CHAMPION
                    </span>
                    <div className="podium-name is-first-name">
                      {podiumFirst.numberLabel}호 {podiumFirst.displayName}
                    </div>
                    <div className="podium-score is-first-score mono">{podiumFirst.score}점</div>
                    <div className="podium-meta">
                      배송 {podiumFirst.deliveriesCompleted} · 기여 {podiumFirst.passContributionsCount}
                    </div>
                  </div>
                  <div className="podium-block is-first-block mono">1</div>
                </div>
              )}

              {/* 3RD PLACE */}
              {podiumThird && (
                <div className="podium-col is-third">
                  <div className="podium-card" style={{ borderTopColor: podiumThird.color }}>
                    <span className="podium-medal mono">
                      <MedalIcon size={16} color="#B45309" /> 3위
                    </span>
                    <div className="podium-name">
                      {podiumThird.numberLabel}호 {podiumThird.displayName}
                    </div>
                    <div className="podium-score mono">{podiumThird.score}점</div>
                    <div className="podium-meta">
                      배송 {podiumThird.deliveriesCompleted} · 기여 {podiumThird.passContributionsCount}
                    </div>
                  </div>
                  <div className="podium-block is-third-block mono">3</div>
                </div>
              )}
            </div>
          </section>

          {/* FULL STANDINGS GRID */}
          <div className="editorial-card" style={{ display: 'grid', gap: 16 }}>
            <h2 className="editorial-card-title" style={{ margin: 0, fontSize: 22 }}>
              전체 열차 최종 순위 ({rankedRows.length}팀)
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {rankedRows.map((row) => (
                <div
                  key={row.trainId}
                  className="editorial-score-row"
                  style={{
                    borderLeftColor: row.color,
                    background: row.rank === 1 ? '#FDF4DC' : '#FAF6EE',
                    padding: '14px 16px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 20, fontWeight: 900 }}>
                      {row.rank}위 · {row.numberLabel}호 {row.displayName}
                    </div>
                    <div style={{ fontSize: 16, color: 'var(--ink-secondary)', marginTop: 3, fontWeight: 700 }}>
                      배송 {row.deliveriesCompleted} · 기여 {row.passContributionsCount}
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 26, fontWeight: 900, color: '#066E50' }}>
                    {row.score}점
                  </div>
                </div>
              ))}
            </div>
          </div>

          {view.topMissedQuestions.length > 0 && (
            <div className="editorial-card">
              <h3 className="editorial-card-title" style={{ fontSize: 22 }}>수업 복기 · 오답률 높은 문항</h3>
              <div style={{ display: 'grid', gap: 10 }}>
                {view.topMissedQuestions.map((q, idx) => (
                  <div key={q.questionId} style={{ padding: '14px 16px', borderRadius: 11, background: '#FAF6EE' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                      <strong style={{ fontSize: 20 }}>{idx + 1}. {q.question}</strong>
                      <span className="badge badge-red" style={{ fontSize: 18, padding: '4px 12px' }}>오답 {q.wrongRate}%</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: 20, color: '#066E50', fontWeight: 900 }}>정답: {q.answer}</div>
                    {q.explanation && <div style={{ marginTop: 4, fontSize: 18, color: 'var(--ink-secondary)', fontWeight: 600 }}>{q.explanation}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="display-editorial-body display-legible-body is-board-first has-side-dock">
          {/* CENTERPIECE: FULL INTERACTIVE 3D THREE.JS DIORAMA BOARD WITH REAL MOVING TRAINS */}
          <section className="display-board-frame">
            <div className="display-board-head" style={{ fontSize: 20, padding: '2px 8px 8px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>철도 지도 · {view.map.preset} · 열차 {view.trains.length}대</span>
                {view.hotspotActive && (
                  <span className="jx-live-pill is-hot">
                    <FlameIcon size={15} color="#EA580C" /> 핫스팟
                  </span>
                )}
                {view.phase === 'RESOLVE' && (
                  <span className="jx-live-pill is-run">
                    <TrainIcon size={15} color="#066E50" /> 열차 운행 중
                  </span>
                )}
              </span>
              <span style={{ fontSize: 18, fontWeight: 800, color: connected ? '#066E50' : '#B87810' }}>
                ● {connected ? '실시간 동기화' : '재연결 중'}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <LazyTransitBoard3D board={view} animateResolve={true} />
              <RoundCallouts view={view} />
              <FinalCountdown view={view} />
            </div>
          </section>

          {/* 점수판·판정: 평소엔 닫힌 오른쪽 패널. 점수가 바뀌면 잠깐 떴다가 들어간다. */}
          <SidePanel
            dock
            title="점수판 · 판정"
            tabLabel="점수판"
            tabIcon={<TrophyIcon size={18} color="#F2C96B" />}
            storageKey="junction.display.side"
            peekKey={scorePeekKey}
            peekMs={7000}
            width={390}
          >
          <div className="display-right-rail display-right-rail-legible">
            {/* Card 1: Public Verdict / Current Activity (ZERO private prices!) */}
            <div className="editorial-card display-rail-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h2 className="editorial-card-title" style={{ margin: 0, fontSize: 20 }}>
                  {view.phase === 'RESOLVE' ? '운행 판정' : '공개 현황'}
                </h2>
                <span style={{ fontSize: 14, color: 'var(--ink-muted)', fontWeight: 700 }}>비공개 가격 숨김</span>
              </div>

              <div style={{ display: 'grid', gap: 6 }}>
                {view.phase === 'RESOLVE' && view.lastResolution ? (
                  view.lastResolution.publicEvents.slice(0, 2).map((ev) => (
                    <div
                      key={ev.id}
                      className="editorial-verdict-box display-verdict-box fx-beat-enter"
                      style={{
                        borderLeftColor:
                          ev.kind === 'delivery'
                            ? '#D4961A'
                            : ev.kind === 'pass'
                              ? '#066E50'
                              : ev.kind === 'blocked'
                                ? '#C52840'
                                : '#1C5D8F',
                      }}
                    >
                      {ev.text}
                    </div>
                  ))
                ) : view.publicPostings.length > 0 ? (
                  view.publicPostings.slice(0, 2).map((p) => {
                    const reqTrain = view.trains.find((t) => t.id === p.requesterTrainId);
                    const edge = view.map.edges[p.edgeId];
                    const loc = edge?.bridgeName ?? `${view.map.stations[edge?.from ?? '']?.code ?? ''} 구간`;
                    return (
                      <div key={p.id} className="editorial-verdict-box display-verdict-box">
                        {reqTrain?.numberLabel}호 · {loc} <span className="mono">{p.price}C</span>
                      </div>
                    );
                  })
                ) : (
                  <div
                    className="editorial-verdict-box display-verdict-box"
                    style={{ borderLeftColor: '#94A3B8', color: 'var(--ink-secondary)' }}
                  >
                    {view.phase === 'QUIZ'
                      ? '폰에서 퀴즈 3문항 진행 중'
                      : view.phase === 'NEGOTIATE'
                        ? '선로 협상·건설 예약 중'
                        : '최종 경로·통행표 확정 중'}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Top 5 + Class Average + Auto-rotating remaining ranks (Fits 12 trains in 720p, zero scroll) */}
            <div
              ref={rankListRef}
              className="editorial-card display-rail-card"
              style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                <h2 className="editorial-card-title" style={{ margin: 0, fontSize: 20 }}>
                  상위 5열차
                </h2>
                <span className="badge badge-green mono" style={{ fontSize: 16, padding: '3px 10px' }}>
                  반 평균 {avgScore}점
                </span>
              </div>

              {(() => {
                const maxScore = Math.max(4, ...rankedRows.map((r) => r.score));
                return (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {topFive.map((row) => (
                      <div
                        key={row.trainId}
                        data-flip-id={row.trainId}
                        className={`editorial-score-row display-score-row jx-meter-row ${scoreDeltas[row.trainId] ? 'jx-row-gain' : ''}`}
                        style={{
                          borderLeftColor: row.color,
                          position: 'relative',
                          ['--row-color' as string]: row.color,
                          ['--row-pct' as string]: `${Math.max(8, Math.round((row.score / maxScore) * 100))}%`,
                        }}
                      >
                        <span className="jx-meter-fill" aria-hidden="true" />
                        {scoreDeltas[row.trainId] ? (
                          <span className="jx-score-pop mono">+{scoreDeltas[row.trainId]}</span>
                        ) : null}
                        <div className="display-score-name" style={{ position: 'relative', zIndex: 1 }}>
                          <span className="mono" style={{ color: 'var(--ink-muted)', marginRight: 6 }}>{row.rank}.</span>
                          {row.numberLabel}호 {row.displayName}
                          {row.deliveriesCompleted > 0 && (
                            <span className="jx-deliv-pips" aria-label={`배송 ${row.deliveriesCompleted}회`}>
                              {Array.from({ length: Math.min(4, row.deliveriesCompleted) }, (_, idx) => (
                                <i key={idx} />
                              ))}
                            </span>
                          )}
                        </div>
                        <div className="mono display-score-pts" style={{ position: 'relative', zIndex: 1 }}>
                          {row.score}점
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {restRows.length > 0 && (
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1.5px dashed #DDD3C0', display: 'grid', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, fontWeight: 800, color: 'var(--ink-muted)' }}>
                    <span>나머지 순위 자동 순환</span>
                    <span className="mono">
                      {activeRestPage + 1}/{restPageCount}
                    </span>
                  </div>
                  {visibleRestRows.map((row) => (
                    <div
                      key={row.trainId}
                      data-flip-id={row.trainId}
                      className={`editorial-score-row display-score-row ${scoreDeltas[row.trainId] ? 'jx-row-gain' : ''}`}
                      style={{ borderLeftColor: row.color, background: '#F6F1E6', position: 'relative' }}
                    >
                      {scoreDeltas[row.trainId] ? (
                        <span className="jx-score-pop mono">+{scoreDeltas[row.trainId]}</span>
                      ) : null}
                      <div className="display-score-name">
                        <span className="mono" style={{ color: 'var(--ink-muted)', marginRight: 6 }}>{row.rank}.</span>
                        {row.numberLabel}호 {row.displayName}
                      </div>
                      <div className="mono display-score-pts">
                        {row.score}점
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          </SidePanel>
        </main>
      )}

      {/* CINEMATIC PHASE SCENE CURTAIN STINGER */}
      {stinger && (
        <div
          key={stinger.key}
          className="phase-stinger-overlay"
          style={{ ['--stinger-accent' as string]: stinger.accent }}
          aria-live="assertive"
        >
          <div className="phase-stinger-card">
            <img
              src="./assets/png/locomotive-icon.png"
              alt=""
              aria-hidden="true"
              className="phase-stinger-loco"
            />
            <span className="phase-stinger-badge mono">{stinger.badge}</span>
            <h2 className="phase-stinger-title">{stinger.title}</h2>
            <p className="phase-stinger-sub">{stinger.subtitle}</p>
          </div>
        </div>
      )}

      {/* 게임 중: 나간 학생이 다시 찍을 QR · 반복 끊김 경고 (두 게임 공통 독) */}
      {view.phase !== 'LOBBY' && (
        <LiveJoinDock
          roomCode={view.roomCode}
          qrSrc={qrUrl}
          people={(view.presence ?? []).map((p) => ({
            id: p.id,
            name: p.name,
            connected: p.connected,
            group: p.trainNumber ? `${p.trainNumber}호` : undefined,
          }))}
          rejoinNote="다른 기기라면 이름과 4자리 PIN으로 들어와요."
          quiet={view.phase === 'DEBRIEF'}
        />
      )}
      {/* 마감 10초 테두리 · 판정 때 색종이 · 라운드 빛줄기 (큰 숫자는 FinalCountdown 이 맡는다) */}
      {view.phase !== 'LOBBY' && (
        <StageFlair
          sec={view.phase === 'DEBRIEF' || view.phase === 'RESOLVE' ? null : view.timerRemainingSec}
          paused={view.paused}
          bigCountdown={false}
          burstKey={view.phase === 'RESOLVE' ? `resolve-${view.round}` : view.phase === 'DEBRIEF' ? 'debrief' : null}
          burstColors={view.trains.map((t) => t.color)}
          sweepKey={view.isPractice ? null : view.round}
          sweepLabel={`${view.round}라운드`}
        />
      )}

      {/* FULL-SCREEN SYNCED CLASSROOM DISPLAY MOTION BRIEFING (Skippable Anytime) */}
      <GuidedTutorial
        relay={view.phase === 'LOBBY' && view.relayLobby !== false}
        turns={view.relayTurns !== false}
        open={showProjectorBriefing}
        context="display"
        projectorMode={true}
        syncedStepIdx={localBriefingOpen ? undefined : syncStepIdx}
        syncedBeatIdx={localBriefingOpen ? undefined : syncBeatIdx}
        onClose={() => {
          setLocalBriefingOpen(false);
          if (syncActive) setDismissedSyncKey(syncKey);
        }}
      />
    </div>
  );
};
