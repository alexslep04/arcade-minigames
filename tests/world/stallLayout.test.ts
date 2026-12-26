import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RESTROOM_AREAS } from '../../src/world/areas';
import { AssetRegistry } from '../../src/world/assets';
import { ALL_STALL_DOOR_IDS, STALL_DOOR_NPC_CLOSE_M, annexOf, type StallDoorId } from '../../src/world/restroomTraffic';
import {
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
  RESTROOM_ANNEX_BOUNDS,
  SOUTH_RESTROOM_ANNEX_BOUNDS,
  STALL_ZS,
} from '../../src/world/scene';
import {
  CASINO_STALL_LAYOUT_KS,
  SOUTH_ANNEX_ROOT,
  STALL_ANCHOR_X,
  STALL_EXTENSION_M,
  STALL_LOCAL,
  STALL_MIN_CLEAR_M,
  casinoStallWorldPoint,
  stallToiletClearance,
  stallWorldPoint,
} from '../../src/world/stallLayout';
import { buildArcade, type StaticBox } from './buildArcade';
import { createMock2dDocument } from './mock2d';

type Arcade = Awaited<ReturnType<typeof buildArcade>>;

async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mockDoc = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    mockDoc.restore();
  }
}

const isSouth = (id: StallDoorId) => id.startsWith('south_');
/** World point of a West-frame point; the South annex is a quarter turn of the West one, the casino one a half. */
const at = (id: StallDoorId, westX: number, dz = 0) => {
  const i = Number(id.slice(-1));
  if (annexOf(id) === 'casino') return { x: -2 - westX, z: -12.5 - (STALL_ZS[CASINO_STALL_LAYOUT_KS[i]] + dz) };
  const z = STALL_ZS[i] + dz;
  return isSouth(id) ? { x: z + 9.5, z: -8 - westX } : { x: westX, z };
};
/** A box's West-frame x (into the stall is -X) with its half extents along and across the stall. */
const along = (id: StallDoorId, b: StaticBox) => isSouth(id)
  ? { x: -8 - b.z, half: b.hz, halfAcross: b.hx }
  : { x: annexOf(id) === 'casino' ? -2 - b.x : b.x, half: b.hx, halfAcross: b.hz };
const covers = (b: StaticBox, p: { x: number; z: number }) =>
  Math.abs(p.x - b.x) <= b.hx && Math.abs(p.z - b.z) <= b.hz;
const solidAt = (boxes: StaticBox[], p: { x: number; z: number }) => boxes.filter(b => b.y > 0 && covers(b, p));
const toiletOf = (boxes: StaticBox[], id: StallDoorId) => {
  const hits = solidAt(boxes, at(id, -37.65));
  expect(hits, id).toHaveLength(1);
  return hits[0];
};

describe('stall layout', () => {
  it('stallToiletClearance is at least 1.3 m', () => {
    expect(STALL_EXTENSION_M).toBe(0.6);
    expect(STALL_MIN_CLEAR_M).toBe(1.3);
    expect(stallToiletClearance()).toBeCloseTo(1.32, 6);
    expect(stallToiletClearance()).toBeGreaterThanOrEqual(STALL_MIN_CLEAR_M);
  });

  it('stallWorldPoint maps through the same South root as the scene', () => {
    expect(SOUTH_ANNEX_ROOT).toEqual({
      x: SOUTH_RESTROOM_ANNEX_BOUNDS.minX - RESTROOM_ANNEX_BOUNDS.minZ,
      z: SOUTH_RESTROOM_ANNEX_BOUNDS.minZ + RESTROOM_ANNEX_BOUNDS.maxX,
    });
    for (const id of ALL_STALL_DOOR_IDS) {
      const i = Number(id.slice(-1));
      const point = annexOf(id) === 'casino' ? casinoStallWorldPoint(i as 0 | 1 | 2, STALL_LOCAL.toiletZ)
        : stallWorldPoint(i, isSouth(id), STALL_LOCAL.toiletZ);
      const expected = at(id, -37.65);
      expect(point.x, id).toBeCloseTo(expected.x, 6);
      expect(point.z, id).toBeCloseTo(expected.z, 6);
    }
  });

  it('every stall in every annex leaves 1.3 m between the toilet and the closed door', () =>
    withArcade(({ staticBoxes, doors }) => {
      for (const id of ALL_STALL_DOOR_IDS) {
        const door = along(id, staticBoxes[doors.get(id).collider.id - 1]);
        const toilet = along(id, toiletOf(staticBoxes, id));
        expect(toilet.halfAcross, id).toBeCloseTo(0.25, 6);
        expect((door.x - door.half) - (toilet.x + toilet.half), id).toBeGreaterThanOrEqual(1.3);
      }
    }));

  it('the annex back walls moved out 0.6 m, with colliders, occluders and floor under them', () =>
    withArcade(({ staticBoxes, interactables }) => {
      expect(RESTROOM_ANNEX_BOUNDS.minX).toBe(-38.1);
      expect(SOUTH_RESTROOM_ANNEX_BOUNDS.maxZ).toBe(30.1);
      expect(RESTROOM_AREAS[0].minX).toBe(-38.1);
      expect(RESTROOM_AREAS[1].maxZ).toBe(30.1);
      expect(STALL_ANCHOR_X + STALL_LOCAL.backWallZ).toBeCloseTo(RESTROOM_ANNEX_BOUNDS.minX, 6);

      const floor = staticBoxes[0];
      expect(floor.y + floor.hy).toBeCloseTo(-0.05, 6);
      for (const [id, axis, centre] of [
        ['stall_door_2', 'x', -38.27], ['south_stall_door_2', 'z', 30.27],
      ] as const) {
        const walls = solidAt(staticBoxes, at(id, -38.27));
        expect(walls, id).toHaveLength(1);
        const [wall] = walls;
        expect(wall[axis], id).toBeCloseTo(centre, 6);
        for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          expect(covers(floor, { x: wall.x + dx * wall.hx, z: wall.z + dz * wall.hz }), id).toBe(true);
        }
        // Sight and walking both stop at the wall, and only there.
        expect(interactables.canWalk(at(id, -38.02), at(id, -38.6)), id).toBe(false);
        expect(solidAt(staticBoxes, at(id, -38.05)), id).toHaveLength(0);
      }
    }));

  it('partitions run back to the new wall, leaving no gap a player fits through', () =>
    withArcade(({ staticBoxes, interactables }) => {
      for (const id of ALL_STALL_DOOR_IDS) {
        for (const dz of [-0.65, 0.65]) {
          const [partition] = solidAt(staticBoxes, at(id, -37, dz));
          const p = along(id, partition);
          expect(p.x, id).toBeCloseTo(-36.95, 6);
          expect(p.half, id).toBeCloseTo(1.04, 6);
          expect((p.x - p.half) - RESTROOM_ANNEX_BOUNDS.minX, id).toBeLessThan(0.15);
          // The visible partition reaches the back too.
          expect(interactables.canWalk(at(id, -37.9, dz - 0.3), at(id, -37.9, dz + 0.3)), id).toBe(false);
        }
      }
    }));

  it('the stall model matches the layout: long partitions, the toilet at the back, the door at the front', async () => {
    const stall = await new AssetRegistry().instantiate('bathroom_stall');
    stall.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(stall);
    expect(box.min.z).toBeCloseTo(STALL_LOCAL.backZ, 6);
    expect(stall.getObjectByName('stall_door_pivot')!.position.z).toBe(STALL_LOCAL.doorZ);
    const centres = stall.children.map(c => c.position);
    for (const z of [-0.94, -0.9, -1.15, -1.05]) {
      expect(centres.some(p => Math.abs(p.z - z) < 1e-6), `toilet part at ${z}`).toBe(true);
    }
    expect(centres.filter(p => Math.abs(p.z + 1.18) < 1e-6)).toHaveLength(2); // back legs
  });

  it('the deeper stall still counts as inside, to the back wall', () => withArcade(({ world }) => {
    expect(world.getPlayerStallState({ x: -37.95, z: -11.0 }))
      .toMatchObject({ insideStall: true, restroom: 'west', doorId: 'stall_door_2' });
    for (const id of ALL_STALL_DOOR_IDS) {
      expect(world.getPlayerStallState(at(id, -37.95)), id).toMatchObject({ insideStall: true, doorId: id });
      expect(world.getPlayerStallState(at(id, -35.8)).insideStall, id).toBe(false);
    }
  }));

  it('stall interior nodes sit 0.6 m deeper, clear of the toilet', () => withArcade(({ world, staticBoxes }) => {
    const nodes = createCustomerNavigationGraph();
    for (const id of ALL_STALL_DOOR_IDS) {
      const node = nodes.find(n => n.stallId === id)!;
      const expected = at(id, -36.9);
      expect(node.x, id).toBeCloseTo(expected.x, 6);
      expect(node.z, id).toBeCloseTo(expected.z, 6);
      expect(world.getStallInteriorPoint(id), id).toEqual({ x: node.x, z: node.z });
      expect(world.getPlayerStallState(node), id).toMatchObject({ insideStall: true, doorId: id });
      const t = toiletOf(staticBoxes, id);
      const gap = Math.hypot(
        Math.max(0, Math.abs(node.x - t.x) - t.hx), Math.max(0, Math.abs(node.z - t.z) - t.hz));
      expect(gap, id).toBeGreaterThanOrEqual(0.3);
      // A customer getting up is still too near the door to shut it on itself.
      const door = world.getStallDoorCenter(id);
      expect(Math.hypot(node.x - door.x, node.z - door.z), id).toBeLessThan(STALL_DOOR_NPC_CLOSE_M);
    }
  }));

  it('every nav edge stays walkable and guards still never enter a stall', () =>
    withArcade(({ interactables, doors, world }) => {
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        expect(world.getPlayerStallState(node).insideStall, `guard node ${i}`).toBe(false);
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const id of ALL_STALL_DOOR_IDS) {
        const inside = world.getStallInteriorPoint(id);
        expect(guard.some(n => interactables.canWalk(n, inside, isGuardOpenableDoor)), id).toBe(false);
      }
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
        }
      });
    }));
});
