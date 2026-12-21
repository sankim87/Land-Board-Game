import type { JunctionEngine } from './junctionEngine.js';
import type { CsvQuestion } from '../../../platform/plugin.js';
import { getMixedSampleQuestions } from '../../../platform/csv/samples.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { getTrainTheme } from '../shared/themes.js';
import type { PublicTrainSummary } from '../shared/types.js';
import { getAdjacentEdges, getOtherStation } from '../shared/maps.js';
import { bestPath, targets, relayMap, signalOptions, type Journey } from '../shared/relayMap.js';
import { dispatchPair, starRails, STAR_POINTS } from '../shared/relayRoutes.js';
import { crossSignal, type Crossings } from '../shared/signalRace.js';
import { workBlockReason, workCost, WORK_TOLL, type RelayWork } from '../shared/relayWorks.js';
import {
  REGROUP_SECONDS,
  RELAY_ROUND_LIMIT,
  teamCount,
  departureEnergy,
  relayRates,
  type EnergyVisibility,
  type QuizOrder,
  type RelayStage,
  type RelayPublic,
  type RelayPrivate,
} from '../shared/relay.js';

interface Ticket {
  index: number;
  serial: number;
  choices: string[];
  issued: number;
  feedback?: boolean;
  next?: number;
}
interface Team extends Journey {
  // Old saved games keep unrestricted delivery until the end of that game.
  goals?: string[];
  destination?: string;
  lastRail?: string;
  marks?: string[];
  star?: boolean;
  id: string;
  miners: string[];
  drivers: string[];
  turn: number;
  steps: number;
  energy: number;
  score: number;
  earned: number;
  deliveries: number;
  ready: number;
  queued: string | null;
  passed: boolean;
  pending: boolean;
  reroute: boolean;
  acceptedRed: boolean;
  vote: number | null;
}
export interface RelayState {
  stage: RelayStage;
  balanced: boolean;
  visibility: EnergyVisibility;
  clock: number;
  last: number;
  serial: number;
  inner: string[];
  outer: string[];
  teams: Team[];
  claimed: Record<string, number>;
  options: string[][];
  votes: number[];
  red: string[];
  crossings: Crossings;
  quizOrder: QuizOrder;
  shuffleChoices: boolean;
  signals: boolean;
  /** 공사 구간 켜기 (교사 설정). 예전 저장 게임은 undefined = 끔 */
  roadworks?: boolean;
  /** 작전 회의에서 놓고 다음 운행 동안 유지되는 공사 구간 */
  works?: RelayWork[];
  /** 직전 운행에서 통행료가 발생한 역 공사 결산 */
  lastWorks?: { station: string; team: string; paid: string[] }[];
  packName: string;
  questions: CsvQuestion[];
  tickets: Record<string, Ticket>;
  seen: Record<string, number[]>;
  draws: number[];
}
const ok = { ok: true };
const fail = (error: string) => ({ ok: false, error });
function shuffled<T>(items: T[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function draw(r: RelayState, pid: string, round: number) {
  const seen = (r.seen[pid] ??= []);
  const last = seen.slice(-3);
  const level = ['easy', 'medium', 'medium', 'hard'][Math.min(round, 4) - 1];
  const all = r.questions.map((q, i) => ({ q, i })),
    fresh = all.filter((x) => !last.includes(x.i));
  const choices = fresh.length ? fresh : all.filter((x) => x.i !== seen.at(-1));
  const tier = choices.filter((x) => x.q.difficulty === level);
  const pool = r.quizOrder !== 'random' && tier.length ? tier : choices.length ? choices : all;
  const weights = pool.map(
    ({ i }) => 1 / (1 + 3 * seen.filter((n) => n === i).length) / (1 + 0.25 * r.draws[i]),
  );
  let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
  const { q, i } =
    r.quizOrder === 'sequence'
      ? all[seen.length % all.length]
      : (pool.find((_, k) => (pick -= weights[k]) <= 0) ?? pool[0]);
  seen.push(i);
  r.draws[i]++;
  r.tickets[pid] = {
    index: i,
    serial: ++r.serial,
    issued: r.clock,
    choices: r.shuffleChoices !== false && q.type === 'choice' ? shuffled(q.choices) : q.choices,
  };
}
function rules(r: RelayState) {
  return r.balanced ? relayRates.balanced : relayRates.standard;
}
function visible(r: RelayState) {
  return (
    r.visibility === 'live' ||
    (r.visibility === 'meeting' && ['plan', 'vote', 'reveal'].includes(r.stage))
  );
}
function validScope(v: unknown): v is EnergyVisibility {
  return v === 'live' || v === 'meeting' || v === 'private';
}
function goals(t: Team, r: RelayState) {
  return t.goals ?? targets(t, r);
}
function next(t: Team, r: RelayState) {
  return t.destination ? [t.destination] : goals(t, r);
}
function start(e: JunctionEngine, m: Record<string, unknown>) {
  if (e.phase !== 'LOBBY' || e.relay) return fail('대기실에서 시작해 주세요.');
  const members = [...e.participants.values()].filter((p) => !p.kicked && !p.isSpectator);
  if (members.length < 2 || members.length > 30) return fail('2~30명이 탑승해 주세요.');
  const size = m.size;
  if (size !== '6x6' && size !== '8x8' && size !== '10x10') return fail('지도 크기를 골라 주세요.');
  const { map, inner, outer, starts } = relayMap(size);
  const n = teamCount(members.length),
    positions = shuffled(starts.slice(0, n));
  const teams: Team[] = positions.map((at, i) => {
    const ids = shuffled(members.filter((_, j) => j % n === i).map((p) => p.id));
    const split = Math.floor(ids.length / 2);
    return {
      id: 'relay-' + i,
      at,
      visited: [],
      goals: dispatchPair(map, { inner, outer }, at, 0),
      miners: ids.slice(0, split),
      drivers: ids.slice(split),
      turn: 0,
      steps: 0,
      energy: 0,
      score: 0,
      earned: 0,
      deliveries: 0,
      ready: 2,
      queued: null,
      passed: false,
      pending: false,
      reroute: false,
      acceptedRed: false,
      vote: null,
    };
  });
  const questions = m.mixed === true ? getMixedSampleQuestions() : e.questions;
  if (!questions.length) return fail('문제팩을 확인해 주세요.');
  e.map = map;
  e.trains.clear();
  e.playerToTrainId.clear();
  e.lastResolution = null;
  e.publicPostings.clear();
  e.offers.clear();
  e.round = 1;
  e.totalRounds = 4;
  e.paused = false;
  e.phase = 'QUIZ';
  e.isPractice = false;
  e.tutorialSync.active = false;
  e.relay = {
    stage: 'drive',
    balanced: m.balanced === true,
    visibility: validScope(m.visibility) ? m.visibility : 'private',
    clock: 0,
    last: Date.now(),
    serial: 0,
    inner,
    outer,
    teams,
    claimed: {},
    options: [],
    votes: [],
    red: [],
    crossings: {},
    quizOrder: m.quizOrder === 'sequence' || m.quizOrder === 'random' ? m.quizOrder : 'tiered',
    shuffleChoices: m.shuffleChoices !== false,
    signals: m.signals === true && n >= 2,
    roadworks: m.roadworks === true && n >= 2,
    works: [],
    packName: m.mixed === true ? '통합 샘플 90문항' : e.csvPackName,
    questions,
    tickets: {},
    seen: {},
    draws: questions.map(() => 0),
  };
  setStage(e, 'drive', 60);
  return ok;
}
function setStage(e: JunctionEngine, stage: RelayStage, duration: number) {
  const r = e.relay!;
  r.stage = stage;
  r.clock = 0;
  e.phaseDurationSec = e.timerRemainingSec = duration;
  e.timerEndsAt = duration && !e.paused ? r.last + duration * 1000 : null;
  if (stage === 'finish') e.phase = 'DEBRIEF';
  if (stage === 'drive') {
    r.lastWorks = [];
    if (e.round === 3) r.claimed = {};
    if (e.round !== 3) r.red = [];
    for (const t of r.teams) {
      if (e.round > 1) {
        t.energy += departureEnergy(Math.max(...r.teams.map((x) => x.score)) - t.score, rules(r).assist);
        [t.miners, t.drivers] = [shuffled(t.drivers), shuffled(t.miners)];
      }
      t.turn = 0;
      t.ready = 2;
      t.earned = 0;
      t.passed = false;
      t.reroute = false;
      t.acceptedRed = false;
      t.queued = null;
      for (const p of t.miners) draw(r, p, e.round);
    }
  }
}
function advance(e: JunctionEngine) {
  const r = e.relay!;
  switch (r.stage) {
    case 'drive':
      r.tickets = {};
      r.lastWorks = (r.works ?? [])
        .filter((w) => w.paid.length > 0)
        .map((w) => ({ station: w.station, team: w.team, paid: [...w.paid] }));
      r.works = [];
      r.red = [];
      r.crossings = {};
      r.options = [];
      if (r.teams[0]?.goals && r.balanced && e.round < e.totalRounds) {
        for (const t of r.teams) t.marks = starRails(r.teams, t.score);
      }
      for (const t of r.teams) {
        t.lastRail = undefined;
        t.queued = null;
        t.reroute = false;
        t.acceptedRed = false;
      }
      if (e.round >= e.totalRounds) return setStage(e, 'finish', 0);
      if (e.round === 2 && r.signals) {
        r.options = signalOptions(
          e.map,
          r.teams.map((t) => bestPath(e.map, t.at, next(t, r))),
          Math.random,
        );
      }
      return setStage(e, 'plan', REGROUP_SECONDS + 30);
    case 'plan':
      if (r.options[0]?.length) return setStage(e, 'vote', 15);
      break;
    case 'vote': {
      const votes = [0, 1].map((i) => r.teams.filter((t) => t.vote === i).length);
      r.votes = votes;
      r.red = votes[0] === votes[1] ? [] : r.options[votes[0] > votes[1] ? 0 : 1];
      return setStage(e, 'reveal', 10);
    }
    case 'finish':
      return;
  }
  e.round++;
  setStage(e, 'drive', 60);
}
function submit(r: RelayState, t: Team, pid: string, correct: boolean) {
  const q = r.tickets[pid];
  if (correct) t.energy += rules(r).bonus / t.miners.length;
  q.feedback = correct;
  q.next = Math.max(r.clock + 1, q.issued + (correct ? 5 : 8));
}
function connected(e: JunctionEngine, p: string) {
  const user = e.participants.get(p);
  return user?.connected || user?.isBot;
}
function representative(e: JunctionEngine, t: Team) {
  const current = driver(e, t);
  return !e.participants.get(current)?.isBot
    ? current
    : ([...t.drivers, ...t.miners].find((p) => connected(e, p) && !e.participants.get(p)?.isBot) ??
        current);
}
function driver(e: JunctionEngine, t: Team) {
  for (let i = 0; i < t.drivers.length; i++) {
    const pid = t.drivers[(t.turn + i) % t.drivers.length];
    if (connected(e, pid)) return pid;
  }
  return t.miners.find((p) => connected(e, p)) ?? t.drivers[t.turn];
}
// If the entire power crew drops out, the active driver may answer one existing ticket.
// Reuse the same ticket and serial so reconnecting never pays a second bonus.
function ticketOwner(e: JunctionEngine, t: Team, pid: string) {
  if (t.miners.includes(pid)) return pid;
  if (!t.miners.some((p) => connected(e, p)) && driver(e, t) === pid) return t.miners[0];
}
function move(e: JunctionEngine, t: Team) {
  const r = e.relay!;
  if (!t.queued) return;
  const signal = r.red.includes(t.queued);
  const first = r.crossings?.[t.queued];
  // A reservation on a free line never silently spends a point after a rival takes it.
  if (
    signal &&
    !t.passed &&
    first &&
    first.second < r.clock &&
    !first.owners.includes(t.id) &&
    !t.acceptedRed &&
    !e.participants.get(driver(e, t))?.isBot
  ) {
    t.queued = null;
    t.reroute = true;
    return;
  }
  if (t.energy < 100 || r.clock < t.ready) return;
  if (signal && crossSignal((r.crossings ??= {}), t.queued, t.id, r.clock) && !t.passed) {
    t.passed = true;
    t.pending = true;
  }
  t.acceptedRed = false;
  t.reroute = false;
  if (t.goals && r.balanced) {
    t.lastRail = t.queued;
    if (t.marks?.includes(t.queued)) t.star = true;
  }
  t.at = getOtherStation(e.map.edges[t.queued], t.at);
  t.queued = null;
  t.steps++;
  t.energy -= 100;
  t.ready = r.clock + 2;
  t.turn = (t.drivers.indexOf(driver(e, t)) + 1) % t.drivers.length;
  if (t.goals ? t.destination === t.at : targets(t, r).includes(t.at)) {
    r.claimed[t.at] ??= e.round * 10000 + r.clock;
    const value =
      (r.claimed[t.at] === e.round * 10000 + r.clock ? 5 : 3) +
      (t.star ? STAR_POINTS : 0) -
      Number(!!t.pending);
    t.star = false;
    t.pending = false;
    t.score += value;
    t.earned += value;
    t.deliveries++;
    if (t.goals) {
      t.destination = undefined;
      t.goals = dispatchPair(e.map, r, t.at, t.deliveries);
      payToll(r, t, t.at);
      return;
    }
    t.visited.push(t.at);
    if (t.visited.length === 8) t.visited = [];
    payToll(r, t, t.at);
  }
}
// 다른 모둠의 공사 역에 배송하면 1점을 공사 모둠에 넘긴다. 배송 점수를 먼저 더한 뒤 낸다.
// 공사 한 곳에 모둠마다 한 번, 0점 아래로는 내려가지 않는다.
function payToll(r: RelayState, t: Team, station: string) {
  const work = r.works?.find((w) => w.station === station && w.team !== t.id && !w.paid.includes(t.id));
  if (!work) return;
  work.paid.push(t.id);
  const owner = r.teams.find((x) => x.id === work.team);
  const toll = Math.min(WORK_TOLL, t.score);
  if (!owner || !toll) return;
  t.score -= toll;
  t.earned -= toll;
  owner.score += toll;
  owner.earned += toll;
}
/** 공사 걸기·옮기기·취소. station이 null이면 취소하고 에너지를 돌려준다. */
function placeWork(e: JunctionEngine, t: Team, station: string | null) {
  const r = e.relay!;
  if (!r.roadworks) return fail('이번 경기에는 공사가 꺼져 있어요.');
  if (r.stage !== 'plan' || r.clock < REGROUP_SECONDS) return fail('작전 회의 때만 걸 수 있어요.');
  if (e.round >= e.totalRounds) return fail('마지막 운행이 끝났어요.');
  const works = (r.works ??= []);
  const mine = works.find((w) => w.team === t.id);
  if (station === null) {
    if (!mine) return fail('건 공사가 없어요.');
    t.energy += mine.cost;
    works.splice(works.indexOf(mine), 1);
    return ok;
  }
  const reason = workBlockReason(station, [...r.inner, ...r.outer], r.teams.map((x) => x.at), works, t.id);
  if (reason) return fail(reason);
  const cost = mine?.cost ?? workCost(r.teams, t.id);
  if (!mine && t.energy < cost) return fail('에너지가 ' + cost + ' E 필요해요.');
  if (mine) mine.station = station;
  else {
    t.energy -= cost;
    works.push({ station, team: t.id, cost, paid: [] });
  }
  return ok;
}
// 봇 대표: 회의가 열리면 절반 확률로 앞선 경쟁 모둠의 두 후보 역 중 가까운 곳에 공사를 건다.
// 실제 학생처럼 상대가 고른 역(비공개)은 보지 않고 공개된 두 후보만 본다.
function botWork(e: JunctionEngine, t: Team) {
  const r = e.relay!;
  if (r.works?.some((w) => w.team === t.id) || Math.random() < 0.5) return;
  if (t.energy < workCost(r.teams, t.id)) return;
  const rivals = r.teams.filter((x) => x.id !== t.id).sort((a, b) => b.score - a.score);
  for (const rival of rivals.slice(0, 2)) {
    const near = goals(rival, r)
      .map((g) => ({ g, d: bestPath(e.map, rival.at, [g]).length }))
      .sort((a, b) => a.d - b.d);
    for (const { g } of near) if (placeWork(e, t, g).ok) return;
  }
}
function tick(e: JunctionEngine) {
  const r = e.relay!;
  r.clock++;
  e.timerRemainingSec--;
  if (r.stage === 'plan' && r.roadworks && r.clock === REGROUP_SECONDS && e.round < e.totalRounds)
    for (const t of r.teams) if (e.participants.get(representative(e, t))?.isBot) botWork(e, t);
  if (r.stage === 'drive')
    for (const t of r.teams) {
      for (const pid of t.miners) {
        const q = r.tickets[pid];
        if (r.clock - q.issued <= 16) t.energy += rules(r).rate / t.miners.length;
        if (q.next !== undefined && q.next <= r.clock) draw(r, pid, e.round);
        else if (e.participants.get(pid)?.isBot && q.feedback === undefined && r.clock - q.issued >= 6)
          submit(r, t, pid, Math.random() < 0.7);
      }
      if (!t.queued && e.participants.get(driver(e, t))?.isBot) {
        if (t.goals && !t.destination) {
          const toll = (g: string) =>
            r.works?.some((w) => w.station === g && w.team !== t.id && !w.paid.includes(t.id)) ? 1 : 0;
          const value = (g: string) => ((r.claimed[g] ? 3 : 5) - toll(g)) / bestPath(e.map, t.at, [g]).length;
          const [a, b] = t.goals;
          t.destination = value(a) >= value(b) ? a : b;
        }
        t.queued = bestPath(e.map, t.at, next(t, r))[0];
      }
      move(e, t);
    }
  if (!e.timerRemainingSec) advance(e);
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
      return { ok: true, notice: '로비로 돌아왔어요.' };
    }
    if (action === 'teacher:advancePhase') {
      if (synced.phaseChanged) return ok;
      if (r.stage === 'finish') return fail('경기가 끝났어요.');
      r.last = Date.now();
      advance(e);
      e.timerEndsAt = e.paused || !e.timerRemainingSec ? null : r.last + e.timerRemainingSec * 1000;
      return ok;
    }
    if (r.stage === 'finish') return fail('경기가 끝났어요.');
    if (action === 'teacher:energyVisibility' && validScope(m.visibility)) {
      r.visibility = m.visibility;
      return ok;
    }
    if (action === 'teacher:togglePause') {
      e.paused = !e.paused;
      r.last = Date.now();
    } else if (action === 'teacher:setTotalRounds') {
      if (m.totalRounds !== e.totalRounds + 1 || e.totalRounds >= RELAY_ROUND_LIMIT)
        return fail('라운드 수를 다시 확인해 주세요.');
      e.totalRounds++;
    } else if (action === 'teacher:adjustTimer') {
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
  const t = r.teams.find((t) => t.miners.includes(pid) || t.drivers.includes(pid));
  if (!t) return fail('관전 중이에요.');
  if (
    action === 'student:relayVote' &&
    r.stage === 'vote' &&
    representative(e, t) === pid &&
    (m.vote === 0 || m.vote === 1)
  ) {
    t.vote = m.vote;
    return ok;
  }
  if (action === 'student:relayWork') {
    if (representative(e, t) !== pid) return fail('모둠 대표만 공사를 걸 수 있어요.');
    if (m.station !== null && typeof m.station !== 'string') return fail('역을 다시 골라 주세요.');
    return placeWork(e, t, m.station);
  }
  if (r.stage !== 'drive') return fail('작전 시간이에요.');
  const owner = ticketOwner(e, t, pid);
  if (action === 'student:relayAnswer' && owner) {
    const q = r.tickets[owner];
    if (
      !q ||
      q.serial !== m.serial ||
      q.feedback !== undefined ||
      typeof m.answer !== 'string' ||
      !m.answer.trim() ||
      m.answer.length > 512
    )
      return fail('문제를 다시 확인해 주세요.');
    submit(r, t, owner, gradeAnswer(r.questions[q.index], m.answer));
  } else if (action === 'student:relayDestination' && driver(e, t) === pid && m.steps === t.steps) {
    if (t.destination || typeof m.station !== 'string' || !t.goals?.includes(m.station))
      return fail('제시된 두 역 중 한 곳만 골라 주세요.');
    t.destination = m.station;
  } else if (action === 'student:relayDrive' && driver(e, t) === pid && m.steps === t.steps) {
    if (t.goals && !t.destination) return fail('먼저 배송역을 골라 주세요.');
    if (m.edge !== null && !getAdjacentEdges(e.map, t.at).some((x) => x.id === m.edge))
      return fail('이웃한 역만 고를 수 있어요.');
    t.queued = m.edge as string | null;
    t.acceptedRed = m.acceptRed === true;
    t.reroute = false;
  } else return fail('담당과 차례를 확인해 주세요.');
  move(e, t);
  return ok;
}
export function relayPublic(e: JunctionEngine): RelayPublic {
  const r = e.relay!;
  const name = (pid: string) => e.participants.get(pid)?.name ?? '–';
  return {
    stage: r.stage,
    paired: !!r.teams[0]?.goals,
    visibility: r.visibility ?? 'private',
    balanced: !!r.balanced,
    inner: r.inner,
    outer: r.outer,
    signals: r.signals,
    roadworks: !!r.roadworks,
    works: (r.works ?? []).map((w) => ({ station: w.station, team: w.team, paid: [...w.paid] })),
    lastWorks: (r.lastWorks ?? []).map((w) => ({ station: w.station, team: w.team, paid: [...w.paid] })),
    claimed: Object.keys(r.claimed),
    options: r.stage === 'vote' || r.stage === 'plan' ? r.options : [],
    red: r.red,
    owners: Object.fromEntries(Object.entries(r.crossings ?? {}).map(([id, c]) => [id, c.owners])),
    quizOrder: r.quizOrder ?? 'tiered',
    shuffleChoices: r.shuffleChoices !== false,
    votes: r.votes,
    teams: r.teams.map((t) => ({
      id: t.id,
      energy: visible(r) ? Math.floor(t.energy) : null,
      goals: goals(t, r),
      earned: t.earned,
      pending: !!t.pending,
      passed: t.passed,
      driver: name(r.stage === 'vote' || r.stage === 'plan' ? representative(e, t) : driver(e, t)),
      miners: t.miners.map(name),
      drivers: t.drivers.map(name),
      steps: t.steps,
    })),
  };
}
export function relayTrains(e: JunctionEngine): PublicTrainSummary[] {
  return e.relay!.teams.map((t, i) => {
    const theme = getTrainTheme(i),
      members = [...t.miners, ...t.drivers];
    return {
      ...theme,
      id: t.id,
      displayName: theme.numberLabel + '호',
      isPair: true,
      memberNames: members.map((p) => e.participants.get(p)?.name ?? '–'),
      stationId: t.at,
      currentDestinationId: '',
      currentDestinationLabel: t.goals ? '두 역 중 하나' : '자유 배송',
      score: t.score,
      deliveriesCompleted: t.deliveries,
      passContributionsCount: 0,
      priorityRank: i + 1,
      hasPriorityBoost: false,
      isReady: visible(e.relay!) && t.energy >= 100,
      connectedCount: members.filter((p) => connected(e, p)).length,
    };
  });
}
export function relayPrivate(e: JunctionEngine, pid: string): RelayPrivate | undefined {
  const r = e.relay!,
    t = r.teams.find((t) => t.miners.includes(pid) || t.drivers.includes(pid));
  if (!t) return;
  const owner = ticketOwner(e, t, pid),
    ticket = owner ? r.tickets[owner] : undefined,
    q = ticket && r.questions[ticket.index],
    turn = driver(e, t) === pid;
  return {
    id: t.id,
    energy: t.energy,
    role: t.miners.includes(pid) ? 'power' : 'driver',
    myTurn: turn,
    destination: t.destination,
    marks: t.marks,
    star: t.star,
    representative: representative(e, t) === pid,
    queued: t.queued,
    reroute: !!t.reroute,
    vote: t.vote,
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
