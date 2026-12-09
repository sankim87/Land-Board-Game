# 컬러 아틀라스 v2 에셋 — 나노바나나 프롬프트 목록

## 사용 모델

1. 1순위는 **Nano Banana 3**입니다. 투명 배경과 16진수 색 지정을 지원합니다.
2. 생성 도구가 Nano Banana 3를 고를 수 없으면 `gemini-3-pro-image`(Nano Banana Pro)를 씁니다.
3. Nano Banana Pro는 투명 배경을 보장하지 않습니다. 이때는 배경을 `#FF00FF` 단색으로 만들고 `scripts/atlas/chroma_key.py`로 투명하게 바꿉니다.

## 공통 규격

| 묶음 | 파일 | 크기 | 배경 | 비고 |
|---|---|---|---|---|
| 지형 모형 6종 | `terrain-*.png` | 512×512 | 투명 | 육각 타일은 화면이 그립니다. 모형만 그립니다. 모형 바닥선은 아래에서 18% 위치 |
| 팀 본부 5종 | `hq-{팀}.png` | 512×512 | 투명 | 같은 성채 형태, 깃발·지붕 색만 팀 색 |
| 팀 문장 5종 | `emblem-{팀}.png` | 256×256 | 투명 | 원형 토큰, 문양이 색 없이도 구분돼야 함 |
| 행동 아이콘 3종 | `action-*.png` | 256×256 | 투명 | 점령·방어 코팅·먹물 함정 |
| UI 아이콘 2종 | `ui-paint.png`, `ui-trophy.png` | 256×256 | 투명 | 물감 단위, 결산 트로피 |
| 바다 배경 1종 | `board-ocean.png` | 1024×1024 | 불투명 | 이음매 없는 반복 무늬 |

- 저장 위치: `public/color-atlas/assets/v2/`
- 교체 방법: 같은 이름으로 파일을 넣고 `src/components/color-atlas/atlasAssets.ts`의 확장자를 `.svg`에서 `.png`로 바꿉니다.
- 팀 색: 코랄 `#F43F5E`, 코발트 `#2563EB`, 골드 `#F59E0B`, 에메랄드 `#10B981`, 바이올렛 `#8B5CF6`
- 팀 문양: 코랄=불꽃, 코발트=파도, 골드=태양, 에메랄드=나뭇잎, 바이올렛=별

## 공통 스타일 문장 (모든 프롬프트 앞에 붙임)

> Clean vivid paper-craft board game miniature, soft studio lighting from top-left, gentle soft shadow under the object only, matte paper texture, rounded friendly shapes, high readability at small size, no text, no letters, no border, centered, isolated object, transparent background.

## 객체별 프롬프트

1. `terrain-meadow` — A tiny meadow: two round green paper trees and a small flower patch, light green `#BBE5A0` tones.
2. `terrain-crystal` — A cluster of three faceted blue crystals `#93C5FD` rising from a small grey rock, light glints on facets.
3. `terrain-landmark` — A small ancient stone temple with four columns and a triangular roof, warm sandstone `#E7C9A0`.
4. `terrain-capital` — A golden crown `#FACC15` on a dark slate plinth `#1E293B` (plinth must stay dark so the crown reads on any team color).
5. `terrain-harbor` — A tiny wooden pier with a red-white lighthouse and one small boat.
6. `terrain-fog-ruins` — Broken grey stone arches half hidden in soft lavender fog.
7. `hq-{팀}` (5장) — A compact castle keep with two towers and a big waving flag; roof and flag color {팀 색}; flag shows the team symbol {문양} in white. Keep the castle shape identical across the 5 teams.
8. `emblem-{팀}` (5장) — A round coin token in {팀 색} with a thick white rim and the white {문양} symbol in the middle, flat design.
9. `action-capture` — A paint brush planting a small flag, flat icon, ink `#1E293B` with one accent color.
10. `action-shield` — A glossy hexagonal shield with a prism shine, light blue.
11. `action-ink-trap` — A black ink splat with a small spring trap inside, purple accent.
12. `ui-paint` — A single paint drop, rainbow gradient, flat glossy icon.
13. `ui-trophy` — A gold trophy cup with a small hexagon map engraving.
14. `board-ocean` — Seamless tileable top-down calm sea pattern, sky blue `#38BDF8` to `#0EA5E9`, subtle paper-cut wave lines, opaque background.
