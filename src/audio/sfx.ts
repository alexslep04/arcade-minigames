interface ToneSpec {
  type: OscillatorType;
  startFreq: number;
  endFreq?: number;
  delay?: number;
  duration: number;
  gain?: number;
  ramp?: 'exp' | 'linear';
}

interface GlobalAudioScope {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

const DEFAULT_VOLUME = 0.5;

/**
 * Procedural Web Audio API sound effects manager with lazy context creation,
 * master volume control, and zero external audio asset dependencies.
 */
export class SoundManager {
  private volume = DEFAULT_VOLUME;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  /**
   * Lazily initializes the AudioContext and resumes it if suspended.
   * Safe to call in environments without Web Audio support (e.g., Node/Vitest).
   */
  unlock(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    if (audio.ctx.state === 'suspended') {
      void Promise.resolve(audio.ctx.resume()).catch(() => {});
    }
  }

  /**
   * Sets the master SFX volume, clamped to [0, 1]. Ignores NaN values.
   */
  setVolume(volume: number): void {
    if (Number.isNaN(volume)) return;
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.masterGain) {
      this.masterGain.gain.value = this.volume;
    }
  }

  /**
   * Returns the current master SFX volume in [0, 1].
   */
  getVolume(): number {
    return this.volume;
  }

  playUiClick(): void {
    this.playSequence([
      { type: 'triangle', startFreq: 900, endFreq: 450, duration: 0.04, gain: 0.15 },
    ]);
  }

  playCoinInsert(): void {
    this.playSequence([
      { type: 'sine', startFreq: 988, duration: 0.07, gain: 0.22 },
      { type: 'sine', startFreq: 1319, delay: 0.055, duration: 0.14, gain: 0.24 },
    ]);
  }

  playTicketPayout(): void {
    this.playSequence([
      { type: 'triangle', startFreq: 523, duration: 0.055, gain: 0.18 },
      { type: 'triangle', startFreq: 659, delay: 0.05, duration: 0.055, gain: 0.18 },
      { type: 'triangle', startFreq: 784, delay: 0.1, duration: 0.055, gain: 0.18 },
      { type: 'triangle', startFreq: 1047, delay: 0.15, duration: 0.11, gain: 0.22 },
    ]);
  }

  playSnakeEat(): void {
    this.playSequence([
      { type: 'square', startFreq: 440, endFreq: 880, duration: 0.09, gain: 0.14 },
    ]);
  }

  playSnakeCrash(): void {
    this.playSequence([
      { type: 'sawtooth', startFreq: 220, endFreq: 55, duration: 0.28, gain: 0.22 },
    ]);
  }

  playBrickHit(): void {
    this.playSequence([
      { type: 'triangle', startFreq: 520, endFreq: 360, duration: 0.06, gain: 0.2 },
    ]);
  }

  playBrickBreak(): void {
    this.playSequence([
      { type: 'square', startFreq: 680, endFreq: 240, duration: 0.09, gain: 0.16 },
      { type: 'triangle', startFreq: 920, endFreq: 320, delay: 0.025, duration: 0.1, gain: 0.18 },
    ]);
  }

  playCardDeal(): void {
    this.playSequence([
      { type: 'triangle', startFreq: 340, endFreq: 160, duration: 0.045, gain: 0.16 },
    ]);
  }

  playWin(): void {
    this.playSequence([
      { type: 'triangle', startFreq: 523, duration: 0.09, gain: 0.22 },
      { type: 'triangle', startFreq: 659, delay: 0.08, duration: 0.09, gain: 0.22 },
      { type: 'triangle', startFreq: 784, delay: 0.16, duration: 0.09, gain: 0.22 },
      { type: 'sine', startFreq: 1047, delay: 0.24, duration: 0.24, gain: 0.26 },
    ]);
  }

  playLose(): void {
    this.playSequence([
      { type: 'sawtooth', startFreq: 311, endFreq: 233, duration: 0.16, gain: 0.16, ramp: 'linear' },
      { type: 'sawtooth', startFreq: 220, endFreq: 138, delay: 0.16, duration: 0.26, gain: 0.18, ramp: 'linear' },
    ]);
  }

  playPaChime(): void {
    this.playSequence([
      { type: 'sine', startFreq: 659, duration: 0.22, gain: 0.22 },
      { type: 'sine', startFreq: 523, delay: 0.2, duration: 0.34, gain: 0.22 },
    ]);
  }

  playShiftBell(): void {
    this.playSequence([
      { type: 'sine', startFreq: 880, duration: 0.45, gain: 0.24 },
      { type: 'sine', startFreq: 1320, duration: 0.35, gain: 0.12 },
    ]);
  }

  private ensureContext(): { ctx: AudioContext; master: GainNode } | null {
    if (this.ctx && this.masterGain) {
      return { ctx: this.ctx, master: this.masterGain };
    }
    if (typeof globalThis === 'undefined') {
      return null;
    }

    const scope = globalThis as unknown as GlobalAudioScope;
    const AudioContextCtor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }

    try {
      const ctx = new AudioContextCtor();
      const master = ctx.createGain();
      master.gain.value = this.volume;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      return { ctx, master };
    } catch {
      return null;
    }
  }

  private playSequence(tones: readonly ToneSpec[]): void {
    if (this.volume <= 0) return;

    const audio = this.ensureContext();
    if (!audio) return;

    if (audio.ctx.state === 'suspended') {
      void Promise.resolve(audio.ctx.resume()).catch(() => {});
    }

    const baseTime = audio.ctx.currentTime;
    for (const tone of tones) {
      const startTime = baseTime + (tone.delay ?? 0);
      const duration = Math.max(0.01, tone.duration);
      const endTime = startTime + duration;
      const attackEnd = startTime + Math.min(0.008, duration * 0.25);

      const osc = audio.ctx.createOscillator();
      const gainNode = audio.ctx.createGain();

      osc.type = tone.type;
      osc.frequency.setValueAtTime(Math.max(1, tone.startFreq), startTime);
      if (tone.endFreq !== undefined) {
        const targetFreq = Math.max(1, tone.endFreq);
        if (tone.ramp === 'linear') {
          osc.frequency.linearRampToValueAtTime(targetFreq, endTime);
        } else {
          osc.frequency.exponentialRampToValueAtTime(targetFreq, endTime);
        }
      }

      const peakGain = Math.max(0.001, tone.gain ?? 0.2);
      gainNode.gain.setValueAtTime(0.0001, startTime);
      gainNode.gain.linearRampToValueAtTime(peakGain, attackEnd);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, endTime);

      osc.connect(gainNode);
      gainNode.connect(audio.master);

      osc.start(startTime);
      osc.stop(endTime + 0.01);
    }
  }
}
