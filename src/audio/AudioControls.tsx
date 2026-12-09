import React, { useEffect, useId, useRef, useState } from 'react';
import { MUSIC_INFO, soundEngine } from '../../platform/audio/soundEngine.js';
import { SoundIcon } from '../components/icons/GameIcons.js';
import { useAudioSnapshot } from './useAudio.js';
import './audio-controls.css';

/**
 * 교사·전광판 화면의 소리 버튼.
 * 누르면 작은 창이 열린다: 전체 소리, 배경음악 켜기와 음량, 효과음 음량, 지금 곡.
 * buttonClassName으로 화면마다 쓰는 버튼 모양을 그대로 쓴다.
 */
export const AudioControls: React.FC<{ buttonClassName?: string; buttonStyle?: React.CSSProperties; iconSize?: number }> = ({
  buttonClassName = 'btn btn-sm btn-outline',
  buttonStyle,
  iconSize = 16,
}) => {
  const snap = useAudioSnapshot();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const waiting = snap.locked && Boolean(snap.wanted) && !snap.muted && !snap.musicOff;
  const playing = snap.nowPlaying ? MUSIC_INFO[snap.nowPlaying] : null;
  const pct = (v: number) => Math.round(v * 100);

  return (
    <div className="lbg-audio" ref={rootRef}>
      <button
        type="button"
        className={`${buttonClassName} lbg-audio-btn${waiting ? ' is-waiting' : ''}`}
        style={buttonStyle}
        aria-label={snap.muted ? '소리 꺼짐 · 소리 설정 열기' : '소리 설정 열기'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <SoundIcon size={iconSize} muted={snap.muted} />
        {waiting && <span className="lbg-audio-dot" aria-hidden />}
      </button>
      {open && (
        <div id={panelId} className="lbg-audio-panel" role="dialog" aria-label="소리 설정">
          <label className="lbg-audio-row">
            <span>전체 소리</span>
            <input
              type="checkbox"
              role="switch"
              checked={!snap.muted}
              onChange={(e) => soundEngine.setMuted(!e.target.checked)}
            />
          </label>
          <label className="lbg-audio-row">
            <span>배경음악</span>
            <input
              type="checkbox"
              role="switch"
              checked={!snap.musicOff}
              disabled={snap.muted}
              onChange={(e) => soundEngine.setMusicOff(!e.target.checked)}
            />
          </label>
          <label className="lbg-audio-slider">
            <span>음악 음량 <b>{pct(snap.musicVolume)}</b></span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={pct(snap.musicVolume)}
              disabled={snap.muted || snap.musicOff}
              onChange={(e) => soundEngine.setMusicVolume(Number(e.target.value) / 100)}
            />
          </label>
          <label className="lbg-audio-slider">
            <span>효과음 음량 <b>{pct(snap.sfxVolume)}</b></span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={pct(snap.sfxVolume)}
              disabled={snap.muted}
              onChange={(e) => soundEngine.setSfxVolume(Number(e.target.value) / 100)}
              onPointerUp={() => soundEngine.playCorrect()}
              onKeyUp={() => soundEngine.playCorrect()}
            />
          </label>
          <p className="lbg-audio-now">
            {waiting
              ? '화면을 한 번 누르면 음악이 시작돼요.'
              : playing
                ? `지금 곡: ${playing.title} · ${playing.artist} (CC0)`
                : snap.wanted && !snap.muted && !snap.musicOff
                  ? '다른 창(전광판)에서 음악이 나오고 있어요.'
                  : '음악이 꺼져 있어요.'}
          </p>
        </div>
      )}
    </div>
  );
};
