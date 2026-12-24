import {
  DEFAULT_KEY_BINDINGS,
  KEY_ACTIONS,
  keyLabel,
  type KeyAction,
  type KeyBindings,
} from './keybinds';

export interface PauseMenuCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onSensitivityChange: (v: number) => void;
  onVolumeChange: (v: number) => void;
  onRebind: (action: KeyAction, code: string) => void;
  onResetKeybinds: () => void;
}

const CAPTURE_TEXT = 'Press a key… (Esc to cancel)';

export class PauseMenuModal {
  private overlay: HTMLDivElement | null = null;
  private sensitivityInput: HTMLInputElement | null = null;
  private sensitivityReadout: HTMLSpanElement | null = null;
  private volumeInput: HTMLInputElement | null = null;
  private volumeReadout: HTMLSpanElement | null = null;
  private openState = false;
  private callbacks: PauseMenuCallbacks | null = null;
  private keyBindings: KeyBindings = DEFAULT_KEY_BINDINGS;
  private readonly keyButtons = new Map<KeyAction, HTMLButtonElement>();
  private capturingAction: KeyAction | null = null;
  private captureTarget: EventTarget | null = null;

  private readonly onCaptureKeyDown = (event: Event): void => {
    const action = this.capturingAction;
    if (!action) return;
    const key = event as KeyboardEvent;
    key.preventDefault();
    key.stopImmediatePropagation();
    if (key.repeat) return;
    const code = key.code;
    this.cancelCapture();
    if (code === 'Escape' || key.key === 'Escape' || !code) return;
    this.callbacks?.onRebind(action, code);
  };

  mount(container: HTMLElement, callbacks: PauseMenuCallbacks): void {
    this.unmount();

    this.callbacks = callbacks;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay ptw-modal-overlay--pause is-hidden';

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel pause-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Pause Menu');

    const heading = doc.createElement('h2');
    heading.className = 'pause-heading';
    heading.textContent = 'BREAK ROOM — PAUSED';

    const controls = doc.createElement('div');
    controls.className = 'pause-controls';

    // Mouse Sensitivity slider (0.2 - 2.5, step 0.1)
    const sensGroup = doc.createElement('div');
    sensGroup.className = 'pause-slider-group';

    const sensHeader = doc.createElement('div');
    sensHeader.className = 'pause-slider-header';
    const sensLabel = doc.createElement('label');
    sensLabel.className = 'pause-slider-label';
    sensLabel.htmlFor = 'ptw-pause-sensitivity';
    sensLabel.textContent = 'Mouse Sensitivity';
    const sensReadout = doc.createElement('span');
    sensReadout.className = 'pause-slider-value';
    sensReadout.textContent = '1.0x';
    sensHeader.append(sensLabel, sensReadout);

    const sensInput = doc.createElement('input');
    sensInput.id = 'ptw-pause-sensitivity';
    sensInput.type = 'range';
    sensInput.className = 'pause-slider';
    sensInput.min = '0.2';
    sensInput.max = '2.5';
    sensInput.step = '0.1';
    sensInput.value = '1.0';
    sensInput.addEventListener('input', () => {
      const value = Number(sensInput.value);
      sensReadout.textContent = `${value.toFixed(1)}x`;
      this.callbacks?.onSensitivityChange(value);
    });

    sensGroup.append(sensHeader, sensInput);

    // Master Volume slider (0% - 100%, step 5%)
    const volGroup = doc.createElement('div');
    volGroup.className = 'pause-slider-group';

    const volHeader = doc.createElement('div');
    volHeader.className = 'pause-slider-header';
    const volLabel = doc.createElement('label');
    volLabel.className = 'pause-slider-label';
    volLabel.htmlFor = 'ptw-pause-volume';
    volLabel.textContent = 'Master Volume';
    const volReadout = doc.createElement('span');
    volReadout.className = 'pause-slider-value';
    volReadout.textContent = '50%';
    volHeader.append(volLabel, volReadout);

    const volInput = doc.createElement('input');
    volInput.id = 'ptw-pause-volume';
    volInput.type = 'range';
    volInput.className = 'pause-slider';
    volInput.min = '0';
    volInput.max = '100';
    volInput.step = '5';
    volInput.value = '50';
    volInput.addEventListener('input', () => {
      const percent = Number(volInput.value);
      volReadout.textContent = `${Math.round(percent)}%`;
      this.callbacks?.onVolumeChange(percent / 100);
    });

    volGroup.append(volHeader, volInput);
    controls.append(sensGroup, volGroup);

    // Action buttons
    const actions = doc.createElement('div');
    actions.className = 'pause-actions';

    const resumeBtn = doc.createElement('button');
    resumeBtn.type = 'button';
    resumeBtn.className = 'ptw-btn ptw-btn--primary';
    resumeBtn.textContent = 'Resume';
    resumeBtn.addEventListener('click', () => {
      this.callbacks?.onResume();
    });

    const restartBtn = doc.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'ptw-btn ptw-btn--danger';
    restartBtn.textContent = 'Restart Run';
    restartBtn.addEventListener('click', () => {
      this.callbacks?.onRestart();
    });

    actions.append(resumeBtn, restartBtn);

    // Controls (keybinds) section
    const keybinds = doc.createElement('div');
    keybinds.className = 'pause-keybinds';
    const keybindsHeading = doc.createElement('h3');
    keybindsHeading.className = 'pause-keybinds-heading';
    keybindsHeading.textContent = 'Controls';
    keybinds.appendChild(keybindsHeading);

    this.keyButtons.clear();
    for (const { id, label } of KEY_ACTIONS) {
      const row = doc.createElement('div');
      row.className = 'pause-keybind-row';
      const rowLabel = doc.createElement('span');
      rowLabel.className = 'pause-keybind-label';
      rowLabel.textContent = label;
      const keyBtn = doc.createElement('button');
      keyBtn.type = 'button';
      keyBtn.className = 'ptw-btn pause-keybind-key';
      keyBtn.textContent = keyLabel(this.keyBindings[id]);
      keyBtn.addEventListener('click', () => this.startCapture(id));
      row.append(rowLabel, keyBtn);
      keybinds.appendChild(row);
      this.keyButtons.set(id, keyBtn);
    }

    const fixedRow = doc.createElement('div');
    fixedRow.className = 'pause-keybind-row is-fixed';
    fixedRow.setAttribute('aria-label', 'Pause / Back — Esc (fixed)');
    const fixedLabel = doc.createElement('span');
    fixedLabel.className = 'pause-keybind-label';
    fixedLabel.textContent = 'Pause / Back';
    const fixedBtn = doc.createElement('button');
    fixedBtn.type = 'button';
    fixedBtn.className = 'ptw-btn pause-keybind-key';
    fixedBtn.textContent = 'Esc (fixed)';
    fixedBtn.disabled = true;
    fixedRow.append(fixedLabel, fixedBtn);

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ptw-btn pause-keybinds-reset';
    resetBtn.textContent = 'Reset to Defaults';
    resetBtn.addEventListener('click', () => {
      this.cancelCapture();
      this.callbacks?.onResetKeybinds();
    });

    keybinds.append(fixedRow, resetBtn);

    panel.append(heading, controls, keybinds, actions);
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.sensitivityInput = sensInput;
    this.sensitivityReadout = sensReadout;
    this.volumeInput = volInput;
    this.volumeReadout = volReadout;
    this.openState = false;
  }

  open(sensitivity: number, volume: number, bindings: KeyBindings): void {
    if (!this.overlay) return;

    this.cancelCapture();
    this.setKeyBindings(bindings);

    const clampedSens = Math.min(2.5, Math.max(0.2, sensitivity));
    if (this.sensitivityInput) {
      this.sensitivityInput.value = clampedSens.toFixed(1);
    }
    if (this.sensitivityReadout) {
      this.sensitivityReadout.textContent = `${clampedSens.toFixed(1)}x`;
    }

    const clampedVol = Math.min(1, Math.max(0, volume));
    const percent = Math.round((clampedVol * 100) / 5) * 5;
    if (this.volumeInput) {
      this.volumeInput.value = String(percent);
    }
    if (this.volumeReadout) {
      this.volumeReadout.textContent = `${percent}%`;
    }

    this.overlay.classList.remove('is-hidden');
    this.openState = true;
  }

  close(): void {
    this.cancelCapture();
    this.openState = false;
    if (this.overlay) {
      this.overlay.classList.add('is-hidden');
    }
  }

  isOpen(): boolean {
    return this.openState;
  }

  setKeyBindings(bindings: KeyBindings): void {
    this.keyBindings = bindings;
    for (const [action, button] of this.keyButtons) {
      if (action !== this.capturingAction) button.textContent = keyLabel(bindings[action]);
    }
  }

  isCapturingKey(): boolean {
    return this.capturingAction !== null;
  }

  private startCapture(action: KeyAction): void {
    const button = this.keyButtons.get(action);
    const view = this.overlay?.ownerDocument.defaultView ?? null;
    if (!button || !view) return;
    this.cancelCapture();
    this.capturingAction = action;
    button.textContent = CAPTURE_TEXT;
    button.classList.add('is-capturing');
    // Drop focus so Space/Enter cannot re-activate the button while capturing.
    button.blur?.();
    view.addEventListener('keydown', this.onCaptureKeyDown, { capture: true });
    this.captureTarget = view;
  }

  private cancelCapture(): void {
    this.captureTarget?.removeEventListener('keydown', this.onCaptureKeyDown, { capture: true });
    this.captureTarget = null;
    const action = this.capturingAction;
    this.capturingAction = null;
    if (!action) return;
    const button = this.keyButtons.get(action);
    if (button) {
      button.classList.remove('is-capturing');
      button.textContent = keyLabel(this.keyBindings[action]);
    }
  }

  unmount(): void {
    this.cancelCapture();
    this.keyButtons.clear();
    if (this.overlay) {
      this.overlay.remove();
    }
    this.overlay = null;
    this.sensitivityInput = null;
    this.sensitivityReadout = null;
    this.volumeInput = null;
    this.volumeReadout = null;
    this.openState = false;
    this.callbacks = null;
  }
}
