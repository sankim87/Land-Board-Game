// 턴제 배송 엔진: 회의(동선) → 채굴(모두 퀴즈) → 확정(이동과 길막기) → 관람(한 칸씩 동시 이동).
import type { JunctionEngine } from './junctionEngine.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { getOtherStation } from '../shared/maps.js';
import { bestPath } from '../shared/relayMap.js';
import { starRails, STAR_POINTS } from '../shared/relayRoutes.js';
import { departureEnergy, relayRates } from '../shared/relay.js';
import {
  BARRIER_COST,
  BREAK_COST,
  COAL,
  MAX_VIAS,
  REVEAL_SECONDS,
  SETTLE_SECONDS,
  TURN_SECONDS,
  barrierBlockReason,
  barrierRails,
  dealCoal,
  mineYield,
  planRoute,
  reopenRound,

  turnGoals,
  wholeCoal,
  type TurnBarrierPublic,
  type TurnEvent,
  type TurnPrivate,
  type TurnPublic,
  type TurnStage,
} from '../shared/relayTurns.js';
import { connected, draw, fail, grade, ok, shuffled, type RelayState, type Team } from './relayCore.js';
import { credit, crewCards, recordAnswer, strengths } from './turnRecords.js';
import type { StudentRecord } from '../shared/turnReport.js';

export interface TurnTeam {
  vias: string[];
  /** 확정된 동선. 관람 중에도 줄지 않고 done만 늘어난다. */
  route: string[];
  barrier: string | null;
  /** 바리케이드에 자기 석탄 1칸을 넣은 학생 */
  payer: string | null;
  /** 결과표 기록용: 이번 배송의 길을 고른 학생, 막을 선로를 고른 학생, 관람 때 신호 담당 */
  guide?: string;
  blocker?: string;
  signaler?: string;
  lumps: Record<string, number>;
  dug: Record<string, number>;
  ready: string[];
  /** 지난 관람에서 실제로 지난 선로 */
  lastRoute: string[];
  done: number;
  fuel: number;
  halted: boolean;
}
export interface TurnState {
  /** 배송역 여덟 곳을 시계 방향으로 놓은 고리 */
  ring: string[];
  teams: Record<string, TurnTeam>;
  barriers: TurnBarrierPublic[];
  lastBarriers: TurnBarrierPublic[];
  events: TurnEvent[];
  log: TurnEvent[];
  reopened: boolean;
  reopenedAt?: number;
  /** 결과표에 쓰는 학생별 기록. 예전 저장 게임에는 없다. */
  records?: Record<string, StudentRecord>;
}

export function createTurns(r: Pick<RelayState, 'teams'>, ring: string[]): TurnState {
  return {
    ring,
    teams: Object.fromEntries(
      r.teams.map((t) => [
        t.id,
        {
          vias: [],
          route: [],
          barrier: null,
          payer: null,
          lumps: {},
          dug: {},
          ready: [],
          lastRoute: [],
          done: 0,
          fuel: 0,
          halted: false,
        },
      ]),
    ),
    barriers: [],
    lastBarriers: [],
    events: [],
    log: [],
    reopened: false,
  };
}

/** 지금 접속한 사람. 사람이 모두 끊긴 모둠은 봇만 남는다. */
function crew(e: JunctionEngine, t: Team) {
  const here = t.miners.filter((p) => connected(e, p));
  const people = here.filter((p) => !e.participants.get(p)?.isBot);
  return people.length ? people : here;
}
function isBotTeam(e: JunctionEngine, t: Team) {
  return t.miners.every((p) => e.participants.get(p)?.isBot);
}
/** 담당은 턴마다 한 자리씩 돈다. 끊긴 학생은 건너뛰므로 담당이 비지 않는다. */
function duties(e: JunctionEngine, t: Team) {
  const people = crew(e, t);
  const n = people.length;
  return people.map((pid, i) => {
    const seat = (((i - (e.round - 1)) % n) + n) % n;
    return {
      pid,
      map: seat === 0,
      scout: n === 1 || seat === 1 || (n >= 4 && seat === 2),
      signal: seat === n - 1,
      /** 정찰 담당이 두 명이면 서로 다른 상대를 본다 */
      watch: seat === 2 ? 1 : 0,
    };
  });
}
function duty(e: JunctionEngine, t: Team, pid: string) {
  return duties(e, t).find((d) => d.pid === pid);
}

function setTurnStage(e: JunctionEngine, stage: TurnStage | 'finish', duration: number) {
  const r = e.relay!;
  r.stage = stage;
  r.clock = 0;
  e.phaseDurationSec = e.timerRemainingSec = duration;
  e.timerEndsAt = duration && !e.paused ? r.last + duration * 1000 : null;
  if (stage === 'finish') e.phase = 'DEBRIEF';
}
export function openMeeting(e: JunctionEngine) {
  const r = e.relay!,
    s = r.turn!;
  if (!s.reopened && e.round >= reopenRound(e.totalRounds)) {
    r.claimed = {};
    s.reopened = true;
    s.reopenedAt = e.round;
  }
  s.barriers = [];
  s.events = [];
  for (const t of r.teams) {
    const x = s.teams[t.id];
    x.vias = [];
    x.route = t.destination ? (planRoute(e.map, t.at, [], t.destination) ?? []) : [];
    x.barrier = null;
    x.payer = null;
    x.lumps = {};
    x.dug = {};
    x.ready = [];
    x.done = 0;
    x.halted = false;
  }
  setTurnStage(e, 'meet', TURN_SECONDS.meet);
  for (const t of shuffled(r.teams)) if (isBotTeam(e, t)) botMeeting(e, t);
}
function openMine(e: JunctionEngine) {
  const r = e.relay!;
  const top = Math.max(...r.teams.map((t) => t.score));
  for (const t of r.teams) {
    // 고르지 못한 모둠은 선착이 남은 역으로, 둘 다 같으면 첫 후보로 출발한다.
    if (!t.destination)
      setDestination(
        e,
        t,
        t.goals!.find((g) => g !== t.at && !r.claimed[g]) ?? t.goals!.find((g) => g !== t.at) ?? t.goals![0],
      );
    if (r.balanced) t.energy += departureEnergy(top - t.score, relayRates.balanced.assist);
  }
  setTurnStage(e, 'mine', TURN_SECONDS.mine);
  for (const t of r.teams) for (const p of t.miners) draw(r, p, e.round);
}
function openCommit(e: JunctionEngine) {
  const r = e.relay!;
  r.tickets = {};
  for (const t of r.teams) {
    const x = r.turn!.teams[t.id];
    const humans = t.miners.filter((p) => !e.participants.get(p)?.isBot);
    const pool = humans.length
      ? humans.filter((p) => connected(e, p) || (x.dug[p] ?? 0) > 0)
      : crew(e, t);
    const earners = pool.length ? pool : humans.length ? humans : t.miners;
    x.lumps = dealCoal(
      wholeCoal(t.energy),
      Object.fromEntries(earners.map((p) => [p, x.dug[p] ?? 0])),
    );
  }
  setTurnStage(e, 'commit', TURN_SECONDS.commit);
  for (const t of shuffled(r.teams)) if (isBotTeam(e, t)) botCommit(e, t);
}
function openWatch(e: JunctionEngine) {
  const r = e.relay!,
    s = r.turn!;
  s.events = [];
  s.log = [];
  s.barriers = [];
  for (const t of r.teams) {
    const x = s.teams[t.id];
    t.earned = 0;
    x.lastRoute = [];
    x.signaler = duties(e, t).find((d) => d.signal)?.pid;
    if (x.barrier && x.payer && wholeCoal(t.energy) >= BARRIER_COST) {
      t.energy = Math.max(0, t.energy - BARRIER_COST * COAL);
      credit(s, x.payer, 'paid', BARRIER_COST);
      const same = s.barriers.find((b) => b.edge === x.barrier);
      if (same) same.teams.push(t.id);
      else s.barriers.push({ edge: x.barrier, teams: [t.id], hits: [] });
    }
    x.fuel = wholeCoal(t.energy);
  }
  // 관람 길이는 이번 동선에 맞춘다. 복사본으로 끝까지 돌려 박자를 센다.
  const dry = structuredClone({ teams: r.teams, claimed: r.claimed, turn: s });
  let beats = 0;
  while (beat(e, dry, beats)) beats++;
  setTurnStage(e, 'watch', REVEAL_SECONDS + beats + SETTLE_SECONDS);
}

type Track = { teams: Team[]; claimed: Record<string, number>; turn?: TurnState };
/** 모든 열차를 동시에 한 칸 움직인다. 움직이거나 부딪친 열차가 없으면 false. */
function beat(e: JunctionEngine, r: Track, clock: number) {
  const s = r.turn!;
  s.events = [];
  const now = e.round * 10000 + clock;
  let moved = false;
  const arrived: Team[] = [];
  for (const t of r.teams) {
    const x = s.teams[t.id];
    const edge = x.route[x.done];
    if (x.halted || !edge || x.fuel < 1) continue;
    moved = true;
    const wall = s.barriers.find((b) => b.edge === edge);
    const owners = wall?.teams.filter((id) => id !== t.id) ?? [];
    // 뚫린 바리케이드는 사라진다. 같은 박자에 부딪친 열차끼리는 모두 값을 낸다.
    if (wall && owners.length && (wall.brokenAt ?? clock) === clock) {
      wall.hits.push(t.id);
      for (const id of owners) credit(s, s.teams[id].blocker, 'blocked');
      if (x.fuel < BREAK_COST) {
        x.halted = true;
        s.events.push({ team: t.id, kind: 'stop', edge, owners });
        continue;
      }
      wall.brokenAt = clock;
      x.fuel -= BREAK_COST;
      t.energy = Math.max(0, t.energy - BREAK_COST * COAL);
      for (const id of owners)
        r.teams.find((o) => o.id === id)!.energy += (BREAK_COST * COAL) / owners.length;
      s.events.push({ team: t.id, kind: 'break', edge, owners });
      continue;
    }
    x.fuel--;
    x.done++;
    x.lastRoute.push(edge);
    t.energy = Math.max(0, t.energy - COAL);
    t.steps++;
    t.lastRail = edge;
    if (t.marks?.includes(edge)) {
      if (!t.star) credit(s, x.signaler, 'stars');
      t.star = true;
    }
    t.at = getOtherStation(e.map.edges[edge], t.at);
    if (t.at === t.destination) arrived.push(t);
  }
  for (const t of arrived) r.claimed[t.at] ??= now;
  for (const t of arrived) {
    const first = r.claimed[t.at] === now;
    const points = (first ? 5 : 3) + (t.star ? STAR_POINTS : 0);
    s.events.push({ team: t.id, kind: 'deliver', station: t.at, points, first, star: !!t.star });
    t.star = false;
    t.score += points;
    t.earned += points;
    t.deliveries++;
    credit(s, s.teams[t.id].guide, 'guided');
    s.teams[t.id].guide = undefined;
    t.destination = undefined;
    t.goals = turnGoals(e.map, s.ring, t.at);
    s.teams[t.id].halted = true;
  }
  s.log.push(...s.events);
  return moved;
}
function closeWatch(e: JunctionEngine) {
  const r = e.relay!,
    s = r.turn!;
  // 교사가 관람을 건너뛰어도 남은 이동은 끝까지 계산한다.
  for (let c = Math.max(0, r.clock - REVEAL_SECONDS); beat(e, r, c); c++);
  s.events = [];
  s.lastBarriers = s.barriers;
  if (e.round >= e.totalRounds) return setTurnStage(e, 'finish', 0);
  if (r.balanced) for (const t of r.teams) t.marks = starRails(r.teams, t.score);
  for (const t of r.teams) t.lastRail = undefined;
  e.round++;
  openMeeting(e);
}
export function advanceTurn(e: JunctionEngine) {
  switch (e.relay!.stage) {
    case 'meet':
      return openMine(e);
    case 'mine':
      return openCommit(e);
    case 'commit':
      return openWatch(e);
    case 'watch':
      return closeWatch(e);
  }
}
/** 1초. 시간이 다 되면 부르는 쪽에서 advanceTurn을 부른다. */
export function tickTurn(e: JunctionEngine) {
  const r = e.relay!;
  if (r.stage === 'watch' && r.clock > REVEAL_SECONDS) beat(e, r, r.clock - REVEAL_SECONDS - 1);
  if (r.stage !== 'mine') return;
  for (const t of r.teams) {
    const active = t.miners.filter((p) => connected(e, p));
    for (const pid of t.miners) {
      const q = r.tickets[pid];
      if (!q) continue;
      const here = active.includes(pid);
      // 문제를 16초 넘게 붙들고 있으면 그 학생의 곡괭이가 멈춘다.
      if (here && r.clock - q.issued <= 16) dig(r, t, pid, mineYield(e.map.rows).rate / active.length);
      if (q.next !== undefined && q.next <= r.clock) draw(r, pid, e.round);
      else if (e.participants.get(pid)?.isBot && q.feedback === undefined && r.clock - q.issued >= 6)
        answer(e, t, pid, Math.random() < 0.7);
    }
  }
}
function dig(r: RelayState, t: Team, pid: string, energy: number) {
  t.energy += energy;
  const { dug } = r.turn!.teams[t.id];
  dug[pid] = (dug[pid] ?? 0) + energy;
  credit(r.turn!, pid, 'dug', energy);
}
function answer(e: JunctionEngine, t: Team, pid: string, correct: boolean) {
  const r = e.relay!;
  const n = Math.max(1, t.miners.filter((p) => connected(e, p)).length);
  if (correct) dig(r, t, pid, mineYield(e.map.rows).bonus / n);
  recordAnswer(r.turn!, pid, e.round, correct, r.questions[r.tickets[pid].index].difficulty === 'hard');
  grade(r, pid, correct);
}

function setDestination(e: JunctionEngine, t: Team, station: string, guide?: string) {
  const x = e.relay!.turn!.teams[t.id];
  x.guide = guide;
  t.destination = station;
  x.vias = [];
  x.route = planRoute(e.map, t.at, [], station) ?? [];
}

// 봇은 학생처럼 공개된 목적지와 최단길만 보고 정한다.
function botMeeting(e: JunctionEngine, t: Team) {
  const r = e.relay!;
  if (!t.destination) {
    const value = (g: string) =>
      (r.claimed[g] ? 3 : 5) - r.teams.filter((o) => o !== t && o.destination === g).length;
    const [a, b] = shuffled(t.goals!);
    setDestination(e, t, value(a) >= value(b) ? a : b, duties(e, t).find((d) => d.map)?.pid);
  }
  const length = r.turn!.teams[t.id].route.length;
  const via = shuffled(Object.keys(e.map.stations).filter((id) => id !== t.at && id !== t.destination)).find(
    (id) => planRoute(e.map, t.at, [id], t.destination!)?.length === length,
  );
  if (via) {
    r.turn!.teams[t.id].vias = [via];
    r.turn!.teams[t.id].route = planRoute(e.map, t.at, [via], t.destination!)!;
  }
}
function botCommit(e: JunctionEngine, t: Team) {
  const r = e.relay!,
    x = r.turn!.teams[t.id];
  x.ready = crew(e, t);
  const coal = wholeCoal(t.energy);
  const payer = Object.keys(x.lumps).find((p) => x.lumps[p] >= BARRIER_COST);
  const wouldMiss = coal >= x.route.length && coal - BARRIER_COST < x.route.length;
  if (!payer || wouldMiss || Math.random() < 0.4) return;
  const open = new Set(barrierRails(e.map, r.teams.map((o) => o.at)));
  const guess: Record<string, number> = {};
  for (const o of r.teams)
    if (o !== t && o.destination)
      for (const id of bestPath(e.map, o.at, [o.destination]).slice(0, 5))
        if (open.has(id) && !x.route.includes(id)) guess[id] = (guess[id] ?? 0) + 1;
  const pick = shuffled(Object.keys(guess)).sort((a, b) => guess[b] - guess[a])[0];
  if (pick) {
    x.barrier = pick;
    x.blocker = duties(e, t).find((d) => d.scout)?.pid;
    x.payer = payer;
  }
}

export function turnAction(
  e: JunctionEngine,
  t: Team,
  pid: string,
  action: string,
  m: Record<string, unknown>,
) {
  const r = e.relay!,
    x = r.turn!.teams[t.id],
    mine = duty(e, t, pid);
  const planning = r.stage === 'meet' || r.stage === 'commit';
  if (action === 'student:relayAnswer') {
    const q = r.tickets[pid];
    if (
      r.stage !== 'mine' ||
      !q ||
      q.serial !== m.serial ||
      q.feedback !== undefined ||
      typeof m.answer !== 'string' ||
      !m.answer.trim() ||
      m.answer.length > 512
    )
      return fail('문제를 다시 확인해 주세요.');
    answer(e, t, pid, gradeAnswer(r.questions[q.index], m.answer));
    return ok;
  }
  if (!planning) return fail('회의와 확정 때만 바꿀 수 있어요.');
  if (action === 'student:turnReady') {
    if (r.stage !== 'commit') return fail('확정 단계에서 눌러 주세요.');
    x.ready = x.ready.filter((p) => p !== pid);
    if (m.on !== false) x.ready.push(pid);
    return ok;
  }
  if (action === 'student:turnPay') {
    if (r.stage !== 'commit') return fail('확정 단계에서 석탄을 넣어 주세요.');
    if (m.on === false) {
      if (x.payer !== pid) return fail('내가 넣은 석탄이 아니에요.');
      x.payer = null;
    } else {
      if (!x.barrier) return fail('정찰 담당이 막을 선로를 먼저 골라야 해요.');
      if (x.payer) return fail('이미 석탄을 넣었어요.');
      if ((x.lumps[pid] ?? 0) < BARRIER_COST) return fail('내 석탄이 1칸 있어야 해요.');
      x.payer = pid;
    }
  } else if (action === 'student:turnDestination') {
    if (!mine?.map) return fail('이번 턴 지도 담당만 고를 수 있어요.');
    if (r.stage !== 'meet') return fail('목적지는 회의 때 정해요.');
    if (typeof m.station !== 'string' || !t.goals!.includes(m.station))
      return fail('제시된 두 역 중 한 곳을 골라 주세요.');
    if (m.station === t.at) return fail('이미 서 있는 역은 목적지로 고를 수 없어요.');
    if (m.station !== t.destination) setDestination(e, t, m.station, pid);
  } else if (action === 'student:turnRoute') {
    if (!mine?.map) return fail('이번 턴 지도 담당만 바꿀 수 있어요.');
    const vias = m.vias;
    if (!t.destination) return fail('목적지를 먼저 골라 주세요.');
    if (!Array.isArray(vias) || vias.length > MAX_VIAS)
      return fail('들를 역은 ' + MAX_VIAS + '곳까지 고를 수 있어요.');
    if (
      new Set(vias).size !== vias.length ||
      vias.some((v) => typeof v !== 'string' || !e.map.stations[v] || v === t.at || v === t.destination)
    )
      return fail('다른 역을 골라 주세요.');
    const route = planRoute(e.map, t.at, vias, t.destination);
    if (!route) return fail('그 역을 지나는 길을 만들 수 없어요.');
    x.vias = vias;
    x.route = route;
    x.guide = pid;
  } else if (action === 'student:turnBarrier') {
    if (!mine?.scout) return fail('이번 턴 정찰 담당만 고를 수 있어요.');
    if (m.edge !== null) {
      const reason =
        typeof m.edge !== 'string'
          ? '선로를 다시 골라 주세요.'
          : barrierBlockReason(e.map, m.edge, r.teams.map((o) => o.at));
      if (reason) return fail(reason);
    } else x.payer = null;
    x.barrier = m.edge as string | null;
    x.blocker = x.barrier ? pid : undefined;
  } else return fail('사용할 수 없는 명령이에요.');
  // 작전이 바뀌면 모둠이 다시 확정한다.
  x.ready = [];
  return ok;
}
/** 접속한 학생이 모두 확정했으면 기다리지 않고 출발한다. */
export function everyoneReady(e: JunctionEngine) {
  const r = e.relay!;
  if (r.stage !== 'commit') return false;
  const teams = r.teams.filter((t) => !isBotTeam(e, t));
  return (
    teams.length > 0 &&
    teams.every((t) => {
      const people = crew(e, t);
      return people.length > 0 && people.every((p) => r.turn!.teams[t.id].ready.includes(p));
    })
  );
}

export function turnPublic(e: JunctionEngine): TurnPublic {
  const r = e.relay!,
    s = r.turn!,
    watch = r.stage === 'watch';
  const copy = (list: TurnBarrierPublic[]) =>
    list.map((b) => ({ ...b, teams: [...b.teams], hits: [...b.hits] }));
  return {
    coalUnit: COAL,
    reveal: watch && r.clock <= REVEAL_SECONDS,
    reopen: s.reopened ? (s.reopenedAt ?? 0) : reopenRound(e.totalRounds),
    barriers: watch ? copy(s.barriers) : [],
    lastBarriers: watch || r.stage === 'finish' ? [] : copy(s.lastBarriers),
    events: watch ? s.events : [],
    log: watch || r.stage === 'meet' || r.stage === 'finish' ? s.log : [],
    teams: r.teams.map((t) => {
      const x = s.teams[t.id],
        people = crew(e, t);
      return {
        id: t.id,
        destination: t.destination,
        planned: x.route.length > 0,
        ready: people.filter((p) => x.ready.includes(p)).length,
        members: people.length,
        route: watch ? [...x.route] : [],
        done: watch ? x.done : 0,
        fuel: watch ? x.fuel : null,
        halted: watch && x.halted,
        coal: r.stage === 'finish' ? wholeCoal(t.energy) : null,
        crew: r.stage === 'finish' ? crewCards(e, r, t) : [],
      };
    }),
  };
}
export function turnPrivate(e: JunctionEngine, t: Team, pid: string): TurnPrivate {
  const r = e.relay!,
    s = r.turn!,
    x = s.teams[t.id],
    list = duties(e, t),
    mine = list.find((d) => d.pid === pid);
  const top = Math.max(...r.teams.map((o) => o.score));
  const rivals = mine?.scout
    ? r.teams
        .filter((o) => o.id !== t.id)
        .sort((a, b) => b.score - a.score)
        .slice(mine.watch * 3, mine.watch * 3 + 3)
    : [];
  return {
    map: !!mine?.map,
    scout: !!mine?.scout,
    signal: !!mine?.signal,
    duties: list.map((d) => ({
      name: e.participants.get(d.pid)?.name ?? '–',
      me: d.pid === pid,
      map: d.map,
      scout: d.scout,
      signal: d.signal,
      ready: x.ready.includes(d.pid),
    })),
    route: [...x.route],
    vias: [...x.vias],
    rivals: rivals.map((o) => ({
      id: o.id,
      coal: wholeCoal(o.energy),
      destination: o.destination,
      distance: o.destination ? bestPath(e.map, o.at, [o.destination]).length : 0,
      lastRoute: [...s.teams[o.id].lastRoute],
    })),
    stars: mine?.signal && !t.star ? [...(t.marks ?? [])] : [],
    barrier: x.barrier,
    payer: x.payer ? (e.participants.get(x.payer)?.name ?? '–') : null,
    paidByMe: x.payer === pid,
    lumps: x.lumps[pid] ?? 0,
    dug: Math.floor(x.dug[pid] ?? 0),
    coal: wholeCoal(t.energy),
    ready: x.ready.includes(pid),
    strengths: r.stage === 'finish' ? (strengths(e, r)[pid] ?? []) : [],
    assist: r.stage === 'meet' && r.balanced ? departureEnergy(top - t.score, relayRates.balanced.assist) : 0,
  };
}
