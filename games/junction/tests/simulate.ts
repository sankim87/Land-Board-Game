import { runBotActionsForPhase, spawnBots } from '../engine/bots.js';
import { JunctionEngine } from '../engine/junctionEngine.js';

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ScenarioSummary {
  label: string;
  students: number;
  games: number;
  avgTrains: number;
  avgWinnerScore: number;
  avgMedianScore: number;
  avgDeliveriesPerTrain: number;
  zeroDeliveryTrainRatePct: number;
  quietBotAvgDeliveries: number;
  paidTransactionsPerGame: number;
  plazasSurroundedPerGame: number;
  consecutiveSkipsPerGame: number;
  blockedMovesPerGame: number;
  publicLeakViolations: number;
  negativeCreditViolations: number;
  r1TurnSavingDeliveryRatePct: number;
}

function runScenario(
  label: string,
  students: number,
  games: number,
  pairingMode: 'auto' | 'solo' | 'pair' = 'auto',
): ScenarioSummary {
  let totalTrains = 0;
  let totalWinnerScore = 0;
  let totalMedianScore = 0;
  let totalDeliveries = 0;
  let zeroDeliveryTrains = 0;
  let quietTrains = 0;
  let quietDeliveries = 0;
  let totalPaidTx = 0;
  let totalPlazas = 0;
  let totalConsecutiveSkips = 0;
  let totalBlocked = 0;
  let publicLeakViolations = 0;
  let negativeCreditViolations = 0;
  let r1TotalCards = 0;
  let r1TurnSavingCards = 0;

  for (let g = 0; g < games; g += 1) {
    const rng = mulberry32(1000 * students + g + 17);
    const engine = new JunctionEngine(`S${g}`, 'host');
    engine.setPairingMode(pairingMode);
    spawnBots(engine, students);
    engine.startGame({ practice: false, totalRounds: 5 });

    for (const train of engine.trains.values()) {
      r1TotalCards += 1;
      if (
        train.currentDelivery.selfBuildTurnsAtIssue >
        train.currentDelivery.shortestPrivateTurnsAtIssue
      ) {
        r1TurnSavingCards += 1;
      }
    }

    for (let r = 1; r <= 5; r += 1) {
      // Phase 1: QUIZ
      runBotActionsForPhase(engine, rng);
      engine.advancePhase(); // -> NEGOTIATE

      // Phase 2: NEGOTIATE
      runBotActionsForPhase(engine, rng);
      engine.advancePhase(); // -> FINALIZE

      // Phase 3: FINALIZE
      runBotActionsForPhase(engine, rng);
      engine.advancePhase(); // -> RESOLVE (runs resolveRound!)

      // Audit public view for any private price leaks
      const pub = engine.projectPublicBoard();
      const pubResStr = JSON.stringify(pub.lastResolution);
      if (pubResStr.includes('통행료') || pubResStr.includes('-1C') || pubResStr.includes('-2C')) {
        publicLeakViolations += 1;
      }

      if (pub.lastResolution) {
        totalPlazas += pub.lastResolution.newlySurroundedPlazas.length;
        for (const mov of pub.lastResolution.movements) {
          if (mov.steps.some((s) => s.outcome === 'blocked')) totalBlocked += 1;
        }
      }

      for (const train of engine.trains.values()) {
        if (train.credits < 0) negativeCreditViolations += 1;
        if (train.lastReceipt) {
          totalPaidTx += train.lastReceipt.tollTransactions.filter(
            (tx) => tx.direction === 'paid',
          ).length;
          if (train.lastReceipt.passContributionSkippedConsecutive) {
            totalConsecutiveSkips += 1;
          }
        }
      }

      engine.advancePhase(); // -> Next round QUIZ or DEBRIEF
    }

    const trainsArr = Array.from(engine.trains.values());
    totalTrains += trainsArr.length;
    const scores = trainsArr.map((t) => t.score).sort((a, b) => b - a);
    totalWinnerScore += scores[0] ?? 0;
    totalMedianScore += scores[Math.floor(scores.length / 2)] ?? 0;

    for (const t of trainsArr) {
      totalDeliveries += t.deliveriesCompleted;
      if (t.deliveriesCompleted === 0) zeroDeliveryTrains += 1;
      const hasQuiet = t.memberPlayerIds.some(
        (pid) => engine.participants.get(pid)?.botArchetype === 'quiet',
      );
      if (hasQuiet) {
        quietTrains += 1;
        quietDeliveries += t.deliveriesCompleted;
      }
    }
  }

  return {
    label,
    students,
    games,
    avgTrains: Number((totalTrains / games).toFixed(1)),
    avgWinnerScore: Number((totalWinnerScore / games).toFixed(2)),
    avgMedianScore: Number((totalMedianScore / games).toFixed(2)),
    avgDeliveriesPerTrain: Number((totalDeliveries / Math.max(1, totalTrains)).toFixed(2)),
    zeroDeliveryTrainRatePct: Number(((zeroDeliveryTrains / Math.max(1, totalTrains)) * 100).toFixed(1)),
    quietBotAvgDeliveries: Number((quietDeliveries / Math.max(1, quietTrains)).toFixed(2)),
    paidTransactionsPerGame: Number((totalPaidTx / games).toFixed(2)),
    plazasSurroundedPerGame: Number((totalPlazas / games).toFixed(2)),
    consecutiveSkipsPerGame: Number((totalConsecutiveSkips / games).toFixed(2)),
    blockedMovesPerGame: Number((totalBlocked / games).toFixed(2)),
    publicLeakViolations,
    negativeCreditViolations,
    r1TurnSavingDeliveryRatePct: Number(((r1TurnSavingCards / Math.max(1, r1TotalCards)) * 100).toFixed(1)),
  };
}

const results = [
  runScenario('소규모 6명 (1인 1열차 · 6x6)', 6, 30, 'auto'),
  runScenario('중규모 12명 (1인 1열차 · 8x8)', 12, 30, 'auto'),
  runScenario('대규모 24명 (2인 1조 페어 · 8x8)', 24, 30, 'auto'),
  runScenario('최대 30명 (2인 1조 페어 · 8x8)', 30, 30, 'auto'),
];

console.log(JSON.stringify(results, null, 2));
