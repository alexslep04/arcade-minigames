import { EVENTS, MACHINES, SHIFT_DURATION_SECONDS } from '../sim/config';
import { isBankrupt } from '../sim/engine';
import type { EventId, GameState, MachineId, PlayerId } from '../sim/types';

function formatCash(cents: number): string {
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return cents < 0 ? `-$${abs}` : `$${abs}`;
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatInGameClock(timeRemainingSeconds: number): string {
  const ratio = Math.min(
    1,
    Math.max(0, 1 - timeRemainingSeconds / SHIFT_DURATION_SECONDS),
  );
  const totalMinutes = Math.floor(ratio * 8 * 60);
  const hour24 = 9 + Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 > 12 ? hour24 - 12 : hour24;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function formatEventName(
  eventId: EventId,
  jackpotMachineId: MachineId | null,
): string {
  const name = EVENTS[eventId].name;
  if (eventId === 'jackpot_night' && jackpotMachineId) {
    return `${name} (${MACHINES[jackpotMachineId].name})`;
  }
  return name;
}

function formatEventShortEffect(
  eventId: EventId,
  jackpotMachineId: MachineId | null,
): string {
  if (eventId === 'jackpot_night') {
    return jackpotMachineId ? '2.5x Tickets' : '2.5x Tickets (Featured)';
  }
  if (eventId === 'free_samples') {
    return '1st Play Free/Machine';
  }
  if (eventId === 'corporate_greed') {
    return '+20% Quota';
  }
  if (eventId === 'one_hit_wonder') {
    return '1st 2x · Repeats 0.75x';
  }

  const cfg = EVENTS[eventId];
  const parts: string[] = [];

  if (cfg.costMultiplier < 1) {
    parts.push(`${Math.round(cfg.costMultiplier * 100)}% Cost`);
  } else if (cfg.costMultiplier === 2) {
    parts.push('2x Cost');
  } else if (cfg.costMultiplier > 1) {
    parts.push(`+${Math.round((cfg.costMultiplier - 1) * 100)}% Cost`);
  }

  if (cfg.ticketMultiplier !== 1) {
    parts.push(`${cfg.ticketMultiplier}x Tickets`);
  }

  return parts.join(' · ');
}

export interface HudUpdateOptions {
  showCrosshair?: boolean;
  cashOverrideCents?: number;
}

export class HudView {
  private root: HTMLDivElement | null = null;
  private cashValueEl: HTMLSpanElement | null = null;
  private ticketsPillEl: HTMLDivElement | null = null;
  private ticketsValueEl: HTMLSpanElement | null = null;
  private shiftBadgeEl: HTMLSpanElement | null = null;
  private phaseBadgeEl: HTMLSpanElement | null = null;
  private eventsRowEl: HTMLDivElement | null = null;
  private lastEventsSignature: string | null = null;
  private bankruptBannerEl: HTMLDivElement | null = null;
  private toastContainerEl: HTMLDivElement | null = null;
  private crosshairEl: HTMLDivElement | null = null;
  private promptEl: HTMLDivElement | null = null;

  private readonly toastTimers = new Set<number>();

  mount(container: HTMLElement): void {
    this.unmount();

    const doc = container.ownerDocument;
    const root = doc.createElement('div');
    root.className = 'hud-root';

    // Top-left: Cash & Tickets
    const topLeft = doc.createElement('div');
    topLeft.className = 'hud-top-left';

    const cashPill = doc.createElement('div');
    cashPill.className = 'hud-pill hud-cash';
    const cashLabel = doc.createElement('span');
    cashLabel.className = 'hud-label';
    cashLabel.textContent = 'CASH';
    const cashValue = doc.createElement('span');
    cashValue.className = 'hud-value hud-cash-value';
    cashValue.textContent = '$0.00';
    cashPill.append(cashLabel, cashValue);

    const ticketsPill = doc.createElement('div');
    ticketsPill.className = 'hud-pill hud-tickets';
    const ticketsLabel = doc.createElement('span');
    ticketsLabel.className = 'hud-label';
    ticketsLabel.textContent = '🎟️ TICKETS';
    const ticketsValue = doc.createElement('span');
    ticketsValue.className = 'hud-value hud-tickets-value';
    ticketsValue.textContent = '0 / 0';
    ticketsPill.append(ticketsLabel, ticketsValue);

    topLeft.append(cashPill, ticketsPill);

    // Top-center: Shift #, Phase / Clock, Active Event
    const topCenter = doc.createElement('div');
    topCenter.className = 'hud-top-center';

    const shiftRow = doc.createElement('div');
    shiftRow.className = 'hud-shift-row';

    const shiftBadge = doc.createElement('span');
    shiftBadge.className = 'hud-shift-badge';
    shiftBadge.textContent = 'SHIFT #1';

    const phaseBadge = doc.createElement('span');
    phaseBadge.className = 'hud-phase-badge';
    phaseBadge.textContent = 'PRE-SHIFT';

    shiftRow.append(shiftBadge, phaseBadge);

    const eventsRow = doc.createElement('div');
    eventsRow.className = 'hud-events-row is-hidden';

    const bankruptBanner = doc.createElement('div');
    bankruptBanner.className = 'hud-bankrupt-banner is-hidden';
    bankruptBanner.textContent =
      'OUT OF FUNDS — Report to the Manager behind the counter to clock out.';

    topCenter.append(shiftRow, eventsRow, bankruptBanner);

    // Top-right: Transient toast area
    const toastContainer = doc.createElement('div');
    toastContainer.className = 'hud-toast-container';

    // Center crosshair
    const crosshair = doc.createElement('div');
    crosshair.className = 'hud-crosshair';

    // Bottom-center interaction prompt pill
    const prompt = doc.createElement('div');
    prompt.className = 'hud-prompt is-hidden';

    root.append(topLeft, topCenter, toastContainer, crosshair, prompt);
    container.appendChild(root);

    this.root = root;
    this.cashValueEl = cashValue;
    this.ticketsPillEl = ticketsPill;
    this.ticketsValueEl = ticketsValue;
    this.shiftBadgeEl = shiftBadge;
    this.phaseBadgeEl = phaseBadge;
    this.eventsRowEl = eventsRow;
    this.lastEventsSignature = null;
    this.bankruptBannerEl = bankruptBanner;
    this.toastContainerEl = toastContainer;
    this.crosshairEl = crosshair;
    this.promptEl = prompt;
  }

  update(
    state: GameState,
    playerId: PlayerId,
    promptText: string | null,
    actionable = false,
    options?: HudUpdateOptions,
  ): void {
    if (!this.root) return;

    const player = state.players[playerId];
    const cashCents =
      options?.cashOverrideCents ?? (player ? player.cashCents : 0);

    if (this.cashValueEl) {
      this.cashValueEl.textContent = formatCash(cashCents);
    }

    if (this.ticketsValueEl) {
      this.ticketsValueEl.textContent = `${state.tickets.toLocaleString()} / ${state.quota.toLocaleString()}`;
    }

    if (this.ticketsPillEl) {
      const quotaMet = state.tickets >= state.quota;
      this.ticketsPillEl.classList.toggle('hud-tickets--met', quotaMet);
    }

    if (this.shiftBadgeEl) {
      this.shiftBadgeEl.textContent = `SHIFT #${state.shift}`;
    }

    if (this.phaseBadgeEl) {
      if (state.phase === 'pre_shift') {
        this.phaseBadgeEl.textContent = 'PRE-SHIFT';
        this.phaseBadgeEl.classList.add('hud-phase-badge--preshift');
        this.phaseBadgeEl.classList.remove('hud-phase-badge--urgent');
      } else {
        const clock = formatInGameClock(state.timeRemainingSeconds);
        const countdown = formatCountdown(state.timeRemainingSeconds);
        this.phaseBadgeEl.textContent = `${clock} · ${countdown}`;
        this.phaseBadgeEl.classList.remove('hud-phase-badge--preshift');
        const isUrgent =
          state.phase === 'shift' && state.timeRemainingSeconds <= 60;
        this.phaseBadgeEl.classList.toggle('hud-phase-badge--urgent', isUrgent);
      }
    }

    if (this.eventsRowEl) {
      const signature =
        state.activeEvents.length > 0
          ? `${state.activeEvents.join(',')}|${state.jackpotMachineId ?? ''}`
          : '';
      if (signature !== this.lastEventsSignature) {
        this.lastEventsSignature = signature;
        if (state.activeEvents.length === 0) {
          this.eventsRowEl.replaceChildren();
          this.eventsRowEl.className = 'hud-events-row is-hidden';
        } else {
          const doc = this.eventsRowEl.ownerDocument;
          const pills = state.activeEvents.map((eventId) => {
            const cfg = EVENTS[eventId];
            const pill = doc.createElement('div');
            pill.className = `hud-event-pill hud-event-pill--${cfg.category}`;

            const nameEl = doc.createElement('span');
            nameEl.className = 'hud-event-name';
            nameEl.textContent = formatEventName(
              eventId,
              state.jackpotMachineId,
            );

            const effectEl = doc.createElement('span');
            effectEl.className = 'hud-event-effect';
            effectEl.textContent = formatEventShortEffect(
              eventId,
              state.jackpotMachineId,
            );

            pill.append(nameEl, effectEl);
            return pill;
          });
          this.eventsRowEl.replaceChildren(...pills);
          this.eventsRowEl.className = 'hud-events-row';
        }
      }
    }

    if (this.bankruptBannerEl) {
      const showBankrupt =
        state.phase === 'shift' && isBankrupt(state, playerId);
      this.bankruptBannerEl.classList.toggle('is-hidden', !showBankrupt);
    }

    if (this.crosshairEl) {
      const showCrosshair = options?.showCrosshair ?? true;
      this.crosshairEl.classList.toggle('is-hidden', !showCrosshair);
      this.crosshairEl.classList.toggle(
        'hud-crosshair--active',
        showCrosshair && Boolean(promptText && actionable),
      );
    }

    if (this.promptEl) {
      if (promptText && promptText.trim().length > 0) {
        this.promptEl.textContent = promptText;
        this.promptEl.classList.remove('is-hidden');
        this.promptEl.classList.toggle('hud-prompt--actionable', actionable);
        this.promptEl.classList.toggle('hud-prompt--muted', !actionable);
      } else {
        this.promptEl.textContent = '';
        this.promptEl.classList.add('is-hidden');
        this.promptEl.classList.remove(
          'hud-prompt--actionable',
          'hud-prompt--muted',
        );
      }
    }
  }

  showToast(message: string, durationMs = 4000): void {
    if (!this.toastContainerEl) return;

    const doc = this.toastContainerEl.ownerDocument;
    const toast = doc.createElement('div');
    toast.className = 'hud-toast';
    toast.textContent = message;
    this.toastContainerEl.appendChild(toast);

    const lifetime = Math.max(500, durationMs);
    const fadeDelay = Math.max(250, lifetime - 300);

    const fadeTimer = window.setTimeout(() => {
      this.toastTimers.delete(fadeTimer);
      toast.classList.add('hud-toast--leaving');
    }, fadeDelay);

    const removeTimer = window.setTimeout(() => {
      this.toastTimers.delete(removeTimer);
      toast.remove();
    }, lifetime);

    this.toastTimers.add(fadeTimer);
    this.toastTimers.add(removeTimer);
  }

  clearToasts(): void {
    for (const timerId of this.toastTimers) {
      window.clearTimeout(timerId);
    }
    this.toastTimers.clear();
    if (this.toastContainerEl) {
      this.toastContainerEl.replaceChildren();
    }
  }

  setVisible(visible: boolean): void {
    if (!this.root) return;
    this.root.classList.toggle('is-hidden', !visible);
  }

  unmount(): void {
    this.clearToasts();

    if (this.root) {
      this.root.remove();
    }

    this.root = null;
    this.cashValueEl = null;
    this.ticketsPillEl = null;
    this.ticketsValueEl = null;
    this.shiftBadgeEl = null;
    this.phaseBadgeEl = null;
    this.eventsRowEl = null;
    this.lastEventsSignature = null;
    this.bankruptBannerEl = null;
    this.toastContainerEl = null;
    this.crosshairEl = null;
    this.promptEl = null;
  }
}
