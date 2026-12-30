import { TUNE_NOTES, TUNE_VOICES, notesBetween, type TuneNote } from './jukeboxTune';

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

interface NoiseSpec {
  /** Low-pass cutoff sweep, in Hz. */
  startFreq: number;
  endFreq: number;
  duration: number;
  gain: number;
}

interface ClawMotorVoice {
  osc: OscillatorNode;
  gain: GainNode;
}

interface JukeboxNote {
  osc: OscillatorNode;
  gain: GainNode;
  /** The score's start, which tells the note from every other of its pitch. */
  scoreAt: number;
  hz: number;
  startsAt: number;
  endsAt: number;
}

/** What every jukebox note plays through, and the loudness glide it is on. */
interface JukeboxOutput {
  filter: BiquadFilterNode;
  gain: GainNode;
  from: number;
  to: number;
  glideAt: number;
}

const DEFAULT_VOLUME = 0.5;

/** A single sound of the game set can restart at most this often. */
export const SFX_MIN_INTERVAL_MS = 40;

const CLAW_MOTOR_HZ = 74;
/** A hum that goes on and on, so far below the one-shot sounds. */
export const CLAW_MOTOR_GAIN = 0.005;
/** Fade at each end of the hum, so it does not click. */
const CLAW_MOTOR_RAMP_S = 0.025;

/** The basement's own hum, quieter than a running claw. */
export const BASEMENT_HUM_GAIN = 0.004;

/** V7: the goods lift's motor, a hum lower than the claw's, at its loudest in the car. */
const LIFT_MOTOR_HZ = 52;
export const LIFT_MOTOR_GAIN = 0.03;
/** How long it takes to reach a new loudness, or silence. */
const LIFT_MOTOR_GLIDE_S = 0.15;

/** The trespass alarm's siren: two notes in turn for this long. */
export const ALARM_SECONDS = 1.2;
const ALARM_TONES_HZ = [880, 620] as const;
const ALARM_NOTE_S = 0.2;
const ALARM_GAIN = 0.12;
/** Fade at each end of the siren, and when it is cut short, so it does not click. */
const ALARM_RAMP_S = 0.025;

/** Gain of the whole jukebox tune at full volume. */
export const JUKEBOX_MAX_GAIN = 0.03;
export const JUKEBOX_AUDIBLE_RANGE_M = 20;
export const JUKEBOX_FULL_VOLUME_RANGE_M = 2;
const JUKEBOX_LOOKAHEAD_S = 0.4;
/** How long the tune takes to reach a new loudness, or silence. */
const JUKEBOX_GLIDE_S = 0.3;
/** Too close to the end of a fade to call its notes back in time. */
const JUKEBOX_FADE_END_S = 0.05;
/** Takes the edge off the waves. */
const JUKEBOX_LOWPASS_HZ = 1200;
const LONGEST_TUNE_NOTE_S = Math.max(...TUNE_NOTES.map((note) => note.lengthS));

/** The jukebox's volume in [0, 1] at `distanceM`: full close by, fading so slowly that six are heard nearly all around the building. */
export function jukeboxVolume(distanceM: number): number {
  const volume = (JUKEBOX_AUDIBLE_RANGE_M - distanceM) / (JUKEBOX_AUDIBLE_RANGE_M - JUKEBOX_FULL_VOLUME_RANGE_M);
  return Math.min(1, Math.max(0, volume));
}

/**
 * Fades the tune out as `page` is hidden: no frame runs there to end its long
 * notes. The next frame after it shows again brings the tune back by the clock.
 * Lasts as long as the page, as the game's sound does.
 */
export function silenceJukeboxWhenHidden(
  sound: Pick<SoundManager, 'updateJukebox'>, page: Pick<Document, 'hidden' | 'addEventListener'>,
): void {
  page.addEventListener('visibilitychange', () => {
    if (page.hidden) sound.updateJukebox(0);
  });
}

/** The same for the goods lift's motor. */
export function silenceLiftWhenHidden(
  sound: Pick<SoundManager, 'updateLiftMotor'>, page: Pick<Document, 'hidden' | 'addEventListener'>,
): void {
  page.addEventListener('visibilitychange', () => {
    if (page.hidden) sound.updateLiftMotor(0);
  });
}

/**
 * Procedural Web Audio API sound effects manager with lazy context creation,
 * master volume control, and zero external audio asset dependencies.
 */
export class SoundManager {
  private volume = DEFAULT_VOLUME;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly lastPlayed = new Map<string, number>();
  private motor: ClawMotorVoice | null = null;
  /** The last hum told to stop, which is silent at `silentAt` on the audio clock. */
  private fadingMotor: (ClawMotorVoice & { silentAt: number }) | null = null;
  /** The last siren, which is silent at `silentAt` on the audio clock. */
  private alarm: { osc: OscillatorNode; gain: GainNode; silentAt: number } | null = null;
  /** Jukebox notes that are sounding or still to come. */
  private jukeboxNotes: JukeboxNote[] = [];
  private jukeboxOutput: JukeboxOutput | null = null;
  /** When the last fade to silence is over on the audio clock; null while the tune plays. */
  private jukeboxSilentAt: number | null = null;
  /** The goods lift's hum while it runs, and the loudness it goes to. */
  private hum: ClawMotorVoice | null = null;
  private liftMotor: (ClawMotorVoice & { to: number }) | null = null;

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

  /** `delay` (seconds, on the audio clock) lets it follow another sound. */
  playWin(delay = 0): void {
    this.playSequence([
      { type: 'triangle', startFreq: 523, delay, duration: 0.09, gain: 0.22 },
      { type: 'triangle', startFreq: 659, delay: delay + 0.08, duration: 0.09, gain: 0.22 },
      { type: 'triangle', startFreq: 784, delay: delay + 0.16, duration: 0.09, gain: 0.22 },
      { type: 'sine', startFreq: 1047, delay: delay + 0.24, duration: 0.24, gain: 0.26 },
    ]);
  }

  /** `delay` (seconds, on the audio clock) lets it follow another sound. */
  playLose(delay = 0): void {
    this.playSequence([
      { type: 'sawtooth', startFreq: 311, endFreq: 233, delay, duration: 0.16, gain: 0.16, ramp: 'linear' },
      { type: 'sawtooth', startFreq: 220, endFreq: 138, delay: delay + 0.16, duration: 0.26, gain: 0.18, ramp: 'linear' },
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

  playShot(): void {
    this.playLimited('shot', [
      { type: 'square', startFreq: 1200, endFreq: 260, duration: 0.07, gain: 0.1 },
    ]);
  }

  playTargetHit(): void {
    this.playLimited('targetHit', [
      { type: 'triangle', startFreq: 740, endFreq: 1100, duration: 0.08, gain: 0.2 },
    ]);
  }

  playBullseye(): void {
    this.playLimited('bullseye', [
      { type: 'sine', startFreq: 1568, duration: 0.09, gain: 0.22 },
      { type: 'sine', startFreq: 2349, delay: 0.08, duration: 0.18, gain: 0.24 },
    ]);
  }

  playBomb(): void {
    this.playNoise('bomb', { startFreq: 500, endFreq: 60, duration: 0.55, gain: 0.5 });
  }

  playMiss(): void {
    this.playLimited('miss', [
      { type: 'sine', startFreq: 240, endFreq: 150, delay: 0.06, duration: 0.09, gain: 0.12 },
    ]);
  }

  playPuckWall(): void {
    this.playLimited('puckWall', [
      { type: 'triangle', startFreq: 300, endFreq: 190, duration: 0.045, gain: 0.16 },
    ]);
  }

  /** `speed01` is the impact speed in [0, 1]; harder hits sound higher. */
  playPaddleHit(speed01: number): void {
    const speed = Math.min(1, Math.max(0, speed01 || 0));
    const freq = 360 + speed * 640;
    this.playLimited('paddleHit', [
      { type: 'square', startFreq: freq, endFreq: freq * 0.6, duration: 0.06, gain: 0.1 + speed * 0.08 },
    ]);
  }

  playGoalFor(): void {
    this.playLimited('goalFor', [
      { type: 'square', startFreq: 587, duration: 0.1, gain: 0.14 },
      { type: 'square', startFreq: 880, delay: 0.09, duration: 0.2, gain: 0.16 },
    ]);
  }

  playGoalAgainst(): void {
    this.playLimited('goalAgainst', [
      { type: 'square', startFreq: 294, duration: 0.14, gain: 0.14 },
      { type: 'square', startFreq: 196, delay: 0.13, duration: 0.28, gain: 0.16 },
    ]);
  }

  playFlipper(): void {
    this.playLimited('flipper', [
      { type: 'square', startFreq: 160, endFreq: 90, duration: 0.04, gain: 0.14 },
    ]);
  }

  playBumper(): void {
    this.playLimited('bumper', [
      { type: 'sine', startFreq: 520, endFreq: 1040, duration: 0.09, gain: 0.2 },
    ]);
  }

  playDrain(): void {
    this.playLimited('drain', [
      { type: 'sawtooth', startFreq: 330, endFreq: 55, duration: 0.55, gain: 0.18 },
    ]);
  }

  playExplosion(): void {
    this.playNoise('explosion', { startFreq: 1800, endFreq: 120, duration: 0.3, gain: 0.32 });
  }

  playLifeLost(): void {
    this.playLimited('lifeLost', [
      { type: 'square', startFreq: 392, duration: 0.12, gain: 0.14 },
      { type: 'square', startFreq: 277, delay: 0.12, duration: 0.12, gain: 0.14 },
      { type: 'square', startFreq: 185, delay: 0.24, duration: 0.3, gain: 0.16 },
    ]);
  }

  playPellet(): void {
    this.playLimited('pellet', [
      { type: 'square', startFreq: 620, endFreq: 930, duration: 0.035, gain: 0.07 },
    ]);
  }

  playPowerUp(): void {
    this.playLimited('powerUp', [
      { type: 'square', startFreq: 330, endFreq: 1320, duration: 0.3, gain: 0.13 },
    ]);
  }

  /** The arcade's power goes. */
  playPowerDown(): void {
    this.playLimited('powerDown', [
      { type: 'sawtooth', startFreq: 220, endFreq: 36, duration: 0.8, gain: 0.2 },
    ]);
  }

  /** And it returns; `playPowerUp` is the games'. */
  playPowerBack(): void {
    this.playLimited('powerBack', [
      { type: 'triangle', startFreq: 110, endFreq: 440, duration: 0.5, gain: 0.2 },
    ]);
  }

  playStep(): void {
    this.playLimited('step', [
      { type: 'sine', startFreq: 260, endFreq: 420, duration: 0.05, gain: 0.14 },
    ]);
  }

  playPoint(): void {
    this.playLimited('point', [
      { type: 'sine', startFreq: 1175, duration: 0.05, gain: 0.16 },
      { type: 'sine', startFreq: 1568, delay: 0.045, duration: 0.09, gain: 0.16 },
    ]);
  }

  playCrash(): void {
    this.playNoise('crash', { startFreq: 2600, endFreq: 200, duration: 0.22, gain: 0.3 });
  }

  playCorrect(): void {
    this.playLimited('correct', [
      { type: 'sine', startFreq: 784, duration: 0.07, gain: 0.2 },
      { type: 'sine', startFreq: 1047, delay: 0.06, duration: 0.1, gain: 0.2 },
    ]);
  }

  playCrateLid(): void {
    this.playNoise('crateLid', { startFreq: 1300, endFreq: 145, duration: 0.28, gain: 0.24 });
  }

  playKnock(loudness: number): void {
    this.playNoise('crateKnock', { startFreq: 820, endFreq: 130, duration: 0.14, gain: 0.52 * loudness });
  }

  playFootstep(loudness: number): void {
    this.playNoise('guardStep', { startFreq: 360, endFreq: 90, duration: 0.12, gain: 0.24 * loudness });
  }

  playWrong(): void {
    this.playLimited('wrong', [
      { type: 'sawtooth', startFreq: 160, endFreq: 110, duration: 0.3, gain: 0.18 },
    ]);
  }

  /** Delayed a beat so it can follow a "correct" chime without masking it. */
  playRoundStart(): void {
    this.playLimited('roundStart', [
      { type: 'triangle', startFreq: 440, delay: 0.16, duration: 0.07, gain: 0.16 },
      { type: 'triangle', startFreq: 660, delay: 0.23, duration: 0.12, gain: 0.16 },
    ]);
  }

  playNoteHit(): void {
    this.playLimited('noteHit', [
      { type: 'triangle', startFreq: 880, duration: 0.07, gain: 0.2 },
    ]);
  }

  playNoteMiss(): void {
    this.playLimited('noteMiss', [
      { type: 'sawtooth', startFreq: 140, endFreq: 70, duration: 0.2, gain: 0.18 },
    ]);
  }

  /** The two-tone siren of the trespass alarm. A new one cuts the last one short. */
  playAlarm(): void {
    const audio = this.claim('alarm');
    if (!audio) return;
    const { ctx, master } = audio;
    if (ctx.state === 'suspended') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }
    this.stopAlarm();
    const now = ctx.currentTime;
    const silentAt = now + ALARM_SECONDS;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    for (let i = 0; i < Math.round(ALARM_SECONDS / ALARM_NOTE_S); i++) {
      osc.frequency.setValueAtTime(ALARM_TONES_HZ[i % 2], now + i * ALARM_NOTE_S);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(ALARM_GAIN, now + ALARM_RAMP_S);
    gain.gain.setValueAtTime(ALARM_GAIN, silentAt - ALARM_RAMP_S);
    gain.gain.linearRampToValueAtTime(0.0001, silentAt);
    osc.connect(gain);
    gain.connect(master);
    osc.onended = () => gain.disconnect();
    osc.start(now);
    osc.stop(silentAt);
    this.alarm = { osc, gain, silentAt };
  }

  /** Cuts the siren short, if it is still sounding. */
  stopAlarm(): void {
    const { ctx, alarm } = this;
    this.alarm = null;
    if (!ctx || !alarm || alarm.silentAt <= ctx.currentTime + ALARM_RAMP_S) return;
    const now = ctx.currentTime;
    alarm.gain.gain.cancelScheduledValues(now);
    alarm.gain.gain.setValueAtTime(alarm.gain.gain.value, now);
    alarm.gain.gain.linearRampToValueAtTime(0.0001, now + ALARM_RAMP_S);
    alarm.osc.stop(now + ALARM_RAMP_S);
  }

  /** Starts the looping claw motor hum; it runs until playClawMotorStop(). */
  playClawMotorStart(): void {
    if (this.motor) return;
    const audio = this.ensureContext();
    if (!audio) return;
    this.playClawMotorStop(); // Cuts short a hum still fading out, so two never overlap.
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = 'triangle'; // A sawtooth buzzes, and sounds loud at any level.
    const now = audio.ctx.currentTime;
    osc.frequency.setValueAtTime(CLAW_MOTOR_HZ, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(CLAW_MOTOR_GAIN, now + CLAW_MOTOR_RAMP_S);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start();
    this.motor = { osc, gain };
  }

  /** Fades the hum out over `fadeSeconds`. Stopping again can only shorten a fade. */
  playClawMotorStop(fadeSeconds: number = CLAW_MOTOR_RAMP_S): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const silentAt = now + fadeSeconds;
    const fading = this.fadingMotor && silentAt < this.fadingMotor.silentAt ? this.fadingMotor : null;
    const voice = this.motor ?? fading;
    if (!voice) return;
    const { osc, gain } = voice;
    this.motor = null;
    this.fadingMotor = { osc, gain, silentAt };
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0.0001, silentAt);
    osc.onended = () => gain.disconnect();
    osc.stop(silentAt);
  }

  playClawDrop(): void {
    this.playLimited('clawDrop', [
      { type: 'triangle', startFreq: 700, endFreq: 180, duration: 0.4, gain: 0.08, ramp: 'linear' },
    ]);
  }

  playClawGrab(): void {
    this.playLimited('clawGrab', [
      { type: 'square', startFreq: 190, duration: 0.05, gain: 0.08 },
      { type: 'square', startFreq: 250, delay: 0.06, duration: 0.07, gain: 0.08 },
    ]);
  }

  playLiftTick(): void {
    this.playLimited('liftTick', [
      { type: 'sine', startFreq: 1500, duration: 0.025, gain: 0.08 },
    ]);
  }

  playFumble(): void {
    this.playLimited('fumble', [
      { type: 'triangle', startFreq: 330, endFreq: 120, duration: 0.14, gain: 0.2 },
      { type: 'triangle', startFreq: 240, endFreq: 80, delay: 0.1, duration: 0.18, gain: 0.18 },
    ]);
  }

  /** Two dice rattling, then settling. */
  playDiceRoll(): void {
    this.playLimited(
      'diceRoll',
      [0, 0.09, 0.17, 0.3, 0.46, 0.68].map((delay, i): ToneSpec => (
        { type: 'square', startFreq: i % 2 ? 210 : 280, endFreq: 110, delay, duration: 0.035, gain: 0.11 }
      )),
    );
  }

  playWheelTick(): void {
    this.playLimited('wheelTick', [
      { type: 'square', startFreq: 1800, endFreq: 900, duration: 0.018, gain: 0.07 },
    ]);
  }

  playPegTick(): void {
    this.playLimited('pegTick', [
      { type: 'sine', startFreq: 2100, endFreq: 1500, duration: 0.03, gain: 0.12 },
    ]);
  }

  playScratch(): void {
    this.playNoise('scratch', { startFreq: 6000, endFreq: 2500, duration: 0.14, gain: 0.22 });
  }

  /** Chips placed on, or returned from, the felt. */
  playChip(delay = 0): void {
    this.playLimited('chip', [
      { type: 'triangle', startFreq: 1900, endFreq: 1400, delay, duration: 0.03, gain: 0.14 },
      { type: 'triangle', startFreq: 2500, endFreq: 1900, delay: delay + 0.045, duration: 0.04, gain: 0.12 },
    ]);
  }

  /**
   * Keeps the jukeboxes' tune playing at `volume01`; call every frame. Notes are
   * scheduled a little ahead of the audio clock, which alone sets the tune's
   * place, and 0 silences those too.
   */
  updateJukebox(volume01: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (!(volume01 > 0) || this.volume <= 0) {
      this.silenceJukebox(now);
      return;
    }
    this.jukeboxNotes = this.jukeboxNotes.filter((note) => note.endsAt > now);
    if (this.jukeboxSilentAt !== null) {
      const left = this.jukeboxSilentAt - now;
      if (left > 0 && left < JUKEBOX_FADE_END_S) return;
      // Heard again mid-fade: its notes play on. After it, they are gone.
      if (left > 0) for (const { osc, endsAt } of this.jukeboxNotes) osc.stop(endsAt);
      else this.jukeboxNotes = [];
      this.jukeboxSilentAt = null;
    }
    this.jukeboxOutput ??= this.createJukeboxOutput(this.ctx, this.masterGain);
    this.glideJukebox(this.jukeboxOutput, JUKEBOX_MAX_GAIN * Math.min(1, volume01), now);
    // Looks back as far as a note can last, for those under way after a silence or a stalled frame loop.
    for (const note of notesBetween(now - LONGEST_TUNE_NOTE_S, now + JUKEBOX_LOOKAHEAD_S)) {
      const playing = this.jukeboxNotes.some(({ scoreAt, hz }) => scoreAt === note.startsAtS && hz === note.hz);
      if (!playing) this.scheduleJukeboxNote(this.ctx, this.jukeboxOutput, note, now);
    }
  }

  /** V7: the button of the goods lift, a clunk under the finger. */
  playLiftButton(): void {
    this.playLimited('liftButton', [
      { type: 'square', startFreq: 320, endFreq: 180, duration: 0.05, gain: 0.08 },
      { type: 'sine', startFreq: 620, delay: 0.05, duration: 0.09, gain: 0.1 },
    ]);
  }

  /** V7: its shutter rolls, up or down. `loudness` in [0, 1], here and below. */
  playLiftDoors(loudness: number): void {
    if (loudness > 0) this.playNoise('liftDoors', { startFreq: 900, endFreq: 260, duration: 0.8, gain: 0.3 * Math.min(1, loudness) });
  }

  /** V7: it has arrived. */
  playLiftBell(loudness: number): void {
    if (!(loudness > 0)) return;
    const gain = 0.22 * Math.min(1, loudness);
    this.playLimited('liftBell', [
      { type: 'sine', startFreq: 1175, duration: 0.5, gain },
      { type: 'sine', startFreq: 2350, duration: 0.3, gain: gain / 3 },
    ]);
  }

  /** V7: an elbow or a knee on the tin of the vent, in turn by `count`. */
  playVentKnock(count: number): void {
    this.playLimited('ventKnock', [{ type: 'triangle', startFreq: count % 2 ? 150 : 120, endFreq: 60, duration: 0.14, gain: 0.14 }]);
  }

  /** One quiet mains hum downstairs. Release the voice when the floor goes silent. */
  updateBasementHum(on: boolean): void {
    const { ctx, masterGain, hum } = this;
    if (!ctx || !masterGain) return;
    if (!on || this.volume <= 0) {
      if (!hum) return;
      this.hum = null;
      hum.gain.gain.cancelScheduledValues(ctx.currentTime);
      hum.gain.gain.setValueAtTime(hum.gain.gain.value, ctx.currentTime);
      hum.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.04);
      hum.osc.onended = () => hum.gain.disconnect();
      hum.osc.stop(ctx.currentTime + 0.04);
      return;
    }
    if (hum) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(60, ctx.currentTime);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(BASEMENT_HUM_GAIN, ctx.currentTime + 0.2);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(ctx.currentTime);
    this.hum = { osc, gain };
  }

  /** V7: keeps the goods lift's motor humming; call every frame, 0 for silence. */
  updateLiftMotor(loudness: number): void {
    const { ctx, masterGain, liftMotor } = this;
    if (!ctx || !masterGain) return;
    const to = this.volume > 0 && loudness > 0 ? LIFT_MOTOR_GAIN * Math.min(1, loudness) : 0;
    if ((liftMotor?.to ?? 0) === to) return;
    const now = ctx.currentTime;
    let motor = liftMotor;
    if (!motor) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(LIFT_MOTOR_HZ, now);
      gain.gain.setValueAtTime(0, now);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      motor = this.liftMotor = { osc, gain, to: 0 };
    }
    const { osc, gain } = motor;
    motor.to = to;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + LIFT_MOTOR_GLIDE_S);
    if (to > 0) return;
    this.liftMotor = null;
    osc.onended = () => gain.disconnect();
    osc.stop(now + LIFT_MOTOR_GLIDE_S);
  }

  private createJukeboxOutput(ctx: AudioContext, master: GainNode): JukeboxOutput {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = JUKEBOX_LOWPASS_HZ;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    filter.connect(gain);
    gain.connect(master);
    return { filter, gain, from: 0, to: 0, glideAt: 0 };
  }

  /** Moves the tune's loudness to `to` from wherever the last glide has got to. */
  private glideJukebox(output: JukeboxOutput, to: number, now: number): void {
    if (output.to === to) return;
    const part = Math.min(1, (now - output.glideAt) / JUKEBOX_GLIDE_S);
    output.from += (output.to - output.from) * part;
    output.to = to;
    output.glideAt = now;
    const { gain } = output.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(output.from, now);
    gain.linearRampToValueAtTime(to, now + JUKEBOX_GLIDE_S);
  }

  /** A chord note already under way joins late and softly; a melody note is let go. */
  private scheduleJukeboxNote(
    ctx: AudioContext, output: JukeboxOutput, note: TuneNote & { startsAtS: number }, now: number,
  ): void {
    const { wave, attackS, releaseS, sustain } = TUNE_VOICES[note.voice];
    const late = note.startsAtS < now;
    const startsAt = late ? now : note.startsAtS;
    const peakAt = startsAt + attackS;
    const endsAt = note.startsAtS + note.lengthS;
    const releaseAt = endsAt - releaseS;
    if (late && (note.voice === 'melody' || peakAt >= releaseAt)) return;
    const faded = (peakAt - note.startsAtS - attackS) / (releaseAt - note.startsAtS - attackS);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(note.hz, startsAt);
    gain.gain.value = 0; // A new gain is at 1 until its first event.
    gain.gain.setValueAtTime(0, startsAt);
    gain.gain.linearRampToValueAtTime(note.level * (1 - (1 - sustain) * faded), peakAt);
    gain.gain.linearRampToValueAtTime(note.level * sustain, releaseAt);
    gain.gain.linearRampToValueAtTime(0, endsAt);
    osc.connect(gain);
    gain.connect(output.filter);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(startsAt);
    osc.stop(endsAt);
    this.jukeboxNotes.push({ osc, gain, scoreAt: note.startsAtS, hz: note.hz, startsAt, endsAt });
  }

  /** Fades the tune out, ends its sounding notes there and drops the ones still to come. */
  private silenceJukebox(now: number): void {
    if (!this.jukeboxOutput || this.jukeboxSilentAt !== null) return;
    const silentAt = now + JUKEBOX_GLIDE_S;
    this.glideJukebox(this.jukeboxOutput, 0, now);
    this.jukeboxSilentAt = silentAt;
    this.jukeboxNotes = this.jukeboxNotes.filter(({ osc, gain, startsAt, endsAt }) => {
      if (endsAt <= now) return false;
      if (startsAt > now) {
        osc.stop(now);
        gain.disconnect();
        return false;
      }
      osc.stop(Math.min(endsAt, silentAt));
      return true;
    });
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

  /**
   * The live context if sound `id` may play now: not muted, and not started
   * within the last SFX_MIN_INTERVAL_MS on the AudioContext clock.
   */
  private claim(id: string): { ctx: AudioContext; master: GainNode } | null {
    if (this.volume <= 0) return null;
    const audio = this.ensureContext();
    if (!audio) return null;
    const now = audio.ctx.currentTime;
    const last = this.lastPlayed.get(id);
    if (last !== undefined && (now - last) * 1000 < SFX_MIN_INTERVAL_MS) return null;
    this.lastPlayed.set(id, now);
    return audio;
  }

  private playLimited(id: string, tones: readonly ToneSpec[]): void {
    if (this.claim(id)) this.playSequence(tones);
  }

  /** A burst of low-pass filtered white noise with a decaying envelope. */
  private playNoise(id: string, spec: NoiseSpec): void {
    const audio = this.claim(id);
    if (!audio) return;
    const { ctx, master } = audio;
    if (ctx.state === 'suspended') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }

    const startTime = ctx.currentTime;
    const endTime = startTime + spec.duration;

    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(spec.startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(spec.endFreq, endTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(spec.gain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(startTime);
    source.stop(endTime);
  }

  /** One second of noise from a fixed-seed generator, built once. */
  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed / 2 ** 31 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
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
