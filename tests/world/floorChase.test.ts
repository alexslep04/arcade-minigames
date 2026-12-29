import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CORRIDOR_SEARCH_POINTS } from '../../src/world/basementLayout';
import type { CrowdBody, XZ } from '../../src/world/crowd';
import { areaAt } from '../../src/world/doorRegistry';
import { EYE_HEIGHT_M, SOUTH_STAIRS, firstStop, flatDistance, floorOf, groundY, placeOf, stairAt, walkTowards, type Place } from '../../src/world/floors';
import { People } from '../../src/world/people';
import { ESCORT_TIME_LIMIT_S, escortBearingRad } from '../../src/stealthFlow';
import { WAY_DOWN, walker } from './basementWalk';
import { DT, HIDDEN, guardArcade } from './guardArcade';

const { top, bottom, via } = SOUTH_STAIRS;
const WALK = 4.8;
const SPRINT = 7.6;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeOf = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + EYE_HEIGHT_M, p.z);

type Arcade = Awaited<ReturnType<typeof guardArcade>>;

/** The player on foot along `points`, frame by frame; true once he is at the last one. */
function runner(start: XZ, points: readonly XZ[], mps: number) {
  const at: Place = placeOf(start);
  const left = [...points];
  return {
    at,
    step(dt: number): boolean {
      let metres = mps * dt;
      while (left.length && metres > 0) {
        const gap = flatDistance(at, left[0]);
        if (gap > metres) {
          walkTowards(at, left[0], metres / gap);
          return false;
        }
        walkTowards(at, left[0], 1);
        metres -= gap;
        left.shift();
      }
      return left.length === 0;
    },
  };
}

/** Until he is caught, or `seconds` are over. */
function chase({ step, caught, guard }: Arcade, player: ReturnType<typeof runner>, seconds: number) {
  const floors = new Set<number>();
  for (let t = 0; t < seconds; t += DT) {
    player.step(DT);
    // His own body holds the door he runs through.
    step(eyeOf(player.at), true, [player.at]);
    floors.add(floorOf(guard));
    if (caught.mock.calls.length) return { t, floors };
  }
  return { t: Infinity, floors };
}

/** The first guard alone at `at`, looking the way of `yaw`. */
const start = async (at: XZ, yaw = 0) => {
  const arcade = await guardArcade(at);
  Object.assign(arcade.guard, placeOf(at), { floor: floorOf(at), yaw });
  return arcade;
};

describe('chases down and up the South stairs (V7)', () => {
  it.each([1.5, 3, 5])('a guard chases the player down the South stairs and catches them, from %f m behind', async (behind) => {
    const arcade = await start({ x: top.x, z: top.z + 1 - behind });
    const player = runner({ x: top.x, z: top.z + 1 }, [...via, bottom, below(-1.5, 23.6), below(-1.5, 3.6), below(-27, 3.6), below(-27, 27)], WALK);
    const { t, floors } = chase(arcade, player, 30);
    expect(t).toBeLessThan(30);
    expect(arcade.shouts).toHaveBeenCalled();
    expect([...floors]).toContain(0);
    // Down there, or on the way: he never loses him for the stairs.
    expect(floorOf(arcade.guard)).toBe(floorOf(player.at));
    expect(flatDistance(arcade.guard, player.at)).toBeLessThan(2);
  });

  it('and up again: one who runs up from the basement is caught upstairs', async () => {
    const arcade = await start(bottom);
    const player = runner(via[1], [via[0], top, { x: 9.5, z: 12 }, { x: 10, z: 0 }, { x: -1, z: 0 }], WALK);
    const { t, floors } = chase(arcade, player, 30);
    expect(t).toBeLessThan(30);
    expect([...floors].sort()).toEqual([-1, 0]);
    expect(floorOf(arcade.guard)).toBe(0);
  });

  it.each<[string, XZ, XZ, readonly XZ[], number, number]>([
    ['down', { x: 9.95, z: 23.9 }, { x: 9.95, z: 25.6 }, [via[0], via[1], bottom], -1, 5],
    ['up', below(7.95, 23.6), below(7.95, 25.6), [via[1], via[0], top], 0, 5],
  ])('a guard who loses the player on the stairs searches the floor they were heading for: %s', async (_, at, from, points, floor, seconds) => {
    // Lost at every stage of the way: on the first flight, on the landing, on the last one and past it.
    let cases = 0;
    for (const metres of [1, 3.2, 5, 6.5, 9]) {
      const arcade = await start(at);
      const { guard, step, caught } = arcade;
      const player = runner(from, points, metres / 0.5);
      for (let i = 0; i < 16; i++) {
        player.step(1 / 32);
        step(eyeOf(player.at), true, [player.at]);
      }
      const wanted = !caught.mock.calls.length && guard.mode !== 'patrolling';
      let searched = false;
      let looked = 0;
      for (let t = 0; t < seconds * 3 && wanted; t += DT) {
        step(HIDDEN, true);
        if (guard.mode !== 'investigating') break;
        if (floorOf(guard) === floor && !stairAt(guard)) {
          searched = true;
          if (CORRIDOR_SEARCH_POINTS.some((p) => flatDistance(p, guard) < 0.1)) looked++;
        }
      }
      if (!wanted) continue;
      cases++;
      expect(searched, `lost after ${metres} m: ${guard.x}, ${guard.z}, ${floorOf(guard)}`).toBe(true);
      if (floor === -1) expect(looked, `${metres}`).toBeGreaterThan(0);
    }
    expect(cases).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it('the player turning back on the landing is still followed', async () => {
    // Down to the landing with the guard after him, a feint towards the basement, and up past him again is no way out;
    // nor is a turn on the lower flight with the guard coming up from below.
    const arcade = await start({ x: 9.95, z: 23.8 });
    const player = runner({ x: 9.95, z: 27.5 }, [via[0], { x: 7.95, z: 28.6 }, { x: 7.95, z: 27.6 }, via[1], { x: 9, z: 29 }], WALK);
    let modes = new Set<string>();
    let t = 0;
    for (; t < 8 && !arcade.caught.mock.calls.length; t += DT) {
      player.step(DT);
      arcade.step(eyeOf(player.at), true, [player.at]);
      modes.add(arcade.guard.mode);
    }
    expect(t).toBeLessThan(8);
    expect(modes).toContain('pursuing');

    const other = await start(below(7.95, 23.4));
    const turner = runner(below(7.95, 26.5), [via[1], { x: 9.6, z: 29 }, via[1], { x: 7.95, z: 27.8 }], WALK);
    modes = new Set();
    for (t = 0; t < 8 && !other.caught.mock.calls.length; t += DT) {
      turner.step(DT);
      other.step(eyeOf(turner.at), true, [turner.at]);
      modes.add(other.guard.mode);
    }
    expect(t).toBeLessThan(8);
    expect(modes).toContain('pursuing');
  });

  it('two guards and the player pass on the stairs without sticking', async () => {
    const arcade = await guardArcade({ x: 0, z: 0 });
    const { guards, world } = arcade;
    const body = await walker({ staticBoxes: arcade.staticBoxes, doors: (world as unknown as { doors: Map<string, never> }).doors });
    const people = new People(body.physics, world.getStaticFloor(), world.getChokepoints(), world.getStaticFloor(-1));
    (guards.getAgents() as unknown[]).splice(2);
    const [down, up] = guards.getAgents();
    const lastBodies = (): CrowdBody[] => guards.getBodies(true);
    // One goes down to look for somebody, one comes up to look for another, and the player, who is not wanted, walks down.
    for (const way of [WAY_DOWN, [...WAY_DOWN].reverse()]) {
      guards.clearPursuit();
      // Each is sent with the other one far away, as the nearest goes.
      const away = { x: 1000, z: 1000, floor: 0 };
      Object.assign(down, away, { path: [], mode: 'patrolling' });
      Object.assign(up, { path: [], mode: 'patrolling' }, placeOf(bottom));
      expect(guards.investigateAt({ x: 9.95, z: 12 }, 1)).toEqual([up.id]);
      Object.assign(up, away);
      Object.assign(down, { floor: 0 }, placeOf(top));
      expect(guards.investigateAt(below(2, 23.6), 1, { x: -1, z: 0 })).toEqual([down.id]);
      Object.assign(up, placeOf(bottom));
      people.reset();
      body.put({ x: way[0].x, z: way[0].z + (floorOf(way[0]) === 0 ? -1.2 : 0), floor: floorOf(way[0]) });
      const done = { down: Infinity, up: Infinity, player: Infinity };
      const goals = [...way];
      let before = body.physics.getPlayerPosition();
      for (let t = 0; t < 20 && Math.max(...Object.values(done)) === Infinity; t += DT) {
        const feet = body.physics.getPlayerPosition();
        const at = { x: feet.x, z: feet.z, floor: (feet.y < -2.05 ? -1 : 0) as 0 | -1 };
        const moved = { x: feet.x - before.x, z: feet.z - before.z };
        before = feet;
        const goal = goals[0];
        const wish = goal ? { x: (goal.x - at.x) / flatDistance(at, goal) * WALK * DT, z: (goal.z - at.z) / flatDistance(at, goal) * WALK * DT } : null;
        const crowd = people.beginFrame(DT, lastBodies(), at, wish && { desired: wish, moved });
        guards.update(DT, eyeOf(at), false, crowd);
        world.updateOuterDoorTraffic([], at, guards.getAgents(), DT);
        world.update(DT, { players: {} } as never);
        people.syncBodies(lastBodies(), at, new Set());
        if (goal) {
          body.step(goal, DT);
          if (flatDistance(body.physics.getPlayerPosition() as unknown as XZ, goal) < 0.4) goals.shift();
        } else done.player = Math.min(done.player, t);
        if (floorOf(down) === -1 && !stairAt(down)) done.down = Math.min(done.down, t);
        if (floorOf(up) === 0 && !stairAt(up)) done.up = Math.min(done.up, t);
      }
      expect(done.player, JSON.stringify(done)).toBeLessThan(20);
      expect(done.down, JSON.stringify(done)).toBeLessThan(20);
      expect(done.up, JSON.stringify(done)).toBeLessThan(20);
    }
    people.dispose();
    body.physics.dispose();
  }, 60_000);

  it('nobody upstairs sees, hears or catches somebody straight below', async () => {
    // A guard in the lounge right over the passage, one in the restroom over the corridor's South leg.
    for (const spot of [{ x: 4, z: 21.6 }, { x: -1.5, z: 20 }, { x: -5, z: 26.4 }]) {
      const arcade = await start(spot);
      const { guard, guards, step, caught } = arcade;
      for (const dx of [-1, 0, 1]) {
        const player = below(spot.x + dx, spot.z);
        for (let i = 0; i < 16; i++) step(eyeOf(player), true);
        expect(guards.isPursuing()).toBe(false);
        expect(caught).not.toHaveBeenCalled();
        expect(guards.hearNoise(player, 15)).toBeNull();
        expect(floorOf(guard)).toBe(0);
      }
    }
    // Nor anybody below, the other way round.
    const arcade = await start(below(-1.5, 15));
    for (let i = 0; i < 16; i++) arcade.step(eyeOf({ x: arcade.guard.x, z: arcade.guard.z }), true);
    expect(arcade.guards.isPursuing()).toBe(false);
  });

  it('a player caught downstairs is led up to a cabinet, the guard behind him all the way', async () => {
    const arcade = await start(below(-14.3, 3.6), Math.PI / 2);
    const { guard, guards, step, caught } = arcade;
    const place = below(-13.2, 3.6);
    step(eyeOf(place), true);
    for (let i = 0; i < 32 && !caught.mock.calls.length; i++) step(eyeOf(place), true);
    expect(caught).toHaveBeenCalled();
    guards.beginEscort(guard.id);
    // He walks where the arrow points, corner by corner.
    const cabinet = { x: 0, z: 10 };
    const at: Place = placeOf(place);
    const route = [below(-1.5, 3.6), below(-1.5, 23.6)];
    let farthest = 0;
    let t = 0;
    const seen = new Set<string>();
    for (; t < 40 && flatDistance(at, cabinet) > 1; t += DT) {
      const stop = firstStop(at, cabinet);
      // On the basement's floor the arrow points at the stairs' foot, through the walls, as upstairs at a cabinet.
      if (floorOf(at) === -1 && !stairAt(at)) expect(stop).toEqual(flatDistance(at, bottom) < 0.7 || at.z > bottom.z ? via[1] : bottom);
      seen.add(`${stop.x},${stop.z}`);
      const to = route[0] ?? stop;
      const gap = flatDistance(at, to);
      if (gap < 0.3 && route.length) route.shift();
      else walkTowards(at, to, Math.min(1, 3 * DT / gap));
      step(eyeOf(at), true, [at]);
      expect(guard.mode).toBe('escorting');
      farthest = Math.max(farthest, flatDistance(guard, at));
    }
    expect(t).toBeLessThan(40);
    // Well inside the 6 m that count as fleeing, round every corner.
    expect(farthest).toBeLessThan(4.5);
    expect(floorOf(guard)).toBe(0);
    expect(seen.size).toBeGreaterThanOrEqual(4);
    // From the farthest corner of the basement there is time to spare for it.
    expect(guards.pathDistance(below(-27.1, 3.6), cabinet) / WALK).toBeLessThan(ESCORT_TIME_LIMIT_S * 0.7);
    expect(caught).toHaveBeenCalledOnce();
    // The bearing the HUD shows is to that stop, not to the cabinet two floors' walls away.
    const from = below(-1.5, 23.6);
    expect(escortBearingRad({ x: 1, z: 0 }, from, firstStop(from, cabinet))).toBeCloseTo(0, 1);
  });

  it('the bell and a new shift in the middle of a chase on the stairs: every guard is upstairs again', async () => {
    const arcade = await start({ x: 9.95, z: 24 });
    const { guards, step, caught } = arcade;
    const player = runner({ x: 9.95, z: 27.5 }, [...via, bottom, below(-1.5, 23.6)], SPRINT);
    for (let i = 0; i < 20; i++) {
      player.step(DT);
      step(eyeOf(player.at), true, [player.at]);
    }
    expect(guards.getAgents().some((g) => stairAt(g))).toBe(true);
    guards.reset(2);
    for (const g of guards.getAgents()) {
      expect(floorOf(g)).toBe(0);
      expect(stairAt(g)).toBeNull();
      expect(g.mode).toBe('patrolling');
      expect(areaAt(g)?.id).not.toBe('service_corridor');
    }
    for (let i = 0; i < 64; i++) guards.update(DT, HIDDEN, false);
    expect(guards.getAgents().every((g) => floorOf(g) === 0)).toBe(true);
    expect(caught).not.toHaveBeenCalled();
  });
});
