// 턴제 배송: 회의 → 채굴 → 확정 → 관람. 화면과 엔진이 같은 수치를 쓴다.
import { bestPath } from './relayMap.js';
import { getAdjacentEdges, getOtherStation } from './maps.js';
import type { Strength, StudentCard } from './turnReport.js';
import type { JunctionMapState, MapPresetId } from './types.js';

export type TurnStage = 'meet' | 'mine' | 'commit' | 'watch';
export const TURN_STAGES: readonly TurnStage[] = ['meet', 'mine', 'commit', 'watch'];
export const isTurnStage = (stage: string): stage is TurnStage =>
  (TURN_STAGES as readonly string[]).includes(stage);

export const TURN_ROUNDS = 5;
export const TURN_SECONDS = { meet: 30, mine: 40, commit: 40 } as const;
/** 관람 시작 때 모든 동선과 바리케이드를 먼저 보여 주는 시간 */
export const REVEAL_SECONDS = 4;
/** 마지막 장면이 끝난 뒤 모둠별 결과를 보는 시간 */
export const SETTLE_SECONDS = 8;
/**
 * 관람은 한 모둠씩 보여 준다. 장면 하나 = 소개 → 이동 → 결과(초).
 * 모둠이 많으면 관람이 길어지지 않도록 빠르게 돌린다.
 */
export const actPace = (teams: number) =>
  teams <= 5
    ? { intro: 2, move: 0.6, crash: 1.6, outro: 3 }
    : { intro: 1, move: 0.35, crash: 1, outro: 2 };
/**
 * 첫 턴은 석탄이 모자라 도착하는 열차가 거의 없다. 같은 장면이 되풀이되지 않게 모든 열차가 함께 달린다.
 * 부딪힌 곳만 하나씩 crash초 동안 비춘다. 부딪힌 곳이 많으면 run초 안에 끝나도록 crash를 줄인다.
 */
export const RACE_PACE = { intro: 2, move: 0.9, crash: 2.6, minCrash: 1.4, outro: 5, run: 21 } as const;

/** 석탄 1칸 = 100 E */
export const COAL = 100;
/**
 * 모둠 전체가 초마다 캐는 양과 정답 하나의 보너스. 접속한 인원으로 나눈다.
 * 8×8은 배송 거리가 3분의 2라서 채굴량도 그만큼 낮춘다. 많이 캐면 석탄이 남아돌아
 * 이동과 길막기 사이의 고민이 사라진다. 수치는 scripts/relay-turns.ts로 맞췄다.
 */
export const mineYield = (rows: number) => (rows >= 10 ? { rate: 8, bonus: 100 } : { rate: 5, bonus: 70 });
export const BARRIER_COST = 1;
/** 바리케이드를 뚫는 값. 그대로 놓은 모둠이 받는다. */
export const BREAK_COST = 2;
/** 턴을 시작할 때 나보다 점수가 높던 열차가 내 바리케이드를 뚫으면 받는 점수. 뒤처진 모둠이 끝까지 따라갈 길을 남긴다. */
export const BLOCK_POINTS = 1;
/** 배송역 여덟 곳에 섞어 놓는 화물 점수. 수치는 scripts/relay-turns.ts로 비교했다. */
export const CARGO = [3, 4, 5, 6, 6, 7, 8, 9] as const;
/** 회의 때 ⚠로 예고하는 선로 수와 관람 때 실제로 사고가 나는 수 */
export const FORECASTS = 4;
export const ACCIDENTS = 2;
export type HazardKind = 'works' | 'rocks' | 'breakdown';
export const HAZARDS: Record<HazardKind, string> = { works: '공사', rocks: '낙석', breakdown: '차량 고장' };
export interface Forecast {
  edge: string;
  kind: HazardKind;
}
/** 먼저 온 모둠은 화물 점수를 모두 받고 나중에 온 모둠은 절반(올림)을 받는다. 예전 저장 경기는 5점과 3점이다. */
export const cargoPoints = (cargo: Record<string, number> | undefined, station: string, first: boolean) => {
  const full = cargo?.[station] ?? 5;
  return first ? full : Math.ceil(full / 2);
};
export const MAX_VIAS = 3;
const MAX_ROUTE = 30;

export const wholeCoal = (energy: number) => Math.max(0, Math.floor(energy / COAL + 1e-9));
/** 이 턴이 시작될 때 모든 역의 선착 기회가 다시 열린다. */
export const reopenRound = (totalRounds: number) => Math.floor(totalRounds / 2) + 1;

const RINGS: Record<MapPresetId, string> = {
  '8x8': 'B2 D2 F2 F4 F6 D6 B6 B4',
  '10x10': 'B2 E2 H2 H5 H8 E8 B8 B5',
};
export function turnRing(map: JunctionMapState, size: MapPresetId) {
  return RINGS[size].split(' ').map(
    (code) => Object.values(map.stations).find((s) => s.code === code)!.id,
  );
}
/**
 * 다음 배송 후보 두 곳. 고리에서 양쪽으로 세 번째 역이라 가는 길이 반드시 꺾인다. 거리는 물길에 따라 다르다.
 * 출발역처럼 고리 밖이면 가장 가까운 모서리 역을 기준으로 삼는다.
 */
export function turnGoals(map: JunctionMapState, ring: string[], at: string) {
  let i = ring.indexOf(at);
  if (i < 0) {
    const near = (k: number) => bestPath(map, at, [ring[k]]).length;
    i = [0, 2, 4, 6].reduce((a, b) => (near(b) < near(a) ? b : a));
  }
  return [ring[(i + 3) % 8], ring[(i + 5) % 8]];
}

function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((x, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [x, ...rest]),
  );
}
/**
 * 들를 역을 모두 지나 목적지까지 가는 가장 짧은 동선. 누른 순서는 상관없다.
 * 같은 선로를 두 번 지나야만 하거나 너무 길면 null.
 */
export function planRoute(map: JunctionMapState, from: string, vias: string[], to: string) {
  const goalRails = getAdjacentEdges(map, to).map((e) => e.id);
  let best: string[] | null = null;
  for (const order of permutations(vias)) {
    const route: string[] = [];
    let at = from;
    for (const stop of [...order, to]) {
      if (stop === at) continue;
      const blocked = stop === to ? route : [...route, ...goalRails];
      const leg = bestPath(map, at, [stop], blocked);
      if (!leg.length) {
        at = '';
        break;
      }
      route.push(...leg);
      at = stop;
    }
    // 중간에 목적지를 지나면 거기서 배송이 끝나므로 그 뒤는 동선이 아니다.
    if (at !== to || !route.length || stationsOn(map, from, route).slice(1, -1).includes(to)) continue;
    if (route.length <= MAX_ROUTE && (!best || route.length < best.length)) best = route;
  }
  return best;
}
/** 동선이 지나는 역. 출발역을 포함한다. */
export function stationsOn(map: JunctionMapState, from: string, route: string[]) {
  const stops = [from];
  for (const id of route) stops.push(getOtherStation(map.edges[id], stops[stops.length - 1]));
  return stops;
}
/** 열차가 서 있는 역에 닿은 선로에는 놓을 수 없다. 막힌 모둠에게도 돌아갈 기회를 남긴다. */
export function barrierBlockReason(map: JunctionMapState, edge: string, trainStations: string[]) {
  const rail = map.edges[edge];
  if (!rail) return '선로를 다시 골라 주세요.';
  if (trainStations.includes(rail.from) || trainStations.includes(rail.to))
    return '열차가 서 있는 역 바로 옆은 막을 수 없어요.';
  return null;
}
export function barrierRails(map: JunctionMapState, trainStations: string[]) {
  return Object.keys(map.edges).filter((id) => !barrierBlockReason(map, id, trainStations));
}
/** 석탄을 캔 비율대로 1칸씩 나눈다. 남는 칸은 나머지가 큰 사람부터 받는다. */
export function dealCoal(total: number, dug: Record<string, number>) {
  const people = Object.keys(dug);
  if (!people.length) return {};
  const sum = people.reduce((a, p) => a + dug[p], 0);
  const exact = people.map((p) => ({ p, x: sum ? (total * dug[p]) / sum : total / people.length }));
  const out = Object.fromEntries(exact.map(({ p, x }) => [p, Math.floor(x + 1e-9)]));
  let left = total - Object.values(out).reduce((a, b) => a + b, 0);
  for (const { p } of exact.sort((a, b) => (b.x - out[b.p]) - (a.x - out[a.p]))) {
    if (left-- <= 0) break;
    out[p]++;
  }
  return out;
}
/** 두 역이 이웃인지 확인할 때 쓰는 선로 */
export const railBetween = (map: JunctionMapState, a: string, b: string) =>
  getAdjacentEdges(map, a).find((e) => getOtherStation(e, a) === b)?.id;

/** 관람 중 한 박자에 일어난 일 */
export type TurnEvent =
  | { team: string; kind: 'deliver'; station: string; points: number; first: boolean; star: boolean }
  /** hazard가 있으면 사고 때문이다. 그때 owners가 비면 석탄을 받는 모둠이 없다. */
  | { team: string; kind: 'break' | 'stop'; edge: string; owners: string[]; hazard?: HazardKind; /** 막기 점수를 받는 모둠 */ scorers?: string[] };

export interface TurnBarrierPublic {
  edge: string;
  /** 막은 모둠. 사고만 난 선로는 비어 있다. */
  teams: string[];
  hazard?: HazardKind;
  /** 이번 관람에서 여기에 막힌 모둠 */
  hits: string[];
  /** 뚫린 박자. 그 뒤에 오는 열차는 그냥 지나간다. */
  brokenAt?: number;
  /** 이 바리케이드 때문에 놓친 점수(모둠별). 막힌 장면이 나온 뒤에 채운다. */
  lost?: Record<string, number>;
}
/**
 * 장면 속 한 동작. at은 장면이 시작된 뒤 지난 초다.
 * 새 방해 요소는 kind를 하나 더하고 turns.ts의 writeActs·perform과 화면에 같은 종류를 더한다.
 */
export type ActStep = { at: number; dur: number } & (
  | { kind: 'move'; edge: string; /** 앞서 이 길을 뚫어 준 모둠 */ cleared?: string[] }
  | { kind: 'break' | 'stop'; edge: string; owners: string[]; hazard?: HazardKind; /** 막기 점수를 받는 모둠 */ scorers?: string[]; /** 이 바리케이드가 없었다면 더 얻었을 점수 */ lost: number }
  | { kind: 'deliver'; station: string; points: number; first: boolean; star: boolean }
);
/** 한 모둠의 관람 장면 */
export interface TurnAct {
  team: string;
  from: string;
  goal?: string;
  /** 관람 시작부터 잰 초 */
  start: number;
  len: number;
  /** 출발할 때 석탄 칸과 목적지까지 칸 수 */
  fuel: number;
  distance: number;
  steps: ActStep[];
}
export interface TurnPublic {
  coalUnit: number;
  /** 관람에서 동선을 먼저 보여 주는 중 */
  reveal: boolean;
  /** 관람이 시작된 뒤 지난 초 */
  clock: number;
  /** 관람 장면 순서(모둠). 관람 때만 있다. */
  order: string[];
  /** 지금 보여 주는 모둠의 장면. 동선 공개와 마무리 때는 null */
  act: TurnAct | null;
  /** 채굴 중에 학급이 맞힌 문제 수. 모둠별 수는 보내지 않는다. */
  solved: number | null;
  /** 첫 턴의 함께 달리는 장면. 출발한 뒤부터 관람이 끝날 때까지 있고, 모든 모둠의 start와 len이 같다. */
  race: TurnAct[] | null;
  /** 이번 관람에서 기적을 울린 학생. 울린 순서대로 있다. */
  whistles: { team: string; name: string }[];
  /** 모든 장면이 끝난 뒤의 예측 결과. best가 비면 움직인 열차가 없다. */
  verdict: { best: string[]; far: number; picks: number; hits: number } | null;
  reopen: number;
  /** 배송역마다 적힌 화물 점수 */
  cargo?: Record<string, number>;
  /** 이번 턴 사고 예보. 이 가운데 일부에서만 진짜 사고가 난다. */
  forecasts?: Forecast[];
  barriers: TurnBarrierPublic[];
  /** 지난 턴 바리케이드. 회의·확정에서 되짚어 본다. */
  lastBarriers: TurnBarrierPublic[];
  /** 방금 한 박자에 일어난 일 */
  events: TurnEvent[];
  /** 이번 관람 전체 기록 */
  log: TurnEvent[];
  teams: {
    id: string;
    destination?: string;
    planned: boolean;
    ready: number;
    members: number;
    /** 관람 때만 공개하는 동선 전체 */
    route: string[];
    /** 동선에서 이미 지난 칸 수 */
    done: number;
    /** 이번 관람에서 이동에 쓰는 칸 수. 관람 때만 공개한다. */
    fuel: number | null;
    halted: boolean;
    /** 경기가 끝난 뒤 남은 석탄(동점 가르기) */
    coal: number | null;
    /** 경기가 끝난 뒤에만 보낸다. 학생 이름과 대표 장점 */
    crew: StudentCard[];
  }[];
}
export interface TurnRival {
  id: string;
  coal: number;
  destination?: string;
  distance: number;
  lastRoute: string[];
}
export interface TurnPrivate {
  /** 이번 턴 내 담당 */
  map: boolean;
  scout: boolean;
  signal: boolean;
  forecast?: boolean;
  duties: {
    name: string;
    me: boolean;
    map: boolean;
    scout: boolean;
    signal: boolean;
    forecast?: boolean;
    ready: boolean;
  }[];
  route: string[];
  vias: string[];
  /** 정찰 담당에게만 보인다 */
  rivals: TurnRival[];
  /** 신호 담당에게만 보인다 */
  stars: string[];
  /** 예보 담당에게만 보인다. 사고가 나지 않는 ⚠ 한 곳 */
  safe?: string;
  barrier: string | null;
  payer: string | null;
  paidByMe: boolean;
  /** 확정 때 나눠 받은 내 석탄 칸 */
  lumps: number;
  dug: number;
  coal: number;
  ready: boolean;
  /** 경기가 끝난 뒤 내 장점. 첫 번째가 결과표에 실린다. */
  strengths: Strength[];
  assist: number;
  /** 이번 턴에 가장 멀리 갈 열차로 고른 모둠 */
  guess: string | null;
  guessOpen: boolean;
  /** 우리 장면이면 기적을 한 번 울릴 수 있다 */
  whistle: 'ready' | 'blown' | null;
}
