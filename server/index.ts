import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { runBotActionsForPhase, spawnBots } from '../games/junction/engine/bots.js';
import { CSV_TEMPLATE_TEXT, SAMPLE_CSV_PACKS } from '../platform/csv/samples.js';
import { RoomManager, type ClientSession } from './roomManager.js';

const PORT = Number(process.env.PORT ?? 4100);
const app = express();
app.use(express.json({ limit: '2mb' }));

const roomManager = new RoomManager();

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

app.post('/api/rooms', (_req, res) => {
  const { roomCode, hostToken } = roomManager.createRoom();
  res.status(201).json({ roomCode, hostToken });
});

/**
 * 1-click instant demo room: creates a room, joins a human preview student + 5 bots,
 * so the teacher can test Teacher Console + Public Display + Student Mobile immediately!
 */
app.post('/api/rooms/demo', (req, res) => {
  const { roomCode, hostToken } = roomManager.createRoom();
  const room = roomManager.getRoom(roomCode)!;
  const studentName =
    typeof req.body?.studentName === 'string' && req.body.studentName.trim()
      ? req.body.studentName.trim()
      : '지우(나)';
  const botCount = Math.max(3, Math.min(23, Number(req.body?.botCount ?? 5)));
  const pairMode = req.body?.pairingMode === 'pair' ? 'pair' : 'auto';
  room.engine.setPairingMode(pairMode);

  const me = room.engine.joinParticipant(studentName, { pin: '1234' });
  spawnBots(room.engine, botCount);
  if (req.body?.autoStart !== false) {
    room.engine.startGame({ practice: false, totalRounds: 5 });
    if (req.body?.startNegotiate) {
      runBotActionsForPhase(room.engine);
      room.engine.advancePhase();
      runBotActionsForPhase(room.engine);
    }
  }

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
  const name = String(req.body?.name ?? '');
  const pin = typeof req.body?.pin === 'string' && req.body.pin.trim() ? req.body.pin.trim() : undefined;
  const joined = room.engine.joinParticipant(name, { pin });
  if (!joined.ok || !joined.participant) {
    res.status(400).json({ ok: false, error: joined.error ?? '입장에 실패했어요.' });
    return;
  }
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
  const playerId = String(req.body?.playerId ?? '');
  const pin = String(req.body?.pin ?? '');
  const reconnected = room.engine.reconnectParticipant(playerId, pin);
  if (!reconnected.ok || !reconnected.participant) {
    res.status(401).json({ ok: false, error: reconnected.error ?? '재접속 실패' });
    return;
  }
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
 * identical filtering to WebSocket so initial render is instant even on slow school Wi-Fi).
 */
app.get('/api/rooms/:code/snapshot', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const role = String(req.query.role ?? 'display');
  console.log(`[API SNAPSHOT] role=${role} room=${req.params.code}`);
  if (role === 'teacher') {
    if (String(req.query.hostToken ?? '') !== room.engine.hostToken) {
      res.status(401).json({ ok: false, error: '교사 인증이 필요해요.' });
      return;
    }
    res.json({ ok: true, view: room.engine.projectTeacherControl() });
    return;
  }
  if (role === 'student') {
    const pid = String(req.query.playerId ?? '');
    const pin = String(req.query.pin ?? '');
    const auth = room.engine.reconnectParticipant(pid, pin);
    if (!auth.ok) {
      res.status(401).json({ ok: false, error: '학생 인증이 필요해요.' });
      return;
    }
    res.json({ ok: true, view: room.engine.projectStudentPrivate(pid) });
    return;
  }
  res.json({ ok: true, view: room.engine.projectPublicBoard() });
});

/**
 * HTTP action fallback endpoint (identical authorization & engine dispatch to WebSocket)
 * guarantees zero dropped clicks while WS is connecting or behind restrictive school Wi-Fi.
 */
app.post('/api/rooms/:code/action', (req, res) => {
  const room = roomManager.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: '방을 찾을 수 없어요.' });
    return;
  }
  const role = String(req.body?.role ?? 'display');
  const hostToken = String(req.body?.hostToken ?? '');
  const playerId = String(req.body?.playerId ?? '');
  const pin = String(req.body?.pin ?? '');

  if (role === 'teacher' && hostToken !== room.engine.hostToken) {
    res.status(401).json({ ok: false, error: '교사 인증이 필요해요.' });
    return;
  }
  if (role === 'student' && !room.engine.reconnectParticipant(playerId, pin).ok) {
    res.status(401).json({ ok: false, error: '학생 인증이 필요해요.' });
    return;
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
  const roomCode = url.searchParams.get('room') ?? '';
  const role = (url.searchParams.get('role') ?? 'display') as ClientSession['role'];
  const hostToken = url.searchParams.get('hostToken') ?? '';
  const playerId = url.searchParams.get('playerId') ?? '';
  const pin = url.searchParams.get('pin') ?? '';

  console.log(`[WS CONNECT] role=${role} room=${roomCode} playerId=${playerId || '-'}`);

  const room = roomManager.getRoom(roomCode);
  if (!room) {
    ws.send(JSON.stringify({ type: 'error', message: '존재하지 않는 방 코드예요.' }));
    ws.close(4004, 'ROOM_NOT_FOUND');
    return;
  }

  if (role === 'teacher') {
    if (hostToken !== room.engine.hostToken) {
      ws.send(JSON.stringify({ type: 'error', message: '교사 인증 토큰이 올바르지 않아요.' }));
      ws.close(4001, 'UNAUTHORIZED_HOST');
      return;
    }
  } else if (role === 'student') {
    const auth = room.engine.reconnectParticipant(playerId, pin);
    if (!auth.ok) {
      ws.send(JSON.stringify({ type: 'error', message: '학생 세션 인증에 실패했어요.' }));
      ws.close(4001, 'UNAUTHORIZED_STUDENT');
      return;
    }
  }

  const session: ClientSession = {
    ws,
    roomCode,
    role: role === 'teacher' || role === 'student' ? role : 'display',
    playerId: role === 'student' ? playerId : undefined,
  };

  roomManager.attachClient(session);

  ws.on('message', (data) => {
    roomManager.handleMessage(session, data.toString());
  });

  ws.on('error', (err) => {
    console.error(`[WS ERROR] role=${role} room=${roomCode}:`, err);
  });

  ws.on('close', (code) => {
    console.log(`[WS CLOSE] role=${role} room=${roomCode} code=${code}`);
    roomManager.detachClient(session);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Land-Board-Game] Authoritative server listening on http://0.0.0.0:${PORT}`);
});
