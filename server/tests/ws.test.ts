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
});
