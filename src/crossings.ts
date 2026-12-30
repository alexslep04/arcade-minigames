/**
 * V7 A3: the player's side of the goods lift and of the vent: what he can do, what he is told, and
 * where he is at every instant. The rules are in `world/goodsLift.ts` and `world/vent.ts`.
 */
import { HoldToAct, escortBlockedToast } from './stealthFlow';
import type { HeldItem } from './sim/types';
import { flatDistance, floorOf, type FloorId, type Place, type XZ } from './world/floors';
import { trolleyInDoor } from './world/rollingCrate';
import { freePlace, type FreeFloor } from './world/freePlace';
import {
  LIFT_NOISE_M,
  sawHimGo,
  guardsWhoHear,
  guardsWhoSaw,
  inCar,
  inLiftDoorway,
  liftLanding,
  liftLandings,
  type GoodsLift,
  type LiftButtonId,
  type LiftEvent,
  type LiftGuard,
  type LiftHearer,
  type LiftSpec,
  type Walk,
} from './world/goodsLift';
import {
  VENT_HOLD_SECONDS,
  VentCrawl,
  guardsForVent,
  otherVentEnd,
  ventEnd,
  ventStand,
  type VentEnd,
  type VentEnds,
} from './world/vent';

export const NO_POWER = 'No power';
export const STAND_CLEAR = 'Stand clear of the doors';
export const VENT_PROMPT = 'Hold [E] Crawl into the Vent';
export const VENT_REFUSAL = 'Your hands are full';

/** What goes through the vent in a pocket, besides every tool but the mop. */
const POCKET_ITEMS: ReadonlySet<HeldItem['kind']> = new Set(['soap', 'ticket_roll']);
/** What is too big for the vent. */
export const isTooBigForVent = (item: HeldItem | null): boolean =>
  item !== null && (item.kind === 'tool' ? item.tool === 'mop' : !POCKET_ITEMS.has(item.kind));

const TOAST_MS = 2500;

export interface CrossingGuards {
  /** All but an escort and the one at the monitors, who stay where they are. */
  near(): readonly LiftGuard[];
  walk: Walk;
  /** What `work` asks of the building twice is looked at once. */
  remembering(work: () => void): void;
  /** He drops what he does, runs there and looks round, facing `yaw` first. */
  send(id: string, to: XZ & { readonly yaw: number }): void;
}

export interface CrossingPrompt { readonly prompt: string; readonly actionable: boolean }

/** The floor each button is on. */
const BUTTON_FLOOR: Readonly<Record<LiftButtonId, FloorId>> = {
  lift_call_middle: 0, lift_call_basement: -1, lift_down: 0, lift_up: -1,
};
const isCall = (id: LiftButtonId): boolean => id === 'lift_call_middle' || id === 'lift_call_basement';

export interface LiftDeps {
  player: {
    /** Where he stands, or what he hides in. */
    place(): XZ;
    /** To the same spot of that floor, a storey up or down, his speed and his look as they are. */
    shift(floor: FloorId): void;
    /** On his feet there. */
    putOut(at: XZ): void;
  };
  /** Everybody's but his. */
  bodies(): readonly XZ[];
  trolley?(): XZ;
  floor: FreeFloor;
  powerOut(): boolean;
  escorted(): boolean;
  guards: CrossingGuards;
  toast(message: string, durationMs?: number): void;
  /** Loudness in [0, 1]. The motor's comes every frame, 0 while it stands. */
  sound: {
    playLiftButton(): void; playLiftDoors(loudness: number): void; playLiftBell(loudness: number): void;
    updateLiftMotor(loudness: number): void; playWrong(): void;
  };
  /** The model, its doors a wall or none included: before anybody else moves or looks this frame. */
  looks: { show(lift: GoodsLift, inside: boolean, powerOut: boolean): void };
}

/** The player and the goods lift. He walks about in the car as anywhere, and needs no mode of his own. */
export class LiftRider {
  private loudness = 0;
  /** Who may have heard the car leave, asked a frame after: each search of the building is dear. */
  private hearers: { to: FloorId; others: readonly LiftHearer[] } | null = null;

  constructor(private readonly lift: GoodsLift, private readonly spec: LiftSpec, private readonly deps: LiftDeps) {}

  private readonly trolleyWitnesses = new Set<string>();

  /** Loading can outlast the two-second sighting window. Keep the witnesses until he leaves. */
  watchTrolley(inside: boolean): void {
    this.trolleyWitnesses.clear();
    if (inside) for (const guard of this.deps.guards.near()) {
      if (sawHimGo(guard)) this.trolleyWitnesses.add(guard.id);
    }
  }

  /** He is in the car, whatever it does. */
  aboard(): boolean {
    const at = this.deps.player.place();
    return floorOf(at) === this.lift.floor && inCar(this.spec, at);
  }

  /** Null for none: he is on his way, or aims at the button in the car from outside it. */
  prompt(id: LiftButtonId): CrossingPrompt | null {
    const { lift } = this;
    const no = (prompt: string) => ({ prompt, actionable: false });
    const floor = BUTTON_FLOOR[id];
    if (!isCall(id) && !(lift.floor === floor && this.aboard())) return null;
    if (lift.loading) return no('The lift is in use');
    if (lift.destination === null) {
      if (this.deps.powerOut()) return no(NO_POWER);
      if (!isCall(id)) return { prompt: floor === 0 ? '[E] Go Down' : '[E] Go Up', actionable: true };
      return lift.floor === floor ? no('The lift is here') : { prompt: '[E] Call the Lift', actionable: true };
    }
    if (isCall(id)) return no(lift.destination === floor ? 'The lift is coming' : 'The lift is in use');
    return lift.phase === 'open' && !this.doorwayClear() ? no(STAND_CLEAR) : null;
  }

  /** A fresh press of Interact on it. False, saying why, if nothing comes of it. */
  press(id: LiftButtonId): boolean {
    const { lift, deps } = this;
    const prompt = this.prompt(id);
    if (!prompt) return false;
    if (deps.escorted()) {
      this.refuse(escortBlockedToast());
      return false;
    }
    if (!prompt.actionable || !(isCall(id) ? lift.call(BUTTON_FLOOR[id]) : lift.ride())) {
      this.refuse(prompt.actionable ? NO_POWER : prompt.prompt);
      return false;
    }
    deps.sound.playLiftButton();
    this.askToStandClear();
    return true;
  }

  /**
   * Every frame, after he has moved and before the guards and the picture: 0 while time stands
   * still, or while he is in it and the guards do. Returns what the lift did, for others who ride.
   */
  step(dt: number): LiftEvent | null {
    const { lift, deps } = this;
    const powerOut = deps.powerOut();
    // Before the car changes floors under him.
    const aboard = this.aboard();
    // Caught before the doors shut, he is not carried off from the guard.
    if (aboard && deps.escorted()) lift.callOff();
    const event = lift.step(dt, { powerOut, doorwayClear: this.doorwayClear() });
    if (dt > 0) this.callHearers();
    if (event === 'departed') this.callGuards(aboard);
    if (event === 'halfway' && aboard) deps.player.shift(lift.floor);
    this.listen(event, aboard);
    if (event === 'reopening') this.askToStandClear();
    if (event === 'cancelled' && aboard) this.refuse(NO_POWER);
    deps.looks.show(lift, aboard, powerOut);
    return event;
  }

  /** The bell, a new shift or a restart: the lift as it began, and nobody left behind its shut doors. */
  reset(): void {
    const { lift, spec, deps } = this;
    this.trolleyWitnesses.clear();
    lift.reset();
    this.hearers = null;
    this.loudness = 0;
    deps.sound.updateLiftMotor(0);
    const at = deps.player.place();
    const floor = floorOf(at);
    // The doors first: free floor is looked for as they stand now.
    deps.looks.show(lift, this.aboard(), deps.powerOut());
    // In the doorway the shut door would be right on him.
    if (lift.doorShut(floor) && (inCar(spec, at) || inLiftDoorway(spec, at))) {
      deps.player.putOut(freePlace(liftLandings(spec, floor), deps.floor));
    }
  }

  private inDoorway(p: XZ): boolean {
    return floorOf(p) === this.lift.floor && inLiftDoorway(this.spec, p);
  }

  private doorwayClear(): boolean {
    const box = this.deps.trolley?.();
    if (box && floorOf(box) === this.lift.floor && trolleyInDoor(box)) return false;
    return !this.inDoorway(this.deps.player.place()) && !this.deps.bodies().some((p) => this.inDoorway(p));
  }

  /** Only he is told, and only when it is he. */
  private askToStandClear(): void {
    if (this.inDoorway(this.deps.player.place())) this.deps.toast(STAND_CLEAR, TOAST_MS);
  }

  private refuse(why: string): void {
    this.deps.sound.playWrong();
    this.deps.toast(why, TOAST_MS);
  }

  /** The car leaves: who saw him go in it runs at once, and who only hears it a frame later. */
  private callGuards(aboard: boolean): void {
    const { lift, spec, deps: { guards } } = this;
    const near = guards.near().map(guard => {
      if (!aboard) return { ...guard, sinceSeen: null };
      return lift.loading && this.trolleyWitnesses.has(guard.id)
        ? { ...guard, after: true, sinceSeen: 0 } : guard;
    });
    if (aboard) this.trolleyWitnesses.clear();
    const to = lift.destination ?? lift.floor;
    const end = liftLanding(spec, to);
    guards.remembering(() => {
      const { sent, others } = guardsWhoSaw(near, end, guards.walk);
      for (const { id } of sent) guards.send(id, end);
      this.hearers = others.length ? { to, others } : null;
    });
  }

  /** Those who stood in hearing as it left, but for whoever has him in sight by now, leads him off or watches the monitors. */
  private callHearers(): void {
    const { hearers, spec, deps: { guards } } = this;
    if (!hearers) return;
    this.hearers = null;
    const free = new Set(guards.near().filter(({ pursuing }) => !pursuing).map(({ id }) => id));
    const ends = { 0: liftLanding(spec, 0), [-1]: liftLanding(spec, -1) };
    const others = hearers.others.filter(({ guard }) => free.has(guard.id));
    guards.remembering(() => {
      for (const errand of guardsWhoHear(others, { to: hearers.to, ends }, guards.walk)) guards.send(errand.id, ends[errand.to]);
    });
  }

  private listen(event: LiftEvent | null, aboard: boolean): void {
    const { lift, deps: { sound } } = this;
    const moving = lift.phase === 'moving';
    if (event !== null || moving) this.loudness = this.loudnessHere(aboard);
    sound.updateLiftMotor(moving ? this.loudness : 0);
    if (event === 'arrived') sound.playLiftBell(this.loudness);
    if (event === 'closing' || event === 'reopening' || event === 'arrived') sound.playLiftDoors(this.loudness);
  }

  /** From the end on his floor, in a straight line: the way on foot is too dear to ask for a sound. */
  private loudnessHere(aboard: boolean): number {
    if (aboard) return 1;
    const at = this.deps.player.place();
    return Math.max(0, 1 - flatDistance(liftLanding(this.spec, floorOf(at)), at) / LIFT_NOISE_M);
  }
}

/** Modes he stays in the vent for. */
const INSIDE_MODES: ReadonlySet<string> = new Set(['crawling', 'pause']);

export interface VentDeps {
  ends: VentEnds;
  player: {
    /** On his feet there, his look as it is. */
    putAt(at: XZ): void;
    /** He looks that way, level: 0 is +Z. */
    face(yaw: number): void;
  };
  floor: FreeFloor;
  /** Something too big for it in hand (`isTooBigForVent`). */
  handsFull(): boolean;
  escorted(): boolean;
  guards: CrossingGuards;
  /** He is in: the mode is `crawling`. */
  onIn(): void;
  /** He is out, by himself or by `forceOut`: back to walking. Not called when a change of mode got him out. */
  onOut(): void;
  toast(message: string, durationMs?: number): void;
  /** Each knock of his crawl by itself, so that they stop when he does. */
  sound: { playVentKnock(count: number): void; playWrong(): void };
}

/** The player and the vent. */
export class VentCrawler {
  private readonly hold = new HoldToAct(VENT_HOLD_SECONDS);
  /** This press has been told why not. */
  private refused = false;
  private crawl: VentCrawl | null = null;
  /** Where he was put down last. */
  private place: Place | null = null;

  constructor(private readonly deps: VentDeps) {}

  /** How full the hold to get in is, 0 to 1. */
  get progress(): number {
    return this.hold.progress;
  }

  get crawling(): boolean {
    return this.crawl !== null;
  }

  /** How dark the screen is, 0 to 1. */
  get darkness(): number {
    return this.crawl?.darkness ?? 0;
  }

  /** Nobody sees him, and he has no body. */
  playerHidden(): boolean {
    return this.crawling;
  }

  /** Null for anything but a grille. */
  prompt(id: string): CrossingPrompt | null {
    if (!ventEnd(this.deps.ends, id)) return null;
    const refusal = this.refusal();
    return refusal === null ? { prompt: VENT_PROMPT, actionable: true } : { prompt: refusal, actionable: false };
  }

  private refusal(): string | null {
    if (this.deps.escorted()) return escortBlockedToast();
    return this.deps.handsFull() ? VENT_REFUSAL : null;
  }

  /**
   * Call every frame with the real state of the Interact key, in the vent too, and what he aims
   * at, null when he can't act on it: a press that did something does nothing more until it ends.
   */
  updateHold(dt: number, held: boolean, hitId: string | null): void {
    if (!held) this.refused = false;
    const end = this.crawl ? null : ventEnd(this.deps.ends, hitId);
    const refusal = held && end && !this.refused ? this.refusal() : null;
    if (refusal !== null) {
      this.refused = true;
      this.hold.cancel();
      this.deps.sound.playWrong();
      this.deps.toast(refusal, TOAST_MS);
    }
    if (this.hold.update(dt, held, end?.id ?? null) && end) this.enter(end);
  }

  private enter(from: VentEnd): void {
    const { ends, guards, onIn } = this.deps;
    const to = otherVentEnd(ends, from);
    this.crawl = new VentCrawl(from, to);
    const wait = { ...ventStand(to)[0], yaw: to.yaw + Math.PI };
    for (const { id } of guardsForVent(guards.near(), from, ends, guards.walk)) guards.send(id, wait);
    // He stays where he stood till the screen is dark.
    onIn();
  }

  /** Every frame the guards move in, after they have: not at all while Pause stops them. */
  step(dt: number): void {
    const { crawl } = this;
    if (!crawl) return;
    const { knocks } = crawl;
    const event = crawl.step(dt);
    if (crawl.knocks > knocks) this.deps.sound.playVentKnock(crawl.knocks);
    if (!event) return;
    if (event !== 'out') {
      // At `light` once more: whoever has come there meanwhile, he comes out beside.
      this.stand(crawl.at);
      if (event === 'halfway') this.deps.player.face(crawl.at.yaw);
      return;
    }
    this.crawl = null;
    // Seen now, he moves only if somebody has just come to his very place.
    const { place, deps: { floor } } = this;
    if (place && !(floor.isOpen(place) && floor.isClear(place))) this.stand(crawl.at);
    this.deps.onOut();
  }

  /** Out at once, at the end he counts as at: a restart, or anything else that can't wait. */
  forceOut(): void {
    if (this.getOut()) this.deps.onOut();
  }

  /** Call with every change of mode, before it: any but crawling and Pause gets him out. */
  enterMode(mode: string): void {
    if (mode !== 'walking') this.hold.cancel();
    if (!INSIDE_MODES.has(mode)) this.getOut();
  }

  /** On his feet before the grille, looking into the room. False if he wasn't in it. */
  private getOut(): boolean {
    if (!this.crawl) return false;
    const { at } = this.crawl;
    this.crawl = null;
    // The press that got him in, still down, starts no new hold.
    this.hold.cancel();
    this.stand(at);
    this.deps.player.face(at.yaw);
    return true;
  }

  private stand(end: VentEnd): void {
    this.place = freePlace(ventStand(end), this.deps.floor);
    this.deps.player.putAt(this.place);
  }
}
