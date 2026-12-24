import type { DisguiseId, JobStatus } from '../sim/types';
import type { InventoryView } from './inventoryModel';

const LOCKED_LABEL = '🔒 Locked — win it from a Prize Claw';

const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  open: 'Open',
  carrying: 'Carrying',
  done: 'Done ✓',
  failed: 'Failed ✗',
};

/** Safe-DOM Inventory overlay: items, the worn outfit and the disguise collection. */
export class InventoryModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  mount(container: HTMLElement, view: InventoryView, finish: (id: DisguiseId | null) => void) {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const root = this.root = el('div', 'stealth-overlay');
    const panel = el('section', 'stealth-panel inventory-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Inventory');
    const choose = (id: DisguiseId | null) => {
      if (this.root !== root) return;
      this.unmount();
      finish(id);
    };
    const section = (heading: string) => {
      const box = el('div', 'inventory-section');
      box.append(el('h3', undefined, heading));
      panel.append(box);
      return box;
    };

    panel.append(el('strong', undefined, 'Inventory'));

    const items = section('Items');
    for (const { label, value } of view.items) {
      const row = el('div', 'inventory-row');
      row.append(el('span', undefined, label), el('b', undefined, value));
      items.append(row);
    }

    const jobs = section('Jobs');
    for (const { label, status } of view.jobs) {
      const row = el('div', 'inventory-row inventory-job');
      row.append(el('span', undefined, label), el('b', undefined, JOB_STATUS_LABELS[status]));
      jobs.append(row);
    }

    const wearing = section('Wearing');
    const worn = el('div', 'inventory-row');
    worn.append(el('span', undefined, `${view.outfit.icon} ${view.outfit.name}`));
    const status = view.outfit.pursued ? 'PURSUED' : view.outfit.wanted ? 'WANTED' : '';
    if (status) worn.append(el('b', 'wardrobe-warning', status));
    wearing.append(worn);

    const disguises = section('Disguises');
    for (const d of view.disguises) {
      const row = el('div', 'inventory-row');
      row.append(el('span', undefined, `${d.icon} ${d.name}${d.equipped ? ' (Wearing)' : ''}`));
      if (d.owned) {
        row.append(el('b', d.wanted ? 'wardrobe-warning' : undefined, d.wanted ? 'WANTED' : 'Clean'));
      }
      const button = el('button', 'inventory-equip', d.owned ? 'Equip' : LOCKED_LABEL);
      button.type = 'button';
      button.disabled = !d.canEquip;
      if (d.canEquip) button.addEventListener('click', () => choose(d.id));
      row.append(button);
      if (d.owned && view.equipHint) row.append(el('small', 'inventory-hint', view.equipHint));
      disguises.append(row);
    }

    this.cancel = () => choose(null);
    const close = el('button', undefined, 'Close (Esc / I)');
    close.type = 'button';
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
