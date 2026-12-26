import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALARM_SECONDS,
  CLAW_MOTOR_GAIN,
  JUKEBOX_AUDIBLE_RANGE_M,
  JUKEBOX_FULL_VOLUME_RANGE_M,
  JUKEBOX_MAX_GAIN,
  SFX_MIN_INTERVAL_MS,
  SoundManager,
  jukeboxVolume,
} from '../../src/audio/sfx';

describe('SoundManager', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('initializes with a default volume in (0, 1]', () => {
    const sfx = new SoundManager();
    const volume = sfx.getVolume();
    expect(volume).toBeGreaterThan(0);
    expect(volume).toBeLessThanOrEqual(1);
    expect(volume).toBe(0.5);
  });

  it('clamps volume to [0, 1] and ignores NaN', () => {
    const sfx = new SoundManager();

    sfx.setVolume(-0.5);
    expect(sfx.getVolume()).toBe(0);

    sfx.setVolume(2.5);
    expect(sfx.getVolume()).toBe(1);

    sfx.setVolume(0.75);
    expect(sfx.getVolume()).toBe(0.75);

    sfx.setVolume(Number.NaN);
    expect(sfx.getVolume()).toBe(0.75);
  });

  it('safely handles unlock() and all play*() calls when AudioContext is unavailable', () => {
    const sfx = new SoundManager();

    expect(() => {
      sfx.unlock();
      sfx.setVolume(0.8);
      sfx.playUiClick();
      sfx.playCoinInsert();
      sfx.playTicketPayout();
      sfx.playSnakeEat();
      sfx.playSnakeCrash();
      sfx.playBrickHit();
      sfx.playBrickBreak();
      sfx.playCardDeal();
      sfx.playWin();
      sfx.playLose();
      sfx.playPaChime();
      sfx.playShiftBell();
    }).not.toThrow();
  });

  it('lazily creates AudioContext, syncs master gain, resumes when suspended, and plays all effects', () => {
    const createdOscillators: Array<{
      type: OscillatorType;
      frequency: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> };
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      connect: ReturnType<typeof vi.fn>;
    }> = [];
    const createdGains: Array<{
      gain: { value: number; setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> };
      connect: ReturnType<typeof vi.fn>;
    }> = [];

    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const contextState: { current: AudioContextState } = { current: 'suspended' };

    const AudioContextMock = vi.fn(function (this: Record<string, unknown>) {
      this.currentTime = 1.5;
      Object.defineProperty(this, 'state', {
        get: () => contextState.current,
      });
      this.destination = { id: 'destination' };
      this.resume = resumeMock;
      this.createGain = vi.fn(() => {
        const gainNode = {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
        createdGains.push(gainNode);
        return gainNode;
      });
      this.createOscillator = vi.fn(() => {
        const osc = {
          type: 'sine' as OscillatorType,
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        createdOscillators.push(osc);
        return osc;
      });
    });

    vi.stubGlobal('AudioContext', AudioContextMock);

    const sfx = new SoundManager();
    // Lazy creation: constructor must not instantiate AudioContext
    expect(AudioContextMock).not.toHaveBeenCalled();

    sfx.unlock();
    expect(AudioContextMock).toHaveBeenCalledTimes(1);
    expect(resumeMock).toHaveBeenCalledTimes(1);
    expect(createdGains[0].gain.value).toBe(0.5);

    sfx.setVolume(0.25);
    expect(createdGains[0].gain.value).toBe(0.25);

    contextState.current = 'running';
    sfx.playUiClick();
    sfx.playCoinInsert();
    sfx.playTicketPayout();
    sfx.playSnakeEat();
    sfx.playSnakeCrash();
    sfx.playBrickHit();
    sfx.playBrickBreak();
    sfx.playCardDeal();
    sfx.playWin();
    sfx.playLose();
    sfx.playPaChime();
    sfx.playShiftBell();

    expect(createdOscillators.length).toBeGreaterThanOrEqual(12);
    for (const osc of createdOscillators) {
      expect(osc.connect).toHaveBeenCalled();
      expect(osc.start).toHaveBeenCalled();
      expect(osc.stop).toHaveBeenCalled();
    }

    const oscCountBeforeMute = createdOscillators.length;
    sfx.setVolume(0);
    sfx.playUiClick();
    expect(createdOscillators.length).toBe(oscCountBeforeMute);
  });

  it('falls back to webkitAudioContext when AudioContext is undefined', () => {
    const createOscillator = vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGain = vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }));

    const WebkitAudioContextMock = vi.fn(function (this: Record<string, unknown>) {
      this.currentTime = 0;
      this.state = 'running';
      this.destination = {};
      this.resume = vi.fn();
      this.createGain = createGain;
      this.createOscillator = createOscillator;
    });

    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', WebkitAudioContextMock);

    const sfx = new SoundManager();
    sfx.playUiClick();

    expect(WebkitAudioContextMock).toHaveBeenCalledTimes(1);
    expect(createOscillator).toHaveBeenCalledTimes(1);
  });
});

const ONE_SHOTS = [
  'playShot', 'playTargetHit', 'playBullseye', 'playBomb', 'playMiss',
  'playPuckWall', 'playGoalFor', 'playGoalAgainst',
  'playFlipper', 'playBumper', 'playDrain',
  'playPowerDown', 'playPowerBack',
  'playExplosion', 'playLifeLost', 'playPellet', 'playPowerUp', 'playStep', 'playPoint', 'playCrash',
  'playCorrect', 'playWrong', 'playRoundStart', 'playNoteHit', 'playNoteMiss',
  'playClawDrop', 'playClawGrab', 'playLiftTick', 'playFumble',
  'playDiceRoll', 'playWheelTick', 'playPegTick', 'playScratch', 'playChip',
] as const;

/** Records every source node (oscillator or noise buffer) the manager creates. */
function stubAudio() {
  const clock = { currentTime: 1 };
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() });
  const oscillators: Array<ReturnType<typeof node> & { type: string; frequency: ReturnType<typeof param> }> = [];
  const noises: Array<ReturnType<typeof node>> = [];
  const gains: Array<ReturnType<typeof node> & { gain: ReturnType<typeof param> }> = [];
  vi.stubGlobal('AudioContext', vi.fn(function (this: Record<string, unknown>) {
    Object.defineProperty(this, 'currentTime', { get: () => clock.currentTime });
    this.state = 'running';
    this.sampleRate = 8000;
    this.destination = {};
    this.createGain = () => {
      const gain = { ...node(), gain: param() };
      gains.push(gain);
      return gain;
    };
    this.createOscillator = () => {
      const osc = { ...node(), type: 'sine', frequency: param() };
      oscillators.push(osc);
      return osc;
    };
    this.createBuffer = (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    };
    this.createBufferSource = () => {
      const source = { ...node(), buffer: null };
      noises.push(source);
      return source;
    };
    this.createBiquadFilter = () => ({ ...node(), type: 'lowpass', frequency: param() });
  }));
  const voices = () => oscillators.length + noises.length;
  return { clock, oscillators, noises, gains, voices };
}

describe('SoundManager game sound set', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('playPuckWall twice within 40 ms schedules one voice', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    expect(SFX_MIN_INTERVAL_MS).toBe(40);

    sfx.playPuckWall();
    audio.clock.currentTime += 0.039;
    sfx.playPuckWall();
    expect(audio.voices()).toBe(1);

    audio.clock.currentTime += 0.002;
    sfx.playPuckWall();
    expect(audio.voices()).toBe(2);
  });

  it('limits each sound separately', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playPuckWall();
    sfx.playFlipper();
    expect(audio.voices()).toBe(2);
  });

  it.each(ONE_SHOTS)('%s schedules a voice, and is silent when muted', (method) => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx[method]();
    expect(audio.voices()).toBeGreaterThan(0);

    const before = audio.voices();
    audio.clock.currentTime += 1;
    sfx.setVolume(0);
    sfx[method]();
    expect(audio.voices()).toBe(before);
  });

  it('the bomb is a noise burst', () => {
    const audio = stubAudio();
    new SoundManager().playBomb();
    expect(audio.noises).toHaveLength(1);
  });

  it('paddle hit pitch scales with impact speed', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playPaddleHit(0);
    audio.clock.currentTime += 1;
    sfx.playPaddleHit(1);
    const [soft, hard] = audio.oscillators.map(
      (osc) => osc.frequency.setValueAtTime.mock.calls[0][0] as number,
    );
    expect(hard).toBeGreaterThan(soft);
  });

  it('the claw motor is a single looping hum that stop ends', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playClawMotorStart();
    sfx.playClawMotorStart();
    expect(audio.oscillators).toHaveLength(1);
    const [motor] = audio.oscillators;
    expect(motor.start).toHaveBeenCalledTimes(1);
    expect(motor.stop).not.toHaveBeenCalled();

    sfx.playClawMotorStop();
    sfx.playClawMotorStop();
    expect(motor.stop).toHaveBeenCalledTimes(1);

    sfx.playClawMotorStart();
    expect(audio.oscillators).toHaveLength(2);
  });

  it('the claw motor hum ramps in and out instead of clicking', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playClawMotorStart();
    const motor = audio.oscillators[0];
    const envelope = audio.gains[audio.gains.length - 1];
    const { setValueAtTime, linearRampToValueAtTime, cancelScheduledValues } = envelope.gain;

    expect(setValueAtTime.mock.calls[0]).toEqual([0.0001, 1]);
    const [level, rampedInAt] = linearRampToValueAtTime.mock.calls[0];
    expect(level).toBeGreaterThan(0.01);
    expect(rampedInAt - 1).toBeGreaterThanOrEqual(0.02);
    expect(rampedInAt - 1).toBeLessThanOrEqual(0.03);

    audio.clock.currentTime = 2;
    sfx.playClawMotorStop();
    expect(cancelScheduledValues).toHaveBeenCalledWith(2);
    const [floor, silentAt] = linearRampToValueAtTime.mock.calls[1];
    expect(floor).toBe(0.0001);
    expect(silentAt - 2).toBeGreaterThanOrEqual(0.02);
    expect(silentAt - 2).toBeLessThanOrEqual(0.03);
    // The source outlives the fade, and the gain is released only after it.
    expect(motor.stop.mock.calls[0][0]).toBeGreaterThanOrEqual(silentAt);
    expect(envelope.disconnect).not.toHaveBeenCalled();
    (motor as unknown as { onended: () => void }).onended();
    expect(envelope.disconnect).toHaveBeenCalledTimes(1);
  });

  it('the claw motor hum plays at a quarter of its old level', () => {
    const audio = stubAudio();
    new SoundManager().playClawMotorStart();
    const envelope = audio.gains[audio.gains.length - 1];
    expect(envelope.gain.linearRampToValueAtTime.mock.calls[0][0]).toBe(0.0175);
    expect(CLAW_MOTOR_GAIN).toBe(0.0175);
  });

  it('playClawMotorStop fades over the time it is given', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playClawMotorStart();
    const envelope = audio.gains[audio.gains.length - 1];
    audio.clock.currentTime = 2;
    sfx.playClawMotorStop(0.5);
    expect(envelope.gain.linearRampToValueAtTime.mock.calls[1]).toEqual([0.0001, 2.5]);
    expect(audio.oscillators[0].stop.mock.calls[0][0]).toBeGreaterThanOrEqual(2.5);
  });

  it('a second stop cuts a long claw motor fade short, and never lengthens one', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playClawMotorStart();
    const [motor] = audio.oscillators;
    audio.clock.currentTime = 2;
    sfx.playClawMotorStop(0.5);
    audio.clock.currentTime = 2.1;
    sfx.playClawMotorStop();
    expect(motor.stop).toHaveBeenCalledTimes(2);
    expect(motor.stop.mock.calls[1][0]).toBeCloseTo(2.125);

    sfx.playClawMotorStop(0.5);
    audio.clock.currentTime = 3;
    sfx.playClawMotorStop();
    expect(motor.stop).toHaveBeenCalledTimes(2);
  });

  it('restarting the claw motor during a fade cuts the old hum short', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.playClawMotorStart();
    audio.clock.currentTime = 2;
    sfx.playClawMotorStop(0.5);
    audio.clock.currentTime = 2.1;
    sfx.playClawMotorStart();
    const [old, current] = audio.oscillators;
    expect(old.stop.mock.calls[1][0]).toBeCloseTo(2.125);
    expect(current.stop).not.toHaveBeenCalled();
    sfx.playClawMotorStop();
    expect(current.stop).toHaveBeenCalledTimes(1);
  });

  it('no claw sound is louder than the other games\' sounds', () => {
    /** The loudest level any voice of `play` reaches; the first gain is the master. */
    const peakGain = (play: (sfx: SoundManager) => void) => {
      const audio = stubAudio();
      play(new SoundManager());
      return Math.max(...audio.gains.slice(1).flatMap(({ gain }) => [
        ...gain.setValueAtTime.mock.calls,
        ...gain.linearRampToValueAtTime.mock.calls,
        ...gain.exponentialRampToValueAtTime.mock.calls,
      ].map(([level]) => level as number)));
    };
    const drop = peakGain((sfx) => sfx.playClawDrop());
    const grab = peakGain((sfx) => sfx.playClawGrab());
    const hum = peakGain((sfx) => sfx.playClawMotorStart());
    expect([drop, grab, hum]).toEqual([0.08, 0.08, 0.0175]);

    const others = ONE_SHOTS.filter((method) => !method.startsWith('playClaw'))
      .map((method) => peakGain((sfx) => sfx[method]()))
      .sort((a, b) => a - b);
    const median = others[Math.floor(others.length / 2)];
    for (const level of [drop, grab, hum]) expect(level).toBeLessThanOrEqual(median);
  });

  it('playLose can be scheduled later on the audio clock', () => {
    const audio = stubAudio();
    new SoundManager().playLose(0.15);
    expect(audio.oscillators[0].start.mock.calls[0][0]).toBeCloseTo(1.15);
    expect(audio.oscillators[1].start.mock.calls[0][0]).toBeCloseTo(1.31);
  });

  it('new sounds are safe without Web Audio', () => {
    const sfx = new SoundManager();
    expect(() => {
      for (const method of ONE_SHOTS) sfx[method]();
      sfx.playPaddleHit(0.5);
      sfx.playClawMotorStart();
      sfx.playClawMotorStop();
    }).not.toThrow();
  });
});

describe('the power going and coming back', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('playPowerDown and playPowerBack schedule their tones', () => {
    const { oscillators } = stubAudio();
    const sfx = new SoundManager();
    sfx.playPowerDown();
    sfx.playPowerBack();
    const tones = oscillators.map(({ type, frequency, start, stop }) => {
      const [from] = frequency.setValueAtTime.mock.calls[0];
      const [to] = frequency.exponentialRampToValueAtTime.mock.calls[0];
      return { type, rises: to > from, start: start.mock.calls[0][0], stop: stop.mock.calls[0][0] };
    });
    expect(tones).toMatchObject([{ type: 'sawtooth', rises: false, start: 1 }, { type: 'triangle', rises: true, start: 1 }]);
    // 0.8 s and 0.5 s, and the voice's own short tail.
    expect(tones[0].stop - 1).toBeGreaterThanOrEqual(0.8);
    expect(tones[0].stop - 1).toBeLessThan(0.9);
    expect(tones[1].stop - 1).toBeGreaterThanOrEqual(0.5);
    expect(tones[1].stop - 1).toBeLessThan(0.6);
  });
});

describe('the alarm siren', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('playAlarm schedules a two-tone siren', () => {
    const { oscillators, gains } = stubAudio();
    const sfx = new SoundManager();
    sfx.playAlarm();
    expect(ALARM_SECONDS).toBe(1.2);
    expect(oscillators).toHaveLength(1);
    const [siren] = oscillators;
    const steps = siren.frequency.setValueAtTime.mock.calls as [number, number][];
    // Two notes in turn, from now to the end.
    expect(new Set(steps.map(([hz]) => hz)).size).toBe(2);
    steps.forEach(([hz], i) => { if (i > 0) expect(hz).not.toBe(steps[i - 1][0]); });
    expect(steps.length).toBeGreaterThanOrEqual(4);
    expect(steps[0][1]).toBe(1);
    expect(steps[steps.length - 1][1]).toBeLessThan(2.2);
    expect(siren.start).toHaveBeenCalledExactlyOnceWith(1);
    expect(siren.stop.mock.calls[0][0]).toBeCloseTo(2.2);
    // It ends silent, and its nodes go with it.
    const gain = gains[1];
    const [level, at] = gain.gain.linearRampToValueAtTime.mock.calls.at(-1)!;
    expect(level).toBeLessThan(0.001);
    expect(at).toBeCloseTo(2.2);
    (siren as unknown as { onended(): void }).onended();
    expect(gain.disconnect).toHaveBeenCalled();
  });

  it('a second alarm cuts the first short, and stopAlarm silences it early', () => {
    const { clock, oscillators } = stubAudio();
    const sfx = new SoundManager();
    sfx.playAlarm();
    clock.currentTime = 1.5;
    sfx.playAlarm();
    expect(oscillators).toHaveLength(2);
    expect(oscillators[0].stop.mock.calls.at(-1)![0]).toBeLessThan(1.6);
    clock.currentTime = 1.8;
    sfx.stopAlarm();
    expect(oscillators[1].stop.mock.calls.at(-1)![0]).toBeLessThan(1.9);
    // Stopping again, or when it has run out, does nothing.
    const stops = oscillators[1].stop.mock.calls.length;
    sfx.stopAlarm();
    expect(oscillators[1].stop).toHaveBeenCalledTimes(stops);
    sfx.playAlarm();
    clock.currentTime = 5;
    sfx.stopAlarm();
    expect(oscillators[2].stop).toHaveBeenCalledTimes(1);
  });

  it('is silent when muted and safe without Web Audio', () => {
    const { oscillators } = stubAudio();
    const muted = new SoundManager();
    muted.setVolume(0);
    muted.playAlarm();
    expect(oscillators).toHaveLength(0);
    vi.unstubAllGlobals();
    const sfx = new SoundManager();
    expect(() => { sfx.playAlarm(); sfx.stopAlarm(); }).not.toThrow();
  });
});

describe('the jukebox tune', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('jukeboxVolume is 1 within 2 m and falls to 0 at 12 m', () => {
    expect([JUKEBOX_FULL_VOLUME_RANGE_M, JUKEBOX_AUDIBLE_RANGE_M]).toEqual([2, 12]);
    expect([0, 2, 7, 12, 20].map(jukeboxVolume)).toEqual([1, 1, 0.5, 0, 0]);
  });

  it('updateJukebox schedules notes ahead at a gain no louder than 0.03, and nothing at 0', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.updateJukebox(1);
    expect(audio.voices()).toBe(0); // Not unlocked yet.
    sfx.unlock();
    sfx.updateJukebox(0);
    expect(audio.voices()).toBe(0);

    const starts = () => audio.oscillators.map((o) => o.start.mock.calls[0][0] as number);
    sfx.updateJukebox(1);
    expect(starts()).toEqual([1, 1.25]);
    // Every frame of two bars: one note each 0.25 s, never more than 0.4 s ahead.
    for (let frame = 1; frame <= 240; frame++) {
      audio.clock.currentTime = 1 + frame / 60;
      sfx.updateJukebox(1);
      expect(Math.max(...starts())).toBeLessThanOrEqual(audio.clock.currentTime + 0.4 + 1e-9);
    }
    starts().forEach((at, i) => expect(at).toBeCloseTo(1 + i * 0.25, 6));
    expect(audio.oscillators).toHaveLength(18);
    expect(audio.oscillators.every((o) => o.type === 'triangle')).toBe(true);
    // An 8-note phrase that repeats.
    const pitches = audio.oscillators.map((o) => o.frequency.setValueAtTime.mock.calls[0][0]);
    expect(pitches.slice(8, 16)).toEqual(pitches.slice(0, 8));

    expect(JUKEBOX_MAX_GAIN).toBe(0.03);
    const peaks = () => audio.gains.slice(1).map((g) => Math.max(...[
      ...g.gain.setValueAtTime.mock.calls,
      ...g.gain.linearRampToValueAtTime.mock.calls,
      ...g.gain.exponentialRampToValueAtTime.mock.calls,
    ].map(([level]) => level as number)));
    for (const peak of peaks()) expect(peak).toBeCloseTo(0.03, 9);
    audio.clock.currentTime = 10;
    const before = peaks().length;
    sfx.updateJukebox(0.5);
    for (const peak of peaks().slice(before)) expect(peak).toBeCloseTo(0.015, 9);
  });

  it('volume 0 silences the notes already scheduled', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    sfx.updateJukebox(1);
    audio.clock.currentTime = 1.1;
    sfx.updateJukebox(0);
    const lastStop = () => audio.oscillators.map((o) => o.stop.mock.calls.at(-1)![0] as number);
    expect(audio.oscillators).toHaveLength(2);
    // The sounding note fades at once; the next one ends before it would start.
    for (const at of lastStop()) expect(at).toBeLessThanOrEqual(1.15);
    const stops = audio.oscillators.map((o) => o.stop.mock.calls.length);
    sfx.updateJukebox(0);
    expect(audio.oscillators.map((o) => o.stop.mock.calls.length)).toEqual(stops);

    // Back on: it picks up now, not in the past.
    audio.clock.currentTime = 30;
    sfx.updateJukebox(1);
    expect(audio.oscillators.slice(2).map((o) => o.start.mock.calls[0][0])).toEqual([30, 30.25]);
  });

  it('silencing just before a note is due drops it without a pop', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    sfx.updateJukebox(1);
    const [, , due] = audio.gains; // The master, the sounding note, the one due at 1.25 s.
    // A new GainNode sits at 1 until its first event: never leave it there.
    expect(due.gain.value).toBe(0);
    due.gain.value = 1; // Even so, the cut must not read a level the note never played.
    audio.clock.currentTime = 1.24;
    sfx.updateJukebox(0);
    const levels = [
      ...due.gain.setValueAtTime.mock.calls,
      ...due.gain.linearRampToValueAtTime.mock.calls,
      ...due.gain.exponentialRampToValueAtTime.mock.calls,
    ].map(([level]) => level as number);
    expect(Math.max(...levels)).toBeLessThanOrEqual(0.03);
    expect(audio.oscillators[1].stop.mock.calls.at(-1)![0]).toBeLessThan(1.25);
    expect(due.disconnect).toHaveBeenCalled();
  });

  it('a stalled frame loop resumes without a burst of late notes, and a muted game schedules none', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    sfx.updateJukebox(1);
    audio.clock.currentTime = 60;
    sfx.updateJukebox(1);
    expect(audio.oscillators.slice(2).map((o) => o.start.mock.calls[0][0])).toEqual([60, 60.25]);
    sfx.setVolume(0);
    audio.clock.currentTime = 61;
    sfx.updateJukebox(1);
    expect(audio.oscillators).toHaveLength(4);
  });

  it('is safe without Web Audio', () => {
    const sfx = new SoundManager();
    sfx.unlock();
    expect(() => sfx.updateJukebox(1)).not.toThrow();
  });
});
