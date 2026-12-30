import * as THREE from 'three';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_REPAIR_ID, ELECTRICAL_SEARCH_SPOT, POWER_REPAIR_ID, cameraRepair, powerRepair } from '../../src/outageResponse';
import { PLAYER_CLEARANCE_M, PLAYER_WAIT_GIVE_UP_S, displaced } from '../../src/world/crowd';
import { DOOR_SPECS, areaSpec, followAreas } from '../../src/world/doorRegistry';
import { AssetRegistry } from '../../src/world/assets';
import { SOUTH_STAIRS, WEST_STAIRS, floorOf, groundY, placeOf, placeOfFeet, shifted, type XZ } from '../../src/world/floors';
import { People } from '../../src/world/people';
import { PLAYER_RADIUS_M, type PhysicsWorld } from '../../src/world/physics';
import { createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_DOOR_ID, ELECTRICAL_MAIN_PANEL } from '../../src/world/basementLayout';
import { REPAIR_REACH_M, workerBody, type WorkerAgent } from '../../src/world/workerBrain';
import { realPhysics } from './buildArcade';
import { DT, NO_JOBS, gap, standAt, workerArcade } from './workerArcade';

/** Both cuts' repairs in the real arcade, with real capsules and the crowd live, as main.ts runs them. */

const LONG = 90_000;
const OUTSIDE = { x: 0, z: -21 };
/** In the basement (V7), in the passage before the room, so that a walk takes a few seconds and not a minute. */
const CORRIDOR = { x: 7.4, z: 23.6, floor: -1 } as const;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
/** The workers one behind the other, back towards the loop where the passage ends. */
const inLine = (i: number): XZ => (i === 0 ? CORRIDOR : below(CORRIDOR.x + 1, CORRIDOR.z - 0.9 * i));
const WORK_S = 30;

const physicsWorlds: PhysicsWorld[] = [];
afterEach(() => {
  for (const world of physicsWorlds.splice(0)) world.dispose();
});

/** With `keep` whoever asked for it disposes of its physics. */
async function electrical({ shift = 1, guard: withGuard = false, keep = false } = {}) {
  const arcade = await workerArcade({ shift });
  const { workers, world, staticBoxes, interactables, state } = arcade;
  const { physics } = await realPhysics(staticBoxes);
  if (!keep) physicsWorlds.push(physics);
  const people = new People(physics, world.getStaticFloor(), world.getChokepoints(), world.getStaticFloor(-1));
  const player: XZ = { ...OUTSIDE };
  const done: string[] = [];
  let guards: SecurityGuardManager | null = null;
  if (withGuard) {
    const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
    guards = await SecurityGuardManager.create(new THREE.Scene(), assets, createGuardNavigationGraph(), interactables,
      vi.fn(), undefined, {
        canOpen: isGuardOpenableDoor,
        isOpen: (id) => world.isDoorOpen(id),
        open: (id) => { world.openDoorForGuard(id); },
      }, () => 0.37);
    guards.setSearchAreas(followAreas());
    guards.setSightRange(6);
    (guards.getAgents() as unknown[]).splice(1);
  }
  let seconds = 0;
  const step = () => {
    seconds += DT;
    physics.setPlayerPosition(player.x, groundY(player), player.z);
    const bodies = () => [...(guards?.getBodies(true) ?? []), ...workers.getBodies()];
    const ctx = people.beginFrame(DT, bodies(), player, null);
    const escort = guards?.getEscortGuard();
    people.syncBodies(bodies(), player, new Set(escort ? [escort.id] : []));
    guards?.update(DT, new THREE.Vector3(player.x, groundY(player) + 1.65, player.z), false, ctx);
    const from = workers.getAgents().map((w) => placeOf(w));
    workers.update(DT, NO_JOBS, ctx);
    // Wherever he goes, a body fits, but for the leaf he has just opened.
    workers.getAgents().forEach((w, i) => {
      if (!w.seated && gap(from[i], w) < 0.2) {
        expect(interactables.canWalk(from[i], w, () => true), `${w.x}, ${w.z}`).toBe(true);
      }
    });
    // With the job's pass the player holds the room's door too.
    world.updateOuterDoorTraffic([], player, [...workers.getAgents(), ...(guards?.getAgents() ?? [])], DT,
      new Set([ELECTRICAL_DOOR_ID]));
    world.update(DT, state);
  };
  const until = (ready: () => boolean, limit: number, each?: () => void) => {
    const start = seconds;
    while (!ready()) {
      expect(seconds - start, 'seconds').toBeLessThan(limit);
      step();
      each?.();
    }
    return seconds - start;
  };
  const cut = { power: () => workers.requestPriorityRepair(powerRepair(() => done.push('power'), () => guards?.isHolding() ?? false)),
    cameras: () => workers.requestPriorityRepair(cameraRepair(() => done.push('cameras'))) };
  const repairer = (id: string) =>
    workers.getAgents().find(({ priority }) => priority?.id === id) as Readonly<WorkerAgent> | undefined;
  return { ...arcade, people, physics, player, done, cut, step, until, repairer, guards };
}

describe('the player in the way of a priority repair (V4F)', () => {
  it('from his seat a worker walks to each panel and works 30 s there, facing it', async () => {
    const t = await electrical();
    t.cut.power();
    const walk = t.until(() => t.repairer(POWER_REPAIR_ID)?.mode === 'working', 62);
    expect(walk).toBeGreaterThan(10);
    expect(t.repairer(POWER_REPAIR_ID)).toMatchObject({ ...ELECTRICAL_MAIN_PANEL.stand, prop: 'toolkit' });
    expect(t.until(() => t.done.length === 1, 40)).toBeCloseTo(WORK_S, 1);
    expect(t.done).toEqual(['power']);
  }, LONG);

  const PANELS = [['power', POWER_REPAIR_ID, ELECTRICAL_MAIN_PANEL], ['cameras', CAMERA_REPAIR_ID, ELECTRICAL_CAMERA_PANEL]] as const;
  it.each(PANELS)('%s: a player on the stand: after 3 s he works from beside them, within reach', async (name, id, panel) => {
    const t = await electrical();
    // On the stand, off to each side of it, and right up against the panel.
    for (const [dx, dz] of [[0, 0], [0.45, 0], [-0.45, 0.1], [0, -0.25], [0.1, 0.5]]) {
      const label = `${dx}, ${dz}`;
      t.done.length = 0;
      t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
      Object.assign(t.player, { x: panel.stand.x + dx, z: panel.stand.z + dz, floor: -1 });
      t.cut[name]();
      const walk = t.until(() => t.repairer(id)?.mode === 'working', 20);
      const w = t.repairer(id)!;
      expect(gap(w, t.player), label).toBeGreaterThanOrEqual(PLAYER_CLEARANCE_M);
      expect(gap(w, panel), label).toBeLessThanOrEqual(REPAIR_REACH_M + 1e-6);
      expect(t.world.getStaticFloor(floorOf(w)).blockedDisc(w.x, w.z, 0.3), label).toBe(false);
      // Facing what he works on.
      expect(Math.sin(w.yaw) * (panel.x - w.x) + Math.cos(w.yaw) * (panel.z - w.z), label).toBeCloseTo(gap(w, panel), 6);
      expect(walk, label).toBeGreaterThan(PLAYER_WAIT_GIVE_UP_S);
      t.until(() => t.done.length > 0, WORK_S + 1, () => expect(gap(workerBody(w), t.player)).toBeGreaterThan(PLAYER_RADIUS_M));
      expect(t.done).toEqual([name]);
    }
  }, LONG);

  it('a player in the corridor: he waits 3 s, then goes round them and works at the stand itself', async () => {
    const t = await electrical();
    for (const z of [23.6, 23.9, 23.3]) {
      t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
      Object.assign(t.player, below(4.9, z));
      t.done.length = 0;
      t.cut.power();
      let closest = Infinity;
      let held = 0;
      const { stand } = ELECTRICAL_MAIN_PANEL;
      t.until(() => t.repairer(POWER_REPAIR_ID)?.mode === 'working', 20, () => {
        const w = t.repairer(POWER_REPAIR_ID)!;
        closest = Math.min(closest, gap(displaced(w.steer, w.x, w.z), t.player));
        held = Math.max(held, w.steer.playerWait);
        expect(t.people.isSolid(w.id)).toBe(true);
      });
      expect(held, `${z}`).toBeGreaterThan(PLAYER_WAIT_GIVE_UP_S - 0.1);
      expect(held, `${z}`).toBeLessThan(PLAYER_WAIT_GIVE_UP_S + 0.1);
      expect(closest, `${z}`).toBeGreaterThan(PLAYER_CLEARANCE_M - 0.1);
      expect(t.repairer(POWER_REPAIR_ID)).toMatchObject({ x: stand.x, z: stand.z });
      t.until(() => t.done.length > 0, WORK_S + 1);
    }
  }, LONG);

  it('a player in the doorway, where there is no way round: he squeezes past, and stops them from nothing', async () => {
    const t = await electrical();
    for (const [name, id] of PANELS) {
      for (const [dx, dz] of [[0, 0], [0.2, 0.2], [-0.25, -0.2]]) {
        const label = `${name} ${dx}, ${dz}`;
        t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
        Object.assign(t.player, below(2.46 + dx, 21.95 + dz));
        t.done.length = 0;
        t.cut[name]();
        const walk = t.until(() => t.repairer(id)?.mode === 'working', 25, () => {
          const w = t.repairer(id)!;
          // A body that overlaps the player is no wall to them.
          if (gap(workerBody(w), t.player) < PLAYER_RADIUS_M) expect(t.people.isSolid(w.id), label).toBe(false);
        });
        expect(walk, label).toBeGreaterThan(PLAYER_WAIT_GIVE_UP_S);
        t.until(() => t.done.length > 0, WORK_S + 1);
      }
    }
    expect(t.world.isDoorOpen(ELECTRICAL_DOOR_ID)).toBe(true); // the player holds it
  }, LONG);

  it('a player who keeps getting in front of him only delays him', async () => {
    const t = await electrical();
    t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
    t.cut.power();
    const seconds = t.until(() => t.done.length > 0, 60, () => {
      const w = t.repairer(POWER_REPAIR_ID);
      const heading = w && workerBody(w).heading;
      if (heading) Object.assign(t.player, { x: w.x + heading.x * 0.6, z: w.z + heading.z * 0.6, floor: w.floor });
    });
    expect(seconds).toBeGreaterThan(WORK_S + 2 * PLAYER_WAIT_GIVE_UP_S);
  }, LONG);

  it('a player who runs into him all the way and while he works: his body stops them, and the repair ends', async () => {
    for (const [name, id, panel] of PANELS) {
      const t = await electrical();
      t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
      Object.assign(t.player, below(CORRIDOR.x - 2, CORRIDOR.z));
      t.step();
      t.cut[name]();
      let stopped = 0;
      const seconds = t.until(() => t.done.length > 0, 75, () => {
        const w = t.repairer(id);
        if (!w) return;
        // Straight at him at a walk, as far as the capsules let him.
        const at = workerBody(w);
        const far = gap(at, t.player);
        const step = 4.8 * DT / Math.max(far, 0.01);
        const from = { ...t.player };
        const to = t.physics.movePlayer(new THREE.Vector3((at.x - from.x) * step, 0, (at.z - from.z) * step));
        Object.assign(t.player, placeOfFeet(to));
        if (gap(from, placeOfFeet(to)) < 0.02 && t.people.isSolid(w.id)) stopped += DT;
        if (w.mode === 'working') expect(gap(w, panel), name).toBeLessThanOrEqual(REPAIR_REACH_M + 1e-6);
      });
      expect(stopped, name).toBeGreaterThan(5);
      expect(seconds, name).toBeGreaterThan(WORK_S);
      expect(t.done, name).toEqual([name]);
    }
  }, LONG);
});

describe('both repairs with a guard searching the room (V4F)', () => {
  /** Where a guard searching the room stands: his second point is 0.6 m from the camera repair's stand. */
  const searchPoints = areaSpec('electrical_room').searchPoints;
  const cases: [string, number, ('power' | 'cameras')[], number][] = [
    ['the camera repair alone', 2, ['cameras'], 50],
    ['the power repair alone', 2, ['power'], 50],
    ['both cuts in one visit, two workers free', 2, ['power', 'cameras'], 55],
    ['both cuts in one visit, one worker free', 1, ['power', 'cameras'], 95],
  ];
  it.each(cases)('%s', async (_, free, cuts, limit) => {
    const t = await electrical({ guard: true });
    const guard = t.guards!.getAgents()[0];
    Object.assign(guard, { ...CORRIDOR });
    t.workers.getAgents().forEach((w, i) => standAt(w, below(-1.5, 15 - i * 2)));
    // The other one is on his way to report.
    if (free === 1) t.workers.startReport('worker_1', { x: 0, z: 10 });
    t.guards!.investigateAt(ELECTRICAL_SEARCH_SPOT, 1);
    for (const cut of cuts) t.cut[cut]();
    const visited = new Set<number>();
    let together = 0;
    t.until(() => t.done.length === cuts.length, limit, () => {
      // He is sent again as soon as he is done, so that somebody searches the whole time.
      if (guard.mode === 'patrolling') t.guards!.investigateAt(ELECTRICAL_SEARCH_SPOT, 1);
      searchPoints.forEach((p, i) => { if (gap(p, guard) < 0.01) visited.add(i); });
      if (t.workers.getAgents().some((w) => w.mode === 'working' && w.priority) && gap(guard, searchPoints[0]) < 2) together += DT;
    });
    expect([...t.done].sort()).toEqual([...cuts].sort());
    expect([...visited].sort()).toEqual([0, 1]);
    expect(together).toBeGreaterThan(10);
    // Each worker stood at his panel's stand, and a further frame runs nothing twice.
    for (let i = 0; i < 40; i++) t.step();
    expect(t.done).toHaveLength(cuts.length);
  }, LONG);

  it('nobody free: the repairs wait, and are done once a worker is', async () => {
    const t = await electrical();
    t.workers.getAgents().forEach((w, i) => standAt(w, inLine(i)));
    for (const { id } of t.workers.getAgents()) t.workers.startReport(id, { x: -19.5, z: -25 });
    t.cut.power();
    t.cut.cameras();
    for (let i = 0; i < 5 / DT; i++) t.step();
    expect(['power', 'cameras'].map((id) => t.workers.priorityRepairStatus(id))).toEqual(['queued', 'queued']);
    t.workers.endReport('worker_0');
    t.until(() => t.done.length === 2, 90);
    expect(t.done).toEqual(['power', 'cameras']);
    expect(t.workers.getAgent('worker_1')!.mode).toBe('reporting');
  }, LONG);
});

describe('a player held in the dark, his guard by him (V4F)', () => {
  /** Where the workers come through, and the panel itself. */
  const spots = DOOR_SPECS.filter(({ id }) => ['employee_door', 'staff_wing_door', ELECTRICAL_DOOR_ID].includes(id))
    .map(({ id, doorway }): [string, XZ] => [id, doorway]);
  const { stand } = ELECTRICAL_MAIN_PANEL;
  spots.push(['the stand', stand], ['beside the stand', below(stand.x + 0.5, stand.z)], ['the corridor', { x: -21.5, z: -25 }],
    ['the foot of the South stairs', SOUTH_STAIRS.bottom], ['the foot of the West stairs', WEST_STAIRS.bottom]);
  // Where one body fills the way, and the other stairs are the only way round: in their doorways, on both sides of them, and on the landings.
  for (const [name, { top, via, well: { head, doors: [door] } }] of [['South', SOUTH_STAIRS], ['West', WEST_STAIRS]] as const) {
    const x = (door.min + door.max) / 2;
    const [outside, inside] = [Math.sign(top.z - door.outside), Math.sign(door.inside - door.outside)];
    spots.push([`before the door of the ${name} stairs`, { x, z: door.outside + outside * 0.5 }], [`farther before it, ${name}`, { x, z: door.outside + outside * 1.9 }],
      [`in the doorway of the ${name} stairs`, { x, z: (door.outside + door.inside) / 2 }], [`behind it, ${name}`, { x, z: door.inside + inside * 0.6 }],
      [`at the end of the head, ${name}`, { x, z: inside > 0 ? head.maxZ : head.minZ }], [`the ${name} landing`, { x: (via[0].x + via[1].x) / 2, z: via[0].z }],
      [`its first corner, ${name}`, via[0]], [`its second corner, ${name}`, via[1]]);
  }

  let shared: Awaited<ReturnType<typeof electrical>> | undefined;
  afterAll(() => shared?.physics.dispose());

  it.each(spots)('from their seats, the two at %s: the repair ends within a hurried walk down there and half a minute, and with it the hold', async (name, at) => {
    // One arcade for all of them: every try starts anew.
    const t = shared ??= await electrical({ guard: true, keep: true });
    const [guard] = t.guards!.getAgents();
    for (const [dx, dz] of [[0, 1.2], [0, -1.2], [1.2, 0], [0.7, -0.7]]) {
      const by = shifted(at, dx, dz);
      // Where he could have caught them from.
      if (t.world.getStaticFloor(floorOf(by)).blockedDisc(by.x, by.z, 0.3)) continue;
      const label = `${name}, the guard ${dx}, ${dz}`;
      t.workers.reset(1, t.world.getWorkerSites());
      t.guards!.endEscort();
      t.world.closeStaffDoors();
      t.people.reset();
      Object.assign(t.player, placeOf(at), { floor: floorOf(at) });
      Object.assign(guard, by, { floor: floorOf(by) });
      t.guards!.beginEscort(guard.id, { hold: true });
      t.done.length = 0;
      t.cut.power();
      t.until(() => t.done.length > 0, 66, () => {
        expect(gap(guard, by), label).toBeLessThan(0.01);
        expect(guard.mode, label).toBe('escorting');
      });
    }
  }, LONG);
});
