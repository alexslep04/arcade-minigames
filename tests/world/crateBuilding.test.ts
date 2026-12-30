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

it('a lost pursuit leads to a knock, and an alarm cancels the opening', async () => {
  const c = HIDE_CRATES[0];
  const { guards, guard } = await guardArcade(c.stand[0], { crates: () => HIDE_CRATES });
  leaveOne(guards);
  Object.assign(guard, { mode: 'pursuing', lastKnownPlayerPos: c.stand[0] });
  guards.update(DT, HIDDEN, true);
  expect(guards.isOpening(c.id)).toBe(true);
  guards.alert(c.stand[1]);
  expect(guards.isOpening(c.id)).toBe(false);
});

it('a held catch sends the guard after the player instead of starting a second shakedown', async () => {
  const c = HIDE_CRATES[0];
  const { guards, guard, caught } = await guardArcade(c.stand[0], { crates: () => HIDE_CRATES });
  guards.holdCatches();
  guards.foundInCrate(guard.id, c.stand[1]);
  expect(caught).not.toHaveBeenCalled();
  expect(guard.mode).toBe('pursuing');
  guards.releaseCatches();
  guards.foundInCrate(guard.id, c.stand[1]);
  expect(caught).toHaveBeenCalledWith(guard.id);
});

it('the basement guard makes his chosen inspection on the actual round', async () => {
  const openLid = vi.fn();
  const { guards, step } = await guardArcade(HIDE_CRATES[0].stand[0], {
    crates: () => HIDE_CRATES, openLid,
  }, () => 0);
  guards.reset(1);
  const all = guards.getAgents() as unknown[];
  all.splice(0, all.length - 1);
  for (let i = 0; i < 120 / DT && !openLid.mock.calls.length; i++) step(HIDDEN, false);
  expect(openLid).toHaveBeenCalledWith(HIDE_CRATES[0].id, guards.getAgents()[0].id);
}, 20000);
