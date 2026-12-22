export interface ArcadeFrameOptions {
  title: string;
  accentColor: string;
  canvasWidth: number;
  canvasHeight: number;
  primaryStatLabel: string;
  initialPrimaryStatValue?: string;
  footerText: string;
  onActionClick: () => void;
}

/**
 * Standardized large arcade cabinet overlay frame shared across all 2D arcade minigames.
 * Uses safe DOM creation (zero innerHTML) and tolerates minimal mock DOM environments in tests.
 */
export class ArcadeFrame {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D | null;

  private readonly accentColor: string;
  private readonly primaryStatValueEl: HTMLElement;
  private readonly ticketsValueEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly actionButtonEl: HTMLButtonElement;
  private readonly footerEl: HTMLElement;
  private readonly handleActionClick: () => void;
  private unmounted = false;

  constructor(container: HTMLElement, options: ArcadeFrameOptions) {
    this.accentColor = options.accentColor;
    this.handleActionClick = () => {
      options.onActionClick();
    };

    const doc = container.ownerDocument;

    const backdrop = doc.createElement('div');
    backdrop.className = 'arcade-frame-backdrop';

    const cabinet = doc.createElement('div');
    cabinet.className = 'arcade-frame-cabinet';
    if (typeof cabinet.style?.setProperty === 'function') {
      cabinet.style.setProperty('--arcade-accent', options.accentColor);
    } else if (cabinet.style) {
      cabinet.style.borderColor = options.accentColor;
    }

    const header = doc.createElement('div');
    header.className = 'arcade-frame-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'arcade-frame-title-wrap';

    const titleEl = doc.createElement('div');
    titleEl.className = 'arcade-frame-title';
    titleEl.textContent = options.title;
    if (titleEl.style) {
      titleEl.style.color = options.accentColor;
    }

    const hintEl = doc.createElement('div');
    hintEl.className = 'arcade-frame-hint';
    hintEl.textContent = '';

    titleWrap.append(titleEl, hintEl);

    const statsWrap = doc.createElement('div');
    statsWrap.className = 'arcade-frame-stats';

    const primaryStat = doc.createElement('div');
    primaryStat.className = 'arcade-frame-stat';
    primaryStat.append(`${options.primaryStatLabel}: `);
    const primaryStatStrong = doc.createElement('strong');
    primaryStatStrong.className = 'arcade-frame-stat-value';
    primaryStatStrong.textContent = options.initialPrimaryStatValue ?? '0';
    primaryStat.appendChild(primaryStatStrong);

    const ticketsStat = doc.createElement('div');
    ticketsStat.className = 'arcade-frame-stat';
    ticketsStat.append('TICKETS: ');
    const ticketsStrong = doc.createElement('strong');
    ticketsStrong.className = 'arcade-frame-tickets-value';
    ticketsStrong.textContent = '0';
    ticketsStat.appendChild(ticketsStrong);

    const actionButton = doc.createElement('button');
    actionButton.type = 'button';
    actionButton.className = 'arcade-frame-action arcade-frame-action--forfeit';
    actionButton.textContent = '[ESC] FORFEIT';
    actionButton.addEventListener('click', this.handleActionClick);

    statsWrap.append(primaryStat, ticketsStat, actionButton);
    header.append(titleWrap, statsWrap);

    const stage = doc.createElement('div');
    stage.className = 'arcade-frame-stage';

    const canvas = doc.createElement('canvas');
    canvas.className = 'arcade-frame-canvas';
    canvas.width = options.canvasWidth;
    canvas.height = options.canvasHeight;
    if (canvas.style) {
      canvas.style.aspectRatio = `${options.canvasWidth} / ${options.canvasHeight}`;
      canvas.style.borderColor = options.accentColor;
    }

    stage.appendChild(canvas);

    const footerEl = doc.createElement('div');
    footerEl.className = 'arcade-frame-footer';
    footerEl.textContent = options.footerText;

    cabinet.append(header, stage, footerEl);
    backdrop.appendChild(cabinet);
    container.appendChild(backdrop);

    this.root = backdrop;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.primaryStatValueEl = primaryStatStrong;
    this.ticketsValueEl = ticketsStrong;
    this.hintEl = hintEl;
    this.actionButtonEl = actionButton;
    this.footerEl = footerEl;
  }

  setPrimaryStat(value: string): void {
    this.primaryStatValueEl.textContent = value;
  }

  setTickets(tickets: number): void {
    this.ticketsValueEl.textContent = String(tickets);
  }

  setHint(text: string): void {
    this.hintEl.textContent = text;
  }

  setActionButton(text: string, variant: 'forfeit' | 'continue'): void {
    this.actionButtonEl.textContent = text;
    this.actionButtonEl.className =
      variant === 'continue'
        ? 'arcade-frame-action arcade-frame-action--continue'
        : 'arcade-frame-action arcade-frame-action--forfeit';
  }

  setFooterText(text: string): void {
    this.footerEl.textContent = text;
  }

  drawStartBanner(headline: string, subtitle: string): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const width = this.canvas.width;
    const height = this.canvas.height;
    const minDim = Math.min(width, height);
    const bandTop = height * 0.35;
    const bandHeight = height * 0.3;
    const insetX = Math.max(14, width * 0.04);

    ctx.save();
    ctx.fillStyle = 'rgba(3, 8, 16, 0.8)';
    ctx.fillRect(0, bandTop, width, bandHeight);

    ctx.strokeStyle = this.accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(insetX, bandTop, width - insetX * 2, bandHeight);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const headlinePx = Math.max(18, Math.round(minDim * 0.055));
    ctx.fillStyle = this.accentColor;
    ctx.font = `bold ${headlinePx}px "Courier New", Consolas, monospace`;
    ctx.fillText(headline, width / 2, bandTop + bandHeight * 0.38);

    const lines = subtitle.split('\n').filter((line) => line.length > 0);
    const subtitlePx = Math.max(12, Math.round(minDim * 0.029));
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `${subtitlePx}px "Courier New", Consolas, monospace`;
    lines.forEach((line, idx) => {
      const y =
        bandTop +
        bandHeight * (lines.length === 1 ? 0.68 : 0.62 + idx * 0.2);
      ctx.fillText(line, width / 2, y);
    });
    ctx.restore();
  }

  drawGameOverBanner(headline: string, detail: string): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const width = this.canvas.width;
    const height = this.canvas.height;
    const minDim = Math.min(width, height);
    const bandTop = height * 0.32;
    const bandHeight = height * 0.36;
    const insetX = Math.max(14, width * 0.04);

    ctx.save();
    ctx.fillStyle = 'rgba(5, 7, 16, 0.86)';
    ctx.fillRect(0, bandTop, width, bandHeight);

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.strokeRect(insetX, bandTop, width - insetX * 2, bandHeight);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const headlinePx = Math.max(20, Math.round(minDim * 0.062));
    ctx.fillStyle = '#f87171';
    ctx.font = `bold ${headlinePx}px "Courier New", Consolas, monospace`;
    ctx.fillText(headline, width / 2, bandTop + bandHeight * 0.3);

    const lines = detail.split('\n').filter((line) => line.length > 0);
    lines.forEach((line, idx) => {
      const isPrimaryDetail = idx === 0;
      const fontPx = Math.max(
        11,
        Math.round(minDim * (isPrimaryDetail ? 0.034 : 0.026)),
      );
      ctx.fillStyle = isPrimaryDetail ? '#fde047' : '#cbd5e1';
      ctx.font = `${isPrimaryDetail ? 'bold ' : ''}${fontPx}px "Courier New", Consolas, monospace`;
      const y =
        bandTop +
        bandHeight * (lines.length === 1 ? 0.66 : 0.58 + idx * 0.22);
      ctx.fillText(line, width / 2, y);
    });
    ctx.restore();
  }

  unmount(): void {
    if (this.unmounted) return;
    this.unmounted = true;

    if (typeof this.actionButtonEl.removeEventListener === 'function') {
      this.actionButtonEl.removeEventListener('click', this.handleActionClick);
    }
    this.root.remove();
  }
}
