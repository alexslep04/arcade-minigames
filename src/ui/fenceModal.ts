import type { FenceDeal, FenceDealAction, FenceView } from './fenceModel';
import { cash } from './inventoryModel';

type Tab = 'sell' | 'buy';
const TAB_LABELS: Record<Tab, string> = { sell: 'Sell', buy: 'Buy' };

/** Safe-DOM window for Dez: a Sell and a Buy tab, refreshed in place. */
export class FenceModal {
  private root?: HTMLElement;
  private cancel?: () => void;
  private show?: (view: FenceView) => void;

  mount(
    container: HTMLElement,
    view: FenceView,
    onDeal: (action: FenceDealAction) => void,
    onClose: () => void,
  ): void {
    this.unmount();
    const doc = container.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const root = this.root = el('div', 'stealth-overlay fence-overlay');
    const panel = el('section', 'stealth-panel inventory-panel fence-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Dez');
    this.cancel = () => {
      if (this.root !== root) return;
      this.unmount();
      onClose();
    };

    let current = view;
    let tab: Tab = 'sell';
    /** The deal buttons on screen, by deal key. */
    let buttons = new Map<string, HTMLButtonElement>();
    /** Mouse presses on the rows so far, and that count when the last deal took its row away. */
    let presses = 0;
    let rowGoneAt: number | null = null;
    /** The most deals shown at once since the window opened, on either tab. */
    let mostRows = 0;
    // Everything but the rows outlives a refresh, so its focus does too.
    const line = el('p', 'fence-line');
    line.setAttribute('role', 'status');
    const money = el('span', 'fence-cash');
    const rows = el('div', 'inventory-section fence-rows');
    rows.setAttribute('role', 'tabpanel');
    // A press on a disabled button gives no click, but its pointerdown still bubbles to here.
    rows.addEventListener('pointerdown', () => { presses++; });
    const tabButton = (id: Tab) => {
      const button = el('button', 'fence-tab', TAB_LABELS[id]);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => {
        tab = id;
        rowGoneAt = null;
        render();
      });
      return button;
    };
    const tabs: Record<Tab, HTMLButtonElement> = { sell: tabButton('sell'), buy: tabButton('buy') };
    const tabList = el('div', 'fence-tabs');
    tabList.setAttribute('role', 'tablist');
    tabList.append(tabs.sell, tabs.buy);
    const closeButton = el('button', undefined, 'Close (Esc)');
    closeButton.type = 'button';
    closeButton.addEventListener('click', this.cancel);

    const dealRow = (deal: FenceDeal) => {
      const row = el('div', 'inventory-row');
      const price = cash(deal.priceCents);
      const button = el('button', 'inventory-equip', `${TAB_LABELS[tab]} ${price}`);
      button.type = 'button';
      button.disabled = !deal.enabled;
      button.setAttribute('aria-label', `${TAB_LABELS[tab]} ${deal.label} for ${price}`);
      button.addEventListener('click', (event) => {
        if (this.root !== root || buttons.get(deal.key) !== button) return;
        // The second half of a double click must not take the deal that slid into the
        // place of the first. Only the very next press is dropped; any later one counts.
        const slidIn = rowGoneAt !== null && presses <= rowGoneAt + 1 && event.detail > 1;
        rowGoneAt = null;
        if (slidIn) return;
        onDeal(deal.action);
        if (!buttons.has(deal.key)) rowGoneAt = presses;
      });
      buttons.set(deal.key, button);
      const label = el('span', 'panel-label');
      label.append(el('span', undefined, deal.label));
      // A refusal is said once, at the top.
      if (deal.reason && deal.reason !== current.refusal) label.append(el('small', 'panel-reason', deal.reason));
      row.append(label, button);
      return row;
    };
    const render = () => {
      const focused = [...buttons].find(([, button]) => button === doc.activeElement)?.[0];
      line.textContent = current.refusal ?? current.line;
      line.classList.toggle('is-refusal', current.refusal !== null);
      money.textContent = `Your cash: ${cash(current.cashCents)}`;
      for (const id of ['sell', 'buy'] as const) tabs[id].setAttribute('aria-selected', String(id === tab));
      buttons = new Map();
      const note = tab === 'sell' ? current.sellNote : current.buyNote;
      rows.replaceChildren(
        ...(note ? [el('p', 'inventory-hint', note)] : []),
        ...current[tab].map(dealRow),
      );
      // Room once taken is kept: Close must not slide up under the second half of a double click.
      mostRows = Math.max(mostRows, current[tab].length);
      rows.style.setProperty('--fence-rows', String(mostRows));
      if (focused === undefined) return;
      // A deal that is gone or off hands focus to its tab, never to the next
      // deal or to Close: a second Enter must not spend money or shut the window.
      const same = buttons.get(focused);
      (same && !same.disabled ? same : tabs[tab]).focus();
    };
    this.show = (next) => {
      current = next;
      render();
    };

    render();
    panel.append(el('strong', undefined, 'Dez'), line, money, tabList, rows, closeButton);
    root.append(panel);
    container.append(root);
    closeButton.focus({ preventScroll: true });
  }

  /** Redraws the open window on the tab it is on; does nothing once closed. */
  refresh(view: FenceView): void { this.show?.(view); }

  handleEscape(): void { this.cancel?.(); }

  unmount(): void {
    this.root?.remove();
    this.root = this.cancel = this.show = undefined;
  }
}
