import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeCsvBytes, gradeAnswer, parseCsvText } from '../../../platform/csv/parser.js';
import { CSV_TEMPLATE_TEXT, SAMPLE_CSV_PACKS } from '../../../platform/csv/samples.js';
import { JunctionEngine } from '../engine/junctionEngine.js';
import { edgeIdOf, evaluateDeliveryOption, stationIdOf } from '../shared/maps.js';
import { BRIEFING_SCENE_BEATS, BRIEFING_SCENE_COUNT } from '../shared/briefing.js';

function createStartedEngine(playerNames: string[], pairingMode: 'auto' | 'solo' | 'pair' = 'solo') {
  const engine = new JunctionEngine('123456', 'host-secret');
  engine.setPairingMode(pairingMode);
  const players = playerNames.map((n) => engine.joinParticipant(n).participant!);
  // 규칙 검증은 좌표가 고정된 예전 맵에서, 상자·비밀 미션 없이 한다.
  engine.updateSettings({ mapVariation: 'classic', mysteryBoxes: 'off', secretMissions: false });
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

    // U-7 Offline partner takeover safety: 15-second continuous disconnect grace period!
    const t0 = Date.now();
    engine.markDisconnected(pA1.id, t0);
    // Immediately after disconnect: still in 15s grace period
    const immediately = engine.getPlayerRole(pA2.id, t0 + 1_000);
    expect(immediately.canEditRouteAndBuild).toBe(false);
    expect(immediately.partnerTakeoverCountdownSec).toBeGreaterThan(0);

    // After 15 seconds continuous disconnect: takeover automatically unlocks!
    pA1.disconnectedAt = t0 - 16_000;
    expect(engine.getPlayerRole(pA2.id).canEditRouteAndBuild).toBe(true);
    expect(engine.setBuildChoice(pA2.id, { kind: 'none' }).ok).toBe(true);

    // Advance to Round 2 (even): roles alternate! A2 = driver, A1 = stationmaster
    pA1.connected = true;
    pA1.disconnectedAt = null;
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

  it('10) R-3 & R-4: all built-in sample packs have >=30 valid questions, pair teammates get 0 duplicate questions, and short answers normalize NFC/spaces/punctuation', () => {
    for (const pack of SAMPLE_CSV_PACKS) {
      const parsed = parseCsvText(pack.csvText, 'UTF-8');
      expect(parsed.issues).toHaveLength(0);
      expect(parsed.questions.length).toBeGreaterThanOrEqual(30);
    }

    // R-3: Pair teammates receive 0 duplicate questions in the same round
    const { engine, players } = createStartedEngine(['P1', 'P2', 'P3', 'P4'], 'pair');
    for (let r = 1; r <= 5; r += 1) {
      for (const train of engine.trains.values()) {
        if (train.memberPlayerIds.length === 2) {
          const [m1, m2] = train.memberPlayerIds;
          const q1 = new Set((train.quiz.questionsByPlayerId[m1] ?? []).map((q) => q.id));
          const q2 = new Set((train.quiz.questionsByPlayerId[m2] ?? []).map((q) => q.id));
          expect(q1.size).toBe(3);
          expect(q2.size).toBe(3);
          for (const id of q1) {
            expect(q2.has(id)).toBe(false);
          }
        }
      }
      if (r < 5) {
        engine.advancePhase(); // NEGOTIATE
        engine.advancePhase(); // FINALIZE
        engine.advancePhase(); // RESOLVE
        engine.advancePhase(); // NEXT QUIZ
      }
    }

    // R-4: NFC, punctuation, and space-insensitive grading
    const shortQ = {
      id: 'q-nfc',
      rowNumber: 1,
      type: 'short' as const,
      question: '식물이 빛 에너지로 양분을 만드는 과정은?',
      choices: [],
      answer: '광합성/포토신세시스',
      acceptedAnswers: ['광합성', '포토신세시스'],
      difficulty: 'easy' as const,
    };
    expect(gradeAnswer(shortQ, '광합성'.normalize('NFD'))).toBe(true);
    expect(gradeAnswer(shortQ, '광 합 성!')).toBe(true);
    expect(gradeAnswer(shortQ, '  광합성.  ')).toBe(true);
    expect(gradeAnswer(shortQ, '포토 신세시스', { ignoreSpaces: true })).toBe(true);
    expect(gradeAnswer(shortQ, '광 합 성', { ignoreSpaces: false })).toBe(false);
    expect(players.length).toBe(4);
  });

  it('11) R-5: blocks 3-player alternating cartel across recent 2 rounds in both directions', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    const tA = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    const tB = engine.trains.get(engine.playerToTrainId.get(players[1].id)!)!;
    const tC = engine.trains.get(engine.playerToTrainId.get(players[2].id)!)!;
    const tD = engine.trains.get(engine.playerToTrainId.get(players[3].id)!)!;

    const edgeB = Array.from(Object.values(engine.map.edges)).find(
      (e) => e.kind === 'private' && e.ownerTrainId === tB.id,
    )!;
    const edgeA = Array.from(Object.values(engine.map.edges)).find(
      (e) => e.kind === 'private' && e.ownerTrainId === tA.id,
    )!;

    // R1: A traverses B's edge with pass -> B gets +1 contribution
    engine.advancePhase(); // NEGOTIATE
    tA.stationId = edgeB.from;
    engine.setRouteDraft(players[0].id, [edgeB.id], true);
    engine.createPrivateOffer(players[0].id, {
      targetTrainId: tB.id,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    const offer1 = Array.from(engine.offers.values())[0];
    engine.respondToOffer(players[1].id, offer1.id, 'accept');
    engine.advancePhase(); // FINALIZE
    engine.setFinalPassChoice(players[1].id, { offerId: offer1.id, lock: true });
    engine.advancePhase(); // RESOLVE
    expect(engine.projectStudentPrivate(players[1].id)?.myReceipt?.passContributionPoints).toBe(1);

    // R2: B trades with C (alternating!), NOT A
    engine.advancePhase(); // R2 QUIZ
    engine.advancePhase(); // R2 NEGOTIATE
    tC.stationId = edgeB.from;
    engine.setRouteDraft(players[2].id, [edgeB.id], true);
    engine.createPrivateOffer(players[2].id, {
      targetTrainId: tB.id,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    const offer2 = Array.from(engine.offers.values())[0];
    engine.respondToOffer(players[1].id, offer2.id, 'accept');
    engine.advancePhase(); // FINALIZE
    engine.setFinalPassChoice(players[1].id, { offerId: offer2.id, lock: true });
    engine.advancePhase(); // RESOLVE
    expect(engine.projectStudentPrivate(players[1].id)?.myReceipt?.passContributionPoints).toBe(1);

    // R3: Now B traverses A's edge (reverse direction within 2 rounds of R1!) -> cartel guard skips +1pt!
    engine.advancePhase(); // R3 QUIZ
    engine.advancePhase(); // R3 NEGOTIATE
    tB.stationId = edgeA.from;
    engine.setRouteDraft(players[1].id, [edgeA.id], true);
    engine.createPrivateOffer(players[1].id, {
      targetTrainId: tA.id,
      type: 'paid_pass',
      roleAsSeller: false,
      price: 1,
    });
    const offer3 = Array.from(engine.offers.values())[0];
    engine.respondToOffer(players[0].id, offer3.id, 'accept');
    engine.advancePhase(); // FINALIZE
    engine.setFinalPassChoice(players[0].id, { offerId: offer3.id, lock: true });
    engine.advancePhase(); // RESOLVE
    expect(engine.projectStudentPrivate(players[0].id)?.myReceipt?.passContributionPoints).toBe(0);
    expect(engine.projectStudentPrivate(players[0].id)?.myReceipt?.passContributionSkippedConsecutive).toBe(true);
    expect(tD.id).toBeTruthy();
  });

  it('12) R-6: swap_with_diff settles credit difference when BOTH passes are atomically issued even without traversing seller track', () => {
    const { engine, players } = createStartedEngine(['A', 'B', 'C', 'D']);
    const tA = engine.trains.get(engine.playerToTrainId.get(players[0].id)!)!;
    const tB = engine.trains.get(engine.playerToTrainId.get(players[1].id)!)!;
    engine.advancePhase(); // NEGOTIATE

    const initialA = tA.credits;
    const initialB = tB.credits;

    // A proposes swap_with_diff paying 2C to B
    engine.createPrivateOffer(players[0].id, {
      targetTrainId: tB.id,
      type: 'swap_with_diff',
      roleAsSeller: false,
      price: 2,
    });
    const offer = Array.from(engine.offers.values())[0];
    engine.respondToOffer(players[1].id, offer.id, 'accept');
    engine.advancePhase(); // FINALIZE

    // Both A and B issue the swap pass atomically, without stepping on each other's track
    engine.setFinalPassChoice(players[0].id, { offerId: offer.id, lock: true });
    engine.setFinalPassChoice(players[1].id, { offerId: offer.id, lock: true });
    engine.resolveRound();

    expect(tA.credits).toBe(initialA - 2);
    expect(tB.credits).toBe(initialB + 2);
  });

  it('13) R-7 & B-2 & B-6: duplicate priority boost gives +1C, mid-game kick blocks rejoin, verifyParticipant is read-only, and numeric bounds are enforced', () => {
    const engine = new JunctionEngine('888888', 'host-sec');
    const p1 = engine.joinParticipant('민수').participant!;
    const p2 = engine.joinParticipant('지우').participant!;
    const p3 = engine.joinParticipant('하늘').participant!;

    // Unique 4-digit PINs
    expect(p1.pin).toMatch(/^\d{4}$/);
    expect(new Set([p1.pin, p2.pin, p3.pin]).size).toBe(3);

    // Lobby swapParticipants
    const swapRes = engine.swapParticipants(p1.id, p2.id);
    expect(swapRes.ok).toBe(true);
    expect(Array.from(engine.participants.keys())[0]).toBe(p2.id);

    // Start game & verify mid-game restart guard
    engine.startGame({ practice: false, totalRounds: 5 });
    expect(engine.startGame({ practice: false, totalRounds: 5 }).ok).toBe(false);

    // B-2: NaN / out-of-bounds protections
    expect(engine.adjustTimer(Number.NaN).ok).toBe(false);
    expect(engine.applyTeacherAdjustment(engine.playerToTrainId.get(p1.id)!, Number.NaN, 0, 'bad').ok).toBe(false);
    const t1 = engine.trains.get(engine.playerToTrainId.get(p1.id)!)!;
    const beforeScore = t1.score;
    engine.applyTeacherAdjustment(t1.id, 999, 999, 'clamped');
    expect(t1.score - beforeScore).toBeLessThanOrEqual(10);

    // R-7 #1: Duplicate Tier-3 priority boost converts to +1C
    t1.hasPriorityBoost = true;
    const creditsBefore = t1.credits;
    for (const q of t1.quiz.questionsByPlayerId[p1.id]) {
      engine.submitQuizAnswer(p1.id, q.id, q.answer);
    }
    engine.chooseQuizReward(p1.id, 'both');
    engine.advancePhase(); // QUIZ -> NEGOTIATE: Tier 2 (+1C) + duplicate boost (+1C) = +2C
    expect(t1.credits).toBe(creditsBefore + 2);

    // B-6 #1: verifyParticipant must NOT flip connected from false to true
    engine.markDisconnected(p1.id);
    expect(p1.connected).toBe(false);
    expect(engine.verifyParticipant(p1.id, p1.pin).ok).toBe(true);
    expect(p1.connected).toBe(false);

    // R-7 #6: Mid-game kick actually blocks rejoin until teacher unkicks
    const oldPin = p1.pin;
    expect(engine.kickParticipant(p1.id).ok).toBe(true);
    expect(p1.kicked).toBe(true);
    expect(p1.pin).not.toBe(oldPin);
    expect(engine.verifyParticipant(p1.id, oldPin).ok).toBe(false);
    expect(engine.reconnectParticipant(p1.id, p1.pin).ok).toBe(false);
    expect(engine.unkickParticipant(p1.id).ok).toBe(true);
    expect(engine.reconnectParticipant(p1.id, p1.pin).ok).toBe(true);

    // R-7 #5: Latecomer join in solo/full game enters as spectator cleanly
    const late = engine.joinParticipant('지각생', { allowLateJoin: true });
    expect(late.ok).toBe(true);
    expect(late.participant?.isSpectator).toBe(true);
  });

  it('13) Synced classroom briefing (tutorialSync) clamps bounds, closes on startGame, and downloadable CSV templates parse with 0 errors', () => {
    const engine = new JunctionEngine('654321', 'host-key');
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: false,
      stepIdx: 0,
      beatIdx: 0,
    });

    engine.setTutorialSync({ active: true, stepIdx: 3, beatIdx: 2 });
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: 3,
      beatIdx: 2,
    });

    // Out-of-bounds indices are safely clamped
    engine.setTutorialSync({ active: true, stepIdx: 99, beatIdx: -5 });
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: BRIEFING_SCENE_COUNT - 1,
      beatIdx: 0,
    });

    // 교사 리모컨처럼 '다음'만 눌러도 마지막 장면의 마지막 문장까지 간다 (PR #26 리뷰)
    engine.setTutorialSync({ active: true, stepIdx: 0, beatIdx: 0 });
    let guard = 0;
    for (;;) {
      const cur = engine.projectPublicBoard().tutorialSync!;
      const maxBeat = BRIEFING_SCENE_BEATS[cur.stepIdx] - 1;
      if (cur.beatIdx < maxBeat) engine.setTutorialSync({ active: true, stepIdx: cur.stepIdx, beatIdx: cur.beatIdx + 1 });
      else if (cur.stepIdx < BRIEFING_SCENE_COUNT - 1) engine.setTutorialSync({ active: true, stepIdx: cur.stepIdx + 1, beatIdx: 0 });
      else break;
      const after = engine.projectPublicBoard().tutorialSync!;
      expect(after).not.toEqual(cur);
      guard += 1;
      expect(guard).toBeLessThan(200);
    }
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: BRIEFING_SCENE_COUNT - 1,
      beatIdx: BRIEFING_SCENE_BEATS[BRIEFING_SCENE_COUNT - 1] - 1,
    });

    // Auto-closes synced briefing when teacher starts the match
    engine.joinParticipant('학생1');
    engine.joinParticipant('학생2');
    expect(engine.startGame({ practice: false, totalRounds: 5 }).ok).toBe(true);
    expect(engine.projectPublicBoard().tutorialSync?.active).toBe(false);

    // Downloadable CSV template & static files in public/templates/ parse cleanly with 0 issues
    const templateParsed = parseCsvText(CSV_TEMPLATE_TEXT, 'UTF-8');
    expect(templateParsed.issues).toHaveLength(0);
    expect(templateParsed.questions.length).toBeGreaterThanOrEqual(6);

    const templateDir = path.resolve(process.cwd(), 'public/templates');
    const expectedFiles = [
      'junction-quiz-template.csv',
      'junction-sample-science-eco.csv',
      'junction-sample-history-social.csv',
      'junction-sample-logic-general.csv',
    ];
    for (const fname of expectedFiles) {
      const buf = new Uint8Array(fs.readFileSync(path.join(templateDir, fname)));
      const { text, encoding } = decodeCsvBytes(buf);
      const parsed = parseCsvText(text, encoding);
      expect(parsed.issues).toHaveLength(0);
      expect(parsed.questions.length).toBeGreaterThanOrEqual(
        fname.includes('sample') ? 30 : 6,
      );
    }
  });
});



describe('Display lobby roster (public projection)', () => {
  it('lists joined names without PINs in LOBBY and clears after the game starts', () => {
    const engine = new JunctionEngine('654321', 'host-secret');
    engine.joinParticipant('민지');
    engine.joinParticipant('서준');
    const lobby = engine.projectPublicBoard();
    expect(lobby.lobbyRoster?.map((p) => p.name)).toEqual(['민지', '서준']);
    expect(JSON.stringify(lobby.lobbyRoster)).not.toMatch(/pin/i);

    expect(engine.startGame({ practice: false, totalRounds: 5 }).ok).toBe(true);
    expect(engine.projectPublicBoard().lobbyRoster).toEqual([]);
  });
});

describe('Display presence (public projection, mid-game)', () => {
  it('lists human students with connection state and train number only while playing', () => {
    const engine = new JunctionEngine('654322', 'host-secret');
    const a = engine.joinParticipant('민지').participant!;
    engine.joinParticipant('서준');
    engine.joinParticipant('봇', { isBot: true });
    expect(engine.projectPublicBoard().presence).toEqual([]);

    expect(engine.startGame({ practice: false, totalRounds: 5 }).ok).toBe(true);
    engine.markDisconnected(a.id);
    const pres = engine.projectPublicBoard().presence ?? [];
    expect(pres.map((p) => p.name)).toEqual(['민지', '서준']);
    expect(pres.find((p) => p.name === '민지')?.connected).toBe(false);
    expect(pres.every((p) => typeof p.trainNumber === 'string')).toBe(true);
    expect(JSON.stringify(pres)).not.toMatch(/pin/i);
  });
});
