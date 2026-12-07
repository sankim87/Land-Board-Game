import { describe, expect, it } from 'vitest';
import { decodeCsvBytes, gradeAnswer, parseCsvText } from '../../../platform/csv/parser.js';
import { JunctionEngine } from '../engine/junctionEngine.js';
import { edgeIdOf, evaluateDeliveryOption, stationIdOf } from '../shared/maps.js';

function createStartedEngine(playerNames: string[], pairingMode: 'auto' | 'solo' | 'pair' = 'solo') {
  const engine = new JunctionEngine('123456', 'host-secret');
  engine.setPairingMode(pairingMode);
  const players = playerNames.map((n) => engine.joinParticipant(n).participant!);
  const started = engine.startGame({ practice: false, totalRounds: 5 });
  expect(started.ok).toBe(true);
  return { engine, players };
}

describe('Shared Platform CSV Parser & Grader', () => {
  it('parses UTF-8, normalizes short answers with /, and reports row-numbered errors', () => {
    const csv = `문제,정답,보기1,보기2,보기3,난이도,주제,해설
지구 대기에서 가장 많은 기체는?,질소,산소,질소,이산화 탄소,하,대기,78%가 질소예요.
광합성 색소는?,엽록소/Chlorophyll,,,,중,생태,빛을 흡수해요.
정답 없는 행,,보기A,보기B,,하,대기,
보기 불일치 행,화성,지구,금성,,하,대기,
중복 보기 행,지구,지구,지구,,하,대기,`;

    const res = parseCsvText(csv, 'UTF-8');
    expect(res.questions).toHaveLength(2);
    expect(res.issues).toHaveLength(3);
    expect(res.issues.map((i) => i.rowNumber)).toEqual([4, 5, 6]);
    expect(gradeAnswer(res.questions[1], '  chlorophyll ')).toBe(true);
    expect(gradeAnswer(res.questions[1], '엽록소')).toBe(true);
  });

  it('decodes UTF-8 BOM cleanly', () => {
    const utf8Bytes = new TextEncoder().encode('\uFEFF문제,정답\n1+1?,2');
    const decoded = decodeCsvBytes(utf8Bytes);
    expect(decoded.encoding).toBe('UTF-8');
    expect(parseCsvText(decoded.text).questions).toHaveLength(1);
  });
});

describe('Junction v1.4 Core Rules & Edge Cases', () => {
  it('1) resolves simultaneous construction by priority boost then round priority, giving losers +1C', () => {
    const { engine, players } = createStartedEngine(['지우', '민서', '준호', '서연']);
    engine.advancePhase(); // QUIZ -> NEGOTIATE

    const t1 = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    const t2 = engine.trains.get(engine.playerToTrainId.get(players[1].id)!)!;

    // Pick any candidate edge and place both t1 and t2 right beside it so both can legally contest it
    const cand = Object.values(engine.map.edges).find((e) => e.kind === 'candidate')!;
    expect(cand).toBeDefined();
    t1.stationId = cand.from;
    t2.stationId = cand.from;

    // t1 has higher base priority (rank 1), but t2 has priority boost!
    t2.hasPriorityBoost = true;
    expect(
      engine.setBuildChoice(players[0].id, { kind: 'build', edgeId: cand.id, usePriorityBoost: false }).ok,
    ).toBe(true);
    expect(
      engine.setBuildChoice(players[1].id, { kind: 'build', edgeId: cand.id, usePriorityBoost: true }).ok,
    ).toBe(true);

    engine.advancePhase(); // NEGOTIATE -> FINALIZE
    const res = engine.resolveRound();

    expect(engine.map.edges[cand.id].ownerTrainId).toBe(t2.id);
    expect(t2.hasPriorityBoost).toBe(false);
    // Loser t1 receives +1C maintenance
    expect(t1.credits).toBe(5);
    expect(res.constructedEdges.find((c) => c.edgeId === cand.id)?.winnerTrainId).toBe(t2.id);
  });

  it('2) enforces wallet escrow balance, 3-escrow cap, and 1 active offer per pair', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D', 'E']);
    engine.advancePhase(); // -> NEGOTIATE
    const tA = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    tA.credits = 6;

    const pB = players[1];
    const pC = players[2];
    const pD = players[3];
    const pE = players[4];
    const tB = engine.playerToTrainId.get(pB.id)!;
    const tC = engine.playerToTrainId.get(pC.id)!;
    const tD = engine.playerToTrainId.get(pD.id)!;
    const tE = engine.playerToTrainId.get(pE.id)!;

    // Create and accept 3 paid offers (1C each -> 3 active paid escrows)
    for (const [targetTid, targetPlayer] of [
      [tB, pB],
      [tC, pC],
      [tD, pD],
    ] as const) {
      const r1 = engine.createPrivateOffer(players[0].id, {
        targetTrainId: targetTid,
        type: 'paid_pass',
        roleAsSeller: false,
        price: 1,
      });
      expect(r1.ok).toBe(true);
      const offer = Array.from(engine.offers.values()).find(
        (o) => o.buyerTrainId === tA.id && o.sellerTrainId === targetTid && o.status === 'pending',
      )!;
      expect(engine.respondToOffer(targetPlayer.id, offer.id, 'accept').ok).toBe(true);
    }

    // Duplicate pair offer rejected
    const dupPair = engine.createPrivateOffer(players[0].id, {
      targetTrainId: tB,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    expect(dupPair.ok).toBe(false);

    // 4th paid escrow rejected even though available credits (3C) > 0!
    const fourth = engine.createPrivateOffer(players[0].id, {
      targetTrainId: tE,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    expect(fourth.ok).toBe(false);
    expect(engine.getReservedCredits(tA.id)).toBe(3);
    expect(engine.getAvailableCredits(tA.id)).toBe(3);
  });

  it('3) handles same bridge with 07 passing and 09 blocked, zero price leak on PublicBoardView, and private receipts', () => {
    const { engine, players } = createStartedEngine(['07지우', '12민서', '09준호', '서연']);
    engine.advancePhase(); // -> NEGOTIATE

    const p07 = players[0];
    const p12 = players[1];
    const p09 = players[2];
    const t07 = engine.trains.get(engine.playerToTrainId.get(p07.id)!)!;
    const t12 = engine.trains.get(engine.playerToTrainId.get(p12.id)!)!;
    const t09 = engine.trains.get(engine.playerToTrainId.get(p09.id)!)!;

    // Find East Bridge (owned by t12 by starter assignment, or force ownership to t12)
    const eastBridge = Object.values(engine.map.edges).find((e) => e.bridgeName === '동쪽 다리')!;
    eastBridge.kind = 'private';
    eastBridge.ownerTrainId = t12.id;

    // Position both t07 and t09 right before East Bridge, destination right across East Bridge
    t07.stationId = eastBridge.from;
    t09.stationId = eastBridge.from;
    t07.currentDelivery.destinationStationId = eastBridge.to;
    t09.currentDelivery.destinationStationId = eastBridge.to;

    // t07 posts public 2C request -> t12 agrees via [2C 조건에 동의]
    expect(engine.upsertPublicPosting(p07.id, eastBridge.id, 'buy', 2).ok).toBe(true);
    const pub = Array.from(engine.publicPostings.values())[0];
    const agreeRes = engine.agreeToPublicPosting(p12.id, pub.id);
    expect(agreeRes.ok).toBe(true);
    expect(agreeRes.notice).toContain('2C 예약');
    expect(agreeRes.notice).toContain('마감 때 공개');

    // t09 ALSO agrees privately to 1C with t12, but t12 gives its ONLY pass to t07 (betraying t09!)
    expect(
      engine.createPrivateOffer(p09.id, {
        targetTrainId: t12.id,
        type: 'paid_pass',
        roleAsSeller: false,
        price: 1,
        edgeHintId: eastBridge.id,
      }).ok,
    ).toBe(true);
    const offer09 = Array.from(engine.offers.values()).find((o) => o.buyerTrainId === t09.id)!;
    expect(engine.respondToOffer(p12.id, offer09.id, 'accept').ok).toBe(true);

    const offer07 = Array.from(engine.offers.values()).find((o) => o.buyerTrainId === t07.id)!;
    engine.advancePhase(); // -> FINALIZE
    expect(engine.setFinalPassChoice(p12.id, { offerId: offer07.id, lock: true }).ok).toBe(true);
    expect(engine.setRouteDraft(p07.id, [eastBridge.id], true).ok).toBe(true);
    expect(engine.setRouteDraft(p09.id, [eastBridge.id], true).ok).toBe(true);

    const resolution = engine.resolveRound();

    // t07 crossed & delivered (+4), paid 2C; t09 blocked before bridge, 1C refunded!
    expect(t07.stationId).toBe(eastBridge.to);
    expect(t07.credits).toBe(2);
    expect(t07.score).toBe(4);

    expect(t09.stationId).toBe(eastBridge.from);
    expect(t09.credits).toBe(4); // refunded!
    expect(t09.score).toBe(0);

    expect(t12.credits).toBe(6); // 4 + 2C from t07 (0 from betrayed t09!)
    expect(t12.score).toBe(1); // +1 pass contribution

    // Check per-train badges
    const m07 = resolution.movements.find((m) => m.trainId === t07.id)!;
    const m09 = resolution.movements.find((m) => m.trainId === t09.id)!;
    expect(m07.steps[0].outcome).toBe('pass_ok');
    expect(m07.steps[0].badgeText).toContain('✓ 통과');
    expect(m09.steps[0].outcome).toBe('blocked');
    expect(m09.steps[0].badgeText).toContain('✕ 대기');

    // STRICT SECURITY LEAK AUDIT: PublicBoardView must NEVER contain private toll prices or receipts!
    const pubView = engine.projectPublicBoard();
    const pubJson = JSON.stringify(pubView.lastResolution);
    expect(pubJson).not.toContain('2C');
    expect(pubJson).not.toContain('-2C');
    expect(pubJson).not.toContain('+2C');
    expect(pubJson).not.toContain('통행료');
    expect((pubView.trains[0] as unknown as Record<string, unknown>).credits).toBeUndefined();

    // Private receipts strictly scoped
    const v07 = engine.projectStudentPrivate(p07.id)!;
    const v12 = engine.projectStudentPrivate(p12.id)!;
    const v09 = engine.projectStudentPrivate(p09.id)!;
    expect(v07.myReceipt?.tollTransactions[0]).toMatchObject({ direction: 'paid', amount: 2 });
    expect(v12.myReceipt?.tollTransactions[0]).toMatchObject({ direction: 'received', amount: 2 });
    expect(v09.myReceipt?.tollTransactions[0]).toMatchObject({ direction: 'refunded', amount: 1 });
    // v09 must NEVER see v07's private offer
    expect(v09.myOffers.some((o) => o.buyerTrainId === t07.id)).toBe(false);
  });

  it('4) enforces mutual swap atomicity & single charge across multiple edges of same owner', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    engine.advancePhase();
    const pA = players[0];
    const pB = players[1];
    const tA = engine.trains.get(engine.playerToTrainId.get(pA.id)!)!;
    const tB = engine.trains.get(engine.playerToTrainId.get(pB.id)!)!;

    // Give tB two consecutive edges e1, e2
    const s0 = stationIdOf(1, 1);
    const s1 = stationIdOf(1, 2);
    const s2 = stationIdOf(1, 3);
    const e1 = engine.map.edges[edgeIdOf(s0, s1)]!;
    const e2 = engine.map.edges[edgeIdOf(s1, s2)]!;
    e1.kind = 'private';
    e1.ownerTrainId = tB.id;
    e2.kind = 'private';
    e2.ownerTrainId = tB.id;

    tA.stationId = s0;
    tA.currentDelivery.destinationStationId = s2;

    // swap_with_diff: A pays B 2C if A crosses B, mutual swap
    expect(
      engine.createPrivateOffer(pA.id, {
        targetTrainId: tB.id,
        type: 'swap_with_diff',
        roleAsSeller: false,
        price: 2,
      }).ok,
    ).toBe(true);
    const offer = Array.from(engine.offers.values())[0];
    expect(engine.respondToOffer(pB.id, offer.id, 'accept').ok).toBe(true);

    engine.advancePhase(); // -> FINALIZE
    // Both select the same swap offer -> valid! A crosses BOTH e1 and e2 -> billed ONLY ONCE (2C)!
    expect(engine.setFinalPassChoice(pA.id, { offerId: offer.id, lock: true }).ok).toBe(true);
    expect(engine.setFinalPassChoice(pB.id, { offerId: offer.id, lock: true }).ok).toBe(true);
    expect(engine.setRouteDraft(pA.id, [e1.id, e2.id], true).ok).toBe(true);

    engine.resolveRound();
    expect(tA.stationId).toBe(s2);
    expect(tA.credits).toBe(2); // 4 - 2 (NOT 4 - 4!)
    expect(tB.credits).toBe(6);
    expect(tB.score).toBe(1); // max 1 contribution
  });

  it('5) skips pass contribution (+1pt and FX) on consecutive same-partner pass regardless of 1C ping-pong', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    const pA = players[0];
    const pB = players[1];
    const tA = engine.trains.get(engine.playerToTrainId.get(pA.id)!)!;
    const tB = engine.trains.get(engine.playerToTrainId.get(pB.id)!)!;

    const s0 = stationIdOf(2, 1);
    const s1 = stationIdOf(2, 2);
    const edge = engine.map.edges[edgeIdOf(s0, s1)]!;
    edge.kind = 'private';
    edge.ownerTrainId = tB.id;

    // Round 1: A pays B 1C to cross edge -> B earns +1pt & +1C
    engine.advancePhase(); // QUIZ -> NEGOTIATE
    tA.stationId = s0;
    tA.currentDelivery.destinationStationId = s1;
    engine.createPrivateOffer(pA.id, {
      targetTrainId: tB.id,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    const o1 = Array.from(engine.offers.values())[0];
    engine.respondToOffer(pB.id, o1.id, 'accept');
    engine.advancePhase(); // -> FINALIZE
    engine.setFinalPassChoice(pB.id, { offerId: o1.id, lock: true });
    engine.setRouteDraft(pA.id, [edge.id], true);
    engine.advancePhase(); // FINALIZE -> RESOLVE (runs resolveRound)
    const res1 = engine.lastResolution!;
    expect(res1.passContributionAwardedTrainIds).toContain(tB.id);
    expect(tB.score).toBe(1);
    expect(tB.credits).toBe(5);

    // Round 2: A pays B 1C AGAIN consecutively -> toll 1C & delivery +4 STILL work, but B's +1pt & FX are SKIPPED!
    engine.advancePhase(); // RESOLVE -> R2 QUIZ
    engine.advancePhase(); // R2 QUIZ -> R2 NEGOTIATE
    tA.stationId = s0;
    tA.currentDelivery.destinationStationId = s1;
    engine.createPrivateOffer(pA.id, {
      targetTrainId: tB.id,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    const o2 = Array.from(engine.offers.values()).find((o) => o.round === 2)!;
    engine.respondToOffer(pB.id, o2.id, 'accept');
    engine.advancePhase(); // -> R2 FINALIZE
    engine.setFinalPassChoice(pB.id, { offerId: o2.id, lock: true });
    engine.setRouteDraft(pA.id, [edge.id], true);
    engine.advancePhase(); // -> R2 RESOLVE
    const res2 = engine.lastResolution!;

    expect(res2.passContributionAwardedTrainIds).not.toContain(tB.id);
    expect(tB.score).toBe(1); // stayed 1 (skipped consecutive!)
    expect(tB.credits).toBe(6); // toll 1C STILL settled!
    expect(tA.score).toBe(8); // both deliveries (+4, +4) STILL settled!
    expect(tB.lastReceipt?.passContributionSkippedConsecutive).toBe(true);
  });

  it('6) refunds paid escrow when Round-5 Plaza surround immediately grants free passage', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    const pA = players[0];
    const pB = players[1];
    const tA = engine.trains.get(engine.playerToTrainId.get(pA.id)!)!;
    const tB = engine.trains.get(engine.playerToTrainId.get(pB.id)!)!;

    // Jump cleanly to Round 5 (final round)
    engine.round = 5;
    engine.phase = 'NEGOTIATE';

    const plaza = engine.map.plazas[0];
    const [e0, e1, e2, e3] = plaza.edgeIds.map((id) => engine.map.edges[id]!);
    e0.kind = 'public';
    e0.ownerTrainId = null;
    e1.kind = 'private';
    e1.ownerTrainId = tB.id;
    e2.kind = 'public';
    e2.ownerTrainId = null;
    e3.kind = 'candidate';
    e3.ownerTrainId = null;

    // A agrees to pay B 2C to cross e1, AND A closes e3 on Round 5!
    tA.stationId = e1.from;
    tA.currentDelivery.destinationStationId = e1.to;
    expect(
      engine.createPrivateOffer(pA.id, {
        targetTrainId: tB.id,
        type: 'paid_pass',
        roleAsSeller: false,
        price: 2,
        edgeHintId: e1.id,
      }).ok,
    ).toBe(true);
    const offer = Array.from(engine.offers.values()).find((o) => o.round === 5)!;
    expect(engine.respondToOffer(pB.id, offer.id, 'accept').ok).toBe(true);

    // A builds e3 (within 3 steps of e1.from)
    expect(
      engine.setBuildChoice(pA.id, { kind: 'build', edgeId: e3.id, usePriorityBoost: false }).ok,
    ).toBe(true);

    engine.phase = 'FINALIZE';
    expect(engine.setFinalPassChoice(pB.id, { offerId: offer.id, lock: true }).ok).toBe(true);
    expect(engine.setRouteDraft(pA.id, [e1.id], true).ok).toBe(true);

    const res = engine.resolveRound();
    expect(res.newlySurroundedPlazas[0]?.badgeLabel).toBe('이번 운행 무료');
    expect(tA.stationId).toBe(e1.to);
    // Because Plaza surround made e1 FREE immediately in R5, A's 2C is REFUNDED and B gets 0 contribution!
    expect(tA.credits).toBe(4);
    expect(tB.credits).toBe(4);
    expect(tB.score).toBe(0);
    expect(tA.lastReceipt?.tollTransactions[0]?.direction).toBe('refunded');
  });

  it('7) rotates Pair Mode Driver/Stationmaster roles across rounds, enforces combined quiz tier, and supports offline takeover', () => {
    const { engine, players } = createStartedEngine(['A1', 'A2', 'B1', 'B2'], 'pair');
    const [pA1, pA2] = players;
    const tA = engine.trains.get(engine.playerToTrainId.get(pA1.id)!)!;
    expect(tA.memberPlayerIds).toEqual([pA1.id, pA2.id]);

    // Round 1 (odd): A1 = driver, A2 = stationmaster
    expect(engine.getPlayerRole(pA1.id).role).toBe('driver');
    expect(engine.getPlayerRole(pA2.id).role).toBe('stationmaster');

    // Combined pair quiz: A1 gets 3 right, A2 gets 2 right -> total 5 -> Tier 3 (Priority Boost!)
    for (const q of tA.quiz.questionsByPlayerId[pA1.id]) {
      engine.submitQuizAnswer(pA1.id, q.id, q.answer);
    }
    const a2Qs = tA.quiz.questionsByPlayerId[pA2.id];
    engine.submitQuizAnswer(pA2.id, a2Qs[0].id, a2Qs[0].answer);
    engine.submitQuizAnswer(pA2.id, a2Qs[1].id, a2Qs[1].answer);
    expect(engine.getTrainQuizTier(tA).tier).toBe(3);

    engine.advancePhase(); // QUIZ -> NEGOTIATE (applies tier 3!)
    expect(tA.hasPriorityBoost).toBe(true);

    // Role enforcement: A2 (stationmaster) cannot set build choice while A1 is connected
    expect(engine.setBuildChoice(pA2.id, { kind: 'maintenance' }).ok).toBe(false);
    expect(engine.setBuildChoice(pA1.id, { kind: 'maintenance' }).ok).toBe(true);

    // Offline partner takeover safety: if A1 disconnects, A2 can take over route/build!
    engine.markDisconnected(pA1.id);
    expect(engine.getPlayerRole(pA2.id).canEditRouteAndBuild).toBe(true);
    expect(engine.setBuildChoice(pA2.id, { kind: 'none' }).ok).toBe(true);

    // Advance to Round 2 (even): roles alternate! A2 = driver, A1 = stationmaster
    pA1.connected = true;
    engine.advancePhase(); // -> FINALIZE
    engine.advancePhase(); // -> RESOLVE
    engine.advancePhase(); // -> R2 QUIZ
    expect(engine.getPlayerRole(pA1.id).role).toBe('stationmaster');
    expect(engine.getPlayerRole(pA2.id).role).toBe('driver');
  });

  it('8) validates turn-savings metrics and teacher credit deduction escrow safety', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D', 'E', 'F']);
    const tA = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    const evalMetrics = evaluateDeliveryOption(
      engine.map,
      tA.id,
      tA.stationId,
      tA.currentDelivery.destinationStationId,
    );
    expect(Number.isFinite(evalMetrics.publicSteps)).toBe(true);
    expect(evalMetrics.publicTurns).toBeLessThanOrEqual(2);

    // Teacher deduction never breaks reserved escrow
    engine.advancePhase(); // -> NEGOTIATE
    const tB = engine.playerToTrainId.get(players[1].id)!;
    engine.createPrivateOffer(players[0].id, {
      targetTrainId: tB,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 3,
    });
    const offer = Array.from(engine.offers.values())[0];
    engine.respondToOffer(players[1].id, offer.id, 'accept');
    expect(engine.getReservedCredits(tA.id)).toBe(3);
    expect(engine.getAvailableCredits(tA.id)).toBe(1);

    // Teacher tries to deduct -5C -> clamped safely to -1C (only available unreserved cash!)
    engine.applyTeacherAdjustment(tA.id, -5, -1, '규칙 위반 테스트');
    expect(tA.credits).toBe(3); // reserved 3C intact!
    expect(engine.getAvailableCredits(tA.id)).toBe(0);
  });

  it('9) guarantees idempotency on duplicate actionIds and double resolveRound calls', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    const tA = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    const q = tA.quiz.questionsByPlayerId[players[0].id][0];

    const first = engine.submitQuizAnswer(players[0].id, q.id, q.answer, 'act-unique-1');
    const second = engine.submitQuizAnswer(players[0].id, q.id, q.answer, 'act-unique-1');
    expect(first.ok).toBe(true);
    expect(second.duplicate).toBe(true);
    expect(tA.quiz.attemptsByPlayerId[players[0].id]).toHaveLength(1);

    engine.advancePhase(); // -> NEGOTIATE
    engine.advancePhase(); // -> FINALIZE
    const r1 = engine.resolveRound();
    const scoreAfterFirst = tA.score;
    const creditsAfterFirst = tA.credits;
    const r2 = engine.resolveRound();
    expect(r2).toBe(r1);
    expect(tA.score).toBe(scoreAfterFirst);
    expect(tA.credits).toBe(creditsAfterFirst);
  });
});
