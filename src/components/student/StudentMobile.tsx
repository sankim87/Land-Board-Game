import React, { useMemo, useState } from 'react';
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
import { useRoomConnection } from '../../hooks/useRoomConnection.js';
import { TransitBoardCanvas } from '../board/TransitBoardCanvas.js';
import {
  AnchorIcon,
  BookIcon,
  CoinIcon,
  DriverCapIcon,
  HandshakeIcon,
  TicketIcon,
  TrainIcon,
  WrenchIcon,
} from '../icons/GameIcons.js';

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
  const { view, connected, error, toast, send } = useRoomConnection<StudentPrivateView>({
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

  const myTrain = view?.myTrain ?? null;
  const pub = view?.publicBoard ?? null;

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

  // Compute valid next route edges from current tail of draft route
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

  if (error) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 24, justifyContent: 'center', textAlign: 'center' }}>
          <h2>연결 오류</h2>
          <p style={{ color: '#475569' }}>{error}</p>
          <button className="btn btn-dark" onClick={onExit}>다시 입장하기</button>
        </div>
      </div>
    );
  }

  if (!view || !pub) {
    return (
      <div className="mobile-frame-outer">
        <div className="mobile-app" style={{ padding: 24, justifyContent: 'center', textAlign: 'center' }}>
          <TrainIcon size={36} color="#047857" />
          <div style={{ marginTop: 10, fontWeight: 800 }}>방 {roomCode}에 연결 중...</div>
        </div>
      </div>
    );
  }

  const { me, myQuiz, myOffers, myReceipt } = view;
  const roleLabel =
    me.role === 'driver' ? '기관사(경로·건설)' : me.role === 'stationmaster' ? '역장(협상·통행표)' : '1인 열차';

  // Intuitive "지금 할 일" visual action guide
  const nowActionGuide = (() => {
    if (pub.phase === 'LOBBY') return '교사가 게임을 시작할 때까지 대기해요. 규칙 가이드를 먼저 볼 수 있어요!';
    if (pub.phase === 'QUIZ') return '① 퀴즈 최대 3문항에 도전해 미리보기·크레딧·우선권 부스트를 챙기세요!';
    if (pub.phase === 'NEGOTIATE') {
      if (me.role === 'driver') return '② [기관사] 지도에서 건설할 점선 선로 1개를 예약하거나 정비를 고르세요!';
      if (me.role === 'stationmaster') return '② [역장] 남의 선로를 눌러 공개 요청을 걸거나 1:1 조건에 동의하세요!';
      return '② 지도의 선로를 눌러 협상하거나 선로 1개 건설(또는 정비 +1C)을 고르세요!';
    }
    if (pub.phase === 'FINALIZE') {
      if (me.role === 'driver') return '③ [기관사] [경로·표] 탭에서 최대 3구간 경로를 확정하세요!';
      if (me.role === 'stationmaster') return '③ [역장] [경로·표] 탭에서 누구에게 단 1장의 통행표를 줄지 확정하세요!';
      return '③ 마감 전! [경로·표] 탭에서 3구간 경로와 단 1장의 통행표를 확정하세요!';
    }
    if (pub.phase === 'RESOLVE') return '④ 운행 완료! 아래 내 비공개 영수증에서 통행료와 점수를 확인하세요.';
    return '게임 종료! 최종 순위와 오답 복기를 전광판에서 확인하세요.';
  })();

  const handleEdgeTap = (edge: RailEdge) => {
    soundEngine.playClick();
    setSelectedPosting(null);
    setSelectedEdge(edge);

    // If user is in route tab & can edit route, tapping an adjacent edge appends directly!
    if (tab === 'route' && me.canEditRouteAndBuild && myTrain && (pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE')) {
      if (nextStepEdges.some((e) => e.id === edge.id)) {
        const nextRoute = [...myTrain.draft.routeEdgeIds, edge.id];
        send('student:setRoute', { routeEdgeIds: nextRoute, lock: false });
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

  return (
    <div className="mobile-frame-outer">
      <div className="mobile-app">
        {/* TOP B2-v1.4 DEEP-SLATE HEADER */}
        <header className="mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            {myTrain ? (
              <span
                className="mono"
                style={{
                  background: myTrain.color,
                  color: myTrain.textOnColor,
                  padding: '4px 9px',
                  borderRadius: 8,
                  fontWeight: 900,
                  fontSize: 14,
                  border: '1.5px solid rgba(255,255,255,0.65)',
                }}
              >
                {myTrain.numberLabel}호
              </span>
            ) : (
              <TrainIcon size={20} color="#FFF" />
            )}
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5 }}>
                <DriverCapIcon size={14} color="#FDE68A" />
                <span>{roleLabel}</span>
              </div>
              <div style={{ fontSize: 11, color: '#CBD5E1' }}>
                {me.playerName} · PIN <span className="mono">{me.pin}</span>
                {me.partnerName ? ` · 짝: ${me.partnerName}` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {myTrain && (
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 10.5, color: '#94A3B8', fontWeight: 700 }}>목적지</div>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: '#FDE68A', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <AnchorIcon size={12} color="#FDE68A" />
                  {myTrain.currentDestinationLabel.split(' ')[0]}
                </div>
              </div>
            )}
            <button
              className="btn btn-sm btn-outline"
              style={{ padding: '5px 8px', background: 'rgba(255,255,255,0.1)', color: '#FFF', borderColor: 'rgba(255,255,255,0.25)' }}
              onClick={onOpenTutorial}
              aria-label="규칙 도움말"
            >
              <BookIcon size={15} />
            </button>
          </div>
        </header>

        {/* PHASE CLOCK & INTUITIVE ACTION GUIDE */}
        <div className="mobile-action-banner">
          <span className="mono" style={{ background: '#1E293B', color: '#FFF', padding: '2px 7px', borderRadius: 6, fontSize: 12, flexShrink: 0 }}>
            {pub.phase === 'LOBBY' || pub.phase === 'DEBRIEF'
              ? `R${pub.round}`
              : `${Math.floor(pub.timerRemainingSec / 60)}:${String(pub.timerRemainingSec % 60).padStart(2, '0')}`}
          </span>
          <span>{nowActionGuide}</span>
        </div>

        {/* WALLET & STATUS STRIP */}
        {myTrain && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 14px',
              background: '#FFFFFF',
              borderBottom: '1px solid #E2DCD0',
              fontSize: 12.5,
              fontWeight: 800,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <CoinIcon size={16} />
              사용 가능 <span className="mono" style={{ color: '#047857' }}>{myTrain.walletAvailable}C</span>
              <span style={{ color: '#94A3B8' }}>|</span>
              예약 <span className="mono" style={{ color: '#D97706' }}>{myTrain.walletReserved}C</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {myTrain.hasPriorityBoost && <span className="badge badge-amber" style={{ fontSize: 11 }}>⚡우선권</span>}
              <span className="mono" style={{ color: '#1E293B' }}>{myTrain.score}점</span>
            </span>
          </div>
        )}

        {/* MAIN CONTENT BY PHASE */}
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
          {/* LOBBY */}
          {pub.phase === 'LOBBY' && (
            <div className="ticket-card" style={{ textAlign: 'center', padding: '24px 18px' }}>
              <TrainIcon size={40} color="#047857" />
              <h2 style={{ margin: '10px 0 6px', fontSize: 20, fontWeight: 900 }}>입장 완료!</h2>
              <p style={{ margin: 0, color: '#475569', fontSize: 14 }}>
                <strong>{me.playerName}</strong>님, 방 <strong>{pub.roomCode}</strong>에 연결되었어요.
              </p>
              <div style={{ marginTop: 14, padding: 10, borderRadius: 10, background: '#FFFFFF', border: '1px dashed #CBD5E1', fontSize: 13 }}>
                재입장 PIN: <strong className="mono" style={{ fontSize: 16, color: '#047857' }}>{me.pin}</strong>
                <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                  새로고침하거나 끊겨도 이 번호로 바로 복구돼요
                </div>
              </div>
              <button className="btn btn-agree" style={{ width: '100%', marginTop: 14 }} onClick={onOpenTutorial}>
                시작 전 1분 그림 가이드 보기
              </button>
            </div>
          )}

          {/* PHASE 1: QUIZ (Up to 3 questions + tier reward choice) */}
          {pub.phase === 'QUIZ' && myQuiz && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="ticket-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="badge badge-dark">라운드 {pub.round} 퀴즈 도전</span>
                  <span className="badge badge-green">
                    {myQuiz.isPair
                      ? `페어 합산 정답 ${myQuiz.teamCorrectCount}/6 (티어 ${myQuiz.currentTier})`
                      : `내 정답 ${myQuiz.myCorrectCount}/3 (티어 ${myQuiz.currentTier})`}
                  </span>
                </div>

                {(() => {
                  const nextQ = myQuiz.questions.find(
                    (q) => !myQuiz.attempts.some((a) => a.questionId === q.id),
                  );
                  if (!nextQ) {
                    return (
                      <div style={{ marginTop: 14, textAlign: 'center' }}>
                        <div style={{ fontSize: 16, fontWeight: 900, color: '#047857' }}>
                          이번 라운드 3문항 도전 완료!
                        </div>
                        <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>
                          {myQuiz.currentTier === 0
                            ? '오답이어도 선로 건설·협상·운행은 모두 정상 진행돼요!'
                            : '아래에서 이번 라운드 퀴즈 보상을 골라 두세요.'}
                        </div>

                        {myQuiz.currentTier === 1 && pub.round < pub.totalRounds && (
                          <div className="cta-row" style={{ marginTop: 12 }}>
                            <button
                              className={`btn btn-sm ${myQuiz.rewardChoice === 'preview' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'preview' })}
                            >
                              다음 목적지 미리보기
                            </button>
                            <button
                              className={`btn btn-sm ${myQuiz.rewardChoice === 'credit' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'credit' })}
                            >
                              즉시 +1C 받기
                            </button>
                          </div>
                        )}
                        {myQuiz.currentTier >= 2 && pub.round < pub.totalRounds && (
                          <div className="cta-row" style={{ marginTop: 12 }}>
                            <button
                              className={`btn btn-sm ${myQuiz.rewardChoice === 'both' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'both' })}
                            >
                              미리보기 + 1C
                            </button>
                            <button
                              className={`btn btn-sm ${myQuiz.rewardChoice === 'two_credits' ? 'btn-agree' : 'btn-outline'}`}
                              onClick={() => send('student:chooseQuizReward', { choice: 'two_credits' })}
                            >
                              즉시 +2C 받기
                            </button>
                          </div>
                        )}
                        {myQuiz.currentTier === 3 && (
                          <div className="badge badge-amber" style={{ marginTop: 10 }}>
                            ⚡ 3단계 달성! 건설 우선권 부스트 자동 예약됨
                          </div>
                        )}
                      </div>
                    );
                  }

                  const qNum = myQuiz.attempts.length + 1;
                  return (
                    <div style={{ marginTop: 12 }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B' }}>
                        문항 {qNum} / {myQuiz.questions.length}
                        {nextQ.category ? ` · 구역 주제 [${nextQ.category}]` : ''}
                      </div>
                      <h3 style={{ margin: '6px 0 12px', fontSize: 16.5, lineHeight: 1.45 }}>
                        {nextQ.question}
                      </h3>

                      {nextQ.choices.length >= 2 ? (
                        <div style={{ display: 'grid', gap: 8 }}>
                          {nextQ.choices.map((ch) => (
                            <button
                              key={`${nextQ.id}_${ch}`}
                              className="btn btn-outline"
                              style={{ justifyContent: 'flex-start', padding: '12px 14px', textAlign: 'left' }}
                              onClick={(e) => {
                                e.currentTarget.blur();
                                soundEngine.playClick();
                                send('student:submitQuiz', { questionId: nextQ.id, answer: ch });
                              }}
                            >
                              {ch}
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
                            placeholder="정답 입력..."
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

              {/* Recent Attempt Instant Feedback */}
              {myQuiz.attempts.length > 0 && (
                <div style={{ display: 'grid', gap: 6 }}>
                  {myQuiz.attempts.map((a, i) => (
                    <div
                      key={a.questionId}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 10,
                        background: a.correct ? '#ECFDF5' : '#FFF1F2',
                        border: `1px solid ${a.correct ? '#6EE7B7' : '#FDA4AF'}`,
                        fontSize: 12.5,
                      }}
                    >
                      <strong>{i + 1}번 {a.correct ? '✓ 정답!' : `✕ 오답 (정답: ${a.correctAnswer})`}</strong>
                      {a.explanation && <div style={{ color: '#475569', marginTop: 2 }}>{a.explanation}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PHASE 2 & 3: NEGOTIATION + BUILD + FINAL ROUTE & PASS */}
          {(pub.phase === 'NEGOTIATE' || pub.phase === 'FINALIZE') && myTrain && (
            <>
              {/* Delivery Distance Shortcut Banner (B2-v1.4: 3칸 vs 5칸) */}
              {deliveryComparison && (
                <div
                  style={{
                    background: '#26323D',
                    color: '#FFF',
                    borderRadius: 11,
                    padding: '8px 12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <span>목적지: <strong style={{ color: '#FDE68A' }}>{myTrain.currentDestinationLabel}</strong></span>
                  <span className="mono">
                    지름길 {deliveryComparison.allTracksSteps}칸({deliveryComparison.allTracksTurns}턴) vs 공용 {deliveryComparison.publicSteps}칸({deliveryComparison.publicTurns}턴)
                  </span>
                </div>
              )}

              {myTrain.nextDestinationPreview && (
                <div className="badge badge-green" style={{ justifyContent: 'center' }}>
                  🔮 다음 배송지 미리보기: {myTrain.nextDestinationPreview.label}
                </div>
              )}

              {/* Compact Tab Switcher (consistent active dark-slate indicator across all 3 tabs) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                <button
                  className={`btn btn-sm ${tab === 'map' ? 'btn-dark' : 'btn-outline'}`}
                  onClick={() => setTab('map')}
                >
                  지도·건설
                </button>
                <button
                  className={`btn btn-sm ${tab === 'deals' ? 'btn-dark' : 'btn-outline'}`}
                  onClick={() => setTab('deals')}
                >
                  거래함 ({myOffers.filter((o) => o.status === 'pending' || o.status === 'agreed').length})
                </button>
                <button
                  className={`btn btn-sm ${tab === 'route' ? 'btn-dark' : 'btn-outline'}`}
                  onClick={() => setTab('route')}
                >
                  경로·통행표
                </button>
              </div>

              {/* Interactive Mini Transit Map (shown on Map & Route tabs; hidden in Deals tab so inbox is immediately above the fold!) */}
              {tab !== 'deals' && (
                <div className="card" style={{ padding: 6 }}>
                  <TransitBoardCanvas
                    board={pub}
                    compact
                    highlightTrainId={myTrain.id}
                    selectedEdgeId={selectedEdge?.id ?? null}
                    draftRouteEdgeIds={myTrain.draft.routeEdgeIds}
                    buildableEdgeIds={me.canEditRouteAndBuild ? buildableEdges : undefined}
                    selectedBuildEdgeId={
                      myTrain.draft.buildChoice.kind === 'build'
                        ? myTrain.draft.buildChoice.edgeId
                        : null
                    }
                    onEdgeClick={handleEdgeTap}
                    onPostingClick={(posting) => {
                      soundEngine.playClick();
                      setSelectedPosting(posting);
                      setSelectedEdge(pub.map.edges[posting.edgeId] ?? null);
                    }}
                  />
                </div>
              )}

              {/* TAB 1: MAP INTERACTION & BUILD/MAINTENANCE */}
              {tab === 'map' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  {/* Clicked Public Posting -> B2-v1.4 [2C 조건에 동의] + Escrow Warning */}
                  {selectedPosting && selectedPosting.requesterTrainId !== myTrain.id && (() => {
                    const pEdge = pub.map.edges[selectedPosting.edgeId];
                    const segLabel = pEdge
                      ? (pEdge.bridgeName ?? `${pub.map.stations[pEdge.from]?.code ?? ''}–${pub.map.stations[pEdge.to]?.code ?? ''} 선로`)
                      : '개인 선로';
                    return (
                      <div className="ticket-card fx-float-in">
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B' }}>
                          전광판 공개 요청 · {pub.trains.find((t) => t.id === selectedPosting.requesterTrainId)?.numberLabel}호
                        </div>
                        <div style={{ fontSize: 16, fontWeight: 900, marginTop: 4 }}>
                          {segLabel} 사용 ·{' '}
                          <span style={{ color: '#047857' }}>{selectedPosting.price}C</span>
                        </div>
                        <div
                          style={{
                            marginTop: 8,
                            padding: '7px 10px',
                            borderRadius: 8,
                            background: '#1E293B',
                            color: '#FDE68A',
                            fontSize: 12,
                            fontWeight: 700,
                            textAlign: 'center',
                          }}
                        >
                          <TicketIcon size={13} color="#FDE68A" /> {selectedPosting.price}C 예약 · 통행표는 마감 때 공개
                        </div>
                        <button
                          className="btn btn-agree"
                          style={{ width: '100%', marginTop: 10 }}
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
                    return (
                    <div className="ticket-card fx-float-in">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>
                          {railTitle} · {pub.trains.find((t) => t.id === selectedEdge.ownerTrainId)?.numberLabel}호 소유
                        </strong>
                        <button
                          className="btn btn-sm btn-outline"
                          style={{ padding: '3px 8px' }}
                          onClick={() => setSelectedEdge(null)}
                        >
                          닫기
                        </button>
                      </div>

                      {selectedEdge.ownerTrainId === myTrain.id ? (
                        <div style={{ marginTop: 10 }}>
                          <div style={{ fontSize: 12.5, color: '#475569', marginBottom: 8 }}>
                            내 소유 선로예요! 전광판에 판매 공개 요청을 걸 수 있어요.
                          </div>
                          <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                            {[1, 2, 3].map((p) => (
                              <button
                                key={p}
                                className={`btn btn-sm ${offerPrice === p ? 'btn-dark' : 'btn-outline'}`}
                                style={{ flex: 1 }}
                                onClick={() => setOfferPrice(p)}
                              >
                                {p}C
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
                        <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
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
                            <div style={{ display: 'flex', gap: 6 }}>
                              {[0, 1, 2, 3].map((p) => (
                                <button
                                  key={p}
                                  className={`btn btn-sm ${offerPrice === p ? 'btn-amber' : 'btn-outline'}`}
                                  style={{ flex: 1 }}
                                  onClick={() => setOfferPrice(p)}
                                >
                                  {p}C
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
                              <HandshakeIcon size={15} /> 1:1 제안 보내기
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

                  {/* Clicked Candidate Edge -> Build Reservation (Driver Role) */}
                  {selectedEdge && selectedEdge.kind === 'candidate' && (
                    <div className="ticket-card fx-float-in">
                      <div style={{ fontWeight: 800, fontSize: 14 }}>
                        건설 후보지 ({pub.map.stations[selectedEdge.from]?.code}–{pub.map.stations[selectedEdge.to]?.code})
                      </div>
                      {buildableEdges.has(selectedEdge.id) ? (
                        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                          <button
                            className="btn btn-agree"
                            disabled={!me.canEditRouteAndBuild}
                            onClick={() =>
                              send('student:setBuildChoice', {
                                choice: { kind: 'build', edgeId: selectedEdge.id, usePriorityBoost: false },
                              })
                            }
                          >
                            이 구간 선로 건설 예약
                          </button>
                          {myTrain.hasPriorityBoost && (
                            <button
                              className="btn btn-amber"
                              disabled={!me.canEditRouteAndBuild}
                              onClick={() =>
                                send('student:setBuildChoice', {
                                  choice: { kind: 'build', edgeId: selectedEdge.id, usePriorityBoost: true },
                                })
                              }
                            >
                              ⚡ 우선권 부스트 써서 건설 예약
                            </button>
                          )}
                        </div>
                      ) : (
                        <div style={{ fontSize: 12.5, color: '#E11D48', marginTop: 6 }}>
                          현재 내 열차에서 3구간을 넘어 이번 라운드에는 건설할 수 없어요.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Maintenance (+1C) & Build Summary Card */}
                  <div className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 13 }}>
                      <div style={{ fontWeight: 800 }}>이번 라운드 선로 행동</div>
                      <div style={{ color: '#475569', fontSize: 12, marginTop: 2 }}>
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
                      <WrenchIcon size={14} /> 정비 (+1C)
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: PRIVATE OFFERS & PUBLIC POSTINGS INBOX */}
              {tab === 'deals' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  {pub.publicPostings.filter((p) => p.requesterTrainId !== myTrain.id).length > 0 && (
                    <div className="card" style={{ padding: 12 }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: '#B45309', marginBottom: 6 }}>
                        전광판 공개 요청 목록
                      </div>
                      <div style={{ display: 'grid', gap: 6 }}>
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
                                  padding: '8px 10px',
                                  borderRadius: 10,
                                  background: '#FAF8F4',
                                }}
                              >
                                <div style={{ fontSize: 13 }}>
                                  <strong>{req?.numberLabel}호</strong> ·{' '}
                                  {edge?.bridgeName ??
                                    `${pub.map.stations[edge?.from ?? '']?.code ?? ''}–${pub.map.stations[edge?.to ?? '']?.code ?? ''} 선로`}{' '}
                                  ({p.price}C)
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

                  <div className="card" style={{ padding: 12 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#475569', marginBottom: 8 }}>
                      내 비공개 협상 내역 (당사자만 열람)
                    </div>
                    {myOffers.length === 0 ? (
                      <div style={{ fontSize: 13, color: '#64748B', textAlign: 'center', padding: 14 }}>
                        아직 주고받은 제안이 없어요. 지도에서 남의 선로를 눌러 제안해 보세요!
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gap: 8 }}>
                        {myOffers.map((o) => {
                          const otherId =
                            o.proposerTrainId === myTrain.id ? o.counterpartyTrainId : o.proposerTrainId;
                          const other = pub.trains.find((t) => t.id === otherId);
                          const isIncoming = o.counterpartyTrainId === myTrain.id && o.status === 'pending';
                          return (
                            <div key={o.id} className="ticket-card" style={{ padding: 12 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <strong style={{ fontSize: 14 }}>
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
                              <div style={{ fontSize: 13, color: '#334155', marginTop: 4 }}>
                                {o.type === 'paid_pass'
                                  ? `${o.buyerTrainId === myTrain.id ? '내가 지급' : '내가 수령'} · ${o.price}C`
                                  : o.type === 'mutual_swap'
                                    ? '통행표 1:1 맞교환 (0C)'
                                    : `맞교환 + 차액 ${o.price}C`}
                              </div>
                              {o.status === 'agreed' && (
                                <div style={{ fontSize: 11.5, color: '#047857', fontWeight: 700, marginTop: 4 }}>
                                  ※ {o.price > 0 ? `${o.price}C 예약 중 · ` : ''}실제 통행표는 마감 때 공개돼요
                                </div>
                              )}
                              {isIncoming && me.canEditOffersAndPass && (
                                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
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
                                    style={{ marginTop: 6, fontSize: 11.5, padding: '4px 8px' }}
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
                <div style={{ display: 'grid', gap: 10 }}>
                  {/* Driver Section: 3-Segment Route */}
                  <div className="card" style={{ padding: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 14.5 }}>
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
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                        {nextStepEdges.map((edge) => {
                          const targetSt = getOtherStation(edge, routeTailStationId!);
                          const targetCode = pub.map.stations[targetSt]?.name ?? pub.map.stations[targetSt]?.code;
                          const owner = edge.ownerTrainId
                            ? pub.trains.find((t) => t.id === edge.ownerTrainId)
                            : null;
                          return (
                            <button
                              key={edge.id}
                              className="btn btn-sm btn-outline"
                              onClick={() =>
                                send('student:setRoute', {
                                  routeEdgeIds: [...myTrain.draft.routeEdgeIds, edge.id],
                                  lock: false,
                                })
                              }
                            >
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

                    {/* Live Risk Warnings ("내 열차가 막힐 수 있는 구간") */}
                    {myTrain.routeRiskWarnings.length > 0 && (
                      <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: '#FFF1F2', border: '1px solid #FDA4AF', fontSize: 12 }}>
                        <strong style={{ color: '#BE123C' }}>⚠ 막힐 수 있는 구간 체크</strong>
                        {myTrain.routeRiskWarnings.map((w) => (
                          <div key={w.edgeId} style={{ color: '#881337', marginTop: 3 }}>
                            · [{w.ownerLabel}] {w.reason}
                          </div>
                        ))}
                      </div>
                    )}

                    {me.canEditRouteAndBuild && (
                      <button
                        className={`btn ${myTrain.draft.routeLocked ? 'btn-dark' : 'btn-agree'}`}
                        style={{ width: '100%', marginTop: 10 }}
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
                    <strong style={{ fontSize: 14.5 }}>
                      ② 이번 라운드 내가 실제로 낼 통행표 (최대 1장)
                    </strong>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                      동의한 여러 약속 중 <strong>딱 1명</strong>만 최종 선택할 수 있어요.
                    </div>

                    <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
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

                  {/* Pair Mode Non-Overwriting Partner Ping */}
                  {me.partnerName && (
                    <div className="card" style={{ padding: 10, display: 'flex', gap: 6 }}>
                      <input
                        className="input-field"
                        style={{ padding: '7px 10px', fontSize: 12.5 }}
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
                    <div className="badge badge-amber" style={{ justifyContent: 'center' }}>
                      짝 추천 핑: {myTrain.draft.partnerNote}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* PHASE 4: PRIVATE PERFORATED SETTLEMENT RECEIPT (B2-v1.4) */}
          {pub.phase === 'RESOLVE' && myReceipt && myTrain && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="ticket-card fx-float-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 17 }}>{myTrain.numberLabel}호 운행 영수증 (비공개)</strong>
                  <span className="badge badge-dark">R{myReceipt.round} 정산</span>
                </div>
                <hr className="ticket-divider" />

                <div style={{ display: 'grid', gap: 7, fontSize: 13.5 }}>
                  <div>
                    <strong>선로 행동:</strong> {myReceipt.buildSummary.replace(/^선로\s+/, '')}
                  </div>
                  <div><strong>운행 결과:</strong> {myReceipt.movementSummary}</div>
                  {myReceipt.stoppedReason && (
                    <div style={{ color: '#BE123C', fontWeight: 700 }}>
                      ✕ 멈춘 이유: {myReceipt.stoppedReason}
                    </div>
                  )}
                  {myReceipt.delivered && (
                    <div style={{ color: '#047857', fontWeight: 900, fontSize: 15 }}>
                      ★ 목적지 배송 완료! (+4점)
                    </div>
                  )}
                </div>

                {myReceipt.tollTransactions.length > 0 && (
                  <>
                    <hr className="ticket-divider" />
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B', marginBottom: 4 }}>
                      비공개 크레딧 정산 (당사자 폰에만 표시)
                    </div>
                    {myReceipt.tollTransactions.map((tx, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 13.5,
                          fontWeight: 800,
                          padding: '4px 0',
                          color:
                            tx.direction === 'paid'
                              ? '#BE123C'
                              : tx.direction === 'received'
                                ? '#047857'
                                : '#475569',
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
                  <div style={{ marginTop: 6, color: '#047857', fontWeight: 800, fontSize: 13.5 }}>
                    +1점 통행 기여 점수 획득!
                  </div>
                )}
                {myReceipt.passContributionSkippedConsecutive && (
                  <div style={{ marginTop: 6, color: '#64748B', fontSize: 12.5 }}>
                    ※ 직전 라운드와 같은 상대의 연속 통행으로 이번 턴 기여 +1점은 쉬어요 (통행료는 정상 정산).
                  </div>
                )}

                {(myReceipt.teacherCreditDelta !== 0 || myReceipt.teacherScoreDelta !== 0) && (
                  <div style={{ marginTop: 6, fontSize: 12.5, color: '#B45309', fontWeight: 700 }}>
                    교사 조정: 크레딧 {myReceipt.teacherCreditDelta >= 0 ? `+${myReceipt.teacherCreditDelta}C` : `${myReceipt.teacherCreditDelta}C`} / 점수 {myReceipt.teacherScoreDelta >= 0 ? `+${myReceipt.teacherScoreDelta}점` : `${myReceipt.teacherScoreDelta}점`}
                  </div>
                )}

                <hr className="ticket-divider" />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 15 }}>
                  <span>정산 후 잔액: <span className="mono" style={{ color: '#047857' }}>{myReceipt.walletAfter}C</span></span>
                  <span>누적 점수: <span className="mono">{myReceipt.scoreAfter}점</span></span>
                </div>
              </div>

              {/* Round movement mini-map right beneath receipt so student sees where trains ended up */}
              <div className="card" style={{ padding: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', padding: '0 4px 6px' }}>
                  이번 라운드 전체 운행 결과 지도
                </div>
                <TransitBoardCanvas board={pub} compact highlightTrainId={myTrain.id} />
              </div>
            </div>
          )}

          {/* DEBRIEF */}
          {pub.phase === 'DEBRIEF' && myTrain && (
            <div className="ticket-card" style={{ textAlign: 'center', padding: 22 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>게임 종료!</h2>
              <div className="mono" style={{ fontSize: 34, fontWeight: 900, color: '#047857', margin: '10px 0' }}>
                {myTrain.score}점
              </div>
              <div style={{ fontSize: 13.5, color: '#475569' }}>
                배송 {myTrain.deliveriesCompleted}건 · 최종 잔액 {myTrain.walletTotal}C
              </div>
              <p style={{ marginTop: 14, fontSize: 13, color: '#475569' }}>
                교실 전광판에서 최종 순위와 오답 복기를 함께 확인해 보세요!
              </p>
            </div>
          )}
        </div>

        {/* Footer reconnect status */}
        <div
          style={{
            padding: '8px 14px',
            borderTop: '1px solid #E2DCD0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 11.5,
            color: '#475569',
            background: '#FFFFFF',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                background: connected ? '#10B981' : '#F59E0B',
                display: 'inline-block',
              }}
            />
            {connected ? '실시간 연결됨' : '재연결 중...'}
          </span>
          <button
            onClick={onExit}
            style={{ border: 'none', background: 'transparent', color: '#64748B', fontWeight: 700 }}
          >
            방 나가기
          </button>
        </div>
      </div>

      {toast && <div className="toast-banner fx-float-in">{toast}</div>}
    </div>
  );
};
