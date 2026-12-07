/**
 * Procedural WebAudio synthesizer for classroom tabletop foley & cues.
 * Zero external audio file dependencies — crisp, latency-free, muteable.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    gainScale = 1,
    slideTo?: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }

    const peak = this.volume * gainScale;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Warm dual-tone train departure whistle */
  playWhistle(): void {
    this.playTone(587.33, 0.28, 'triangle', 0, 0.55);
    this.playTone(739.99, 0.28, 'triangle', 0, 0.45);
    this.playTone(587.33, 0.42, 'triangle', 0.32, 0.5);
    this.playTone(880, 0.42, 'triangle', 0.32, 0.4);
  }

  /** Subtle mechanical rail clack */
  playRailClack(): void {
    this.playTone(180, 0.05, 'square', 0, 0.22, 95);
    this.playTone(210, 0.05, 'square', 0.09, 0.18, 110);
  }

  /** Quiz correct chime */
  playCorrect(): void {
    this.playTone(523.25, 0.14, 'sine', 0, 0.5);
    this.playTone(659.25, 0.16, 'sine', 0.09, 0.5);
    this.playTone(783.99, 0.26, 'triangle', 0.18, 0.55);
  }

  /** Soft quiz wrong thud (non-punitive) */
  playWrong(): void {
    this.playTone(240, 0.16, 'triangle', 0, 0.4, 185);
    this.playTone(185, 0.22, 'triangle', 0.14, 0.35, 155);
  }

  /** Brass bell when two players agree on a pass condition */
  playAgree(): void {
    this.playTone(698.46, 0.18, 'triangle', 0, 0.45);
    this.playTone(1046.5, 0.35, 'sine', 0.1, 0.45);
  }

  /** Crisp emerald pass clear */
  playPass(): void {
    this.playTone(659.25, 0.12, 'sine', 0, 0.4);
    this.playTone(987.77, 0.22, 'sine', 0.08, 0.45);
  }

  /** Blocked train brake stop */
  playBlocked(): void {
    this.playTone(280, 0.15, 'sawtooth', 0, 0.25, 130);
    this.playTone(145, 0.22, 'square', 0.12, 0.2, 110);
  }

  /** Private phone coin clink (used strictly on student private receipts!) */
  playCoin(): void {
    this.playTone(1318.5, 0.1, 'sine', 0, 0.38);
    this.playTone(1760, 0.24, 'sine', 0.08, 0.4);
  }

  /** Plaza surround golden bloom chord */
  playPlazaBloom(): void {
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((n, i) => {
      this.playTone(n, 0.45, 'triangle', i * 0.07, 0.36);
    });
  }

  /** Delivery +4pts ribbon fanfare */
  playDelivery(): void {
    this.playTone(523.25, 0.12, 'triangle', 0, 0.5);
    this.playTone(659.25, 0.12, 'triangle', 0.1, 0.5);
    this.playTone(783.99, 0.14, 'triangle', 0.2, 0.55);
    this.playTone(1046.5, 0.38, 'triangle', 0.3, 0.6);
  }

  /** Countdown tick in final 10 seconds */
  playTick(urgent = false): void {
    this.playTone(urgent ? 880 : 620, 0.05, 'sine', 0, urgent ? 0.32 : 0.18);
  }

  /** Soft UI tap */
  playClick(): void {
    this.playTone(440, 0.04, 'sine', 0, 0.18, 520);
  }
}

export const soundEngine = new SoundEngine();
