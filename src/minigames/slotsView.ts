import type { SoundManager } from '../audio/sfx';
import { SLOTS_CONFIG } from '../sim/config';
import type {
  Action,
  GameState,
  PlayerId,
  SlotSymbol,
  SlotsSpinResult,
} from '../sim/types';

const CANVAS_WIDTH = 560;
const CANVAS_HEIGHT = 360;

const REEL_STOP_TIMES_SEC = [0.56, 0.84, 1.12] as const;
const TOTAL_SPIN_DURATION_SEC = REEL_STOP_TIMES_SEC[2];
const REEL_CYCLE_ORDER: readonly SlotSymbol[] = [
  'seven',
  'star',
  'bell',
  'lemon',
  'cherry',
  'ticket_trap',
] as const;

interface SymbolVisual {
  glyph: string;
  label: string;
  primaryColor: string;
  glowColor: string;
  bgTint: string;
}

const SYMBOL_VISUALS: Record<SlotSymbol, SymbolVisual> = {
  seven: {
    glyph: '7',
    label: 'SEVEN',
    primaryColor: '#ff3b5c',
    glowColor: '#ff758f',
    bgTint: 'rgba(255, 59, 92, 0.14)',
  },
  star: {
    glyph: '★',
    label: 'STAR',
    primaryColor: '#ffd166',
    glowColor: '#fef08a',
    bgTint: 'rgba(255, 209, 102, 0.14)',
  },
  bell: {
    glyph: '🔔',
    label: 'BELL',
    primaryColor: '#f59e0b',
    glowColor: '#fde68a',
    bgTint: 'rgba(245, 158, 11, 0.14)',
  },
  lemon: {
    glyph: '🍋',
    label: 'LEMON',
    primaryColor: '#eab308',
    glowColor: '#fef9c3',
    bgTint: 'rgba(234, 179, 8, 0.14)',
  },
  cherry: {
    glyph: '🍒',
    label: 'CHERRY',
    primaryColor: '#ef4444',
    glowColor: '#fca5a5',
    bgTint: 'rgba(239, 68, 68, 0.14)',
  },
  ticket_trap: {
    glyph: '⚠',
    label: 'TRAP',
    primaryColor: '#f97316',
    glowColor: '#fdba74',
    bgTint: 'rgba(185, 28, 28, 0.2)',
  },
};

const PAYOUT_LEGEND: ReadonlyArray<{
  symbols: string;
  payout: string;
  isTrap?: boolean;
}> = [
  { symbols: '7  7  7', payout: '15× Cash' },
  { symbols: '★  ★  ★', payout: '8× Cash' },
  { symbols: '🔔 🔔 🔔', payout: '5× Cash' },
  { symbols: '🍋 🍋 🍋', payout: '3× Cash' },
  { symbols: '🍒 🍒 🍒', payout: '2× Cash' },
  { symbols: '2× 🍒', payout: '1× (Bet Back)' },
  { symbols: '3× TRAP', payout: '$0.00 (Trap)', isTrap: true },
];

function formatCash(cents: number): string {
  const absFormatted = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

function formatResultBanner(result: SlotsSpinResult): {
  text: string;
  variant: 'win' | 'lose' | 'neutral';
} {
  const [r0, r1, r2] = result.reels;
  if (r0 === 'ticket_trap' && r1 === 'ticket_trap' && r2 === 'ticket_trap') {
    return {
      text: 'HOUSE TRAP! Management Keeps Your Cash',
      variant: 'lose',
    };
  }
  if (result.payoutCents > result.betCents) {
    return {
      text: `${result.label} · +${formatCash(result.payoutCents)}`,
      variant: 'win',
    };
  }
  if (result.payoutCents > 0) {
    return {
      text: `${result.label} · ${formatCash(result.payoutCents)}`,
      variant: 'win',
    };
  }
  return {
    text: 'NO MATCH — Pull Again',
    variant: 'lose',
  };
}

interface BetButtonEntry {
  amountCents: number;
  button: HTMLButtonElement;
}

/**
 * Lucky Lounge Slot Machine overlay with a live 560x360 2D canvas that mirrors onto the
 * 3D slot cabinet screen (`getDisplayCanvas()`). Animates 3 reels with staggered stops
 * over ~1.1s, plays win/lose audio on land, operates in Cash only, and blocks Escape mid-spin.
 */
export class SlotsView {
  private readonly sound: SoundManager;

  private mounted = false;
  private onDispatch: ((action: Action) => void) | null = null;
  private onClose: (() => void) | null = null;
  private currentPlayerId: PlayerId | null = null;

  private selectedBetCents: number = SLOTS_CONFIG.betPresetsCents[0];
  private latestCashCents = 0;
  private lastObservedSpins: number | null = null;

  private spinning = false;
  private spinElapsed = 0;
  private reelStoppedFlags: [boolean, boolean, boolean] = [true, true, true];
  private displayedReels: [SlotSymbol, SlotSymbol, SlotSymbol] = [
    'seven',
    'star',
    'cherry',
  ];
  private targetReels: [SlotSymbol, SlotSymbol, SlotSymbol] = [
    'seven',
    'star',
    'cherry',
  ];
  private activeResult: SlotsSpinResult | null = null;
  private revealedResult: SlotsSpinResult | null = null;
  private idlePulseTime = 0;
  private winFlashTimer = 0;

  private root: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cashValueEl: HTMLElement | null = null;
  private resultBannerEl: HTMLElement | null = null;
  private betButtons: BetButtonEntry[] = [];
  private pullButtonEl: HTMLButtonElement | null = null;
  private leaveButtonEl: HTMLButtonElement | null = null;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  constructor(sound: SoundManager) {
    this.sound = sound;
    this.onKeyDownBound = (e: KeyboardEvent) => {
      if (!this.mounted || e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.triggerSpin();
      }
    };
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
    this.selectedBetCents = SLOTS_CONFIG.betPresetsCents[0];
    this.latestCashCents = 0;
    this.lastObservedSpins = null;
    this.spinning = false;
    this.spinElapsed = 0;
    this.reelStoppedFlags = [true, true, true];
    this.displayedReels = ['seven', 'star', 'cherry'];
    this.targetReels = ['seven', 'star', 'cherry'];
    this.activeResult = null;
    this.revealedResult = null;
    this.idlePulseTime = 0;
    this.winFlashTimer = 0;

    const doc = container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = 'slots-overlay';

    const cabinet = doc.createElement('div');
    cabinet.className = 'slots-cabinet';

    const header = this.buildHeader(doc);
    const body = this.buildBody(doc);
    const footer = this.buildFooter(doc);

    cabinet.append(header, body, footer);
    overlay.appendChild(cabinet);
    container.appendChild(overlay);
    this.root = overlay;

    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('keydown', this.onKeyDownBound);
    }

    this.updateBetButtonStates();
    this.drawCanvas();
  }

  render(state: GameState, playerId: PlayerId): void {
    if (!this.mounted) return;
    const player = state.players[playerId];
    if (!player) return;

    this.currentPlayerId = playerId;
    this.latestCashCents = player.cashCents;

    const spins = player.shiftStats.slotsSpins;

    if (this.lastObservedSpins === null) {
      this.lastObservedSpins = spins;
      if (player.lastSlotsResult) {
        this.displayedReels = [...player.lastSlotsResult.reels] as [
          SlotSymbol,
          SlotSymbol,
          SlotSymbol,
        ];
        this.targetReels = [...player.lastSlotsResult.reels] as [
          SlotSymbol,
          SlotSymbol,
          SlotSymbol,
        ];
        this.revealedResult = player.lastSlotsResult;
      }
    } else if (spins < this.lastObservedSpins) {
      this.lastObservedSpins = spins;
      this.spinning = false;
      this.activeResult = null;
      this.revealedResult = player.lastSlotsResult;
    } else if (spins > this.lastObservedSpins && player.lastSlotsResult) {
      this.lastObservedSpins = spins;
      this.startSpinAnimation(player.lastSlotsResult);
    }

    this.syncDomState();
    this.drawCanvas();
  }

  update(dt: number): void {
    if (!this.mounted) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (safeDt <= 0) return;

    this.idlePulseTime += safeDt;
    if (this.winFlashTimer > 0) {
      this.winFlashTimer = Math.max(0, this.winFlashTimer - safeDt);
    }

    if (this.spinning) {
      this.spinElapsed += safeDt;

      for (let i = 0; i < 3; i++) {
        if (!this.reelStoppedFlags[i] && this.spinElapsed >= REEL_STOP_TIMES_SEC[i]) {
          this.reelStoppedFlags[i] = true;
          this.displayedReels[i] = this.targetReels[i];
          if (i < 2) {
            this.sound.playUiClick();
          }
        }
      }

      if (this.spinElapsed >= TOTAL_SPIN_DURATION_SEC) {
        this.spinning = false;
        this.reelStoppedFlags = [true, true, true];
        this.displayedReels = [...this.targetReels] as [
          SlotSymbol,
          SlotSymbol,
          SlotSymbol,
        ];

        const finished = this.activeResult;
        this.activeResult = null;
        this.revealedResult = finished;

        if (finished) {
          if (finished.payoutCents > 0) {
            this.winFlashTimer = 1.4;
            this.sound.playWin();
          } else {
            this.sound.playLose();
          }
        }

        this.syncDomState();
      }
    }

    this.drawCanvas();
  }

  getDisplayCanvas(): HTMLCanvasElement | null {
    return this.mounted ? this.canvas : null;
  }

  isSpinning(): boolean {
    return this.spinning;
  }

  getDisplayedCashCents(state: GameState, playerId: PlayerId): number {
    const player = state.players[playerId];
    const cashCents = player ? player.cashCents : 0;
    if (this.spinning) {
      const payoutCents =
        this.activeResult?.payoutCents ??
        player?.lastSlotsResult?.payoutCents ??
        0;
      return Math.max(0, cashCents - payoutCents);
    }
    return cashCents;
  }

  canClose(): boolean {
    return !this.spinning;
  }

  handleEscape(): void {
    if (!this.mounted || this.spinning) return;
    this.sound.playUiClick();
    this.onClose?.();
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;

    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('keydown', this.onKeyDownBound);
    }

    this.root?.remove();
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.cashValueEl = null;
    this.resultBannerEl = null;
    this.betButtons = [];
    this.pullButtonEl = null;
    this.leaveButtonEl = null;

    this.spinning = false;
    this.activeResult = null;
    this.revealedResult = null;
    this.onDispatch = null;
    this.onClose = null;
    this.currentPlayerId = null;
    this.lastObservedSpins = null;
  }

  private startSpinAnimation(result: SlotsSpinResult): void {
    this.spinning = true;
    this.spinElapsed = 0;
    this.reelStoppedFlags = [false, false, false];
    this.targetReels = [...result.reels] as [
      SlotSymbol,
      SlotSymbol,
      SlotSymbol,
    ];
    this.activeResult = result;
    this.winFlashTimer = 0;
  }

  private triggerSpin(): void {
    if (
      !this.mounted ||
      this.spinning ||
      !this.currentPlayerId ||
      this.latestCashCents < this.selectedBetCents
    ) {
      return;
    }
    this.sound.playCoinInsert();
    this.onDispatch?.({
      type: 'SLOTS_SPIN',
      playerId: this.currentPlayerId,
      amountCents: this.selectedBetCents,
    });
  }

  private syncDomState(): void {
    const displayedCashCents =
      this.spinning && this.activeResult
        ? Math.max(0, this.latestCashCents - this.activeResult.payoutCents)
        : this.latestCashCents;

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(displayedCashCents);
    }

    if (this.resultBannerEl) {
      if (this.spinning) {
        this.resultBannerEl.className =
          'slots-result-banner slots-result-banner--neutral';
        this.resultBannerEl.textContent = 'REELS SPINNING...';
      } else if (this.revealedResult) {
        const formatted = formatResultBanner(this.revealedResult);
        this.resultBannerEl.className = `slots-result-banner slots-result-banner--${formatted.variant}`;
        this.resultBannerEl.textContent = formatted.text;
      } else {
        this.resultBannerEl.className =
          'slots-result-banner slots-result-banner--neutral';
        this.resultBannerEl.textContent = 'Select Wager & Pull Lever · Cash Only';
      }
    }

    this.updateBetButtonStates();

    if (this.pullButtonEl) {
      this.pullButtonEl.disabled =
        this.spinning || this.latestCashCents < this.selectedBetCents;
    }

    if (this.leaveButtonEl) {
      this.leaveButtonEl.disabled = this.spinning;
    }
  }

  private updateBetButtonStates(): void {
    for (const entry of this.betButtons) {
      const isSelected = entry.amountCents === this.selectedBetCents;
      entry.button.className = isSelected
        ? 'casino-btn slots-bet-btn casino-btn--gold slots-bet-btn--active'
        : 'casino-btn slots-bet-btn casino-btn--gold';
      entry.button.disabled = this.spinning;
    }
  }

  private buildHeader(doc: Document): HTMLElement {
    const header = doc.createElement('div');
    header.className = 'slots-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'slots-title-wrap';

    const title = doc.createElement('div');
    title.className = 'slots-title';
    title.textContent = '★ LUCKY 777 SLOTS ★';

    const subtitle = doc.createElement('div');
    subtitle.className = 'slots-subtitle';
    subtitle.textContent = 'LUCKY LOUNGE · CASH ONLY · SPACE TO PULL';

    titleWrap.append(title, subtitle);

    const right = doc.createElement('div');
    right.className = 'slots-header-right';

    const cashPill = doc.createElement('span');
    cashPill.className = 'casino-dock-pill casino-dock-pill--cash slots-cash-pill';
    const cashLabel = doc.createElement('span');
    cashLabel.className = 'casino-dock-pill-label';
    cashLabel.textContent = 'Cash';
    const cashVal = doc.createElement('strong');
    cashVal.className = 'casino-dock-pill-value';
    cashVal.textContent = '$0.00';
    cashPill.append(cashLabel, cashVal);
    this.cashValueEl = cashVal;

    const leaveBtn = doc.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.className = 'casino-btn casino-btn--crimson slots-leave-btn';
    leaveBtn.textContent = '[ESC] LEAVE';
    leaveBtn.addEventListener('click', () => {
      if (!this.mounted || leaveBtn.disabled) return;
      this.handleEscape();
    });
    this.leaveButtonEl = leaveBtn;

    right.append(cashPill, leaveBtn);
    header.append(titleWrap, right);
    return header;
  }

  private buildBody(doc: Document): HTMLElement {
    const body = doc.createElement('div');
    body.className = 'slots-body';

    const canvasFrame = doc.createElement('div');
    canvasFrame.className = 'slots-canvas-frame';

    const canvas = doc.createElement('canvas');
    canvas.className = 'slots-canvas';
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    this.canvas = canvas;
    this.ctx =
      typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

    canvasFrame.appendChild(canvas);

    const payoutCard = doc.createElement('div');
    payoutCard.className = 'slots-payout-card';

    const payoutTitle = doc.createElement('div');
    payoutTitle.className = 'slots-payout-title';
    payoutTitle.textContent = 'PAYOUT TABLE';

    const payoutList = doc.createElement('div');
    payoutList.className = 'slots-payout-list';

    for (const rowSpec of PAYOUT_LEGEND) {
      const row = doc.createElement('div');
      row.className = rowSpec.isTrap
        ? 'slots-payout-row slots-payout-row--trap'
        : 'slots-payout-row';

      const symEl = doc.createElement('span');
      symEl.className = 'slots-payout-symbols';
      symEl.textContent = rowSpec.symbols;

      const multEl = doc.createElement('span');
      multEl.className = 'slots-payout-mult';
      multEl.textContent = rowSpec.payout;

      row.append(symEl, multEl);
      payoutList.appendChild(row);
    }

    payoutCard.append(payoutTitle, payoutList);
    body.append(canvasFrame, payoutCard);
    return body;
  }

  private buildFooter(doc: Document): HTMLElement {
    const footer = doc.createElement('div');
    footer.className = 'slots-footer';

    const betGroup = doc.createElement('div');
    betGroup.className = 'slots-bet-group';

    const betLabel = doc.createElement('span');
    betLabel.className = 'casino-dock-pill-label slots-bet-label';
    betLabel.textContent = 'Wager';
    betGroup.appendChild(betLabel);

    this.betButtons = [];
    for (const amountCents of SLOTS_CONFIG.betPresetsCents) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'casino-btn slots-bet-btn casino-btn--gold';
      btn.textContent = formatCash(amountCents);
      btn.addEventListener('click', () => {
        if (!this.mounted || btn.disabled) return;
        this.selectedBetCents = amountCents;
        this.sound.playUiClick();
        this.syncDomState();
        this.drawCanvas();
      });
      this.betButtons.push({ amountCents, button: btn });
      betGroup.appendChild(btn);
    }

    const banner = doc.createElement('div');
    banner.className = 'slots-result-banner slots-result-banner--neutral';
    banner.textContent = 'Select Wager & Pull Lever · Cash Only';
    this.resultBannerEl = banner;

    const pullBtn = doc.createElement('button');
    pullBtn.type = 'button';
    pullBtn.className = 'casino-btn casino-btn--emerald slots-pull-btn';
    pullBtn.textContent = 'PULL LEVER (Space)';
    pullBtn.addEventListener('click', () => {
      if (!this.mounted || pullBtn.disabled) return;
      this.triggerSpin();
    });
    this.pullButtonEl = pullBtn;

    footer.append(betGroup, banner, pullBtn);
    return footer;
  }

  private drawCanvas(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    // Crimson Lucky Lounge cabinet screen backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    bgGrad.addColorStop(0, '#24070e');
    bgGrad.addColorStop(0.5, '#17050a');
    bgGrad.addColorStop(1, '#26080f');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Gold outer cabinet bezel
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, CANVAS_WIDTH - 16, CANVAS_HEIGHT - 16);

    ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, CANVAS_WIDTH - 32, CANVAS_HEIGHT - 32);

    // Top glowing marquee strip
    const marqueePulse = 0.85 + Math.sin(this.idlePulseTime * 4) * 0.15;
    ctx.fillStyle = `rgba(255, 209, 102, ${marqueePulse.toFixed(2)})`;
    ctx.font = 'bold 26px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★  LUCKY 777 SLOTS  ★', CANVAS_WIDTH / 2, 44);

    // 3 Reel windows
    const reelW = 148;
    const reelH = 200;
    const reelGap = 20;
    const totalW = reelW * 3 + reelGap * 2;
    const startX = (CANVAS_WIDTH - totalW) / 2;
    const reelY = 74;

    const isWinningFlash =
      !this.spinning &&
      this.winFlashTimer > 0 &&
      Math.floor(this.winFlashTimer * 8) % 2 === 0;

    for (let i = 0; i < 3; i++) {
      const rx = startX + i * (reelW + reelGap);
      this.drawReelWindow(ctx, i, rx, reelY, reelW, reelH, isWinningFlash);
    }

    // Center payline laser indicator
    const paylineY = reelY + reelH / 2;
    ctx.strokeStyle = isWinningFlash
      ? '#4ade80'
      : 'rgba(255, 59, 92, 0.85)';
    ctx.lineWidth = isWinningFlash ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(startX - 18, paylineY);
    ctx.lineTo(startX + totalW + 18, paylineY);
    ctx.stroke();

    // Payline side triangles
    ctx.fillStyle = isWinningFlash ? '#4ade80' : '#ff3b5c';
    ctx.beginPath();
    ctx.moveTo(startX - 18, paylineY - 8);
    ctx.lineTo(startX - 6, paylineY);
    ctx.lineTo(startX - 18, paylineY + 8);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(startX + totalW + 18, paylineY - 8);
    ctx.lineTo(startX + totalW + 6, paylineY);
    ctx.lineTo(startX + totalW + 18, paylineY + 8);
    ctx.closePath();
    ctx.fill();

    // Bottom status bar on canvas (mirrors cleanly on the 3D cabinet screen)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(32, 294, CANVAS_WIDTH - 64, 42);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 294, CANVAS_WIDTH - 64, 42);

    ctx.font = 'bold 17px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.spinning) {
      ctx.fillStyle = '#fde047';
      ctx.fillText('SPINNING REELS...', CANVAS_WIDTH / 2, 315);
    } else if (this.revealedResult) {
      const formatted = formatResultBanner(this.revealedResult);
      ctx.fillStyle =
        formatted.variant === 'win'
          ? '#4ade80'
          : formatted.variant === 'lose'
            ? '#fca5a5'
            : '#fef3c7';
      ctx.fillText(formatted.text, CANVAS_WIDTH / 2, 315, CANVAS_WIDTH - 84);
    } else {
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(
        `WAGER ${formatCash(this.selectedBetCents)} · PULL LEVER`,
        CANVAS_WIDTH / 2,
        315,
      );
    }
  }

  private drawReelWindow(
    ctx: CanvasRenderingContext2D,
    reelIdx: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    isWinningFlash: boolean,
  ): void {
    // Reel glass background
    const reelGrad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
    reelGrad.addColorStop(0, '#0f0a14');
    reelGrad.addColorStop(0.18, '#1b1424');
    reelGrad.addColorStop(0.5, '#251a30');
    reelGrad.addColorStop(0.82, '#1b1424');
    reelGrad.addColorStop(1, '#0f0a14');
    ctx.fillStyle = reelGrad;
    ctx.fillRect(rx, ry, rw, rh);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx + 3, ry + 3, rw - 6, rh - 6);
    ctx.clip();

    const centerX = rx + rw / 2;
    const centerY = ry + rh / 2;

    if (this.spinning && !this.reelStoppedFlags[reelIdx]) {
      // Rapid continuous vertical scroll while spinning
      const speed = 17 + reelIdx * 3;
      const scrollUnits = this.spinElapsed * speed + reelIdx * 1.7;
      const baseIndex = Math.floor(scrollUnits);
      const frac = scrollUnits - baseIndex;
      const rowStep = 112;

      for (let offset = -1; offset <= 1; offset++) {
        const symIdx =
          (((baseIndex + offset) % REEL_CYCLE_ORDER.length) +
            REEL_CYCLE_ORDER.length) %
          REEL_CYCLE_ORDER.length;
        const symbol = REEL_CYCLE_ORDER[symIdx];
        const y = centerY + (offset - frac) * rowStep;
        this.drawSymbolCell(ctx, symbol, centerX, y, rw - 16, 0.72);
      }
    } else {
      const symbol = this.displayedReels[reelIdx];
      const symIdx = REEL_CYCLE_ORDER.indexOf(symbol);
      const prevSym =
        REEL_CYCLE_ORDER[
          (symIdx - 1 + REEL_CYCLE_ORDER.length) % REEL_CYCLE_ORDER.length
        ];
      const nextSym = REEL_CYCLE_ORDER[(symIdx + 1) % REEL_CYCLE_ORDER.length];

      // Subtle landing bounce right after reel stops
      let bounceY = 0;
      if (this.spinning) {
        const sinceStop = this.spinElapsed - REEL_STOP_TIMES_SEC[reelIdx];
        if (sinceStop >= 0 && sinceStop < 0.18) {
          bounceY = Math.sin((sinceStop / 0.18) * Math.PI) * 9;
        }
      }

      // Faint neighbor symbols peeking at top & bottom of drum
      this.drawSymbolCell(ctx, prevSym, centerX, centerY - 96 + bounceY, rw - 20, 0.25);
      this.drawSymbolCell(ctx, nextSym, centerX, centerY + 96 + bounceY, rw - 20, 0.25);
      // Focused center symbol
      this.drawSymbolCell(ctx, symbol, centerX, centerY + bounceY, rw - 14, 1);
    }

    ctx.restore();

    // Reel gold border
    ctx.strokeStyle = isWinningFlash ? '#4ade80' : '#d4af37';
    ctx.lineWidth = isWinningFlash ? 4 : 3;
    ctx.strokeRect(rx, ry, rw, rh);
  }

  private drawSymbolCell(
    ctx: CanvasRenderingContext2D,
    symbol: SlotSymbol,
    cx: number,
    cy: number,
    width: number,
    alpha: number,
  ): void {
    const visual = SYMBOL_VISUALS[symbol];
    ctx.save();
    ctx.globalAlpha = alpha;

    // Subtle colored badge behind center symbol
    ctx.fillStyle = visual.bgTint;
    ctx.fillRect(cx - width / 2, cy - 44, width, 88);

    // Crisp symbol glyph
    ctx.fillStyle = visual.primaryColor;
    ctx.font = symbol === 'seven' ? 'bold 58px Georgia, serif' : 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(visual.glyph, cx, cy - 10);

    // Crisp symbol label underneath
    ctx.fillStyle = visual.glowColor;
    ctx.font = 'bold 14px monospace';
    ctx.fillText(visual.label, cx, cy + 30);

    ctx.restore();
  }
}
