import React, { useState } from 'react';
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
const by: Pt[] = [line[1], [610, 770], [990, 770], line[2]];
function Track({
  signal = false,
  red = false,
  detour = false,
}: {
  signal?: boolean;
  red?: boolean;
  detour?: boolean;
}) {
  return (
    <StageSvg>
      {line.slice(1).map((to, i) => (
        <Rail
          key={i}
          a={line[i]}
          b={to}
          kind={i === 1 && signal ? 'private' : 'public'}
          color={red ? '#c83832' : '#008a6b'}
          glow={i === 1 && signal}
        />
      ))}
      {signal &&
        by
          .slice(1)
          .map((to, i) => (
            <Rail
              key={'d' + i}
              a={by[i]}
              b={to}
              kind={detour ? 'private' : 'candidate'}
              color="#008a6b"
              glow={detour}
            />
          ))}
      {line.map((p, i) => (
        <Station key={i} p={p} big tone={i === 3 ? 'dest' : undefined} />
      ))}
    </StageSvg>
  );
}
function Art({ x, y, name, w = 280 }: { x: number; y: number; name: string; w?: number }) {
  return (
    <Spr x={x} y={y} w={w} h={w}>
      <img alt="" src={'./assets/png/' + name + '.png'} />
    </Spr>
  );
}
function Roles({ swap = false }: { swap?: boolean }) {
  return (
    <>
      {[false, true].map((driver, i) => (
        <Spr
          key={i}
          x={driver !== swap ? 1150 : 450}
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
  const [step, set] = useState(0);
  const [retry, warn] = useState(false);
  const pick = (correct: boolean) => {
    warn(!correct);
    if (correct) set(step + 1);
  };
  return (
    <>
      <Track />
      <Train no={1} path={line} at={step === 2 ? 3 : 2} />
      <Tag x={800} y={115} size={66}>
        {['동력 · 75 E · 3 + 4 = ?', '운전 · 100 E · 오른쪽이 배송역', '다음 운전 담당 · 0 E'][step]}
      </Tag>
      {!step && (
        <Tag x={800} y={310} size={55} tone={retry ? 'warn' : 'light'}>
          {retry ? '한 번 더 계산해 봐요' : '연습 · 정답 +25 E'}
        </Tag>
      )}
      {step === 1 && (
        <Pop
          x={800}
          y={310}
          text={retry ? '노란 역 쪽으로 가요' : '정답! 한 칸 준비'}
          tone={retry ? 'loss' : 'gain'}
          size={62}
        />
      )}
      {step < 2 ? (
        <>
          <Answer x={430} onClick={() => pick(false)}>
            {step ? '← 왼쪽' : '6'}
          </Answer>
          <Answer x={1170} onClick={() => pick(true)}>
            {step ? '오른쪽 →' : '7'}
          </Answer>
        </>
      ) : (
        <>
          <Pop x={1030} y={290} text="첫 배송 +5점!" size={66} delay={1.5} />
          <Answer x={800} onClick={() => set(0)}>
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
      '한 모둠에 열차 한 대예요. 먼저 중앙의 노란 배송역 한 곳을 골라요.',
      '역에 맨 먼저 도착하면 5점! 같은 초에 도착한 열차도 5점이에요.',
      '이미 도착한 열차가 있으면 3점이에요. 다음은 외곽, 그다음은 다시 중앙이에요.',
    ],
    render: (b) => (
      <>
        <Track />
        <Art x={1360} y={320} name="station-grand" />
        <Train path={line} at={b ? 3 : 0} no={1} />
        <Train path={line} at={b === 2 ? 3 : 1} no={2} dy={138} />
        <Tag x={365} y={130} size={61}>
          중앙 → 외곽 → 중앙
        </Tag>
        <Tag x={1370} y={790} size={55} tone="light">
          중앙역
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
      '동력과 운전은 동시에 움직여요. 운전 담당은 길을 미리 고를 수 있어요.',
      '문제마다 16초 동안 충전돼요. 정답을 누르면 즉시 더 차요.',
      '100 E면 한 칸! 동력이 둘이면 한 명당 충전량과 정답 보너스가 절반씩이에요.',
    ],
    render: (b) => (
      <>
        <Roles />
        <Tag x={450} y={125} size={57} tone="light">
          {b === 0 ? '3 + 4 = ?' : '3 + 4 = 7 ✓'}
        </Tag>
        <Tag x={1150} y={125} size={57}>
          {b < 2 ? '방향 예약 →' : '출발 →'}
        </Tag>
        <Spr x={800} y={735} w={1260} h={150} className="rr-meter">
          <i style={{ width: [26, 75, 100][b] + '%' }} />
          <strong>
            <Counter value={[26, 75, 100][b]} /> / 100 E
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
      '내 차례에 지도에서 화살표나 방향 버튼을 누르세요. 에너지가 모이면 바로 출발해요.',
      '출발 전에는 방향을 바꿀 수 있어요. 한 칸 움직이면 다음 친구 차례예요.',
      '운전 담당이 한 명이면 계속 운전해요. 다음 목표는 화면의 역 이름과 거리를 보세요.',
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
    id: 'strategy',
    chip: '회의',
    title: '전광판에서 선두와의 차이를 확인해요',
    lines: [
      '60초 달리고 30초 회의해요. 남은 에너지는 그대로 가져가요.',
      '추격 지원을 켜면 1점 차마다 20 E, 최대 100 E를 다음 출발 때 받아요.',
      '다음 라운드에는 동력과 운전을 맞바꿔요. 3라운드부터 역마다 5점을 다시 노려요.',
    ],
    render: (b) => (
      <>
        <Tag x={440} y={115} size={62}>
          선두 10점
        </Tag>
        <Tag x={1160} y={115} size={62} tone="light">
          우리 7점
        </Tag>
        <Roles swap={b === 2} />
        <Tag x={450} y={737} size={62}>
          지우
        </Tag>
        <Tag x={1150} y={737} size={62}>
          민준
        </Tag>
        <Pop x={800} y={736} text={b ? '40 + 60 E' : '40 E'} tone="gold" size={55} trigger={b} />
      </>
    ),
  },
  {
    id: 'race',
    chip: '신호',
    title: '선택 규칙 · 빨간길을 지날까요, 돌아갈까요?',
    lines: [
      '2라운드 뒤 대표가 A나 B에 한 표를 줘요. 동점이면 신호가 생기지 않아요.',
      '3라운드에 먼저 지난 열차는 무료예요. 뒤따라가면 다음 배송 한 번만 1점이 줄어요.',
      '돌아가면 점수를 지켜요. 먼저 지나간 친구를 기다려도 빨간불은 꺼지지 않아요.',
    ],
    render: (b) => (
      <>
        <Track signal red={b > 0} detour={b === 2} />
        <Train path={line} at={b ? 3 : 1} no={2} />
        <Train path={by} at={b === 2 ? 3 : 0} no={1} dim={!b} />
        <Tag x={800} y={125} size={62}>
          {['A  5표    ·    B  3표', '02호 선착 · 무료', '01호 우회 · 2칸 더'][b]}
        </Tag>
        <Pop x={800} y={337} text={b ? '직진 −1점' : '선착 무료'} tone={b ? 'loss' : 'gain'} size={60} />
        {b === 2 && <Pop x={1280} y={773} text="감점 없음" size={54} delay={0.7} />}
      </>
    ),
  },
  {
    id: 'finish',
    chip: '결승',
    title: '네 번째 운행 뒤 총점으로 우승을 가려요',
    lines: [
      '전광판에서 다른 열차의 위치와 점수를 보고 다음 배송역을 함께 고르세요.',
      '우리 에너지는 내 폰에서 봐요. 상대 에너지는 선생님이 공개할 때만 보여요.',
      '4라운드가 끝나면 총점이 가장 높은 모둠이 우승해요. 같은 점수면 공동 우승이에요.',
    ],
    render: (b) => (
      <>
        <Art name={b === 2 ? 'trophy-train' : 'locomotive-hero'} x={800} y={435} w={690} />
        <Tag x={800} y={95} size={60}>
          {['4라운드 · 마지막 배송', '우리 모둠 100 E', '공동 우승'][b]}
        </Tag>
        <Tag x={395} y={753} size={65} tone="light">
          01호　
          <Counter value={b === 2 ? 15 : 10} />점
        </Tag>
        <Tag x={1205} y={753} size={65}>
          02호　15점
        </Tag>
        {b === 2 && <Pop text="선착 +5점" size={60} x={320} y={445} tone="gold" />}
      </>
    ),
  },
  {
    id: 'try',
    chip: '연습',
    title: '연습 · 정답을 누르고 한 칸 운전해 보세요',
    lines: ['점수에 들어가지 않는 연습이에요. 정답을 누른 다음 노란 배송역을 찾아가세요.'],
    interactive: true,
    render: () => <Practice />,
  },
];
const qa = [
  [
    '첫 목적지는 어디예요?',
    '중앙 배송역 네 곳 중 한 곳을 고르세요. 도착하면 자동으로 점수가 오르고 외곽 배송역이 나타나요. 다녀온 역은 여덟 곳을 모두 돌아야 다시 목표가 돼요.',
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
