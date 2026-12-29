import * as THREE from 'three';
import type { XZ } from './crowd';
import { STAIRS, floorAtY, stairAt, type FloorId, type StairSpec } from './floors';

/**
 * V7: which floors are drawn. Everything of a floor hangs in that floor's group, in world
 * coordinates; a hidden group is not drawn, but rays still meet what is in it, so sight, aim
 * and steps are the same wherever the player is. No light may stay in a group: hiding one would
 * change the number of lights and recompile every shader (the LightPool takes them out).
 */

export const FLOOR_IDS: readonly FloorId[] = [0, -1];

const STAIRS_GROUP = 'stairs';

function namedGroup(scene: THREE.Object3D, name: string): THREE.Group {
  const found = scene.children.find((child) => child.name === name);
  if (found) return found as THREE.Group;
  const group = new THREE.Group();
  group.name = name;
  scene.add(group);
  return group;
}

/** The group everything of that floor goes in; made on the first call. */
export function floorGroup(scene: THREE.Object3D, floor: FloorId): THREE.Group {
  return namedGroup(scene, `floor_${floor}`);
}

/** For the stairs themselves, seen from both floors: always drawn. Made on the first call. */
export function stairsGroup(scene: THREE.Object3D): THREE.Group {
  return namedGroup(scene, STAIRS_GROUP);
}

/** Puts whatever was built straight into the scene in the middle floor's group. Returns the groups. */
export function groupByFloor(scene: THREE.Object3D): Record<FloorId, THREE.Group> {
  const groups = { [-1]: floorGroup(scene, -1), 0: floorGroup(scene, 0) };
  const placed: THREE.Object3D[] = [groups[-1], groups[0], stairsGroup(scene)];
  for (const child of [...scene.children]) if (!placed.includes(child)) groups[0].add(child);
  return groups;
}

const ONLY: Readonly<Record<FloorId, ReadonlySet<FloorId>>> = { [-1]: new Set([-1]), 0: new Set([0]) };
const BOTH: ReadonlySet<FloorId> = new Set(FLOOR_IDS);

/** The floor of a player whose feet are there, and both while he is on a stair. */
export function floorsInView(p: XZ & { y: number }, stairs: readonly StairSpec[] = STAIRS): ReadonlySet<FloorId> {
  return stairAt(p, stairs) ? BOTH : ONLY[floorAtY(p.y)];
}

export interface Point { x: number; y: number; z: number }

/** What lights the floors in view: the LightPool. `at` is where the player is. */
export interface FloorLights {
  show(floors: ReadonlySet<FloorId>, at?: Point): void;
}

/** Draws only the floors in view, with their lights. */
export class FloorView {
  private floors: ReadonlySet<FloorId> = ONLY[0];
  private at: Point | undefined;

  constructor(
    private readonly groups: Record<FloorId, THREE.Object3D>,
    private readonly lights?: FloorLights,
  ) {
    this.apply(this.floors);
  }

  /** Cheap to call every frame. */
  show(floors: ReadonlySet<FloorId>, at?: Point): void {
    this.floors = floors;
    this.at = at;
    this.apply(floors, at);
  }

  /** Shows that floor alone while `draw` runs, and then the player's view again, even if it throws. */
  around<T>(floor: FloorId, draw: () => T): T {
    this.apply(ONLY[floor]);
    try {
      return draw();
    } finally {
      this.apply(this.floors, this.at);
    }
  }

  private apply(floors: ReadonlySet<FloorId>, at?: Point): void {
    for (const floor of FLOOR_IDS) this.groups[floor].visible = floors.has(floor);
    this.lights?.show(floors, at);
  }
}
