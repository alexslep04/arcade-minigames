import type { SoundManager } from '../audio/sfx';
import { BACCARAT_CONFIG } from '../sim/config';
import type {
  BaccaratBetTarget,
  BaccaratOutcome,
  BaccaratState,
} from '../sim/types';
import { SETTLE_DELAY_S, playSettlement } from './casinoDock';

export interface BaccaratViewCallbacks {
  sound: SoundManager;
  onBet(target: BaccaratBetTarget, betCents: number): void;
  onReset(): void;
  onExit(): void;
}

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

interface TargetSpec {
  target: BaccaratBetTarget;
  label: string;
  variantClass: string;
}

const TARGET_SPECS: readonly TargetSpec[] = [
  {
    target: 'player',
    label: 'Player (1:1)',
    variantClass: 'casino-btn--emerald',
  },
  {
    target: 'banker',
    label: 'Banker (0.95:1)',
    variantClass: 'casino-btn--red',
  },
  {
    target: 'tie',
    label: 'Tie (8:1)',
    variantClass: 'casino-btn--gold',
  },
] as const;

interface TargetButtonEntry {
  target: BaccaratBetTarget;
  button: HTMLButtonElement;
}

interface ChipButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

function formatBaccaratOutcome(
  outcome: BaccaratOutcome,
  betTarget: BaccaratBetTarget | null,
  betCents: number,
  payoutCents: number,
): { text: string; tone: 'win' | 'push' | 'lose' } {
  if (outcome === 'tie') {
    if (betTarget === 'tie') {
      const profit = Math.max(0, payoutCents - betCents);
      return {
        text: `TIE WINS! +${formatCash(profit)} (Payout ${formatCash(payoutCents)})`,
        tone: 'win',
      };
    }
    return {
      text: `TIE — PUSH (Returned ${formatCash(payoutCents)})`,
      tone: 'push',
    };
  }

  if (outcome === 'player_win') {
    if (betTarget === 'player') {
      const profit = Math.max(0, payoutCents - betCents);
      return {
        text: `PLAYER WINS! +${formatCash(profit)} (Payout ${formatCash(payoutCents)})`,
        tone: 'win',
      };
    }
    return {
      text: `PLAYER WINS -${formatCash(betCents)}`,
      tone: 'lose',
    };
  }

  if (outcome === 'banker_win') {
    if (betTarget === 'banker') {
      const profit = Math.max(0, payoutCents - betCents);
      return {
        text: `BANKER WINS! +${formatCash(profit)} (Payout ${formatCash(payoutCents)})`,
        tone: 'win',
      };
    }
    return {
      text: `BANKER WINS -${formatCash(betCents)}`,
      tone: 'lose',
    };
  }

  return { text: '', tone: 'lose' };
}

/**
 * Compact bottom-docked Punto Banco Baccarat casino bar.
 * Leaves the upper ~70%+ of the viewport clear so players see the physical 3D cards on felt.
 * Cash-only; uses safe DOM creation exclusively.
 */
export class BaccaratView {
  private readonly callbacks: BaccaratViewCallbacks;

  private mounted = false;
  private selectedTarget: BaccaratBetTarget = 'player';
  private selectedBetCents: number = BACCARAT_CONFIG.betPresetsCents[0];
  private latestState: BaccaratState | null = null;
  private latestCashCents = 0;

  private root: HTMLElement | null = null;
  private cashValueEl: HTMLElement | null = null;
  private betValueEl: HTMLElement | null = null;
  private playerTotalEl: HTMLElement | null = null;
  private bankerTotalEl: HTMLElement | null = null;
  private outcomeEl: HTMLElement | null = null;

  private targetButtons: TargetButtonEntry[] = [];
  private chipButtons: ChipButtonEntry[] = [];
  private dealButtonEl: HTMLButtonElement | null = null;
  private newHandButtonEl: HTMLButtonElement | null = null;

  constructor(callbacks: BaccaratViewCallbacks) {
    this.callbacks = callbacks;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) {
      this.unmount();
    }

    this.mounted = true;
    this.selectedTarget = 'player';
    this.selectedBetCents = BACCARAT_CONFIG.betPresetsCents[0];
    this.latestState = null;
    this.latestCashCents = 0;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'casino-dock-overlay';

    const bar = doc.createElement('div');
    bar.className = 'casino-dock-bar casino-dock-bar--baccarat';

    const infoRow = this.buildInfoRow(doc);
    const controlsRow = this.buildControlsRow(doc);

    bar.append(infoRow, controlsRow);
    overlay.appendChild(bar);
    container.appendChild(overlay);
    this.root = overlay;

    this.syncSelectionVisuals();
  }

  update(state: BaccaratState, cashCents: number): void {
    if (!this.mounted) return;

    if (this.latestState && this.latestState.phase !== 'resolved' && state.phase === 'resolved') {
      this.callbacks.sound.playCardDeal();
      playSettlement(this.callbacks.sound, state.payoutCents, state.betCents, SETTLE_DELAY_S);
    }
    this.latestState = state;
    this.latestCashCents = cashCents;

    const isResolved = state.phase === 'resolved';

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(cashCents);
    }

    if (this.betValueEl) {
      this.betValueEl.textContent = formatCash(
        isResolved ? state.betCents : this.selectedBetCents,
      );
    }

    if (this.playerTotalEl) {
      this.playerTotalEl.textContent = isResolved
        ? `Player: ${state.playerTotal}`
        : 'Player: —';
    }

    if (this.bankerTotalEl) {
      this.bankerTotalEl.textContent = isResolved
        ? `Banker: ${state.bankerTotal}`
        : 'Banker: —';
    }

    this.renderOutcomeBanner(state, cashCents);

    for (const entry of this.targetButtons) {
      entry.button.disabled = isResolved;
    }

    for (const entry of this.chipButtons) {
      entry.button.disabled = isResolved || cashCents < entry.amountCents;
    }

    if (this.dealButtonEl) {
      const canDeal =
        !isResolved &&
        cashCents >= this.selectedBetCents &&
        this.selectedBetCents >= BACCARAT_CONFIG.minBetCents;
      this.dealButtonEl.disabled = !canDeal;
    }

    if (this.newHandButtonEl) {
      this.newHandButtonEl.disabled = !isResolved;
      this.newHandButtonEl.style.display = isResolved ? '' : 'none';
    }

    this.syncSelectionVisuals();
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.root?.remove();
    this.root = null;
    this.cashValueEl = null;
    this.betValueEl = null;
    this.playerTotalEl = null;
    this.bankerTotalEl = null;
    this.outcomeEl = null;
    this.targetButtons = [];
    this.chipButtons = [];
    this.dealButtonEl = null;
    this.newHandButtonEl = null;
    this.latestState = null;
    this.latestCashCents = 0;
  }

  private buildInfoRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-info';

    const pills = doc.createElement('div');
    pills.className = 'casino-dock-pills';

    const titleBadge = doc.createElement('span');
    titleBadge.className = 'casino-dock-title';
    titleBadge.textContent = 'BACCARAT';

    const cashPill = doc.createElement('span');
    cashPill.className = 'casino-dock-pill casino-dock-pill--cash';
    const cashLabel = doc.createElement('span');
    cashLabel.className = 'casino-dock-pill-label';
    cashLabel.textContent = 'Cash';
    const cashVal = doc.createElement('strong');
    cashVal.className = 'casino-dock-pill-value';
    cashVal.textContent = '$0.00';
    cashPill.append(cashLabel, cashVal);
    this.cashValueEl = cashVal;

    const betPill = doc.createElement('span');
    betPill.className = 'casino-dock-pill casino-dock-pill--bet';
    const betLabel = doc.createElement('span');
    betLabel.className = 'casino-dock-pill-label';
    betLabel.textContent = 'Bet:';
    const betVal = doc.createElement('strong');
    betVal.className = 'casino-dock-pill-value';
    betVal.textContent = formatCash(this.selectedBetCents);
    betPill.append(betLabel, betVal);
    this.betValueEl = betVal;

    const playerPill = doc.createElement('span');
    playerPill.className = 'casino-dock-pill casino-dock-pill--player';
    playerPill.textContent = 'Player: —';
    this.playerTotalEl = playerPill;

    const bankerPill = doc.createElement('span');
    bankerPill.className = 'casino-dock-pill';
    bankerPill.textContent = 'Banker: —';
    this.bankerTotalEl = bankerPill;

    pills.append(titleBadge, cashPill, betPill, playerPill, bankerPill);

    const outcomeEl = doc.createElement('div');
    outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
    outcomeEl.textContent = 'Choose Target & Bet · Cash Only';
    this.outcomeEl = outcomeEl;

    row.append(pills, outcomeEl);
    return row;
  }

  private buildControlsRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-controls';

    const actionsWrap = doc.createElement('div');
    actionsWrap.className = 'casino-dock-actions';

    const targetGroup = doc.createElement('div');
    targetGroup.className = 'casino-dock-btn-group casino-target-group';

    this.targetButtons = [];
    for (const spec of TARGET_SPECS) {
      const btn = this.createButton(
        doc,
        spec.label,
        `${spec.variantClass} casino-target-btn`,
      );
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled) return;
        this.selectedTarget = spec.target;
        this.syncSelectionVisuals();
      });
      this.targetButtons.push({ target: spec.target, button: btn });
      targetGroup.appendChild(btn);
    }

    const chipGroup = doc.createElement('div');
    chipGroup.className = 'casino-dock-btn-group casino-chip-group';

    this.chipButtons = [];
    for (const amountCents of BACCARAT_CONFIG.betPresetsCents) {
      const btn = this.createButton(
        doc,
        formatCash(amountCents),
        'casino-btn--gold casino-chip-btn',
      );
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled) return;
        this.selectedBetCents = amountCents;
        this.refreshAfterSelectionChange();
      });
      this.chipButtons.push({ amountCents, button: btn });
      chipGroup.appendChild(btn);
    }

    const actionGroup = doc.createElement('div');
    actionGroup.className = 'casino-dock-btn-group';

    const dealBtn = this.createButton(doc, 'Deal', 'casino-btn--emerald');
    dealBtn.addEventListener('click', () => {
      if (!this.mounted || dealBtn.disabled) return;
      this.callbacks.onBet(this.selectedTarget, this.selectedBetCents);
    });
    this.dealButtonEl = dealBtn;

    const newHandBtn = this.createButton(doc, 'New Hand', 'casino-btn--gold');
    newHandBtn.style.display = 'none';
    newHandBtn.disabled = true;
    newHandBtn.addEventListener('click', () => {
      if (!this.mounted || newHandBtn.disabled) return;
      this.callbacks.onReset();
    });
    this.newHandButtonEl = newHandBtn;

    actionGroup.append(dealBtn, newHandBtn);
    actionsWrap.append(targetGroup, chipGroup, actionGroup);

    const standUpBtn = this.createButton(
      doc,
      'Stand Up (Esc)',
      'casino-btn--crimson',
    );
    standUpBtn.addEventListener('click', () => {
      if (!this.mounted || standUpBtn.disabled) return;
      this.callbacks.onExit();
    });

    row.append(actionsWrap, standUpBtn);
    return row;
  }

  private createButton(
    doc: Document,
    label: string,
    variantClass: string,
  ): HTMLButtonElement {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `casino-btn ${variantClass}`;
    btn.textContent = label;
    return btn;
  }

  private refreshAfterSelectionChange(): void {
    if (this.latestState) {
      this.update(this.latestState, this.latestCashCents);
      return;
    }
    if (this.betValueEl) {
      this.betValueEl.textContent = formatCash(this.selectedBetCents);
    }
    this.syncSelectionVisuals();
  }

  private syncSelectionVisuals(): void {
    for (const entry of this.targetButtons) {
      const selected = entry.target === this.selectedTarget;
      entry.button.classList.toggle('is-selected', selected);
      entry.button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
    for (const entry of this.chipButtons) {
      const selected = entry.amountCents === this.selectedBetCents;
      entry.button.classList.toggle('is-selected', selected);
      entry.button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  private renderOutcomeBanner(state: BaccaratState, cashCents: number): void {
    if (!this.outcomeEl) return;

    if (state.phase === 'resolved' && state.outcome !== null) {
      const formatted = formatBaccaratOutcome(
        state.outcome,
        state.betTarget,
        state.betCents,
        state.payoutCents,
      );
      this.outcomeEl.textContent = formatted.text;
      this.outcomeEl.className = `casino-dock-outcome casino-dock-outcome--${formatted.tone}`;
      return;
    }

    if (cashCents < BACCARAT_CONFIG.minBetCents) {
      this.outcomeEl.textContent = 'Insufficient Cash';
      this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--lose';
      return;
    }

    this.outcomeEl.textContent = 'Choose Target & Bet · Cash Only';
    this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
  }
}
