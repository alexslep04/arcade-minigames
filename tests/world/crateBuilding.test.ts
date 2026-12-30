import { expect, it, vi } from 'vitest';
import { HIDE_CRATES } from '../../src/world/hideCrates';
import { DT, HIDDEN, guardArcade, leaveOne } from './guardArcade';

it('leaves both sides of all eight crates on free floor', async () => {
  const { world, guards } = await guardArcade({ x: 0, z: 0 });
  expect(HIDE_CRATES).toHaveLength(8);
  for (const c of HIDE_CRATES) for (const p of c.stand) {
    expect(world.isOpenFloor(p), JSON.stringify(p)).toBe(true);
    expect(guards.pathDistance(p, { x: -8, z: 20, floor: -1 }), c.id).toBeLessThan(Infinity);
  }
});

it.each([false, true])('a witness knocks, then looks in unless interrupted (escape %s)', async escape => {
  const crate = HIDE_CRATES[0];
  const knock = vi.fn(), openLid = vi.fn();
  let hidden = false;
  const { guards, guard } = await guardArcade(crate.stand[0], {
    crates: () => HIDE_CRATES, playerHidden: () => hidden, knock, openLid,
  });
  leaveOne(guards);
  Object.assign(guard, { yaw: 0 });
  guards.watchCrate(crate.id, { ...crate.stand[0], z: crate.z + 1 });
  hidden = true;
  guards.update(DT, HIDDEN, false);
  expect(knock).toHaveBeenCalledWith(crate.id);
  expect(guards.isOpening(crate.id)).toBe(true);
  for (let i = 0; i < 47; i++) guards.update(DT, HIDDEN, false);
  expect(openLid).not.toHaveBeenCalled();
  if (escape) guards.sawHimLeave(crate.id, crate.stand[1]);
  guards.update(DT, HIDDEN, false);
  expect(openLid).toHaveBeenCalledTimes(escape ? 0 : 1);
  expect(guards.isOpening(crate.id)).toBe(false);
});
