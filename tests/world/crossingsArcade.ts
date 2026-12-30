import * as THREE from 'three';
import { vi } from 'vitest';
import { Crossings } from '../../src/crossingPorts';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { EYE_HEIGHT_M, groundY, placeOf, placeOfFeet, type XZ } from '../../src/world/floors';
import type { LiftEvent } from '../../src/world/goodsLift';
import { PhysicsWorld } from '../../src/world/physics';
import { isInLiftCar } from '../../src/world/storageLayout';
import { realPhysics } from './buildArcade';
import { DT, guardArcade, parkOthers } from './guardArcade';

/** The goods lift and the vent as main.ts wires them: the real arcade, guards, stairs and movement of the player. */
export async function crossingsArcade() {
  let crossings!: Crossings;
  const hidden = () => crossings.vent.playerHidden();
  const arcade = await guardArcade({ x: 0, z: 0 }, { keepsOut: isInLiftCar, playerHidden: hidden });
  const { guards, guard, caught } = arcade;
  const real = await realPhysics(arcade.staticBoxes);
  // The world keeps its own list of the solids; everything about the player is the real one.
  const stub = arcade.physics as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(PhysicsWorld.prototype)) {
    if (['constructor', 'addStaticBox', 'getStaticBoxes', 'setColliderEnabled'].includes(name)) continue;
    const own = Object.getOwnPropertyDescriptor(PhysicsWorld.prototype, name)!.value as unknown;
    if (typeof own === 'function') stub[name] = own.bind(real.physics);
  }
  arcade.physics.setColliderEnabled.mockImplementation((collider: { id: number }, on: boolean) => real.setDoorCollider({ collider }, on));
  const keys = new Set<string>();
  const { world } = arcade;
  const player = Object.assign(world as object, {
    keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
    grounded: true, verticalVelocity: 0, desiredDelta: new THREE.Vector3(),
  }) as unknown as { yaw: number; stamina: { value: number }; updateMovement(dt: number): void };

  const sounds = {
    playLiftButton: vi.fn(), playLiftDoors: vi.fn(), playLiftBell: vi.fn(), updateLiftMotor: vi.fn(), playVentKnock: vi.fn(), playWrong: vi.fn(),
  };
  const toast = vi.fn();
  const t = {
    mode: 'walking',
    escorted: false,
    alarmed: false,
    state: null as unknown as GameState,
    bodies: [] as XZ[],
    events: [] as LiftEvent[],
  };
  const setMode = (mode: string) => { crossings.vent.enterMode(mode); t.mode = mode; };
  const here = () => placeOfFeet(real.physics.getPlayerPosition());
  const eye = () => { const { x, y, z } = real.physics.getPlayerPosition(); return new THREE.Vector3(x, y + EYE_HEIGHT_M, z); };
  const put = (at: XZ) => { world.standPlayer({ x: at.x, y: groundY(at), z: at.z }); };

  /** A shift's start, with one guard at `from`, facing `to`, and the others far off. */
  const begin = (from: XZ = { x: 500, z: 500 }, to: XZ = { x: 0, z: 0 }) => {
    Object.assign(t, { mode: 'walking', escorted: false, alarmed: false, bodies: [], events: [] });
    t.state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    crossings = new Crossings({
      world: () => world, guards: () => guards, getState: () => t.state, bodies: () => [...guards.getAgents(), ...t.bodies],
      escorted: () => t.escorted, alarmed: () => t.alarmed,
      onIn: () => setMode('crawling'), onOut: () => { if (t.mode === 'crawling') setMode('walking'); },
      toast, sound: sounds,
    });
    guards.reset(1);
    parkOthers(guards);
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    Object.assign(guard, placeOf(from), { yaw: Math.atan2(to.x - from.x, to.z - from.z) });
    world.closeStaffDoors();
    for (const mock of [caught, toast, ...Object.values(sounds)]) mock.mockClear();
    crossings.stepLift(0, true, true);
  };
  /** One frame as main.ts has it; `at`: the interactable he holds E on. */
  const frame = (wanted = true, walkTo: XZ | null = null, at: string | null = null) => {
    keys.clear();
    if (t.mode === 'walking') {
      if (walkTo) {
        const p = here();
        player.yaw = Math.atan2(p.x - walkTo.x, p.z - walkTo.z);
        keys.add('KeyW');
      }
      player.stamina.value = 1;
      player.updateMovement(DT);
    }
    // As in a minigame's window: the shift goes on, and the guards don't.
    const live = t.mode !== 'pause' && t.mode !== 'minigame';
    const event = crossings.stepLift(DT, live, t.mode !== 'pause');
    if (event) t.events.push(event);
    if (live) {
      arcade.step(eye(), wanted);
      if (t.mode === 'crawling') crossings.vent.step(DT);
    }
    crossings.vent.updateHold(DT, at !== null, t.mode === 'walking' ? at : null);
    if (caught.mock.calls.length) t.escorted = true;
    return event;
  };
  /** Frames till `done`; the seconds it took, Infinity if it isn't within `limit`. */
  const until = (done: () => boolean, limit: number, ...how: Parameters<typeof frame>) => {
    for (let s = 0; s < limit; s += DT) {
      frame(...how);
      if (done()) return s + DT;
    }
    return Infinity;
  };
  begin();
  return {
    ...arcade, player, t, begin, frame, until, here, eye, put, setMode, sounds, toast,
    get crossings() { return crossings; },
    dispose: () => real.physics.dispose(),
  };
}
