import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS, TOOL_LABELS } from '../../src/sim/equipment';
import type { GameState, ToolId } from '../../src/sim/types';
import type { JobBoardView } from '../../src/ui/jobBoardModel';
import { JobBoardFace } from '../../src/world/jobBoardFace';
import {
  MAINTENANCE_CLEANING_SHELF,
  MAINTENANCE_DISPOSAL,
  MAINTENANCE_DOOR_ID,
  MAINTENANCE_KEY_BOARD,
  MAINTENANCE_MOP_BUCKET,
  MAINTENANCE_REST_SPOTS,
  MAINTENANCE_ROOM_BOUNDS,
  MAINTENANCE_TOOL_RACK,
} from '../../src/world/maintenanceCloset';
import { NORTH_WALL_BACK_Z } from '../../src/world/northAnnex';
import {
  MANAGER_BOOTH_BOUNDS,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { buildArcade, realPhysics, type StaticBox } from './buildArcade';
import { withTool } from '../sim/testHelpers';
import { createMock2dDocument } from './mock2d';
import { expectNavEdgesWalkable, walkGap } from './walkClearance';

function shiftState(tool: ToolId | null = null): GameState {
  return withTool(dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }), P, tool);
}

function aimFrom(eye: THREE.Vector3, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(eye);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

const centreOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
type Point = { x: number; z: number };

/** Builds the arcade under a 2D canvas mock and always restores the document. */
async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    mock.restore();
  }
}

function openMaintenanceDoor({ doors }: Arcade): void {
  const door = doors.get(MAINTENANCE_DOOR_ID);
  door.pivot.rotation.y = door.openAngle;
  door.pivot.updateMatrixWorld(true);
}

const occludersOf = ({ interactables }: Arcade) =>
  (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;

const { hooks } = MAINTENANCE_KEY_BOARD;
const { spots: rackSpots, standZ } = MAINTENANCE_TOOL_RACK;
/** Where the player stands to use each thing in the room. The mop has no stand in the plan: in front of it. */
const STANDS = {
  tool_spot_cabinetKey: MAINTENANCE_KEY_BOARD.stand,
  tool_spot_jukeboxKey: MAINTENANCE_KEY_BOARD.stand,
  tool_spot_toolkit: { x: rackSpots.toolkit, z: standZ },
  tool_spot_plunger: { x: rackSpots.plunger, z: standZ },
  tool_spot_wireClippers: { x: rackSpots.wireClippers, z: standZ },
  tool_spot_repairKit: { x: rackSpots.repairKit, z: standZ },
  tool_spot_mop: { x: MAINTENANCE_MOP_BUCKET.x, z: MAINTENANCE_MOP_BUCKET.z + 0.7 },
  garbage_disposal: MAINTENANCE_DISPOSAL.stand,
} as const satisfies Record<string, Point>;

/** The colliders a standing body can touch: not the floors under it or anything over its head. */
const bodyBoxes = (boxes: StaticBox[]) => boxes.filter(b => b.y + b.hy > 0 && b.y - b.hy < 1.8);

const { managerX, managerZ, minZ: boothMinZ } = MANAGER_BOOTH_BOUNDS;
/** Where a player stands at the booth's customer-side counter, eye 1.6 m. */
const COUNTER_FRONT = new THREE.Vector3(managerX, 1.6, boothMinZ - 0.5);

describe('maintenance room (V3B2, grown in V4B)', () => {
  it('is about twice the old floor area, behind the North wall and clear of the entrance', async () => {
    const mock = createMock2dDocument();
    try {
      const arcade = await buildArcade();
      const { staticBoxes, doors } = arcade;
      const b = MAINTENANCE_ROOM_BOUNDS;
      expect(b.maxZ).toBeLessThanOrEqual(-23);
      expect(b).toEqual({
        minX: -9.0, maxX: -3.7, minZ: -27.3, maxZ: -23.0, doorXMin: -7.95, doorXMax: -6.45, doorHeight: 2.6,
      });
      const area = (b.maxX - b.minX) * (NORTH_WALL_BACK_Z - b.minZ);
      expect(area).toBeCloseTo(20.14, 6);
      expect(area).toBeGreaterThanOrEqual(1.9 * 3.5 * 2.9);

      // Its three own walls are colliders and occluders; the East one ends short of the entrance frame (x -3.3).
      const occluders = [...occludersOf(arcade)].map(o => new THREE.Box3().setFromObject(o));
      const walls = [
        { name: 'west', x: b.minX - 0.17, z: -25 },
        { name: 'east', x: b.maxX + 0.17, z: -25 },
        { name: 'back', x: -6.35, z: b.minZ - 0.17 },
      ];
      for (const { name, x, z } of walls) {
        const wall = staticBoxes.find(s => s.hy > 1.5 && Math.abs(s.x - x) < 0.01 + (name === 'back' ? s.hx : 0) &&
          Math.abs(s.z - z) < 0.01 + (name === 'back' ? 0 : s.hz));
        expect(wall, name).toBeDefined();
        expect(occluders.some(o => o.containsPoint(new THREE.Vector3(x, 1.65, z))), name).toBe(true);
        if (name === 'east') {
          expect(wall!.x + wall!.hx).toBeCloseTo(-3.36, 6);
          expect(wall!.x + wall!.hx).toBeLessThan(-3.3);
        }
      }
      expect(b.doorXMin).toBeGreaterThan(b.minX);
      expect(b.doorXMax).toBeLessThan(b.maxX);
      expect(b.doorXMax - b.doorXMin).toBeGreaterThanOrEqual(1.2);
      const doorX = (b.doorXMin + b.doorXMax) / 2;
      expect(Math.hypot(doorX - managerX, -23 - managerZ)).toBeLessThan(10);

      // A floor collider with its top at y = -0.05 covers the whole room floor.
      const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
      for (const [x, z] of [[b.minX - 0.3, b.minZ - 0.3], [b.maxX + 0.3, b.minZ - 0.3], [b.minX + 0.05, b.maxZ - 0.2],
        [b.maxX - 0.05, b.maxZ - 0.2], [doorX, b.maxZ - 0.2]]) {
        expect(floors.some(f => Math.abs(f.x - x) <= f.hx && Math.abs(f.z - z) <= f.hz), `${x},${z}`).toBe(true);
      }
      // Only the door itself (V3C) stands in the doorway below the lintel.
      const door = staticBoxes[doors.get('closet_door').collider.id - 1];
      expect(staticBoxes.filter(s => s.y - s.hy < 2.5 && s.y + s.hy > 0 &&
        Math.abs(s.x - doorX) < s.hx + 0.5 && Math.abs(s.z - -23.25) < s.hz + 0.25)).toEqual([door]);
      // The door frame trim is solid too: a thin collider on each jamb.
      for (const jx of [b.doorXMin + 0.03, b.doorXMax - 0.03]) {
        expect(staticBoxes.some(s => Math.abs(s.x - jx) < 1e-6 && s.hx <= 0.05 && s.y - s.hy <= 0 &&
          s.y + s.hy >= b.doorHeight - 0.01 && Math.abs(s.z - -23.25) <= s.hz), `jamb at x=${jx}`).toBe(true);
      }
      // ...but the wall either side of it is still solid.
      for (const x of [b.doorXMin - 0.3, b.doorXMax + 0.3, -21, 10]) {
        expect(staticBoxes.some(s => s.y - s.hy < 1 && s.y + s.hy > 1 &&
          Math.abs(s.x - x) <= s.hx && Math.abs(s.z - -23.25) <= s.hz), `wall at x=${x}`).toBe(true);
      }
    } finally {
      mock.restore();
    }
  });

  it('maintenance room doorway edge is walkable through its door, for the nav sweep and the real player collider', async () => {
    const mock = createMock2dDocument();
    try {
      const { interactables, staticBoxes, doors } = await buildArcade();
      const guard = createGuardNavigationGraph();
      const b = MAINTENANCE_ROOM_BOUNDS;
      const inside = guard.findIndex(n => n.z < -23 && n.x > b.minX && n.x < b.maxX);
      expect(inside).toBeGreaterThanOrEqual(0);
      expect(guard[inside].z).toBeGreaterThan(b.minZ);
      const front = guard[inside].neighbors.find(j => guard[j].z > -23);
      expect(front).toBeDefined();
      // Closed: only a planner that can open the door passes. Open: anyone does.
      const door = doors.get('closet_door');
      for (const [from, to] of [[guard[front!], guard[inside]], [guard[inside], guard[front!]]]) {
        expect(interactables.canWalk(from, to)).toBe(false);
        expect(interactables.canWalk(from, to, isGuardOpenableDoor)).toBe(true);
      }
      expect(interactables.blockingDoors(guard[front!], guard[inside])).toEqual(['closet_door']);
      door.pivot.rotation.y = door.openAngle;
      door.pivot.updateMatrixWorld(true);
      expect(interactables.canWalk(guard[front!], guard[inside])).toBe(true);
      expect(interactables.canWalk(guard[inside], guard[front!])).toBe(true);
      // The front node joins the lobby graph.
      expect(guard[front!].neighbors.some(j => j < 37)).toBe(true);

      const { physics, setDoorCollider } = await realPhysics(staticBoxes);
      try {
        const walkIn = () => {
          physics.setPlayerPosition(guard[front!].x, 0, guard[front!].z);
          for (let i = 0; i < 80; i++) {
            expect(physics.movePlayer(new THREE.Vector3(0, 0, -0.05)).y).toBeCloseTo(0);
          }
          return physics.getPlayerPosition().z;
        };
        expect(walkIn()).toBeGreaterThan(-23.3); // stopped by the closed door
        setDoorCollider(door, false);
        const z = walkIn();
        expect(z).toBeLessThan(-24.5);
        expect(z).toBeGreaterThan(b.minZ);
      } finally {
        physics.dispose();
      }
    } finally {
      mock.restore();
    }
  });

  it('keeps its door, now labelled Maintenance Door; customers never enter', () => withArcade((arcade) => {
    const { registered, doors, interactables, world } = arcade;
    expect(MAINTENANCE_DOOR_ID).toBe('closet_door');
    const door = doors.get(MAINTENANCE_DOOR_ID);
    expect(door.pivot).toBe(registered(MAINTENANCE_DOOR_ID));
    expect(door.pivot.position.x).toBeGreaterThan(-6.6); // hung on the East jamb
    expect(interactables.update(
      aimFrom(new THREE.Vector3(-7.2, 1.65, -21.8), centreOf(door.pivot)), shiftState(), P)?.prompt)
      .toBe('[E] Open Maintenance Door');
    const b = MAINTENANCE_ROOM_BOUNDS;
    expect(createCustomerNavigationGraph().some(n => n.x > b.minX && n.x < b.maxX && n.z < b.maxZ)).toBe(false);
    world.updateOuterDoorTraffic([{ x: -7.2, z: -22.8 }], { x: 0, z: 0 }, []);
    expect(world.isDoorOpen(MAINTENANCE_DOOR_ID)).toBe(false);
  }));

  it('the key board holds the Cabinet Key and the Jukebox Key; the booth hook is gone', () => withArcade((arcade) => {
    const { registered, scene, staticBoxes } = arcade;
    for (const tool of ['cabinetKey', 'jukeboxKey'] as const) {
      const hook = new THREE.Vector3(hooks[tool], MAINTENANCE_KEY_BOARD.y, MAINTENANCE_KEY_BOARD.z);
      expect(centreOf(registered(`tool_spot_${tool}`)!).distanceTo(hook), tool).toBeLessThan(0.3);
      expect(centreOf(scene.getObjectByName(`tool_item_${tool}`)!).distanceTo(hook), tool).toBeLessThan(0.3);
    }
    const board = scene.getObjectByName('maintenance_room_key_board')!;
    const bounds = new THREE.Box3().setFromObject(board);
    expect(bounds.max.z).toBeCloseTo(NORTH_WALL_BACK_Z, 6);
    expect([bounds.min.x, bounds.max.x]).toEqual([expect.closeTo(-8.9, 6), expect.closeTo(-8.1, 6)]);
    // One label under each hook, on the board, facing the room.
    const labels = board.children.filter(o => o.name === 'maintenance_label').sort((a, z) => a.position.x - z.position.x);
    expect(labels.map(l => l.position.x)).toEqual([hooks.cabinetKey, hooks.jukeboxKey]);
    for (const label of labels) {
      expect(label.position.y).toBeLessThan(MAINTENANCE_KEY_BOARD.y);
      expect(new THREE.Vector3(0, 0, 1).transformDirection(label.matrixWorld).z).toBeCloseTo(-1, 6);
      const rect = new THREE.Box3().setFromObject(label);
      expect(rect.min.x >= bounds.min.x && rect.max.x <= bounds.max.x && rect.min.y >= bounds.min.y).toBe(true);
    }
    // Nothing is left at the booth's customer side, prop or collider.
    const booth = { x: -9.75, z: -16.45 };
    for (const tool of TOOL_IDS) {
      const c = centreOf(registered(`tool_spot_${tool}`)!);
      expect(Math.hypot(c.x - booth.x, c.z - booth.z), tool).toBeGreaterThan(2);
    }
    expect(walkGap(booth, booth, bodyBoxes(staticBoxes))).toBeGreaterThan(0.2);
  }));

  it('the rack holds the toolkit, plunger, clippers and electrical kit under their labels, with the mop bucket beside it', () =>
    withArcade((arcade) => {
      const { registered, scene, staticBoxes } = arcade;
      const b = MAINTENANCE_ROOM_BOUNDS;
      const texts = (plate: THREE.Object3D) => (((plate as THREE.Mesh).material as THREE.MeshBasicMaterial).map!.image as
        { getContext: () => { fillText: ReturnType<typeof vi.fn> } }).getContext().fillText.mock.calls.map(([t]) => t);
      const pegboard = scene.getObjectByName('maintenance_room_pegboard')!;
      const labels = pegboard.children.filter(o => o.name === 'maintenance_label');
      expect(labels).toHaveLength(4);
      for (const tool of ['toolkit', 'plunger', 'wireClippers', 'repairKit'] as const) {
        const label = labels.find(l => l.position.x === rackSpots[tool])!;
        expect(texts(label), tool).toEqual([TOOL_LABELS[tool].toUpperCase()]);
        expect(label.position.y).toBe(1.9);
        const item = new THREE.Box3().setFromObject(scene.getObjectByName(`tool_item_${tool}`)!);
        expect(item.getCenter(new THREE.Vector3()).x, tool).toBeCloseTo(rackSpots[tool], 2);
        expect(item.max.y, tool).toBeLessThan(1.85);
        expect(item.min.z, tool).toBeGreaterThan(b.minZ);
        const onBench = tool === 'toolkit' || tool === 'repairKit';
        if (onBench) expect(item.min.y, tool).toBeCloseTo(MAINTENANCE_TOOL_RACK.benchH, 6);
        else expect(item.min.y, tool).toBeGreaterThan(MAINTENANCE_TOOL_RACK.benchH + 0.2);
      }
      expect(staticBoxes).toContainEqual({ x: -7.2, y: 0.45, z: -27.075, hx: 1.3, hy: 0.45, hz: 0.225 });
      expect(staticBoxes).toContainEqual({ x: -5.55, y: 0.2, z: -26.95, hx: 0.23, hy: 0.2, hz: 0.23 });
      const mop = centreOf(registered('tool_spot_mop')!);
      expect([mop.x, mop.z]).toEqual([expect.closeTo(-5.55, 6), expect.closeTo(-26.95, 6)]);
      const mopLabel = scene.children.find(o => o.name === 'maintenance_label')!;
      expect(texts(mopLabel)).toEqual(['MOP']);
      expect([mopLabel.position.x, mopLabel.position.y]).toEqual([-5.55, 1.6]);
    }));

  it('the shelf of cleaning goods, disposal, rack and bench fill exactly their colliders and occlude', () => withArcade((arcade) => {
    const { scene, staticBoxes } = arcade;
    const occluders = occludersOf(arcade);
    const props = {
      cleaning_shelf: MAINTENANCE_CLEANING_SHELF,
      disposal: MAINTENANCE_DISPOSAL,
      tool_rack: { x: -7.2, z: -27.075, w: 2.6, d: 0.45, h: 0.9 },
      bench: { x: -8.8, z: -25.7, w: 0.4, d: 1.8, h: 0.45 },
    };
    for (const [name, { x, z, w, d, h }] of Object.entries(props)) {
      const prop = scene.getObjectByName(`maintenance_room_${name}`)!;
      expect(occluders.has(prop), name).toBe(true);
      const box = new THREE.Box3().setFromObject(prop);
      expect([...box.min.toArray(), ...box.max.toArray()], name).toEqual(
        [x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2].map(v => expect.closeTo(v, 2)));
      expect(staticBoxes, name).toContainEqual({ x, y: h / 2, z, hx: w / 2, hy: h / 2, hz: d / 2 });
    }
  }));

  it.each(['closed', 'open'])('every tool spot and the disposal is aimable from its stand point (door %s)', (doorState) =>
    withArcade((arcade) => {
      const { interactables, registered } = arcade;
      if (doorState === 'open') openMaintenanceDoor(arcade);
      const b = MAINTENANCE_ROOM_BOUNDS;
      const state = shiftState();
      // V3C2: the Skimmer's spot is the security room shelf (tests/world/securityRoom.test.ts).
      const placed = TOOL_IDS.filter(tool => tool !== 'skimmer').map(tool => `tool_spot_${tool}`);
      expect(Object.keys(STANDS)).toEqual(expect.arrayContaining(placed));
      for (const [id, stand] of Object.entries(STANDS)) {
        const spot = registered(id)!;
        expect(spot, id).toBeDefined();
        if (id.startsWith('tool_spot_')) expect(spot.name).toBe(id);
        expect(occludersOf(arcade).has(spot), id).toBe(true);
        const eye = new THREE.Vector3(stand.x, 1.65, stand.z);
        const centre = centreOf(spot);
        expect(eye.distanceTo(centre), id).toBeLessThanOrEqual(3.0);
        expect(centre.x > b.minX && centre.x < b.maxX && centre.z > b.minZ && centre.z < -23.5, id).toBe(true);
        const hit = interactables.update(aimFrom(eye, centre), state, P);
        expect(hit?.id, id).toBe(id);
        if (id.startsWith('tool_spot_')) expect(hit!.actionable, id).toBe(true);
      }
      const skimmer = centreOf(registered('tool_spot_skimmer')!);
      expect(skimmer.x > b.minX && skimmer.x < b.maxX && skimmer.z > b.minZ && skimmer.z < b.maxZ).toBe(false);
    }));

  it('every stand point is walkable from the room node and clear of solids', () => withArcade((arcade) => {
    const { interactables, staticBoxes, doors } = arcade;
    const room = createGuardNavigationGraph()[50];
    expect([room.x, room.z]).toEqual([expect.closeTo(-7.2, 6), expect.closeTo(-24.6, 6)]);
    const solids = bodyBoxes(staticBoxes);
    const points: [string, Point][] = [
      ...Object.entries(STANDS),
      ...MAINTENANCE_REST_SPOTS.map(({ approach }, i): [string, Point] => [`rest approach ${i}`, approach]),
    ];
    for (const [name, point] of points) {
      expect(interactables.canWalk(room, point), name).toBe(true);
      expect(walkGap(point, point, solids), name).toBeGreaterThanOrEqual(0.35 - 1e-9);
    }
    // The leaf's sweep, x -7.89..-6.51 and z -24.88..-23.5, holds nothing but the closed leaf's own thickness.
    const own = staticBoxes[doors.get(MAINTENANCE_DOOR_ID).collider.id - 1];
    expect(staticBoxes.filter(s => s !== own && s.y + s.hy > 0 && s.y - s.hy < 2.5 &&
      s.x + s.hx > -7.89 + 1e-6 && s.x - s.hx < -6.51 - 1e-6 && s.z + s.hz > -24.88 && s.z - s.hz < -23.52)).toEqual([]);
  }));

  it('has three rest spots on the bench, each facing the room from its approach', () => {
    expect(MAINTENANCE_REST_SPOTS).toEqual([-26.2, -25.7, -25.2].map(z => ({
      x: -8.78, z, yaw: Math.PI / 2, approach: { x: -8.2, z },
    })));
  });

  it('every nav edge stays walkable', () => withArcade((arcade) => {
    expectNavEdgesWalkable(arcade);
    // Customers' arcade edges are walkable with every door shut too.
    const nodes = createArcadeNavigationGraph();
    nodes.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(arcade.interactables.canWalk(node, nodes[j]), `arcade ${i} -> ${j}`).toBe(true);
      }
    });
  }));

  it('shows each item on its spot only while it is not carried, touching visibility only on change', async () => {
    const mock = createMock2dDocument();
    try {
      const { populated, registered } = await buildArcade();
      const items = Object.fromEntries(TOOL_IDS.map(tool => {
        const item = registered(`tool_spot_${tool}`)!.getObjectByName(`tool_item_${tool}`);
        expect(item, tool).toBeDefined();
        return [tool, item!];
      })) as Record<ToolId, THREE.Object3D>;
      const staff = (tool: ToolId | null) => shiftState(tool).players[P].staff;
      populated.toolSpots.sync(staff(null));
      for (const tool of TOOL_IDS) expect(items[tool].visible, tool).toBe(true);
      populated.toolSpots.sync(staff('toolkit'));
      expect(items.toolkit.visible).toBe(false);
      expect(items.cabinetKey.visible).toBe(true);
      expect(items.mop.visible).toBe(true);
      expect(items.skimmer.visible).toBe(true);

      // A tool in the locker is off its spot too.
      populated.toolSpots.sync(staff(null), 'mop');
      expect(items.mop.visible).toBe(false);
      expect(items.toolkit.visible).toBe(true);
      // So are those on a storage shelf.
      populated.toolSpots.sync(staff(null), 'mop', ['repairKit', 'skimmer']);
      expect(TOOL_IDS.filter((tool) => !items[tool].visible)).toEqual(['mop', 'skimmer', 'repairKit']);
      populated.toolSpots.sync(staff('toolkit'));

      // An unchanged sync never writes visible (a hand-set value survives it).
      items.mop.visible = false;
      populated.toolSpots.sync(staff('toolkit'));
      expect(items.mop.visible).toBe(false);
    } finally {
      mock.restore();
    }
  });
});

describe('wall job board (V3B2)', () => {
  it('hangs 2.4 x 1.4 m on the divider behind the manager, bottom edge about 2.0 m, with no separate sign', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, scene, interactables } = await buildArcade();
      const board = registered('job_board')!;
      const bounds = new THREE.Box3().setFromObject(board);
      const size = bounds.getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(2.4, 1);
      expect(size.y).toBeCloseTo(1.4, 1);
      expect(bounds.min.y).toBeGreaterThanOrEqual(1.9);
      expect(bounds.min.y).toBeLessThanOrEqual(2.1);
      expect((bounds.min.x + bounds.max.x) / 2).toBeCloseTo(managerX, 1);
      expect(bounds.max.z).toBeCloseTo(MANAGER_BOOTH_BOUNDS.maxZ, 2);
      expect(bounds.min.z).toBeGreaterThan(MANAGER_BOOTH_BOUNDS.maxZ - 0.15);
      expect(scene.getObjectByName('job_board_sign')).toBeUndefined();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.has(board)).toBe(true);
    } finally {
      mock.restore();
    }
  });

  it('job_board is hit from the counter-front stand point (beyond 3.0 m) and still at 4.4 m', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, interactables } = await buildArcade();
      const centre = centreOf(registered('job_board')!);
      const state = createInitialState(() => 0.5);
      expect(COUNTER_FRONT.distanceTo(centre)).toBeGreaterThan(3.0);
      expect(interactables.update(aimFrom(COUNTER_FRONT, centre), state, P))
        .toEqual({ id: 'job_board', prompt: '[E] Job Board', actionable: true });

      // Step back from the counter along the board's axis until the board is 4.4 m away.
      const dy = centre.y - COUNTER_FRONT.y;
      const back = new THREE.Vector3(managerX, COUNTER_FRONT.y, centre.z - Math.sqrt(4.4 ** 2 - dy ** 2));
      expect(back.distanceTo(centre)).toBeCloseTo(4.4, 3);
      // The near face is a few centimetres closer than the centre.
      expect(interactables.update(aimFrom(back, centre), state, P)?.id).toBe('job_board');
      const tooFar = new THREE.Vector3(managerX, COUNTER_FRONT.y, centre.z - Math.sqrt(4.7 ** 2 - dy ** 2));
      expect(interactables.update(aimFrom(tooFar, centre), state, P)).toBeNull();
    } finally {
      mock.restore();
    }
  });

  it('manager does not occlude the board, and stays aimable himself', async () => {
    const mock = createMock2dDocument();
    try {
      const { registered, interactables } = await buildArcade();
      const board = registered('job_board')!;
      const bounds = new THREE.Box3().setFromObject(board);
      const manager = registered('manager')!;
      const managerTop = new THREE.Box3().setFromObject(manager).max.y;
      const state = createInitialState(() => 0.5);
      // Aim across the board's lower edge, the line that passes closest over the manager's head.
      for (const x of [bounds.min.x + 0.1, managerX, bounds.max.x - 0.1]) {
        const target = new THREE.Vector3(x, bounds.min.y + 0.05, bounds.max.z);
        const t = (managerZ - COUNTER_FRONT.z) / (target.z - COUNTER_FRONT.z);
        expect(COUNTER_FRONT.y + t * (target.y - COUNTER_FRONT.y), `ray height over the manager at x=${x}`)
          .toBeGreaterThan(managerTop);
        expect(interactables.update(aimFrom(COUNTER_FRONT, target), state, P)?.id, `x=${x}`).toBe('job_board');
      }
      expect(interactables.update(aimFrom(COUNTER_FRONT, new THREE.Vector3(managerX, 1.4, managerZ)), state, P)?.id)
        .toBe('manager');
    } finally {
      mock.restore();
    }
  });
});

describe('JobBoardFace', () => {
  const view = (statuses: JobBoardView['jobs'][number]['status'][]): JobBoardView => ({
    jobs: statuses.map((status, i) => ({ label: `Job ${i} — 30 Tickets`, status })),
    extra: null, bonusAwarded: false, bonusLabel: '', newJobsComing: false,
  });

  it('JobBoardFace.update with an unchanged view does not redraw', () => {
    const mock = createMock2dDocument();
    try {
      const draw = vi.fn();
      const face = new JobBoardFace({ draw });
      const texture = ((face.object.getObjectByName('job_board_face') as THREE.Mesh)
        .material as THREE.MeshBasicMaterial).map!;
      const drawsBefore = draw.mock.calls.length;
      const versionBefore = texture.version;

      face.update(view(['open', 'open']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 1);
      expect(texture.version).toBe(versionBefore + 1);
      expect(draw.mock.lastCall![1]).toEqual([
        { text: 'Job 0 — 30 Tickets', tag: 'OPEN' }, { text: 'Job 1 — 30 Tickets', tag: 'OPEN' },
      ]);

      // A fresh but equal view object is no change.
      face.update(view(['open', 'open']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 1);
      expect(texture.version).toBe(versionBefore + 1);

      face.update(view(['open', 'done']));
      expect(draw.mock.calls.length).toBe(drawsBefore + 2);
      expect(texture.version).toBe(versionBefore + 2);
      face.dispose();
    } finally {
      mock.restore();
    }
  });

  it('draws the JOB BOARD header and every job line with its tag', () => {
    const mock = createMock2dDocument();
    try {
      const face = new JobBoardFace();
      face.update(view(['open', 'done']));
      const material = (face.object.getObjectByName('job_board_face') as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const ctx = (material.map!.image as { getContext: () => { fillText: ReturnType<typeof vi.fn> } })
        .getContext();
      const texts = ctx.fillText.mock.calls.map(([text]) => text);
      expect(texts).toContain('JOB BOARD');
      expect(texts).toEqual(expect.arrayContaining(['OPEN', 'DONE']));
      expect(texts.join(' ')).toContain('Job 0');
      expect(texts.join(' ')).toContain('Job 1');
      face.dispose();
    } finally {
      mock.restore();
    }
  });

  it('dispose frees its geometry, materials and texture and leaves the scene', () => {
    const mock = createMock2dDocument();
    try {
      const face = new JobBoardFace();
      const parent = new THREE.Group();
      parent.add(face.object);
      const disposed: string[] = [];
      face.object.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.addEventListener('dispose', () => disposed.push('geometry'));
        for (const m of [o.material].flat()) {
          m.addEventListener('dispose', () => disposed.push('material'));
          const map = (m as THREE.MeshBasicMaterial).map;
          map?.addEventListener('dispose', () => disposed.push('texture'));
        }
      });
      face.dispose();
      expect(face.object.parent).toBeNull();
      expect(disposed).toContain('geometry');
      expect(disposed).toContain('material');
      expect(disposed).toContain('texture');
    } finally {
      mock.restore();
    }
  });
});
