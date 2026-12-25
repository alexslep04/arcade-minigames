import type { SoundManager } from '../audio/sfx';
import { evaluateHand, getAllInBetCents } from '../sim/blackjack';
import {
  BLACKJACK_BET_PRESETS_CENTS,
  MIN_BLACKJACK_BET_CENTS,
} from '../sim/config';
import type {
  Action,
  BlackjackOutcome,
  Card,
  GameState,
  PlayerId,
} from '../sim/types';

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

function formatCompactHandTotal(cards: Card[]): string {
  if (cards.length === 0) {
    return '—';
  }
  const evaluation = evaluateHand(cards);
  if (evaluation.isBlackjack) {
    return `${evaluation.total} (BJ)`;
  }
  if (evaluation.isBust) {
    return `${evaluation.total} (Bust)`;
  }
  if (evaluation.soft) {
    return `${evaluation.total} (Soft)`;
  }
  return `${evaluation.total}`;
}

function formatOutcomeBadge(
  outcome: BlackjackOutcome,
  betCents: number,
  payoutCents: number,
): string {
  if (outcome === 'blackjack') {
    const profit = Math.max(0, payoutCents - betCents);
    return `BLACKJACK! +${formatCash(profit)}`;
  }
  if (outcome === 'win') {
    const profit = Math.max(0, payoutCents - betCents);
    return `YOU WIN! +${formatCash(profit)}`;
  }
  if (outcome === 'push') {
    return 'PUSH';
  }
  if (outcome === 'lose') {
    return `DEALER WINS -${formatCash(betCents)}`;
  }
  return '';
}

interface PresetButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

/**
 * Compact bottom-docked Lucky Lounge Blackjack casino bar wired to the pure GameState simulation.
 * Leaves the upper ~75%+ of the viewport unobstructed so the physical 3D table, felt, cards,
 * and chips stay front and center. Uses Cash only and blocks standing up mid-hand.
 */
export class BlackjackView {
  private readonly sound: SoundManager;

  private mounted = false;
  private onDispatch: ((action: Action) => void) | null = null;
  private onClose: (() => void) | null = null;
  private currentPlayerId: PlayerId | null = null;
  private currentAllInCents = 0;

  private lastObservedHandsPlayed: number | null = null;

  private root: HTMLElement | null = null;
  private cashValueEl: HTMLElement | null = null;
  private betValueEl: HTMLElement | null = null;
  private dealerTotalEl: HTMLElement | null = null;
  private playerTotalEl: HTMLElement | null = null;
  private outcomeEl: HTMLElement | null = null;

  private wagerRowEl: HTMLElement | null = null;
  private presetButtons: PresetButtonEntry[] = [];
  private allInButtonEl: HTMLButtonElement | null = null;
  private lowCashNoteEl: HTMLElement | null = null;

  private actionRowEl: HTMLElement | null = null;
  private hitButtonEl: HTMLButtonElement | null = null;
  private standButtonEl: HTMLButtonElement | null = null;
  private doubleButtonEl: HTMLButtonElement | null = null;

  private standUpButtonEl: HTMLButtonElement | null = null;

  constructor(sound: SoundManager) {
    this.sound = sound;
  }

  mount(
    container: HTMLElement,
    onDispatch: (action: Action) => void,
    onClose: () => void,
  ): void {
    if (this.mounted) {
      this.unmount();
    }

    this.mounted = true;
    this.onDispatch = onDispatch;
    this.onClose = onClose;
    this.currentPlayerId = null;
    this.currentAllInCents = 0;
    this.lastObservedHandsPlayed = null;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'casino-dock-overlay';

    const bar = doc.createElement('div');
    bar.className = 'casino-dock-bar';

    const infoRow = this.buildInfoRow(doc);
    const controlsRow = this.buildControlsRow(doc);

    bar.append(infoRow, controlsRow);
    overlay.appendChild(bar);
    container.appendChild(overlay);
    this.root = overlay;
  }

  render(state: GameState, playerId: PlayerId): void {
    if (!this.mounted) return;
    const player = state.players[playerId];
    if (!player) return;

    this.currentPlayerId = playerId;
    const { blackjack, cashCents, shiftStats } = player;
    const { phase, dealerHand, playerHand, betCents, outcome, payoutCents } =
      blackjack;

    this.handleOutcomeAudio(phase, outcome, shiftStats.blackjackHandsPlayed);

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(cashCents);
    }

    if (this.betValueEl) {
      this.betValueEl.textContent = formatCash(phase === 'betting' ? 0 : betCents);
    }

    const hideDealerHole = phase === 'player_turn';
    if (this.dealerTotalEl) {
      if (dealerHand.length === 0) {
        this.dealerTotalEl.textContent = 'Dealer: —';
      } else if (hideDealerHole) {
        const upcardTotal = evaluateHand([dealerHand[0]]).total;
        this.dealerTotalEl.textContent = `Dealer: ${upcardTotal} + ?`;
      } else {
        this.dealerTotalEl.textContent = `Dealer: ${formatCompactHandTotal(dealerHand)}`;
      }
    }

    if (this.playerTotalEl) {
      if (playerHand.length === 0) {
        this.playerTotalEl.textContent = 'You: —';
      } else {
        this.playerTotalEl.textContent = `You: ${formatCompactHandTotal(playerHand)}`;
      }
    }

    this.renderOutcomeBadge(phase, outcome, betCents, payoutCents, cashCents);

    const betweenHands = phase === 'betting' || phase === 'resolved';
    if (this.wagerRowEl) {
      this.wagerRowEl.style.display = betweenHands ? 'flex' : 'none';
    }
    if (this.actionRowEl) {
      this.actionRowEl.style.display =
        phase === 'player_turn' ? 'flex' : 'none';
    }

    if (this.standUpButtonEl) {
      this.standUpButtonEl.disabled = phase === 'player_turn';
    }

    if (betweenHands) {
      for (const entry of this.presetButtons) {
        const canAfford =
          cashCents >= entry.amountCents &&
          entry.amountCents >= MIN_BLACKJACK_BET_CENTS;
        entry.button.disabled = !canAfford;
      }

      const allInCents = getAllInBetCents(cashCents);
      this.currentAllInCents = allInCents;
      if (this.allInButtonEl) {
        const canAllIn = allInCents >= MIN_BLACKJACK_BET_CENTS;
        this.allInButtonEl.textContent = canAllIn
          ? `All-In (${formatCash(allInCents)})`
          : 'All-In';
        this.allInButtonEl.disabled = !canAllIn;
      }

      if (this.lowCashNoteEl) {
        const insufficient = cashCents < MIN_BLACKJACK_BET_CENTS;
        this.lowCashNoteEl.style.display = insufficient ? 'inline-flex' : 'none';
        this.lowCashNoteEl.textContent = `Min wager ${formatCash(MIN_BLACKJACK_BET_CENTS)}`;
      }
    } else {
      if (this.lowCashNoteEl) {
        this.lowCashNoteEl.style.display = 'none';
      }
      if (this.hitButtonEl) {
        this.hitButtonEl.disabled = false;
      }
      if (this.standButtonEl) {
        this.standButtonEl.disabled = false;
      }
      if (this.doubleButtonEl) {
        this.doubleButtonEl.disabled = !(
          playerHand.length === 2 && cashCents >= betCents
        );
      }
    }
  }

  canClose(state: GameState, playerId: PlayerId): boolean {
    const player = state.players[playerId];
    return player?.blackjack.phase !== 'player_turn';
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    this.root?.remove();
    this.root = null;
    this.cashValueEl = null;
    this.betValueEl = null;
    this.dealerTotalEl = null;
    this.playerTotalEl = null;
    this.outcomeEl = null;
    this.wagerRowEl = null;
    this.presetButtons = [];
    this.allInButtonEl = null;
    this.lowCashNoteEl = null;
    this.actionRowEl = null;
    this.hitButtonEl = null;
    this.standButtonEl = null;
    this.doubleButtonEl = null;
    this.standUpButtonEl = null;

    this.onDispatch = null;
    this.onClose = null;
    this.currentPlayerId = null;
    this.currentAllInCents = 0;
    this.lastObservedHandsPlayed = null;
  }

  private buildInfoRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-info';

    const pills = doc.createElement('div');
    pills.className = 'casino-dock-pills';

    const titleBadge = doc.createElement('span');
    titleBadge.className = 'casino-dock-title';
    titleBadge.textContent = 'BLACKJACK';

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

    const dealerPill = doc.createElement('span');
    dealerPill.className = 'casino-dock-pill';
    dealerPill.textContent = 'Dealer: —';
    this.dealerTotalEl = dealerPill;

    const playerPill = doc.createElement('span');
    playerPill.className = 'casino-dock-pill casino-dock-pill--player';
    playerPill.textContent = 'You: —';
    this.playerTotalEl = playerPill;

    pills.append(titleBadge, cashPill, betPill, dealerPill, playerPill);

    const outcomeEl = doc.createElement('div');
    outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
    outcomeEl.textContent = 'Place Wager';
    this.outcomeEl = outcomeEl;

    row.append(pills, outcomeEl);
    return row;
  }

  private buildControlsRow(doc: Document): HTMLElement {
    const row = doc.createElement('div');
    row.className = 'casino-dock-controls';

    const actionsWrap = doc.createElement('div');
    actionsWrap.className = 'casino-dock-actions';

    const wagerRow = doc.createElement('div');
    wagerRow.className = 'casino-dock-btn-group';

    this.presetButtons = [];
    for (const amountCents of BLACKJACK_BET_PRESETS_CENTS) {
      const btn = this.createButton(
        doc,
        formatCash(amountCents),
        'casino-btn--gold',
      );
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled || !this.currentPlayerId) return;
        this.sound.playCardDeal();
        this.onDispatch?.({
          type: 'BJ_PLACE_BET',
          playerId: this.currentPlayerId,
          amountCents,
        });
      });
      this.presetButtons.push({ amountCents, button: btn });
      wagerRow.appendChild(btn);
    }

    const allInBtn = this.createButton(doc, 'All-In', 'casino-btn--red');
    allInBtn.addEventListener('click', () => {
      if (
        !this.mounted ||
        allInBtn.disabled ||
        !this.currentPlayerId ||
        this.currentAllInCents < MIN_BLACKJACK_BET_CENTS
      ) {
        return;
      }
      this.sound.playCardDeal();
      this.onDispatch?.({
        type: 'BJ_PLACE_BET',
        playerId: this.currentPlayerId,
        amountCents: this.currentAllInCents,
      });
    });
    this.allInButtonEl = allInBtn;
    wagerRow.appendChild(allInBtn);

    const lowCashNote = doc.createElement('span');
    lowCashNote.className = 'casino-dock-low-cash';
    lowCashNote.style.display = 'none';
    this.lowCashNoteEl = lowCashNote;
    wagerRow.appendChild(lowCashNote);
    this.wagerRowEl = wagerRow;

    const actionRow = doc.createElement('div');
    actionRow.className = 'casino-dock-btn-group';
    actionRow.style.display = 'none';

    const hitBtn = this.createButton(doc, 'Hit', 'casino-btn--emerald');
    hitBtn.addEventListener('click', () => {
      if (!this.mounted || hitBtn.disabled || !this.currentPlayerId) return;
      this.sound.playCardDeal();
      this.onDispatch?.({ type: 'BJ_HIT', playerId: this.currentPlayerId });
    });
    this.hitButtonEl = hitBtn;

    const standBtn = this.createButton(doc, 'Stand', 'casino-btn--gold');
    standBtn.addEventListener('click', () => {
      if (!this.mounted || standBtn.disabled || !this.currentPlayerId) return;
      this.sound.playUiClick();
      this.onDispatch?.({ type: 'BJ_STAND', playerId: this.currentPlayerId });
    });
    this.standButtonEl = standBtn;

    const doubleBtn = this.createButton(doc, 'Double Down', 'casino-btn--red');
    doubleBtn.addEventListener('click', () => {
      if (!this.mounted || doubleBtn.disabled || !this.currentPlayerId) return;
      this.sound.playCoinInsert();
      this.onDispatch?.({
        type: 'BJ_DOUBLE_DOWN',
        playerId: this.currentPlayerId,
      });
    });
    this.doubleButtonEl = doubleBtn;

    actionRow.append(hitBtn, standBtn, doubleBtn);
    this.actionRowEl = actionRow;

    actionsWrap.append(wagerRow, actionRow);

    const standUpBtn = this.createButton(
      doc,
      'Stand Up (Esc)',
      'casino-btn--crimson',
    );
    standUpBtn.addEventListener('click', () => {
      if (!this.mounted || standUpBtn.disabled) return;
      this.sound.playUiClick();
      this.onClose?.();
    });
    this.standUpButtonEl = standUpBtn;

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

  private renderOutcomeBadge(
    phase: GameState['players'][string]['blackjack']['phase'],
    outcome: BlackjackOutcome,
    betCents: number,
    payoutCents: number,
    cashCents: number,
  ): void {
    if (!this.outcomeEl) return;

    if (phase === 'resolved') {
      this.outcomeEl.textContent = formatOutcomeBadge(
        outcome,
        betCents,
        payoutCents,
      );
      if (outcome === 'blackjack' || outcome === 'win') {
        this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--win';
      } else if (outcome === 'push') {
        this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--push';
      } else {
        this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--lose';
      }
      return;
    }

    if (phase === 'player_turn') {
      this.outcomeEl.textContent = 'Hit · Stand · Double';
      this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
      return;
    }

    if (cashCents < MIN_BLACKJACK_BET_CENTS) {
      this.outcomeEl.textContent = 'Insufficient Cash';
      this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--lose';
      return;
    }

    this.outcomeEl.textContent = '3:2 Blackjack · Cash Only';
    this.outcomeEl.className = 'casino-dock-outcome casino-dock-outcome--neutral';
  }

  private handleOutcomeAudio(
    phase: GameState['players'][string]['blackjack']['phase'],
    outcome: BlackjackOutcome,
    handsPlayed: number,
  ): void {
    if (this.lastObservedHandsPlayed === null) {
      this.lastObservedHandsPlayed = handsPlayed;
      return;
    }

    if (handsPlayed < this.lastObservedHandsPlayed) {
      this.lastObservedHandsPlayed = handsPlayed;
      return;
    }

    if (handsPlayed > this.lastObservedHandsPlayed) {
      this.lastObservedHandsPlayed = handsPlayed;
      if (phase === 'resolved') {
        if (outcome === 'blackjack' || outcome === 'win') {
          this.sound.playWin();
        } else if (outcome === 'lose') {
          this.sound.playLose();
        } else if (outcome === 'push') {
          this.sound.playChip();
        }
      }
    }
  }
}
