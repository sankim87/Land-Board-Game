// ============================================================================
// 컬러 아틀라스 게임 설명 (전체 화면 규칙 극장)
// - 그림 설명: 화면 전체를 무대로 쓰고, 실제 에셋이 움직이며 규칙을 보여 준다. (장면: atlasRuleScenes.tsx)
// - 자막은 무대 아래에 한 줄씩 상황을 따라간다.
// - Q&A 탭: 중학생 눈높이 자주 묻는 질문 (이슈 #15 2장, 분기점 Q&A와 같은 형식)
// - 전광판(큰 화면)과 학생 휴대폰에서 같이 쓴다. ← → 로 넘기고 Esc로 닫는다.
// - 숫자는 엔진 상수에서 가져온다 (규칙이 바뀌면 설명도 같이 바뀐다).
// ============================================================================
import React, { useState } from 'react';
import {
  BOUNTY_CAPITAL,
  BOUNTY_TILE,
  DRONE_MS,
  GUESS_MVP,
  GUESS_PAINT,
  DRONE_REWARD,
  MISSIONS,
  MISSION_ORDER,
  SUPPORT_PAINT_PER_MISSING,
  UNDERDOG_FROM_ROUND,
  SPREAD_COST,
} from '../../../games/color-atlas/engine/atlasGame.js';
import {
  COOP_BONUS,
  PAINT_CARRYOVER_CAP,
  ENCIRCLE_BONUS_PER_TILE,
  LIGHTNING_QUIZ_BONUS,
} from '../../../games/color-atlas/engine/boardResolver.js';
import { atlasAsset } from './atlasAssets.js';
import { RulesTheater } from '../rules-theater/RulesTheater.js';
import { BIT_POINTS, METEOR_ROUND, STAR_POINTS } from '../../../games/color-atlas/engine/meteor.js';
import { BAG_SIZE, DEVICE_REWARD, LAST_BOX_POINTS } from '../../../games/color-atlas/engine/toolbag.js';
import { ATLAS_SCENES } from './atlasRuleScenes.js';

// ---------------------------------------------------------------------------
// Q&A (중학생 눈높이)
// ---------------------------------------------------------------------------
interface FaqItem {
  q: string;
  short: string;
  detail: string;
  cat: 'basic' | 'clash' | 'comeback';
}
const FAQ_CATS: Array<{ id: FaqItem['cat'] | 'all'; label: string }> = [
  { id: 'all', label: '전체' },
  { id: 'basic', label: '기본·물감' },
  { id: 'clash', label: '출격·충돌' },
  { id: 'comeback', label: '역전·미션' },
];
export const ATLAS_FAQ: FaqItem[] = [
  {
    cat: 'basic',
    q: '퀴즈를 다 틀리면 물감이 0이라 아무것도 못 하나요?',
    short: `아니요. 보급 드론으로 물감 +${DRONE_REWARD}를 먼저 받고, 그다음 팀원 칸에 합류해요.`,
    detail: `물감 0으로는 출격을 확정할 수 없어요. 확정에는 물감이 1 이상 필요해요. 오답은 물감을 깎지 않아요. 3초만 쉬면 다시 풀 수 있어요. 보급 드론을 보내면 ${DRONE_MS / 1000}초 뒤 물감 +${DRONE_REWARD}을 받아요. 받은 물감으로 팀원과 같은 칸에 출격하면 물감을 합쳐 계산해요.`,
    },
  {
    cat: 'clash',
    q: '같은 칸에 우리 팀원이 같이 출격하면 어떤 보너스가 있나요?',
    short: `물감을 합치고, 전투력 +${COOP_BONUS}을 더 받아요.`,
    detail: `우리 팀 2명 이상이 같은 칸에 가면 물감이 모두 더해져요. 여기에 합류 보너스 +${COOP_BONUS}이 붙어요. 번개 퀴즈는 우리 팀 1명만 맞혀도 +${LIGHTNING_QUIZ_BONUS}을 받아요.`,
  },
  {
    cat: 'clash',
    q: '한 번에 두 칸을 칠할 수 있나요?',
    short: `네. 물감 ${SPREAD_COST}을 더 쓰는 "번짐"으로 옆 빈 땅 1칸을 함께 칠해요.`,
    detail: `번짐 칸은 고른 칸과 우리 땅에 모두 맞닿은 빈 땅이어야 해요. 한 사람이 라운드에 1번 쓸 수 있어요. 번짐 칸에서 다른 팀과 부딪히면 전투력 ${SPREAD_COST}으로 싸워요. 팀원이 같은 칸에 있으면 물감과 협동 보너스를 합쳐요. 내가 맞힌 번개 퀴즈 보너스는 번짐 칸에 붙지 않아요. 황금 수도와 크리스탈 산맥에는 번질 수 없어요.`,
  },
  {
    cat: 'clash',
    q: '번개 승부에서 이길 팀을 맞히면 뭐가 좋나요?',
    short: `다음 라운드를 시작할 때 물감 +${GUESS_PAINT}을 받아요.`,
    detail: `번개 퀴즈를 풀지 않는 학생이 이길 팀에 투표해요. 팀마다 몇 명이 출격했는지 보고 골라요. 맞히면 물감 +${GUESS_PAINT}과 개인 MVP 점수 +${GUESS_MVP}를 받아요. 마지막 라운드에는 MVP 점수만 받아요. 투표는 승부와 팀 점수를 바꾸지 않아요.`,
  },
  {
    cat: 'clash',
    q: '방어 코팅과 먹물 함정은 상대에게 미리 보이나요?',
    short: '먹물 함정은 우리 팀만 봐요. 방어 코팅은 모두가 봐요.',
    detail: '먹물 함정은 우리 팀 폰에만 표시돼요. 전광판에는 터질 때만 나와요. 방어 코팅은 설치된 다음부터 전광판에 방패로 보여요. 둘 다 다음 라운드가 끝날 때까지 기다려요.',
  },
  {
    cat: 'clash',
    q: '포위 점령(◇)은 정확히 어떤 조건에서 발동하나요?',
    short: '우리 땅과 바다가 1~4칸을 빙 둘러싸면 뒤집혀요.',
    detail: `둘러싼 칸이 1~4칸이어야 해요. 우리 땅 2칸 이상이 닿아 있어야 해요. 본부가 낀 묶음은 뒤집히지 않아요. 두 팀이 같은 칸을 동시에 둘러싸면 아무도 못 뒤집어요. 뒤집힌 칸마다 +${ENCIRCLE_BONUS_PER_TILE}점이에요.`,
  },
  {
    cat: 'basic',
    q: '남은 물감은 다음 라운드로 넘어가나요?',
    short: `네. ${PAINT_CARRYOVER_CAP}까지만 넘어가요.`,
    detail: `라운드가 바뀔 때 ${PAINT_CARRYOVER_CAP}보다 많은 물감은 사라져요. 크리스탈을 가진 팀은 라운드마다 크리스탈 1곳당 +30을 팀원끼리 나눠 받아요.`,
  },
  {
    cat: 'basic',
    q: '우리 팀 인원이 다른 팀보다 적으면 불리하지 않나요?',
    short: `부족한 1명당 지원 물감 ${SUPPORT_PAINT_PER_MISSING}을 받아요.`,
    detail: `라운드가 시작될 때 접속한 인원을 세어요. 가장 인원이 많은 팀보다 부족한 1명당 물감 ${SUPPORT_PAINT_PER_MISSING}을 팀원끼리 나눠 받아요. 예를 들어 1명이 부족한 3명 팀은 ${SUPPORT_PAINT_PER_MISSING / 3}씩 받아요. 매 라운드 자동으로 들어와요.`,
  },
  {
    cat: 'basic',
    q: '좌표(D4 같은 글자)가 안 보여요.',
    short: '보드 오른쪽 아래 [좌표 OFF]를 누르면 켜져요.',
    detail: '처음에는 색깔로 판세를 먼저 보도록 좌표를 꺼 두었어요. 팀원과 칸 이름으로 작전을 짤 때 켜면 편해요. 전광판과 내 폰은 따로 켜고 꺼요.',
  },
  {
    cat: 'comeback',
    q: '비밀 미션을 달성하면 팀 점수도 오르나요?',
    short: '아니요. 개인 점수로 결산 MVP에 더해져요.',
    detail: '비밀 미션은 내 폰의 [미션] 탭에서 꾹 눌러 볼 수 있어요. 달성하면 전광판에 "미션 달성"만 뜨고 누가 무엇을 했는지는 숨겨요.',
  },
  {
    cat: 'comeback',
    q: '1등 팀은 계속 이기기만 하나요?',
    short: '아니요. 현상금과 언더독 상자가 따라붙어요.',
    detail: `2라운드부터 단독 1등 팀의 땅을 빼앗으면 현상금 +${BOUNTY_TILE}(수도 +${BOUNTY_CAPITAL})을 받아요. ${UNDERDOG_FROM_ROUND}라운드부터 마지막 전 라운드까지 하위 팀이 급행 점프와 물감 폭탄 중 1개를 골라요. 마지막 2라운드는 점수를 가려 끝까지 모르게 해요.`,
  },
  {
    cat: 'basic',
    q: '지도에 있는 물음표 상자는 뭔가요?',
    short: '보물 상자예요. 그 칸을 처음 차지한 팀이 열어요.',
    detail: `상자를 열면 도구 2개가 나오고, 칸을 칠한 학생이 1개를 골라 팀 가방에 넣어요. 다음 퀴즈 충전이 끝날 때까지 고르지 않으면 첫 번째 도구가 들어가요. 마지막 라운드에 연 상자는 도구 대신 팀 점수 +${LAST_BOX_POINTS}을 줘요. 열린 상자 수만큼 라운드가 시작될 때 중립 초원에 새 상자가 떨어져요.`,
  },
  {
    cat: 'comeback',
    q: '팀 가방의 도구는 언제 어떻게 쓰나요?',
    short: '비밀 출격 때 팀에서 1개를 써요. 물감은 들지 않아요.',
    detail: `가방에는 도구가 ${BAG_SIZE}개까지 들어가요. 방어 코팅은 지키기, 먹물 함정은 빼앗기, 급행 점프는 건너뛰기, 물감 폭탄은 넓히기예요. 가방에서 꺼낸 코팅과 함정은 점령 출격과 함께 놓을 수 있어요. 급행 점프와 물감 폭탄은 점령 출격에 붙여 써요. 한 라운드에 팀에서 1개만 쓸 수 있으니 팀원과 먼저 정하세요.`,
  },
  {
    cat: 'clash',
    q: '놓은 코팅이나 함정에 아무도 오지 않으면요?',
    short: '한 번은 팀 가방으로 돌아와요.',
    detail: `다음 라운드가 끝날 때까지 작동하지 않으면 가방으로 돌아와요. 다시 놓을 때는 물감이 들지 않아요. 두 번째에도 작동하지 않으면 사라져요. 가방이 가득 차 있어도 돌아오지 못해요. 작동하면 놓은 학생이 다음 라운드에 물감 +${DEVICE_REWARD}을 받아요.`,
  },
  {
    cat: 'basic',
    q: '섬 안에 물이 있는 칸은 뭔가요?',
    short: '호수예요. 칠할 수 없고 바다처럼 취급해요.',
    detail: '호수는 판마다 1~5곳이 무작위로 생겨요. 호수 옆 칸은 포위 점령을 할 때 바다처럼 막아 줘요. 호수가 생겨도 팀마다 본부에서 가까운 땅·특별한 땅까지 거리는 1칸 넘게 차이 나지 않게 맞춰요.',
  },
  {
    cat: 'comeback',
    q: '운석 경보가 울리면 어떻게 해야 하나요?',
    short: '팀과 상관없이 반 전체가 문제를 많이 맞히면 막아요.',
    detail: `${METEOR_ROUND}라운드 퀴즈 충전 때 한 번 울려요. 3라운드 게임에서는 2라운드에 울려요. 목표는 직전 라운드에 우리 반이 맞힌 수의 90%예요. 목표를 채우면 운석이 부서지고, 리빌 때 별조각이 한 칸에 떨어져요. 다음 라운드 끝에 그 칸을 가진 팀이 +${STAR_POINTS}점을 받아요. 작은 별도 팀 수만큼 흩어져요. 작은 별은 팀마다 그 팀 땅에서 가까운 빈 칸에 하나씩 떨어지고, 같은 때에 그 칸을 가진 팀이 +${BIT_POINTS}점을 받아요. 다른 팀 앞의 별도 가져올 수 있어요. 목표를 못 채우면 그림자 3곳 중 1곳에 떨어져 맞닿은 3칸이 빈 땅이 돼요. 본부에는 떨어지지 않아요. 떨어질 곳은 순위와 상관없이 정해요. 선생님이 시작하기 전에 끌 수 있어요.`,
  },
  {
    cat: 'comeback',
    q: '외교 배지로 약속하면 꼭 지켜야 하나요?',
    short: '아니요. 약속일 뿐이에요.',
    detail: '출격은 비밀로 동시에 정해요. 약속을 지킬지 뒤집을지는 팀이 정해요. 같은 칸에 함께 들어가도 전투력은 팀마다 따로 비교해요.',
  },
];

const FaqPanel: React.FC = () => {
  const [cat, setCat] = useState<(typeof FAQ_CATS)[number]['id']>('all');
  const [open, setOpen] = useState(0);
  const list = ATLAS_FAQ.filter((f) => cat === 'all' || f.cat === cat);
  return (
    <div className="ag-page ag-faq">
      <div className="ag-faq-cats" role="tablist" aria-label="질문 분류">
        {FAQ_CATS.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={cat === c.id ? 'is-on' : ''} onClick={() => { setCat(c.id); setOpen(0); }}>
            {c.label}
          </button>
        ))}
      </div>
      <ul className="ag-faq-list">
        {list.map((f, i) => (
          <li key={f.q} className={open === i ? 'is-open' : ''}>
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
              <span className="ag-faq-q">Q</span>
              <span className="ag-faq-text">
                <b>{f.q}</b>
                <em>{f.short}</em>
              </span>
              <span className="ag-faq-chev" aria-hidden>{open === i ? '−' : '+'}</span>
            </button>
            {open === i && <p className="ag-faq-detail">{f.detail}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** 비밀 미션 목록 (교사·설명용). 학생 개인 미션은 학생 폰에서만 보인다. */
export const MISSION_POOL_TEXT = MISSION_ORDER.map((id) => `${MISSIONS[id].title}: ${MISSIONS[id].text} (+${MISSIONS[id].reward})`);

// ---------------------------------------------------------------------------
// 전체 화면 설명
// ---------------------------------------------------------------------------
export const AtlasGuide: React.FC<{ open: boolean; onClose: () => void; startPage?: number; initialTab?: 'guide' | 'faq' }> = ({
  open,
  onClose,
  startPage = 0,
  initialTab = 'guide',
}) => (
  <RulesTheater
    open={open}
    onClose={onClose}
    theme="atlas"
    brandIcon={atlasAsset('terrain-capital')}
    brandName="컬러 아틀라스"
    scenes={ATLAS_SCENES}
    faq={<FaqPanel />}
    faqCount={ATLAS_FAQ.length}
    initialTab={initialTab}
    initialScene={startPage}
  />
);
