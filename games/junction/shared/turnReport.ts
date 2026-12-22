// 결과표에 싣는 학생별 장점. 경기 중 쌓은 기록에서만 고르고, 모든 학생에게 하나 이상 준다.
// 순위표가 아니다. 낮은 기록(틀린 수, 낮은 정답률)은 화면에 보내지 않는다.

/** 경기 동안 학생 한 명에게 쌓이는 기록 */
export interface StudentRecord {
  /** 턴마다 [답한 문제, 맞힌 문제] */
  quiz: [number, number][];
  /** 맞힌 어려운 문제 */
  hard: number;
  streak: number;
  bestStreak: number;
  /** 정답으로 채굴한 횟수 */
  dug: number;
  /** 고른 길로 끝낸 배송 */
  guided: number;
  /** 고른 선로에서 막아 세운 열차 */
  blocked: number;
  /** 세워진 바리케이드에 넣은 석탄(칸) */
  paid: number;
  /** 신호 담당일 때 모둠이 ★길을 지난 횟수 */
  stars: number;
}
export const emptyRecord = (): StudentRecord => ({
  quiz: [],
  hard: 0,
  streak: 0,
  bestStreak: 0,
  dug: 0,
  guided: 0,
  blocked: 0,
  paid: 0,
  stars: 0,
});

export type StrengthId =
  | 'guide'
  | 'block'
  | 'star'
  | 'sharp'
  | 'hard'
  | 'streak'
  | 'grow'
  | 'dig'
  | 'pay'
  | 'steady'
  | 'crew';
export interface Strength {
  id: StrengthId;
  title: string;
  /** 근거가 되는 기록 */
  proof: string;
  /** 이 기록이 학급에서 가장 높다 */
  best: boolean;
}
export interface StudentCard {
  name: string;
  strength: Strength;
}

interface Kind {
  id: StrengthId;
  title: string;
  /** 자격이 없으면 0 */
  value: (r: StudentRecord) => number;
  proof: (r: StudentRecord) => string;
  /** 여러 장점이 비슷할 때 먼저 고르는 정도 */
  weight: number;
}
const answered = (r: StudentRecord, from = 0, to = r.quiz.length) =>
  r.quiz.slice(from, to).reduce((a, q) => a + (q?.[0] ?? 0), 0);
const correct = (r: StudentRecord, from = 0, to = r.quiz.length) =>
  r.quiz.slice(from, to).reduce((a, q) => a + (q?.[1] ?? 0), 0);
const rate = (r: StudentRecord, from?: number, to?: number) =>
  answered(r, from, to) ? Math.round((100 * correct(r, from, to)) / answered(r, from, to)) : 0;
/** 앞 절반보다 뒤 절반에 오른 정답률(%p). 양쪽에서 3문제 이상 풀어야 센다. */
function growth(r: StudentRecord) {
  const half = Math.floor(r.quiz.length / 2);
  if (answered(r, 0, half) < 3 || answered(r, half) < 3) return 0;
  const up = rate(r, half) - rate(r, 0, half);
  return up >= 15 ? up : 0;
}
const KINDS: Kind[] = [
  { id: 'guide', title: '믿음직한 길잡이', weight: 1, value: (r) => r.guided, proof: (r) => `고른 길로 배송 ${r.guided}번` },
  { id: 'block', title: '길목 전략가', weight: 1, value: (r) => r.blocked, proof: (r) => `길목에서 ${r.blocked}번 막음` },
  { id: 'star', title: '별길 신호수', weight: 0.95, value: (r) => r.stars, proof: (r) => `신호로 ★길 ${r.stars}번 통과` },
  {
    id: 'sharp',
    title: '정확한 해결사',
    weight: 1,
    value: (r) => (answered(r) >= 4 && rate(r) >= 70 ? rate(r) : 0),
    proof: (r) => `정답률 ${rate(r)}%`,
  },
  { id: 'hard', title: '고난도 해결사', weight: 0.95, value: (r) => (r.hard >= 2 ? r.hard : 0), proof: (r) => `어려운 문제 ${r.hard}개` },
  { id: 'streak', title: '놀라운 집중력', weight: 0.95, value: (r) => (r.bestStreak >= 3 ? r.bestStreak : 0), proof: (r) => `${r.bestStreak}문제 연속 정답` },
  { id: 'grow', title: '성장하는 승무원', weight: 1, value: growth, proof: (r) => `정답률 ${growth(r)}%p 상승` },
  { id: 'dig', title: '든든한 광부', weight: 0.9, value: (r) => r.dug, proof: (r) => `정답으로 ${r.dug}번 채굴` },
  { id: 'pay', title: '통 큰 승무원', weight: 0.9, value: (r) => r.paid, proof: (r) => `길막기에 석탄 ${r.paid}칸` },
  { id: 'steady', title: '끈기 있는 도전자', weight: 0.8, value: answered, proof: (r) => `문제 ${answered(r)}개 도전` },
];
const CREW: Strength = { id: 'crew', title: '함께한 승무원', proof: '모둠과 함께 운행', best: false };

export interface ReportSeat {
  id: string;
  team: string;
  record: StudentRecord;
  /** 봇은 학생이 있는 경기에서 학급 최고를 가져가지 않는다 */
  bot: boolean;
}
/**
 * 학생마다 어울리는 순서로 장점을 늘어놓는다. 첫 장점이 결과표에 실린다.
 * 학급에서 앞선 정도로 고르되, 같은 모둠에서는 되도록 다른 장점이 나오게 한다.
 */
export function pickStrengths(seats: ReportSeat[], count = 3): Record<string, Strength[]> {
  const people = seats.some((s) => !s.bot) ? seats.filter((s) => !s.bot) : seats;
  const lists = seats.map((seat) => {
    const found = KINDS.flatMap((k) => {
      const v = k.value(seat.record);
      if (v <= 0) return [];
      const others = people.filter((p) => p !== seat).map((p) => k.value(p.record));
      const below = others.length ? others.filter((o) => o < v).length / others.length : 1;
      // 여럿이 나눠 가진 1등은 '학급 최고'라고 부르지 않는다.
      const best = others.length > 0 && people.includes(seat) && others.every((o) => o < v);
      return [{ fit: (below + (best ? 0.15 : 0)) * k.weight, s: { id: k.id, title: k.title, proof: k.proof(seat.record), best } }];
    });
    return { seat, found };
  });
  const used = new Map<string, number>();
  const out: Record<string, Strength[]> = {};
  // 고를 것이 적은 학생부터 정해야 모둠 안에서 덜 겹친다.
  for (const { seat, found } of [...lists].sort((a, b) => a.found.length - b.found.length)) {
    const cost = (id: string) => 0.4 * (used.get(`${seat.team}:${id}`) ?? 0);
    const picks = found
      .sort((a, b) => Number(b.s.best) - Number(a.s.best) || b.fit - cost(b.s.id) - (a.fit - cost(a.s.id)))
      .map((x) => x.s);
    if (!picks.length) picks.push(CREW);
    const key = `${seat.team}:${picks[0].id}`;
    used.set(key, (used.get(key) ?? 0) + 1);
    out[seat.id] = picks.slice(0, count);
  }
  return out;
}
