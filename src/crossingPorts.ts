/**
 * V7 A3: the goods lift and the vent in the game: what `crossings.ts` asks of the world, the guards
 * and the state. main.ts makes one, and steps it.
 */
import type { SoundManager } from './audio/sfx';
import { LiftRider, VentCrawler, isTooBigForVent, type CrossingGuards, type CrossingPrompt } from './crossings';
import { LOCAL_PLAYER_ID } from './sim/config';
import { heldItem } from './sim/equipment';
import { isPowerOut } from './sim/power';
import type { GameState } from './sim/types';
import { distanceOnFloor, groundY, type XZ } from './world/floors';
import type { FreeFloor } from './world/freePlace';
import { GoodsLift, LIFT_DOOR_SECONDS, LIFT_RIDE_SECONDS, type LiftButtonId, type LiftEvent } from './world/goodsLift';
import { GUARD_SEARCH_SECONDS } from './world/guardSearch';
import { isLiftButtonId } from './world/interactables';
import type { ArcadeWorld } from './world/scene';
import type { SecurityGuardManager } from './world/securityGuards';
import { RollingCrate } from './world/rollingCrate';
import { LIFT, VENT_ENDS } from './world/storageLayout';
import type { VentId } from './world/vent';

/** Nobody closer than this to where the player is put down: their body and his. */
const STAND_CLEAR_M = 0.7;
/** A guard at an end waits there as long as the lift takes, and a search more. */
export const CROSSING_WAIT_SECONDS = LIFT_RIDE_SECONDS + LIFT_DOOR_SECONDS + GUARD_SEARCH_SECONDS;

type CrossingWorld = Pick<ArcadeWorld, 'getPlayerPlace' | 'standPlayer' | 'shiftPlayer' | 'facePlayer' | 'isOpenFloor' | 'showLift'>;

export interface CrossingPorts {
  /** Null while the game loads: nothing is asked of them before. */
  world(): CrossingWorld | null;
  guards(): Pick<SecurityGuardManager, 'near' | 'pathDistance' | 'send' | 'remembering'> | null;
  getState(): GameState;
  /** Everybody's but the player's. */
  bodies(): readonly XZ[];
  escorted(): boolean;
  /** The trespass alarm is on, so every guard is after him. */
  alarmed(): boolean;
  /** He is in the vent, and out of it by himself. */
  onIn(): void;
  onOut(): void;
  toast(message: string, durationMs?: number): void;
  sound: Pick<SoundManager, 'playLiftButton' | 'playLiftDoors' | 'playLiftBell' | 'updateLiftMotor' | 'playVentKnock' | 'playWrong'>;
}

export class Crossings {
  readonly lift = new GoodsLift();
  readonly trolley = new RollingCrate(this.lift);
  readonly rider: LiftRider;
  readonly vent: VentCrawler;
  /** Where the player can be put down now. The crates ask it too. */
  readonly floor: FreeFloor;
  /** Time goes on for the lift, so its motor is heard. */
  private running = false;

  constructor(private readonly ports: CrossingPorts) {
    const { sound, toast, escorted } = ports;
    const world = () => ports.world()!;
    const putDown = (at: XZ) => world().standPlayer({ x: at.x, y: groundY(at), z: at.z });
    this.floor = {
      isOpen: (p) => world().isOpenFloor(p),
      isClear: (p) => ports.bodies().every((body) => distanceOnFloor(body, p) >= STAND_CLEAR_M),
    };
    const guards: CrossingGuards = {
      near: () => (ports.guards()?.near() ?? []).map((guard) => ({ ...guard, after: guard.after || ports.alarmed() })),
      walk: (from, to) => ports.guards()?.pathDistance(from, to) ?? Infinity,
      remembering: (work) => { ports.guards()?.remembering(work); },
      send: (id, to) => { ports.guards()?.send(id, to, CROSSING_WAIT_SECONDS); },
    };
    this.rider = new LiftRider(this.lift, LIFT, {
      player: { place: () => world().getPlayerPlace(), shift: (floor) => world().shiftPlayer(floor), putOut: putDown },
      bodies: () => [...ports.bodies(), this.trolley.crate],
      trolley: () => this.trolley.crate,
      floor: this.floor,
      powerOut: () => isPowerOut(ports.getState()),
      escorted,
      guards,
      toast,
      sound: {
        playLiftButton: () => sound.playLiftButton(),
        playLiftDoors: (loudness) => sound.playLiftDoors(loudness),
        playLiftBell: (loudness) => sound.playLiftBell(loudness),
        updateLiftMotor: (loudness) => sound.updateLiftMotor(this.running ? loudness : 0),
        playWrong: () => sound.playWrong(),
      },
      looks: { show: (lift, inside, powerOut) => world().showLift(lift, inside, powerOut) },
    });
    this.vent = new VentCrawler({
      ends: VENT_ENDS,
      player: { putAt: putDown, face: (yaw) => world().facePlayer(yaw) },
      floor: this.floor,
      handsFull: () => isTooBigForVent(heldItem(ports.getState(), LOCAL_PLAYER_ID)),
      escorted,
      guards,
      onIn: ports.onIn,
      onOut: ports.onOut,
      toast,
      sound,
    });
  }

  prompt(id: LiftButtonId | VentId): CrossingPrompt | null {
    return isLiftButtonId(id) ? this.rider.prompt(id) : this.vent.prompt(id);
  }

  /**
   * The lift's frame, after the player has moved and before the guards. With him in it, it goes
   * only while the guards do (`guardsLive`), or a window would carry him off past them; without
   * him, all through the shift (`shiftLive`).
   */
  stepLift(dt: number, guardsLive: boolean, shiftLive: boolean): LiftEvent | null {
    this.running = dt > 0 && (this.rider.aboard() ? guardsLive : shiftLive);
    return this.rider.step(this.running ? dt : 0);
  }

  /** The bell or a restart: he is out of the vent and of the shut car, and the lift stands upstairs. */
  reset(): void {
    if (!this.ports.world()) return;
    this.vent.forceOut();
    this.rider.reset();
    this.trolley.reset();
  }
}
