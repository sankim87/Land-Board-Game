import {
  getAdjacentEdges,
  getBuildableCandidateEdges,
  getOtherStation,
} from '../shared/maps.js';
import type { RailEdge } from '../shared/types.js';
import type { JunctionEngine } from './junctionEngine.js';

export type BotArchetype = 'cooperative' | 'negotiator' | 'betrayer' | 'cartel' | 'quiet';

const BOT_NAMES = [
  '지우', '민서', '준호', '서연', '도윤', '하은',
  '시우', '지민', '예준', '수아', '현우', '유진',
  '건우', '채원', '우진', '소율', '민재', '다은',
  '서준', '지아', '연우', '하윤', '태양', '은서',
];

const ARCHETYPE_CYCLE: BotArchetype[] = [
  'negotiator',
  'cooperative',
  'betrayer',
  'negotiator',
  'quiet',
  'cartel',
];

export function spawnBots(engine: JunctionEngine, count: number): number {
  let added = 0;
  for (let i = 0; i < count; i += 1) {
    const idx = engine.participants.size;
    const baseName = `${BOT_NAMES[idx % BOT_NAMES.length]}(봇)`;
    const archetype = ARCHETYPE_CYCLE[idx % ARCHETYPE_CYCLE.length];
    const res = engine.joinParticipant(baseName, {
      isBot: true,
      botArchetype: archetype,
    });
    if (res.ok) added += 1;
  }
  return added;
}

/**
 * 실제 교실에서는 모든 열차가 동시에 협상한다. 봇이 늘 t_1부터 제안하면 앞 번호 열차가 좋은 거래를
 * 먼저 차지해 좌석 편향이 생기므로, 단계마다 열차 순서를 섞는다.
 */
function shuffledTrains(engine: JunctionEngine, rng: () => number) {
  const arr = Array.from(engine.trains.values());
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Finds shortest path (array of edge IDs) under an edge predicate.
 */
function findShortestPathEdges(
  engine: JunctionEngine,
  startId: string,
  goalId: string,
  canUse: (e: RailEdge) => boolean,
): string[] | null {
  if (startId === goalId) return [];
  const visited = new Set<string>([startId]);
  const queue: Array<{ st: string; path: string[] }> = [{ st: startId, path: [] }];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of getAdjacentEdges(engine.map, cur.st)) {
      if (!canUse(edge)) continue;
      const next = getOtherStation(edge, cur.st);
      const nextPath = [...cur.path, edge.id];
      if (next === goalId) return nextPath;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ st: next, path: nextPath });
      }
    }
  }
  return null;
}

/**
 * Drives all bot participants through the current phase deterministically with realistic
 * classroom decision-making (quiz accuracy by archetype, public postings, 1:1 negotiation,
 * betrayals, plaza closing, and route finalization).
 */
export function runBotActionsForPhase(
  engine: JunctionEngine,
  rng: () => number = Math.random,
): void {
  const bots = Array.from(engine.participants.values()).filter((p) => p.isBot);
  if (bots.length === 0) return;

  if (engine.phase === 'QUIZ') {
    for (const bot of bots) {
      const tid = engine.playerToTrainId.get(bot.id);
      if (!tid) continue;
      const train = engine.trains.get(tid)!;
      const qs = train.quiz.questionsByPlayerId[bot.id] ?? [];
      const attempts = train.quiz.attemptsByPlayerId[bot.id] ?? [];
      const accuracy =
        bot.botArchetype === 'quiet'
          ? 0.35
          : bot.botArchetype === 'betrayer'
            ? 0.72
            : 0.78;

      for (const q of qs) {
        if (attempts.some((a) => a.questionId === q.id)) continue;
        const answerCorrectly = rng() < accuracy;
        const submitted = answerCorrectly
          ? q.answer
          : (q.choices.find((c) => c !== q.answer) ?? '오답');
        engine.submitQuizAnswer(bot.id, q.id, submitted);
      }

      const { tier } = engine.getTrainQuizTier(train);
      if (tier === 1) {
        engine.chooseQuizReward(bot.id, rng() < 0.55 ? 'credit' : 'preview');
      } else if (tier >= 2) {
        engine.chooseQuizReward(bot.id, rng() < 0.6 ? 'both' : 'two_credits');
      }
    }
    return;
  }

  if (engine.phase === 'NEGOTIATE') {
    // Pass 1: Build / Maintenance & Create offers/postings
    for (const train of shuffledTrains(engine, rng)) {
      const driver = engine.participants.get(train.driverPlayerId);
      const stationmaster = engine.participants.get(train.stationmasterPlayerId);

      // Driver handles build choice
      if (driver?.isBot && train.draft.buildChoice.kind === 'none') {
        const buildable = getBuildableCandidateEdges(engine.map, train.stationId, 3);
        const destId = train.currentDelivery.destinationStationId;

        // Prefer closing a plaza (3/4 built) or shortening own route!
        let bestBuild: RailEdge | null = null;
        for (const plaza of engine.map.plazas) {
          if (plaza.surroundedRound !== null) continue;
          const missing = plaza.edgeIds
            .map((eid) => engine.map.edges[eid])
            .filter((e) => e && e.kind === 'candidate');
          if (missing.length === 1 && buildable.some((b) => b.id === missing[0].id)) {
            bestBuild = missing[0];
            break;
          }
        }

        if (!bestBuild && buildable.length > 0 && train.credits >= 1) {
          // Pick a buildable edge on shortest all-edge path to destination
          const idealPath = findShortestPathEdges(engine, train.stationId, destId, () => true);
          const onPath = idealPath
            ?.map((eid) => engine.map.edges[eid])
            .find((e) => e && e.kind === 'candidate' && buildable.some((b) => b.id === e.id));
          bestBuild = onPath ?? buildable[Math.floor(rng() * buildable.length)];
        }

        if (bestBuild && (train.credits >= 2 || rng() < 0.72)) {
          engine.setBuildChoice(driver.id, {
            kind: 'build',
            edgeId: bestBuild.id,
            usePriorityBoost: train.hasPriorityBoost,
          });
        } else {
          engine.setBuildChoice(driver.id, { kind: 'maintenance' });
        }
      }

      // Stationmaster handles negotiation
      if (stationmaster?.isBot) {
        const arch = stationmaster.botArchetype ?? 'negotiator';
        const destId = train.currentDelivery.destinationStationId;
        const publicPath = findShortestPathEdges(
          engine,
          train.stationId,
          destId,
          (e) => e.kind === 'public' || e.ownerTrainId === train.id,
        );
        const builtPath = findShortestPathEdges(
          engine,
          train.stationId,
          destId,
          (e) => e.kind === 'public' || e.kind === 'private',
        );

        const publicTurns = publicPath ? Math.ceil(publicPath.length / 3) : 99;
        const builtTurns = builtPath ? Math.ceil(builtPath.length / 3) : 99;

        // If another train's private track saves >= 1 turn, negotiate!
        if (builtPath && builtTurns < publicTurns) {
          const neededPrivateEdge = builtPath
            .map((eid) => engine.map.edges[eid])
            .find((e) => e && e.kind === 'private' && e.ownerTrainId && e.ownerTrainId !== train.id);

          if (neededPrivateEdge && neededPrivateEdge.ownerTrainId) {
            const avail = engine.getAvailableCredits(train.id);
            const offerPrice = avail >= 2 ? 2 : avail >= 1 ? 1 : 0;

            if (arch === 'quiet') {
              // Quiet student prefers low-friction public posting
              if (offerPrice >= 1) {
                engine.upsertPublicPosting(stationmaster.id, neededPrivateEdge.id, 'buy', offerPrice);
              }
            } else if (arch === 'cartel') {
              // Cartel tries 0C mutual swap first
              engine.createPrivateOffer(stationmaster.id, {
                targetTrainId: neededPrivateEdge.ownerTrainId,
                type: 'mutual_swap',
                roleAsSeller: false,
                price: 0,
                edgeHintId: neededPrivateEdge.id,
              });
            } else {
              // Negotiator/Cooperative/Betrayer sends paid offer or public request
              if (rng() < 0.45 && offerPrice >= 1) {
                engine.upsertPublicPosting(stationmaster.id, neededPrivateEdge.id, 'buy', offerPrice);
              } else {
                engine.createPrivateOffer(stationmaster.id, {
                  targetTrainId: neededPrivateEdge.ownerTrainId,
                  type: offerPrice > 0 ? 'paid_pass' : 'mutual_swap',
                  roleAsSeller: false,
                  price: offerPrice,
                  edgeHintId: neededPrivateEdge.id,
                });
              }
            }
          }
        }
      }
    }

    // Pass 2: Respond to incoming offers & public postings
    for (const train of shuffledTrains(engine, rng)) {
      const sm = engine.participants.get(train.stationmasterPlayerId);
      if (!sm?.isBot) continue;

      // Check incoming pending offers
      const incoming = Array.from(engine.offers.values()).filter(
        (o) => o.round === engine.round && o.status === 'pending' && o.counterpartyTrainId === train.id,
      );
      for (const offer of incoming) {
        const shouldAccept =
          offer.price >= 1 ||
          offer.type === 'mutual_swap' ||
          sm.botArchetype === 'cooperative' ||
          rng() < 0.65;
        engine.respondToOffer(sm.id, offer.id, shouldAccept ? 'accept' : 'reject');
      }

      // Check public buy postings on my own edges
      for (const pub of engine.publicPostings.values()) {
        if (pub.round !== engine.round || pub.intent !== 'buy') continue;
        const edge = engine.map.edges[pub.edgeId];
        if (edge?.ownerTrainId === train.id && pub.price >= 1) {
          engine.agreeToPublicPosting(sm.id, pub.id);
        }
      }
    }
    return;
  }

  if (engine.phase === 'FINALIZE') {
    for (const train of shuffledTrains(engine, rng)) {
      const sm = engine.participants.get(train.stationmasterPlayerId);
      const driver = engine.participants.get(train.driverPlayerId);

      // Stationmaster picks best agreed pass offer to grant
      if (sm?.isBot) {
        const agreedOffers = Array.from(engine.offers.values()).filter(
          (o) =>
            o.round === engine.round &&
            o.status === 'agreed' &&
            ((o.type === 'paid_pass' && o.sellerTrainId === train.id) ||
              (o.type !== 'paid_pass' &&
                (o.proposerTrainId === train.id || o.counterpartyTrainId === train.id))),
        );

        // Sort highest revenue first (betrayers switch to higher paying offer or withhold occasionally)
        agreedOffers.sort((a, b) => {
          const revA = a.sellerTrainId === train.id ? a.price : 0;
          const revB = b.sellerTrainId === train.id ? b.price : 0;
          return revB - revA;
        });

        const chosen = agreedOffers[0];
        if (chosen) {
          if (sm.botArchetype === 'betrayer' && agreedOffers.length === 1 && chosen.price === 0 && rng() < 0.35) {
            engine.setFinalPassChoice(sm.id, { offerId: null, lock: true });
          } else {
            engine.setFinalPassChoice(sm.id, { offerId: chosen.id, lock: true });
          }
        } else {
          engine.setFinalPassChoice(sm.id, { offerId: null, lock: true });
        }
      }

      // Driver picks smartest route (up to 3 edges) toward current destination
      if (driver?.isBot) {
        const destId = train.currentDelivery.destinationStationId;
        const agreedOwners = new Set<string>();
        for (const o of engine.offers.values()) {
          if (o.round !== engine.round || o.status !== 'agreed') continue;
          if (o.type === 'paid_pass' && o.buyerTrainId === train.id) {
            agreedOwners.add(o.sellerTrainId);
          } else if (o.type !== 'paid_pass') {
            if (o.proposerTrainId === train.id) agreedOwners.add(o.counterpartyTrainId);
            if (o.counterpartyTrainId === train.id) agreedOwners.add(o.proposerTrainId);
          }
        }
        const freePlazaEdges = new Set<string>();
        for (const plaza of engine.map.plazas) {
          if (plaza.freeActiveRound === engine.round && plaza.participantTrainIds.includes(train.id)) {
            plaza.edgeIds.forEach((eid) => freePlazaEdges.add(eid));
          }
        }
        const myBuildEdgeId =
          train.draft.buildChoice.kind === 'build' ? train.draft.buildChoice.edgeId : null;

        // 지난 라운드에 남의 선로 앞에서 막혔으면 이번에는 무료 길(공용·자기 선로)로 돌아간다.
        // (사람 학생도 두 번 연속 같은 곳에서 막히면 우회하므로, 봇이 5라운드 내내 같은 곳에서 멈추지 않게 한다.)
        const lastMove = engine.lastResolution?.movements.find((m) => m.trainId === train.id);
        const wasBlockedByOwner = Boolean(
          lastMove?.steps.some((st) => st.outcome === 'blocked' && st.ownerTrainId && st.ownerTrainId !== train.id),
        );
        const path =
          (wasBlockedByOwner
            ? findShortestPathEdges(
                engine,
                train.stationId,
                destId,
                (e) => e.kind === 'public' || e.ownerTrainId === train.id,
              )
            : null) ??
          findShortestPathEdges(
            engine,
            train.stationId,
            destId,
            (e) =>
              e.kind === 'public' ||
              e.ownerTrainId === train.id ||
              (e.ownerTrainId !== null && agreedOwners.has(e.ownerTrainId)) ||
              freePlazaEdges.has(e.id) ||
              e.id === myBuildEdgeId,
          ) ??
          findShortestPathEdges(
            engine,
            train.stationId,
            destId,
            (e) => e.kind === 'public' || e.ownerTrainId === train.id,
          ) ??
          [];

        engine.setRouteDraft(driver.id, path.slice(0, 3), true);
      }
    }
  }
}
