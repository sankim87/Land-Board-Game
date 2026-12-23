/**
 * 교실용 사운드 엔진 (두 게임 공통).
 *
 * - 효과음: public/audio/sfx/*.mp3 (CC0 샘플). 샘플이 아직 안 받아졌거나 실패하면
 *   예전처럼 WebAudio 합성음으로 대신 낸다. 그래서 호출하는 쪽은 언제나 바로 소리가 난다.
 * - 배경음악: public/audio/music/*.mp3. setMusic(트랙)으로 바꾸면 1.2초 동안 교차 페이드한다.
 * - 브라우저 자동재생 규칙: 첫 클릭·터치·키 입력 전에는 AudioContext가 잠겨 있다.
 *   잠긴 동안 요청한 음악은 기억해 두었다가 첫 입력 때 시작한다.
 * - 설정(전체 음소거, 음악 음량, 효과음 음량)은 기기마다 localStorage에 저장한다.
 * - 같은 브라우저에 교사 화면과 전광판 창이 함께 열려 있으면, 우선순위가 높은 창 하나만
 *   음악을 튼다 (BroadcastChannel). 음악이 두 겹으로 나는 것을 막는다.
 *
 * 출처·라이선스: docs/audio-credits.md
 */

export type SfxCue =
  | 'ui-tap'
  | 'ui-toggle'
  | 'correct'
  | 'wrong'
  | 'agree'
  | 'pass'
  | 'blocked'
  | 'coin'
  | 'coins-pour'
  | 'bloom'
  | 'fanfare'
  | 'tick'
  | 'tick-urgent'
  | 'time-up'
  | 'phase'
  | 'phase-big'
  | 'result'
  | 'whoosh'
  | 'join'
  | 'leave'
  | 'card-flip'
  | 'capture'
  | 'crate'
  | 'mission'
  | 'sos'
  | 'drone'
  | 'lightning'
  | 'confetti'
  | 'applause';

export const SFX_CUES: SfxCue[] = [
  'ui-tap', 'ui-toggle', 'correct', 'wrong', 'agree', 'pass', 'blocked', 'coin', 'coins-pour',
  'bloom', 'fanfare', 'tick', 'tick-urgent', 'time-up', 'phase', 'phase-big', 'result', 'whoosh',
  'join', 'leave', 'card-flip', 'capture', 'crate', 'mission', 'sos', 'drone', 'lightning',
  'confetti', 'applause',
];

/** 기본으로 미리 받는 효과음 (분기점 교사·전광판·학생 공통). 다른 화면은 preferSfx()로 바꾼다. */
const DEFAULT_PRELOAD: SfxCue[] = [
  'ui-tap', 'correct', 'wrong', 'agree', 'pass', 'blocked', 'coin', 'bloom', 'fanfare',
  'tick', 'tick-urgent', 'join', 'leave', 'whoosh', 'confetti', 'applause', 'crate', 'mission',
];
/** 한 기기가 동시에 받는 효과음 파일 수 (교실 Wi-Fi에 요청이 몰리지 않게) */
const PRELOAD_CONCURRENCY = 3;

/** 샘플마다 원본 레벨이 달라 교실 스피커 기준으로 맞춘 배율 */
const CUE_GAIN: Partial<Record<SfxCue, number>> = {
  'ui-tap': 0.45,
  'ui-toggle': 0.5,
  tick: 0.55,
  'tick-urgent': 0.5,
  lightning: 0.55,
  applause: 0.6,
  confetti: 0.7,
  drone: 0.7,
  whoosh: 0.6,
};

export type MusicTrack =
  | 'junction-lobby'
  | 'junction-play'
  | 'junction-tense'
  | 'junction-result'
  | 'atlas-lobby'
  | 'atlas-play'
  | 'atlas-tense'
  | 'atlas-result';

/** 화면에 보여 줄 곡 정보 (분기점은 Komiku의 CC0 곡, 컬러 아틀라스는 Lyria 4로 만든 곡) */
export const MUSIC_INFO: Record<MusicTrack, { title: string; credit: string }> = {
  'junction-lobby': { title: 'Village, 2018', credit: 'Komiku (CC0)' },
  'junction-play': { title: 'Down the river', credit: 'Komiku (CC0)' },
  'junction-tense': { title: 'Get Ready', credit: 'Komiku (CC0)' },
  'junction-result': { title: 'Friends, 2068', credit: 'Komiku (CC0)' },
  'atlas-lobby': { title: '물감 섞기', credit: 'Lyria 4로 제작' },
  'atlas-play': { title: '번지는 물감', credit: 'Lyria 4로 제작' },
  'atlas-tense': { title: '마지막 한 칸', credit: 'Lyria 4로 제작' },
  'atlas-result': { title: '전시회 여는 날', credit: 'Lyria 4로 제작' },
};

export interface AudioSettings {
  muted: boolean;
  /** 0~1 */
  musicVolume: number;
  /** 0~1 */
  sfxVolume: number;
  /** 배경음악만 끄기 (효과음은 유지) */
  musicOff: boolean;
}

export interface AudioSnapshot extends AudioSettings {
  /** 브라우저가 아직 첫 입력을 기다리는 중 */
  locked: boolean;
  /** 지금 이 창이 틀고 있는 곡 (다른 창이 우선이면 null) */
  nowPlaying: MusicTrack | null;
  /** 이 창이 원하는 곡 */
  wanted: MusicTrack | null;
}

const SETTINGS_KEY = 'lbg.audio.v1';
const DEFAULT_SETTINGS: AudioSettings = { muted: false, musicVolume: 0.45, sfxVolume: 0.8, musicOff: false };
const CROSSFADE_SEC = 1.2;

function assetBase(): string {
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  const base = env?.BASE_URL ?? './';
  return base.endsWith('/') ? base : `${base}/`;
}

function loadSettings(): AudioSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    if (!raw) return { ...DEFAULT_SETTINGS };
    const p = JSON.parse(raw) as Partial<AudioSettings>;
    const clamp = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
    return {
      muted: Boolean(p.muted),
      musicVolume: clamp(p.musicVolume, DEFAULT_SETTINGS.musicVolume),
      sfxVolume: clamp(p.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
      musicOff: Boolean(p.musicOff),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

interface MusicVoice {
  track: MusicTrack;
  el: HTMLAudioElement;
  node: MediaElementAudioSourceNode;
  gain: GainNode;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private settings: AudioSettings = loadSettings();
  private unlocked = false;
  /** 합성음 기본 세기 (예전 값 유지) */
  private synthLevel = 0.35;

  private buffers = new Map<SfxCue, AudioBuffer>();
  private pending = new Map<SfxCue, Promise<void>>();
  private preferred: SfxCue[] = DEFAULT_PRELOAD;
  private unlockHandler: (() => void) | null = null;
  private lastPlayed = new Map<SfxCue, number>();

  private wantedTrack: MusicTrack | null = null;
  private voice: MusicVoice | null = null;
  private musicAllowed = true;
  private listeners = new Set<() => void>();
  private snapshot: AudioSnapshot;

  // 창 사이 음악 우선순위
  private channel: BroadcastChannel | null = null;
  private readonly tabId = Math.random().toString(36).slice(2);
  private priority = 0;
  private peers = new Map<string, { priority: number; at: number }>();
  private heartbeat: number | null = null;

  constructor() {
    this.snapshot = this.makeSnapshot();
    if (typeof window === 'undefined') return;
    this.attachUnlockListeners();
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel('lbg-audio');
        this.channel.onmessage = (e: MessageEvent) => this.onPeer(e.data);
      } catch {
        this.channel = null;
      }
    }
    window.addEventListener('pagehide', () => {
      this.channel?.postMessage({ type: 'bye', id: this.tabId });
    });
  }

  // ------------------------------------------------------------------ 구독 (React useSyncExternalStore)
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): AudioSnapshot => this.snapshot;

  private makeSnapshot(): AudioSnapshot {
    return {
      ...this.settings,
      locked: !this.unlocked,
      nowPlaying: this.voice?.track ?? null,
      wanted: this.wantedTrack,
    };
  }

  private emit(): void {
    this.snapshot = this.makeSnapshot();
    this.listeners.forEach((fn) => fn());
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // 저장 못 해도 이번 세션 동안은 그대로 쓴다
    }
  }

  // ------------------------------------------------------------------ 컨텍스트
  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.duckGain = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.duckGain);
      this.duckGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyGains(true);
    }
    if (this.ctx.state === 'suspended' && this.unlocked) {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private applyGains(immediate = false): void {
    if (!this.ctx || !this.master || !this.sfxBus || !this.musicBus) return;
    const t = this.ctx.currentTime;
    const set = (g: GainNode, v: number) => {
      g.gain.cancelScheduledValues(t);
      if (immediate) g.gain.setValueAtTime(v, t);
      else g.gain.setTargetAtTime(v, t, 0.08);
    };
    set(this.master, this.settings.muted ? 0 : 1);
    set(this.sfxBus, this.settings.sfxVolume);
    const musicOn = !this.settings.musicOff && this.musicAllowed;
    // 사람 귀는 로그 감각이라 슬라이더 값을 제곱해서 쓴다
    set(this.musicBus, musicOn ? this.settings.musicVolume ** 2 : 0);
  }

  private static readonly UNLOCK_EVENTS = ['pointerdown', 'touchend', 'keydown', 'click'] as const;

  private attachUnlockListeners(): void {
    if (typeof window === 'undefined' || this.unlockHandler) return;
    this.unlockHandler = () => this.unlock();
    for (const ev of SoundEngine.UNLOCK_EVENTS) {
      window.addEventListener(ev, this.unlockHandler, { capture: true, passive: true });
    }
  }

  private detachUnlockListeners(): void {
    if (typeof window === 'undefined' || !this.unlockHandler) return;
    for (const ev of SoundEngine.UNLOCK_EVENTS) {
      window.removeEventListener(ev, this.unlockHandler, { capture: true });
    }
    this.unlockHandler = null;
  }

  /** 첫 사용자 입력 때 호출된다. 직접 불러도 된다. */
  unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx) return;
    void ctx.resume().then(() => {
      // 잠금이 풀리면 입력마다 부를 필요가 없다 (자동재생이 다시 막히면 그때 다시 단다)
      if (ctx.state === 'running') this.detachUnlockListeners();
      void this.preloadSfx();
      this.announce();
      this.syncMusic();
      this.emit();
    });
    this.announce();
    this.emit();
  }

  // ------------------------------------------------------------------ 설정
  setMuted(muted: boolean): void {
    this.settings = { ...this.settings, muted };
    this.saveSettings();
    this.announce();
    this.applyGains();
    this.syncMusic();
    this.emit();
  }

  isMuted(): boolean {
    return this.settings.muted;
  }

  setMusicVolume(v: number): void {
    this.settings = { ...this.settings, musicVolume: Math.max(0, Math.min(1, v)) };
    this.saveSettings();
    this.applyGains();
    this.emit();
  }

  setSfxVolume(v: number): void {
    this.settings = { ...this.settings, sfxVolume: Math.max(0, Math.min(1, v)) };
    this.saveSettings();
    this.applyGains();
    this.emit();
  }

  setMusicOff(off: boolean): void {
    this.settings = { ...this.settings, musicOff: off };
    this.saveSettings();
    this.announce();
    this.applyGains();
    this.syncMusic();
    this.emit();
  }

  /** 예전 API 호환: 효과음 음량 */
  setVolume(vol: number): void {
    this.setSfxVolume(vol);
  }

  // ------------------------------------------------------------------ 효과음 샘플
  /**
   * 이 화면에서 자주 쓰는 효과음을 정한다. 잠금이 풀린 뒤 이 목록만 미리 받는다.
   * 목록에 없는 소리는 처음 부를 때 받는다 (그 한 번은 합성음으로 대신한다).
   */
  preferSfx(cues: SfxCue[]): void {
    this.preferred = cues;
    if (this.unlocked) void this.preloadSfx();
  }

  private loadCue(cue: SfxCue): Promise<void> {
    if (this.buffers.has(cue)) return Promise.resolve();
    const existing = this.pending.get(cue);
    if (existing) return existing;
    const ctx = this.ctx;
    if (!ctx || typeof fetch === 'undefined') return Promise.resolve();
    const job = (async () => {
      try {
        const res = await fetch(`${assetBase()}audio/sfx/${cue}.mp3`);
        if (!res.ok) return;
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(cue, buf);
      } catch {
        // 이 소리만 합성음으로 대신한다
      } finally {
        this.pending.delete(cue);
      }
    })();
    this.pending.set(cue, job);
    return job;
  }

  /** 우선 목록을 동시에 3개씩 받는다. */
  preloadSfx(cues: SfxCue[] = this.preferred): Promise<void> {
    if (!this.ensureContext()) return Promise.resolve();
    const queue = cues.filter((c) => !this.buffers.has(c) && !this.pending.has(c));
    const worker = async () => {
      for (let cue = queue.shift(); cue; cue = queue.shift()) await this.loadCue(cue);
    };
    return Promise.all(Array.from({ length: PRELOAD_CONCURRENCY }, worker)).then(() => undefined);
  }

  /**
   * 효과음 한 번. 샘플이 없으면 fallback(합성음)을 부른다.
   * 같은 소리를 60ms 안에 또 부르면 건너뛴다 (겹쳐서 귀가 아프지 않게).
   */
  play(cue: SfxCue, opts: { gain?: number; delay?: number; rate?: number } = {}, fallback?: () => void): void {
    if (this.settings.muted || !this.unlocked) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.lastPlayed.get(cue) ?? -1e9;
    if (!opts.delay && nowMs - last < 60) return;
    this.lastPlayed.set(cue, nowMs);

    const buf = this.buffers.get(cue);
    if (!buf) {
      void this.loadCue(cue);
      fallback?.();
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (opts.rate) src.playbackRate.value = opts.rate;
    const g = ctx.createGain();
    g.gain.value = (CUE_GAIN[cue] ?? 1) * (opts.gain ?? 1);
    src.connect(g);
    g.connect(this.sfxBus);
    src.start(ctx.currentTime + (opts.delay ?? 0));
  }

  /**
   * 여러 소리를 오디오 시계에 미리 걸어 둔다. 화면이 무거워 자바스크립트가 밀려도 박자가 흔들리지 않는다.
   * 돌려주는 함수를 부르면 아직 나지 않은 소리만 취소한다.
   */
  playSeries(items: Array<{ cue: SfxCue; delay: number; gain?: number }>): () => void {
    const ctx = this.settings.muted || !this.unlocked ? null : this.ensureContext();
    if (!ctx || !this.sfxBus) return () => undefined;
    const waiting: Array<{ src: AudioBufferSourceNode; at: number }> = [];
    for (const { cue, delay, gain = 1 } of items) {
      const buf = this.buffers.get(cue);
      if (!buf) {
        void this.loadCue(cue);
        continue;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = (CUE_GAIN[cue] ?? 1) * gain;
      src.connect(g);
      g.connect(this.sfxBus);
      const at = ctx.currentTime + Math.max(0, delay);
      src.start(at);
      waiting.push({ src, at });
    }
    return () => {
      for (const { src, at } of waiting) if (at > ctx.currentTime) src.stop();
    };
  }

  /** 큰 연출 소리가 날 때 음악을 잠깐 줄인다 */
  duck(seconds = 1.4, depth = 0.35): void {
    if (!this.ctx || !this.duckGain) return;
    const t = this.ctx.currentTime;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(depth, t + 0.12);
    g.setValueAtTime(depth, t + seconds);
    g.linearRampToValueAtTime(1, t + seconds + 0.6);
  }

  // ------------------------------------------------------------------ 배경음악
  /**
   * 이 창이 원하는 곡을 정한다. null이면 음악을 끈다.
   * priority: 같은 브라우저의 여러 창 중 큰 값 하나만 실제로 튼다 (전광판 2, 교사 1).
   */
  setMusic(track: MusicTrack | null, priority = 1): void {
    this.priority = track ? priority : 0;
    if (track !== this.wantedTrack) {
      this.wantedTrack = track;
    }
    this.startHeartbeat();
    this.announce();
    this.recomputeAllowed();
    this.syncMusic();
    this.emit();
  }

  private startHeartbeat(): void {
    if (typeof window === 'undefined' || !this.channel) return;
    if (this.wantedTrack && this.heartbeat === null) {
      this.heartbeat = window.setInterval(() => {
        this.announce();
        this.recomputeAllowed();
      }, 1500);
    } else if (!this.wantedTrack && this.heartbeat !== null) {
      window.clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  /**
   * 실제로 음악을 낼 수 있는 창만 우선순위를 알린다.
   * 잠긴(아직 아무도 안 누른) 창이나 음소거·음악 끔 창은 0을 알려 다른 창이 계속 틀게 한다.
   */
  private effectivePriority(): number {
    const canPlay = this.unlocked && !this.settings.muted && !this.settings.musicOff && this.wantedTrack !== null;
    return canPlay ? this.priority : 0;
  }

  private announce(): void {
    this.channel?.postMessage({ type: 'hb', id: this.tabId, priority: this.effectivePriority() });
    this.recomputeAllowed();
  }

  private onPeer(msg: unknown): void {
    if (!msg || typeof msg !== 'object') return;
    const m = msg as { type?: string; id?: string; priority?: number };
    if (!m.id || m.id === this.tabId) return;
    if (m.type === 'bye') this.peers.delete(m.id);
    else if (m.type === 'hb') this.peers.set(m.id, { priority: m.priority ?? 0, at: Date.now() });
    this.recomputeAllowed();
  }

  private recomputeAllowed(): void {
    const now = Date.now();
    const mine = this.effectivePriority();
    let allowed = true;
    for (const [id, p] of this.peers) {
      if (now - p.at > 4500) {
        this.peers.delete(id);
        continue;
      }
      if (p.priority > mine || (p.priority === mine && p.priority > 0 && id > this.tabId)) {
        allowed = false;
      }
    }
    if (allowed !== this.musicAllowed) {
      this.musicAllowed = allowed;
      this.applyGains();
      this.syncMusic();
      this.emit();
    }
  }

  private syncMusic(): void {
    const want =
      this.unlocked && !this.settings.muted && !this.settings.musicOff && this.musicAllowed ? this.wantedTrack : null;
    if ((this.voice?.track ?? null) === want) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.musicBus) return;
    const t = ctx.currentTime;

    const old = this.voice;
    if (old) {
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + CROSSFADE_SEC);
      window.setTimeout(() => {
        old.el.pause();
        old.node.disconnect();
        old.gain.disconnect();
        old.el.removeAttribute('src');
        old.el.load();
      }, CROSSFADE_SEC * 1000 + 100);
      this.voice = null;
    }
    if (!want) {
      this.emit();
      return;
    }
    const el = new Audio(`${assetBase()}audio/music/${want}.mp3`);
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const node = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + CROSSFADE_SEC);
    node.connect(gain);
    gain.connect(this.musicBus);
    this.voice = { track: want, el, node, gain };
    void el.play().catch((err: unknown) => {
      if (this.voice?.el !== el) return;
      // 실패한 곡은 바로 풀어 준다 (노드가 musicBus에 남지 않게)
      node.disconnect();
      gain.disconnect();
      el.removeAttribute('src');
      el.load();
      this.voice = null;
      // 자동재생 거부일 때만 잠금으로 되돌린다. 404·네트워크 오류는 효과음까지 막지 않는다.
      if ((err as { name?: string } | null)?.name === 'NotAllowedError') {
        this.unlocked = false;
        this.attachUnlockListeners();
        this.announce();
      }
      this.emit();
    });
    this.emit();
  }

  // ------------------------------------------------------------------ 합성음 (샘플이 없을 때 대신)
  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    gainScale = 1,
    slideTo?: number,
  ): void {
    if (this.settings.muted || !this.unlocked) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }

    const peak = this.synthLevel * gainScale;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // ------------------------------------------------------------------ 예전 API (분기점 화면들이 쓰는 이름 그대로)
  /** 기차 출발 기적 (기차 소리 CC0 샘플이 없어 합성음 유지) */
  playWhistle(): void {
    this.playTone(587.33, 0.28, 'triangle', 0, 0.55);
    this.playTone(739.99, 0.28, 'triangle', 0, 0.45);
    this.playTone(587.33, 0.42, 'triangle', 0.32, 0.5);
    this.playTone(880, 0.42, 'triangle', 0.32, 0.4);
  }

  /** 선로 덜컹 (합성음 유지) */
  playRailClack(): void {
    this.playTone(180, 0.05, 'square', 0, 0.22, 95);
    this.playTone(210, 0.05, 'square', 0.09, 0.18, 110);
  }

  playCorrect(): void {
    this.play('correct', {}, () => {
      this.playTone(523.25, 0.14, 'sine', 0, 0.5);
      this.playTone(659.25, 0.16, 'sine', 0.09, 0.5);
      this.playTone(783.99, 0.26, 'triangle', 0.18, 0.55);
    });
  }

  playWrong(): void {
    this.play('wrong', {}, () => {
      this.playTone(240, 0.16, 'triangle', 0, 0.4, 185);
      this.playTone(185, 0.22, 'triangle', 0.14, 0.35, 155);
    });
  }

  playAgree(): void {
    this.play('agree', {}, () => {
      this.playTone(698.46, 0.18, 'triangle', 0, 0.45);
      this.playTone(1046.5, 0.35, 'sine', 0.1, 0.45);
    });
  }

  playPass(): void {
    this.play('pass', {}, () => {
      this.playTone(659.25, 0.12, 'sine', 0, 0.4);
      this.playTone(987.77, 0.22, 'sine', 0.08, 0.45);
    });
  }

  playBlocked(): void {
    this.play('blocked', {}, () => {
      this.playTone(280, 0.15, 'sawtooth', 0, 0.25, 130);
      this.playTone(145, 0.22, 'square', 0.12, 0.2, 110);
    });
  }

  /** 학생 개인 영수증 동전 소리 */
  playCoin(): void {
    this.play('coin', {}, () => {
      this.playTone(1318.5, 0.1, 'sine', 0, 0.38);
      this.playTone(1760, 0.24, 'sine', 0.08, 0.4);
    });
  }

  playPlazaBloom(): void {
    this.play('bloom', {}, () => {
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
      notes.forEach((n, i) => this.playTone(n, 0.45, 'triangle', i * 0.07, 0.36));
    });
  }

  playDelivery(): void {
    this.play('fanfare', {}, () => {
      this.playTone(523.25, 0.12, 'triangle', 0, 0.5);
      this.playTone(659.25, 0.12, 'triangle', 0.1, 0.5);
      this.playTone(783.99, 0.14, 'triangle', 0.2, 0.55);
      this.playTone(1046.5, 0.38, 'triangle', 0.3, 0.6);
    });
  }

  /** 마지막 10초 째깍 */
  playTick(urgent = false): void {
    this.play(urgent ? 'tick-urgent' : 'tick', {}, () => {
      this.playTone(urgent ? 880 : 620, 0.05, 'sine', 0, urgent ? 0.32 : 0.18);
    });
  }

  playClick(): void {
    this.play('ui-tap', {}, () => this.playTone(440, 0.04, 'sine', 0, 0.18, 520));
  }
}

export const soundEngine = new SoundEngine();
