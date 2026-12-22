#!/usr/bin/env python3
"""BGM·효과음 에셋을 원본에서 내려받아 웹용으로 다시 인코딩한다.

사용법: python3 scripts/audio/build_audio.py [--cache /tmp/lbg-audio-src]
필요: ffmpeg, 네트워크 (raw.githubusercontent.com)

- 효과음: SFX Kit by Wyzowl (CC0 1.0), 커밋 고정.
- 분기점 BGM: Komiku (CC0 1.0) 곡. SoundSafari/CC0-1.0-Music 미러의 Free Music Archive 원본 파일.
- 컬러 아틀라스 BGM은 scripts/audio/build_atlas_bgm.py가 따로 만든다.
결과물은 public/audio/ 에 쓰고, 출처표는 docs/audio-credits.md 에 있다.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "audio"

SFX_COMMIT = "92780e7ab0cdfb557497a988089c47f46e8c7412"
SFX_BASE = f"https://raw.githubusercontent.com/wyzowl/sfx-kit/{SFX_COMMIT}/sounds"
MUSIC_BASE = "https://raw.githubusercontent.com/SoundSafari/CC0-1.0-Music/HEAD/freemusicarchive.org"

# 게임 안 이름 -> (분류 폴더, SFX Kit id)
SFX = {
    "ui-tap": ("interface", "click-tap-medium"),
    "ui-toggle": ("interface", "click-toggle-on-medium"),
    "correct": ("notifications", "notification-success-ding-ding"),
    "wrong": ("notifications", "notification-failure-wobble"),
    "agree": ("notifications", "notification-success-chime"),
    "pass": ("notifications", "notification-success-soft"),
    "blocked": ("notifications", "notification-failure-thud"),
    "coin": ("money", "money-coin-drop"),
    "coins-pour": ("money", "money-coins-pour"),
    "bloom": ("shimmers", "shimmer-medium-sparkle"),
    "fanfare": ("notifications", "notification-success-fanfare"),
    "tick": ("data", "data-tick"),
    "tick-urgent": ("digital", "digital-blip-clear"),
    "time-up": ("time", "time-timer"),
    "phase": ("logo-stings", "sting-playful-short"),
    "phase-big": ("logo-stings", "sting-bold-short"),
    "result": ("logo-stings", "sting-bright-long"),
    "whoosh": ("whooshes", "whoosh-medium-soft"),
    "join": ("pops", "pop-medium-in"),
    "leave": ("pops", "pop-medium-out"),
    "card-flip": ("appear-and-vanish", "appear-flip-quick"),
    "capture": ("pops", "pop-large-in"),
    "crate": ("everyday-props", "props-box-open"),
    "mission": ("notifications", "notification-success-sparkle"),
    "sos": ("notifications", "notification-alert-soft"),
    "drone": ("bounce-spin-zoom", "move-zoom-out"),
    "lightning": ("cinematic-hits", "cinematic-thunder-big"),
    "confetti": ("celebration", "celebration-confetti"),
    "applause": ("celebration", "celebration-applause-small"),
}

# 게임 안 이름 -> FMA 파일 이름
MUSIC = {
    "junction-lobby": "Komiku - Village, 2018.mp3",
    "junction-play": "Komiku - Down the river.mp3",
    "junction-tense": "Komiku - Get Ready.mp3",
    "junction-result": "Komiku - Friends, 2068.mp3",
}


def fetch(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    print("download", url, file=sys.stderr)
    with urllib.request.urlopen(url, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())
    return dest


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout
    return float(out.strip())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default="/tmp/lbg-audio-src")
    args = ap.parse_args()
    cache = Path(args.cache)
    (OUT / "sfx").mkdir(parents=True, exist_ok=True)
    (OUT / "music").mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {"sfx": {}, "music": {}}

    for name, (cat, sid) in SFX.items():
        src = fetch(f"{SFX_BASE}/{cat}/{sid}.wav", cache / "sfx" / f"{sid}.wav")
        dst = OUT / "sfx" / f"{name}.mp3"
        # 모노 96 kbps. 음량은 원본 레벨 그대로 두고 피크만 -1 dBFS로 막는다.
        run(["ffmpeg", "-y", "-i", str(src), "-map", "0:a", "-map_metadata", "-1", "-ac", "1", "-ar", "44100",
             "-af", "alimiter=limit=0.89:level=false", "-codec:a", "libmp3lame", "-b:a", "96k", str(dst)])
        manifest["sfx"][name] = {"source": sid, "bytes": dst.stat().st_size}

    for name, fname in MUSIC.items():
        src = fetch(f"{MUSIC_BASE}/{urllib.parse.quote(fname)}", cache / "music" / fname)
        dst = OUT / "music" / f"{name}.mp3"
        run(["ffmpeg", "-y", "-i", str(src), "-map", "0:a", "-map_metadata", "-1",
             "-af", "loudnorm=I=-18:TP=-1.5:LRA=11", "-ar", "44100", "-ac", "2",
             "-codec:a", "libmp3lame", "-b:a", "96k", str(dst)])
        manifest["music"][name] = {"source": fname, "seconds": round(duration(dst), 1), "bytes": dst.stat().st_size}

    print(json.dumps(manifest, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
