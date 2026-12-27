export type VaultKeypadEnd = 'open' | 'cancel';

const CODE_LENGTH = 4;
const HINT = 'Type the 4 digits';
const CLEAR = 'Clear';
/** Row by row, as on a phone. */
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', CLEAR, '0'];

interface OpenKeypad {
  digits: string;
  check: (digits: string) => boolean;
  onDone: (result: VaultKeypadEnd) => void;
  root: HTMLElement;
  shown: HTMLElement;
  status: HTMLElement;
}

/**
 * The vault's keypad (V5D): four digits by key or click, checked at the fourth. A wrong code
 * buzzes and starts over. Like the safe dial it has no listener or frame of its own: the key
 * handler calls `handleKey`. `onDone` runs at most once per opening, after it is down, and never
 * from `close`.
 */
export class VaultKeypad {
  private opened: OpenKeypad | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly sound: { playUiClick(): void; playCorrect(): void; playWrong(): void },
  ) {}

  open(check: (digits: string) => boolean, onDone: (result: VaultKeypadEnd) => void): void {
    this.close();
    this.opened = { ...this.build(), digits: '', check, onDone };
    this.show('', HINT);
  }

  close(): void {
    this.opened?.root.remove();
    this.opened = null;
  }

  /** True when the key belongs to the keypad: Space and Enter too, or they would press a clicked button again. */
  handleKey(code: string): boolean {
    if (!this.opened) return false;
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
    if (digit) this.press(digit[1]);
    else if (code === 'Backspace') this.show(this.opened.digits.slice(0, -1), HINT);
    else if (code === 'Delete') this.press(CLEAR);
    else return code === 'Space' || code === 'Enter' || code === 'NumpadEnter';
    return true;
  }

  handleEscape(): void {
    if (this.opened) this.finish('cancel');
  }

  private press(key: string): void {
    const open = this.opened;
    if (!open) return;
    this.sound.playUiClick();
    const digits = key === CLEAR ? '' : open.digits + key;
    if (digits.length < CODE_LENGTH) {
      this.show(digits, HINT);
    } else if (open.check(digits)) {
      this.sound.playCorrect();
      this.finish('open');
    } else {
      this.sound.playWrong();
      this.show('', 'Wrong code');
    }
  }

  private show(digits: string, status: string): void {
    const open = this.opened;
    if (!open) return;
    open.digits = digits;
    open.shown.textContent = digits.padEnd(CODE_LENGTH, '_');
    open.status.textContent = status;
  }

  private finish(result: VaultKeypadEnd): void {
    const onDone = this.opened?.onDone;
    this.close();
    onDone?.(result);
  }

  private build(): Pick<OpenKeypad, 'root' | 'shown' | 'status'> {
    const doc = this.container.ownerDocument;
    const el = (tag: string, parent: HTMLElement | null, className = '', text = ''): HTMLElement => {
      const node = doc.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      parent?.append(node);
      return node;
    };
    const button = (parent: HTMLElement, text: string, press: () => void): void => {
      const node = el('button', parent, '', text) as HTMLButtonElement;
      node.type = 'button';
      node.tabIndex = -1;
      node.addEventListener('click', press);
    };
    const title = 'Enter the vault code';
    const root = el('div', null, 'stealth-overlay vault-keypad-overlay');
    const panel = el('div', root, 'stealth-panel vault-keypad-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    el('strong', panel, '', title);
    const shown = el('div', panel, 'vault-keypad-digits');
    const status = el('div', panel, 'vault-keypad-status');
    status.setAttribute('aria-live', 'polite');
    const keys = el('div', panel, 'vault-keypad-keys');
    for (const key of KEYS) button(keys, key, () => this.press(key));
    button(panel, 'Close (Esc)', () => this.handleEscape());
    this.container.append(root);
    return { root, shown, status };
  }
}
