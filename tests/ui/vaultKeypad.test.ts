import { describe, expect, it, vi } from 'vitest';
import { GUARD_LIVE_MODES, settleVaultKeypad } from '../../src/main';
import { createStealthSession } from '../../src/stealthFlow';
import { VaultKeypad, type VaultKeypadEnd } from '../../src/ui/vaultKeypad';
import { createContainer } from './mockDom';

const CODE = '0417';

/** The real keypad in a mock DOM; its code is `CODE`. */
function mountKeypad() {
  const { container } = createContainer();
  const sound = { playUiClick: vi.fn(), playCorrect: vi.fn(), playWrong: vi.fn() };
  const keypad = new VaultKeypad(container as unknown as HTMLElement, sound);
  const check = vi.fn((digits: string) => digits === CODE);
  const done = vi.fn<(r: VaultKeypadEnd) => void>();
  const find = (name: string) => container.findOne((el) => el.classList.contains(name))!;
  const type = (digits: string, key = 'Digit') => [...digits].map((d) => keypad.handleKey(`${key}${d}`));
  const button = (label: string) => container.findOne((el) => el.tagName === 'BUTTON' && el.textContent === label)!;
  return {
    container, sound, keypad, check, done, type, button,
    open: () => keypad.open(check, done),
    shown: () => find('vault-keypad-digits').textContent,
    status: () => find('vault-keypad-status').textContent,
  };
}

describe('VaultKeypad', () => {
  it('builds a dialog of ten digits, a Clear and a Close button, with no innerHTML', () => {
    const t = mountKeypad();
    const names: string[] = [];
    const { ownerDocument: doc } = t.container;
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
      const el = create(tag);
      for (const name of ['innerHTML', 'outerHTML']) Object.defineProperty(el, name, { set: () => names.push(name) });
      return el;
    };
    t.open();
    expect(names).toEqual([]);
    const buttons = t.container.findAll((el) => el.tagName === 'BUTTON');
    expect(buttons.map((b) => b.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Close (Esc)']);
    const panel = t.container.findOne((el) => el.attributes.role === 'dialog')!;
    expect(panel.attributes['aria-label']).toBe('Enter the vault code');
    expect(t.shown()).toBe('____');
  });

  it.each(['Digit', 'Numpad'])('%s keys type the code: nothing is checked before the fourth, and the right one opens it once', (key) => {
    const t = mountKeypad();
    t.open();
    expect(t.type('041', key)).toEqual([true, true, true]);
    expect(t.shown()).toBe('041_');
    expect(t.check).not.toHaveBeenCalled();
    t.type('7', key);
    expect(t.check.mock.calls).toEqual([[CODE]]);
    expect(t.done.mock.calls).toEqual([['open']]);
    expect(t.sound.playCorrect).toHaveBeenCalledTimes(1);
    expect(t.container.children).toHaveLength(0);
    expect(t.type('1', key)).toEqual([false]);
    expect(t.done).toHaveBeenCalledTimes(1);
  });

  it('clicks type it too, and mix with keys', () => {
    const t = mountKeypad();
    t.open();
    t.button('0').click();
    t.type('4');
    t.button('1').click();
    expect(t.shown()).toBe('041_');
    t.button('7').click();
    expect(t.done.mock.calls).toEqual([['open']]);
  });

  it('a wrong code buzzes, says so, and leaves it open for another try', () => {
    const t = mountKeypad();
    t.open();
    t.type('1234');
    expect(t.check.mock.calls).toEqual([['1234']]);
    expect(t.sound.playWrong).toHaveBeenCalledTimes(1);
    expect([t.shown(), t.status()]).toEqual(['____', 'Wrong code']);
    expect(t.done).not.toHaveBeenCalled();
    // The next digit starts afresh.
    t.type('0');
    expect([t.shown(), t.status()]).toEqual(['0___', 'Type the 4 digits']);
    t.type('417');
    expect(t.done.mock.calls).toEqual([['open']]);
  });

  it('Backspace takes back a digit; Delete and Clear all of them', () => {
    const t = mountKeypad();
    t.open();
    t.type('045');
    expect(t.keypad.handleKey('Backspace')).toBe(true);
    expect(t.shown()).toBe('04__');
    expect(t.keypad.handleKey('Delete')).toBe(true);
    expect(t.shown()).toBe('____');
    expect(t.keypad.handleKey('Backspace')).toBe(true);
    t.type('99');
    t.button('Clear').click();
    expect(t.shown()).toBe('____');
    t.type(CODE);
    expect(t.check.mock.calls).toEqual([[CODE]]);
  });

  it('a click leaves no button for Space or Enter to press again, and other keys are not its own', () => {
    const t = mountKeypad();
    t.open();
    t.button('0').click();
    for (const key of ['Space', 'Enter', 'NumpadEnter']) expect(t.keypad.handleKey(key), key).toBe(true);
    expect(t.shown()).toBe('0___');
    for (const key of ['KeyE', 'KeyW', 'F5', 'Digit10', 'NumpadAdd']) expect(t.keypad.handleKey(key), key).toBe(false);
    expect(t.shown()).toBe('0___');
  });

  it('Escape and Close leave it, once each; it starts empty every time', () => {
    const t = mountKeypad();
    for (const leave of [() => t.keypad.handleEscape(), () => t.button('Close (Esc)').click()]) {
      t.done.mockClear();
      t.open();
      t.open();
      expect(t.container.children).toHaveLength(1);
      expect(t.shown()).toBe('____');
      t.type('041');
      leave();
      t.keypad.handleEscape();
      expect(t.done.mock.calls).toEqual([['cancel']]);
      expect(t.container.children).toHaveLength(0);
    }
    expect(t.check).not.toHaveBeenCalled();
  });
});

describe('the keypad in play', () => {
  /** Opened over a shift the way main.ts's openStealth does. */
  const play = () => {
    const t = mountKeypad();
    const world = { openVaultDoor: vi.fn() };
    const toast = vi.fn();
    const session = createStealthSession<VaultKeypadEnd>('cancel', (result, forced) => {
      t.keypad.close();
      if (!forced) settleVaultKeypad(result, { world, toast });
    });
    t.keypad.open(t.check, session.finish);
    return { ...t, session, world, toast };
  };

  it('the right code opens the vault door and says so; leaving it does nothing', () => {
    const t = play();
    t.type(CODE);
    expect(t.world.openVaultDoor).toHaveBeenCalledTimes(1);
    expect(t.toast.mock.calls[0][0]).toBe('The vault door swings open.');
    const left = play();
    left.type('12');
    left.keypad.handleEscape();
    expect(left.world.openVaultDoor).not.toHaveBeenCalled();
    expect(left.toast).not.toHaveBeenCalled();
  });

  it('a catch, the shift end, a restart or a new shift closes it and opens nothing', () => {
    // Guards run on while it is open: a catch then closes it, as at the manager's safe.
    expect(GUARD_LIVE_MODES.has('vault_keypad')).toBe(true);
    for (const typed of ['', '041']) {
      const t = play();
      t.type(typed);
      expect(t.session.forfeit()).toBe(true);
      expect(t.container.children).toHaveLength(0);
      // Keys that come late change nothing.
      t.type('7');
      t.keypad.handleEscape();
      t.session.finish('open');
      expect(t.check).not.toHaveBeenCalled();
      expect(t.world.openVaultDoor).not.toHaveBeenCalled();
      expect(t.toast).not.toHaveBeenCalled();
    }
  });
});
