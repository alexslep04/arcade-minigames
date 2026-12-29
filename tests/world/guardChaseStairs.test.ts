import { describe, expect, it, vi } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { SOUTH_STAIRS, floorOf, placeOf } from '../../src/world/floors';
import type { DoorInteractableId } from '../../src/world/interactables';
import type { SecurityGuardManager } from '../../src/world/securityGuards';
import { DT, HIDDEN, guardArcade } from './guardArcade';
import { LEADS, SPEEDS, chaseAlong, type WayName } from './stairChases';

const LONG = 120_000;
const { POSITIVE_INFINITY: NEVER } = Number;

/** Seconds the guard needed before he searched round the corridor from the sighting (V7, 9c6dead): by speed, then by lead. */
const BEFORE: Readonly<Record<WayName, readonly (readonly number[])[]>> = {
  'down, South and West': [[1.4, 2.4, 6.1], [10.7, 13.0, 13.3], [12.5, 12.8, NEVER]],
  'down, North and West': [[1.4, 2.4, 6.3], [13.3, 15.3, 17.9], [17.1, NEVER, NEVER]],
  'down, into the storage hall': [[1.4, 2.4, 6.3], [6.5, 7.6, 8.1], [7.3, 7.6, NEVER]],
  'up, to the North': [[0.7, 1.7, NEVER], [6.6, 7.6, 8.1], [7.1, 7.6, NEVER]],
  'up, North and West': [[0.7, 1.7, NEVER], [7.9, 8.7, 9.2], [8.2, 8.7, 26.4]],
};
/** One look round, where the way he picks first is another. */
const ONE_LOOK_S = 2.5;

describe('a chase through the stairs\' door (V7)', () => {
  it.each(Object.keys(BEFORE) as WayName[])('%s: the guard is as quick as one who knows the way', async (way) => {
    for (const [s, mps] of SPEEDS.entries()) {
      for (const [l, lead] of LEADS.entries()) {
        const before = BEFORE[way][s][l];
        const limit = Number.isFinite(before) ? before + ONE_LOOK_S : 0;
        if (limit) expect(await chaseAlong(way, mps, lead, limit), `${mps} m/s, ${lead} m`).toBeLessThan(limit);
      }
    }
  }, LONG);
});

interface Inside {
  remembering<T>(work: () => T): T;
  canWalk(from: XZ, to: XZ, g?: unknown): boolean;
  openDoor(id: DoorInteractableId): void;
}
const inside = (guards: SecurityGuardManager) => guards as unknown as Inside;

/** Every guard in a place of his own upstairs. */
async function guardsUpstairs() {
  const arcade = await guardArcade({ x: 0, z: 0 });
  const nodes = arcade.nodes.filter((n) => floorOf(n) === 0);
  arcade.guards.getAgents().forEach((g, i) => Object.assign(g, placeOf(nodes[7 + i * 11])));
  return arcade;
}

describe('what an alarm costs (V7)', () => {
  const HEADING = { x: 0, z: 1 };

  it.each<[string, XZ, number]>([
    ['round the corridor', { x: -14, z: 27.2, floor: -1 }, 900],
    ['in the passage', { x: 4, z: 23.6, floor: -1 }, 900],
    ['on the stairs', { x: 9.95, z: 24.5 }, 900],
    ['in a room upstairs', { x: -22.9, z: -29 }, 250],
  ])('%s: no walk is looked at twice, in its frame or the next', async (_, at, most) => {
    const { guards, interactables } = await guardsUpstairs();
    const walks = vi.spyOn(interactables, 'canWalk');
    guards.raiseAlarm(at, HEADING);
    expect(walks.mock.calls.length).toBeGreaterThan(0);
    expect(walks.mock.calls.length).toBeLessThan(most);
    walks.mockClear();
    guards.update(DT, HIDDEN, true);
    expect(walks.mock.calls.length).toBeLessThan(250);
  }, LONG);

  it('nobody goes elsewhere for it, doors opened on the way included', async () => {
    const run = async (remember: boolean) => {
      const { guards, step, opened } = await guardsUpstairs();
      if (!remember) inside(guards).remembering = (work) => work();
      guards.raiseAlarm({ x: 4, z: 23.6, floor: -1 }, HEADING);
      const track: string[] = [];
      for (let t = 0; t < 25; t += DT) {
        step(HIDDEN, true);
        // A second call, from a camera say, while doors stand open or swing.
        if (Math.abs(t - 6) < DT / 2) guards.investigateAt({ x: -20, z: 27.2, floor: -1 }, 2, { x: -1, z: 0 });
        track.push(guards.getAgents().map((g) => `${g.mode} ${g.x},${g.z},${floorOf(g)}>${g.lastKnownPlayerPos?.x},${g.lastKnownPlayerPos?.z}`).join(' | '));
      }
      return { track, opened };
    };
    const [plain, stored] = [await run(false), await run(true)];
    expect(plain.opened).toContain('south_stairs_door');
    expect(stored.opened).toEqual(plain.opened);
    expect(stored.track).toEqual(plain.track);
  }, LONG);

  it('a walk is remembered for whom it is, and only until a door opens', async () => {
    const { guards, guard } = await guardsUpstairs();
    const { top, well } = SOUTH_STAIRS;
    const [before, behind] = [top, { x: top.x, z: well!.head.maxZ }];
    const look = (g?: unknown) => inside(guards).canWalk(before, behind, g);
    inside(guards).remembering(() => {
      expect(look(guard)).toBe(true);
      const other = guards.getAgents()[1];
      other.doorsAvoided.set('south_stairs_door', 1);
      expect(look(other)).toBe(false);
      expect(look(guard)).toBe(true);
      inside(guards).openDoor('south_stairs_door');
      // Open, and not by him, its leaf is a wall to him.
      expect(look(guard)).toBe(false);
    });
  }, LONG);
});
