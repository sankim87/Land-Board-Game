import { runBotActionsForPhase, spawnBots } from '../engine/bots.js';
import { JunctionEngine } from '../engine/junctionEngine.js';
import { validateJunctionMap } from '../shared/maps.js';
import type { JunctionGameSettings } from '../shared/types.js';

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
  maxSeatWinRatePct: number;
}

function runEqualArchetypeFairness(
  students: number,
  games: number,
  pairingMode: 'auto' | 'solo' | 'pair' = 'auto',
): number {
  const winsBySeat = new Map<string, number>();

  for (let g = 0; g < games; g += 1) {
    const rng = mulberry32(9000 * students + g + 31);
    const engine = new JunctionEngine(`F${g}`, 'host');
    engine.setPairingMode(pairingMode);
    for (let i = 0; i < students; i += 1) {
      engine.joinParticipant(`학생${i + 1}`, {
        isBot: true,
        botArchetype: 'negotiator',
      });
    }
    engine.startGame({ practice: false, totalRounds: 5, rng });

    for (let r = 1; r <= 5; r += 1) {
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      engine.advancePhase();
    }

    const trainsArr = Array.from(engine.trains.values());
    const topScore = Math.max(...trainsArr.map((t) => t.score));
    const winners = trainsArr.filter((t) => t.score === topScore);
    for (const w of winners) {
      winsBySeat.set(w.id, (winsBySeat.get(w.id) ?? 0) + 1 / winners.length);
    }
  }

  let maxWins = 0;
  for (const w of winsBySeat.values()) {
    if (w > maxWins) maxWins = w;
  }
  return Number(((maxWins / Math.max(1, games)) * 100).toFixed(1));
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
    engine.startGame({ practice: false, totalRounds: 5, rng });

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

  // 6좌석 60판은 표본 잡음(±5%p)이 커서 기준 25%를 우연히 넘는다. 소규모는 200판으로 잰다.
  const maxSeatWinRatePct = runEqualArchetypeFairness(students, students <= 6 ? 200 : 60, pairingMode);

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
    maxSeatWinRatePct,
  };
}

const results = [
  runScenario('소규모 6명 (1인 1열차 · 6x6)', 6, 30, 'auto'),
  runScenario('중규모 12명 (1인 1열차 · 8x8)', 12, 30, 'auto'),
  runScenario('대규모 24명 (2인 1조 페어 · 8x8)', 24, 30, 'auto'),
  runScenario('최대 30명 (2인 1조 페어 · 8x8)', 30, 30, 'auto'),
];

console.log(JSON.stringify(results, null, 2));

// Fairness & Turn-Saving Gate Assertions (Issue #7 Completion Criteria #2 & #3)
for (const r of results) {
  if (r.maxSeatWinRatePct > 25) {
    console.error(`FAIRNESS VIOLATION in ${r.label}: maxSeatWinRatePct=${r.maxSeatWinRatePct}% > 25%`);
    process.exitCode = 1;
  }
  if (r.students >= 12 && r.r1TurnSavingDeliveryRatePct < 80) {
    console.error(`R1 TURN-SAVING VIOLATION in ${r.label}: r1TurnSavingDeliveryRatePct=${r.r1TurnSavingDeliveryRatePct}% < 80%`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// 맵 변형·물음표 상자 비교 (판마다 달라지는 맵이 고정 맵보다 불공정해지지 않는지)
// ---------------------------------------------------------------------------
interface VariantSummary {
  label: string;
  avgDeliveriesPerTrain: number;
  zeroDeliveryTrainRatePct: number;
  avgTopBottomGap: number;
  boxesOpenedPerGame: number;
  secretMissionClearPct: number;
  invalidMaps: number;
  distinctMaps: number;
}

function runVariant(label: string, students: number, games: number, patch: Partial<JunctionGameSettings>): VariantSummary {
  let trains = 0;
  let deliveries = 0;
  let zero = 0;
  let gap = 0;
  let boxes = 0;
  let missions = 0;
  let invalid = 0;
  const maps = new Set<string>();
  for (let g = 0; g < games; g += 1) {
    const rng = mulberry32(7000 * students + g + 3);
    const engine = new JunctionEngine(`V${g}`, 'host');
    spawnBots(engine, students);
    engine.updateSettings(patch);
    engine.startGame({ practice: false, totalRounds: 5, rng });
    if (!validateJunctionMap(engine.map).ok) invalid += 1;
    maps.add(Object.values(engine.map.edges).map((e) => `${e.id}${e.kind[0]}`).sort().join(''));
    for (let r = 1; r <= 5; r += 1) {
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      runBotActionsForPhase(engine, rng);
      engine.advancePhase();
      boxes += engine.lastResolution?.openedBoxes?.length ?? 0;
      engine.advancePhase();
    }
    const arr = Array.from(engine.trains.values());
    trains += arr.length;
    for (const t of arr) {
      deliveries += t.deliveriesCompleted;
      if (t.deliveriesCompleted === 0) zero += 1;
      if (t.secretMission?.completed) missions += 1;
    }
    const scores = arr.map((t) => t.score).sort((a, b) => b - a);
    gap += (scores[0] ?? 0) - (scores[scores.length - 1] ?? 0);
  }
  return {
    label,
    avgDeliveriesPerTrain: Number((deliveries / Math.max(1, trains)).toFixed(2)),
    zeroDeliveryTrainRatePct: Number(((zero / Math.max(1, trains)) * 100).toFixed(1)),
    avgTopBottomGap: Number((gap / games).toFixed(1)),
    boxesOpenedPerGame: Number((boxes / games).toFixed(1)),
    secretMissionClearPct: Number(((missions / Math.max(1, trains)) * 100).toFixed(1)),
    invalidMaps: invalid,
    distinctMaps: maps.size,
  };
}

const variants = [
  runVariant('고정 맵 · 상자 없음 (예전 방식)', 12, 30, { mapVariation: 'classic', mysteryBoxes: 'off', secretMissions: false }),
  runVariant('섞인 맵 · 상자 보통 · 비밀 미션 (기본값)', 12, 30, { mapVariation: 'shuffle', mysteryBoxes: 'normal', secretMissions: true }),
  runVariant('혼돈 맵 · 상자 많이 · 비밀 미션', 12, 30, { mapVariation: 'chaos', mysteryBoxes: 'many', secretMissions: true }),
];
console.log(JSON.stringify(variants, null, 2));

const baseline = variants[0];
for (const v of variants.slice(1)) {
  if (v.invalidMaps > 0) {
    console.error(`MAP VALIDATION VIOLATION in ${v.label}: ${v.invalidMaps} invalid maps`);
    process.exitCode = 1;
  }
  if (v.zeroDeliveryTrainRatePct > baseline.zeroDeliveryTrainRatePct + 5) {
    console.error(
      `RANDOM MAP FAIRNESS VIOLATION in ${v.label}: zero-delivery ${v.zeroDeliveryTrainRatePct}% vs classic ${baseline.zeroDeliveryTrainRatePct}%`,
    );
    process.exitCode = 1;
  }
}
