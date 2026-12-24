import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_KEY_BINDINGS,
  KEY_ACTIONS,
  KEYBINDS_STORAGE_KEY,
  KEYBINDS_VERSION,
  RESERVED_CODES,
  controlsSummary,
  formatPrompt,
  keyLabel,
  loadKeyBindings,
  matchesAction,
  normalizeCode,
  rebind,
  saveKeyBindings,
} from '../../src/ui/keybinds';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

const stored = (payload: unknown) =>
  fakeStorage({ [KEYBINDS_STORAGE_KEY]: typeof payload === 'string' ? payload : JSON.stringify(payload) });

describe('keybinds defaults', () => {
  it('exposes the default map, labels, storage key and reserved codes', () => {
    expect(DEFAULT_KEY_BINDINGS).toEqual({
      moveForward: 'KeyW',
      moveBack: 'KeyS',
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      sprint: 'ShiftLeft',
      jump: 'Space',
      interact: 'KeyE',
      inventory: 'KeyI',
    });
    expect(KEY_ACTIONS.map((a) => a.label)).toEqual([
      'Move Forward', 'Move Back', 'Move Left', 'Move Right', 'Sprint', 'Jump', 'Interact', 'Inventory',
    ]);
    expect(KEY_ACTIONS.map((a) => a.id)).toEqual(Object.keys(DEFAULT_KEY_BINDINGS));
    expect(KEYBINDS_STORAGE_KEY).toBe('payToWork.keybinds');
    expect(KEYBINDS_VERSION).toBe(1);
    expect([...RESERVED_CODES].sort()).toEqual([
      'AltLeft', 'AltRight', 'ControlLeft', 'ControlRight', 'Escape', 'MetaLeft', 'MetaRight', 'Tab',
    ]);
  });
});

describe('rebind', () => {
  it('swaps the two actions on conflict', () => {
    const next = rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyW');
    expect(next.interact).toBe('KeyW');
    expect(next.moveForward).toBe('KeyE');
    expect(DEFAULT_KEY_BINDINGS.interact).toBe('KeyE');
  });

  it('assigns a free key without touching other actions', () => {
    const next = rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyF');
    expect(next).toEqual({ ...DEFAULT_KEY_BINDINGS, interact: 'KeyF' });
  });

  it('ignores Escape, Meta, Tab, Ctrl, Alt keys and empty codes', () => {
    for (const code of [
      'Escape', 'MetaLeft', 'MetaRight', 'Tab', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', '',
    ]) {
      expect(rebind(DEFAULT_KEY_BINDINGS, 'interact', code)).toBe(DEFAULT_KEY_BINDINGS);
    }
  });

  it('is unchanged when rebinding to the current key', () => {
    expect(rebind(DEFAULT_KEY_BINDINGS, 'jump', 'Space')).toBe(DEFAULT_KEY_BINDINGS);
  });

  it('normalises ShiftRight to ShiftLeft, so it conflicts with sprint', () => {
    expect(normalizeCode('ShiftRight')).toBe('ShiftLeft');
    expect(normalizeCode('ControlRight')).toBe('ControlLeft');
    expect(normalizeCode('AltRight')).toBe('AltLeft');
    expect(normalizeCode('KeyQ')).toBe('KeyQ');
    const next = rebind(DEFAULT_KEY_BINDINGS, 'jump', 'ShiftRight');
    expect(next.jump).toBe('ShiftLeft');
    expect(next.sprint).toBe('Space');
  });
});

describe('matchesAction', () => {
  it('compares normalised codes', () => {
    expect(matchesAction(DEFAULT_KEY_BINDINGS, 'sprint', 'ShiftRight')).toBe(true);
    expect(matchesAction(DEFAULT_KEY_BINDINGS, 'sprint', 'ShiftLeft')).toBe(true);
    expect(matchesAction(DEFAULT_KEY_BINDINGS, 'interact', 'KeyE')).toBe(true);
    expect(matchesAction(DEFAULT_KEY_BINDINGS, 'interact', 'KeyF')).toBe(false);
    const ctrl = { ...DEFAULT_KEY_BINDINGS, interact: 'ControlLeft' };
    expect(matchesAction(ctrl, 'interact', 'ControlRight')).toBe(true);
  });
});

describe('keyLabel', () => {
  it.each([
    ['KeyE', 'E'],
    ['Digit1', '1'],
    ['Space', 'Space'],
    ['ShiftLeft', 'Shift'],
    ['ControlLeft', 'Ctrl'],
    ['AltLeft', 'Alt'],
    ['ArrowUp', '↑'],
    ['ArrowDown', '↓'],
    ['ArrowLeft', '←'],
    ['ArrowRight', '→'],
    ['Numpad5', 'Num 5'],
    ['Backquote', 'Backquote'],
  ])('%s → %s', (code, label) => {
    expect(keyLabel(code)).toBe(label);
  });
});

describe('formatPrompt', () => {
  const f = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF' };
  it('rewrites [E] and [Hold E] with the bound interact key', () => {
    expect(formatPrompt('[E] Open Stall Door', f)).toBe('[F] Open Stall Door');
    expect(formatPrompt('[Hold E] Pickpocket', f)).toBe('[Hold F] Pickpocket');
    expect(formatPrompt('[E] a [E] b', f)).toBe('[F] a [F] b');
    expect(formatPrompt('Click to look around', f)).toBe('Click to look around');
  });

  it('is identity for the default map', () => {
    expect(formatPrompt('[E] Roll Dice', DEFAULT_KEY_BINDINGS)).toBe('[E] Roll Dice');
  });
});

describe('controlsSummary', () => {
  it('summarises defaults', () => {
    expect(controlsSummary(DEFAULT_KEY_BINDINGS)).toBe(
      'WASD Move · Shift Sprint · Space Jump · Mouse Look · E Interact · I Inventory · Esc Pause',
    );
  });

  it('joins the four movement labels when not WASD', () => {
    const arrows = {
      ...DEFAULT_KEY_BINDINGS,
      moveForward: 'ArrowUp',
      moveLeft: 'ArrowLeft',
      moveBack: 'ArrowDown',
      moveRight: 'ArrowRight',
      interact: 'KeyF',
    };
    expect(controlsSummary(arrows)).toBe(
      '↑←↓→ Move · Shift Sprint · Space Jump · Mouse Look · F Interact · I Inventory · Esc Pause',
    );
  });
});

describe('loadKeyBindings / saveKeyBindings', () => {
  it('falls back to defaults for null storage and a throwing getItem', () => {
    expect(loadKeyBindings(null)).toEqual(DEFAULT_KEY_BINDINGS);
    const throwing = { getItem: () => { throw new Error('denied'); } };
    expect(loadKeyBindings(throwing)).toEqual(DEFAULT_KEY_BINDINGS);
    expect(loadKeyBindings(fakeStorage())).toEqual(DEFAULT_KEY_BINDINGS);
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['JSON null', 'null'],
    ['version 2', { version: 2, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF' } }],
    ['missing bindings', { version: 1 }],
    ['non-string entry', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 5 } }],
    ['empty entry', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, interact: '' } }],
    ['missing entry', { version: 1, bindings: { moveForward: 'KeyW' } }],
    ['reserved code', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 'Escape' } }],
    ['stored Tab', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 'Tab' } }],
    ['stored ControlLeft', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, sprint: 'ControlLeft' } }],
    ['stored ControlRight', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, jump: 'ControlRight' } }],
    ['stored AltLeft', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, inventory: 'AltLeft' } }],
    ['stored AltRight', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, inventory: 'AltRight' } }],
    ['duplicates', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 'KeyW' } }],
    ['normalised duplicates', { version: 1, bindings: { ...DEFAULT_KEY_BINDINGS, jump: 'ShiftRight' } }],
  ])('falls back to defaults for %s', (_name, payload) => {
    expect(loadKeyBindings(stored(payload))).toEqual(DEFAULT_KEY_BINDINGS);
  });

  it('round-trips a valid map and ignores unknown keys', () => {
    const storage = fakeStorage();
    const custom = rebind(rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyF'), 'moveForward', 'ArrowUp');
    saveKeyBindings(storage, custom);
    expect(JSON.parse(storage.data.get(KEYBINDS_STORAGE_KEY)!)).toEqual({ version: 1, bindings: custom });
    expect(loadKeyBindings(storage)).toEqual(custom);

    const withExtra = stored({ version: 1, bindings: { ...custom, dance: 'KeyZ' } });
    expect(loadKeyBindings(withExtra)).toEqual(custom);
  });

  it('saveKeyBindings swallows a throwing setItem and null storage', () => {
    const setItem = vi.fn(() => { throw new Error('quota'); });
    expect(() => saveKeyBindings({ setItem }, DEFAULT_KEY_BINDINGS)).not.toThrow();
    expect(setItem).toHaveBeenCalled();
    expect(() => saveKeyBindings(null, DEFAULT_KEY_BINDINGS)).not.toThrow();
  });
});
