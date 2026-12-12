import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import http from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import { spawnBots } from '../../games/junction/engine/bots.js';
import { RoomManager, type ClientSession } from '../roomManager.js';

function nextWsMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS timeout')), 3000);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForType(ws: WebSocket, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`WS timeout waiting for ${type}`)), 3000);
    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      if (parsed.type === type) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('WebSocket 3-Role Switching & State Projection Integration', () => {
  it('switches Student -> Teacher -> Display -> Student seamlessly and enforces strict view isolation', async () => {
    const app = express();
    const server = http.createServer(app);
    const wss = new WebSocketServer({ server, path: '/ws' });
    const rm = new RoomManager();

    wss.on('connection', (ws, req) => {
      const url = new URL(req.url ?? '/ws', 'http://localhost');
      const roomCode = url.searchParams.get('room') ?? '';
      const role = (url.searchParams.get('role') ?? 'display') as ClientSession['role'];
      const hostToken = url.searchParams.get('hostToken') ?? '';
      const playerId = url.searchParams.get('playerId') ?? '';
      const pin = url.searchParams.get('pin') ?? '';

      const room = rm.getRoom(roomCode);
      if (!room) return ws.close(4004);
      if (role === 'teacher' && hostToken !== room.engine.hostToken) return ws.close(4001);
      if (role === 'student' && !room.engine.reconnectParticipant(playerId, pin).ok) return ws.close(4001);

      const session: ClientSession = { ws, roomCode, role, playerId: role === 'student' ? playerId : undefined };
      rm.attachClient(session);
      ws.on('message', (d) => rm.handleMessage(session, d.toString()));
      ws.on('close', () => rm.detachClient(session));
    });

    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
    const port = (server.address() as { port: number }).port;

    try {
      const { roomCode, hostToken } = rm.createRoom();
      const room = rm.getRoom(roomCode)!;
      const me = room.engine.joinParticipant('지우(나)', { pin: '1234' }).participant!;
      spawnBots(room.engine, 5);
      room.engine.startGame({ practice: false, totalRounds: 5 });

      // 1. Connect Student
      const wsStudent = new WebSocket(
        `ws://127.0.0.1:${port}/ws?room=${roomCode}&role=student&playerId=${me.id}&pin=${me.pin}`,
      );
      const sMsg = await nextWsMessage(wsStudent);
      expect((sMsg.view as { viewKind: string }).viewKind).toBe('student');
      wsStudent.close();

      // 2. Connect Teacher
      const wsTeacher = new WebSocket(
        `ws://127.0.0.1:${port}/ws?room=${roomCode}&role=teacher&hostToken=${hostToken}`,
      );
      const tMsg = await nextWsMessage(wsTeacher);
      expect((tMsg.view as { viewKind: string }).viewKind).toBe('teacher');

      // Advance phase QUIZ -> NEGOTIATE via teacher command
      const waitRes = waitForType(wsTeacher, 'action_result');
      wsTeacher.send(JSON.stringify({ action: 'teacher:advancePhase' }));
      const tNext = await waitRes;
      expect(tNext.ok).toBe(true);
      wsTeacher.close();

      // 3. Connect Public Display
      const wsDisplay = new WebSocket(
        `ws://127.0.0.1:${port}/ws?room=${roomCode}&role=display`,
      );
      const dMsg = await nextWsMessage(wsDisplay);
      expect((dMsg.view as { viewKind: string }).viewKind).toBe('public');
      expect((dMsg.view as { phase: string }).phase).toBe('NEGOTIATE');
      wsDisplay.close();

      // 4. Reconnect Student
      const wsStudent2 = new WebSocket(
        `ws://127.0.0.1:${port}/ws?room=${roomCode}&role=student&playerId=${me.id}&pin=${me.pin}`,
      );
      const sMsg2 = await nextWsMessage(wsStudent2);
      expect((sMsg2.view as { viewKind: string }).viewKind).toBe('student');
      wsStudent2.close();
    } finally {
      rm.destroy();
      wss.close();
      server.close();
    }
  });

  it('keeps the active pack when a fourth CSV item is left inside an open quote', () => {
    const rm = new RoomManager(false);
    try {
      const { roomCode } = rm.createRoom('777777');
      const engine = rm.getRoom(roomCode)!.engine;
      const received: string[] = [];
      const ws = { readyState: 1, send: (data: string) => received.push(data) };
      const session: ClientSession = { ws, roomCode, role: 'teacher' };
      const upload = (csvText: string, packName: string) => {
        rm.handleMessage(session, JSON.stringify({ action: 'teacher:uploadCsv', csvText, packName }));
      };
      const valid = '문제,정답\n가,1\n나,2\n다,3';
      upload(valid, '원본');
      const before = engine.projectTeacherControl().csvStats;
      expect(before).toMatchObject({ packName: '원본', totalQuestions: 3 });
      upload(valid + '\n\n라,"4\n마,5', '오류');
      expect(engine.projectTeacherControl().csvStats).toEqual(before);
      expect(received.map((data) => JSON.parse(data))).toContainEqual(
        expect.objectContaining({ type: 'action_result', ok: false, error: expect.stringContaining('6행') }),
      );
    } finally {
      rm.destroy();
    }
  });

  it('B-1 & B-2 Fuzz: survives null/string/NaN/negative/malformed payloads on every action without crashing or corrupting numeric state', () => {
    const rm = new RoomManager(false);
    try {
      const { roomCode } = rm.createRoom('777777');
      const room = rm.getRoom(roomCode)!;
      const p1 = room.engine.joinParticipant('학생1').participant!;
      spawnBots(room.engine, 5);
      room.engine.startGame({ practice: false, totalRounds: 5 });
      room.engine.advancePhase(); // NEGOTIATE

      const received: string[] = [];
      const mockWs = {
        readyState: 1,
        send: (data: string) => received.push(data),
      };
      const studentSession: ClientSession = { ws: mockWs, roomCode, role: 'student', playerId: p1.id };
      const teacherSession: ClientSession = { ws: mockWs, roomCode, role: 'teacher' };

      const malformedRaws = [
        '',
        '{bad json',
        'null',
        '123',
        '"hello"',
        '[]',
        JSON.stringify({ action: null }),
        JSON.stringify({ action: 42 }),
      ];
      for (const raw of malformedRaws) {
        expect(() => rm.handleMessage(studentSession, raw)).not.toThrow();
        expect(() => rm.handleMessage(teacherSession, raw)).not.toThrow();
      }

      const allActions = [
        'teacher:updateSettings',
        'teacher:setTotalRounds',
        'student:submitBonusQuiz',
        'student:secretTap',
        'teacher:setPairingMode',
        'teacher:selectSamplePack',
        'teacher:uploadCsv',
        'teacher:spawnBots',
        'teacher:kickParticipant',
        'teacher:unkickParticipant',
        'teacher:resetPin',
        'teacher:swapParticipants',
        'teacher:startGame',
        'teacher:togglePause',
        'teacher:adjustTimer',
        'teacher:advancePhase',
        'teacher:runBotsNow',
        'teacher:adjustTrain',
        'teacher:toggleTakeover',
        'teacher:returnToLobby',
        'teacher:setTutorialSync',
        'student:submitQuiz',
        'student:chooseQuizReward',
        'student:upsertPublicPosting',
        'student:createOffer',
        'student:agreePublicPosting',
        'student:respondOffer',
        'student:setBuildChoice',
        'student:setRoute',
        'student:setFinalPass',
        'student:partnerNote',
      ];

      const fuzzValues: unknown[] = [null, undefined, '', 'NaN', 'abc', -999, 0, 999999, {}, []];

      for (const action of allActions) {
        const sess = action.startsWith('teacher:') ? teacherSession : studentSession;
        for (const v of fuzzValues) {
          const payload = {
            action,
            mode: v,
            packId: v,
            packName: v,
            csvText: v,
            count: v,
            playerId: v,
            playerIdA: v,
            playerIdB: v,
            practice: v,
            totalRounds: v,
            rounds: v,
            mapVariation: v,
            mysteryBoxes: v,
            secretMissions: v,
            quizSec: v,
            negotiateSec: v,
            deltaSec: v,
            trainId: v,
            creditDelta: v,
            scoreDelta: v,
            reason: v,
            questionId: v,
            answer: v,
            choice: v,
            edgeId: v,
            intent: v,
            price: v,
            targetTrainId: v,
            type: v,
            roleAsSeller: v,
            postingId: v,
            offerId: v,
            decision: v,
            routeEdgeIds: v,
            lock: v,
            freePassTrainId: v,
            note: v,
          };
          expect(() => rm.handleMessage(sess, JSON.stringify(payload))).not.toThrow();
        }
      }

      // Ensure zero NaN corruption across all trains and timer
      expect(Number.isFinite(room.engine.timerRemainingSec)).toBe(true);
      for (const tr of room.engine.trains.values()) {
        expect(Number.isFinite(tr.credits)).toBe(true);
        expect(Number.isFinite(tr.score)).toBe(true);
        expect(tr.credits).toBeGreaterThanOrEqual(0);
      }

      // B-6 #4: Snapshot export & restore works cleanly
      const exported = rm.exportAllRooms();
      expect(exported).toHaveLength(1);
      const rm2 = new RoomManager(false);
      expect(rm2.restoreRooms(exported)).toBe(1);
      expect(rm2.getRoom(roomCode)?.engine.participants.size).toBe(room.engine.participants.size);
      rm2.destroy();
    } finally {
      rm.destroy();
    }
  });
});
