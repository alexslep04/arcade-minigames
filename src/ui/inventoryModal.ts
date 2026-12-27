import type { DisguiseId, JobStatus } from '../sim/types';
import { counterfeitRow, overrideCardRow, plushieRow, radioRow, type InventoryView } from './inventoryModel';

/** What the player picked before the Inventory closed. */
export type InventoryChoice = { kind: 'equip'; id: DisguiseId } | { kind: 'empty'; walletId: string };

const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  open: 'Open',
  done: 'Done ✓',
};

/** Safe-DOM Inventory overlay: the worn outfit, owned disguises, tools, pockets, items and jobs. */
export class InventoryModal {
  private root?: HTMLElement;
  private cancel?: () => void;

  mount(
    container: HTMLElement,
    view: InventoryView,
    inventoryKey: string,
    finish: (choice: InventoryChoice | null) => void,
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
    const choose = (choice: InventoryChoice | null) => {
      if (this.root !== root) return;
      this.unmount();
      finish(choice);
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
        if (d.canEquip) button.addEventListener('click', () => choose({ kind: 'equip', id: d.id }));
        row.append(button);
        if (view.equipHint) row.append(el('small', 'inventory-hint', view.equipHint));
        disguises.append(row);
      }
      if (view.disguisesInLocker > 0) {
        disguises.append(el('p', 'inventory-hint', `${view.disguisesInLocker} more in your locker`));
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

    const { wallets, walletHint, keys, overrideCards, radios, plushies, counterfeits } = view.pockets;
    const counts = [wallets.length, keys.length, overrideCards, radios, plushies, counterfeits];
    if (counts.some((count) => count > 0)) {
      const box = section('Pockets');
      for (const wallet of wallets) {
        const row = el('div', 'inventory-row');
        // Returning happens at the counter itself, so here it is never enabled.
        const giveBack = el('button', 'inventory-equip', 'Return');
        giveBack.type = 'button';
        giveBack.disabled = true;
        const empty = el('button', 'inventory-equip', 'Empty');
        empty.type = 'button';
        empty.disabled = !wallet.canEmpty;
        if (wallet.canEmpty) {
          empty.addEventListener('click', () => choose({ kind: 'empty', walletId: wallet.id }));
        }
        row.append(el('span', undefined, wallet.label), giveBack, empty,
          el('small', 'inventory-hint', walletHint));
        box.append(row);
      }
      for (const key of keys) {
        const row = el('div', 'inventory-row');
        row.append(el('span', undefined, key));
        box.append(row);
      }
      const counted = [
        ...(overrideCards > 0 ? [overrideCardRow(overrideCards)] : []),
        ...(radios > 0 ? [radioRow(radios)] : []),
        ...(plushies > 0 ? [plushieRow(plushies)] : []),
        ...(counterfeits > 0 ? [counterfeitRow(counterfeits)] : []),
      ];
      for (const { label, value } of counted) {
        const row = el('div', 'inventory-row');
        row.append(el('span', undefined, label), el('b', undefined, value));
        box.append(row);
      }
    }
    labelled('Items', view.items);

    const { jobs, extraJob } = view;
    const jobRows = jobs.map(({ label, status }) => ({ label, tag: JOB_STATUS_LABELS[status] }));
    if (extraJob) {
      const { label, status } = extraJob;
      jobRows.push({ label, tag: status === 'open' ? 'EXTRA' : JOB_STATUS_LABELS[status] });
    }
    if (jobRows.length > 0) {
      const box = section('Jobs');
      for (const { label, tag } of jobRows) {
        const row = el('div', 'inventory-row inventory-job');
        row.append(el('span', undefined, label), el('b', undefined, tag));
        box.append(row);
      }
    }

    this.cancel = () => choose(null);
    const close = el('button', undefined, `Close (Esc / ${inventoryKey})`);
    close.type = 'button';
    close.addEventListener('click', this.cancel);
    panel.append(close);
    root.append(panel);
    container.append(root);
    close.focus?.({ preventScroll: true });
  }

  handleEscape() { this.cancel?.(); }

  unmount() {
    this.root?.remove();
    this.root = this.cancel = undefined;
  }
}
