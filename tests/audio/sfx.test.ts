import { afterEach, describe, expect, it, vi } from 'vitest';
import { SFX_MIN_INTERVAL_MS, SoundManager } from '../../src/audio/sfx';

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
  'playExplosion', 'playLifeLost', 'playPellet', 'playPowerUp', 'playStep', 'playPoint', 'playCrash',
  'playCorrect', 'playWrong', 'playRoundStart', 'playNoteHit', 'playNoteMiss',
  'playClawDrop', 'playClawGrab', 'playLiftTick', 'playFumble',
] as const;

/** Records every source node (oscillator or noise buffer) the manager creates. */
function stubAudio() {
  const clock = { currentTime: 1 };
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() });
  const oscillators: Array<ReturnType<typeof node> & { frequency: ReturnType<typeof param> }> = [];
  const noises: Array<ReturnType<typeof node>> = [];
  vi.stubGlobal('AudioContext', vi.fn(function (this: Record<string, unknown>) {
    Object.defineProperty(this, 'currentTime', { get: () => clock.currentTime });
    this.state = 'running';
    this.sampleRate = 8000;
    this.destination = {};
    this.createGain = () => ({ ...node(), gain: param() });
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
  return { clock, oscillators, noises, voices };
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
