import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALARM_SECONDS,
  CLAW_MOTOR_GAIN,
  JUKEBOX_AUDIBLE_RANGE_M,
  JUKEBOX_FULL_VOLUME_RANGE_M,
  JUKEBOX_MAX_GAIN,
  LIFT_MOTOR_GAIN,
  SFX_MIN_INTERVAL_MS,
  SoundManager,
  jukeboxVolume,
  silenceJukeboxWhenHidden,
  silenceLiftWhenHidden,
} from '../../src/audio/sfx';
import { TUNE_LENGTH_S, notesBetween } from '../../src/audio/jukeboxTune';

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
  const param = () => {
    let events: { value: number; at: number; curve: 'set' | 'linear' | 'exp' }[] = [];
    const add = (curve: 'set' | 'linear' | 'exp') => vi.fn((value: number, at: number) => {
      events.push({ value, at, curve });
    });
    return {
      value: 1,
      setValueAtTime: add('set'),
      exponentialRampToValueAtTime: add('exp'),
      linearRampToValueAtTime: add('linear'),
      cancelScheduledValues: vi.fn((from: number) => {
        events = events.filter((event) => event.at < from);
      }),
      /** What the scheduled changes make of the value at time `t`. */
      levelAt(t: number): number {
        let last = { value: this.value, at: 0 };
        for (const event of events) {
          if (event.at > t) {
            if (event.curve === 'set') break;
            const part = (t - last.at) / (event.at - last.at);
            return event.curve === 'linear'
              ? last.value + (event.value - last.value) * part
              : last.value * (event.value / last.value) ** part;
          }
          last = event;
        }
        return last.value;
      },
    };
  };
  const node = () => ({
    connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null as (() => void) | null,
  });
  const oscillators: Array<ReturnType<typeof node> & { type: string; frequency: ReturnType<typeof param> }> = [];
  const noises: Array<ReturnType<typeof node>> = [];
  const gains: Array<ReturnType<typeof node> & { gain: ReturnType<typeof param> }> = [];
  const filters: Array<ReturnType<typeof node> & { type: string; frequency: ReturnType<typeof param> }> = [];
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
    this.createBiquadFilter = () => {
      const filter = { ...node(), type: 'lowpass', frequency: param() };
      filters.push(filter);
      return filter;
    };
  }));
  const voices = () => oscillators.length + noises.length;
  return { clock, oscillators, noises, gains, filters, voices };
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
    expect(level).toBe(CLAW_MOTOR_GAIN);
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

  it('the claw motor hum is a soft wave at a low level, not a buzz', () => {
    const audio = stubAudio();
    new SoundManager().playClawMotorStart();
    const envelope = audio.gains[audio.gains.length - 1];
    expect(envelope.gain.linearRampToValueAtTime.mock.calls[0][0]).toBe(0.005);
    expect(CLAW_MOTOR_GAIN).toBe(0.005);
    expect(audio.oscillators[0].type).toBe('triangle');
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
    expect([drop, grab, hum]).toEqual([0.08, 0.08, 0.005]);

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

  it('jukeboxVolume is 1 within 2 m and falls to 0 at 20 m', () => {
    expect([JUKEBOX_FULL_VOLUME_RANGE_M, JUKEBOX_AUDIBLE_RANGE_M]).toEqual([2, 20]);
    expect([0, 2, 11, 20, 30].map(jukeboxVolume)).toEqual([1, 1, 0.5, 0, 0]);
  });

  /** An unlocked manager, with each jukebox note's oscillator, gain, start and latest stop. */
  function startJukebox() {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    const notes = () => audio.oscillators.map((osc) => {
      const gain = osc.connect.mock.calls[0][0] as (typeof audio.gains)[number];
      return {
        osc,
        gain,
        at: osc.start.mock.calls[0][0] as number,
        until: osc.stop.mock.calls.at(-1)![0] as number,
        hz: osc.frequency.setValueAtTime.mock.calls[0][0],
      };
    });
    /** Runs whole frames from the clock's place to `untilS`. */
    const play = (untilS: number, volume: number | (() => number) = 1, eachFrame?: () => void) => {
      const from = audio.clock.currentTime;
      for (let frame = 1; from + frame / 60 <= untilS; frame++) {
        audio.clock.currentTime = from + frame / 60;
        sfx.updateJukebox(typeof volume === 'number' ? volume : volume());
        eachFrame?.();
      }
      audio.clock.currentTime = untilS;
    };
    const output = () => audio.gains[1].gain; // After the master.
    return { audio, sfx, notes, play, output };
  }

  it('updateJukebox schedules notes ahead at a gain no louder than 0.03, and nothing at 0', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.updateJukebox(1);
    expect(audio.voices()).toBe(0); // Not unlocked yet.
    sfx.unlock();
    sfx.updateJukebox(0);
    expect(audio.voices()).toBe(0);
    expect(JUKEBOX_MAX_GAIN).toBe(0.03);

    vi.unstubAllGlobals();
    const { audio: live, notes, play, output } = startJukebox();
    live.clock.currentTime = 0;
    let most = 0;
    let loudest = 0;
    play(TUNE_LENGTH_S + 10, 1, () => {
      const now = live.clock.currentTime;
      expect(Math.max(...notes().map((n) => n.at))).toBeLessThanOrEqual(now + 0.4 + 1e-9);
      const sounding = notes().filter((n) => n.at <= now && now < n.until);
      const sum = sounding.reduce((total, n) => total + n.gain.gain.levelAt(now), 0) * output().levelAt(now);
      most = Math.max(most, sounding.length);
      loudest = Math.max(loudest, sum);
    });
    // On the beat of the score, all of it and nothing twice.
    const due = notesBetween(0.5, TUNE_LENGTH_S + 10).map((n) => [n.startsAtS, n.hz]);
    expect(notes().filter((n) => n.at >= 0.5 && n.at < TUNE_LENGTH_S + 10).map((n) => [n.at, n.hz])).toEqual(due);
    expect(most).toBeLessThanOrEqual(10);
    expect(loudest).toBeGreaterThan(0.025);
    expect(loudest).toBeLessThanOrEqual(0.0335); // Every wave at its crest at once, which they never are.
    // Soft waves, all through the one filter and the one gain.
    expect(notes().every((n) => n.osc.type === 'triangle' || n.osc.type === 'sine')).toBe(true);
    expect(live.filters).toHaveLength(1);
    for (const n of notes()) expect(n.gain.connect.mock.calls).toEqual([[live.filters[0]]]);
    expect(live.filters[0].connect.mock.calls).toEqual([[live.gains[1]]]);
    expect(live.gains[1].connect.mock.calls).toEqual([[live.gains[0]]]);
    expect(output().levelAt(live.clock.currentTime)).toBeCloseTo(0.03, 9);
    play(TUNE_LENGTH_S + 11, 0.5);
    expect(output().levelAt(live.clock.currentTime)).toBeCloseTo(0.015, 9);
  });

  it('volume glides and never jumps', () => {
    const { audio, sfx, play, output } = startJukebox();
    sfx.updateJukebox(1);
    let last = output().levelAt(audio.clock.currentTime);
    expect(last).toBe(0);
    const smooth = () => {
      // Sampled between frames too, where a ramp could leave a step.
      for (const at of [audio.clock.currentTime, audio.clock.currentTime + 1 / 120]) {
        const level = output().levelAt(at);
        expect(Math.abs(level - last)).toBeLessThanOrEqual(0.03 / 0.3 / 60 + 1e-9);
        last = level;
      }
    };
    play(1.35, 1, smooth);
    expect(last).toBeCloseTo(0.03, 9);
    play(1.7, 0.2, smooth);
    expect(last).toBeCloseTo(0.006, 9);
    let step = 0;
    play(4, () => 0.5 + 0.5 * Math.sin(step++ / 7), smooth); // Walking to and fro.
    play(4.1, 0, smooth);
    play(4.5, 1, smooth); // Back before the fade was over.
    expect(last).toBeCloseTo(0.03, 9);
    play(5, 0, smooth);
    expect(last).toBe(0);
  });

  it('every step of volume keeps the same notes at the same times', () => {
    const steady = startJukebox();
    steady.play(30);
    const expected = steady.notes().map((n) => [n.at, n.hz]);
    vi.unstubAllGlobals();
    const walking = startJukebox();
    let step = 0;
    walking.play(30, () => 0.01 + (step++ % 100) / 101);
    expect(walking.notes().map((n) => [n.at, n.hz])).toEqual(expected);
  });

  it('volume 0 silences the notes already scheduled', () => {
    const { audio, sfx, notes, play, output } = startJukebox();
    audio.clock.currentTime = 0;
    sfx.updateJukebox(1);
    play(3.5); // The next chord is already scheduled, for 3.75.
    expect(notes().some((n) => n.at > 3.5)).toBe(true);
    sfx.updateJukebox(0);
    // The sounding notes fade together at once and end; the next ones end before they would start.
    expect(output().levelAt(3.5)).toBeCloseTo(0.03, 9);
    expect(output().levelAt(3.65)).toBeCloseTo(0.015, 9);
    expect(output().levelAt(3.8)).toBe(0);
    for (const n of notes()) expect(n.until).toBeLessThanOrEqual(n.at > 3.5 ? 3.5 : 3.8 + 1e-9);
    const count = notes().length;
    const stops = notes().map((n) => n.osc.stop.mock.calls.length);
    play(20, 0);
    expect(notes()).toHaveLength(count);
    expect(notes().map((n) => n.osc.stop.mock.calls.length)).toEqual(stops);

    // Back on: it picks up now, not in the past.
    audio.clock.currentTime = 30;
    sfx.updateJukebox(1);
    expect(Math.min(...notes().slice(count).map((n) => n.at))).toBe(30);
  });

  it("after silence it resumes at the clock's place, not the start", () => {
    const { audio, sfx, notes, play } = startJukebox();
    sfx.updateJukebox(1);
    play(5);
    const before = notes().length;
    play(39 + TUNE_LENGTH_S, 0); // Bar 11 of the second time round, a Bbmaj7.
    sfx.updateJukebox(1);
    const joined = notes().slice(before);
    const names = joined.map((n) => Math.round(69 + 12 * Math.log2(n.hz / 440))).sort((a, b) => a - b);
    expect(names).toEqual([46, 57, 62, 65]); // Bb2, A3 D4 F4; the melody waits for its next note.
    for (const n of joined) {
      expect(n.at).toBe(99);
      expect(n.gain.gain.levelAt(99)).toBe(0);
      expect(n.gain.gain.levelAt(99.05)).toBeLessThan(0.1);
      expect(n.gain.gain.levelAt(99.8)).toBeGreaterThan(0.05);
    }
    play(110);
    const due = notesBetween(99, 110).map((n) => [n.startsAtS, n.hz]);
    expect(notes().slice(before + joined.length).filter((n) => n.at < 110).map((n) => [n.at, n.hz])).toEqual(due);
    expect(audio.filters).toHaveLength(1);
  });

  it('coming back during the fade keeps the same notes, none doubled or cut off', () => {
    for (const awayS of [0.02, 0.15, 0.28, 0.29, 0.31]) {
      const { audio, sfx, notes, play } = startJukebox();
      audio.clock.currentTime = 0;
      sfx.updateJukebox(1);
      play(3.5);
      play(3.5 + awayS, 0);
      play(12);
      for (let at = 4.7; at < 12; at += 0.25) {
        const sounding = notes().filter((n) => n.at <= at && at < n.until).map((n) => n.hz);
        const scored = notesBetween(at - 20, at).filter((n) => n.voice !== 'melody' && at < n.startsAtS + n.lengthS - 1.5);
        expect(new Set(sounding).size).toBe(sounding.length);
        for (const n of scored) expect(sounding).toContain(n.hz);
      }
      vi.unstubAllGlobals();
    }
  });

  it('silencing just before a note is due drops it without a pop', () => {
    const { audio, sfx, notes, play } = startJukebox();
    audio.clock.currentTime = 0;
    sfx.updateJukebox(1);
    play(3.74);
    const due = notes().filter((n) => n.at === 3.75);
    expect(due.length).toBeGreaterThan(0);
    for (const n of due) {
      // A new GainNode sits at 1 until its first event: never leave it there.
      expect(n.gain.gain.value).toBe(0);
      n.gain.gain.value = 1; // Even so, the cut must not read a level the note never played.
    }
    sfx.updateJukebox(0);
    for (const { gain, osc, hz } of due) {
      const { level: own } = notesBetween(3.75, 3.76).find((n) => n.hz === hz)!;
      const levels = [
        ...gain.gain.setValueAtTime.mock.calls,
        ...gain.gain.linearRampToValueAtTime.mock.calls,
        ...gain.gain.exponentialRampToValueAtTime.mock.calls,
      ].map(([level]) => level);
      for (const level of levels) expect(level).toBeLessThanOrEqual(own);
      expect(osc.stop.mock.calls.at(-1)![0]).toBeLessThan(3.75);
      expect(gain.disconnect).toHaveBeenCalled();
    }
    expect(audio.gains[1].gain.setValueAtTime.mock.calls.every(([level]) => level <= 0.03)).toBe(true);
  });

  it('a hidden tab fades out and ends every note at once, and a shown one is back at the clock\'s place', () => {
    const { audio, sfx, notes, play, output } = startJukebox();
    const page = Object.assign(new EventTarget(), { hidden: false });
    silenceJukeboxWhenHidden(sfx, page as unknown as Document);
    const turn = (hidden: boolean) => {
      page.hidden = hidden;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    audio.clock.currentTime = 0;
    sfx.updateJukebox(1);
    play(20);
    expect(notes().some((n) => n.until > 20.5)).toBe(true);
    turn(true); // From here no frame runs.
    expect(output().levelAt(20)).toBeCloseTo(0.03, 9);
    expect(output().levelAt(20.3)).toBe(0);
    for (const n of notes()) expect(n.until).toBeLessThanOrEqual(20.3 + 1e-9);
    const count = notes().length;

    audio.clock.currentTime = 200;
    turn(false);
    expect(notes()).toHaveLength(count); // The next frame decides, not the listener.
    sfx.updateJukebox(1);
    play(215);
    const back = notes().slice(count);
    expect(Math.min(...back.map((n) => n.at))).toBe(200);
    const due = notesBetween(200.01, 215).map((n) => [n.startsAtS, n.hz]);
    expect(back.filter((n) => n.at > 200 && n.at < 215).map((n) => [n.at, n.hz])).toEqual(due);
    expect(output().levelAt(215)).toBeCloseTo(0.03, 9);
  });

  it('a stalled minute schedules no late notes, and a muted game schedules none', () => {
    const { audio, sfx, notes, play } = startJukebox();
    sfx.updateJukebox(1);
    play(10);
    const before = notes().length;
    audio.clock.currentTime = 74;
    sfx.updateJukebox(1);
    const back = notes().slice(before);
    // Only the chord under way, joining softly.
    expect(back).toHaveLength(4);
    for (const n of back) {
      expect(n.at).toBe(74);
      expect(n.gain.gain.levelAt(74)).toBe(0);
    }
    sfx.updateJukebox(1);
    expect(notes()).toHaveLength(before + 4);

    // A stall shorter than a held note leaves that note alone.
    audio.clock.currentTime = 77;
    sfx.updateJukebox(1);
    const now = notes().filter((n) => n.at <= 77 && 77 < n.until).map((n) => n.hz);
    expect(new Set(now).size).toBe(now.length);

    const count = notes().length;
    sfx.setVolume(0);
    play(80);
    expect(notes()).toHaveLength(count);
    sfx.setVolume(0.5);
    sfx.updateJukebox(1);
    expect(notes().length).toBeGreaterThan(count);
  });

  it('a suspended clock gets each note once, and goes on when it runs again', () => {
    const { audio, sfx, notes, play } = startJukebox();
    audio.clock.currentTime = 0;
    for (let frame = 0; frame < 600; frame++) sfx.updateJukebox(1);
    expect(notes().map((n) => [n.at, n.hz])).toEqual(notesBetween(0, 0.4).map((n) => [n.startsAtS, n.hz]));
    play(8);
    expect(notes().map((n) => [n.at, n.hz])).toEqual(notesBetween(0, 8.39).map((n) => [n.startsAtS, n.hz]));
  });

  it('notes are disconnected when done', () => {
    const { sfx, notes, play } = startJukebox();
    sfx.updateJukebox(1);
    play(20);
    const done = notes().filter((n) => n.until <= 20);
    expect(done.length).toBeGreaterThan(10);
    for (const { osc, gain } of done) {
      expect(gain.disconnect).not.toHaveBeenCalled();
      osc.onended!();
      expect(osc.disconnect).toHaveBeenCalled();
      expect(gain.disconnect).toHaveBeenCalled();
    }
  });

  it('is safe without Web Audio', () => {
    const sfx = new SoundManager();
    sfx.unlock();
    expect(() => sfx.updateJukebox(1)).not.toThrow();
  });
});

describe("the goods lift's and the vent's sounds (V7)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('are made of tones and noise, and make none out of earshot', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    const made = () => audio.oscillators.length + audio.noises.length;
    for (const play of [() => sfx.playLiftButton(), () => sfx.playLiftDoors(1), () => sfx.playLiftBell(1), () => sfx.playVentKnock(1)]) {
      const before = made();
      play();
      expect(made(), String(play)).toBeGreaterThan(before);
      audio.clock.currentTime += 10;
    }
    const before = made();
    sfx.playLiftDoors(0);
    sfx.playLiftBell(0);
    sfx.updateLiftMotor(0);
    expect(made()).toBe(before);
  });

  it('the basement hum uses one sine voice and releases it on silence', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    sfx.updateBasementHum(true);
    sfx.updateBasementHum(true);
    expect(audio.oscillators).toHaveLength(1);
    const [osc] = audio.oscillators;
    expect(osc.type).toBe('sine');
    expect(audio.gains.at(-1)!.gain.linearRampToValueAtTime.mock.lastCall![0]).toBe(0.004);
    sfx.updateBasementHum(false);
    sfx.updateBasementHum(false);
    expect(osc.stop).toHaveBeenCalledTimes(1);
  });

  it("the motor is one low hum that follows its loudness, and ends", () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    for (let i = 0; i < 5; i++) sfx.updateLiftMotor(0.5);
    expect(audio.oscillators).toHaveLength(1);
    const [motor] = audio.oscillators;
    const { gain, disconnect } = audio.gains[audio.gains.length - 1];
    expect(motor.type).toBe('triangle');
    expect(gain.linearRampToValueAtTime.mock.calls).toEqual([[LIFT_MOTOR_GAIN / 2, 1.15]]);
    sfx.updateLiftMotor(3);
    expect(gain.linearRampToValueAtTime.mock.lastCall).toEqual([LIFT_MOTOR_GAIN, 1.15]);
    expect(motor.stop).not.toHaveBeenCalled();
    audio.clock.currentTime = 2;
    sfx.updateLiftMotor(0);
    sfx.updateLiftMotor(0);
    expect(gain.linearRampToValueAtTime.mock.lastCall![0]).toBe(0);
    expect(motor.stop.mock.calls).toEqual([[2.15]]);
    motor.onended!();
    expect(disconnect).toHaveBeenCalled();
    sfx.updateLiftMotor(1);
    expect(audio.oscillators).toHaveLength(2);
  });

  it('is silent with the sound off, and while the page is hidden', () => {
    const audio = stubAudio();
    const sfx = new SoundManager();
    sfx.unlock();
    const page = Object.assign(new EventTarget(), { hidden: false });
    silenceLiftWhenHidden(sfx, page as unknown as Document);
    sfx.updateLiftMotor(1);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(audio.oscillators[0].stop).not.toHaveBeenCalled();
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(audio.oscillators[0].stop).toHaveBeenCalledTimes(1);
    sfx.setVolume(0);
    sfx.updateLiftMotor(1);
    expect(audio.oscillators).toHaveLength(1);
  });
});
