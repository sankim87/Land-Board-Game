#!/usr/bin/env python3
"""컬러 아틀라스 v2 에셋 후처리.

단색 배경(#FF00FF 또는 #00FF00)으로 생성한 이미지를 투명 PNG로 바꾸고 규격 크기에 맞춘다.

사용법:
  python3 scripts/atlas/chroma_key.py <입력.jpg> <출력.png> --kind terrain|icon
  python3 scripts/atlas/chroma_key.py <입력.jpg> <출력.png> --kind icon --outline
  python3 scripts/atlas/chroma_key.py <입력.jpg> <출력.png> --kind ocean

kind 규격 (docs/color-atlas/nano-banana-prompts.md):
  terrain  512x512, 모형 바닥선을 아래에서 18% 위치에 맞춤 (terrain-*, hq-*)
  icon     256x256, 가운데 정렬, 여백 6% (emblem-*, action-*, ui-*)
  ocean    1024x1024 불투명, 이음매 없이 반복되게 가장자리를 섞음
투명 배경을 직접 주는 모델(Nano Banana 3 등)의 PNG를 넣으면 배경 제거는 건너뛴다.
"""
import argparse
from PIL import Image, ImageFilter
import numpy as np


def key_out(img: Image.Image, t0=60.0, t1=150.0) -> Image.Image:
    rgba = np.asarray(img.convert("RGBA")).astype(np.float32)
    if rgba[..., 3].min() < 250:  # 이미 투명 배경
        return img.convert("RGBA")
    rgb = rgba[..., :3]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    alpha = np.clip((dist - t0) / (t1 - t0), 0, 1)
    # 배경색 번짐(spill) 제거: 반투명 가장자리에서 배경 성분을 빼고 다시 나눈다
    a = np.maximum(alpha, 1e-3)[..., None]
    unmixed = (rgb - (1 - a) * bg) / a
    rgb = np.where(alpha[..., None] < 1, np.clip(unmixed, 0, 255), rgb)
    # 마젠타/초록 기운이 남은 가장자리 색 억제
    if bg[1] < 100:  # 마젠타 배경: G가 R,B보다 낮으면 R,B를 G 쪽으로 당김
        lim = np.maximum(rgb[..., 1], np.minimum(rgb[..., 0], rgb[..., 2]) * 0.0 + rgb[..., 1] + 40)
        edge = alpha < 0.98
        for c in (0, 2):
            rgb[..., c] = np.where(edge, np.minimum(rgb[..., c], lim), rgb[..., c])
    else:  # 초록 배경
        lim = np.maximum(rgb[..., 0], rgb[..., 2]) + 10
        rgb[..., 1] = np.where(alpha < 0.98, np.minimum(rgb[..., 1], lim), rgb[..., 1])
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    im = Image.fromarray(out, "RGBA")
    # 1px 가장자리 정리
    a_ch = im.getchannel("A").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    im.putalpha(a_ch)
    return im


def defringe(im: Image.Image, band=3) -> Image.Image:
    """가장자리 band px의 색을 안쪽 불투명 색으로 바꾼다. 알파는 그대로 둔다.

    크로마키 배경색이 1px 선으로 남은 에셋(보라·초록 테두리)을 재생성 없이 고친다.
    """
    im = im.convert("RGBA")
    arr = np.asarray(im).astype(np.float32)
    a = arr[..., 3]
    solid = np.asarray(im.getchannel("A").filter(ImageFilter.MinFilter(band * 2 + 1))) >= 250
    edge = (a > 0) & ~solid
    rgb = arr[..., :3].copy()
    filled = solid.copy()
    acc = rgb * solid[..., None]
    w = solid.astype(np.float32)
    # 안쪽 색을 바깥으로 한 칸씩 번지게 해서 가장자리 픽셀을 채운다
    for _ in range(band + 3):
        ws = np.asarray(Image.fromarray((w * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(1))).astype(np.float32) / 255
        cs = np.stack([np.asarray(Image.fromarray(np.clip(acc[..., c], 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(1))).astype(np.float32) for c in range(3)], -1)
        new = (~filled) & (ws > 0.01)
        col = cs / np.maximum(ws, 1e-3)[..., None]
        acc = np.where(new[..., None], col, acc)
        w = np.where(new, 1.0, w)
        filled |= new
    rgb = np.where((edge & filled)[..., None], acc, rgb)
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), a]).astype(np.uint8), "RGBA")


def fit(im: Image.Image, size: int, bottom_frac=None, pad=0.06) -> Image.Image:
    bbox = im.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
    obj = im.crop(bbox)
    if bottom_frac is None:
        box = size * (1 - 2 * pad)
        s = box / max(obj.size)
        obj = obj.resize((round(obj.width * s), round(obj.height * s)), Image.LANCZOS)
        x, y = (size - obj.width) // 2, (size - obj.height) // 2
    else:
        floor = size * (1 - bottom_frac)
        s = min(size * (1 - 2 * pad) / obj.width, (floor - size * pad) / obj.height)
        obj = obj.resize((round(obj.width * s), round(obj.height * s)), Image.LANCZOS)
        x, y = (size - obj.width) // 2, round(floor - obj.height)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(obj, (x, y))
    return canvas


def sticker(im: Image.Image, px=8) -> Image.Image:
    """어두운 화면에서도 보이도록 흰 스티커 테두리를 두른다 (action-* 아이콘)."""
    a = im.getchannel("A").filter(ImageFilter.MaxFilter(px * 2 + 1)).filter(ImageFilter.GaussianBlur(1))
    base = Image.new("RGBA", im.size, (255, 255, 255, 0))
    base.putalpha(a)
    base.alpha_composite(im)
    return base


def seamless(img: Image.Image, size=1024) -> Image.Image:
    a = np.asarray(img.convert("RGB").resize((size, size), Image.LANCZOS)).astype(np.float32)
    b = np.roll(np.roll(a, size // 2, 0), size // 2, 1)
    t = np.abs(np.linspace(-1, 1, size))
    w = np.maximum(t[:, None], t[None, :])  # 가장자리일수록 1
    w = np.clip((w - 0.55) / 0.45, 0, 1)[..., None]
    return Image.fromarray((a * (1 - w) + b * w).astype(np.uint8), "RGB")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("src"); p.add_argument("dst")
    p.add_argument("--kind", choices=["terrain", "icon", "ocean"], required=True)
    p.add_argument("--outline", action="store_true", help="흰 스티커 테두리 추가")
    p.add_argument("--defringe-only", action="store_true", help="크기는 그대로 두고 가장자리 색 번짐만 제거")
    a = p.parse_args()
    img = Image.open(a.src)
    if a.defringe_only:
        defringe(img).save(a.dst, optimize=True)
        return
    if a.kind == "ocean":
        out = seamless(img)
    elif a.kind == "terrain":
        out = fit(key_out(img), 512, bottom_frac=0.18)
    else:
        out = fit(key_out(img), 256, pad=0.09 if a.outline else 0.06)
        if a.outline:
            out = sticker(out)
    if a.kind == "ocean":
        out = out.quantize(colors=128, method=Image.MEDIANCUT, dither=Image.NONE)
    out.save(a.dst, optimize=True)


if __name__ == "__main__":
    main()
