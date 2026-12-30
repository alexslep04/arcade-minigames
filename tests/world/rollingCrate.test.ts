import { expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { GoodsLift, inLiftDoorway } from '../../src/world/goodsLift';
import { RollingCrate, trolleyInDoor } from '../../src/world/rollingCrate';
import { LIFT, TROLLEY_PLACE } from '../../src/world/storageLayout';
import { DT, workerArcade } from './workerArcade';

it('the real workers take the crate through both rooms and back, clear of the walls and shutters', async () => {
  const { workers, step, world, physics } = await workerArcade();
  Object.assign(world, { scene: new Scene() });
  Object.assign(physics, { movingBox: () => vi.fn() });
  const lift = new GoodsLift();
  const trolley = new RollingCrate(lift, () => 0);
  const visits: number[] = [];
  let moving = false;
  const seen = new Set<string>();
  for (let i = 0; i < 380 / DT && visits.length < 2; i++) {
    const clear = !trolleyInDoor(trolley.crate) && !workers.getBodies().some(w => w.floor === lift.floor && inLiftDoorway(LIFT, w));
    const event = lift.step(DT, { powerOut: false, doorwayClear: clear });
    trolley.step(DT, event, workers, false, false, null);
    world.showTrolley(trolley.crate, false);
    step();
    const { x, z, floor } = trolley.crate;
    if (trolley.sealed) {
      // The bell can eject him at either half of the trip, onto the landing outside the shaft.
      expect(trolley.crate.stand.some(p => p.z < 23 && world.isOpenFloor(p))).toBe(true);
    }
    if (moving && !trolley.moving) {
      visits.push(floor);
      expect(world.getInteractableManager().canWalk({ x, z: z - 1, floor }, trolley.crate)).toBe(false);
    }
    moving = trolley.moving;
    if (lift.loading) expect(lift.call(lift.floor === 0 ? -1 : 0)).toBe(false);
    if (!moving) continue;
    const w = workers.getAgents().find(a => a.job?.kind === 'trolley')!;
    expect(w.floor).toBe(floor);
    const key = [x.toFixed(1), z.toFixed(1), floor].join();
    if (seen.has(key)) continue;
    seen.add(key);
    const grid = world.getStaticFloor(floor);
    expect(grid.blockedDisc(w.x, w.z, 0.31), 'worker '+key).toBe(false);
    for (const dx of [-0.6, 0, 0.6]) for (const dz of [-0.45, 0, 0.45]) {
      expect(grid.blockedDisc(x + dx, z + dz, 0.05), 'box '+key).toBe(false);
    }
  }
  expect(visits, JSON.stringify([trolley.crate, lift, workers.getAgents().map(w=>[w.x,w.z,w.mode])])).toEqual([0, -1]);
  expect(trolley.crate).toMatchObject({ x: TROLLEY_PLACE.x, z: TROLLEY_PLACE.z });
}, 30000);

it.each(['outage', 'repair'])('takes the trolley clear of the doorway on %s', reason => {
  const lift = new GoodsLift();
  lift.reset(-1);
  const truck = new RollingCrate(lift, () => 0);
  let interrupted = false;
  const porter = {
    fetchTrolley: () => 'worker',
    trolleyStatus: () => interrupted && reason === 'repair' ? 'busy' as const : 'ready' as const,
    pushTrolley() {}, releaseTrolley() {},
  };
  truck.step(101, null, porter, false, false, null);
  for (let i = 0; i < 15 / DT; i++) {
    interrupted ||= trolleyInDoor(truck.crate);
    const outage = interrupted && reason === 'outage';
    const event = lift.step(DT, { powerOut: outage, doorwayClear: !trolleyInDoor(truck.crate) });
    truck.step(DT, event, porter, outage, false, null);
  }
  expect(interrupted).toBe(true);
  expect(lift.loading).toBe(false);
  expect(truck.crate).toMatchObject({ x: TROLLEY_PLACE.x, z: TROLLEY_PLACE.z, floor: -1 });
});
