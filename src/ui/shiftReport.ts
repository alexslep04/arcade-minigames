import { ALL_MACHINE_IDS, MACHINES } from '../sim/config';
import type { GameState, PlayerId, ShiftReport } from '../sim/types';

function formatCash(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${abs}` : `$${abs}`;
}

function formatSignedCash(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  if (cents > 0) return `+$${abs}`;
  if (cents < 0) return `-$${abs}`;
  return '$0.00';
}

function formatTimeMMSS(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function createMetricRow(
  doc: Document,
  label: string,
  value: string,
  valueClass?: string,
): HTMLTableRowElement {
  const tr = doc.createElement('tr');
  tr.className = 'report-row';

  const th = doc.createElement('th');
  th.className = 'report-label';
  th.scope = 'row';
  th.textContent = label;

  const td = doc.createElement('td');
  td.className = valueClass ? `report-value ${valueClass}` : 'report-value';
  td.textContent = value;

  tr.append(th, td);
  return tr;
}

const DEFAULT_FIRED_REMARK =
  'Quota missed. Please leave your visor and remaining dignity at the front counter.';

export class ShiftReportModal {
  private overlay: HTMLDivElement | null = null;
  private panel: HTMLDivElement | null = null;
  private openState = false;
  private onNextShift: (() => void) | null = null;
  private onNewRun: (() => void) | null = null;

  mount(
    container: HTMLElement,
    onNextShift: () => void,
    onNewRun: () => void,
  ): void {
    this.unmount();

    this.onNextShift = onNextShift;
    this.onNewRun = onNewRun;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay is-hidden';

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel report-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');

    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.panel = panel;
    this.openState = false;
  }

  showReport(report: ShiftReport): void {
    if (!this.overlay || !this.panel) return;

    const doc = this.panel.ownerDocument;
    this.panel.textContent = '';
    this.panel.className = 'ptw-modal-panel report-panel report-panel--review';
    this.panel.setAttribute(
      'aria-label',
      `Employee Performance Review Shift ${report.shift}`,
    );

    const memoBar = doc.createElement('div');
    memoBar.className = 'report-memo-bar';
    const memoTag = doc.createElement('span');
    memoTag.textContent = 'PAY TO WORK CORP. · HUMAN RESOURCES';
    const stamp = doc.createElement('span');
    stamp.className = 'report-stamp report-stamp--pass';
    stamp.textContent = 'QUOTA MET';
    memoBar.append(memoTag, stamp);

    const heading = doc.createElement('h2');
    heading.className = 'report-heading';
    heading.textContent = `EMPLOYEE PERFORMANCE REVIEW — SHIFT #${report.shift}`;

    const badgeRow = doc.createElement('div');
    badgeRow.className = 'report-title-row';
    const titleLabel = doc.createElement('span');
    titleLabel.className = 'report-title-label';
    titleLabel.textContent = 'DESIGNATION:';
    const titleBadge = doc.createElement('span');
    titleBadge.className = 'report-employee-badge';
    titleBadge.textContent = report.title;
    badgeRow.append(titleLabel, titleBadge);

    const remark = doc.createElement('p');
    remark.className = 'report-remark';
    remark.textContent = `"${report.remark}"`;

    const table = doc.createElement('table');
    table.className = 'report-table';
    const tbody = doc.createElement('tbody');

    const casinoClass =
      report.casinoNetCents > 0
        ? 'report-value--positive'
        : report.casinoNetCents < 0
          ? 'report-value--negative'
          : undefined;

    const machineRows = ALL_MACHINE_IDS.filter(
      (id) =>
        (report.machinePlays[id] ?? 0) > 0 ||
        id === 'snake' ||
        id === 'brick_breaker',
    ).map((id) =>
      createMetricRow(
        doc,
        `${MACHINES[id].name} (Plays / Tickets)`,
        `${report.machinePlays[id] ?? 0} plays / ${report.machineTickets[id] ?? 0} 🎟️`,
      ),
    );

    tbody.append(
      createMetricRow(
        doc,
        'Quota Met',
        `${report.quota} 🎟️ Tickets`,
        'report-value--positive',
      ),
      createMetricRow(
        doc,
        'Excess Tickets Banked',
        `${report.excessTicketsBanked} 🎟️ Tickets`,
      ),
      createMetricRow(
        doc,
        'Cash Carried Over',
        formatCash(report.cashCarriedOverCents),
      ),
      createMetricRow(
        doc,
        'Time Remaining',
        formatTimeMMSS(report.timeRemainingSeconds),
      ),
      createMetricRow(
        doc,
        'Tickets Earned',
        `${report.ticketsEarned} 🎟️ Tickets`,
      ),
      ...machineRows,
      createMetricRow(
        doc,
        'Lucky Lounge Net',
        formatSignedCash(report.casinoNetCents),
        casinoClass,
      ),
      createMetricRow(
        doc,
        'Free Plays & Refunds',
        `${report.freePlaysTriggered} free / ${report.refundsTriggered} refunds`,
      ),
    );
    table.appendChild(tbody);

    const meritNote = doc.createElement('p');
    meritNote.className = 'report-remark';
    meritNote.textContent = report.meritRaiseNote;

    const actions = doc.createElement('div');
    actions.className = 'report-actions';
    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ptw-btn ptw-btn--primary';
    nextBtn.textContent = 'Proceed to Next Shift';
    nextBtn.addEventListener('click', () => {
      this.onNextShift?.();
    });
    actions.appendChild(nextBtn);

    this.panel.append(memoBar, heading, badgeRow, remark, table, meritNote, actions);
    this.overlay.classList.remove('is-hidden');
    this.openState = true;
  }

  showFired(state: GameState, playerId: PlayerId): void {
    if (!this.overlay || !this.panel) return;

    const doc = this.panel.ownerDocument;
    this.panel.textContent = '';
    this.panel.className = 'ptw-modal-panel report-panel report-panel--fired';
    this.panel.setAttribute('aria-label', 'Notice of Immediate Termination');

    const shiftsSurvived = Math.max(0, state.shift - 1);
    const playerShiftTickets =
      state.players[playerId]?.shiftStats.ticketsEarned ?? 0;
    const hrRemark = state.lastReport?.remark ?? DEFAULT_FIRED_REMARK;

    const memoBar = doc.createElement('div');
    memoBar.className = 'report-memo-bar';
    const memoTag = doc.createElement('span');
    memoTag.textContent = 'PAY TO WORK CORP. · COMPLIANCE & TERMINATIONS';
    const stamp = doc.createElement('span');
    stamp.className = 'report-stamp report-stamp--fired';
    stamp.textContent = 'TERMINATED';
    memoBar.append(memoTag, stamp);

    const heading = doc.createElement('h2');
    heading.className = 'report-heading report-heading--fired';
    heading.textContent = 'NOTICE OF IMMEDIATE TERMINATION';

    const remark = doc.createElement('p');
    remark.className = 'report-remark report-remark--fired';
    remark.textContent = `"${hrRemark}"`;

    const table = doc.createElement('table');
    table.className = 'report-table';
    const tbody = doc.createElement('tbody');

    tbody.append(
      createMetricRow(doc, 'Shifts Survived', `${shiftsSurvived}`),
      createMetricRow(
        doc,
        `Shift #${state.shift} Quota Progress`,
        `${state.tickets} / ${state.quota} 🎟️ Tickets`,
        'report-value--negative',
      ),
      createMetricRow(
        doc,
        `Shift #${state.shift} Tickets Earned`,
        `${playerShiftTickets} 🎟️ Tickets`,
      ),
      createMetricRow(
        doc,
        'Total Run Tickets Earned',
        `${state.totalTicketsEarned} 🎟️ Tickets`,
      ),
      createMetricRow(
        doc,
        'Total Cash Gambled',
        formatCash(state.totalCashGambledCents),
      ),
    );
    table.appendChild(tbody);

    const actions = doc.createElement('div');
    actions.className = 'report-actions';
    const restartBtn = doc.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'ptw-btn ptw-btn--danger';
    restartBtn.textContent = 'Start New Run';
    restartBtn.addEventListener('click', () => {
      this.onNewRun?.();
    });
    actions.appendChild(restartBtn);

    this.panel.append(memoBar, heading, remark, table, actions);
    this.overlay.classList.remove('is-hidden');
    this.openState = true;
  }

  hide(): void {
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
    this.panel = null;
    this.openState = false;
    this.onNextShift = null;
    this.onNewRun = null;
  }
}
