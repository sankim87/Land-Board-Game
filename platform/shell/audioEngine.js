/**
 * Color Atlas Procedural WebAudio BGM & SFX Engine
 * Zero external audio assets — synthesizes lively tabletop adventure BGM across
 * 6 dynamic game states (LOBBY, QUIZ, STRATEGY, REVEAL, FEVER_5R, VICTORY) + 10 SFX.
 */

const NOTE_FREQ = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, C6: 1046.50,
};

const PATTERNS = {
  // Playful bright marimba adventure groove (C major pentatonic)
  LOBBY: {
    bpm: 112,
    leadWave: 'triangle',
    bassWave: 'sine',
    melody: ['C5', null, 'E5', 'G5', 'A5', null, 'G5', 'E5', 'D5', null, 'E5', 'G5', 'E5', null, 'D5', null],
    bass:   ['C3', null, null, 'G3', 'A3', null, null, 'E3', 'F3', null, null, 'C3', 'G3', null, 'D3', null],
    drums:  ['K',  null, 'H',  null, 'S',  null, 'H',  'K',  'K',  null, 'H',  null, 'S',  null, 'H',  null],
  },
  // Energetic Quiz Charge — bouncy focused synth pluck
  QUIZ: {
    bpm: 126,
    leadWave: 'square',
    bassWave: 'triangle',
    melody: ['E5', 'G5', 'E5', 'C5', 'D5', 'F5', 'A5', 'G5', 'E5', 'G5', 'C6', 'A5', 'G5', 'E5', 'D5', null],
    bass:   ['C3', 'C3', 'G3', null, 'F3', 'F3', 'C3', null, 'A3', 'A3', 'E3', null, 'G3', 'G3', 'D3', null],
    drums:  ['K',  'H',  'S',  'H',  'K',  'H',  'S',  'H',  'K',  'H',  'S',  'H',  'K',  'K',  'S',  'H'],
  },
  // Mysterious Tactical Strategy Deploy — tense pizzicato minor groove
  STRATEGY: {
    bpm: 104,
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    melody: ['A4', null, 'C5', null, 'E5', 'D5', 'C5', null, 'B4', null, 'D5', null, 'E5', null, 'G5', null],
    bass:   ['A3', null, null, 'E3', 'A3', null, 'G3', null, 'F3', null, null, 'C3', 'E3', null, 'E3', null],
    drums:  ['K',  null, 'H',  'H',  null, null, 'H',  null, 'K',  null, 'H',  null, 'S',  null, 'H',  'H'],
  },
  // Heroic Conflict Reveal — punchy brassy lead & driving drums
  REVEAL: {
    bpm: 136,
    leadWave: 'sawtooth',
    bassWave: 'square',
    melody: ['G5', 'G5', 'A5', 'G5', 'C6', null, 'B4', 'C5', 'D5', 'E5', 'G5', 'A5', 'G5', null, 'E5', 'G5'],
    bass:   ['C3', 'G3', 'C3', 'G3', 'F3', 'C3', 'F3', 'C3', 'D3', 'A3', 'G3', 'D3', 'C3', 'G3', 'G3', 'B3'],
    drums:  ['K',  'H',  'S',  'K',  'K',  'H',  'S',  'H',  'K',  'K',  'S',  'H',  'K',  'S',  'S',  'K'],
  },
  // 5R Fever Climax — high-octane double-time energy
  FEVER_5R: {
    bpm: 148,
    leadWave: 'sawtooth',
    bassWave: 'square',
    melody: ['C6', 'A5', 'G5', 'E5', 'G5', 'A5', 'C6', null, 'D5', 'G5', 'A5', 'C6', 'A5', 'G5', 'E5', 'G5'],
    bass:   ['C3', 'C3', 'G3', 'G3', 'A3', 'A3', 'E3', 'E3', 'F3', 'F3', 'G3', 'G3', 'C3', 'G3', 'A3', 'B3'],
    drums:  ['K',  'H',  'S',  'K',  'K',  'S',  'K',  'H',  'K',  'H',  'S',  'K',  'S',  'S',  'K',  'S'],
  },
  // Victory Fanfare Loop
  VICTORY: {
    bpm: 120,
    leadWave: 'triangle',
    bassWave: 'sine',
    melody: ['C5', 'E5', 'G5', 'C6', null, 'A5', 'G5', 'C6', 'F5', 'A5', 'G5', 'E5', 'D5', 'G5', 'C6', null],
    bass:   ['C3', null, 'G3', null, 'A3', null, 'E3', null, 'F3', null, 'C3', null, 'G3', null, 'C3', null],
    drums:  ['K',  null, 'S',  null, 'K',  'K',  'S',  'H',  'K',  null, 'S',  null, 'K',  'S',  'K',  'H'],
  },
};

export class AtlasAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.muted = false;
    this.mode = 'LOBBY';
    this.isPlaying = false;
    this.step = 0;
    this.timerId = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.7;
    this.masterGain.connect(this.ctx.destination);

    this.bgmGain = this.ctx.createGain();
    this.bgmGain.gain.value = 0.34;
    this.bgmGain.connect(this.masterGain);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.65;
    this.sfxGain.connect(this.masterGain);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startBgm(mode = 'LOBBY') {
    this.init();
    this.mode = PATTERNS[mode] ? mode : 'LOBBY';
    this.stopBgm();
    if (!this.ctx) return;
    this.isPlaying = true;
    this.step = 0;
    const pat = PATTERNS[this.mode];
    const stepMs = (60 / pat.bpm / 4) * 1000;
    this._tick();
    this.timerId = setInterval(() => this._tick(), stepMs);
  }

  setMode(mode) {
    if (!PATTERNS[mode]) return;
    if (this.isPlaying && this.mode !== mode) {
      this.startBgm(mode);
    } else {
      this.mode = mode;
    }
  }

  stopBgm() {
    this.isPlaying = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  _tick() {
    if (!this.ctx || !this.isPlaying) return;
    const pat = PATTERNS[this.mode];
    const i = this.step % 16;
    const now = this.ctx.currentTime;

    const leadNote = pat.melody[i];
    if (leadNote && NOTE_FREQ[leadNote]) {
      this._playTone(NOTE_FREQ[leadNote], pat.leadWave, 0.14, 0.22, this.bgmGain, now);
    }
    const bassNote = pat.bass[i];
    if (bassNote && NOTE_FREQ[bassNote]) {
      this._playTone(NOTE_FREQ[bassNote], pat.bassWave, 0.2, 0.24, this.bgmGain, now);
    }
    const drum = pat.drums[i];
    if (drum === 'K') this._playKick(now, 0.32);
    else if (drum === 'S') this._playSnare(now, 0.16);
    else if (drum === 'H') this._playHiHat(now, 0.08);

    this.step++;
  }

  _playTone(freq, type, duration, gainPeak, dest, startTime) {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(type === 'sawtooth' ? 1800 : 2800, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  _playKick(t, vol) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  _playSnare(t, vol) {
    const bufferSize = this.ctx.sampleRate * 0.08;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    noise.start(t);
  }

  _playHiHat(t, vol) {
    const bufferSize = this.ctx.sampleRate * 0.03;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.bgmGain);
    noise.start(t);
  }

  // --- 10 Tactical SFX ---
  playSfx(name, arg = 0) {
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'paintSplash':
        this._playTone(280, 'sine', 0.08, 0.4, this.sfxGain, t);
        this._playTone(540, 'triangle', 0.14, 0.35, this.sfxGain, t + 0.04);
        break;
      case 'dominoFlip': {
        const scale = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
        const freq = scale[Math.min(scale.length - 1, Math.max(0, arg))];
        this._playTone(freq, 'triangle', 0.18, 0.45, this.sfxGain, t);
        this._playTone(freq * 1.5, 'sine', 0.15, 0.25, this.sfxGain, t + 0.03);
        break;
      }
      case 'routeBeam':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) =>
          this._playTone(f, 'sine', 0.24, 0.3, this.sfxGain, t + idx * 0.06)
        );
        break;
      case 'shieldClang':
        this._playTone(880, 'triangle', 0.22, 0.42, this.sfxGain, t);
        this._playTone(1318.5, 'sine', 0.28, 0.3, this.sfxGain, t + 0.02);
        break;
      case 'inkBurst':
        this._playTone(190, 'sawtooth', 0.22, 0.4, this.sfxGain, t);
        this._playTone(115, 'square', 0.25, 0.3, this.sfxGain, t + 0.05);
        break;
      case 'targetPing':
        this._playTone(987.77, 'sine', 0.12, 0.35, this.sfxGain, t);
        this._playTone(1479.98, 'sine', 0.16, 0.28, this.sfxGain, t + 0.09);
        break;
      case 'quizCorrect':
        this._playTone(523.25, 'triangle', 0.12, 0.4, this.sfxGain, t);
        this._playTone(659.25, 'triangle', 0.12, 0.4, this.sfxGain, t + 0.08);
        this._playTone(783.99, 'triangle', 0.22, 0.45, this.sfxGain, t + 0.16);
        break;
      case 'quizWrong':
        this._playTone(240, 'sawtooth', 0.16, 0.35, this.sfxGain, t);
        this._playTone(185, 'sawtooth', 0.24, 0.35, this.sfxGain, t + 0.12);
        break;
      case 'countdownTick':
        this._playTone(720, 'square', 0.05, 0.22, this.sfxGain, t);
        break;
      case 'underdogCrate':
        [392, 493.88, 587.33, 783.99].forEach((f, idx) =>
          this._playTone(f, 'triangle', 0.2, 0.38, this.sfxGain, t + idx * 0.07)
        );
        break;
    }
  }
}
