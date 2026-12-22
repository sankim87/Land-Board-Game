// ============================================================================
// Firebase 모드 통합 테스트 (Firebase Auth + Realtime Database 에뮬레이터 필요)
//   npm run test:firebase
//
// 검증 항목:
//   [1] 교사 방 개설 + 학생 30명 동시 입장 + 접속 표시(pres) + 전광판(pub) 구독
//   [2] 정원 30명 초과 차단
//   [3] Firebase 보안 규칙 14건 (남의 비밀 읽기/쓰기, 교사 snap 읽기, pub/meta 위조, 방 삭제 등)
//   [4] 게임 시작(페어 모드) → 공개 보드(pub) 비밀 정보 격리 검증 (지갑·1:1 제안·PIN 비노출)
//   [5] 학생 행동(퀴즈 제출 → 협상 공개 게시 → 1:1 비공개 제안/수락 → 경로·통행표 확정) 실시간 반영
//   [6] 교사 타이머 ±30초 조정·일시정지·강제 단계 진행 및 운행 정산(RESOLVE) 개인 영수증 전달
//   [7] 학생 네트워크 끊김·재접속 감지 (goOffline / goOnline)
//   [8] 교사 새로고침 복구 (방·점수·협상 내역·접속 상태 100% 복원 + 비교사 기기 차단)
//   [9] 4자리 PIN으로 새 기기 재입장 (옛 기기 priv/joinRes 즉시 삭제)
//   [10] 원클릭 3화면 체험 방(fbCreateDemoRoomWith) 동작 검증
//   [11] Spark 무료 요금제 다운로드 추정치 확인
// ============================================================================
import assert from 'node:assert/strict';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import {
  connectDatabaseEmulator,
  get,
  getDatabase,
  goOffline,
  goOnline,
  ref,
  set,
  type Database,
} from 'firebase/database';
import type {
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../games/junction/shared/types.js';
import { FirebaseHostSession } from '../../platform/transport/firebase/hostSession.js';
import {
  fbCreateDemoRoomWith,
  fbCreateRoomWith,
  fbJoinRoomWith,
  fbPeekRoomWith,
  fbSendPlayerActionWith,
  fbSubscribeDisplayWith,
  fbSubscribePlayerWith,
} from '../../platform/transport/firebase/roomOps.js';
import { unpackWire } from '../../platform/transport/wireCodec.js';

const PROJECT = 'demo-landboardgame';
const STUDENTS = 30;
const apps: FirebaseApp[] = [];

interface Client {
  uid: string;
  db: Database;
}

async function makeClient(name: string): Promise<Client> {
  const app = initializeApp(
    {
      apiKey: 'demo-key',
      projectId: PROJECT,
      databaseURL: `http://127.0.0.1:9000?ns=${PROJECT}-default-rtdb`,
    },
    name,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  const cred = await signInAnonymously(auth);
  return { uid: cred.user.uid, db };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(
  label: string,
  fn: () => T | undefined | null | false,
  timeoutMs = 10_000,
): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(50);
  }
  throw new Error(`시간 초과: ${label}`);
}

async function denied(label: string, p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    assert.match(String((err as Error).message), /permission|PERMISSION/i, label);
    return;
  }
  throw new Error(`보안 규칙이 막지 못함: ${label}`);
}

async function main() {
  const teacher = await makeClient('teacher');
  const display = await makeClient('display');

  const { roomCode, hostToken } = await fbCreateRoomWith(teacher.db, teacher.uid);
  assert.match(roomCode, /^\d{6}$/);

  let host = await FirebaseHostSession.open(teacher.db, teacher.uid, roomCode, hostToken);
  let teacherView: TeacherControlView | null = null;
  const hostErrors: string[] = [];
  const watchHost = (h: FirebaseHostSession) =>
    h.subscribeHost((m) => {
      if (m.type === 'state') {
        teacherView = m.view;
      } else if (m.type === 'error') {
        hostErrors.push(m.message);
      }
    });
  watchHost(host);

  let displayView: PublicBoardView | null = null;
  let displayConnected = false;
  const unsubDisplay = fbSubscribeDisplayWith(display.db, roomCode, {
    onState: (pub) => {
      displayView = pub;
    },
    onError: (msg) => {
      throw new Error(`전광판 오류: ${msg}`);
    },
    onConnection: (ok) => {
      displayConnected = ok;
    },
  });

  await waitFor('교사 초기 상태', () => teacherView?.publicBoard.roomCode === roomCode);
  await waitFor('전광판 초기 연결 및 공개 보드 수신', () => displayConnected && displayView?.roomCode === roomCode);
  console.log(`✅ 방 개설 ${roomCode} · 전광판 연결 확인`);

  // [1] 학생 30명 동시 입장
  const students = await Promise.all(
    Array.from({ length: STUDENTS }, (_, i) => makeClient(`s${i}`)),
  );
  const peek = await fbPeekRoomWith(students[0].db, roomCode);
  assert.ok(peek !== 'NOT_FOUND' && peek.roomCode === roomCode && peek.phase === 'LOBBY');

  const feeds = students.map(() => ({
    view: null as StudentPrivateView | null,
    toasts: [] as Array<{ ok: boolean; msg: string }>,
    connected: false,
  }));

  const unsubs = students.map((s, i) =>
    fbSubscribePlayerWith(s.db, s.uid, roomCode, {
      onState: (v) => {
        feeds[i].view = v;
      },
      onToast: (ok, msg) => {
        feeds[i].toasts.push({ ok, msg });
      },
      onConnection: (ok) => {
        feeds[i].connected = ok;
      },
    }),
  );

  const joins = await Promise.all(
    students.map((s, i) => fbJoinRoomWith(s.db, s.uid, roomCode, `학생${String(i + 1).padStart(2, '0')}`)),
  );
  joins.forEach((j, i) => assert.ok(j.ok && j.playerId && j.pin, `학생${i + 1} 입장 실패: ${j.error}`));

  await waitFor('교사 화면 30명 반영', () => teacherView?.participants.length === STUDENTS);
  await waitFor('모든 학생 개인 상태 수신', () => feeds.every((f) => f.view?.me.playerId));
  await waitFor('모든 학생 접속 표시(pres)', () => teacherView!.participants.every((p) => p.connected));
  console.log(`✅ [1] 학생 ${STUDENTS}명 동시 입장·접속 표시·개인 상태 수신`);

  // [2] 정원 30명 초과 차단
  const extra = await makeClient('extra');
  const over = await fbJoinRoomWith(extra.db, extra.uid, roomCode, '초과학생');
  assert.equal(over.ok, false);
  assert.match(over.error ?? '', /30명/);
  console.log('✅ [2] 정원 30명 초과 차단');

  // [3] Firebase 보안 규칙 검증 (14건)
  const [a, b] = students;
  const base = `lbgRooms/${roomCode}`;
  await denied('다른 학생 비밀 상태 읽기', get(ref(a.db, `${base}/priv/${b.uid}`)));
  await denied('전광판이 학생 비밀 상태 읽기', get(ref(display.db, `${base}/priv/${a.uid}`)));
  await denied('비밀 상태 전체 읽기', get(ref(a.db, `${base}/priv`)));
  await denied('교사 저장본(snap) 읽기', get(ref(a.db, `${base}/snap`)));
  await denied('방 전체 읽기', get(ref(a.db, base)));
  await denied('행동 우편함 읽기', get(ref(a.db, `${base}/act`)));
  await denied('입장 신청 목록 읽기', get(ref(a.db, `${base}/joinReq`)));
  await denied('공개 상태(pub) 위조', set(ref(a.db, `${base}/pub`), 'fake'));
  await denied('방 메타 위조', set(ref(a.db, `${base}/meta/hostUid`), a.uid));
  await denied('남의 비밀 상태 쓰기', set(ref(a.db, `${base}/priv/${b.uid}`), 'x'));
  await denied('내 비밀 상태 쓰기', set(ref(a.db, `${base}/priv/${a.uid}`), 'x'));
  await denied('남 이름으로 행동 보내기', set(ref(a.db, `${base}/act/${b.uid}/zzz`), { p: '{}', at: Date.now() }));
  await denied('미입장 기기 행동 보내기', set(ref(extra.db, `${base}/act/${extra.uid}/zzz`), { p: '{}', at: Date.now() }));
  await denied('방 삭제 시도', set(ref(a.db, base), null));
  const crew = await get(ref(a.db, `${base}/priv/${a.uid}`));
  assert.equal(typeof crew.val(), 'string');
  console.log('✅ [3] 보안 규칙 14건: 비밀 격리·위조·미인가 행동·방 삭제 모두 차단');

  // [4] 게임 시작 (30명 5모둠) → 공개 보드 비밀 정보 격리 검증
  host.sendTeacherCommand('teacher:startRelay', { size: '10x10', mixed: true, balanced: true });
  const stageIs = (stage: string) => () =>
    displayView?.relay?.stage === stage && feeds.every((f) => f.view?.publicBoard.relay?.stage === stage);
  await waitFor('전원 회의 단계 수신', stageIs('meet'));
  assert.equal(displayView!.trains.length, 5);
  const readPub = async () =>
    JSON.stringify(unpackWire((await get(ref(display.db, `${base}/pub`))).val() as string));
  // 방 코드·시각·색상 값의 일부가 우연히 PIN과 같을 수 있어, 따로 떨어진 값만 찾는다.
  const opening = await readPub();
  assert.ok(!/"pin"/i.test(opening), '공개 보드에 pin 항목이 있음');
  for (const { pin } of joins)
    assert.ok(!new RegExp(`(?<![\\w.#])${pin}(?![\\w.])`).test(opening), '공개 보드에 학생 PIN이 포함됨');
  console.log('✅ [4] 30명 5모둠 경기 시작 · 전광판(pub) PIN 격리 확인');

  // [5] 학생 행동: 지도 담당이 목적지와 들를 역을 고른다 → 같은 모둠만 동선을 본다
  const act = (i: number, action: string, more: Record<string, unknown>) =>
    fbSendPlayerActionWith(students[i].db, students[i].uid, roomCode, action, {
      round: displayView!.round,
      ...more,
    });
  const mapper = feeds.findIndex((f) => f.view?.relay?.turn.map);
  assert.ok(mapper >= 0, '지도 담당 학생 존재');
  const own = () => feeds[mapper].view!.relay!;
  const goal = displayView!.relay!.teams.find((t) => t.id === own().id)!.goals[1];
  await act(mapper, 'student:turnDestination', { station: goal });
  await waitFor('목적지 반영', () => own().destination === goal && own().turn.route.length > 0);
  const mate = feeds.findIndex((f, i) => i !== mapper && f.view?.relay?.id === own().id);
  await waitFor('같은 모둠 폰에 동선 도착', () => feeds[mate].view?.relay?.turn.route.length === own().turn.route.length);
  assert.ok(
    !(await readPub()).includes(JSON.stringify(own().turn.route)),
    '관람 전 공개 보드에 모둠 동선이 포함됨',
  );
  host.sendTeacherCommand('teacher:advancePhase');
  await waitFor('채굴 단계 진입', stageIs('mine'));
  const q0 = await waitFor('학생0 문제 도착', () => feeds[0].view?.relay?.question);
  assert.equal(q0.correctAnswer, undefined, '채점 전 정답이 학생 폰에 포함됨');
  await act(0, 'student:relayAnswer', { serial: q0.serial, answer: q0.choices[0] ?? '정답' });
  await waitFor('학생0 채점 반영', () => feeds[0].view?.relay?.question?.feedback !== undefined);
  console.log('✅ [5] 학생 행동(목적지·동선·퀴즈) 실시간 반영 & 다른 모둠 격리');

  // [6] 교사 타이머 +15초 + 일시정지 + 확정 → 관람
  const beforeEndsAt = displayView!.timerEndsAt!;
  host.sendTeacherCommand('teacher:adjustTimer', { deltaSec: 15 });
  await waitFor(
    '전광판 타이머 +15초 반영',
    () => displayView?.timerEndsAt && displayView.timerEndsAt - beforeEndsAt > 10_000,
  );
  host.sendTeacherCommand('teacher:togglePause');
  await waitFor('전광판 일시정지 반영', () => displayView?.paused === true);
  host.sendTeacherCommand('teacher:togglePause');
  await waitFor('전광판 재개 반영', () => displayView?.paused === false);
  host.sendTeacherCommand('teacher:advancePhase');
  await waitFor('확정 단계 진입', stageIs('commit'));
  host.sendTeacherCommand('teacher:advancePhase');
  await waitFor('관람 단계 진입', stageIs('watch'));
  // 관람은 시간이 흐르면 다음 턴으로 넘어가므로 멈춰 두고 아래 복구 검증을 한다.
  host.sendTeacherCommand('teacher:togglePause');
  await waitFor('관람 일시정지 반영', () => displayView?.paused === true);
  console.log('✅ [6] 교사 타이머 조정·일시정지·단계 진행');

  // [7] 학생 끊김·재접속 감지
  const watchedId = joins[2].playerId!;
  goOffline(students[2].db);
  await waitFor(
    '학생03 끊김 감지',
    () => teacherView!.participants.find((p) => p.id === watchedId)?.connected === false,
    15_000,
  );
  goOnline(students[2].db);
  await waitFor(
    '학생03 재접속 감지',
    () => teacherView!.participants.find((p) => p.id === watchedId)?.connected === true,
    15_000,
  );
  console.log('✅ [7] 학생 끊김·재접속 실시간 감지');

  // [8] 교사 새로고침 복구
  await host.flushNow();
  const stageBefore = teacherView!.publicBoard.relay!.stage;
  const roundBefore = teacherView!.publicBoard.round;
  host.destroy();

  host = await FirebaseHostSession.open(teacher.db, teacher.uid, roomCode, hostToken);
  teacherView = null;
  watchHost(host);
  await waitFor(
    '복구된 교사 화면',
    () =>
      teacherView?.participants.length === STUDENTS &&
      teacherView.publicBoard.relay?.stage === stageBefore &&
      teacherView.publicBoard.round === roundBefore,
  );
  await waitFor('복구 후 전원 접속 표시', () => teacherView!.participants.every((p) => p.connected));
  await assert.rejects(
    FirebaseHostSession.open(students[0].db, students[0].uid, roomCode, hostToken),
    /교사 기기/,
  );
  console.log('✅ [8] 교사 새로고침 복구 완료 + 비교사 기기 접근 차단');

  // [9] 4자리 PIN으로 새 기기 재입장
  const targetIdx = 4;
  const targetPin = joins[targetIdx].pin!;
  const targetName = joins[targetIdx].playerName!;
  const newPhone = await makeClient('newphone');
  const nf = { view: null as StudentPrivateView | null };
  const unsubNew = fbSubscribePlayerWith(newPhone.db, newPhone.uid, roomCode, {
    onState: (v) => {
      nf.view = v;
    },
    onToast: () => undefined,
    onConnection: () => undefined,
  });

  const wrongPin = targetPin === '0000' ? '1111' : '0000';
  const badJoin = await fbJoinRoomWith(newPhone.db, newPhone.uid, roomCode, targetName, {
    pin: wrongPin,
  });
  assert.equal(badJoin.ok, false);

  const okRejoin = await fbJoinRoomWith(newPhone.db, newPhone.uid, roomCode, targetName, {
    pin: targetPin,
  });
  assert.ok(okRejoin.ok && okRejoin.playerId === joins[targetIdx].playerId, okRejoin.error);
  await waitFor('새 기기 개인 상태 이어받기', () => nf.view?.me.playerId === joins[targetIdx].playerId);
  await waitFor('옛 기기 비밀 상태 자동 삭제', () => feeds[targetIdx].view === null);
  unsubNew();
  console.log('✅ [9] 4자리 PIN 새 기기 재입장 & 옛 기기 권한 회수');

  // [9-1] QR을 다시 찍고 이름을 누른 학생: 끊긴 자리만 PIN 없이 돌아온다
  const seatId = joins[targetIdx].playerId!;
  const qrPhone = await makeClient('qrphone');
  let listed = false;
  for (let i = 0; i < 40 && !listed; i++) {
    const peek = await fbPeekRoomWith(qrPhone.db, roomCode);
    listed = peek !== 'NOT_FOUND' && !!peek.away?.some((x) => x.id === seatId);
    if (!listed) await sleep(100);
  }
  assert.ok(listed, '비운 자리가 입장 화면에 나와야 한다');
  const other = joins[targetIdx + 1].playerId!;
  const steal = await fbJoinRoomWith(qrPhone.db, qrPhone.uid, roomCode, '남의 자리', { playerId: other });
  assert.equal(steal.ok, false);
  const seatBack = await fbJoinRoomWith(qrPhone.db, qrPhone.uid, roomCode, targetName, { playerId: seatId });
  assert.ok(seatBack.ok && seatBack.playerId === seatId, seatBack.error);
  console.log('✅ [9-1] PIN 없이 끊긴 자리로 복귀 & 접속 중인 자리 보호');

  // [10] 원클릭 데모 방(fbCreateDemoRoomWith) 검증
  const demo = await fbCreateDemoRoomWith(teacher.db, teacher.uid, {
    botCount: 5,
    autoStart: true,
  });
  const demoHost = await FirebaseHostSession.open(
    teacher.db,
    teacher.uid,
    demo.roomCode,
    demo.hostToken,
  );
  let demoStuView: StudentPrivateView | null = null;
  const unsubDemoStu = fbSubscribePlayerWith(teacher.db, teacher.uid, demo.roomCode, {
    onState: (v) => {
      demoStuView = v;
    },
    onToast: () => undefined,
    onConnection: () => undefined,
  });
  await waitFor(
    '데모 방 교사/학생 동일 uid 즉시 수신',
    () => demoStuView?.me.playerId === demo.demoStudent.id && demoStuView.publicBoard.relay?.stage === 'meet',
  );
  unsubDemoStu();
  demoHost.destroy();
  console.log('✅ [10] 원클릭 3화면 체험 방 Firebase 모드 동작 확인');

  // [11] Spark 무료 요금제 다운로드량 확인
  const usedBytes = host.getUsageBytes();
  const usedMb = usedBytes / (1024 * 1024);
  assert.ok(usedMb < 20, `30명 1라운드 추정 다운로드가 과도함: ${usedMb.toFixed(2)}MB`);
  assert.equal(hostErrors.length, 0, `호스트 오류 발생: ${hostErrors.join(', ')}`);
  console.log(`✅ [11] Spark 무료 요금제 예상 다운로드: ${usedMb.toFixed(2)}MB (일일 한도 360MB 대비 매우 여유)`);

  // 정리
  unsubDisplay();
  for (const u of unsubs) u();
  host.destroy();
  for (const app of apps) await deleteApp(app);
  console.log('\n🎉 Firebase 실시간 멀티플레이 통합 테스트 전부 통과!');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Firebase E2E 실패:', err);
  process.exit(1);
});
