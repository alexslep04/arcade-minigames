// Pure keybinding model: no `three`, no DOM globals. Storage is injected.

export type KeyAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'jump'
  | 'interact'
  | 'inventory';

export const KEY_ACTIONS: readonly { id: KeyAction; label: string }[] = [
  { id: 'moveForward', label: 'Move Forward' },
  { id: 'moveBack', label: 'Move Back' },
  { id: 'moveLeft', label: 'Move Left' },
  { id: 'moveRight', label: 'Move Right' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'jump', label: 'Jump' },
  { id: 'interact', label: 'Interact' },
  { id: 'inventory', label: 'Inventory' },
];

export type KeyBindings = Readonly<Record<KeyAction, string>>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = Object.freeze({
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  jump: 'Space',
  interact: 'KeyE',
  inventory: 'KeyI',
});

export const KEYBINDS_STORAGE_KEY = 'payToWork.keybinds';
export const KEYBINDS_VERSION = 1;

/**
 * Codes that can never be bound: Escape is the fixed Pause / Back key; Meta,
 * Tab, Ctrl and Alt drive browser / OS shortcuts (Ctrl+W closes the tab).
 */
export const RESERVED_CODES: ReadonlySet<string> = new Set([
  'Escape', 'MetaLeft', 'MetaRight', 'Tab', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
]);

const RIGHT_TO_LEFT: Readonly<Record<string, string>> = {
  ShiftRight: 'ShiftLeft',
  ControlRight: 'ControlLeft',
  AltRight: 'AltLeft',
};

/** Left and right modifier variants share one binding. */
export function normalizeCode(code: string): string {
  return RIGHT_TO_LEFT[code] ?? code;
}

export function rebind(b: KeyBindings, action: KeyAction, code: string): KeyBindings {
  const next = normalizeCode(code);
  if (next.length === 0 || RESERVED_CODES.has(next)) return b;
  const current = b[action];
  if (normalizeCode(current) === next) return b;
  const updated: Record<KeyAction, string> = { ...b, [action]: next };
  for (const { id } of KEY_ACTIONS) {
    if (id !== action && normalizeCode(b[id]) === next) {
      updated[id] = current;
    }
  }
  return updated;
}

export function matchesAction(b: KeyBindings, action: KeyAction, code: string): boolean {
  return normalizeCode(b[action]) === normalizeCode(code);
}

const NAMED_LABELS: Readonly<Record<string, string>> = {
  Space: 'Space',
  ShiftLeft: 'Shift',
  ControlLeft: 'Ctrl',
  AltLeft: 'Alt',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

export function keyLabel(code: string): string {
  const normalized = normalizeCode(code);
  const named = NAMED_LABELS[normalized];
  if (named) return named;
  const key = /^Key([A-Z])$/.exec(normalized);
  if (key) return key[1];
  const digit = /^Digit(\d)$/.exec(normalized);
  if (digit) return digit[1];
  const numpad = /^Numpad(.+)$/.exec(normalized);
  if (numpad) return `Num ${numpad[1]}`;
  return normalized;
}

/** Rewrites the canonical `[E]` / `[Hold E]` prompt markers with the bound interact key. */
export function formatPrompt(prompt: string, b: KeyBindings): string {
  const label = keyLabel(b.interact);
  return prompt.split('[Hold E]').join(`[Hold ${label}]`).split('[E]').join(`[${label}]`);
}

export function controlsSummary(b: KeyBindings): string {
  const isWasd =
    normalizeCode(b.moveForward) === 'KeyW' &&
    normalizeCode(b.moveLeft) === 'KeyA' &&
    normalizeCode(b.moveBack) === 'KeyS' &&
    normalizeCode(b.moveRight) === 'KeyD';
  const move = isWasd
    ? 'WASD'
    : [b.moveForward, b.moveLeft, b.moveBack, b.moveRight].map(keyLabel).join('');
  return [
    `${move} Move`,
    `${keyLabel(b.sprint)} Sprint`,
    `${keyLabel(b.jump)} Jump`,
    'Mouse Look',
    `${keyLabel(b.interact)} Interact`,
    `${keyLabel(b.inventory)} Inventory`,
    'Esc Pause',
  ].join(' · ');
}

export function loadKeyBindings(storage: Pick<Storage, 'getItem'> | null): KeyBindings {
  if (!storage) return DEFAULT_KEY_BINDINGS;
  try {
    const raw = storage.getItem(KEYBINDS_STORAGE_KEY);
    if (raw === null) return DEFAULT_KEY_BINDINGS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_KEY_BINDINGS;
    const { version, bindings } = parsed as { version?: unknown; bindings?: unknown };
    if (version !== KEYBINDS_VERSION || typeof bindings !== 'object' || bindings === null) {
      return DEFAULT_KEY_BINDINGS;
    }
    const source = bindings as Record<string, unknown>;
    const result = {} as Record<KeyAction, string>;
    const seen = new Set<string>();
    for (const { id } of KEY_ACTIONS) {
      const value = source[id];
      if (typeof value !== 'string' || value.length === 0) return DEFAULT_KEY_BINDINGS;
      const code = normalizeCode(value);
      if (RESERVED_CODES.has(code) || seen.has(code)) return DEFAULT_KEY_BINDINGS;
      seen.add(code);
      result[id] = code;
    }
    return result;
  } catch {
    return DEFAULT_KEY_BINDINGS;
  }
}

export function saveKeyBindings(storage: Pick<Storage, 'setItem'> | null, b: KeyBindings): void {
  if (!storage) return;
  try {
    storage.setItem(
      KEYBINDS_STORAGE_KEY,
      JSON.stringify({ version: KEYBINDS_VERSION, bindings: { ...b } }),
    );
  } catch {
    // Storage may be unavailable (private mode, quota); bindings stay in memory.
  }
}
