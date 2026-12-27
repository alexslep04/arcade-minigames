import { LOAN_SHARK_CONFIG } from '../sim/config';
import type { GameState, PlayerId } from '../sim/types';

function formatCash(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Cash-only Loan Shark modal ("Frank's VIP Loans").
 */
export class LoanSharkModal {
  private overlay: HTMLDivElement | null = null;
  private cashValueEl: HTMLSpanElement | null = null;
  private debtValueEl: HTMLSpanElement | null = null;
  private statusBadgeEl: HTMLSpanElement | null = null;
  private borrowHintEl: HTMLParagraphElement | null = null;
  private lockerHintEl: HTMLParagraphElement | null = null;
  private borrowButtons: HTMLButtonElement[] = [];
  private repaySectionEl: HTMLDivElement | null = null;
  private repayFiveBtn: HTMLButtonElement | null = null;
  private repayFullBtn: HTMLButtonElement | null = null;
  private repayAllCashBtn: HTMLButtonElement | null = null;

  private openState = false;
  private currentDebtCents = 0;
  private currentCashCents = 0;
  private onBorrow: ((principalCents: number) => void) | null = null;
  private onRepay: ((amountCents: number) => void) | null = null;
  private onClose: (() => void) | null = null;

  mount(
    container: HTMLElement,
    onBorrow: (principalCents: number) => void,
    onRepay: (amountCents: number) => void,
    onClose: () => void,
  ): void {
    this.unmount();

    this.onBorrow = onBorrow;
    this.onRepay = onRepay;
    this.onClose = onClose;

    const doc = container.ownerDocument;

    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay is-hidden';
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay && this.openState) {
        this.onClose?.();
      }
    });

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel loan-modal-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', "Frank's VIP Loans");

    const header = doc.createElement('div');
    header.className = 'loan-modal-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'loan-modal-title-wrap';
    const title = doc.createElement('h2');
    title.className = 'loan-modal-title';
    title.textContent = "FRANK'S VIP LOANS — CASH ONLY";
    const subtitle = doc.createElement('p');
    subtitle.className = 'loan-modal-subtitle';
    subtitle.textContent =
      'Instant emergency cash advances. No credit checks, no mercy.';
    titleWrap.append(title, subtitle);

    const readouts = doc.createElement('div');
    readouts.className = 'loan-modal-readouts';

    const cashPill = doc.createElement('div');
    cashPill.className = 'loan-modal-readout loan-modal-cash';
    const cashValueEl = doc.createElement('span');
    cashValueEl.textContent = 'Cash: $0.00';
    cashPill.appendChild(cashValueEl);

    const debtPill = doc.createElement('div');
    debtPill.className = 'loan-modal-readout loan-modal-debt';
    const debtValueEl = doc.createElement('span');
    debtValueEl.textContent = 'Current Debt: $0.00';
    debtPill.appendChild(debtValueEl);

    readouts.append(cashPill, debtPill);
    header.append(titleWrap, readouts);

    const termsEl = doc.createElement('p');
    termsEl.className = 'loan-modal-terms';
    termsEl.textContent =
      'Repay 2x by next shift. Unpaid debt compounds +50% per shift; 2+ shifts overdue: Frank takes half your cash each shift, locker included.';

    const lockerHintEl = doc.createElement('p');
    lockerHintEl.className = 'loan-modal-borrow-hint loan-modal-locker-hint is-hidden';

    const statusRow = doc.createElement('div');
    statusRow.className = 'loan-modal-status-row';
    const statusBadgeEl = doc.createElement('span');
    statusBadgeEl.className = 'loan-modal-status-badge is-hidden';
    statusRow.appendChild(statusBadgeEl);

    // Borrow section
    const borrowSection = doc.createElement('div');
    borrowSection.className = 'loan-modal-section loan-modal-borrow-section';

    const borrowTitle = doc.createElement('h3');
    borrowTitle.className = 'loan-modal-section-title';
    borrowTitle.textContent = 'Borrow Cash';

    const borrowHintEl = doc.createElement('p');
    borrowHintEl.className = 'loan-modal-borrow-hint is-hidden';

    const presetsRow = doc.createElement('div');
    presetsRow.className = 'loan-modal-presets';

    for (const principalCents of LOAN_SHARK_CONFIG.loanPresetsCents) {
      const oweCents =
        principalCents * LOAN_SHARK_CONFIG.initialDebtMultiplier;
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ptw-btn ptw-btn--primary loan-modal-borrow-btn';
      btn.textContent = `${formatCash(principalCents)} → Owe ${formatCash(oweCents)}`;
      btn.addEventListener('click', () => {
        this.onBorrow?.(principalCents);
      });
      presetsRow.appendChild(btn);
      this.borrowButtons.push(btn);
    }

    borrowSection.append(borrowTitle, borrowHintEl, presetsRow);

    // Repay section
    const repaySectionEl = doc.createElement('div');
    repaySectionEl.className =
      'loan-modal-section loan-modal-repay-section is-hidden';

    const repayTitle = doc.createElement('h3');
    repayTitle.className = 'loan-modal-section-title';
    repayTitle.textContent = 'Repay Debt';

    const repayActions = doc.createElement('div');
    repayActions.className = 'loan-modal-repay-actions';

    const repayFiveBtn = doc.createElement('button');
    repayFiveBtn.type = 'button';
    repayFiveBtn.className =
      'ptw-btn ptw-btn--secondary loan-modal-repay-btn loan-modal-repay-five';
    repayFiveBtn.textContent = 'Pay $5.00';
    repayFiveBtn.disabled = true;
    repayFiveBtn.addEventListener('click', () => {
      this.onRepay?.(500);
    });

    const repayFullBtn = doc.createElement('button');
    repayFullBtn.type = 'button';
    repayFullBtn.className =
      'ptw-btn ptw-btn--primary loan-modal-repay-btn loan-modal-repay-full';
    repayFullBtn.textContent = 'Pay Full Debt ($0.00)';
    repayFullBtn.disabled = true;
    repayFullBtn.addEventListener('click', () => {
      this.onRepay?.(this.currentDebtCents);
    });

    const repayAllCashBtn = doc.createElement('button');
    repayAllCashBtn.type = 'button';
    repayAllCashBtn.className =
      'ptw-btn ptw-btn--danger loan-modal-repay-btn loan-modal-repay-all is-hidden';
    repayAllCashBtn.textContent = 'Pay All Cash ($0.00)';
    repayAllCashBtn.disabled = true;
    repayAllCashBtn.addEventListener('click', () => {
      this.onRepay?.(this.currentCashCents);
    });

    repayActions.append(repayFiveBtn, repayFullBtn, repayAllCashBtn);
    repaySectionEl.append(repayTitle, repayActions);

    const footer = doc.createElement('div');
    footer.className = 'loan-modal-footer';

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ptw-btn ptw-btn--secondary loan-modal-close-btn';
    closeBtn.textContent = 'Close (Esc)';
    closeBtn.addEventListener('click', () => {
      this.onClose?.();
    });

    footer.appendChild(closeBtn);
    panel.append(
      header,
      termsEl,
      lockerHintEl,
      statusRow,
      borrowSection,
      repaySectionEl,
      footer,
    );
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.cashValueEl = cashValueEl;
    this.debtValueEl = debtValueEl;
    this.statusBadgeEl = statusBadgeEl;
    this.borrowHintEl = borrowHintEl;
    this.lockerHintEl = lockerHintEl;
    this.repaySectionEl = repaySectionEl;
    this.repayFiveBtn = repayFiveBtn;
    this.repayFullBtn = repayFullBtn;
    this.repayAllCashBtn = repayAllCashBtn;
    this.openState = false;
  }

  open(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;
    this.openState = true;
    this.update(state, playerId);
    this.overlay.classList.remove('is-hidden');
  }

  update(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;

    const player = state.players[playerId];
    const cashCents = player ? player.cashCents : 0;
    const debtCents = player ? player.loan.debtCents : 0;
    const overdueShifts = player ? player.loan.overdueShifts : 0;

    this.currentCashCents = cashCents;
    this.currentDebtCents = debtCents;

    if (this.cashValueEl) {
      this.cashValueEl.textContent = `Cash: ${formatCash(cashCents)}`;
    }
    if (this.debtValueEl) {
      this.debtValueEl.textContent = `Current Debt: ${formatCash(debtCents)}`;
    }

    // The locker is out of reach before a shift.
    if (this.lockerHintEl) {
      const storedCents = state.phase === 'pre_shift' ? (player?.locker.cashCents ?? 0) : 0;
      this.lockerHintEl.textContent = storedCents > 0
        ? `The ${formatCash(storedCents)} in your locker can't be used here.`
        : '';
      this.lockerHintEl.classList.toggle('is-hidden', storedCents === 0);
    }

    // Status badge
    if (this.statusBadgeEl) {
      this.statusBadgeEl.classList.remove(
        'loan-modal-status-badge--next',
        'loan-modal-status-badge--due',
        'loan-modal-status-badge--overdue',
      );
      if (debtCents <= 0) {
        this.statusBadgeEl.classList.add('is-hidden');
        this.statusBadgeEl.textContent = '';
      } else {
        this.statusBadgeEl.classList.remove('is-hidden');
        if (overdueShifts === 0) {
          this.statusBadgeEl.textContent = 'DUE NEXT SHIFT';
          this.statusBadgeEl.classList.add('loan-modal-status-badge--next');
        } else if (overdueShifts === 1) {
          this.statusBadgeEl.textContent = 'DUE NOW';
          this.statusBadgeEl.classList.add('loan-modal-status-badge--due');
        } else {
          this.statusBadgeEl.textContent = 'OVERDUE — FRANK TAKES HALF YOUR CASH, LOCKER INCLUDED';
          this.statusBadgeEl.classList.add('loan-modal-status-badge--overdue');
        }
      }
    }

    // Borrow controls
    const canBorrow = state.phase === 'shift' && debtCents === 0;
    for (const btn of this.borrowButtons) {
      btn.disabled = !canBorrow;
    }

    if (this.borrowHintEl) {
      if (debtCents > 0) {
        this.borrowHintEl.textContent = 'Pay off existing debt first';
        this.borrowHintEl.classList.remove('is-hidden');
      } else if (state.phase !== 'shift') {
        this.borrowHintEl.textContent = 'Loans available once shift starts';
        this.borrowHintEl.classList.remove('is-hidden');
      } else {
        this.borrowHintEl.textContent = '';
        this.borrowHintEl.classList.add('is-hidden');
      }
    }

    // Repay controls
    const hasDebt = debtCents > 0;
    const canRepayPhase =
      state.phase === 'pre_shift' || state.phase === 'shift';

    if (this.repaySectionEl) {
      this.repaySectionEl.classList.toggle('is-hidden', !hasDebt);
    }

    if (this.repayFiveBtn) {
      this.repayFiveBtn.disabled =
        !hasDebt || !canRepayPhase || cashCents < 500 || debtCents <= 500;
    }

    if (this.repayFullBtn) {
      this.repayFullBtn.textContent = `Pay Full Debt (${formatCash(debtCents)})`;
      this.repayFullBtn.disabled =
        !hasDebt || !canRepayPhase || cashCents < debtCents;
    }

    if (this.repayAllCashBtn) {
      const showAllCash = hasDebt && cashCents > 0 && cashCents < debtCents;
      this.repayAllCashBtn.textContent = `Pay All Cash (${formatCash(cashCents)})`;
      this.repayAllCashBtn.classList.toggle('is-hidden', !showAllCash);
      this.repayAllCashBtn.disabled = !canRepayPhase || !showAllCash;
    }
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
    this.cashValueEl = null;
    this.debtValueEl = null;
    this.statusBadgeEl = null;
    this.borrowHintEl = null;
    this.lockerHintEl = null;
    this.borrowButtons = [];
    this.repaySectionEl = null;
    this.repayFiveBtn = null;
    this.repayFullBtn = null;
    this.repayAllCashBtn = null;
    this.openState = false;
    this.currentDebtCents = 0;
    this.currentCashCents = 0;
    this.onBorrow = null;
    this.onRepay = null;
    this.onClose = null;
  }
}
