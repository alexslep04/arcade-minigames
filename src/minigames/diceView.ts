import type { SoundManager } from '../audio/sfx';
import { HIGH_LOW_DICE_CONFIG } from '../sim/config';
import type { DiceBetTarget, HighLowDiceState } from '../sim/types';

export interface DiceViewCallbacks {
  sound: SoundManager;
  onRoll(target: DiceBetTarget, betCents: number): void;
  onReset(): void;
  onExit(): void;
}

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

interface TargetSpec {
  target: DiceBetTarget;
  label: string;
  variantClass: string;
}

const TARGET_SPECS: readonly TargetSpec[] = [
  {
    target: 'under_7',
    label: 'Under 7 (1:1)',
    variantClass: 'casino-btn--emerald',
  },
  {
    target: 'exact_7',
    label: 'Exact 7 (4:1)',
    variantClass: 'casino-btn--gold',
  },
  {
    target: 'over_7',
    label: 'Over 7 (1:1)',
    variantClass: 'casino-btn--red',
  },
] as const;

interface TargetButtonEntry {
  target: DiceBetTarget;
  button: HTMLButtonElement;
}

interface ChipButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

/**
 * Compact bottom-docked High-Low Dice casino bar.
 * Leaves the upper ~70%+ of the viewport clear so players see the tumbling 3D dice in the dice pit.
 * Strictly hides rolled numbers and win/loss payout while `rolling === true`.
 * Cash-only; uses safe DOM creation exclusively.
 */
export class DiceView {
  private readonly callbacks: DiceViewCallbacks;

  private mounted = false;
  private selectedTarget: DiceBetTarget = 'under_7';
  private selectedBetCents: number = HIGH_LOW_DICE_CONFIG.betPresetsCents[0];
  private latestState: HighLowDiceState | null = null;
  private latestCashCents = 0;
  private latestRolling = false;

  private root: HTMLElement | null = null;
  private cashValueEl: HTMLElement | null = null;
  private betValueEl: HTMLElement | null = null;
  private rollReadoutEl: HTMLElement | null = null;
  private outcomeEl: HTMLElement | null = null;

  private targetButtons: TargetButtonEntry[] = [];
  private chipButtons: ChipButtonEntry[] = [];
  private rollButtonEl: HTMLButtonElement | null = null;
  private rollAgainButtonEl: HTMLButtonElement | null = null;

  constructor(callbacks: DiceViewCallbacks) {
    this.callbacks = callbacks;
  }

  mount(container: HTMLElement): void {
    if (this.mounted) {
      this.unmount();
    }

    this.mounted = true;
    this.selectedTarget = 'under_7';
    this.selectedBetCents = HIGH_LOW_DICE_CONFIG.betPresetsCents[0];
    this.latestState = null;
    this.latestCashCents = 0;
    this.latestRolling = false;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'casino-dock-overlay';

    const bar = doc.createElement('div');
    bar.className = 'casino-dock-bar casino-dock-bar--dice';

    const infoRow = this.buildInfoRow(doc);
    const controlsRow = this.buildControlsRow(doc);

    bar.append(infoRow, controlsRow);
    overlay.appendChild(bar);
    container.appendChild(overlay);
    this.root = overlay;

    this.syncSelectionVisuals();
  }

  update(state: HighLowDiceState, cashCents: number, rolling: boolean): void {
    if (!this.mounted) return;

    this.cue(state, rolling);
    this.latestState = state;
    this.latestCashCents = cashCents;
    this.latestRolling = rolling;

    const isResolved = state.phase === 'resolved';
    const showResult = isResolved && !rolling;

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(cashCents);
    }

    if (this.betValueEl) {
      this.betValueEl.textContent = formatCash(
        isResolved ? state.betCents : this.selectedBetCents,
      );
    }

    if (this.rollReadoutEl) {
      if (rolling) {
        this.rollReadoutEl.textContent = 'Dice: Rolling...';
      } else if (showResult && state.dice !== null && state.total !== null) {
        this.rollReadoutEl.textContent = `[${state.dice[0]}] + [${state.dice[1]}] = ${state.total}`;
      } else {
        this.rollReadoutEl.textContent = 'Dice: —';
      }
    }

    this.renderOutcomeBanner(state, cashCents, rolling);

    for (const entry of this.targetButtons) {
      entry.button.disabled = rolling || isResolved;
    }

    for (const entry of this.chipButtons) {
      entry.button.disabled =
        rolling || isResolved || cashCents < entry.amountCents;
    }

    if (this.rollButtonEl) {
      const canRoll =
        !rolling &&
        !isResolved &&
        cashCents >= this.selectedBetCents &&
        this.selectedBetCents >= HIGH_LOW_DICE_CONFIG.minBetCents;
      this.rollButtonEl.disabled = !canRoll;
    }

    if (this.rollAgainButtonEl) {
      this.rollAgainButtonEl.disabled = !showResult;
      this.rollAgainButtonEl.style.display = showResult ? '' : 'none';
    }

    this.syncSelectionVisuals();
  }

  /** Rattle when the dice are thrown; the result only once they have landed. */
  private cue(state: HighLowDiceState, rolling: boolean): void {
    const prev = this.latestState;
    if (!prev) return;
    const landed = !rolling && state.phase === 'resolved';
    const wasLanded = !this.latestRolling && prev.phase === 'resolved';
    // Without a 3D table the roll and its result arrive in one update.
    const thrown = (rolling && !this.latestRolling) || (landed && prev.phase !== 'resolved');
    if (thrown) this.callbacks.sound.playDiceRoll();
    if (landed && !wasLanded) {
      if (state.won) this.callbacks.sound.playWin();
      else this.callbacks.sound.playLose();
    }
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.root?.remove();
    this.root = null;
    this.cashValueEl = null;
    this.betValueEl = null;
    this.rollReadoutEl = null;
    this.outcomeEl = null;
    this.targetButtons = [];
    this.chipButtons = [];
    this.rollButtonEl = null;
    this.rollAgainButtonEl = null;
    this.latestState = null;
    this.latestCashCents = 0;
    this.latestRolling = false;
  }

  private buildInfoRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-info';

    const pills = doc.createElement('div');
    pills.className = 'casino-dock-pills';

    const titleBadge = doc.createElement('span');
    titleBadge.className = 'casino-dock-title';
    titleBadge.textContent = 'HIGH-LOW DICE';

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

    const rollPill = doc.createElement('span');
    rollPill.className = 'casino-dock-pill casino-dock-pill--player dice-roll-pill';
    rollPill.textContent = 'Dice: —';
    this.rollReadoutEl = rollPill;

    pills.append(titleBadge, cashPill, betPill, rollPill);

    const outcomeEl = doc.createElement('div');
    outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
    outcomeEl.textContent = 'Pick Under / Exact / Over 7 · Cash Only';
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
    for (const amountCents of HIGH_LOW_DICE_CONFIG.betPresetsCents) {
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

    const rollBtn = this.createButton(doc, 'Roll Dice', 'casino-btn--emerald');
    rollBtn.addEventListener('click', () => {
      if (!this.mounted || rollBtn.disabled) return;
      this.callbacks.onRoll(this.selectedTarget, this.selectedBetCents);
    });
    this.rollButtonEl = rollBtn;

    const rollAgainBtn = this.createButton(
      doc,
      'Roll Again',
      'casino-btn--gold',
    );
    rollAgainBtn.style.display = 'none';
    rollAgainBtn.disabled = true;
    rollAgainBtn.addEventListener('click', () => {
      if (!this.mounted || rollAgainBtn.disabled) return;
      this.callbacks.onReset();
    });
    this.rollAgainButtonEl = rollAgainBtn;

    actionGroup.append(rollBtn, rollAgainBtn);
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
      this.update(this.latestState, this.latestCashCents, this.latestRolling);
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

  private renderOutcomeBanner(
    state: HighLowDiceState,
    cashCents: number,
    rolling: boolean,
  ): void {
    if (!this.outcomeEl) return;

    if (rolling) {
      this.outcomeEl.textContent = 'Rolling dice...';
      this.outcomeEl.className =
        'casino-dock-outcome casino-dock-outcome--neutral';
      return;
    }

    if (state.phase === 'resolved') {
      if (state.won) {
        const profit = Math.max(0, state.payoutCents - state.betCents);
        this.outcomeEl.textContent = `YOU WIN! +${formatCash(profit)} (Payout ${formatCash(state.payoutCents)})`;
        this.outcomeEl.className =
          'casino-dock-outcome casino-dock-outcome--win';
      } else {
        this.outcomeEl.textContent = `HOUSE WINS -${formatCash(state.betCents)}`;
        this.outcomeEl.className =
          'casino-dock-outcome casino-dock-outcome--lose';
      }
      return;
    }

    if (cashCents < HIGH_LOW_DICE_CONFIG.minBetCents) {
      this.outcomeEl.textContent = 'Insufficient Cash';
      this.outcomeEl.className =
        'casino-dock-outcome casino-dock-outcome--lose';
      return;
    }

    this.outcomeEl.textContent = 'Pick Under / Exact / Over 7 · Cash Only';
    this.outcomeEl.className =
      'casino-dock-outcome casino-dock-outcome--neutral';
  }
}
