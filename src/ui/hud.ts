import type { PromptLine } from '../cabinetActions';
import { DISGUISES } from '../sim/wardrobe';
import { EVENTS, MACHINES, SHIFT_DURATION_SECONDS } from '../sim/config';
import type { EventId, GameState, MachineId, PlayerId } from '../sim/types';
import type { StaminaState } from '../world/stamina';
import type { BuffChip } from './buffChips';
import { buildToolbarView } from './toolbarModel';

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
  pursued?: boolean;
  holdProgress?: number;
  showCrosshair?: boolean;
  cashOverrideCents?: number;
  /** Casino views move the toolbar out from under their dock; defaults to 'bottom'. */
  toolbarPosition?: 'bottom' | 'top-left';
  stamina?: StaminaState;
  showStamina?: boolean;
  espressoActive?: boolean;
  /** The active drinks' pills, in order. */
  buffChips?: readonly BuffChip[];
  /**
   * Under the prompt: one hint (e.g. the restroom disguise hint) or a cabinet's
   * action lines, already through `formatPrompt`; disabled lines are muted.
   */
  hint?: string | readonly PromptLine[] | null;
  /**
   * Top-centre objective line (the shakedown escort). `bearingRad` turns the
   * arrow: 0 is dead ahead, positive is clockwise; null hides the arrow.
   */
  objective?: { text: string; bearingRad: number | null } | null;
  /** Current job board tracker ("Jobs N/4"); null or omitted hides it. */
  jobs?: { done: number; total: number } | null;
}

export class HudView {
  private outfit?: HTMLSpanElement;
  private alert?: HTMLSpanElement;
  private root: HTMLDivElement | null = null;
  private toolbarEl: HTMLDivElement | null = null;
  private lastToolbarSignature: string | null = null;
  private cashValueEl: HTMLSpanElement | null = null;
  private ticketsSegmentEl: HTMLDivElement | null = null;
  private ticketsValueEl: HTMLSpanElement | null = null;
  /** Puts the fakes on the toolbar, or takes them off it, so without any it is no wider. */
  private showFakes: ((shown: boolean) => void) | null = null;
  private fakesValueEl: HTMLSpanElement | null = null;
  private heldValueEl: HTMLSpanElement | null = null;
  private shiftBadgeEl: HTMLSpanElement | null = null;
  private phaseBadgeEl: HTMLSpanElement | null = null;
  private staminaWrapEl: HTMLDivElement | null = null;
  private staminaTrackEl: HTMLDivElement | null = null;
  private staminaFillEl: HTMLDivElement | null = null;
  private buffsRowEl: HTMLDivElement | null = null;
  private lastBuffsSignature: string | null = null;
  private jobsEl: HTMLSpanElement | null = null;
  private lastJobsSignature: string | null = null;
  private eventsRowEl: HTMLDivElement | null = null;
  private lastEventsSignature: string | null = null;
  private toastContainerEl: HTMLDivElement | null = null;
  private crosshairEl: HTMLDivElement | null = null;
  private promptEl: HTMLDivElement | null = null;
  private hintEl: HTMLDivElement | null = null;
  private lastHintSignature: string | null = null;
  private objectiveEl: HTMLDivElement | null = null;
  private objectiveArrowEl: HTMLSpanElement | null = null;
  private objectiveTextEl: HTMLSpanElement | null = null;
  /** Last rendered objective, as `text` and the bearing rounded to 0.01 rad. */
  private lastObjectiveText: string | null = null;
  private lastObjectiveBearing: number | null = null;

  private readonly toastTimers = new Set<number>();

  mount(container: HTMLElement): void {
    this.unmount();

    const doc = container.ownerDocument;
    const root = doc.createElement('div');
    root.className = 'hud-root';

    // Top-left: jobs, outfit and WANTED
    const topLeft = doc.createElement('div');
    topLeft.className = 'hud-top-left';

    this.outfit = doc.createElement('span');
    this.outfit.className = 'hud-outfit';
    this.alert = doc.createElement('span');
    this.alert.className = 'hud-alert is-hidden';
    const jobs = doc.createElement('span');
    jobs.className = 'hud-jobs is-hidden';
    topLeft.append(jobs, this.outfit, this.alert);

    // Bottom-center toolbar: cash, tickets against quota, held job item
    const toolbar = doc.createElement('div');
    toolbar.className = 'hud-toolbar';
    const segment = (name: string, label: string) => {
      const el = doc.createElement('div');
      el.className = `hud-toolbar-segment hud-${name}`;
      const labelEl = doc.createElement('span');
      labelEl.className = 'hud-label';
      labelEl.textContent = label;
      const value = doc.createElement('span');
      value.className = `hud-value hud-${name}-value`;
      el.append(labelEl, value);
      toolbar.append(el);
      return { el, value };
    };
    const cash = segment('cash', 'CASH');
    const tickets = segment('tickets', '🎟️ TICKETS');
    const held = segment('held', 'HOLDING');
    const fakes = segment('fakes', 'Fakes');
    let fakesShown = true;
    this.showFakes = (shown) => {
      if (shown === fakesShown) return;
      fakesShown = shown;
      toolbar.replaceChildren(cash.el, tickets.el, ...(shown ? [fakes.el] : []), held.el);
    };
    this.showFakes(false);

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

    const staminaWrap = doc.createElement('div');
    staminaWrap.className = 'hud-stamina-wrap';

    const staminaLabel = doc.createElement('span');
    staminaLabel.className = 'hud-stamina-label';
    staminaLabel.textContent = 'STAMINA';

    const staminaTrack = doc.createElement('div');
    staminaTrack.className = 'hud-stamina-track';
    staminaTrack.setAttribute('role', 'progressbar');
    staminaTrack.setAttribute('aria-label', 'Sprint stamina');
    staminaTrack.setAttribute('aria-valuemin', '0');
    staminaTrack.setAttribute('aria-valuemax', '100');
    staminaTrack.setAttribute('aria-valuenow', '100');

    const staminaFill = doc.createElement('div');
    staminaFill.className = 'hud-stamina-fill';
    if (staminaFill.style) {
      staminaFill.style.width = '100%';
    }

    staminaTrack.appendChild(staminaFill);
    staminaWrap.append(staminaLabel, staminaTrack);

    const buffsRow = doc.createElement('div');
    buffsRow.className = 'hud-buffs-row is-hidden';

    const eventsRow = doc.createElement('div');
    eventsRow.className = 'hud-events-row is-hidden';

    const objective = doc.createElement('div');
    objective.className = 'hud-objective is-hidden';
    objective.setAttribute('role', 'status');
    const objectiveArrow = doc.createElement('span');
    objectiveArrow.className = 'hud-objective-arrow is-hidden';
    objectiveArrow.textContent = '▲';
    const objectiveText = doc.createElement('span');
    objectiveText.className = 'hud-objective-text';
    objective.append(objectiveArrow, objectiveText);

    topCenter.append(
      shiftRow,
      objective,
      staminaWrap,
      buffsRow,
      eventsRow,
    );

    // Top-right: Transient toast area, its own layer so a notice can rise above an open window
    const toastContainer = doc.createElement('div');
    toastContainer.className = 'hud-toast-container';

    // Center crosshair
    const crosshair = doc.createElement('div');
    crosshair.className = 'hud-crosshair';

    // Bottom-center interaction prompt pill
    const prompt = doc.createElement('div');
    prompt.className = 'hud-prompt is-hidden';

    const hint = doc.createElement('div');
    hint.className = 'hud-hint is-hidden';

    root.append(topLeft, topCenter, crosshair, prompt, hint, toolbar);
    container.append(root, toastContainer);

    this.root = root;
    this.toolbarEl = toolbar;
    this.lastToolbarSignature = null;
    this.cashValueEl = cash.value;
    this.ticketsSegmentEl = tickets.el;
    this.ticketsValueEl = tickets.value;
    this.fakesValueEl = fakes.value;
    this.heldValueEl = held.value;
    this.shiftBadgeEl = shiftBadge;
    this.phaseBadgeEl = phaseBadge;
    this.staminaWrapEl = staminaWrap;
    this.staminaTrackEl = staminaTrack;
    this.staminaFillEl = staminaFill;
    this.buffsRowEl = buffsRow;
    this.lastBuffsSignature = null;
    this.jobsEl = jobs;
    this.lastJobsSignature = null;
    this.eventsRowEl = eventsRow;
    this.lastEventsSignature = null;
    this.toastContainerEl = toastContainer;
    this.crosshairEl = crosshair;
    this.promptEl = prompt;
    this.hintEl = hint;
    this.lastHintSignature = null;
    this.objectiveEl = objective;
    this.objectiveArrowEl = objectiveArrow;
    this.objectiveTextEl = objectiveText;
    this.lastObjectiveText = null;
    this.lastObjectiveBearing = null;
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
    if (this.outfit && this.alert) {
      const wardrobe = player?.wardrobe;
      const outfit = wardrobe && DISGUISES[wardrobe.equipped];
      const label = outfit ? outfit.icon + ' ' + outfit.name : '';
      if (this.outfit.textContent !== label) this.outfit.textContent = label;
      const wanted = wardrobe?.wantedOutfitsThisShift.includes(wardrobe.equipped);
      const status = options?.pursued ? 'PURSUED' : wanted ? 'WANTED' : '';
      if (this.alert.textContent !== status) this.alert.textContent = status;
      this.alert.classList.toggle('is-hidden', !status);
    }
    this.updateToolbar(state, playerId, options);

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

    if (this.jobsEl) {
      const jobs = options?.jobs;
      const jobsSignature = jobs ? `Jobs ${jobs.done}/${jobs.total}` : '';
      if (jobsSignature !== this.lastJobsSignature) {
        this.lastJobsSignature = jobsSignature;
        this.jobsEl.textContent = jobsSignature;
        this.jobsEl.classList.toggle('is-hidden', !jobs);
      }
    }

    const showStamina = options?.showStamina ?? true;
    const stamina = options?.stamina ?? { value: 1, exhausted: false };
    const clampedStamina = Math.min(1, Math.max(0, stamina.value));
    const staminaPct = Math.round(clampedStamina * 100);
    const espressoActive = Boolean(options?.espressoActive);
    const isLowStamina = clampedStamina <= 0.25 || stamina.exhausted;

    if (this.staminaWrapEl) {
      this.staminaWrapEl.classList.toggle('is-hidden', !showStamina);
      this.staminaWrapEl.classList.toggle(
        'hud-stamina-wrap--exhausted',
        stamina.exhausted,
      );
    }

    if (this.staminaTrackEl) {
      this.staminaTrackEl.setAttribute('aria-valuenow', String(staminaPct));
    }

    if (this.staminaFillEl) {
      if (this.staminaFillEl.style) {
        this.staminaFillEl.style.width = `${(clampedStamina * 100).toFixed(1)}%`;
      }
      this.staminaFillEl.classList.toggle(
        'hud-stamina-fill--low',
        isLowStamina,
      );
      this.staminaFillEl.classList.toggle(
        'hud-stamina-fill--espresso',
        espressoActive,
      );
    }

    if (this.buffsRowEl) {
      const chips = options?.buffChips ?? [];
      const buffsSignature = chips.map((chip) => chip.text).join('|');
      if (buffsSignature !== this.lastBuffsSignature) {
        this.lastBuffsSignature = buffsSignature;
        const doc = this.buffsRowEl.ownerDocument;
        this.buffsRowEl.replaceChildren(...chips.map(({ id, text }) => {
          const pill = doc.createElement('div');
          pill.className = `hud-buff-pill hud-buff-pill--${id}`;
          pill.textContent = text;
          return pill;
        }));
        this.buffsRowEl.className = chips.length > 0 ? 'hud-buffs-row' : 'hud-buffs-row is-hidden';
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

    if (this.crosshairEl) {
      const progress = Math.min(1, Math.max(0, options?.holdProgress ?? 0));
      this.crosshairEl.classList.toggle('is-holding', progress > 0);
      if (progress) this.crosshairEl.style.setProperty('--hold', progress * 360 + 'deg');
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

    this.updateHint(options?.hint ?? null);

    this.updateObjective(options?.objective ?? null);
  }

  /** One div per line; rebuilds only when the text or an enabled flag changes. */
  private updateHint(hint: string | readonly PromptLine[] | null): void {
    if (!this.hintEl) return;
    const lines: readonly PromptLine[] = typeof hint === 'string'
      ? (hint ? [{ text: hint, enabled: true }] : [])
      : hint ?? [];
    const signature = lines.map((l) => `${l.enabled ? '+' : '-'}${l.text}`).join('\n');
    if (signature === this.lastHintSignature) return;
    this.lastHintSignature = signature;
    const doc = this.hintEl.ownerDocument;
    this.hintEl.replaceChildren(...lines.map((l) => {
      const div = doc.createElement('div');
      div.className = l.enabled ? 'hud-hint-line' : 'hud-hint-line hud-hint-line--muted';
      div.textContent = l.text;
      return div;
    }));
    this.hintEl.classList.toggle('is-hidden', lines.length === 0);
    // Lifts the prompt pill clear of a multi-line hint (a cabinet has at most three).
    this.promptEl?.classList.toggle('hud-prompt--over-2-lines', lines.length === 2);
    this.promptEl?.classList.toggle('hud-prompt--over-3-lines', lines.length >= 3);
  }

  /** Touches the DOM only when the text or the rounded bearing changes. */
  private updateObjective(objective: { text: string; bearingRad: number | null } | null): void {
    const line = this.objectiveEl;
    const arrow = this.objectiveArrowEl;
    const textEl = this.objectiveTextEl;
    if (!line || !arrow || !textEl) return;
    const text = objective?.text ?? null;
    const bearing = objective && objective.bearingRad !== null && Number.isFinite(objective.bearingRad)
      ? Math.round(objective.bearingRad * 100) / 100 : null;
    if (text !== this.lastObjectiveText) {
      this.lastObjectiveText = text;
      textEl.textContent = text ?? '';
      line.classList.toggle('is-hidden', text === null);
    }
    if (text !== null && bearing !== this.lastObjectiveBearing) {
      this.lastObjectiveBearing = bearing;
      arrow.classList.toggle('is-hidden', bearing === null);
      if (bearing !== null) arrow.style.transform = `rotate(${bearing}rad)`;
    }
  }

  /** `overWindows` keeps the toast in sight above an open window, not behind it. */
  showToast(message: string, durationMs = 4000, { overWindows = false } = {}): void {
    if (!this.toastContainerEl) return;

    const doc = this.toastContainerEl.ownerDocument;
    const toast = doc.createElement('div');
    toast.className = overWindows ? 'hud-toast hud-toast--over-windows' : 'hud-toast';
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

  /** Removes the toasts shown with `overWindows`; the others stay. */
  clearWindowNotices(): void {
    for (const toast of [...(this.toastContainerEl?.children ?? [])]) {
      if (toast.classList.contains('hud-toast--over-windows')) toast.remove();
    }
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

  private updateToolbar(state: GameState, playerId: PlayerId, options?: HudUpdateOptions): void {
    const view = buildToolbarView(state, playerId, options?.cashOverrideCents);
    const casino = options?.toolbarPosition === 'top-left';
    const signature = `${casino}|${view.cash}|${view.tickets}|${view.quotaMet}|${view.fakes}|${view.held}`;
    if (signature === this.lastToolbarSignature) return;
    this.lastToolbarSignature = signature;
    this.toolbarEl?.classList.toggle('hud-toolbar--casino', casino);
    this.ticketsSegmentEl?.classList.toggle('hud-tickets--met', view.quotaMet);
    const write = (el: HTMLSpanElement | null, text: string) => {
      if (el && el.textContent !== text) el.textContent = text;
    };
    write(this.cashValueEl, view.cash);
    write(this.ticketsValueEl, view.tickets);
    this.showFakes?.(view.fakes !== undefined);
    write(this.fakesValueEl, view.fakes ?? '');
    write(this.heldValueEl, view.held ?? 'Nothing');
  }

  setVisible(visible: boolean): void {
    if (!this.root) return;
    this.root.classList.toggle('is-hidden', !visible);
    this.toastContainerEl?.classList.toggle('is-hidden', !visible);
  }

  unmount(): void {
    this.clearToasts();

    if (this.root) {
      this.root.remove();
    }

    this.outfit = undefined;
    this.alert = undefined;
    this.root = null;
    this.cashValueEl = null;
    this.ticketsSegmentEl = null;
    this.ticketsValueEl = null;
    this.showFakes = null;
    this.fakesValueEl = null;
    this.heldValueEl = null;
    this.toolbarEl = null;
    this.shiftBadgeEl = null;
    this.phaseBadgeEl = null;
    this.staminaWrapEl = null;
    this.staminaTrackEl = null;
    this.staminaFillEl = null;
    this.buffsRowEl = null;
    this.lastBuffsSignature = null;
    this.jobsEl = null;
    this.lastJobsSignature = null;
    this.eventsRowEl = null;
    this.lastEventsSignature = null;
    this.toastContainerEl?.remove();
    this.toastContainerEl = null;
    this.crosshairEl = null;
    this.promptEl = null;
    this.hintEl = null;
    this.objectiveEl = null;
    this.objectiveArrowEl = null;
    this.objectiveTextEl = null;
    this.lastObjectiveText = null;
    this.lastObjectiveBearing = null;
  }
}
