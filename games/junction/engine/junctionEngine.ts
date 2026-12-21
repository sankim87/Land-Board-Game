import { relayPublic, relayPrivate, relayTrains, syncRelay, type RelayState } from './relay.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import type {
  CsvQuestion,
  QuizMistakeStat,
  RoomParticipant,
} from '../../../platform/plugin.js';
import {
  assignStarterPositionsAndRails,
  computeDistanceMap,
  createJunctionMap,
  evaluateDeliveryOption,
  generateValidatedDeliveryCard,
  getAdjacentEdges,
  getBuildableCandidateEdges,
  getOtherStation,
  getStationLabel,
  selectMapPreset,
} from '../shared/maps.js';
import { getTrainTheme } from '../shared/themes.js';
import { BRIEFING_SCENE_BEATS, RELAY_SCENE_BEATS, TURN_SCENE_BEATS } from '../shared/briefing.js';
import {
  BONUS_QUIZ_CREDITS,
  BONUS_QUIZ_POINTS,
  BOX_CREDITS,
  BOX_POINTS,
  SECRET_COIN_CREDITS,
  SECRET_TAP_REACTIONS,
  assignSecretMissions,
  emptyTrainStats,
  missionProgress,
  refillMysteryBoxes,
  rollMysteryBox,
} from './surprises.js';
import type {
  AuthoritativeTrain,
  BuildChoice,
  JunctionGameSettings,
  MapVariation,
  MysteryBoxEffect,
  MysteryBoxMode,
  JunctionMapState,
  JunctionPhase,
  OfferType,
  PairingMode,
  PrivateOffer,
  PrivateSettlementReceipt,
  PublicBoardView,
  PublicPosting,
  PublicResolutionSummary,
  PublicTrainSummary,
  RailEdge,
  StudentPrivateView,
  TeacherAdjustmentLog,
  TeacherControlView,
  TrainDraft,
  TrainEdgeTraversalPublic,
  TrainMovementPublic,
  TrainRole,
} from '../shared/types.js';

export const PHASE_DURATIONS_SEC: Record<JunctionPhase, number> = {
  LOBBY: 0,
  PRACTICE_INTRO: 45,
  QUIZ: 60,
  NEGOTIATE: 120,
  FINALIZE: 45,
  RESOLVE: 35,
  DEBRIEF: 0,
};

export const MAX_ACTIVE_PAID_ESCROWS = 3;
export const MAX_OFFER_PRICE = 3;
export const MAX_ROUTE_STEPS = 3;
export const INITIAL_CREDITS = 4;
export const DEFAULT_TOTAL_ROUNDS = 5;
export const MIN_TOTAL_ROUNDS = 1;
export const MAX_TOTAL_ROUNDS = 12;
/** 교사가 고를 수 있는 단계 시간 범위(초) */
export const PHASE_SEC_LIMITS = {
  quizSec: [30, 180],
  negotiateSec: [45, 300],
  finalizeSec: [20, 120],
  resolveSec: [15, 90],
} as const;

const VALID_MAP_VARIATIONS = new Set<MapVariation>(['classic', 'shuffle', 'chaos']);
const VALID_BOX_MODES = new Set<MysteryBoxMode>(['off', 'normal', 'many']);

export function defaultJunctionSettings(): JunctionGameSettings {
  return {
    rounds: DEFAULT_TOTAL_ROUNDS,
    mapVariation: 'shuffle',
    mysteryBoxes: 'normal',
    secretMissions: true,
    quizSec: PHASE_DURATIONS_SEC.QUIZ,
    negotiateSec: PHASE_DURATIONS_SEC.NEGOTIATE,
    finalizeSec: PHASE_DURATIONS_SEC.FINALIZE,
    resolveSec: PHASE_DURATIONS_SEC.RESOLVE,
  };
}
export const MAX_TEACHER_CREDIT_DELTA = 10;
export const MAX_TEACHER_SCORE_DELTA = 10;
export const OFFLINE_TAKEOVER_GRACE_MS = 15_000;

const VALID_PAIRING_MODES = new Set<PairingMode>(['auto', 'solo', 'pair']);
const VALID_OFFER_TYPES = new Set<OfferType>(['paid_pass', 'mutual_swap', 'swap_with_diff']);
const VALID_OFFER_DECISIONS = new Set(['accept', 'reject', 'withdraw', 'counter']);

function generateUniqueCryptoPin(existingPins: Set<string>): string {
  const buf = new Uint32Array(1);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    globalThis.crypto.getRandomValues(buf);
    const pin = String(1000 + (buf[0] % 9000));
    if (!existingPins.has(pin)) return pin;
  }
  for (let n = 1000; n <= 9999; n += 1) {
    const pin = String(n);
    if (!existingPins.has(pin)) return pin;
  }
  return '1000';
}

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function emptyDraft(): TrainDraft {
  return {
    buildChoice: { kind: 'none' },
    routeEdgeIds: [],
    selectedPassOfferId: null,
    selectedFreePassTrainId: null,
    routeLocked: false,
    passLocked: false,
  };
}

function unorderedPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export interface EngineActionResult {
  ok: boolean;
  error?: string;
  notice?: string;
  duplicate?: boolean;
}

export interface JunctionEngineSnapshot {
  relayLobby?:boolean;
  relayTurns?: boolean;
  relay?: RelayState;
  roomCode: string;
  hostToken: string;
  phase: JunctionPhase;
  isPractice: boolean;
  round: number;
  totalRounds: number;
  timerRemainingSec: number;
  phaseDurationSec: number;
  timerEndsAt: number | null;
  paused: boolean;
  pairingMode: PairingMode;
  csvPackName: string;
  questions: CsvQuestion[];
  questionReuseActive?: boolean;
  settings?: JunctionGameSettings;
  map: JunctionMapState;
  participants: Map<string, RoomParticipant>;
  trains: Map<string, AuthoritativeTrain>;
  playerToTrainId: Map<string, string>;
  partnerTakeoverByTrain: Map<string, boolean>;
  priorityOrder: string[];
  offers: Map<string, PrivateOffer>;
  publicPostings: Map<string, PublicPosting>;
  lastResolution: PublicResolutionSummary | null;
  adjustmentLogs: TeacherAdjustmentLog[];
  roundTeacherDeltas: Map<string, { credit: number; score: number }>;
  usedQuestionIdsByTrain: Map<string, Set<string>>;
  questionStats: Map<string, { question: CsvQuestion; attempts: number; wrongCount: number }>;
  processedActionIds: Set<string>;
  lastResolvedRoundKey: string | null;
  idCounter: number;
}

export class JunctionEngine {
  public relayLobby=true;
  public relayTurns = true;
  public relay?: RelayState;
  public readonly roomCode: string;
  public readonly hostToken: string;

  public phase: JunctionPhase = 'LOBBY';
  public isPractice = false;
  public round = 0;
  public totalRounds = DEFAULT_TOTAL_ROUNDS;
  public timerRemainingSec = 0;
  public phaseDurationSec = 0;
  public timerEndsAt: number | null = null;
  public paused = false;

  public pairingMode: PairingMode = 'auto';
  public csvPackName = '중학 과학 · 생태·대기·지구';
  public questions: CsvQuestion[] = [];
  public questionReuseActive = false;
  public tutorialSync: { active: boolean; stepIdx: number; beatIdx: number } = {
    active: false,
    stepIdx: 0,
    beatIdx: 0,
  };
  public map: JunctionMapState;
  /** 교사 설정. 맵 변형·상자·미션은 로비에서만, 라운드·시간은 게임 중에도 바꿀 수 있다. */
  public settings: JunctionGameSettings = defaultJunctionSettings();
  /** 상자·미션 추첨용 난수. startGame에서 받은 rng를 쓰고, 스냅샷 복원 뒤에는 Math.random. */
  private rng: () => number = Math.random;

  public participants = new Map<string, RoomParticipant>();
  public trains = new Map<string, AuthoritativeTrain>();
  public playerToTrainId = new Map<string, string>();
  public partnerTakeoverByTrain = new Map<string, boolean>();

  /** Round-indexed priority order of train IDs (rotates every round) */
  public priorityOrder: string[] = [];
  public offers = new Map<string, PrivateOffer>();
  public publicPostings = new Map<string, PublicPosting>();
  public lastResolution: PublicResolutionSummary | null = null;
  public adjustmentLogs: TeacherAdjustmentLog[] = [];

  /** Tracks per-round teacher adjustments so they appear on the student's receipt */
  private roundTeacherDeltas = new Map<string, { credit: number; score: number }>();

  /** Quiz usage & mistake stats across the whole match */
  private usedQuestionIdsByTrain = new Map<string, Set<string>>();
  private questionStats = new Map<
    string,
    { question: CsvQuestion; attempts: number; wrongCount: number }
  >();

  /** Idempotency guards */
  private processedActionIds = new Set<string>();
  private lastResolvedRoundKey: string | null = null;
  private idCounter = 1;

  constructor(roomCode: string, hostToken: string) {
    this.roomCode = roomCode;
    this.hostToken = hostToken;
    this.questions = getSamplePackQuestions('science-eco');
    this.map = createJunctionMap('8x8');
  }

  private nextId(prefix: string): string {
    this.idCounter += 1;
    return `${prefix}_${this.idCounter}`;
  }

  private existingPinsSet(): Set<string> {
    const pins = new Set<string>();
    for (const p of this.participants.values()) {
      pins.add(p.pin);
    }
    return pins;
  }

  private checkIdempotency(actionId?: string): boolean {
    if (!actionId) return false;
    if (this.processedActionIds.has(actionId)) return true;
    this.processedActionIds.add(actionId);
    if (this.processedActionIds.size > 4000) {
      const first = this.processedActionIds.values().next().value;
      if (first) this.processedActionIds.delete(first);
    }
    return false;
  }

  // =========================================================================
  // LOBBY & SETUP
  // =========================================================================

  public setTutorialSync(patch: {
    relay?:boolean;
    active?: boolean;
    stepIdx?: number;
    beatIdx?: number;
  }): EngineActionResult {
    const nextActive = typeof patch.active === 'boolean' ? patch.active : this.tutorialSync.active;
    const rawStep = typeof patch.stepIdx === 'number' && Number.isFinite(patch.stepIdx)
      ? Math.trunc(patch.stepIdx)
      : this.tutorialSync.stepIdx;
    const rawBeat = typeof patch.beatIdx === 'number' && Number.isFinite(patch.beatIdx)
      ? Math.trunc(patch.beatIdx)
      : this.tutorialSync.beatIdx;

    const beats = !patch.relay ? BRIEFING_SCENE_BEATS : this.relayTurns ? TURN_SCENE_BEATS : RELAY_SCENE_BEATS;
    const stepIdx = Math.max(0, Math.min(beats.length - 1, rawStep));
    this.tutorialSync = {
      active: nextActive,
      stepIdx,
      beatIdx: Math.max(0, Math.min(beats[stepIdx] - 1, rawBeat)),
    };
    return {
      ok: true,
      notice: nextActive
        ? `전광판 규칙 브리핑 ${this.tutorialSync.stepIdx + 1}단계로 동기화했어요.`
        : '전광판 규칙 브리핑을 닫았어요.',
    };
  }

  public setCsvQuestions(packName: string, questions: CsvQuestion[]): EngineActionResult {
    if (!Array.isArray(questions) || questions.length < 3) {
      return { ok: false, error: '최소 3개 이상의 유효 문항이 필요해요.' };
    }
    const cleanName = typeof packName === 'string' && packName.trim() ? packName.trim().slice(0, 60) : '교사 문제팩';
    this.csvPackName = cleanName;
    this.questions = questions;
    this.questionReuseActive = false;
    return {
      ok: true,
      notice:
        questions.length < 30
          ? `${cleanName} (${questions.length}문항) 적용 완료 · 페어 5라운드 권장 최소 문항은 30문항이에요`
          : `${cleanName} (${questions.length}문항) 적용 완료`,
    };
  }

  public setPairingMode(mode: PairingMode): EngineActionResult {
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: '로비에서만 열차 편성 모드를 바꿀 수 있어요.' };
    }
    if (!VALID_PAIRING_MODES.has(mode)) {
      return { ok: false, error: '올바른 열차 편성 모드가 아니에요.' };
    }
    this.pairingMode = mode;
    return { ok: true };
  }

  /**
   * 교사 게임 설정 변경.
   * - 맵 변형·물음표 상자·비밀 미션: 로비(또는 게임 종료 후)에서만
   * - 라운드 수: 로비에서는 다음 게임 기본값, 게임 중에는 setTotalRounds 로 넘긴다
   * - 단계 시간: 언제든. 다음 단계부터 적용된다.
   */
  public updateSettings(patch: Partial<JunctionGameSettings>): EngineActionResult {
    if (!patch || typeof patch !== 'object') return { ok: false, error: '설정 형식이 올바르지 않아요.' };
    const inSetup = this.phase === 'LOBBY' || this.phase === 'DEBRIEF';
    const next: JunctionGameSettings = { ...this.settings };
    const changed: string[] = [];

    if (patch.mapVariation !== undefined) {
      if (!inSetup) return { ok: false, error: '맵 변형은 게임 시작 전에만 바꿀 수 있어요.' };
      if (!VALID_MAP_VARIATIONS.has(patch.mapVariation)) return { ok: false, error: '올바른 맵 변형이 아니에요.' };
      next.mapVariation = patch.mapVariation;
      changed.push('맵');
    }
    if (patch.mysteryBoxes !== undefined) {
      if (!inSetup) return { ok: false, error: '물음표 상자 설정은 게임 시작 전에만 바꿀 수 있어요.' };
      if (!VALID_BOX_MODES.has(patch.mysteryBoxes)) return { ok: false, error: '올바른 상자 설정이 아니에요.' };
      next.mysteryBoxes = patch.mysteryBoxes;
      changed.push('물음표 상자');
    }
    if (patch.secretMissions !== undefined) {
      if (!inSetup) return { ok: false, error: '비밀 미션 설정은 게임 시작 전에만 바꿀 수 있어요.' };
      if (typeof patch.secretMissions !== 'boolean') return { ok: false, error: '비밀 미션 값이 올바르지 않아요.' };
      next.secretMissions = patch.secretMissions;
      changed.push('비밀 미션');
    }
    if (patch.rounds !== undefined) {
      const r = patch.rounds;
      if (typeof r !== 'number' || !Number.isInteger(r) || r < MIN_TOTAL_ROUNDS || r > MAX_TOTAL_ROUNDS) {
        return { ok: false, error: `라운드 수는 ${MIN_TOTAL_ROUNDS}~${MAX_TOTAL_ROUNDS} 사이의 정수여야 해요.` };
      }
      if (inSetup) {
        next.rounds = r;
        changed.push('라운드');
      } else {
        // 게임 중에는 진행 라운드 검사를 거친다. 실패하면 아무것도 바꾸지 않고, 성공하면 단계 시간도 이어서 적용한다.
        const roundsRes = this.setTotalRounds(r);
        if (!roundsRes.ok) return roundsRes;
        next.rounds = this.totalRounds;
        changed.push('라운드');
      }
    }
    for (const key of Object.keys(PHASE_SEC_LIMITS) as Array<keyof typeof PHASE_SEC_LIMITS>) {
      const v = patch[key];
      if (v === undefined) continue;
      const [lo, hi] = PHASE_SEC_LIMITS[key];
      if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, error: '단계 시간 값이 올바르지 않아요.' };
      next[key] = Math.max(lo, Math.min(hi, Math.round(v)));
      changed.push('단계 시간');
    }
    if (changed.length === 0) return { ok: false, error: '바꿀 설정이 없어요.' };
    this.settings = next;
    return { ok: true, notice: `${Array.from(new Set(changed)).join('·')} 설정을 바꿨어요.` };
  }

  /**
   * 게임 중 총 라운드 수 조정. 이미 끝낸 라운드보다 적게는 못 줄인다.
   * 현재 라운드와 같게 하면 이번 라운드가 마지막이 된다.
   */
  public setTotalRounds(total: number): EngineActionResult {
    if (this.isPractice) return { ok: false, error: '연습 라운드는 1라운드로 고정이에요.' };
    if (typeof total !== 'number' || !Number.isInteger(total)) {
      return { ok: false, error: '라운드 수는 정수여야 해요.' };
    }
    if (this.phase === 'LOBBY' || this.phase === 'DEBRIEF') {
      return this.updateSettings({ rounds: total });
    }
    const min = Math.max(MIN_TOTAL_ROUNDS, this.round);
    if (total < min || total > MAX_TOTAL_ROUNDS) {
      return { ok: false, error: `지금은 ${min}~${MAX_TOTAL_ROUNDS}라운드 사이로만 바꿀 수 있어요.` };
    }
    const before = this.totalRounds;
    this.totalRounds = total;
    this.settings = { ...this.settings, rounds: total };
    if (total === before) return { ok: true, notice: `총 ${total}라운드 그대로예요.` };
    return {
      ok: true,
      notice:
        total > before
          ? `총 ${total}라운드로 늘렸어요 (+${total - before}).`
          : total === this.round
            ? `이번 ${this.round}라운드가 마지막 라운드가 돼요.`
            : `총 ${total}라운드로 줄였어요.`,
    };
  }

  public swapParticipants(playerIdA: string, playerIdB: string): EngineActionResult {
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: '로비에서만 짝 순서를 바꿀 수 있어요.' };
    }
    if (playerIdA === playerIdB || !this.participants.has(playerIdA) || !this.participants.has(playerIdB)) {
      return { ok: false, error: '순서를 바꿀 두 참가자를 찾을 수 없어요.' };
    }
    const entries = Array.from(this.participants.entries());
    const idxA = entries.findIndex(([id]) => id === playerIdA);
    const idxB = entries.findIndex(([id]) => id === playerIdB);
    if (idxA < 0 || idxB < 0) return { ok: false, error: '참가자를 찾을 수 없어요.' };
    [entries[idxA], entries[idxB]] = [entries[idxB], entries[idxA]];
    this.participants = new Map(entries);
    return { ok: true, notice: '참가자 짝 순서를 변경했어요.' };
  }

  public joinParticipant(
    name: string,
    options?: {
      isBot?: boolean;
      botArchetype?: RoomParticipant['botArchetype'];
      pin?: string;
      allowLateJoin?: boolean;
    },
  ): { ok: boolean; participant?: RoomParticipant; error?: string } {
    if (typeof name !== 'string') {
      return { ok: false, error: '이름을 입력해 주세요.' };
    }
    const trimmed = name.trim().slice(0, 14);
    if (!trimmed) return { ok: false, error: '이름을 입력해 주세요.' };

    // Reconnect by matching name + PIN if already in room
    if (options?.pin) {
      const cleanPin = String(options.pin).trim();
      for (const p of this.participants.values()) {
        if (p.name === trimmed && p.pin === cleanPin) {
          if (p.kicked) {
            return { ok: false, error: '퇴장 처리된 참가자예요. 교사 콘솔에서 재입장을 허용해 주세요.' };
          }
          p.connected = true;
          p.disconnectedAt = null;
          return { ok: true, participant: p };
        }
      }
      if (this.phase !== 'LOBBY') {
        return { ok: false, error: '이름 또는 4자리 PIN이 일치하지 않아요.' };
      }
    }

    if (this.participants.size >= 30) {
      return { ok: false, error: '최대 30명까지 입장할 수 있어요.' };
    }

    // Mid-game latecomer handling (R-7 #5): join an odd 1-person pair train or enter as spectator
    if (this.phase !== 'LOBBY') {
      if (!options?.allowLateJoin) {
        return { ok: false, error: '이미 게임이 시작되었어요. 기존 이름과 4자리 PIN으로 재접속해 주세요.' };
      }
      let finalName = trimmed;
      let suffix = 2;
      const existingNames = new Set(Array.from(this.participants.values()).map((p) => p.name));
      while (existingNames.has(finalName)) {
        finalName = `${trimmed}${suffix}`;
        suffix += 1;
      }
      const pin = generateUniqueCryptoPin(this.existingPinsSet());
      const usePairs =
        this.pairingMode === 'pair' ||
        (this.pairingMode === 'auto' && this.participants.size >= 15);
      const soloTrainInPair = usePairs
        ? Array.from(this.trains.values()).find((t) => t.memberPlayerIds.length === 1)
        : undefined;

      const participant: RoomParticipant = {
        id: this.nextId('p'),
        name: finalName,
        pin,
        connected: true,
        disconnectedAt: null,
        kicked: false,
        isSpectator: !soloTrainInPair,
        isBot: false,
        joinedAt: Date.now(),
      };
      this.participants.set(participant.id, participant);

      if (soloTrainInPair) {
        soloTrainInPair.memberPlayerIds.push(participant.id);
        const firstMember = this.participants.get(soloTrainInPair.memberPlayerIds[0]);
        soloTrainInPair.displayName = `${firstMember?.name ?? ''}·${participant.name}`;
        soloTrainInPair.stationmasterPlayerId = participant.id;
        this.playerToTrainId.set(participant.id, soloTrainInPair.id);
        if (this.phase === 'QUIZ') {
          const station = this.map.stations[soloTrainInPair.stationId];
          const partnerIds = new Set(
            (soloTrainInPair.quiz.questionsByPlayerId[soloTrainInPair.memberPlayerIds[0]] ?? []).map((q) => q.id),
          );
          soloTrainInPair.quiz.questionsByPlayerId[participant.id] = this.drawQuestionsForTrain(
            soloTrainInPair.id,
            station?.zoneCategory,
            3,
            partnerIds,
          );
          soloTrainInPair.quiz.attemptsByPlayerId[participant.id] = [];
        }
      }
      return { ok: true, participant };
    }

    // Deduplicate display names cleanly
    let finalName = trimmed;
    let suffix = 2;
    const existingNames = new Set(Array.from(this.participants.values()).map((p) => p.name));
    while (existingNames.has(finalName)) {
      finalName = `${trimmed}${suffix}`;
      suffix += 1;
    }

    const explicitPin =
      options?.pin && /^\d{4}$/.test(options.pin.trim()) ? options.pin.trim() : undefined;
    const pin = explicitPin ?? generateUniqueCryptoPin(this.existingPinsSet());
    const participant: RoomParticipant = {
      id: this.nextId('p'),
      name: finalName,
      pin,
      connected: true,
      disconnectedAt: null,
      kicked: false,
      isSpectator: false,
      isBot: options?.isBot ?? false,
      botArchetype: options?.botArchetype,
      joinedAt: Date.now(),
    };
    this.participants.set(participant.id, participant);
    return { ok: true, participant };
  }

  /**
   * Read-only authentication check for HTTP /snapshot & /action endpoints (B-6 #1).
   * Does NOT mutate `participant.connected` so HTTP polling never falsely marks a student online!
   */
  public verifyParticipant(
    playerId: string,
    pin: string,
  ): { ok: boolean; participant?: RoomParticipant; error?: string } {
    if (typeof playerId !== 'string' || typeof pin !== 'string') {
      return { ok: false, error: '세션 정보 또는 PIN이 일치하지 않아요.' };
    }
    const p = this.participants.get(playerId);
    if (!p || p.pin !== pin) {
      return { ok: false, error: '세션 정보 또는 PIN이 일치하지 않아요.' };
    }
    if (p.kicked) {
      return { ok: false, error: '퇴장 처리된 참가자예요. 교사 콘솔에서 재입장을 허용해 주세요.' };
    }
    return { ok: true, participant: p };
  }

  public reconnectParticipant(
    playerId: string,
    pin: string,
  ): { ok: boolean; participant?: RoomParticipant; error?: string } {
    const verified = this.verifyParticipant(playerId, pin);
    if (!verified.ok || !verified.participant) return verified;
    verified.participant.connected = true;
    verified.participant.disconnectedAt = null;
    return verified;
  }

  public markDisconnected(playerId: string, nowMs = Date.now()): void {
    const p = this.participants.get(playerId);
    if (p && !p.isBot) {
      p.connected = false;
      if (!p.disconnectedAt) {
        p.disconnectedAt = nowMs;
      }
    }
  }

  public kickParticipant(playerId: string): EngineActionResult {
    const p = this.participants.get(playerId);
    if (!p) return { ok: false, error: '학생을 찾을 수 없어요.' };
    if (this.phase === 'LOBBY') {
      this.participants.delete(playerId);
      return { ok: true, notice: `${p.name} 학생이 퇴장 처리되었어요.` };
    }
    // Mid-game kick blocks rejoin with old PIN (rotates PIN & sets kicked=true) and enables partner takeover
    p.connected = false;
    p.disconnectedAt = Date.now();
    p.kicked = true;
    p.pin = generateUniqueCryptoPin(this.existingPinsSet());
    const tid = this.playerToTrainId.get(playerId);
    if (tid) {
      this.partnerTakeoverByTrain.set(tid, true);
    }
    return { ok: true, notice: `${p.name} 퇴장 차단 완료 (기존 PIN 무효화 · 파트너 대리 입력 허용됨)` };
  }

  public unkickParticipant(playerId: string): EngineActionResult {
    const p = this.participants.get(playerId);
    if (!p) return { ok: false, error: '학생을 찾을 수 없어요.' };
    p.kicked = false;
    p.pin = generateUniqueCryptoPin(this.existingPinsSet());
    return { ok: true, notice: `${p.name} 재입장 허용 및 새 PIN 발급 완료` };
  }

  public resetParticipantPin(playerId: string): EngineActionResult {
    const p = this.participants.get(playerId);
    if (!p) return { ok: false, error: '학생을 찾을 수 없어요.' };
    p.pin = generateUniqueCryptoPin(this.existingPinsSet());
    return { ok: true, notice: `${p.name} 새 PIN이 발급되었어요.` };
  }

  /**
   * Starts either Practice Round (resets cleanly afterwards) or Main Game (5 rounds).
   */
  public startGame(options?: {
    practice?: boolean;
    totalRounds?: number;
    force?: boolean;
    rng?: () => number;
  }): EngineActionResult {
    if (this.phase !== 'LOBBY' && this.phase !== 'DEBRIEF' && !options?.force) {
      return { ok: false, error: '이미 게임이 진행 중이에요. 먼저 로비로 이동한 뒤 다시 시작해 주세요.' };
    }
    const participantList = Array.from(this.participants.values()).filter((p) => !p.isSpectator);
    if (participantList.length < 2) {
      return { ok: false, error: '최소 2명 이상의 참가자(또는 봇)가 필요해요.' };
    }

    const practice = Boolean(options?.practice);
    let requestedRounds = this.settings.rounds ?? DEFAULT_TOTAL_ROUNDS;
    if (!practice && options?.totalRounds !== undefined) {
      if (
        typeof options.totalRounds !== 'number' ||
        !Number.isFinite(options.totalRounds) ||
        !Number.isInteger(options.totalRounds) ||
        options.totalRounds < MIN_TOTAL_ROUNDS ||
        options.totalRounds > MAX_TOTAL_ROUNDS
      ) {
        return {
          ok: false,
          error: `라운드 수는 ${MIN_TOTAL_ROUNDS}~${MAX_TOTAL_ROUNDS} 사이의 정수여야 해요.`,
        };
      }
      requestedRounds = options.totalRounds;
    }

    const rng = options?.rng ?? Math.random;
    this.rng = rng;

    this.isPractice = practice;
    this.totalRounds = this.isPractice ? 1 : requestedRounds;
    this.round = 0;
    this.lastResolution = null;
    this.lastResolvedRoundKey = null;
    this.questionReuseActive = false;
    this.offers.clear();
    this.publicPostings.clear();
    this.trains.clear();
    this.playerToTrainId.clear();
    this.partnerTakeoverByTrain.clear();
    this.usedQuestionIdsByTrain.clear();
    this.questionStats.clear();
    this.roundTeacherDeltas.clear();
    this.adjustmentLogs = [];

    const usePairs =
      this.pairingMode === 'pair' ||
      (this.pairingMode === 'auto' && participantList.length >= 16);

    const groups: RoomParticipant[][] = [];
    if (usePairs) {
      for (let i = 0; i < participantList.length; i += 2) {
        const pair = participantList.slice(i, i + 2);
        groups.push(pair);
      }
    } else {
      participantList.forEach((p) => groups.push([p]));
    }

    const preset = selectMapPreset(groups.length, this.pairingMode === 'solo');
    // 판마다 다른 맵: 다리 위치·광장·명소·구역·공용 선로·끊긴 선로가 바뀐다(검증 통과한 맵만 사용).
    this.map = createJunctionMap(preset, { variation: this.settings.mapVariation, rng });

    // R-1: Train slots, starter rails, starting stations, and initial priority order are randomized
    // so join order never determines who wins!
    const trainIds = groups.map((_, i) => `t_${i + 1}`);
    const assignments = assignStarterPositionsAndRails(this.map, trainIds, rng);

    groups.forEach((members, idx) => {
      const id = trainIds[idx];
      const theme = getTrainTheme(idx);
      const startInfo = assignments[id];
      const displayName =
        members.length === 2
          ? `${members[0].name}·${members[1].name}`
          : members[0].name;

      // Generate validated first & next delivery cards
      const firstDelivery = generateValidatedDeliveryCard(
        this.map,
        id,
        startInfo.startStationId,
        1,
        new Set(),
        null,
        rng,
      );
      const secondDelivery = generateValidatedDeliveryCard(
        this.map,
        id,
        firstDelivery.destinationStationId,
        2,
        new Set([startInfo.startStationId]),
        null,
        rng,
      );

      const train: AuthoritativeTrain = {
        id,
        numberLabel: theme.numberLabel,
        displayName,
        color: theme.color,
        darkColor: theme.darkColor,
        softBg: theme.softBg,
        textOnColor: theme.textOnColor,
        emblem: theme.emblem,
        memberPlayerIds: members.map((m) => m.id),
        driverPlayerId: members[0].id,
        stationmasterPlayerId: members[members.length - 1].id,
        stationId: startInfo.startStationId,
        currentDelivery: firstDelivery,
        nextDelivery: secondDelivery,
        deliveryQueue: [],
        nextDeliveryPreviewUnlocked: false,
        credits: INITIAL_CREDITS,
        hasPriorityBoost: false,
        score: 0,
        deliveriesCompleted: 0,
        passContributionsCount: 0,
        teacherScoreAdjustment: 0,
        lastRoundUsedPassOwnerIds: [],
        recentPassPartnerHistory: [],
        draft: emptyDraft(),
        quiz: {
          questionsByPlayerId: {},
          attemptsByPlayerId: {},
          rewardChoice: null,
          rewardApplied: false,
        },
        lastReceipt: null,
        bonusQuiz: null,
        pendingBonusQuiz: false,
        secretMission: null,
        stats: emptyTrainStats(),
        secretCoinFound: false,
      };

      this.trains.set(id, train);
      this.usedQuestionIdsByTrain.set(id, new Set());
      members.forEach((m) => this.playerToTrainId.set(m.id, id));
    });

    this.priorityOrder = shuffleArray(trainIds, rng);

    // 비밀 미션(연습 라운드에는 없음)
    if (this.settings.secretMissions && !this.isPractice) {
      const missions = assignSecretMissions(
        trainIds,
        this.totalRounds,
        this.settings.mysteryBoxes !== 'off',
        rng,
      );
      for (const [tid, mission] of Object.entries(missions)) {
        const t = this.trains.get(tid);
        if (t) t.secretMission = mission;
      }
    }

    // 물음표 상자 첫 배치
    this.map.mysteryBoxes = [];
    this.map.mysteryBoxes = refillMysteryBoxes(
      this.map,
      Array.from(this.trains.values()),
      this.settings.mysteryBoxes,
      0,
      rng,
      () => this.nextId('box'),
    );

    this.tutorialSync = { active: false, stepIdx: 0, beatIdx: 0 };
    this.startNextRound();
    return {
      ok: true,
      notice: this.isPractice
        ? '연습 라운드를 시작했어요! (종료 후 보드와 지갑이 초기화돼요)'
        : `본 게임 ${this.totalRounds}라운드를 시작했어요!`,
    };
  }

  public returnToLobby(): void {
    this.relay = undefined;
    this.phase = 'LOBBY';
    this.round = 0;
    this.isPractice = false;
    this.timerRemainingSec = 0;
    this.phaseDurationSec = 0;
    this.timerEndsAt = null;
    this.paused = false;
    this.questionReuseActive = false;
    this.offers.clear();
    this.publicPostings.clear();
    this.lastResolution = null;
    this.lastResolvedRoundKey = null;
    // Reset spectators & kicked flags on return to lobby so class can start fresh cleanly
    for (const p of this.participants.values()) {
      p.isSpectator = false;
      p.kicked = false;
    }
  }

  // =========================================================================
  // ROUND & PHASE LIFECYCLE
  // =========================================================================

  public startNextRound(): void {
    this.round += 1;
    if (this.round > this.totalRounds) {
      this.enterDebrief();
      return;
    }

    // Rotate construction priority order starting from round 2
    if (this.round > 1 && this.priorityOrder.length > 1) {
      const first = this.priorityOrder.shift()!;
      this.priorityOrder.push(first);
    }

    this.offers.clear();
    this.publicPostings.clear();
    this.roundTeacherDeltas.clear();

    for (const train of this.trains.values()) {
      // Alternate Pair Mode roles (odd round: member[0]=driver, member[1]=stationmaster; even round: swap!)
      if (train.memberPlayerIds.length === 2) {
        const odd = this.round % 2 === 1;
        train.driverPlayerId = odd ? train.memberPlayerIds[0] : train.memberPlayerIds[1];
        train.stationmasterPlayerId = odd ? train.memberPlayerIds[1] : train.memberPlayerIds[0];
      } else {
        train.driverPlayerId = train.memberPlayerIds[0];
        train.stationmasterPlayerId = train.memberPlayerIds[0];
      }

      train.draft = emptyDraft();
      train.quiz = {
        questionsByPlayerId: {},
        attemptsByPlayerId: {},
        rewardChoice: null,
        rewardApplied: false,
      };

      // Assign up to 3 progressive-difficulty zone-aware questions per student
      // R-3: Exclude questions already assigned to the partner in the SAME round first!
      const station = this.map.stations[train.stationId];
      const roundAssignedForTrain = new Set<string>();
      for (const pid of train.memberPlayerIds) {
        const drawn = this.drawQuestionsForTrain(
          train.id,
          station?.zoneCategory,
          3,
          roundAssignedForTrain,
        );
        drawn.forEach((q) => roundAssignedForTrain.add(q.id));
        train.quiz.questionsByPlayerId[pid] = drawn;
        train.quiz.attemptsByPlayerId[pid] = [];
      }

      // 물음표 상자에서 받은 도전 문제: 이번 라운드 퀴즈 단계에서만 풀 수 있다.
      train.bonusQuiz = null;
      if (train.pendingBonusQuiz) {
        train.pendingBonusQuiz = false;
        const pool = this.questions.filter((q) => !roundAssignedForTrain.has(q.id));
        const hardFirst = [
          ...pool.filter((q) => q.difficulty === 'hard'),
          ...pool.filter((q) => q.difficulty === 'medium'),
          ...pool.filter((q) => q.difficulty === 'easy'),
        ];
        const top = hardFirst.slice(0, Math.max(1, Math.min(6, hardFirst.length)));
        const picked = top[Math.floor(this.rng() * top.length)] ?? this.questions[0];
        if (picked) {
          train.bonusQuiz = { question: picked, answered: false, correct: null, round: this.round };
        }
      }
    }

    this.enterPhase('QUIZ');
  }

  private drawQuestionsForTrain(
    trainId: string,
    zoneCategory: string | undefined,
    count: number,
    sameRoundExcludeIds: Set<string> = new Set(),
  ): CsvQuestion[] {
    const used = this.usedQuestionIdsByTrain.get(trainId) ?? new Set<string>();
    const freshExcludingPartner = this.questions.filter(
      (q) => !used.has(q.id) && !sameRoundExcludeIds.has(q.id),
    );
    const anyExcludingPartner = this.questions.filter((q) => !sameRoundExcludeIds.has(q.id));

    let pool: CsvQuestion[];
    if (freshExcludingPartner.length >= count) {
      pool = freshExcludingPartner;
    } else if (anyExcludingPartner.length >= count) {
      // Reuse older questions before ever colliding with partner in the same round
      this.questionReuseActive = true;
      pool = [
        ...freshExcludingPartner,
        ...anyExcludingPartner.filter((q) => !freshExcludingPartner.includes(q)),
      ];
    } else {
      this.questionReuseActive = true;
      pool = [
        ...freshExcludingPartner,
        ...anyExcludingPartner.filter((q) => !freshExcludingPartner.includes(q)),
        ...this.questions.filter((q) => sameRoundExcludeIds.has(q.id)),
      ];
    }

    const zoneMatches = zoneCategory
      ? pool.filter((q) => q.category && q.category.trim() === zoneCategory.trim())
      : [];
    const fallback = pool.filter((q) => !zoneMatches.includes(q));

    const combined = [...zoneMatches, ...fallback];
    const diffOrder: Record<CsvQuestion['difficulty'], number> = {
      easy: 0,
      medium: 1,
      hard: 2,
    };

    // Pick 1 easy, 1 medium, 1 hard if possible, keeping zone matches and non-excluded questions first
    const picked: CsvQuestion[] = [];
    const tiers: CsvQuestion['difficulty'][] = ['easy', 'medium', 'hard'];
    for (const tier of tiers) {
      const candidate = combined.find(
        (q) => q.difficulty === tier && !picked.includes(q) && !sameRoundExcludeIds.has(q.id),
      );
      if (candidate) picked.push(candidate);
    }
    for (const q of combined) {
      if (picked.length >= count) break;
      if (!picked.includes(q) && !sameRoundExcludeIds.has(q.id)) picked.push(q);
    }
    for (const q of combined) {
      if (picked.length >= count) break;
      if (!picked.includes(q)) picked.push(q);
    }
    picked.sort((a, b) => diffOrder[a.difficulty] - diffOrder[b.difficulty]);
    picked.forEach((q) => used.add(q.id));
    this.usedQuestionIdsByTrain.set(trainId, used);
    return picked.slice(0, count);
  }

  private enterPhase(next: JunctionPhase): void {
    this.phase = next;
    this.paused = false;
    this.phaseDurationSec = this.phaseDurationFor(next);
    this.timerRemainingSec = this.phaseDurationSec;
    this.timerEndsAt =
      this.phaseDurationSec > 0 ? Date.now() + this.phaseDurationSec * 1000 : null;
  }

  private phaseDurationFor(phase: JunctionPhase): number {
    const st = this.settings ?? defaultJunctionSettings();
    switch (phase) {
      case 'QUIZ':
        return st.quizSec ?? PHASE_DURATIONS_SEC.QUIZ;
      case 'NEGOTIATE':
        return st.negotiateSec ?? PHASE_DURATIONS_SEC.NEGOTIATE;
      case 'FINALIZE':
        return st.finalizeSec ?? PHASE_DURATIONS_SEC.FINALIZE;
      case 'RESOLVE':
        return st.resolveSec ?? PHASE_DURATIONS_SEC.RESOLVE;
      default:
        return PHASE_DURATIONS_SEC[phase];
    }
  }

  public tickSecond(): { phaseChanged: boolean; newPhase: JunctionPhase } {
    if (this.relay) return syncRelay(this);
    if (this.paused || this.phase === 'LOBBY' || this.phase === 'DEBRIEF') {
      return { phaseChanged: false, newPhase: this.phase };
    }
    if (this.timerRemainingSec > 0) {
      this.timerRemainingSec -= 1;
    }
    if (this.timerRemainingSec <= 0) {
      this.advancePhase();
      return { phaseChanged: true, newPhase: this.phase };
    }
    return { phaseChanged: false, newPhase: this.phase };
  }

  /**
   * Catches up timerRemainingSec from wall-clock timerEndsAt when a teacher browser tab
   * returns from background throttling.
   */
  public syncClockNow(nowMs = Date.now()): {
    phaseChanged: boolean;
    newPhase: JunctionPhase;
    changed: boolean;
  } {
    if (this.relay) return syncRelay(this, nowMs);
    if (this.paused || this.phase === 'LOBBY' || this.phase === 'DEBRIEF' || !this.timerEndsAt) {
      return { phaseChanged: false, newPhase: this.phase, changed: false };
    }
    const nextSec = Math.max(0, Math.ceil((this.timerEndsAt - nowMs) / 1000));
    if (nextSec <= 0) {
      this.timerRemainingSec = 0;
      this.advancePhase();
      return { phaseChanged: true, newPhase: this.phase, changed: true };
    }
    if (nextSec < this.timerRemainingSec) {
      this.timerRemainingSec = nextSec;
      return { phaseChanged: false, newPhase: this.phase, changed: true };
    }
    return { phaseChanged: false, newPhase: this.phase, changed: false };
  }

  public advancePhase(): EngineActionResult {
    if (this.phase === 'QUIZ') {
      this.finalizeQuizRewards();
      this.enterPhase('NEGOTIATE');
      return { ok: true, notice: '협상 및 선로 건설 예약 단계로 넘어갔어요.' };
    }
    if (this.phase === 'NEGOTIATE') {
      this.enterPhase('FINALIZE');
      return { ok: true, notice: '마지막 경로·통행표 확정 단계예요!' };
    }
    if (this.phase === 'FINALIZE') {
      this.resolveRound();
      this.enterPhase('RESOLVE');
      return { ok: true, notice: `${this.round}라운드 운행과 정산이 완료되었어요.` };
    }
    if (this.phase === 'RESOLVE') {
      if (this.isPractice) {
        this.returnToLobby();
        return { ok: true, notice: '연습 라운드 종료! 본 게임을 시작해 보세요.' };
      }
      if (this.round >= this.totalRounds) {
        this.enterDebrief();
        return { ok: true, notice: '모든 라운드가 끝났어요! 최종 순위와 교과 복기를 확인하세요.' };
      }
      this.startNextRound();
      return { ok: true, notice: `${this.round}라운드를 시작해요!` };
    }
    return { ok: false, error: '현재 단계에서 진행할 수 없어요.' };
  }

  private enterDebrief(): void {
    // Apply final leftover credit bonus: 3C -> 1pt, max 2pt (applied once on entering DEBRIEF)
    if (this.phase !== 'DEBRIEF') {
      for (const train of this.trains.values()) {
        const creditBonus = Math.min(2, Math.floor(train.credits / 3));
        train.score += creditBonus;
      }
    }
    this.enterPhase('DEBRIEF');
  }

  // =========================================================================
  // TEACHER LIVE CONTROLS
  // =========================================================================

  public adjustTimer(deltaSec: number): EngineActionResult {
    if (this.phase === 'LOBBY' || this.phase === 'DEBRIEF') {
      return { ok: false, error: '진행 중인 타이머가 없어요.' };
    }
    if (typeof deltaSec !== 'number' || !Number.isFinite(deltaSec)) {
      return { ok: false, error: '올바른 시간 조정 값이 아니에요.' };
    }
    const clampedDelta = Math.max(-300, Math.min(300, Math.trunc(deltaSec)));
    this.timerRemainingSec = Math.max(Math.min(5, this.timerRemainingSec), Math.min(600, this.timerRemainingSec + clampedDelta));
    if (this.timerRemainingSec > this.phaseDurationSec) {
      this.phaseDurationSec = this.timerRemainingSec;
    }
    this.timerEndsAt = this.paused ? null : Date.now() + this.timerRemainingSec * 1000;
    return {
      ok: true,
      notice:
        clampedDelta > 0
          ? `시간 ${clampedDelta}초 연장`
          : `시간 ${Math.abs(clampedDelta)}초 단축`,
    };
  }

  public togglePause(): EngineActionResult {
    if (this.phase === 'LOBBY' || this.phase === 'DEBRIEF') {
      return { ok: false, error: '게임 진행 중에만 일시정지할 수 있어요.' };
    }
    this.paused = !this.paused;
    this.timerEndsAt = this.paused ? null : Date.now() + this.timerRemainingSec * 1000;
    return { ok: true, notice: this.paused ? '타이머 일시정지' : '타이머 재개' };
  }

  public togglePartnerTakeover(trainId: string): EngineActionResult {
    const train = this.trains.get(trainId);
    if (!train) return { ok: false, error: '열차를 찾을 수 없어요.' };
    const next = !(this.partnerTakeoverByTrain.get(trainId) ?? false);
    this.partnerTakeoverByTrain.set(trainId, next);
    return {
      ok: true,
      notice: `${train.numberLabel}호 파트너 대리 입력 ${next ? '허용' : '해제'}`,
    };
  }

  /**
   * Teacher manual intervention: grant/deduct credits or apply score bonus/penalty safely.
   * Never creates NaN, negative available cash, or corrupts active escrows!
   */
  public applyTeacherAdjustment(
    trainId: string,
    creditDelta: number,
    scoreDelta: number,
    reason: string,
  ): EngineActionResult {
    const train = this.trains.get(trainId);
    if (!train) return { ok: false, error: '열차를 찾을 수 없어요.' };
    if (
      typeof creditDelta !== 'number' ||
      !Number.isFinite(creditDelta) ||
      typeof scoreDelta !== 'number' ||
      !Number.isFinite(scoreDelta)
    ) {
      return { ok: false, error: '조정 값은 유효한 숫자여야 해요.' };
    }

    const reserved = this.getReservedCredits(trainId);
    const available = Math.max(0, train.credits - reserved);

    // Clamp single adjustment to ±10C, ±10pts (B-2) and protect active escrows
    let actualCreditDelta = Math.max(
      -MAX_TEACHER_CREDIT_DELTA,
      Math.min(MAX_TEACHER_CREDIT_DELTA, Math.trunc(creditDelta)),
    );
    if (actualCreditDelta < 0 && Math.abs(actualCreditDelta) > available) {
      actualCreditDelta = -available;
    }

    const actualScoreDelta = Math.max(
      -MAX_TEACHER_SCORE_DELTA,
      Math.min(MAX_TEACHER_SCORE_DELTA, Math.trunc(scoreDelta)),
    );
    train.credits += actualCreditDelta;
    train.score = Math.max(0, train.score + actualScoreDelta);
    train.teacherScoreAdjustment += actualScoreDelta;

    const prev = this.roundTeacherDeltas.get(trainId) ?? { credit: 0, score: 0 };
    this.roundTeacherDeltas.set(trainId, {
      credit: prev.credit + actualCreditDelta,
      score: prev.score + actualScoreDelta,
    });

    const cleanReason =
      (typeof reason === 'string' ? reason.trim().slice(0, 80) : '') ||
      (actualScoreDelta < 0 ? '교사 벌점/조정' : '교사 보너스 부여');
    this.adjustmentLogs.unshift({
      id: this.nextId('adj'),
      timestamp: Date.now(),
      round: this.round,
      trainId,
      trainLabel: `${train.numberLabel}호 (${train.displayName})`,
      creditDelta: actualCreditDelta,
      scoreDelta: actualScoreDelta,
      reason: cleanReason,
    });

    return {
      ok: true,
      notice: `${train.numberLabel}호 조정 완료 (크레딧 ${actualCreditDelta >= 0 ? '+' : ''}${actualCreditDelta}C, 점수 ${actualScoreDelta >= 0 ? '+' : ''}${actualScoreDelta}점)`,
    };
  }

  // =========================================================================
  // PHASE 1: QUIZ (up to 3 questions, solo 1/2/3 & pair combined 2/4/5-6)
  // =========================================================================

  public getTrainQuizTier(train: AuthoritativeTrain): {
    teamCorrect: number;
    tier: 0 | 1 | 2 | 3;
    isPair: boolean;
  } {
    const isPair = train.memberPlayerIds.length >= 2;
    let teamCorrect = 0;
    for (const pid of train.memberPlayerIds) {
      const attempts = train.quiz.attemptsByPlayerId[pid] ?? [];
      teamCorrect += attempts.filter((a) => a.correct).length;
    }
    let tier: 0 | 1 | 2 | 3 = 0;
    if (isPair) {
      if (teamCorrect >= 5) tier = 3;
      else if (teamCorrect >= 4) tier = 2;
      else if (teamCorrect >= 2) tier = 1;
    } else {
      if (teamCorrect >= 3) tier = 3;
      else if (teamCorrect >= 2) tier = 2;
      else if (teamCorrect >= 1) tier = 1;
    }
    return { teamCorrect, tier, isPair };
  }

  public submitQuizAnswer(
    playerId: string,
    questionId: string,
    submitted: string,
    actionId?: string,
  ): EngineActionResult & { correct?: boolean; explanation?: string; correctAnswer?: string } {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'QUIZ') return { ok: false, error: '퀴즈 시간이 아니에요.' };
    if (typeof questionId !== 'string' || typeof submitted !== 'string') {
      return { ok: false, error: '올바른 답안 형식이 아니에요.' };
    }

    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const train = this.trains.get(trainId)!;

    const assigned = train.quiz.questionsByPlayerId[playerId] ?? [];
    const q = assigned.find((item) => item.id === questionId);
    if (!q) return { ok: false, error: '할당된 문항이 아니에요.' };

    const attempts = train.quiz.attemptsByPlayerId[playerId] ?? [];
    if (attempts.some((a) => a.questionId === questionId)) {
      return { ok: false, error: '이미 제출한 문항이에요.' };
    }

    const cleanSubmitted = submitted.slice(0, 120);
    const correct = gradeAnswer(q, cleanSubmitted);
    attempts.push({
      questionId: q.id,
      submitted: cleanSubmitted,
      correct,
      correctAnswer: q.answer,
      explanation: q.explanation,
    });
    train.quiz.attemptsByPlayerId[playerId] = attempts;
    if (correct) {
      train.stats = train.stats ?? emptyTrainStats();
      train.stats.quizCorrect += 1;
    }

    // Record global classroom mistake statistics for post-game review
    const stat = this.questionStats.get(q.id) ?? { question: q, attempts: 0, wrongCount: 0 };
    stat.attempts += 1;
    if (!correct) stat.wrongCount += 1;
    this.questionStats.set(q.id, stat);

    return {
      ok: true,
      correct,
      correctAnswer: q.answer,
      explanation: q.explanation,
    };
  }

  /** 물음표 상자 도전 문제 제출. 열차당 한 번, 퀴즈 단계에서만. */
  public submitBonusQuiz(
    playerId: string,
    submitted: string,
    actionId?: string,
  ): EngineActionResult & { correct?: boolean; correctAnswer?: string; explanation?: string } {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'QUIZ') return { ok: false, error: '도전 문제는 퀴즈 시간에만 풀 수 있어요.' };
    if (typeof submitted !== 'string') return { ok: false, error: '올바른 답안 형식이 아니에요.' };
    const trainId = this.playerToTrainId.get(playerId);
    const train = trainId ? this.trains.get(trainId) : undefined;
    const bq = train?.bonusQuiz;
    if (!train || !bq || bq.round !== this.round) return { ok: false, error: '풀 수 있는 도전 문제가 없어요.' };
    if (bq.answered) return { ok: false, error: '이미 도전 문제를 풀었어요.' };

    const correct = gradeAnswer(bq.question, submitted.slice(0, 120));
    bq.answered = true;
    bq.correct = correct;
    if (correct) {
      train.credits += BONUS_QUIZ_CREDITS;
      train.score += BONUS_QUIZ_POINTS;
      train.stats = train.stats ?? emptyTrainStats();
      train.stats.quizCorrect += 1;
    }
    return {
      ok: true,
      correct,
      correctAnswer: bq.question.answer,
      explanation: bq.question.explanation,
      notice: correct
        ? `도전 문제 정답! +${BONUS_QUIZ_CREDITS}C, +${BONUS_QUIZ_POINTS}점`
        : '아쉽게 틀렸어요. 다음 상자를 노려 보세요!',
    };
  }

  /**
   * 학생 폰 숨은 동전(이스터에그). 열차 번호판을 7번 두드리면 부른다.
   * 열차당 한 번만 +1C. 그 뒤로는 장난스러운 반응만 돌려준다.
   */
  public secretTap(playerId: string): EngineActionResult & { found?: boolean } {
    if (this.phase === 'LOBBY' || this.phase === 'DEBRIEF' || this.isPractice) {
      return { ok: true, found: false, notice: SECRET_TAP_REACTIONS[0] };
    }
    const trainId = this.playerToTrainId.get(playerId);
    const train = trainId ? this.trains.get(trainId) : undefined;
    if (!train) return { ok: false, error: '배정된 열차가 없어요.' };
    if (!train.secretCoinFound) {
      train.secretCoinFound = true;
      train.credits += SECRET_COIN_CREDITS;
      return {
        ok: true,
        found: true,
        notice: `기관실 바닥에서 숨은 동전을 찾았어요! +${SECRET_COIN_CREDITS}C (다른 열차에는 비밀)`,
      };
    }
    const reaction = SECRET_TAP_REACTIONS[Math.floor(Math.random() * SECRET_TAP_REACTIONS.length)];
    return { ok: true, found: false, notice: reaction };
  }

  public chooseQuizReward(
    playerId: string,
    choice: 'preview' | 'credit' | 'both' | 'two_credits',
  ): EngineActionResult {
    if (this.phase !== 'QUIZ') return { ok: false, error: '퀴즈 단계에서만 보상을 선택할 수 있어요.' };
    if (typeof choice !== 'string') return { ok: false, error: '올바른 보상 선택이 아니에요.' };
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '열차를 찾을 수 없어요.' };
    const train = this.trains.get(trainId)!;
    const { tier } = this.getTrainQuizTier(train);

    if (tier === 0) return { ok: false, error: '보상을 받으려면 정답 티어를 달성해야 해요.' };
    if (tier === 1 && choice !== 'preview' && choice !== 'credit') {
      return { ok: false, error: '1단계에서는 다음 배송지 미리보기 또는 1C 중 하나를 고를 수 있어요.' };
    }
    if (tier >= 2 && choice !== 'both' && choice !== 'two_credits') {
      return { ok: false, error: '2단계 이상에서는 [미리보기 + 1C] 또는 [2C]를 고를 수 있어요.' };
    }

    train.quiz.rewardChoice = choice;
    return { ok: true, notice: '퀴즈 보상 선택 완료!' };
  }

  private finalizeQuizRewards(): void {
    const isFinalRound = this.round >= this.totalRounds;
    for (const train of this.trains.values()) {
      if (train.quiz.rewardApplied) continue;
      train.quiz.rewardApplied = true;
      const { tier } = this.getTrainQuizTier(train);
      if (tier === 0) continue;

      if (tier === 1) {
        if (isFinalRound || train.quiz.rewardChoice === 'credit') {
          train.credits += 1;
        } else {
          // Default to preview on non-final rounds unless credit chosen
          train.nextDeliveryPreviewUnlocked = true;
        }
      } else {
        // Tier 2 or Tier 3
        if (isFinalRound || train.quiz.rewardChoice === 'two_credits') {
          train.credits += 2;
        } else {
          train.nextDeliveryPreviewUnlocked = true;
          train.credits += 1;
        }
        if (tier === 3) {
          // R-7 #1: If train already holds a priority boost token, convert the duplicate reward into +1C!
          if (train.hasPriorityBoost) {
            train.credits += 1;
          } else {
            train.hasPriorityBoost = true;
          }
        }
      }
    }
  }

  // =========================================================================
  // ROLE PERMISSIONS & ESCROW HELPERS
  // =========================================================================

  public getPlayerRole(
    playerId: string,
    nowMs = Date.now(),
  ): {
    role: TrainRole;
    canEditRouteAndBuild: boolean;
    canEditOffersAndPass: boolean;
    partnerConnected: boolean;
    takeoverAllowed: boolean;
    partnerTakeoverCountdownSec: number | null;
  } {
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) {
      return {
        role: 'solo',
        canEditRouteAndBuild: false,
        canEditOffersAndPass: false,
        partnerConnected: true,
        takeoverAllowed: false,
        partnerTakeoverCountdownSec: null,
      };
    }
    const train = this.trains.get(trainId)!;
    if (train.memberPlayerIds.length <= 1) {
      return {
        role: 'solo',
        canEditRouteAndBuild: true,
        canEditOffersAndPass: true,
        partnerConnected: true,
        takeoverAllowed: false,
        partnerTakeoverCountdownSec: null,
      };
    }

    const partnerId = train.memberPlayerIds.find((id) => id !== playerId);
    const partner = partnerId ? this.participants.get(partnerId) : undefined;
    const partnerConnected = partner ? partner.connected : false;
    const manualTakeover = this.partnerTakeoverByTrain.get(trainId) ?? false;

    // U-7: Require 15s continuous disconnect before enabling automatic partner takeover
    let offlineTakeoverReady = false;
    let countdownSec: number | null = null;
    if (!partnerConnected) {
      if (!partner || partner.kicked) {
        offlineTakeoverReady = true;
      } else if (typeof partner.disconnectedAt === 'number') {
        const elapsed = Math.max(0, nowMs - partner.disconnectedAt);
        if (elapsed >= OFFLINE_TAKEOVER_GRACE_MS) {
          offlineTakeoverReady = true;
        } else {
          countdownSec = Math.ceil((OFFLINE_TAKEOVER_GRACE_MS - elapsed) / 1000);
        }
      } else {
        offlineTakeoverReady = true;
      }
    }

    const takeoverAllowed = manualTakeover || offlineTakeoverReady;
    const isDriver = train.driverPlayerId === playerId;
    return {
      role: isDriver ? 'driver' : 'stationmaster',
      canEditRouteAndBuild: isDriver || takeoverAllowed,
      canEditOffersAndPass: !isDriver || takeoverAllowed,
      partnerConnected,
      takeoverAllowed,
      partnerTakeoverCountdownSec: manualTakeover ? null : countdownSec,
    };
  }

  public getReservedCredits(trainId: string): number {
    let reserved = 0;
    for (const offer of this.offers.values()) {
      if (offer.round !== this.round || offer.status !== 'agreed') continue;
      if (offer.buyerTrainId === trainId && offer.price > 0) {
        reserved += offer.price;
      }
    }
    return reserved;
  }

  public getActivePaidEscrowCount(trainId: string): number {
    let count = 0;
    for (const offer of this.offers.values()) {
      if (offer.round !== this.round || offer.status !== 'agreed') continue;
      if (offer.buyerTrainId === trainId && offer.price > 0) {
        count += 1;
      }
    }
    return count;
  }

  public getAvailableCredits(trainId: string): number {
    const train = this.trains.get(trainId);
    if (!train) return 0;
    return Math.max(0, train.credits - this.getReservedCredits(trainId));
  }

  private getActiveOfferBetween(a: string, b: string): PrivateOffer | undefined {
    const key = unorderedPairKey(a, b);
    for (const o of this.offers.values()) {
      if (o.round !== this.round) continue;
      if (o.status !== 'pending' && o.status !== 'agreed') continue;
      if (unorderedPairKey(o.proposerTrainId, o.counterpartyTrainId) === key) {
        return o;
      }
    }
    return undefined;
  }

  // =========================================================================
  // PHASE 2 & 3: PUBLIC POSTINGS, 1:1 OFFERS, BUILD, ROUTE, FINAL PASS
  // =========================================================================

  public upsertPublicPosting(
    playerId: string,
    edgeId: string,
    intent: 'buy' | 'sell',
    price: number,
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE') {
      return { ok: false, error: '협상 단계에서만 공개 요청을 올릴 수 있어요.' };
    }
    if (intent !== 'buy' && intent !== 'sell') {
      return { ok: false, error: '올바른 공개 요청 유형이 아니에요.' };
    }
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      return { ok: false, error: '가격은 유효한 숫자여야 해요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditOffersAndPass) {
      return { ok: false, error: '이번 라운드는 역장(협상 담당)이 공개 요청을 올릴 수 있어요.' };
    }
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const edge = typeof edgeId === 'string' ? this.map.edges[edgeId] : undefined;
    if (!edge || edge.kind !== 'private' || !edge.ownerTrainId) {
      return { ok: false, error: '개인 선로(통행표 필요 구간)에만 공개 요청을 걸 수 있어요.' };
    }

    const clampedPrice = Math.max(0, Math.min(MAX_OFFER_PRICE, Math.trunc(price)));
    if (intent === 'sell' && edge.ownerTrainId !== trainId) {
      return { ok: false, error: '판매 공개 요청은 내 소유 선로에만 올릴 수 있어요.' };
    }
    if (intent === 'buy' && edge.ownerTrainId === trainId) {
      return { ok: false, error: '내 선로는 무료로 지날 수 있어요.' };
    }
    if (intent === 'buy' && this.getAvailableCredits(trainId) < clampedPrice) {
      return { ok: false, error: '사용 가능 크레딧이 부족해요.' };
    }

    // 1 editable public posting per train per round
    for (const [id, p] of this.publicPostings.entries()) {
      if (p.requesterTrainId === trainId) {
        this.publicPostings.delete(id);
      }
    }

    const posting: PublicPosting = {
      id: this.nextId('pub'),
      round: this.round,
      edgeId,
      requesterTrainId: trainId,
      intent,
      price: clampedPrice,
      createdAt: Date.now(),
    };
    this.publicPostings.set(posting.id, posting);
    return { ok: true, notice: '전광판에 공개 요청을 걸었어요!' };
  }

  public removePublicPosting(playerId: string): EngineActionResult {
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '열차를 찾을 수 없어요.' };
    for (const [id, p] of this.publicPostings.entries()) {
      if (p.requesterTrainId === trainId) {
        this.publicPostings.delete(id);
      }
    }
    return { ok: true, notice: '공개 요청을 내렸어요.' };
  }

  /**
   * One-tap `[XC 조건에 동의]` on a public posting (v1.4 UX: clearly reserves escrow & reminds
   * that the actual pass ticket is revealed only at deadline).
   */
  public agreeToPublicPosting(
    playerId: string,
    postingId: string,
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '거래 동의가 가능한 단계가 아니에요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditOffersAndPass) {
      return { ok: false, error: '이번 라운드는 역장(협상 담당)이 조건에 동의할 수 있어요.' };
    }
    const myTrainId = this.playerToTrainId.get(playerId);
    if (!myTrainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const posting = typeof postingId === 'string' ? this.publicPostings.get(postingId) : undefined;
    if (!posting || posting.round !== this.round) {
      return { ok: false, error: '해당 공개 요청을 찾을 수 없어요.' };
    }
    if (posting.requesterTrainId === myTrainId) {
      return { ok: false, error: '내가 올린 공개 요청에는 직접 동의할 수 없어요.' };
    }
    const edge = this.map.edges[posting.edgeId];
    if (!edge || !edge.ownerTrainId) {
      return { ok: false, error: '유효하지 않은 선로예요.' };
    }

    let sellerTrainId: string;
    let buyerTrainId: string;

    if (posting.intent === 'buy') {
      // Requester wants to buy passage across edge.ownerTrainId -> ONLY the owner can agree!
      if (edge.ownerTrainId !== myTrainId) {
        return { ok: false, error: '이 선로의 소유자만 이 요청에 동의할 수 있어요.' };
      }
      sellerTrainId = myTrainId;
      buyerTrainId = posting.requesterTrainId;
    } else {
      // Owner advertised passage for sale -> any other train can agree to buy!
      sellerTrainId = posting.requesterTrainId;
      buyerTrainId = myTrainId;
    }

    // Check 1 active offer per pair rule
    const existing = this.getActiveOfferBetween(sellerTrainId, buyerTrainId);
    if (existing) {
      return { ok: false, error: '이미 두 열차 사이에 진행 중인 거래 조건이 있어요. 먼저 철회하거나 수정해 주세요.' };
    }

    // Check buyer escrow balance and 3-escrow cap
    if (posting.price > 0) {
      if (this.getActivePaidEscrowCount(buyerTrainId) >= MAX_ACTIVE_PAID_ESCROWS) {
        return { ok: false, error: `유상 예약은 라운드당 최대 ${MAX_ACTIVE_PAID_ESCROWS}건까지만 가능해요.` };
      }
      if (this.getAvailableCredits(buyerTrainId) < posting.price) {
        return { ok: false, error: '구매자의 사용 가능 크레딧이 부족해 조건에 동의할 수 없어요.' };
      }
    }

    const offer: PrivateOffer = {
      id: this.nextId('off'),
      round: this.round,
      type: 'paid_pass',
      proposerTrainId: posting.requesterTrainId,
      counterpartyTrainId: myTrainId,
      sellerTrainId,
      buyerTrainId,
      price: posting.price,
      edgeHintId: posting.edgeId,
      status: 'agreed',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fromPublicPostingId: posting.id,
    };
    this.offers.set(offer.id, offer);

    return {
      ok: true,
      notice:
        posting.price > 0
          ? `${posting.price}C 예약 완료 · 통행표는 마감 때 공개돼요`
          : '0C 조건 동의 완료 · 통행표는 마감 때 공개돼요',
    };
  }

  public createPrivateOffer(
    playerId: string,
    payload: {
      targetTrainId: string;
      type: OfferType;
      roleAsSeller: boolean;
      price: number;
      edgeHintId?: string;
    },
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '지금은 개별 제안을 보낼 수 없어요.' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: '제안 형식이 올바르지 않아요.' };
    }
    if (!VALID_OFFER_TYPES.has(payload.type)) {
      return { ok: false, error: '올바른 거래 유형이 아니에요.' };
    }
    if (payload.type !== 'mutual_swap' && (typeof payload.price !== 'number' || !Number.isFinite(payload.price))) {
      return { ok: false, error: '가격은 유효한 숫자여야 해요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditOffersAndPass) {
      return { ok: false, error: '이번 라운드는 역장(협상 담당)이 개별 제안을 보낼 수 있어요.' };
    }

    const myTrainId = this.playerToTrainId.get(playerId);
    if (!myTrainId) return { ok: false, error: '배정된 열차가 없어요.' };
    if (
      typeof payload.targetTrainId !== 'string' ||
      payload.targetTrainId === myTrainId ||
      !this.trains.has(payload.targetTrainId)
    ) {
      return { ok: false, error: '올바른 거래 상대를 선택해 주세요.' };
    }

    const existing = this.getActiveOfferBetween(myTrainId, payload.targetTrainId);
    if (existing) {
      return { ok: false, error: '이 상대와 이미 진행 중인 제안/합의가 있어요. 기존 항목을 철회하거나 거절한 뒤 다시 제안해 주세요.' };
    }

    const price =
      payload.type === 'mutual_swap'
        ? 0
        : Math.max(0, Math.min(MAX_OFFER_PRICE, Math.trunc(payload.price)));

    const roleAsSeller = Boolean(payload.roleAsSeller);
    const sellerTrainId = roleAsSeller ? myTrainId : payload.targetTrainId;
    const buyerTrainId = roleAsSeller ? payload.targetTrainId : myTrainId;

    // Validate proposer's own wallet if proposer is the buyer
    if (buyerTrainId === myTrainId && price > 0) {
      if (this.getActivePaidEscrowCount(myTrainId) >= MAX_ACTIVE_PAID_ESCROWS) {
        return { ok: false, error: `동시 유상 예약은 최대 ${MAX_ACTIVE_PAID_ESCROWS}건까지예요.` };
      }
      if (this.getAvailableCredits(myTrainId) < price) {
        return { ok: false, error: '사용 가능 크레딧이 부족해요.' };
      }
    }

    const offer: PrivateOffer = {
      id: this.nextId('off'),
      round: this.round,
      type: payload.type,
      proposerTrainId: myTrainId,
      counterpartyTrainId: payload.targetTrainId,
      sellerTrainId,
      buyerTrainId,
      price,
      edgeHintId:
        typeof payload.edgeHintId === 'string' && this.map.edges[payload.edgeHintId]
          ? payload.edgeHintId
          : undefined,
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.offers.set(offer.id, offer);
    return { ok: true, notice: '개별 제안을 보냈어요!' };
  }

  public respondToOffer(
    playerId: string,
    offerId: string,
    decision: 'accept' | 'reject' | 'withdraw' | 'counter',
    counterPrice?: number,
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '거래 응답 가능 시간이 지났어요.' };
    }
    if (typeof decision !== 'string' || !VALID_OFFER_DECISIONS.has(decision)) {
      return { ok: false, error: '올바른 거래 응답 값이 아니에요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditOffersAndPass) {
      return { ok: false, error: '이번 라운드는 역장(협상 담당)이 응답할 수 있어요.' };
    }

    const myTrainId = this.playerToTrainId.get(playerId);
    if (!myTrainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const offer = typeof offerId === 'string' ? this.offers.get(offerId) : undefined;
    if (!offer || offer.round !== this.round) {
      return { ok: false, error: '제안을 찾을 수 없어요.' };
    }
    const isParty =
      offer.proposerTrainId === myTrainId || offer.counterpartyTrainId === myTrainId;
    if (!isParty) return { ok: false, error: '당사자만 응답할 수 있어요.' };

    if (decision === 'withdraw') {
      if (offer.status !== 'pending' && offer.status !== 'agreed') {
        return { ok: false, error: '이미 종료된 조건이에요.' };
      }
      offer.status = 'withdrawn';
      offer.updatedAt = Date.now();
      // Clear pass selection if either side had selected this withdrawn offer
      for (const tid of [offer.proposerTrainId, offer.counterpartyTrainId]) {
        const t = this.trains.get(tid);
        if (t && t.draft.selectedPassOfferId === offer.id) {
          t.draft.selectedPassOfferId = null;
        }
      }
      return { ok: true, notice: '거래 조건을 철회했어요. 예약금이 풀렸어요.' };
    }

    if (offer.status !== 'pending') {
      return { ok: false, error: '대기 중인 제안에만 응답할 수 있어요.' };
    }
    if (offer.counterpartyTrainId !== myTrainId) {
      return { ok: false, error: '상대방의 응답을 기다리는 중이에요.' };
    }

    if (decision === 'reject') {
      offer.status = 'rejected';
      offer.updatedAt = Date.now();
      return { ok: true, notice: '제안을 거절했어요.' };
    }

    if (decision === 'counter') {
      if (counterPrice !== undefined && (typeof counterPrice !== 'number' || !Number.isFinite(counterPrice))) {
        return { ok: false, error: '역제안 가격은 유효한 숫자여야 해요.' };
      }
      const nextPrice = Math.max(0, Math.min(MAX_OFFER_PRICE, Math.trunc(counterPrice ?? offer.price)));
      offer.status = 'countered';
      offer.updatedAt = Date.now();
      const counterOffer: PrivateOffer = {
        id: this.nextId('off'),
        round: this.round,
        type: offer.type === 'mutual_swap' && nextPrice > 0 ? 'swap_with_diff' : offer.type,
        proposerTrainId: myTrainId,
        counterpartyTrainId: offer.proposerTrainId,
        sellerTrainId: offer.sellerTrainId,
        buyerTrainId: offer.buyerTrainId,
        price: nextPrice,
        edgeHintId: offer.edgeHintId,
        status: 'pending',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.offers.set(counterOffer.id, counterOffer);
      return { ok: true, notice: `${nextPrice}C로 가격 역제안을 보냈어요!` };
    }

    // Explicit decision === 'accept' check (B-2)
    if (decision !== 'accept') {
      return { ok: false, error: '올바른 거래 응답 값이 아니에요.' };
    }
    if (offer.price > 0) {
      if (this.getActivePaidEscrowCount(offer.buyerTrainId) >= MAX_ACTIVE_PAID_ESCROWS) {
        return { ok: false, error: `구매자의 동시 유상 예약 한도(${MAX_ACTIVE_PAID_ESCROWS}건)를 초과했어요.` };
      }
      if (this.getAvailableCredits(offer.buyerTrainId) < offer.price) {
        return { ok: false, error: '구매자의 사용 가능 크레딧이 부족해 동의할 수 없어요.' };
      }
    }

    offer.status = 'agreed';
    offer.updatedAt = Date.now();
    return {
      ok: true,
      notice:
        offer.price > 0
          ? `${offer.price}C 예약 완료 · 통행표는 마감 때 공개돼요`
          : '맞교환 조건 동의 완료 · 통행표는 마감 때 공개돼요',
    };
  }

  public setBuildChoice(
    playerId: string,
    choice: BuildChoice,
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '지금은 선로 건설/정비를 바꿀 수 없어요.' };
    }
    if (!choice || typeof choice !== 'object') {
      return { ok: false, error: '선로 건설/정비 선택 형식이 올바르지 않아요.' };
    }
    if (choice.kind !== 'none' && choice.kind !== 'maintenance' && choice.kind !== 'build') {
      return { ok: false, error: '올바른 선로 행동 유형이 아니에요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditRouteAndBuild) {
      return { ok: false, error: '이번 라운드는 기관사(경로·건설 담당)가 선택할 수 있어요.' };
    }
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const train = this.trains.get(trainId)!;

    let normalizedChoice: BuildChoice;
    if (choice.kind === 'build') {
      if (typeof choice.edgeId !== 'string' || !choice.edgeId) {
        return { ok: false, error: '건설할 선로 구간을 지정해 주세요.' };
      }
      const buildable = getBuildableCandidateEdges(this.map, train.stationId, 3);
      if (!buildable.some((e) => e.id === choice.edgeId)) {
        return { ok: false, error: '현재 열차에서 3구간 이내의 건설 후보지만 예약할 수 있어요.' };
      }
      const useBoost = Boolean(choice.usePriorityBoost);
      if (useBoost && !train.hasPriorityBoost) {
        return { ok: false, error: '건설 우선권 부스트 토큰이 없어요.' };
      }
      normalizedChoice = { kind: 'build', edgeId: choice.edgeId, usePriorityBoost: useBoost };
    } else if (choice.kind === 'maintenance') {
      normalizedChoice = { kind: 'maintenance' };
    } else {
      normalizedChoice = { kind: 'none' };
    }

    train.draft.buildChoice = normalizedChoice;
    return {
      ok: true,
      notice:
        normalizedChoice.kind === 'maintenance'
          ? '정비 (+1C) 선택 완료'
          : normalizedChoice.kind === 'build'
            ? '선로 건설 예약 완료'
            : '선로 행동 보류',
    };
  }

  public setRouteDraft(
    playerId: string,
    routeEdgeIds: string[],
    lock = false,
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '지금은 경로를 수정할 수 없어요.' };
    }
    if (!Array.isArray(routeEdgeIds) || !routeEdgeIds.every((id) => typeof id === 'string')) {
      return { ok: false, error: '올바른 경로 형식이 아니에요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditRouteAndBuild) {
      return { ok: false, error: '이번 라운드는 기관사(경로·건설 담당)가 경로를 확정할 수 있어요.' };
    }
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const train = this.trains.get(trainId)!;

    if (routeEdgeIds.length > MAX_ROUTE_STEPS) {
      return { ok: false, error: `열차는 한 라운드에 최대 ${MAX_ROUTE_STEPS}구간까지 이동할 수 있어요.` };
    }

    // Validate adjacency chain starting from train.stationId
    let curr = train.stationId;
    for (const eid of routeEdgeIds) {
      const edge = this.map.edges[eid];
      if (!edge || (edge.from !== curr && edge.to !== curr)) {
        return { ok: false, error: '현재 열차 위치에서 인접하게 이어진 구간만 선택할 수 있어요.' };
      }
      curr = getOtherStation(edge, curr);
    }

    train.draft.routeEdgeIds = [...routeEdgeIds];
    train.draft.routeLocked = Boolean(lock);
    return { ok: true, notice: lock ? '운행 경로를 확정했어요!' : '운행 경로를 업데이트했어요.' };
  }

  public setFinalPassChoice(
    playerId: string,
    payload: { offerId?: string | null; freePassTrainId?: string | null; lock?: boolean },
    actionId?: string,
  ): EngineActionResult {
    if (this.checkIdempotency(actionId)) return { ok: true, duplicate: true };
    if (this.phase !== 'NEGOTIATE' && this.phase !== 'FINALIZE') {
      return { ok: false, error: '지금은 통행표 선택을 바꿀 수 없어요.' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: '통행표 선택 형식이 올바르지 않아요.' };
    }
    const perm = this.getPlayerRole(playerId);
    if (!perm.canEditOffersAndPass) {
      return { ok: false, error: '이번 라운드는 역장(협상·통행표 담당)이 최종 통행표를 정할 수 있어요.' };
    }
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '배정된 열차가 없어요.' };
    const train = this.trains.get(trainId)!;

    if (typeof payload.offerId === 'string' && payload.offerId) {
      const offer = this.offers.get(payload.offerId);
      if (!offer || offer.round !== this.round || offer.status !== 'agreed') {
        return { ok: false, error: '양쪽이 동의한 조건표만 최종 통행표로 고를 수 있어요.' };
      }
      const canGrantFromOffer =
        offer.type === 'paid_pass'
          ? offer.sellerTrainId === trainId
          : offer.proposerTrainId === trainId || offer.counterpartyTrainId === trainId;
      if (!canGrantFromOffer) {
        return { ok: false, error: '내가 통행표를 발행하는 조건이 아니에요.' };
      }
      train.draft.selectedPassOfferId = offer.id;
      train.draft.selectedFreePassTrainId = null;
    } else if (typeof payload.freePassTrainId === 'string' && payload.freePassTrainId) {
      if (payload.freePassTrainId === trainId || !this.trains.has(payload.freePassTrainId)) {
        return { ok: false, error: '올바른 대상 열차를 골라 주세요.' };
      }
      train.draft.selectedPassOfferId = null;
      train.draft.selectedFreePassTrainId = payload.freePassTrainId;
    } else {
      train.draft.selectedPassOfferId = null;
      train.draft.selectedFreePassTrainId = null;
    }

    if (payload.lock !== undefined) {
      train.draft.passLocked = Boolean(payload.lock);
    }
    return { ok: true, notice: '최종 통행표 선택이 저장되었어요.' };
  }

  public sendPartnerNote(playerId: string, note: string): EngineActionResult {
    const trainId = this.playerToTrainId.get(playerId);
    if (!trainId) return { ok: false, error: '열차를 찾을 수 없어요.' };
    const train = this.trains.get(trainId)!;
    train.draft.partnerNote = typeof note === 'string' ? note.trim().slice(0, 60) : '';
    return { ok: true };
  }

  // =========================================================================
  // PHASE 4: ATOMIC SNAPSHOT 5-STEP RESOLUTION (Deterministic & Idempotent)
  // =========================================================================

  public resolveRound(): PublicResolutionSummary {
    const roundKey = `${this.isPractice ? 'P' : 'M'}_${this.round}`;
    if (this.lastResolvedRoundKey === roundKey && this.lastResolution) {
      return this.lastResolution;
    }
    this.lastResolvedRoundKey = roundKey;

    const publicEvents: PublicResolutionSummary['publicEvents'] = [];
    const constructedEdges: PublicResolutionSummary['constructedEdges'] = [];
    const newlySurroundedPlazas: PublicResolutionSummary['newlySurroundedPlazas'] = [];

    const maintenanceCreditsByTrain = new Map<string, number>();
    const buildSummaryByTrain = new Map<string, string>();
    const tollTransactionsByTrain = new Map<string, PrivateSettlementReceipt['tollTransactions']>();
    for (const tid of this.trains.keys()) {
      maintenanceCreditsByTrain.set(tid, 0);
      buildSummaryByTrain.set(tid, '선로 보류');
      tollTransactionsByTrain.set(tid, []);
    }

    // -----------------------------------------------------------------------
    // STEP 1: CONSTRUCTION (Boost -> Round Priority -> Contested losers get +1C)
    // -----------------------------------------------------------------------
    const claimsByEdge = new Map<string, Array<{ trainId: string; useBoost: boolean }>>();
    for (const train of this.trains.values()) {
      const bc = train.draft.buildChoice;
      if (bc.kind === 'maintenance') {
        maintenanceCreditsByTrain.set(train.id, 1);
        buildSummaryByTrain.set(train.id, '정비 선택 (+1C)');
      } else if (bc.kind === 'build') {
        const edge = this.map.edges[bc.edgeId];
        if (edge && edge.kind === 'candidate') {
          const list = claimsByEdge.get(bc.edgeId) ?? [];
          list.push({
            trainId: train.id,
            useBoost: bc.usePriorityBoost && train.hasPriorityBoost,
          });
          claimsByEdge.set(bc.edgeId, list);
        }
      }
    }

    const priorityRank = new Map<string, number>();
    this.priorityOrder.forEach((tid, idx) => priorityRank.set(tid, idx));

    for (const [edgeId, claimants] of claimsByEdge.entries()) {
      claimants.sort((a, b) => {
        if (a.useBoost !== b.useBoost) return a.useBoost ? -1 : 1;
        return (priorityRank.get(a.trainId) ?? 999) - (priorityRank.get(b.trainId) ?? 999);
      });

      const winner = claimants[0];
      const winnerTrain = this.trains.get(winner.trainId)!;
      const edge = this.map.edges[edgeId]!;

      edge.kind = 'private';
      edge.ownerTrainId = winner.trainId;
      edge.builtRound = this.round;
      winnerTrain.stats = winnerTrain.stats ?? emptyTrainStats();
      winnerTrain.stats.edgesBuilt += 1;
      if (winner.useBoost) {
        winnerTrain.hasPriorityBoost = false;
      }

      const edgeName = edge.bridgeName ?? `${this.map.stations[edge.from].code}-${this.map.stations[edge.to].code}`;
      buildSummaryByTrain.set(
        winner.trainId,
        `${edgeName} 선로 건설 완료${winner.useBoost ? ' (우선권 부스트 사용)' : ''}`,
      );

      const losers = claimants.slice(1);
      for (const loser of losers) {
        const lt = this.trains.get(loser.trainId)!;
        // Consume boost only if winner actually beat them or refund? Keep boost if lost to another boost so it feels fair!
        maintenanceCreditsByTrain.set(lt.id, (maintenanceCreditsByTrain.get(lt.id) ?? 0) + 1);
        buildSummaryByTrain.set(
          lt.id,
          `${edgeName} 경합 밀림 → 정비 전환 (+1C)`,
        );
      }

      constructedEdges.push({
        edgeId,
        winnerTrainId: winner.trainId,
        usedBoost: winner.useBoost,
        contestedByTrainIds: claimants.map((c) => c.trainId),
      });
      publicEvents.push({
        id: this.nextId('ev'),
        kind: 'build',
        trainId: winner.trainId,
        edgeId,
        text: `${winnerTrain.numberLabel}호 ${edgeName} 선로 개통`,
      });
    }

    // -----------------------------------------------------------------------
    // STEP 2: NEW PLAZA SURROUND CHECK (R1-4: next round free, R5: immediate!)
    // -----------------------------------------------------------------------
    const isFinalRound = this.round >= this.totalRounds;
    for (const plaza of this.map.plazas) {
      if (plaza.surroundedRound !== null) continue;
      const plazaEdges = plaza.edgeIds.map((id) => this.map.edges[id]).filter(Boolean);
      const allBuilt =
        plazaEdges.length === 4 && plazaEdges.every((e) => e.kind === 'public' || e.kind === 'private');
      if (!allBuilt) continue;

      const privateOwners = Array.from(
        new Set(
          plazaEdges
            .filter((e) => e.kind === 'private' && e.ownerTrainId)
            .map((e) => e.ownerTrainId!),
        ),
      );
      if (privateOwners.length < 2) continue;

      plaza.surroundedRound = this.round;
      plaza.participantTrainIds = privateOwners;
      plaza.freeActiveRound = isFinalRound ? this.round : this.round + 1;

      const badgeLabel: '다음 운행 무료' | '이번 운행 무료' = isFinalRound
        ? '이번 운행 무료'
        : '다음 운행 무료';

      newlySurroundedPlazas.push({
        plazaId: plaza.id,
        plazaName: plaza.name,
        participantTrainIds: privateOwners,
        badgeLabel,
      });

      const ownerLabels = privateOwners
        .map((oid) => `${this.trains.get(oid)?.numberLabel ?? '?'}호`)
        .join('·');
      publicEvents.push({
        id: this.nextId('ev'),
        kind: 'plaza',
        text: `${plaza.name} 포위 완성 (${ownerLabels} · ${badgeLabel})`,
      });
    }

    // Build lookup of edges that are FREE via Plaza surround for each train THIS round
    const plazaFreeEdgesForTrain = new Map<string, Set<string>>();
    for (const plaza of this.map.plazas) {
      if (plaza.freeActiveRound === this.round) {
        for (const pid of plaza.participantTrainIds) {
          const set = plazaFreeEdgesForTrain.get(pid) ?? new Set<string>();
          plaza.edgeIds.forEach((eid) => set.add(eid));
          plazaFreeEdgesForTrain.set(pid, set);
        }
      }
    }

    // -----------------------------------------------------------------------
    // STEP 3: SIMULTANEOUS PASS TICKET REVEAL (Atomic swaps & 1-pass cap)
    // -----------------------------------------------------------------------
    // Map: ownerTrainId -> { recipientTrainId, offerId | null, price }
    const validPassByOwner = new Map<
      string,
      { recipientTrainId: string; offer: PrivateOffer | null }
    >();
    // R-6: Track swap_with_diff offers where BOTH sides atomically issued passes -> diff settles regardless of traversal!
    const atomicSwapDiffOfferIds = new Set<string>();

    for (const train of this.trains.values()) {
      const offerId = train.draft.selectedPassOfferId;
      if (offerId) {
        const offer = this.offers.get(offerId);
        if (!offer || offer.round !== this.round || offer.status !== 'agreed') continue;

        if (offer.type === 'paid_pass') {
          if (offer.sellerTrainId === train.id) {
            validPassByOwner.set(train.id, {
              recipientTrainId: offer.buyerTrainId,
              offer,
            });
          }
        } else {
          // mutual_swap OR swap_with_diff: ATOMIC — BOTH sides MUST select this exact offerId!
          const otherId =
            offer.proposerTrainId === train.id
              ? offer.counterpartyTrainId
              : offer.proposerTrainId;
          const otherTrain = this.trains.get(otherId);
          if (otherTrain && otherTrain.draft.selectedPassOfferId === offer.id) {
            validPassByOwner.set(train.id, {
              recipientTrainId: otherId,
              offer,
            });
            if (offer.type === 'swap_with_diff' && offer.price > 0) {
              atomicSwapDiffOfferIds.add(offer.id);
            }
          }
        }
      } else if (train.draft.selectedFreePassTrainId) {
        const target = train.draft.selectedFreePassTrainId;
        if (this.trains.has(target) && target !== train.id) {
          validPassByOwner.set(train.id, {
            recipientTrainId: target,
            offer: null,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // STEP 4: TRAIN MOVEMENT (Max 3 edges, stop immediately on arrival or block)
    // -----------------------------------------------------------------------
    const movements: TrainMovementPublic[] = [];
    // Tracks which owners' NON-FREE passes each traveler actually used this round
    const usedPassOwnersByTraveler = new Map<string, Set<string>>();
    // Tracks which agreed offers were actually executed (buyer crossed seller's non-free private track OR atomic swap_with_diff issued both passes)
    const executedOfferIds = new Set<string>(atomicSwapDiffOfferIds);
    const deliveredByTrain = new Map<string, boolean>();
    const stoppedReasonByTrain = new Map<string, string | undefined>();
    const boxSummaryByTrain = new Map<string, string>();
    const openedBoxes: NonNullable<PublicResolutionSummary['openedBoxes']> = [];

    // 운행 순서 = 이번 라운드 건설 우선순위(매 라운드 돈다). 같은 상자에 두 열차가 닿으면 먼저 움직인 열차가 연다.
    const movementOrder = [
      ...this.priorityOrder.map((tid) => this.trains.get(tid)).filter((t): t is AuthoritativeTrain => Boolean(t)),
      ...Array.from(this.trains.values()).filter((t) => !this.priorityOrder.includes(t.id)),
    ];

    for (const train of movementOrder) {
      const startStationId = train.stationId;
      let boxHit: { boxId: string; stationId: string } | null = null;
      const stats = (train.stats = train.stats ?? emptyTrainStats());
      const noteStationVisit = (sid: string, viaEdge: RailEdge) => {
        if (viaEdge.isBridge) stats.bridgesCrossed += 1;
        const st = this.map.stations[sid];
        if (st?.name && !stats.landmarksVisited.includes(sid)) stats.landmarksVisited.push(sid);
        if (!boxHit) {
          const box = (this.map.mysteryBoxes ?? []).find((b) => b.stationId === sid);
          if (box) {
            boxHit = { boxId: box.id, stationId: sid };
            this.map.mysteryBoxes = (this.map.mysteryBoxes ?? []).filter((b) => b.id !== box.id);
          }
        }
      };
      let currStationId = startStationId;
      const steps: TrainEdgeTraversalPublic[] = [];
      const usedOwners = new Set<string>();
      const myFreePlazaEdges = plazaFreeEdgesForTrain.get(train.id) ?? new Set<string>();

      let delivered = false;
      let deliveredStationId: string | undefined;
      let stoppedReason: string | undefined;

      const planned = train.draft.routeEdgeIds.slice(0, MAX_ROUTE_STEPS);
      for (const eid of planned) {
        const edge = this.map.edges[eid];
        if (!edge || (edge.from !== currStationId && edge.to !== currStationId)) {
          stoppedReason = '연결되지 않은 경로로 운행 중단';
          break;
        }
        const nextStationId = getOtherStation(edge, currStationId);
        const edgeName =
          edge.bridgeName ??
          `${this.map.stations[edge.from].code}-${this.map.stations[edge.to].code}`;

        if (edge.kind === 'candidate') {
          steps.push({
            edgeId: eid,
            fromStationId: currStationId,
            toStationId: nextStationId,
            ownerTrainId: null,
            outcome: 'blocked',
            badgeText: `${train.numberLabel} ✕ 대기`,
          });
          stoppedReason = `${edgeName} 선로 미건설로 앞 역에서 대기`;
          publicEvents.push({
            id: this.nextId('ev'),
            kind: 'blocked',
            trainId: train.id,
            edgeId: eid,
            text: `${train.numberLabel}호 ${edgeName} 미개통 대기`,
          });
          break;
        }

        if (edge.kind === 'public') {
          steps.push({
            edgeId: eid,
            fromStationId: currStationId,
            toStationId: nextStationId,
            ownerTrainId: null,
            outcome: 'public_ok',
          });
          currStationId = nextStationId;
          noteStationVisit(currStationId, edge);
        } else if (edge.ownerTrainId === train.id) {
          steps.push({
            edgeId: eid,
            fromStationId: currStationId,
            toStationId: nextStationId,
            ownerTrainId: train.id,
            outcome: 'own_ok',
          });
          currStationId = nextStationId;
          noteStationVisit(currStationId, edge);
        } else if (myFreePlazaEdges.has(eid)) {
          // Plaza surround grants FREE passage -> does NOT bill paid pass or grant +1 contribution!
          steps.push({
            edgeId: eid,
            fromStationId: currStationId,
            toStationId: nextStationId,
            ownerTrainId: edge.ownerTrainId,
            outcome: 'plaza_free_ok',
            badgeText: `${train.numberLabel} ✓ 무료`,
          });
          currStationId = nextStationId;
          noteStationVisit(currStationId, edge);
          publicEvents.push({
            id: this.nextId('ev'),
            kind: 'pass',
            trainId: train.id,
            edgeId: eid,
            text: `${train.numberLabel}호 ${edgeName} 광장 무료 통과`,
          });
        } else {
          // Someone else's private rail (not free via Plaza) -> requires valid pass from owner!
          const ownerId = edge.ownerTrainId!;
          const passGrant = validPassByOwner.get(ownerId);
          if (passGrant && passGrant.recipientTrainId === train.id) {
            steps.push({
              edgeId: eid,
              fromStationId: currStationId,
              toStationId: nextStationId,
              ownerTrainId: ownerId,
              outcome: 'pass_ok',
              badgeText: `${train.numberLabel} ✓ 통과`,
            });
            currStationId = nextStationId;
          noteStationVisit(currStationId, edge);
            usedOwners.add(ownerId);
            if (passGrant.offer && passGrant.offer.buyerTrainId === train.id) {
              executedOfferIds.add(passGrant.offer.id);
            }
            // STRICT PUBLIC LOG: NEVER include private price!
            publicEvents.push({
              id: this.nextId('ev'),
              kind: 'pass',
              trainId: train.id,
              edgeId: eid,
              text: `${train.numberLabel}호 ${edgeName} 통과`,
            });
          } else {
            steps.push({
              edgeId: eid,
              fromStationId: currStationId,
              toStationId: nextStationId,
              ownerTrainId: ownerId,
              outcome: 'blocked',
              badgeText: `${train.numberLabel} ✕ 대기`,
            });
            const ownerLabel = this.trains.get(ownerId)?.numberLabel ?? '?';
            stoppedReason = `${edgeName}(${ownerLabel}호 소유) 통행표 미발급으로 앞 역에서 대기`;
            publicEvents.push({
              id: this.nextId('ev'),
              kind: 'blocked',
              trainId: train.id,
              edgeId: eid,
              text: `${train.numberLabel}호 ${edgeName} 대기`,
            });
            break;
          }
        }

        // Stop immediately on reaching current destination (max 1 delivery per round)
        if (currStationId === train.currentDelivery.destinationStationId) {
          delivered = true;
          deliveredStationId = currStationId;
          break;
        }
      }

      train.stationId = currStationId;
      usedPassOwnersByTraveler.set(train.id, usedOwners);
      deliveredByTrain.set(train.id, delivered);
      stoppedReasonByTrain.set(train.id, stoppedReason);

      if (delivered && deliveredStationId) {
        this.completeDelivery(train, deliveredStationId, Array.from(usedOwners)[0] ?? null, publicEvents);
      }

      // 물음표 상자: 이번 운행 중 처음 닿은 상자 하나를 연다.
      const hit = boxHit as { boxId: string; stationId: string } | null;
      if (hit) {
        const opened = this.openMysteryBox(train, hit.stationId, delivered, steps, publicEvents);
        stats.boxesOpened += 1;
        if (opened.delivered && !delivered) {
          delivered = true;
          deliveredStationId = train.stationId;
          deliveredByTrain.set(train.id, true);
        }
        boxSummaryByTrain.set(train.id, opened.summary);
        openedBoxes.push({
          boxId: hit.boxId,
          stationId: hit.stationId,
          trainId: train.id,
          effect: opened.effect,
          label: opened.label,
        });
      }

      movements.push({
        trainId: train.id,
        startStationId,
        endStationId: train.stationId,
        steps,
        delivered,
        deliveredStationId,
        stoppedReasonPublic: stoppedReason,
      });
    }

    // -----------------------------------------------------------------------
    // STEP 5: ESCROW SETTLEMENT & PASS CONTRIBUTION SCORING
    // -----------------------------------------------------------------------
    // A) Execute ONE-TIME toll transfers for executed paid offers; refund all other agreed offers!
    for (const offer of this.offers.values()) {
      if (offer.round !== this.round || offer.status !== 'agreed') continue;
      if (offer.price <= 0) continue;

      const buyer = this.trains.get(offer.buyerTrainId);
      const seller = this.trains.get(offer.sellerTrainId);
      if (!buyer || !seller) continue;

      const edgeLabel = offer.edgeHintId
        ? (this.map.edges[offer.edgeHintId]?.bridgeName ?? '개인 선로')
        : '개인 선로';

      if (executedOfferIds.has(offer.id)) {
        // Transfer strictly once (even if buyer crossed multiple edges of seller!)
        const transferAmt = Math.min(buyer.credits, offer.price);
        buyer.credits -= transferAmt;
        seller.credits += transferAmt;

        const isSwapDiff = offer.type === 'swap_with_diff';
        tollTransactionsByTrain.get(buyer.id)!.push({
          direction: 'paid',
          counterpartyTrainId: seller.id,
          counterpartyLabel: `${seller.numberLabel}호 (${seller.displayName})`,
          amount: transferAmt,
          reason: isSwapDiff ? '맞교환 차액 지급 (양측 통행표 발급 완료)' : `${edgeLabel} 통행료 지급`,
        });
        tollTransactionsByTrain.get(seller.id)!.push({
          direction: 'received',
          counterpartyTrainId: buyer.id,
          counterpartyLabel: `${buyer.numberLabel}호 (${buyer.displayName})`,
          amount: transferAmt,
          reason: isSwapDiff ? '맞교환 차액 수입 (양측 통행표 발급 완료)' : `${edgeLabel} 통행료 수입`,
        });
      } else {
        // Refund escrow (unused, betrayed, swap broken, or plaza made it free!)
        const sellerPass = validPassByOwner.get(seller.id);
        const reason =
          !sellerPass || sellerPass.recipientTrainId !== buyer.id
            ? '통행표 미발급/교환 불발 → 예약금 반환'
            : '유료 구간 미이용(또는 광장 무료 통행) → 예약금 반환';
        tollTransactionsByTrain.get(buyer.id)!.push({
          direction: 'refunded',
          counterpartyTrainId: seller.id,
          counterpartyLabel: `${seller.numberLabel}호 (${seller.displayName})`,
          amount: offer.price,
          reason,
        });
      }
      offer.status = 'expired';
    }
    // Expire any remaining pending offers
    for (const offer of this.offers.values()) {
      if (offer.round === this.round && offer.status === 'pending') {
        offer.status = 'expired';
      }
    }

    // B) Pass Contribution Scoring (+1pt max 1/round per owner;
    //    R-5: SKIP if the unordered pair {owner, traveler} exchanged/used a pass in EITHER direction
    //    within the recent 2 rounds — blocks both 2-player ping-pong AND 3-player reversing cartels!)
    const passContributionAwardedTrainIds: string[] = [];
    const passContributionPointsByOwner = new Map<string, number>();
    const passSkippedConsecutiveByOwner = new Map<string, boolean>();

    const usedPairsThisRound = new Set<string>();
    for (const [ownerId, grant] of validPassByOwner.entries()) {
      const travelerId = grant.recipientTrainId;
      const travelerUsedOwners = usedPassOwnersByTraveler.get(travelerId);
      if (!travelerUsedOwners || !travelerUsedOwners.has(ownerId)) {
        // Pass was issued, NOT actually traversed on a non-free edge -> 0 pts
        continue;
      }

      const traveler = this.trains.get(travelerId)!;
      const owner = this.trains.get(ownerId)!;
      const recentCutoff = this.round - 2;
      const travelerHistory = traveler.recentPassPartnerHistory ?? [];
      const ownerHistory = owner.recentPassPartnerHistory ?? [];
      const isRecentSamePartner =
        traveler.lastRoundUsedPassOwnerIds.includes(ownerId) ||
        owner.lastRoundUsedPassOwnerIds.includes(travelerId) ||
        travelerHistory.some((h) => h.partnerTrainId === ownerId && h.round >= recentCutoff) ||
        ownerHistory.some((h) => h.partnerTrainId === travelerId && h.round >= recentCutoff);

      usedPairsThisRound.add(unorderedPairKey(ownerId, travelerId));
      owner.stats = owner.stats ?? emptyTrainStats();
      owner.stats.passesGiven += 1;

      if (isRecentSamePartner) {
        // Price-agnostic recent-partner restriction: skip +1pt AND suppress +1pt FX!
        passSkippedConsecutiveByOwner.set(ownerId, true);
      } else {
        owner.score += 1;
        owner.passContributionsCount += 1;
        passContributionPointsByOwner.set(ownerId, 1);
        passContributionAwardedTrainIds.push(ownerId);
      }
    }

    // C) Update each train's consecutive & recent 2-round partner history
    const keepMinRound = this.round - 1;
    for (const train of this.trains.values()) {
      const usedThisRound = usedPassOwnersByTraveler.get(train.id) ?? new Set<string>();
      train.lastRoundUsedPassOwnerIds = Array.from(usedThisRound);
      const prevHist = (train.recentPassPartnerHistory ?? []).filter(
        (h) => h.round >= keepMinRound,
      );
      for (const pairKey of usedPairsThisRound) {
        const [a, b] = pairKey.split('::');
        if (a === train.id) {
          prevHist.push({ partnerTrainId: b, round: this.round });
        } else if (b === train.id) {
          prevHist.push({ partnerTrainId: a, round: this.round });
        }
      }
      train.recentPassPartnerHistory = prevHist;
    }

    // 비밀 미션 달성 확인(자기 폰에만 알림, 점수는 바로 반영)
    const missionPointsByTrain = new Map<string, number>();
    for (const train of this.trains.values()) {
      const m = train.secretMission;
      if (!m || m.completed) continue;
      m.progress = Math.min(m.target, missionProgress(train));
      if (m.progress >= m.target) {
        m.completed = true;
        m.completedRound = this.round;
        train.score += m.reward;
        missionPointsByTrain.set(train.id, m.reward);
      }
    }

    // 다음 라운드용 물음표 상자 보충
    if (this.settings.mysteryBoxes !== 'off' && this.round < this.totalRounds) {
      this.map.mysteryBoxes = refillMysteryBoxes(
        this.map,
        Array.from(this.trains.values()),
        this.settings.mysteryBoxes,
        this.round,
        this.rng,
        () => this.nextId('box'),
      );
    }

    // D) Credit maintenance payouts (available next round) & build private receipts
    for (const train of this.trains.values()) {
      const maint = maintenanceCreditsByTrain.get(train.id) ?? 0;
      train.credits += maint;

      const delivered = deliveredByTrain.get(train.id) ?? false;
      const stopReason = stoppedReasonByTrain.get(train.id);
      const mov = movements.find((m) => m.trainId === train.id);
      const stepsMoved = mov ? mov.steps.filter((s) => s.outcome !== 'blocked').length : 0;
      const tDelta = this.roundTeacherDeltas.get(train.id) ?? { credit: 0, score: 0 };

      train.lastReceipt = {
        round: this.round,
        trainId: train.id,
        buildSummary: buildSummaryByTrain.get(train.id) ?? '선로 보류',
        maintenanceCreditEarned: maint,
        movementSummary:
          stepsMoved > 0
            ? `${stepsMoved}구간 이동 → ${getStationLabel(this.map, train.stationId)}`
            : `${getStationLabel(this.map, train.stationId)} 대기`,
        stoppedReason: stopReason,
        delivered,
        deliveryPointsEarned: delivered ? 4 : 0,
        tollTransactions: tollTransactionsByTrain.get(train.id) ?? [],
        passContributionPoints: passContributionPointsByOwner.get(train.id) ?? 0,
        passContributionSkippedConsecutive: passSkippedConsecutiveByOwner.get(train.id) ?? false,
        teacherCreditDelta: tDelta.credit,
        teacherScoreDelta: tDelta.score,
        walletAfter: train.credits,
        scoreAfter: train.score,
        ...(boxSummaryByTrain.has(train.id) ? { boxSummary: boxSummaryByTrain.get(train.id) } : {}),
        ...(missionPointsByTrain.has(train.id)
          ? { secretMissionPoints: missionPointsByTrain.get(train.id) }
          : {}),
      };
    }

    this.lastResolution = {
      round: this.round,
      constructedEdges,
      newlySurroundedPlazas,
      movements,
      publicEvents,
      passContributionAwardedTrainIds,
      openedBoxes,
    };

    return this.lastResolution;
  }

  /** 배송 완료 처리: +4점, 다음 카드로 넘김. 운행과 순풍 상자가 같이 쓴다. */
  private completeDelivery(
    train: AuthoritativeTrain,
    stationId: string,
    lastUsedOwner: string | null,
    publicEvents: PublicResolutionSummary['publicEvents'],
  ): void {
    train.score += 4;
    train.deliveriesCompleted += 1;
    const destLabel = getStationLabel(this.map, stationId);
    publicEvents.push({
      id: this.nextId('ev'),
      kind: 'delivery',
      trainId: train.id,
      text: `${train.numberLabel}호 ${destLabel} 배송 완료 (+4점)`,
    });

    // Advance delivery card; prefer a different helpful owner on subsequent deliveries!
    train.currentDelivery = train.nextDelivery;
    train.nextDelivery = generateValidatedDeliveryCard(
      this.map,
      train.id,
      train.currentDelivery.destinationStationId,
      train.deliveriesCompleted + 2,
      new Set([stationId]),
      lastUsedOwner,
    );
    train.nextDeliveryPreviewUnlocked = false;
  }

  /**
   * 물음표 상자 열기. 결과는 공개 사건으로 알리고(가격 정보 없음), 영수증에 한 줄 남긴다.
   * 순풍·역풍은 공용 선로나 자기 선로로만 움직인다(남의 사유 선로는 통행표 없이 못 지나감).
   */
  private openMysteryBox(
    train: AuthoritativeTrain,
    stationId: string,
    deliveredThisRound: boolean,
    steps: TrainEdgeTraversalPublic[],
    publicEvents: PublicResolutionSummary['publicEvents'],
  ): { effect: MysteryBoxEffect; label: string; summary: string; delivered: boolean } {
    const isFinalRound = this.round >= this.totalRounds;
    const rolled = rollMysteryBox(this.rng);
    const { effect } = rolled;
    let { label } = rolled;
    let summary = label;
    let delivered = false;
    const stationLabel = getStationLabel(this.map, stationId);
    const canUse = (e: RailEdge) => e.kind === 'public' || e.ownerTrainId === train.id;

    switch (effect) {
      case 'dud':
        summary = '꽝! 상자 안에는 먼지뿐이었어요.';
        break;
      case 'credits':
        train.credits += BOX_CREDITS;
        summary = `상자에서 +${BOX_CREDITS}C를 찾았어요.`;
        break;
      case 'points':
        train.score += BOX_POINTS;
        summary = `보너스 +${BOX_POINTS}점!`;
        break;
      case 'quiz':
        if (isFinalRound) {
          train.score += BONUS_QUIZ_POINTS;
          label = `도전 문제 카드(마지막 라운드라 +${BONUS_QUIZ_POINTS}점)`;
          summary = `마지막 라운드라 도전 문제 대신 +${BONUS_QUIZ_POINTS}점을 받았어요.`;
        } else {
          train.pendingBonusQuiz = true;
          summary = `다음 퀴즈 시간에 도전 문제가 나와요. 맞히면 +${BONUS_QUIZ_CREDITS}C, +${BONUS_QUIZ_POINTS}점.`;
        }
        break;
      case 'tailwind': {
        if (deliveredThisRound) {
          train.credits += 1;
          label = '순풍(이미 배송 완료라 +1C)';
          summary = '순풍이 불었지만 이미 배송을 마쳐서 +1C로 바꿔 받았어요.';
          break;
        }
        const goal = train.currentDelivery.destinationStationId;
        const distToGoal = computeDistanceMap(this.map, goal, canUse);
        const here = distToGoal.get(train.stationId) ?? Infinity;
        const forward = getAdjacentEdges(this.map, train.stationId)
          .filter(canUse)
          .map((e) => ({ e, to: getOtherStation(e, train.stationId) }))
          .filter((x) => (distToGoal.get(x.to) ?? Infinity) < here)[0];
        if (!forward) {
          train.credits += 1;
          label = '순풍(앞길이 막혀 +1C)';
          summary = '순풍이 불었지만 무료로 갈 길이 없어 +1C로 바꿔 받았어요.';
          break;
        }
        steps.push({
          edgeId: forward.e.id,
          fromStationId: train.stationId,
          toStationId: forward.to,
          ownerTrainId: forward.e.ownerTrainId,
          outcome: forward.e.kind === 'public' ? 'public_ok' : 'own_ok',
          badgeText: `${train.numberLabel} 순풍`,
        });
        train.stationId = forward.to;
        summary = `순풍! ${getStationLabel(this.map, forward.to)}까지 한 칸 더 갔어요.`;
        if (forward.to === goal) {
          this.completeDelivery(train, goal, null, publicEvents);
          delivered = true;
          summary += ' 그대로 배송 완료!';
        }
        break;
      }
      case 'headwind': {
        if (deliveredThisRound) {
          label = '역풍(이미 배송 완료라 무사)';
          summary = '역풍이 불었지만 이미 배송을 마쳐서 아무 일도 없었어요.';
          break;
        }
        const goal = train.currentDelivery.destinationStationId;
        const lastMove = [...steps].reverse().find((st) => st.outcome !== 'blocked');
        const backTo = lastMove?.fromStationId;
        const backEdge = lastMove ? this.map.edges[lastMove.edgeId] : undefined;
        if (!backTo || !backEdge || backTo === goal) {
          label = '역풍(버텨냈어요)';
          summary = '역풍이 불었지만 열차가 버텨냈어요.';
          break;
        }
        steps.push({
          edgeId: backEdge.id,
          fromStationId: train.stationId,
          toStationId: backTo,
          ownerTrainId: backEdge.ownerTrainId,
          outcome: backEdge.kind === 'public' ? 'public_ok' : backEdge.ownerTrainId === train.id ? 'own_ok' : 'pass_ok',
          badgeText: `${train.numberLabel} 역풍`,
        });
        train.stationId = backTo;
        summary = `역풍! ${getStationLabel(this.map, backTo)}로 한 칸 밀려났어요.`;
        break;
      }
      case 'reroute': {
        const avoid = new Set([train.stationId, train.nextDelivery.destinationStationId]);
        const fresh = generateValidatedDeliveryCard(
          this.map,
          train.id,
          train.stationId,
          train.deliveriesCompleted + 50,
          avoid,
          null,
          this.rng,
        );
        if (fresh.destinationStationId === train.currentDelivery.destinationStationId) {
          label = '행선지 변경(그대로)';
          summary = '행선지 변경 상자였지만 같은 목적지가 다시 나왔어요.';
          break;
        }
        train.currentDelivery = fresh;
        summary = `행선지가 ${getStationLabel(this.map, fresh.destinationStationId)}(으)로 바뀌었어요.`;
        break;
      }
      case 'boost':
        if (train.hasPriorityBoost) {
          train.credits += 1;
          label = '건설 우선권(이미 있어 +1C)';
          summary = '이미 우선권이 있어서 +1C로 바꿔 받았어요.';
        } else {
          train.hasPriorityBoost = true;
          summary = '다음 건설 경합에서 쓸 우선권을 얻었어요.';
        }
        break;
      default:
        break;
    }

    publicEvents.push({
      id: this.nextId('ev'),
      kind: 'box',
      trainId: train.id,
      text: `${train.numberLabel}호 ${stationLabel} 물음표 상자: ${label}`,
    });
    return { effect, label, summary, delivered };
  }

  // =========================================================================
  // STRICT VIEW PROJECTORS (Enforce Public vs Private Separation)
  // =========================================================================

  private computeHotspots(): { active: boolean; edgeIds: string[] } {
    // R-7 #4: Spec activates hotspots in the final 30s before negotiation closes
    if (this.phase !== 'NEGOTIATE' || this.timerRemainingSec > 30) {
      return { active: false, edgeIds: [] };
    }

    const scoreByEdge = new Map<string, number>();
    for (const p of this.publicPostings.values()) {
      scoreByEdge.set(p.edgeId, (scoreByEdge.get(p.edgeId) ?? 0) + 2);
    }
    for (const t of this.trains.values()) {
      if (t.draft.buildChoice.kind === 'build') {
        const eid = t.draft.buildChoice.edgeId;
        scoreByEdge.set(eid, (scoreByEdge.get(eid) ?? 0) + 1);
      }
    }

    const eastBridge = Object.values(this.map.edges).find((e) => e.bridgeName === '동쪽 다리');
    const eastBridgeScore = eastBridge ? (scoreByEdge.get(eastBridge.id) ?? 0) : 0;

    const sorted = Array.from(scoreByEdge.entries())
      .filter(([, score]) => score >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([eid]) => eid);

    // Always include East Bridge if contested or posted (score >= 1)
    if (eastBridge && eastBridgeScore >= 1 && !sorted.includes(eastBridge.id)) {
      if (sorted.length >= 3) {
        sorted[2] = eastBridge.id;
      } else {
        sorted.push(eastBridge.id);
      }
    }

    return { active: sorted.length > 0, edgeIds: sorted };
  }

  private getTopMissedQuestions(): QuizMistakeStat[] {
    return Array.from(this.questionStats.values())
      .filter((s) => s.attempts > 0)
      .map((s) => ({
        questionId: s.question.id,
        question: s.question.question,
        answer: s.question.answer,
        explanation: s.question.explanation,
        category: s.question.category,
        attempts: s.attempts,
        wrongCount: s.wrongCount,
        wrongRate: Math.round((s.wrongCount / s.attempts) * 100),
      }))
      .sort((a, b) => b.wrongRate - a.wrongRate || b.wrongCount - a.wrongCount)
      .slice(0, 5);
  }

  private getLeaderboard(): PublicBoardView['leaderboard'] {
    const items = Array.from(this.trains.values()).map((t) => ({
      trainId: t.id,
      numberLabel: t.numberLabel,
      displayName: t.displayName,
      color: t.color,
      score: t.score,
      deliveriesCompleted: t.deliveriesCompleted,
      passContributionsCount: t.passContributionsCount,
      finalCreditBonus: this.phase === 'DEBRIEF' ? Math.min(2, Math.floor(t.credits / 3)) : 0,
    }));

    items.sort(
      (a, b) =>
        b.score - a.score ||
        b.deliveriesCompleted - a.deliveriesCompleted ||
        a.numberLabel.localeCompare(b.numberLabel),
    );

    let lastRank = 1;
    return items.map((item, idx) => {
      if (
        idx > 0 &&
        (item.score < items[idx - 1].score ||
          item.deliveriesCompleted < items[idx - 1].deliveriesCompleted)
      ) {
        lastRank = idx + 1;
      }
      return { rank: lastRank, ...item };
    });
  }

  /**
   * STRICTLY PUBLIC PROJECTION — Sent to Classroom Display (전광판).
   * Zero private offers, zero settled prices, zero wallet balances, zero next-dests!
   */
  public projectPublicBoard(): PublicBoardView {
    const hotspots = this.computeHotspots();
    const priorityMap = new Map<string, number>();
    this.priorityOrder.forEach((tid, idx) => priorityMap.set(tid, idx + 1));

    const trains: PublicTrainSummary[] = Array.from(this.trains.values()).map((t) => {
      const members = t.memberPlayerIds
        .map((pid) => this.participants.get(pid))
        .filter((p): p is RoomParticipant => Boolean(p));
      const connectedCount = members.filter((m) => m.connected).length;
      const isReady =
        this.phase === 'QUIZ'
          ? t.memberPlayerIds.every((pid) => {
              const qLen = (t.quiz.questionsByPlayerId[pid] ?? []).length;
              return (t.quiz.attemptsByPlayerId[pid] ?? []).length >= qLen && qLen > 0;
            })
          : t.draft.routeLocked && (t.draft.passLocked || t.draft.selectedPassOfferId !== null);

      return {
        id: t.id,
        numberLabel: t.numberLabel,
        displayName: t.displayName,
        color: t.color,
        darkColor: t.darkColor,
        softBg: t.softBg,
        textOnColor: t.textOnColor,
        emblem: t.emblem,
        isPair: t.memberPlayerIds.length >= 2,
        memberNames: members.map((m) => m.name),
        stationId: t.stationId,
        currentDestinationId: t.currentDelivery.destinationStationId,
        currentDestinationLabel: getStationLabel(
          this.map,
          t.currentDelivery.destinationStationId,
        ),
        score: t.score,
        deliveriesCompleted: t.deliveriesCompleted,
        passContributionsCount: t.passContributionsCount,
        priorityRank: priorityMap.get(t.id) ?? 99,
        hasPriorityBoost: t.hasPriorityBoost,
        isReady,
        connectedCount,
      };
    });

    return {
      viewKind: 'public',
      roomCode: this.roomCode,
      modeId: 'junction',
      phase: this.phase,
      isPractice: this.isPractice,
      round: this.round,
      totalRounds: this.totalRounds,
      timerRemainingSec: this.timerRemainingSec,
      phaseDurationSec: this.phaseDurationSec,
      timerEndsAt: this.timerEndsAt,
      paused: this.paused,
      hotspotActive: hotspots.active,
      hotspotEdgeIds: hotspots.edgeIds,
      pairingMode: this.pairingMode,
      csvPackName: this.relay?.packName ?? this.csvPackName,
      csvQuestionCount: this.relay?.questions.length ?? this.questions.length,
      tutorialSync: { ...this.tutorialSync },
      settings: { ...this.settings },
      map: { ...structuredClone(this.map), mysteryBoxes: [...(this.map.mysteryBoxes ?? [])] },
      trains: this.relay ? relayTrains(this) : trains,
      relayLobby: this.relayLobby,
      relayTurns: this.relayTurns,
      relay: this.relay ? relayPublic(this) : undefined,
      publicPostings: Array.from(this.publicPostings.values()).map((p) => ({ ...p })),
      lastResolution: this.lastResolution ? structuredClone(this.lastResolution) : null,
      lobbyRoster:
        this.phase === 'LOBBY'
          ? Array.from(this.participants.values())
              .filter((p) => !p.kicked)
              .map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: Boolean(p.isBot) }))
          : [],
      presence:
        this.phase === 'LOBBY'
          ? []
          : Array.from(this.participants.values())
              .filter((p) => !p.kicked && !p.isBot)
              .map((p) => {
                const tid = this.playerToTrainId.get(p.id);
                const tr = tid ? this.trains.get(tid) : undefined;
                return { id: p.id, name: p.name, connected: p.connected, trainNumber: tr ? tr.numberLabel : null };
              }),
      topMissedQuestions: this.getTopMissedQuestions(),
      leaderboard: this.getLeaderboard(),
    };
  }

  /**
   * STRICTLY SCOPED STUDENT PRIVATE PROJECTION — Sent ONLY to `playerId`.
   */
  public projectStudentPrivate(playerId: string): StudentPrivateView | null {
    const participant = this.participants.get(playerId);
    if (!participant) return null;

    const publicBoard = this.projectPublicBoard();
    const trainId = this.playerToTrainId.get(playerId) ?? null;
    const perm = this.getPlayerRole(playerId);
    const train = trainId ? this.trains.get(trainId) ?? null : null;

    let partnerName: string | null = null;
    if (train && train.memberPlayerIds.length >= 2) {
      const partnerId = train.memberPlayerIds.find((id) => id !== playerId);
      partnerName = partnerId ? (this.participants.get(partnerId)?.name ?? null) : null;
    }

    let myTrainView: StudentPrivateView['myTrain'] = null;
    let myQuizView: StudentPrivateView['myQuiz'] = null;
    let myOffers: PrivateOffer[] = [];
    let myReceipt: PrivateSettlementReceipt | null = null;

    if (train) {
      const reserved = this.getReservedCredits(train.id);
      const available = Math.max(0, train.credits - reserved);

      // Compute live route risk warnings ("내 열차가 막힐 수 있는 구간")
      const routeRiskWarnings: Array<{ edgeId: string; ownerLabel: string; reason: string }> = [];
      const activeFreePlazaEdges = new Set<string>();
      for (const plaza of this.map.plazas) {
        if (plaza.freeActiveRound === this.round && plaza.participantTrainIds.includes(train.id)) {
          plaza.edgeIds.forEach((eid) => activeFreePlazaEdges.add(eid));
        }
      }

      for (const eid of train.draft.routeEdgeIds) {
        const edge = this.map.edges[eid];
        if (!edge) continue;
        if (edge.kind === 'candidate') {
          const isMyBuild =
            train.draft.buildChoice.kind === 'build' && train.draft.buildChoice.edgeId === eid;
          routeRiskWarnings.push({
            edgeId: eid,
            ownerLabel: '미개통',
            reason: isMyBuild
              ? '건설 경합에서 밀리면 이 구간에서 막혀요'
              : '아직 선로가 없는 구간이에요 (건설 예약 필요)',
          });
        } else if (
          edge.kind === 'private' &&
          edge.ownerTrainId &&
          edge.ownerTrainId !== train.id &&
          !activeFreePlazaEdges.has(eid)
        ) {
          const owner = this.trains.get(edge.ownerTrainId);
          const hasAgreed = Array.from(this.offers.values()).some(
            (o) =>
              o.round === this.round &&
              o.status === 'agreed' &&
              ((o.type === 'paid_pass' &&
                o.sellerTrainId === edge.ownerTrainId &&
                o.buyerTrainId === train.id) ||
                (o.type !== 'paid_pass' &&
                  unorderedPairKey(o.proposerTrainId, o.counterpartyTrainId) ===
                    unorderedPairKey(train.id, edge.ownerTrainId!))),
          );
          routeRiskWarnings.push({
            edgeId: eid,
            ownerLabel: `${owner?.numberLabel ?? '?'}호 소유`,
            reason: hasAgreed
              ? '조건 동의됨 · 단, 상대가 마감 때 다른 열차에 표를 주면 막힐 수 있어요'
              : '통행표 합의 없음 · 지금 출발하면 이 앞에서 멈춰요!',
          });
        }
      }

      myTrainView = {
        id: train.id,
        numberLabel: train.numberLabel,
        displayName: train.displayName,
        color: train.color,
        textOnColor: train.textOnColor,
        stationId: train.stationId,
        currentDestinationId: train.currentDelivery.destinationStationId,
        currentDestinationLabel: getStationLabel(
          this.map,
          train.currentDelivery.destinationStationId,
        ),
        nextDestinationPreview: train.nextDeliveryPreviewUnlocked
          ? {
              stationId: train.nextDelivery.destinationStationId,
              label: getStationLabel(this.map, train.nextDelivery.destinationStationId),
            }
          : null,
        walletAvailable: available,
        walletReserved: reserved,
        walletTotal: train.credits,
        activePaidEscrowCount: this.getActivePaidEscrowCount(train.id),
        maxPaidEscrowCount: MAX_ACTIVE_PAID_ESCROWS,
        hasPriorityBoost: train.hasPriorityBoost,
        score: train.score,
        deliveriesCompleted: train.deliveriesCompleted,
        draft: structuredClone(train.draft),
        routeRiskWarnings,
      };

      const assignedQs = train.quiz.questionsByPlayerId[playerId] ?? [];
      const myAttempts = train.quiz.attemptsByPlayerId[playerId] ?? [];
      const { teamCorrect, tier, isPair } = this.getTrainQuizTier(train);

      myQuizView = {
        questions: assignedQs.map((q) => ({
          id: q.id,
          question: q.question,
          choices: q.choices,
          type: q.type,
          difficulty: q.difficulty,
          category: q.category,
          hint: q.hint,
        })),
        attempts: structuredClone(myAttempts),
        myCorrectCount: myAttempts.filter((a) => a.correct).length,
        teamCorrectCount: teamCorrect,
        isPair,
        currentTier: tier,
        rewardChoice: train.quiz.rewardChoice,
        rewardApplied: train.quiz.rewardApplied,
      };

      myOffers = Array.from(this.offers.values())
        .filter(
          (o) =>
            o.round === this.round &&
            (o.proposerTrainId === train.id || o.counterpartyTrainId === train.id),
        )
        .map((o) => ({ ...o }));

      myReceipt = train.lastReceipt ? structuredClone(train.lastReceipt) : null;
    }

    return {
      viewKind: 'student',
      relay: this.relay ? relayPrivate(this, playerId) : undefined,
      publicBoard,
      me: {
        playerId: participant.id,
        playerName: participant.name,
        pin: participant.pin,
        trainId,
        role: perm.role,
        partnerName,
        partnerConnected: perm.partnerConnected,
        canEditRouteAndBuild: perm.canEditRouteAndBuild,
        canEditOffersAndPass: perm.canEditOffersAndPass,
        partnerTakeoverAllowed: perm.takeoverAllowed,
        partnerTakeoverCountdownSec: perm.partnerTakeoverCountdownSec,
        isSpectator: Boolean(participant.isSpectator),
      },
      myTrain: myTrainView,
      myQuiz: myQuizView,
      myOffers,
      myReceipt,
      myBonusQuiz:
        train?.bonusQuiz && train.bonusQuiz.round === this.round && this.phase === 'QUIZ'
          ? {
              question: {
                id: train.bonusQuiz.question.id,
                question: train.bonusQuiz.question.question,
                choices: train.bonusQuiz.question.choices,
                type: train.bonusQuiz.question.type,
                difficulty: train.bonusQuiz.question.difficulty,
                category: train.bonusQuiz.question.category,
                hint: train.bonusQuiz.question.hint,
              },
              answered: train.bonusQuiz.answered,
              correct: train.bonusQuiz.correct,
            }
          : null,
      mySecretMission: train?.secretMission
        ? { ...train.secretMission, progress: Math.min(train.secretMission.target, missionProgress(train)) }
        : null,
      secretCoinFound: Boolean(train?.secretCoinFound),
    };
  }

  /**
   * TEACHER CONTROL PROJECTION — Host Console.
   */
  public projectTeacherControl(): TeacherControlView {
    const publicBoard = this.projectPublicBoard();

    const participants = Array.from(this.participants.values()).map((p) => {
      const tid = this.playerToTrainId.get(p.id) ?? null;
      const train = tid ? this.trains.get(tid) : null;
      const perm = this.getPlayerRole(p.id);
      const attempts = train ? (train.quiz.attemptsByPlayerId[p.id] ?? []) : [];
      return {
        ...p,
        trainId: tid,
        trainNumber: train?.numberLabel ?? null,
        role: perm.role,
        quizAnswered: attempts.length,
        quizCorrect: attempts.filter((a) => a.correct).length,
      };
    });

    const trainOps = Array.from(this.trains.values()).map((t) => ({
      trainId: t.id,
      numberLabel: t.numberLabel,
      displayName: t.displayName,
      color: t.color,
      credits: t.credits,
      score: t.score,
      deliveriesCompleted: t.deliveriesCompleted,
      partnerTakeoverEnabled: this.partnerTakeoverByTrain.get(t.id) ?? false,
      hasDraftRoute: t.draft.routeEdgeIds.length > 0,
      hasBuildChoice: t.draft.buildChoice.kind !== 'none',
      hasPassChoice:
        t.draft.selectedPassOfferId !== null || t.draft.selectedFreePassTrainId !== null,
    }));

    const categories = Array.from(
      new Set(this.questions.map((q) => q.category).filter((c): c is string => Boolean(c))),
    );

    return {
      viewKind: 'teacher',
      publicBoard,
      hostToken: this.hostToken,
      participants,
      trainOps,
      adjustmentLogs: structuredClone(this.adjustmentLogs),
      csvStats: {
        packName: this.csvPackName,
        totalQuestions: this.questions.length,
        categories,
        questionReuseActive: this.questionReuseActive,
      },
    };
  }

  /**
   * Utility for students/UI/bots: returns distance comparison (public detour vs all tracks)
   */
  public getMyDeliveryComparison(trainId: string) {
    const train = this.trains.get(trainId);
    if (!train) return null;
    return evaluateDeliveryOption(
      this.map,
      train.id,
      train.stationId,
      train.currentDelivery.destinationStationId,
    );
  }

  /**
   * Exports full authoritative engine state for lossless persistence/recovery (e.g. Firebase host refresh).
   */
  public exportSnapshot(): JunctionEngineSnapshot {
    return {
      roomCode: this.roomCode,
      hostToken: this.hostToken,
      relayLobby: this.relayLobby,
      relayTurns: this.relayTurns,
      relay: this.relay ? structuredClone(this.relay) : undefined,
      phase: this.phase,
      isPractice: this.isPractice,
      round: this.round,
      totalRounds: this.totalRounds,
      timerRemainingSec: this.timerRemainingSec,
      phaseDurationSec: this.phaseDurationSec,
      timerEndsAt: this.timerEndsAt,
      paused: this.paused,
      pairingMode: this.pairingMode,
      csvPackName: this.csvPackName,
      questions: this.questions,
      questionReuseActive: this.questionReuseActive,
      settings: this.settings,
      map: this.map,
      participants: this.participants,
      trains: this.trains,
      playerToTrainId: this.playerToTrainId,
      partnerTakeoverByTrain: this.partnerTakeoverByTrain,
      priorityOrder: this.priorityOrder,
      offers: this.offers,
      publicPostings: this.publicPostings,
      lastResolution: this.lastResolution,
      adjustmentLogs: this.adjustmentLogs,
      roundTeacherDeltas: this.roundTeacherDeltas,
      usedQuestionIdsByTrain: this.usedQuestionIdsByTrain,
      questionStats: this.questionStats,
      processedActionIds: this.processedActionIds,
      lastResolvedRoundKey: this.lastResolvedRoundKey,
      idCounter: this.idCounter,
    };
  }

  public static fromSnapshot(snap: JunctionEngineSnapshot): JunctionEngine {
    const engine = new JunctionEngine(snap.roomCode, snap.hostToken);
    engine.relayLobby = snap.relayLobby ?? true;
    engine.relayTurns = snap.relayTurns ?? true;
    engine.relay = snap.relay ? structuredClone(snap.relay) : undefined;
    engine.phase = snap.phase;
    engine.isPractice = snap.isPractice;
    engine.round = snap.round;
    engine.totalRounds = snap.totalRounds;
    engine.timerRemainingSec = snap.timerRemainingSec;
    engine.phaseDurationSec = snap.phaseDurationSec;
    engine.timerEndsAt = snap.timerEndsAt ?? null;
    engine.paused = snap.paused;
    engine.pairingMode = snap.pairingMode;
    engine.csvPackName = snap.csvPackName;
    engine.questions = snap.questions ?? [];
    engine.questionReuseActive = Boolean(snap.questionReuseActive);
    engine.settings = { ...defaultJunctionSettings(), ...(snap.settings ?? {}) };
    engine.map = snap.map;
    // 예전 스냅샷(상자 도입 전)에는 mysteryBoxes가 없다.
    if (engine.map && !Array.isArray(engine.map.mysteryBoxes)) engine.map.mysteryBoxes = [];
    engine.participants =
      snap.participants instanceof Map ? snap.participants : new Map(Object.entries(snap.participants ?? {}));
    engine.trains =
      snap.trains instanceof Map ? snap.trains : new Map(Object.entries(snap.trains ?? {}));
    engine.playerToTrainId =
      snap.playerToTrainId instanceof Map
        ? snap.playerToTrainId
        : new Map(Object.entries(snap.playerToTrainId ?? {}));
    engine.partnerTakeoverByTrain =
      snap.partnerTakeoverByTrain instanceof Map
        ? snap.partnerTakeoverByTrain
        : new Map(Object.entries(snap.partnerTakeoverByTrain ?? {}));
    engine.priorityOrder = snap.priorityOrder ?? [];
    engine.offers =
      snap.offers instanceof Map ? snap.offers : new Map(Object.entries(snap.offers ?? {}));
    engine.publicPostings =
      snap.publicPostings instanceof Map
        ? snap.publicPostings
        : new Map(Object.entries(snap.publicPostings ?? {}));
    engine.lastResolution = snap.lastResolution ?? null;
    engine.adjustmentLogs = snap.adjustmentLogs ?? [];
    engine.roundTeacherDeltas =
      snap.roundTeacherDeltas instanceof Map
        ? snap.roundTeacherDeltas
        : new Map(Object.entries(snap.roundTeacherDeltas ?? {}));
    engine.usedQuestionIdsByTrain =
      snap.usedQuestionIdsByTrain instanceof Map
        ? snap.usedQuestionIdsByTrain
        : new Map();
    engine.questionStats =
      snap.questionStats instanceof Map
        ? snap.questionStats
        : new Map();
    engine.processedActionIds =
      snap.processedActionIds instanceof Set
        ? snap.processedActionIds
        : new Set(Array.isArray(snap.processedActionIds) ? snap.processedActionIds : []);
    engine.lastResolvedRoundKey = snap.lastResolvedRoundKey ?? null;
    engine.idCounter = snap.idCounter ?? 1;
    return engine;
  }
}
