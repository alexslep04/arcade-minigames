import { vi, type Mock } from 'vitest';
import { SoundManager } from '../../src/audio/sfx';

export type MockSound = SoundManager & Record<keyof SoundManager, Mock> & Record<string, Mock>;

/** A plain object with a vi.fn() for every SoundManager method. */
export function mockSound(): MockSound {
  const names = Object.getOwnPropertyNames(SoundManager.prototype).filter(
    (name) => name !== 'constructor',
  );
  return Object.fromEntries(names.map((name) => [name, vi.fn()])) as unknown as MockSound;
}

/** The names of the sounds played so far. */
export function called(sound: MockSound): string[] {
  return Object.keys(sound).filter((name) => sound[name].mock.calls.length > 0);
}

/** Just enough DOM, canvas and keyboard for an ArcadeFrame game to mount. */
export function mountEnv() {
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (!(key in target)) target[key] = () => ({ addColorStop() {} });
      return target[key];
    },
  });
  const view = new EventTarget();
  const createElement = (): Record<string, unknown> => ({
    style: { setProperty() {} },
    width: 0,
    height: 0,
    append() {},
    appendChild() {},
    addEventListener() {},
    removeEventListener() {},
    remove() {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 480 }),
  });
  const doc = Object.assign(new EventTarget(), {
    createElement,
    defaultView: view,
    visibilityState: 'visible',
  });
  const container = { ...createElement(), ownerDocument: doc } as unknown as HTMLElement;
  const setVisibility = (state: 'visible' | 'hidden') => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  const press = (key: string, type: 'keydown' | 'keyup' = 'keydown', repeat = false) => {
    const code = key === ' ' ? 'Space' : key;
    view.dispatchEvent(Object.assign(new Event(type), { key, code, repeat }));
  };
  return { container, press, setVisibility };
}

export type MountEnv = ReturnType<typeof mountEnv>;
