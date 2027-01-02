import { MISSING_EQUIPMENT_FINE_CENTS, TOOL_LABELS } from '../sim/equipment';
import { ALL_MACHINE_IDS, MACHINES } from '../sim/config';
import type { GameState, PlayerId, ShiftReport } from '../sim/types';
import { dialogButton, ignoreHeldKeys } from './dialogButtons';
import { SaveControl, type SaveView } from './saveControl';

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

function signedCashClass(cents: number): string | undefined {
  if (cents > 0) return 'report-value--positive';
  if (cents < 0) return 'report-value--negative';
  return undefined;
}

function createMetricRow(
  doc: Document,
  label: string,
  value: string,
  valueClass?: string,
  rowClass?: string,
  labelClass?: string,
): HTMLTableRowElement {
  const tr = doc.createElement('tr');
  tr.className = rowClass ? `report-row ${rowClass}` : 'report-row';

  const th = doc.createElement('th');
  th.className = labelClass ? `report-label ${labelClass}` : 'report-label';
  th.scope = 'row';
  th.textContent = label;

  const td = doc.createElement('td');
  td.className = valueClass ? `report-value ${valueClass}` : 'report-value';
  td.textContent = value;

  tr.append(th, td);
  return tr;
}

export function ticketCarryRow(report: ShiftReport): { label: 'Tickets carried over:'; value: string } {
  return {
    label: 'Tickets carried over:',
    value: `${report.ticketsCarriedOver.toLocaleString()} (half of your ${report.quotaWaived ? '' : 'extra '}${report.excessTickets.toLocaleString()})`,
  };
}

/** What the locker holds, in one line, or null when it holds no cash, tickets or counterfeits. */
function lockerSavingsText(report: ShiftReport): string | null {
  const { lockerCashCents, lockerTickets, lockerCounterfeits } = report;
  const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (lockerCashCents > 0) parts.push(formatCash(lockerCashCents));
  if (lockerTickets > 0) parts.push(count(lockerTickets, 'ticket'));
  if (lockerCounterfeits > 0) parts.push(count(lockerCounterfeits, 'counterfeit'));
  return parts.length ? parts.join(' · ') : null;
}

/**
 * V3C2 §3.4: what Security confiscated at shift end, and the penalty to come.
 * A run that ends has no next shift, so it never gets the penalty line.
 */
export function contrabandReportLines(contraband: ShiftReport['contraband'], runContinues: boolean): string[] {
  const { skimmerTaken, clippersTaken, keysTaken, penaltyNextShift } = contraband;
  const lines: string[] = [];
  if (skimmerTaken) lines.push('Security confiscated the Skimmer. It was in your hands or on a storage shelf.');
  if (clippersTaken) lines.push('Security confiscated the Wire Clippers. They were in your hands or on a storage shelf.');
  if (keysTaken > 0) lines.push(`Security confiscated ${keysTaken} security keycard${keysTaken === 1 ? '' : 's'}.`);
  if (penaltyNextShift && runContinues) lines.push('Next shift: a guard tails you.');
  return lines;
}

function contrabandRemarks(doc: Document, contraband: ShiftReport['contraband'], runContinues: boolean) {
  return contrabandReportLines(contraband, runContinues).map((text) => {
    const line = doc.createElement('p');
    line.className = 'report-remark report-contraband';
    line.textContent = text;
    return line;
  });
}

const DEFAULT_FIRED_REMARK =
  'Quota missed. Please leave your visor and remaining dignity at the front counter.';

const STRUGGLING_ARCADE_FIRED_MEMO =
  'You failed to inflate the ticket numbers for our "Everyone Wins Tons of Tickets" promo. Management cannot fool the landlord or local press with a floor this dead—clear out your locker.';

/** The words of the notice that ends a run. An owner has no boss to fire him, so his arcade closes instead. */
const FIRED_NOTICE = {
  label: 'Notice of Immediate Termination',
  heading: 'NOTICE OF IMMEDIATE TERMINATION',
  stamp: 'TERMINATED',
  memoTitle: 'MANAGEMENT TERMINATION MEMO',
  memo: STRUGGLING_ARCADE_FIRED_MEMO,
};
const OWNER_CLOSING_NOTICE: typeof FIRED_NOTICE = {
  label: 'Notice of Immediate Closure',
  heading: 'NOTICE OF IMMEDIATE CLOSURE',
  stamp: 'CLOSED',
  memoTitle: 'CLOSING MEMO',
  memo:
    'The arcade missed its quota, so it is closing. There is no boss left to blame. ' +
    'Please switch off the neon on your way out.',
};

export interface ReportSaving {
  onSaveRun: () => void;
  onReturnHome: () => void;
}

export class ShiftReportModal {
  private overlay: HTMLDivElement | null = null;
  private panel: HTMLDivElement | null = null;
  private openState = false;
  private onNextShift: (() => void) | null = null;
  private onNewRun: (() => void) | null = null;
  private saving: ReportSaving | null = null;
  private saveControl: SaveControl | null = null;
  private saveView: SaveView = { blocked: null, notice: null };

  /** Without `saving` there is only the way on. */
  mount(
    container: HTMLElement,
    onNextShift: () => void,
    onNewRun: () => void,
    saving: ReportSaving | null = null,
  ): void {
    this.unmount();
    this.saving = saving;

    this.onNextShift = onNextShift;
    this.onNewRun = onNewRun;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay is-hidden';

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel report-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.tabIndex = -1;
    ignoreHeldKeys(panel);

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
    stamp.textContent = report.quotaWaived ? 'QUOTA WAIVED' : 'QUOTA MET';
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

    const hrCallout = doc.createElement('div');
    hrCallout.className = 'report-hr-callout';
    const hrTitle = doc.createElement('div');
    hrTitle.className = 'report-hr-callout-title';
    hrTitle.textContent = 'HR PRODUCTIVITY NOTICE';
    const hrBody = doc.createElement('p');
    hrBody.className = 'report-hr-callout-body';
    hrBody.textContent = report.hrNote;
    hrCallout.append(hrTitle, hrBody);

    const table = doc.createElement('table');
    table.className = 'report-table';
    const tbody = doc.createElement('tbody');

    const playedMachines = ALL_MACHINE_IDS.filter(
      (id) => (report.machinePlays[id] ?? 0) > 0,
    );

    const machineSectionRow = doc.createElement('tr');
    machineSectionRow.className = 'report-section-row';
    const machineSectionHeader = doc.createElement('th');
    machineSectionHeader.className = 'report-section-header';
    machineSectionHeader.colSpan = 2;
    machineSectionHeader.scope = 'colgroup';
    machineSectionHeader.textContent = 'Arcade Machine Breakdown';
    machineSectionRow.appendChild(machineSectionHeader);

    const machineRows: HTMLTableRowElement[] = [];
    if (playedMachines.length === 0) {
      const emptyRow = doc.createElement('tr');
      emptyRow.className = 'report-row report-machine-row report-machine-row--empty';
      const emptyCell = doc.createElement('td');
      emptyCell.className = 'report-machine-empty';
      emptyCell.colSpan = 2;
      emptyCell.textContent = 'No arcade machines played';
      emptyRow.appendChild(emptyCell);
      machineRows.push(emptyRow);
    } else {
      for (const id of playedMachines) {
        const plays = report.machinePlays[id] ?? 0;
        const tickets = report.machineTickets[id] ?? 0;
        machineRows.push(
          createMetricRow(
            doc,
            `${MACHINES[id].name}:`,
            `${plays} ${plays === 1 ? 'play' : 'plays'} · ${tickets.toLocaleString()} 🎟️`,
            'report-machine-value',
            'report-machine-row',
            'report-machine-label',
          ),
        );
      }
    }

    const hasCasinoActivity =
      report.casinoNetCents !== 0 ||
      report.blackjackNetCents !== 0 ||
      report.rouletteNetCents !== 0 ||
      report.slotsNetCents !== 0;

    const casinoRows: HTMLTableRowElement[] = [
      createMetricRow(
        doc,
        'Lucky Lounge Casino Net P&L',
        formatSignedCash(report.casinoNetCents),
        signedCashClass(report.casinoNetCents),
      ),
    ];

    if (hasCasinoActivity) {
      casinoRows.push(
        createMetricRow(
          doc,
          'Blackjack Net',
          formatSignedCash(report.blackjackNetCents),
          signedCashClass(report.blackjackNetCents),
          'report-sub-row',
          'report-sub-label',
        ),
        createMetricRow(
          doc,
          'Roulette Net',
          formatSignedCash(report.rouletteNetCents),
          signedCashClass(report.rouletteNetCents),
          'report-sub-row',
          'report-sub-label',
        ),
        createMetricRow(
          doc,
          'Slots Net',
          formatSignedCash(report.slotsNetCents),
          signedCashClass(report.slotsNetCents),
          'report-sub-row',
          'report-sub-label',
        ),
      );
    }

    const ticketCarry = ticketCarryRow(report);
    const savingsRows: HTMLTableRowElement[] = [];
    if (report.counterfeitsCarriedOver > 0) {
      savingsRows.push(createMetricRow(
        doc,
        'Counterfeits Carried Over',
        `${report.counterfeitsCarriedOver.toLocaleString()} (half of those you carried)`,
      ));
    }
    const lockerSavings = lockerSavingsText(report);
    if (lockerSavings) savingsRows.push(createMetricRow(doc, 'In Your Locker', lockerSavings));
    tbody.append(
      createMetricRow(
        doc,
        report.quotaWaived ? 'Quota waived' : 'Quota Met',
        report.quotaWaived ? 'You walked out with the deed' : `${report.quota.toLocaleString()} 🎟️ Tickets`,
        'report-value--positive',
      ),
      createMetricRow(doc, ticketCarry.label, ticketCarry.value),
      createMetricRow(
        doc,
        'Cash Carried Over',
        formatCash(report.cashCarriedOverCents),
      ),
      ...savingsRows,
      createMetricRow(
        doc,
        'Time Remaining',
        formatTimeMMSS(report.timeRemainingSeconds),
      ),
      createMetricRow(
        doc,
        'Tickets Earned',
        `${report.ticketsEarned.toLocaleString()} 🎟️ Tickets`,
      ),
      createMetricRow(doc, 'Arcade Jobs', `${report.jobsCompleted} done`),
      machineSectionRow,
      ...machineRows,
      ...casinoRows,
      createMetricRow(
        doc,
        'Free Plays & Refunds',
        `${report.freePlaysTriggered.toLocaleString()} free / ${report.refundsTriggered.toLocaleString()} refunds`,
      ),
    );
    table.appendChild(tbody);

    const actions = this.buildActions(doc,
      dialogButton(doc, 'Proceed to Next Shift', 'ptw-btn--primary', () => this.onNextShift?.()));

    const jobsRemarks: HTMLParagraphElement[] = [];
    for (const tool of report.unreturnedTools) {
      const fineLine = doc.createElement('p');
      fineLine.className = 'report-remark';
      fineLine.textContent =
        `${TOOL_LABELS[tool]} not returned: \u2212${formatCash(MISSING_EQUIPMENT_FINE_CENTS)} from your cash next shift`;
      jobsRemarks.push(fineLine);
    }
    jobsRemarks.push(...contrabandRemarks(doc, report.contraband, report.quotaMet));

    this.panel.append(
      memoBar,
      heading,
      badgeRow,
      remark,
      ...jobsRemarks,
      hrCallout,
      table,
      ...actions,
    );
    this.reveal();
  }

  showFired(state: GameState, playerId: PlayerId): void {
    if (!this.overlay || !this.panel) return;

    const doc = this.panel.ownerDocument;
    this.panel.textContent = '';
    this.panel.className = 'ptw-modal-panel report-panel report-panel--fired';
    const notice = state.deed.owner === null ? FIRED_NOTICE : OWNER_CLOSING_NOTICE;
    this.panel.setAttribute('aria-label', notice.label);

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
    stamp.textContent = notice.stamp;
    memoBar.append(memoTag, stamp);

    const heading = doc.createElement('h2');
    heading.className = 'report-heading report-heading--fired';
    heading.textContent = notice.heading;

    const remark = doc.createElement('p');
    remark.className = 'report-remark report-remark--fired';
    remark.textContent = `"${hrRemark}"`;

    const firedCallout = doc.createElement('div');
    firedCallout.className = 'report-hr-callout report-hr-callout--fired';
    const firedCalloutTitle = doc.createElement('div');
    firedCalloutTitle.className = 'report-hr-callout-title';
    firedCalloutTitle.textContent = notice.memoTitle;
    const firedCalloutBody = doc.createElement('p');
    firedCalloutBody.className = 'report-hr-callout-body';
    firedCalloutBody.textContent = notice.memo;
    firedCallout.append(firedCalloutTitle, firedCalloutBody);

    const table = doc.createElement('table');
    table.className = 'report-table';
    const tbody = doc.createElement('tbody');

    tbody.append(
      createMetricRow(doc, 'Shifts Survived', `${shiftsSurvived}`),
      createMetricRow(
        doc,
        `Shift #${state.shift} Quota Progress`,
        `${state.tickets.toLocaleString()} / ${state.quota.toLocaleString()} 🎟️ Tickets`,
        'report-value--negative',
      ),
      createMetricRow(
        doc,
        `Shift #${state.shift} Tickets Earned`,
        `${playerShiftTickets.toLocaleString()} 🎟️ Tickets`,
      ),
      createMetricRow(
        doc,
        'Total Run Tickets Earned',
        `${state.totalTicketsEarned.toLocaleString()} 🎟️ Tickets`,
      ),
      createMetricRow(
        doc,
        'Total Cash Gambled',
        formatCash(state.totalCashGambledCents),
      ),
    );
    table.appendChild(tbody);

    const actions = this.buildActions(doc,
      dialogButton(doc, 'Start New Run', 'ptw-btn--danger', () => this.onNewRun?.()));

    const contraband = state.lastReport
      ? contrabandRemarks(doc, state.lastReport.contraband, false)
      : [];
    this.panel.append(memoBar, heading, remark, ...contraband, firedCallout, table, ...actions);
    this.reveal();
  }

  showSave(view: SaveView): void {
    this.saveView = view;
    this.saveControl?.show(view);
  }

  /** While Pause is open over it, nothing on it can be pressed or reached by Tab. */
  setCovered(covered: boolean): void {
    if (this.overlay) this.overlay.inert = covered;
    if (!covered && this.openState) this.panel?.focus({ preventScroll: true });
  }

  /** The way on, with Save Run and Return to Home beside it, and the line about saving below. */
  private buildActions(doc: Document, wayOn: HTMLButtonElement): HTMLElement[] {
    const actions = doc.createElement('div');
    actions.className = 'report-actions';
    if (!this.saving) {
      actions.append(wayOn);
      return [actions];
    }
    const { onSaveRun, onReturnHome } = this.saving;
    this.saveControl = new SaveControl(doc, onSaveRun);
    this.saveControl.show(this.saveView);
    actions.append(dialogButton(doc, 'Return to Home', 'ptw-btn--secondary', onReturnHome), this.saveControl.button, wayOn);
    return [actions, this.saveControl.note];
  }

  /** With the focus on the window, not a button: whatever was pressed as the bell rang chooses nothing. */
  private reveal(): void {
    this.overlay?.classList.remove('is-hidden');
    this.openState = true;
    this.panel?.focus({ preventScroll: true });
  }

  hide(): void {
    this.openState = false;
    if (this.overlay) {
      this.overlay.inert = false;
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
    this.saving = null;
    this.saveControl = null;
  }
}
