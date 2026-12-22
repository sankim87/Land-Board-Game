import { describe, expect, it } from 'vitest';
import { JunctionEngine } from '../engine/junctionEngine';
import { relayAction, syncRelay } from '../engine/relay';
import { barrierRails } from '../shared/relayTurns';
import { emptyRecord, pickStrengths, type ReportSeat, type StudentRecord } from '../shared/turnReport';

function game(n: number) {
  const e = new JunctionEngine('123456', 'teacher');
  for (let i = 0; i < n; i++) e.joinParticipant('학생' + i);
  relayAction(e, 'teacher', undefined, 'teacher:startRelay', { size: '10x10', mixed: true, balanced: true });
  return e;
}
const advance = (e: JunctionEngine) => relayAction(e, 'teacher', undefined, 'teacher:advancePhase', {});
const send = (e: JunctionEngine, pid: string, action: string, more: Record<string, unknown> = {}) =>
  relayAction(e, 'student', pid, 'student:' + action, { round: e.round, ...more });
const who = (e: JunctionEngine, team: number, job: 'map' | 'scout' | 'signal') =>
  e.relay!.teams[team].miners.find((p) => e.projectStudentPrivate(p)!.relay!.turn[job])!;
const finish = (e: JunctionEngine) => {
  while (e.relay!.stage !== 'finish') advance(e);
};
const seat = (id: string, more: Partial<StudentRecord>, extra: Partial<ReportSeat> = {}): ReportSeat => ({
  id,
  team: 't' + id,
  bot: false,
  record: { ...emptyRecord(), ...more },
  ...extra,
});

describe('학생별 장점 고르기', () => {
  it('기록이 하나도 없어도 장점을 하나 준다', () => {
    const out = pickStrengths([seat('a', {}), seat('b', { quiz: [[5, 5]] })]);
    expect(out.a.map((s) => s.id)).toEqual(['crew']);
    expect(out.b[0]).toMatchObject({ id: 'sharp', best: true, proof: '정답률 100%' });
  });
  it('많이 틀린 학생에게도 낮은 정답률 대신 도전한 문제 수를 보여 준다', () => {
    const out = pickStrengths([seat('a', { quiz: [[6, 0]] }), seat('b', { quiz: [[5, 5]] })]);
    expect(out.a).toEqual([{ id: 'steady', title: '끈기 있는 도전자', proof: '문제 6개 도전', best: true }]);
  });
  it('후반에 오른 정답률은 오른 폭만 보여 준다', () => {
    const out = pickStrengths([seat('a', { quiz: [[4, 1], [4, 3]] }), seat('b', { quiz: [[4, 2], [4, 2]] })]);
    expect(out.a.find((s) => s.id === 'grow')?.proof).toBe('정답률 50%p 상승');
    expect(out.b.some((s) => s.id === 'grow')).toBe(false);
  });
  it('공동 1등은 학급 최고라고 하지 않고, 봇은 학생의 최고를 가져가지 않는다', () => {
    const tied = pickStrengths([seat('a', { guided: 2 }), seat('b', { guided: 2 }), seat('c', {})]);
    expect(tied.a[0]).toMatchObject({ id: 'guide', best: false });
    const bots = pickStrengths([seat('a', { guided: 1 }), seat('c', {}), seat('b', { guided: 5 }, { bot: true })]);
    expect(bots.a[0].best).toBe(true);
    expect(bots.b[0].best).toBe(false);
  });
  it('같은 모둠에서 먼저 쓴 장점도 단독 학급 최고면 대표 장점으로 고른다', () => {
    const out = pickStrengths([
      seat('a', { quiz: [[8, 6]] }, { team: 'x' }),
      seat('b', { quiz: [[6, 6]], dug: 6 }, { team: 'x' }),
      seat('c', { quiz: [[9, 7]], dug: 7 }),
      ...Array.from({ length: 6 }, (_, i) => seat(String(i), {})),
    ]);
    expect(out.b[0]).toMatchObject({ id: 'sharp', best: true });
  });
  it('같은 모둠에서는 되도록 다른 장점이 나온다', () => {
    const same = { guided: 2, blocked: 2 };
    const out = pickStrengths([seat('a', same, { team: 'x' }), seat('b', same, { team: 'x' }), seat('c', {})]);
    expect(new Set([out.a[0].id, out.b[0].id]).size).toBe(2);
  });
});

describe('턴제 결과표 기록', () => {
  it('길을 고른 학생, 막을 선로를 고른 학생, 석탄을 넣은 학생에게 한 번씩만 기록한다', () => {
    const e = game(6);
    const r = e.relay!,
      [a, b] = r.teams,
      pilot = who(e, 0, 'map'),
      scout = who(e, 1, 'scout'),
      payer = b.miners[0];
    expect(send(e, pilot, 'turnDestination', { station: a.goals![0] }).ok).toBe(true);
    advance(e);
    advance(e);
    for (const t of r.teams) t.energy = 0;
    r.turn.accidents = [];
    a.energy = 2000;
    b.energy = 100;
    const open = barrierRails(e.map, r.teams.map((t) => t.at));
    const rail = r.turn.teams[a.id].route.find((id) => open.includes(id))!;
    r.turn.teams[b.id].lumps = { [payer]: 1 };
    expect(send(e, scout, 'turnBarrier', { edge: rail }).ok).toBe(true);
    expect(send(e, payer, 'turnPay').ok).toBe(true);
    advance(e);
    // 관람 길이를 재는 예행 계산은 기록에 남지 않는다.
    expect(r.turn.records?.[scout]?.blocked ?? 0).toBe(0);
    advance(e);
    expect(a.deliveries).toBe(1);
    expect(r.turn.records![pilot].guided).toBe(1);
    expect(r.turn.records![scout].blocked).toBe(1);
    expect(r.turn.records![payer].paid).toBe(1);
  });
  it('6인 모둠의 두 신호 담당은 별길 보너스를 실제 관람 때 한 번씩 기록한다', () => {
    const e = game(30);
    const r = e.relay!;
    const train = r.teams[0];
    const ids = train.miners.filter((pid) => e.projectStudentPrivate(pid)!.relay!.turn.signal);
    expect(ids).toHaveLength(2);
    advance(e);
    advance(e);
    train.energy = 2000;
    r.turn.accidents = [];
    train.marks = r.turn.teams[train.id].route.slice(0, 2);
    advance(e);
    for (const pid of ids) expect(r.turn.records?.[pid]?.stars ?? 0).toBe(0);
    syncRelay(e, r.last + 8000);
    advance(e);
    for (const pid of ids) expect(r.turn.records![pid].stars).toBe(1);
  });
  it('푼 문제와 연속 정답을 학생마다 센다', () => {
    const e = game(4);
    advance(e);
    const r = e.relay!,
      pid = r.teams[0].miners[0];
    for (const right of [true, true, false]) {
      const q = r.tickets[pid];
      send(e, pid, 'relayAnswer', { serial: q.serial, answer: right ? r.questions[q.index].acceptedAnswers[0] : '틀린 답' });
      syncRelay(e, r.last + 9000);
    }
    expect(r.turn.records![pid]).toMatchObject({ quiz: [[3, 2]], bestStreak: 2, streak: 0 });
    expect(r.turn.records![pid].dug).toBe(2);
  });
  it('끝난 뒤에만 모든 학생의 이름과 장점을 보내고, 내보낸 학생은 뺀다', () => {
    const e = game(9);
    const crew = () => e.projectPublicBoard().relay!.turn.teams.flatMap((t) => t.crew);
    const gone = e.relay!.teams[0].miners[0],
      lost = e.relay!.teams[1].miners[0];
    expect(crew()).toEqual([]);
    finish(e);
    e.markDisconnected(lost);
    expect(crew()).toHaveLength(9);
    e.kickParticipant(gone);
    const cards = crew();
    expect(cards).toHaveLength(8);
    expect(cards.map((c) => c.name)).toContain(e.participants.get(lost)!.name);
    expect(cards.map((c) => c.name)).not.toContain(e.participants.get(gone)!.name);
    expect(cards.every((c) => c.strength.title && c.strength.proof)).toBe(true);
    expect(e.projectStudentPrivate(lost)!.relay!.turn.strengths.length).toBeGreaterThan(0);
  });
  it('기록이 없는 예전 저장 게임도 결과표가 열린다', () => {
    const e = game(4);
    finish(e);
    delete e.relay!.turn.records;
    expect(JunctionEngine.fromSnapshot(e.exportSnapshot()).projectPublicBoard().relay!.turn.teams[0].crew.length).toBe(2);
  });
});
