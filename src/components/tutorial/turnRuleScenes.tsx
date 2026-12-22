// 턴제 배송 규칙 극장: 회의 → 채굴 → 확정 → 관람을 한 장면씩, 마지막은 직접 고르는 연습.
import React, { useState } from 'react';
import { Counter, Pop, Spr, StageSvg, Tag, type TheaterScene } from '../rules-theater/RulesTheater.js';
import { Rail, Station, Train } from './junctionRuleScenes.js';
import { FlameIcon } from '../icons/GameIcons.js';
import './relay-rules.css';

type Pt = readonly [number, number];
// 위로 꺾인 길과 아래로 꺾인 길. 길이는 같다.
const upper: Pt[] = [
  [260, 640],
  [260, 330],
  [620, 330],
  [980, 330],
  [1340, 330],
];
const lower: Pt[] = [
  [260, 640],
  [620, 640],
  [980, 640],
  [1340, 640],
  [1340, 330],
];
const spurs: [Pt, Pt][] = [
  [upper[2], lower[1]],
  [upper[3], lower[2]],
];
function Field({ route, color = '#d1332e' }: { route?: Pt[]; color?: string }) {
  return (
    <StageSvg>
      {[upper, lower].flatMap((line, k) =>
        line.slice(1).map((p, i) => <Rail key={k + '-' + i} a={line[i]} b={p} kind="public" />),
      )}
      {spurs.map(([a, b], i) => (
        <Rail key={'s' + i} a={a} b={b} kind="public" />
      ))}
      {route?.slice(1).map((p, i) => (
        <Rail key={'r' + i} a={route[i]} b={p} kind="private" color={color} glow />
      ))}
      {[...upper, ...lower.slice(1, 4)].map((p, i) => (
        <Station key={i} p={p} big tone={i === 4 ? 'dest' : undefined} />
      ))}
    </StageSvg>
  );
}
function Wall({ x, y, show = true, broken = false }: { x: number; y: number; show?: boolean; broken?: boolean }) {
  return (
    <Spr x={x} y={y} w={90} h={170} show={show} rot={broken ? 70 : 0} z={45} className="rr-wall">
      <i />
    </Spr>
  );
}
function Coal({ n, wall = 0, y = 800 }: { n: number; wall?: number; y?: number }) {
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
function Practice() {
  const [pick, setPick] = useState<'move' | 'wall' | null>(null);
  const button = (x: number, text: string, value: 'move' | 'wall' | null) => (
    <Spr x={x} y={800} w={700} h={150}>
      <button type="button" className="rr-action rr-small" onClick={() => setPick(value)}>
        {text}
      </button>
    </Spr>
  );
  return (
    <>
      <Field route={upper} />
      <Train path={upper} no={1} at={pick === 'move' ? 4 : pick === 'wall' ? 3 : 0} />
      <Wall x={800} y={640} show={pick === 'wall'} />
      <Tag x={800} y={110} size={52}>
        석탄 4칸 · 도착역까지 4칸
      </Tag>
      {pick === null ? (
        <>
          {button(430, '4칸 모두 이동', 'move')}
          {button(1170, '이동 3칸 + 길막기 1칸', 'wall')}
        </>
      ) : (
        <>
          <Pop
            x={800}
            y={490}
            size={48}
            tone={pick === 'move' ? 'gold' : 'info'}
            text={pick === 'move' ? '도착! +5점' : '한 칸 앞에서 멈춰요. 대신 상대 길을 막았어요'}
            delay={0.9}
          />
          {button(800, '다시 골라 보기', null)}
        </>
      )}
    </>
  );
}
export const turnScenes: TheaterScene[] = [
  {
    id: 'meet',
    chip: '회의',
    title: '목적지를 고르고 동선을 그려요',
    lines: [
      '거리가 같은 두 역 가운데 한 곳을 골라요. 목적지는 모두에게 보여요.',
      '같은 목적지라도 길은 여러 개예요. 우리 동선은 비밀이에요.',
    ],
    render: (b) => (
      <>
        <Field route={b ? lower : upper} />
        <Train path={upper} no={1} at={0} />
        <Tag x={1340} y={190} size={50} tone="ok">
          선착 5점 · 이후 3점
        </Tag>
        <Tag x={800} y={110} size={52}>
          {b ? '아래로 갈까, 위로 갈까?' : '회의 30초'}
        </Tag>
      </>
    ),
  },
  {
    id: 'mine',
    chip: '채굴',
    title: '모두 함께 퀴즈를 풀어 석탄을 캐요',
    lines: ['운전수는 따로 없어요. 모둠 모두가 40초 동안 문제를 풀어요.', '석탄 1칸이면 열차가 한 칸 가요. 문제를 맞히면 석탄이 더 빨리 쌓여요.'],
    render: (b) => (
      <>
        {[400, 800, 1200].map((x) => (
          <Spr key={x} x={x} y={330} w={300} h={230} className="rr-person">
            <FlameIcon size={130} />
          </Spr>
        ))}
        <Spr x={800} y={620} w={1200} h={130} className="rr-meter">
          <i style={{ width: b ? '100%' : '45%' }} />
          <strong>
            석탄 <Counter value={b ? 5 : 2} />칸
          </strong>
        </Spr>
        <Coal n={b ? 5 : 2} />
      </>
    ),
  },
  {
    id: 'commit',
    chip: '확정',
    title: '이동에 다 쓸지, 길을 막을지 정해요',
    lines: ['석탄 1칸으로 선로 한 곳에 바리케이드를 놓아요.', '부딪힌 열차는 2칸을 내고 뚫어요. 그 2칸은 막은 모둠이 받아요.'],
    render: (b) => (
      <>
        <Field route={upper} color="#1f5fbf" />
        <Train path={upper} no={2} at={b ? 1.75 : 0} />
        <Wall x={800} y={330} show />
        {b === 0 && <Coal n={5} wall={1} />}
        <Tag x={800} y={110} size={52} tone="warn">
          01호가 막은 길
        </Tag>
        <Pop show={b === 1} x={620} y={500} size={54} tone="loss" text="02호 −2칸" delay={0.8} />
        <Pop show={b === 1} x={1080} y={790} size={54} tone="gold" text="01호 석탄 +2칸" delay={1.4} />
      </>
    ),
  },
  {
    id: 'watch',
    chip: '관람',
    title: '전광판에서 모든 열차가 동시에 달려요',
    lines: ['한 박자에 한 칸씩 가요. 도착하지 못하면 그 자리에서 다시 회의해요.', '5턴 뒤 총점이 가장 높은 모둠이 이겨요. 같으면 남은 석탄으로 가려요.'],
    render: (b) => (
      <>
        <Field />
        <Train path={upper} no={1} at={b ? 4 : 2} />
        <Train path={lower} no={2} at={b ? 3 : 1.5} />
        <Tag x={800} y={110} size={52}>
          회의 → 채굴 → 확정 → 관람 × 5턴
        </Tag>
        <Pop show={b === 1} x={1100} y={220} size={58} tone="gold" text="01호 +5점" delay={1} />
        <Pop show={b === 1} x={1100} y={790} size={50} tone="info" text="02호는 여기서 다시 회의" delay={1.3} />
      </>
    ),
  },
  {
    id: 'try',
    chip: '연습',
    title: '연습 · 석탄 4칸을 어디에 쓸까요?',
    lines: ['버튼을 눌러 결과를 비교해 보세요. 연습은 점수에 들어가지 않아요.'],
    interactive: true,
    render: () => <Practice />,
  },
];
const qa = [
  ['담당은 무엇이 달라요?', '지도 담당은 목적지와 동선을 정해요. 정찰 담당은 앞선 모둠의 석탄을 보고 막을 선로를 골라요. 신호 담당은 ★길과 지난 바리케이드를 봐요. 담당은 매 턴 한 자리씩 돌아요. 두 명인 모둠은 한 명이 정찰과 신호를 함께 맡아요.'],
  ['동선은 어떻게 바꿔요?', '지도에서 역을 누르면 그 역을 거쳐 가요. 최대 3곳까지 고를 수 있어요. 다시 누르면 빠져요. 확정 시간이 끝날 때까지 바꿀 수 있어요.'],
  ['목적지에 못 가면요?', '석탄이 떨어진 역에 서요. 다음 회의에서 그 역부터 동선을 다시 정해요. 목적지를 다른 후보로 바꿔도 돼요.'],
  ['석탄은 누가 써요?', '모은 석탄을 캔 만큼 1칸씩 나눠 받아요. 길막기는 자기 석탄이 1칸 이상 있는 학생이 넣어요. 나머지는 모두 이동에 써요. 남은 석탄은 다음 턴으로 넘어가요.'],
  ['바리케이드는 어디에 놓아요?', '열차가 서 있는 역에 닿은 선로는 막을 수 없어요. 한 모둠이 한 턴에 한 곳만 막아요. 우리 바리케이드는 우리 열차를 막지 않아요. 한 번 뚫리거나 관람이 끝나면 사라져요.'],
  ['같은 때 부딪히면요?', '같은 박자에 부딪힌 열차는 모두 2칸을 내요. 뚫린 뒤에 온 열차는 그냥 지나가요. 석탄이 2칸보다 적으면 그 앞에 멈춰요.'],
  ['★길은 무엇이에요?', '우리보다 점수가 높은 모둠이 지난 턴 마지막에 지난 선로예요. 그 선로를 지나면 다음 배송에 2점을 더해요. 선생님이 추격 지원을 켰을 때만 나와요.'],
  ['추격 지원은 얼마예요?', '채굴을 시작할 때 1등과 5점 넘게 벌어지면 석탄 1칸을 받아요. 차이가 그보다 작으면 1점마다 석탄 0.2칸이에요.'],
  ['선착 5점은 한 번뿐이에요?', '역마다 가장 먼저 도착한 모둠이 5점을 받아요. 같은 박자에 도착하면 모두 5점이에요. 3턴에 모든 역의 선착 기회가 다시 열려요.'],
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
