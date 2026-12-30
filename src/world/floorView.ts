import * as THREE from 'three';
import { ALL_STAIRS, floorAtY, floorOf, groundY, stairAt, type FloorId, type StairSpec, type XZ } from './floors';

/**
 * V7: which floors are drawn. Everything of a floor hangs in that floor's group, in world
 * coordinates; a hidden group is not drawn, but rays still meet what is in it, so sight, aim
 * and steps are the same wherever the player is. No light may stay in a group: hiding one would
 * change the number of lights and recompile every shader (the LightPool takes them out).
 */

export const FLOOR_IDS: readonly FloorId[] = [0, -1, 1];

const STAIRS_GROUP = 'stairs_between_floors';

const floorName = (floor: FloorId): string => `floor_${floor}`;

function namedGroup(scene: THREE.Object3D, name: string): THREE.Group {
  const found = scene.children.find((child) => child.name === name);
  if (found) return found as THREE.Group;
  const group = new THREE.Group();
  group.name = name;
  scene.add(group);
  return group;
}

const FIGURE_GROUPS: ReadonlySet<string> = new Set([STAIRS_GROUP, ...FLOOR_IDS.map(floorName)]);

/** The group everything of that floor goes in; made on the first call. */
export function floorGroup(scene: THREE.Object3D, floor: FloorId): THREE.Group {
  return namedGroup(scene, floorName(floor));
}

/** For the stairs themselves, seen from both floors: always drawn. Made on the first call. */
export function stairsGroup(scene: THREE.Object3D): THREE.Group {
  return namedGroup(scene, STAIRS_GROUP);
}

/**
 * Hangs somebody's figure where he is drawn with whatever is round him: in the group of his floor,
 * or on a stair in the stairs', as somebody at one end of it sees him past its middle. Only for a
 * figure that hangs in one of these groups; any other stays where it is. Cheap to call every frame.
 */
export function moveToFloor(figure: THREE.Object3D, at: XZ): void {
  const { parent } = figure;
  const scene = parent?.parent;
  if (!scene || !FIGURE_GROUPS.has(parent.name)) return;
  const group = stairAt(at) ? stairsGroup(scene) : floorGroup(scene, floorOf(at));
  if (group !== parent) group.add(figure);
}

/** Puts whatever was built straight into the scene in the middle floor's group. Returns the groups. */
export function groupByFloor(scene: THREE.Object3D): Record<FloorId, THREE.Group> {
  const groups = { [-1]: floorGroup(scene, -1), 0: floorGroup(scene, 0), 1: floorGroup(scene, 1) };
  const placed: THREE.Object3D[] = [groups[-1], groups[0], groups[1], stairsGroup(scene)];
  for (const child of [...scene.children]) if (!placed.includes(child)) groups[0].add(child);
  return groups;
}

const ONLY: Readonly<Record<FloorId, ReadonlySet<FloorId>>> = { [-1]: new Set([-1]), 0: new Set([0]), 1: new Set([1]) };
const BOTH: ReadonlySet<FloorId> = new Set([0, -1]);
const BALCONY: ReadonlySet<FloorId> = new Set([0, 1]);

/** The floor of a player whose feet are there, and both while he is on a stair. */
export function floorsInView({ x, y, z }: Point, stairs: readonly StairSpec[] = ALL_STAIRS): ReadonlySet<FloorId> {
  const stair = stairAt({ x, z, floor: floorAtY(y) }, stairs);
  if (stair) return stair.top.floor === 1 ? BALCONY : BOTH;
  return ONLY[floorAtY(y)];
}

export interface Point { x: number; y: number; z: number }

/** Where the lights take the player to be: on the ground under him, so that a jump at a stair's edge changes nothing. */
export function viewpoint({ x, y, z }: Point, stairs: readonly StairSpec[] = ALL_STAIRS): Point {
  return { x, y: groundY({ x, z, floor: floorAtY(y) }, stairs), z };
}

/** What lights the floors in view: the LightPool. */
export interface FloorLights {
  show(floors: ReadonlySet<FloorId>, at?: Point): void;
}

/** Draws only the floors in view, with their lights. */
export class FloorView {
  /** What is shown now. */
  private shown: { floors: ReadonlySet<FloorId>; at?: Point } = { floors: ONLY[0] };

  constructor(
    private readonly groups: Record<FloorId, THREE.Object3D>,
    private readonly lights?: FloorLights,
  ) {
    this.show(this.shown.floors);
  }

  /** Shows that floor alone while `draw` runs, and then what was shown before, even if it throws. `at` is where it is seen from. */
  around<T>(floor: FloorId, draw: () => T, at?: Point): T {
    const before = this.shown;
    this.show(ONLY[floor], at);
    try {
      return draw();
    } finally {
      this.show(before.floors, before.at);
    }
  }

  /** `at`, needed with two floors, is the player's `viewpoint`. Cheap to call every frame. */
  show(floors: ReadonlySet<FloorId>, at?: Point): void {
    this.shown = { floors, at };
    for (const floor of FLOOR_IDS) this.groups[floor].visible = floors.has(floor) ||
      (floor === 0 && floors.has(1)) || (floor === 1 && floors.has(0) && !!at && at.x < 17 && at.x > -15);
    this.lights?.show(floors, at);
  }
}
