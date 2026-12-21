import { createPortal } from 'react-dom';
import { GuidedTutorial } from '../tutorial/GuidedTutorial.js';
import {RelayPhone} from '../relay/Relay.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { routeOptionTag } from '../board/routeOption.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import { RoutePlan, TravelledRoute } from './RouteTicket.js';
import { StudentMoments } from './StudentMoments.js';
import { BonusQuizCard, SecretMissionCard, useSecretTrainBadge } from './StudentSurprises.js';
import { PHONE_RULER_KEY, STAGE_STEPS, STAGE_STINGER, shortestBuiltPath, stageIndexOf } from './jxStageUtils.js';
import './jx-stage.css';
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
  onOpenTutorial: (relay?: boolean, turns?: boolean) => void;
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
  /** 아래 시트: 기본(지금 할 일) / 거래함 */
  const [sheetMode, setSheetMode] = useState<'main' | 'deals'>('main');
  const [menuOpen, setMenuOpen] = useState(false);
  const [inspectStop, setInspectStop] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  /** 남의 선로 제안: 기본은 "통행권 사기"만, 나머지 종류는 펼쳐야 보인다 */
  const [offerMore, setOfferMore] = useState(false);
  const [rulersOn, setRulersOn] = useState(() => {
    try {
      return window.localStorage.getItem(PHONE_RULER_KEY) === 'on';
    } catch {
      return false;
    }
  });
  const toggleRulers = () =>
    setRulersOn((v) => {
      try {
        window.localStorage.setItem(PHONE_RULER_KEY, v ? 'off' : 'on');
      } catch {
        /* 저장 못 해도 켜고 끄기는 된다 */
      }
      return !v;
    });
  /** 단계가 바뀔 때 화면을 가로지르는 띠(전광판 연출과 같은 순간) */
  const [stinger, setStinger] = useState<{ id: number; text: string } | null>(null);
  const [partnerNoteInput, setPartnerNoteInput] = useState('');
  // U-5: Student phone defaults to lightweight 2D canvas; 3D Three.js is opt-in and lazy-loaded
  const [use3DBoard, setUse3DBoard] = useState(false);
  /** 게임 시작·새 목적지 때 지도 위에 잠깐 띄우는 목적지 알림 */
  const [destPing, setDestPing] = useState<{ key: string } | null>(null);
  const [hudPop, setHudPop] = useState<{ id: number; text: string; tone: 'gold' | 'emerald' } | null>(null);
  const prevMetricsRef = useRef<{ score: number; wallet: number } | null>(null);

  const myTrain = view?.myTrain ?? null;
  const pub = view?.publicBoard ?? null;
  const [lesson, setLesson] = useState<'rules' | 'practice' | null>(null);
  useEffect(() => { setLesson(null); }, [pub?.phase, pub?.relayLobby]);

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

  const routeStations = useMemo(() => {
    if (!pub || !myTrain) return [];
    const ids = [myTrain.stationId];
    for (const eid of myTrain.draft.routeEdgeIds) {
      const edge = pub.map.edges[eid];
      if (!edge) break;
      ids.push(getOtherStation(edge, ids[ids.length - 1]));
    }
    return ids;
  }, [pub, myTrain]);
  const routeTailStationId = routeStations.at(-1) ?? null;

  const nextStepEdges = useMemo(() => {
    if (!pub || !routeTailStationId || !myTrain) return [];
    if (myTrain.draft.routeEdgeIds.length >= 3) return [];
    return getAdjacentEdges(pub.map, routeTailStationId);
  }, [pub, routeTailStationId, myTrain]);

  // 목적지까지 가장 짧은 길(노란 점선). 지도·출발역·목적지가 그대로면 다시 계산하지 않는다(메뉴 열기 등).
  const ghostFromId =
    pub && myTrain && (pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE')
      ? pub.phase === 'FINALIZE'
        ? routeTailStationId
        : myTrain.stationId
      : null;
  const ghostToId = myTrain?.currentDestinationId ?? null;
  const ghostMap = pub?.map ?? null;
  const ghostPathEdgeIds = useMemo(
    () => (ghostMap && ghostFromId && ghostToId ? shortestBuiltPath(ghostMap, ghostFromId, ghostToId) : []),
    [ghostMap, ghostFromId, ghostToId],
  );

  // 퀴즈 보상으로 연 "다음 목적지"는 협상이 시작될 때 지도 위에 한 번 알려 준다(메뉴에서 다시 볼 수 있다).
  const nextPreviewKey =
    myTrain?.nextDestinationPreview && pub && (pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE')
      ? `jx.nextDest.${roomCode}.${myTrain.id}.${pub.round}.${myTrain.nextDestinationPreview.stationId}`
      : null;
  const [nextPing, setNextPing] = useState<string | null>(null);
  useEffect(() => {
    if (!nextPreviewKey || !myTrain?.nextDestinationPreview) return;
    try {
      if (window.sessionStorage.getItem(nextPreviewKey)) return;
      window.sessionStorage.setItem(nextPreviewKey, '1');
    } catch {
      /* 저장 못 해도 알림은 띄운다 */
    }
    setNextPing(myTrain.nextDestinationPreview.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextPreviewKey]);
  useEffect(() => {
    if (!nextPing) return undefined;
    const t = window.setTimeout(() => setNextPing(null), 4000);
    return () => window.clearTimeout(t);
  }, [nextPing]);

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
    setDestPing({ key: destIntroKey });
  }, [destIntroKey]);
  useEffect(() => {
    if (!destPing) return undefined;
    const t = window.setTimeout(() => setDestPing(null), 3500);
    return () => window.clearTimeout(t);
  }, [destPing]);

  // 단계가 바뀌면: 고른 선로·거래함·영수증을 닫고, 단계 띠를 1.2초 띄운다(첫 화면은 띄우지 않는다).
  const phaseNow = pub?.phase ?? null;
  const prevPhaseRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phaseNow;
    setSelectedEdge(null);
    setSelectedPosting(null);
    setSheetMode('main');
    setReceiptOpen(false);
    setInspectStop(false);
    setOfferMore(false);
    if (!prev || !phaseNow || prev === phaseNow) return undefined;
    const text = STAGE_STINGER[phaseNow];
    if (!text) return undefined;
    setStinger({ id: Date.now(), text });
    const t = window.setTimeout(() => setStinger(null), 1300);
    return () => window.clearTimeout(t);
  }, [phaseNow]);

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

  if (pub.relay) return <RelayPhone view={view} send={send} error={error || toast} connected={connected} />;

  const { me, myQuiz, myOffers, myReceipt } = view;
  const roleLabel = me.isSpectator
    ? '관전 모드'
    : me.role === 'driver'
      ? '기관사 · 경로/건설'
      : me.role === 'stationmaster'
        ? '역장 · 협상/통행표'
        : '1인 열차 운영';

  const phase = pub.phase;
  const showClock = phase !== 'LOBBY' && phase !== 'DEBRIEF';
  const clockUrgent = showClock && !pub.paused && pub.timerRemainingSec <= 10;
  const clockText = pub.paused
    ? 'II'
    : `${Math.floor(pub.timerRemainingSec / 60)}:${String(pub.timerRemainingSec % 60).padStart(2, '0')}`;
  const stageIdx = stageIndexOf(phase);
  /** 지도 단계(협상·확정·출발)는 스크롤 없는 한 화면: 지도 + 아래 시트 */
  const stageMode = Boolean(myTrain) && !me.isSpectator && (phase === 'NEGOTIATE' || phase === 'FINALIZE' || phase === 'RESOLVE');
  const inPlanPhase = phase === 'NEGOTIATE' || phase === 'FINALIZE';
  const canBuild = me.canEditRouteAndBuild;
  const canDeal = me.canEditOffersAndPass;

  const agreedGrantableOffers = myOffers.filter(
    (o) =>
      o.status === 'agreed' &&
      myTrain &&
      ((o.type === 'paid_pass' && o.sellerTrainId === myTrain.id) ||
        (o.type !== 'paid_pass' &&
          (o.proposerTrainId === myTrain.id || o.counterpartyTrainId === myTrain.id))),
  );
  const othersPostings = myTrain ? pub.publicPostings.filter((p) => p.requesterTrainId !== myTrain.id) : [];
  const incomingCount = myTrain
    ? myOffers.filter((o) => o.counterpartyTrainId === myTrain.id && o.status === 'pending').length
    : 0;
  const dealBadge = incomingCount + othersPostings.length;

  const codeOf = (id: string | null | undefined) => (id ? (pub.map.stations[id]?.code ?? id) : '');
  const edgeCode = (e: RailEdge) => `${codeOf(e.from)}–${codeOf(e.to)}`;

  // ---------- 지도 카메라·라벨 ----------
  const myMovement =
    phase === 'RESOLVE' && myTrain && pub.lastResolution?.round === pub.round
      ? pub.lastResolution.movements.find((m) => m.trainId === myTrain.id) ?? null
      : null;
  const blockedStep = myMovement?.steps.find((s) => s.outcome === 'blocked');
  const showingStop = inspectStop && !use3DBoard;
  const tailNeighbors =
    phase === 'FINALIZE' && canBuild && !myTrain?.draft.routeLocked && routeTailStationId
      ? nextStepEdges.map((e) => getOtherStation(e, routeTailStationId))
      : [];
  // 확정 단계: 목적지가 3칸 안이면 함께 보이게 화면에 넣는다.
  const destNear = (() => {
    if (!myTrain) return false;
    const t = pub.map.stations[routeTailStationId ?? myTrain.stationId];
    const d = pub.map.stations[myTrain.currentDestinationId];
    return Boolean(t && d && Math.abs(t.col - d.col) + Math.abs(t.row - d.row) <= 3);
  })();
  const fitStationIds: string[] = !myTrain
    ? []
    : phase === 'NEGOTIATE'
      ? [
          myTrain.stationId,
          myTrain.currentDestinationId,
          ...(selectedEdge ? [selectedEdge.from, selectedEdge.to] : []),
        ]
      : phase === 'FINALIZE'
        ? [...routeStations, ...tailNeighbors, ...(destNear ? [myTrain.currentDestinationId] : [])]
        : myMovement
          ? [myMovement.startStationId, ...myMovement.steps.map((s) => s.toStationId), myMovement.endStationId]
          : [myTrain.stationId];
  const labelStationIds = new Set<string>(
    [
      myTrain?.stationId,
      myTrain?.currentDestinationId,
      ...(phase === 'FINALIZE' ? routeStations : []),
      ...(showingStop && blockedStep ? [blockedStep.fromStationId, blockedStep.toStationId] : []),
      ...tailNeighbors,
      selectedEdge?.from,
      selectedEdge?.to,
    ].filter((v): v is string => Boolean(v)),
  );
  const routeOptionIds =
    phase === 'FINALIZE' && canBuild && !myTrain?.draft.routeLocked ? new Set(nextStepEdges.map((e) => e.id)) : undefined;
  /** 협상 단계에서 고른 건설 후보(없으면 이미 예약한 칸)를 내 열차 색으로 미리 그린다 */
  const buildPreviewEdgeId =
    phase === 'NEGOTIATE' && selectedEdge?.kind === 'candidate'
      ? selectedEdge.id
      : myTrain && myTrain.draft.buildChoice.kind === 'build' && inPlanPhase
        ? myTrain.draft.buildChoice.edgeId
        : null;
  const boardPreview =
    myTrain && buildPreviewEdgeId ? { kind: 'build' as const, edgeId: buildPreviewEdgeId, color: myTrain.color } : null;

  const handleEdgeTap = (edge: RailEdge) => {
    soundEngine.playClick();
    if (!myTrain) return;
    if (phase === 'FINALIZE') {
      // 화살표(다음 칸 후보)를 누르면 바로 경로에 넣는다. 잘못 넣으면 [한 칸 취소].
      if (canBuild && !myTrain.draft.routeLocked && nextStepEdges.some((e) => e.id === edge.id)) {
        send('student:setRoute', { routeEdgeIds: [...myTrain.draft.routeEdgeIds, edge.id], lock: false });
      }
      return;
    }
    if (phase !== 'NEGOTIATE') return;
    setSheetMode('main');
    setOfferMore(false);
    setSelectedEdge((cur) => (cur?.id === edge.id ? null : edge));
  };

  const renderStageBoard = () => {
    if (!myTrain) return null;
    const commonProps = {
      board: pub,
      compact: true,
      highlightTrainId: myTrain.id,
      selectedEdgeId: phase === 'NEGOTIATE' ? (selectedEdge?.id ?? null) : null,
      draftRouteEdgeIds: inPlanPhase ? myTrain.draft.routeEdgeIds : [],
      buildableEdgeIds: phase === 'NEGOTIATE' && canBuild ? buildableEdges : undefined,
      selectedBuildEdgeId: myTrain.draft.buildChoice.kind === 'build' ? myTrain.draft.buildChoice.edgeId : null,
      onEdgeClick: inPlanPhase ? handleEdgeTap : undefined,
    };
    if (use3DBoard) {
      return (
        <div className="jx-stage-3d">
          <LazyTransitBoard3D {...commonProps} />
        </div>
      );
    }
    return (
      <TransitBoardCanvas
        {...commonProps}
        phone
        fill
        focusStationId={myTrain.stationId}
        fitStationIds={
          showingStop && blockedStep ? [blockedStep.fromStationId, blockedStep.toStationId] : fitStationIds
        }
        stopTrace={showingStop ? blockedStep : undefined}
        cameraKey={`${phase}_${pub.round}_${showingStop}`}
        labelStationIds={labelStationIds}
        ghostPathEdgeIds={ghostPathEdgeIds}
        preview={boardPreview}
        routeOptionEdgeIds={routeOptionIds}
        routeArrows={phase === 'FINALIZE'}
        routeStartStationId={myTrain.stationId}
        rulers={rulersOn}
      />
    );
  };

  /** 관전·결과 화면에서 쓰는 작은 지도(누를 수 없음) */
  const renderBoard = (_compactMode: boolean, _interactive: boolean) => (
    <div className="card jx-mini-board">
      <TransitBoardCanvas board={pub} compact highlightTrainId={myTrain?.id ?? null} />
    </div>
  );

  // ---------- 아래 시트 ----------
  const sheetClose = (
    <button
      type="button"
      className="jx-sheet-x"
      aria-label="닫기"
      onClick={() => {
        setSelectedEdge(null);
        setSheetMode('main');
      }}
    >
      ×
    </button>
  );

  const renderDealsBody = () => {
    if (!myTrain) return null;
    return (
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
    );
  };

  const renderRailSheet = (edge: RailEdge) => {
    if (!myTrain) return null;
    const owner = pub.trains.find((t) => t.id === edge.ownerTrainId);
    const title = edge.bridgeName ?? `${edgeCode(edge)} 선로`;
    if (edge.ownerTrainId === myTrain.id) {
      return (
        <>
          <div className="jx-sheet-head">
            <strong className="jx-sheet-title">
              <span className="train-swatch" style={{ background: myTrain.color }} /> 내 선로 · {title}
            </strong>
            {sheetClose}
          </div>
          <p className="jx-sheet-sub">전광판에 "이 선로 통행권 팔아요"를 걸 수 있어요.</p>
          <div className="jx-chip-row">
            {[1, 2, 3].map((p) => (
              <button key={p} type="button" className={`jx-chip mono ${offerPrice === p ? 'is-on' : ''}`} onClick={() => setOfferPrice(p)}>
                {p}C
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-lg btn-agree jx-sheet-cta"
            disabled={!canDeal || phase !== 'NEGOTIATE'}
            onClick={() => send('student:upsertPublicPosting', { edgeId: edge.id, intent: 'sell', price: offerPrice })}
          >
            {offerPrice}C에 판다고 공개
          </button>
        </>
      );
    }
    const typeLabel: Record<OfferType, string> = {
      paid_pass: '통행권 사기',
      mutual_swap: '표 맞교환',
      swap_with_diff: '교환+차액',
    };
    return (
      <>
        <div className="jx-sheet-head">
          <strong className="jx-sheet-title">
            {owner && <span className="train-swatch" style={{ background: owner.color }} />}
            {owner?.numberLabel}호 선로 지나가기
          </strong>
          {sheetClose}
        </div>
        <p className="jx-sheet-sub">
          {title} · {owner?.numberLabel}호에게 {typeLabel[offerType]}를 제안해요
        </p>
        {offerMore && (
          <div className="jx-chip-row">
            {(Object.keys(typeLabel) as OfferType[]).map((t) => (
              <button key={t} type="button" className={`jx-chip ${offerType === t ? 'is-on' : ''}`} onClick={() => setOfferType(t)}>
                {typeLabel[t]}
              </button>
            ))}
          </div>
        )}
        {offerType !== 'mutual_swap' && (
          <div className="jx-chip-row">
            {[0, 1, 2, 3].map((p) => (
              <button key={p} type="button" className={`jx-chip mono ${offerPrice === p ? 'is-on' : ''}`} onClick={() => setOfferPrice(p)}>
                {p}C
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn-lg btn-agree jx-sheet-cta"
          disabled={!canDeal}
          onClick={() => {
            send('student:createOffer', {
              targetTrainId: edge.ownerTrainId,
              type: offerType,
              roleAsSeller: false,
              price: offerType === 'mutual_swap' ? 0 : offerPrice,
              edgeHintId: edge.id,
            });
            setSelectedEdge(null);
            setSheetMode('deals');
          }}
        >
          <HandshakeIcon size={17} /> {offerType === 'mutual_swap' ? '맞교환 제안 보내기' : `${offerPrice}C로 제안 보내기`}
        </button>
        <div className="jx-sheet-links">
          <button type="button" className="jx-link" onClick={() => setOfferMore((v) => !v)}>
            {offerMore ? '제안 종류 접기' : '다른 제안 종류'}
          </button>
          <button
            type="button"
            className="jx-link"
            disabled={!canDeal || phase !== 'NEGOTIATE'}
            onClick={() => send('student:upsertPublicPosting', { edgeId: edge.id, intent: 'buy', price: offerPrice })}
          >
            전광판에 공개 요청
          </button>
        </div>
      </>
    );
  };

  const renderBuildSheet = (e: RailEdge) => {
    if (!myTrain) return null;
    const ok = buildableEdges.has(e.id);
    const reservedHere = myTrain.draft.buildChoice.kind === 'build' && myTrain.draft.buildChoice.edgeId === e.id;
    const what = e.isBridge ? '다리' : '선로';
    return (
      <>
        <div className="jx-sheet-head">
          <strong className="jx-sheet-title">
            {edgeCode(e)} {what} 짓기
          </strong>
          {sheetClose}
        </div>
        {!canBuild ? (
          <p className="jx-sheet-sub">건설은 기관사가 해요.</p>
        ) : ok ? (
          <>
            <p className="jx-sheet-sub">지으면 {myTrain.numberLabel}호 색 선로가 돼요.</p>
            <div className="jx-sheet-actions">
              {reservedHere ? (
                <button type="button" className="btn btn-lg btn-outline jx-sheet-cta" onClick={() => send('student:setBuildChoice', { choice: { kind: 'none' } })}>
                  ✓ 예약됨 · 눌러서 취소
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-lg btn-agree jx-sheet-cta"
                  onClick={() => {
                    soundEngine.playClick();
                    send('student:setBuildChoice', { choice: { kind: 'build', edgeId: e.id, usePriorityBoost: false } });
                    setSelectedEdge(null);
                  }}
                >
                  여기 {what} 짓기
                </button>
              )}
              {myTrain.hasPriorityBoost && !reservedHere && (
                <button
                  type="button"
                  className="btn btn-lg btn-amber"
                  onClick={() => {
                    send('student:setBuildChoice', { choice: { kind: 'build', edgeId: e.id, usePriorityBoost: true } });
                    setSelectedEdge(null);
                  }}
                >
                  <BoltIcon size={15} color="#18222D" /> 우선권
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="jx-sheet-sub is-warn">내 열차에서 3칸보다 멀어서 이번에는 못 지어요.</p>
        )}
      </>
    );
  };

  const renderNegotiateMain = () => {
    if (!myTrain) return null;
    const bc = myTrain.draft.buildChoice;
    if (!canBuild) {
      return (
        <>
          <strong className="jx-sheet-title">남의 선로를 눌러 협상해요</strong>
          <p className="jx-sheet-sub">기관사는 선로를 짓고, 나는 통행권을 사고팔아요.</p>
          <button type="button" className="btn btn-lg btn-agree jx-sheet-cta" onClick={() => setSheetMode('deals')}>
            <HandshakeIcon size={17} /> 거래함 열기{dealBadge > 0 ? ` · 새 소식 ${dealBadge}` : ''}
          </button>
        </>
      );
    }
    const reservedEdge = bc.kind === 'build' ? pub.map.edges[bc.edgeId] : null;
    return (
      <>
        <strong className="jx-sheet-title">
          {bc.kind === 'build' && reservedEdge
            ? `${edgeCode(reservedEdge)} 짓기 예약됨`
            : bc.kind === 'maintenance'
              ? '정비 골랐어요 (+1C)'
              : '선로 1개 짓기'}
        </strong>
        <p className="jx-sheet-sub">
          {bc.kind === 'none' ? '지도의 점선을 눌러요. 노란 점선은 가장 짧은 길이에요.' : '다른 점선을 누르면 바꿀 수 있어요.'}
        </p>
        <div className="jx-sheet-actions">
          <button
            type="button"
            className={`btn btn-lg ${bc.kind === 'maintenance' ? 'btn-amber' : 'btn-outline'}`}
            onClick={() => send('student:setBuildChoice', { choice: { kind: bc.kind === 'maintenance' ? 'none' : 'maintenance' } })}
          >
            <WrenchIcon size={16} /> {bc.kind === 'maintenance' ? '정비 취소' : '정비 +1C'}
          </button>
          {bc.kind === 'build' && (
            <button type="button" className="btn btn-lg btn-outline" onClick={() => send('student:setBuildChoice', { choice: { kind: 'none' } })}>
              예약 취소
            </button>
          )}
        </div>
      </>
    );
  };

  const renderPassPicker = () => {
    if (!myTrain || !canDeal || agreedGrantableOffers.length === 0) return null;
    return (
      <div className="jx-sheet-block">
        <strong className="jx-sheet-label">통행표 1장 내기</strong>
        <div className="jx-chip-row is-wrap">
          {agreedGrantableOffers.map((o) => {
            const targetId =
              o.type === 'paid_pass' ? o.buyerTrainId : o.proposerTrainId === myTrain.id ? o.counterpartyTrainId : o.proposerTrainId;
            const target = pub.trains.find((t) => t.id === targetId);
            const selected = myTrain.draft.selectedPassOfferId === o.id;
            return (
              <button
                key={o.id}
                type="button"
                className={`jx-chip ${selected ? 'is-on' : ''}`}
                onClick={() => send('student:setFinalPass', { offerId: o.id, lock: true })}
              >
                {target && <span className="train-swatch" style={{ background: target.color, width: 10, height: 10 }} />}
                {target?.numberLabel}호 · {o.type === 'mutual_swap' ? '맞교환' : `${o.price}C`}
              </button>
            );
          })}
          <button
            type="button"
            className={`jx-chip ${myTrain.draft.selectedPassOfferId === null && myTrain.draft.selectedFreePassTrainId === null ? 'is-on' : ''}`}
            onClick={() => send('student:setFinalPass', { offerId: null, freePassTrainId: null, lock: true })}
          >
            안 냄
          </button>
        </div>
      </div>
    );
  };

  const renderFinalizeMain = () => {
    if (!myTrain) return null;
    const steps = myTrain.draft.routeEdgeIds;
    const locked = myTrain.draft.routeLocked;
    const plan = (
      <RoutePlan
        board={pub}
        train={myTrain}
        stationIds={routeStations}
        canBuild={canBuild}
        options={nextStepEdges}
        onChoose={handleEdgeTap}
      />
    );
    if (!canBuild) {
      return (
        <>
          {plan}
          {agreedGrantableOffers.length === 0 && <p className="jx-sheet-sub">낼 통행표가 없어요.</p>}
          {renderPassPicker()}
        </>
      );
    }
    return (
      <>
        {plan}
        <div className="jx-sheet-actions">
          <button
            type="button"
            className="btn btn-lg btn-outline"
            disabled={locked || steps.length === 0}
            onClick={() => send('student:setRoute', { routeEdgeIds: steps.slice(0, -1), lock: false })}
          >
            ↶ 한 칸 취소
          </button>
          <button
            type="button"
            className={`btn btn-lg ${locked ? 'btn-dark' : 'btn-agree'} jx-sheet-cta`}
            onClick={() => send('student:setRoute', { routeEdgeIds: steps, lock: !locked })}
          >
            {locked ? '다시 고치기' : steps.length ? '이 경로로 확정' : '이 역에서 대기'}
          </button>
        </div>
        {renderPassPicker()}
      </>
    );
  };

  const renderResolveMain = () => {
    if (!myTrain) return null;
    if (!myReceipt || myReceipt.round !== pub.round) {
      return (
        <>
          <strong className="jx-sheet-title">모든 열차가 출발했어요</strong>
          <p className="jx-sheet-sub">지도에서 내 열차를 따라가 봐요.</p>
        </>
      );
    }
    const paid = myReceipt.tollTransactions.filter((t) => t.direction === 'paid').reduce((s, t) => s + t.amount, 0);
    const got = myReceipt.tollTransactions.filter((t) => t.direction === 'received').reduce((s, t) => s + t.amount, 0);
    return (
      <>
        <div className="jx-sheet-head">
          <strong className="jx-sheet-title">
            R{myReceipt.round} 영수증
          </strong>
          <button type="button" className="jx-link" onClick={() => setReceiptOpen((v) => !v)}>
            {receiptOpen ? '접기' : '자세히'}
          </button>
        </div>
        {myMovement && <TravelledRoute map={pub.map} movement={myMovement} />}
        {blockedStep && myReceipt.stoppedReason ? (
          <button
            className="jx-stop-cause"
            type="button"
            aria-pressed={showingStop}
            onClick={() => {
              setInspectStop(!showingStop);
              setReceiptOpen(false);
              setUse3DBoard(false);
            }}
          >
            {showingStop
              ? `${codeOf(blockedStep.fromStationId)} 정차 · 점선은 미통과 · 전체 보기`
              : `멈춘 이유 · ${myReceipt.stoppedReason} → 지도`}
          </button>
        ) : (
          <p className="jx-sheet-sub">
            {myReceipt.stoppedReason ? `✕ ${myReceipt.stoppedReason}` : myReceipt.movementSummary}
          </p>
        )}
        <div className="jx-chip-row is-wrap">
          {myReceipt.delivered && <span className="jx-pill is-gold">도착 +4점</span>}
          {paid > 0 && <span className="jx-pill is-red mono">통행료 −{paid}C</span>}
          {got > 0 && <span className="jx-pill is-green mono">통행료 +{got}C</span>}
          {(myReceipt.secretMissionPoints ?? 0) > 0 && <span className="jx-pill is-violet">비밀 미션 +{myReceipt.secretMissionPoints}점</span>}
          <span className="jx-pill mono">잔액 {myReceipt.walletAfter}C · {myReceipt.scoreAfter}점</span>
        </div>
        {myTrain.nextDestinationPreview && (
          <p className="jx-sheet-sub">
            <SparkIcon size={13} color="#066E50" /> 다음 목적지 {myTrain.nextDestinationPreview.label}
          </p>
        )}
        {receiptOpen && <div className="jx-sheet-scroll">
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
                      {blockedStep ? (
                        <button
                          type="button"
                          className="jx-stop-cause"
                          onClick={() => {
                            setUse3DBoard(false);
                            setInspectStop(true);
                            setReceiptOpen(false);
                          }}
                        >
                          멈춘 이유 · {myReceipt.stoppedReason} → 지도 보기
                        </button>
                      ) : (
                        `✕ 멈춘 이유: ${myReceipt.stoppedReason}`
                      )}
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
        </div>}
      </>
    );
  };

  const renderSheet = () => {
    if (!myTrain) return null;
    if (sheetMode === 'deals' && inPlanPhase) {
      return (
        <section className="jx-sheet is-tall" aria-label="거래함">
          <div className="jx-sheet-grab" aria-hidden="true" />
          <div className="jx-sheet-head">
            <strong className="jx-sheet-title">
              <HandshakeIcon size={18} /> 거래함
            </strong>
            {sheetClose}
          </div>
          <div className="jx-sheet-scroll">{renderDealsBody()}</div>
        </section>
      );
    }
    let body: React.ReactNode = null;
    if (phase === 'NEGOTIATE') {
      if (selectedEdge?.kind === 'private' && selectedEdge.ownerTrainId) body = renderRailSheet(selectedEdge);
      else if (selectedEdge?.kind === 'candidate') body = renderBuildSheet(selectedEdge);
      else body = renderNegotiateMain();
    } else if (phase === 'FINALIZE') {
      body = renderFinalizeMain();
    } else {
      body = renderResolveMain();
    }
    return (
      <section className={`jx-sheet ${receiptOpen && phase === 'RESOLVE' ? 'is-tall' : ''}`} aria-label="지금 할 일">
        <div className="jx-sheet-grab" aria-hidden="true" />
        {body}
      </section>
    );
  };

  const summaryText = (() => {
    if (!myTrain) return '';
    const stationName = pub.map.stations[myTrain.stationId]?.name ?? codeOf(myTrain.stationId);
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
    return `현재 역: ${stationName} · 목적지: ${myTrain.currentDestinationLabel} · 인접 선로: ${adjacentList.join(', ')}`;
  })();

  // ---------- 화면 ----------
  return (
    <div className="mobile-frame-outer">
      <div className={`mobile-app jx-app ${stageMode ? 'is-stage' : ''}`}>
        {transportMode === 'LOCAL' && (
          <div className="local-mode-banner" role="alert" style={{ padding: '8px 12px', fontSize: 13.5 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertIcon size={15} /> 선생님 화면과 연결 안 됨 (한 기기 체험)
            </span>
            <button
              type="button"
              className="btn btn-sm btn-dark"
              style={{ minHeight: 32, padding: '3px 10px' }}
              onClick={() => {
                resetTransportModeCache();
                retryConnection();
              }}
            >
              재시도
            </button>
          </div>
        )}
        {!connected && <div className="jx-offline" role="status">연결이 끊겼어요 · 다시 잇는 중…</div>}

        {/* 맨 위 한 줄: 내 열차 · 크레딧 · 점수 · 목적지 · 남은 시간 · 메뉴 */}
        <header
          className="jx-top"
          style={{
            ['--train' as string]: myTrain?.color ?? '#1b2632',
            ['--on-train' as string]: myTrain?.textOnColor ?? '#ffffff',
          }}
        >
          {hudPop && (
            <div key={hudPop.id} className={`mobile-hud-float ${hudPop.tone === 'gold' ? 'is-gold' : 'is-emerald'}`} aria-live="polite">
              {hudPop.text}
            </div>
          )}
          <span className={`jx-top-num mono ${secretBadge.honking ? 'jx-honk' : ''}`} {...secretBadge.badgeProps}>
            {myTrain ? myTrain.numberLabel : <TrainIcon size={20} color="currentColor" />}
          </span>
          {myTrain ? (
            <>
              <span className="jx-top-stat mono" aria-label={`크레딧 ${myTrain.walletAvailable}`}>
                <CoinIcon size={14} />
                {myTrain.walletAvailable}C
                {myTrain.walletReserved > 0 && <small>−{myTrain.walletReserved}</small>}
              </span>
              <span className="jx-top-stat mono" aria-label={`점수 ${myTrain.score}`}>
                <TrophyIcon size={14} color="currentColor" />
                {myTrain.score}
              </span>
              <span className="jx-top-stat is-dest" aria-label={`목적지 ${myTrain.currentDestinationLabel}`}>
                <AnchorIcon size={14} color="currentColor" />
                {codeOf(myTrain.currentDestinationId)}
              </span>
            </>
          ) : (
            <span className="jx-top-name">{me.playerName}</span>
          )}
          <span className="jx-top-gap" />
          {showClock && (
            <span
              className={`jx-top-clock mono ${clockUrgent ? 'is-urgent' : ''}`}
              aria-label={pub.paused ? '일시정지' : `남은 시간 ${clockText}`}
            >
              {pub.paused ? <PauseIcon size={16} color="currentColor" /> : clockText}
            </span>
          )}
          <button type="button" className="jx-top-menu" aria-label="메뉴 열기" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <span aria-hidden="true">☰</span>
            {view.mySecretMission && <i className="jx-dot" aria-hidden="true" />}
          </button>
        </header>

        {/* 단계 바: 전광판과 같은 4칸. 지금 칸만 진하다. */}
        <nav className="jx-phasebar" aria-label={`라운드 ${pub.round}/${pub.totalRounds} 진행 단계`}>
          {phase !== 'LOBBY' && <span className="jx-phase-round mono">R{pub.round}/{pub.totalRounds}</span>}
          {STAGE_STEPS.map((s, i) => (
            <span
              key={s.phase}
              className={`jx-phase-seg ${i === stageIdx ? 'is-on' : ''} ${stageIdx > i ? 'is-done' : ''}`}
              aria-current={i === stageIdx ? 'step' : undefined}
            >
              {s.label}
            </span>
          ))}
        </nav>

        {me.partnerName &&
          (me.partnerTakeoverAllowed ||
            (typeof me.partnerTakeoverCountdownSec === 'number' && me.partnerTakeoverCountdownSec > 0)) && (
            <div className="jx-partner-strip" role="status">
              {me.partnerTakeoverAllowed ? (
                <>
                  <HandshakeIcon size={15} color="#92400E" /> 짝({me.partnerName}) 대신 모두 입력할 수 있어요
                </>
              ) : (
                <>
                  <ClockIcon size={15} color="#B45309" /> 짝 연결 대기 · {me.partnerTakeoverCountdownSec}초 뒤 대신 입력
                </>
              )}
            </div>
          )}

        {stageMode ? (
          <div className="jx-stage">
            <div className="jx-stage-map" aria-describedby="jx-board-text-summary">
              {renderStageBoard()}
              <div id="jx-board-text-summary" className="sr-only">
                {summaryText}
              </div>
              {inPlanPhase && canDeal && (
                <button type="button" className={`jx-deal-chip ${sheetMode === 'deals' ? 'is-on' : ''}`} onClick={() => setSheetMode((m) => (m === 'deals' ? 'main' : 'deals'))}>
                  <HandshakeIcon size={16} /> 거래
                  {dealBadge > 0 && <b className="mono">{dealBadge}</b>}
                </button>
              )}
              {toast && <div className="jx-map-pill is-toast" role="status">{toast}</div>}
              {!toast && !destPing && nextPing && (
                <div className="jx-map-pill is-gold" role="status">
                  <SparkIcon size={15} color="currentColor" /> 다음 목적지 {nextPing}
                </div>
              )}
              {!toast && destPing && myTrain && (
                <div className="jx-map-pill is-gold" role="status">
                  <AnchorIcon size={15} color="currentColor" /> 새 목적지 {codeOf(myTrain.currentDestinationId)}
                </div>
              )}
              {!toast && !destPing && !nextPing && phase === 'FINALIZE' && routeOptionIds && routeOptionIds.size > 0 && myTrain && (
                <div className="jx-map-pill" role="status">
                  {routeStations.includes(myTrain.currentDestinationId)
                    ? '목적지에 닿으면 운행을 마쳐요'
                    : use3DBoard ? '역 목록에서 다음 역을 골라요' : '화살표나 역 목록으로 선택 · 최대 3칸'}
                </div>
              )}
            </div>
            {renderSheet()}
          </div>
        ) : (
          <div className="jx-scroll">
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

              <button className="btn btn-lg btn-agree" style={{ width: '100%' }} onClick={() => pub.relayLobby !== false ? setLesson("rules") : onOpenTutorial(false)}>
                <BookIcon size={17} /> {pub.relayLobby !== false ? (pub.relayTurns !== false ? '38초 모션 규칙 보기' : '37초 모션 규칙 보기') : '시작 전 모션 규칙 보기'}
              </button>
              {pub.relayLobby !== false && <button className="btn btn-lg btn-outline" onClick={() => setLesson('practice')}>{pub.relayTurns !== false ? '바로 석탄 쓰기 연습' : '바로 한 칸 운전 연습'}</button>}
              {lesson && createPortal(<GuidedTutorial open relay turns={pub.relayTurns !== false} practice={lesson === 'practice'} onClose={() => setLesson(null)} />, document.body)}
            </div>
          )}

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
        )}

        {/* 메뉴: 화면에서 뺀 것들을 한곳에 */}
        {menuOpen && (
          <div className="jx-menu-backdrop" onClick={() => setMenuOpen(false)}>
            <aside className="jx-menu" role="dialog" aria-label="메뉴" onClick={(e) => e.stopPropagation()}>
              <div className="jx-sheet-head">
                <strong className="jx-sheet-title">
                  {myTrain ? `${myTrain.numberLabel}호 · ` : ''}
                  {me.playerName}
                </strong>
                <button type="button" className="jx-sheet-x" aria-label="메뉴 닫기" onClick={() => setMenuOpen(false)}>
                  ×
                </button>
              </div>
              <p className="jx-sheet-sub">
                <DriverCapIcon size={13} color="currentColor" /> {roleLabel}
                {me.partnerName ? ` · 짝 ${me.partnerName}` : ''}
                {myTrain?.hasPriorityBoost ? ' · 건설 우선권 있음' : ''}
              </p>
              {myTrain?.nextDestinationPreview && (
                <p className="jx-sheet-sub">
                  <SparkIcon size={13} color="#066E50" /> 다음 목적지(퀴즈 보상): <b>{myTrain.nextDestinationPreview.label}</b>
                </p>
              )}
              {view.mySecretMission && !me.isSpectator && <SecretMissionCard mission={view.mySecretMission} />}
              <button
                type="button"
                className="jx-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenTutorial(pub.phase === 'LOBBY' && pub.relayLobby !== false, pub.relayTurns !== false);
                }}
              >
                <BookIcon size={17} /> 규칙·Q&amp;A
              </button>
              {stageMode && (
                <>
                  <button type="button" className="jx-menu-item" aria-pressed={rulersOn} onClick={toggleRulers}>
                    <MapIcon size={17} /> 좌표 눈금 {rulersOn ? '끄기' : '켜기'}
                  </button>
                  <button
                    type="button"
                    className="jx-menu-item"
                    aria-pressed={use3DBoard}
                    onClick={() => {
                      if (!use3DBoard) setInspectStop(false);
                      setUse3DBoard((v) => !v);
                    }}
                  >
                    <TrainIcon size={17} /> {use3DBoard ? '2D 지도로 보기' : '3D 지도로 보기'}
                  </button>
                  <details className="jx-menu-item is-details">
                    <summary>
                      <CompassIcon size={17} /> 지도를 글로 보기
                    </summary>
                    <p>{summaryText}</p>
                    {routeOptionIds && routeOptionIds.size > 0 && routeTailStationId && myTrain && (
                      <div className="jx-chip-row is-wrap" role="group" aria-label="다음 칸 고르기">
                        {nextStepEdges.map((e) => (
                          <button key={e.id} type="button" className="jx-chip" onClick={() => handleEdgeTap(e)}>
                            → {codeOf(getOtherStation(e, routeTailStationId))} · {routeOptionTag(pub, e, myTrain.id, buildPreviewEdgeId).text}
                          </button>
                        ))}
                      </div>
                    )}
                  </details>
                </>
              )}
              {me.partnerName && myTrain && (
                <form
                  className="jx-menu-ping"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!partnerNoteInput.trim()) return;
                    send('student:partnerNote', { note: partnerNoteInput });
                    setPartnerNoteInput('');
                  }}
                >
                  <input
                    className="input-field"
                    placeholder={`짝(${me.partnerName})에게 짧은 추천`}
                    value={partnerNoteInput}
                    onChange={(e) => setPartnerNoteInput(e.target.value)}
                  />
                  <button type="submit" className="btn btn-sm btn-dark">
                    보내기
                  </button>
                  {myTrain.draft.partnerNote && <span className="jx-pill">짝의 추천: {myTrain.draft.partnerNote}</span>}
                </form>
              )}
              <div className="jx-menu-foot">
                <span>
                  <i className={`jx-conn ${connected ? 'is-on' : ''}`} /> {connected ? '연결됨' : '다시 잇는 중'} · 재입장 PIN{' '}
                  <b className="mono">{me.pin}</b>
                </span>
                <button type="button" className="jx-link" onClick={onExit}>
                  방 나가기
                </button>
              </div>
            </aside>
          </div>
        )}

        {stinger && (
          <div key={stinger.id} className="jx-stinger" aria-hidden="true">
            <span>{stinger.text}</span>
          </div>
        )}
      </div>

      {!stageMode && toast && <div className="toast-banner fx-float-in">{toast}</div>}
      <StudentMoments view={view} movement={myMovement} />
    </div>
  );
};
