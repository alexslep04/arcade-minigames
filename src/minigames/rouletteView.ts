import type { SoundManager } from '../audio/sfx';
import { ROULETTE_CONFIG } from '../sim/config';
import { getRouletteColor } from '../sim/roulette';
import type {
  Action,
  GameState,
  PlayerId,
  RouletteBetType,
} from '../sim/types';

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

interface OutsideBetSpec {
  betType: Exclude<RouletteBetType, 'straight'>;
  label: string;
  variantClass: string;
}

const OUTSIDE_BETS: readonly OutsideBetSpec[] = [
  { betType: 'red', label: 'RED', variantClass: 'roulette-bet-btn--red' },
  { betType: 'black', label: 'BLACK', variantClass: 'roulette-bet-btn--black' },
  { betType: 'odd', label: 'ODD', variantClass: 'roulette-bet-btn--outside' },
  { betType: 'even', label: 'EVEN', variantClass: 'roulette-bet-btn--outside' },
  { betType: 'low', label: '1-18', variantClass: 'roulette-bet-btn--outside' },
  { betType: 'high', label: '19-36', variantClass: 'roulette-bet-btn--outside' },
  {
    betType: 'dozen_1',
    label: '1st 12',
    variantClass: 'roulette-bet-btn--outside',
  },
  {
    betType: 'dozen_2',
    label: '2nd 12',
    variantClass: 'roulette-bet-btn--outside',
  },
  {
    betType: 'dozen_3',
    label: '3rd 12',
    variantClass: 'roulette-bet-btn--outside',
  },
] as const;

interface ChipButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

/**
 * Compact bottom-docked Lucky Lounge Roulette casino bar wired to the pure GameState simulation.
 * Keeps the upper ~72%+ of the viewport clear so the spinning 3D wheel, pearl ball, and felt
 * chips stay in full view. Cash-only; blocks standing up while the wheel is spinning.
 */
export class RouletteView {
  private readonly sound: SoundManager;

  private mounted = false;
  private onDispatch: ((action: Action) => void) | null = null;
  private onSpinRequest: (() => void) | null = null;
  private onClose: (() => void) | null = null;
  private currentPlayerId: PlayerId | null = null;
  private selectedChipCents: number = ROULETTE_CONFIG.chipPresetsCents[0];
  private latestCashCents = 0;
  private latestSpinning = false;

  private lastObservedSpins: number | null = null;
  private lastAnnouncedSpins: number | null = null;

  private root: HTMLElement | null = null;
  private cashValueEl: HTMLElement | null = null;
  private betValueEl: HTMLElement | null = null;
  private numberBadgeEl: HTMLElement | null = null;
  private outcomeEl: HTMLElement | null = null;

  private outsideBetButtons: HTMLButtonElement[] = [];
  private straightSelectEl: HTMLSelectElement | null = null;
  private straightBetBtnEl: HTMLButtonElement | null = null;
  private chipButtons: ChipButtonEntry[] = [];
  private clearBtnEl: HTMLButtonElement | null = null;
  private spinBtnEl: HTMLButtonElement | null = null;
  private standUpBtnEl: HTMLButtonElement | null = null;

  constructor(sound: SoundManager) {
    this.sound = sound;
  }

  mount(
    container: HTMLElement,
    onDispatch: (action: Action) => void,
    onSpinRequest: () => void,
    onClose: () => void,
  ): void {
    if (this.mounted) {
      this.unmount();
    }

    this.mounted = true;
    this.onDispatch = onDispatch;
    this.onSpinRequest = onSpinRequest;
    this.onClose = onClose;
    this.currentPlayerId = null;
    this.selectedChipCents = ROULETTE_CONFIG.chipPresetsCents[0];
    this.latestCashCents = 0;
    this.latestSpinning = false;
    this.lastObservedSpins = null;
    this.lastAnnouncedSpins = null;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'casino-dock-overlay';

    const bar = doc.createElement('div');
    bar.className = 'casino-dock-bar casino-dock-bar--roulette';

    const infoRow = this.buildInfoRow(doc);
    const betsRow = this.buildBetsRow(doc);
    const controlsRow = this.buildControlsRow(doc);

    bar.append(infoRow, betsRow, controlsRow);
    overlay.appendChild(bar);
    container.appendChild(overlay);
    this.root = overlay;

    this.updateChipSelectionStyles();
  }

  render(state: GameState, playerId: PlayerId, spinning: boolean): void {
    if (!this.mounted) return;
    const player = state.players[playerId];
    if (!player) return;

    this.currentPlayerId = playerId;
    const { roulette, cashCents, shiftStats } = player;
    this.latestCashCents = cashCents;
    this.latestSpinning = spinning;
    const spins = shiftStats.rouletteSpins;

    if (this.lastObservedSpins === null) {
      this.lastObservedSpins = spins;
      this.lastAnnouncedSpins = spins;
    } else if (spins < this.lastObservedSpins) {
      this.lastObservedSpins = spins;
      this.lastAnnouncedSpins = spins;
    } else if (spins > this.lastObservedSpins) {
      this.lastObservedSpins = spins;
    }

    // Play win/lose audio once the spin animation settles
    if (
      !spinning &&
      this.lastAnnouncedSpins !== null &&
      spins > this.lastAnnouncedSpins
    ) {
      this.lastAnnouncedSpins = spins;
      if (roulette.lastPayoutCents > 0) {
        this.sound.playWin();
      } else {
        this.sound.playLose();
      }
    }

    const pendingTotalCents = roulette.pendingBets.reduce(
      (sum, bet) => sum + bet.amountCents,
      0,
    );
    const displayedBetCents =
      spinning && pendingTotalCents === 0
        ? roulette.lastTotalWageredCents
        : pendingTotalCents;

    // Avoid spoiling payout in the Cash readout while the wheel is still spinning
    const displayedCashCents =
      spinning &&
      this.lastAnnouncedSpins !== null &&
      spins > this.lastAnnouncedSpins
        ? Math.max(0, cashCents - roulette.lastPayoutCents)
        : cashCents;

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(displayedCashCents);
    }

    if (this.betValueEl) {
      this.betValueEl.textContent = formatCash(displayedBetCents);
    }

    this.renderResultArea(
      spinning,
      roulette.lastWinningNumber,
      roulette.lastWinningColor,
      roulette.lastPayoutCents,
      roulette.lastTotalWageredCents,
      cashCents,
      pendingTotalCents,
    );

    this.syncBetPlacementControls();

    for (const entry of this.chipButtons) {
      entry.button.disabled = spinning;
    }
    this.updateChipSelectionStyles();

    if (this.clearBtnEl) {
      this.clearBtnEl.disabled = spinning || roulette.pendingBets.length === 0;
    }

    if (this.spinBtnEl) {
      this.spinBtnEl.disabled = spinning || roulette.pendingBets.length === 0;
    }

    if (this.standUpBtnEl) {
      this.standUpBtnEl.disabled = spinning;
    }
  }

  canClose(spinning: boolean): boolean {
    return !spinning;
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.root?.remove();
    this.root = null;
    this.cashValueEl = null;
    this.betValueEl = null;
    this.numberBadgeEl = null;
    this.outcomeEl = null;
    this.outsideBetButtons = [];
    this.straightSelectEl = null;
    this.straightBetBtnEl = null;
    this.chipButtons = [];
    this.clearBtnEl = null;
    this.spinBtnEl = null;
    this.standUpBtnEl = null;

    this.onDispatch = null;
    this.onSpinRequest = null;
    this.onClose = null;
    this.currentPlayerId = null;
    this.latestCashCents = 0;
    this.latestSpinning = false;
    this.lastObservedSpins = null;
    this.lastAnnouncedSpins = null;
  }

  private buildInfoRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-info';

    const pills = doc.createElement('div');
    pills.className = 'casino-dock-pills';

    const titleBadge = doc.createElement('span');
    titleBadge.className = 'casino-dock-title';
    titleBadge.textContent = 'ROULETTE';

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
    betVal.textContent = '$0.00';
    betPill.append(betLabel, betVal);
    this.betValueEl = betVal;

    const numberBadge = doc.createElement('span');
    numberBadge.className = 'roulette-number-badge roulette-number-badge--neutral';
    numberBadge.textContent = 'Last: —';
    this.numberBadgeEl = numberBadge;

    pills.append(titleBadge, cashPill, betPill, numberBadge);

    const outcomeEl = doc.createElement('div');
    outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
    outcomeEl.textContent = 'Place Chips & Spin · Cash Only';
    this.outcomeEl = outcomeEl;

    row.append(pills, outcomeEl);
    return row;
  }

  private buildBetsRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'roulette-bets-row';

    this.outsideBetButtons = [];
    for (const spec of OUTSIDE_BETS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `casino-btn roulette-bet-btn ${spec.variantClass}`;
      btn.textContent = spec.label;
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled || !this.currentPlayerId) return;
        this.sound.playCoinInsert();
        this.onDispatch?.({
          type: 'ROULETTE_PLACE_BET',
          playerId: this.currentPlayerId,
          betType: spec.betType,
          amountCents: this.selectedChipCents,
        });
      });
      this.outsideBetButtons.push(btn);
      row.appendChild(btn);
    }

    const straightGroup = doc.createElement('div');
    straightGroup.className = 'roulette-straight-group';

    const select = doc.createElement('select');
    select.className = 'roulette-straight-select';
    select.setAttribute('aria-label', 'Straight number');
    for (let n = 0; n <= 36; n++) {
      const opt = doc.createElement('option');
      opt.value = String(n);
      const color = getRouletteColor(n);
      const colorTag = color === 'green' ? 'G' : color === 'red' ? 'R' : 'B';
      opt.textContent = `${n} (${colorTag})`;
      select.appendChild(opt);
    }
    this.straightSelectEl = select;

    const straightBtn = doc.createElement('button');
    straightBtn.type = 'button';
    straightBtn.className = 'casino-btn roulette-bet-btn casino-btn--gold';
    straightBtn.textContent = 'Bet Straight';
    straightBtn.addEventListener('click', () => {
      if (!this.mounted || straightBtn.disabled || !this.currentPlayerId) return;
      const parsed = Number.parseInt(this.straightSelectEl?.value ?? '0', 10);
      const straightNumber = Number.isInteger(parsed)
        ? Math.max(0, Math.min(36, parsed))
        : 0;
      this.sound.playCoinInsert();
      this.onDispatch?.({
        type: 'ROULETTE_PLACE_BET',
        playerId: this.currentPlayerId,
        betType: 'straight',
        straightNumber,
        amountCents: this.selectedChipCents,
      });
    });
    this.straightBetBtnEl = straightBtn;

    straightGroup.append(select, straightBtn);
    row.appendChild(straightGroup);
    return row;
  }

  private buildControlsRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-controls';

    const chipGroup = doc.createElement('div');
    chipGroup.className = 'roulette-chip-group';

    const chipLabel = doc.createElement('span');
    chipLabel.className = 'casino-dock-pill-label';
    chipLabel.textContent = 'Chip';
    chipGroup.appendChild(chipLabel);

    this.chipButtons = [];
    for (const amountCents of ROULETTE_CONFIG.chipPresetsCents) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'casino-btn roulette-chip-btn casino-btn--gold';
      btn.textContent = formatCash(amountCents);
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled) return;
        this.selectedChipCents = amountCents;
        this.sound.playUiClick();
        this.updateChipSelectionStyles();
        this.syncBetPlacementControls();
      });
      this.chipButtons.push({ amountCents, button: btn });
      chipGroup.appendChild(btn);
    }

    const actionsGroup = doc.createElement('div');
    actionsGroup.className = 'casino-dock-btn-group';

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'casino-btn casino-btn--red';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      if (!this.mounted || clearBtn.disabled || !this.currentPlayerId) return;
      this.sound.playUiClick();
      this.onDispatch?.({
        type: 'ROULETTE_CLEAR_BETS',
        playerId: this.currentPlayerId,
      });
    });
    this.clearBtnEl = clearBtn;

    const spinBtn = doc.createElement('button');
    spinBtn.type = 'button';
    spinBtn.className = 'casino-btn casino-btn--emerald';
    spinBtn.textContent = 'SPIN';
    spinBtn.addEventListener('click', () => {
      if (!this.mounted || spinBtn.disabled) return;
      this.sound.playUiClick();
      this.onSpinRequest?.();
    });
    this.spinBtnEl = spinBtn;

    const standUpBtn = doc.createElement('button');
    standUpBtn.type = 'button';
    standUpBtn.className = 'casino-btn casino-btn--crimson';
    standUpBtn.textContent = 'Stand Up (Esc)';
    standUpBtn.addEventListener('click', () => {
      if (!this.mounted || standUpBtn.disabled) return;
      this.sound.playUiClick();
      this.onClose?.();
    });
    this.standUpBtnEl = standUpBtn;

    actionsGroup.append(clearBtn, spinBtn, standUpBtn);
    row.append(chipGroup, actionsGroup);
    return row;
  }

  private updateChipSelectionStyles(): void {
    for (const entry of this.chipButtons) {
      const active = entry.amountCents === this.selectedChipCents;
      entry.button.className = active
        ? 'casino-btn roulette-chip-btn casino-btn--gold roulette-chip-btn--active'
        : 'casino-btn roulette-chip-btn casino-btn--gold';
    }
  }

  private syncBetPlacementControls(): void {
    const canAffordSelectedChip =
      this.latestCashCents >= this.selectedChipCents;
    const disableBetPlacement = this.latestSpinning || !canAffordSelectedChip;

    for (const btn of this.outsideBetButtons) {
      btn.disabled = disableBetPlacement;
    }

    if (this.straightSelectEl) {
      this.straightSelectEl.disabled = this.latestSpinning;
    }
    if (this.straightBetBtnEl) {
      this.straightBetBtnEl.disabled = disableBetPlacement;
    }
  }

  private renderResultArea(
    spinning: boolean,
    lastWinningNumber: number | null,
    lastWinningColor: 'green' | 'red' | 'black' | null,
    lastPayoutCents: number,
    lastTotalWageredCents: number,
    cashCents: number,
    pendingTotalCents: number,
  ): void {
    if (spinning) {
      if (this.numberBadgeEl) {
        this.numberBadgeEl.className =
          'roulette-number-badge roulette-number-badge--neutral';
        this.numberBadgeEl.textContent = 'Wheel Spinning...';
      }
      if (this.outcomeEl) {
        this.outcomeEl.className =
          'casino-dock-outcome casino-dock-outcome--neutral';
        this.outcomeEl.textContent = 'NO MORE BETS';
      }
      return;
    }

    if (this.numberBadgeEl) {
      if (lastWinningNumber !== null && lastWinningColor !== null) {
        const colorName =
          lastWinningColor === 'green'
            ? 'GREEN'
            : lastWinningColor === 'red'
              ? 'RED'
              : 'BLACK';
        this.numberBadgeEl.className = `roulette-number-badge roulette-number-badge--${lastWinningColor}`;
        this.numberBadgeEl.textContent = `${lastWinningNumber} ${colorName}`;
      } else {
        this.numberBadgeEl.className =
          'roulette-number-badge roulette-number-badge--neutral';
        this.numberBadgeEl.textContent = 'Last: —';
      }
    }

    if (!this.outcomeEl) return;

    if (lastWinningNumber !== null && lastTotalWageredCents > 0) {
      if (lastPayoutCents > 0) {
        this.outcomeEl.className =
          'casino-dock-outcome casino-dock-outcome--win';
        this.outcomeEl.textContent = `WIN +${formatCash(lastPayoutCents)}`;
      } else {
        this.outcomeEl.className =
          'casino-dock-outcome casino-dock-outcome--lose';
        this.outcomeEl.textContent = 'NO WIN';
      }
      return;
    }

    if (pendingTotalCents === 0 && cashCents < ROULETTE_CONFIG.minBetCents) {
      this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--lose';
      this.outcomeEl.textContent = `Min wager ${formatCash(ROULETTE_CONFIG.minBetCents)}`;
      return;
    }

    this.outcomeEl.className =
      'casino-dock-outcome casino-dock-outcome--neutral';
    this.outcomeEl.textContent = 'European 0-36 · Cash Only';
  }
}
