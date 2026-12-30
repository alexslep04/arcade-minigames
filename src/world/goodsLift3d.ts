import * as THREE from 'three';
import { BoxBatch, unseenBox } from './boxBatch';
import { floorGroup } from './floorView';
import { FLOOR_Y, SLAB_BOTTOM_Y, type FloorId, type FloorRect } from './floors';
import {
  LIFT_CAR,
  LIFT_DOOR,
  LIFT_DOOR_AT_M,
  LIFT_WALL_M,
  liftDoor,
  liftPoint,
  liftSolids,
  liftYaw,
  ownFronts,
  type GoodsLift,
  type LiftButtonId,
  type LiftSpec,
} from './goodsLift';
import type { InteractableManager } from './interactables';
import { keepLit } from './lighting';
import type { PhysicsWorld, StaticBoxRecord } from './physics';
import type { VentEnd, VentId } from './vent';

/**
 * V7 A3: the goods lift, drawn, with its walls and doors for bodies and for rays, and the vent's
 * grilles. The car stands on both floors, as he only ever sees the one he is in. It has no door of
 * its own: on a ride the shaft goes by before its open front, a picture as high as the building
 * that hides the landing's shut door.
 */

const COLOR = {
  wall: 0x6b7076, side: 0x5d6267, back: 0x656a70, floor: 0x3f4245, ceiling: 0x4a4e52, bumper: 0x8a6238, lamp: 0xfff0cc,
  slat: [0x7d8489, 0x6a7075], bar: 0xb98a1f,
  shaft: [0x4b4844, 0x44413d], beam: 0x2f2d2b, stripe: 0xc99a22,
  frame: 0x8a6d1f, plate: 0x24262a, dial: 0xe9dfc2, pointer: 0xc0392b,
  free: 0x3fbf6a, busy: 0xffb020, dead: 0x5a2020,
} as const;

/** How the pointer over a door leans, to either side, with the car at one floor and at the other. */
const POINTER_RAD = Math.PI / 3;
const SLAT_M = 0.2;
/** Rolled up, so much of a door still shows. */
const ROLLED_UP = 0.03;
/** The picture of the shaft goes by this far before the car, and the landing's door hangs right behind it. */
const SHAFT_AT_M = [0.035, 0.05] as const;
const BUTTON = { w: 0.18, h: 0.26, t: 0.04, y: 1.25 } as const;

const rect = (minX: number, maxX: number, minZ: number, maxZ: number): FloorRect => ({ minX, maxX, minZ, maxZ });
const halfCar = LIFT_CAR.w / 2;
const halfDoor = LIFT_DOOR.w / 2;

/** Boxes of many colours in one mesh. */
class Painted {
  private readonly batch = new BoxBatch();

  /** Seen from above in the lift's own frame: x along the doorway, z out of it. */
  add({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number, color: number): this {
    return this.shape(new THREE.BoxGeometry(maxX - minX, to - from, maxZ - minZ)
      .translate((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2), color);
  }

  shape(geometry: THREE.BufferGeometry, color: number): this {
    const { r, g, b } = new THREE.Color(color);
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => [r, g, b]).flat()), 3));
    this.batch.addGeometry(geometry);
    return this;
  }

  build(name: string, material: THREE.Material): THREE.Mesh {
    const mesh = this.batch.build(material);
    mesh.name = name;
    return mesh;
  }
}

/** A shut door, from the height `y` up. */
function doorPicture(painted: Painted, z: readonly [number, number], y: number): void {
  const slats = Math.round(LIFT_DOOR.h / SLAT_M);
  for (let i = 0; i < slats; i++) {
    const color = i === 0 ? COLOR.bar : COLOR.slat[i % 2];
    painted.add(rect(-halfDoor, halfDoor, ...z), y + i * SLAT_M, y + (i + 1) * SLAT_M, color);
  }
}

/** All of the shaft's front wall, from the basement's ground up: a door, bare wall, the middle floor's edge, a door. */
function shaftPicture(material: THREE.Material): THREE.Mesh {
  const painted = new Painted();
  const storey = FLOOR_Y[0] - FLOOR_Y[-1];
  const band = (from: number, to: number, color: number) => painted.add(rect(-halfDoor, halfDoor, ...SHAFT_AT_M), from, to, color);
  doorPicture(painted, SHAFT_AT_M, 0);
  const edge = storey - 0.55;
  const courses = 5;
  for (let i = 0; i < courses; i++) {
    const at = (n: number) => LIFT_DOOR.h + ((edge - LIFT_DOOR.h) * n) / courses;
    band(at(i), at(i + 1), COLOR.shaft[i % 2]);
  }
  band(edge, storey - 0.12, COLOR.beam);
  band(storey - 0.12, storey, COLOR.stripe);
  doorPicture(painted, SHAFT_AT_M, storey);
  return painted.build('lift_shaft', material);
}

/** The inside of the car, its floor on through the doorway. */
function carShell(material: THREE.Material): THREE.Mesh {
  const [{ d, h }, t] = [LIFT_CAR, 0.02];
  const painted = new Painted()
    .add(rect(-halfCar, halfCar, -d, 0), -0.02, 0.012, COLOR.floor)
    .add(rect(-halfDoor, halfDoor, 0, LIFT_WALL_M), -0.02, 0.012, COLOR.floor)
    .add(rect(-halfCar, halfCar, -d, 0), h - t, h, COLOR.ceiling)
    .add(rect(-0.5, 0.5, -d / 2 - 0.15, -d / 2 + 0.15), h - t - 0.03, h - t, COLOR.lamp)
    .add(rect(-halfCar, halfCar, -d, t - d), 0, h, COLOR.back);
  for (const side of [-1, 1]) {
    const across = (a: number, b: number) => [Math.min(side * a, side * b), Math.max(side * a, side * b)] as const;
    painted.add(rect(...across(halfCar - t, halfCar), -d, 0), 0, h, COLOR.side);
    // Boards along the walls for the trolleys to knock against.
    for (const y of [0.3, 0.85]) painted.add(rect(...across(halfCar - 0.05, halfCar - t), -d, -0.05), y, y + 0.14, COLOR.bumper);
    painted.add(rect(...across(halfDoor, halfCar), -0.03, 0), 0, h, COLOR.wall);
  }
  painted.add(rect(-halfDoor, halfDoor, -0.03, 0), LIFT_DOOR.h, h, COLOR.wall);
  for (const y of [0.3, 0.85]) painted.add(rect(-halfCar + 0.05, halfCar - 0.05, t - d, 0.05 - d), y, y + 0.14, COLOR.bumper);
  return painted.build('lift_car', material);
}

/** The shaft from outside, one storey of it, as bare as the basement. */
function shaftWalls(spec: LiftSpec, floor: FloorId): THREE.Mesh {
  const walls = new BoxBatch();
  const [bottom, top] = [FLOOR_Y[floor], floor === -1 ? SLAB_BOTTOM_Y : Infinity];
  for (const { rect: solid, from, to } of liftSolids(spec)) {
    const [low, high] = [Math.max(from, bottom), Math.min(to, top)];
    if (high > low) walls.add(solid, low, high);
  }
  const mesh = walls.build(new THREE.MeshStandardMaterial({ color: 0x6f6b63, roughness: 0.95 }));
  mesh.name = 'lift_walls';
  return mesh;
}

/** The doorway's frame on the landing, with the dial over it. */
function landingFrame(material: THREE.Material): THREE.Mesh {
  const [near, far, w] = [LIFT_WALL_M, LIFT_WALL_M + 0.03, 0.12];
  const painted = new Painted()
    .add(rect(-halfDoor - w, -halfDoor, near, far), 0, LIFT_DOOR.h + w, COLOR.frame)
    .add(rect(halfDoor, halfDoor + w, near, far), 0, LIFT_DOOR.h + w, COLOR.frame)
    .add(rect(-halfDoor, halfDoor, near, far), LIFT_DOOR.h, LIFT_DOOR.h + w, COLOR.frame)
    .add(rect(-0.3, 0.3, near, near + 0.02), DIAL_Y - 0.04, DIAL_Y + 0.26, COLOR.plate);
  for (const side of [-1, 1]) {
    const [x, y] = [Math.sin(side * POINTER_RAD) * 0.23, Math.cos(POINTER_RAD) * 0.23];
    painted.add(rect(x - 0.02, x + 0.02, near + 0.02, near + 0.025), DIAL_Y + y - 0.02, DIAL_Y + y + 0.02, COLOR.dial);
  }
  return painted.build('lift_frame', material);
}
const DIAL_Y = LIFT_DOOR.h + 0.2;

const LIFT_FLOORS = [0, -1] as const;

interface Landing {
  readonly group: THREE.Group;
  /** Hangs from the doorway's top. */
  readonly leaf: THREE.Group;
  readonly pointer: THREE.Mesh;
  readonly collider: StaticBoxRecord['collider'];
  /** The shut door for rays. */
  readonly wall: THREE.Mesh;
  shut: boolean;
}

export class GoodsLift3d {
  private readonly landings: Readonly<Record<0 | -1, Landing>>;
  private readonly buttons = new Map<LiftButtonId, THREE.Mesh>();
  private readonly shaft: THREE.Mesh;
  private readonly lamp: THREE.MeshBasicMaterial;
  /** In world coordinates: the walls, and what only rays meet. */
  private readonly placed: THREE.Mesh[] = [];

  constructor(
    scene: THREE.Object3D,
    private readonly physics: Pick<PhysicsWorld, 'addStaticBox' | 'setColliderEnabled' | 'stepAgents'>,
    private readonly interactables: Pick<InteractableManager, 'registerOccluder' | 'unregisterOccluder'>,
    spec: LiftSpec,
  ) {
    // Unlit inside, so that nothing in there changes with the lamps of one floor and the other.
    const inside = new THREE.MeshBasicMaterial({ vertexColors: true });
    const outside = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 });
    const red = new THREE.MeshBasicMaterial({ color: COLOR.pointer });
    this.lamp = new THREE.MeshBasicMaterial({ color: COLOR.free });
    keepLit(this.lamp);

    for (const { rect: solid, from, to } of liftSolids(spec)) {
      this.addStaticBox(solid, from, to);
      // For rays each storey has its own part of it.
      for (const [floor, low, high] of [[-1, from, Math.min(to, SLAB_BOTTOM_Y)], [0, Math.max(from, SLAB_BOTTOM_Y), to]] as const) {
        if (high <= low) continue;
        const hiding = unseenBox(solid, low, high);
        this.placed.push(hiding);
        floorGroup(scene, floor).add(hiding);
        interactables.registerOccluder(hiding);
      }
    }

    for (const floor of ownFronts(spec)) {
      const walls = shaftWalls(spec, floor);
      this.placed.push(walls);
      floorGroup(scene, floor).add(walls);
    }

    const shell = carShell(inside);
    const frame = landingFrame(outside);
    const door = (name: string, z: readonly [number, number], material: THREE.Material) => {
      const painted = new Painted();
      doorPicture(painted, z, -LIFT_DOOR.h);
      return painted.build(name, material);
    };
    const outer = door('lift_door', LIFT_DOOR_AT_M, outside);
    const inner = door('lift_door_inside', [LIFT_DOOR_AT_M[0] - 0.005, LIFT_DOOR_AT_M[0]], inside);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.2, 0.01).translate(0, 0.1, 0), red);
    needle.name = 'lift_pointer';
    const plate = new THREE.BoxGeometry(BUTTON.w, BUTTON.h, BUTTON.t);

    const build = (floor: FloorId): Landing => {
      const group = new THREE.Group();
      group.name = 'goods_lift';
      const { x, z } = liftPoint(spec, 0, 0);
      group.position.set(x, FLOOR_Y[floor], z);
      group.rotation.y = liftYaw(spec);
      const leaf = new THREE.Group();
      leaf.position.y = LIFT_DOOR.h;
      leaf.add(outer.clone(), inner.clone());
      const pointer = needle.clone();
      pointer.position.set(0, DIAL_Y, LIFT_WALL_M + 0.03);
      const call = new THREE.Mesh(plate, this.lamp);
      call.position.set(halfDoor + 0.35, BUTTON.y, LIFT_WALL_M + BUTTON.t / 2);
      const ride = new THREE.Mesh(plate, this.lamp);
      ride.position.set(halfCar - 0.02 - BUTTON.t / 2, BUTTON.y, -0.5);
      ride.rotation.y = -Math.PI / 2;
      for (const [id, button] of [[floor === 0 ? 'lift_call_middle' : 'lift_call_basement', call], [floor === 0 ? 'lift_down' : 'lift_up', ride]] as const) {
        button.name = id;
        this.buttons.set(id, button);
      }
      group.add(shell.clone(), frame.clone(), leaf, pointer, call, ride);
      const [from, to] = [FLOOR_Y[floor], FLOOR_Y[floor] + LIFT_DOOR.h];
      const wall = unseenBox(liftDoor(spec), from, to);
      this.placed.push(wall);
      floorGroup(scene, floor).add(group, wall);
      const collider = this.addStaticBox(liftDoor(spec), from, to);
      interactables.registerOccluder(wall);
      return { group, leaf, pointer, collider, wall, shut: true };
    };
    this.landings = { 0: build(0), [-1]: build(-1) };
    this.shaft = shaftPicture(inside);
    this.shaft.visible = false;
    this.landings[0].group.add(this.shaft);
  }

  private addStaticBox({ minX, maxX, minZ, maxZ }: FloorRect, from: number, to: number): StaticBoxRecord['collider'] {
    return this.physics.addStaticBox((minX + maxX) / 2, (from + to) / 2, (minZ + maxZ) / 2,
      (maxX - minX) / 2, (to - from) / 2, (maxZ - minZ) / 2);
  }

  /** To aim at. */
  button(id: LiftButtonId): THREE.Mesh {
    return this.buttons.get(id)!;
  }

  /** The colliders of the two doors: whoever maps what never moves leaves them out, as he does the doors' leaves. */
  doorColliders(): readonly StaticBoxRecord['collider'][] {
    return LIFT_FLOORS.map((floor) => this.landings[floor].collider);
  }

  /** As the lift is now, its doors a wall or none. `inside`: the player is in the car, and sees the shaft go by. */
  show(lift: GoodsLift, inside: boolean, powerOut: boolean): void {
    let changed = false;
    for (const floor of LIFT_FLOORS) {
      const landing = this.landings[floor];
      landing.leaf.scale.y = Math.max(ROLLED_UP, 1 - lift.openShare(floor));
      landing.pointer.rotation.z = POINTER_RAD * (1 - (2 * lift.height) / (FLOOR_Y[0] - FLOOR_Y[-1]));
      const shut = lift.doorShut(floor);
      if (shut === landing.shut) continue;
      landing.shut = shut;
      changed = true;
      this.physics.setColliderEnabled(landing.collider, shut);
      if (shut) this.interactables.registerOccluder(landing.wall);
      else this.interactables.unregisterOccluder(landing.wall);
    }
    // Or his next move still goes by the doors as they were.
    if (changed) this.physics.stepAgents();
    this.lamp.color.setHex(lift.destination !== null ? COLOR.busy : powerOut ? COLOR.dead : COLOR.free);
    this.shaft.visible = inside && lift.phase === 'moving';
    if (!this.shaft.visible) return;
    this.shaft.position.y = -lift.height;
    const { group } = this.landings[lift.floor];
    if (this.shaft.parent !== group) group.add(this.shaft);
  }

  dispose(): void {
    // Out of the scene, so its sweep does not free them again.
    this.landings[0].group.add(this.shaft);
    free([...LIFT_FLOORS.map((floor) => this.landings[floor].group), ...this.placed]);
  }
}

/** Out of the scene, each shape and material freed once. */
function free(roots: readonly THREE.Object3D[]): void {
  const owned = new Set<THREE.BufferGeometry | THREE.Material>();
  for (const root of roots) {
    root.removeFromParent();
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) owned.add(o.geometry as THREE.BufferGeometry).add(o.material as THREE.Material);
    });
  }
  for (const each of owned) each.dispose();
}

const GRILLE = { w: 0.8, h: 0.6, bottom: 0.35, t: 0.05, rim: 0.06, slats: 5 } as const;

/** The vent's two ends: a frame on the wall with slats before the dark. */
export class VentGrilles3d {
  private readonly grilles = new Map<VentId, THREE.Mesh>();

  constructor(scene: THREE.Object3D, ends: readonly VentEnd[]) {
    const { w, h, bottom, t, rim, slats } = GRILLE;
    const [x, top] = [w / 2, bottom + h];
    const painted = new Painted()
      .add(rect(rim - x, x - rim, 0.002, 0.01), bottom + rim, top - rim, 0x08090a)
      .add(rect(-x, rim - x, 0, t), bottom, top, 0x9aa0a4)
      .add(rect(x - rim, x, 0, t), bottom, top, 0x9aa0a4)
      .add(rect(rim - x, x - rim, 0, t), bottom, bottom + rim, 0x9aa0a4)
      .add(rect(rim - x, x - rim, 0, t), top - rim, top, 0x9aa0a4);
    const gap = (h - 2 * rim) / slats;
    for (let i = 0; i < slats; i++) {
      const y = bottom + rim + gap * (i + 0.5);
      painted.shape(new THREE.BoxGeometry(w - 2 * rim, 0.012, 0.05).rotateX(0.6).translate(0, y, 0.025), 0x7f868a);
    }
    const made = painted.build('vent_grille', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }));
    for (const end of ends) {
      const grille = made.clone();
      grille.name = end.id;
      grille.position.set(end.x, FLOOR_Y[end.floor], end.z);
      grille.rotation.y = end.yaw;
      floorGroup(scene, end.floor).add(grille);
      this.grilles.set(end.id, grille);
    }
  }

  /** To aim at. */
  grille(id: VentId): THREE.Mesh {
    return this.grilles.get(id)!;
  }

  dispose(): void {
    free([...this.grilles.values()]);
  }
}
