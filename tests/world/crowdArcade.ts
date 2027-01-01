import * as THREE from 'three';
import { vi } from 'vitest';
import { BODY_MAX_Y, BODY_MIN_Y, type CrowdBody, type PlayerMoveSample, type XZ } from '../../src/world/crowd';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { FLOOR_Y, placeOfFeet, type FloorId } from '../../src/world/floors';
import { CASINO_COUCH_SEATS } from '../../src/world/casinoFurnishing';
import { SeatOccupancy, type CasinoSeatSpot } from '../../src/world/casinoSeats';
import { NpcManager, type NpcAgentState, type NpcRestroomContext } from '../../src/world/npcs';
import type { AgentBody, PhysicsWorld, StaticBoxRecord } from '../../src/world/physics';
import { StallOccupancy } from '../../src/world/restroomTraffic';
import {
  createCustomerNavigationGraph, createGuardNavigationGraph, isGuardOpenableDoor, type ArcadeWorld, type CabinetAnchor,
} from '../../src/world/scene';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { createInitialState } from '../../src/sim/engine';
import { buildArcade, realPhysics } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { rememberWalks } from './rememberWalks';

/** The crowd in the real arcade, frame by frame, for the tests of more than one file. */

export const DT = 0.05;
export const NOBODY: ReadonlySet<string> = new Set();
export const frames = (seconds: number) => Math.round(seconds / DT);

/** Every physics world of the test that runs. Call `freeWorlds` after each. */
export const worlds: PhysicsWorld[] = [];
export function freeWorlds(): void {
  for (const world of worlds.splice(0)) world.dispose();
}

export const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const nodes = createCustomerNavigationGraph();

/**
 * The arcade with its colliders and doors live, 30 customers, and the frame as main.ts runs it.
 * With `shift`, that shift's guards and the tail are on duty too.
 */
export async function openArcade(seed: number, shift?: number) {
  const mockDoc = createMock2dDocument();
  const { world, staticBoxes, populated, interactables } = await buildArcade();
  rememberWalks(interactables);
  const { physics, setDoorCollider } = await realPhysics(staticBoxes);
  worlds.push(physics);
  const built = (world as unknown as { physics: { getStaticBoxes(): unknown } }).physics;
  Object.assign(world, {
    physics: {
      getStaticBoxes: built.getStaticBoxes,
      setColliderEnabled: (collider: { id: number }, on: boolean) => setDoorCollider({ collider }, on),
      getPlayerPosition: () => physics.getPlayerPosition(),
      addAgentBody: () => physics.addAgentBody(),
      setAgentBody: (...args: Parameters<PhysicsWorld['setAgentBody']>) => physics.setAgentBody(...args),
      removeAgentBody: (agent: AgentBody) => physics.removeAgentBody(agent),
      stepAgents: () => physics.stepAgents(),
    },
  });
  const { cabinetAnchors, casinoSeatSpots, barSeatSpots } = populated as unknown as {
    cabinetAnchors: CabinetAnchor[]; casinoSeatSpots: CasinoSeatSpot[]; barSeatSpots: CasinoSeatSpot[];
  };
  const rng = vi.fn(seeded(seed));
  const customers = await NpcManager.create(
    new THREE.Scene(), new AssetRegistry(), nodes, cabinetAnchors, null, rng);
  const onCatch = vi.fn<(id: string) => void>();
  const guards = shift === undefined ? null : await SecurityGuardManager.create(
    new THREE.Scene(), new AssetRegistry(), createGuardNavigationGraph(), interactables, onCatch, undefined, {
      canOpen: isGuardOpenableDoor,
      isOpen: (id) => world.isDoorOpen(id),
      open: (id) => { world.openDoorForGuard(id); },
      inDoorway: (p) => world.isInDoorway(p),
    }, seeded(seed + 1));
  guards?.setSecurityDesk(SECURITY_DESK_SEAT);
  guards?.reset(shift!, { tail: true });
  // The mock canvases record every draw call, and nobody looks at the screens.
  clearCabinetScreenUpdaters();
  clearLiveScreenTextures();
  mockDoc.restore();
  const restroom: NpcRestroomContext = {
    occupancy: new StallOccupancy(),
    canCloseStall: () => true,
    setStallDoor: (id, open, locked) => world.setStallDoorState(id, open, locked),
    isStallDoorOpen: (id) => world.isDoorOpen(id),
    stallDoorCenter: (id) => world.getStallDoorCenter(id),
  };
  const casino = { occupancy: new SeatOccupancy(), spots: [...casinoSeatSpots, ...barSeatSpots, ...CASINO_COUCH_SEATS] };
  const people = world.createPeople();
  physics.setPlayerPosition(0, 0, -21); // out of the way
  /** One frame; the player then tries to walk by `step`. */
  let move: PlayerMoveSample | null = null;
  const state = createInitialState(() => 0.5);
  const tick = (step: XZ | null = null, staff: readonly CrowdBody[] = guards?.getBodies(true) ?? [], wanted = false) => {
    const at = physics.getPlayerPosition();
    world.updateOuterDoorTraffic(customers.getAgents(), placeOfFeet(at), guards?.getAgents() ?? staff, DT);
    const ctx = people.beginFrame(DT, [...customers.getBodies(), ...staff], placeOfFeet(at), move);
    customers.update(DT, null, restroom, casino, ctx);
    const bodies = customers.getBodies();
    const escort = guards?.getEscortGuard();
    people.syncBodies([...bodies, ...staff], placeOfFeet(at), escort ? new Set([escort.id]) : NOBODY);
    move = null;
    if (step) {
      const to = physics.movePlayer(new THREE.Vector3(step.x, 0, step.z));
      move = { desired: step, moved: { x: to.x - at.x, z: to.z - at.z } };
    }
    if (guards) {
      world.update(DT, state);
      const { x, z } = physics.getPlayerPosition();
      guards.update(DT, new THREE.Vector3(x, 1.65, z), wanted, ctx);
    }
    return { ctx, bodies };
  };
  return {
    world, physics, people, customers, interactables, casino, rng, tick, guards: guards!, onCatch,
    close: () => {
      guards?.dispose();
      people.dispose();
      customers.dispose();
    },
  };
}

/** What `getStaticFloor` is made of. */
export function solidBoxes(world: ArcadeWorld, onFloor: FloorId = 0): StaticBoxRecord[] {
  const ground = FLOOR_Y[onFloor];
  const { physics, doors } = world as unknown as {
    physics: { getStaticBoxes(): StaticBoxRecord[] }; doors: Map<string, { collider: unknown }>;
  };
  const leaves = new Set([...doors.values()].map((door) => door.collider));
  return physics.getStaticBoxes().filter((b) =>
    !leaves.has(b.collider) && b.y + b.hy > ground + BODY_MIN_Y && b.y - b.hy < ground + BODY_MAX_Y);
}

/** Customers walking the given legs; the rest stand idle outside the arcade. */
export function stage(customers: NpcManager, legs: readonly (readonly [XZ, XZ])[]): void {
  (customers.getAgents() as NpcAgentState[]).forEach((npc, i) => {
    const leg = legs[i];
    Object.assign(npc, { path: [], targetSlotId: null, targetMachineId: null, targetStallId: null, targetSeatId: null });
    Object.assign(npc, leg
      ? { activity: 'roaming', x: leg[0].x, z: leg[0].z, targetX: leg[1].x, targetZ: leg[1].z }
      : { activity: 'lounging', stateTimer: Infinity, x: 100 + i * 5, z: 100 });
  });
  customers.resetSteering();
}
