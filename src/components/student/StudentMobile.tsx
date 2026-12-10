import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  evaluateDeliveryOption,
  getAdjacentEdges,
  getBuildableCandidateEdges,
  getOtherStation,
} from '../../../games/junction/shared/maps.js';
import type {
  OfferType,
  PublicPosting,
  RailEdge,
  StudentPrivateView,
} from '../../../games/junction/shared/types.js';
import { soundEngine } from '../../../platform/audio/soundEngine.js';
import { resetTransportModeCache } from '../../../platform/transport/backendMode.js';
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { LazyTransitBoard3D } from '../board/LazyTransitBoard3D.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { StudentMoments } from './StudentMoments.js';
import { BonusQuizCard, SecretMissionCard, useSecretTrainBadge } from './StudentSurprises.js';
import {
  AlertIcon,
  AnchorIcon,
  BoltIcon,
  BookIcon,
  BulbIcon,
  ClockIcon,
  CoinIcon,
  CompassIcon,
  DriverCapIcon,
  HandshakeIcon,
  MapIcon,
  MonitorIcon,
  PauseIcon,
  SparkIcon,
  TicketIcon,
  TrainIcon,
  TrophyIcon,
  WrenchIcon,
} from '../icons/GameIcons.js';
import '../junction/junction-polish.css';

/** 퀴즈 보기 번호 색 (파랑·빨강·초록·황동) — 글을 읽기 전에 색으로 먼저 구분된다 */
const QUIZ_KEY_COLORS = ['#1c5d8f', '#c52840', '#066e50', '#c48417'];

interface StudentMobileProps {
  roomCode: string;
  playerId: string;
  pin: string;
  onOpenTutorial: () => void;
  onExit: () => void;
}

export const StudentMobile: React.FC<StudentMobileProps> = ({
  roomCode,
  playerId,
  pin,
  onOpenTutorial,
  onExit,
}) => {
  const { view, connected, error, toast, transportMode, send, retryConnection } =
    useRoomConnection<StudentPrivateView>({
      roomCode,
      role: 'student',
      playerId,
      pin,
    });

  const [shortAnswer, setShortAnswer] = useState('');
  const [selectedEdge, setSelectedEdge] = useState<RailEdge | null>(null);
  const [selectedPosting, setSelectedPosting] = useState<PublicPosting | null>(null);
  const [offerPrice, setOfferPrice] = useState(2);
  const [offerType, setOfferType] = useState<OfferType>('paid_pass');
  const [tab, setTab] = useState<'map' | 'deals' | 'route'>('map');
  const [partnerNoteInput, setPartnerNoteInput] = useState('');
  // U-5: Student phone defaults to lightweight 2D canvas; 3D Three.js is opt-in and lazy-loaded
  const [use3DBoard, setUse3DBoard] = useState(false);
  const [showTextSummary, setShowTextSummary] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  /** 경로 탭에서 눌러 둔 다음 칸(확인 버튼을 눌러야 경로에 들어간다) */
  const [pendingRouteEdge, setPendingRouteEdge] = useState<RailEdge | null>(null);
  /** 게임 시작·새 목적지 때 잠깐 크게 띄우는 목적역 안내 */
  const [destIntro, setDestIntro] = useState<{ key: string } | null>(null);
  const [hudPop, setHudPop] = useState<{ id: number; text: string; tone: 'gold' | 'emerald' } | null>(null);
  const prevMetricsRef = useRef<{ score: number; wallet: number } | null>(null);

  const myTrain = view?.myTrain ?? null;
  const pub = view?.publicBoard ?? null;

  // Scroll-reactive sticky header elevation on mobile phones
  useEffect(() => {
    // 머리띠가 접히면 문서 높이가 줄어 스크롤 위치가 당겨진다. 접기·펴기 기준을 떨어뜨려 깜빡임을 막는다.
    const onScroll = () => {
      const y = window.scrollY;
      setIsScrolled((prev) => (prev ? y > 4 : y > 120));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Floating +N micro-pop feedback when student's score or credit wallet increases
  useEffect(() => {
    if (!myTrain) return;
    const prev = prevMetricsRef.current;
    prevMetricsRef.current = { score: myTrain.score, wallet: myTrain.walletTotal };
    if (!prev) return;

    const dScore = myTrain.score - prev.score;
    const dWallet = myTrain.walletTotal - prev.wallet;
    if (dScore > 0) {
      setHudPop({ id: Date.now(), text: `+${dScore}점!`, tone: 'gold' });
    } else if (dWallet > 0) {
      setHudPop({ id: Date.now(), text: `+${dWallet}C`, tone: 'emerald' });
    }
  }, [myTrain?.score, myTrain?.walletTotal]);

  useEffect(() => {
    if (!hudPop) return;
    const timer = window.setTimeout(() => setHudPop(null), 1300);
    return () => window.clearTimeout(timer);
  }, [hudPop]);

  const buildableEdges = useMemo(() => {
    if (!pub || !myTrain) return new Set<string>();
    return new Set(getBuildableCandidateEdges(pub.map, myTrain.stationId, 3).map((e) => e.id));
  }, [pub, myTrain]);

  const deliveryComparison = useMemo(() => {
    if (!pub || !myTrain) return null;
    return evaluateDeliveryOption(
      pub.map,
      myTrain.id,
      myTrain.stationId,
      myTrain.currentDestinationId,
    );
  }, [pub, myTrain]);

  const routeTailStationId = useMemo(() => {
    if (!pub || !myTrain) return null;
    let curr = myTrain.stationId;
    for (const eid of myTrain.draft.routeEdgeIds) {
      const edge = pub.map.edges[eid];
      if (!edge) break;
      curr = getOtherStation(edge, curr);
    }
    return curr;
  }, [pub, myTrain]);

  const nextStepEdges = useMemo(() => {
    if (!pub || !routeTailStationId || !myTrain) return [];
    if (myTrain.draft.routeEdgeIds.length >= 3) return [];
    return getAdjacentEdges(pub.map, routeTailStationId);
  }, [pub, routeTailStationId, myTrain]);

  // 목적역 안내: 게임이 시작되거나 목적지가 바뀌면 한 번 크게 띄운다(새로고침해도 다시 뜨지 않게 기억).
  const destIntroKey =
    myTrain && pub && pub.phase !== 'LOBBY' && pub.phase !== 'DEBRIEF' && !view?.me.isSpectator
      ? `jx.destIntro.${roomCode}.${myTrain.id}.${myTrain.deliveriesCompleted}.${myTrain.currentDestinationId}`
      : null;
  useEffect(() => {
    if (!destIntroKey) return;
    try {
      if (window.sessionStorage.getItem(destIntroKey)) return;
      window.sessionStorage.setItem(destIntroKey, '1');
    } catch {
      /* 저장 못 해도 안내는 띄운다 */
    }
    setDestIntro({ key: destIntroKey });
  }, [destIntroKey]);
  useEffect(() => {
    if (!destIntro) return undefined;
    const t = window.setTimeout(() => setDestIntro(null), 6500);
    return () => window.clearTimeout(t);
  }, [destIntro]);

  // 경로가 바뀌거나 단계·탭이 바뀌면 눌러 둔 다음 칸을 지운다.
  const routeSig = myTrain?.draft.routeEdgeIds.join(',') ?? '';
  useEffect(() => {
    setPendingRouteEdge(null);
  }, [routeSig, tab, pub?.phase]);

  // 숨은 기믹: 번호판 7번 두드리기(숨은 동전), 꾹 누르기(경적)
  const secretBadge = useSecretTrainBadge(send, Boolean(myTrain));

  if (error) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 28, justifyContent: 'center', textAlign: 'center', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>연결 오류</h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>다시 입장하기</button>
        </div>
      </div>
    );
  }

  if (!view || !pub) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 28, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
          <TrainIcon size={40} color="#066E50" />
          <div style={{ fontWeight: 800, fontSize: 16 }}>방 {roomCode}에 연결 중...</div>
        </div>
      </div>
    );
  }

  const { me, myQuiz, myOffers, myReceipt } = view;
  const roleLabel = me.isSpectator
    ? '관전 모드'
    : me.role === 'driver'
      ? '기관사 · 경로/건설'
      : me.role === 'stationmaster'
        ? '역장 · 협상/통행표'
        : '1인 열차 운영';

  const nowActionGuide = (() => {
    if (me.isSpectator) return '지금 라운드를 구경하고 있어요.';
    if (pub.phase === 'LOBBY') return '선생님이 시작할 때까지 기다려요.';
    if (pub.phase === 'QUIZ') return '3문제를 풀어 크레딧을 모아요.';
    if (pub.phase === 'NEGOTIATE') {
      if (me.partnerTakeoverAllowed) return '짝 대신 건설·협상 모두 할 수 있어요.';
      if (me.role === 'driver') return '지도에서 지을 선로 1개를 골라요.';
      if (me.role === 'stationmaster') return '남의 선로를 눌러 통행을 협상해요.';
      return '선로 1개를 짓거나, 남의 선로를 협상해요.';
    }
    if (pub.phase === 'FINALIZE') {
      if (me.partnerTakeoverAllowed) return '[경로] 탭에서 경로와 통행표를 확정해요.';
      if (me.role === 'driver') return '[경로] 탭에서 3칸 경로를 확정해요.';
      if (me.role === 'stationmaster') return '[경로] 탭에서 통행표 1장을 골라요.';
      return '[경로] 탭에서 경로와 통행표를 확정해요.';
    }
    if (pub.phase === 'RESOLVE') return '모든 열차가 출발했어요! 결과를 확인해요.';
    return '게임 끝! 전광판에서 순위를 봐요.';
  })();

  const phaseMeta: Record<string, { step: string; label: string; icon: React.ReactNode }> = {
    LOBBY: { step: '대기', label: '입장 완료', icon: <TicketIcon size={20} color="#066E50" /> },
    PRACTICE_INTRO: { step: '연습', label: '연습 안내', icon: <TicketIcon size={20} color="#1C5D8F" /> },
    QUIZ: { step: '1단계', label: '퀴즈', icon: <BulbIcon size={20} color="#D97706" /> },
    NEGOTIATE: { step: '2단계', label: '협상·건설', icon: <HandshakeIcon size={20} color="#066E50" /> },
    FINALIZE: { step: '3단계', label: '경로 확정', icon: <CompassIcon size={20} color="#1C5D8F" /> },
    RESOLVE: { step: '4단계', label: '동시 출발', icon: <TrainIcon size={20} color="#C48417" /> },
    DEBRIEF: { step: '종료', label: '최종 결과', icon: <TrophyIcon size={20} color="#D97706" /> },
  };
  const phaseInfo = phaseMeta[pub.phase] ?? phaseMeta.LOBBY;
  const showClock = pub.phase !== 'LOBBY' && pub.phase !== 'DEBRIEF';
  const clockUrgent = showClock && !pub.paused && pub.timerRemainingSec <= 10;

  const handleEdgeTap = (edge: RailEdge) => {
    soundEngine.playClick();
    setSelectedPosting(null);
    setSelectedEdge(edge);

    // 경로 탭: 바로 넣지 않고 지도에 "여기로 이동" 미리보기를 그린 뒤, 아래 확인 버튼으로 넣는다.
    if (tab === 'route' && me.canEditRouteAndBuild && myTrain && (pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE')) {
      if (nextStepEdges.some((e) => e.id === edge.id)) {
        setPendingRouteEdge(edge);
      } else {
        setPendingRouteEdge(null);
      }
    }
  };

  const agreedGrantableOffers = myOffers.filter(
    (o) =>
      o.status === 'agreed' &&
      myTrain &&
      ((o.type === 'paid_pass' && o.sellerTrainId === myTrain.id) ||
        (o.type !== 'paid_pass' &&
          (o.proposerTrainId === myTrain.id || o.counterpartyTrainId === myTrain.id))),
  );

  const activeDealCount = myOffers.filter((o) => o.status === 'pending' || o.status === 'agreed').length;

  const inPlanPhase = pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE';
  /** 지도 탭에서 고른 건설 후보(없으면 이미 예약한 건설 칸)를 내 열차 색으로 미리 그린다 */
  const buildPreviewEdgeId =
    tab === 'map' && selectedEdge?.kind === 'candidate'
      ? selectedEdge.id
      : myTrain && myTrain.draft.buildChoice.kind === 'build'
        ? myTrain.draft.buildChoice.edgeId
        : null;
  const boardPreview =
    !myTrain || !inPlanPhase
      ? null
      : tab === 'route' && pendingRouteEdge
        ? { kind: 'route' as const, edgeId: pendingRouteEdge.id, color: myTrain.color, fromStationId: routeTailStationId }
        : tab !== 'deals' && buildPreviewEdgeId
          ? { kind: 'build' as const, edgeId: buildPreviewEdgeId, color: myTrain.color }
          : null;
  const routeOptionIds =
    tab === 'route' && me.canEditRouteAndBuild && inPlanPhase
      ? new Set(nextStepEdges.map((e) => e.id))
      : undefined;

  const renderBoard = (compactMode: boolean, interactive: boolean) => {
    const commonProps = {
      board: pub,
      compact: compactMode,
      highlightTrainId: myTrain?.id ?? null,
      selectedEdgeId: interactive ? (selectedEdge?.id ?? null) : null,
      draftRouteEdgeIds: interactive && myTrain ? myTrain.draft.routeEdgeIds : [],
      buildableEdgeIds: interactive && me.canEditRouteAndBuild ? buildableEdges : undefined,
      selectedBuildEdgeId:
        interactive && myTrain && myTrain.draft.buildChoice.kind === 'build'
          ? myTrain.draft.buildChoice.edgeId
          : null,
      onEdgeClick: interactive ? handleEdgeTap : undefined,
      onPostingClick: interactive
        ? (posting: PublicPosting) => {
            soundEngine.playClick();
            setSelectedPosting(posting);
            setSelectedEdge(pub.map.edges[posting.edgeId] ?? null);
          }
        : undefined,
    };

    return (
      <div
        className="card"
        style={{ padding: 8 }}
        aria-describedby={interactive && myTrain ? 'jx-board-text-summary' : undefined}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            padding: '2px 4px 8px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-secondary)' }}>
            {use3DBoard ? '3D 보드 (드래그 회전)' : '2D 보드 (선로 터치)'}
          </span>
          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            {interactive && myTrain && (
              <button
                type="button"
                className={`btn btn-sm ${showTextSummary ? 'btn-dark' : 'btn-outline'}`}
                style={{ minHeight: 34, padding: '4px 10px', fontSize: 14 }}
                aria-expanded={showTextSummary}
                aria-controls="jx-board-text-summary-panel"
                onClick={() => setShowTextSummary((v) => !v)}
              >
                {showTextSummary ? '글 요약 닫기' : '글로 보기'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              style={{ minHeight: 34, padding: '4px 10px', fontSize: 14 }}
              onClick={() => setUse3DBoard((v) => !v)}
            >
              {use3DBoard ? '2D 보드로 보기' : '3D 보드로 보기'}
            </button>
          </div>
        </div>
        {use3DBoard ? (
          <LazyTransitBoard3D {...commonProps} />
        ) : (
          <TransitBoardCanvas
            {...commonProps}
            focusStationId={myTrain ? myTrain.stationId : null}
            preview={interactive ? boardPreview : null}
            routeOptionEdgeIds={interactive ? routeOptionIds : undefined}
            routeStartStationId={interactive && myTrain ? myTrain.stationId : null}
          />
        )}
      </div>
    );
  };

  return (
    <div className="mobile-frame-outer">
      <div className="mobile-app">
        {/* B-7: Prominent LOCAL mode warning banner */}
        {transportMode === 'LOCAL' && (
          <div className="local-mode-banner" role="alert" style={{ padding: '10px 14px', fontSize: 14 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertIcon size={16} /> 선생님 화면과 연결되지 않았어요 (한 기기 체험)
            </span>
            <button
              type="button"
              className="btn btn-sm btn-dark"
              style={{ minHeight: 34, padding: '4px 10px' }}
              onClick={() => {
                resetTransportModeCache();
                retryConnection();
              }}
            >
              재시도
            </button>
          </div>
        )}

        {/* 열차 색 헤더 — 컬러 아틀라스 학생 화면처럼 내 열차 색을 크게 깔고 숫자 세 개만 보여 준다 */}
        <header
          className={`jx-m-head mobile-header ${isScrolled ? 'is-scrolled' : ''} ${isScrolled && myTrain ? 'is-mini' : ''}`}
          style={{
            ['--train' as string]: myTrain?.color ?? '#1b2632',
            ['--on-train' as string]: myTrain?.textOnColor ?? '#ffffff',
          }}
        >
          {hudPop && (
            <div
              key={hudPop.id}
              className={`mobile-hud-float ${hudPop.tone === 'gold' ? 'is-gold' : 'is-emerald'}`}
              aria-live="polite"
            >
              {hudPop.text}
            </div>
          )}
          {isScrolled && myTrain ? (
            // 내려 읽는 중에는 머리띠를 한 줄로 접어 조작 화면을 가리지 않는다.
            <div className="jx-m-mini" aria-label="내 열차 요약">
              <span className="jx-m-mini-num mono">{myTrain.numberLabel}호</span>
              <span className="jx-m-mini-stat">
                <CoinIcon size={14} />
                <b className="mono">{myTrain.walletAvailable}C</b>
              </span>
              <span className="jx-m-mini-stat">
                <TrophyIcon size={14} color="currentColor" />
                <b className="mono">{myTrain.score}</b>
              </span>
              <span className="jx-m-mini-dest">
                <AnchorIcon size={14} color="currentColor" />
                <b>{myTrain.currentDestinationLabel.split(' ')[0]}</b>
              </span>
              {showClock && (
                <span className={`jx-m-mini-clock mono ${clockUrgent ? 'is-urgent' : ''}`}>
                  {pub.paused
                    ? 'II'
                    : `${Math.floor(pub.timerRemainingSec / 60)}:${String(pub.timerRemainingSec % 60).padStart(2, '0')}`}
                </span>
              )}
            </div>
          ) : (
          <>
          <div className="jx-m-head-row">
            <span
              className={`jx-m-num mono ${secretBadge.honking ? 'jx-honk' : ''}`}
              {...secretBadge.badgeProps}
            >
              {myTrain ? `${myTrain.numberLabel}호` : <TrainIcon size={22} color="currentColor" />}
            </span>
            <div className="jx-m-who">
              <strong>{me.playerName}</strong>
              <span>
                <DriverCapIcon size={13} color="currentColor" /> {roleLabel}
                {me.partnerName ? ` · 짝 ${me.partnerName}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="jx-m-help"
              onClick={onOpenTutorial}
              aria-label="규칙 설명과 자주 묻는 질문 열기"
            >
              <BookIcon size={16} />
              <span>규칙·Q&amp;A</span>
            </button>
          </div>
          {myTrain && (
            <div className="jx-m-stats">
              <div className="jx-m-stat">
                <span className="jx-m-stat-label">
                  <CoinIcon size={14} /> 크레딧
                </span>
                <strong className="mono">{myTrain.walletAvailable}C</strong>
                {myTrain.walletReserved > 0 && <em className="mono">예약 {myTrain.walletReserved}C</em>}
              </div>
              <div className="jx-m-stat">
                <span className="jx-m-stat-label">
                  <TrophyIcon size={14} color="currentColor" /> 점수
                </span>
                <strong className="mono">{myTrain.score}</strong>
                {myTrain.hasPriorityBoost && (
                  <em>
                    <BoltIcon size={11} color="currentColor" /> 우선권
                  </em>
                )}
              </div>
              <div className="jx-m-stat is-dest">
                <span className="jx-m-stat-label">
                  <AnchorIcon size={14} color="currentColor" /> 목적지
                </span>
                <strong>{myTrain.currentDestinationLabel.split(' ')[0]}</strong>
              </div>
            </div>
          )}
          </>
          )}
        </header>

        {/* 단계 + 남은 시간 + 한 줄 안내 */}
        <div className={`jx-m-phase ${clockUrgent ? 'is-urgent' : ''}`}>
          <span className="jx-m-phase-icon" aria-hidden="true">{phaseInfo.icon}</span>
          <div className="jx-m-phase-text">
            <span className="jx-m-phase-step">
              {phaseInfo.step} · {phaseInfo.label}
              {pub.phase !== 'LOBBY' && pub.phase !== 'DEBRIEF' && (
                <em className="mono"> R{pub.round}/{pub.totalRounds}</em>
              )}
            </span>
            <span className="jx-m-phase-hint">{nowActionGuide}</span>
          </div>
          {showClock && (
            <span
              className="jx-m-clock mono"
              aria-label={
                pub.paused
                  ? '일시정지'
                  : `남은 시간 ${Math.floor(pub.timerRemainingSec / 60)}분 ${pub.timerRemainingSec % 60}초`
              }
            >
              {pub.paused ? (
                <PauseIcon size={18} color="currentColor" />
              ) : (
                `${Math.floor(pub.timerRemainingSec / 60)}:${String(pub.timerRemainingSec % 60).padStart(2, '0')}`
              )}
            </span>
          )}
        </div>

        {/* U-7: Partner Takeover / 15-second Disconnect Grace Banner on BOTH phones */}
        {me.partnerName &&
          (me.partnerTakeoverAllowed ||
            (typeof me.partnerTakeoverCountdownSec === 'number' &&
              me.partnerTakeoverCountdownSec > 0)) && (
          <div
            role="status"
            style={{
              background: me.partnerTakeoverAllowed ? '#FEF3C7' : '#FFFBEB',
              color: '#78350F',
              borderBottom: '1.5px solid #F59E0B',
              padding: '10px 15px',
              fontSize: 14,
              fontWeight: 800,
              lineHeight: 1.45,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {me.partnerTakeoverAllowed ? (
              <>
                <HandshakeIcon size={18} color="#92400E" />
                <span>대리 입력 켜짐 · 짝({me.partnerName}) 대신 기관사·역장 모두 입력할 수 있어요.</span>
              </>
            ) : (
              <>
                <ClockIcon size={18} color="#B45309" />
                <span>짝({me.partnerName}) 연결 대기 · {me.partnerTakeoverCountdownSec}초 후 대리 입력 열림</span>
              </>
            )}
          </div>
        )}

        {/* MAIN CONTENT BY PHASE */}
        <div style={{ padding: '14px 14px 18px', display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
          {view.mySecretMission && pub.phase !== 'LOBBY' && !me.isSpectator && (
            <SecretMissionCard mission={view.mySecretMission} />
          )}
          {/* R-7 #5: Spectator View when latecomer has no open odd-pair slot */}
          {me.isSpectator && pub.phase !== 'LOBBY' && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="ticket-card" style={{ padding: '16px 18px', display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 17, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <MonitorIcon size={18} color="#1C5D8F" /> 관전 모드로 참여 중
                  </strong>
                  <span className="badge badge-amber">R{pub.round}/{pub.totalRounds}</span>
                </div>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                  게임이 이미 시작되어 모든 열차가 편성되었어요. 실시간 보드와 순위를 함께 보면서 규칙을 익혀 보세요!
                </p>
              </div>
              {renderBoard(true, false)}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 6 }}>
                <strong style={{ fontSize: 15 }}>현재 열차 순위</strong>
                {pub.leaderboard.slice(0, 6).map((row) => (
                  <div key={row.trainId} className="editorial-score-row" style={{ borderLeftColor: row.color }}>
                    <span style={{ fontSize: 14.5, fontWeight: 800 }}>
                      {row.rank}위 · {row.numberLabel}호 {row.displayName}
                    </span>
                    <span className="mono" style={{ fontSize: 15.5, fontWeight: 900 }}>{row.score}점</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* LOBBY */}
          {pub.phase === 'LOBBY' && (
            <div className="ticket-card" style={{ textAlign: 'center', padding: '26px 22px', display: 'grid', gap: 14 }}>
              <img
                src="./assets/png/locomotive-hero.png"
                alt="분기점 브라스 기관차"
                style={{
                  width: 112,
                  height: 'auto',
                  objectFit: 'contain',
                  margin: '0 auto',
                  filter: 'drop-shadow(0 12px 16px rgba(24,34,45,0.20))',
                }}
              />
              <div>
                <h2 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 900, letterSpacing: '-0.025em' }}>
                  입장 완료!
                </h2>
                <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 15 }}>
                  <strong style={{ color: 'var(--ink-primary)' }}>{me.playerName}</strong>님, 방{' '}
                  <strong className="mono">{pub.roomCode}</strong>에 연결되었어요.
                </p>
              </div>

              <div
                style={{
                  padding: '13px 14px',
                  borderRadius: 12,
                  background: '#FFFFFF',
                  border: '1.5px dashed var(--border-strong)',
                  fontSize: 14,
                }}
              >
                재입장 PIN:{' '}
                <strong className="mono" style={{ fontSize: 19, color: '#066E50', letterSpacing: '0.08em' }}>
                  {me.pin}
                </strong>
                <div style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 4 }}>
                  새로고침하거나 연결이 끊겨도 이 번호로 바로 복구돼요
                </div>
              </div>

              <button className="btn btn-lg btn-agree" style={{ width: '100%' }} onClick={onOpenTutorial}>
                <BookIcon size={17} /> 시작 전 1분 규칙 가이드 보기
              </button>
            </div>
          )}

          {/* PHASE 1: QUIZ */}
          {pub.phase === 'QUIZ' && myQuiz && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div className="ticket-card" style={{ padding: '20px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-dark">라운드 {pub.round} 퀴즈</span>
                  <span className="badge badge-green">
                    {myQuiz.isPair
                      ? `페어 합산 ${myQuiz.teamCorrectCount}/6 · 티어 ${myQuiz.currentTier}`
                      : `정답 ${myQuiz.myCorrectCount}/3 · 티어 ${myQuiz.currentTier}`}
                  </span>
                </div>

                {(() => {
                  const nextQ = myQuiz.questions.find(
                    (q) => !myQuiz.attempts.some((a) => a.questionId === q.id),
                  );
                  if (!nextQ) {
                    return (
                      <div style={{ marginTop: 18, textAlign: 'center', display: 'grid', gap: 10 }}>
                        <div style={{ fontSize: 18, fontWeight: 900, color: '#066E50' }}>
                          이번 라운드 3문항 도전 완료!
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                          {myQuiz.currentTier === 0
                            ? '오답이어도 선로 건설·협상·운행은 모두 정상 진행돼요.'
                            : '아래에서 이번 라운드 퀴즈 보상을 골라 두세요.'}
                        </div>

                        {myQuiz.currentTier === 1 && pub.round < pub.totalRounds && (
                          <div className="cta-row" style={{ marginTop: 6 }}>
                            <button
                              className={`btn ${myQuiz.rewardChoice === 'preview' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'preview' })}
                            >
                              다음 목적지 미리보기
                            </button>
                            <button
                              className={`btn ${myQuiz.rewardChoice === 'credit' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'credit' })}
                            >
                              즉시 +1C 받기
                            </button>
                          </div>
                        )}
                        {myQuiz.currentTier >= 2 && pub.round < pub.totalRounds && (
                          <div className="cta-row" style={{ marginTop: 6 }}>
                            <button
                              className={`btn ${myQuiz.rewardChoice === 'both' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'both' })}
                            >
                              미리보기 + 1C
                            </button>
                            <button
                              className={`btn ${myQuiz.rewardChoice === 'two_credits' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'two_credits' })}
                            >
                              즉시 +2C 받기
                            </button>
                          </div>
                        )}
                        {myQuiz.currentTier === 3 && (
                          <div className="badge badge-amber" style={{ justifyContent: 'center', padding: '8px 12px', fontSize: 13.5 }}>
                            <BoltIcon size={14} color="#6A4205" /> 3단계 달성 · 건설 우선권 부스트 자동 예약됨
                          </div>
                        )}
                      </div>
                    );
                  }

                  const qNum = myQuiz.attempts.length + 1;
                  return (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)' }}>
                        문항 {qNum} / {myQuiz.questions.length}
                        {nextQ.category ? ` · 구역 주제 [${nextQ.category}]` : ''}
                      </div>
                      <h3 className="jx-quiz-question">{nextQ.question}</h3>

                      {nextQ.choices.length >= 2 ? (
                        <div style={{ display: 'grid', gap: 10 }}>
                          {nextQ.choices.map((ch, idx) => (
                            <button
                              key={`${nextQ.id}_${ch}`}
                              className="btn btn-outline jx-quiz-choice"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                soundEngine.playClick();
                                send('student:submitQuiz', { questionId: nextQ.id, answer: ch });
                              }}
                            >
                              <span
                                className="jx-quiz-key mono"
                                style={{ ['--key' as string]: QUIZ_KEY_COLORS[idx % QUIZ_KEY_COLORS.length] }}
                              >
                                {idx + 1}
                              </span>
                              <span>{ch}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!shortAnswer.trim()) return;
                            send('student:submitQuiz', { questionId: nextQ.id, answer: shortAnswer });
                            setShortAnswer('');
                          }}
                          style={{ display: 'flex', gap: 8 }}
                        >
                          <input
                            className="input-field"
                            placeholder="정답을 입력하세요"
                            value={shortAnswer}
                            onChange={(e) => setShortAnswer(e.target.value)}
                          />
                          <button type="submit" className="btn btn-agree" style={{ flexShrink: 0 }}>
                            제출
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })()}
              </div>

              {view.myBonusQuiz && <BonusQuizCard bonus={view.myBonusQuiz} send={send} />}

              {myQuiz.attempts.length > 0 && (
                <div style={{ display: 'grid', gap: 8 }}>
                  {myQuiz.attempts.map((a, i) => (
                    <div
                      key={a.questionId}
                      style={{
                        padding: '11px 14px',
                        borderRadius: 12,
                        background: a.correct ? 'var(--accent-emerald-soft)' : 'var(--accent-crimson-soft)',
                        border: `1.5px solid ${a.correct ? 'var(--accent-emerald-border)' : 'var(--accent-crimson-border)'}`,
                        fontSize: 13.5,
                        lineHeight: 1.5,
                      }}
                    >
                      <strong style={{ color: a.correct ? 'var(--accent-emerald-ink)' : 'var(--accent-crimson-ink)' }}>
                        {i + 1}번 {a.correct ? '✓ 정답!' : `✕ 오답 (정답: ${a.correctAnswer})`}
                      </strong>
                      {a.explanation && <div style={{ color: 'var(--ink-secondary)', marginTop: 3 }}>{a.explanation}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PHASE 2 & 3: NEGOTIATION + BUILD + FINAL ROUTE & PASS */}
          {(pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE') && myTrain && (
            <>
              {/* Delivery Distance Shortcut Banner */}
              {deliveryComparison && (
                <div
                  style={{
                    background: 'linear-gradient(135deg, #213040 0%, #16202B 100%)',
                    color: '#FFFFFF',
                    borderRadius: 13,
                    padding: '10px 14px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 14,
                    fontWeight: 700,
                    boxShadow: '0 4px 12px rgba(24,34,45,0.16)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CompassIcon size={16} color="#FCE49C" />
                    지금 <strong className="mono">{pub.map.stations[myTrain.stationId]?.code}</strong> → 목적지{' '}
                    <strong style={{ color: '#FCE49C' }}>{myTrain.currentDestinationLabel}</strong>
                  </span>
                  <span className="mono" style={{ fontSize: 14, color: '#E2E8F0' }}>
                    지름길 {deliveryComparison.allTracksSteps}칸({deliveryComparison.allTracksTurns}턴) · 공용{' '}
                    {deliveryComparison.publicSteps}칸({deliveryComparison.publicTurns}턴)
                  </span>
                </div>
              )}

              {myTrain.nextDestinationPreview && (
                <div className="badge badge-green" style={{ justifyContent: 'center', padding: '8px 12px', fontSize: 14 }}>
                  <SparkIcon size={15} color="#054F39" /> 다음 목적지: {myTrain.nextDestinationPreview.label}
                </div>
              )}

              {/* 하단 고정 탭 — 엄지로 바로 닿게 화면 아래에 둔다 */}
              <nav className="jx-m-tabbar" role="tablist" aria-label="할 일 고르기">
                {(
                  [
                    { id: 'map', icon: <MapIcon size={20} />, label: '지도·건설' },
                    { id: 'deals', icon: <HandshakeIcon size={20} />, label: '거래함', count: activeDealCount },
                    { id: 'route', icon: <CompassIcon size={20} />, label: '경로·통행표' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    className={`jx-m-tab ${tab === t.id ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setTab(t.id);
                    }}
                  >
                    <span className="jx-m-tab-icon" aria-hidden="true">
                      {t.icon}
                      {'count' in t && t.count > 0 && <span className="jx-m-tab-badge mono">{t.count}</span>}
                    </span>
                    <span>{t.label}</span>
                  </button>
                ))}
              </nav>

              {/* Interactive 2D Board (default) or Lazy-loaded 3D Board */}
              {tab !== 'deals' && (() => {
                const stationName =
                  pub.map.stations[myTrain.stationId]?.name ??
                  pub.map.stations[myTrain.stationId]?.code ??
                  myTrain.stationId;
                const adjacentList = getAdjacentEdges(pub.map, myTrain.stationId).map((e) => {
                  const to = getOtherStation(e, myTrain.stationId);
                  const st = pub.map.stations[to];
                  const owner = e.ownerTrainId ? pub.trains.find((t) => t.id === e.ownerTrainId) : null;
                  const label =
                    e.kind === 'public'
                      ? '공용(무료)'
                      : e.kind === 'candidate'
                        ? '건설 가능 후보'
                        : owner?.id === myTrain.id
                          ? '내 선로'
                          : `${owner?.numberLabel ?? '?'}호 소유`;
                  return `${st?.name ?? st?.code ?? to}(${label})`;
                });
                const summaryText = `현재 역: ${stationName} · 목적지: ${myTrain.currentDestinationLabel} · 인접 선로: ${adjacentList.join(', ')}`;
                return (
                  <>
                    {renderBoard(true, true)}
                    <div id="jx-board-text-summary" className="sr-only">
                      {summaryText}
                    </div>
                    {showTextSummary && (
                      <div
                        id="jx-board-text-summary-panel"
                        className="card"
                        style={{
                          padding: '12px 14px',
                          fontSize: 14,
                          lineHeight: 1.55,
                          color: 'var(--ink-primary)',
                          background: 'var(--surface-ticket)',
                        }}
                      >
                        <div style={{ fontWeight: 900, marginBottom: 4 }}>현재 위치와 인접 선로 요약</div>
                        <div>
                          현재 역 <strong>{stationName}</strong> · 목적지{' '}
                          <strong>{myTrain.currentDestinationLabel}</strong>
                        </div>
                        <div style={{ marginTop: 4, color: 'var(--ink-secondary)' }}>
                          인접 선로: {adjacentList.join(', ')}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* TAB 1: MAP INTERACTION & BUILD/MAINTENANCE */}
              {tab === 'map' && (
                <div style={{ display: 'grid', gap: 12 }}>
                  {/* Clicked Public Posting -> B2-v1.4 [2C 조건에 동의] + Escrow Notice */}
                  {selectedPosting && selectedPosting.requesterTrainId !== myTrain.id && (() => {
                    const pEdge = pub.map.edges[selectedPosting.edgeId];
                    const segLabel = pEdge
                      ? (pEdge.bridgeName ?? `${pub.map.stations[pEdge.from]?.code ?? ''}–${pub.map.stations[pEdge.to]?.code ?? ''} 선로`)
                      : '개인 선로';
                    return (
                      <div className="ticket-card fx-float-in">
                        <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)' }}>
                          전광판 공개 요청 · {pub.trains.find((t) => t.id === selectedPosting.requesterTrainId)?.numberLabel}호
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 900, marginTop: 6 }}>
                          {segLabel} 사용 ·{' '}
                          <span className="mono" style={{ color: '#066E50' }}>{selectedPosting.price}C</span>
                        </div>
                        <div
                          style={{
                            marginTop: 10,
                            padding: '9px 12px',
                            borderRadius: 10,
                            background: '#1B2632',
                            color: '#FCE49C',
                            fontSize: 13,
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 7,
                          }}
                        >
                          <TicketIcon size={15} color="#FCE49C" />
                          <span>{selectedPosting.price}C 예약 · 통행표는 마감 때 공개</span>
                        </div>
                        <button
                          className="btn btn-lg btn-agree"
                          style={{ width: '100%', marginTop: 12 }}
                          disabled={!me.canEditOffersAndPass}
                          onClick={() => {
                            send('student:agreePublicPosting', { postingId: selectedPosting.id });
                            setSelectedPosting(null);
                            setTab('deals');
                          }}
                        >
                          {selectedPosting.price}C 조건에 동의
                        </button>
                      </div>
                    );
                  })()}

                  {/* Clicked Private Rail -> Post Public Request or Send 1:1 Offer */}
                  {selectedEdge && selectedEdge.kind === 'private' && selectedEdge.ownerTrainId && (() => {
                    const segCode = `${pub.map.stations[selectedEdge.from]?.code ?? ''}–${pub.map.stations[selectedEdge.to]?.code ?? ''}`;
                    const railTitle = selectedEdge.bridgeName
                      ? `${selectedEdge.bridgeName} (${segCode})`
                      : `${segCode} 개인 선로`;
                    const ownerTrain = pub.trains.find((t) => t.id === selectedEdge.ownerTrainId);
                    return (
                      <div className="ticket-card fx-float-in">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 16, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            {ownerTrain && <span className="train-swatch" style={{ background: ownerTrain.color }} />}
                            {railTitle} · {ownerTrain?.numberLabel}호 소유
                          </strong>
                          <button
                            className="btn btn-sm btn-outline"
                            style={{ padding: '4px 10px', minHeight: 32 }}
                            onClick={() => setSelectedEdge(null)}
                          >
                            닫기
                          </button>
                        </div>

                        {selectedEdge.ownerTrainId === myTrain.id ? (
                          <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
                            <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                              내 소유 선로예요. 전광판에 판매 공개 요청을 걸 수 있어요.
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                              {[1, 2, 3].map((p) => (
                                <button
                                  key={p}
                                  className={`btn btn-sm ${offerPrice === p ? 'btn-dark' : 'btn-outline'}`}
                                  style={{ flex: 1 }}
                                  onClick={() => setOfferPrice(p)}
                                >
                                  <span className="mono">{p}C</span>
                                </button>
                              ))}
                            </div>
                            <button
                              className="btn btn-agree"
                              style={{ width: '100%' }}
                              disabled={!me.canEditOffersAndPass || pub.phase !== 'NEGOTIATE'}
                              onClick={() =>
                                send('student:upsertPublicPosting', {
                                  edgeId: selectedEdge.id,
                                  intent: 'sell',
                                  price: offerPrice,
                                })
                              }
                            >
                              내 선로 {offerPrice}C 공개 게시
                            </button>
                          </div>
                        ) : (
                          <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                              {(
                                [
                                  { id: 'paid_pass', label: '통행권 구매' },
                                  { id: 'mutual_swap', label: '표 맞교환' },
                                  { id: 'swap_with_diff', label: '교환+차액' },
                                ] as Array<{ id: OfferType; label: string }>
                              ).map((t) => (
                                <button
                                  key={t.id}
                                  className={`btn btn-sm ${offerType === t.id ? 'btn-dark' : 'btn-outline'}`}
                                  onClick={() => setOfferType(t.id)}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>

                            {offerType !== 'mutual_swap' && (
                              <div style={{ display: 'flex', gap: 7 }}>
                                {[0, 1, 2, 3].map((p) => (
                                  <button
                                    key={p}
                                    className={`btn btn-sm ${offerPrice === p ? 'btn-amber' : 'btn-outline'}`}
                                    style={{ flex: 1 }}
                                    onClick={() => setOfferPrice(p)}
                                  >
                                    <span className="mono">{p}C</span>
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="cta-row">
                              <button
                                className="btn btn-agree"
                                disabled={!me.canEditOffersAndPass}
                                onClick={() => {
                                  send('student:createOffer', {
                                    targetTrainId: selectedEdge.ownerTrainId,
                                    type: offerType,
                                    roleAsSeller: false,
                                    price: offerType === 'mutual_swap' ? 0 : offerPrice,
                                    edgeHintId: selectedEdge.id,
                                  });
                                  setTab('deals');
                                }}
                              >
                                <HandshakeIcon size={16} /> 1:1 제안 보내기
                              </button>
                              <button
                                className="btn btn-outline"
                                disabled={!me.canEditOffersAndPass || pub.phase !== 'NEGOTIATE'}
                                onClick={() =>
                                  send('student:upsertPublicPosting', {
                                    edgeId: selectedEdge.id,
                                    intent: 'buy',
                                    price: offerPrice,
                                  })
                                }
                              >
                                전광판 공개 요청
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 건설 후보를 누르면 화면 아래 확인 시트가 뜬다(아래 jx-plan-sheet). */}

                  {/* Maintenance (+1C) & Build Summary Card */}
                  <div className="card" style={{ padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14.5 }}>이번 라운드 선로 행동</div>
                      <div style={{ color: 'var(--ink-secondary)', fontSize: 13, marginTop: 3 }}>
                        {myTrain.draft.buildChoice.kind === 'build'
                          ? '선로 1개 건설 예약됨'
                          : myTrain.draft.buildChoice.kind === 'maintenance'
                            ? '정비 선택 (+1C 예약)'
                            : '지도의 점선 선로를 누르거나 정비를 고르세요'}
                      </div>
                    </div>
                    <button
                      className={`btn btn-sm ${myTrain.draft.buildChoice.kind === 'maintenance' ? 'btn-amber' : 'btn-outline'}`}
                      disabled={!me.canEditRouteAndBuild}
                      onClick={() => send('student:setBuildChoice', { choice: { kind: 'maintenance' } })}
                    >
                      <WrenchIcon size={15} /> 정비 (+1C)
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: PRIVATE OFFERS & PUBLIC POSTINGS INBOX */}
              {tab === 'deals' && (
                <div style={{ display: 'grid', gap: 12 }}>
                  {pub.publicPostings.filter((p) => p.requesterTrainId !== myTrain.id).length > 0 && (
                    <div className="card" style={{ padding: '15px 16px' }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--accent-brass-ink)', marginBottom: 10 }}>
                        전광판 공개 요청 목록
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {pub.publicPostings
                          .filter((p) => p.requesterTrainId !== myTrain.id)
                          .map((p) => {
                            const req = pub.trains.find((t) => t.id === p.requesterTrainId);
                            const edge = pub.map.edges[p.edgeId];
                            const canAgree =
                              me.canEditOffersAndPass &&
                              (p.intent === 'sell' || edge?.ownerTrainId === myTrain.id);
                            return (
                              <div
                                key={p.id}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '10px 12px',
                                  borderRadius: 11,
                                  background: 'var(--surface-ticket)',
                                  border: '1px solid var(--border-light)',
                                }}
                              >
                                <div style={{ fontSize: 14 }}>
                                  <strong>{req?.numberLabel}호</strong> ·{' '}
                                  {edge?.bridgeName ??
                                    `${pub.map.stations[edge?.from ?? '']?.code ?? ''}–${pub.map.stations[edge?.to ?? '']?.code ?? ''} 선로`}{' '}
                                  <span className="mono" style={{ fontWeight: 800, color: '#066E50' }}>({p.price}C)</span>
                                </div>
                                {canAgree && (
                                  <button
                                    className="btn btn-sm btn-agree"
                                    onClick={() => send('student:agreePublicPosting', { postingId: p.id })}
                                  >
                                    {p.price}C 조건에 동의
                                  </button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <div className="card" style={{ padding: '16px' }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                      내 비공개 협상 내역 (당사자만 열람)
                    </div>
                    {myOffers.length === 0 ? (
                      <div style={{ fontSize: 14, color: 'var(--ink-muted)', textAlign: 'center', padding: '18px 10px', lineHeight: 1.55 }}>
                        아직 주고받은 제안이 없어요. 지도에서 남의 선로를 눌러 제안해 보세요.
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {myOffers.map((o) => {
                          const otherId =
                            o.proposerTrainId === myTrain.id ? o.counterpartyTrainId : o.proposerTrainId;
                          const other = pub.trains.find((t) => t.id === otherId);
                          const isIncoming = o.counterpartyTrainId === myTrain.id && o.status === 'pending';
                          return (
                            <div key={o.id} className="ticket-card" style={{ padding: '14px 16px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                <strong style={{ fontSize: 15.5, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                                  {other && <span className="train-swatch" style={{ background: other.color }} />}
                                  {other?.numberLabel}호 ({other?.displayName})
                                </strong>
                                <span
                                  className={`badge ${
                                    o.status === 'agreed'
                                      ? 'badge-green'
                                      : o.status === 'pending'
                                        ? 'badge-amber'
                                        : 'badge-slate'
                                  }`}
                                >
                                  {o.status === 'agreed'
                                    ? '조건 동의 (예약됨)'
                                    : o.status === 'pending'
                                      ? '응답 대기'
                                      : o.status}
                                </span>
                              </div>
                              <div style={{ fontSize: 14, color: 'var(--ink-primary)', fontWeight: 600, marginTop: 6 }}>
                                {o.type === 'paid_pass'
                                  ? `${o.buyerTrainId === myTrain.id ? '내가 지급' : '내가 수령'} · ${o.price}C`
                                  : o.type === 'mutual_swap'
                                    ? '통행표 1:1 맞교환 (0C)'
                                    : `맞교환 + 차액 ${o.price}C`}
                              </div>
                              {o.status === 'agreed' && (
                                <div style={{ fontSize: 13, color: '#066E50', fontWeight: 700, marginTop: 5 }}>
                                  {o.price > 0 ? `${o.price}C 예약 중 · ` : ''}실제 통행표는 마감 때 공개돼요
                                </div>
                              )}
                              {isIncoming && me.canEditOffersAndPass && (
                                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                                  <button
                                    className="btn btn-sm btn-agree"
                                    style={{ flex: 1 }}
                                    onClick={() => send('student:respondOffer', { offerId: o.id, decision: 'accept' })}
                                  >
                                    {o.price > 0 ? `${o.price}C 조건에 동의` : '맞교환 동의'}
                                  </button>
                                  <button
                                    className="btn btn-sm btn-outline"
                                    onClick={() => send('student:respondOffer', { offerId: o.id, decision: 'reject' })}
                                  >
                                    거절
                                  </button>
                                </div>
                              )}
                              {((o.status === 'pending' && !isIncoming) || o.status === 'agreed') &&
                                me.canEditOffersAndPass && (
                                  <button
                                    className="btn btn-sm btn-outline"
                                    style={{ marginTop: 8 }}
                                    onClick={() => send('student:respondOffer', { offerId: o.id, decision: 'withdraw' })}
                                  >
                                    조건 철회
                                  </button>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: ROUTE BUILDER (MAX 3 STEPS) + FINAL PASS TICKET + RISK WARNINGS */}
              {tab === 'route' && (
                <div style={{ display: 'grid', gap: 12 }}>
                  <div className="card" style={{ padding: '16px 18px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 15.5 }}>
                        ① 내 열차 운행 경로 ({myTrain.draft.routeEdgeIds.length} / 3구간)
                      </strong>
                      {me.canEditRouteAndBuild && myTrain.draft.routeEdgeIds.length > 0 && (
                        <button
                          className="btn btn-sm btn-outline"
                          onClick={() => send('student:setRoute', { routeEdgeIds: [], lock: false })}
                        >
                          초기화
                        </button>
                      )}
                    </div>

                    {me.canEditRouteAndBuild && nextStepEdges.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                        {nextStepEdges.map((edge) => {
                          const targetSt = getOtherStation(edge, routeTailStationId!);
                          const targetCode = pub.map.stations[targetSt]?.name ?? pub.map.stations[targetSt]?.code;
                          const owner = edge.ownerTrainId
                            ? pub.trains.find((t) => t.id === edge.ownerTrainId)
                            : null;
                          return (
                            <button
                              key={edge.id}
                              className={`btn btn-sm ${pendingRouteEdge?.id === edge.id ? 'btn-dark' : 'btn-outline'}`}
                              onClick={() => setPendingRouteEdge(edge)}
                            >
                              {owner && <span className="train-swatch" style={{ background: owner.color, width: 10, height: 10 }} />}
                              → {targetCode}{' '}
                              {edge.kind === 'public'
                                ? '(무료)'
                                : edge.kind === 'candidate'
                                  ? '(미개통)'
                                  : owner?.id === myTrain.id
                                    ? '(내 선로)'
                                    : `(${owner?.numberLabel}호)`}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {myTrain.routeRiskWarnings.length > 0 && (
                      <div
                        style={{
                          marginTop: 12,
                          padding: '12px 14px',
                          borderRadius: 12,
                          background: 'var(--accent-crimson-soft)',
                          border: '1.5px solid var(--accent-crimson-border)',
                          fontSize: 13.5,
                        }}
                      >
                        <strong style={{ color: 'var(--accent-crimson-ink)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <AlertIcon size={15} color="#891629" /> 막힐 수 있는 구간 체크
                        </strong>
                        {myTrain.routeRiskWarnings.map((w) => (
                          <div key={w.edgeId} style={{ color: '#781526', marginTop: 4 }}>
                            · [{w.ownerLabel}] {w.reason}
                          </div>
                        ))}
                      </div>
                    )}

                    {me.canEditRouteAndBuild && (
                      <button
                        className={`btn ${myTrain.draft.routeLocked ? 'btn-dark' : 'btn-agree'}`}
                        style={{ width: '100%', marginTop: 12 }}
                        onClick={() =>
                          send('student:setRoute', {
                            routeEdgeIds: myTrain.draft.routeEdgeIds,
                            lock: true,
                          })
                        }
                      >
                        {myTrain.draft.routeLocked ? '✓ 경로 확정 완료 (마감 전 수정 가능)' : '이 경로로 운행 확정'}
                      </button>
                    )}
                  </div>

                  {/* Stationmaster Section: Final Single Pass Ticket */}
                  <div className="ticket-card">
                    <strong style={{ fontSize: 15.5 }}>
                      ② 이번 라운드 내가 실제로 낼 통행표 (최대 1장)
                    </strong>
                    <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 5 }}>
                      동의한 여러 약속 중 <strong>딱 1명</strong>만 최종 선택할 수 있어요.
                    </div>

                    <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                      {agreedGrantableOffers.map((o) => {
                        const targetId =
                          o.type === 'paid_pass'
                            ? o.buyerTrainId
                            : o.proposerTrainId === myTrain.id
                              ? o.counterpartyTrainId
                              : o.proposerTrainId;
                        const target = pub.trains.find((t) => t.id === targetId);
                        const selected = myTrain.draft.selectedPassOfferId === o.id;
                        return (
                          <button
                            key={o.id}
                            disabled={!me.canEditOffersAndPass}
                            className={`btn btn-sm ${selected ? 'btn-agree' : 'btn-outline'}`}
                            style={{ justifyContent: 'space-between' }}
                            onClick={() => send('student:setFinalPass', { offerId: o.id, lock: true })}
                          >
                            <span>
                              {selected ? '✓ ' : ''}{target?.numberLabel}호 ({target?.displayName})
                            </span>
                            <span className="mono">{o.type === 'mutual_swap' ? '맞교환' : `${o.price}C`}</span>
                          </button>
                        );
                      })}
                      <button
                        disabled={!me.canEditOffersAndPass}
                        className={`btn btn-sm ${
                          myTrain.draft.selectedPassOfferId === null && myTrain.draft.selectedFreePassTrainId === null
                            ? 'btn-dark'
                            : 'btn-outline'
                        }`}
                        onClick={() => send('student:setFinalPass', { offerId: null, freePassTrainId: null, lock: true })}
                      >
                        이번 라운드 통행표 안 냄 (보류)
                      </button>
                    </div>
                  </div>

                  {/* Pair Mode Partner Ping */}
                  {me.partnerName && (
                    <div className="card" style={{ padding: 12, display: 'flex', gap: 8 }}>
                      <input
                        className="input-field"
                        style={{ minHeight: 40, padding: '8px 12px', fontSize: 13.5 }}
                        placeholder={`짝(${me.partnerName})에게 짧은 추천 핑...`}
                        value={partnerNoteInput}
                        onChange={(e) => setPartnerNoteInput(e.target.value)}
                      />
                      <button
                        className="btn btn-sm btn-dark"
                        onClick={() => {
                          if (!partnerNoteInput.trim()) return;
                          send('student:partnerNote', { note: partnerNoteInput });
                          setPartnerNoteInput('');
                        }}
                      >
                        핑
                      </button>
                    </div>
                  )}
                  {myTrain.draft.partnerNote && (
                    <div className="badge badge-amber" style={{ justifyContent: 'center', padding: '8px 12px' }}>
                      짝 추천 핑: {myTrain.draft.partnerNote}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* PHASE 4: PRIVATE PERFORATED SETTLEMENT RECEIPT (B2-v1.4) */}
          {pub.phase === 'RESOLVE' && myReceipt && myTrain && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div className="ticket-card fx-float-in" style={{ padding: '20px 22px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 18.5, letterSpacing: '-0.02em' }}>
                    {myTrain.numberLabel}호 운행 영수증
                  </strong>
                  <span className="badge badge-dark">R{myReceipt.round} 비공개 정산</span>
                </div>
                <hr className="ticket-divider" />

                <div style={{ display: 'grid', gap: 8, fontSize: 14.5, lineHeight: 1.5 }}>
                  <div>
                    <strong>선로 행동:</strong> {myReceipt.buildSummary.replace(/^선로\s+/, '')}
                  </div>
                  <div>
                    <strong>운행 결과:</strong> {myReceipt.movementSummary}
                  </div>
                  {myReceipt.stoppedReason && (
                    <div style={{ color: 'var(--accent-crimson-ink)', fontWeight: 800 }}>
                      ✕ 멈춘 이유: {myReceipt.stoppedReason}
                    </div>
                  )}
                  {myReceipt.delivered && (
                    <div
                      style={{
                        color: '#054F39',
                        background: 'var(--accent-emerald-soft)',
                        border: '1px solid var(--accent-emerald-border)',
                        padding: '9px 12px',
                        borderRadius: 10,
                        fontWeight: 900,
                        fontSize: 15.5,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                      }}
                    >
                      <TrophyIcon size={17} color="#066E50" /> 목적지 배송 완료! (+4점)
                    </div>
                  )}
                  {myReceipt.boxSummary && (
                    <div style={{ color: '#5B21B6', background: '#F5F0FF', border: '1px solid #C4B5FD', padding: '9px 12px', borderRadius: 10, fontWeight: 800, fontSize: 15 }}>
                      물음표 상자: {myReceipt.boxSummary}
                    </div>
                  )}
                  {(myReceipt.secretMissionPoints ?? 0) > 0 && (
                    <div style={{ color: '#F8FAFC', background: '#4C1D95', padding: '9px 12px', borderRadius: 10, fontWeight: 900, fontSize: 15 }}>
                      비밀 미션 몰래 달성! +{myReceipt.secretMissionPoints}점
                    </div>
                  )}
                </div>

                {myReceipt.tollTransactions.length > 0 && (
                  <>
                    <hr className="ticket-divider" />
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-muted)', marginBottom: 6 }}>
                      비공개 크레딧 정산 (당사자 폰에만 표시)
                    </div>
                    {myReceipt.tollTransactions.map((tx, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 14.5,
                          fontWeight: 800,
                          padding: '5px 0',
                          color:
                            tx.direction === 'paid'
                              ? 'var(--accent-crimson-ink)'
                              : tx.direction === 'received'
                                ? '#066E50'
                                : 'var(--ink-secondary)',
                        }}
                      >
                        <span>{tx.counterpartyLabel} · {tx.reason}</span>
                        <span className="mono">
                          {tx.direction === 'paid'
                            ? `통행료 −${tx.amount}C`
                            : tx.direction === 'received'
                              ? `통행료 +${tx.amount}C`
                              : `반환 ${tx.amount}C`}
                        </span>
                      </div>
                    ))}
                  </>
                )}

                {myReceipt.passContributionPoints > 0 && (
                  <div style={{ marginTop: 8, color: '#066E50', fontWeight: 800, fontSize: 14.5 }}>
                    +1점 통행 기여 점수 획득!
                  </div>
                )}
                {myReceipt.passContributionSkippedConsecutive && (
                  <div style={{ marginTop: 8, color: 'var(--ink-muted)', fontSize: 14, lineHeight: 1.5 }}>
                    최근 2라운드 내 같은 상대와 반복 통행해 이번 턴 기여 +1점은 쉬어요 (통행료는 정상 정산).
                  </div>
                )}

                {(myReceipt.teacherCreditDelta !== 0 || myReceipt.teacherScoreDelta !== 0) && (
                  <div style={{ marginTop: 8, fontSize: 14, color: 'var(--accent-brass-ink)', fontWeight: 700 }}>
                    교사 조정: 크레딧 {myReceipt.teacherCreditDelta >= 0 ? `+${myReceipt.teacherCreditDelta}C` : `${myReceipt.teacherCreditDelta}C`} / 점수 {myReceipt.teacherScoreDelta >= 0 ? `+${myReceipt.teacherScoreDelta}점` : `${myReceipt.teacherScoreDelta}점`}
                  </div>
                )}

                <hr className="ticket-divider" />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 16 }}>
                  <span>
                    정산 후 잔액 <span className="mono" style={{ color: '#066E50' }}>{myReceipt.walletAfter}C</span>
                  </span>
                  <span>
                    누적 점수 <span className="mono">{myReceipt.scoreAfter}점</span>
                  </span>
                </div>
              </div>

              {renderBoard(true, false)}
            </div>
          )}

          {/* DEBRIEF */}
          {pub.phase === 'DEBRIEF' && myTrain && (
            <div className="ticket-card" style={{ textAlign: 'center', padding: 26, display: 'grid', gap: 12 }}>
              <img
                src="./assets/png/trophy-train.png"
                alt="분기점 우승 트로피"
                style={{
                  width: 110,
                  height: 'auto',
                  objectFit: 'contain',
                  margin: '0 auto',
                  filter: 'drop-shadow(0 14px 18px rgba(24,34,45,0.22))',
                }}
              />
              <h2 style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>게임 종료!</h2>
              <div className="mono" style={{ fontSize: 40, fontWeight: 900, color: '#066E50', lineHeight: 1.1 }}>
                {myTrain.score}점
              </div>
              <div style={{ fontSize: 15, color: 'var(--ink-secondary)', fontWeight: 600 }}>
                배송 {myTrain.deliveriesCompleted}건 · 최종 잔액 {myTrain.walletTotal}C
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--ink-muted)', lineHeight: 1.55 }}>
                교실 전광판에서 최종 순위와 오답 복기를 함께 확인해 보세요.
              </p>
            </div>
          )}
        </div>

        {/* 확인 시트: 지도에서 고른 칸을 "이렇게 됩니다"로 보여 주고, 버튼을 눌러야 실제로 정해진다 */}
        {myTrain && inPlanPhase && !me.isSpectator && (() => {
          const codeOf = (id: string) => pub.map.stations[id]?.code ?? id;
          const nameOf = (id: string) => pub.map.stations[id]?.name ?? null;
          const stationChip = (id: string, tone: 'from' | 'to') => (
            <span className={`jx-plan-st is-${tone}`}>
              <b className="mono">{codeOf(id)}</b>
              {nameOf(id) && <small>{nameOf(id)}</small>}
            </span>
          );

          // 1) 경로 탭: 다음 칸 미리보기
          if (tab === 'route' && pendingRouteEdge && routeTailStationId) {
            const e = pendingRouteEdge;
            const to = getOtherStation(e, routeTailStationId);
            const owner = e.ownerTrainId ? pub.trains.find((t) => t.id === e.ownerTrainId) : null;
            const willBuild = myTrain.draft.buildChoice.kind === 'build' && myTrain.draft.buildChoice.edgeId === e.id;
            const kindText =
              e.kind === 'public'
                ? { tone: 'ok', text: '공용 선로 · 무료로 지나가요' }
                : e.kind === 'candidate'
                  ? willBuild
                    ? { tone: 'ok', text: '이번에 내가 지을 선로 · 지으면 지나가요' }
                    : { tone: 'warn', text: '아직 없는 선로 · 이번 라운드에 지어야 지나가요' }
                  : owner?.id === myTrain.id
                    ? { tone: 'ok', text: '내 선로 · 무료로 지나가요' }
                    : { tone: 'warn', text: `${owner?.numberLabel ?? '?'}호 선로 · 그 열차의 통행표가 있어야 지나가요` };
            const step = myTrain.draft.routeEdgeIds.length + 1;
            const reachesDest = to === myTrain.currentDestinationId;
            return (
              <section className="jx-plan-sheet is-route" aria-label="경로 미리보기">
                <header>
                  <span className="jx-plan-tag">경로 {step}/3번째 칸</span>
                  <button type="button" className="jx-plan-x" onClick={() => setPendingRouteEdge(null)} aria-label="미리보기 닫기">×</button>
                </header>
                <div className="jx-plan-line">
                  {stationChip(routeTailStationId, 'from')}
                  <span className="jx-plan-arrow is-route" aria-hidden="true" />
                  {stationChip(to, 'to')}
                </div>
                <p className={`jx-plan-note is-${kindText.tone}`}>{kindText.text}</p>
                {reachesDest && <p className="jx-plan-note is-goal">이 칸으로 가면 목적지에 도착해요! (+4점)</p>}
                <div className="jx-plan-actions">
                  <button
                    type="button"
                    className="btn btn-lg btn-agree"
                    onClick={() => {
                      soundEngine.playClick();
                      send('student:setRoute', { routeEdgeIds: [...myTrain.draft.routeEdgeIds, e.id], lock: false });
                      setPendingRouteEdge(null);
                    }}
                  >
                    이 칸 경로에 넣기
                  </button>
                </div>
              </section>
            );
          }

          // 2) 지도 탭: 건설 후보 미리보기
          if (tab === 'map' && selectedEdge && selectedEdge.kind === 'candidate') {
            const e = selectedEdge;
            const canBuild = buildableEdges.has(e.id);
            const reservedHere =
              myTrain.draft.buildChoice.kind === 'build' && myTrain.draft.buildChoice.edgeId === e.id;
            const reservedElsewhere = myTrain.draft.buildChoice.kind === 'build' && !reservedHere;
            const title = e.isBridge ? (e.bridgeName ?? '다리') : '선로';
            return (
              <section className="jx-plan-sheet is-build" aria-label="건설 미리보기" style={{ ['--train' as string]: myTrain.color }}>
                <header>
                  <span className="jx-plan-tag">{e.isBridge ? '다리 건설 미리보기' : '선로 건설 미리보기'}</span>
                  <button type="button" className="jx-plan-x" onClick={() => setSelectedEdge(null)} aria-label="미리보기 닫기">×</button>
                </header>
                <div className="jx-plan-line">
                  {stationChip(e.from, 'from')}
                  <span className={`jx-plan-arrow is-build ${e.isBridge ? 'is-bridge' : ''}`} aria-hidden="true">
                    {e.isBridge && <i>{title}</i>}
                  </span>
                  {stationChip(e.to, 'to')}
                </div>
                {canBuild ? (
                  <>
                    <p className="jx-plan-note is-ok">
                      지으면 {myTrain.numberLabel}호 색 선로가 돼요. 다른 열차는 내 통행표가 있어야 지나가요.
                    </p>
                    {reservedElsewhere && <p className="jx-plan-note is-warn">이미 다른 칸을 예약했어요. 누르면 이 칸으로 바뀌어요.</p>}
                    <div className="jx-plan-actions">
                      {reservedHere ? (
                        <button
                          type="button"
                          className="btn btn-lg btn-outline"
                          disabled={!me.canEditRouteAndBuild}
                          onClick={() => send('student:setBuildChoice', { choice: { kind: 'none' } })}
                        >
                          ✓ 예약됨 · 눌러서 취소
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-lg btn-agree"
                          disabled={!me.canEditRouteAndBuild}
                          onClick={() => {
                            soundEngine.playClick();
                            send('student:setBuildChoice', { choice: { kind: 'build', edgeId: e.id, usePriorityBoost: false } });
                          }}
                        >
                          여기에 {e.isBridge ? '다리' : '선로'} 건설 예약
                        </button>
                      )}
                      {myTrain.hasPriorityBoost && !reservedHere && (
                        <button
                          type="button"
                          className="btn btn-lg btn-amber"
                          disabled={!me.canEditRouteAndBuild}
                          onClick={() => send('student:setBuildChoice', { choice: { kind: 'build', edgeId: e.id, usePriorityBoost: true } })}
                        >
                          <BoltIcon size={15} color="#18222D" /> 우선권으로
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="jx-plan-note is-warn">내 열차에서 3칸보다 멀어서 이번 라운드에는 지을 수 없어요.</p>
                )}
              </section>
            );
          }
          return null;
        })()}

        {/* 목적역 안내: 시작할 때 잠깐 화면 가운데 크게 */}
        {destIntro && myTrain && (() => {
          const dest = pub.map.stations[myTrain.currentDestinationId];
          const here = pub.map.stations[myTrain.stationId];
          const cols = pub.map.cols;
          const rows = pub.map.rows;
          const g = 26;
          const pad = 16;
          const w = pad * 2 + (cols - 1) * g;
          const h = pad * 2 + (rows - 1) * g;
          const px = (c: number) => pad + c * g;
          const py = (r: number) => pad + r * g;
          return (
            <div className="jx-dest-intro" role="dialog" aria-label="이번 목적지" onClick={() => setDestIntro(null)}>
              <div className="jx-dest-card" style={{ ['--train' as string]: myTrain.color }}>
                <span className="jx-dest-kicker">
                  <AnchorIcon size={16} color="currentColor" /> {myTrain.numberLabel}호의 목적지
                </span>
                <strong className="jx-dest-name">{dest?.name ?? `${dest?.code ?? ''}역`}</strong>
                <span className="jx-dest-code mono">{dest?.code}</span>
                {here && dest && (
                  <svg className="jx-dest-map" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
                    {Array.from({ length: rows }, (_, r) =>
                      Array.from({ length: cols }, (_, c) => (
                        <circle key={`${r}_${c}`} cx={px(c)} cy={py(r)} r={2.6} fill="#CBD5E1" />
                      )),
                    )}
                    <line x1={px(here.col)} y1={py(here.row)} x2={px(dest.col)} y2={py(dest.row)} stroke="#E0A42E" strokeWidth={3} strokeDasharray="6 5" className="fx-route-march" />
                    <circle cx={px(here.col)} cy={py(here.row)} r={9} fill={myTrain.color} stroke="#fff" strokeWidth={2.5} />
                    <circle cx={px(dest.col)} cy={py(dest.row)} r={12} fill="#FDF3D4" stroke="#C48417" strokeWidth={3} className="fx-hotspot-pulse" />
                    <circle cx={px(dest.col)} cy={py(dest.row)} r={4.5} fill="#C48417" />
                  </svg>
                )}
                <span className="jx-dest-route">
                  지금 <b className="mono">{here?.code}</b> → 목적지 <b className="mono">{dest?.code}</b>
                  {deliveryComparison ? ` · 가장 짧게 ${deliveryComparison.allTracksSteps}칸` : ''}
                </span>
                <button type="button" className="btn btn-lg btn-agree" onClick={() => setDestIntro(null)}>
                  지도에서 길 찾기
                </button>
              </div>
            </div>
          );
        })()}

        {/* Footer reconnect status */}
        <div
          style={{
            padding: '11px 18px',
            borderTop: '1.5px solid var(--border-light)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 14,
            color: 'var(--ink-secondary)',
            background: '#FFFDF9',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                background: connected ? '#066E50' : '#C48417',
                display: 'inline-block',
              }}
            />
            {connected ? '실시간 연결됨' : '재연결 중...'}
            <span style={{ color: 'var(--ink-muted)', fontWeight: 700 }}>
              · 재입장 PIN <strong className="mono" style={{ color: 'var(--ink-primary)' }}>{me.pin}</strong>
            </span>
          </span>
          <button
            onClick={onExit}
            style={{ border: 'none', background: 'transparent', color: 'var(--ink-muted)', fontWeight: 700, fontSize: 14 }}
          >
            방 나가기
          </button>
        </div>
      </div>

      {toast && <div className="toast-banner fx-float-in">{toast}</div>}
      <StudentMoments view={view} />
    </div>
  );
};
