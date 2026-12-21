// 엔딩 시퀀스 박자. 화면(AtlasFinale)과 효과음(useAtlasAudio)이 함께 쓰며, 3D 보드를 끌어오지 않게 따로 둔다.
/** 엔딩 박자(초). 효과음(useAtlasAudio)도 같은 표를 쓴다. */
export const FINALE_BEATS = {
  /** 첫 막대가 차오르기 시작 */
  bars: 1.0,
  /** 막대 사이 간격 */
  barGap: 0.55,
  /** 우승 팀 공개 (팀 수와 상관없이 고정해 효과음과 맞춘다) */
  winner: 4.6,
  /** 리포트로 자동 전환 */
  end: 8.4,
} as const;
