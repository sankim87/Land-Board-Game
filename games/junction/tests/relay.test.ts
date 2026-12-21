import { regroupSeconds, REGROUP_SECONDS } from '../shared/relay';
import { workBlockReason, workCost, WORK_COST, WORK_LEADER_COST, WORK_TOLL } from '../shared/relayWorks';
import { describe, it, expect } from 'vitest';
import { JunctionEngine } from '../engine/junctionEngine';
import { relayAction, syncRelay } from '../engine/relay';
import { bestPath, hasBypasses, relayMap } from '../shared/relayMap';
import { getAdjacentEdges, getOtherStation, shortestDistance } from '../shared/maps';
import { dispatchPair, starRails } from '../shared/relayRoutes';
import { RoomManager } from '../../../server/roomManager';
function game(n = 30, signals = true) {
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < n; i++) e.joinParticipant('학생' + i);
  expect(
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '10x10', signals, mixed: true })
      .ok,
  ).toBe(true);
  return e;
}
const advance = (e: JunctionEngine) => relayAction(e, 'teacher', undefined, 'teacher:advancePhase', {});
const tick = (e: JunctionEngine, s: number) => syncRelay(e, e.relay!.last + s * 1000);
const send = (e: JunctionEngine, pid: string, action: string, more: Record<string, unknown>) =>
  relayAction(e, 'student', pid, 'student:relay' + action, { round: e.round, ...more });
describe('릴레이 배송', () => {
  it.each(['6x6', '8x8', '10x10'] as const)(
    '%s starts have equal distances to all four central choices',
    (size) => {
      const { map, starts, inner } = relayMap(size);
      expect(new Set(starts).size).toBe(8);
      expect(
        new Set(
          starts.map((s) =>
            inner
              .map((id) => shortestDistance(map, s, id, () => true))
              .sort()
              .join(','),
          ),
        ).size,
      ).toBe(1);
    },
  );
  it('forms at most eight balanced teams and switches every role after a frozen discussion', () => {
    for (let n = 2; n <= 30; n++) {
      const e = game(n, false),
        r = e.relay!;
      expect(r.teams.length).toBeLessThanOrEqual(8);
      const groups = r.teams.map((t) => [...t.miners, ...t.drivers]);
      expect(new Set(groups.flat()).size).toBe(n);
      expect(groups.every((g) => g.length >= 2 && g.length <= 4)).toBe(true);
      const before = [...r.teams[0].miners];
      tick(e, 60);
      expect(r.stage).toBe('plan');
      const energy = r.teams[0].energy;
      expect(regroupSeconds(e.projectPublicBoard())).toBe(15);
      tick(e, 15);
      expect(regroupSeconds(e.projectPublicBoard())).toBe(0);
      tick(e, 30);
      expect(r.teams[0].energy).toBe(energy);
      expect(r.teams[0].drivers.sort()).toEqual(before.sort());
      expect(r.stage).toBe('drive');
    }
  });
  it('keeps answers private, caps idle charge and rejects repeat and stale actions', () => {
    const e = game(),
      r = e.relay!,
      t = r.teams[0],
      pid = t.miners[0],
      ticket = r.tickets[pid];
    expect(e.projectPublicBoard().csvQuestionCount).toBe(90);
    expect(e.projectStudentPrivate(t.drivers[0])!.relay!.question).toBeUndefined();
    expect(JSON.stringify(e.projectPublicBoard())).not.toContain('acceptedAnswers');
    expect(e.projectStudentPrivate(pid)!.relay!.question!.correctAnswer).toBeUndefined();
    tick(e, 18);
    expect(t.energy).toBe(176);
    const payload = { serial: ticket.serial, answer: r.questions[ticket.index].acceptedAnswers[0] };
    expect(send(e, pid, 'Answer', payload).ok).toBe(true);
    expect(t.energy).toBe(201);
    expect(send(e, pid, 'Answer', payload).ok).toBe(false);
    tick(e, 1);
    expect(send(e, pid, 'Answer', payload).ok).toBe(false);
    expect(r.tickets[pid].index).not.toBe(ticket.index);
  });
  it('rotates drivers only after the queued hop and refuses invalid rails', () => {
    const e = game(),
      r = e.relay!,
      t = r.teams[0],
      pid = t.drivers[0],
      edge = getAdjacentEdges(e.map, t.at)[0];
    const target = getOtherStation(edge, t.at),
      payload = { steps: 0, edge: edge.id };
    expect(send(e, pid, 'Destination', { steps: 0, station: t.goals![0] }).ok).toBe(true);
    expect(send(e, t.drivers[1], 'Drive', payload).ok).toBe(false);
    expect(send(e, pid, 'Drive', { ...payload, edge: 'x' }).ok).toBe(false);
    expect(send(e, pid, 'Drive', payload).ok).toBe(true);
    tick(e, 9);
    expect(t.steps).toBe(0);
    tick(e, 1);
    expect(t.at).toBe(target);
    expect(t.energy).toBe(10);
    expect(t.turn).toBe(1);
    expect(send(e, pid, 'Drive', payload).ok).toBe(false);
  });
  it('keeps both jobs available even when one phone disconnects', () => {
    const e = game(2),
      t = e.relay!.teams[0];
    e.markDisconnected(t.miners[0]);
    expect(e.projectStudentPrivate(t.drivers[0])!.relay!.question).toBeDefined();
    e.participants.get(t.miners[0])!.connected = true;
    e.markDisconnected(t.drivers[0]);
    expect(e.projectStudentPrivate(t.miners[0])!.relay!.myTurn).toBe(true);
  });
  it('permits one ballot per team and leaves the first train free both ways', () => {
    const e = game(),
      r = e.relay!;
    for (let i = 0; i < 4; i++) advance(e);
    expect(r.stage).toBe('vote');
    const t = r.teams[0];
    expect(r.options[0].length).toBe(3);
    expect(hasBypasses(e.map, r.options[0])).toBe(true);
    expect(send(e, t.miners[0], 'Vote', { vote: 1 }).ok).toBe(false);
    expect(send(e, t.drivers[0], 'Vote', { vote: 1 }).ok).toBe(true);
    expect(send(e, t.drivers[0], 'Vote', { vote: 0 }).ok).toBe(true);
    expect(e.projectPublicBoard().relay!.votes).toEqual([]);
    advance(e);
    expect(r.votes).toEqual([1, 0]);
    advance(e);
    const edge = e.map.edges[r.red[0]];
    t.at = edge.from;
    t.destination = t.goals![0];
    t.energy = 200;
    expect(send(e, t.drivers[0], 'Drive', { steps: 0, edge: edge.id }).ok).toBe(true);
    tick(e, 2);
    expect(t.steps).toBe(1);
    expect(t.pending).toBe(false);
    expect(r.crossings[edge.id].owners).toEqual([t.id]);
    send(e, t.drivers[1], 'Drive', { steps: 1, edge: edge.id });
    tick(e, 2);
    expect(t.steps).toBe(2);
    expect(t.at).toBe(edge.from);
    expect(t.pending).toBe(false);
    expect(t.energy).toBe(44);
  });
  it('shares a first crossing and cancels a newly costly reservation without moving or billing', () => {
    const e = game(),
      r = e.relay!,
      [a, b, c] = r.teams;
    const edge = getAdjacentEdges(e.map, a.at)[0];
    r.red = [edge.id];
    for (const t of [a, b, c]) {
      t.at = edge.from;
      t.destination = t.goals![0];
      t.queued = edge.id;
      t.energy = t === c ? 0 : 100;
    }
    tick(e, 2);
    expect(r.crossings[edge.id].owners).toEqual([a.id, b.id]);
    tick(e, 1);
    expect(c.queued).toBeNull();
    expect(c.reroute).toBe(true);
    expect(c.energy).toBe(33);
    expect(c.at).toBe(edge.from);
    expect(c.steps).toBe(0);
    expect(send(e, c.drivers[0], 'Drive', { steps: 0, edge: edge.id, acceptRed: true }).ok).toBe(true);
    tick(e, 7);
    expect(c.pending).toBe(true);
    expect(c.energy).toBe(10);
  });
  it('charges a rival rail on arrival, then waives every other rail that round', () => {
    const e = game(),
      r = e.relay!,
      t = r.teams[0];
    e.round = 3;
    t.energy = 200;
    for (const [i, dest] of [r.inner[0], r.outer[0]].entries()) {
      t.destination = dest;
      const edge = getAdjacentEdges(e.map, dest)[0];
      t.at = getOtherStation(edge, dest);
      r.red.push(edge.id);
      r.crossings[edge.id] = { second: 0, owners: [r.teams[1].id] };
      send(e, t.drivers[t.turn], 'Drive', { steps: t.steps, edge: edge.id, acceptRed: true });
      tick(e, 2);
      expect(t.score).toBe(i === 0 ? 4 : 9);
      expect(t.pending).toBe(false);
    }
  });
  it('carries a pending point across the last break and settles it once', () => {
    const e = game(),
      r = e.relay!,
      t = r.teams[0];
    e.round = 3;
    const dest = r.inner[0],
      end = getAdjacentEdges(e.map, dest)[0];
    t.destination = dest;
    const prev = getOtherStation(end, dest),
      edge = getAdjacentEdges(e.map, prev).find((x) => x.id !== end.id)!;
    t.at = getOtherStation(edge, prev);
    t.energy = 400;
    r.red = [edge.id, end.id];
    for (const id of r.red) r.crossings[id] = { second: 0, owners: [r.teams[1].id] };
    t.queued = edge.id;
    t.acceptedRed = true;
    tick(e, 2);
    expect(t.pending).toBe(true);
    advance(e);
    advance(e);
    expect(e.round).toBe(4);
    expect(t.pending).toBe(true);
    t.queued = end.id;
    tick(e, 2);
    expect(t.score).toBe(4);
    expect(t.pending).toBe(false);
    const outer = r.outer[0],
      last = getAdjacentEdges(e.map, outer)[0];
    t.destination = outer;
    t.at = getOtherStation(last, outer);
    t.queued = last.id;
    tick(e, 2);
    expect(t.score).toBe(9);
  });
  it('supports pack order and preserves choice order when shuffling is disabled', () => {
    const e = new JunctionEngine('123456', 'teacher');
    e.joinParticipant('A');
    e.joinParticipant('B');
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
      size: '6x6',
      quizOrder: 'sequence',
      shuffleChoices: false,
      mixed: true,
    });
    const r = e.relay!,
      id = r.teams[0].miners[0];
    for (let i = 0; i < 6; i++) {
      const q = r.tickets[id];
      expect(q.index).toBe(i);
      expect(q.choices).toEqual(r.questions[i].choices);
      send(e, id, 'Answer', { serial: q.serial, answer: r.questions[i].answer });
      tick(e, 8);
    }
    expect(e.projectPublicBoard().relay?.shuffleChoices).toBe(false);
  });
  it('draws from every difficulty in random mode, avoiding the last three and keeping OX intact', () => {
    const e = game(2),
      r = e.relay!,
      id = r.teams[0].miners[0];
    r.quizOrder = 'random';
    r.questions = r.questions
      .slice(0, 4)
      .map((x, i) => ({ ...x, difficulty: i ? 'hard' : 'easy', type: 'ox', choices: ['O', 'X'] }));
    r.seen[id] = [0];
    r.tickets[id].index = 0;
    for (let i = 1; i <= 5; i++) {
      send(e, id, 'Answer', { serial: r.tickets[id].serial, answer: 'X' });
      tick(e, 8);
      expect(r.tickets[id].choices).toEqual(['O', 'X']);
      expect(new Set(r.seen[id].slice(-4)).size).toBe(Math.min(i + 1, 4));
    }
  });
  it('awards joint first, ordinary follow-ups and switches destination zones', () => {
    const e = game(),
      r = e.relay!,
      id = r.inner[0];
    const edge = getAdjacentEdges(e.map, id)[0];
    for (const [i, t] of r.teams.slice(0, 3).entries()) {
      t.destination = id;
      t.at = getOtherStation(edge, id);
      t.energy = 100;
      t.queued = edge.id;
      t.ready = i === 2 ? 4 : 2;
    }
    tick(e, 4);
    expect(r.teams.slice(0, 3).map((t) => t.score)).toEqual([5, 5, 3]);
    expect(r.teams[0].goals!.every((g) => r.outer.includes(g))).toBe(true);
    expect(bestPath(e.map, id, r.teams[0].goals!).length).toBeGreaterThan(0);
  });
  it('persists a paused game, skips a tied vote and finishes after four rounds', () => {
    const e = game();
    relayAction(e, 'teacher', undefined, 'teacher:togglePause', {});
    tick(e, 100);
    expect(e.timerRemainingSec).toBe(60);
    const restored = JunctionEngine.fromSnapshot(structuredClone(e.exportSnapshot()));
    relayAction(restored, 'teacher', undefined, 'teacher:togglePause', {});
    tick(restored, 2 * (60 + 45) + 15 + 10);
    expect(restored.round).toBe(3);
    expect(restored.relay!.red).toEqual([]);
    tick(restored, 60 + 45 + 60);
    expect(restored.phase).toBe('DEBRIEF');
    restored.returnToLobby();
    expect(restored.relay).toBeUndefined();
    expect(restored.startGame().ok).toBe(true);
  });
  it('guards the actual room dispatch against student starts and classic commands', () => {
    const manager = new RoomManager(false),
      { roomCode } = manager.createRoom(),
      room = manager.getRoom(roomCode)!;
    const pid = room.engine.joinParticipant('테스트').participant!.id;
    room.engine.joinParticipant('두번째');
    const ws = { readyState: 1, send: () => {} };
    const action = (role: 'student' | 'teacher', action: string) =>
      manager.handleMessage(
        { roomCode, ws, role, playerId: pid },
        JSON.stringify({ action, size: '8x8' }),
      );
    action('student', 'teacher:startRelay');
    expect(room.engine.relay).toBeUndefined();
    action('teacher', 'teacher:startRelay');
    expect(room.engine.relay).toBeDefined();
    action('student', 'teacher:returnToLobby');
    action('teacher', 'teacher:startGame');
    expect(room.engine.relay!.stage).toBe('drive');
  });
});

describe('추격 지원과 공개 범위', () => {
  it('shares only my exact energy and hides the readiness flag until the teacher allows sharing', () => {
    const e = game(),
      r = e.relay!,
      a = r.teams[0],
      b = r.teams[1];
    a.energy = 148.5;
    b.energy = 317;
    const v = e.projectStudentPrivate(a.drivers[0])!;
    expect(v.relay!.energy).toBe(148.5);
    expect(v.publicBoard.relay!.teams.every((x) => x.energy === null)).toBe(true);
    expect(v.publicBoard.trains.every((x) => !x.isReady)).toBe(true);
    expect(e.projectStudentPrivate(b.miners[0])!.relay!.energy).toBe(317);
    const scope = (visibility: string, role = 'teacher') =>
      relayAction(e, role, a.drivers[0], 'teacher:energyVisibility', { visibility, round: e.round });
    expect(scope('live', 'student').ok).toBe(false);
    expect(scope('invalid').ok).toBe(false);
    expect(scope('meeting').ok).toBe(true);
    expect(e.projectPublicBoard().relay!.teams[1].energy).toBeNull();
    advance(e);
    expect(e.projectPublicBoard().relay!.teams[1].energy).toBe(317);
    advance(e);
    expect(e.projectPublicBoard().relay!.teams[1].energy).toBeNull();
    expect(scope('live').ok).toBe(true);
    expect(e.projectPublicBoard().trains[1].isReady).toBe(true);
    expect(scope('private').ok).toBe(true);
    expect(e.projectPublicBoard().trains[1].isReady).toBe(false);
  });
  it('splits charging and bonuses, then adds at most one move once at departure without changing scores', () => {
    const e = new JunctionEngine('123456', 'teacher');
    for (let i = 0; i < 30; i++) e.joinParticipant('학생' + i);
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
      size: '10x10',
      balanced: true,
      signals: true,
      mixed: true,
    });
    const r = e.relay!,
      [a, b, c] = r.teams;
    tick(e, 2);
    expect(a.energy).toBe(26);
    const pid = a.miners[0],
      q = r.tickets[pid];
    expect(send(e, pid, 'Answer', { serial: q.serial, answer: r.questions[q.index].answer }).ok).toBe(
      true,
    );
    expect(a.energy).toBe(38.5);
    a.score = 10;
    b.score = 8;
    c.score = 1;
    advance(e);
    expect(b.energy).toBe(26);
    advance(e);
    expect([a.energy, b.energy, c.energy]).toEqual([38.5, 66, 126]);
    expect([a.score, b.score, c.score]).toEqual([10, 8, 1]);
    advance(e);
    advance(e);
    advance(e);
    expect(b.energy).toBe(66);
    advance(e);
    expect(b.energy).toBe(106);
  });
});

it('keeps legacy snapshots on the same unvisited zone until delivery and starts a fresh cycle after eight stops', () => {
  const e = game();
  const r = e.relay!;
  const t = r.teams[0];
  const pid = t.drivers[0];
  for (const team of r.teams) delete team.goals;
  const destinations = () => e.projectStudentPrivate(pid)!.publicBoard.relay!.teams[0].goals;
  expect(destinations()).toEqual(r.inner);
  for (let i = 0; i < 8; i++) {
    const zone = i % 2 === 0 ? r.inner : r.outer;
    const expected = zone.filter((id) => !t.visited.includes(id));
    expect(destinations()).toEqual(expected);
    const stop = expected.at(-1)!;
    r.claimed[stop] = 1;
    const edge = getAdjacentEdges(e.map, stop)[0];
    t.at = getOtherStation(edge, stop);
    t.queued = edge.id;
    t.energy = 100;
    tick(e, 2);
    expect(t.score).toBe(3 * (i + 1));
  }
  expect(destinations()).toEqual(r.inner);
});

describe('두 역 선택과 별길', () => {
  it.each([
    [
      '6x6',
      [
        [3, 4],
        [4, 5],
        [5, 6],
        [5, 6],
        [4, 5],
      ],
    ],
    [
      '8x8',
      [
        [4, 4],
        [5, 5],
        [5, 5],
        [3, 3],
        [3, 3],
      ],
    ],
    [
      '10x10',
      [
        [6, 6],
        [5, 5],
        [7, 7],
        [5, 5],
        [7, 7],
      ],
    ],
  ] as const)(
    '%s gives all eight starts and every subsequent stop the same distance choices',
    (size, expected) => {
      const b = relayMap(size);
      for (let n = 0; n < 7; n++) {
        for (const from of !n ? b.starts : n % 2 ? b.inner : b.outer) {
          const goals = dispatchPair(b.map, b, from, n);
          expect(new Set(goals).size).toBe(2);
          expect(goals.every((g) => (n % 2 ? b.outer : b.inner).includes(g))).toBe(true);
          expect(goals.map((g) => bestPath(b.map, from, [g]).length).sort()).toEqual(
            expected[n ? 1 + ((n - 1) % 4) : 0],
          );
        }
      }
    },
  );
  it('locks one valid choice to the current driver and keeps it private until delivery', () => {
    const e = game(),
      r = e.relay!,
      [t, o] = r.teams,
      [station, other] = t.goals!,
      pid = t.drivers[0];
    const choose = (player: string, station: string, steps = 0) =>
      send(e, player, 'Destination', { station, steps }).ok;
    expect(send(e, pid, 'Drive', { steps: 0, edge: getAdjacentEdges(e.map, t.at)[0].id }).ok).toBe(
      false,
    );
    expect(choose(t.drivers[1], station)).toBe(false);
    expect(choose(pid, station, 1)).toBe(false);
    expect(choose(pid, r.outer[0])).toBe(false);
    expect(choose(pid, station)).toBe(true);
    expect(choose(pid, other)).toBe(false);
    expect(e.projectStudentPrivate(t.miners[0])!.relay!.destination).toBe(station);
    expect(e.projectStudentPrivate(o.miners[0])!.relay!.destination).toBeUndefined();
    expect(e.projectPublicBoard().relay!.teams[0]).not.toHaveProperty('destination');
    for (const g of [other, station]) {
      const edge = getAdjacentEdges(e.map, g)[0];
      t.at = getOtherStation(edge, g);
      t.energy = 100;
      expect(send(e, t.drivers[t.turn], 'Drive', { steps: t.steps, edge: edge.id }).ok).toBe(true);
      tick(e, 2);
      expect(t.score).toBe(g === other ? 0 : 5);
    }
    expect(t.destination).toBeUndefined();
    expect(t.goals).toEqual(dispatchPair(e.map, r, station, 1));
    expect(choose(pid, t.goals![0], 0)).toBe(false);
  });
  it('only marks the last rail of strictly higher teams, without duplicates', () => {
    expect(
      starRails(
        [
          { score: 4, lastRail: 'a' },
          { score: 4, lastRail: 'a' },
          { score: 4 },
          { score: 3, lastRail: 'b' },
          { score: 2, lastRail: 'c' },
        ],
        3,
      ),
    ).toEqual(['a']);
  });
  it('marks once per delivery, carries across a role swap and recovery, and combines with a red fare', () => {
    const e = game(30, false),
      r = e.relay!,
      [a, t] = r.teams;
    r.balanced = true;
    const g = t.goals![0];
    t.destination = g;
    const last = getAdjacentEdges(e.map, g)[0],
      from = getOtherStation(last, g);
    const first = getAdjacentEdges(e.map, from).find((x) => x.id !== last.id)!;
    t.at = getOtherStation(first, from);
    a.score = 5;
    a.at = from;
    a.energy = 100;
    a.destination = a.goals![0];
    a.queued = first.id;
    tick(e, 2);
    advance(e);
    expect(t.marks).toEqual([first.id]);
    expect(a.marks).toEqual([]);
    expect(a.lastRail).toBeUndefined();
    advance(e);
    t.energy = 500;
    for (let i = 0; i < 3; i++) {
      t.queued = first.id;
      tick(e, 2);
    }
    expect(t.star).toBe(true);
    advance(e);
    const copy = JunctionEngine.fromSnapshot(structuredClone(e.exportSnapshot()));
    advance(copy);
    const team = copy.relay!.teams[1];
    expect(team.marks).toEqual([]);
    expect(team.destination).toBe(g);
    expect(team.star).toBe(true);
    team.pending = true;
    team.queued = last.id;
    tick(copy, 2);
    expect(team.score).toBe(6);
    expect(team.star).toBe(false);
    expect(team.pending).toBe(false);
    expect(team.destination).toBeUndefined();
  });
  it('lets bots pick a new pair and continue driving without any special support', () => {
    const e = game(8, false);
    for (const p of e.participants.values()) p.isBot = true;
    tick(e, 150);
    expect(e.relay!.teams.every((t) => t.deliveries >= 1 && !t.marks && !t.star)).toBe(true);
  });
});

describe('릴레이 방 연동 및 경계 조건 회귀 검증', () => {
  it('blocks classic student actions from falling through during an active relay game', () => {
    const manager = new RoomManager(false);
    try {
      const { roomCode } = manager.createRoom();
      const room = manager.getRoom(roomCode)!;
      const pid = room.engine.joinParticipant('학생A').participant!.id;
      room.engine.joinParticipant('학생B');
      const teacherMsgs: Record<string, unknown>[] = [];
      const studentMsgs: Record<string, unknown>[] = [];
      const teacherWs = { readyState: 1, send: (d: string) => teacherMsgs.push(JSON.parse(d)) };
      const studentWs = { readyState: 1, send: (d: string) => studentMsgs.push(JSON.parse(d)) };
      manager.attachClient({ roomCode, ws: teacherWs, role: 'teacher' });
      manager.attachClient({ roomCode, ws: studentWs, role: 'student', playerId: pid });

      // Toggling lobby mode without an active briefing should not emit a spurious briefing-closed notice
      teacherMsgs.length = 0;
      manager.handleMessage(
        { roomCode, ws: teacherWs, role: 'teacher' },
        JSON.stringify({ action: 'teacher:setRelayLobby', live: false }),
      );
      const toggleResult = teacherMsgs.find((m) => m.type === 'action_result');
      expect(toggleResult).toMatchObject({ ok: true });
      expect(toggleResult?.notice).toBeUndefined();

      manager.handleMessage(
        { roomCode, ws: teacherWs, role: 'teacher' },
        JSON.stringify({ action: 'teacher:startRelay', size: '6x6', mixed: true }),
      );
      expect(room.engine.relay).toBeDefined();

      // Classic student commands must be rejected by relayAction without falling through to JunctionEngine
      studentMsgs.length = 0;
      manager.handleMessage(
        { roomCode, ws: studentWs, role: 'student', playerId: pid },
        JSON.stringify({ action: 'student:submitQuiz', questionId: 'q1', answer: 'O', round: 1 }),
      );
      const classicResult = studentMsgs.find((m) => m.type === 'action_result');
      expect(classicResult).toMatchObject({ ok: false, error: '담당과 차례를 확인해 주세요.' });

      // Teacher sending a student:* action during relay must still get action_result (not early student-session error)
      teacherMsgs.length = 0;
      manager.handleMessage(
        { roomCode, ws: teacherWs, role: 'teacher' },
        JSON.stringify({ action: 'student:secretTap' }),
      );
      expect(teacherMsgs.some((m) => m.type === 'action_result' && m.ok === false)).toBe(true);
      expect(teacherMsgs.some((m) => m.type === 'error')).toBe(false);
    } finally {
      manager.destroy();
    }
  });

  it('broadcasts finish/DEBRIEF state even when a stale student action triggers the final tick via syncRelay', () => {
    const manager = new RoomManager(false);
    try {
      const { roomCode } = manager.createRoom();
      const room = manager.getRoom(roomCode)!;
      const pid = room.engine.joinParticipant('학생A').participant!.id;
      room.engine.joinParticipant('학생B');
      const teacherMsgs: Record<string, unknown>[] = [];
      const studentMsgs: Record<string, unknown>[] = [];
      const teacherWs = { readyState: 1, send: (d: string) => teacherMsgs.push(JSON.parse(d)) };
      const studentWs = { readyState: 1, send: (d: string) => studentMsgs.push(JSON.parse(d)) };
      manager.attachClient({ roomCode, ws: teacherWs, role: 'teacher' });
      manager.attachClient({ roomCode, ws: studentWs, role: 'student', playerId: pid });

      manager.handleMessage(
        { roomCode, ws: teacherWs, role: 'teacher' },
        JSON.stringify({ action: 'teacher:startRelay', size: '6x6', mixed: true }),
      );
      // Fast-forward to the final second of Round 4
      room.engine.round = 4;
      room.engine.timerRemainingSec = 1;
      room.engine.relay!.clock = 59;
      room.engine.relay!.last = Date.now() - 1200;

      teacherMsgs.length = 0;
      studentMsgs.length = 0;
      manager.handleMessage(
        { roomCode, ws: studentWs, role: 'student', playerId: pid },
        JSON.stringify({ action: 'student:relayDrive', edge: null, round: 4, steps: 0 }),
      );
      expect(room.engine.phase).toBe('DEBRIEF');
      expect(room.engine.relay!.stage).toBe('finish');
      expect(
        teacherMsgs.some(
          (m) =>
            m.type === 'state' &&
            (m.view as { publicBoard: { phase: string; relay?: { stage: string } } }).publicBoard
              .phase === 'DEBRIEF' &&
            (m.view as { publicBoard: { relay?: { stage: string } } }).publicBoard.relay?.stage ===
              'finish',
        ),
      ).toBe(true);
      expect(
        studentMsgs.some(
          (m) =>
            m.type === 'state' &&
            (m.view as { publicBoard: { phase: string } }).publicBoard.phase === 'DEBRIEF',
        ),
      ).toBe(true);
    } finally {
      manager.destroy();
    }
  });

  it('does not double-skip a stage when teacher:advancePhase races with timer expiration', () => {
    const e = game(4, false);
    e.timerRemainingSec = 1;
    e.relay!.clock = 59;
    e.relay!.last = Date.now() - 1200;
    const res = relayAction(e, 'teacher', undefined, 'teacher:advancePhase', {});
    expect(res.ok).toBe(true);
    expect(e.round).toBe(1);
    expect(e.relay!.stage).toBe('plan');
  });

  it('clones relay state on fromSnapshot and guards missing tickets cleanly', () => {
    const e = game(4, false);
    const snap = e.exportSnapshot();
    const copy = JunctionEngine.fromSnapshot(snap);
    copy.relay!.teams[0].score = 99;
    expect(snap.relay!.teams[0].score).toBe(0);

    const miner = copy.relay!.teams[0].miners[0];
    delete copy.relay!.tickets[miner];
    expect(send(copy, miner, 'Answer', { serial: 1, answer: 'O' }).ok).toBe(false);
  });
});

describe('relay classroom pacing', () => {
  it('adjusts the active clock, preserves pause and rejects late or non-teacher commands', () => {
    const e = game();
    const change = (deltaSec: number, stage = 'drive') =>
      relayAction(e, 'teacher', undefined, 'teacher:adjustTimer', { stage, round: 1, deltaSec });
    expect(change(15).ok).toBe(true);
    expect(e.timerRemainingSec).toBe(75);
    expect(e.timerEndsAt).toBe(e.relay!.last + 75000);
    relayAction(e, 'teacher', undefined, 'teacher:togglePause', {});
    expect(change(-15).ok).toBe(true);
    expect(e.timerRemainingSec).toBe(60);
    expect(e.timerEndsAt).toBeNull();
    advance(e);
    expect(change(-15).ok).toBe(false);
    expect(change(-15, 'plan').ok).toBe(true);
    expect(e.timerRemainingSec).toBe(30);
    expect(relayAction(e, 'student', undefined, 'teacher:adjustTimer', { deltaSec: 15 }).ok).toBe(false);
  });
  it('adds one round, persists it, and only finishes after the added drive', () => {
    const e = game(8, false);
    const add = (totalRounds: number) =>
      relayAction(e, 'teacher', undefined, 'teacher:setTotalRounds', { totalRounds });
    for (let n = 0; n < 6; n++) advance(e);
    expect(add(5).ok).toBe(true);
    expect(add(5).ok).toBe(false);
    advance(e);
    advance(e);
    const restored = JunctionEngine.fromSnapshot(structuredClone(e.exportSnapshot()));
    expect(restored.projectPublicBoard().totalRounds).toBe(5);
    expect(e.round).toBe(5);
    expect(e.relay!.stage).toBe('drive');
    advance(e);
    expect(e.relay!.stage).toBe('finish');
    expect(add(6).ok).toBe(false);
  });
});

describe('역 공사', () => {
  const start = (roadworks = true) => {
    const e = new JunctionEngine('123456', 'teacher');
    for (let i = 0; i < 6; i++) e.joinParticipant('학생' + i);
    expect(
      relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '8x8', roadworks, balanced: true }).ok,
    ).toBe(true);
    return e;
  };
  const toMeeting = (e: JunctionEngine) => {
    advance(e);
    e.relay!.clock = REGROUP_SECONDS;
  };
  const rep = (e: JunctionEngine, i: number) => e.relay!.teams[i].drivers[0];
  const place = (e: JunctionEngine, i: number, station: string | null) =>
    relayAction(e, 'student', rep(e, i), 'student:relayWork', { station, round: e.round });
  const free = (e: JunctionEngine, team = 0, skip: string[] = []) => {
    const r = e.relay!;
    return [...r.inner, ...r.outer].find(
      (id) =>
        !skip.includes(id) &&
        !workBlockReason(id, [...r.inner, ...r.outer], r.teams.map((t) => t.at), r.works ?? [], r.teams[team].id),
    )!;
  };

  it('opens only after the regroup, charges energy once, moves for free and refunds on cancel', () => {
    const e = start();
    const t = e.relay!.teams[0];
    t.energy = 70;
    expect(place(e, 0, free(e)).ok).toBe(false); // 운행 중
    advance(e);
    expect(place(e, 0, free(e)).ok).toBe(false); // 숨 고르기 중
    e.relay!.clock = REGROUP_SECONDS;
    const first = free(e);
    expect(place(e, 0, first).ok).toBe(true);
    expect(t.energy).toBe(70 - WORK_COST);
    const second = free(e, 0, [first]);
    expect(place(e, 0, second).ok).toBe(true);
    expect(t.energy).toBe(70 - WORK_COST);
    expect(e.relay!.works).toEqual([{ station: second, team: t.id, cost: WORK_COST, paid: [] }]);
    expect(e.projectPublicBoard().relay!.works).toEqual([{ station: second, team: t.id, paid: [] }]);
    expect(place(e, 0, null).ok).toBe(true);
    expect(t.energy).toBe(70);
    expect(e.relay!.works).toEqual([]);
  });

  it('rejects non-delivery and occupied stations, taken stations, short energy and non-representatives; leaders pay more', () => {
    const e = start();
    toMeeting(e);
    const r = e.relay!;
    const [a, b] = r.teams;
    a.energy = b.energy = 200;
    const plain = Object.keys(e.map.stations).find((id) => ![...r.inner, ...r.outer].includes(id))!;
    expect(place(e, 0, plain).ok).toBe(false);
    b.at = r.inner[0];
    expect(place(e, 0, r.inner[0]).ok).toBe(false);
    const target = free(e);
    expect(place(e, 0, target).ok).toBe(true);
    expect(place(e, 1, target).ok).toBe(false);
    b.score = 4;
    expect(workCost(r.teams, b.id)).toBe(WORK_LEADER_COST);
    b.energy = WORK_LEADER_COST - 1;
    expect(place(e, 1, free(e, 1)).ok).toBe(false);
    b.energy = WORK_LEADER_COST;
    expect(place(e, 1, free(e, 1)).ok).toBe(true);
    expect(b.energy).toBe(0);
    const c = r.teams[2];
    c.energy = 200;
    expect(
      relayAction(e, 'student', c.miners[0], 'student:relayWork', { station: free(e, 2), round: e.round }).ok,
    ).toBe(false);
  });

  it('moves one point to the owner when a rival delivers there, once per rival, after the delivery score', () => {
    const e = start();
    toMeeting(e);
    const r = e.relay!;
    const [owner, rival] = r.teams;
    owner.energy = 100;
    const goal = r.inner[0];
    expect(place(e, 0, goal).ok).toBe(true);
    advance(e); // → 2라운드 운행
    expect(r.stage).toBe('drive');
    const edge = getAdjacentEdges(e.map, goal)[0];
    rival.at = getOtherStation(edge, goal);
    rival.goals = [goal, r.outer[0]];
    rival.destination = goal;
    rival.energy = 500;
    rival.ready = 0;
    rival.queued = edge.id;
    rival.score = 0;
    const before = owner.score;
    tick(e, 1);
    expect(rival.at).toBe(goal);
    expect(rival.deliveries).toBe(1);
    // 0점이던 모둠도 배송 점수를 먼저 받고 그중 1점을 낸다.
    expect(owner.score).toBe(before + WORK_TOLL);
    expect(rival.score).toBe(5 - WORK_TOLL);
    expect(r.works![0].paid).toEqual([rival.id]);
    // 나갔다가 다시 들어와도(배송 아님) 더 내지 않는다.
    rival.queued = edge.id;
    tick(e, 3);
    rival.queued = edge.id;
    tick(e, 3);
    expect(rival.at).toBe(goal);
    expect(owner.score).toBe(before + WORK_TOLL);
    tick(e, 60);
    expect(r.works).toEqual([]);
    expect(r.lastWorks).toEqual([{ station: goal, team: owner.id, paid: [rival.id] }]);
    expect(e.projectPublicBoard().relay!.lastWorks).toEqual([{ station: goal, team: owner.id, paid: [rival.id] }]);
    advance(e); // → 3라운드 운행
    expect(r.stage).toBe('drive');
    expect(r.lastWorks).toEqual([]);
    expect(e.projectPublicBoard().relay!.lastWorks).toEqual([]);
  });

  it('reports the human representative name during plan when the queued driver is a bot', () => {
    const e = start();
    const t = e.relay!.teams[0];
    const botPid = t.drivers[0];
    const humanPid = t.miners[0];
    e.participants.get(botPid)!.isBot = true;
    advance(e); // → 숨 고르기 / 작전 회의(plan)
    expect(e.relay!.stage).toBe('plan');
    expect(e.projectPublicBoard().relay!.teams[0].driver).toBe(e.participants.get(humanPid)!.name);
  });

  it('stays off unless the teacher turns it on', () => {
    const e = start(false);
    toMeeting(e);
    e.relay!.teams[0].energy = 200;
    expect(place(e, 0, free(e)).ok).toBe(false);
    expect(e.projectPublicBoard().relay!.roadworks).toBe(false);
  });
});
