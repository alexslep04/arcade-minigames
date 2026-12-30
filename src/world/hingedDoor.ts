import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { InteractableManager, OuterDoorId } from './interactables';
import { DOOR_LEAF_M as LEAF_T, FLOOR_Y, type FloorId } from './floors';
import type { PhysicsWorld } from './physics';

/** Gap between the leaf and its frame, on every side. */
const LEAF_GAP = 0.005;
/** Kept clear around the leaf's sweep before it may close: a body's radius. */
const SWEEP_MARGIN_M = 0.35;
/**
 * And before the shut leaf's other face, in the recess of the doorway: a body's radius and the 0.05 m the
 * physics keeps the player off a wall. With less the leaf's collider would come back in his body.
 */
export const RECESS_MARGIN_M = 0.4;

/** A doorway in a wall facing +Z, its room on the -Z side. */
export interface NorthWallDoorSpec {
  id: OuterDoorId;
  wall?: 'north';
  /** The clear opening, between the frame's inner faces. */
  xMin: number;
  xMax: number;
  height: number;
  /** The frame's room-side face: the closed leaf sits flush with it. */
  roomZ: number;
  /** The jamb it hangs on. The leaf always swings a quarter turn into the room (-Z). */
  hinge: 'west' | 'east';
  color: number;
}

/** A doorway in a wall facing -X, its room on the +X side. */
export interface EastWallDoorSpec {
  id: OuterDoorId;
  wall: 'east';
  /** The clear opening, between the frame's inner faces. */
  zMin: number;
  zMax: number;
  height: number;
  /** The frame's room-side face: the closed leaf sits flush with it. */
  roomX: number;
  /** The jamb it hangs on. The leaf always swings a quarter turn into the room (+X). */
  hinge: 'north' | 'south';
  color: number;
}

/** A doorway in a wall facing -Z, its room on the +Z side. The leaf always swings a quarter turn into the room (+Z). */
export interface SouthWallDoorSpec extends Omit<NorthWallDoorSpec, 'wall'> {
  wall: 'south';
}

/** `floor`: the one it stands on, the middle one if missing. */
export type HingedDoorSpec = (NorthWallDoorSpec | EastWallDoorSpec | SouthWallDoorSpec) & {
  floor?: FloorId;
  /** A bar across the leaf on the room's side instead of the handles. */
  pushBar?: true;
};

export interface HingedDoor {
  id: OuterDoorId;
  pivot: THREE.Object3D;
  /** The closed leaf's collider; the caller disables it while the door is open. */
  collider: RAPIER.Collider;
  closedAngle: number;
  openAngle: number;
  /** Whether a body standing at the point is in the leaf's way as it swings. */
  inSweep(point: { x: number; z: number }): boolean;
}

/**
 * An east-wall door is built in the north-wall frame under a parent turned
 * -π/2 about Y, which takes local +X to world +Z and local -Z to world +X.
 * Local x is world z, local z is minus world x; north (-Z) is the local west.
 */
function toNorthFrame(spec: EastWallDoorSpec): NorthWallDoorSpec {
  return {
    id: spec.id,
    xMin: spec.zMin,
    xMax: spec.zMax,
    height: spec.height,
    roomZ: -spec.roomX,
    hinge: spec.hinge === 'north' ? 'west' : 'east',
    color: spec.color,
  };
}

/** A South-wall door is built in the North-wall frame too, under a parent turned half round: both axes the other way. */
function halfTurned(spec: SouthWallDoorSpec): NorthWallDoorSpec {
  return {
    ...spec, wall: 'north', xMin: -spec.xMax, xMax: -spec.xMin, roomZ: -spec.roomZ,
    hinge: spec.hinge === 'west' ? 'east' : 'west',
  };
}

/** The turn of a door's parent about Y, by its wall. */
const MOUNT_TURN = { north: 0, east: -Math.PI / 2, south: Math.PI } as const;

/** Builds and registers a closed door: the leaf with a handle on both faces, or a push bar on one, and its collider. */
export function buildHingedDoor(
  scene: THREE.Object3D,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
  spec: HingedDoorSpec,
): HingedDoor {
  const wall = spec.wall ?? 'north';
  const local = spec.wall === 'east' ? toNorthFrame(spec) : spec.wall === 'south' ? halfTurned(spec) : spec;
  const ground = FLOOR_Y[spec.floor ?? 0];
  const { id, xMin, xMax, height, roomZ, hinge, color } = local;
  /** Direction along X from the hinge to the closed leaf's free edge. */
  const dir = hinge === 'west' ? 1 : -1;
  const hingeX = hinge === 'west' ? xMin + LEAF_GAP : xMax - LEAF_GAP;
  const width = xMax - xMin - LEAF_GAP * 2;
  const leafH = height - LEAF_GAP * 2;

  // The pivot is the leaf's room-side corner, so it swings clear of the jamb.
  const pivot = new THREE.Group();
  pivot.name = `${id}_pivot`;
  pivot.position.set(hingeX, ground, roomZ);
  const leaf = new THREE.Mesh(
    new THREE.BoxGeometry(width, leafH, LEAF_T),
    new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.25 }),
  );
  leaf.name = 'door_leaf';
  leaf.position.set(dir * width / 2, height / 2, LEAF_T / 2);
  pivot.add(leaf);
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.25, metalness: 0.85 });
  if (spec.pushBar) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.3, 0.07, 0.06), handleMat);
    bar.name = 'push_bar';
    bar.position.set(dir * width / 2, 1.0, -0.05);
    pivot.add(bar);
  }
  for (const z of spec.pushBar ? [] : [-0.025, LEAF_T + 0.025]) {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.05), handleMat);
    handle.position.set(dir * (width - 0.18), 1.06, z);
    pivot.add(handle);
  }
  if (wall !== 'north') {
    const mount = new THREE.Group();
    mount.name = `${id}_mount`;
    mount.rotation.y = MOUNT_TURN[wall];
    mount.add(pivot);
    scene.add(mount);
  } else {
    scene.add(pivot);
  }
  interactables.register(id, pivot);

  const centreX = (xMin + xMax) / 2;
  const leafZ = roomZ + LEAF_T / 2;
  const y = ground + height / 2;
  const sign = wall === 'south' ? -1 : 1;
  const collider = wall === 'east'
    ? physics.addStaticBox(-leafZ, y, centreX, LEAF_T / 2, height / 2, (xMax - xMin) / 2)
    : physics.addStaticBox(sign * centreX, y, sign * leafZ, (xMax - xMin) / 2, height / 2, LEAF_T / 2);

  return {
    id,
    pivot,
    collider,
    closedAngle: 0,
    openAngle: dir * Math.PI / 2,
    inSweep: (point) => {
      const { x, z } = wall === 'east' ? { x: point.z, z: -point.x } : { x: sign * point.x, z: sign * point.z };
      const along = (x - hingeX) * dir;
      const inward = roomZ - z;
      return along >= -SWEEP_MARGIN_M && inward >= -(LEAF_T + RECESS_MARGIN_M) &&
        Math.hypot(along, inward) <= width + SWEEP_MARGIN_M;
    },
  };
}
