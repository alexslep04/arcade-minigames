import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TOTAL_ARCADE_CABINET_SLOTS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { placeOfFeet } from '../../src/world/floors';
import {
  CLAW_MACHINE_PLACEMENTS,
  SOUTH_HALL_SPINE,
  SOUTH_RESTROOM_ANNEX_BOUNDS,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** Slots 40-42 West of the South restroom doorway, 43-45 East of it. */
const ROW_XS = [-7.3, -5.5, -3.7, 2.7, 4.5, 6.3];
const ROW_Z = 14.5;
const FIRST_ROW_SLOT = 40;
/** Slots 46-47 on the spine's South side, facing the snack lounge, and the nav node each is reached from. */
const SOUTH_FACING = [{ slot: 46, x: -6.4, node: 14 }, { slot: 47, x: -4.6, node: 15 }];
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

describe('South Hall cabinet rows (V3B2, V4A)', () => {
  it('48 slots', () => {
    expect(TOTAL_ARCADE_CABINET_SLOTS).toBe(48);
  });

  it('cabinet economy arrays have length 48 after START_RUN', () => {
    const state = dispatch(createInitialState(() => 0.5), { type: 'START_RUN' }, () => 0.5);
    const { coinBoxCents, hopperTickets, hopperPulledTickets, broken, boostRunsLeft } = state.cabinets;
    for (const array of [coinBoxCents, hopperTickets, hopperPulledTickets, broken, boostRunsLeft,
      state.cabinetRecords, state.machineSlotAssignment]) {
      expect(array).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
    }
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

  it('the North row has a 2.25 m spine behind it like the islands', async () => {
    expect(SOUTH_HALL_SPINE).toEqual({ x: -5.5, z: 15.08, w: 5.2, d: 0.14 });
    await withArcade(({ scene, staticBoxes, interactables }) => {
      const boxes = staticBoxes.filter(b => b.x === -5.5 && b.z === 15.08);
      expect(boxes).toEqual([{ x: -5.5, y: 1.125, z: 15.08, hx: 2.6, hy: 1.125, hz: 0.07 }]);
      const meshesAt = (y: number) => scene.children.flatMap(o =>
        o instanceof THREE.Mesh && o.position.x === -5.5 && o.position.z === 15.08 && o.position.y === y ? [o] : []);
      const [spine, ...rest] = meshesAt(1.125);
      expect(rest).toEqual([]);
      expect(spine.geometry.parameters).toMatchObject({ width: 5.2, height: 2.25, depth: 0.14 });
      const [bar] = meshesAt(2.28);
      expect((bar.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xff2a9d);
      // It blocks sight between the hall and the lounge, in the gap between two cabinets.
      expect(interactables.hasLineOfSight(new THREE.Vector3(-3.1, 1.6, 13), new THREE.Vector3(-3.1, 1.6, 17))).toBe(false);
    });
  });

  it("slots 46 and 47 face the snack lounge on the spine's south side", async () => {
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

  it("slots 46 and 47's play spots are walkable from the nearest node", async () => {
    await withArcade(({ interactables, staticBoxes, populated }) => {
      const nodes = createArcadeNavigationGraph();
      for (const { slot, x, node } of SOUTH_FACING) {
        const { position: spot, slotId } = populated.cabinetAnchors[slot];
        expect(slotId).toBe(`cabinet_${slot}`);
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
