import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { doorSpec } from '../../src/world/doorRegistry';
import {
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_AISLES,
  STORAGE_NODES,
} from '../../src/world/storageLayout';
import { roomChase } from './roomChase';

/** V7 R22: the prize cage is worth robbing, so it has two ways out, and one guard doesn't shut both. */
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const { cage, cageWest, cageWestDoor, cageDoor, cageAisleEast, southEast, fridge, northLane } = STORAGE_NODES;
/** Between the ticket crate and the boxes. */
const PAST_BOXES = below(-7.7, 12);

describe('the prize cage has two ways out (V7)', () => {
  let chase: Awaited<ReturnType<typeof roomChase>>;
  beforeAll(async () => { chase = await roomChase(); }, 60_000);
  afterAll(() => chase.dispose());

  it('its doors are on two aisles', () => {
    const aisleOf = (p: XZ) => STORAGE_AISLES.findIndex((r) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ);
    const aisles = [cageDoor, cageWestDoor].map(aisleOf);
    expect(aisles.every((i) => i >= 0)).toBe(true);
    expect(aisles[0]).not.toBe(aisles[1]);
    for (const id of ['prize_cage_door', 'prize_cage_west_door']) expect(doorSpec(id)).toMatchObject({ access: 'staff', area: 'prize_cage', from: 'storage_hall' });
  });

  it.each([['lit', false], ['dark', true]] as const)('whoever is at the stock gets out by the one while a guard comes in by the other, %s', (_, dark) => {
    const caught: string[] = [];
    for (const { id, stand } of [STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES, STOCKROOM_SHELVES]) {
      for (const [door, outside, way] of [
        ['prize_cage_door', cageDoor, [...(stand.x > -6.5 ? [below(-6.3, 12)] : []), PAST_BOXES, cageWest, cageWestDoor, fridge, northLane[3], northLane[2]]],
        ['prize_cage_west_door', cageWestDoor, [cage, below(-5.3, 13.6), cageDoor, cageAisleEast, southEast, below(-1.5, 20)]],
      ] as [string, XZ, XZ[]][]) {
        const { away, nearest } = chase.slipsOut(stand, outside, door, way, dark);
        if (!away) caught.push(`${id}, a guard at the ${door}: he came as near as ${nearest.toFixed(1)} m`);
      }
    }
    expect(caught).toEqual([]);
  }, 60_000);
});
