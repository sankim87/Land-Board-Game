#!/usr/bin/env python3
"""컬러 아틀라스 v2 에셋을 Nano Banana 3(Gemini API)로 생성한다.

필요한 것:
  1. 환경 변수 GEMINI_API_KEY
  2. Python 패키지 pillow, numpy (chroma_key.py와 같음)

사용법:
  python3 scripts/atlas/generate_nb3.py --list
  python3 scripts/atlas/generate_nb3.py terrain-meadow
  python3 scripts/atlas/generate_nb3.py hq-gold --ref public/color-atlas/assets/v2/hq-coral.png
  python3 scripts/atlas/generate_nb3.py terrain-meadow --out-dir /tmp/try   # 미리 보기용

동작:
  1. docs/color-atlas/nano-banana-prompts.md의 공통 스타일 문장 + 객체별 프롬프트로 요청한다.
  2. 모델이 돌려준 투명 PNG를 raw 폴더에 그대로 저장한다.
  3. chroma_key.py의 규격 맞춤(fit, sticker, seamless)과 가장자리 정리(defringe)를 거쳐
     같은 파일명·같은 크기로 out-dir에 저장한다.
  4. 모델이 배경을 불투명하게 준 경우에는 chroma_key.key_out이 단색 배경을 지운다.
"""
import argparse
import base64
import io
import json
import os
import sys
import urllib.request
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import chroma_key as ck  # noqa: E402

MODEL = "gemini-nano-banana-3"
ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "public/color-atlas/assets/v2"

STYLE = (
    "Clean vivid paper-craft board game miniature, soft studio lighting from top-left, "
    "gentle soft shadow under the object only, matte paper texture, rounded friendly shapes, "
    "high readability at small size, no text, no letters, no border, centered, isolated object, "
    "transparent background."
)

TEAMS = {
    "coral": ("#F43F5E", "flame"),
    "cobalt": ("#2563EB", "wave"),
    "gold": ("#F59E0B", "sun"),
    "emerald": ("#10B981", "leaf"),
    "violet": ("#8B5CF6", "star"),
}

# name: (kind, outline, prompt)
ASSETS = {
    "terrain-meadow": ("terrain", False, "A tiny meadow: two round green paper trees and a small flower patch, light green #BBE5A0 tones."),
    "terrain-crystal": ("terrain", False, "A cluster of three faceted blue crystals #93C5FD rising from a small grey rock, light glints on facets."),
    "terrain-landmark": ("terrain", False, "A small ancient stone temple with four columns and a triangular roof, warm sandstone #E7C9A0."),
    "terrain-capital": ("terrain", False, "A golden crown #FACC15 on a dark slate plinth #1E293B (plinth must stay dark so the crown reads on any team color)."),
    "terrain-harbor": ("terrain", False, "A tiny wooden pier with a red-white lighthouse and one small boat."),
    "terrain-fog-ruins": ("terrain", False, "Broken grey stone arches half hidden in soft lavender fog."),
    "action-capture": ("icon", True, "A paint brush planting a small flag, flat icon, ink #1E293B with one accent color."),
    "action-shield": ("icon", True, "A glossy hexagonal shield with a prism shine, light blue."),
    "action-ink-trap": ("icon", True, "A black ink splat with a small spring trap inside, purple accent."),
    "ui-paint": ("icon", False, "A single paint drop, rainbow gradient, flat glossy icon."),
    "ui-trophy": ("icon", False, "A gold trophy cup with a small hexagon map engraving."),
    "board-ocean": ("ocean", False, "Seamless tileable top-down calm sea pattern, sky blue #38BDF8 to #0EA5E9, subtle paper-cut wave lines, opaque background."),
}
for team, (color, symbol) in TEAMS.items():
    ASSETS[f"hq-{team}"] = ("terrain", False,
        f"A compact castle keep with two towers and a big waving flag; roof and flag color {color}; "
        f"flag shows the team symbol {symbol} in white. Keep the castle shape identical across the 5 teams.")
    ASSETS[f"emblem-{team}"] = ("icon", False,
        f"A round coin token in {color} with a thick white rim and the white {symbol} symbol in the middle, flat design.")


def build_prompt(name: str) -> str:
    kind, _, prompt = ASSETS[name]
    style = STYLE.replace("transparent background.", "opaque background.") if kind == "ocean" else STYLE
    return f"{style} {prompt}"


def generate(name: str, key: str, ref: Path | None) -> bytes:
    parts = [{"text": build_prompt(name)}]
    if ref:
        parts.append({"text": "Match the object shape of this reference image exactly; change only the team color and symbol."})
        parts.append({"inlineData": {"mimeType": "image/png", "data": base64.b64encode(ref.read_bytes()).decode()}})
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["IMAGE"]}}
    req = urllib.request.Request(
        ENDPOINT.format(model=MODEL),
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.load(r)
    for cand in data.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            if "inlineData" in part:
                return base64.b64decode(part["inlineData"]["data"])
    raise RuntimeError(f"{name}: 응답에 이미지가 없습니다: {json.dumps(data)[:300]}")


def postprocess(name: str, raw: Image.Image) -> Image.Image:
    kind, outline, _ = ASSETS[name]
    if kind == "ocean":
        return ck.seamless(raw).quantize(colors=128, method=Image.MEDIANCUT, dither=Image.NONE)
    keyed = ck.key_out(raw)
    if kind == "terrain":
        return ck.defringe(ck.fit(keyed, 512, bottom_frac=0.18))
    out = ck.defringe(ck.fit(keyed, 256, pad=0.09 if outline else 0.06))
    return ck.sticker(out) if outline else out


def main():
    p = argparse.ArgumentParser()
    p.add_argument("names", nargs="*", help="에셋 이름 (확장자 없이)")
    p.add_argument("--list", action="store_true", help="에셋 이름 목록 출력")
    p.add_argument("--ref", type=Path, help="형태를 맞출 참고 이미지 (hq-* 권장: hq-coral.png)")
    p.add_argument("--out-dir", type=Path, default=OUT_DIR)
    p.add_argument("--raw-dir", type=Path, default=Path("/tmp/atlas-nb3-raw"))
    a = p.parse_args()
    if a.list or not a.names:
        print("\n".join(sorted(ASSETS)))
        return
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        sys.exit("GEMINI_API_KEY 환경 변수가 없습니다.")
    unknown = [n for n in a.names if n not in ASSETS]
    if unknown:
        sys.exit(f"모르는 에셋 이름: {unknown}. --list로 확인하세요.")
    a.out_dir.mkdir(parents=True, exist_ok=True)
    a.raw_dir.mkdir(parents=True, exist_ok=True)
    for name in a.names:
        png = generate(name, key, a.ref)
        (a.raw_dir / f"{name}.png").write_bytes(png)
        out = postprocess(name, Image.open(io.BytesIO(png)))
        dst = a.out_dir / f"{name}.png"
        out.save(dst, optimize=True)
        print(f"{name}: {out.size[0]}x{out.size[1]} -> {dst}")


if __name__ == "__main__":
    main()
