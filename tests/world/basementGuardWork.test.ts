import { beforeAll, describe, expect, it, vi } from 'vitest';
import { OutageResponse, type OutageResponseDeps } from '../../src/outageResponse';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_DOORS, ELECTRICAL_MAIN_PANEL, ELECTRICAL_ROOM_BOUNDS } from '../../src/world/basementLayout';
import { BASEMENT_START, roundPoints } from '../../src/world/basementRound';
import type { DoorInteractableId } from '../../src/world/interactables';
import type { CrowdBody, XZ } from '../../src/world/crowd';
import { areaAt } from '../../src/world/doorRegistry';
import { EAST_STAIRS, FIRE_STAIRS, SOUTH_STAIRS, STAIRS, WEST_STAIRS, distanceOnFloor, flatDistance, floorOf, inRect, placeOf, placeOfFeet, stairAt, type StairSpec } from '../../src/world/floors';
import { People } from '../../src/world/people';
import { SPAWN_POS } from '../../src/world/scene';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { CORRIDOR_CRATE_PLACES, PRIZE_CAGE_BOUNDS, STOCKROOM_BOXES, STOCKROOM_TICKET_CRATE, STORAGE_CRATE_PLACES, STORAGE_NODES } from '../../src/world/storageLayout';
import { VAULT_SEARCH_POINT } from '../../src/world/vaultLayout';
import { reporterDestination } from '../../src/reporters';
import { withCash, withTool } from '../sim/testHelpers';
import { BASEMENT_GUARD, beatArcade, below, eyeOf, type Agent } from './basementBeat';
import { runTo } from './basementRun';
import { walker } from './basementWalk';
import { DOORS, DT, HIDDEN } from './guardArcade';

const LONG = 120_000;
/** A shift in which the player has just cut the power. */
const POWER_CUT = dispatch(withTool(dispatch(withCash(createInitialState(() => .5), 1000), { type: 'START_SHIFT', playerId: P }, () => .5), P, 'wireClippers'),
  { type: 'POWER_CUT', playerId: P }, () => .5);
const { cage, cageDoor, cageWestDoor, southEast, northLane } = STORAGE_NODES;
const onWestSide = (p: XZ) => floorOf(p) === -1 && p.x < 12;
/** Off the stairs, on the floor. */
const isOn = (p: XZ, floor: 0 | -1) => floorOf(p) === floor && !stairAt(p);

describe('his start and his round (V7)', () => {
  it('starts at the same free spot every shift, and his round is one straight clear walk after another', async () => {
    const { him, guards, interactables, world } = await beatArcade();
    for (const shift of [1, 5, 9]) {
      guards.reset(shift, { tail: true });
      expect(him()).toMatchObject({ ...BASEMENT_START, home: -1, mode: 'patrolling' });
    }
    expect(floorOf(placeOfFeet(SPAWN_POS))).toBe(0);
    expect(DOORS.every(([, at]) => distanceOnFloor(at, BASEMENT_START) > 4)).toBe(true);
    const crates = [...STORAGE_CRATE_PLACES, ...CORRIDOR_CRATE_PLACES];
    expect(crates.every((c) => flatDistance(c, BASEMENT_START) > 4)).toBe(true);
    const ground = world.getStaticFloor(-1);
    for (const number of [0, 1]) {
      for (const share of [0, 0.21, 0.41, 0.61, 0.81, 0.999]) {
        const points = roundPoints(number, () => share);
        [BASEMENT_START, ...points].slice(0, -1).forEach((from, i) => expect(interactables.canWalk(from, points[i]), `${number}, ${share}: ${i}`).toBe(true));
        expect(points[points.length - 1]).toEqual(BASEMENT_START);
        for (const p of points) {
          expect(onWestSide(p) && areaAt(p)?.kind).toBe('staff_room');
          expect(ground.blockedDisc(p.x, p.z, 0.35), `${p.x}, ${p.z}`).toBe(false);
          // Never on a crate that is still to come.
          for (const c of crates) expect(Math.abs(p.x - c.x) < c.w / 2 + 0.35 && Math.abs(p.z - c.z) < c.d / 2 + 0.35).toBe(false);
        }
      }
    }
  }, LONG);

  it('an honest player anywhere on his way is left alone, and gets by him in the 3 m corridor and in an aisle', async () => {
    const arcade = await beatArcade({ alone: true });
    const { guards, him, world, caught } = arcade;
    const body = await walker({ staticBoxes: arcade.staticBoxes, doors: (world as unknown as { doors: Map<string, never> }).doors });
    const people = new People(body.physics, world.getStaticFloor(), world.getChokepoints(), world.getStaticFloor(-1));
    for (const [his, line] of [
      [below(-1.5, 12), [below(-1.5, 20), below(-1.5, 5)]],
      [northLane[2], [below(-17.4, 21.4), below(-17.4, 12.5)]],
    ] as [XZ, XZ[]][]) {
      Object.assign(him(), placeOf(his));
      him().round!.at = 2;
      people.reset();
      const goals = line.slice(1);
      body.put(line[0]);
      let before = body.physics.getPlayerPosition();
      let t = 0;
      for (; goals.length && t < 12; t += DT) {
        const feet = body.physics.getPlayerPosition();
        const at = placeOfFeet(feet);
        const gap = flatDistance(at, goals[0]);
        const wish = { x: (goals[0].x - at.x) / gap * 4.8 * DT, z: (goals[0].z - at.z) / gap * 4.8 * DT };
        const crowd = people.beginFrame(DT, guards.getBodies(true) as CrowdBody[], at, { desired: wish, moved: { x: feet.x - before.x, z: feet.z - before.z } });
        before = feet;
        guards.update(DT, eyeOf(at), false, crowd);
        people.syncBodies(guards.getBodies(true), at, new Set());
        body.step(goals[0], DT);
        if (flatDistance(placeOfFeet(body.physics.getPlayerPosition()), goals[0]) < 0.5) goals.shift();
        expect(him().mode).toBe('patrolling');
      }
      expect(goals, `past ${his.x}, ${his.z}`).toEqual([]);
      expect(t).toBeLessThan(8);
    }
    expect(caught).not.toHaveBeenCalled();
    expect(arcade.shouts).not.toHaveBeenCalled();
  }, LONG);

  it('he goes round a prop in his way, and on past a point he can\'t get to', async () => {
    const { him, step, interactables } = await beatArcade({ alone: true });
    const real = interactables.canWalk.bind(interactables);
    // Nobody gets nearer than 2 m to the corridor's North-East corner.
    const corner = below(-1.5, 3.6);
    vi.spyOn(interactables, 'canWalk').mockImplementation((a, b, pass) => distanceOnFloor(b, corner) >= 2 && real(a, b, pass));
    let rounds = 0;
    for (let t = 0; t < 130 && rounds === 0; t += DT) {
      step();
      rounds = him().round!.number;
    }
    expect(rounds).toBe(1);
  }, LONG);

  it('how long a place goes unwatched on his round', async () => {
    const { guards, him, step } = await beatArcade({ alone: true });
    const spots: Record<string, XZ> = {
      'corridor, North side': below(-14, 3.6), 'corridor, East side': below(-1.5, 12), 'corridor, South side': below(-14, 27.2),
      'corridor, West side': below(-27.1, 15.4), 'South stairs\' foot': SOUTH_STAIRS.bottom, 'West stairs\' foot': WEST_STAIRS.bottom,
      'aisle 0': below(-24.2, 16.8), 'aisle 3': below(-14, 16.8), 'before the cage': cageDoor,
    };
    const names = Object.keys(spots);
    const since = names.map(() => 0);
    const worst = names.map(() => 0);
    for (let t = 0; t < 700; t += DT) {
      step();
      names.forEach((name, i) => {
        if (guards.hasLineOfSight(eyeOf(spots[name]))) since[i] = t;
        worst[i] = Math.max(worst[i], t - since[i]);
      });
    }
    names.forEach((name, i) => {
      expect(worst[i], name).toBeGreaterThan(20);
      expect(worst[i], name).toBeLessThan(name.startsWith('corridor, S') || name.startsWith('corridor, N') ? 180 : 110);
    });
    expect(him().mode).toBe('patrolling');
  }, LONG);
});

describe('the guards upstairs are as before (V7)', () => {
  it('their starts, their ways, their visits and the draws they share are the same with him and without', async () => {
    const run = async (without: boolean) => {
      const { guards, step } = await beatArcade({ shift: 5 });
      const draws = { n: 0 };
      let seed = 11;
      Object.assign(guards, { rng: () => { draws.n++; return (seed = (seed * 16807) % 2147483647) / 2147483647; } });
      guards.setSecurityDesk(SECURITY_DESK_SEAT);
      if (without) (guards.getAgents() as unknown as Agent[]).pop();
      const track: string[] = [];
      for (let t = 0; t < 150; t += DT) {
        // Somebody to run after, upstairs, for a while.
        const at = t > 60 && t < 75 ? { x: 9.5 - (t - 60), z: 0 } : null;
        if (Math.abs(t - 100) < DT / 2) guards.investigateAt({ x: 9.5, z: 19 }, 2, { x: 0, z: 1 });
        if (Math.abs(t - 120) < DT / 2) guards.hearNoise({ x: 9.5, z: 19 }, 45);
        step(at ? eyeOf(at) : HIDDEN, true);
        track.push(guards.getAgents().filter(({ id }) => id !== BASEMENT_GUARD).map((g) => `${g.id} ${g.mode} ${g.x} ${g.z} ${floorOf(g)} ${g.yaw}`).join('|'));
        if (guards.getAgents().some(({ mode }) => mode === 'pursuing') && t > 75) break;
      }
      return { track, draws: draws.n };
    };
    const [alone, together] = [await run(true), await run(false)];
    expect(together.draws).toBe(alone.draws);
    expect(together.track.length).toBe(alone.track.length);
    expect(together.track.findIndex((line, i) => line !== alone.track[i])).toBe(-1);
  }, LONG);

  it('nobody of theirs patrols below, and he never goes up without a reason', async () => {
    const { guards, step } = await beatArcade();
    let seed = 3;
    Object.assign(guards, { rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    for (let t = 0; t < 200; t += DT) {
      step();
      for (const g of guards.getAgents()) {
        expect(floorOf(g) === -1, `${g.id} at ${t}`).toBe(g.home === -1);
        if (g.id === BASEMENT_GUARD) expect(onWestSide(g) && areaAt(g)?.kind === 'staff_room' && !inRect(g, ELECTRICAL_ROOM_BOUNDS) && !inRect(g, PRIZE_CAGE_BOUNDS)).toBe(true);
      }
    }
  }, LONG);
});

describe('what calls him, and what doesn\'t (V7)', () => {
  let arcade: Awaited<ReturnType<typeof beatArcade>>;
  beforeAll(async () => { arcade = await beatArcade(); }, LONG);

  it('a desk visit, a power cut, a noise or a camera upstairs, and one on the vault\'s side leave him on his round', () => {
    const { guards, him, restart } = arcade;
    restart();
    // Only he is free.
    for (const g of guards.getAgents()) if (g !== him()) Object.assign(g, { mode: 'monitoring' });
    expect(guards.investigateAt(SOUTH_STAIRS.top, 2)).toEqual([]);
    expect(guards.hearNoise(SOUTH_STAIRS.top, 500)).toBeNull();
    expect(guards.investigateAt(EAST_STAIRS.bottom, 2)).toEqual([]);
    expect(guards.hearNoise(VAULT_SEARCH_POINT, 500)).toBeNull();
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    for (const g of guards.getAgents()) if (g !== him()) Object.assign(g, { mode: 'investigating' });
    for (let i = 0; i < 100; i++) (guards as unknown as { stepVisits(dt: number): void }).stepVisits(1);
    expect(him().mode).toBe('patrolling');
    // For something on his own side he comes, and with him the nearest of the others.
    restart();
    const called = guards.investigateAt(below(-14, 27.2), 2);
    expect(called[0]).toBe(BASEMENT_GUARD);
    expect(called[1]).toMatch(/^guard_\d$/);
    guards.clearPursuit();
    expect(guards.hearNoise(below(-14, 3.6), 20)).toBe(BASEMENT_GUARD);
  }, LONG);

  it.each<[string, XZ]>([['upstairs', { x: 0, z: 9 }], ['on his floor', below(-1.5, 23.6)], ['at the vault', VAULT_SEARCH_POINT]])('an alarm calls him too: %s', (_, at) => {
    const { guards, him, restart } = arcade;
    restart();
    expect(guards.raiseAlarm(at)).toBe(5);
    expect(him().mode).toBe('investigating');
  });

  it('after a catch by him somebody else follows the player, and he goes back down', async () => {
    const { guards, him, step, restart } = arcade;
    restart();
    Object.assign(him(), { x: 0, z: 0, floor: 0 });
    guards.beginEscort(BASEMENT_GUARD);
    expect(guards.followPlayer(BASEMENT_GUARD)).toBe(true);
    expect(guards.followPlayer(BASEMENT_GUARD)).toBe(false);
    guards.endEscort();
    guards.clearPursuit();
    const tails = guards.getAgents().filter(({ mode }) => mode === 'tailing');
    expect(tails).toHaveLength(1);
    expect(tails[0].home).toBe(0);
    expect(him().mode).toBe('patrolling');
    for (let t = 0; t < 60 && !isOn(him(), -1); t += DT) step(HIDDEN);
    expect(isOn(him(), -1)).toBe(true);
  }, LONG);

  it('in a power cut he goes on with his round, in the dark, and the nearest from upstairs comes to look', async () => {
    const { guards, him, step, restart } = arcade;
    restart();
    const deps = {
      world: { setPowerOut: vi.fn(), setCamerasDown: vi.fn() }, guards: () => guards, workers: () => null, desk: SECURITY_DESK_SEAT,
      dispatch: vi.fn(), sound: { playPowerDown: vi.fn(), playPowerBack: vi.fn() }, toast: vi.fn(), powerOut: vi.fn(), powerBack: vi.fn(),
    } satisfies OutageResponseDeps;
    const outage = new OutageResponse(deps);
    // Wherever he is on it.
    for (let t = 0; t < 40; t += DT) step();
    const { at } = him().round!;
    outage.step(POWER_CUT);
    expect(guards.getAgents().filter(({ mode }) => mode === 'investigating').map(({ home }) => home)).toEqual([0]);
    for (let t = 0; t < 25; t += DT) {
      step();
      expect(him().mode).toBe('patrolling');
    }
    expect(him().round!.at).toBeGreaterThan(at);
    outage.reset();
    guards.setSightRange(GUARD_SIGHT_RANGE_M);
  }, LONG);

  it('the bell, a restart and a new shift find him at his start, wherever he was', () => {
    const { guards, him, restart } = arcade;
    for (const [at, mode] of [
      [SOUTH_STAIRS.via[0], 'pursuing'], [{ x: 0, z: 0 }, 'escorting'], [WEST_STAIRS.top, 'investigating'],
      [EAST_STAIRS.bottom, 'patrolling'], [below(3, 20), 'pursuing'],
    ] as [XZ, Agent['mode']][]) {
      Object.assign(him(), { floor: 0 }, placeOf(at), { mode });
      if (mode === 'escorting') guards.beginEscort(BASEMENT_GUARD);
      // The bell only ends the chase and the escort: he walks home.
      guards.endEscort();
      guards.clearPursuit();
      expect(him()).toMatchObject({ mode: 'patrolling', stairPost: null });
      restart(2);
      expect(him()).toMatchObject({ ...BASEMENT_START, mode: 'patrolling' });
      expect(him().round).toMatchObject({ number: 0, at: 0 });
    }
  });

  it('from wherever a chase ended he walks home by himself, through no locked room and not the Break Room', async () => {
    const { him, step, restart } = arcade;
    for (const from of [
      { x: 0, z: 0 }, { x: 22, z: 0 }, { x: -23, z: 12 }, { x: -22.9, z: -28.5 }, { x: -12.65, z: -26 }, EAST_STAIRS.bottom, FIRE_STAIRS.bottom, below(2.46, 20), cage,
    ] as XZ[]) {
      restart();
      Object.assign(him(), { floor: 0 }, placeOf(from));
      const start = areaAt(from)?.id;
      let t = 0;
      for (; t < 150 && !(isOn(him(), -1) && onWestSide(him()) && him().round!.at > 0); t += DT) {
        step();
        const now = areaAt(him());
        if (now?.kind === 'locked_room' && now.id !== start) expect(now.id, `from ${from.x}, ${from.z}`).toBe('vault_lobby');
      }
      // Up to 200 m, at a walk.
      expect(t, `from ${from.x}, ${from.z}`).toBeLessThan(150);
    }
  }, LONG);
});

describe('chases with him in them (V7)', () => {
  it.each<[string, StairSpec, XZ, XZ[], XZ[]]>([
    ['South', SOUTH_STAIRS, below(-6, 20), [below(-1.5, 20.5), below(-1.5, 23.6)], [{ x: 9.5, z: 12 }, { x: 0, z: 9 }]],
    ['West', WEST_STAIRS, below(-22, 12.3), [below(-27.1, 12.3), below(-27.1, 0)], [{ x: -28, z: -25.4 }, { x: -28, z: -21 }, { x: -27.5, z: -5 }]],
  ])('from storage up the %s stairs, and home again', async (_, stair, from, out, on) => {
    const { guards, him, step, shouts, world } = await beatArcade({ alone: true });
    const player = { ...from };
    const behind = 3;
    const dx = Math.sign(out[0].x - from.x);
    Object.assign(him(), below(from.x - dx * behind, from.z), { yaw: dx * Math.PI / 2 });
    const run = runTo(player, [...out, stair.bottom, ...[...stair.via].reverse(), stair.top, ...on]);
    let up = false;
    for (let t = 0; t < 35 && !up; t += DT) {
      for (const id of ['south_stairs_door', 'west_stairs_door', 'staff_wing_west_door'] as const) {
        const [, at] = DOORS.find(([door]) => door === id)!;
        if (distanceOnFloor(at, player) < 1.6) world.openDoorForGuard(id);
      }
      run(6.3 * DT);
      step(eyeOf(player), true, [player]);
      up = isOn(him(), 0);
    }
    expect(up).toBe(true);
    expect(shouts).toHaveBeenCalled();
    // His outfit is changed: they let go of him.
    const { at } = him().round!;
    guards.clearPursuit();
    expect(him().round!.at).toBe(at);
    for (let t = 0; t < 60 && !isOn(him(), -1); t += DT) step();
    expect(isOn(him(), -1)).toBe(true);
    for (let t = 0; t < 200 && him().round!.number === 0; t += DT) step();
    expect(him().round!.number).toBe(1);
  }, LONG);

  it('two guards coming down and he going up pass on one stair', async () => {
    const arcade = await beatArcade();
    const { guards, him, world } = arcade;
    const body = await walker({ staticBoxes: arcade.staticBoxes, doors: (world as unknown as { doors: Map<string, never> }).doors });
    const people = new People(body.physics, world.getStaticFloor(), world.getChokepoints(), world.getStaticFloor(-1));
    const all = guards.getAgents() as unknown as Agent[];
    all.splice(2, all.length, him());
    const [one, two] = all;
    Object.assign(one, { x: 9.95, z: 21.4 });
    Object.assign(two, { x: 9.95, z: 19.5 });
    Object.assign(him(), below(-26, 27.2), { floor: -1 });
    guards.investigateAt(below(4, 23.6), 3, null, ({ home }) => home === 0);
    Object.assign(him(), placeOf(SOUTH_STAIRS.bottom), { mode: 'investigating', lastKnownPlayerPos: { x: 9.5, z: 12 }, searchRemaining: 3, path: [], pathGoal: null });
    const player = { x: 1000, z: 1000 };
    const done = new Set<string>();
    for (let t = 0; t < 20 && done.size < 3; t += DT) {
      const crowd = people.beginFrame(DT, guards.getBodies(true) as CrowdBody[], player, null);
      arcade.step(HIDDEN, false, [], crowd);
      for (const g of all) if (isOn(g, g === him() ? 0 : -1)) done.add(g.id);
    }
    expect([...done].sort()).toEqual(['guard_0', 'guard_1', BASEMENT_GUARD]);
  }, LONG);

  /** Lost below by all, with `count` guards called to look there. */
  const below3 = async (count: number) => {
    const made = await beatArcade();
    const all = made.guards.getAgents() as unknown as Agent[];
    all.splice(0, all.length, ...all.slice(0, count - 1), made.him());
    return made;
  };
  const posted = (agents: readonly Agent[]) => agents.filter((g) => g.stairPost);

  it.each<[string, XZ, StairSpec[]]>([
    ['the West side', below(-14, 27.2), [SOUTH_STAIRS, WEST_STAIRS]],
    ['the vault\'s side', below(29.8, 6.5), [EAST_STAIRS, FIRE_STAIRS]],
  ])('one of three waits at a head, turned the way the player would come, on %s; told again he stays', async (_, at, stairs) => {
    const { guards, step } = await below3(4);
    guards.raiseAlarm(at);
    let waiter: Agent | null = null;
    let stood = 0;
    for (let t = 0; t < 36; t += DT) {
      if (t > 0 && Math.abs(t % 10) < DT / 2) guards.raiseAlarm(at);
      step(HIDDEN, true);
      const now = posted(guards.getAgents());
      expect(now.length).toBeLessThan(2);
      if (!now.length) continue;
      waiter ??= now[0];
      expect(now[0].id, `at ${t}`).toBe(waiter.id);
      expect(stairs).toContain(waiter.stairPost!.stair);
      if (distanceOnFloor(waiter, waiter.stairPost!.at) < 0.01) stood += DT;
    }
    expect(waiter).not.toBeNull();
    expect(stood).toBeGreaterThan(5);
    const { stair, at: head } = waiter!.stairPost!;
    // A fire exit's is behind its door, where he could open it.
    expect(head).toEqual(placeOf(stair === FIRE_STAIRS ? FIRE_STAIRS.corner : stair.top));
    const off = Math.atan2(stair.via[0].x - head.x, stair.via[0].z - head.z) - waiter!.yaw;
    expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.01);
    // It is over: nobody waits any longer.
    guards.clearPursuit();
    expect(posted(guards.getAgents())).toEqual([]);
    expect(waiter!.mode).toBe('patrolling');
  }, LONG);

  it('he who waits catches the player coming up, and leaves when the chase moves upstairs or ends below', async () => {
    const { guards, step, caught, world } = await below3(4);
    const wait = () => {
      guards.raiseAlarm(below(-14, 27.2));
      for (let t = 0; t < 25; t += DT) {
        step(HIDDEN, true);
        const [g] = posted(guards.getAgents());
        if (g && distanceOnFloor(g, g.stairPost!.at) < 0.01) return g;
      }
      throw new Error('nobody waits');
    };
    // Up from the stairs.
    let g = wait();
    const { stair } = g.stairPost!;
    const player = { ...placeOf(stair.via[1]) };
    const run = runTo(player, [stair.via[0], stair.top]);
    for (let t = 0; t < 6 && !caught.mock.calls.length; t += DT) {
      const door = stair.well!.doors[0];
      if (distanceOnFloor(player, stair.top) < 4) world.openDoorForGuard(door.id as 'south_stairs_door');
      run(4.8 * DT);
      step(eyeOf(player), true, [player]);
    }
    expect(caught).toHaveBeenCalledWith(g.id);
    guards.clearPursuit();
    // Reported upstairs: he comes along.
    g = wait();
    guards.raiseAlarm({ x: 0, z: 0 });
    expect(g).toMatchObject({ mode: 'investigating', stairPost: null });
    guards.clearPursuit();
    // The others give up: so does he.
    g = wait();
    let t = 0;
    for (; t < 90 && g.stairPost; t += DT) step(HIDDEN, true);
    expect(t).toBeLessThan(90);
    for (; t < 150 && g.mode !== 'patrolling'; t += DT) step(HIDDEN, true);
    expect(g.mode).toBe('patrolling');
  }, LONG);

  it('with two after him nobody waits, nor in a chase upstairs, however many they are', async () => {
    const { guards, step } = await below3(2);
    const run = (rule: boolean) => {
      guards.reset(1);
      const all = guards.getAgents() as unknown as Agent[];
      all.splice(1, all.length - 2);
      const real = Object.getPrototypeOf(guards).stepStairPost;
      Object.assign(guards, { stepStairPost: rule ? real : () => {} });
      guards.raiseAlarm(below(-14, 27.2));
      const track: string[] = [];
      for (let t = 0; t < 30; t += DT) {
        step(HIDDEN, true);
        track.push(all.map((g) => `${g.x},${g.z},${g.yaw},${g.mode}`).join('|'));
      }
      return track;
    };
    expect(run(true)).toEqual(run(false));
    guards.reset(5);
    guards.raiseAlarm({ x: 0, z: 0 });
    for (let t = 0; t < 12; t += DT) {
      step(HIDDEN, true);
      expect(posted(guards.getAgents())).toEqual([]);
    }
  }, LONG);
});

describe('the electrical room and the prize cage with him about (V7)', () => {
  let arcade: Awaited<ReturnType<typeof beatArcade>>;
  beforeAll(async () => { arcade = await beatArcade({ alone: true }); }, LONG);

  /** He is sent to look at `spot` from `his` place; the player runs along `way` as soon as a door of the room opens or he is after him. */
  const getsAway = (spot: XZ, his: XZ, way: readonly XZ[]) => {
    const { guards, him, step, caught, world, restart, interactables } = arcade;
    restart();
    world.closeStaffDoors();
    caught.mockClear();
    Object.assign(him(), placeOf(his));
    guards.raiseAlarm(spot);
    const player = { ...placeOf(spot) };
    let run: ReturnType<typeof runTo> | null = null;
    for (let t = 0; t < 14; t += DT) {
      if (!run && (him().mode === 'pursuing' || ELECTRICAL_DOORS.some(({ id }) => world.isDoorOpen(id as DoorInteractableId)))) run = runTo(player, way);
      const from = placeOf(player);
      const near = ELECTRICAL_DOORS.map(({ id }) => id as DoorInteractableId).filter((id) => run && distanceOnFloor(DOORS.find(([d]) => d === id)![1], player) < 1.8);
      for (const id of near) world.openDoorForGuard(id);
      const done = run?.(7 * DT) ?? false;
      // An open door's leaf is no wall to a body, even as it swings.
      expect(interactables.canWalk(from, player, (id) => world.isDoorOpen(id))).toBe(true);
      step(eyeOf(player), true, [player]);
      if (caught.mock.calls.length) return false;
      if (done) return true;
    }
    return false;
  };

  it('with him at either of the electrical room\'s doors the other is a way out', () => {
    const [north, west] = [below(2.46, 23.6), below(-1.5, 20.95)];
    const inside = below(2.46, 20);
    for (const { stand } of [ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL]) {
      const spot = placeOf(stand);
      expect(getsAway(spot, north, [below(1.1, 20.4), below(1.1, 20.95), west, below(-1.5, 12), below(-1.5, 5)]), `${stand.x}, he comes from the passage`).toBe(true);
      expect(getsAway(spot, west, [inside, north, SOUTH_STAIRS.bottom]), `${stand.x}, he comes from the corridor`).toBe(true);
    }
  }, LONG);

  it('sent after somebody who stands in either room he goes in by one door and has him, with no change of mind', () => {
    const { guards, him, step, caught, world, restart } = arcade;
    for (const spot of [placeOf(ELECTRICAL_MAIN_PANEL.stand), below(4.1, 21.2), below(0.9, 19), placeOf(STOCKROOM_TICKET_CRATE.stand), placeOf(STOCKROOM_BOXES.stand), below(-8.3, 11.2)]) {
      for (const from of [below(4, 23.6), below(-1.5, 20), below(-1.5, 26), cageDoor, cageWestDoor, southEast, northLane[3]]) {
        restart();
        world.closeStaffDoors();
        caught.mockClear();
        Object.assign(him(), placeOf(from));
        guards.raiseAlarm(spot);
        const room = areaAt(spot)!.id;
        let entries = 0;
        let inside = false;
        let t = 0;
        for (; t < 25 && !caught.mock.calls.length; t += DT) {
          step(eyeOf(spot), true, []);
          const now = areaAt(him())?.id === room;
          if (now && !inside) entries++;
          inside = now;
        }
        const label = `${room} ${spot.x}, ${spot.z} from ${from.x}, ${from.z}`;
        expect(t, label).toBeLessThan(25);
        expect(entries, label).toBeLessThan(2);
      }
    }
  }, LONG);

  it('the cage can be raided unseen while he is on his round, and he catches a wanted raider he sees', () => {
    const { guards, him, step, caught, restart, world } = arcade;
    const spot = placeOf(STOCKROOM_TICKET_CRATE.stand);
    restart();
    world.closeStaffDoors();
    caught.mockClear();
    // The longest time without his eye on the stand, in two rounds.
    let [longest, since] = [0, 0];
    for (let t = 0; t < 180; t += DT) {
      step();
      if (guards.hasLineOfSight(eyeOf(spot))) {
        since = t;
      }
      longest = Math.max(longest, t - since);
    }
    expect(longest).toBeGreaterThan(30);
    // The boxes hide the crate's stand. On his way in or out, wanted, he is found on a round by the cage's doors and doesn't get off.
    const inTheOpen = below(-4.5, 12.9);
    expect(inRect(inTheOpen, PRIZE_CAGE_BOUNDS)).toBe(true);
    Object.assign(guards, { basementRng: () => 0.999 });
    restart();
    let t = 0;
    for (; t < 200 && !caught.mock.calls.length; t += DT) step(eyeOf(inTheOpen), true);
    expect(t).toBeLessThan(200);
    expect(him().mode).toBe('pursuing');
  }, LONG);
});

describe('a report about somebody downstairs (V7)', () => {
  it('waits before the West wing\'s staff door for a guard on the West stairs\' side, in the lounge for one elsewhere', async () => {
    const customer = { x: -20, z: -15 };
    for (const at of [WEST_STAIRS.bottom, below(-27.1, 0), below(-27.1, 20), { x: -29.86, z: -26.6 }]) {
      expect(reporterDestination(customer, [at]), `${at.x}, ${at.z}`).toEqual({ x: -28, z: expect.closeTo(-21.2, 6) });
    }
    // On the stairs he counts as at their top, in the staff hallway: before that one's own door, as ever.
    for (const at of WEST_STAIRS.via) expect(reporterDestination(customer, [at])).toEqual(reporterDestination(customer, [WEST_STAIRS.top]));
    for (const at of [SOUTH_STAIRS.bottom, SOUTH_STAIRS.via[0], below(-14, 3.6), below(-14, 20)]) expect(reporterDestination(customer, [at])).toEqual(placeOf(SOUTH_STAIRS.top));
    expect(STAIRS).toHaveLength(4);
  });
});
