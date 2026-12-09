import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { runBotActionsForPhase, spawnBots } from '../games/junction/engine/bots.js';
import { CSV_TEMPLATE_TEXT, SAMPLE_CSV_PACKS } from '../platform/csv/samples.js';
import { packWire, unpackWire } from '../platform/transport/wireCodec.js';
import { RoomManager, type ClientSession, type SerializedRoomRecord } from './roomManager.js';

const PORT = Number(process.env.PORT ?? 4100);
const SNAPSHOT_FILE = process.env.LBG_SNAPSHOT_FILE ?? path.resolve(process.cwd(), '.data', 'rooms-snapshot.json');
const ROOM_CREATE_WINDOW_MS = 60_000;
const ROOM_CREATE_MAX_PER_MIN = 5;
const PIN_FAIL_MAX = 5;
const PIN_LOCKOUT_MS = 60_000;

const app = express();
app.use(express.json({ limit: '2mb' }));

// -------------------- SNAPSHOT PERSISTENCE (B-6 #4) --------------------
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistRooms(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const dir = path.dirname(SNAPSHOT_FILE);
      fs.mkdirSync(dir, { recursive: true });
      const payload = packWire(roomManager.exportAllRooms(), true);
      const tmp = `${SNAPSHOT_FILE}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, SNAPSHOT_FILE);
    } catch (err) {
      console.error('[Snapshot Persist] save failed:', err);
    }
  }, 1000);
}

const roomManager = new RoomManager(true, { onDirty: schedulePersistRooms });

// Restore persisted rooms on server startup if present
if (fs.existsSync(SNAPSHOT_FILE)) {
  try {
    const raw = fs.readFileSync(SNAPSHOT_FILE, 'utf8');
    const records = unpackWire<SerializedRoomRecord[]>(raw, true);
    if (Array.isArray(records)) {
      const restored = roomManager.restoreRooms(records);
      if (restored > 0) {
        console.log(`[Snapshot Persist] Restored ${restored} room(s) from disk.`);
      }
    }
  } catch (err) {
    console.warn('[Snapshot Persist] Failed to load previous snapshot:', err);
  }
}

// -------------------- RATE LIMITERS & PIN LOCKOUT (B-3, B-6 #2) --------------------
const roomCreateLogByIp = new Map<string, number[]>();
const pinFailuresByKey = new Map<string, { count: number; lockedUntil: number }>();

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

function checkRoomCreateRateLimit(ip: string): boolean {
  const now = Date.now();
  const prev = (roomCreateLogByIp.get(ip) ?? []).filter((ts) => now - ts < ROOM_CREATE_WINDOW_MS);
  if (prev.length >= ROOM_CREATE_MAX_PER_MIN) {
    roomCreateLogByIp.set(ip, prev);
    return false;
  }
  prev.push(now);
  roomCreateLogByIp.set(ip, prev);
  return true;
}

function checkPinLocked(roomCode: string, ip: string): number {
  const key = `${roomCode}:${ip}`;
  const entry = pinFailuresByKey.get(key);
  if (!entry) return 0;
  const remaining = entry.lockedUntil - Date.now();
  if (remaining > 0) return Math.ceil(remaining / 1000);
  if (entry.lockedUntil > 0) {
    pinFailuresByKey.delete(key);
  }
  return 0;
}

function recordPinFailure(roomCode: string, ip: string): { locked: boolean; remainingSec: number } {
  const key = `${roomCode}:${ip}`;
  const now = Date.now();
  const entry = pinFailuresByKey.get(key) ?? { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= PIN_FAIL_MAX) {
    entry.lockedUntil = now + PIN_LOCKOUT_MS;
    pinFailuresByKey.set(key, entry);
    return { locked: true, remainingSec: Math.ceil(PIN_LOCKOUT_MS / 1000) };
  }
  pinFailuresByKey.set(key, entry);
  return { locked: false, remainingSec: 0 };
}

function clearPinFailures(roomCode: string, ip: string): void {
  pinFailuresByKey.delete(`${roomCode}:${ip}`);
}

// -------------------- REST API --------------------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'land-board-game', rooms: roomManager.listActiveRooms().length });
});

app.get('/api/samples', (_req, res) => {
  res.json({
    packs: SAMPLE_CSV_PACKS.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      badge: p.badge,
    })),
    templateCsv: CSV_TEMPLATE_TEXT,
  });
});

app.post('/api/rooms', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRoomCreateRateLimit(ip)) {
    res.status(429).json({
      ok: false,
      error: '방 생성 요청이 너무 많아요. 1분 뒤 다시 시도해 주세요.',
    });
    return;
  }
  const { roomCode, hostToken } = roomManager.createRoom();
  res.status(201).json({ roomCode, hostToken });
});

/**
 * 1-click instant demo room: creates a room, joins a human preview student + 5 bots,
 * so the teacher can test Teacher Console + Public Display + Student Mobile immediately!
 */
app.post('/api/rooms/demo', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRoomCreateRateLimit(ip)) {
    res.status(429).json({
      ok: false,
      error: '체험 방 생성 요청이 너무 많아요. 1분 뒤 다시 시도해 주세요.',
    });
    return;
  }
  const { roomCode, hostToken } = roomManager.createRoom();
  const room = roomManager.getRoom(roomCode)!;
  const studentName =
    typeof req.body?.studentName === 'string' && req.body.studentName.trim()
      ? req.body.studentName.trim()
      : '지우(나)';
  const rawBotCount = Number(req.body?.botCount ?? 5);
  const botCount = Number.isFinite(rawBotCount) ? Math.max(3, Math.min(23, Math.trunc(rawBotCount))) : 5;
  const pairMode = req.body?.pairingMode === 'pair' ? 'pair' : 'auto';
  room.engine.setPairingMode(pairMode);

  // B-3: Generate random cryptographic PIN instead of hardcoded '1234'
  const me = room.engine.joinParticipant(studentName);
  spawnBots(room.engine, botCount);
  if (req.body?.autoStart !== false) {
    room.engine.startGame({ practice: false, totalRounds: 5 });
    if (req.body?.startNegotiate) {
      runBotActionsForPhase(room.engine);
      room.engine.advancePhase();
      runBotActionsForPhase(room.engine);
    }
  }
  schedulePersistRooms();

  res.status(201).json({
    roomCode,
    hostToken,
    demoStudent: me.participant,
  });
});

app.get('/api/rooms/:code/info', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요. 6자리 코드를 확인해 주세요.' });
    return;
  }
  res.json({
    ok: true,
    roomCode: room.engine.roomCode,
    phase: room.engine.phase,
    participantsCount: room.engine.participants.size,
    pairingMode: room.engine.pairingMode,
  });
});

app.post('/api/rooms/:code/join', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요. 6자리 코드를 확인해 주세요.' });
    return;
  }
  const ip = getClientIp(req);
  const pin = typeof req.body?.pin === 'string' && req.body.pin.trim() ? req.body.pin.trim() : undefined;
  if (pin) {
    const lockSec = checkPinLocked(room.engine.roomCode, ip);
    if (lockSec > 0) {
      res.status(429).json({
        ok: false,
        error: `PIN 입력 오류가 5회 누적되어 ${lockSec}초 동안 잠겼어요.`,
      });
      return;
    }
  }

  const name = typeof req.body?.name === 'string' ? req.body.name : '';
  const allowLateJoin = Boolean(req.body?.allowLateJoin);
  const joined = room.engine.joinParticipant(name, { pin, allowLateJoin });
  if (!joined.ok || !joined.participant) {
    if (pin) {
      const fail = recordPinFailure(room.engine.roomCode, ip);
      if (fail.locked) {
        res.status(429).json({
          ok: false,
          error: `PIN 입력 오류가 5회 누적되어 ${fail.remainingSec}초 동안 잠겼어요.`,
        });
        return;
      }
    }
    res.status(400).json({ ok: false, error: joined.error ?? '입장에 실패했어요.' });
    return;
  }
  if (pin) clearPinFailures(room.engine.roomCode, ip);
  roomManager.broadcastRoomState(room);
  res.status(200).json({
    ok: true,
    roomCode: room.engine.roomCode,
    playerId: joined.participant.id,
    playerName: joined.participant.name,
    pin: joined.participant.pin,
  });
});

app.post('/api/rooms/:code/reconnect', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const ip = getClientIp(req);
  const lockSec = checkPinLocked(room.engine.roomCode, ip);
  if (lockSec > 0) {
    res.status(429).json({
      ok: false,
      error: `PIN 입력 오류가 5회 누적되어 ${lockSec}초 동안 잠겼어요.`,
    });
    return;
  }

  const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : '';
  const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
  const reconnected = room.engine.reconnectParticipant(playerId, pin);
  if (!reconnected.ok || !reconnected.participant) {
    const fail = recordPinFailure(room.engine.roomCode, ip);
    if (fail.locked) {
      res.status(429).json({
        ok: false,
        error: `PIN 입력 오류가 5회 누적되어 ${fail.remainingSec}초 동안 잠겼어요.`,
      });
      return;
    }
    res.status(401).json({ ok: false, error: reconnected.error ?? '재접속 실패' });
    return;
  }
  clearPinFailures(room.engine.roomCode, ip);
  roomManager.broadcastRoomState(room);
  res.json({
    ok: true,
    roomCode: room.engine.roomCode,
    playerId: reconnected.participant.id,
    playerName: reconnected.participant.name,
    pin: reconnected.participant.pin,
  });
});

app.get('/api/rooms/:code/qr', async (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const baseUrl =
    typeof req.query.baseUrl === 'string' && req.query.baseUrl.startsWith('http')
      ? req.query.baseUrl.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`;
  const joinUrl = `${baseUrl}/?view=student&room=${room.engine.roomCode}`;
  try {
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      margin: 1,
      width: 240,
      color: { dark: '#1E293B', light: '#FFFFFF' },
    });
    res.json({ ok: true, joinUrl, dataUrl });
  } catch {
    res.status(500).json({ ok: false, error: 'QR 생성 실패' });
  }
});

/**
 * Prevent stale browser caching of API snapshots or SPA index.html
 */
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

/**
 * Authenticated initial state snapshot endpoint (strictly role-projected,
 * B-6 #1: uses read-only verifyParticipant so HTTP polling never fakes online presence;
 * B-6 #3: prefers X-Host-Token / X-Player-Id / X-Student-Pin headers over query strings).
 */
app.get('/api/rooms/:code/snapshot', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const role = String(req.query.role ?? 'display');
  const ip = getClientIp(req);
  if (role === 'teacher') {
    const hostToken = String(req.header('x-host-token') ?? req.query.hostToken ?? '');
    if (hostToken !== room.engine.hostToken) {
      res.status(401).json({ ok: false, error: '교사 인증이 필요해요.' });
      return;
    }
    res.json({ ok: true, view: room.engine.projectTeacherControl() });
    return;
  }
  if (role === 'student') {
    const lockSec = checkPinLocked(room.engine.roomCode, ip);
    if (lockSec > 0) {
      res.status(429).json({
        ok: false,
        error: `PIN 입력 오류가 5회 누적되어 ${lockSec}초 동안 잠겼어요.`,
      });
      return;
    }
    const pid = String(req.header('x-player-id') ?? req.query.playerId ?? '');
    const pin = String(req.header('x-student-pin') ?? req.query.pin ?? '');
    const auth = room.engine.verifyParticipant(pid, pin);
    if (!auth.ok) {
      recordPinFailure(room.engine.roomCode, ip);
      res.status(401).json({ ok: false, error: auth.error ?? '학생 인증이 필요해요.' });
      return;
    }
    clearPinFailures(room.engine.roomCode, ip);
    res.json({ ok: true, view: room.engine.projectStudentPrivate(pid) });
    return;
  }
  res.json({ ok: true, view: room.engine.projectPublicBoard() });
});

/**
 * HTTP action fallback endpoint (identical authorization & engine dispatch to WebSocket)
 * guarantees zero dropped clicks while WS is connecting or behind restrictive school Wi-Fi.
 * B-6 #1: uses read-only verifyParticipant without toggling connected=true.
 */
app.post('/api/rooms/:code/action', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const ip = getClientIp(req);
  const role = String(req.body?.role ?? 'display');
  const hostToken = String(req.header('x-host-token') ?? req.body?.hostToken ?? '');
  const playerId = String(req.header('x-player-id') ?? req.body?.playerId ?? '');
  const pin = String(req.header('x-student-pin') ?? req.body?.pin ?? '');

  if (role === 'teacher' && hostToken !== room.engine.hostToken) {
    res.status(401).json({ ok: false, error: '교사 인증이 필요해요.' });
    return;
  }
  if (role === 'student') {
    const lockSec = checkPinLocked(room.engine.roomCode, ip);
    if (lockSec > 0) {
      res.status(429).json({
        ok: false,
        error: `PIN 입력 오류가 5회 누적되어 ${lockSec}초 동안 잠겼어요.`,
      });
      return;
    }
    const auth = room.engine.verifyParticipant(playerId, pin);
    if (!auth.ok) {
      recordPinFailure(room.engine.roomCode, ip);
      res.status(401).json({ ok: false, error: auth.error ?? '학생 인증이 필요해요.' });
      return;
    }
    clearPinFailures(room.engine.roomCode, ip);
  }

  let capturedResult: Record<string, unknown> = { ok: false, error: '처리 결과 없음' };
  const fakeWs = {
    readyState: 1,
    OPEN: 1,
    send: (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed.type === 'action_result' || parsed.type === 'error') {
          capturedResult = parsed;
        }
      } catch {
        // ignore
      }
    },
  } as unknown as ClientSession['ws'];

  const session: ClientSession = {
    ws: fakeWs,
    roomCode: room.engine.roomCode,
    role: role === 'teacher' || role === 'student' ? role : 'display',
    playerId: role === 'student' ? playerId : undefined,
  };

  roomManager.handleMessage(session, JSON.stringify(req.body ?? {}));

  const view =
    session.role === 'teacher'
      ? room.engine.projectTeacherControl()
      : session.role === 'student' && session.playerId
        ? room.engine.projectStudentPrivate(session.playerId)
        : room.engine.projectPublicBoard();

  res.json({ ...capturedResult, view });
});

// Ensure unknown /api/* routes return JSON 404 instead of index.html
app.all('/api/{*splat}', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API endpoint not found' });
});

// Serve built frontend in production (never cache index.html so updates take effect immediately)
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store');
        }
      },
    }),
  );
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Structured Express error handler
app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(`[API ERROR] ${req.method} ${req.url}:`, err);
  res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Internal server error' });
});

// -------------------- WEBSOCKET SERVER --------------------

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
  const ip = getClientIp(req);
  let session: ClientSession | null = null;
  let authTimeout: ReturnType<typeof setTimeout> | null = null;

  const completeAuth = (params: {
    roomCode: string;
    role: ClientSession['role'];
    hostToken: string;
    playerId: string;
    pin: string;
  }): boolean => {
    const room = roomManager.getRoom(params.roomCode);
    if (!room) {
      ws.send(JSON.stringify({ type: 'error', message: '존재하지 않는 방 코드예요.' }));
      ws.close(4004, 'ROOM_NOT_FOUND');
      return false;
    }

    if (params.role === 'teacher') {
      if (params.hostToken !== room.engine.hostToken) {
        ws.send(JSON.stringify({ type: 'error', message: '교사 인증 토큰이 올바르지 않아요.' }));
        ws.close(4001, 'UNAUTHORIZED_HOST');
        return false;
      }
    } else if (params.role === 'student') {
      const lockSec = checkPinLocked(room.engine.roomCode, ip);
      if (lockSec > 0) {
        ws.send(
          JSON.stringify({
            type: 'error',
            message: `PIN 입력 오류가 5회 누적되어 ${lockSec}초 동안 잠겼어요.`,
          }),
        );
        ws.close(4001, 'PIN_LOCKED');
        return false;
      }
      const auth = room.engine.verifyParticipant(params.playerId, params.pin);
      if (!auth.ok) {
        recordPinFailure(room.engine.roomCode, ip);
        ws.send(JSON.stringify({ type: 'error', message: auth.error ?? '학생 세션 인증에 실패했어요.' }));
        ws.close(4001, 'UNAUTHORIZED_STUDENT');
        return false;
      }
      clearPinFailures(room.engine.roomCode, ip);
    }

    session = {
      ws,
      roomCode: room.engine.roomCode,
      role: params.role === 'teacher' || params.role === 'student' ? params.role : 'display',
      playerId: params.role === 'student' ? params.playerId : undefined,
    };

    if (authTimeout) {
      clearTimeout(authTimeout);
      authTimeout = null;
    }
    roomManager.attachClient(session);
    return true;
  };

  // B-6 #3: Support clean first-message `{ type: 'auth', ... }` handshake so secrets stay out of URLs,
  // while keeping display / legacy query-string connections working seamlessly.
  const qRoom = url.searchParams.get('room') ?? '';
  const qRole = (url.searchParams.get('role') ?? 'display') as ClientSession['role'];
  const qHostToken = url.searchParams.get('hostToken') ?? '';
  const qPlayerId = url.searchParams.get('playerId') ?? '';
  const qPin = url.searchParams.get('pin') ?? '';
  const needsFirstMessageAuth =
    (qRole === 'teacher' && !qHostToken) || (qRole === 'student' && (!qPlayerId || !qPin));

  if (qRoom && !needsFirstMessageAuth) {
    completeAuth({
      roomCode: qRoom,
      role: qRole,
      hostToken: qHostToken,
      playerId: qPlayerId,
      pin: qPin,
    });
  } else {
    authTimeout = setTimeout(() => {
      if (!session) {
        ws.send(JSON.stringify({ type: 'error', message: '인증 시간이 초과되었어요.' }));
        ws.close(4001, 'AUTH_TIMEOUT');
      }
    }, 8000);
  }

  ws.on('message', (data) => {
    try {
      const raw = data.toString();
      if (!session) {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          ws.send(JSON.stringify({ type: 'error', message: '잘못된 인증 메시지 형식이에요.' }));
          ws.close(4001, 'INVALID_AUTH');
          return;
        }
        if (msg?.type === 'auth') {
          completeAuth({
            roomCode: typeof msg.room === 'string' ? msg.room : qRoom,
            role:
              msg.role === 'teacher' || msg.role === 'student' || msg.role === 'display'
                ? msg.role
                : qRole,
            hostToken: typeof msg.hostToken === 'string' ? msg.hostToken : '',
            playerId: typeof msg.playerId === 'string' ? msg.playerId : '',
            pin: typeof msg.pin === 'string' ? msg.pin : '',
          });
        } else {
          ws.send(JSON.stringify({ type: 'error', message: '먼저 인증 메시지를 보내야 해요.' }));
          ws.close(4001, 'AUTH_REQUIRED');
        }
        return;
      }
      roomManager.handleMessage(session, raw);
    } catch (err) {
      console.error('[WS MESSAGE ERROR]:', err);
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'error', message: '메시지 처리 중 오류가 발생했어요.' }));
      }
    }
  });

  ws.on('error', (err) => {
    console.error(`[WS ERROR] room=${qRoom}:`, err);
  });

  ws.on('close', (code) => {
    if (authTimeout) clearTimeout(authTimeout);
    if (session) {
      console.log(`[WS CLOSE] role=${session.role} room=${session.roomCode} code=${code}`);
      roomManager.detachClient(session);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Land-Board-Game] Authoritative server listening on http://0.0.0.0:${PORT}`);
});
