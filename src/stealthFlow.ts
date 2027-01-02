import { hasPerk } from './sim/arcadeDeed';
import {
  BOOST_PAYOUT_MULTIPLIER,
  BOOST_RUNS,
  CLAW_MACHINE_TICKET_COST,
  RADIO_PRICE_CENTS,
  SODA_BUFF_SECONDS,
  SODAS,
} from './sim/config';
import { JOB_ACTION_LABELS, type PanelTarget } from './sim/jobs';
import { maxRunToMatch } from './sim/records';
import { purseEmpty, purseFor } from './sim/crime';
import { counterfeitCount } from './sim/savings';
import { isContrabandTool, type ContrabandOut } from './sim/contraband';
import { MISSING_EQUIPMENT_FINE_CENTS, TOOL_LABELS, toolsOut } from './sim/equipment';
import type { LockedRoomId } from './sim/staffWing';
import type {
  DisguiseId, GameState, GuardLoot, WorkerLoot, LoanSharkState, PlayerId, PlayerState, ShelvesState, ShiftJob, SodaId, TamperAction, ToolId,
} from './sim/types';
import { DISGUISES } from './sim/wardrobe';
import type { XZ } from './world/crowd';
import type { InteractableId, MachineSlotInteractableId } from './world/interactables';
import { isOuterDoorId } from './world/outerDoors';

/** Spec 3.2: hold `E` this long behind a customer to start a pickpocket. */
export const PICKPOCKET_HOLD_SECONDS = 0.4;

/** An overlay driven by a stealth session (claw, pickpocket, shakedown game, wardrobe, puzzle or board). */
export interface StealthOverlay {
  mount(container: HTMLElement): void;
  update?(dt: number): void;
  handleEscape(): void;
  unmount(): void;
}

/**
 * One play of a claw, pickpocket, shakedown or wardrobe overlay. The play
 * resolves exactly once: either through `finish` (the overlay's own callback)
 * or through `forfeit` (Esc fallback, timer expiry, shift end, restart).
 * Callbacks arriving after that are dropped, so a disposed game can never
 * settle a later play.
 */
export function createStealthSession<T>(
  forfeitValue: T,
  settle: (value: T, forced: boolean) => void,
) {
  let open = true;
  const close = (value: T, forced: boolean): boolean => {
    if (!open) return false;
    open = false;
    settle(value, forced);
    return true;
  };
  return {
    get open() { return open; },
    finish: (value: T) => close(value, false),
    forfeit: () => close(forfeitValue, true),
  };
}

/**
 * Hold-to-act timer. Fires the target once the key has been held for the
 * whole duration on that same target. Firing (or cancel) latches until the
 * key is released, so one press starts at most one action.
 */
export class HoldToAct {
  private target: string | null = null;
  private elapsed = 0;
  private latched = false;

  constructor(private readonly duration = PICKPOCKET_HOLD_SECONDS) {}

  get progress(): number {
    return this.target ? Math.min(1, this.elapsed / this.duration) : 0;
  }

  update(dt: number, held: boolean, target: string | null): string | null {
    if (!held) this.latched = false;
    if (!held || this.latched || !target) {
      this.reset();
      return null;
    }
    if (target !== this.target) {
      this.target = target;
      this.elapsed = 0;
    }
    this.elapsed += dt;
    if (this.elapsed + 1e-9 < this.duration) return null;
    this.cancel();
    return target;
  }

  cancel(): void {
    this.latched = true;
    this.reset();
  }

  private reset(): void {
    this.target = null;
    this.elapsed = 0;
  }
}

/** Ruling R23, V4 E3: a guard already tried this shift, whatever the lift gave. */
export const GUARD_LIFTED_PROMPT = 'You already tried this guard this shift';
export const WORKER_LIFTED_PROMPT = 'You already tried this worker this shift';

/**
 * Spec 3.5: an emptied customer stays the aimed target, but the prompt only
 * says so; a guard already tried this shift says that instead (R23).
 */
export function pickpocketPrompt(distracted: boolean, empty = false, kind: PickpocketTarget['kind'] = 'customer'): string {
  if (empty) {
    return kind === 'guard' ? GUARD_LIFTED_PROMPT : kind === 'worker' ? WORKER_LIFTED_PROMPT : 'Their pockets are empty';
  }
  return distracted ? '[Hold E] Pickpocket (Distracted — Easier)' : '[Hold E] Pickpocket';
}

/** Spec 3.2: a red Busted zone or any witness burns the outfit and alerts Security. */
export function pickpocketOutcome(percent: number, witnessed: boolean) {
  const busted = percent === 0;
  const exposed = busted || witnessed;
  return { busted, markWanted: exposed, alertGuards: exposed };
}

/** What the player aims at to pickpocket: a customer's purse, a guard or a maintenance worker. */
export interface PickpocketTarget {
  kind: 'customer' | 'guard' | 'worker';
  id: string;
  distracted: boolean;
  /** Aimed at but nothing to take: the prompt says so and E does nothing. */
  empty: boolean;
}

/**
 * Nothing to take: a customer once their purse is empty; a guard or worker only once he
 * was tried this shift, bust included. The target finders skip these when
 * they can (R23).
 */
export function pickpocketTargetEmpty(state: GameState, kind: PickpocketTarget['kind'], id: string): boolean {
  if (kind !== 'customer') return state.security.guardsLifted.includes(id);
  const purse = purseFor(state, id);
  return !purse || purseEmpty(purse);
}

/**
 * The customer, the guard or the worker in reach (V3C2 §3.3): ruling R23, one with
 * something to take wins over an empty one; otherwise the nearer (an empty
 * target is still aimed at, for its message).
 */
export function choosePickpocketTarget(
  state: GameState,
  customer: { id: string; distracted: boolean; distance: number } | null,
  guard: { id: string; distance: number } | null,
  worker: { id: string; distance: number } | null = null,
): PickpocketTarget | null {
  const found = [
    customer && { kind: 'customer' as const, ...customer },
    guard && { kind: 'guard' as const, distracted: false, ...guard },
    worker && { kind: 'worker' as const, distracted: false, ...worker },
  ].flatMap((one) => (one ? [{ ...one, empty: pickpocketTargetEmpty(state, one.kind, one.id) }] : []));
  // Of two alike the first stays first.
  const [best] = found.sort((a, b) => Number(a.empty) - Number(b.empty) || a.distance - b.distance);
  return best ? { kind: best.kind, id: best.id, distracted: best.distracted, empty: best.empty } : null;
}

/** Ends the line for a theft someone saw, in place of its full stop. */
export const SEEN_SUFFIX = '... but someone saw you! Security has your description.';

/** A key held on a prop from farther off than the hold reaches. */
export const TOO_FAR_TOAST = 'Step closer.';

/** Leads the shakedown toast when a bust on a guard started it. */
export const GUARD_LIFT_BUSTED_TOAST = 'Busted lifting from a guard!';

/**
 * A lift on a guard (V4 E3): the zone's loot, or a bust: he notices, so the
 * shakedown starts at once. `cashCents` is what the cash zone paid. A witnessed
 * success alerts Security, as with customers (the sim marks the outfit wanted).
 */
export function guardLiftOutcome(
  loot: GuardLoot, cashCents: number, witnessed: boolean,
): { toast: string; wanted: boolean; shakedown: boolean } {
  if (loot === 'bust') return { toast: GUARD_LIFT_BUSTED_TOAST, wanted: true, shakedown: true };
  const lifted: Record<typeof loot, string> = {
    keycard: 'Lifted a Security Keycard',
    radio: 'Lifted a guard radio',
    cash: `Lifted ${dollars(cashCents)} from the guard`,
  };
  const price = loot === 'radio' ? ` Dez pays ${dollars(RADIO_PRICE_CENTS)} for it.` : '';
  const toast = lifted[loot] + (witnessed ? SEEN_SUFFIX : `.${price}`);
  return { toast, wanted: witnessed, shakedown: false };
}

/** A lift on a maintenance worker. On a bust he shouts, as a customer does: Security comes, with no shakedown yet. */
export function workerLiftOutcome(loot: WorkerLoot, cashCents: number, witnessed: boolean): { toast: string; wanted: boolean } {
  if (loot === 'bust') return { toast: 'BUSTED! "Hey, hands off!" Your outfit is now Wanted by Security.', wanted: true };
  const lifted = loot === 'keycard' ? 'Lifted a Maintenance Keycard' : `Lifted ${dollars(cashCents)} from the worker`;
  if (witnessed) return { toast: lifted + SEEN_SUFFIX, wanted: true };
  return { toast: `${lifted}.${loot === 'keycard' ? ' It opens the electrical room.' : ''}`, wanted: false };
}

export const INTRUDER_ALERT_TOAST = 'INTRUDER ALERT! Every guard is on the way.';

/**
 * V4 E4: Security seeing the player in a locked room sounds the alarm, unless an open job lets
 * him in there: a keycard opens the door, but it is no reason to be inside. Wanted or not, and
 * once while the alarm is on. The sight check, the dearest, comes last.
 */
export function lockedRoomTrespass(i: {
  room: LockedRoomId | null;
  hasPass: boolean;
  alarmActive: boolean;
  escorted: boolean;
  securitySees: () => boolean;
}): boolean {
  return i.room !== null && !i.hasPass && !i.alarmActive && !i.escorted && i.securitySees();
}

/**
 * The toast a raised alarm shows, with the siren. Null while one is already on (another
 * entry): then neither, though the guards are still called to the new spot.
 */
export function alarmNotice(alreadyOn: boolean, toast: string): string | null {
  return alreadyOn ? null : toast;
}

/** In the vault, slipped into without its code. */
export const VAULT_ALARM_TOAST = "Vault alarm! You're not allowed in there.";

/**
 * Stepping into the vault without its code, through a door someone else holds open, trips the same
 * alarm, once per entry. Never during an escort. The keycard doors have no such alarm.
 */
export function vaultAlarm(i: {
  wasRoom: LockedRoomId | null;
  room: LockedRoomId | null;
  canEnter: boolean;
  escorted: boolean;
}): boolean {
  return i.room === 'vault' && i.wasRoom !== 'vault' && !i.canEnter && !i.escorted;
}

/**
 * Spec 3.4: a guard with LOS keeps pursuing and the new outfit is burned; a
 * restroom customer reports it; an unseen change lets pursuit clear (the guard
 * manager drops pursuit on the wanted -> clean transition).
 */
export function stallChangeOutcome({ guardSees, customerWitness }: {
  guardSees: boolean;
  customerWitness: boolean;
}) {
  // Any witness burns the new look and reports it; security outranks a customer.
  const seen = guardSees || customerWitness;
  const seenBy: 'security' | 'customer' | null = guardSees ? 'security' : customerWitness ? 'customer' : null;
  return { markWanted: seen, alertGuards: seen, seenBy };
}

/** Spec 3.7: the escort fails as a flight beyond this distance from the guard. */
export const ESCORT_FLEE_DISTANCE_M = 6;
/** Spec 3.7: the escort fails if the cabinet is not reached (E pressed) in this time. */
export const ESCORT_TIME_LIMIT_S = 30;
/** Spec 3.7: the escorting guard stops this far from the player. */
export const ESCORT_FOLLOW_DISTANCE_M = 1.5;

/** Fleeing outranks the clock. */
export function escortStatus(i: { playerToGuardM: number; elapsedS: number }): 'walking' | 'fled' | 'timeout' {
  if (!(i.playerToGuardM <= ESCORT_FLEE_DISTANCE_M)) return 'fled';
  if (i.elapsedS > ESCORT_TIME_LIMIT_S) return 'timeout';
  return 'walking';
}

/**
 * The escort is with the player once he has been this near them with a clear way to them: the
 * distance he follows at, and as much again as a guard may be off when a bust on him starts it.
 */
const ESCORT_MET_DISTANCE_M = ESCORT_FOLLOW_DISTANCE_M + 0.5;

/** An escort on its way to the cabinet. */
export interface EscortWalk {
  elapsedS: number;
  /**
   * The guard has been with the player. Until then nobody walked away from him: he may catch
   * from 6.5 m off, and has to get round the furniture between them first.
   */
  met: boolean;
}

/** `clear`: the guard could walk straight to the player. */
const isWith = (playerToGuardM: number, clear: boolean): boolean =>
  clear && playerToGuardM <= ESCORT_MET_DISTANCE_M;

/** An ordinary catch, at arm's length on open floor, has the guard with the player from the start. */
export function startEscortWalk(playerToGuardM: number, clear: boolean): EscortWalk {
  return { elapsedS: 0, met: isWith(playerToGuardM, clear) };
}

/** One frame of an escort. A flight only counts once the guard has been with the player; the clock always runs. */
export function stepEscortWalk(
  walk: EscortWalk, dt: number, playerToGuardM: number, clear: boolean,
): ReturnType<typeof escortStatus> {
  walk.elapsedS += dt;
  walk.met ||= isWith(playerToGuardM, clear);
  return escortStatus({ playerToGuardM: walk.met ? playerToGuardM : 0, elapsedS: walk.elapsedS });
}

/** The slot index of a `cabinet_N` id. */
export function slotNumber(id: MachineSlotInteractableId): number {
  return Number(id.slice('cabinet_'.length));
}

/** The nearest unblocked cabinet by walking distance; ties go to the lower slot index. */
export function pickEscortCabinet(
  candidates: readonly { slotId: MachineSlotInteractableId; distance: number }[],
  blocked?: ReadonlySet<MachineSlotInteractableId>,
): MachineSlotInteractableId | null {
  let best: { slotId: MachineSlotInteractableId; distance: number } | null = null;
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.distance) || blocked?.has(candidate.slotId)) continue;
    if (!best || candidate.distance < best.distance ||
        (candidate.distance === best.distance && slotNumber(candidate.slotId) < slotNumber(best.slotId))) {
      best = candidate;
    }
  }
  return best?.slotId ?? null;
}

/**
 * The cabinet a caught player has to play: the nearest by the guards' `walkingDistance` from
 * `player`. A player caught on furniture or in a pocket no guard can walk to reaches none:
 * then the nearest from `guard`, where the escort sets out.
 */
export function escortCabinetFor(
  walkingDistance: (from: XZ, to: XZ) => number,
  player: XZ,
  guard: XZ | null,
  anchors: readonly { slotId: MachineSlotInteractableId; position: XZ }[],
  blocked?: ReadonlySet<MachineSlotInteractableId>,
): MachineSlotInteractableId | null {
  const nearest = (from: XZ) => pickEscortCabinet(anchors.map(({ slotId, position }) =>
    ({ slotId, distance: walkingDistance(from, position) })), blocked);
  return nearest(player) ?? (guard && nearest(guard));
}

export function escortObjectiveText(gameName: string): string {
  return `Walk to ${gameName} — Security is watching`;
}

/** `maxRun`: the most the cabinet's game can pay; a record there asks for a match. */
export function escortCabinetPrompt(record: number, maxRun?: number): string {
  const toMatch = maxRunToMatch(record, maxRun);
  return toMatch === null
    ? `[E] Play for Security — Beat Today's Best ${record}`
    : `[E] Play for Security — Match Today's Best ${toMatch}`;
}

/** On the way only the escort's cabinet and the outer doors answer; held in the dark, nothing does. */
export function escortAllows(
  escort: { phase: 'held' } | { phase: 'walking' | 'playing'; slotId: MachineSlotInteractableId }, id: InteractableId,
): boolean {
  return escort.phase !== 'held' && (id === escort.slotId || isOuterDoorId(id));
}

export function escortBlockedToast(): string {
  return 'Security is watching — get to the machine.';
}

/**
 * Signed XZ angle from the view direction to the target: 0 dead ahead,
 * positive clockwise seen from above (to the right), in (-PI, PI]. Null when
 * the view has no horizontal direction or the target is within 5 cm.
 */
export function escortBearingRad(
  forward: { x: number; z: number },
  from: { x: number; z: number },
  to: { x: number; z: number },
): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(forward.x, forward.z) < 1e-6 || Math.hypot(dx, dz) < 0.05) return null;
  // Heading measured clockwise from -Z, with +X to the right.
  const heading = (x: number, z: number) => Math.atan2(x, -z);
  let bearing = heading(dx, dz) - heading(forward.x, forward.z);
  while (bearing > Math.PI) bearing -= 2 * Math.PI;
  while (bearing <= -Math.PI) bearing += 2 * Math.PI;
  return bearing;
}

/**
 * Spec 3.3 banner, shown for the whole shakedown game. `maxRun` as in `escortCabinetPrompt`.
 * `alarm`: the trespass alarm is active, so a fail takes all the cash (V4 E4), not half.
 */
export function shakedownBannerText(machineName: string, record: number, maxRun?: number, alarm = false): string {
  const toMatch = maxRunToMatch(record, maxRun);
  const goal = toMatch === null ? `Beat today's best of ${record}` : `Match today's best of ${toMatch}`;
  return `SECURITY SHAKEDOWN: ${goal} on ${machineName} — or lose ${alarm ? 'all your cash' : 'half your wallet'}.`;
}

/** What the guard says once the shakedown is settled. `alarm` as before the resolve, which ends it. */
export function shakedownResultLine(passed: boolean, alarm: boolean): string {
  if (passed) return 'Guard: "Nice score, kid. Processing fee."';
  return alarm ? 'Guard: "Weak. All your cash, thanks."' : 'Guard: "Weak. Half your wallet, thanks."';
}

const FOLLOWED_TOAST = 'A guard is sticking with you until the shift ends.';

/**
 * V5A A6: whether the guard who caught the player follows them once the shakedown is settled,
 * passed or not. `ending`: the bell or a restart settled it. At the bell the phase is still 'shift'.
 * V5D D3: with the deed's perk nobody follows after the shift's first catch. A penalty shift's guard is
 * there from its start and stays.
 */
export function shakedownLeavesFollower(state: GameState, playerId: PlayerId, ending: boolean): boolean {
  if (state.phase !== 'shift' || ending) return false;
  // The catch being settled is already counted.
  const firstCatch = (state.players[playerId]?.crime.arrestsThisShift ?? 0) <= 1;
  return !(firstCatch && hasPerk(state, 'first_catch'));
}

/** The toast for a settled shakedown: its result, then that the guard follows, if he does. */
export function shakedownSettledToast(result: string, followed: boolean): string {
  return followed ? `${result} ${FOLLOWED_TOAST}` : result;
}

/** A real miss vs backing out (Esc / Forfeit button); both keep the paid tickets. */
export function clawNoPrizeMessage(forfeited: boolean): string {
  return forfeited
    ? `Prize Claw forfeited. The machine keeps your ${CLAW_MACHINE_TICKET_COST} Tickets.`
    : 'The claw slipped... no prize this time.';
}

/** A won disguise: on you, to change into; or, should one already be on you, in your locker. */
export function clawPrizeToast(prize: DisguiseId, toLocker: boolean): string {
  const { icon, name } = DISGUISES[prize];
  return toLocker
    ? `PRIZE CLAW: Unlocked ${icon} ${name}! It went to your locker.`
    : `PRIZE CLAW: Unlocked ${icon} ${name}! Change into it inside any restroom.`;
}

/** V3B: hold `E` this long on a cabinet to open its panel instead of playing it. */
export const PANEL_OPEN_HOLD_SECONDS = 0.6;

/**
 * Tap-vs-hold on one target. `press` starts it on keydown; `release` on keyup
 * is a `'tap'` only while the press is live, under the hold time and on the
 * same target. Reaching the hold time is a `'hold'`, once, and ends the press
 * (so the later release does nothing). A target change, a lost key or
 * `cancel` ends it with neither.
 */
export class TapOrHold {
  private target: string | null = null;
  private elapsed = 0;

  constructor(private readonly holdSeconds = PANEL_OPEN_HOLD_SECONDS) {}

  get progress(): number {
    return this.target ? Math.min(1, this.elapsed / this.holdSeconds) : 0;
  }

  press(target: string): void {
    this.target = target;
    this.elapsed = 0;
  }

  update(dt: number, held: boolean, currentTarget: string | null): 'hold' | null {
    if (this.target === null) return null;
    if (!held || currentTarget !== this.target) {
      this.cancel();
      return null;
    }
    this.elapsed += dt;
    if (this.elapsed + 1e-9 < this.holdSeconds) return null;
    this.cancel();
    return 'hold';
  }

  release(currentTarget: string | null): 'tap' | null {
    const tap = this.target !== null && this.target === currentTarget &&
      this.elapsed + 1e-9 < this.holdSeconds;
    this.cancel();
    return tap ? 'tap' : null;
  }

  cancel(): void {
    this.target = null;
    this.elapsed = 0;
  }
}

/**
 * The live menu entry for an armed panel action, or undefined when it must
 * disarm: looking away, an escort, the shift over, a customer now playing the
 * cabinet (machine players never witness, so a busy cabinet is never
 * tamperable), or the entry gone or disabled.
 */
export function liveArmedEntry<E extends { kind: string; enabled: boolean }>(
  entries: readonly E[],
  kind: string,
  o: { onTarget: boolean; busy: boolean; escorted: boolean; inShift: boolean },
): E | undefined {
  if (!o.onTarget || o.busy || o.escorted || !o.inShift) return undefined;
  const entry = entries.find((e) => e.kind === kind);
  return entry?.enabled ? entry : undefined;
}

/** The cabinet or claw a panel opens on, from its interactable id. */
export function panelTargetFor(id: string): PanelTarget | null {
  const cabinet = /^cabinet_(\d+)$/.exec(id);
  if (cabinet) return { kind: 'cabinet', slot: Number(cabinet[1]) };
  const claw = /^claw_machine_(\d)$/.exec(id);
  if (claw) return { kind: 'claw', claw: Number(claw[1]) };
  return null;
}

export const TAMPER_WITNESSED_TOAST = 'Someone saw you messing with that machine!';

/**
 * Spec 3.5, one suspicion rule: the assigned job action on its target is never
 * judged; anything else seen by a witness burns the outfit and alerts Security.
 */
export function tamperOutcome(legitimate: boolean, witnessed: boolean): {
  markWanted: boolean;
  alertGuards: boolean;
  toast: string | null;
} {
  const exposed = !legitimate && witnessed;
  return { markWanted: exposed, alertGuards: exposed, toast: exposed ? TAMPER_WITNESSED_TOAST : null };
}

/** The success line for a tamper the sim applied; null when it refused (no change). */
export function tamperSuccessToast(
  tamper: TamperAction,
  before: GameState,
  after: GameState,
  slot: number,
): string | null {
  if (after === before) return null;
  const b = before.cabinets;
  const a = after.cabinets;
  switch (tamper) {
    case 'skim': {
      const cents = b.coinBoxCents[slot] - a.coinBoxCents[slot];
      return cents > 0 ? `Skimmed $${(cents / 100).toFixed(2)} from the coin box.` : null;
    }
    case 'pull': {
      const tickets = a.hopperPulledTickets[slot] - b.hopperPulledTickets[slot];
      return tickets > 0 ? `Pulled ${tickets} Tickets from the hopper.` : null;
    }
    case 'boost':
      return a.boostRunsLeft[slot] > b.boostRunsLeft[slot]
        ? `Boosted: next ${BOOST_RUNS} paid runs pay +${Math.round((BOOST_PAYOUT_MULTIPLIER - 1) * 100)}%.`
        : null;
    case 'wipe':
      return after.cabinetRecords[slot] !== before.cabinetRecords[slot]
        ? `Record wiped back to the house score (${after.cabinetRecords[slot]}).`
        : null;
  }
}

/** A jammed claw is always somebody's unjam job, done by holding the work key. `reason`: a missing tool. */
export function jammedClawPrompt(reason: string | null): string {
  return `JAMMED · [Hold F] ${JOB_ACTION_LABELS.unjam}${reason ? ` — ${reason}` : ''}`;
}

/** V3B: hold the work key this long on a spill to mop it. */
export const SPILL_HOLD_SECONDS = 3;

export const REPAIR_ABANDONED_TOAST = "Repair abandoned — the job's still yours.";

/** The toast for a finished job. `cents` is the pay. */
export function jobCompletionToast(job: ShiftJob, cents: number): string {
  switch (job.type) {
    case 'repair':
      return `Repaired! +${dollars(cents)}.`;
    case 'unjam_claw':
      return `Unjammed! +${dollars(cents)}.`;
    case 'clean_spill':
      return `Spill cleaned! +${dollars(cents)}.`;
    case 'collect_glasses':
      return `Glasses returned! +${dollars(cents)}.`;
    case 'take_trash':
      return `Trash taken out! +${dollars(cents)}.`;
    case 'repair_jukebox':
      return `Jukebox fixed! +${dollars(cents)}.`;
    case 'restock_vending':
      return `Fizz-O-Matic restocked! +${dollars(cents)}.`;
    case 'refill_soap':
      return `Soap refilled! +${dollars(cents)}.`;
    case 'unclog_toilet':
      return `Toilet unclogged! +${dollars(cents)}.`;
    case 'restock_stockroom':
      return `Prize Counter restocked! +${dollars(cents)}.`;
    case 'restore_power':
      return `Power restored! +${dollars(cents)}.`;
    case 'restock_bar':
      return `Bar restocked! +${dollars(cents)}.`;
    case 'load_ticket_rolls':
      return `Ticket roll loaded! +${dollars(cents)}.`;
  }
}

/** The toast for a Fizz-O-Matic sale. Lucky Lime waits for a play instead of running out. */
export function sodaSaleToast(soda: SodaId): string {
  const { name, effect } = SODAS[soda];
  const lasts = soda === 'lucky_lime' ? '' : ` for ${SODA_BUFF_SECONDS} s`;
  return `Fizz-O-Matic: ${name}! ${effect}${lasts}.`;
}

/** How long a clock-out warning stays armed for the confirming second press. */
export const CLOCK_OUT_CONFIRM_MS = 5000;

/** A press sooner than this after a warning confirms nothing: it may be a stray repeat. */
export const CLOCK_OUT_CONFIRM_MIN_MS = 750;

/** An armed clock-out warning: what it was about, and when it was given. */
export interface ClockOutWarnedAt {
  reason: 'deed' | 'equipment' | 'contraband' | 'endsRun';
  ms: number;
  /** The deed's warning was given before this one. */
  afterDeed?: true;
}

/** `A`, `A and B`, `A, B and C`. */
function listNames(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function toolNames(tools: readonly ToolId[]): string {
  return listNames(tools.map((id) => TOOL_LABELS[id]));
}

/**
 * The equipment a clock-out would fine. Below quota the clock-out ends the run,
 * which charges no fine, so there is nothing to warn about.
 */
export function finedEquipment(
  tickets: number, quota: number, player: PlayerState | undefined, shelves: ShelvesState,
): ToolId[] {
  return player && tickets >= quota ? toolsOut(player, shelves) : [];
}

/** V3C2 §3.4: the Skimmer in hand at shift end is confiscated and brings the penalty. */
export const SKIMMER_CLOCK_OUT_WARNING =
  'Clocking out with the Skimmer gets it confiscated: next shift a guard tails you. ' +
  'Press [E] on the manager again to clock out anyway.';

/** The same for the Wire Clippers. */
export const CLIPPERS_CLOCK_OUT_WARNING =
  'Clocking out with the Wire Clippers gets them confiscated: next shift a guard tails you. ' +
  'Press [E] on the manager again to clock out anyway.';

/** V5D: a shift that ends with the deed in hand gives it back. */
export const DEED_CLOCK_OUT_WARNING =
  'Clocking out gives the deed back. Carry it out of the front entrance instead. ' +
  'Press [E] on the manager again to clock out anyway.';

/** The clock-out warning for the contraband tools out: one in hand, or what is where when a storage shelf has any. */
export function contrabandClockOutWarning(out: readonly ContrabandOut[]): string {
  const shelved = out.filter(({ onShelf }) => onShelf).map(({ tool }) => tool);
  const held = out.find(({ onShelf }) => !onShelf)?.tool;
  if (shelved.length === 0) return held === 'wireClippers' ? CLIPPERS_CLOCK_OUT_WARNING : SKIMMER_CLOCK_OUT_WARNING;
  const be = (tools: readonly ToolId[]) => (tools.length > 1 || tools[0] === 'wireClippers' ? 'are' : 'is');
  const where = [
    ...(held ? [`the ${TOOL_LABELS[held]} ${be([held])} in your hands`] : []),
    `the ${toolNames(shelved)} ${be(shelved)} on ${shelved.length > 1 ? 'storage shelves' : 'a storage shelf'}`,
  ].join(' and ');
  const them = be(out.map(({ tool }) => tool)) === 'are' ? 'them' : 'it';
  return `T${where.slice(1)}. Clocking out gets ${them} confiscated: next shift a guard tails you. ` +
    'Press [E] on the manager again to clock out anyway.';
}

/**
 * Clocking out below quota ends the run; with quota met it charges each tool
 * still out to next shift, and contraband in hand or on a storage shelf brings the penalty. Each such
 * reason is warned about once, in turn (tools, then contraband; ending the run
 * alone below quota): a press within the window of the last warning goes on to
 * the next reason, or clocks out after the last. `warnedAt` is the armed warning
 * (null: none); `warning` is the toast to show instead of clocking out (null:
 * clock out). A press too soon after a warning returns that same `warnedAt`.
 * `quotaHint` is `lockerQuotaHint`'s text, part of the warning about the run.
 * With `deedInHand` its loss comes before every other reason, and one warned about earlier
 * comes again after it.
 */
export function clockOutConfirm(
  equipment: readonly ToolId[],
  endsRun: boolean,
  warnedAt: ClockOutWarnedAt | null,
  nowMs: number,
  contrabandOut: readonly ContrabandOut[] = [],
  quotaHint: string | null = null,
  deedInHand = false,
): { warning: string | null; warnedAt: ClockOutWarnedAt | null } {
  const contraband = contrabandOut.filter(({ tool }) => isContrabandTool(tool));
  const reasons: ClockOutWarnedAt['reason'][] = [
    ...(deedInHand ? ['deed' as const] : []),
    ...(endsRun ? ['endsRun' as const] : []),
    ...(!endsRun && equipment.length > 0 ? ['equipment' as const] : []),
    ...(!endsRun && contraband.length > 0 ? ['contraband' as const] : []),
  ];
  // A warning from before he had the deed doesn't stand for the deed's.
  const live = warnedAt !== null && nowMs - warnedAt.ms <= CLOCK_OUT_CONFIRM_MS &&
    (!deedInHand || warnedAt.reason === 'deed' || warnedAt.afterDeed === true);
  // A warning about a reason not in the list (-1) confirms nothing: start again from the first.
  const warnedIndex = live ? reasons.indexOf(warnedAt.reason) : -1;
  const tooSoon = live && warnedIndex >= 0 && nowMs - warnedAt.ms < CLOCK_OUT_CONFIRM_MIN_MS;
  const reason = reasons[tooSoon ? warnedIndex : warnedIndex + 1];
  if (reason === undefined) return { warning: null, warnedAt: null };
  const armed: ClockOutWarnedAt = tooSoon ? warnedAt
    : { reason, ms: nowMs, ...(deedInHand && reason !== 'deed' && { afterDeed: true as const }) };
  if (reason === 'deed') return { warning: DEED_CLOCK_OUT_WARNING, warnedAt: armed };
  if (reason === 'endsRun') {
    return {
      warning: `Clocking out below quota ends your run. ${quotaHint ? `${quotaHint} ` : ''}` +
        'Jobs and hidden finds still pay cash. Press [E] again to clock out.',
      warnedAt: armed,
    };
  }
  if (reason === 'contraband') {
    return { warning: contrabandClockOutWarning(contraband), warnedAt: armed };
  }
  const each = equipment.length > 1 ? ' each' : '';
  const warning =
    `Return the ${toolNames(equipment)} first, or lose ${dollars(MISSING_EQUIPMENT_FINE_CENTS)}${each} ` +
    'from your cash next shift. Press [E] on the manager again to clock out anyway.';
  return { warning, warnedAt: armed };
}

/** What a shakedown took back, or null when the player had nothing to lose. */
export function confiscationToast(
  lootCents: number,
  tickets: number,
  tools: readonly ToolId[],
  wallets = 0,
  contraband: { keys: number; penalty: boolean } = { keys: 0, penalty: false },
  counterfeits = 0,
): string | null {
  const parts: string[] = [];
  if (lootCents > 0 || tickets > 0) {
    parts.push(`Security confiscated your stolen loot: ${dollars(lootCents)} and ${tickets} Tickets returned.`);
  }
  if (wallets > 0) parts.push(`Security took ${wallets} lost ${wallets === 1 ? 'wallet' : 'wallets'}.`);
  if (tools.length > 0) parts.push(`Security took back your ${toolNames(tools)}.`);
  const { keys, penalty } = contraband;
  if (keys > 0) parts.push(`Security took ${keys} keycard${keys === 1 ? '' : 's'}.`);
  if (counterfeits > 0) parts.push(`Security took ${counterfeitCount(counterfeits)}.`);
  if (penalty) parts.push('Next shift: a guard on your tail.');
  return parts.length ? parts.join(' ') : null;
}

/** What Frank took as the shift began, or null when he took nothing. */
export function collectionsToast({ lastGarnishedCents, debtCents }: LoanSharkState): string | null {
  if (lastGarnishedCents <= 0) return null;
  return `Frank's Collections: -${dollars(lastGarnishedCents)} garnished from your cash, locker included! ` +
    `(Remaining debt: ${dollars(debtCents)})`;
}

/** The whole shakedown toast: why it started (a bust on a guard), then what was taken. */
export function shakedownToast(guardLift: boolean, confiscated: string | null): string | null {
  if (!guardLift) return confiscated;
  return confiscated ? `${GUARD_LIFT_BUSTED_TOAST} ${confiscated}` : GUARD_LIFT_BUSTED_TOAST;
}

/** The HUD objective line while a guard follows the player: all of a penalty shift (V3C2 §3.4), or after a catch (V5A A6). */
export const TAIL_OBJECTIVE_TEXT = 'A guard is tailing you this shift';

/** The same while the player carries the arcade's deed (V5D D5). */
export const DEED_OBJECTIVE_TEXT = 'Carry the deed out of the front entrance';

export interface HudObjective {
  text: string;
  bearingRad: number | null;
}

/** The HUD objective line: an escort's wins, else, in a shift, the deed's while it is carried, then the tail line while a guard follows (`tailed`). */
export function hudObjective(
  escortObjective: HudObjective | null,
  state: Pick<GameState, 'phase'>,
  tailed: boolean,
  deedInHand = false,
): HudObjective | null {
  if (escortObjective) return escortObjective;
  if (state.phase !== 'shift' || !(tailed || deedInHand)) return null;
  return { text: deedInHand ? DEED_OBJECTIVE_TEXT : TAIL_OBJECTIVE_TEXT, bearingRad: null };
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
