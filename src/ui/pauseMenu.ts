export interface PauseMenuCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onSensitivityChange: (v: number) => void;
  onVolumeChange: (v: number) => void;
}

export class PauseMenuModal {
  private overlay: HTMLDivElement | null = null;
  private sensitivityInput: HTMLInputElement | null = null;
  private sensitivityReadout: HTMLSpanElement | null = null;
  private volumeInput: HTMLInputElement | null = null;
  private volumeReadout: HTMLSpanElement | null = null;
  private openState = false;
  private callbacks: PauseMenuCallbacks | null = null;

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

    panel.append(heading, controls, actions);
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.sensitivityInput = sensInput;
    this.sensitivityReadout = sensReadout;
    this.volumeInput = volInput;
    this.volumeReadout = volReadout;
    this.openState = false;
  }

  open(sensitivity: number, volume: number): void {
    if (!this.overlay) return;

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
    this.openState = false;
    if (this.overlay) {
      this.overlay.classList.add('is-hidden');
    }
  }

  isOpen(): boolean {
    return this.openState;
  }

  unmount(): void {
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
