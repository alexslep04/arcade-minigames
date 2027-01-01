import * as THREE from 'three';
import { BASEMENT_CEILING_M, BASEMENT_CEILING_Y } from './basementLayout';
import { BoxBatch, unseenBox } from './boxBatch';
import { floorGroup, stairsGroup } from './floorView';
import { CASINO_CEILING_Y, DOOR_FRAME_OUT_M, FLOOR_Y, SHAFT_WALL_M, cutOut, type CasinoShaft, type Flight, type FloorRect, type StairDoor, type StairSpec } from './floors';
import { buildHingedDoor, type HingedDoor, type HingedDoorSpec } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { declareStairLights, declareStairPanel, type LightSpec } from './lighting';
import { FRAME_T, box, createSignTexture } from './northAnnex';
import { isOuterDoorId } from './outerDoors';
import type { PhysicsWorld } from './physics';

/** The headroom of a flight, over its highest step: enough for a jump. */
const HEADROOM_M = BASEMENT_CEILING_M;
const CEILING_T = 0.25;
/** About how deep a step is. */
const TREAD_M = 0.27;
const STEP_T = 0.4;
/**
 * What hides somebody through the steps lies this far under them: to `canWalk` a body is an upright
 * box, 0.22 m to each side, and it would catch on the next step up. Enough for a slope of 45 degrees.
 */
const HIDDEN_BELOW_M = 0.3;
const RAIL = { height: 0.95, radius: 0.025, offWall: 0.07 } as const;
const LAMP = { color: 0xffc98a, intensity: 9, distance: 9, below: 0.3 } as const;

/** The height of the two doorways of a stair up to the casino, over their floors. */
const SHAFT_DOOR_M = 2.5;

export interface BuiltStairs { doors: HingedDoor[] }

const middle = ({ minX, maxX, minZ, maxZ }: FloorRect) => ({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 });

/**
 * Builds a stair with its walls: steps, handrails, ceilings, lamps and its doors, in the stairs'
 * group, as they are seen from both floors; a door goes in its own floor's, in `root`. The ground,
 * and the hole in the slab, come from `STAIRS`. The walls stand from the basement's ground to the
 * ceiling along every side, so a rail is only to hold on to: nobody jumps over it.
 */
export function buildStairs(
  spec: StairSpec, root: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
): BuiltStairs {
  const { well, flights } = spec;
  if (spec.shaft) {
    buildCasinoStair(spec, spec.shaft, root, physics, interactables);
    return { doors: [] };
  }
  if (!well) throw new Error(`The stair ${spec.id} has no walls`);
  const group = new THREE.Group();
  group.name = spec.id;
  stairsGroup(root).add(group);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x77736b, roughness: 0.95 });
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x8d887e, roughness: 0.9 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xd9a521, roughness: 0.7 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.4, metalness: 0.7 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2b8 });

  const [walls, steps, edges, rails] = [new BoxBatch(), new BoxBatch(), new BoxBatch(), new BoxBatch()];
  /** For rays alone. */
  const hide = (r: FloorRect, from: number, to: number) => {
    const mesh = unseenBox(r, from, to);
    group.add(mesh);
    interactables.registerOccluder(mesh);
  };
  const solid = (r: FloorRect, from: number, to: number) => {
    walls.add(r, from, to);
    hide(r, from, to);
    const { x, z } = middle(r);
    physics.addStaticBox(x, (from + to) / 2, z, (r.maxX - r.minX) / 2, (to - from) / 2, (r.maxZ - r.minZ) / 2);
  };

  const ceilings = [
    { rect: well.head, y: FLOOR_Y[0] + HEADROOM_M },
    ...flights.map((flight) => ({ rect: flight, y: Math.max(flight.from, flight.to) + HEADROOM_M })),
    // Down to the basement's ceiling, so nobody flies out over the last steps on to a floor that isn't there.
    { rect: well.foot, y: BASEMENT_CEILING_Y },
  ];
  const top = Math.max(...ceilings.map(({ y }) => y)) + CEILING_T;
  for (const wall of cutOut(well.block, [...flights, well.head, well.foot])) solid(wall, FLOOR_Y[-1], top);
  for (const { rect, y } of ceilings) solid(rect, y, top);

  const ground = (r: FloorRect, y: number) => {
    steps.add(r, y - 0.1, y);
    hide(r, y - STEP_T, y - HIDDEN_BELOW_M);
  };
  ground(well.head, FLOOR_Y[0]);
  steps.add(well.foot, FLOOR_Y[-1] - 0.1, FLOOR_Y[-1]);

  const lights: LightSpec[] = [];
  const lamp = ({ x, z }: { x: number; z: number }, ceiling: number) => {
    group.add(box(0.5, 0.05, 0.25, lampMat, x, ceiling - 0.025, z));
    lights.push({
      name: `${spec.id}_lamp_${lights.length}`, x, z, y: ceiling - LAMP.below,
      color: LAMP.color, intensity: LAMP.intensity, distance: LAMP.distance,
      panel: { x: x + 0.62, z },
    });
  };
  lamp(middle(well.head), FLOOR_Y[0] + HEADROOM_M);

  for (const flight of flights) {
    if (flight.from === flight.to) {
      ground(flight, flight.from);
      for (const at of well.lampAtEachTurn ? spec.via : [middle(flight)]) lamp(at, flight.from + HEADROOM_M);
      continue;
    }
    addSteps(flight, steps, edges, hide);
    for (const side of [-1, 1] as const) rails.addGeometry(handrail(flight, side));
  }
  group.add(walls.build(wallMat), steps.build(stepMat), edges.build(edgeMat), rails.build(railMat));

  declareStairLights(root, spec, lights);
  return { doors: well.doors.map((door) => buildFramedDoor(door, floorGroup(root, door.floor ?? 0), physics, interactables)) };
}

/**
 * A stair up to the casino, closed in to the roof: walls, roof and steps are in the stairs' group,
 * as either floor may be hidden while they are in view. The wall over the foot comes down so far,
 * and is so deep, that from the turn one sees the corridor below but not the rooms at its two ends.
 * The fin and the doorway's far side hide the casino from every step: only on the turn does one look in.
 */
function buildCasinoStair(
  spec: StairSpec, { block, foot, turn, fin, door }: CasinoShaft, root: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
): void {
  const flight = spec.flights[0];
  const side = Math.sign(spec.top.z);
  const group = new THREE.Group();
  group.name = spec.id;
  stairsGroup(root).add(group);
  const stair = new BoxBatch(), trim = new BoxBatch(), plain = new BoxBatch();
  const occlude = (r: FloorRect, from: number, to: number) => {
    const mesh = unseenBox(r, from, to);
    group.add(mesh);
    interactables.registerOccluder(mesh);
  };
  addSteps(flight, stair, trim, occlude);
  const deck = FLOOR_Y[1];
  stair.add(turn, deck - 0.2, deck);
  occlude(turn, deck - 0.5, deck - HIDDEN_BELOW_M);
  // A sill over the edge where the casino's slab begins, and on over the top of the arcade's wall below.
  trim.add({ ...turn, minX: turn.maxX - 0.2 }, deck - 0.01, deck + 0.012);
  trim.add({ ...door, maxX: door.maxX + 0.2 }, deck - 0.01, deck + 0.012);

  const solid = (batch: BoxBatch, r: FloorRect, from: number, to: number) => {
    batch.add(r, from, to);
    occlude(r, from, to);
    const { x, z } = middle(r);
    physics.addStaticBox(x, (from + to) / 2, z, (r.maxX - r.minX) / 2, (to - from) / 2, (r.maxZ - r.minZ) / 2);
  };
  /** From `near` to `far` metres from the building's middle, on this stair's side of it. */
  const along = (near: number, far: number) => ({ minZ: Math.min(side * near, side * far), maxZ: Math.max(side * near, side * far) });
  const [foot0, steps0] = [foot.minZ, foot.maxZ].map(Math.abs).sort((a, b) => a - b);
  const [turn0, turn1] = [turn.minZ, turn.maxZ].map(Math.abs).sort((a, b) => a - b);
  const end = Math.max(Math.abs(block.minZ), Math.abs(block.maxZ));
  const half = SHAFT_WALL_M / 2;
  const [west, east] = [{ minX: block.minX, maxX: flight.minX }, { minX: flight.maxX, maxX: flight.maxX + SHAFT_WALL_M }];
  // The ramp supplies ground. Its walls go up to the roof, so nobody looks or jumps over them.
  for (const x of [west, east]) solid(stair, { ...x, ...along(foot0 + 0.18, turn0) }, 0, CASINO_CEILING_Y);
  for (const edge of [-1, 1] as const) trim.addGeometry(handrail(flight, edge));
  // Round the turn they stand on its slab: below it, on the South side, are the fire stairs.
  const round = [
    { ...west, ...along(turn0, end) },
    { minX: flight.minX, maxX: turn.maxX, ...along(turn1 - half, end) },
    { minX: flight.maxX, maxX: turn.maxX, ...along(turn0 - half, turn0 + half) },
    fin,
  ];
  for (const r of round) {
    solid(stair, r, deck - 0.5, CASINO_CEILING_Y);
    trim.add({ minX: r.minX - 0.01, maxX: r.maxX, minZ: r.minZ - 0.01, maxZ: r.maxZ + 0.01 }, deck + 1, deck + 1.08);
  }
  // Over the two doorways, and the roof.
  solid(stair, { ...foot, ...along(foot0, steps0) }, SHAFT_DOOR_M, CASINO_CEILING_Y);
  solid(stair, { ...door, minX: door.minX - 0.17, maxX: door.maxX + 0.17 }, deck + SHAFT_DOOR_M, CASINO_CEILING_Y);
  solid(plain, block, CASINO_CEILING_Y, CASINO_CEILING_Y + 0.2);
  declareStairPanel(root, { ...middle(flight), y: CASINO_CEILING_Y });
  group.add(stair.build(new THREE.MeshStandardMaterial({ color: 0x661c36 })),
    trim.build(new THREE.MeshBasicMaterial({ color: 0xffbf60 })),
    plain.build(new THREE.MeshStandardMaterial({ color: 0x101329, roughness: 0.65 })));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48),
    new THREE.MeshBasicMaterial({ map: createSignTexture('CASINO') }));
  // On the wall over the foot, facing the corridor.
  sign.position.set(14.9, 2.95, side * (foot0 - 0.01));
  sign.rotation.y = side > 0 ? Math.PI : 0;
  group.add(sign);
}

/** Steps of even height whose treads lie on the slope people walk on, at their middles. */
function addSteps(
  flight: Flight, steps: BoxBatch, edges: BoxBatch, hide: (r: FloorRect, from: number, to: number) => void,
): void {
  const { axis, from, to } = flight;
  const [min, max] = axis === 'x' ? [flight.minX, flight.maxX] : [flight.minZ, flight.maxZ];
  const count = Math.round((max - min) / TREAD_M);
  const strip = (a: number, b: number): FloorRect =>
    axis === 'x' ? { ...flight, minX: a, maxX: b } : { ...flight, minZ: a, maxZ: b };
  for (let i = 0; i < count; i++) {
    const [a, b] = [min + ((max - min) * i) / count, min + ((max - min) * (i + 1)) / count];
    const y = from + ((to - from) * (i + 0.5)) / count;
    const rect = strip(a, b);
    steps.add(rect, y - STEP_T, y);
    hide(rect, y - STEP_T - HIDDEN_BELOW_M, y - HIDDEN_BELOW_M);
    // A yellow line along the nosing, on the side one steps down from.
    const nosing = to > from ? strip(a, a + 0.04) : strip(b - 0.04, b);
    edges.add(nosing, y, y + 0.004);
  }
}

/** Along one side of a flight, clear of the wall. */
function handrail(flight: Flight, side: -1 | 1): THREE.BufferGeometry {
  const { axis, from, to, minX, maxX, minZ, maxZ } = flight;
  const { x, z } = middle(flight);
  const run = axis === 'x' ? maxX - minX : maxZ - minZ;
  const across = side * ((axis === 'x' ? maxZ - minZ : maxX - minX) / 2 - RAIL.offWall);
  const along = axis === 'x' ? new THREE.Vector3(run, to - from, 0) : new THREE.Vector3(0, to - from, run);
  return new THREE.CylinderGeometry(RAIL.radius, RAIL.radius, along.length(), 8)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()))
    .translate(axis === 'x' ? x : x + across, (from + to) / 2 + RAIL.height, axis === 'x' ? z + across : z);
}

const DOOR_LOOK = { frame: 0x8a6d1f, leaf: 0x3d5a4c, exit: 0xa32a22 } as const;

/**
 * The door of a stairwell, or of a room in the basement: its leaf, its frame through the wall and its
 * sign on the floor's side, all in `root`, its floor's group. The wall round it is the room's own.
 */
export function buildFramedDoor(
  door: StairDoor, root: THREE.Object3D, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager,
  leafColor: number = door.exitOnly ? DOOR_LOOK.exit : DOOR_LOOK.leaf,
): HingedDoor {
  const solidFrame = (piece: THREE.Mesh): void => {
    root.add(piece);
    interactables.registerOccluder(piece);
    const { width, height: high, depth: deep } = (piece.geometry as THREE.BoxGeometry).parameters;
    const { x, y, z } = piece.position;
    physics.addStaticBox(x, y, z, width / 2, high / 2, deep / 2);
  };
  const { id, wall, min, max, height, outside, inside, hinge, sign, floor = 0 } = door;
  if (!isOuterDoorId(id)) throw new Error(`No such door: ${id}`);
  const ground = FLOOR_Y[floor];
  const intoStairs = Math.sign(inside - outside);
  const roomSide = inside + intoStairs * DOOR_FRAME_OUT_M;
  const across = (outside - intoStairs * DOOR_FRAME_OUT_M + roomSide) / 2;
  const depth = Math.abs(inside - outside) + 2 * DOOR_FRAME_OUT_M;
  const material = new THREE.MeshStandardMaterial({ color: DOOR_LOOK.frame, roughness: 0.5, metalness: 0.4 });
  const piece = (from: number, to: number, bottom: number, high: number) => {
    const along = (from + to) / 2;
    const y = ground + (bottom + high) / 2;
    solidFrame(wall === 'east'
      ? box(depth, high - bottom, to - from, material, across, y, along)
      : box(to - from, high - bottom, depth, material, along, y, across));
  };
  piece(min, min + FRAME_T, 0, height);
  piece(max - FRAME_T, max, 0, height);
  piece(min, max, height - FRAME_T, height);

  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: createSignTexture(sign) }));
  board.name = `${id}_sign`;
  const face = outside - intoStairs * (DOOR_FRAME_OUT_M + 0.01);
  board.position.set(wall === 'east' ? face : (min + max) / 2, ground + height + 0.3, wall === 'east' ? (min + max) / 2 : face);
  board.rotation.y = { north: 0, south: Math.PI, east: -Math.PI / 2 }[wall];
  root.add(board);

  const clear = [min + FRAME_T, max - FRAME_T] as const;
  const look = { id, height: height - FRAME_T, color: leafColor, floor, ...(door.exitOnly ? { pushBar: true as const } : {}) };
  const hung: HingedDoorSpec = wall === 'east'
    ? { ...look, wall, zMin: clear[0], zMax: clear[1], roomX: roomSide, hinge: hinge === 'south' ? 'south' : 'north' }
    : { ...look, wall, xMin: clear[0], xMax: clear[1], roomZ: roomSide, hinge: hinge === 'east' ? 'east' : 'west' };
  return buildHingedDoor(root, physics, interactables, hung);
}
