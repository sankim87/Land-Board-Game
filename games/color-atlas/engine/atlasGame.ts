// ============================================================================
// 컬러 아틀라스 게임 진행 엔진 (교사 호스트 권위, 이슈 #8 B-1).
// - 학생 기기는 행동(action)만 보낸다. 판정·점수는 이 모듈만 계산한다.
// - 공개 상태(projectPublic)와 학생 비밀 상태(projectPrivate)를 분리한다 (이슈 #8 B-2).
// - 시간은 모두 호스트 시계(ms) 기준이다 (이슈 #8 B-3).
// ============================================================================
import type { CsvQuestion, DifficultyLevel } from '../../../platform/plugin.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { generateAtlasBoard } from '../shared/hexGrid.js';
import { TEAM_PALETTES, TERRAIN_META } from '../shared/themeTokens.js';
import {
  INK_TRAP_COST,
  SHIELD_COST,
  calculateLandmarkRouteBonus,
  calculateTeamScore,
  distributeCrystalBonus,
  getLegalCaptureTargets,
  minInvestFor,
  placeTacticalDefense,
  resolvePhase3Round,
} from './boardResolver.js';
import { getNeighbors } from '../shared/hexGrid.js';

export type AtlasPhase = 'LOBBY' | 'CHARGE' | 'DEPLOY' | 'LIGHTNING' | 'REVEAL' | 'RESULT';
export type DeployAction = 'CAPTURE' | 'SHIELD' | 'INK_TRAP';
export type TeamId = string;

export const PHASE_SECONDS: Record<AtlasPhase, number> = {
  LOBBY: 0,
  CHARGE: 75,
  DEPLOY: 50,
  LIGHTNING: 10,
  REVEAL: 25,
  RESULT: 0,
};

export const QUIZ_REWARD: Record<DifficultyLevel, number> = { easy: 10, medium: 15, hard: 25 };
export const COMBO_BONUS = 10;
export const WRONG_COOLDOWN_MS = 3000;
export const MAX_ROUNDS = 5;
export const MIN_PLAYERS = 1;

export interface AtlasTile {
  key: string;
  q: number;
  r: number;
  label: string;
  terrain: string;
  ownerTeamId: TeamId | null;
  isBase: boolean;
  shield: { teamId: TeamId; expiresAfterRound: number } | null;
  inkTrap: { teamId: TeamId; expiresAfterRound: number } | null;
  firstCaptured: boolean;
}

export interface AskedQuestion {
  id: string;
  question: string;
  choices: string[];
  difficulty: DifficultyLevel;
  category?: string;
  gold?: boolean;
}

export interface PlayerDeployment {
  tileKey: string;
  action: DeployAction;
  paint: number;
  gateQuestionId: string | null;
  gateCorrect: boolean | null;
  updatedAt: number;
}

export interface AtlasPlayer {
  id: string;
  name: string;
  teamId: TeamId;
  isBot: boolean;
  connected: boolean;
  paint: number;
  streak: number;
  cooldownUntil: number;
  currentQuestionId: string | null;
  currentDifficulty: DifficultyLevel | null;
  lastResult: { correct: boolean; gained: number; answer: string; explanation?: string; at: number } | null;
  correct: number;
  wrong: number;
  paintEarned: number;
  deployment: PlayerDeployment | null;
  lightningQuestionId: string | null;
  lightningCorrect: boolean | null;
  seenQuestionIds: string[];
  /** 라운드 안 관문 퀴즈 결과 (타일별 1회). 출격을 취소해도 남아 재시도를 막는다. */
  gateResults: Record<string, { questionId: string | null; correct: boolean | null }>;
  botNextAt: number;
}

export interface TeamScore {
  tilePoints: number;
  routeBonus: number;
  encircleBonus: number;
  total: number;
  tiles: number;
}

export interface RevealSummary {
  round: number;
  lines: string[];
  events: any[];
  capturedKeys: string[];
  flippedKeys: string[];
  anchorKeys: string[];
  routeGains: Record<TeamId, number>;
}

export interface AtlasState {
  v: 1;
  phase: AtlasPhase;
  round: number;
  maxRounds: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  teamCount: number;
  teams: Array<(typeof TEAM_PALETTES)[number]>;
  tiles: Record<string, AtlasTile>;
  radius: number;
  players: Record<string, AtlasPlayer>;
  scores: Record<TeamId, TeamScore>;
  routeTotals: Record<TeamId, number>;
  encircleTotals: Record<TeamId, number>;
  prevRanks: Record<TeamId, number>;
  crystalOffsets: Record<TeamId, number>;
  questions: CsvQuestion[];
  mistakes: Record<string, { attempts: number; wrong: number }>;
  lastReveal: RevealSummary | null;
  log: Array<{ at: number; round: number; text: string }>;
  seq: number;
}

// ---------------------------------------------------------------------------
// 공개·비밀 투영 타입
// ---------------------------------------------------------------------------
export interface PublicTile {
  key: string;
  q: number;
  r: number;
  label: string;
  terrain: string;
  owner: TeamId | null;
  base: boolean;
  shield: boolean;
}

export interface AtlasPublicView {
  game: 'color-atlas';
  phase: AtlasPhase;
  round: number;
  maxRounds: number;
  timerEndsAt: number | null;
  /** 멈췄을 때만 남은 초. 진행 중에는 timerEndsAt으로 기기에서 직접 센다 (매 초 쓰기 방지). */
  pausedRemainingSec: number | null;
  paused: boolean;
  radius: number;
  tiles: PublicTile[];
  teams: Array<{
    id: TeamId;
    name: string;
    main: string;
    header: string;
    headerText: string;
    border: string;
    score: TeamScore;
    rank: number;
    members: Array<{ id: string; name: string; connected: boolean; isBot: boolean }>;
    readyCount: number;
  }>;
  lastReveal: RevealSummary | null;
  log: Array<{ round: number; text: string }>;
  feverRound: boolean;
  blindRanking: boolean;
  awards: AtlasAwards | null;
  playerCount: number;
  seq: number;
}

export interface AtlasAwards {
  winnerTeamId: TeamId | null;
  mvp: { name: string; teamId: TeamId; correct: number } | null;
  topEarner: { name: string; teamId: TeamId; earned: number } | null;
  hardestQuestions: Array<{ question: string; answer: string; wrongRate: number; attempts: number }>;
}

export interface AtlasPrivateView {
  me: {
    id: string;
    name: string;
    teamId: TeamId;
    paint: number;
    streak: number;
    cooldownUntil: number;
    correct: number;
    wrong: number;
  };
  question: AskedQuestion | null;
  lastResult: AtlasPlayer['lastResult'];
  deployment: (PlayerDeployment & { gateQuestion: AskedQuestion | null }) | null;
  teammates: Array<{ id: string; name: string; deployment: { tileKey: string; action: DeployAction; paint: number } | null }>;
  teamTrapKeys: string[];
  legal: { CAPTURE: string[]; SHIELD: string[]; INK_TRAP: string[] };
  lightningQuestion: AskedQuestion | null;
  lightningAnswered: boolean;
  minInvest: Record<string, number>;
}

export type AtlasAction =
  | { type: 'quiz:pick'; difficulty: DifficultyLevel }
  | { type: 'quiz:answer'; questionId: string; answer: string }
  | { type: 'deploy:set'; tileKey: string; action: DeployAction; paint: number }
  | { type: 'deploy:gate'; answer: string }
  | { type: 'deploy:clear' }
  | { type: 'lightning:answer'; answer: string };

export type ActionResult = { ok: true; notice?: string } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// 유틸
// ---------------------------------------------------------------------------
const tileMap = (s: AtlasState) => new Map(Object.entries(s.tiles)) as Map<string, AtlasTile>;
const playersOf = (s: AtlasState, teamId: TeamId) => Object.values(s.players).filter((p) => p.teamId === teamId);
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

function pushLog(s: AtlasState, now: number, text: string) {
  s.log.unshift({ at: now, round: s.round, text });
  if (s.log.length > 40) s.log.length = 40;
}

function ask(q: CsvQuestion): AskedQuestion {
  const choices = q.choices?.length ? q.choices : [];
  return {
    id: q.id,
    question: q.question,
    choices,
    difficulty: q.difficulty,
    category: q.category,
    gold: q.bonus === 'GOLD',
  };
}

function pickQuestion(s: AtlasState, p: AtlasPlayer, difficulty: DifficultyLevel | null, rng: () => number): CsvQuestion | null {
  if (s.questions.length === 0) return null;
  const pool = s.questions.filter((q) => (!difficulty || q.difficulty === difficulty));
  const base = pool.length ? pool : s.questions;
  const fresh = base.filter((q) => !p.seenQuestionIds.includes(q.id));
  const from = fresh.length ? fresh : base;
  return from[Math.floor(rng() * from.length)] ?? null;
}

function findQ(s: AtlasState, id: string | null) {
  return id ? s.questions.find((q) => q.id === id) ?? null : null;
}

function recordAttempt(s: AtlasState, qid: string, correct: boolean) {
  const m = (s.mistakes[qid] ??= { attempts: 0, wrong: 0 });
  m.attempts += 1;
  if (!correct) m.wrong += 1;
}

function setPhase(s: AtlasState, phase: AtlasPhase, now: number) {
  s.phase = phase;
  s.pausedRemainingMs = null;
  const sec = PHASE_SECONDS[phase];
  s.phaseEndsAt = sec > 0 ? now + sec * 1000 : null;
}

// ---------------------------------------------------------------------------
// 생성·로비
// ---------------------------------------------------------------------------
export function createAtlasGame(questions: CsvQuestion[], opts: { maxRounds?: number } = {}): AtlasState {
  return {
    v: 1,
    phase: 'LOBBY',
    round: 0,
    maxRounds: opts.maxRounds ?? MAX_ROUNDS,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    teamCount: 0,
    teams: [],
    tiles: {},
    radius: 3,
    players: {},
    scores: {},
    routeTotals: {},
    encircleTotals: {},
    prevRanks: {},
    crystalOffsets: {},
    questions,
    mistakes: {},
    lastReveal: null,
    log: [],
    seq: 0,
  };
}

export function teamCountFor(playerCount: number): number {
  if (playerCount <= 11) return 3;
  if (playerCount <= 19) return 4;
  return 5;
}

/** 이슈 #8 B-4: 재접속 학생은 같은 id로 돌아오며 팀을 다시 배정하지 않는다. */
export function addPlayer(s: AtlasState, id: string, name: string, opts: { isBot?: boolean; now?: number } = {}): AtlasPlayer {
  const existing = s.players[id];
  if (existing) {
    existing.connected = true;
    return existing;
  }
  const p: AtlasPlayer = {
    id,
    name: name.trim().slice(0, 14) || '학생',
    teamId: '',
    isBot: Boolean(opts.isBot),
    connected: true,
    paint: 0,
    streak: 0,
    cooldownUntil: 0,
    currentQuestionId: null,
    currentDifficulty: null,
    lastResult: null,
    correct: 0,
    wrong: 0,
    paintEarned: 0,
    deployment: null,
    lightningQuestionId: null,
    lightningCorrect: null,
    seenQuestionIds: [],
    gateResults: {},
    botNextAt: 0,
  };
  s.players[id] = p;
  if (s.phase !== 'LOBBY') {
    // 늦게 들어온 학생은 인원이 가장 적은 팀으로
    const counts = s.teams.map((t) => ({ id: t.id, n: playersOf(s, t.id).length }));
    counts.sort((a, b) => a.n - b.n);
    p.teamId = counts[0]?.id ?? '';
  }
  s.seq += 1;
  return p;
}

export function removePlayer(s: AtlasState, id: string) {
  if (s.phase === 'LOBBY') delete s.players[id];
  else if (s.players[id]) s.players[id].connected = false;
  s.seq += 1;
}

export function setConnected(s: AtlasState, id: string, connected: boolean) {
  if (s.players[id] && s.players[id].connected !== connected) {
    s.players[id].connected = connected;
    s.seq += 1;
  }
}

export function startGame(s: AtlasState, now: number, rng: () => number = Math.random): ActionResult {
  if (s.phase !== 'LOBBY') return { ok: false, error: '이미 시작했어요.' };
  const list = Object.values(s.players);
  if (list.length < MIN_PLAYERS) return { ok: false, error: '학생이 1명 이상 있어야 시작할 수 있어요.' };
  const teamCount = teamCountFor(list.length);
  const board = generateAtlasBoard(Math.max(6, list.length), { teamCount });
  s.teamCount = teamCount;
  s.teams = board.teams as AtlasState['teams'];
  s.radius = board.config.hexRadius;
  s.tiles = Object.fromEntries([...board.tiles.entries()].map(([k, t]) => [k, { ...(t as AtlasTile) }]));
  // 섞은 뒤 순서대로 팀 배정 (인원 차이 최대 1명)
  const shuffled = list.slice().sort(() => rng() - 0.5);
  shuffled.forEach((p, i) => {
    p.teamId = s.teams[i % teamCount].id;
  });
  for (const t of s.teams) {
    s.routeTotals[t.id] = 0;
    s.encircleTotals[t.id] = 0;
    s.crystalOffsets[t.id] = 0;
    s.prevRanks[t.id] = 0;
  }
  s.round = 1;
  recomputeScores(s);
  setPhase(s, 'CHARGE', now);
  pushLog(s, now, `${teamCount}팀 · 육지 ${Object.keys(s.tiles).length}칸 보드로 시작했어요.`);
  s.seq += 1;
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 학생 행동 처리
// ---------------------------------------------------------------------------
export function legalTargets(s: AtlasState, teamId: TeamId) {
  const tiles = tileMap(s);
  const capture = [...getLegalCaptureTargets(tiles, teamId, false)] as string[];
  const shield = Object.values(s.tiles)
    .filter((t) => t.ownerTeamId === teamId && !t.isBase && !t.shield && !t.inkTrap)
    .map((t) => t.key);
  const owned = new Set(Object.values(s.tiles).filter((t) => t.ownerTeamId === teamId).map((t) => t.key));
  const ink = Object.values(s.tiles)
    .filter((t) => {
      if (t.isBase || t.shield || t.inkTrap) return false;
      if (t.ownerTeamId === teamId) return true;
      if (t.ownerTeamId !== null) return false;
      return getNeighbors(t.q, t.r).some((n: { key: string }) => owned.has(n.key));
    })
    .map((t) => t.key);
  return { CAPTURE: capture, SHIELD: shield, INK_TRAP: ink };
}

export function applyAction(
  s: AtlasState,
  playerId: string,
  action: AtlasAction,
  now: number,
  rng: () => number = Math.random,
): ActionResult {
  const p = s.players[playerId];
  if (!p) return { ok: false, error: '참가자 정보를 찾지 못했어요. 다시 입장해 주세요.' };
  if (s.pausedRemainingMs !== null) return { ok: false, error: '선생님이 잠시 멈췄어요.' };
  // 이슈 #8 B-3: 마감 시각이 지난 행동은 거절한다.
  if (s.phaseEndsAt !== null && now > s.phaseEndsAt + 300) {
    return { ok: false, error: '마감 후 도착한 행동이에요.' };
  }

  switch (action.type) {
    case 'quiz:pick': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '지금은 퀴즈 충전 시간이 아니에요.' };
      if (now < p.cooldownUntil) return { ok: false, error: '오답 대기 중이에요. 잠시 후 다시 골라 주세요.' };
      if (!['easy', 'medium', 'hard'].includes(action.difficulty)) return { ok: false, error: '난이도를 다시 골라 주세요.' };
      const q = pickQuestion(s, p, action.difficulty, rng);
      if (!q) return { ok: false, error: '문제가 없어요. 선생님께 알려 주세요.' };
      p.currentQuestionId = q.id;
      p.currentDifficulty = action.difficulty;
      p.seenQuestionIds = [...p.seenQuestionIds.slice(-30), q.id];
      s.seq += 1;
      return { ok: true };
    }
    case 'quiz:answer': {
      if (s.phase !== 'CHARGE') return { ok: false, error: '지금은 퀴즈 충전 시간이 아니에요.' };
      const q = findQ(s, p.currentQuestionId);
      if (!q || q.id !== action.questionId) return { ok: false, error: '이미 처리한 문제예요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      let gained = 0;
      if (correct) {
        const diff = p.currentDifficulty ?? q.difficulty;
        gained = QUIZ_REWARD[diff] * (q.bonus === 'GOLD' ? 2 : 1);
        p.streak += 1;
        if (p.streak % 2 === 0) gained += COMBO_BONUS;
        p.correct += 1;
      } else {
        p.streak = 0;
        p.wrong += 1;
        p.cooldownUntil = now + WRONG_COOLDOWN_MS;
      }
      p.paint += gained;
      p.paintEarned += gained;
      p.lastResult = { correct, gained, answer: q.answer, explanation: q.explanation, at: now };
      p.currentQuestionId = null;
      p.currentDifficulty = null;
      s.seq += 1;
      return { ok: true, notice: correct ? `정답! 물감 +${gained}` : `오답이에요. 정답: ${q.answer}` };
    }
    case 'deploy:set': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      const tile = s.tiles[action.tileKey];
      if (!tile) return { ok: false, error: '없는 타일이에요.' };
      if (!['CAPTURE', 'SHIELD', 'INK_TRAP'].includes(action.action)) return { ok: false, error: '행동을 다시 골라 주세요.' };
      const legal = legalTargets(s, p.teamId)[action.action];
      if (!legal.includes(tile.key)) return { ok: false, error: `${tile.label}에는 이 행동을 할 수 없어요.` };
      // 이슈 #8 R-1: 물감은 0 이상 보유량 이하 정수
      const cost = action.action === 'SHIELD' ? SHIELD_COST : action.action === 'INK_TRAP' ? INK_TRAP_COST : action.paint;
      if (!isInt(cost) || cost < 0) return { ok: false, error: '물감은 0 이상의 정수로 정해 주세요.' };
      if (cost > p.paint) return { ok: false, error: `물감이 부족해요. (보유 ${p.paint})` };
      if (action.action === 'CAPTURE' && tile.ownerTeamId !== p.teamId) {
        const min = minInvestFor(tile.terrain);
        // 팀원 합산으로 최소량을 채울 수 있으므로 개인 최소는 1로 두고, 판정에서 팀 합계를 검사한다.
        if (cost < 1) return { ok: false, error: `물감을 1 이상 걸어 주세요. (팀 합계 최소 ${min})` };
      }
      const needsGate = action.action === 'CAPTURE' && (tile.terrain === 'CAPITAL' || tile.terrain === 'CRYSTAL') && !tile.firstCaptured;
      let gateQuestionId: string | null = null;
      let gateCorrect: boolean | null = null;
      if (needsGate) {
        p.gateResults ??= {};
        const prev = p.gateResults[tile.key];
        if (prev) {
          // 같은 라운드에 이미 받은 관문 문제·결과를 그대로 쓴다 (취소 후 재출격으로 다시 풀 수 없음)
          gateQuestionId = prev.questionId;
          gateCorrect = prev.correct;
        } else {
          const q = pickQuestion(s, p, 'hard', rng);
          gateQuestionId = q?.id ?? null;
          if (q) p.seenQuestionIds = [...p.seenQuestionIds.slice(-30), q.id];
          p.gateResults[tile.key] = { questionId: gateQuestionId, correct: null };
        }
      }
      p.deployment = { tileKey: tile.key, action: action.action, paint: cost, gateQuestionId, gateCorrect, updatedAt: now };
      s.seq += 1;
      return { ok: true, notice: needsGate && gateCorrect === null ? '관문 퀴즈를 풀어야 출격이 확정돼요.' : `${tile.label} 출격 등록` };
    }
    case 'deploy:gate': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      const d = p.deployment;
      const q = findQ(s, d?.gateQuestionId ?? null);
      if (!d || !q) return { ok: false, error: '관문 퀴즈가 없어요.' };
      if (d.gateCorrect !== null) return { ok: false, error: '관문 퀴즈는 한 번만 풀 수 있어요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      d.gateCorrect = correct;
      p.gateResults ??= {};
      p.gateResults[d.tileKey] = { questionId: q.id, correct };
      if (correct) p.correct += 1;
      else p.wrong += 1;
      s.seq += 1;
      return correct ? { ok: true, notice: '관문 통과!' } : { ok: true, notice: `관문 실패 · 정답: ${q.answer}` };
    }
    case 'deploy:clear': {
      if (s.phase !== 'DEPLOY') return { ok: false, error: '지금은 출격 시간이 아니에요.' };
      p.deployment = null;
      s.seq += 1;
      return { ok: true };
    }
    case 'lightning:answer': {
      if (s.phase !== 'LIGHTNING') return { ok: false, error: '번개 퀴즈 시간이 아니에요.' };
      const q = findQ(s, p.lightningQuestionId);
      if (!q) return { ok: false, error: '번개 퀴즈 대상이 아니에요.' };
      if (p.lightningCorrect !== null) return { ok: false, error: '이미 답했어요.' };
      const correct = gradeAnswer(q, String(action.answer ?? ''));
      recordAttempt(s, q.id, correct);
      p.lightningCorrect = correct;
      if (correct) p.correct += 1;
      else p.wrong += 1;
      s.seq += 1;
      return { ok: true, notice: correct ? '번개 정답! 전투력 +20' : `오답 · 정답: ${q.answer}` };
    }
    default:
      return { ok: false, error: '알 수 없는 행동이에요.' };
  }
}

// ---------------------------------------------------------------------------
// 단계 전환
// ---------------------------------------------------------------------------
function captureDeployments(s: AtlasState) {
  return Object.values(s.players).filter((p) => p.deployment?.action === 'CAPTURE');
}

/** 2팀 이상이 같은 타일에 출격했거나, 남의 땅을 공격하면서 주인 팀도 수비 출격한 타일 */
function contestedTileKeys(s: AtlasState): Set<string> {
  const byTile = new Map<string, Set<TeamId>>();
  for (const p of captureDeployments(s)) {
    const k = p.deployment!.tileKey;
    if (!byTile.has(k)) byTile.set(k, new Set());
    byTile.get(k)!.add(p.teamId);
  }
  return new Set([...byTile.entries()].filter(([, teams]) => teams.size >= 2).map(([k]) => k));
}

function beginRound(s: AtlasState, now: number) {
  // 이월 상한(30) → 크리스탈 보너스 순환 분배 (감사 #5)
  for (const t of s.teams) {
    // 이월 상한(30)은 접속 여부와 상관없이 팀원 전원에게 적용한다.
    for (const m of playersOf(s, t.id)) m.paint = Math.min(Math.max(0, Math.floor(m.paint)), 30);
    const members = playersOf(s, t.id).filter((p) => p.connected || p.isBot);
    if (!members.length) continue;
    const crystals = Object.values(s.tiles).filter((x) => x.terrain === 'CRYSTAL' && x.ownerTeamId === t.id).length;
    const res = distributeCrystalBonus(members.map((m) => m.paint), crystals, s.crystalOffsets[t.id] ?? 0);
    members.forEach((m, i) => (m.paint = res.paints[i]));
    s.crystalOffsets[t.id] = res.nextOffset;
    if (crystals > 0) pushLog(s, now, `${t.name} 크리스탈 ${crystals}곳 보급 +${crystals * 30}`);
  }
  for (const p of Object.values(s.players)) {
    p.deployment = null;
    p.gateResults = {};
    p.lightningQuestionId = null;
    p.lightningCorrect = null;
    p.currentQuestionId = null;
    p.lastResult = null;
    p.streak = 0;
  }
  setPhase(s, 'CHARGE', now);
}

export function advancePhase(s: AtlasState, now: number, rng: () => number = Math.random): ActionResult {
  switch (s.phase) {
    case 'LOBBY':
      return startGame(s, now, rng);
    case 'CHARGE':
      for (const p of Object.values(s.players)) {
        p.currentQuestionId = null;
        p.currentDifficulty = null;
      }
      setPhase(s, 'DEPLOY', now);
      break;
    case 'DEPLOY': {
      const contested = contestedTileKeys(s);
      if (contested.size > 0) {
        for (const p of captureDeployments(s)) {
          if (!contested.has(p.deployment!.tileKey)) continue;
          const q = pickQuestion(s, p, 'easy', rng);
          p.lightningQuestionId = q?.id ?? null;
          p.lightningCorrect = null;
        }
        setPhase(s, 'LIGHTNING', now);
        pushLog(s, now, `충돌 ${contested.size}곳 · 번개 퀴즈 10초!`);
        break;
      }
      resolveRound(s, now);
      setPhase(s, 'REVEAL', now);
      break;
    }
    case 'LIGHTNING':
      resolveRound(s, now);
      setPhase(s, 'REVEAL', now);
      break;
    case 'REVEAL':
      if (s.round >= s.maxRounds) {
        setPhase(s, 'RESULT', now);
        pushLog(s, now, '게임 종료! 결산을 확인하세요.');
      } else {
        s.round += 1;
        beginRound(s, now);
        pushLog(s, now, `${s.round}라운드 시작${s.round === s.maxRounds ? ' · 피버! 노선 점수 2배' : ''}`);
      }
      break;
    case 'RESULT':
      return { ok: false, error: '이미 끝난 게임이에요.' };
  }
  s.seq += 1;
  return { ok: true };
}

export function togglePause(s: AtlasState, now: number) {
  if (s.phaseEndsAt === null && s.pausedRemainingMs === null) return;
  if (s.pausedRemainingMs === null) {
    s.pausedRemainingMs = Math.max(0, (s.phaseEndsAt ?? now) - now);
    s.phaseEndsAt = null;
  } else {
    s.phaseEndsAt = now + s.pausedRemainingMs;
    s.pausedRemainingMs = null;
  }
  s.seq += 1;
}

export function addSeconds(s: AtlasState, sec: number, now: number) {
  if (s.phaseEndsAt !== null) s.phaseEndsAt = Math.max(now + 1000, s.phaseEndsAt + sec * 1000);
  else if (s.pausedRemainingMs !== null) s.pausedRemainingMs = Math.max(1000, s.pausedRemainingMs + sec * 1000);
  s.seq += 1;
}

/** 호스트가 주기적으로 부른다. 시간이 끝난 단계를 넘기고 봇을 움직인다. 바뀌면 true. */
export function tick(s: AtlasState, now: number, rng: () => number = Math.random): boolean {
  const before = s.seq;
  runBots(s, now, rng);
  if (s.phaseEndsAt !== null && now >= s.phaseEndsAt) advancePhase(s, now, rng);
  return s.seq !== before;
}

// ---------------------------------------------------------------------------
// 판정 (리빌)
// ---------------------------------------------------------------------------
function teamName(s: AtlasState, id: TeamId | null | undefined) {
  return s.teams.find((t) => t.id === id)?.name ?? '중립';
}

export function resolveRound(s: AtlasState, now: number) {
  const tiles = tileMap(s);
  const lines: string[] = [];
  const players = Object.values(s.players);

  // 1) 방어 코팅·먹물 함정 설치 (비용은 설치 성공 시에만 차감, 같은 타일 중복 구매는 1회만)
  for (const p of players) {
    const d = p.deployment;
    if (!d || d.action === 'CAPTURE') continue;
    const tile = tiles.get(d.tileKey);
    if (!tile) continue;
    const owned = new Set([...tiles.values()].filter((t) => t.ownerTeamId === p.teamId).map((t) => t.key));
    const adj = getNeighbors(tile.q, tile.r).some((n: { key: string }) => owned.has(n.key));
    const res = placeTacticalDefense(tile, d.action, p.teamId, s.round, adj);
    if (res.ok) {
      p.paint = Math.max(0, p.paint - (res.cost ?? 0));
      if (d.action === 'SHIELD') lines.push(`${teamName(s, p.teamId)} · ${tile.label} 방어 코팅`);
    }
  }

  // 2) 점령 출격 → 엔진 판정 (투자 물감은 출격 시 소모)
  const deployments = players
    .filter((p) => p.deployment?.action === 'CAPTURE')
    .map((p) => {
      const d = p.deployment!;
      const paint = Math.min(d.paint, p.paint);
      p.paint -= paint;
      return {
        tileKey: d.tileKey,
        teamId: p.teamId,
        playerId: p.id,
        investedPaint: paint,
        memberCount: 1,
        lightningQuizCorrect: p.lightningCorrect === true,
        gateQuizCorrect: d.gateCorrect === true,
      };
    });
  const before = new Map([...tiles.values()].map((t) => [t.key, t.ownerTeamId]));
  const prevRanks = new Map(Object.entries(s.prevRanks));
  const { events } = resolvePhase3Round({
    tiles,
    deployments,
    prevRoundRanks: prevRanks,
    currentRound: s.round,
    teamIds: s.teams.map((t) => t.id),
    maxPaintByTeam: undefined,
  }) as { events: any[] };

  const capturedKeys: string[] = [];
  const flippedKeys: string[] = [];
  const anchorKeys: string[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'SOLO_CAPTURE':
      case 'CONFLICT_RESOLVED': {
        const changed = e.winnerTeamId && before.get(e.tileKey) !== e.winnerTeamId;
        if (changed) capturedKeys.push(e.tileKey);
        if (e.type === 'CONFLICT_RESOLVED') {
          const vs = e.contenders.map((c: any) => `${teamName(s, c.teamId)} ${c.power}`).join(' vs ');
          lines.push(`${e.tileLabel} 충돌: ${vs} → ${changed ? `${teamName(s, e.winnerTeamId)} 점령` : '변화 없음'}`);
        } else if (changed) {
          lines.push(`${teamName(s, e.winnerTeamId)} · ${e.tileLabel} 점령`);
        }
        break;
      }
      case 'SHIELD_BLOCKED':
        lines.push(`${e.tileLabel} 방어 코팅이 ${e.blockedTeams.map((t: string) => teamName(s, t)).join('·')} 공격을 막았어요`);
        break;
      case 'INK_TRAP_TRIGGERED':
        // 이슈 #8 R-7 확정: 투자 물감은 모두 소모 + 보유 물감에서 투자량의 50%를 추가로 잃는다.
        for (const v of e.victims) {
          for (const pid of v.playerIds ?? []) {
            const victim = s.players[pid];
            const d = victim?.deployment;
            if (victim && d) victim.paint = Math.max(0, victim.paint - Math.ceil(d.paint * 0.5));
          }
        }
        lines.push(`${e.tileLabel} 먹물 함정! ${e.victims.map((v: any) => teamName(s, v.teamId)).join('·')} 출격 실패`);
        break;
      case 'GATE_FAILED_NEUTRAL':
        lines.push(`${e.tileLabel} 관문 퀴즈 실패 · 중립 유지`);
        break;
      case 'BELOW_MIN_INVEST':
        lines.push(`${teamName(s, e.teamId)} · ${e.tileLabel} 물감 부족 (${e.investedPaint}/${e.minInvest})`);
        break;
      case 'ENCIRCLEMENT':
        flippedKeys.push(...e.flippedTileKeys);
        anchorKeys.push(e.anchorTileKey);
        s.encircleTotals[e.teamId] = (s.encircleTotals[e.teamId] ?? 0) + e.bonusPoints;
        lines.push(`${teamName(s, e.teamId)} · ${e.hudSummary.replace(/->/g, '→')}`);
        break;
      default:
        break;
    }
  }

  // 3) 랜드마크 노선 (누적). 마지막 라운드는 2배 (피버)
  const routeGains: Record<TeamId, number> = {};
  const fever = s.round === s.maxRounds;
  for (const t of s.teams) {
    const r = calculateLandmarkRouteBonus(tiles, t.id, fever);
    routeGains[t.id] = r.totalBonus;
    s.routeTotals[t.id] = (s.routeTotals[t.id] ?? 0) + r.totalBonus;
    if (r.totalBonus > 0) lines.push(`${t.name} 랜드마크 노선 +${r.totalBonus}${fever ? ' (피버 2배)' : ''}`);
  }

  s.tiles = Object.fromEntries(tiles.entries());
  recomputeScores(s);
  // 다음 라운드 동점 판정용 순위
  // 동점 팀은 같은 순위 (경쟁 순위: 1, 1, 3 …) — 배열 순서가 동점 판정에 영향을 주지 않도록
  s.prevRanks = competitionRanks(s);

  if (lines.length === 0) lines.push('이번 라운드는 판세 변화가 없어요.');
  s.lastReveal = { round: s.round, lines, events, capturedKeys, flippedKeys, anchorKeys, routeGains };
  for (const l of lines.slice(0, 6)) pushLog(s, now, l);
}

export function competitionRanks(s: AtlasState): Record<TeamId, number> {
  const out: Record<TeamId, number> = {};
  for (const t of s.teams) {
    const mine = s.scores[t.id]?.total ?? 0;
    out[t.id] = 1 + s.teams.filter((o) => (s.scores[o.id]?.total ?? 0) > mine).length;
  }
  return out;
}

export function recomputeScores(s: AtlasState) {
  const tiles = tileMap(s);
  for (const t of s.teams) {
    const sc = calculateTeamScore({
      tiles,
      teamId: t.id,
      cumulativeRouteBonus: s.routeTotals[t.id] ?? 0,
      cumulativeEncircleBonus: s.encircleTotals[t.id] ?? 0,
      // 마지막 라운드(피버)는 황금 수도 40 → 80점
      capitalFeverDouble: s.round === s.maxRounds && s.phase !== 'LOBBY',
    });
    s.scores[t.id] = {
      tilePoints: sc.tilePoints,
      routeBonus: sc.cumulativeRouteBonus,
      encircleBonus: sc.cumulativeEncircleBonus,
      total: sc.total,
      tiles: [...tiles.values()].filter((x) => x.ownerTeamId === t.id).length,
    };
  }
}

// ---------------------------------------------------------------------------
// 봇 (데모·시연용)
// ---------------------------------------------------------------------------
export const BOT_NAMES = ['하늘', '바다', '솔', '별', '나래', '도윤', '서아', '이안', '하린', '지호', '유나', '시우', '로아', '은우', '다온', '라온', '채원', '준', '윤슬', '태오', '가온', '마루', '아라', '새봄', '보람', '한결', '여름', '겨울', '봄', '노을'];

export function addBots(s: AtlasState, count: number, now: number) {
  const existing = Object.values(s.players).filter((p) => p.isBot).length;
  for (let i = 0; i < count; i++) {
    const n = existing + i;
    addPlayer(s, `bot_${n + 1}`, `${BOT_NAMES[n % BOT_NAMES.length]}(봇)`, { isBot: true, now });
  }
}

function runBots(s: AtlasState, now: number, rng: () => number) {
  if (s.pausedRemainingMs !== null) return;
  for (const p of Object.values(s.players)) {
    if (!p.isBot || now < p.botNextAt) continue;
    p.botNextAt = now + 1500 + Math.floor(rng() * 3500);
    if (s.phase === 'CHARGE') {
      if (p.currentQuestionId) {
        const q = findQ(s, p.currentQuestionId);
        const ok = rng() < (p.currentDifficulty === 'hard' ? 0.5 : p.currentDifficulty === 'medium' ? 0.7 : 0.85);
        const wrong = q?.choices.find((c) => c !== q.answer) ?? '모름';
        applyAction(s, p.id, { type: 'quiz:answer', questionId: q?.id ?? '', answer: ok ? q?.answer ?? '' : wrong }, now, rng);
      } else if (now >= p.cooldownUntil) {
        const r = rng();
        applyAction(s, p.id, { type: 'quiz:pick', difficulty: r < 0.4 ? 'easy' : r < 0.8 ? 'medium' : 'hard' }, now, rng);
      }
    } else if (s.phase === 'DEPLOY') {
      if (p.deployment) {
        if (p.deployment.gateQuestionId && p.deployment.gateCorrect === null) {
          const q = findQ(s, p.deployment.gateQuestionId);
          applyAction(s, p.id, { type: 'deploy:gate', answer: rng() < 0.6 ? q?.answer ?? '' : '모름' }, now, rng);
        }
        continue;
      }
      const legal = legalTargets(s, p.teamId);
      // 팀원이 이미 고른 타일에 합류하는 것을 선호 (협동 보너스)
      const mates = playersOf(s, p.teamId).filter((m) => m.deployment?.action === 'CAPTURE').map((m) => m.deployment!.tileKey);
      const r = rng();
      if (r < 0.12 && legal.SHIELD.length && p.paint >= SHIELD_COST) {
        applyAction(s, p.id, { type: 'deploy:set', tileKey: legal.SHIELD[Math.floor(rng() * legal.SHIELD.length)], action: 'SHIELD', paint: SHIELD_COST }, now, rng);
      } else if (r < 0.2 && legal.INK_TRAP.length && p.paint >= INK_TRAP_COST) {
        applyAction(s, p.id, { type: 'deploy:set', tileKey: legal.INK_TRAP[Math.floor(rng() * legal.INK_TRAP.length)], action: 'INK_TRAP', paint: INK_TRAP_COST }, now, rng);
      } else if (legal.CAPTURE.length && p.paint > 0) {
        const joinable = mates.filter((k) => legal.CAPTURE.includes(k));
        const scoreOf = (k: string) => (TERRAIN_META as any)[s.tiles[k].terrain]?.points ?? 10;
        const pool = legal.CAPTURE.slice().sort((a, b) => scoreOf(b) - scoreOf(a) + (rng() - 0.5) * 20);
        const target = joinable.length && rng() < 0.6 ? joinable[0] : pool[0];
        applyAction(s, p.id, { type: 'deploy:set', tileKey: target, action: 'CAPTURE', paint: p.paint }, now, rng);
      }
    } else if (s.phase === 'LIGHTNING') {
      if (p.lightningQuestionId && p.lightningCorrect === null) {
        const q = findQ(s, p.lightningQuestionId);
        applyAction(s, p.id, { type: 'lightning:answer', answer: rng() < 0.65 ? q?.answer ?? '' : '모름' }, now, rng);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 투영 (이슈 #8 B-2: 먹물 함정·개인 물감·출격 위치는 공개 상태에 넣지 않는다)
// ---------------------------------------------------------------------------
export function computeAwards(s: AtlasState): AtlasAwards {
  const ranked = [...s.teams].sort((a, b) => (s.scores[b.id]?.total ?? 0) - (s.scores[a.id]?.total ?? 0));
  const ps = Object.values(s.players);
  const mvp = ps.slice().sort((a, b) => b.correct - a.correct)[0];
  const earner = ps.slice().sort((a, b) => b.paintEarned - a.paintEarned)[0];
  const hardest = Object.entries(s.mistakes)
    .filter(([, m]) => m.attempts >= 2 && m.wrong > 0)
    .map(([id, m]) => ({ q: s.questions.find((q) => q.id === id), m }))
    .filter((x) => x.q)
    .sort((a, b) => b.m.wrong / b.m.attempts - a.m.wrong / a.m.attempts || b.m.attempts - a.m.attempts)
    .slice(0, 3)
    .map(({ q, m }) => ({ question: q!.question, answer: q!.answer, wrongRate: Math.round((m.wrong / m.attempts) * 100), attempts: m.attempts }));
  return {
    winnerTeamId: ranked[0]?.id ?? null,
    mvp: mvp ? { name: mvp.name, teamId: mvp.teamId, correct: mvp.correct } : null,
    topEarner: earner ? { name: earner.name, teamId: earner.teamId, earned: earner.paintEarned } : null,
    hardestQuestions: hardest,
  };
}

export function projectPublic(s: AtlasState, now: number): AtlasPublicView {
  const ranks = competitionRanks(s);
  const lobbyMembers = Object.values(s.players).map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: p.isBot }));
  return {
    game: 'color-atlas',
    phase: s.phase,
    round: s.round,
    maxRounds: s.maxRounds,
    timerEndsAt: s.phaseEndsAt,
    pausedRemainingSec: s.pausedRemainingMs !== null ? Math.ceil(s.pausedRemainingMs / 1000) : null,
    paused: s.pausedRemainingMs !== null,
    radius: s.radius,
    tiles: Object.values(s.tiles).map((t) => ({
      key: t.key,
      q: t.q,
      r: t.r,
      label: t.label,
      terrain: t.terrain,
      owner: t.ownerTeamId,
      base: t.isBase,
      shield: Boolean(t.shield),
    })),
    teams: s.teams.map((t) => ({
      id: t.id,
      name: t.name,
      main: t.main,
      header: t.header,
      headerText: t.headerText,
      border: t.border,
      score: s.scores[t.id] ?? { tilePoints: 0, routeBonus: 0, encircleBonus: 0, total: 0, tiles: 0 },
      rank: ranks[t.id] ?? 1,
      members: playersOf(s, t.id).map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: p.isBot })),
      readyCount: playersOf(s, t.id).filter((p) =>
        s.phase === 'DEPLOY' ? Boolean(p.deployment) : s.phase === 'LIGHTNING' ? p.lightningCorrect !== null : false,
      ).length,
    })),
    lastReveal: s.lastReveal ? { ...s.lastReveal, events: [] } : null,
    log: s.log.slice(0, 12).map((l) => ({ round: l.round, text: l.text })),
    feverRound: s.round === s.maxRounds && s.phase !== 'LOBBY',
    blindRanking: s.round >= s.maxRounds - 1 && s.phase !== 'RESULT' && s.phase !== 'LOBBY',
    awards: s.phase === 'RESULT' ? computeAwards(s) : null,
    playerCount: Object.keys(s.players).length,
    seq: s.seq,
    ...(s.phase === 'LOBBY' ? { lobby: lobbyMembers } : {}),
  } as AtlasPublicView;
}

export function projectPrivate(s: AtlasState, playerId: string): AtlasPrivateView | null {
  const p = s.players[playerId];
  if (!p) return null;
  const q = findQ(s, p.currentQuestionId);
  const gq = findQ(s, p.deployment?.gateQuestionId ?? null);
  const lq = findQ(s, p.lightningQuestionId);
  const legal = p.teamId ? legalTargets(s, p.teamId) : { CAPTURE: [], SHIELD: [], INK_TRAP: [] };
  const minInvest: Record<string, number> = {};
  for (const k of legal.CAPTURE) minInvest[k] = minInvestFor(s.tiles[k].terrain);
  return {
    me: { id: p.id, name: p.name, teamId: p.teamId, paint: p.paint, streak: p.streak, cooldownUntil: p.cooldownUntil, correct: p.correct, wrong: p.wrong },
    question: q ? ask(q) : null,
    lastResult: p.lastResult,
    deployment: p.deployment ? { ...p.deployment, gateQuestion: gq && p.deployment.gateCorrect === null ? ask(gq) : null } : null,
    teammates: playersOf(s, p.teamId)
      .filter((m) => m.id !== p.id)
      .map((m) => ({ id: m.id, name: m.name, deployment: m.deployment ? { tileKey: m.deployment.tileKey, action: m.deployment.action, paint: m.deployment.paint } : null })),
    teamTrapKeys: Object.values(s.tiles).filter((t) => t.inkTrap?.teamId === p.teamId).map((t) => t.key),
    legal,
    lightningQuestion: lq && p.lightningCorrect === null ? ask(lq) : null,
    lightningAnswered: p.lightningCorrect !== null,
    minInvest,
  };
}
