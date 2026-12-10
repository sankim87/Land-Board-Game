# 컬러 아틀라스 v2 에셋 — 나노바나나 프롬프트 목록

## 사용 모델

1. 기본 모델은 **Nano Banana 3**(`gemini-nano-banana-3`)입니다.
2. Nano Banana 3는 투명 배경 PNG(1024×1024 RGBA)를 바로 돌려줍니다.
3. 새 에셋은 `scripts/atlas/generate_nb3.py`로 만듭니다. 이 스크립트는 Gemini API를 직접 부릅니다.
4. Nano Banana 3를 쓸 수 없을 때만 `gemini-3-pro-image`(Nano Banana Pro)를 씁니다.
5. Nano Banana Pro는 투명 배경을 보장하지 않습니다. 이때는 배경을 `#FF00FF` 단색으로 만들고 `scripts/atlas/chroma_key.py`로 투명하게 바꿉니다.

## Nano Banana 3 생성 방법

1. 환경 변수 `GEMINI_API_KEY`가 있어야 합니다. 클라우드 환경 "Land-Board-Game (이미지 에셋)"에 설정되어 있습니다.
2. 에셋 이름 목록 보기: `python3 scripts/atlas/generate_nb3.py --list`
3. 미리 보기로 생성: `python3 scripts/atlas/generate_nb3.py terrain-meadow --out-dir /tmp/try`
4. 실제 교체: `python3 scripts/atlas/generate_nb3.py terrain-meadow` (기본 저장 위치는 `public/color-atlas/assets/v2/`)
5. 본부 5종은 형태를 맞추려고 참고 이미지를 넣습니다: `python3 scripts/atlas/generate_nb3.py hq-gold --ref public/color-atlas/assets/v2/hq-coral.png`
6. 스크립트는 원본 PNG를 `/tmp/atlas-nb3-raw/`에 남깁니다.
7. 스크립트는 아래 규격에 맞게 크기를 맞추고, 행동 아이콘에는 흰 테두리를 두릅니다.
10. 가장자리 색 번짐 제거(`defringe`)는 모델이 불투명 배경을 줘서 크로마키를 한 경우에만 자동으로 합니다(`--defringe auto`).
11. 투명 PNG를 받았는데도 가장자리에 색 선이 보이면 `--defringe on`으로 다시 돌립니다. 7px보다 가는 디테일은 주변 색이 번질 수 있으니 결과를 확인합니다.
12. `chroma_key.py`도 같은 `--defringe auto|on|off` 옵션을 씁니다.
8. 프롬프트 원문은 스크립트 안 `STYLE`, `ASSETS`에 있습니다. 이 문서의 프롬프트를 바꾸면 스크립트도 같이 바꿉니다.
9. 2026-12-09 시험 생성 1장은 약 6.8초 걸렸습니다.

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

## 이번 생성 결과 (2026-12-09)

1. 22개 파일 모두 `gemini-3-pro-image`로 생성했습니다.
2. 연결된 이미지 도구에 Nano Banana 3 선택지가 없어서 2순위 모델을 썼습니다.
3. 배경은 `#FF00FF` 단색으로 생성했습니다.
4. 보라·초록 계열이 많은 `emblem-violet`, `hq-violet`, `action-ink-trap`은 `#00FF00` 배경으로 생성했습니다.
5. `hq-cobalt`, `hq-gold`, `hq-emerald`, `hq-violet`은 `hq-coral`을 참고 이미지로 넣어 같은 성채 형태를 유지했습니다.
6. 후처리 명령은 다음과 같습니다.
   - 지형·본부: `python3 scripts/atlas/chroma_key.py 원본.jpg public/color-atlas/assets/v2/terrain-meadow.png --kind terrain`
   - 문장·UI: `... --kind icon`
   - 행동 아이콘: `... --kind icon --outline` (어두운 화면에서 보이도록 흰 테두리 추가)
   - 바다: `... --kind ocean` (가장자리를 섞어 반복 이음매 제거, 128색 PNG)
7. Nano Banana 3로 다시 만들 때는 투명 PNG를 같은 스크립트에 넣으면 배경 제거만 건너뛰고 크기 규격을 맞춥니다.

## 가장자리 정리 (2026-12-09)

1. 22개 파일을 검사했고, 다시 생성할 파일은 0개였습니다.
2. 9개 파일의 바닥 가장자리에 크로마키 배경색이 1px 보라·초록 선으로 남아 있었습니다.
3. 대상: `hq-coral`, `hq-cobalt`, `hq-gold`, `hq-emerald`, `hq-violet`, `terrain-harbor`, `terrain-landmark`, `terrain-capital`, `terrain-crystal`
4. 이 9개는 `chroma_key.py --defringe-only`로 가장자리 3px의 색만 안쪽 색으로 바꿨습니다.
5. 알파(모양)와 크기는 바꾸지 않았습니다.
6. 명령: `python3 scripts/atlas/chroma_key.py 원본.png 결과.png --kind terrain --defringe-only`

## 보드 풍경·보물 상자 (2026-12-10)

San 요청: 나무가 너무 커서 보드가 어지럽다. 평지·산지·강 같은 자연스러운 구역으로 다듬는다. 보물 상자는 어설픈 도형 대신 그림 에셋으로 바꾼다.

1. 새 에셋 4개를 Nano Banana 3로 만들었다. 프롬프트는 `scripts/atlas/generate_nb3.py`에 있다.
   - `item-treasure` 보물 상자 (2D·3D 공통)
   - `biome-forest` 작은 숲 (2D 숲 칸)
   - `biome-hills` 낮은 언덕 (2D 산지 칸)
   - `biome-plains` 풀꽃 (지금은 쓰지 않음, 예비)
2. 초원 칸 풍경은 `src/components/color-atlas/atlasBiomes.ts`가 정한다. 게임 규칙·점수와는 상관없는 보기 전용 계산이다.
   - 초원 칸의 22%는 산지, 나머지의 35%는 숲, 나머지는 평지다.
   - 강은 산지에서 시작해 가장 가까운 호수·바다까지 초원 칸을 따라 흐른다. 초원이 18칸 이상이면 2줄기다.
   - 같은 지도는 늘 같은 풍경이 나온다.
3. 3D 섬은 그림 대신 작은 모형(나무·언덕·풀꽃·물길·작은 폭포)을 쓴다. 초원 칸의 큰 나무 그림(`terrain-meadow`)은 보드에서 뺐다.

### 강 조각 (2026-12-10 2차)

San 의견: 선으로 그린 강은 어설프다. 강 칸을 미리 만들어 두고 랜덤 지도에 맞춰 배치한다.

1. 조각 4종: `river-spring`(샘), `river-straight`(직선), `river-bend`(완만한 굽이), `river-sharp`(급한 굽이).
2. 만드는 법: `scripts/atlas/make_river_tiles.py`가 Nano Banana 3 재료(`scripts/atlas/river-src/` 물결·갈대·조약돌·연잎)로 조각을 합성한다.
3. 물길은 변의 가운데에서 변과 수직으로, 같은 폭(150px/1024px)으로 드나든다. 그래서 어떻게 돌려 붙여도 이웃 칸과 이어진다.
4. 판에서는 `riverPiece()`가 조각 종류와 60도 회전 수를 고른다. 2D·3D가 같은 그림을 쓴다.
5. 강 칸에는 숲·언덕 소품을 두지 않는다. 예전 나무 그림(`terrain-meadow`)은 평지 10칸 중 약 3칸에 작게 둔다.
