#!/usr/bin/env python3
"""컬러 아틀라스 BGM 4곡을 만들고, 자연스럽게 반복되는 파일로 자른다.

1) 새 원본 4곡 만들기 (환경변수 GEMINI_API_KEY와 ffmpeg 필요):
   python3 scripts/audio/build_atlas_bgm.py generate --masters /tmp/atlas-bgm
   유료 API를 4번 부른다 (곡당 0.10달러, 모두 0.40달러. 2026-12-22 기준).
   본게임 곡(atlas-play)을 먼저 만들고, 나머지 3곡은 그 곡을 음색 참고로 쓴다.
   한 곡만 다시 만들 때는 generate 뒤에 곡 이름을 붙인다. 이때 atlas-play.mp3 원본이 이미 있어야 한다.
2) 원본을 반복 재생용 MP3로 바꾸기 (ffmpeg, numpy 필요):
   python3 scripts/audio/build_atlas_bgm.py build --masters /tmp/atlas-bgm

같은 프롬프트로 다시 만들어도 Lyria는 다른 곡을 준다. 지금 곡의 원본은 docs/audio-credits.md를 본다.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "audio" / "music"
MODEL = "lyria-4"
API = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
SR = 44100
HOP = 512
WIN = 2048
TARGET_LUFS = -18.0

PLAY_PROMPT = (
    "Elegant downtempo electronica, title Wet Paint. 96 BPM, F Lydian. Vibraphone chords, soft marimba ostinato, "
    "warm analog synth pads slowly opening like watercolour, deep round bass, laid-back crisp beat with finger snaps, "
    "small bubbling synth details, a singable 4-bar celesta melody that returns every 32 bars. Calm focus, wonder and "
    "quiet playfulness. Purely instrumental, no vocals. Only mallets, electric piano, synthesizers, strings pads and "
    "drums; no guitar or guitar-like plucked strings. Looping background music for a strategy board game: catchy, "
    "polished, contemporary, leaving room for thinking and talking. Constant tempo, steady dynamics, starts immediately "
    "on beat one without an intro, ends mid-groove with no fade-out and no final chord. Change the arrangement gently "
    "every 16 bars. Length 2 minutes 30 seconds."
)
_NEW = "compose a NEW companion track for the same video game. Purely instrumental, no vocals, no guitar"
_LOOP = (
    "Constant tempo, steady dynamics, starts immediately on beat one without an intro, ends mid-groove with no "
    "fade-out and no final chord."
)
_PALETTE = (
    "Using the sound palette of this instrumental reference (vibraphone, marimba, celesta, warm analog pads, round "
    f"synth bass, crisp electronic beat), {_NEW}. {_LOOP}"
)

# 게임 안 이름 -> (프롬프트, BPM 짐작값, 최소 반복 길이 초). 본게임 곡을 먼저 만들고 나머지는 그 곡의 음색을 따른다.
TRACKS: dict[str, tuple[str, float, float]] = {
    "atlas-play": (PLAY_PROMPT, 97, 100),
    "atlas-lobby": (
        f"{_PALETTE} Title: Mixing the Palette. Lobby music while players join: 90 BPM, F major, light and welcoming, "
        "vibraphone and celesta with soft pads, very light beat, small bubbling details, friendly anticipation. "
        "Length 1 minute 45 seconds.", 90, 55),
    "atlas-tense": (
        f"Using the sound palette of this instrumental reference, {_NEW}, no plucked or strummed strings. {_LOOP} "
        "Title: Last Colour Standing. Final round music, urgent and exciting but playful, never dark or scary, the last "
        "push for territory. Length 2 minutes 10 seconds. 124 BPM, D minor. Energetic drum-and-synth house groove with "
        "electric piano stabs, vibraphone riff, deep round synth bass, synth-brass hits, rising filtered pads, and a "
        "short memorable synth lead melody.", 124, 80),
    "atlas-result": (
        f"{_PALETTE} Title: Gallery Opening. Results music: 104 BPM, F major, warm, proud and celebratory, full "
        "vibraphone and celesta melody, glowing pads, bright synth brass, uplifting relaxed groove with claps, like "
        "admiring a finished painting together. Length 1 minute 20 seconds.", 100, 40),
}


# ---------------------------------------------------------------- 1) 생성
def generate(name: str, masters: Path) -> None:
    masters.mkdir(parents=True, exist_ok=True)
    parts: list[dict] = [{"text": TRACKS[name][0]}]
    if name != "atlas-play":
        if not (masters / "atlas-play.mp3").exists():
            raise SystemExit(f"{name}: 참고할 {masters / 'atlas-play.mp3'}가 없다. 곡 이름 없이 generate를 먼저 실행한다.")
        ref = subprocess.run(
            ["ffmpeg", "-v", "error", "-ss", "40", "-t", "30", "-i", str(masters / "atlas-play.mp3"),
             "-b:a", "192k", "-f", "mp3", "-"], check=True, capture_output=True).stdout
        parts.append({"inlineData": {"mimeType": "audio/mpeg", "data": base64.b64encode(ref).decode()}})
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["AUDIO", "TEXT"]}}
    req = urllib.request.Request(API, json.dumps(body).encode(), {
        "x-goog-api-key": os.environ["GEMINI_API_KEY"], "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        cand = json.load(r)["candidates"][0]
    for p in cand.get("content", {}).get("parts", []):
        if "inlineData" in p:
            (masters / f"{name}.mp3").write_bytes(base64.b64decode(p["inlineData"]["data"]))
            print(name, "saved")
            return
    raise SystemExit(f"{name}: 음원이 오지 않았다 ({cand.get('finishReason')}). 프롬프트를 바꿔 다시 시도한다.")


# ---------------------------------------------------------------- 2) 반복 재생용으로 자르기
def load(path: Path) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


def features(mono: np.ndarray) -> np.ndarray:
    window = np.hanning(WIN)
    edges = np.unique(np.geomspace(3, 1000, 61).astype(int))
    rows = [np.log1p(np.add.reduceat(np.abs(np.fft.rfft(mono[i:i + WIN] * window)), edges)[:-1])
            for i in range(0, len(mono) - WIN, HOP)]
    f = np.array(rows, np.float32)
    return f - f.mean(0)


def find_loop(mono: np.ndarray, bpm_guess: float, min_sec: float) -> tuple[int, int, float, int, float, float]:
    """마디 정수배 길이 중에서 이음매 앞뒤 2마디가 가장 닮은 (시작, 끝)을 샘플 단위로 찾는다."""
    f = features(mono)
    fps = SR / HOP
    onset = np.maximum(np.diff(f, axis=0), 0).sum(1)
    onset -= onset.mean()
    ac = np.fft.irfft(np.abs(np.fft.rfft(onset, 1 << 16)) ** 2)
    ac /= ac[0]

    def pulse(b: float) -> float:
        lags = np.arange(1, 97) * 60 / b * fps
        return float(np.mean(ac[np.round(lags).astype(int)] / (1 - lags / len(onset))))

    grid = np.arange(bpm_guess * 0.9, bpm_guess * 1.1, 0.02)
    bpm = float(grid[np.argmax([pulse(b) for b in grid])])
    bar = 240 / bpm
    w = int(2 * bar * fps)

    def cos(p: np.ndarray, q: np.ndarray) -> float:
        return float(p.ravel() @ q.ravel() / np.linalg.norm(p) / np.linalg.norm(q))

    best = (-9.0, 0, 0.0, 0.0)
    for bars in range(4, 200, 2):
        length = bars * bar
        if length < min_sec:
            continue
        for start in np.arange(w / fps, 30, bar / 8):
            a, b = int(start * fps), int((start + length) * fps)
            if b + w >= len(f):
                break
            sim = min(cos(f[a - w:a], f[b - w:b]), cos(f[a:a + w], f[b:b + w]))
            score = sim + 0.0015 * bars  # 비슷하면 긴 쪽
            if score > best[0]:
                best = (score, bars, float(start), sim)
    _, bars, start, sim = best
    if not bars:
        raise SystemExit("반복할 구간을 찾지 못했다.")

    # 시작점을 가장 가까운 강한 타격으로 옮기고, 끝점은 파형이 겹치는 위치로 맞춘다.
    i, half = int(start * fps), int(bar / 16 * fps) + 1
    i += int(np.argmax(onset[i - half:i + half])) - half
    s = i * HOP + WIN // 2
    e = s + round(bars * bar * SR)
    n, reach = 2 * SR, 3000
    ref, area = mono[s - n // 2:s + n // 2], mono[e - n // 2 - reach:e + n // 2 + reach]
    size = 1 << 19
    c = np.fft.irfft(np.fft.rfft(area, size) * np.conj(np.fft.rfft(ref, size)), size)[:2 * reach + 1]
    k = int(c.argmax())
    hit = area[k:k + n]
    corr = float(c[k] / np.sqrt((ref @ ref) * (hit @ hit)))
    return s, e + k - reach, bpm, bars, sim, corr


def build(name: str, masters: Path) -> None:
    _, bpm_guess, min_sec = TRACKS[name]
    x = load(masters / f"{name}.mp3")
    s, e, bpm, bars, sim, corr = find_loop(x.mean(1), bpm_guess, min_sec)
    # 타격 직전 30ms 동안 끝부분을 처음에 섞는다.
    fade, lead = int(0.03 * SR), int(0.01 * SR)
    s, e = s - fade - lead, e - fade - lead
    t = np.linspace(0, 1, fade)[:, None]
    out, into = (1 - t, t) if corr > 0.6 else (np.cos(t * np.pi / 2), np.sin(t * np.pi / 2))
    y = x[s:e].copy()
    y[:fade] = x[e:e + fade] * out + x[s:s + fade] * into

    pcm = ["-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-"]
    log = subprocess.run(["ffmpeg", "-hide_banner", *pcm, "-af", "ebur128", "-f", "null", "-"],
                         input=y.astype(np.float32).tobytes(), check=True, capture_output=True).stderr.decode()
    lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])
    y *= 10 ** ((TARGET_LUFS - lufs) / 20)
    OUT.mkdir(parents=True, exist_ok=True)
    dst = OUT / f"{name}.mp3"
    subprocess.run(["ffmpeg", "-y", "-v", "error", *pcm, "-map_metadata", "-1", "-codec:a", "libmp3lame",
                    "-b:a", "128k", str(dst)], input=y.astype(np.float32).tobytes(), check=True)
    print(f"{name}: {len(y) / SR:.1f}s, {bpm:.2f} BPM, {bars} bars, similarity {sim:.2f}, wave {corr:.2f}, "
          f"{lufs:.1f} -> {TARGET_LUFS} LUFS, peak {np.abs(y).max():.2f}, {dst.stat().st_size // 1024} KB")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["generate", "build"])
    ap.add_argument("tracks", nargs="*", help="비우면 4곡 모두")
    ap.add_argument("--masters", type=Path, default=Path("/tmp/atlas-bgm"))
    args = ap.parse_args()
    for name in args.tracks or TRACKS:
        (generate if args.command == "generate" else build)(name, args.masters)


if __name__ == "__main__":
    main()
