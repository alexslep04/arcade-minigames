import type * as THREE from 'three';
import type { XZ } from '../../src/world/crowd';
import type { DoorInteractableId, InteractableManager } from '../../src/world/interactables';

/**
 * A body can walk from one place to another if nothing fixed is in its way, and the leaf of no
 * door but those it may pass. The fixed part never changes, nor does a leaf that hangs as it was
 * built, so both are asked once and kept; only a leaf that has moved is asked anew. Guards want
 * to know the same walks frame after frame. rememberWalks.test.ts holds the answers against the
 * arcade's own.
 */

interface Walk {
  /** Nothing fixed is in the way. */
  clear?: boolean;
  /** The doors whose leaves are in the way as they were built, by their places in the list. */
  leaves?: readonly number[];
}

/** More of them, and they are all asked anew. */
const MOST_WALKS = 500_000;

/** The same for every arcade built in this file. */
const asBuilt = new Map<string, Walk>();
let building = '';

/** `interactables`, of an arcade just built, remembers its answers from now on. */
export function rememberWalks(interactables: InteractableManager): void {
  const own = interactables as unknown as {
    doorObjects: ReadonlyMap<DoorInteractableId, THREE.Object3D>;
    /** How each leaf hung when it last looked. */
    doorTransforms: WeakMap<THREE.Object3D, THREE.Matrix4>;
  };
  const doors = [...own.doorObjects].map(([id, pivot]) => ({ id, pivot, start: pivot.rotation.y, alone: new Map([[id, pivot]]) }));
  const canWalk = interactables.canWalk.bind(interactables);
  const blockingDoors = interactables.blockingDoors.bind(interactables);
  // Another building than the one before: nothing is known of it.
  const name = doors.map(({ id, start }) => `${id} ${start}`).join();
  if (name !== building) asBuilt.clear();
  building = name;
  let known = asBuilt;

  const walkOf = (from: XZ, to: XZ): Walk => {
    const key = `${from.x},${from.z},${from.floor ?? 0}>${to.x},${to.z},${to.floor ?? 0}`;
    let walk = known.get(key);
    if (!walk) {
      if (known.size >= MOST_WALKS) known.clear();
      known.set(key, walk = {});
    }
    return walk;
  };
  const leavesOf = (walk: Walk, from: XZ, to: XZ): readonly number[] => {
    if (walk.leaves) return walk.leaves;
    // The ones that have moved go back for a moment.
    const moved = doors.filter(({ pivot, start }) => pivot.rotation.y !== start).map(({ pivot }) => [pivot, pivot.rotation.y] as const);
    // It has to look at them again after that.
    const turn = (pivot: THREE.Object3D, angle: number) => { pivot.rotation.y = angle; own.doorTransforms.delete(pivot); };
    for (const { pivot, start } of doors) if (pivot.rotation.y !== start) turn(pivot, start);
    const ids = blockingDoors(from, to);
    for (const [pivot, angle] of moved) turn(pivot, angle);
    return walk.leaves = ids.map((id) => doors.findIndex((door) => door.id === id));
  };
  type Door = (typeof doors)[number];
  const isMoved = (door: Door) => door.pivot.rotation.y !== door.start;
  /** Asks the arcade for this one leaf alone: it knows where it last saw each leaf, and nobody else may move them behind its back. */
  const blocks = (door: Door, from: XZ, to: XZ): boolean => {
    const all = own.doorObjects;
    own.doorObjects = door.alone;
    try {
      return blockingDoors(from, to).length > 0;
    } finally {
      own.doorObjects = all;
    }
  };

  interactables.canWalk = (from, to, passDoor) => {
    const walk = walkOf(from, to);
    if (!(walk.clear ??= canWalk(from, to, () => true))) return false;
    if (leavesOf(walk, from, to).some((i) => !isMoved(doors[i]) && !passDoor?.(doors[i].id))) return false;
    return !doors.some((door) => isMoved(door) && !passDoor?.(door.id) && blocks(door, from, to));
  };
  interactables.blockingDoors = (from, to) => {
    const leaves = leavesOf(walkOf(from, to), from, to);
    return doors.filter((door, i) => (isMoved(door) ? blocks(door, from, to) : leaves.includes(i))).map(({ id }) => id);
  };

  // Whoever builds something into it, or takes something out, has an arcade of his own. Doors are only built with it.
  for (const change of ['register', 'unregister', 'registerOccluder', 'unregisterOccluder', 'registerFence'] as const) {
    const make = (interactables[change] as (...args: unknown[]) => void).bind(interactables);
    (interactables as unknown as Record<string, unknown>)[change] = (...args: unknown[]) => {
      make(...args);
      known = new Map();
    };
  }
}
