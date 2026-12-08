// ============================================================================
// Firebase 모드 — 교사 브라우저가 곧 "권위 서버"다.
// Node 서버와 똑같은 RoomManager + JunctionEngine을 교사 브라우저에서 돌리고,
// Realtime Database는 교실 전광판·학생 기기와 주고받는 우편함으로만 쓴다.
//
//   학생 → DB: joinReq/{uid}(입장/재접속), act/{uid}/{id}(행동), pres/{uid}(접속 표시)
//   교사 → DB: pub(공개 보드), priv/{uid}(학생 개인 상태), toast/{uid}(결과 알림),
//              joinRes/{uid}(입장 응답), snap(교사 새로고침 복구용 스냅숏)
//   전광판 ← DB: pub(공개 보드 전용, 비밀 거래액/지갑/1:1 제안 절대 미포함)
// ============================================================================
import {
  type Database,
  type DataSnapshot,
  type Unsubscribe,
  get,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onValue,
  ref,
  update,
} from 'firebase/database';
import {
  JunctionEngine,
  type JunctionEngineSnapshot,
} from '../../../games/junction/engine/junctionEngine.js';
import type {
  PublicBoardView,
  StudentPrivateView,
  TeacherControlView,
} from '../../../games/junction/shared/types.js';
import {
  RoomManager,
  type ClientSession,
  type RoomRecord,
  type RoomSocket,
} from '../../../server/roomManager.js';
import { packWire, unpackWire } from '../wireCodec.js';
import {
  roomPath,
  type JoinRequest,
  type JoinResponse,
  type RoomMeta,
  type StudentPrivateWirePayload,
  type StudentToastPayload,
} from './paths.js';

export interface HostSnapshot {
  v: 1;
  hostToken: string;
  engine: JunctionEngineSnapshot;
  botActedPhaseKey: string | null;
  createdAt: number;
  /** Firebase 익명 uid → 학생 playerId */
  bindings: Record<string, string>;
  toastSeq: number;
  usageBytes: number;
}

export type HostListenerMsg =
  | { type: 'state'; view: TeacherControlView }
  | { type: 'action_result'; action?: string; ok: boolean; notice?: string; error?: string }
  | { type: 'error'; message: string };

export type HostListener = (msg: HostListenerMsg) => void;

/** 학생/전광판 기기가 내려받는 메시지 1건당 대략의 프로토콜 머리글 부담 (바이트) */
const PER_MESSAGE_OVERHEAD = 120;
const FLUSH_DELAY_MS = 80;
const SNAPSHOT_EVERY_MS = 1000;
const STALE_ACTION_MS = 60_000;

class VirtualSocket implements RoomSocket {
  readyState = 1;
  constructor(private readonly onMessage: (msg: Record<string, unknown>) => void) {}
  send(data: string): void {
    if (this.readyState !== 1) return;
    try {
      this.onMessage(JSON.parse(data) as Record<string, unknown>);
    } catch {
      // ignore malformed packet
    }
  }
}

/**
 * 1초 타이머 틱만으로 pub을 Firebase에 반복 쓰기하지 않도록,
 * timerEndsAt이 살아 있을 때는 매초 바뀌는 timerRemainingSec만 제외하고 변경 여부를 비교한다.
 */
function buildPubDedupeKey(pub: PublicBoardView): string {
  if (typeof pub.timerEndsAt === 'number' && !pub.paused) {
    const { timerRemainingSec: _ignored, ...stable } = pub;
    return JSON.stringify(stable);
  }
  return JSON.stringify(pub);
}

function stripPublicBoard(view: StudentPrivateView): StudentPrivateWirePayload {
  const { publicBoard: _pub, ...priv } = view;
  return priv;
}

export class FirebaseHostSession {
  private manager = new RoomManager(true);
  private room!: RoomRecord;
  private bindings: Record<string, string> = {};
  private toastSeq = 0;
  private usageBytes = 0;
  private hostToken = '';

  private listeners = new Set<HostListener>();
  private hostSocket: VirtualSocket;
  private hostClientSession!: ClientSession;
  private playerSessions = new Map<string, ClientSession>();
  private presentUids = new Set<string>();
  private processedActions = new Set<string>();
  private handledJoinReqs = new Set<string>();
  private unsubs: Unsubscribe[] = [];

  private pendingPub: PublicBoardView | null = null;
  private pendingPriv = new Map<string, StudentPrivateWirePayload>();
  private lastPubKey = '';
  private lastPriv = new Map<string, string>();
  private lastMetaKey = '';
  private lastSnapAt = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private snapTimer: ReturnType<typeof setTimeout> | null = null;
  /** 처리한 act 항목. 스냅숏과 같은 update로 지워야 교사 새로고침 때 처리 결과가 유실되지 않는다. */
  private pendingActRemovals = new Set<string>();
  private clockOffset = 0;
  private destroyed = false;
  private lastHostView: TeacherControlView | null = null;

  private constructor(
    private readonly db: Database,
    private readonly uid: string,
    public readonly code: string,
  ) {
    this.hostSocket = new VirtualSocket((msg) => this.onHostSocketMessage(msg));
  }

  /** 저장된 방 스냅숏을 읽어 교사 권위 세션을 연다. 방이 없거나 교사 기기가 아니면 오류를 던진다. */
  static async open(
    db: Database,
    uid: string,
    code: string,
    hostToken: string,
  ): Promise<FirebaseHostSession> {
    const s = new FirebaseHostSession(db, uid, code);
    await s.load(hostToken);
    return s;
  }

  private path(sub: string): string {
    return `${roomPath(this.code)}/${sub}`;
  }

  private serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  private async load(hostToken: string): Promise<void> {
    const metaSnap = await get(ref(this.db, this.path('meta')));
    const meta = metaSnap.val() as RoomMeta | null;
    if (!meta) throw new Error('방을 찾을 수 없어요. 새 방을 개설해 주세요.');
    if (meta.hostUid !== this.uid) {
      throw new Error('이 기기에서 연 방이 아니에요. 방을 개설한 교사 기기에서 다시 열어 주세요.');
    }

    const snapVal = (await get(ref(this.db, this.path('snap')))).val() as string | null;
    if (!snapVal) throw new Error('방 저장본을 찾을 수 없어요. 새 방을 개설해 주세요.');
    const snap = unpackWire<HostSnapshot>(snapVal, true);
    if (snap.hostToken !== hostToken) {
      throw new Error('교사 방 인증 토큰이 일치하지 않아요. 새 방을 개설해 주세요.');
    }

    this.hostToken = snap.hostToken;
    this.bindings = snap.bindings ?? {};
    this.toastSeq = snap.toastSeq ?? 0;
    this.usageBytes = snap.usageBytes ?? 0;

    const engine = JunctionEngine.fromSnapshot(snap.engine);
    // 복구 직후 모든 인간 참가자를 일단 오프라인으로 두고 현재 pres 스냅숏으로 정확히 복원한다.
    for (const p of engine.participants.values()) {
      if (!p.isBot) p.connected = false;
    }
    this.room = this.manager.adoptRoom(
      engine,
      snap.botActedPhaseKey ?? null,
      snap.createdAt ?? Date.now(),
    );

    this.hostClientSession = {
      ws: this.hostSocket,
      roomCode: this.code,
      role: 'teacher',
    };

    this.unsubs.push(
      onValue(ref(this.db, '.info/serverTimeOffset'), (s) => {
        this.clockOffset = Number(s.val() ?? 0);
        this.markMetaDirty();
      }),
    );

    // 학생 접속 표시 (탭을 닫거나 네트워크가 끊기면 Firebase onDisconnect가 자동 삭제)
    const presRef = ref(this.db, this.path('pres'));
    this.unsubs.push(onChildAdded(presRef, (s) => this.onPresence(s.key!, true)));
    this.unsubs.push(onChildRemoved(presRef, (s) => this.onPresence(s.key!, false)));

    // 입장·재접속 신청
    const joinRef = ref(this.db, this.path('joinReq'));
    this.unsubs.push(onChildAdded(joinRef, (s) => this.onJoinRequest(s)));
    this.unsubs.push(onChildChanged(joinRef, (s) => this.onJoinRequest(s)));

    // 학생 행동 우편함
    const actRef = ref(this.db, this.path('act'));
    this.unsubs.push(onChildAdded(actRef, (s) => this.onActions(s)));
    this.unsubs.push(onChildChanged(actRef, (s) => this.onActions(s)));

    // 첫 브로드캐스트 전에 현재 접속 중인 학생을 반영한다.
    try {
      const presSnap = await get(presRef);
      presSnap.forEach((c) => {
        if (c.key) this.onPresence(c.key, true);
      });
    } catch {
      // onChildAdded가 곧 같은 정보를 전달한다.
    }

    // 기존에 바인딩된 모든 학생의 개인 상태도 최신으로 보낸다 (예: 데모 모드·새로고침 복구 직후)
    for (const [boundUid, pid] of Object.entries(this.bindings)) {
      const priv = this.room.engine.projectStudentPrivate(pid);
      if (priv) {
        this.pendingPriv.set(boundUid, stripPublicBoard(priv));
      }
    }

    this.manager.attachClient(this.hostClientSession);
    this.manager.broadcastRoomState(this.room);
  }

  // --------------------------------------------------------------------------
  // 교사 콘솔 API
  // --------------------------------------------------------------------------
  subscribeHost(fn: HostListener): () => void {
    this.listeners.add(fn);
    if (this.lastHostView) {
      fn({ type: 'state', view: this.lastHostView });
    }
    return () => {
      this.listeners.delete(fn);
    };
  }

  sendTeacherCommand(action: string, payload: Record<string, unknown> = {}): void {
    if (this.destroyed) return;
    const actionId =
      typeof payload.actionId === 'string'
        ? payload.actionId
        : `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.manager.handleMessage(
      this.hostClientSession,
      JSON.stringify({ ...payload, action, actionId }),
    );
  }

  /** 교사 기기와 Firebase 사이 연결 상태를 감시한다. */
  watchConnection(fn: (connected: boolean) => void): () => void {
    const off = onValue(ref(this.db, '.info/connected'), (s) => fn(s.val() === true));
    this.unsubs.push(off);
    return off;
  }

  /** 지금까지 학생·전광판 기기들이 내려받았을 것으로 추정되는 누적 양 (바이트) */
  getUsageBytes(): number {
    return this.usageBytes;
  }

  /** 백그라운드 탭에서 늦어진 타이머를 즉시 따라잡는다. */
  tickNow(): void {
    if (this.destroyed) return;
    this.manager.tickNow();
  }

  async flushNow(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    await this.flush(true);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    if (this.destroyed) return;
    void this.flushNow();
    this.destroyed = true;
    if (this.snapTimer) clearTimeout(this.snapTimer);
    this.snapTimer = null;
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.hostSocket.readyState = 3;
    for (const sess of this.playerSessions.values()) {
      sess.ws.readyState = 3;
    }
    this.playerSessions.clear();
    this.manager.destroy();
    this.listeners.clear();
  }

  // --------------------------------------------------------------------------
  // RoomManager → 가상 소켓
  // --------------------------------------------------------------------------
  private onHostSocketMessage(msg: Record<string, unknown>): void {
    if (msg.type === 'state' && msg.view) {
      const teacherView = msg.view as TeacherControlView;
      this.lastHostView = teacherView;
      for (const fn of this.listeners) {
        fn({ type: 'state', view: teacherView });
      }
      this.pendingPub = teacherView.publicBoard;
      // 바인딩되어 있지만 아직 pres가 붙지 않은 학생도 최신 개인 상태를 받을 수 있도록 동기화
      for (const [boundUid, pid] of Object.entries(this.bindings)) {
        if (!this.playerSessions.has(boundUid)) {
          const priv = this.room.engine.projectStudentPrivate(pid);
          if (priv) this.pendingPriv.set(boundUid, stripPublicBoard(priv));
        }
      }
      this.scheduleFlush();
    } else if (msg.type === 'action_result') {
      for (const fn of this.listeners) {
        fn({
          type: 'action_result',
          action: typeof msg.action === 'string' ? msg.action : undefined,
          ok: Boolean(msg.ok),
          notice: typeof msg.notice === 'string' ? msg.notice : undefined,
          error: typeof msg.error === 'string' ? msg.error : undefined,
        });
      }
    } else if (msg.type === 'error' && typeof msg.message === 'string') {
      for (const fn of this.listeners) {
        fn({ type: 'error', message: msg.message });
      }
    }
  }

  private sessionForStudent(uid: string, playerId: string): ClientSession {
    let sess = this.playerSessions.get(uid);
    if (sess && sess.playerId === playerId && sess.ws.readyState === 1) {
      return sess;
    }
    if (sess) {
      this.manager.detachClient(sess);
      sess.ws.readyState = 3;
    }
    const ws = new VirtualSocket((msg) => {
      if (msg.type === 'state' && msg.view) {
        const stuView = msg.view as StudentPrivateView;
        this.pendingPriv.set(uid, stripPublicBoard(stuView));
        this.scheduleFlush();
      } else if (msg.type === 'action_result') {
        const notice = typeof msg.notice === 'string' ? msg.notice : null;
        const error = typeof msg.error === 'string' ? msg.error : null;
        if (notice || error) {
          this.sendToast(uid, Boolean(msg.ok), notice, error);
        }
      } else if (msg.type === 'error' && typeof msg.message === 'string') {
        this.sendToast(uid, false, null, msg.message);
      }
    });
    sess = {
      ws,
      roomCode: this.code,
      role: 'student',
      playerId,
    };
    this.playerSessions.set(uid, sess);
    return sess;
  }

  private sendToast(uid: string, ok: boolean, notice: string | null, error: string | null): void {
    this.toastSeq += 1;
    const payload: StudentToastPayload = {
      id: this.toastSeq,
      ok,
      notice,
      error,
    };
    this.usageBytes += JSON.stringify(payload).length + PER_MESSAGE_OVERHEAD;
    void update(ref(this.db, roomPath(this.code)), { [`toast/${uid}`]: payload }).catch(
      () => undefined,
    );
  }

  // --------------------------------------------------------------------------
  // DB → RoomManager
  // --------------------------------------------------------------------------
  private onPresence(uid: string, online: boolean): void {
    if (this.destroyed) return;
    if (online) {
      this.presentUids.add(uid);
      const pid = this.bindings[uid];
      if (pid && this.room.engine.participants.has(pid)) {
        const sess = this.sessionForStudent(uid, pid);
        this.manager.attachClient(sess);
      }
    } else {
      this.presentUids.delete(uid);
      const sess = this.playerSessions.get(uid);
      if (sess) {
        this.manager.detachClient(sess);
        this.playerSessions.delete(uid);
      }
    }
  }

  private respondJoin(uid: string, res: JoinResponse): void {
    this.usageBytes += JSON.stringify(res).length + PER_MESSAGE_OVERHEAD;
    void update(ref(this.db, roomPath(this.code)), {
      [`joinRes/${uid}`]: res,
      [`joinReq/${uid}`]: null,
    }).catch(() => undefined);
  }

  private onJoinRequest(s: DataSnapshot): void {
    if (this.destroyed) return;
    const uid = s.key!;
    const req = s.val() as JoinRequest | null;
    if (!req || typeof req.reqId !== 'string') return;
    const dedupe = `${uid}:${req.reqId}`;
    if (this.handledJoinReqs.has(dedupe)) return;
    this.handledJoinReqs.add(dedupe);

    const engine = this.room.engine;
    const existingPid = this.bindings[uid];
    const existing = existingPid ? engine.participants.get(existingPid) : undefined;

    // 1) playerId + pin 직접 재접속 요청
    if (req.playerId && req.pin) {
      const recon = engine.reconnectParticipant(String(req.playerId), String(req.pin));
      if (!recon.ok || !recon.participant) {
        this.respondJoin(uid, {
          reqId: req.reqId,
          ok: false,
          error: recon.error ?? '재접속 인증에 실패했어요.',
        });
        return;
      }
      this.bindParticipant(uid, recon.participant.id, req.reqId);
      return;
    }

    // 2) 같은 기기(같은 uid)가 이미 입장해 있으면 그 자리로 자동 복귀 (PIN 미입력 시)
    if (existing && !req.pin) {
      existing.connected = true;
      this.bindParticipant(uid, existing.id, req.reqId);
      return;
    }

    // 3) 신규 입장 또는 이름+4자리 PIN 재입장
    const result = engine.joinParticipant(String(req.name ?? ''), {
      pin: req.pin ? String(req.pin) : undefined,
    });
    if (!result.ok || !result.participant) {
      this.respondJoin(uid, {
        reqId: req.reqId,
        ok: false,
        error: result.error ?? '입장에 실패했어요.',
      });
      return;
    }

    this.bindParticipant(uid, result.participant.id, req.reqId);
  }

  private bindParticipant(uid: string, playerId: string, reqId: string): void {
    const participant = this.room.engine.participants.get(playerId);
    if (!participant) return;

    // PIN으로 새 기기에서 들어오면 옛 기기 연결을 끊고 비밀 상태를 삭제한다.
    for (const [otherUid, pid] of Object.entries(this.bindings)) {
      if (pid === playerId && otherUid !== uid) {
        this.unbind(otherUid);
      }
    }
    const prevPid = this.bindings[uid];
    if (prevPid && prevPid !== playerId) {
      this.unbind(uid);
    }

    this.bindings[uid] = playerId;

    this.respondJoin(uid, {
      reqId,
      ok: true,
      roomCode: this.code,
      playerId: participant.id,
      playerName: participant.name,
      pin: participant.pin,
    });

    if (this.presentUids.has(uid)) {
      const sess = this.sessionForStudent(uid, playerId);
      this.manager.attachClient(sess);
    } else {
      const priv = this.room.engine.projectStudentPrivate(playerId);
      if (priv) this.pendingPriv.set(uid, stripPublicBoard(priv));
    }
    this.manager.broadcastRoomState(this.room);
  }

  private unbind(uid: string): void {
    delete this.bindings[uid];
    const sess = this.playerSessions.get(uid);
    if (sess) {
      this.manager.detachClient(sess);
      sess.ws.readyState = 3;
      this.playerSessions.delete(uid);
    }
    this.pendingPriv.delete(uid);
    this.lastPriv.set(uid, '');
    // joinRes까지 지워야 보안 규칙상 옛 기기의 act 쓰기가 즉시 차단된다.
    void update(ref(this.db, roomPath(this.code)), {
      [`priv/${uid}`]: null,
      [`joinRes/${uid}`]: null,
    }).catch(() => undefined);
  }

  private onActions(s: DataSnapshot): void {
    if (this.destroyed) return;
    const uid = s.key!;
    const val = s.val() as Record<string, { p?: string; at?: number }> | null;
    if (!val) return;
    const ids = Object.keys(val).sort();
    for (const id of ids) {
      const key = `${uid}/${id}`;
      this.pendingActRemovals.add(key);
      if (this.processedActions.has(key)) continue;
      this.processedActions.add(key);

      const item = val[id];
      if (!item || typeof item.p !== 'string') continue;
      if (typeof item.at === 'number' && item.at < this.serverNow() - STALE_ACTION_MS) continue;

      const pid = this.bindings[uid];
      if (!pid || !this.room.engine.participants.has(pid)) continue;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(item.p) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      // 학생 우편함에서는 student:* 액션만 허용 (이중 방어)
      if (!String(parsed.action ?? '').startsWith('student:')) continue;

      const sess = this.sessionForStudent(uid, pid);
      this.manager.handleMessage(sess, item.p);
    }
    this.scheduleFlush();
  }

  // --------------------------------------------------------------------------
  // 상태 쓰기 (80ms 단위로 묶어 한 번에, 실제로 바뀐 항목만)
  // --------------------------------------------------------------------------
  private markMetaDirty(): void {
    this.lastMetaKey = '';
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.destroyed || this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush(false);
    }, FLUSH_DELAY_MS);
  }

  private async flush(forceSnapshot: boolean): Promise<void> {
    if (this.destroyed) return;
    const updates: Record<string, unknown> = {};
    // 전광판 1대 + 접속 중인 학생 수 기준으로 다운로드량 추정
    const watchers = Math.max(1, this.presentUids.size + 1);

    if (this.pendingPub) {
      const pubKey = buildPubDedupeKey(this.pendingPub);
      const nextPub = this.pendingPub;
      this.pendingPub = null;
      if (pubKey !== this.lastPubKey) {
        this.lastPubKey = pubKey;
        const packed = packWire(nextPub);
        updates.pub = packed;
        this.usageBytes += (packed.length + PER_MESSAGE_OVERHEAD) * watchers;
      }
    }

    for (const [uid, priv] of this.pendingPriv) {
      if (!this.bindings[uid]) continue;
      const packed = packWire(priv);
      if (packed !== this.lastPriv.get(uid)) {
        this.lastPriv.set(uid, packed);
        updates[`priv/${uid}`] = packed;
        this.usageBytes += packed.length + PER_MESSAGE_OVERHEAD;
      }
    }
    this.pendingPriv.clear();

    // 로비에서 퇴장(kick)된 학생의 비밀 상태와 act 권한을 정리한다.
    for (const [uid, pid] of Object.entries(this.bindings)) {
      if (!this.room.engine.participants.has(pid)) {
        delete this.bindings[uid];
        updates[`priv/${uid}`] = null;
        updates[`joinRes/${uid}`] = null;
        const sess = this.playerSessions.get(uid);
        if (sess) {
          this.manager.detachClient(sess);
          sess.ws.readyState = 3;
          this.playerSessions.delete(uid);
        }
        this.lastPriv.set(uid, '');
      }
    }

    const e = this.room.engine;
    const metaKey = [
      e.phase,
      e.round,
      e.participants.size,
      e.pairingMode,
      this.clockOffset,
    ].join('|');
    if (metaKey !== this.lastMetaKey) {
      this.lastMetaKey = metaKey;
      updates['meta/phase'] = e.phase;
      updates['meta/round'] = e.round;
      updates['meta/participantsCount'] = e.participants.size;
      updates['meta/pairingMode'] = e.pairingMode;
      updates['meta/hostClockOffset'] = this.clockOffset;
    }

    const now = Date.now();
    const changed = Object.keys(updates).length > 0 || this.pendingActRemovals.size > 0;
    if ((changed || forceSnapshot) && (forceSnapshot || now - this.lastSnapAt >= SNAPSHOT_EVERY_MS)) {
      this.lastSnapAt = now;
      updates.snap = this.buildSnapshot();
      for (const key of this.pendingActRemovals) {
        updates[`act/${key}`] = null;
      }
      this.pendingActRemovals.clear();
    } else if (changed && !this.snapTimer) {
      this.snapTimer = setTimeout(() => {
        this.snapTimer = null;
        void this.flush(true);
      }, Math.max(50, SNAPSHOT_EVERY_MS - (now - this.lastSnapAt)));
    }

    if (Object.keys(updates).length === 0) return;
    try {
      await update(ref(this.db, roomPath(this.code)), updates);
    } catch (err) {
      for (const fn of this.listeners) {
        fn({
          type: 'error',
          message: `Firebase 저장 실패: ${(err as Error).message}`,
        });
      }
    }
  }

  private buildSnapshot(): string {
    const snap: HostSnapshot = {
      v: 1,
      hostToken: this.hostToken,
      engine: this.room.engine.exportSnapshot(),
      botActedPhaseKey: this.room.botActedPhaseKey,
      createdAt: this.room.createdAt,
      bindings: this.bindings,
      toastSeq: this.toastSeq,
      usageBytes: this.usageBytes,
    };
    return packWire(snap, true);
  }
}
