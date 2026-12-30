import * as THREE from 'three';
import { createInitialState } from '../../src/sim/engine';
import type { CrowdContext, XZ } from '../../src/world/crowd';
import { EYE_HEIGHT_M, groundY, placeOf } from '../../src/world/floors';
import { BASEMENT_GUARD_ID, type SecurityGuardManager } from '../../src/world/securityGuards';
import { DT, HIDDEN, guardArcade } from './guardArcade';

/** The basement's guard in the real arcade, with the others at their own work or out of the way. */

export const BASEMENT_GUARD = BASEMENT_GUARD_ID;
export const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
export const eyeOf = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + EYE_HEIGHT_M, p.z);
export type Agent = ReturnType<SecurityGuardManager['getAgents']>[number];

/** Everybody where a shift puts him. With `alone` only the basement's guard is left. */
export async function beatArcade({ alone = false, shift = 1 } = {}) {
  const arcade = await guardArcade({ x: 0, z: 0 });
  const { guards, world, interactables } = arcade;
  const state = createInitialState(() => .5);
  const restart = (n = shift) => {
    guards.reset(n);
    if (alone) {
      const all = guards.getAgents() as unknown as Agent[];
      all.splice(0, all.length, ...all.filter((g) => g.id === BASEMENT_GUARD));
    }
  };
  restart();
  const him = () => guards.getAgents().find((g) => g.id === BASEMENT_GUARD)!;
  /** One frame; whatever anybody does, he walks where a body fits. Whoever is off the map is left out of that. */
  const step = (player: THREE.Vector3 = HIDDEN, wanted = false, holders: XZ[] = [], crowd?: CrowdContext, dt = DT) => {
    const from = guards.getAgents().map((g) => placeOf(g));
    guards.update(dt, player, wanted, crowd);
    guards.getAgents().forEach((g, i) => {
      if (Math.abs(g.x) < 100 && !interactables.canWalk(from[i], g)) throw new Error(`${g.id} walks through something at ${g.x}, ${g.z}`);
    });
    world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [...guards.getAgents(), ...holders], dt);
    world.update(dt, state);
  };
  return { ...arcade, him, step, restart };
}
