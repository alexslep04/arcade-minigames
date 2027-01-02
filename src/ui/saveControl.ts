import { dialogButton } from './dialogButtons';

/** How Save Run looks now, in the Pause menu and on the report alike. */
export interface SaveView {
  /** Why it is off; null when the run can be saved. */
  readonly blocked: string | null;
  /** What came of the last press. */
  readonly notice: { readonly text: string; readonly ok: boolean } | null;
}

/** The Save Run button and the line that goes with it. */
export class SaveControl {
  readonly button: HTMLButtonElement;
  readonly note: HTMLParagraphElement;

  constructor(doc: Document, onSave: () => void) {
    this.button = dialogButton(doc, 'Save Run', 'ptw-btn--secondary', onSave);
    this.note = doc.createElement('p');
    this.note.className = 'save-note';
    this.note.setAttribute('role', 'status');
  }

  show({ blocked, notice }: SaveView): void {
    this.button.disabled = blocked !== null;
    this.note.textContent = blocked ?? notice?.text ?? '';
    this.note.classList.toggle('save-note--ok', blocked === null && notice?.ok === true);
    this.note.classList.toggle('save-note--failed', blocked === null && notice?.ok === false);
  }
}
