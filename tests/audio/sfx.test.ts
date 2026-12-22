import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';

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
