// 분기점 "판마다 달라지는 재미" 모음
// - 물음표 상자: 어디에 놓을지, 열면 무엇이 나올지
// - 비밀 미션: 열차마다 하나씩, 자기 폰에서만 보인다
// 엔진(junctionEngine.ts)은 이 파일의 순수 함수만 부른다.

import type {
  AuthoritativeTrain,
  JunctionMapState,
  MysteryBox,
  MysteryBoxEffect,
  MysteryBoxMode,
  SecretMissionKind,
  SecretMissionState,
} from '../shared/types.js';

/** 상자에서 나오는 결과와 확률 가중치(합 100). 좋은 결과 약 62%, 나쁜 결과 약 18%, 꽝 20%. */
export const MYSTERY_BOX_TABLE: Array<{ effect: MysteryBoxEffect; weight: number; label: string }> = [
  { effect: 'dud', weight: 20, label: '꽝! 빈 상자' },
  { effect: 'credits', weight: 18, label: '크레딧 +2C' },
  { effect: 'points', weight: 14, label: '보너스 점수 +2점' },
  { effect: 'quiz', weight: 16, label: '도전 문제 카드' },
  { effect: 'tailwind', weight: 10, label: '순풍! 한 칸 더 전진' },
  { effect: 'headwind', weight: 10, label: '역풍! 한 칸 뒤로' },
  { effect: 'reroute', weight: 8, label: '행선지 변경' },
  { effect: 'boost', weight: 4, label: '건설 우선권' },
];

export const BOX_POINTS = 2;
export const BOX_CREDITS = 2;
/** 도전 문제 정답 보상 */
export const BONUS_QUIZ_CREDITS = 2;
export const BONUS_QUIZ_POINTS = 1;
export const SECRET_MISSION_POINTS = 3;
export const SECRET_COIN_CREDITS = 1;

export function rollMysteryBox(rng: () => number): { effect: MysteryBoxEffect; label: string } {
  const total = MYSTERY_BOX_TABLE.reduce((sum, row) => sum + row.weight, 0);
  let roll = rng() * total;
  for (const row of MYSTERY_BOX_TABLE) {
    roll -= row.weight;
    if (roll < 0) return { effect: row.effect, label: row.label };
  }
  const last = MYSTERY_BOX_TABLE[MYSTERY_BOX_TABLE.length - 1];
  return { effect: last.effect, label: last.label };
}

/** 맵 위에 동시에 놓일 상자 수 */
export function targetBoxCount(mode: MysteryBoxMode, trainCount: number, stationCount: number): number {
  if (mode === 'off') return 0;
  const base = mode === 'many' ? trainCount + 1 : Math.ceil(trainCount / 2) + 1;
  return Math.max(2, Math.min(base, Math.floor(stationCount / 4)));
}

/**
 * 상자를 채운다. 열차가 서 있는 역, 누군가의 현재 목적지, 이미 상자가 있는 역은 피한다.
 * 상자끼리 바로 붙지 않게(맨해튼 거리 2 이상) 흩뿌린다.
 */
export function refillMysteryBoxes(
  map: JunctionMapState,
  trains: AuthoritativeTrain[],
  mode: MysteryBoxMode,
  round: number,
  rng: () => number,
  nextId: () => string,
): MysteryBox[] {
  const boxes = [...(map.mysteryBoxes ?? [])];
  const want = targetBoxCount(mode, trains.length, Object.keys(map.stations).length);
  if (boxes.length >= want) return boxes;

  const blocked = new Set<string>();
  for (const t of trains) {
    blocked.add(t.stationId);
    blocked.add(t.currentDelivery.destinationStationId);
  }
  const taken = new Set(boxes.map((b) => b.stationId));
  const pool = Object.values(map.stations).filter((s) => !blocked.has(s.id) && !taken.has(s.id));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (const s of pool) {
    if (boxes.length >= want) break;
    const tooClose = boxes.some((b) => {
      const o = map.stations[b.stationId];
      return o && Math.abs(o.row - s.row) + Math.abs(o.col - s.col) < 2;
    });
    if (tooClose) continue;
    boxes.push({ id: nextId(), stationId: s.id, spawnedRound: round });
  }
  return boxes;
}

const MISSION_DEFS: Record<
  SecretMissionKind,
  (rounds: number) => { title: string; detail: string; target: number }
> = {
  bridge: (r) => ({
    title: '다리 수집가',
    detail: `게임이 끝나기 전까지 강 위 다리를 ${r >= 7 ? 3 : 2}번 건너세요.`,
    target: r >= 7 ? 3 : 2,
  }),
  box: () => ({
    title: '상자 사냥꾼',
    detail: '물음표 상자를 2개 여세요. 꽝이어도 셉니다.',
    target: 2,
  }),
  build: (r) => ({
    title: '건설왕',
    detail: `새 선로를 ${r >= 7 ? 3 : 2}개 개통하세요. 경합에서 이겨야 셉니다.`,
    target: r >= 7 ? 3 : 2,
  }),
  pass_give: () => ({
    title: '친절한 역장',
    detail: '다른 열차가 내 선로를 실제로 2번 지나가게 하세요. 통행표를 발급해야 합니다.',
    target: 2,
  }),
  landmark: (r) => ({
    title: '관광 열차',
    detail: `이름이 있는 명소 역(항구·시장·천문대 등)을 ${r >= 7 ? 4 : 3}곳 들르세요. 지나가기만 해도 셉니다.`,
    target: r >= 7 ? 4 : 3,
  }),
  quiz: (r) => ({
    title: '척척박사',
    detail: `우리 열차가 퀴즈를 ${Math.max(5, Math.round(r * 1.6))}개 맞히세요.`,
    target: Math.max(5, Math.round(r * 1.6)),
  }),
};

/**
 * 열차마다 비밀 미션을 하나씩 준다. 같은 판에서 미션 종류가 최대한 겹치지 않게 돌려 쓴다.
 * 물음표 상자가 꺼져 있으면 상자 미션은 뺀다.
 */
export function assignSecretMissions(
  trainIds: string[],
  rounds: number,
  boxesOn: boolean,
  rng: () => number,
): Record<string, SecretMissionState> {
  const kinds: SecretMissionKind[] = ['bridge', 'build', 'pass_give', 'landmark', 'quiz'];
  if (boxesOn) kinds.push('box');
  const out: Record<string, SecretMissionState> = {};
  let deck: SecretMissionKind[] = [];
  for (const tid of trainIds) {
    if (deck.length === 0) {
      deck = [...kinds];
      for (let i = deck.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
    }
    const kind = deck.pop()!;
    const def = MISSION_DEFS[kind](rounds);
    out[tid] = {
      kind,
      title: def.title,
      detail: def.detail,
      target: def.target,
      progress: 0,
      completed: false,
      completedRound: null,
      reward: SECRET_MISSION_POINTS,
    };
  }
  return out;
}

export function emptyTrainStats(): NonNullable<AuthoritativeTrain['stats']> {
  return {
    bridgesCrossed: 0,
    boxesOpened: 0,
    edgesBuilt: 0,
    passesGiven: 0,
    landmarksVisited: [],
    quizCorrect: 0,
  };
}

export function missionProgress(train: AuthoritativeTrain): number {
  const m = train.secretMission;
  const st = train.stats;
  if (!m || !st) return 0;
  switch (m.kind) {
    case 'bridge':
      return st.bridgesCrossed;
    case 'box':
      return st.boxesOpened;
    case 'build':
      return st.edgesBuilt;
    case 'pass_give':
      return st.passesGiven;
    case 'landmark':
      return st.landmarksVisited.length;
    case 'quiz':
      return st.quizCorrect;
    default:
      return 0;
  }
}

/** 학생 폰 숨은 동전을 두드렸을 때 나오는 장난스러운 반응(동전은 한 번만) */
export const SECRET_TAP_REACTIONS = [
  '칙칙폭폭! 기관실이 간지럽대요.',
  '기관사 모자가 살짝 기울었어요.',
  '석탄 냄새가 나요… 아무 일도 없었어요.',
  '열차가 윙크했어요. 다른 사람한테는 비밀!',
  '경적이 작게 뿌- 하고 울렸어요.',
];
