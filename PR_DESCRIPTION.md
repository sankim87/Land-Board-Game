# feat(color-atlas): 규칙·운영 오류 검토 반영 코어 엔진, 3차 검수 SVG/이미지 에셋 및 WebAudio BGM 구현

Refs #1

## 변경 요약
1. **규칙 및 운영 오류 8건 검토·보완 (`docs/COLOR_ATLAS_RULES_AUDIT.md`)**
   - 본부 타일 포위 불가침 처리, 해안선 1칸 포위 악용 방지(최소 아군 2칸 접촉), 동시 스냅샷 포위 판정
   - 방어 코팅/먹물 함정 설치 대상·중복 차감 방지·1라운드 만료 규칙 명확화
   - 이월 상한(`30`) 선적용 후 크리스탈 `+30` 순환 정수 분할 적용
   - 랜드마크 노선 연결의 연결 요소(Connected Component)별 점수 합산
   - 3팀 모드 언더독 수혜 팀 수 스케일링(`1팀`) 및 Phase 3 동시 10초 번개 퀴즈 윈도우 설계
2. **코어 게임 엔진 및 플랫폼 모듈 구현**
   - `games/color-atlas/shared/`: `themeTokens.js`(A2 Vivid Paper Atlas + WCAG AA), `hexGrid.js`, `scaling.js`
   - `games/color-atlas/engine/boardResolver.js`: 점령/충돌/방어/함정/관문/포위/노선/점수 계산 일괄 처리
   - `platform/csv/quizCsvParser.js`: UTF-8 BOM 및 EUC-KR(CP949) 자동 감지 RFC 4180 파서
   - `platform/transport/localBroadcastTransport.js`: 교실 로컬 멀티탭 테스트용 BroadcastChannel 어댑터
   - `games/color-atlas/tests/atlasEngine.test.mjs`: Node 내장 테스트 러너 기반 전체 규칙·엣지 케이스 검증
3. **비주얼 에셋 생성 및 SVG 3차 시각 검수**
   - `public/assets/images/`: A2 페이퍼 크래프트 톤의 키 아트(`hero-key-art.png`), 바다 지도 보드판(`atlas-ocean-backdrop.png`), 우승 세리머니 배너(`victory-ceremony-banner.png`)
   - `public/assets/svg/`: 팀 문양 5종, 지형 아이콘 7종, 액션/상태 아이콘 6종(총 18종) — 1차 생성 → 2차 조형/초원·안개유적·먹물함정·물감폭탄 리디자인 → 3차 동계열 팀 컬러 타일 가독성 검증 → 4차 미니멀 럭셔리 2.5D 입체감(방향성 그라데이션·면 분할 음영·부드러운 접지 그림자) 전면 고도화 완료
4. **코드 기반 프로시저럴 WebAudio BGM & SFX (`platform/shell/audioEngine.js`)**
   - 외부 음원 파일 없이 Web Audio API로 페이즈별 6종 다이내믹 BGM(`LOBBY`, `QUIZ`, `STRATEGY`, `REVEAL`, `FEVER_5R`, `VICTORY`) 및 10종 효과음 실시간 합성

## 테스트 방법
```bash
npm test
```
