import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID, TOTAL_ARCADE_CABINET_SLOTS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { CROWD_BODY_RADIUS_M, ONE_PERSON_GAP_M } from '../../src/world/crowd';
import { FIRE_STAIRS, distanceOnFloor, placeOfFeet, type XZ } from '../../src/world/floors';
import { planRoute } from '../../src/world/navPlan';
import { createCustomerNpcState, stepNpcAgent } from '../../src/world/npcs';
import {
  CLAW_MACHINE_PLACEMENTS,
  SOUTH_HALL_EAST_SPINE,
  SOUTH_HALL_SPINE,
  SOUTH_RESTROOM_ANNEX_BOUNDS,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { buildArcade, buildWorld, type StaticBox } from './buildArcade';
import { guardArcade, startAgain } from './guardArcade';
import { createMock2dDocument } from './mock2d';

/** Slots 40-42 West of the South restroom doorway, 43-45 East of it. */
const ROW_XS = [-7.3, -5.5, -3.7, 2.7, 4.5, 6.3];
const ROW_Z = 14.5;
const FIRST_ROW_SLOT = 40;
/** The slots on the spines' South sides, facing the snack lounge, and the customers' node each is reached from. */
const SOUTH_FACING = [
  { slot: 46, x: -6.4, node: 14 }, { slot: 47, x: -4.6, node: 15 },
  { slot: 48, x: 3.6, node: 83 }, { slot: 49, x: 5.4, node: 83 },
];
const NEW_SLOTS = [48, 49] as const;
/** Where slots 0-47 stood before the East island was made whole, and which way each faces. */
const V8_SLOTS: readonly (readonly [x: number, z: number, faces: 'N' | 'E' | 'S' | 'W'])[] = [
  [-8.55, -8.7, 'W'], [-8.55, -6.9, 'W'], [-8.55, -5.1, 'W'], [-8.55, -3.3, 'W'],
  [-7.45, -8.7, 'E'], [-7.45, -6.9, 'E'], [-7.45, -5.1, 'E'], [-7.45, -3.3, 'E'],
  [3.45, -8.7, 'W'], [3.45, -6.9, 'W'], [3.45, -5.1, 'W'], [3.45, -3.3, 'W'],
  [4.55, -8.7, 'E'], [4.55, -6.9, 'E'], [4.55, -5.1, 'E'], [4.55, -3.3, 'E'],
  [-8, 4.95, 'N'], [-6.2, 4.95, 'N'], [-4.4, 4.95, 'N'], [-2.6, 4.95, 'N'],
  [2.6, 4.95, 'N'], [4.4, 4.95, 'N'], [6.2, 4.95, 'N'], [8, 4.95, 'N'],
  [12.1, -10, 'W'], [12.1, -8.2, 'W'], [12.1, 6.4, 'W'], [12.1, 8.2, 'W'],
  [-23.55, -17.8, 'W'], [-23.55, -16, 'W'], [-23.55, -14.2, 'W'], [-22.45, -17.8, 'E'],
  [-22.45, -16, 'E'], [-22.45, -14.2, 'E'], [-23.55, -7, 'W'], [-23.55, -5.2, 'W'],
  [-23.55, -3.4, 'W'], [-22.45, -7, 'E'], [-22.45, -5.2, 'E'], [-22.45, -3.4, 'E'],
  [-7.3, 14.5, 'N'], [-5.5, 14.5, 'N'], [-3.7, 14.5, 'N'], [2.7, 14.5, 'N'],
  [4.5, 14.5, 'N'], [6.3, 14.5, 'N'], [-6.4, 15.66, 'S'], [-4.6, 15.66, 'S'],
];
const FACING = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 };
const SOUTH_FACING_Z = 15.66;
/** The two snack booths, as built. */
const SNACK_BOOTH_XS = [-9.5, 7.5];

interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }

const rect = (b: StaticBox): Rect => ({ minX: b.x - b.hx, maxX: b.x + b.hx, minZ: b.z - b.hz, maxZ: b.z + b.hz });

/** Floor-plan gap between two rectangles (0 when they overlap). */
const gap = (a: Rect, b: Rect) => Math.hypot(
  Math.max(0, a.minX - b.maxX, b.minX - a.maxX),
  Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ),
);

async function withArcade(run: (arcade: Awaited<ReturnType<typeof buildArcade>>) => void) {
  const mock = createMock2dDocument();
  try {
    run(await buildArcade());
  } finally {
    mock.restore();
  }
}

/** The one cabinet-sized collider standing at (x, z). */
function cabinetBox(boxes: StaticBox[], x: number, z = ROW_Z): StaticBox {
  const found = boxes.filter(b => Math.abs(b.x - x) < 1e-6 && Math.abs(b.z - z) < 1e-6);
  expect(found, `collider at x=${x}`).toHaveLength(1);
  return found[0];
}

/** Nothing solid within a padded body radius of the spot. */
function expectClearToStand(boxes: StaticBox[], spot: THREE.Vector3, label: string) {
  expect(boxes.filter(b => b.y > 0 && b.y - b.hy < 1.8 &&
    Math.abs(b.x - spot.x) < b.hx + 0.3 && Math.abs(b.z - spot.z) < b.hz + 0.3), label).toEqual([]);
}

/** Nothing else solid stands inside the cabinet's footprint. What is over its top, as the ceiling is, does not. */
function expectOwnFootprint(boxes: StaticBox[], box: StaticBox) {
  expect(boxes.filter(b => b !== box && b.y + b.hy > 0 && b.y - b.hy < box.y + box.hy && gap(rect(b), rect(box)) === 0)).toEqual([]);
}

describe('South Hall cabinet rows (V3B2, V4A, V9)', () => {
  it('50 slots', () => {
    expect(TOTAL_ARCADE_CABINET_SLOTS).toBe(50);
  });

  it('cabinet economy arrays have length 50 after START_RUN', () => {
    const state = dispatch(createInitialState(() => 0.5), { type: 'START_RUN' }, () => 0.5);
    const { coinBoxCents, hopperTickets, hopperPulledTickets, broken, boostRunsLeft } = state.cabinets;
    for (const array of [coinBoxCents, hopperTickets, hopperPulledTickets, broken, boostRunsLeft,
      state.cabinetRecords, state.machineSlotAssignment]) {
      expect(array).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
    }
  });

  it('slots 0-47 stand where they stood', async () => {
    await withArcade(({ registered }) => {
      V8_SLOTS.forEach(([x, z, faces], slot) => {
        const { position, rotation } = registered(`cabinet_${slot}`)!;
        expect([position.x, position.y, position.z, rotation.y], `slot ${slot}`).toEqual([x, 0, z, FACING[faces]]);
      });
    });
  });

  it('two solid rows of three face North at 1.8 m spacing', async () => {
    await withArcade(({ staticBoxes, populated, registered }) => {
      expect(populated.cabinetAnchors).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
      ROW_XS.forEach((x, i) => {
        const slot = FIRST_ROW_SLOT + i;
        const cabinet = registered(`cabinet_${slot}`)!;
        expect(cabinet.position.x).toBeCloseTo(x);
        expect(cabinet.position.z).toBeCloseTo(ROW_Z);
        expect(cabinet.rotation.y).toBeCloseTo(Math.PI);
        const box = cabinetBox(staticBoxes, x);
        expect(box).toMatchObject({ y: 1, hx: 0.52, hy: 1, hz: 0.5 });
        expectOwnFootprint(staticBoxes, box);
      });
    });
  });

  it.each([
    ['West', () => SOUTH_HALL_SPINE, -5.5, -3.1],
    ['East', () => SOUTH_HALL_EAST_SPINE, 4.5, 6.9],
  ] as const)('the %s row has a 2.25 m spine behind it like the islands', async (_name, spec, spineX, gapX) => {
    expect(spec()).toEqual({ x: spineX, z: 15.08, w: 5.2, d: 0.14 });
    await withArcade(({ scene, staticBoxes, interactables }) => {
      const boxes = staticBoxes.filter(b => b.x === spineX && b.z === 15.08);
      expect(boxes).toEqual([{ x: spineX, y: 1.125, z: 15.08, hx: 2.6, hy: 1.125, hz: 0.07 }]);
      const meshesAt = (y: number) => scene.children.flatMap(o =>
        o instanceof THREE.Mesh && o.position.x === spineX && o.position.z === 15.08 && o.position.y === y ? [o] : []);
      const [spine, ...rest] = meshesAt(1.125);
      expect(rest).toEqual([]);
      expect(spine.geometry.parameters).toMatchObject({ width: 5.2, height: 2.25, depth: 0.14 });
      const [bar] = meshesAt(2.28);
      expect((bar.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xff2a9d);
      // It blocks sight between the hall and the lounge, past the end of the row.
      expect(interactables.hasLineOfSight(new THREE.Vector3(gapX, 1.6, 13), new THREE.Vector3(gapX, 1.6, 17))).toBe(false);
    });
  });

  it("slots 46 to 49 face the snack lounge on the spines' south sides", async () => {
    await withArcade(({ staticBoxes, registered }) => {
      const booths = SNACK_BOOTH_XS.map(x => rect(staticBoxes.find(b => b.x === x && b.z === 21.4)!));
      for (const { slot, x } of SOUTH_FACING) {
        const cabinet = registered(`cabinet_${slot}`)!;
        expect(cabinet.position.x).toBeCloseTo(x);
        expect(cabinet.position.z).toBeCloseTo(SOUTH_FACING_Z);
        expect(cabinet.rotation.y).toBe(0);
        const box = cabinetBox(staticBoxes, x, SOUTH_FACING_Z);
        expect(box).toMatchObject({ y: 1, hx: 0.52, hy: 1, hz: 0.5 });
        expectOwnFootprint(staticBoxes, box);
        for (const booth of booths) expect(gap(rect(box), booth)).toBeGreaterThanOrEqual(1);
      }
    });
  });

  it("the play spots of slots 46 to 49 are walkable from the customers' nearest node", async () => {
    await withArcade(({ interactables, staticBoxes, populated }) => {
      const nodes = createCustomerNavigationGraph();
      for (const { slot, x, node } of SOUTH_FACING) {
        const { position: spot, slotId } = populated.cabinetAnchors[slot];
        expect(slotId).toBe(`cabinet_${slot}`);
        const open = nodes.filter(n => !n.zone);
        expect(nodes.indexOf(open.reduce((best, n) => (distanceOnFloor(n, placeOfFeet(spot)) < distanceOnFloor(best, placeOfFeet(spot)) ? n : best))), slotId).toBe(node);
        expect(spot.x).toBeCloseTo(x);
        expect(spot.z).toBeCloseTo(SOUTH_FACING_Z + 1.18);
        expectClearToStand(staticBoxes, spot, slotId);
        expect(interactables.canWalk(nodes[node], placeOfFeet(spot)), slotId).toBe(true);
      }
    });
  });

  it('rows and spine block no nav edge', async () => {
    await withArcade(({ interactables, doors }) => {
      const arcade = createArcadeNavigationGraph();
      arcade.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, arcade[j]), `arcade ${i} -> ${j}`).toBe(true);
      });
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      });
    });
  });

  it('keeps at least 0.6 m clearance from prize claws and the south restroom approach', async () => {
    await withArcade(({ staticBoxes }) => {
      const claws = CLAW_MACHINE_PLACEMENTS.map(({ x, z }) => {
        const box = staticBoxes.find(b => Math.abs(b.x - x) < 1e-6 && Math.abs(b.z - z) < 1e-6)!;
        return rect(box);
      });
      // The doorway's own width, from the South promenade node (z = 18) to the door.
      const { doorXMin, doorXMax, minZ } = SOUTH_RESTROOM_ANNEX_BOUNDS;
      const approach: Rect = { minX: doorXMin, maxX: doorXMax, minZ: 18, maxZ: minZ };
      for (const x of ROW_XS) {
        const cabinet = rect(cabinetBox(staticBoxes, x));
        for (const claw of claws) expect(gap(cabinet, claw)).toBeGreaterThanOrEqual(0.6);
        expect(gap(cabinet, approach)).toBeGreaterThanOrEqual(0.6);
      }
    });
  });

  it("every row cabinet's play spot is walkable", async () => {
    await withArcade(({ interactables, staticBoxes, populated }) => {
      const nodes = createArcadeNavigationGraph();
      for (const anchor of populated.cabinetAnchors.slice(FIRST_ROW_SLOT, FIRST_ROW_SLOT + ROW_XS.length)) {
        const spot = new THREE.Vector3(anchor.position.x, 0, anchor.position.z);
        expect(spot.z).toBeCloseTo(ROW_Z - 1.18);
        expectClearToStand(staticBoxes, spot, anchor.slotId);
        // Reachable in a straight line from the nearest nav node.
        const nearest = nodes.reduce((best, node) =>
          Math.hypot(node.x - spot.x, node.z - spot.z) < Math.hypot(best.x - spot.x, best.z - spot.z) ? node : best);
        expect(interactables.canWalk(nearest, placeOfFeet(spot)), anchor.slotId).toBe(true);
      }
    });
  });
});

describe('the East island made whole (V9)', () => {
  /** The lanes round the island's South side: from the restroom's node past slots 48 and 49, and round the East end into the hall. */
  const LANE: readonly XZ[] = [{ x: -1, z: 18 }, { x: 4.5, z: 19 }, { x: 9.5, z: 19 }, { x: 9.5, z: 12 }];
  const inFrontOfRow: XZ = { x: 4.5, z: 13 };

  it('slots 48 and 49 are two different third copies, and every other game stands twice', async () => {
    await withArcade(({ interactables, populated }) => {
      const bySlot = Array.from({ length: TOTAL_ARCADE_CABINET_SLOTS }, (_, slot) => interactables.getSlotMachineId(`cabinet_${slot}`));
      expect(populated.cabinetAnchors.map((a) => a.machineId)).toEqual(bySlot);
      expect(bySlot[48]).not.toBe(bySlot[49]);
      for (const id of ALL_MACHINE_IDS) {
        expect(bySlot.filter((other) => other === id), id).toHaveLength(NEW_SLOTS.some((slot) => bySlot[slot] === id) ? 3 : 2);
      }
    });
  });

  it('each new slot has its record plate, OUT OF ORDER card, wrench, boost mark, ticket roll mark and live screen', async () => {
    const mock = createMock2dDocument();
    const { world, registered, interactables } = await buildWorld();
    try {
      const shown = (slot: number) => {
        const names: string[] = [];
        registered(`cabinet_${slot}`)!.traverse((o) => { if (o.visible && o.name) names.push(o.name); });
        return names;
      };
      const screen = (slot: number) => {
        let found: THREE.Mesh | undefined;
        registered(`cabinet_${slot}`)!.traverse((o) => { if (!found && o.userData.isLiveScreen) found = o as THREE.Mesh; });
        return { map: (found!.material as THREE.MeshBasicMaterial).map, attract: found!.userData.attractTexture as THREE.Texture };
      };
      const marks = (slot: number) => world.getFloorGroup(0).getObjectByName(`ticket_roll_mark_${slot}`)!;
      for (const slot of NEW_SLOTS) {
        const on = (wanted: number) => Array.from({ length: TOTAL_ARCADE_CABINET_SLOTS }, (_, i) => i === wanted);
        world.setCabinetStatus({ outOfOrder: on(slot), boosted: on(-1), jobTargets: new Set([slot]) });
        expect(shown(slot), `slot ${slot} broken`).toEqual(expect.arrayContaining(['record_plate', 'status_wrench']));
        expect(screen(slot).map, `slot ${slot} broken`).not.toBe(screen(slot).attract);
        world.setCabinetStatus({ outOfOrder: on(-1), boosted: on(slot), jobTargets: new Set() });
        expect(shown(slot), `slot ${slot} boosted`).toContain('status_sparkle');
        expect(shown(slot), `slot ${slot} mended`).not.toContain('status_wrench');
        expect(screen(slot).map, `slot ${slot} mended`).toBe(screen(slot).attract);
        const cabinet = registered(`cabinet_${slot}`)!;
        // The mark hangs on the cabinet's front, South of its middle.
        expect(marks(slot).position.x).toBeCloseTo(cabinet.position.x);
        expect(marks(slot).position.z).toBeGreaterThan(cabinet.position.z);
        const site = world.getWorkerSites().cabinets[slot];
        expect(site).toEqual({ x: cabinet.position.x, z: SOUTH_FACING_Z + 1.18, yaw: expect.any(Number) });
        expect(Math.cos(site.yaw)).toBeCloseTo(-1);
        // The crosshair of somebody at the stand is on it.
        const camera = new THREE.PerspectiveCamera();
        camera.position.set(site.x, 1.65, site.z);
        camera.lookAt(cabinet.position.x, 1.3, cabinet.position.z);
        camera.updateMatrixWorld(true);
        expect(interactables.update(camera, createInitialState(() => 0.5), LOCAL_PLAYER_ID)?.id).toBe(`cabinet_${slot}`);
      }
    } finally {
      mock.restore();
      vi.unstubAllGlobals();
    }
  }, 30_000);

  it('leaves room for two everywhere round it, and is a one-person gap nowhere', async () => {
    const mock = createMock2dDocument();
    const { world, staticBoxes } = await buildWorld();
    mock.restore();
    vi.unstubAllGlobals();
    const own = [cabinetBox(staticBoxes, 3.6, SOUTH_FACING_Z), cabinetBox(staticBoxes, 5.4, SOUTH_FACING_Z), cabinetBox(staticBoxes, 4.5, 15.08)];
    const row = [2.7, 4.5, 6.3].map((x) => cabinetBox(staticBoxes, x));
    const others = staticBoxes.filter((b) => b.y + b.hy > 0.1 && b.y - b.hy < 1.9 && ![...own, ...row].includes(b));
    for (const box of own) for (const other of others) {
      expect(gap(rect(box), rect(other)), `${box.x}, ${box.z} and ${other.x}, ${other.z}`).toBeGreaterThanOrEqual(ONE_PERSON_GAP_M);
    }
    const floor = world.getStaticFloor();
    LANE.slice(1).forEach((to, i) => {
      const from = LANE[i];
      for (let t = 0; t <= 1; t += 0.02) {
        const [x, z] = [from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t];
        expect(floor.blockedDisc(x, z, CROWD_BODY_RADIUS_M), `${x}, ${z}`).toBe(false);
        for (let turned = 0; turned < 180; turned += 5) {
          const angle = THREE.MathUtils.degToRad(turned);
          expect(floor.clearWidth(x, z, Math.cos(angle), Math.sin(angle), ONE_PERSON_GAP_M), `${x}, ${z} at ${turned} degrees`)
            .toBeGreaterThanOrEqual(ONE_PERSON_GAP_M);
        }
      }
    });
    // Nobody waits his turn beside it.
    expect(world.getChokepoints().filter((c) => (c.floor ?? 0) === 0 && c.x > 0 && c.x < 12.3 && c.z > 12.3 && c.z < 20)).toEqual([]);
  }, 30_000);

  it('one walks from the Token Tap to the restroom, from the fire exit to both, and past both ends', async () => {
    await withArcade(({ interactables, doors }) => {
      for (const id of ['south_restroom_door', 'fire_exit_door']) {
        const entry = doors.get(id);
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const walk = (...way: XZ[]) => way.slice(1).forEach((to, i) =>
        expect(interactables.canWalk(way[i], to), `${way[i].x}, ${way[i].z} to ${to.x}, ${to.z}`).toBe(true));
      const restroom = { x: -1, z: 24.2 };
      walk({ x: -18, z: 12 }, { x: -11, z: 12 }, { x: -11, z: 18 }, { x: -1, z: 18 }, restroom);
      walk(FIRE_STAIRS.corner, FIRE_STAIRS.top, { x: 9.5, z: 12 }, ...[...LANE].reverse().slice(1), restroom);
      // The island's West end, from the hall to the lounge.
      walk(inFrontOfRow, { x: 1, z: 13 }, { x: 1, z: 17 }, { x: 3.6, z: SOUTH_FACING_Z + 1.18 });
      walk(inFrontOfRow, { x: 8, z: 13 }, { x: 8, z: 17 }, { x: 5.4, z: SOUTH_FACING_Z + 1.18 });
    });
  });

  it("no way to or from the South Hall rows starts through the divider: a customer's nearest node is in sight", async () => {
    const mock = createMock2dDocument();
    const { world, interactables } = await buildWorld();
    mock.restore();
    vi.unstubAllGlobals();
    const nodes = createCustomerNavigationGraph().filter((n) => !n.zone && !n.floor && n.x < 13);
    const floor = world.getStaticFloor();
    const behind: string[] = [];
    for (let x = 1; x <= 8.5; x += 0.25) for (let z = 12; z <= 19.5; z += 0.25) {
      // Where people stand and walk: not against a corner, nor in the notches beside slots 48 and 49.
      if (floor.blockedDisc(x, z, 0.5) || (z > 14 && z < 16.2 && x > 1.9 && x < 7.1)) continue;
      const nearest = nodes.reduce((best, n) => (Math.hypot(n.x - x, n.z - z) < Math.hypot(best.x - x, best.z - z) ? n : best));
      if (!interactables.canWalk({ x, z }, nearest)) behind.push(`${x}, ${z} to ${nearest.x}, ${nearest.z}`);
    }
    expect(behind).toEqual([]);
  }, 30_000);

  it('customers reach each new slot from all over the floor, and play it', async () => {
    const mock = createMock2dDocument();
    const { world, interactables, populated, doors } = await buildWorld();
    mock.restore();
    vi.unstubAllGlobals();
    for (const entry of doors.values()) {
      entry.pivot.rotation.y = entry.openAngle;
      entry.pivot.updateMatrixWorld(true);
    }
    const nodes = createCustomerNavigationGraph();
    const floor = world.getStaticFloor();
    for (const slot of NEW_SLOTS) {
      const { slotId, machineId, position, facingYaw } = populated.cabinetAnchors[slot];
      const spot = { slotId, machineId, x: position.x, z: position.z, yaw: facingYaw };
      for (const start of [0, 9, 12, 13, 15, 22, 27, 30, 83, 84]) {
        const npc = createCustomerNpcState('c', nodes[start].x, nodes[start].z);
        npc.activity = 'lounging';
        const label = `${slotId} from node ${start}`;
        const playing = () => (npc.activity as string) === 'playing_machine';
        for (let i = 0; i < 2000 && !playing(); i++) {
          const from = { x: npc.x, z: npc.z };
          stepNpcAgent(npc, 0.1, nodes, [spot], null, undefined, () => 0);
          expect(floor.blockedDisc(npc.x, npc.z, 0.25), `${label} at ${npc.x}, ${npc.z}`).toBe(false);
          if (i % 5 === 0) expect(interactables.canWalk(from, npc), label).toBe(true);
        }
        expect([npc.activity, npc.targetSlotId], label).toEqual(['playing_machine', slotId]);
        expect(Math.hypot(npc.x - spot.x, npc.z - spot.z), label).toBeLessThan(0.3);
      }
    }
  }, 30_000);

  it('the guards keep their nodes, walk to each new slot, and catch a player standing at one', async () => {
    const arcade = await guardArcade({ x: 9.5, z: 12 });
    const { guards, guard, interactables, caught, step, anchors, nodes } = arcade;
    expect(nodes).toHaveLength(151);
    for (const slot of NEW_SLOTS) {
      const at = placeOfFeet(anchors[slot].position);
      for (const from of [nodes[12], nodes[13], nodes[15]]) {
        const label = `slot ${slot} from ${from.x}, ${from.z}`;
        expect(planRoute(nodes, from, at, (a, b) => interactables.canWalk(a, b)), label).not.toBeNull();
        expect(guards.pathDistance(from, at), label).toBeLessThan(25);
      }
      startAgain(arcade, { x: 9.5, z: 12 }, Math.PI);
      // He has just seen the player go round the end of the island.
      Object.assign(guard, { mode: 'pursuing', lastKnownPlayerPos: at });
      const player = new THREE.Vector3(at.x, 1.65, at.z);
      for (let t = 0; t < 12 * 32 && !caught.mock.calls.length; t++) step(player, true);
      expect(caught, `slot ${slot}`).toHaveBeenCalled();
    }
  }, 60_000);
});
