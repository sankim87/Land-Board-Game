// ============================================================================
// 규칙 극장 (두 게임 공용 전체 화면 규칙 설명)
// - 화면 전체를 무대로 쓴다. 무대는 1600×900 논리 좌표로 그리고 화면 크기에 맞춰 늘리고 줄인다.
// - 장면(scene)은 여러 박자(beat)로 나뉜다. 박자마다 객체가 움직이고 숫자가 뜬다.
// - 무대 아래 자막은 지금 박자의 문장 한 줄만 크게 보여 준다.
// - 자동 재생: 박자마다 약 4초. 장면이 끝나면 다음 장면으로 넘어간다.
// - 전광판 동기화(분기점 교사 리모컨)는 syncedScene/syncedBeat로 받는다. 이때 자동 재생은 끈다.
// ============================================================================
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './rules-theater.css';

export const STAGE_W = 1600;
export const STAGE_H = 900;

export interface TheaterScene {
  id: string;
  /** 위쪽 장면 칩에 쓰는 짧은 이름 */
  chip: string;
  /** 무대 위 큰 제목 */
  title: string;
  /** 박자마다 한 줄 자막. 길이 = 박자 수 */
  lines: string[];
  /** 박자 번호를 받아 무대 객체를 그린다 */
  render: (beat: number) => React.ReactNode;
  /** 학생이 직접 누르는 장면이면 자동 재생을 멈춘다 */
  interactive?: boolean;
}

export interface RulesTheaterProps {
  open: boolean;
  onClose: () => void;
  theme: 'atlas' | 'junction';
  brandIcon: string;
  brandName: string;
  scenes: TheaterScene[];
  /** Q&A 탭 내용. 없으면 탭을 숨긴다. */
  faq?: React.ReactNode;
  faqCount?: number;
  initialTab?: 'guide' | 'faq';
  initialScene?: number;
  /** 외부(교사 리모컨)에서 정한 장면·박자 */
  syncedScene?: number;
  syncedBeat?: number;
  onNavigate?: (scene: number, beat: number) => void;
  /** 전광판 브리핑: Q&A 탭을 숨기고 닫기 버튼을 '건너뛰기'로 바꾼다 */
  projector?: boolean;
  onTick?: () => void;
}

const BEAT_MS = 4200;
const SCENE_END_MS = 5200;
export const beatDuration = (last: boolean) => last ? SCENE_END_MS : BEAT_MS;

function reducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const RulesTheater: React.FC<RulesTheaterProps> = ({
  open,
  onClose,
  theme,
  brandIcon,
  brandName,
  scenes,
  faq,
  faqCount,
  initialTab = 'guide',
  initialScene = 0,
  syncedScene,
  syncedBeat,
  onNavigate,
  projector = false,
  onTick,
}) => {
  const [tab, setTab] = useState<'guide' | 'faq'>(initialTab);
  const [localScene, setLocalScene] = useState(initialScene);
  const [localBeat, setLocalBeat] = useState(0);
  const synced = typeof syncedScene === 'number';
  const [playing, setPlaying] = useState(!synced);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.5);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const sceneIdx = Math.max(0, Math.min(scenes.length - 1, synced ? (syncedScene as number) : localScene));
  const scene = scenes[sceneIdx];
  const maxBeat = scene.lines.length - 1;
  const beat = Math.max(0, Math.min(maxBeat, synced ? syncedBeat ?? 0 : localBeat));
  const isLast = sceneIdx === scenes.length - 1 && beat === maxBeat;

  // 열릴 때마다 처음 상태로
  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setLocalScene(initialScene);
    setLocalBeat(0);
    setPlaying(!synced && !reducedMotion());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const go = useCallback(
    (s: number, b: number) => {
      const ns = Math.max(0, Math.min(scenes.length - 1, s));
      const nb = Math.max(0, Math.min(scenes[ns].lines.length - 1, b));
      setLocalScene(ns);
      setLocalBeat(nb);
      onNavigate?.(ns, nb);
    },
    [scenes, onNavigate],
  );

  const next = useCallback(() => {
    onTick?.();
    if (beat < maxBeat) go(sceneIdx, beat + 1);
    else if (sceneIdx < scenes.length - 1) go(sceneIdx + 1, 0);
  }, [beat, maxBeat, sceneIdx, scenes.length, go, onTick]);

  const prev = useCallback(() => {
    onTick?.();
    if (beat > 0) go(sceneIdx, beat - 1);
    else if (sceneIdx > 0) go(sceneIdx - 1, scenes[sceneIdx - 1].lines.length - 1);
  }, [beat, sceneIdx, scenes, go, onTick]);

  useEffect(() => {
    if (scene.interactive && isLast) setPlaying(false);
  }, [scene.interactive, isLast]);

  // 자동 재생
  useEffect(() => {
    if (!open || !playing || synced || tab !== 'guide' || scene.interactive) return undefined;
    if (isLast) {
      setPlaying(false);
      return undefined;
    }
    const ms = beatDuration(beat === maxBeat);
    const t = window.setTimeout(() => {
      if (beat < maxBeat) go(sceneIdx, beat + 1);
      else go(sceneIdx + 1, 0);
    }, ms);
    return () => window.clearTimeout(t);
  }, [open, playing, synced, tab, scene.interactive, isLast, beat, maxBeat, sceneIdx, go]);

  // 열 때 한 번만 닫기 버튼에 포커스를 두고, 닫을 때 원래 자리로 돌려준다
  useEffect(() => {
    if (!open) return undefined;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      prevFocus?.focus?.();
    };
  }, [open]);

  // 키보드 (문장이 바뀔 때마다 다시 걸리지만 포커스는 건드리지 않는다)
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const root = closeRef.current?.closest('.rt-root');
        const buttons = Array.from(
          root?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex]:not([tabindex="-1"])',
          ) ?? [],
        ).filter((x) => x.getClientRects().length > 0 && getComputedStyle(x).visibility !== 'hidden');
        const first = buttons[0],
          last = buttons.at(-1);
        if (
          first &&
          last &&
          (!root?.contains(document.activeElement) || document.activeElement === (e.shiftKey ? first : last))
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (tab !== 'guide') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        setPlaying(false);
        next();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setPlaying(false);
        prev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, tab, next, prev]);

  // 무대 크기 맞추기
  useLayoutEffect(() => {
    if (!open || tab !== 'guide') return undefined;
    const el = stageBoxRef.current;
    if (!el) return undefined;
    const fit = () => {
      const r = el.getBoundingClientRect();
      setScale(Math.max(0.1, Math.min(r.width / STAGE_W, r.height / STAGE_H)));
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [open, tab]);

  if (!open) return null;

  return (
    <div className={`rt-root rt-theme-${theme}${projector ? ' is-projector' : ''}`} role="dialog" aria-modal="true" aria-label={`${brandName} 규칙 설명`}>
      <header className="rt-top">
        <div className="rt-brand">
          <img src={brandIcon} alt="" />
          <div>
            <span className="rt-kicker">
              {tab === 'guide' ? `${brandName} 규칙 · 장면 ${sceneIdx + 1} / ${scenes.length}` : `${brandName} · 자주 묻는 질문${faqCount ? ` ${faqCount}개` : ''}`}
            </span>
            <h2>{tab === 'guide' ? scene.title : '규칙 Q&A'}</h2>
          </div>
        </div>
        {tab === 'guide' && (
          <nav className="rt-chips" aria-label="장면 목록">
            {scenes.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={`rt-chip${i === sceneIdx ? ' is-now' : i < sceneIdx ? ' is-done' : ''}`}
                aria-current={i === sceneIdx ? 'step' : undefined}
                onClick={() => {
                  onTick?.();
                  go(i, 0);
                }}
              >
                <span className="rt-chip-no">{i + 1}</span>
                <span className="rt-chip-label">{s.chip}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="rt-top-actions">
          {faq && !projector && (
            <div className="rt-tabs" role="tablist" aria-label="설명 종류">
              <button type="button" role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'is-on' : ''} onClick={() => setTab('guide')}>
                그림 설명
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'faq'}
                className={tab === 'faq' ? 'is-on' : ''}
                onClick={() => {
                  setTab('faq');
                  setPlaying(false);
                }}
              >
                Q&amp;A
              </button>
            </div>
          )}
          <button ref={closeRef} type="button" className="rt-close" onClick={onClose} aria-label={projector ? '브리핑 건너뛰기' : '설명 닫기'}>
            {projector ? '건너뛰기' : '×'}
          </button>
        </div>
      </header>

      {tab === 'faq' ? (
        <div className="rt-faq">{faq}</div>
      ) : (
        <>
          <div className="rt-stage-box" ref={stageBoxRef} onClick={() => setPlaying(false)}>
            <div className="rt-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }} data-scene={scene.id}>
              <div className="rt-scene" key={scene.id}>
                {scene.render(beat)}
              </div>
            </div>
            <span className="rt-rotate-hint">휴대폰을 가로로 돌리면 그림이 크게 보여요</span>
          </div>
          <footer className="rt-bottom">
            <p className="rt-caption" aria-live="polite" key={`${scene.id}-${beat}`}>
              <span className="rt-caption-no">{beat + 1}</span>
              {scene.lines[beat]}
            </p>
            <div className="rt-controls">
              <button type="button" className="rt-btn" onClick={() => { setPlaying(false); prev(); }} disabled={sceneIdx === 0 && beat === 0} aria-label="이전">
                ‹ 이전
              </button>
              {!synced && (
                <button
                  type="button"
                  className={`rt-btn rt-play${playing ? ' is-on' : ''}`}
                  onClick={() => {
                    if (!playing && isLast) go(0, 0);
                    setPlaying((p) => !p);
                  }}
                  aria-label={playing ? '자동 재생 멈춤' : '자동 재생'}
                >
                  {playing ? '❚❚ 멈춤' : '▶ 자동'}
                </button>
              )}
              <ol className="rt-beats" aria-label="문장 진행">
                {scene.lines.map((l, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={i === beat ? 'is-now' : i < beat ? 'is-done' : ''}
                      aria-label={`${i + 1}번째 문장`}
                      onClick={() => {
                        setPlaying(false);
                        go(sceneIdx, i);
                      }}
                    />
                  </li>
                ))}
              </ol>
              {isLast ? (
                <button type="button" className="rt-btn is-primary" onClick={onClose}>
                  {projector ? '브리핑 끝내기' : '게임하러 가기'}
                </button>
              ) : (
                <button type="button" className="rt-btn is-primary" onClick={() => { setPlaying(false); next(); }}>
                  다음 ›
                </button>
              )}
            </div>
          </footer>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 무대 부품 (모두 1600×900 논리 좌표, x·y는 가운데 기준)
// ---------------------------------------------------------------------------
export interface SprProps {
  x: number;
  y: number;
  w?: number;
  h?: number;
  rot?: number;
  scale?: number;
  show?: boolean;
  z?: number;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  /** 움직임 시간(초) */
  dur?: number;
  delay?: number;
}

/** 무대 위 객체. 위치·크기·회전이 바뀌면 부드럽게 옮겨 간다. */
export const Spr: React.FC<SprProps> = ({ x, y, w = 120, h = 120, rot = 0, scale = 1, show = true, z, className = '', style, children, dur, delay }) => (
  <div
    className={`rt-spr ${className}`}
    style={{
      width: w,
      height: h,
      transform: `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${rot}deg) scale(${show ? scale : scale * 0.6})`,
      opacity: show ? 1 : 0,
      zIndex: z,
      transitionDuration: dur ? `${dur}s` : undefined,
      transitionDelay: delay ? `${delay}s` : undefined,
      ...style,
    }}
    aria-hidden={show ? undefined : true}
  >
    {children}
  </div>
);

export type PopTone = 'gain' | 'loss' | 'info' | 'gold' | 'block';

/** 튀어 오르는 숫자·도장. trigger 값이 바뀌면 다시 튄다. */
export const Pop: React.FC<{ x: number; y: number; text: React.ReactNode; tone?: PopTone; show?: boolean; size?: number; delay?: number; float?: boolean; trigger?: string | number }> = ({
  x,
  y,
  text,
  tone = 'gain',
  show = true,
  size = 44,
  delay = 0,
  float = false,
  trigger,
}) =>
  show ? (
    <div
      key={trigger}
      className={`rt-pop is-${tone}${float ? ' is-float' : ''}`}
      style={{ left: x, top: y, fontSize: size, animationDelay: `${delay}s` }}
    >
      {text}
    </div>
  ) : null;

/** 무대 전체를 덮는 SVG (선·화살표용) */
export const StageSvg: React.FC<{ children: React.ReactNode; className?: string; z?: number }> = ({ children, className = '', z }) => (
  <svg className={`rt-svg ${className}`} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`} aria-hidden style={{ zIndex: z }}>
    {children}
  </svg>
);

/** 무대 위 설명 딱지 */
export const Tag: React.FC<{ x: number; y: number; children: React.ReactNode; show?: boolean; tone?: 'dark' | 'light' | 'warn' | 'ok'; size?: number }> = ({
  x,
  y,
  children,
  show = true,
  tone = 'dark',
  size = 30,
}) => (
  <div className={`rt-tag is-${tone}${show ? '' : ' is-hidden'}`} style={{ left: x, top: y, fontSize: size }}>
    {children}
  </div>
);

/** 숫자가 바뀌면 굴러 올라가는 카운터 */
export const Counter: React.FC<{ value: number; className?: string }> = ({ value, className = '' }) => {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return undefined;
    if (reducedMotion()) {
      fromRef.current = value;
      setShown(value);
      return undefined;
    }
    const t0 = performance.now();
    const D = 700;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D);
      const v = Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3)));
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else fromRef.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      fromRef.current = value;
    };
  }, [value]);
  return <span className={`rt-counter ${className}`}>{shown}</span>;
};
