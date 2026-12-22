import type { RoomParticipant } from '../../../platform/plugin.js';
import type { JunctionEngine } from './junctionEngine.js';
import { relayAction } from './relay.js';

const BOT_NAMES = [
  '지우', '민서', '준호', '서연', '도윤', '하은',
  '시우', '지민', '예준', '수아', '현우', '유진',
  '건우', '채원', '우진', '소율', '민재', '다은',
  '서준', '지아', '연우', '하윤', '태양', '은서',
];

export function spawnBots(engine: JunctionEngine, count: number): number {
  let added = 0;
  for (let i = 0; i < count; i += 1) {
    const idx = engine.participants.size;
    const res = engine.joinParticipant(`${BOT_NAMES[idx % BOT_NAMES.length]}(봇)`, { isBot: true });
    if (res.ok) added += 1;
  }
  return added;
}

export interface DemoOptions {
  studentName?: string;
  botCount?: number;
  /** false면 대기실에서 멈춘다 */
  autoStart?: boolean;
}

/** 체험 방: 사람 한 명과 봇을 넣고 바로 경기를 시작한다. */
export function setUpDemo(engine: JunctionEngine, options: DemoOptions = {}): RoomParticipant {
  const me = engine.joinParticipant(options.studentName?.trim() || '지우(나)').participant!;
  const count = Math.trunc(Number(options.botCount ?? 7));
  spawnBots(engine, Number.isFinite(count) ? Math.max(3, Math.min(23, count)) : 7);
  if (options.autoStart !== false)
    relayAction(engine, 'teacher', undefined, 'teacher:startRelay', {
      size: '8x8',
      mixed: true,
      balanced: true,
    });
  return me;
}
