import { describe, expect, it } from 'vitest';
import { JunctionEngine } from '../engine/junctionEngine';
import { relayAction, syncRelay } from '../engine/relay';
import { bestPath, relayMap } from '../shared/relayMap';
import { getAdjacentEdges, getOtherStation } from '../shared/maps';
import {
  REVEAL_SECONDS,
  SETTLE_SECONDS,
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
      mode: 'turns',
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
/** 관람 직전 상태를 직접 만든다: 0번 모둠만 달리고 나머지는 석탄이 없다. */
function readyToWatch(n = 6) {
  const e = game(n);
  const r = e.relay!;
  advance(e);
  advance(e);
  for (const t of r.teams) t.energy = 0;
  return { e, r, x: r.turn!.teams };
}

describe('턴제 배송', () => {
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
    const result = relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '6x6', mode: 'turns', mixed: true });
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
    const e = game();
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
    const e = game();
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
    expect(me(e, scout).rivals).toHaveLength(3);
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
  it('부딪친 열차는 2칸을 내고 한 박자 쉰 뒤 지나간다. 그 석탄은 막은 모둠이 받는다', () => {
    const { e, r, x } = readyToWatch();
    const [a, b] = r.teams;
    a.energy = 500;
    b.energy = 100;
    const rail = x[a.id].route[1];
    x[b.id].barrier = rail;
    x[b.id].payer = b.miners[0];
    const stops = stationsOn(e.map, a.at, x[a.id].route);
    advance(e);
    tick(e, REVEAL_SECONDS + 1);
    expect(a.at).toBe(stops[1]);
    tick(e, 1);
    expect(a.at).toBe(stops[1]);
    expect(r.turn!.events).toEqual([{ team: a.id, kind: 'break', edge: rail, owners: [b.id] }]);
    expect(b.energy).toBe(200);
    tick(e, 1);
    expect(a.at).toBe(stops[2]);
    tick(e, 1);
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
    expect(e.projectStudentPrivate(who(e, 0, 'map'))!.relay!.marks).toBeUndefined();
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
  it('관람 시간은 움직인 칸 수에 맞고 교사가 늘릴 수 없다', () => {
    const { e, r } = readyToWatch();
    r.teams[0].energy = 400;
    advance(e);
    expect(e.phaseDurationSec).toBe(REVEAL_SECONDS + 4 + SETTLE_SECONDS);
    expect(relayAction(e, 'teacher', undefined, 'teacher:adjustTimer', { deltaSec: 15 }).ok).toBe(false);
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
  it('봇만 있어도 끝까지 간다', () => {
    const e = game(16);
    for (const p of e.participants.values()) p.isBot = true;
    for (let i = 0; i < 1500 && e.relay!.stage !== 'finish'; i++) tick(e, 1);
    expect(e.relay!.stage).toBe('finish');
    expect(e.relay!.teams.reduce((a, t) => a + t.deliveries, 0)).toBeGreaterThan(8);
  });
});
