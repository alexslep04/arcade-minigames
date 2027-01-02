/** What the windows of Home, Pause and saving share, so one press never counts twice as one window follows another. */

/** A real button. The later clicks of a double click began on the window before, so they do nothing. */
export function dialogButton(doc: Document, text: string, className: string, act: () => void): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `ptw-btn ${className}`;
  button.textContent = text;
  button.addEventListener('click', (event) => {
    if (event.detail > 1) return;
    act();
  });
  return button;
}

/** A held Enter or Space presses nothing in `panel`: its repeats belong to the window before. */
export function ignoreHeldKeys(panel: HTMLElement): void {
  panel.addEventListener('keydown', (event) => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
  });
}
