import React, { useEffect, useState } from 'react';
import { Counter, Pop, Spr, StageSvg, Tag, type TheaterScene } from '../rules-theater/RulesTheater.js';
import { Rail, Station, Train } from './junctionRuleScenes.js';
import { FlameIcon, DriverCapIcon } from '../icons/GameIcons.js';
import './relay-rules.css';
type Pt = readonly [number, number];
const line: Pt[] = [
  [230, 510],
  [610, 510],
  [990, 510],
  [1370, 510],
];
function Track() {
  return (
    <StageSvg>
      {line.slice(1).map((p, i) => (
        <Rail key={i} a={line[i]} b={p} kind="public" />
      ))}
      {line.map((p, i) => (
        <Station key={i} p={p} big tone={i === 3 ? 'dest' : undefined} />
      ))}
    </StageSvg>
  );
}
function WorkRing({ p, show }: { p: Pt; show: boolean }) {
  return (
    <StageSvg z={40}>
      <circle
        className={'rr-work-ring' + (show ? '' : ' is-hidden')}
        cx={p[0]}
        cy={p[1]}
        r={112}
      />
    </StageSvg>
  );
}
function WorksScene() {
  const [at, setAt] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => setAt(3), 500);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <>
      <Track />
      <WorkRing p={line[3]} show />
      <Train path={line} no={1} at={at} />
      <Tag x={800} y={115} size={58}>
        선생님이 켜면 쓰는 규칙
      </Tag>
      <Tag x={1255} y={265} size={50} tone="warn">
        🚧 D5 · 02호 공사
      </Tag>
      <Tag x={800} y={805} size={50} tone="light">
        공사비 60 E · 1등 모둠은 90 E
      </Tag>
      <Pop x={660} y={300} size={58} tone="gold" text="01호 배송 +5점" delay={1.4} />
      <Pop x={800} y={670} size={56} tone="loss" text="통행료 −1점 → 02호 +1점" delay={2.35} />
    </>
  );
}
function Art({ x, y, name, w = 280 }: { x: number; y: number; name: string; w?: number }) {
  return (
    <Spr x={x} y={y} w={w} h={w}>
      <img alt="" src={'./assets/png/' + name + '.png'} />
    </Spr>
  );
}
function Roles() {
  return (
    <>
      {[false, true].map((driver, i) => (
        <Spr
          key={i}
          x={driver ? 1150 : 450}
          y={420}
          w={580}
          h={310}
          className={'rr-person ' + (driver ? 'rr-driver' : '')}
        >
          {driver ? <DriverCapIcon size={140} /> : <FlameIcon size={140} />} {driver ? '운전' : '동력'}
        </Spr>
      ))}
    </>
  );
}
function Practice() {
  const [direction, choose] = useState(0);
  return (
    <>
      <Track />
      <Train no={1} path={line} at={2 + direction} />
      <Tag x={800} y={115} size={64}>
        {!direction ? '내 차례 · 100 E' : '한 칸 이동 · 0 E'}
      </Tag>
      <Tag x={1370} y={300} tone="ok" size={57}>
        D5 · 5점
      </Tag>
      {direction === 0 ? (
        <>
          <Answer x={430} onClick={() => choose(-1)}>
            ← B5
          </Answer>
          <Answer x={1170} onClick={() => choose(1)}>
            D5 →
          </Answer>
        </>
      ) : (
        <>
          <Pop
            x={670}
            y={310}
            text={direction > 0 ? '배송 성공 +5점!' : '반대쪽이 배송역이에요'}
            tone={direction > 0 ? 'gold' : 'info'}
            size={58}
            delay={1.45}
          />
          <Answer x={800} onClick={() => choose(0)}>
            다시 연습
          </Answer>
        </>
      )}
    </>
  );
}
function Answer({
  x,
  onClick,
  children,
}: {
  x: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Spr x={x} y={755} w={680} h={230}>
      <button type="button" className="rr-action" onClick={onClick}>
        {children}
      </button>
    </Spr>
  );
}
export const relayScenes: TheaterScene[] = [
  {
    id: 'delivery',
    chip: '목표',
    title: '네 번 운행해 배송 점수를 가장 많이 모아요',
    lines: [
      '운전 차례인 친구가 두 역 중 하나를 골라요.',
      '먼저 도착하면 5점!',
      '뒤에 와도 3점! 도착하면 새 후보 두 곳이 떠요.',
    ],
    render: (b) => (
      <>
        <Track />
        <Art x={1360} y={320} name="station-grand" />
        <Train path={line} at={b ? 3 : 0} no={1} />
        <Train path={line} at={b === 2 ? 3 : 1} no={2} dy={138} />
        <Tag x={550} y={130} size={60}>
          기본 4라운드 · 총점 1위 우승
        </Tag>
        <Tag x={1370} y={790} size={55} tone="light">
          D5 · {b ? 3 : 5}점
        </Tag>
        <Pop show={b > 0} x={1020} y={328} size={64} tone="gold" text="01호 +5점" delay={0.6} />
        <Pop show={b === 2} x={930} y={770} size={61} text="02호 +3점" delay={0.65} />
      </>
    ),
  },
  {
    id: 'power',
    chip: '동력',
    title: '퀴즈를 풀면 에너지가 차요',
    lines: [
      '동력이 문제를 푸는 동안 운전은 방향을 미리 눌러요.',
      '정답으로 더 빨리 충전해요. 100 E면 한 칸 출발!',
    ],
    render: (b) => (
      <>
        <Roles />
        <Tag x={450} y={125} size={57} tone="light">
          {b === 0 ? '3 + 4 = ?' : '3 + 4 = 7 ✓'}
        </Tag>
        <Tag x={1150} y={125} size={57}>
          {b === 0 ? '방향 예약 →' : '출발 →'}
        </Tag>
        <Spr x={800} y={735} w={1260} h={150} className="rr-meter">
          <i style={{ width: [75, 100][b] + '%' }} />
          <strong>
            <Counter value={[75, 100][b]} /> / 100 E
          </strong>
        </Spr>
      </>
    ),
  },
  {
    id: 'drivers',
    chip: '운전',
    title: '한 칸 갈 때마다 운전대를 넘겨요',
    lines: [
      '내 차례에 화살표를 눌러요. 출발 전까지 바꿀 수 있어요.',
      '한 칸 가면 다음 친구 차례예요. 혼자 운전할 때는 계속 운전해요.',
      '지우 차례로 돌아왔어요. 이제 직접 한 칸 운전해 보세요.',
    ],
    render: (b) => (
      <>
        <Track />
        <Train path={line} no={1} at={b} />
        <Art x={1350} y={320} name="station-grand" w={250} />
        <Tag x={800} y={105} size={63}>
          {b === 1 ? '민준' : '지우'} 차례 · {3 - b}칸 남음
        </Tag>
        <Spr x={line[b][0]} y={305} w={160} h={160}>
          <DriverCapIcon size={150} />
        </Spr>
        <Tag x={800} y={760} size={66} tone="ok">
          → {['B5', 'C5', 'D5'][b]} 방향
        </Tag>
      </>
    ),
  },
  {
    id: 'works',
    chip: '견제',
    title: '역 공사로 다른 모둠을 견제해요',
    lines: ['남은 에너지로 배송역에 공사를 걸면, 다른 모둠이 거기서 배송할 때 1점을 받아요.'],
    render: () => <WorksScene />,
  },
  {
    id: 'try',
    chip: '연습',
    title: '연습 · D5역까지 한 칸 운전해 보세요',
    lines: ['방향 버튼을 눌러요. 연습 점수는 실제 경기에 들어가지 않아요.'],
    interactive: true,
    render: () => <Practice />,
  },
];
const qa = [
  [
    '공사는 어떻게 걸어요?',
    '선생님이 역 공사를 켜면 작전 회의 정돈 15초 뒤에 대표가 배송역 1곳을 골라요. 60 E가 들고, 1등 모둠은 90 E예요. 열차가 서 있는 역과 다른 모둠이 건 역은 고를 수 없어요. 다른 모둠이 그 역에서 배송하면 1점을 받아요. 지나가기만 하면 내지 않아요. 공사는 다음 운행이 끝나면 사라지고, 마지막 라운드에는 걸 수 없어요.',
  ],
  [
    '첫 목적지는 어디예요?',
    '두 역의 거리와 더 가까운 경쟁 모둠 수를 보고 하나를 고르세요. 도착할 때까지 목적지는 그대로예요. 배송할 때마다 중앙과 외곽을 번갈아 두 곳씩 보여 줘요.',
  ],
  [
    '★길은 어떻게 쓰나요?',
    '추격 지원을 켜면 매 운행 뒤 우리보다 점수가 높은 모둠이 마지막으로 지난 선로에 별이 떠요. 한 구간만 지나면 다음 배송에 2점이 더해져요. 여러 번 지나도 한 배송에 한 번이에요.',
  ],
  [
    '왜 충전이 멈췄나요?',
    '한 문제를 16초 넘게 보고 있다면 답을 제출하세요. 다음 문제가 열리면 충전돼요. 빨리 맞히면 보너스가 즉시 들어와요.',
  ],
  [
    '방향을 다시 고를 수 있나요?',
    '출발 전에 다른 방향을 누르면 바뀌어요. 같은 방향 버튼을 한 번 더 누르면 취소돼요. 예약한 길을 상대가 먼저 지나 빨간불이 되면 다시 선택해요.',
  ],
  [
    '점수가 같으면요?',
    '같은 초에 처음 도착하면 모두 5점이에요. 3라운드에 역마다 선착 기회가 다시 생겨요. 최종 총점이 같으면 공동 우승이에요.',
  ],
  [
    '다른 모둠의 에너지와 예약이 보이나요?',
    '선생님이 공개한 동안에만 상대 에너지를 볼 수 있어요. 예약 방향과 퀴즈 답은 다른 모둠에 보이지 않아요.',
  ],
  [
    '빨간길은 계속 감점되나요?',
    '3라운드 신호에서 다른 모둠이 먼저 지난 길을 따라가면 다음 배송에서만 1점이 줄어요. 여러 번 지나도 한 번만 적용해요. 같은 초에 먼저 지나면 모두 무료예요.',
  ],
  [
    '추격 지원을 켜면 어떻게 돼요?',
    '모둠 전체가 초당 13 E, 정답 25 E를 동력 인원으로 나눠 얻어요. 회의 뒤에는 선두와 1점 차마다 20 E를 더해요. 최대 100 E예요. 지원을 끄면 초당 11 E, 정답 50 E예요.',
  ],
];
export function RelayFaq() {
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
