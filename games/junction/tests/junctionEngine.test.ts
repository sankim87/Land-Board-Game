import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeCsvBytes, gradeAnswer, parseCsvText } from '../../../platform/csv/parser.js';
import { CSV_TEMPLATE_TEXT, SAMPLE_CSV_PACKS } from '../../../platform/csv/samples.js';
import { JunctionEngine } from '../engine/junctionEngine.js';
import { relayAction } from '../engine/relay.js';
import { TURN_SCENE_BEATS } from '../shared/briefing.js';

const start = (engine: JunctionEngine) =>
  relayAction(engine, 'teacher', undefined, 'teacher:startRelay', { size: '8x8', mixed: true }).ok;

describe('Shared Platform CSV Parser & Grader', () => {
  it('parses UTF-8, normalizes short answers with /, and reports row-numbered errors', () => {
    const csv = `문제,정답,보기1,보기2,보기3,난이도,주제,해설
지구 대기에서 가장 많은 기체는?,질소,산소,질소,이산화 탄소,하,대기,78%가 질소예요.
광합성 색소는?,엽록소/Chlorophyll,,,,중,생태,빛을 흡수해요.
정답 없는 행,,보기A,보기B,,하,대기,
보기 불일치 행,화성,지구,금성,,하,대기,
중복 보기 행,지구,지구,지구,,하,대기,`;

    const res = parseCsvText(csv, 'UTF-8');
    expect(res.questions).toHaveLength(2);
    expect(res.issues).toHaveLength(3);
    expect(res.issues.map((i) => i.rowNumber)).toEqual([4, 5, 6]);
    expect(gradeAnswer(res.questions[1], '  chlorophyll ')).toBe(true);
    expect(gradeAnswer(res.questions[1], '엽록소')).toBe(true);
  });

  it('decodes UTF-8 BOM cleanly', () => {
    const utf8Bytes = new TextEncoder().encode('\uFEFF문제,정답\n1+1?,2');
    const decoded = decodeCsvBytes(utf8Bytes);
    expect(decoded.encoding).toBe('UTF-8');
    expect(parseCsvText(decoded.text).questions).toHaveLength(1);
  });
});

describe('참가자·문제팩·브리핑', () => {
  it('기본 문제팩 3개는 30문항 이상이고, 주관식은 띄어쓰기와 문장 부호를 무시하고 채점한다', () => {
    for (const pack of SAMPLE_CSV_PACKS) {
      const parsed = parseCsvText(pack.csvText, 'UTF-8');
      expect(parsed.issues).toHaveLength(0);
      expect(parsed.questions.length).toBeGreaterThanOrEqual(30);
    }

    const shortQ = {
      id: 'q-nfc',
      rowNumber: 1,
      type: 'short' as const,
      question: '식물이 빛 에너지로 양분을 만드는 과정은?',
      choices: [],
      answer: '광합성/포토신세시스',
      acceptedAnswers: ['광합성', '포토신세시스'],
      difficulty: 'easy' as const,
    };
    expect(gradeAnswer(shortQ, '광합성'.normalize('NFD'))).toBe(true);
    expect(gradeAnswer(shortQ, '광 합 성!')).toBe(true);
    expect(gradeAnswer(shortQ, '  광합성.  ')).toBe(true);
    expect(gradeAnswer(shortQ, '포토 신세시스', { ignoreSpaces: true })).toBe(true);
    expect(gradeAnswer(shortQ, '광 합 성', { ignoreSpaces: false })).toBe(false);
  });

  it('PIN은 서로 다르고, 내보낸 학생은 교사가 되돌릴 때까지 들어올 수 없다', () => {
    const engine = new JunctionEngine('888888', 'host-sec');
    const p1 = engine.joinParticipant('민수').participant!;
    const p2 = engine.joinParticipant('지우').participant!;
    const p3 = engine.joinParticipant('하늘').participant!;
    expect(p1.pin).toMatch(/^\d{4}$/);
    expect(new Set([p1.pin, p2.pin, p3.pin]).size).toBe(3);

    expect(engine.swapParticipants(p1.id, p2.id).ok).toBe(true);
    expect(Array.from(engine.participants.keys())[0]).toBe(p2.id);

    expect(start(engine)).toBe(true);
    expect(start(engine)).toBe(false);

    // PIN 확인만으로 접속 상태가 바뀌면 안 된다.
    engine.markDisconnected(p1.id);
    expect(engine.verifyParticipant(p1.id, p1.pin).ok).toBe(true);
    expect(p1.connected).toBe(false);

    const oldPin = p1.pin;
    expect(engine.kickParticipant(p1.id).ok).toBe(true);
    expect(p1.pin).not.toBe(oldPin);
    expect(engine.verifyParticipant(p1.id, oldPin).ok).toBe(false);
    expect(engine.reconnectParticipant(p1.id, p1.pin).ok).toBe(false);
    expect(engine.unkickParticipant(p1.id).ok).toBe(true);
    expect(engine.reconnectParticipant(p1.id, p1.pin).ok).toBe(true);

    // 경기 중 처음 들어온 학생도 모둠에 탄다.
    expect(engine.joinParticipant('지각생').ok).toBe(false);
    expect(engine.joinParticipant('지각생', { allowLateJoin: true }).participant?.isSpectator).toBe(false);
  });

  it('전광판 브리핑은 범위를 벗어나지 않고 경기가 시작되면 닫히며, CSV 양식은 오류 없이 읽힌다', () => {
    const engine = new JunctionEngine('654321', 'host-key');
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: false,
      stepIdx: 0,
      beatIdx: 0,
    });

    engine.setTutorialSync({ active: true, stepIdx: 1, beatIdx: 1 });
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: 1,
      beatIdx: 1,
    });

    // Out-of-bounds indices are safely clamped
    engine.setTutorialSync({ active: true, stepIdx: 99, beatIdx: -5 });
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: TURN_SCENE_BEATS.length - 1,
      beatIdx: 0,
    });

    // 교사 리모컨처럼 '다음'만 눌러도 마지막 장면의 마지막 문장까지 간다 (PR #26 리뷰)
    engine.setTutorialSync({ active: true, stepIdx: 0, beatIdx: 0 });
    let guard = 0;
    for (;;) {
      const cur = engine.projectPublicBoard().tutorialSync!;
      const maxBeat = TURN_SCENE_BEATS[cur.stepIdx] - 1;
      if (cur.beatIdx < maxBeat) engine.setTutorialSync({ active: true, stepIdx: cur.stepIdx, beatIdx: cur.beatIdx + 1 });
      else if (cur.stepIdx < TURN_SCENE_BEATS.length - 1) engine.setTutorialSync({ active: true, stepIdx: cur.stepIdx + 1, beatIdx: 0 });
      else break;
      const after = engine.projectPublicBoard().tutorialSync!;
      expect(after).not.toEqual(cur);
      guard += 1;
      expect(guard).toBeLessThan(200);
    }
    expect(engine.projectPublicBoard().tutorialSync).toEqual({
      active: true,
      stepIdx: TURN_SCENE_BEATS.length - 1,
      beatIdx: TURN_SCENE_BEATS[TURN_SCENE_BEATS.length - 1] - 1,
    });

    // Auto-closes synced briefing when teacher starts the match
    engine.joinParticipant('학생1');
    engine.joinParticipant('학생2');
    expect(start(engine)).toBe(true);
    expect(engine.projectPublicBoard().tutorialSync?.active).toBe(false);

    // Downloadable CSV template & static files in public/templates/ parse cleanly with 0 issues
    const templateParsed = parseCsvText(CSV_TEMPLATE_TEXT, 'UTF-8');
    expect(templateParsed.issues).toHaveLength(0);
    expect(templateParsed.questions.length).toBeGreaterThanOrEqual(6);

    const templateDir = path.resolve(process.cwd(), 'public/templates');
    const expectedFiles = [
      'junction-quiz-template.csv',
      'junction-sample-science-eco.csv',
      'junction-sample-history-social.csv',
      'junction-sample-logic-general.csv',
    ];
    for (const fname of expectedFiles) {
      const buf = new Uint8Array(fs.readFileSync(path.join(templateDir, fname)));
      const { text, encoding } = decodeCsvBytes(buf);
      const parsed = parseCsvText(text, encoding);
      expect(parsed.issues).toHaveLength(0);
      expect(parsed.questions.length).toBeGreaterThanOrEqual(
        fname.includes('sample') ? 30 : 6,
      );
    }
  });
});


describe('Display lobby roster (public projection)', () => {
  it('lists joined names without PINs in LOBBY and clears after the game starts', () => {
    const engine = new JunctionEngine('654321', 'host-secret');
    engine.joinParticipant('민지');
    engine.joinParticipant('서준');
    const lobby = engine.projectPublicBoard();
    expect(lobby.lobbyRoster?.map((p) => p.name)).toEqual(['민지', '서준']);
    expect(JSON.stringify(lobby.lobbyRoster)).not.toMatch(/pin/i);

    expect(start(engine)).toBe(true);
    expect(engine.projectPublicBoard().lobbyRoster).toEqual([]);
  });
});

describe('Display presence (public projection, mid-game)', () => {
  it('lists human students with connection state and train number only while playing', () => {
    const engine = new JunctionEngine('654322', 'host-secret');
    const a = engine.joinParticipant('민지').participant!;
    engine.joinParticipant('서준');
    engine.joinParticipant('봇', { isBot: true });
    expect(engine.projectPublicBoard().presence).toEqual([]);

    expect(start(engine)).toBe(true);
    engine.markDisconnected(a.id);
    const pres = engine.projectPublicBoard().presence ?? [];
    expect(pres.map((p) => p.name)).toEqual(['민지', '서준']);
    expect(pres.find((p) => p.name === '민지')?.connected).toBe(false);
    expect(pres.every((p) => typeof p.trainNumber === 'string')).toBe(true);
    expect(JSON.stringify(pres)).not.toMatch(/pin/i);
  });
});
