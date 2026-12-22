import type { JunctionEngine } from './junctionEngine.js';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import { getTrainTheme } from '../shared/themes.js';
import type { PublicTrainSummary } from '../shared/types.js';
import { relayMap } from '../shared/relayMap.js';
import { turnTerrain } from '../shared/turnMap.js';
import {
  RELAY_ROUND_LIMIT,
  teamCount,
  type EnergyVisibility,
  type RelayPublic,
  type RelayPrivate,
} from '../shared/relay.js';
import { TURN_ROUNDS, turnGoals, turnRing } from '../shared/relayTurns.js';
import { connected, fail, ok, shuffled, type RelayState, type Team } from './relayCore.js';
import {
  advanceTurn,
  createTurns,
  everyoneReady,
  openMeeting,
  tickTurn,
  turnAction,
  turnPrivate,
  turnPublic,
} from './turns.js';

export type { RelayState } from './relayCore.js';

function visible(r: RelayState) {
  return (
    r.visibility === 'live' || (r.visibility === 'meeting' && (r.stage === 'meet' || r.stage === 'commit'))
  );
}
function validScope(v: unknown): v is EnergyVisibility {
  return v === 'live' || v === 'meeting' || v === 'private';
}
export function teamOf(e: JunctionEngine, pid: string) {
  return e.relay?.teams.find((t) => t.miners.includes(pid));
}
/** 모둠 열차 번호(01~08). 관전 학생은 null */
export function trainNumberOf(e: JunctionEngine, pid: string) {
  const i = e.relay?.teams.findIndex((t) => t.miners.includes(pid)) ?? -1;
  return i < 0 ? null : getTrainTheme(i).numberLabel;
}
function start(e: JunctionEngine, m: Record<string, unknown>) {
  if (e.phase !== 'LOBBY' || e.relay) return fail('대기실에서 시작해 주세요.');
  const members = [...e.participants.values()].filter((p) => !p.kicked && !p.isSpectator);
  if (members.length < 2 || members.length > 30) return fail('2~30명이 탑승해 주세요.');
  const size = m.size;
  if (size !== '8x8' && size !== '10x10') return fail('지도 크기를 골라 주세요.');
  const questions = m.mixed === true ? getMixedSampleQuestions() : e.questions;
  if (!questions.length) return fail('문제팩을 확인해 주세요.');
  const { map: base, starts } = relayMap(size);
  const ring = turnRing(base, size);
  const map = turnTerrain(base, ring, starts);
  const n = teamCount(members.length);
  const teams: Team[] = shuffled(starts.slice(0, n)).map((at, i) => ({
    id: 'relay-' + i,
    at,
    goals: turnGoals(map, ring, at),
    miners: shuffled(members.filter((_, j) => j % n === i).map((p) => p.id)),
    steps: 0,
    energy: 0,
    score: 0,
    earned: 0,
    deliveries: 0,
  }));
  e.map = map;
  e.round = 1;
  e.totalRounds = TURN_ROUNDS;
  e.paused = false;
  e.phase = 'PLAY';
  e.relay = {
    stage: 'meet',
    balanced: m.balanced === true,
    visibility: validScope(m.visibility) ? m.visibility : 'private',
    clock: 0,
    last: Date.now(),
    serial: 0,
    teams,
    claimed: {},
    quizOrder: m.quizOrder === 'sequence' || m.quizOrder === 'random' ? m.quizOrder : 'tiered',
    shuffleChoices: m.shuffleChoices !== false,
    turn: createTurns({ teams }, ring),
    packName: m.mixed === true ? '통합 샘플 90문항' : e.csvPackName,
    questions,
    tickets: {},
    seen: {},
    draws: questions.map(() => 0),
  };
  openMeeting(e);
  return ok;
}
function tick(e: JunctionEngine) {
  e.relay!.clock++;
  e.timerRemainingSec--;
  tickTurn(e);
  if (!e.timerRemainingSec) advanceTurn(e);
}
export function syncRelay(e: JunctionEngine, now = Date.now()) {
  const r = e.relay!,
    before = r.stage,
    was = r.last;
  while (!e.paused && r.stage !== 'finish' && r.last + 1000 <= now) {
    r.last += 1000;
    tick(e);
  }
  return { phaseChanged: before !== r.stage, newPhase: e.phase, changed: was !== r.last };
}
export function relayAction(
  e: JunctionEngine,
  role: string,
  pid: string | undefined,
  action: string,
  m: Record<string, unknown>,
) {
  if (action === 'teacher:startRelay')
    return role === 'teacher' ? start(e, m) : fail('교사만 시작할 수 있어요.');
  const r = e.relay!;
  const synced = syncRelay(e);
  if (role === 'teacher') {
    if (action === 'teacher:returnToLobby') {
      e.returnToLobby();
      return { ok: true, notice: '대기실로 돌아왔어요.' };
    }
    if (action === 'teacher:advancePhase') {
      if (synced.phaseChanged) return ok;
      if (r.stage === 'finish') return fail('경기가 끝났어요.');
      r.last = Date.now();
      advanceTurn(e);
      e.timerEndsAt = e.paused || !e.timerRemainingSec ? null : r.last + e.timerRemainingSec * 1000;
      return ok;
    }
    if (r.stage === 'finish') return fail('경기가 끝났어요.');
    if (action === 'teacher:energyVisibility' && validScope(m.visibility)) {
      r.visibility = m.visibility;
      return ok;
    }
    if (action === 'teacher:togglePause') {
      // paused를 함께 보내면 그 상태로 맞춘다. 같은 요청이 겹치거나 늦게 와도 뒤집히지 않는다.
      const paused = typeof m.paused === 'boolean' ? m.paused : !e.paused;
      if (paused === e.paused) return ok;
      e.paused = paused;
      r.last = Date.now();
    } else if (action === 'teacher:setTotalRounds') {
      if (m.totalRounds !== e.totalRounds + 1 || e.totalRounds >= RELAY_ROUND_LIMIT)
        return fail('라운드 수를 다시 확인해 주세요.');
      e.totalRounds++;
    } else if (action === 'teacher:adjustTimer') {
      if (r.stage === 'watch') return fail('관람 시간은 동선 길이에 맞춰 정해져요.');
      if (synced.phaseChanged || (m.stage && m.stage !== r.stage) || (m.round && m.round !== e.round))
        return fail('단계가 바뀌었어요. 남은 시간을 확인해 주세요.');
      const delta = m.deltaSec ?? 15;
      if (delta !== 15 && delta !== -15) return fail('15초씩 조정해 주세요.');
      const remaining = Math.max(1, Math.min(600, e.timerRemainingSec + delta));
      e.phaseDurationSec += remaining - e.timerRemainingSec;
      e.timerRemainingSec = remaining;
    } else return fail('사용할 수 없는 명령이에요.');
    e.timerEndsAt = e.paused || !e.timerRemainingSec ? null : r.last + e.timerRemainingSec * 1000;
    return ok;
  }
  if (role !== 'student' || !pid || e.paused || m.round !== e.round)
    return fail('지금은 조작할 수 없어요.');
  const t = teamOf(e, pid);
  if (!t) return fail('관전 중이에요.');
  const result = turnAction(e, t, pid, action, m);
  if (result.ok && everyoneReady(e)) {
    r.last = Date.now();
    advanceTurn(e);
  }
  return result;
}
export function relayPublic(e: JunctionEngine): RelayPublic {
  const r = e.relay!;
  const name = (pid: string) => e.participants.get(pid)?.name ?? '–';
  return {
    stage: r.stage,
    turn: turnPublic(e),
    visibility: r.visibility,
    balanced: r.balanced,
    ring: r.turn.ring,
    claimed: Object.keys(r.claimed),
    quizOrder: r.quizOrder,
    shuffleChoices: r.shuffleChoices,
    teams: r.teams.map((t) => ({
      id: t.id,
      energy: visible(r) ? Math.floor(Math.max(0, t.energy) + 1e-6) : null,
      goals: t.goals,
      earned: t.earned,
      miners: t.miners.map(name),
      steps: t.steps,
    })),
  };
}
export function relayTrains(e: JunctionEngine): PublicTrainSummary[] {
  return e.relay!.teams.map((t, i) => {
    const theme = getTrainTheme(i);
    return {
      ...theme,
      id: t.id,
      displayName: theme.numberLabel + '호',
      memberNames: t.miners.map((p) => e.participants.get(p)?.name ?? '–'),
      stationId: t.at,
      score: t.score,
      deliveriesCompleted: t.deliveries,
      isReady: visible(e.relay!) && t.energy + 1e-6 >= 100,
      connectedCount: t.miners.filter((p) => connected(e, p)).length,
    };
  });
}
export function relayPrivate(e: JunctionEngine, pid: string): RelayPrivate | undefined {
  const r = e.relay!,
    t = teamOf(e, pid);
  if (!t) return;
  const ticket = r.tickets[pid],
    q = ticket && r.questions[ticket.index];
  return {
    id: t.id,
    // 별길은 신호 담당 폰(turn.stars)에만 보낸다. 말로 알려 주는 것이 신호 담당의 일이다.
    turn: turnPrivate(e, t, pid),
    energy: t.energy,
    destination: t.destination,
    star: t.star,
    question:
      q && ticket
        ? {
            id: q.id,
            question: q.question,
            choices: ticket.choices,
            type: q.type,
            difficulty: q.difficulty,
            category: q.category,
            hint: q.hint,
            serial: ticket.serial,
            charging: Math.max(0, 16 - r.clock + ticket.issued),
            feedback: ticket.feedback,
            correctAnswer: ticket.feedback === undefined ? undefined : q.answer,
          }
        : undefined,
  };
}
