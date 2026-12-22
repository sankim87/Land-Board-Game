import { describe, expect, it } from 'vitest';
import { RoomManager } from '../../../server/roomManager';
import { JunctionEngine } from '../engine/junctionEngine';
import { relayAction, syncRelay } from '../engine/relay';
import { RELAY_ROUND_LIMIT } from '../shared/relay';

function game(n = 24) {
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < n; i++) e.joinParticipant('학생' + i);
  expect(
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '10x10', mixed: true }).ok,
  ).toBe(true);
  return e;
}
const advance = (e: JunctionEngine) => relayAction(e, 'teacher', undefined, 'teacher:advancePhase', {});
const tick = (e: JunctionEngine, s: number) => syncRelay(e, e.relay!.last + s * 1000);
const send = (e: JunctionEngine, pid: string, action: string, more: Record<string, unknown>) =>
  relayAction(e, 'student', pid, 'student:' + action, { round: e.round, ...more });

describe('출제', () => {
  it('supports pack order and preserves choice order when shuffling is disabled', () => {
    const e = new JunctionEngine('123456', 'teacher');
    e.joinParticipant('A');
    e.joinParticipant('B');
    relayAction(e, 'teacher', undefined, 'teacher:startRelay', {
      size: '8x8',
      quizOrder: 'sequence',
      shuffleChoices: false,
      mixed: true,
    });
    advance(e);
    const r = e.relay!,
      id = r.teams[0].miners[0];
    for (let i = 0; i < 4; i++) {
      const q = r.tickets[id];
      expect(q.index).toBe(i);
      expect(q.choices).toEqual(r.questions[i].choices);
      send(e, id, 'relayAnswer', { serial: q.serial, answer: r.questions[i].answer });
      tick(e, 8);
    }
    expect(e.projectPublicBoard().relay?.shuffleChoices).toBe(false);
  });
  it('draws from every difficulty in random mode, avoiding the last three and keeping OX intact', () => {
    const e = game(2);
    advance(e);
    const r = e.relay!,
      id = r.teams[0].miners[0];
    r.quizOrder = 'random';
    r.questions = r.questions
      .slice(0, 4)
      .map((x, i) => ({ ...x, difficulty: i ? 'hard' : 'easy', type: 'ox', choices: ['O', 'X'] }));
    r.seen[id] = [0];
    r.tickets[id].index = 0;
    for (let i = 1; i <= 3; i++) {
      send(e, id, 'relayAnswer', { serial: r.tickets[id].serial, answer: 'X' });
      tick(e, 8);
      expect(r.tickets[id].choices).toEqual(['O', 'X']);
      expect(new Set(r.seen[id].slice(-4)).size).toBe(Math.min(i + 1, 4));
    }
  });
  it('정답은 채점 전까지 학생 폰과 전광판에 보내지 않는다', () => {
    const e = game();
    advance(e);
    const pid = e.relay!.teams[0].miners[0];
    expect(JSON.stringify(e.projectPublicBoard())).not.toContain('acceptedAnswers');
    expect(e.projectStudentPrivate(pid)!.relay!.question!.correctAnswer).toBeUndefined();
  });
});

describe('석탄 공개 범위', () => {
  it('내 모둠 석탄만 정확히 보이고, 다른 모둠은 교사가 공개한 단계에만 보인다', () => {
    const e = game(),
      r = e.relay!,
      [a, b] = r.teams;
    a.energy = 148.5;
    b.energy = 317;
    const seen = () => e.projectPublicBoard().relay!.teams[1].energy;
    const scope = (visibility: string, role = 'teacher') =>
      relayAction(e, role, a.miners[0], 'teacher:energyVisibility', { visibility, round: e.round });
    expect(e.projectStudentPrivate(a.miners[0])!.relay!.energy).toBe(148.5);
    expect(seen()).toBeNull();
    expect(e.projectPublicBoard().trains.every((t) => !t.isReady)).toBe(true);
    expect(scope('live', 'student').ok).toBe(false);
    expect(scope('invalid').ok).toBe(false);
    expect(scope('meeting').ok).toBe(true);
    expect(seen()).toBe(317);
    advance(e);
    expect(r.stage).toBe('mine');
    expect(seen()).toBeNull();
    expect(scope('live').ok).toBe(true);
    expect(seen()).toBe(317);
    expect(scope('private').ok).toBe(true);
    expect(seen()).toBeNull();
  });
});

describe('교사 진행', () => {
  it('일시 정지한 동안 시간이 멈추고, 저장했다가 다시 열어도 멈춰 있다', () => {
    const e = game();
    const left = e.timerRemainingSec;
    relayAction(e, 'teacher', undefined, 'teacher:togglePause', {});
    tick(e, 100);
    expect(e.timerRemainingSec).toBe(left);
    const copy = JunctionEngine.fromSnapshot(structuredClone(e.exportSnapshot()));
    expect(copy.paused).toBe(true);
    expect(copy.timerRemainingSec).toBe(left);
  });
  it('원하는 상태를 함께 보내면 겹쳐 와도 뒤집히지 않는다', () => {
    const e = game();
    const pause = (paused: boolean) => relayAction(e, 'teacher', undefined, 'teacher:togglePause', { paused });
    expect(pause(true).ok).toBe(true);
    expect(pause(true).ok).toBe(true);
    expect(e.paused).toBe(true);
    expect(e.timerEndsAt).toBeNull();
    pause(false);
    const endsAt = e.timerEndsAt;
    pause(false);
    expect(e.paused).toBe(false);
    expect(e.timerEndsAt).toBe(endsAt);
  });
  it('시간을 15초씩 바꾸고, 멈춘 상태를 지키며, 지난 단계나 학생의 명령은 거절한다', () => {
    const e = game(),
      left = e.timerRemainingSec;
    const change = (deltaSec: unknown, stage = 'meet') =>
      relayAction(e, 'teacher', undefined, 'teacher:adjustTimer', { stage, round: 1, deltaSec });
    expect(change(15).ok).toBe(true);
    expect(e.timerRemainingSec).toBe(left + 15);
    expect(e.timerEndsAt).toBe(e.relay!.last + (left + 15) * 1000);
    relayAction(e, 'teacher', undefined, 'teacher:togglePause', {});
    expect(change(-15).ok).toBe(true);
    expect(e.timerRemainingSec).toBe(left);
    expect(e.timerEndsAt).toBeNull();
    expect(change(Number.NaN).ok).toBe(false);
    advance(e);
    expect(change(-15).ok).toBe(false);
    expect(change(-15, 'mine').ok).toBe(true);
    expect(relayAction(e, 'student', undefined, 'teacher:adjustTimer', { deltaSec: 15 }).ok).toBe(false);
  });
  it('턴은 한 번에 하나씩 최대 12까지 늘고, 늘린 턴까지 마쳐야 끝난다', () => {
    const e = game(4);
    const add = (totalRounds: number) =>
      relayAction(e, 'teacher', undefined, 'teacher:setTotalRounds', { totalRounds });
    expect(add(6).ok).toBe(true);
    expect(add(6).ok).toBe(false);
    for (let i = 0; i < 20; i++) advance(e);
    expect([e.round, e.relay!.stage]).toEqual([6, 'meet']);
    for (let n = 7; n <= RELAY_ROUND_LIMIT; n++) expect(add(n).ok).toBe(true);
    expect(add(RELAY_ROUND_LIMIT + 1).ok).toBe(false);
    for (let i = 0; i < 4 * 7; i++) advance(e);
    expect(e.relay!.stage).toBe('finish');
    expect(e.phase).toBe('DEBRIEF');
    expect(advance(e).ok).toBe(false);
  });
  it('시간이 끝나는 순간 다음 단계를 눌러도 두 단계를 건너뛰지 않는다', () => {
    const e = game(4);
    e.timerRemainingSec = 1;
    e.relay!.last = Date.now() - 1200;
    expect(advance(e).ok).toBe(true);
    expect([e.round, e.relay!.stage]).toEqual([1, 'mine']);
  });
  it('대기실로 돌아오면 학생은 남고 새 경기를 시작할 수 있다', () => {
    const e = game(4);
    expect(relayAction(e, 'teacher', undefined, 'teacher:returnToLobby', {}).ok).toBe(true);
    expect([e.phase, e.relay, e.participants.size]).toEqual(['LOBBY', undefined, 4]);
    expect(relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '8x8' }).ok).toBe(true);
  });
});

describe('저장과 복구', () => {
  it('노선이 비어 있으면 원본 참가자 상태를 건드리지 않고 대기실로 복구한다', () => {
    const e = game(4);
    const p = [...e.participants.values()][0];
    p.kicked = true;
    const snap = e.exportSnapshot();
    snap.relay!.turn.ring = [];
    const back = JunctionEngine.fromSnapshot(snap);
    expect(back.phase).toBe('LOBBY');
    expect(back.participants.get(p.id)?.kicked).toBeFalsy();
    expect(p.kicked).toBe(true);
  });

  it('clones relay state on fromSnapshot and guards missing tickets cleanly', () => {
    const e = game(4);
    advance(e);
    const snap = e.exportSnapshot();
    const copy = JunctionEngine.fromSnapshot(snap);
    copy.relay!.teams[0].score = 99;
    expect(snap.relay!.teams[0].score).toBe(0);

    const miner = copy.relay!.teams[0].miners[0];
    delete copy.relay!.tickets[miner];
    expect(send(copy, miner, 'relayAnswer', { serial: 1, answer: 'O' }).ok).toBe(false);
  });
  it('없어진 방식의 옛 저장본은 참가자와 문제를 지킨 채 대기실로 연다', () => {
    const e = game(4);
    const snap = structuredClone(e.exportSnapshot()) as ReturnType<JunctionEngine['exportSnapshot']>;
    delete (snap.relay as { turn?: unknown }).turn;
    const copy = JunctionEngine.fromSnapshot(snap);
    expect([copy.phase, copy.relay]).toEqual(['LOBBY', undefined]);
    expect([...copy.participants.keys()]).toEqual([...e.participants.keys()]);
    expect(copy.questions.length).toBe(e.questions.length);
    expect(relayAction(copy, 'teacher', undefined, 'teacher:startRelay', { size: '8x8' }).ok).toBe(true);
  });
});

describe('방 연동', () => {
  it('구독 없이 끝난 입장만 만료하고 접속을 마친 학생은 유지한다', () => {
    const manager = new RoomManager(false);
    const room = manager.adoptRoom(game(4));
    const [a, b] = [...room.engine.participants.values()];
    manager.awaitStudent(room, a.id, 0);
    manager.awaitStudent(room, b.id, 0);
    manager.attachClient({ roomCode: room.engine.roomCode, role: 'student', playerId: b.id, ws: { readyState: 1, send() {} } });
    manager.tickNow();
    expect(a.connected).toBe(false);
    expect(b.connected).toBe(true);
    expect(room.engine.reclaimSeat(a.id).ok).toBe(true);
    manager.destroy();
  });
  it('학생은 교사 명령을 쓸 수 없고, 없어진 명령은 경기 상태를 바꾸지 않는다', () => {
    const manager = new RoomManager(false);
    try {
      const { roomCode } = manager.createRoom();
      const { engine } = manager.getRoom(roomCode)!;
      const pid = engine.joinParticipant('학생A').participant!.id;
      engine.joinParticipant('학생B');
      const got: Record<string, unknown>[] = [];
      const ws = { readyState: 1, send: (d: string) => got.push(JSON.parse(d)) };
      const act = (role: 'student' | 'teacher', action: string, more = {}) => {
        got.length = 0;
        manager.handleMessage(
          { roomCode, ws, role, playerId: role === 'student' ? pid : undefined },
          JSON.stringify({ action, ...more }),
        );
        return got.find((m) => m.type === 'action_result');
      };
      act('student', 'teacher:startRelay', { size: '8x8' });
      expect(engine.relay).toBeUndefined();
      expect(act('student', 'student:turnReady', { round: 1 })).toMatchObject({
        ok: false,
        error: '아직 경기가 시작되지 않았어요.',
      });
      act('teacher', 'teacher:startGame');
      expect(engine.phase).toBe('LOBBY');
      expect(act('teacher', 'teacher:startRelay', { size: '8x8', mixed: true })).toMatchObject({ ok: true });
      act('student', 'teacher:returnToLobby');
      act('teacher', 'teacher:startGame');
      expect(engine.relay!.stage).toBe('meet');
      expect(act('student', 'student:submitQuiz', { questionId: 'q1', answer: 'O', round: 1 })).toMatchObject({
        ok: false,
      });
      expect(act('teacher', 'student:turnReady')).toMatchObject({ ok: false });
    } finally {
      manager.destroy();
    }
  });
  it('경기 중에도 교사만 학생을 내보내고 다시 허용할 수 있다', () => {
    const manager = new RoomManager(false);
    try {
      const { roomCode } = manager.createRoom();
      const { engine } = manager.getRoom(roomCode)!;
      const kid = engine.joinParticipant('가').participant!;
      engine.joinParticipant('나');
      relayAction(engine, 'teacher', undefined, 'teacher:startRelay', { size: '8x8' });
      const act = (role: 'student' | 'teacher', action: string) =>
        manager.handleMessage(
          { roomCode, ws: { readyState: 1, send: () => {} }, role, playerId: role === 'student' ? kid.id : undefined },
          JSON.stringify({ action, playerId: kid.id }),
        );
      act('student', 'teacher:kickParticipant');
      expect(kid.kicked).toBe(false);
      act('teacher', 'teacher:kickParticipant');
      expect(kid.kicked).toBe(true);
      expect(engine.relay!.stage).toBe('meet');
      act('teacher', 'teacher:unkickParticipant');
      expect(engine.reconnectParticipant(kid.id, kid.pin).ok).toBe(true);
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
        JSON.stringify({ action: 'teacher:startRelay', size: '8x8', mixed: true }),
      );
      // 마지막 턴 관람이 1초 남은 순간으로 옮긴다.
      for (let i = 0; i < 3; i++) relayAction(room.engine, 'teacher', undefined, 'teacher:advancePhase', {});
      expect(room.engine.relay!.stage).toBe('watch');
      room.engine.round = room.engine.totalRounds;
      room.engine.timerRemainingSec = 1;
      room.engine.relay!.last = Date.now() - 1200;

      teacherMsgs.length = 0;
      studentMsgs.length = 0;
      manager.handleMessage(
        { roomCode, ws: studentWs, role: 'student', playerId: pid },
        JSON.stringify({ action: 'student:turnReady', round: room.engine.round }),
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
});
