// 턴제 배송 규칙 극장: 처음 보는 학생이 목표 → 한 턴의 순서 → 단계별 할 일 → 담당 → 직접 해 보기 차례로 배운다.
import React, { useState } from 'react';
import { ACCIDENTS, BARRIER_COST, BLOCK_POINTS, BREAK_COST, FORECASTS, TURN_ROUNDS, TURN_SECONDS } from '../../../games/junction/shared/relayTurns.js';
import { TRAIN_THEMES } from '../../../games/junction/shared/themes.js';
import { Counter, Pop, Spr, StageSvg, Tag, type TheaterScene } from '../rules-theater/RulesTheater.js';
import { Rail, Station, Train } from './ruleStage.js';
import { FlameIcon } from '../icons/GameIcons.js';
import './relay-rules.css';

type Pt = readonly [number, number];
type Cell = readonly [number, number];
const at = ([c, r]: Cell): Pt => [200 + c * 300, 250 + r * 230];
const same = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
// 가로 5역 · 세로 3역. 셋째와 넷째 역 사이로 강이 흐르고 다리는 위아래 두 곳이다. 둘째 줄에 호수가 있다.
const LAKE: Cell = [1, 1];
const START: Cell = [0, 2];
const NEAR: Cell = [2, 0];
const FAR: Cell = [4, 0];
const cells = [0, 1, 2].flatMap((r) => [0, 1, 2, 3, 4].map((c): Cell => [c, r]));
const rails = cells
  .flatMap(([c, r]): [Cell, Cell][] => [
    [[c, r], [c + 1, r]],
    [[c, r], [c, r + 1]],
  ])
  .filter(
    ([a, b]) =>
      b[0] < 5 && b[1] < 3 && !same(a, LAKE) && !same(b, LAKE) && !(a[0] === 2 && b[0] === 3 && a[1] === 1),
  );
const north: Cell[] = [START, [0, 1], [0, 0], [1, 0], NEAR, [3, 0], FAR];
const south: Cell[] = [START, [1, 2], [2, 2], [3, 2], [4, 2], [4, 1], FAR];
const northBridge: [Cell, Cell] = [NEAR, [3, 0]];
const marks: [Cell, Cell][] = [northBridge, [[0, 0], [1, 0]], [[1, 2], [2, 2]], [[3, 1], [4, 1]]];
const points = (path: Cell[]) => path.map(at);
const middle = ([a, b]: [Cell, Cell]): Pt => [(at(a)[0] + at(b)[0]) / 2, (at(a)[1] + at(b)[1]) / 2];

function Field({
  route,
  color = TRAIN_THEMES[0].color,
  warn = [],
  accident = [],
  taken,
}: {
  route?: Cell[];
  color?: string;
  warn?: [Cell, Cell][];
  accident?: [Cell, Cell][];
  /** 이미 배송된 먼 역. 절반 점수로 바뀐다. */
  taken?: boolean;
}) {
  return (
    <StageSvg>
      <path d="M950 150 C915 330 985 560 950 820" fill="none" stroke="#7cc4e4" strokeWidth={120} strokeLinecap="round" />
      <ellipse cx={at(LAKE)[0]} cy={at(LAKE)[1]} rx={125} ry={82} fill="#7cc4e4" stroke="#4d9cc0" strokeWidth={8} />
      {rails.map(([a, b], i) => (
        <Rail key={i} a={at(a)} b={at(b)} />
      ))}
      {route?.slice(1).map((p, i) => (
        <Rail key={'r' + i} a={at(route[i])} b={at(p)} color={color} glow />
      ))}
      {cells
        .filter((c) => !same(c, LAKE))
        .map((c) => (
          <Station key={c.join()} p={at(c)} />
        ))}
      {([[NEAR, 4], [FAR, taken ? 5 : 9]] as const).map(([c, n]) => (
        <g key={n + c.join()} transform={`translate(${at(c)[0]} ${at(c)[1] + 86})`}>
          <rect x={-72} y={-44} width={144} height={88} rx={24} fill={same(c, FAR) && taken ? '#9aebd7' : '#ffcc54'} stroke="#183c49" strokeWidth={7} />
          <text y={18} textAnchor="middle" fontSize={54} fontWeight={900} fill="#112f40">
            {n}점
          </text>
        </g>
      ))}
      {warn.map((w, i) => {
        const [x, y] = middle(w);
        const real = accident.includes(w);
        return (
          <g key={'w' + i} transform={`translate(${x} ${y})`}>
            <path d="M0 -56 L60 44 H-60 Z" fill={real ? '#e5482f' : '#ffc83d'} stroke="#3a2500" strokeWidth={8} strokeLinejoin="round" />
            <text y={32} textAnchor="middle" fontSize={60} fontWeight={900} fill={real ? '#fff' : '#3a2500'}>
              !
            </text>
          </g>
        );
      })}
    </StageSvg>
  );
}
function Wall({ x, y, show = true }: { x: number; y: number; show?: boolean }) {
  return (
    <Spr x={x} y={y} w={90} h={170} show={show} z={45} className="rr-wall">
      <i />
    </Spr>
  );
}
function Coal({ n, wall = 0, y = 850 }: { n: number; wall?: number; y?: number }) {
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <Spr
          key={i}
          x={800 + (i - (n - 1) / 2) * 105}
          y={y}
          w={84}
          h={70}
          className={'rr-coal' + (i >= n - wall ? ' is-wall' : '')}
        >
          {null}
        </Spr>
      ))}
    </>
  );
}

const STEPS = [
  ['회의', '갈 길 정하기'],
  ['채굴', '문제 풀어 석탄 모으기'],
  ['확정', '석탄 쓸 곳 정하기'],
  ['관람', '교실 화면에서 열차 보기'],
] as const;
const DUTIES = [
  ['지도', '목적지와 길을 그려요'],
  ['정찰', '상대를 보고 막을 선로를 골라요'],
  ['신호', '+2점 받는 ★길을 알려 줘요'],
  ['예보', '안전한 ⚠ 한 곳을 알려 줘요'],
] as const;
function Cards({ items, lit }: { items: readonly (readonly [string, string])[]; lit: (i: number) => boolean }) {
  return (
    <>
      {items.map(([name, job], i) => (
        <Spr
          key={name}
          x={440 + (i % 2) * 720}
          y={290 + Math.floor(i / 2) * 330}
          w={660}
          h={270}
          className={'rr-step' + (lit(i) ? ' is-lit' : '')}
        >
          <strong>{name}</strong>
          <span>{job}</span>
        </Spr>
      ))}
    </>
  );
}

type Practice = 'goal' | 'road' | 'north' | 'south' | 'near' | 'wall';
const RESULT: Record<Practice, string> = {
  goal: '석탄 6칸이 있어요. 어느 역으로 갈까요?',
  road: '두 길 모두 6칸이에요. 어느 다리로 건널까요?',
  north: '사고로 석탄을 다 썼어요. 도착하지 못해 0점이에요',
  south: '도착! 9점을 받았어요',
  near: '도착! 4점을 받고 석탄 2칸이 남았어요',
  wall: `02호가 부딪혔어요. 우리 석탄이 ${BREAK_COST}칸 늘었어요`,
};
/** 목적지 → 길 → 길막기를 직접 골라 보는 연습. 실제 경기 점수와 관계없다. */
function Practice() {
  const [now, go] = useState<Practice>('goal');
  const choices: Record<Practice, [string, Practice][]> = {
    goal: [['9점 역 · 6칸', 'road'], ['4점 역 · 4칸', 'near']],
    road: [['⚠ 북쪽 다리', 'north'], ['남쪽 다리', 'south']],
    north: [['다시 해 보기', 'goal']],
    south: [['다시 해 보기', 'goal']],
    near: [[`${BARRIER_COST}칸으로 길 막기`, 'wall'], ['다시 해 보기', 'goal']],
    wall: [['다시 해 보기', 'goal']],
  };
  const short = now === 'near' || now === 'wall';
  const path = now === 'south' ? south : short ? north.slice(0, 5) : north;
  const [wx, wy] = middle([[3, 2], [4, 2]]);
  return (
    <>
      <Field
        route={now === 'goal' || now === 'road' ? undefined : path}
        warn={[northBridge]}
        accident={now === 'north' ? [northBridge] : []}
      />
      <Train
        key={now === 'south' ? 's' : 'n'}
        path={points(path)}
        no={1}
        at={now === 'goal' || now === 'road' ? 0 : now === 'north' ? 4 : path.length - 1}
      />
      {now === 'wall' && <Train path={points([[2, 2], [3, 2], [4, 2]])} no={2} at={1.2} />}
      <Wall x={wx} y={wy} show={now === 'wall'} />
      <Tag x={800} y={100} size={50} tone={now === 'north' ? 'warn' : now === 'south' || short ? 'ok' : 'dark'}>
        {RESULT[now]}
      </Tag>
      {choices[now].map(([text, to], i, all) => (
        <Spr key={text} x={800 + (i - (all.length - 1) / 2) * 720} y={832} w={680} h={118} z={60}>
          <button type="button" className="rr-action rr-small" onClick={() => go(to)}>
            {text}
          </button>
        </Spr>
      ))}
    </>
  );
}
const [bridgeX, bridgeY] = middle(northBridge);
export const turnScenes: TheaterScene[] = [
  {
    id: 'goal',
    chip: '목표',
    title: '열차를 화물역에 보내 점수를 모아요',
    lines: [
      '우리 모둠은 열차 한 대를 함께 움직여요.',
      '숫자가 적힌 역에 도착하면 그 점수를 받아요.',
      '먼저 도착한 모둠은 점수를 모두 받아요. 늦게 온 모둠은 절반을 받아요.',
      `${TURN_ROUNDS}턴 뒤 총점이 가장 높은 모둠이 이겨요.`,
    ],
    render: (b) => (
      <>
        <Field route={b ? south : undefined} taken={b >= 2} />
        <Train path={points(south)} no={1} at={b ? 6 : 0} />
        <Train path={points([...south].reverse().slice(1, 3).reverse())} no={2} at={0} dim={b < 2} />
        <Pop show={b === 1} x={1330} y={120} size={64} tone="gold" text="01호 +9점" delay={0.9} />
        <Pop show={b === 2} x={1040} y={480} size={54} tone="info" text="02호는 늦어서 5점" delay={0.6} />
        <Pop show={b === 3} x={700} y={120} size={64} tone="gold" text={`${TURN_ROUNDS}턴 뒤 총점 1등이 우승`} />
      </>
    ),
  },
  {
    id: 'turn',
    chip: '한 턴',
    title: '한 턴은 네 단계예요',
    lines: ['회의에서 갈 길을 정해요. 채굴에서 문제를 풀어 석탄을 모아요.', '확정에서 석탄을 쓸 곳을 정해요. 관람에서 열차가 달려요.'],
    render: (b) => <Cards items={STEPS} lit={(i) => Math.floor(i / 2) === b} />,
  },
  {
    id: 'meet',
    chip: '회의',
    title: `회의 ${TURN_SECONDS.meet}초 · 목적지와 길을 정해요`,
    lines: [
      '두 역의 점수와 거리를 비교해서 한 곳을 골라요. 고른 역에서만 점수를 받아요.',
      '지도에서 역을 누르면 그 역을 거쳐 가요. 우리 길은 관람 때까지 비밀이에요.',
    ],
    render: (b) => (
      <>
        <Field route={b ? south : north} />
        <Train path={points(north)} no={1} at={0} />
        <Tag x={800} y={100} size={50}>
          {b ? '남쪽 역을 눌러 길을 바꿨어요' : '4점 역은 4칸, 9점 역은 6칸'}
        </Tag>
      </>
    ),
  },
  {
    id: 'map',
    chip: '지도',
    title: '지도에서 물과 ⚠를 살펴요',
    lines: [
      '강은 다리로만 건너요. 호수는 돌아가요.',
      `⚠는 사고가 날 수 있는 곳이에요. ${FORECASTS}곳 가운데 ${ACCIDENTS}곳에서 진짜 사고가 나요.`,
      `사고를 만난 열차는 석탄 ${BREAK_COST}칸을 더 내고 지나가요. 모자라면 그 앞에 멈춰요.`,
    ],
    render: (b) => (
      <>
        <Field route={b === 2 ? north : undefined} warn={b ? marks : []} accident={b === 2 ? [marks[0], marks[2]] : []} />
        <Train path={points(north)} no={1} at={b === 2 ? 4 : 0} />
        <Tag x={800} y={100} size={50} show={b < 2} tone={b ? 'warn' : 'dark'}>
          {b ? '어디가 진짜일까?' : '실제 지도에는 다리가 3곳'}
        </Tag>
        <Pop show={b === 2} x={bridgeX} y={bridgeY - 130} size={60} tone="loss" text={`−${BREAK_COST}칸`} delay={0.9} />
      </>
    ),
  },
  {
    id: 'mine',
    chip: '채굴',
    title: `채굴 ${TURN_SECONDS.mine}초 · 모두 함께 문제를 풀어요`,
    lines: ['석탄 1칸이면 열차가 한 칸 가요.', '문제를 푸는 동안 석탄이 조금씩 쌓여요. 맞히면 한꺼번에 더 쌓여요.'],
    render: (b) => (
      <>
        {[400, 800, 1200].map((x) => (
          <Spr key={x} x={x} y={310} w={300} h={230} className="rr-person">
            <FlameIcon size={130} />
          </Spr>
        ))}
        <Spr x={800} y={590} w={1200} h={130} className="rr-meter">
          <i style={{ width: b ? '100%' : '35%' }} />
          <strong>
            석탄 <Counter value={b ? 6 : 2} />칸
          </strong>
        </Spr>
        <Coal n={b ? 6 : 2} y={770} />
      </>
    ),
  },
  {
    id: 'commit',
    chip: '확정',
    title: `확정 ${TURN_SECONDS.commit}초 · 석탄을 쓸 곳을 정해요`,
    lines: [
      `석탄 ${BARRIER_COST}칸으로 선로 한 곳을 막을 수 있어요. 나머지 석탄은 이동에 써요.`,
      `부딪힌 상대는 ${BREAK_COST}칸을 내고 뚫어요. 그 ${BREAK_COST}칸은 막은 모둠이 받아요. 우리보다 점수가 높은 열차를 막으면 ${BLOCK_POINTS}점도 받아요.`,
    ],
    render: (b) => (
      <>
        <Field route={south} color={TRAIN_THEMES[1].color} />
        <Train path={points(south)} no={2} at={b ? 1.2 : 0} />
        <Wall x={middle(marks[2])[0]} y={middle(marks[2])[1]} />
        {b === 0 && <Coal n={6} wall={1} />}
        <Tag x={800} y={100} size={50} tone="warn">
          {b ? '01호가 막은 길' : '01호가 노란 석탄 1칸으로 막았어요'}
        </Tag>
        <Pop show={b === 1} x={650} y={560} size={56} tone="loss" text={`02호 −${BREAK_COST}칸`} delay={0.8} />
        <Pop show={b === 1} x={1180} y={600} size={56} tone="gold" text={`01호 석탄 +${BREAK_COST}칸`} delay={1.4} />
      </>
    ),
  },
  {
    id: 'watch',
    chip: '관람',
    title: '관람 · 고개를 들어 교실 화면을 봐요',
    lines: ['정한 길대로 열차가 저절로 달려요.', '석탄이 모자라면 멈춘 역에서 다음 턴을 시작해요. 남은 석탄도 가져가요.'],
    render: (b) => (
      <>
        <Field />
        <Train path={points(south)} no={1} at={b ? 6 : 3} />
        <Train path={points(north)} no={2} at={b ? 2 : 1} />
        <Pop show={b === 1} x={1330} y={120} size={60} tone="gold" text="01호 +9점" delay={1} />
        <Pop show={b === 1} x={420} y={130} size={50} tone="info" text="02호는 여기서 다시 출발" delay={1.3} />
      </>
    ),
  },
  {
    id: 'duty',
    chip: '담당',
    title: '담당마다 폰에 다른 정보가 보여요',
    lines: [
      '지도 담당은 길을 그려요. 정찰 담당은 막을 선로를 골라요.',
      '신호와 예보 담당은 정보를 말로 알려 줘요. 여섯 명이면 두 명이 신호를 함께 봐요. 담당은 매 턴 바뀌어요.',
    ],
    render: (b) => <Cards items={DUTIES} lit={(i) => Math.floor(i / 2) === b} />,
  },
  {
    id: 'try',
    chip: '연습',
    title: '직접 골라 보세요',
    lines: ['버튼을 눌러 결과를 비교해 보세요. 연습은 점수에 들어가지 않아요.'],
    interactive: true,
    render: () => <Practice />,
  },
];
const qa = [
  ['담당은 무엇이 달라요?', '지도 담당은 목적지와 동선을 정해요. 정찰 담당은 앞선 모둠의 석탄을 보고 막을 선로를 골라요. 신호 담당은 ★길과 지난 바리케이드를 봐요. 예보 담당은 사고가 나지 않는 ⚠ 한 곳을 알아요. 담당은 매 턴 한 자리씩 돌아요. 네 명 이하인 모둠은 신호 담당이 예보도 함께 맡아요. 여섯 명 이상이면 신호를 여러 명이 함께 봐요.'],
  ['⚠에서는 꼭 사고가 나요?', '아니요. 4곳 가운데 2곳에서만 사고가 나요. 공사, 낙석, 차량 고장은 이름만 다르고 효과는 같아요. 부딪힌 열차는 석탄 2칸을 내고 지나가요. 그 석탄은 아무도 받지 않아요. ⚠는 매 턴 새로 정해져요.'],
  ['강과 호수는 어떻게 지나가요?', '강은 다리 3곳으로만 건너요. 호수에는 선로가 없어서 돌아가야 해요. 강과 호수의 자리는 경기마다 바뀌어요. 동선은 물을 피해서 저절로 그려져요.'],
  ['동선은 어떻게 바꿔요?', '지도에서 역을 누르면 그 역을 거쳐 가요. 최대 3곳까지 고를 수 있어요. 다시 누르면 빠져요. 확정 시간이 끝날 때까지 바꿀 수 있어요.'],
  ['목적지에 못 가면요?', '석탄이 떨어진 역에 서요. 다음 회의에서 그 역부터 동선을 다시 정해요. 목적지를 다른 후보로 바꿔도 돼요.'],
  ['석탄은 누가 써요?', '모은 석탄을 캔 만큼 1칸씩 나눠 받아요. 길막기는 자기 석탄이 1칸 이상 있는 학생이 넣어요. 나머지는 모두 이동에 써요. 남은 석탄은 다음 턴으로 넘어가요.'],
  ['바리케이드는 어디에 놓아요?', '열차가 서 있는 역에 닿은 선로는 막을 수 없어요. 한 모둠이 한 턴에 한 곳만 막아요. 우리 바리케이드는 우리 열차를 막지 않아요. 한 번 뚫리거나 관람이 끝나면 사라져요.'],
  ['막기 점수는 언제 받아요?', '턴을 시작할 때 우리보다 점수가 높던 열차가 우리 바리케이드를 뚫으면 1점을 받아요. 석탄 2칸도 함께 받아요. 점수가 같거나 낮은 열차를 막으면 석탄만 받아요. 열차가 석탄이 모자라 멈추면 점수와 석탄을 받지 않아요. 첫 턴에는 모두 0점이라 막기 점수가 없어요.'],
  ['같은 때 부딪히면요?', '같은 박자에 부딪힌 열차는 모두 2칸을 내요. 뚫린 뒤에 온 열차는 그냥 지나가요. 석탄이 2칸보다 적으면 그 앞에 멈춰요.'],
  ['★길은 무엇이에요?', '우리보다 점수가 높은 모둠이 지난 턴 마지막에 지난 선로예요. 그 선로를 지나면 다음 배송에 2점을 더해요. 선생님이 추격 지원을 켰을 때만 나와요.'],
  ['추격 지원은 얼마예요?', '채굴을 시작할 때 1등과 5점 넘게 벌어지면 석탄 1칸을 받아요. 차이가 그보다 작으면 1점마다 석탄 0.2칸이에요.'],
  ['화물 점수는 언제 바뀌어요?', '역마다 가장 먼저 도착한 모둠이 적힌 점수를 모두 받아요. 같은 박자에 도착하면 모두 전부 받아요. 그 뒤에 온 모둠은 절반을 받아요. 3턴에 모든 역의 점수를 새로 섞고, 먼저 도착할 기회도 다시 열려요.'],
];
export function TurnFaq() {
  return (
    <div className="rr-faq">
      {qa.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
