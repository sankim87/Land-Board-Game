// 턴제 배송 엔진: 회의(동선) → 채굴(모두 퀴즈) → 확정(이동과 길막기) → 관람(한 칸씩 동시 이동).
import type { JunctionEngine } from './junctionEngine.js';
import { gradeAnswer } from '../../../platform/csv/parser.js';
import { getOtherStation } from '../shared/maps.js';
import { bestPath } from '../shared/relayMap.js';
import { starRails, STAR_POINTS } from '../shared/relayRoutes.js';
import { ASSIST_PER_POINT, departureEnergy } from '../shared/relay.js';
import {
  ACCIDENTS,
  BARRIER_COST,
  BLOCK_POINTS,
  BREAK_COST,
  CARGO,
  COAL,
  FORECASTS,
  HAZARDS,
  MAX_VIAS,
  RACE_PACE,
  REVEAL_SECONDS,
  SETTLE_SECONDS,
  TURN_SECONDS,
  actPace,
  barrierBlockReason,
  barrierRails,
  cargoPoints,
  dealCoal,
  mineYield,
  planRoute,
  reopenRound,
  turnGoals,
  wholeCoal,
  type ActStep,
  type TurnAct,
  type Forecast,
  type HazardKind,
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
  signalers?: string[];
  lumps: Record<string, number>;
  dug: Record<string, number>;
  ready: string[];
  late?: string[];
  /** 지난 관람에서 실제로 지난 선로 */
  lastRoute: string[];
  done: number;
  fuel: number;
  halted: boolean;
}
export interface TurnState {
  /** 배송역 여덟 곳을 시계 방향으로 놓은 고리 */
  ring: string[];
  /** 배송역의 화물 점수. 예전 저장 경기에는 없다. */
  cargo?: Record<string, number>;
  /** 이번 턴에 예고한 선로 */
  forecasts?: Forecast[];
  /** 예고한 선로 가운데 진짜 사고가 나는 곳. 관람 전까지 비밀이다. */
  accidents?: string[];
  teams: Record<string, TurnTeam>;
  barriers: TurnBarrierPublic[];
  lastBarriers: TurnBarrierPublic[];
  events: TurnEvent[];
  log: TurnEvent[];
  /** 이번 관람의 모둠별 장면과 지금까지 반영한 동작 수. 예전 저장 게임에는 없다. */
  acts?: TurnAct[];
  played?: number;
  /** 이번 채굴에서 학급이 맞힌 문제 수 */
  solved?: number;
  /** 관람을 시작할 때의 총점. 막기 점수를 받을 모둠을 이것으로 정한다. */
  scoresBefore?: Record<string, number>;
  /** 학생이 고른 '가장 멀리 갈 열차'. 점수는 없다. */
  guesses?: Record<string, string>;
  /** 이번 관람에서 기적을 울린 학생 */
  whistles?: { team: string; pid: string }[];
  reopened: boolean;
  reopenedAt?: number;
  /** 결과표에 쓰는 학생별 기록. 예전 저장 게임에는 없다. */
  records?: Record<string, StudentRecord>;
}

export function createTurns(r: Pick<RelayState, 'teams'>, ring: string[]): TurnState {
  return {
    ring,
    cargo: dealCargo(ring),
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

const dealCargo = (ring: string[]) => {
  const points = shuffled([...CARGO]);
  return Object.fromEntries(ring.map((station, i) => [station, points[i]]));
};
/** 열차가 지나갈 만한 선로에 ⚠를 놓는다. 다리는 두 곳까지만 예고해 늘 안전한 다리를 하나 남긴다. */
function forecast(e: JunctionEngine) {
  const r = e.relay!,
    s = r.turn;
  const open = new Set(barrierRails(e.map, r.teams.map((t) => t.at)));
  const busy = r.teams.flatMap((t) =>
    (t.destination ? [t.destination] : t.goals!).flatMap((g) => bestPath(e.map, t.at, [g]).slice(1, 7)),
  );
  const bridges = shuffled(Object.values(e.map.edges).filter((x) => x.isBridge && open.has(x.id))).slice(0, 2);
  const rails = [
    ...bridges.map((x) => x.id),
    ...shuffled([...new Set(busy)]).filter((id) => open.has(id) && !e.map.edges[id].isBridge),
  ].slice(0, FORECASTS);
  if (rails.length < FORECASTS) {
    const rest = [...open].filter((id) => !e.map.edges[id].isBridge && !rails.includes(id));
    rails.push(...shuffled(rest).slice(0, FORECASTS - rails.length));
  }
  const kinds = Object.keys(HAZARDS) as HazardKind[];
  s.forecasts = rails.map((edge) => ({ edge, kind: shuffled(kinds)[0] }));
  s.accidents = shuffled(rails).slice(0, ACCIDENTS);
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
  // 턴 도중 합류한 학생은 신호를 함께 보고 다음 회의부터 순번에 넣는다.
  const late = e.relay!.turn.teams[t.id].late;
  const original = people.filter((id) => !late?.includes(id));
  const n = original.length || people.length;
  return people.map((pid, i) => {
    const seat = original.length && late?.includes(pid) ? 4 : (((i - (e.round - 1)) % n) + n) % n;
    return {
      pid,
      map: seat === 0,
      scout: n === 1 || seat === 1 || (n >= 4 && seat === 2),
      signal: seat === n - 1 || seat >= 4,
      /** 다섯 명부터 예보 담당이 따로 있다. 그보다 적으면 신호 담당이 함께 본다. */
      forecast: seat === (n >= 5 ? 3 : n - 1),
      /** 정찰 담당이 두 명이면 상대를 반씩 나눠 본다 */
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
    s = r.turn;
  if (!s.reopened && e.round >= reopenRound(e.totalRounds)) {
    r.claimed = {};
    if (s.cargo) s.cargo = dealCargo(s.ring);
    s.reopened = true;
    s.reopenedAt = e.round;
  }
  s.barriers = [];
  s.events = [];
  s.guesses = {};
  for (const t of r.teams) {
    const x = s.teams[t.id];
    x.late = [];
    x.vias = [];
    x.route = t.destination ? (planRoute(e.map, t.at, [], t.destination) ?? []) : [];
    x.barrier = null;
    x.blocker = undefined;
    x.payer = null;
    x.lumps = {};
    x.dug = {};
    x.ready = [];
    x.done = 0;
    x.halted = false;
  }
  forecast(e);
  setTurnStage(e, 'meet', TURN_SECONDS.meet);
  for (const t of shuffled(r.teams)) if (isBotTeam(e, t)) botMeeting(e, t);
}
function openMine(e: JunctionEngine) {
  const r = e.relay!;
  const top = Math.max(...r.teams.map((t) => t.score));
  for (const t of r.teams) {
    // 고르지 못한 모둠은 지금 점수가 더 큰 역으로 출발한다.
    if (!t.destination)
      setDestination(
        e,
        t,
        t.goals.filter((g) => g !== t.at).sort((a, b) => worth(r, b) - worth(r, a))[0],
      );
    if (r.balanced) t.energy += departureEnergy(top - t.score, ASSIST_PER_POINT);
  }
  e.relay!.turn.solved = 0;
  setTurnStage(e, 'mine', TURN_SECONDS.mine);
  for (const t of r.teams) for (const p of t.miners) draw(r, p, e.round);
}
function openCommit(e: JunctionEngine) {
  const r = e.relay!;
  r.tickets = {};
  for (const t of r.teams) {
    const x = r.turn.teams[t.id];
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
    s = r.turn;
  s.events = [];
  s.log = [];
  s.whistles = [];
  s.barriers = [];
  for (const t of r.teams) {
    const x = s.teams[t.id];
    t.earned = 0;
    x.lastRoute = [];
    x.signalers = duties(e, t).filter((d) => d.signal).map((d) => d.pid);
    if (x.barrier && x.payer && wholeCoal(t.energy) >= BARRIER_COST) {
      t.energy = Math.max(0, t.energy - BARRIER_COST * COAL);
      credit(s, x.payer, 'paid', BARRIER_COST);
      const same = s.barriers.find((b) => b.edge === x.barrier);
      if (same) same.teams.push(t.id);
      else s.barriers.push({ edge: x.barrier, teams: [t.id], hits: [] });
    }
    x.fuel = wholeCoal(t.energy);
  }
  for (const { edge, kind } of s.forecasts ?? []) {
    if (!s.accidents?.includes(edge)) continue;
    const same = s.barriers.find((b) => b.edge === edge);
    if (same) same.hazard = kind;
    else s.barriers.push({ edge, teams: [], hits: [], hazard: kind });
  }
  s.scoresBefore = Object.fromEntries(r.teams.map((t) => [t.id, t.score]));
  s.acts = writeActs(e);
  s.played = 0;
  setTurnStage(e, 'watch', showEnd(s) + SETTLE_SECONDS);
}

/** 마지막 장면이 끝나는 시각 */
const showEnd = (s: TurnState) => Math.max(REVEAL_SECONDS, ...(s.acts ?? []).map((a) => a.start + a.len));
/** 저장된 장면이 함께 달리는 장면인가 */
const isRace = (s: TurnState) => (s.acts?.length ?? 0) > 1 && s.acts![0].start === s.acts![1].start;
const together = (e: JunctionEngine) => e.round === 1 && e.relay!.teams.length > 1;

/** 뚫은 열차가 낸 석탄을 막은 모둠이 나눠 받고, 앞선 열차를 막은 모둠은 점수도 받는다. */
function payOwners(teams: Team[], owners: string[], scorers: string[] = []) {
  for (const t of teams) {
    if (owners.includes(t.id)) t.energy += (BREAK_COST * COAL) / owners.length;
    if (scorers.includes(t.id)) t.score += BLOCK_POINTS;
  }
}
type Track = { teams: Team[]; claimed: Record<string, number>; turn: TurnState };
/** 규칙 계산: 모든 열차를 동시에 한 칸 움직인다. 움직이거나 부딪친 열차가 없으면 false. */
function beat(e: JunctionEngine, r: Track, clock: number) {
  const s = r.turn;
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
    if (wall && (owners.length || wall.hazard) && (wall.brokenAt ?? clock) === clock) {
      const why = wall.hazard ? { hazard: wall.hazard } : {};
      wall.hits.push(t.id);
      if (x.fuel < BREAK_COST) {
        x.halted = true;
        s.events.push({ team: t.id, kind: 'stop', edge, owners, ...why });
        continue;
      }
      wall.brokenAt = clock;
      x.fuel -= BREAK_COST;
      t.energy = Math.max(0, t.energy - BREAK_COST * COAL);
      const scorers = owners.filter((id) => (s.scoresBefore?.[id] ?? 0) < (s.scoresBefore?.[t.id] ?? 0));
      payOwners(r.teams, owners, scorers);
      s.events.push({ team: t.id, kind: 'break', edge, owners, ...why, ...(scorers.length ? { scorers } : {}) });
      continue;
    }
    x.fuel--;
    x.done++;
    x.lastRoute.push(edge);
    t.energy = Math.max(0, t.energy - COAL);
    t.steps++;
    t.lastRail = edge;
    if (t.marks?.includes(edge)) t.star = true;
    t.at = getOtherStation(e.map.edges[edge], t.at);
    if (t.at === t.destination) arrived.push(t);
  }
  for (const t of arrived) r.claimed[t.at] ??= now;
  for (const t of arrived) {
    const first = r.claimed[t.at] === now;
    const points = cargoPoints(s.cargo, t.at, first) + (t.star ? STAR_POINTS : 0);
    s.events.push({ team: t.id, kind: 'deliver', station: t.at, points, first, star: !!t.star });
    t.star = false;
    t.score += points;
    t.earned += points;
    t.deliveries++;
    t.destination = undefined;
    t.goals = turnGoals(e.map, s.ring, t.at);
    s.teams[t.id].halted = true;
  }
  s.log.push(...s.events);
  return moved;
}
type Raw = ActStep extends infer S ? (S extends ActStep ? Omit<S, 'at' | 'dur'> & { beat: number } : never) : never;
/** 복사본에서 관람을 끝까지 돌려 모둠별로 일어난 일을 적는다. without을 주면 그 바리케이드 없이 돌린다. */
export function rehearse(e: JunctionEngine, without?: string) {
  const r = e.relay!;
  const dry = structuredClone({ teams: r.teams, claimed: r.claimed, turn: { ...r.turn, acts: undefined, log: [] } });
  if (without) dry.turn.barriers = dry.turn.barriers.filter((b) => b.edge !== without);
  const did: Record<string, Raw[]> = Object.fromEntries(r.teams.map((t) => [t.id, []]));
  for (let clock = 0; ; clock++) {
    const before = new Map(dry.teams.map((t) => [t.id, dry.turn.teams[t.id].done]));
    if (!beat(e, dry, clock)) break;
    for (const t of dry.teams) {
      const x = dry.turn.teams[t.id];
      if (x.done === before.get(t.id)) continue;
      const edge = x.route[x.done - 1];
      const wall = dry.turn.barriers.find((b) => b.edge === edge);
      // 같은 순간에 함께 부딪친 모둠은 자기 석탄으로 뚫은 것이므로 빼놓는다.
      const cleared = wall && (wall.hazard || !wall.teams.includes(t.id)) && !wall.hits.includes(t.id)
        ? wall.hits.filter((id) => did[id].some((event) => event.kind === 'break' && event.edge === edge))
        : [];
      did[t.id].push({ kind: 'move', edge, beat: clock, ...(cleared.length ? { cleared: [...cleared] } : {}) });
    }
    for (const { team, ...ev } of dry.turn.events)
      did[team].push(ev.kind === 'deliver' ? { ...ev, beat: clock } : { ...ev, lost: 0, beat: clock });
  }
  // 배송으로 얻은 점수만 센다. 막기 점수를 섞으면 '막혀서 놓친 점수'가 틀어진다.
  const points = Object.fromEntries(
    dry.teams.map((t) => [t.id, did[t.id].reduce((sum, x) => sum + (x.kind === 'deliver' ? x.points : 0), 0)]),
  );
  return { did, points, dry };
}
/** 동시에 계산한 관람을 한 모둠씩 보여 줄 장면으로 옮긴다. */
function writeActs(e: JunctionEngine): TurnAct[] {
  const r = e.relay!,
    s = r.turn,
    pace = actPace(r.teams.length);
  const { did, points } = rehearse(e);
  for (const wall of s.barriers) {
    const hit = r.teams.filter((t) =>
      did[t.id].some((x) => (x.kind === 'break' || x.kind === 'stop') && x.edge === wall.edge),
    );
    if (!hit.length) continue;
    const free = rehearse(e, wall.edge).points;
    for (const t of hit)
      for (const x of did[t.id])
        if ((x.kind === 'break' || x.kind === 'stop') && x.edge === wall.edge)
          x.lost = Math.max(0, free[t.id] - points[t.id]);
  }
  if (together(e)) return writeRace(e, did);
  // 총점이 낮은 모둠부터 보여 준다. 다만 길을 뚫어 준 모둠과 같은 역에 먼저 닿은 모둠은 앞에 둔다.
  const arrival = (id: string) => did[id].find((x) => x.kind === 'deliver');
  const after = (id: string) => [
    ...did[id].flatMap((x) => (x.kind === 'move' ? (x.cleared ?? []) : [])),
    ...r.teams.flatMap((o) => {
      const mine = arrival(id),
        theirs = arrival(o.id);
      return mine?.kind === 'deliver' && theirs?.kind === 'deliver' && mine.station === theirs.station && theirs.beat < mine.beat
        ? [o.id]
        : [];
    }),
  ];
  const waiting = [...r.teams].sort((a, b) => a.score - b.score);
  const cast: Team[] = [];
  while (waiting.length) {
    const next = waiting.findIndex((t) => !after(t.id).some((id) => waiting.some((o) => o.id === id)));
    cast.push(...waiting.splice(Math.max(0, next), 1));
  }
  let start = REVEAL_SECONDS;
  return cast.map((t) => {
    const x = s.teams[t.id];
    let at = pace.intro;
    const steps = did[t.id].map(({ beat: _, ...step }) => {
      const dur = step.kind === 'move' ? pace.move : step.kind === 'deliver' ? 0 : pace.crash;
      const timed = { ...step, at: +at.toFixed(2), dur } as ActStep;
      at += dur;
      return timed;
    });
    const act: TurnAct = {
      team: t.id,
      from: t.at,
      goal: t.destination,
      start,
      len: Math.ceil(at + pace.outro - 1e-6),
      fuel: x.fuel,
      distance: x.route.length - x.done,
      steps,
    };
    start += act.len;
    return act;
  });
}
/** 첫 턴: 모든 열차가 박자를 맞춰 함께 달린다. 부딪힌 곳은 한 곳씩 차례로 비춘다. */
function writeRace(e: JunctionEngine, did: Record<string, Raw[]>): TurnAct[] {
  const r = e.relay!;
  const beats = Math.max(0, ...Object.values(did).flatMap((list) => list.map((x) => x.beat + 1)));
  const plan = Array.from({ length: beats }, (_, k) => {
    const now = Object.values(did).flatMap((list) => list.filter((x) => x.beat === k));
    return {
      moves: now.some((x) => x.kind === 'move'),
      spots: [...new Set(now.flatMap((x) => (x.kind === 'break' || x.kind === 'stop' ? [x.edge] : [])))],
    };
  });
  const spots = plan.reduce((sum, p) => sum + p.spots.length, 0);
  const quiet = plan.filter((p) => !p.spots.length).length * RACE_PACE.move;
  const crash = Math.max(RACE_PACE.minCrash, Math.min(RACE_PACE.crash, (RACE_PACE.run - quiet) / Math.max(1, spots)));
  let at: number = RACE_PACE.intro;
  const starts = plan.map((p) => {
    const begin = at;
    at += Math.max(p.moves ? RACE_PACE.move : 0, p.spots.length * crash);
    return begin;
  });
  const len = Math.ceil(at + RACE_PACE.outro - 1e-6);
  return r.teams.map((t) => {
    const x = r.turn.teams[t.id];
    return {
      team: t.id,
      from: t.at,
      goal: t.destination,
      start: REVEAL_SECONDS,
      len,
      fuel: x.fuel,
      distance: x.route.length - x.done,
      steps: did[t.id].map(({ beat: k, ...step }) => {
        const wait =
          step.kind === 'deliver' ? RACE_PACE.move : step.kind === 'move' ? 0 : plan[k].spots.indexOf(step.edge) * crash;
        const dur = step.kind === 'deliver' ? 0 : step.kind === 'move' ? RACE_PACE.move : crash;
        return { ...step, at: +(starts[k] + wait).toFixed(2), dur: +dur.toFixed(2) } as ActStep;
      }),
    };
  });
}
/** 장면이 지나간 만큼 실제 경기 상태에 반영한다. 위치·점수·석탄이 화면과 같은 때에 바뀐다. */
function perform(e: JunctionEngine, clock: number) {
  const r = e.relay!,
    s = r.turn;
  s.events = [];
  // 함께 달리는 장면에서는 여러 모둠의 동작이 섞이므로 끝나는 시각 순서로 반영한다.
  const script = (s.acts ?? [])
    .flatMap((act) => act.steps.map((step) => ({ act, step, end: +(act.start + step.at + step.dur).toFixed(2) })))
    .sort((a, b) => a.end - b.end);
  for (const [i, { act, step, end }] of script.entries()) {
    if (i < (s.played ?? 0)) continue;
    if (end > clock + 1e-6) return;
    s.played = i + 1;
    const t = r.teams.find((o) => o.id === act.team)!,
      x = s.teams[t.id];
    if (step.kind === 'move') {
      x.fuel--;
      x.done++;
      x.lastRoute.push(step.edge);
      t.energy = Math.max(0, t.energy - COAL);
      t.steps++;
      t.lastRail = step.edge;
      if (!t.star && t.marks?.includes(step.edge)) {
        for (const pid of x.signalers ?? []) credit(s, pid, 'stars');
        t.star = true;
      }
      t.at = getOtherStation(e.map.edges[step.edge], t.at);
      continue;
    }
    if (step.kind === 'deliver') {
      const { station, points, first, star } = step;
      r.claimed[station] ??= e.round * 10000 + act.start;
      t.star = false;
      t.score += points;
      t.earned += points;
      t.deliveries++;
      credit(s, x.guide, 'guided');
      x.guide = undefined;
      t.destination = undefined;
      t.goals = turnGoals(e.map, s.ring, station);
      x.halted = true;
      s.events.push({ team: t.id, kind: 'deliver', station, points, first, star });
    } else {
      const { kind, edge, owners, lost, hazard, scorers } = step;
      const wall = s.barriers.find((b) => b.edge === edge)!;
      wall.hits.push(t.id);
      for (const id of owners) credit(s, s.teams[id].blocker, 'blocked');
      (wall.lost ??= {})[t.id] = lost;
      if (kind === 'stop') x.halted = true;
      else {
        wall.brokenAt ??= clock;
        x.fuel -= BREAK_COST;
        t.energy = Math.max(0, t.energy - BREAK_COST * COAL);
        payOwners(r.teams, owners, scorers);
      }
      s.events.push({ team: t.id, kind, edge, owners, ...(hazard ? { hazard } : {}), ...(scorers ? { scorers } : {}) });
    }
    s.log.push(s.events.at(-1)!);
  }
}
function closeWatch(e: JunctionEngine) {
  const r = e.relay!,
    s = r.turn;
  // 교사가 관람을 건너뛰어도 남은 이동은 끝까지 반영한다.
  if (!s.acts) {
    s.acts = writeActs(e);
    s.played = 0;
  }
  perform(e, Infinity);
  s.acts = undefined;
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
  if (r.stage === 'watch') perform(e, r.clock);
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
  const { dug } = r.turn.teams[t.id];
  dug[pid] = (dug[pid] ?? 0) + energy;
}
function answer(e: JunctionEngine, t: Team, pid: string, correct: boolean) {
  const r = e.relay!;
  const n = Math.max(1, t.miners.filter((p) => connected(e, p)).length);
  if (correct) {
    // 모둠 석탄은 인원수로 나누되 개인에게는 정답 채굴 한 번을 기록한다.
    dig(r, t, pid, mineYield(e.map.rows).bonus / n);
    credit(r.turn, pid, 'dug');
    r.turn.solved = (r.turn.solved ?? 0) + 1;
  }
  recordAnswer(r.turn, pid, e.round, correct, r.questions[r.tickets[pid].index].difficulty === 'hard');
  grade(r, pid, correct);
}

/** 지금 도착하면 받을 화물 점수 */
const worth = (r: RelayState, station: string) => cargoPoints(r.turn.cargo, station, !r.claimed[station]);

function setDestination(e: JunctionEngine, t: Team, station: string, guide?: string) {
  const x = e.relay!.turn.teams[t.id];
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
      worth(r, g) - r.teams.filter((o) => o !== t && o.destination === g).length;
    const [a, b] = shuffled(t.goals);
    setDestination(e, t, value(a) >= value(b) ? a : b, duties(e, t).find((d) => d.map)?.pid);
  }
  const length = r.turn.teams[t.id].route.length;
  const risk = (route: string[]) => (r.turn.forecasts ?? []).filter((f) => route.includes(f.edge)).length;
  const via = shuffled(Object.keys(e.map.stations).filter((id) => id !== t.at && id !== t.destination))
    .map((id) => ({ id, route: planRoute(e.map, t.at, [id], t.destination!) }))
    .filter((x) => x.route?.length === length)
    .sort((a, b) => risk(a.route!) - risk(b.route!))[0]?.id;
  if (via) {
    r.turn.teams[t.id].vias = [via];
    r.turn.teams[t.id].route = planRoute(e.map, t.at, [via], t.destination!)!;
  }
}
function botCommit(e: JunctionEngine, t: Team) {
  const r = e.relay!,
    x = r.turn.teams[t.id];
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
    x = r.turn.teams[t.id],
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
  if (action === 'student:turnGuess') {
    if (!canGuess(e, t, pid)) return fail('확정한 뒤부터 출발하기 전까지 고를 수 있어요.');
    if (!r.teams.some((o) => o.id === m.team)) return fail('열차를 다시 골라 주세요.');
    (r.turn.guesses ??= {})[pid] = m.team as string;
    return ok;
  }
  if (action === 'student:turnWhistle') {
    if (whistleOf(e, t, pid) !== 'ready') return fail('우리 장면에서 한 번만 울릴 수 있어요.');
    (r.turn.whistles ??= []).push({ team: t.id, pid });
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
    if (typeof m.station !== 'string' || !t.goals.includes(m.station))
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
/** 확정한 학생은 기다리는 동안, 나머지는 동선을 공개하는 동안 고른다. 첫 장면이 시작되면 닫힌다. */
function canGuess(e: JunctionEngine, t: Team, pid: string) {
  const r = e.relay!;
  return r.stage === 'commit' ? r.turn.teams[t.id].ready.includes(pid) : r.stage === 'watch' && r.clock < REVEAL_SECONDS;
}
/** 지금 화면에 나오는 장면의 모둠인가 */
const onStage = (r: RelayState, team: string) =>
  r.stage === 'watch' &&
  !!r.turn.acts?.some((a) => a.team === team && r.clock >= a.start && r.clock < a.start + a.len);
function whistleOf(e: JunctionEngine, t: Team, pid: string) {
  const r = e.relay!;
  if (!onStage(r, t.id)) return null;
  return r.turn.whistles?.some((w) => w.pid === pid) ? 'blown' : 'ready';
}
/** 가장 멀리 간 열차와 예측을 맞힌 학생 수. 봇은 고르지 않는다. */
function verdict(r: RelayState) {
  const moved = r.teams.map((t) => ({ id: t.id, far: r.turn.teams[t.id].done }));
  const far = Math.max(...moved.map((x) => x.far));
  const best = far ? moved.filter((x) => x.far === far).map((x) => x.id) : [];
  const picks = Object.values(r.turn.guesses ?? {});
  return { best, far, picks: picks.length, hits: picks.filter((id) => best.includes(id)).length };
}

/** 게임 중에 새로 온 학생을 지금 접속한 사람이 가장 적은 모둠에 태운다. */
export function boardLate(e: JunctionEngine, pid: string) {
  const r = e.relay!;
  const here = (t: Team) => t.miners.filter((p) => connected(e, p)).length;
  const t = r.teams.reduce((a, b) => (here(b) < here(a) ? b : a));
  t.miners.push(pid);
  (r.turn.teams[t.id].late ??= []).push(pid);
  if (r.stage === 'mine') draw(r, pid, e.round);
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
      return people.length > 0 && people.every((p) => r.turn.teams[t.id].ready.includes(p));
    })
  );
}

export function turnPublic(e: JunctionEngine): TurnPublic {
  const r = e.relay!,
    s = r.turn,
    watch = r.stage === 'watch';
  const copy = (list: TurnBarrierPublic[]) =>
    list.map((b) => ({ ...b, teams: [...b.teams], hits: [...b.hits], ...(b.lost ? { lost: { ...b.lost } } : {}) }));
  return {
    coalUnit: COAL,
    solved: r.stage === 'mine' ? (s.solved ?? 0) : null,
    reveal: watch && r.clock < REVEAL_SECONDS,
    clock: watch ? r.clock : 0,
    race: watch && r.clock >= REVEAL_SECONDS && isRace(s) ? s.acts! : null,
    whistles: watch
      ? (s.whistles ?? []).map((w) => ({ team: w.team, name: e.participants.get(w.pid)?.name ?? '–' }))
      : [],
    verdict: watch && s.acts && r.clock >= showEnd(s) ? verdict(r) : null,
    order: watch ? (s.acts ?? []).map((a) => a.team) : [],
    act: (watch && !isRace(s) && s.acts?.find((a) => r.clock >= a.start && r.clock < a.start + a.len)) || null,
    reopen: s.reopened ? (s.reopenedAt ?? 0) : reopenRound(e.totalRounds),
    cargo: s.cargo,
    forecasts: watch || r.stage === 'finish' ? [] : (s.forecasts ?? []),
    barriers: watch ? copy(s.barriers) : [],
    lastBarriers: watch || r.stage === 'finish' ? [] : copy(s.lastBarriers.filter((b) => b.teams.length)),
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
/** 모둠마다 사고가 나지 않는 ⚠를 한 곳씩 안다. 모둠이 다르면 아는 곳도 다를 수 있다. */
function safeSpot(e: JunctionEngine, t: Team) {
  const s = e.relay!.turn;
  const safe = (s.forecasts ?? []).filter((f) => !s.accidents?.includes(f.edge));
  return safe.length ? safe[e.relay!.teams.indexOf(t) % safe.length].edge : undefined;
}
export function turnPrivate(e: JunctionEngine, t: Team, pid: string): TurnPrivate {
  const r = e.relay!,
    s = r.turn,
    x = s.teams[t.id],
    list = duties(e, t),
    mine = list.find((d) => d.pid === pid);
  const top = Math.max(...r.teams.map((o) => o.score));
  const pair = list.filter((d) => d.scout).length > 1;
  const rivals = mine?.scout
    ? r.teams
        .filter((o) => o.id !== t.id)
        .sort((a, b) => b.score - a.score)
        .filter((_, i) => (pair ? i % 2 === mine.watch : i < 3))
    : [];
  return {
    map: !!mine?.map,
    scout: !!mine?.scout,
    signal: !!mine?.signal,
    forecast: !!mine?.forecast,
    duties: list.map((d) => ({
      name: e.participants.get(d.pid)?.name ?? '–',
      me: d.pid === pid,
      map: d.map,
      scout: d.scout,
      signal: d.signal,
      forecast: d.forecast,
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
    safe: mine?.forecast ? safeSpot(e, t) : undefined,
    barrier: x.barrier,
    payer: x.payer ? (e.participants.get(x.payer)?.name ?? '–') : null,
    paidByMe: x.payer === pid,
    lumps: x.lumps[pid] ?? 0,
    dug: Math.floor(x.dug[pid] ?? 0),
    coal: wholeCoal(t.energy),
    ready: x.ready.includes(pid),
    strengths: r.stage === 'finish' ? (strengths(e, r)[pid] ?? []) : [],
    guess: s.guesses?.[pid] ?? null,
    guessOpen: canGuess(e, t, pid),
    whistle: whistleOf(e, t, pid),
    assist: r.stage === 'meet' && r.balanced ? departureEnergy(top - t.score, ASSIST_PER_POINT) : 0,
  };
}
