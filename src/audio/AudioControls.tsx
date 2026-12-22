import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MUSIC_INFO, soundEngine } from '../../platform/audio/soundEngine.js';
import { SoundIcon } from '../components/icons/GameIcons.js';
import { useAudioSnapshot } from './useAudio.js';
import { placeAudioPanel, type PanelPlace } from './audioPanelPlace.js';
import './audio-controls.css';

/**
 * 교사·전광판 화면의 소리 버튼.
 * 누르면 작은 창이 열린다: 전체 소리, 배경음악 켜기와 음량, 효과음 음량, 지금 곡.
 * 창은 body에 따로 그린다. 상단 바의 글자 규칙(nowrap)과 층 순서(z-index)에 영향을 받지 않게 하기 위해서다.
 * buttonClassName으로 화면마다 쓰는 버튼 모양을 그대로 쓴다.
 */
export const AudioControls: React.FC<{ buttonClassName?: string; buttonStyle?: React.CSSProperties; iconSize?: number }> = ({
  buttonClassName = 'btn btn-sm btn-outline',
  buttonStyle,
  iconSize = 16,
}) => {
  const snap = useAudioSnapshot();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<PanelPlace | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // 키보드로 열었을 때만 창 안의 첫 스위치로 포커스를 옮긴다.
  const focusFirstRef = useRef(false);
  const panelId = useId();

  const updatePlace = useCallback(() => {
    const button = buttonRef.current;
    const panel = panelRef.current;
    if (!button || !panel) return;
    const next = placeAudioPanel(button.getBoundingClientRect(), { width: panel.offsetWidth, height: panel.scrollHeight }, {
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
    });
    setPlace((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight ? prev : next,
    );
  }, []);

  // 타이머 글자 폭이 바뀌면 버튼도 움직인다. 그래서 다시 그릴 때마다 위치를 맞춘다.
  useLayoutEffect(() => {
    if (open) updatePlace();
  });

  useEffect(() => {
    if (!open) return undefined;
    if (focusFirstRef.current) {
      focusFirstRef.current = false;
      panelRef.current?.querySelector<HTMLElement>('input:not([disabled])')?.focus();
    }
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const inside = panelRef.current?.contains(document.activeElement);
      setOpen(false);
      if (inside) buttonRef.current?.focus();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePlace);
    window.addEventListener('scroll', updatePlace, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePlace);
      window.removeEventListener('scroll', updatePlace, true);
    };
  }, [open, updatePlace]);

  const waiting = snap.locked && Boolean(snap.wanted) && !snap.muted && !snap.musicOff;
  const playing = snap.nowPlaying ? MUSIC_INFO[snap.nowPlaying] : null;
  const pct = (v: number) => Math.round(v * 100);

  return (
    <div className="lbg-audio">
      <button
        ref={buttonRef}
        type="button"
        className={`${buttonClassName} lbg-audio-btn${waiting ? ' is-waiting' : ''}`}
        style={buttonStyle}
        aria-label={snap.muted ? '소리 꺼짐 · 소리 설정 열기' : '소리 설정 열기'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(e) => {
          // detail === 0 이면 키보드(Enter/Space)로 누른 것
          focusFirstRef.current = !open && e.detail === 0;
          setOpen((o) => !o);
        }}
      >
        <SoundIcon size={iconSize} muted={snap.muted} />
        {waiting && <span className="lbg-audio-dot" aria-hidden />}
      </button>
      {open && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          className="lbg-audio-panel"
          role="dialog"
          aria-label="소리 설정"
          style={place ?? { left: 0, top: 0, opacity: 0 }}
        >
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
        </div>,
        document.body,
      )}
    </div>
  );
};
