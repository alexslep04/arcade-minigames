import type { DisguiseId, JobStatus } from '../sim/types';
import type { InventoryView } from './inventoryModel';

const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  open: 'Open',
  carrying: 'Carrying',
  done: 'Done ✓',
  failed: 'Failed ✗',
};

/** Safe-DOM Inventory overlay: the worn outfit, owned disguises, tools, items and jobs. */
export class InventoryModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  mount(
    container: HTMLElement,
    view: InventoryView,
    inventoryKey: string,
    finish: (id: DisguiseId | null) => void,
  ) {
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
    if (view.empty) panel.append(el('p', 'inventory-hint inventory-empty', 'Your pockets are empty.'));

    const wearing = section('Outfit');
    const worn = el('div', 'inventory-row');
    worn.append(el('span', undefined, `${view.outfit.icon} ${view.outfit.name}`));
    const status = view.outfit.pursued ? 'PURSUED' : view.outfit.wanted ? 'WANTED' : '';
    if (status) worn.append(el('b', 'wardrobe-warning', status));
    wearing.append(worn);

    if (view.disguises.length > 0) {
      const disguises = section('Disguises');
      for (const d of view.disguises) {
        const row = el('div', 'inventory-row');
        row.append(
          el('span', undefined, `${d.icon} ${d.name}${d.equipped ? ' (Wearing)' : ''}`),
          el('b', d.wanted ? 'wardrobe-warning' : undefined, d.wanted ? 'WANTED' : 'Clean'),
        );
        const button = el('button', 'inventory-equip', 'Equip');
        button.type = 'button';
        button.disabled = !d.canEquip;
        if (d.canEquip) button.addEventListener('click', () => choose(d.id));
        row.append(button);
        if (view.equipHint) row.append(el('small', 'inventory-hint', view.equipHint));
        disguises.append(row);
      }
    }

    const labelled = (heading: string, entries: { label: string; value: string }[]) => {
      if (entries.length === 0) return;
      const box = section(heading);
      for (const { label, value } of entries) {
        const row = el('div', 'inventory-row');
        row.append(el('span', undefined, label), el('b', undefined, value));
        box.append(row);
      }
    };
    labelled('Tools', view.tools);
    labelled('Items', view.items);

    if (view.jobs.length > 0) {
      const jobs = section('Jobs');
      for (const { label, status } of view.jobs) {
        const row = el('div', 'inventory-row inventory-job');
        row.append(el('span', undefined, label), el('b', undefined, JOB_STATUS_LABELS[status]));
        jobs.append(row);
      }
    }

    this.cancel = () => choose(null);
    const close = el('button', undefined, `Close (Esc / ${inventoryKey})`);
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
