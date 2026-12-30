import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NO_POWER, VENT_REFUSAL } from '../../src/crossings';
import { CROSSING_WAIT_SECONDS } from '../../src/crossingPorts';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { dispatch } from '../../src/sim/engine';
import { heldItem } from '../../src/sim/equipment';
import { DOOR_SPECS } from '../../src/world/doorRegistry';
import { SOUTH_STAIRS, eyeLevelAt, flatDistance, floorOf, groundY, sameFloor, type XZ } from '../../src/world/floors';
import { inLiftDoorway, liftLanding, liftLandings, liftSolids } from '../../src/world/goodsLift';
import { createCustomerNavigationGraph, createWorkerNavigationGraph } from '../../src/world/scene';
import { LIFT, STORAGE_MID, VENT_ENDS, isInLiftCar } from '../../src/world/storageLayout';
import { VENT_CRAWL_SECONDS, VENT_HOLD_SECONDS, ventStand } from '../../src/world/vent';
import { withTool } from '../sim/testHelpers';
import { BASEMENT_GUARD_ID } from '../../src/world/securityGuards';
import { People } from '../../src/world/people';
import { crossingsArcade } from './crossingsArcade';
import { DT } from './guardArcade';

/** V7 A3: the goods lift and the vent in the real building, with its guards, its doors and its stairs. */
const CAR: XZ = { x: LIFT.x, z: LIFT.z };
const [UP, DOWN] = [liftLanding(LIFT, 0), liftLanding(LIFT, -1)];
const [RESTROOM, STORAGE] = VENT_ENDS;
const [FROM, TO] = [ventStand(RESTROOM)[0], ventStand(STORAGE)[0]];
const RIDE = 10;
const LONG = 120_000;

let a: Awaited<ReturnType<typeof crossingsArcade>>;
beforeAll(async () => { a = await crossingsArcade(); }, LONG);
afterAll(() => a.dispose());
beforeEach(() => a.begin());

const near = (p: XZ, q: XZ, within = 0.3) => sameFloor(p, q) && flatDistance(p, q) < within;
const cutPower = () => {
  a.t.state = dispatch(withTool(a.t.state, LOCAL_PLAYER_ID, 'wireClippers'), { type: 'POWER_CUT', playerId: LOCAL_PLAYER_ID });
};
const takeDeed = () => { a.t.state = { ...a.t.state, heist: { ...a.t.state.heist, deed: 'hands' } }; };
const crawlIn = (id: 'vent_restroom' | 'vent_storage', wanted = true) => a.until(() => a.t.mode === 'crawling', 4, wanted, null, id);
/** The doors swing to where they are going, with somebody in every doorway of `held`. */
const settle = (held: readonly XZ[]) => {
  for (let i = 0; i < 8; i++) {
    a.world.updateOuterDoorTraffic([], { x: 1000, z: 1000 }, held, 1);
    a.world.update(1, a.t.state);
  }
};

describe('where they are in the building', () => {
  const places = () => [...liftLandings(LIFT, 0), ...liftLandings(LIFT, -1), ...VENT_ENDS.flatMap(ventStand)];

  it('before the doors and the grilles is free floor, whatever door is open, that guards can walk to', () => {
    for (const p of places()) {
      expect(a.world.isOpenFloor(p), JSON.stringify(p)).toBe(true);
      expect(a.nodes.some((n) => sameFloor(n, p) && a.interactables.canWalk(n, p)), JSON.stringify(p)).toBe(true);
    }
    const doorways = DOOR_SPECS.map(({ doorway }) => doorway);
    for (const { id } of DOOR_SPECS) a.world.openDoorForGuard(id);
    settle(doorways);
    for (const p of places()) expect(a.world.isOpenFloor(p), JSON.stringify(p)).toBe(true);
    settle([]);
  }, LONG);

  it("nobody's way leads through its doorway", () => {
    for (const graph of [createCustomerNavigationGraph(), createWorkerNavigationGraph(), a.nodes]) {
      for (const node of graph) for (const j of node.neighbors) {
        const to = graph[j];
        for (let k = 0; k <= 20; k++) {
          expect(inLiftDoorway(LIFT, { x: node.x + ((to.x - node.x) * k) / 20, z: node.z + ((to.z - node.z) * k) / 20 })).toBe(false);
        }
      }
    }
  });

  it('its back wall leaves the service corridor its 3 m', () => {
    expect(Math.max(...liftSolids(LIFT).map(({ rect }) => rect.maxZ))).toBeLessThan(25.7);
  });

  it('the floor is open as the doors stand: a leaf, shut or open, and the lift', () => {
    const { doorway } = DOOR_SPECS.find(({ id }) => id === 'staff_wing_door')!;
    settle([]);
    expect(a.world.isOpenFloor(doorway)).toBe(false);
    a.world.openDoorForGuard('staff_wing_door');
    settle([doorway]);
    expect(a.world.isOpenFloor(doorway)).toBe(true);
    // Where the leaf has swung to there was floor before.
    const { pivot } = (a.world as unknown as { doors: Map<string, { pivot: THREE.Object3D }> }).doors.get('staff_wing_door')!;
    const leaf = new THREE.Box3().setFromObject(pivot);
    const round: XZ[] = [];
    for (let x = -1.6; x <= 1.6; x += 0.2) for (let z = -1.6; z <= 1.6; z += 0.2) round.push({ x: doorway.x + x, z: doorway.z + z });
    const shutOff = round.filter((p) => !a.world.isOpenFloor(p));
    settle([]);
    const byLeaf = shutOff.filter((p) => a.world.isOpenFloor(p));
    expect(byLeaf.length).toBeGreaterThan(3);
    for (const { x, z } of byLeaf) expect(leaf.distanceToPoint(new THREE.Vector3(x, 1, z))).toBeLessThan(0.35);

    const inDoorway = { x: LIFT.x, z: 23.25 };
    expect([CAR, inDoorway].map((p) => a.world.isOpenFloor(p))).toEqual([true, true]);
    expect([CAR, inDoorway].map((p) => a.world.isOpenFloor({ ...p, floor: -1 }))).toEqual([false, false]);
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    a.until(() => a.t.events.includes('opened'), 15);
    expect([CAR, inDoorway].map((p) => a.world.isOpenFloor(p))).toEqual([false, false]);
    expect([CAR, inDoorway].map((p) => a.world.isOpenFloor({ ...p, floor: -1 }))).toEqual([true, true]);
  }, LONG);
});

describe('a ride in the real building', () => {
  it('on his own feet: in, down, and out into the storage hall', () => {
    a.put(UP);
    expect(a.until(() => near(a.here(), CAR), 5, true, CAR)).toBeLessThan(2);
    expect(a.crossings.prompt('lift_down')).toEqual({ prompt: '[E] Go Down', actionable: true });
    expect(a.crossings.rider.press('lift_down')).toBe(true);
    let last = a.eye().y;
    const jumps: number[] = [];
    const seconds = a.until(() => {
      const { y } = a.eye();
      if (Math.abs(y - last) > 0.01) jumps.push(y - last);
      last = y;
      return a.t.events.includes('opened');
    }, 15);
    expect(seconds).toBeCloseTo(RIDE, 0);
    expect(jumps.map((by) => by.toFixed(2))).toEqual(['-4.00']);
    expect(a.t.events).toEqual(['closing', 'departed', 'halfway', 'arrived', 'opened']);
    expect(a.sounds.playLiftBell).toHaveBeenCalledWith(1);
    expect(a.until(() => near(a.here(), DOWN), 5, true, DOWN)).toBeLessThan(2);
    expect(a.crossings.prompt('lift_call_middle')).toEqual({ prompt: '[E] Call the Lift', actionable: true });
  }, LONG);

  it('the power cut below, it takes him nowhere till it is back, and then up', () => {
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    a.until(() => a.t.events.includes('opened'), 15);
    cutPower();
    expect(a.t.state.power.outage).toBe(true);
    a.frame();
    expect(a.crossings.prompt('lift_up')).toEqual({ prompt: NO_POWER, actionable: false });
    expect(a.crossings.rider.press('lift_up')).toBe(false);
    expect(a.toast).toHaveBeenLastCalledWith(NO_POWER, expect.any(Number));
    a.t.events.length = 0;
    a.until(() => false, 3);
    expect([a.t.events, floorOf(a.here())]).toEqual([[], -1]);
    a.t.state = dispatch(a.t.state, { type: 'POWER_RESTORED' });
    a.frame();
    expect(a.crossings.prompt('lift_up')).toEqual({ prompt: '[E] Go Up', actionable: true });
    expect(a.crossings.rider.press('lift_up')).toBe(true);
    // Cut again on the way, it finishes.
    a.until(() => a.t.events.includes('departed'), 3);
    a.t.state = { ...a.t.state, power: { ...a.t.state.power, outage: true } };
    a.until(() => a.t.events.includes('opened'), 12);
    expect(floorOf(a.here())).toBe(0);
  }, LONG);

  it('the deed goes with him, but not into the vent', () => {
    takeDeed();
    expect(heldItem(a.t.state, LOCAL_PLAYER_ID)).toEqual({ kind: 'deed' });
    a.put({ ...CAR, floor: 0 });
    expect(a.crossings.rider.press('lift_down')).toBe(true);
    a.until(() => a.t.events.includes('opened'), 15);
    expect([floorOf(a.here()), heldItem(a.t.state, LOCAL_PLAYER_ID)]).toEqual([-1, { kind: 'deed' }]);
    a.put(TO);
    expect(a.crossings.prompt('vent_storage')).toEqual({ prompt: VENT_REFUSAL, actionable: false });
    a.until(() => false, 3, true, null, 'vent_storage');
    expect(a.t.mode).toBe('walking');
    expect(a.toast).toHaveBeenLastCalledWith(VENT_REFUSAL, expect.any(Number));
  }, LONG);

  it('stands still with him under Pause or a window that stops the guards, its motor silent, and goes on without him while he plays', () => {
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    a.until(() => a.t.events.includes('departed'), 3);
    a.until(() => false, 1);
    expect(a.sounds.updateLiftMotor).toHaveBeenLastCalledWith(1);
    for (const mode of ['pause', 'minigame']) {
      a.setMode(mode);
      a.until(() => false, 12);
      expect(a.t.events, mode).toEqual(['closing', 'departed']);
      expect(a.sounds.updateLiftMotor).toHaveBeenLastCalledWith(0);
    }
    a.setMode('walking');
    expect(a.until(() => a.t.events.includes('opened'), 12)).toBeLessThan(8.5);
    a.put({ x: 0, z: 0 });
    expect(a.crossings.rider.press('lift_call_middle')).toBe(true);
    for (let i = 0; i < 12 / DT; i++) a.crossings.stepLift(DT, false, true);
    expect(a.crossings.lift.floor).toBe(0);
  }, LONG);

  it('the bell or a restart on the way leaves him before its shut doors, on the floor he was at', () => {
    for (const until of ['departed', 'halfway'] as const) {
      a.begin();
      a.put(CAR);
      a.crossings.rider.press('lift_down');
      a.until(() => a.t.events.includes(until), 12);
      const floor = floorOf(a.here());
      a.crossings.reset();
      expect(a.crossings.lift.floor).toBe(0);
      // Upstairs its doors are open again, below they are shut.
      expect(near(a.here(), floor === 0 ? CAR : DOWN, 1.3)).toBe(true);
      expect(isInLiftCar(a.here())).toBe(floor === 0);
      expect(a.world.isOpenFloor(a.here())).toBe(true);
      expect(a.sounds.updateLiftMotor).toHaveBeenLastCalledWith(0);
    }
  }, LONG);
});

describe('guards after him', () => {
  it('one catches him in the open car, upstairs and below, and never sets foot in it', () => {
    for (const floor of [0, -1] as const) {
      const landing = floor === 0 ? UP : DOWN;
      a.begin();
      if (floor === -1) {
        a.put(CAR);
        a.crossings.rider.press('lift_down');
        a.until(() => a.t.events.includes('opened'), 15);
      }
      Object.assign(a.guard, { x: landing.x, z: landing.z - 5, floor, yaw: 0 });
      a.put({ ...CAR, floor });
      const seconds = a.until(() => {
        expect(isInLiftCar(a.guard)).toBe(false);
        return a.caught.mock.calls.length > 0;
      }, 6);
      expect(seconds, `floor ${floor}`).toBeLessThan(3);
      // Caught, he is not carried off.
      expect(a.crossings.rider.press(floor === 0 ? 'lift_down' : 'lift_up')).toBe(false);
    }
  }, LONG);

  it('who saw him go in it runs round by the stairs, and waits before its doors on the other floor', () => {
    a.begin({ x: LIFT.x, z: 11 }, CAR);
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    a.until(() => a.t.events.includes('departed'), 3);
    expect(a.guard.mode).toBe('investigating');
    expect(a.caught).not.toHaveBeenCalled();
    let byStairs = false;
    // The player leaves the car's front and hides from sight behind it.
    const seconds = a.until(() => {
      byStairs ||= near(a.guard, SOUTH_STAIRS.bottom, 1);
      if (a.t.events.includes('opened')) a.put({ x: 1000, z: 1000 });
      return near(a.guard, DOWN);
    }, 30);
    // 94 m of way: he is there some seconds after the player.
    expect(byStairs).toBe(true);
    expect(seconds).toBeGreaterThan(RIDE);
    expect(seconds).toBeLessThan(20);
    a.until(() => false, 2);
    expect(Math.abs(Math.sin((a.guard.yaw - DOWN.yaw) / 2))).toBeLessThan(0.01);
    expect(a.until(() => a.guard.mode === 'patrolling', CROSSING_WAIT_SECONDS + 1)).toBeLessThan(CROSSING_WAIT_SECONDS);
  }, LONG);

  it('one after him who hears it below is at its doors before it opens, and catches him there', () => {
    a.begin({ x: -10.8, z: 21.4, floor: -1 }, DOWN);
    // On the alarm every guard is after him, wherever he is.
    a.t.alarmed = true;
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    expect(a.until(() => near(a.guard, DOWN), 20)).toBeLessThan(6);
    expect(a.t.events).not.toContain('arrived');
    expect(a.until(() => a.caught.mock.calls.length > 0, 10)).toBeLessThan(8);
    expect(a.t.events).toContain('opened');
    expect(isInLiftCar(a.guard)).toBe(false);
  }, LONG);

  it("the basement's own guard answers the lift and the vent like the others", () => {
    const him = () => a.guards.getAgents().find(({ id }) => id === BASEMENT_GUARD_ID)!;
    const alone = (at: XZ, to: XZ) => {
      a.begin();
      a.guards.reset(1);
      const all = a.guards.getAgents() as unknown[];
      all.splice(0, all.length, him());
      Object.assign(him(), { ...at, yaw: Math.atan2(to.x - at.x, to.z - at.z) });
    };
    // The lift comes down near him, with every guard after the player.
    alone({ x: -10.8, z: 21.4, floor: -1 }, DOWN);
    a.t.alarmed = true;
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    expect(a.until(() => near(him(), DOWN), 20)).toBeLessThan(6);
    expect(a.t.events).not.toContain('arrived');
    expect(a.until(() => a.caught.mock.calls.length > 0, 10)).toBeLessThan(8);
    // He sees him go into the vent below, and runs for the grille upstairs.
    alone({ x: 500, z: 500 }, TO);
    a.put(TO);
    a.until(() => a.crossings.vent.progress > 0.9, 3, false, null, 'vent_storage');
    Object.assign(him(), { x: TO.x + 3.1, z: TO.z + 0.9, floor: -1, yaw: -Math.PI / 2 });
    a.until(() => a.t.mode === 'crawling', 1, true, null, 'vent_storage');
    a.until(() => a.t.mode === 'walking', 6);
    a.put({ x: 1000, z: 1000 });
    expect(a.until(() => near(him(), FROM), 30)).toBeLessThan(20);
  }, LONG);

  it('several of them crowding round its open doors, not one body stands in the car', () => {
    for (const floor of [0, -1] as const) {
      a.begin();
      if (floor === -1) {
        a.put(CAR);
        a.crossings.rider.press('lift_down');
        a.until(() => a.t.events.includes('opened'), 15);
      }
      const people = new People(a.physics as never, a.world.getStaticFloor(), a.world.getChokepoints(), a.world.getStaticFloor(-1));
      const { x, z } = liftLanding(LIFT, floor);
      a.guards.getAgents().forEach((g, i) => Object.assign(g, { x: x + (i - 1.5) * 0.5, z: z - 1 - (i % 2), floor, yaw: 0 }));
      let nearest = -Infinity;
      for (let t = 0; t < 12; t += DT) {
        a.guards.holdCatches();
        // He moves about in the car, and they after him.
        a.put({ x: LIFT.x + Math.sin(t) * 0.8, z: LIFT.z + 0.3 * Math.cos(1.7 * t), floor });
        a.step(a.eye(), true, [], people.beginFrame(DT, a.guards.getBodies(true), a.here(), null));
        for (const body of a.guards.getBodies(true)) {
          expect(isInLiftCar(body), `floor ${floor}, ${t}: ${body.id} at ${body.x}, ${body.z}`).toBe(false);
          if (Math.abs(body.x - LIFT.x) < 2) nearest = Math.max(nearest, body.z);
        }
        people.syncBodies(a.guards.getBodies(true), a.here(), new Set());
      }
      // They did come up to it.
      expect(nearest, `floor ${floor}`).toBeGreaterThan(22.5);
      people.dispose();
    }
  }, LONG);

  it('nobody who is after nobody stirs for it', () => {
    a.begin(STORAGE_MID, { x: 0, z: 20 });
    a.put(CAR);
    a.crossings.rider.press('lift_down');
    a.until(() => a.t.events.includes('departed'), 3, false);
    expect(a.guard.mode).toBe('patrolling');
  }, LONG);
});

describe('the vent in the real building', () => {
  it('takes him to the storage hall and back, on open floor, looking into the room', () => {
    a.put(FROM);
    expect(crawlIn('vent_restroom')).toBeCloseTo(VENT_HOLD_SECONDS, 0);
    expect(a.until(() => a.t.mode === 'walking', 6)).toBeCloseTo(VENT_CRAWL_SECONDS, 0);
    expect(near(a.here(), TO, 0.01)).toBe(true);
    expect(a.eye().y).toBeCloseTo(eyeLevelAt(TO), 1);
    expect(Math.abs(Math.sin((a.player.yaw - Math.PI - STORAGE.yaw) / 2))).toBeLessThan(1e-6);
    expect(crawlIn('vent_storage')).toBeLessThan(3);
    a.until(() => a.t.mode === 'walking', 6);
    expect(near(a.here(), FROM, 0.01)).toBe(true);
    expect(a.world.isOpenFloor(a.here())).toBe(true);
    expect(a.sounds.playVentKnock).toHaveBeenCalledTimes(16);
  }, LONG);

  it('nobody sees him in it, from either end, nor touches him', () => {
    a.put(TO);
    crawlIn('vent_storage', false);
    const seenAt = (at: XZ) => {
      Object.assign(a.guard, { ...at, floor: floorOf(at), mode: 'patrolling', yaw: 0 });
      return a.guards.hasLineOfSight(new THREE.Vector3(at.x, groundY(at) + 1.65, at.z + 0.5));
    };
    expect([FROM, TO].map(seenAt)).toEqual([false, false]);
    a.until(() => a.t.mode === 'walking', 3.5);
    expect(a.t.mode).toBe('crawling');
    expect(a.caught).not.toHaveBeenCalled();
    a.until(() => a.t.mode === 'walking', 1);
    expect([FROM, TO].map(seenAt)).toEqual([true, true]);
  }, LONG);

  it('who saw him go in runs for the other end by the stairs, and he has the way to himself till then', () => {
    a.put(FROM);
    a.until(() => a.crossings.vent.progress > 0.9, 3, false, null, 'vent_restroom');
    // He comes in only now, or he would be in time to catch him at the grille.
    Object.assign(a.guard, { x: FROM.x, z: FROM.z + 3.1, floor: 0, yaw: Math.PI });
    a.until(() => a.t.mode === 'crawling', 1, true, null, 'vent_restroom');
    expect(a.caught).not.toHaveBeenCalled();
    expect(a.guard.mode).toBe('investigating');
    expect(a.until(() => a.t.mode === 'walking', 6)).toBeLessThan(4.1);
    a.put({ x: 1000, z: 1000 });
    const seconds = a.until(() => near(a.guard, TO), 30);
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(20);
  }, LONG);

  it('a restart gets him out where he counts as at, and Pause keeps him in', () => {
    a.put(FROM);
    crawlIn('vent_restroom');
    a.until(() => false, 1);
    a.setMode('pause');
    const knocks = a.sounds.playVentKnock.mock.calls.length;
    expect(knocks).toBe(3);
    a.until(() => false, 6);
    expect(a.crossings.vent.crawling).toBe(true);
    a.crossings.reset();
    a.until(() => false, 3);
    // He knocks on nothing under Pause, nor once he is out.
    expect(a.sounds.playVentKnock).toHaveBeenCalledTimes(knocks);
    expect([a.crossings.vent.crawling, near(a.here(), FROM, 0.01)]).toEqual([false, true]);
  }, LONG);
});

describe('the end of a shift', () => {
  it('a player in the car or the vent when the shift ends stands on free floor', () => {
    const everyPlace = [...liftLandings(LIFT, 0), ...liftLandings(LIFT, -1), ...VENT_ENDS.flatMap(ventStand)];
    const check = (label: string) => {
      a.crossings.reset();
      const at = a.here();
      expect(a.world.isOpenFloor(at), `${label}: ${JSON.stringify(at)}`).toBe(true);
      const gaps = [...a.guards.getBodies(true), ...a.t.bodies].filter((b) => sameFloor(b, at)).map((b) => flatDistance(b, at));
      expect(Math.min(Infinity, ...gaps), label).toBeGreaterThanOrEqual(0.7);
      expect([a.crossings.vent.crawling, a.crossings.lift.floor], label).toEqual([false, 0]);
    };
    for (const from of [0, -1] as const) {
      // Standing open, its doors shutting, on the way, past halfway, and there.
      for (const seconds of [0, 0.5, 3, 7, 9.5, 11]) {
        a.begin();
        a.crossings.lift.reset(from);
        a.crossings.stepLift(0, true, true);
        a.put({ ...CAR, floor: from });
        a.t.bodies = everyPlace;
        if (seconds > 0) expect(a.crossings.rider.press(from === 0 ? 'lift_down' : 'lift_up')).toBe(true);
        a.until(() => false, seconds);
        const { floor } = a.crossings.lift;
        expect([floorOf(a.here()), floor]).toEqual(seconds < 5 ? [from, from] : [-1 - from, -1 - from]);
        check(`car from ${from}, ${seconds} s`);
        expect(floorOf(a.here())).toBe(floor);
      }
    }
    for (const end of VENT_ENDS) for (const seconds of [0.5, 1.9, 2.1, 3.9]) {
      a.begin();
      a.put(ventStand(end)[0]);
      crawlIn(end.id);
      a.t.bodies = everyPlace;
      a.until(() => false, seconds);
      expect(a.t.mode).toBe('crawling');
      check(`${end.id}, ${seconds} s`);
      expect(floorOf(a.here()) === (end.floor ?? 0)).toBe(seconds < 2);
    }
  }, LONG);
});
