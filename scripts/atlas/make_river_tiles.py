#!/usr/bin/env python3
"""컬러 아틀라스 강 조각 4종을 만든다 (2026-12-10, San 요청 "강 타일을 미리 만들어 두고 배치").

강 조각은 육각 칸 위에 덮는 투명 PNG다. 칸 바탕(풍경 색·팀 색)은 그대로 보이고 물길만 얹힌다.
조각 4종:
  1. river-spring    샘: 칸 가운데 작은 못 → 왼쪽 변
  2. river-straight  직선: 왼쪽 변 → 오른쪽 변 (가볍게 S자로 흐름)
  3. river-bend      완만한 굽이: 왼쪽 변 → 오른쪽 위 변
  4. river-sharp     급한 굽이: 왼쪽 변 → 왼쪽 위 변
판에서는 이 조각을 60도씩 돌려서 쓴다 (atlasBiomes.ts riverPiece).

규격 (2D·3D 공통):
  - 1024x1024, 뾰족한 위(pointy-top) 육각형, 외접 반지름 500px, 가운데 (512,512)
  - 물길은 변의 가운데에서 변과 수직으로 들어오고 나간다. 변에서의 폭은 늘 같다.
    그래서 어느 조각을 어떻게 돌려 붙여도 이웃 칸과 물길이 이어진다.
  - 육각형 바깥은 잘라 낸다.

재료 (Nano Banana 3, scripts/atlas/river-src/): river-water(물결 질감), river-reeds, river-pebbles, river-lily.
다시 만들기: python3 scripts/atlas/generate_nb3.py river-water river-reeds river-pebbles river-lily --out-dir scripts/atlas/river-src
그다음:     python3 scripts/atlas/make_river_tiles.py
"""
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).resolve().parent / "river-src"
OUT = ROOT / "public/color-atlas/assets/v2"

SS = 2  # 2배로 그린 뒤 줄여서 가장자리를 매끄럽게 한다
N = 1024 * SS
C = N / 2
R = 500 * SS
AP = R * math.sqrt(3) / 2
W = 150 * SS  # 변에서의 물 폭
BANK = 26 * SS  # 양쪽 모래 둑 폭
# 방향 번호 → 화면 각도 (y가 아래). atlasBiomes.ts HEX_DIRS와 같은 순서.
ANG = [0, -60, -120, 180, 120, 60]


def hex_pts(r):
    return [(C + r * math.cos(math.radians(60 * i - 30)), C + r * math.sin(math.radians(60 * i - 30))) for i in range(6)]


def unit(d):
    a = math.radians(ANG[d])
    return math.cos(a), math.sin(a)


def edge(d, f=1.0):
    ux, uy = unit(d)
    return C + AP * f * ux, C + AP * f * uy


def cubic(p0, p1, p2, p3, n=220):
    out = []
    for i in range(n + 1):
        t = i / n
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def path_for(kind):
    """(점 목록, 점마다 폭 배율). 왼쪽 변(방향 3)에서 시작한다."""
    ux, uy = unit(3)
    a_out = edge(3, 1.08)  # 바깥으로 조금 더 그려 자를 때 빈틈이 없게 한다
    a_in = (C + ux * AP * 0.55, C + uy * AP * 0.55)
    if kind == "spring":
        pond = (C + 40 * SS, C - 10 * SS)
        pts = cubic(a_out, a_in, (pond[0] - 160 * SS, pond[1] + 30 * SS), pond)
        widths = [1.0 - 0.35 * (i / (len(pts) - 1)) ** 1.5 for i in range(len(pts))]
        return pts, widths, pond
    other = {"straight": 0, "bend": 1, "sharp": 2}[kind]
    vx, vy = unit(other)
    b_out = edge(other, 1.08)
    k = {"straight": 0.62, "bend": 0.58, "sharp": 0.5}[kind]
    c1 = (C + ux * AP * (1.08 - k), C + uy * AP * (1.08 - k))
    c2 = (C + vx * AP * (1.08 - k), C + vy * AP * (1.08 - k))
    if kind == "straight":
        # 가벼운 S자: 두 제어점을 위아래로 엇갈린다
        c1 = (c1[0], c1[1] - 70 * SS)
        c2 = (c2[0], c2[1] + 70 * SS)
    pts = cubic(a_out, c1, c2, b_out)
    return pts, [1.0] * len(pts), None


def stroke(draw, pts, widths, extra, fill):
    for (x, y), w in zip(pts, widths):
        r = (W * w) / 2 + extra
        draw.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def normal_at(pts, i):
    j = min(len(pts) - 1, i + 1)
    k = max(0, i - 1)
    dx, dy = pts[j][0] - pts[k][0], pts[j][1] - pts[k][1]
    L = math.hypot(dx, dy) or 1
    return -dy / L, dx / L


def sprite(name, size):
    im = Image.open(SRC / f"{name}.png").convert("RGBA")
    return im.resize((size, size), Image.LANCZOS)


def build(kind):
    pts, widths, pond = path_for(kind)
    hexmask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(hexmask).polygon(hex_pts(R), fill=255)

    def mask(extra, pond_r=None):
        m = Image.new("L", (N, N), 0)
        d = ImageDraw.Draw(m)
        stroke(d, pts, widths, extra, 255)
        if pond:
            pr = 112 * SS + extra
            d.ellipse([pond[0] - pr, pond[1] - pr * 0.82, pond[0] + pr, pond[1] + pr * 0.82], fill=255)
        return m

    water_m = mask(0)
    bank_m = mask(BANK)
    shadow_m = mask(BANK + 10 * SS).filter(ImageFilter.GaussianBlur(14 * SS))

    out = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    # 1. 둑 아래 그림자 (칸 바탕 위로 살짝 파인 느낌)
    sh = Image.new("RGBA", (N, N), (40, 60, 30, 0))
    sh.putalpha(shadow_m.point(lambda v: int(v * 0.28)))
    out.alpha_composite(sh)
    # 2. 모래 둑 (종이 두 겹)
    bank = Image.new("RGBA", (N, N), (214, 199, 158, 255))
    bank.putalpha(bank_m)
    out.alpha_composite(bank)
    bank2 = Image.new("RGBA", (N, N), (190, 174, 132, 255))
    bank2.putalpha(mask(BANK * 0.45))
    out.alpha_composite(bank2)
    # 3. 물 (나노바나나 물결 질감을 작게 깔아 반복)
    tex = Image.open(SRC / "river-water.png").convert("RGBA")
    tile = tex.resize((int(380 * SS), int(380 * SS)), Image.LANCZOS)
    water = Image.new("RGBA", (N, N))
    for y in range(0, N, tile.height):
        for x in range(0, N, tile.width):
            water.paste(tile, (x, y))
    # 물결이 너무 도드라지지 않게 단색과 반씩 섞는다
    flat = Image.new("RGBA", (N, N), (87, 182, 228, 255))
    water = Image.blend(water, flat, 0.45)
    water.putalpha(water_m)
    out.alpha_composite(water)
    # 4. 물가 안쪽 짙은 테 (깊이감)
    inner = ImageChops.subtract(water_m, water_m.filter(ImageFilter.MinFilter(15)))
    edge_l = Image.new("RGBA", (N, N), (37, 112, 160, 0))
    edge_l.putalpha(inner.filter(ImageFilter.GaussianBlur(3 * SS)).point(lambda v: int(v * 0.55)))
    out.alpha_composite(edge_l)

    # 5. 소품: 물가에 갈대·조약돌, 물 위에 연잎. 변 가까이(이음매)는 비운다.
    def place(name, size, t, side, off):
        i = int(t * (len(pts) - 1))
        nx, ny = normal_at(pts, i)
        w = W * widths[i] / 2
        x = pts[i][0] + nx * side * (w + off)
        y = pts[i][1] + ny * side * (w + off)
        sp = sprite(name, size)
        out.alpha_composite(sp, (int(x - size / 2), int(y - size / 2)))

    S = SS
    if kind == "spring":
        place("river-reeds", 150 * S, 0.9, 1, 60 * S)
        place("river-pebbles", 96 * S, 0.62, -1, 20 * S)
        lily = sprite("river-lily", 96 * S)
        out.alpha_composite(lily, (int(pond[0] - 10 * S), int(pond[1] - 70 * S)))
    elif kind == "straight":
        place("river-reeds", 140 * S, 0.36, -1, 26 * S)
        place("river-pebbles", 90 * S, 0.62, 1, 14 * S)
        place("river-lily", 84 * S, 0.5, 1, -78 * S)
    elif kind == "bend":
        place("river-reeds", 140 * S, 0.5, -1, 30 * S)
        place("river-pebbles", 90 * S, 0.42, 1, 12 * S)
        place("river-lily", 80 * S, 0.66, -1, -70 * S)
    else:
        place("river-reeds", 130 * S, 0.5, -1, 34 * S)
        place("river-pebbles", 84 * S, 0.5, 1, 16 * S)

    # 6. 육각형 바깥 잘라 내기
    a = ImageChops.multiply(out.getchannel("A"), hexmask)
    out.putalpha(a)
    return out.resize((1024, 1024), Image.LANCZOS)


def main():
    for kind in ["spring", "straight", "bend", "sharp"]:
        im = build(kind)
        dst = OUT / f"river-{kind}.png"
        im.save(dst, optimize=True)
        print(dst)


if __name__ == "__main__":
    main()
