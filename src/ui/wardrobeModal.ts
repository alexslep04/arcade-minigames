import type { DisguiseId, PlayerState } from '../sim/types';
import { DISGUISES } from '../sim/wardrobe';

interface Options {
  wardrobe: PlayerState['wardrobe'];
  /** The outfits on offer: the uniform and the carried disguises (`wearableDisguises`). */
  wearable: DisguiseId[];
  /** False on the open restroom floor, where there is no door to close. */
  inStall: boolean;
  doorOpen: boolean;
  witnessed: boolean;
  /** The deed is in hand: whatever they put on is wanted at once. */
  hunted?: boolean;
}

export class WardrobeModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  mount(container: HTMLElement, { wardrobe, wearable, inStall, doorOpen, witnessed, hunted = false }: Options,
    finish: (id: DisguiseId | null) => void) {
    this.unmount();
    const doc = container.ownerDocument;
    const root = this.root = doc.createElement('div');
    root.className = 'stealth-overlay';
    const panel = doc.createElement('section');
    panel.className = 'stealth-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Wardrobe');
    const title = doc.createElement('strong');
    title.textContent = 'Wardrobe';
    const notice = doc.createElement('span');
    notice.textContent = hunted ? 'Security is after the deed: no outfit is clean while you carry it.'
      : witnessed ? 'Witness spotted! Security can identify your new outfit.'
      : !inStall ? 'Out in the open! Use a closed stall for privacy.'
      : doorOpen ? 'Door open! Close it before changing for privacy.'
      : 'Private stall / Choose a clean outfit to lose security.';
    if (hunted || !inStall || doorOpen || witnessed) notice.className = 'wardrobe-warning';
    panel.append(title, notice);
    const choose = (id: DisguiseId | null) => {
      if (this.root !== root) return;
      this.unmount();
      finish(id);
    };
    for (const id of wearable) {
      const { icon, name } = DISGUISES[id];
      const button = doc.createElement('button');
      button.type = 'button';
      button.disabled = wardrobe.equipped === id;
      button.textContent = icon + ' ' + name + (button.disabled ? ' (Wearing)' : '');
      const badge = doc.createElement('b');
      const wanted = hunted || wardrobe.wantedOutfitsThisShift.includes(id);
      badge.textContent = wanted ? 'WANTED' : 'Clean';
      if (wanted) badge.className = 'wardrobe-warning';
      button.append(badge);
      button.addEventListener('click', () => choose(id));
      panel.append(button);
    }
    this.cancel = () => choose(null);
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = 'Cancel (Esc)';
    close.addEventListener('click', this.cancel);
    panel.append(close);
    root.append(panel);
    container.append(root);
    close.focus?.();
  }

  handleEscape() { this.cancel?.(); }

  unmount() {
    this.root?.remove();
    this.root = this.cancel = undefined;
  }
}
