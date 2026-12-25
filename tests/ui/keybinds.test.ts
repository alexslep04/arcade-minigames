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
      work: 'KeyF',
      skim: 'KeyG',
      changeDisguise: 'KeyC',
    });
    expect(KEY_ACTIONS.map((a) => a.label)).toEqual([
      'Move Forward', 'Move Back', 'Move Left', 'Move Right', 'Sprint', 'Jump', 'Interact', 'Inventory',
      'Work (Repair / Unjam / Mop / Plunge)', 'Skim', 'Change Disguise',
    ]);
    expect(KEY_ACTIONS.map((a) => a.id)).toEqual(Object.keys(DEFAULT_KEY_BINDINGS));
    expect(KEYBINDS_STORAGE_KEY).toBe('payToWork.keybinds');
    expect(KEYBINDS_VERSION).toBe(2);
    expect([...RESERVED_CODES].sort()).toEqual([
      'AltLeft', 'AltRight', 'ControlLeft', 'ControlRight', 'Escape', 'MetaLeft', 'MetaRight', 'Tab',
    ]);
  });
});

it('the F key label names the plunger', () => {
  expect(KEY_ACTIONS.find((a) => a.id === 'work')?.label).toBe('Work (Repair / Unjam / Mop / Plunge)');
});

describe('rebind', () => {
  it('swaps the two actions on conflict', () => {
    const next = rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyW');
    expect(next.interact).toBe('KeyW');
    expect(next.moveForward).toBe('KeyE');
    expect(DEFAULT_KEY_BINDINGS.interact).toBe('KeyE');
  });

  it('defaults F/G/C', () => {
    expect(DEFAULT_KEY_BINDINGS.work).toBe('KeyF');
    expect(DEFAULT_KEY_BINDINGS.skim).toBe('KeyG');
    expect(DEFAULT_KEY_BINDINGS.changeDisguise).toBe('KeyC');
  });

  it('assigns a free key without touching other actions', () => {
    const next = rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyQ');
    expect(next).toEqual({ ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' });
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
    const all = '[E] [Hold E] [F] [Hold F] [G] [Hold G] [C]';
    expect(formatPrompt(all, DEFAULT_KEY_BINDINGS)).toBe(all);
  });

  it('maps each token to its own action', () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, work: 'KeyR', skim: 'KeyT', changeDisguise: 'KeyV' };
    expect(formatPrompt('[F] [Hold F] [G] [Hold G] [C]', custom)).toBe('[R] [Hold R] [T] [Hold T] [V]');
  });

  it('the V4B job prompts follow swapped interact and work keys', () => {
    const swapped = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF', work: 'KeyE' };
    expect(formatPrompt('[Hold E] Pull Trash Bag (Job)', swapped)).toBe('[Hold F] Pull Trash Bag (Job)');
    expect(formatPrompt('[E] Take Drinks Crate (Job)', swapped)).toBe('[F] Take Drinks Crate (Job)');
    expect(formatPrompt('[Hold F] Unclog Toilet (Job)', swapped)).toBe('[Hold E] Unclog Toilet (Job)');
  });

  it('formatPrompt is single-pass', () => {
    const swapped = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF', work: 'KeyE' };
    expect(formatPrompt('[E] Play · [F] Repair · [Hold G] Skim · [C] Change', swapped))
      .toBe('[F] Play · [E] Repair · [Hold G] Skim · [C] Change');
  });
});

describe('controlsSummary', () => {
  it('lists Work, Skim and Disguise keys with live labels', () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, work: 'KeyR', skim: 'KeyT', changeDisguise: 'KeyV' };
    expect(controlsSummary(custom)).toContain('R Work · T Skim · V Disguise');
  });

  it('summarises defaults', () => {
    expect(controlsSummary(DEFAULT_KEY_BINDINGS)).toBe(
      'WASD Move · Shift Sprint · Space Jump · Mouse Look · E Interact · F Work · G Skim · C Disguise · I Inventory · Esc Pause',
    );
  });

  it('joins the four movement labels when not WASD', () => {
    const arrows = {
      ...DEFAULT_KEY_BINDINGS,
      moveForward: 'ArrowUp',
      moveLeft: 'ArrowLeft',
      moveBack: 'ArrowDown',
      moveRight: 'ArrowRight',
      interact: 'KeyQ',
    };
    expect(controlsSummary(arrows)).toBe(
      '↑←↓→ Move · Shift Sprint · Space Jump · Mouse Look · Q Interact · F Work · G Skim · C Disguise · I Inventory · Esc Pause',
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
    ['version 3', { version: 3, bindings: { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' } }],
    ['v2 missing a new action', { version: 2, bindings: { ...DEFAULT_KEY_BINDINGS, work: undefined } }],
    ['v2 duplicates', { version: 2, bindings: { ...DEFAULT_KEY_BINDINGS, work: 'KeyE' } }],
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
    expect(JSON.parse(storage.data.get(KEYBINDS_STORAGE_KEY)!)).toEqual({ version: 2, bindings: custom });
    expect(loadKeyBindings(storage)).toEqual(custom);

    const withExtra = stored({ version: 2, bindings: { ...custom, dance: 'KeyZ' } });
    expect(loadKeyBindings(withExtra)).toEqual(custom);
  });

  const V1_DEFAULTS = {
    moveForward: 'KeyW',
    moveBack: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    sprint: 'ShiftLeft',
    jump: 'Space',
    interact: 'KeyE',
    inventory: 'KeyI',
  };

  it('v1 save with no conflicts gets F/G/C', () => {
    const bindings = { ...V1_DEFAULTS, interact: 'KeyQ' };
    expect(loadKeyBindings(stored({ version: 1, bindings }))).toEqual({
      ...bindings,
      work: 'KeyF',
      skim: 'KeyG',
      changeDisguise: 'KeyC',
    });
  });

  it('migrates v1 saves without collisions', () => {
    const bindings = { ...V1_DEFAULTS, interact: 'KeyF' };
    const loaded = loadKeyBindings(stored({ version: 1, bindings }));
    expect(loaded).toEqual({ ...bindings, work: 'KeyR', skim: 'KeyG', changeDisguise: 'KeyC' });
    expect(new Set(Object.values(loaded)).size).toBe(KEY_ACTIONS.length);
  });

  it('gives each displaced new action the next unused fallback code', () => {
    const bindings = { ...V1_DEFAULTS, interact: 'KeyF', jump: 'KeyG', inventory: 'KeyC', sprint: 'KeyR' };
    expect(loadKeyBindings(stored({ version: 1, bindings }))).toEqual({
      ...bindings,
      work: 'KeyT',
      skim: 'KeyV',
      changeDisguise: 'KeyX',
    });
  });

  it('saveKeyBindings swallows a throwing setItem and null storage', () => {
    const setItem = vi.fn(() => { throw new Error('quota'); });
    expect(() => saveKeyBindings({ setItem }, DEFAULT_KEY_BINDINGS)).not.toThrow();
    expect(setItem).toHaveBeenCalled();
    expect(() => saveKeyBindings(null, DEFAULT_KEY_BINDINGS)).not.toThrow();
  });
});
