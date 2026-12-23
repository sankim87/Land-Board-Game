import { describe, expect, it } from 'vitest';
import { awaySeats } from '../../../platform/transport/awaySeats';
import { openMeeting, rehearse } from '../engine/turns';
import { JunctionEngine } from '../engine/junctionEngine';
import { relayAction, syncRelay } from '../engine/relay';
import { bestPath, relayMap } from '../shared/relayMap';
import { getAdjacentEdges, getOtherStation } from '../shared/maps';
import { BRIDGES, LAKES, turnTerrain } from '../shared/turnMap';
import { teamCount } from '../shared/relay';
import {
  ACCIDENTS,
  CARGO,
  FORECASTS,
  RACE_PACE,
  REVEAL_SECONDS,
  SETTLE_SECONDS,
  actPace,
  barrierRails,
  dealCoal,
  planRoute,
  reopenRound,
  stationsOn,
  turnGoals,
  turnRing,
} from '../shared/relayTurns';

function game(n = 24, more: Record<string, unknown> = {}) {
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < n; i++) e.joinParticipant('학생' + i);
  expect(
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
      size: '10x10',
      mixed: true,
      balanced: true,
      ...more,
    }),
  ).toEqual({ ok: true });
  return e;
}
const advance = (e: JunctionEngine) => relayAction(e, 'teacher', undefined, 'teacher:advancePhase', {});
const tick = (e: JunctionEngine, s: number) => syncRelay(e, e.relay!.last + s * 1000);
const send = (e: JunctionEngine, pid: string, action: string, more: Record<string, unknown> = {}) =>
  relayAction(e, 'student', pid, 'student:' + action, { round: e.round, ...more });
const me = (e: JunctionEngine, pid: string) => e.projectStudentPrivate(pid)!.relay!.turn!;
const who = (e: JunctionEngine, team: number, job: 'map' | 'scout' | 'signal') =>
  e.relay!.teams[team].miners.find((p) => me(e, p)[job])!;
/** 물길·사고·화물 점수 차이가 없는 판. 다른 규칙을 정해진 좌표로 확인할 때 쓴다. */
function plain(e: JunctionEngine) {
  const s = e.relay!.turn!;
  e.map = relayMap(e.map.preset).map;
  s.forecasts = s.accidents = [];
  s.cargo = undefined;
  return e;
}
/** 관람 직전 상태를 직접 만든다: 0번 모둠만 달리고 나머지는 석탄이 없다. */
function readyToWatch(n = 6) {
  const e = plain(game(n));
  const r = e.relay!;
  advance(e);
  advance(e);
  for (const t of r.teams) t.energy = 0;
  return { e, r, x: r.turn!.teams };
}

describe('턴제 배송', () => {
  it('채굴 중에는 학급이 맞힌 문제 수를 0부터 세고, 채굴이 끝나면 숨긴다', () => {
    const e = game(8);
    const r = e.relay!;
    const solved = () => e.projectPublicBoard().relay!.turn.solved;
    const answer = (pid: string, right: boolean) => {
      const ticket = r.tickets[pid];
      send(e, pid, 'relayAnswer', { serial: ticket.serial, answer: right ? r.questions[ticket.index].acceptedAnswers[0] : '틀린 답' });
    };
    expect(solved()).toBeNull();
    advance(e);
    expect(solved()).toBe(0);
    answer(r.teams[0].miners[0], false);
    expect(solved()).toBe(0);
    answer(r.teams[0].miners[1], true);
    answer(r.teams[1].miners[0], true);
    expect(solved()).toBe(2);
    advance(e);
    expect(solved()).toBeNull();
    while (r.stage !== 'mine') advance(e);
    expect(solved()).toBe(0);
  });
  it.each([
    ['8x8', 6, 7],
    ['10x10', 9, 10],
  ] as const)('%s: 두 후보는 거리가 같고 가는 길이 꼭 꺾인다', (size, leg, first) => {
    const { map, starts } = relayMap(size);
    const ring = turnRing(map, size);
    for (const at of [...ring, ...starts]) {
      const [a, b] = turnGoals(map, ring, at);
      expect(a).not.toBe(b);
      for (const g of [a, b]) {
        expect(bestPath(map, at, [g]).length).toBe(ring.includes(at) ? leg : first);
        expect(map.stations[g].row).not.toBe(map.stations[at].row);
        expect(map.stations[g].col).not.toBe(map.stations[at].col);
      }
    }
  });
  it('회의 → 채굴 → 확정 → 관람을 5턴 반복하고 마지막 관람 뒤 끝난다', () => {
    const e = game();
    const seen: string[] = [];
    for (let i = 0; i < 1500 && e.relay!.stage !== 'finish'; i++) {
      const key = e.round + e.relay!.stage;
      if (seen.at(-1) !== key) seen.push(key);
      tick(e, 1);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5].flatMap((n) => ['meet', 'mine', 'commit', 'watch'].map((s) => n + s)));
    expect(e.phase).toBe('DEBRIEF');
  });
  it('6×6은 배송 거리를 만들 수 없어 거절한다', () => {
    const e = new JunctionEngine('123456', 'teacher');
    e.joinParticipant('가');
    e.joinParticipant('나');
    const result = relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '6x6', mixed: true });
    expect(result.ok).toBe(false);
    expect(e.relay).toBeUndefined();
  });
  it('담당은 매 턴 돌고, 2~4명 어느 모둠에서도 빈 담당이 없다', () => {
    for (const n of [2, 6, 8]) {
      const e = game(n === 2 ? 2 : n, {});
      if (n === 8) e.relay!.teams[0].miners.push(...e.relay!.teams.pop()!.miners);
      const t = e.relay!.teams[0];
      const maps = new Set<string>();
      for (let turn = 0; turn < t.miners.length; turn++) {
        for (const job of ['map', 'scout', 'signal'] as const) expect(who(e, 0, job)).toBeDefined();
        maps.add(who(e, 0, 'map'));
        expect(t.miners.every((p) => me(e, p).map || me(e, p).scout || me(e, p).signal)).toBe(true);
        for (let k = 0; k < 4; k++) advance(e);
      }
      expect(maps.size).toBe(t.miners.length);
    }
  });
  it('담당이 끊기면 남은 학생이 바로 이어받는다', () => {
    const e = game(2);
    const pilot = who(e, 0, 'map');
    const other = e.relay!.teams[0].miners.find((p) => p !== pilot)!;
    expect(me(e, other).map).toBe(false);
    e.markDisconnected(pilot);
    expect(me(e, other)).toMatchObject({ map: true, scout: true, signal: true });
  });
  it('지도 담당만 목적지를 고르고, 들를 역을 지나는 길을 만든다', () => {
    const e = plain(game());
    const r = e.relay!,
      t = r.teams[0],
      pilot = who(e, 0, 'map'),
      scout = who(e, 0, 'scout');
    expect(send(e, scout, 'turnDestination', { station: t.goals![0] }).ok).toBe(false);
    expect(send(e, pilot, 'turnRoute', { vias: [] }).ok).toBe(false);
    expect(send(e, pilot, 'turnDestination', { station: r.turn!.ring.find((g) => !t.goals!.includes(g)) }).ok).toBe(false);
    expect(send(e, pilot, 'turnDestination', { station: t.goals![0] }).ok).toBe(true);
    expect(me(e, pilot).route).toHaveLength(10);
    const via = stationsOn(e.map, t.at, planRoute(e.map, t.at, [], t.goals![1])!)[4];
    expect(send(e, pilot, 'turnRoute', { vias: [via] }).ok).toBe(true);
    const stops = stationsOn(e.map, t.at, me(e, scout).route);
    expect(stops).toContain(via);
    expect(stops.at(-1)).toBe(t.goals![0]);
    expect(new Set(me(e, pilot).route).size).toBe(me(e, pilot).route.length);
    for (const vias of [[t.at], ['없는역'], [via, via], 'x', [1], ['a', 'b', 'c', 'd']])
      expect(send(e, pilot, 'turnRoute', { vias }).ok).toBe(false);
    // 다른 후보로 바꾸면 들를 역을 비우고 새로 그린다.
    expect(send(e, pilot, 'turnDestination', { station: t.goals![1] }).ok).toBe(true);
    expect(me(e, pilot).vias).toEqual([]);
    advance(e);
    expect(send(e, pilot, 'turnRoute', { vias: [] }).ok).toBe(false);
  });
  it('들를 역을 누른 순서와 상관없이 가장 짧게 잇는다', () => {
    const { map } = relayMap('10x10');
    const id = (code: string) => Object.values(map.stations).find((s) => s.code === code)!.id;
    const a = planRoute(map, id('B2'), [id('F2'), id('D2')], id('H5'))!;
    const b = planRoute(map, id('B2'), [id('D2'), id('F2')], id('H5'))!;
    expect(a).toEqual(b);
    expect(a).toHaveLength(9);
  });
  it('동선·바리케이드는 관람 전까지 다른 모둠과 전광판에 보이지 않는다', () => {
    const e = plain(game());
    const pilot = who(e, 0, 'map');
    send(e, pilot, 'turnDestination', { station: e.relay!.teams[0].goals![0] });
    const scout = who(e, 0, 'scout');
    const rail = barrierRails(e.map, e.relay!.teams.map((t) => t.at))[0];
    expect(send(e, scout, 'turnBarrier', { edge: rail }).ok).toBe(true);
    const pub = e.projectPublicBoard().relay!.turn!;
    expect(pub.teams[0].destination).toBe(e.relay!.teams[0].goals![0]);
    expect(pub.teams.every((t) => t.route.length === 0 && t.fuel === null)).toBe(true);
    expect(pub.barriers).toEqual([]);
    expect(JSON.stringify(e.projectPublicBoard().relay)).not.toContain(rail);
    // 상대 석탄은 정찰 담당 폰에만 온다.
    const scouts = e.relay!.teams[0].miners.map((p) => me(e, p)).filter((m) => m.scout);
    // 정찰 담당 두 명이 상대 네 모둠을 둘씩 나눠 본다.
    expect(scouts.map((m) => m.rivals.length)).toEqual([2, 2]);
    expect(new Set(scouts.flatMap((m) => m.rivals.map((o) => o.id))).size).toBe(4);
    expect(me(e, pilot).rivals).toHaveLength(0);
  });
  it('모두 함께 캔다: 초당 8 E, 정답 100 E, 낸 만큼 나눠 갖는다', () => {
    const e = game(6);
    advance(e);
    const r = e.relay!,
      t = r.teams[0],
      pid = t.miners[0];
    const ticket = r.tickets[pid];
    expect(t.miners.every((p) => e.projectStudentPrivate(p)!.relay!.question)).toBe(true);
    expect(send(e, pid, 'relayAnswer', { serial: ticket.serial, answer: r.questions[ticket.index].acceptedAnswers[0] }).ok).toBe(true);
    expect(t.energy).toBeCloseTo(100 / t.miners.length);
    tick(e, 10);
    expect(t.energy).toBeCloseTo(100 / t.miners.length + 80);
    expect(r.teams[1].energy).toBeCloseTo(80);
    e.markDisconnected(r.teams[1].miners[0]);
    tick(e, 1);
    expect(r.teams[1].energy).toBeCloseTo(88);
    tick(e, 100);
  });
  it('캔 비율대로 1칸씩 나누고 합이 맞는다', () => {
    expect(dealCoal(5, { a: 300, b: 200 })).toEqual({ a: 3, b: 2 });
    expect(dealCoal(5, { a: 100, b: 100, c: 100 })).toEqual({ a: 2, b: 2, c: 1 });
    expect(dealCoal(2, { a: 0, b: 0 })).toEqual({ a: 1, b: 1 });
    expect(dealCoal(0, { a: 10 })).toEqual({ a: 0 });
  });
  it('길막기: 정찰 담당이 고르고, 석탄 가진 학생이 1칸을 넣고, 작전이 바뀌면 확정이 풀린다', () => {
    const { e, r, x } = readyToWatch();
    const t = r.teams[0],
      scout = who(e, 0, 'scout'),
      pilot = who(e, 0, 'map');
    t.energy = 350;
    x[t.id].lumps = { [pilot]: 3, [scout]: 0 };
    const near = getAdjacentEdges(e.map, r.teams[1].at)[0].id;
    const rail = barrierRails(e.map, r.teams.map((o) => o.at))[0];
    expect(send(e, pilot, 'turnPay').ok).toBe(false);
    expect(send(e, scout, 'turnBarrier', { edge: near }).ok).toBe(false);
    expect(send(e, pilot, 'turnBarrier', { edge: rail }).ok).toBe(false);
    expect(send(e, scout, 'turnBarrier', { edge: rail }).ok).toBe(true);
    expect(send(e, scout, 'turnPay').ok).toBe(false);
    expect(send(e, scout, 'turnReady').ok).toBe(true);
    expect(send(e, pilot, 'turnPay').ok).toBe(true);
    expect(x[t.id].ready).toEqual([]);
    expect(send(e, scout, 'turnPay', { on: false }).ok).toBe(false);
    advance(e);
    expect(t.energy).toBe(250);
    expect(r.turn!.barriers).toMatchObject([{ edge: rail, teams: [t.id] }]);
    expect(x[t.id].fuel).toBe(2);
  });
  it('석탄을 넣지 않은 바리케이드는 서지 않는다', () => {
    const { e, r, x } = readyToWatch();
    x[r.teams[0].id].barrier = barrierRails(e.map, r.teams.map((o) => o.at))[0];
    advance(e);
    expect(r.turn!.barriers).toEqual([]);
  });
  it('부딪친 열차는 2칸을 내고 잠깐 멈춘 뒤 지나간다. 그 석탄은 막은 모둠이 받는다', () => {
    const { e, r, x } = readyToWatch();
    e.round = 2;
    const [a, b] = r.teams;
    a.energy = 500;
    b.energy = 100;
    const rail = x[a.id].route[1];
    x[b.id].barrier = rail;
    x[b.id].payer = b.miners[0];
    const stops = stationsOn(e.map, a.at, x[a.id].route);
    advance(e);
    // 석탄이 없는 모둠의 장면이 먼저일 수 있으므로 a의 장면이 시작될 때까지 보낸다.
    const act = r.turn!.acts!.find((v) => v.team === a.id)!;
    const pace = actPace(r.teams.length);
    expect(act.steps.map((v) => v.kind)).toEqual(['move', 'break', 'move', 'move']);
    tick(e, act.start + pace.intro + 1);
    expect(a.at).toBe(stops[1]);
    expect(b.energy).toBe(0);
    tick(e, 2);
    expect(r.turn!.log).toEqual([{ team: a.id, kind: 'break', edge: rail, owners: [b.id] }]);
    expect(b.energy).toBe(200);
    tick(e, act.len);
    expect(a.at).toBe(stops[3]);
    // 500 − 이동 3칸 − 돌파 2칸
    expect(a.energy).toBe(0);
    expect(a.steps).toBe(3);
  });
  it('뚫을 석탄이 모자라면 그 앞에 멈추고 남은 석탄은 다음 턴으로 넘어간다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = 250;
    b.energy = 100;
    x[b.id].barrier = x[a.id].route[1];
    x[b.id].payer = b.miners[0];
    const stop = stationsOn(e.map, a.at, x[a.id].route)[1];
    advance(e);
    advance(e);
    expect(r.stage).toBe('meet');
    expect(a.at).toBe(stop);
    expect(a.energy).toBe(150);
    // 못 간 모둠은 서 있는 역에서 동선을 다시 받는다.
    expect(x[a.id].route).toHaveLength(bestPath(e.map, stop, [a.destination!]).length);
    expect(e.projectPublicBoard().relay!.turn!.lastBarriers[0].hits).toEqual([a.id]);
  });
  it('멈춘 열차는 길을 뚫어 준 열차에 포함하지 않는다', () => {
    const { e, r, x } = readyToWatch();
    const [stopped, breaker, late] = r.teams;
    const line = x[late.id].route;
    for (const t of [stopped, breaker]) {
      t.at = getOtherStation(e.map.edges[line[0]], late.at);
      t.destination = late.destination;
      x[t.id].route = line.slice(1);
    }
    stopped.energy = 100;
    breaker.energy = late.energy = 900;
    r.turn.forecasts = [{ edge: line[1], kind: 'works' }];
    r.turn.accidents = [line[1]];
    advance(e);
    const step = r.turn.acts!.find((a) => a.team === late.id)!.steps[1];
    expect(step).toMatchObject({ kind: 'move', cleared: [breaker.id] });
  });
  it('내 바리케이드는 나를 막지 않고, 뚫린 뒤에 온 열차는 그냥 지나간다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b, c] = r.teams;
    // 세 모둠을 같은 길 위에 세운다: a는 바로 앞, c는 한 칸 뒤.
    const map = e.map;
    const id = (code: string) => Object.values(map.stations).find((s) => s.code === code)!.id;
    a.at = id('C2');
    c.at = id('B2');
    b.at = id('B8');
    a.destination = c.destination = b.destination = id('H5');
    const line = planRoute(map, c.at, [id('F2')], id('H5'))!;
    x[c.id].route = line;
    x[a.id].route = line.slice(1);
    x[b.id].route = [];
    a.energy = c.energy = 900;
    b.energy = 100;
    x[b.id].barrier = line[3];
    x[b.id].payer = b.miners[0];
    advance(e);
    advance(e);
    const log = r.turn!.log.filter((v) => v.kind === 'break');
    expect(log.map((v) => v.team)).toEqual([a.id]);
    expect(r.turn!.lastBarriers[0].hits).toEqual([a.id]);
  });
  it('같은 박자에 처음 도착하면 모두 5점, 늦으면 3점이고 한 턴에 한 번만 배송한다', () => {
    const { e, r, x } = readyToWatch(8);
    const [a, b, c] = r.teams;
    const goal = r.turn!.ring[0];
    const [north, , late] = [...getAdjacentEdges(e.map, goal)].map((v) => getOtherStation(v, goal));
    a.at = b.at = north;
    c.at = late;
    for (const t of [a, b, c]) {
      t.destination = goal;
      t.energy = 900;
      x[t.id].route = planRoute(e.map, t.at, [], goal)!;
    }
    const around = Object.keys(e.map.stations).find(
      (s) => s !== goal && s !== late && planRoute(e.map, late, [s], goal)?.length === 3,
    )!;
    x[c.id].route = planRoute(e.map, late, [around], goal)!;
    advance(e);
    advance(e);
    expect([a.score, b.score, c.score]).toEqual([5, 5, 3]);
    expect(a.energy).toBe(800);
    expect(a.destination).toBeUndefined();
    expect(a.goals).toEqual(turnGoals(e.map, r.turn!.ring, goal));
  });
  it('별길을 지나 배송하면 2점을 더하고, 별은 신호 담당에게만 보인다', () => {
    const { e, r, x } = readyToWatch();
    const t = r.teams[0];
    t.energy = 1200;
    t.marks = [x[t.id].route[2]];
    expect(me(e, who(e, 0, 'signal')).stars).toEqual(t.marks);
    expect(me(e, who(e, 0, 'map')).stars).toEqual([]);
    expect(e.projectStudentPrivate(who(e, 0, 'map'))!.relay).not.toHaveProperty('marks');
    advance(e);
    advance(e);
    expect(t.score).toBe(7);
  });
  it('모두 확정하면 기다리지 않고 출발한다', () => {
    const e = game(4);
    advance(e);
    advance(e);
    const all = e.relay!.teams.flatMap((t) => t.miners);
    for (const pid of all.slice(1)) expect(send(e, pid, 'turnReady').ok).toBe(true);
    expect(e.relay!.stage).toBe('commit');
    send(e, all[0], 'turnReady');
    expect(e.relay!.stage).toBe('watch');
  });
  it('3턴에 선착 기회가 한 번만 다시 열린다', () => {
    expect(reopenRound(5)).toBe(3);
    const e = game(4);
    const r = e.relay!;
    r.claimed = { x: 1 };
    while (e.round < 3) advance(e);
    expect(r.claimed.x).toBeUndefined();
    r.claimed = { x: 1 };
    relayAction(e, 'teacher', undefined, 'teacher:setTotalRounds', { totalRounds: 6 });
    while (e.round < 4) advance(e);
    expect(r.claimed.x).toBe(1);
  });
  it('관람 시간은 모둠별 장면 길이를 더한 값이고 교사가 늘릴 수 없다', () => {
    const { e, r } = readyToWatch();
    e.round = 2;
    r.teams[0].energy = 400;
    advance(e);
    const { intro, move, outro } = actPace(3);
    const moving = Math.ceil(intro + 4 * move + outro);
    expect(e.phaseDurationSec).toBe(REVEAL_SECONDS + moving + 2 * (intro + outro) + SETTLE_SECONDS);
    expect(relayAction(e, 'teacher', undefined, 'teacher:adjustTimer', { deltaSec: 15 }).ok).toBe(false);
  });
  it('장면으로 나눠 보여 준 결과가 모든 열차를 동시에 계산한 결과와 같다', () => {
    for (const n of [8, 10, 16])
      for (let k = 0; k < 6; k++) {
        const e = game(n);
        for (const p of e.participants.values()) p.isBot = true;
        while (e.relay!.stage !== 'finish') {
          while (e.relay!.stage !== 'watch') tick(e, 1);
          const { dry } = rehearse(e);
          const r = e.relay!,
            total = e.phaseDurationSec;
          const turns = r.turn!.acts!;
          expect(new Set(turns.map((v) => v.team)).size).toBe(r.teams.length);
          expect(total).toBeLessThanOrEqual(85);
          // 장면 도중에는 지금 모둠보다 뒤에 나올 모둠의 결과가 보이지 않는다.
          if (e.round > 1) {
            tick(e, turns[1].start - 1);
            expect(e.projectPublicBoard().relay!.turn!.act?.team).toBe(turns[0].team);
            expect(r.turn!.log.every((v) => v.team === turns[0].team)).toBe(true);
            tick(e, total - turns[1].start);
          } else {
            expect(total).toBeLessThanOrEqual(40);
            tick(e, total - 1);
          }
          const brief = (t: (typeof r.teams)[number]) => [t.id, t.at, t.score, t.deliveries, t.steps, !!t.star, t.destination];
          expect(r.stage).toBe('watch');
          expect(r.teams.map(brief)).toEqual(dry.teams.map(brief));
          r.teams.forEach((t, i) => expect(t.energy).toBeCloseTo(dry.teams[i].energy));
          expect(Object.keys(r.claimed).sort()).toEqual(Object.keys(dry.claimed).sort());
          const hits = (list: { edge: string; hits: string[] }[]) => list.map((b) => [b.edge, [...b.hits].sort()]);
          expect(hits(r.turn!.barriers)).toEqual(hits(dry.turn.barriers));
          tick(e, 1);
        }
      }
  });
  it('첫 턴은 모든 열차가 함께 출발하고, 부딪힌 곳을 겹치지 않게 차례로 비춘다', () => {
    const { e, r, x } = readyToWatch(8);
    const [a, b] = r.teams;
    for (const t of [a, b]) t.energy = 600;
    advance(e);
    // 두 열차의 두 번째 칸에 사고를 하나씩 놓고 장면을 다시 쓴다.
    const walls = [a, b].map((t) => x[t.id].route[1]);
    e.round = 1;
    r.stage = 'commit';
    r.turn.forecasts = walls.map((edge) => ({ edge, kind: 'rocks' }));
    r.turn.accidents = walls;
    advance(e);
    const turn = () => e.projectPublicBoard().relay!.turn!;
    tick(e, REVEAL_SECONDS - 1);
    expect(turn().race).toBeNull();
    tick(e, 1);
    expect(turn().act).toBeNull();
    const race = turn().race!;
    expect(race.map((v) => v.team)).toEqual(r.teams.map((t) => t.id));
    expect(new Set(race.map((v) => v.start + ':' + v.len)).size).toBe(1);
    const lead = [a, b].map((t) => race.find((v) => v.team === t.id)!);
    for (const v of lead) expect(v.steps[0]).toMatchObject({ kind: 'move', at: RACE_PACE.intro });
    if (walls[0] !== walls[1]) {
      const [p, q] = lead.map((v) => v.steps.find((k) => k.kind === 'break')!);
      expect(q.at).toBeCloseTo(p.at + p.dur);
    }
    tick(e, race[0].len);
    expect([a, b].map((t) => x[t.id].done)).toEqual([4, 4]);
    expect(turn().verdict).toMatchObject({ far: 4, best: [a.id, b.id] });
  });
  it('가장 멀리 갈 열차를 확정한 뒤부터 출발 전까지 고르고, 점수는 그대로다', () => {
    const { e, r } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = 300;
    const [p, q] = a.miners;
    expect(send(e, p, 'turnGuess', { team: a.id }).ok).toBe(false);
    send(e, p, 'turnReady');
    expect(me(e, p).guessOpen).toBe(true);
    expect(send(e, p, 'turnGuess', { team: '없는 열차' }).ok).toBe(false);
    expect(send(e, p, 'turnGuess', { team: b.id }).ok).toBe(true);
    expect(send(e, p, 'turnGuess', { team: a.id }).ok).toBe(true);
    expect(me(e, p)).toMatchObject({ guess: a.id, ready: true });
    advance(e);
    expect(send(e, q, 'turnGuess', { team: b.id }).ok).toBe(true);
    tick(e, REVEAL_SECONDS);
    expect(send(e, q, 'turnGuess', { team: a.id }).ok).toBe(false);
    expect(e.projectPublicBoard().relay!.turn!.verdict).toBeNull();
    tick(e, e.timerRemainingSec - 1);
    expect(e.projectPublicBoard().relay!.turn!.verdict).toEqual({ best: [a.id], far: 3, picks: 2, hits: 1 });
    expect(r.teams.map((t) => t.score)).toEqual(r.teams.map(() => 0));
    tick(e, 1);
    expect(me(e, p).guess).toBeNull();
  });
  it('기적은 우리 장면에서 한 번만 울린다', () => {
    const { e, r } = readyToWatch();
    e.round = 2;
    advance(e);
    const [first, second] = r.turn.acts!.map((v) => r.teams.find((t) => t.id === v.team)!);
    expect(send(e, first.miners[0], 'turnWhistle').ok).toBe(false);
    tick(e, REVEAL_SECONDS);
    expect(me(e, first.miners[0]).whistle).toBe('ready');
    expect(me(e, second.miners[0]).whistle).toBeNull();
    expect(send(e, second.miners[0], 'turnWhistle').ok).toBe(false);
    expect(send(e, first.miners[0], 'turnWhistle').ok).toBe(true);
    expect(send(e, first.miners[0], 'turnWhistle').ok).toBe(false);
    expect(me(e, first.miners[0]).whistle).toBe('blown');
    expect(e.projectPublicBoard().relay!.turn!.whistles).toEqual([
      { team: first.id, name: e.participants.get(first.miners[0])!.name },
    ]);
  });
  it('길막기 때문에 놓친 점수를 막힌 모둠 장면에 적는다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = x[a.id].route.length * 100;
    b.energy = 100;
    x[b.id].barrier = x[a.id].route[1];
    x[b.id].payer = b.miners[0];
    advance(e);
    const hit = r.turn!.acts!.find((v) => v.team === a.id)!.steps.find((v) => v.kind === 'break');
    expect(hit).toMatchObject({ owners: [b.id], lost: 5 });
    expect(e.projectPublicBoard().relay!.turn!.barriers[0].lost).toBeUndefined();
    tick(e, e.phaseDurationSec - 1);
    expect(e.projectPublicBoard().relay!.turn!.barriers[0].lost).toEqual({ [a.id]: 5 });
  });
  describe('막기 점수', () => {
    /** a가 달리고 b가 a의 길을 막은 뒤 관람까지 끝낸다. */
    const block = (scoreA: number, scoreB: number, energyA = 900) => {
      const { e, r, x } = readyToWatch();
      e.round = 2;
      const [a, b] = r.teams;
      a.score = scoreA;
      b.score = scoreB;
      a.energy = energyA;
      b.energy = 100;
      x[b.id].barrier = x[a.id].route[1];
      x[b.id].payer = b.miners[0];
      a.destination = undefined;
      advance(e);
      const steps = r.turn.acts!.find((v) => v.team === a.id)!.steps;
      tick(e, e.phaseDurationSec - 1);
      return { a, b, r, step: steps.find((v) => v.kind === 'break' || v.kind === 'stop')! };
    };
    it('앞선 열차가 뚫으면 석탄과 함께 1점을 받는다', () => {
      const { a, b, r, step } = block(8, 3);
      expect(step).toMatchObject({ kind: 'break', scorers: [b.id] });
      expect(r.turn.log[0]).toMatchObject({ team: a.id, scorers: [b.id] });
      expect(b.score).toBe(4);
      expect(b.energy).toBe(200);
      expect(a.score).toBe(8);
    });
    it('점수가 같거나 낮은 열차, 멈춘 열차로는 받지 않는다', () => {
      for (const [mine, theirs, coal] of [[5, 5, 900], [2, 5, 900], [8, 3, 250]]) {
        const { b, step } = block(mine, theirs, coal);
        expect(step).not.toHaveProperty('scorers');
        expect(b.score).toBe(theirs);
      }
    });
    it('같은 곳을 막은 모둠은 조건에 맞는 모둠만 1점씩 받고, 놓친 점수에는 섞이지 않는다', () => {
      const { e, r, x } = readyToWatch();
      e.round = 2;
      const [a, b, c] = r.teams;
      [a.score, b.score, c.score] = [6, 2, 9];
      a.energy = x[a.id].route.length * 100;
      for (const t of [b, c]) {
        t.energy = 100;
        x[t.id].barrier = x[a.id].route[1];
        x[t.id].payer = t.miners[0];
      }
      advance(e);
      const hit = r.turn.acts!.find((v) => v.team === a.id)!.steps.find((v) => v.kind === 'break');
      expect(hit).toMatchObject({ scorers: [b.id], lost: 5 });
      advance(e);
      expect([b.score, c.score]).toEqual([3, 9]);
      expect(b.earned).toBe(0);
    });
  });
  it('저장했다가 다시 열어도 이어진다', () => {
    const e = game();
    advance(e);
    tick(e, 5);
    const back = JunctionEngine.fromSnapshot(JSON.parse(JSON.stringify(e.exportSnapshot())));
    for (let i = 0; i < 5; i++) advance(back);
    expect(back.round).toBe(2);
    expect(back.relay!.stage).toBe('commit');
  });
  it('강은 다리 3곳으로만 건너고 호수 4곳에는 역과 선로가 없다. 배송 거리는 4칸 넘게 늘지 않는다', () => {
    for (const [size, longest] of [['8x8', 10], ['10x10', 13]] as const)
      for (let k = 0; k < 40; k++) {
        const { map: base, starts } = relayMap(size);
        const ring = turnRing(base, size);
        const map = turnTerrain(base, ring, starts, k === 0 ? () => 0 : Math.random);
        const crossing = Object.values(map.edges).filter((x) => {
          const cols = [x.from, x.to].map((id) => map.stations[id].col);
          return Math.min(...cols) === map.riverAfterCol && Math.max(...cols) === map.riverAfterCol + 1;
        });
        expect(crossing).toHaveLength(BRIDGES);
        expect(crossing.every((x) => x.isBridge)).toBe(true);
        expect(map.lakes).toHaveLength(LAKES);
        expect(Object.keys(map.stations)).toHaveLength(map.rows ** 2 - LAKES);
        for (const x of Object.values(map.edges)) expect(map.stations[x.from] && map.stations[x.to]).toBeTruthy();
        for (const at of [...ring, ...starts])
          for (const g of turnGoals(map, ring, at)) expect(bestPath(map, at, [g]).length).toBeGreaterThan(0);
        ring.forEach((at) => {
          for (const g of turnGoals(map, ring, at)) expect(bestPath(map, at, [g]).length).toBeLessThanOrEqual(longest);
        });
      }
  });
  it('모든 목적지가 한 칸 앞이어도 예보 네 곳을 채우고 6인 모둠 모두에게 담당을 준다', () => {
    const e = game(30);
    for (const t of e.relay!.teams) t.destination = getOtherStation(getAdjacentEdges(e.map, t.at)[0], t.at);
    openMeeting(e);
    expect(new Set(e.relay!.turn.forecasts!.map((f) => f.edge)).size).toBe(FORECASTS);
    for (const t of e.relay!.teams) {
      expect(t.miners).toHaveLength(6);
      for (const p of t.miners) {
        const d = me(e, p);
        expect(Boolean(d.map || d.scout || d.safe || d.signal)).toBe(true);
      }
    }
  });
  it('회의 때 ⚠ 4곳을 모두에게 예고하고, 진짜 사고 2곳은 관람 때만 드러난다', () => {
    const e = game();
    const s = e.relay!.turn!;
    const pub = () => e.projectPublicBoard().relay!.turn!;
    expect(pub().forecasts).toHaveLength(FORECASTS);
    expect(s.accidents).toHaveLength(ACCIDENTS);
    expect(s.forecasts!.filter((f) => e.map.edges[f.edge].isBridge).length).toBeLessThanOrEqual(2);
    expect(Object.keys(pub())).not.toContain('accidents');
    expect(pub().barriers).toEqual([]);
    advance(e);
    advance(e);
    const real = [...s.accidents!];
    advance(e);
    expect(pub().forecasts).toEqual([]);
    expect(pub().barriers.map((b) => b.edge).sort()).toEqual(real.sort());
    expect(pub().barriers.every((b) => b.hazard && !b.teams.length)).toBe(true);
  });
  it('사고에 부딪친 열차는 2칸을 내고 지나가며 그 석탄은 아무도 받지 않는다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = 500;
    const rail = x[a.id].route[1];
    r.turn!.forecasts = [{ edge: rail, kind: 'rocks' }];
    r.turn!.accidents = [rail];
    advance(e);
    tick(e, e.phaseDurationSec - 1);
    expect(r.turn!.log).toEqual([{ team: a.id, kind: 'break', edge: rail, owners: [], hazard: 'rocks' }]);
    expect(b.energy).toBe(0);
    expect([a.energy, a.steps]).toEqual([0, 3]);
    advance(e);
    // 사고는 지난 바리케이드 기록에 섞이지 않는다.
    expect(e.projectPublicBoard().relay!.turn!.lastBarriers).toEqual([]);
  });
  it('사고가 난 선로에는 바리케이드를 놓은 모둠도 막히고, 다른 모둠의 석탄은 막은 모둠이 받는다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = 600;
    const rail = x[a.id].route[1];
    x[a.id].barrier = rail;
    x[a.id].payer = a.miners[0];
    r.turn!.forecasts = [{ edge: rail, kind: 'works' }];
    r.turn!.accidents = [rail];
    advance(e);
    advance(e);
    expect(r.turn!.log[0]).toMatchObject({ team: a.id, kind: 'break', owners: [], hazard: 'works' });
    expect(b.energy).toBe(0);
  });
  it('예보 담당만 안전한 ⚠ 한 곳을 안다. 5명부터 담당이 따로 있다', () => {
    for (const n of [4, 12, 28]) {
      const e = game(n);
      const s = e.relay!.turn!;
      for (const t of e.relay!.teams) {
        const knows = t.miners.filter((p) => me(e, p).safe);
        expect(knows).toHaveLength(1);
        expect(s.accidents).not.toContain(me(e, knows[0]).safe);
        expect(me(e, knows[0]).signal).toBe(t.miners.length < 5);
      }
    }
  });
  it('화물 점수는 3~9점이고 먼저 온 모둠은 전부, 늦으면 절반을 받는다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    const goal = r.turn!.ring[0];
    const [north, , late] = getAdjacentEdges(e.map, goal).map((v) => getOtherStation(v, goal));
    r.turn!.cargo = { [goal]: 9 };
    a.at = north;
    b.at = late;
    for (const t of [a, b]) {
      t.destination = goal;
      t.energy = 900;
    }
    x[a.id].route = planRoute(e.map, north, [], goal)!;
    const around = Object.keys(e.map.stations).find(
      (v) => v !== goal && v !== late && planRoute(e.map, late, [v], goal)?.length === 3,
    )!;
    x[b.id].route = planRoute(e.map, late, [around], goal)!;
    advance(e);
    advance(e);
    expect([a.score, b.score]).toEqual([9, 5]);
  });
  it('3턴에 화물 점수를 다시 섞는다', () => {
    const e = game(4);
    const s = e.relay!.turn!;
    const sorted = () => Object.values(s.cargo!).sort((p, q) => p - q);
    expect(sorted()).toEqual([...CARGO]);
    const first = s.cargo;
    while (e.round < 3) advance(e);
    expect(s.cargo).not.toBe(first);
    expect(sorted()).toEqual([...CARGO]);
  });
  it('최대 5모둠이다', () => {
    expect([2, 6, 10, 24, 30].map((n) => teamCount(n))).toEqual([1, 3, 5, 5, 5]);
    expect(game(30).relay!.teams.map((t) => t.miners.length)).toEqual([6, 6, 6, 6, 6]);
  });
  it('화물 점수와 예보가 없던 저장 경기도 이어진다', () => {
    const e = game(8);
    const snap = JSON.parse(JSON.stringify(e.exportSnapshot()));
    const strip = (o: any): void => {
      if (!o || typeof o !== 'object') return;
      for (const k of ['cargo', 'forecasts', 'accidents', 'lakes']) delete o[k];
      Object.values(o).forEach(strip);
    };
    strip(snap);
    const back = JunctionEngine.fromSnapshot(snap);
    for (let i = 0; i < 9; i++) expect(advance(back).ok).toBe(true);
    expect(back.relay!.turn!.cargo).toBeUndefined();
  });
  it('봇만 있어도 끝까지 간다', () => {
    const e = game(16);
    for (const p of e.participants.values()) p.isBot = true;
    for (let i = 0; i < 1500 && e.relay!.stage !== 'finish'; i++) tick(e, 1);
    expect(e.relay!.stage).toBe('finish');
    expect(e.relay!.teams.reduce((a, t) => a + t.deliveries, 0)).toBeGreaterThan(8);
  });
  it('8×8 3인 모둠 부동소수점 오차에도 공개 석탄·잔량이 어긋나거나 음수가 되지 않는다', () => {
    const e = plain(game(3, { size: '8x8', visibility: 'live', balanced: false }));
    const t = e.relay!.teams[0];
    advance(e); // mine
    advance(e); // commit
    t.energy = 0;
    for (let i = 0; i < 120; i++) t.energy += 5 / 3;
    expect(t.energy).toBeLessThan(200);
    expect(e.projectPublicBoard().relay!.teams[0].energy).toBe(200);
    expect(me(e, t.miners[0]).coal).toBe(2);
    advance(e); // watch
    advance(e); // meet
    expect(t.energy).toBe(0);
    expect(me(e, t.miners[0]).coal).toBe(0);
    expect(e.projectPublicBoard().relay!.teams[0].energy).toBe(0);
  });
  it('dealCoal은 이미 올림된 학생에게 나머지를 중복 지급하지 않고 빈 입력을 안전히 처리한다', () => {
    expect(dealCoal(5, { a: 2 - 1e-12, b: 1.5, c: 1.5 })).toEqual({ a: 2, b: 2, c: 1 });
    expect(dealCoal(3, {})).toEqual({});
  });
  it('현재 서 있는 역은 목적지로 고를 수 없다', () => {
    const e = game(4);
    const t = e.relay!.teams[0];
    t.at = t.goals![1];
    const pilot = who(e, 0, 'map');
    expect(send(e, pilot, 'turnDestination', { station: t.at }).ok).toBe(false);
    advance(e);
    expect(t.destination).toBe(t.goals![0]);
  });
  it('planRoute는 목적지 바로 뒤 경유 역도 목적지를 미리 지나지 않고 잇는다', () => {
    for (const [size, fromCode, viaCode, toCode] of [
      ['10x10', 'B2', 'H6', 'H5'],
      ['8x8', 'B2', 'F5', 'F4'],
    ] as const) {
      const { map } = relayMap(size);
      const id = (code: string) => Object.values(map.stations).find((s) => s.code === code)!.id;
      const from = id(fromCode),
        via = id(viaCode),
        to = id(toCode);
      const route = planRoute(map, from, [via], to);
      expect(route).not.toBeNull();
      const stops = stationsOn(map, from, route!);
      expect(stops).toContain(via);
      expect(stops.at(-1)).toBe(to);
      expect(stops.slice(1, -1)).not.toContain(to);
    }
  });
  it('잠시 끊긴 학생 모둠은 봇으로 덮어쓰지 않고, 채굴한 석탄 칸을 보존한다', () => {
    const e = game(4);
    const r = e.relay!;
    const [human, bot] = r.teams;
    for (const pid of bot.miners) e.participants.get(pid)!.isBot = true;
    const pilot = who(e, 0, 'map');
    const goal = human.goals![0];
    expect(send(e, pilot, 'turnDestination', { station: goal }).ok).toBe(true);
    advance(e); // mine
    tick(e, 15);
    // 전원 잠시 끊김
    for (const pid of human.miners) e.markDisconnected(pid);
    advance(e); // commit
    expect(r.turn!.teams[human.id].lumps[human.miners[0]]).toBeGreaterThanOrEqual(0);
    expect(Object.values(r.turn!.teams[human.id].lumps).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    // 봇 모둠은 확정 단계에서 자동으로 준비 완료 표시된다
    const botPub = e.projectPublicBoard().relay!.turn!.teams[1];
    expect(botPub.ready).toBe(botPub.members);
    // 사람 모둠이 전원 끊겨도 다음 회의로 넘어가며 봇이 목적지·동선을 덮어쓰지 않는다
    advance(e); // watch
    advance(e); // meet
    expect(human.destination).toBe(goal);
    expect(r.turn!.teams[human.id].vias).toEqual([]);
  });
  it('선착 재개방 후 턴을 늘려도 turnPublic.reopen은 처음 열린 턴으로 유지된다', () => {
    const e = game(4);
    while (e.round < 3) advance(e);
    expect(e.projectPublicBoard().relay!.turn!.reopen).toBe(3);
    relayAction(e, 'teacher', undefined, 'teacher:setTotalRounds', { totalRounds: 6 });
    while (e.round < 4) advance(e);
    expect(e.projectPublicBoard().relay!.turn!.reopen).toBe(3);
  });

  it('끊긴 자리는 이름이나 자리 번호로 PIN 없이 되찾고, 접속 중인 자리는 뺏지 못한다', () => {
    const e = game(30);
    expect(e.joinParticipant('신규', { allowLateJoin: true }).ok).toBe(false);
    const [a, b] = [...e.participants.values()];
    const team = e.relay!.teams.find((t) => t.miners.includes(a.id))!.id;
    advance(e);

    // 아직 접속 중이면 같은 이름도, 자리 번호도 막힌다.
    expect(e.joinParticipant(a.name, { allowLateJoin: true }).ok).toBe(false);
    expect(e.reclaimSeat(a.id).ok).toBe(false);

    e.markDisconnected(a.id);
    e.markDisconnected(b.id);
    expect(awaySeats(e.projectPublicBoard().presence).map((x) => x.name)).toEqual([a.name, b.name]);

    expect(e.joinParticipant(a.name, { allowLateJoin: true }).participant?.id).toBe(a.id);
    expect(e.reclaimSeat(b.id).participant?.id).toBe(b.id);
    expect(awaySeats(e.projectPublicBoard().presence)).toEqual([]);
    expect(e.participants.size).toBe(30);
    expect(e.relay!.teams.find((t) => t.miners.includes(a.id))!.id).toBe(team);

    // 내보낸 학생은 자리 번호로도 돌아오지 못한다.
    e.kickParticipant(a.id);
    expect(e.reclaimSeat(a.id).ok).toBe(false);
    expect(e.reclaimSeat('p_999').ok).toBe(false);
  });
  it('4턴 도중 합류해도 기존 지도 담당을 바꾸지 않는다', () => {
    const e = game(10);
    e.round = 4;
    const before = who(e, 0, 'map');
    const late = e.joinParticipant('지각생', { allowLateJoin: true }).participant!;
    expect(who(e, 0, 'map')).toBe(before);
    expect(me(e, late.id).signal).toBe(true);
  });
  it('채굴 중에 새로 온 학생은 접속자가 가장 적은 모둠에 타고 바로 문제를 받는다', () => {
    const e = game(12);
    advance(e);
    const small = e.relay!.teams.at(-1)!;
    e.markDisconnected(small.miners[0]);
    const { participant } = e.joinParticipant('지각생', { allowLateJoin: true });
    expect(participant!.isSpectator).toBe(false);
    expect(small.miners).toContain(participant!.id);
    expect(e.projectStudentPrivate(participant!.id)!.relay!.question).toBeTruthy();
    for (let i = 0; i < 8; i++) advance(e);
    expect(e.projectStudentPrivate(participant!.id)!.relay).toBeTruthy();
  });
});
