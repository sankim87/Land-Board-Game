import { relayPublic, relayPrivate, relayTrains, syncRelay, trainNumberOf, type RelayState } from './relay.js';
import { getSamplePackQuestions } from '../../../platform/csv/samples.js';
import type { CsvQuestion, RoomParticipant } from '../../../platform/plugin.js';
import { boardLate } from './turns.js';
import { createJunctionMap } from '../shared/maps.js';
import { TURN_SCENE_BEATS } from '../shared/briefing.js';
import { TURN_ROUNDS } from '../shared/relayTurns.js';
import type {
  JunctionMapState,
  JunctionPhase,
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../shared/types.js';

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

export interface EngineActionResult {
  ok: boolean;
  error?: string;
  notice?: string;
}

export interface JunctionEngineSnapshot {
  roomCode: string;
  hostToken: string;
  relay?: RelayState;
  phase: JunctionPhase;
  round: number;
  totalRounds: number;
  timerRemainingSec: number;
  phaseDurationSec: number;
  timerEndsAt: number | null;
  paused: boolean;
  csvPackName: string;
  questions: CsvQuestion[];
  map: JunctionMapState;
  participants: Map<string, RoomParticipant>;
  idCounter: number;
}

/** 방 하나의 명단·문제팩·화면별 상태를 맡는다. 경기 규칙은 relay.ts와 turns.ts에 있다. */
export class JunctionEngine {
  /** 경기 중과 결과 화면에서만 있다 */
  public relay?: RelayState;
  public readonly roomCode: string;
  public readonly hostToken: string;

  public phase: JunctionPhase = 'LOBBY';
  public round = 0;
  public totalRounds = TURN_ROUNDS;
  public timerRemainingSec = 0;
  public phaseDurationSec = 0;
  public timerEndsAt: number | null = null;
  public paused = false;

  public csvPackName = '중학 과학 · 생태·대기·지구';
  public questions: CsvQuestion[];
  public tutorialSync = { active: false, stepIdx: 0, beatIdx: 0 };
  public map: JunctionMapState;
  public participants = new Map<string, RoomParticipant>();
  private idCounter = 1;

  constructor(roomCode: string, hostToken: string) {
    this.roomCode = roomCode;
    this.hostToken = hostToken;
    this.questions = getSamplePackQuestions('science-eco');
    this.map = createJunctionMap('8x8');
  }

  private existingPinsSet(): Set<string> {
    return new Set(Array.from(this.participants.values(), (p) => p.pin));
  }

  private uniqueName(name: string): string {
    const names = new Set(Array.from(this.participants.values(), (p) => p.name));
    let finalName = name;
    for (let suffix = 2; names.has(finalName); suffix += 1) finalName = `${name}${suffix}`;
    return finalName;
  }

  // =========================================================================
  // 대기실
  // =========================================================================

  public setTutorialSync(patch: { active?: boolean; stepIdx?: number; beatIdx?: number }): EngineActionResult {
    const int = (v: number | undefined, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
    const active = typeof patch.active === 'boolean' ? patch.active : this.tutorialSync.active;
    const stepIdx = Math.max(
      0,
      Math.min(TURN_SCENE_BEATS.length - 1, int(patch.stepIdx, this.tutorialSync.stepIdx)),
    );
    const beatIdx = Math.max(
      0,
      Math.min(TURN_SCENE_BEATS[stepIdx] - 1, int(patch.beatIdx, this.tutorialSync.beatIdx)),
    );
    this.tutorialSync = { active, stepIdx, beatIdx };
    return {
      ok: true,
      notice: active ? `규칙 브리핑 ${stepIdx + 1}단계로 맞췄어요.` : '규칙 브리핑을 닫았어요.',
    };
  }

  public setCsvQuestions(packName: string, questions: CsvQuestion[]): EngineActionResult {
    if (!Array.isArray(questions) || questions.length < 3) {
      return { ok: false, error: '최소 3개 이상의 유효 문항이 필요해요.' };
    }
    const cleanName = typeof packName === 'string' && packName.trim() ? packName.trim().slice(0, 60) : '교사 문제팩';
    this.csvPackName = cleanName;
    this.questions = questions;
    return {
      ok: true,
      notice:
        questions.length < 30
          ? `${cleanName} (${questions.length}문항) 적용 완료 · 30문항 이상을 권장해요`
          : `${cleanName} (${questions.length}문항) 적용 완료`,
    };
  }

  public swapParticipants(playerIdA: string, playerIdB: string): EngineActionResult {
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: '로비에서만 순서를 바꿀 수 있어요.' };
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
    return { ok: true, notice: '참가자 순서를 변경했어요.' };
  }

  public joinParticipant(
    name: string,
    options?: { isBot?: boolean; pin?: string; allowLateJoin?: boolean },
  ): { ok: boolean; participant?: RoomParticipant; error?: string } {
    const trimmed = typeof name === 'string' ? name.trim().slice(0, 14) : '';
    if (!trimmed) return { ok: false, error: '이름을 입력해 주세요.' };

    // Reconnect by matching name + PIN if already in room
    const pin = options?.pin ? String(options.pin).trim() : undefined;
    if (pin) {
      for (const p of this.participants.values()) {
        if (p.name === trimmed && p.pin === pin) return this.reconnectParticipant(p.id, pin);
      }
      if (this.phase !== 'LOBBY') {
        return { ok: false, error: '이름 또는 4자리 PIN이 일치하지 않아요.' };
      }
    }

    const late = this.phase !== 'LOBBY';
    if (late && !options?.allowLateJoin) {
      return { ok: false, error: '이미 게임이 시작되었어요. 기존 이름과 4자리 PIN으로 재접속해 주세요.' };
    }
    if (late && !options?.isBot) {
      const same = [...this.participants.values()].find((p) => p.name === trimmed && !p.isBot && !p.kicked);
      if (same && !same.connected) return this.reclaimSeat(same.id);
      if (same) {
        return {
          ok: false,
          error:
            '이름이 같은 학생이 아직 접속 중이에요. 본인이면 20초쯤 뒤에 뜨는 내 이름을 눌러요. 다른 학생이면 이름을 다르게 적어요.',
        };
      }
    }

    if (this.participants.size >= 30) {
      return { ok: false, error: '최대 30명까지 입장할 수 있어요.' };
    }
    this.idCounter += 1;
    const participant: RoomParticipant = {
      id: `p_${this.idCounter}`,
      name: this.uniqueName(trimmed),
      pin: pin && /^\d{4}$/.test(pin) ? pin : generateUniqueCryptoPin(this.existingPinsSet()),
      connected: true,
      disconnectedAt: null,
      kicked: false,
      // 경기 중에 새로 온 학생도 모둠에 태운다. 결과 화면에서만 관전한다.
      isSpectator: this.phase === 'DEBRIEF',
      isBot: options?.isBot ?? false,
      joinedAt: Date.now(),
    };
    this.participants.set(participant.id, participant);
    if (late && !participant.isSpectator && this.relay) boardLate(this, participant.id);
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

  /**
   * QR을 다시 찍은 학생이 끊긴 자기 자리로 PIN 없이 돌아온다.
   * 지금 접속 중인 자리는 가져갈 수 없다. PIN은 그대로라 원래 폰도 다시 들어올 수 있다.
   */
  public reclaimSeat(playerId: string): { ok: boolean; participant?: RoomParticipant; error?: string } {
    const p = this.participants.get(playerId);
    if (!p || p.isBot) return { ok: false, error: '자리를 찾을 수 없어요. 이름을 적고 들어와 주세요.' };
    if (p.kicked) {
      return { ok: false, error: '퇴장 처리된 참가자예요. 교사 콘솔에서 재입장을 허용해 주세요.' };
    }
    if (p.connected) return { ok: false, error: '이미 다른 기기로 접속 중인 자리예요.' };
    p.connected = true;
    p.disconnectedAt = null;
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
    // 경기 중에는 기존 PIN을 바꿔 다시 들어오지 못하게 한다. 담당은 남은 모둠원이 이어받는다.
    p.connected = false;
    p.disconnectedAt = Date.now();
    p.kicked = true;
    p.pin = generateUniqueCryptoPin(this.existingPinsSet());
    return { ok: true, notice: `${p.name} 학생을 퇴장시켰어요. 기존 PIN은 쓸 수 없어요.` };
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

  public returnToLobby(): void {
    this.relay = undefined;
    this.phase = 'LOBBY';
    this.round = 0;
    this.timerRemainingSec = 0;
    this.phaseDurationSec = 0;
    this.timerEndsAt = null;
    this.paused = false;
    // Reset spectators & kicked flags on return to lobby so class can start fresh cleanly
    for (const p of this.participants.values()) {
      p.isSpectator = false;
      p.kicked = false;
    }
  }

  // =========================================================================
  // 시계
  // =========================================================================

  /** 교사 탭이 잠들었다 깨어나도 지난 시간만큼 한꺼번에 따라잡는다. */
  public syncClockNow(nowMs = Date.now()): {
    phaseChanged: boolean;
    newPhase: JunctionPhase;
    changed: boolean;
  } {
    if (this.relay) return syncRelay(this, nowMs);
    return { phaseChanged: false, newPhase: this.phase, changed: false };
  }

  // =========================================================================
  // 화면별 상태
  // =========================================================================

  /** 교실 화면용 공개 상태. PIN과 모둠의 비밀 작전은 담지 않는다. */
  public projectPublicBoard(): PublicBoardView {
    const people = Array.from(this.participants.values()).filter((p) => !p.kicked);
    return {
      viewKind: 'public',
      roomCode: this.roomCode,
      modeId: 'junction',
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      timerRemainingSec: this.timerRemainingSec,
      phaseDurationSec: this.phaseDurationSec,
      timerEndsAt: this.timerEndsAt,
      paused: this.paused,
      csvPackName: this.relay?.packName ?? this.csvPackName,
      csvQuestionCount: this.relay?.questions.length ?? this.questions.length,
      tutorialSync: { ...this.tutorialSync },
      map: structuredClone(this.map),
      trains: this.relay ? relayTrains(this) : [],
      relay: this.relay ? relayPublic(this) : undefined,
      lobbyRoster:
        this.phase === 'LOBBY'
          ? people.map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: Boolean(p.isBot) }))
          : [],
      presence:
        this.phase === 'LOBBY'
          ? []
          : people
              .filter((p) => !p.isBot)
              .map((p) => ({
                id: p.id,
                name: p.name,
                connected: p.connected,
                trainNumber: trainNumberOf(this, p.id),
              })),
    };
  }

  /** 학생 한 명에게만 보내는 상태 */
  public projectStudentPrivate(playerId: string): StudentPrivateView | null {
    const p = this.participants.get(playerId);
    if (!p) return null;
    return {
      viewKind: 'student',
      publicBoard: this.projectPublicBoard(),
      relay: this.relay ? relayPrivate(this, playerId) : undefined,
      me: { playerId: p.id, playerName: p.name, pin: p.pin, isSpectator: p.isSpectator },
    };
  }

  public projectTeacherControl(): TeacherControlView {
    return {
      viewKind: 'teacher',
      publicBoard: this.projectPublicBoard(),
      hostToken: this.hostToken,
      participants: Array.from(this.participants.values()).map((p) => ({
        ...p,
        trainNumber: trainNumberOf(this, p.id),
      })),
      csvStats: {
        packName: this.csvPackName,
        totalQuestions: this.questions.length,
        categories: Array.from(
          new Set(this.questions.map((q) => q.category).filter((c): c is string => Boolean(c))),
        ),
      },
    };
  }

  /** 새로고침·서버 재시작 뒤에도 이어 가도록 전체 상태를 내보낸다. */
  public exportSnapshot(): JunctionEngineSnapshot {
    return {
      roomCode: this.roomCode,
      hostToken: this.hostToken,
      relay: this.relay ? structuredClone(this.relay) : undefined,
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      timerRemainingSec: this.timerRemainingSec,
      phaseDurationSec: this.phaseDurationSec,
      timerEndsAt: this.timerEndsAt,
      paused: this.paused,
      csvPackName: this.csvPackName,
      questions: this.questions,
      map: this.map,
      participants: this.participants,
      idCounter: this.idCounter,
    };
  }

  public static fromSnapshot(snap: JunctionEngineSnapshot): JunctionEngine {
    const engine = new JunctionEngine(snap.roomCode, snap.hostToken);
    engine.csvPackName = snap.csvPackName;
    engine.questions = snap.questions ?? [];
    const participants = snap.participants instanceof Map ? snap.participants.entries() : Object.entries<RoomParticipant>(snap.participants ?? {});
    engine.participants = new Map(Array.from(participants, ([id, p]) => [id, { ...p }] as const));
    engine.idCounter = snap.idCounter ?? 1;
    if (!Array.isArray(snap.relay?.turn?.ring) || !snap.relay.turn.ring.length) {
      // 대기실이거나, 없앤 게임 방식(협상·실시간)으로 저장된 방이다. 명단과 문제팩만 살려 대기실에서 연다.
      if (snap.phase !== 'LOBBY') engine.returnToLobby();
      return engine;
    }
    engine.relay = structuredClone(snap.relay);
    // 예전 저장본은 경기 중을 'QUIZ'로 적었다.
    engine.phase = snap.phase === 'DEBRIEF' ? 'DEBRIEF' : 'PLAY';
    engine.map = snap.map;
    engine.round = snap.round;
    engine.totalRounds = snap.totalRounds;
    engine.timerRemainingSec = snap.timerRemainingSec;
    engine.phaseDurationSec = snap.phaseDurationSec;
    engine.timerEndsAt = snap.timerEndsAt ?? null;
    engine.paused = snap.paused;
    return engine;
  }
}
