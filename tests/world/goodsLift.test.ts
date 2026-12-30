import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import type { AssetRegistry } from '../../src/world/assets';
import { BASEMENT_CEILING_M } from '../../src/world/basementLayout';
import { floorGroup, floorsInView } from '../../src/world/floorView';
import {
  EYE_HEIGHT_M, FLOOR_Y, eyeLevelAt, flatDistance, groundBelow, inRect, placeOfFeet, type FloorId, type FloorRect, type XZ,
} from '../../src/world/floors';
import {
  GoodsLift, LIFT_CAR, LIFT_DOOR, LIFT_DOOR_SECONDS, LIFT_NOISE_M, LIFT_RIDE_SECONDS, LIFT_WALL_M, SAW_HIM_SECONDS,
  guardsWhoHear, guardsWhoSaw, inCar, inLiftDoorway, liftCar, liftDoor, liftLanding, liftLandings, liftSolids,
  type Errand, type LiftEvent, type LiftGuard, type LiftSpec, type Walk,
} from '../../src/world/goodsLift';
import { GoodsLift3d, VentGrilles3d } from '../../src/world/goodsLift3d';
import { InteractableManager } from '../../src/world/interactables';
import { LightingController } from '../../src/world/lighting';
import { PLAYER_RADIUS_M, PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld } from '../../src/world/scene';
import { GUARD_CORNER_SECONDS, SecurityGuardManager } from '../../src/world/securityGuards';

const CLEAR = { powerOut: false, doorwayClear: true };
const BLOCKED = { powerOut: false, doorwayClear: false };
const DARK = { powerOut: true, doorwayClear: true };
const RATES = [10, 20, 30, 60, 144, 240];

/** Runs that long, and says what happened when. */
function run(lift: GoodsLift, seconds: number, how: Parameters<GoodsLift['step']>[1] = CLEAR, hz = 60) {
  const events: { event: LiftEvent; at: number }[] = [];
  for (let i = 1; i <= Math.round(seconds * hz); i++) {
    const event = lift.step(1 / hz, how);
    if (event) events.push({ event, at: i / hz });
  }
  return events;
}
const names = (events: readonly { event: LiftEvent }[]) => events.map(({ event }) => event);
const TRIP = ['closing', 'departed', 'halfway', 'arrived', 'opened'];

describe('the goods lift (V7 A3)', () => {
  it('stands on the middle floor with its doors open at first', () => {
    const lift = new GoodsLift();
    expect([lift.floor, lift.phase, lift.destination]).toEqual([0, 'open', null]);
    expect([lift.doorShut(0), lift.doorShut(-1)]).toEqual([false, true]);
    expect(run(lift, 30)).toEqual([]);
  });

  it.each(RATES)('shuts its doors in 1 s, rides 8 s and opens them in 1 s, at %i Hz', (hz) => {
    expect([LIFT_DOOR_SECONDS, LIFT_RIDE_SECONDS]).toEqual([1, 8]);
    const lift = new GoodsLift();
    expect(lift.ride()).toBe(true);
    const events = run(lift, 12, CLEAR, hz);
    expect(names(events)).toEqual(TRIP);
    const [closing, departed, halfway, arrived, opened] = events.map(({ at }) => at);
    expect(departed - closing).toBeCloseTo(1, 6);
    expect(Math.abs(halfway - departed - 4)).toBeLessThan(1 / hz + 1e-6);
    expect(Math.abs(arrived - departed - 8)).toBeLessThan(1 / hz + 1e-6);
    expect(Math.abs(opened - closing - 10)).toBeLessThan(1 / hz + 1e-6);
    expect([lift.floor, lift.phase, lift.destination]).toEqual([-1, 'open', null]);
  });

  it('loses no event and no time to a slow frame', () => {
    const lift = new GoodsLift();
    lift.ride();
    const events: (LiftEvent | null)[] = [];
    for (let i = 0; i < 6; i++) events.push(lift.step(3, CLEAR));
    expect(events.filter(Boolean)).toEqual(TRIP);
  });

  it('comes to whoever calls it, and only from the other floor', () => {
    const lift = new GoodsLift();
    expect(lift.call(0)).toBe(false);
    expect(lift.call(-1)).toBe(true);
    expect(lift.destination).toBe(-1);
    expect(lift.call(-1)).toBe(false);
    run(lift, 11);
    expect(lift.floor).toBe(-1);
    expect(lift.call(-1)).toBe(false);
    expect(lift.call(0)).toBe(true);
  });

  it('takes no other order till it has opened its doors again', () => {
    const lift = new GoodsLift();
    lift.ride();
    for (let i = 0; i < 100; i++) {
      expect([lift.ride(), lift.call(0), lift.call(-1)]).toEqual([false, false, false]);
      run(lift, 0.1);
    }
    run(lift, 0.1);
    expect(lift.ride()).toBe(true);
  });

  it('is on one floor or the other at every instant, and changes halfway', () => {
    const lift = new GoodsLift();
    lift.ride();
    let changes = 0;
    let before: FloorId = lift.floor;
    for (let i = 0; i < 660; i++) {
      const event = lift.step(1 / 60, CLEAR);
      expect([0, -1]).toContain(lift.floor);
      expect(lift.floor !== before).toBe(event === 'halfway');
      if (lift.floor !== before) {
        changes++;
        expect(lift.height).toBeCloseTo(2, 1);
      }
      before = lift.floor;
    }
    expect(changes).toBe(1);
  });

  it('its height goes smoothly from floor to floor, both ways', () => {
    for (const from of [0, -1] as const) {
      const lift = new GoodsLift();
      lift.reset(from);
      const [start, end] = [from === 0 ? 4 : 0, from === 0 ? 0 : 4];
      expect(lift.height).toBe(start);
      lift.ride();
      let [last, fastest] = [start, 0];
      for (let i = 0; i < 660; i++) {
        lift.step(1 / 60, CLEAR);
        const moved = (lift.height - last) * Math.sign(end - start);
        expect(moved).toBeGreaterThanOrEqual(-1e-9);
        fastest = Math.max(fastest, moved * 60);
        last = lift.height;
      }
      expect(last).toBe(end);
      expect(fastest).toBeLessThan(0.7);
    }
  });

  it('does not start in a power cut, whoever asks', () => {
    const lift = new GoodsLift();
    lift.step(1 / 60, DARK);
    expect([lift.call(-1), lift.ride()]).toEqual([false, false]);
    expect(run(lift, 20, DARK)).toEqual([]);
    lift.step(1 / 60, CLEAR);
    expect(lift.ride()).toBe(true);
  });

  it('a ride already begun finishes in the dark, from its doors on', () => {
    for (const cutAfter of [0.1, 0.9, 3, 8, 9.5]) {
      const lift = new GoodsLift();
      lift.ride();
      const events = [...run(lift, cutAfter), ...run(lift, 11, DARK)];
      expect(names(events), `cut after ${cutAfter} s`).toEqual(TRIP);
      expect([lift.floor, lift.phase, lift.ride()]).toEqual([-1, 'open', false]);
    }
  });

  it('one that still waits for its doorway has not begun: the cut calls it off', () => {
    const lift = new GoodsLift();
    lift.ride();
    run(lift, 1, BLOCKED);
    expect(names(run(lift, 2, DARK))).toEqual(['cancelled']);
    expect([lift.phase, lift.destination]).toEqual(['open', null]);
    expect(run(lift, 5, CLEAR)).toEqual([]);
  });

  it('its doors wait for a clear doorway', () => {
    const lift = new GoodsLift();
    lift.ride();
    expect(run(lift, 30, BLOCKED)).toEqual([]);
    expect([lift.phase, lift.floor, lift.doorShut(0)]).toEqual(['open', 0, false]);
    expect(names(run(lift, 11))).toEqual(TRIP);
  });

  it('open again if somebody steps in, and then it goes where it was going', () => {
    for (const after of [0.1, 0.5, 0.95]) {
      const lift = new GoodsLift();
      lift.ride();
      run(lift, after);
      expect(lift.phase).toBe('closing');
      const share = lift.openShare(0);
      expect(lift.step(1 / 60, BLOCKED)).toBe('reopening');
      expect(lift.phase).toBe('opening');
      // From where they were, not from shut; and nobody meets a shut door meanwhile.
      expect(lift.openShare(0)).toBeCloseTo(share, 1);
      expect(lift.doorShut(0)).toBe(false);
      expect(run(lift, 5, BLOCKED)).toEqual([]);
      expect(lift.phase).toBe('open');
      expect(names(run(lift, 11))).toEqual(TRIP);
      expect(lift.floor).toBe(-1);
    }
  });

  it('opened for somebody in a power cut, they stay open', () => {
    const lift = new GoodsLift();
    lift.ride();
    run(lift, 0.5);
    const events = names([...run(lift, 0.1, { powerOut: true, doorwayClear: false }), ...run(lift, 5, DARK)]);
    expect(events).toEqual(['reopening', 'cancelled']);
    expect([lift.floor, lift.phase]).toEqual([0, 'open']);
  });

  it('a trip can be called off till the doors are shut: they open again and it stays', () => {
    for (const [after, called] of [[0, true], [0.5, true], [2, false], [6, false], [9.5, false]] as const) {
      const lift = new GoodsLift();
      lift.ride();
      run(lift, after);
      expect(lift.callOff(), `after ${after} s`).toBe(called);
      run(lift, 11);
      expect([lift.floor, lift.phase, lift.destination]).toEqual([called ? 0 : -1, 'open', null]);
    }
    expect(new GoodsLift().callOff()).toBe(false);
  });

  it('a door is a wall from when it is shut till it is open, and always where the car is not', () => {
    const lift = new GoodsLift();
    lift.ride();
    for (let i = 0; i < 700; i++) {
      lift.step(1 / 60, CLEAR);
      const away = lift.phase === 'moving' || lift.phase === 'opening';
      expect(lift.doorShut(lift.floor)).toBe(away);
      expect(lift.doorShut(lift.floor === 0 ? -1 : 0)).toBe(true);
      expect(lift.openShare(lift.floor === 0 ? -1 : 0)).toBe(0);
      if (lift.phase === 'moving') expect(lift.openShare(lift.floor)).toBe(0);
    }
  });

  it('stands still when time does, and starts over on reset', () => {
    const lift = new GoodsLift();
    lift.ride();
    run(lift, 4);
    const height = lift.height;
    for (let i = 0; i < 100; i++) expect(lift.step(0, CLEAR)).toBeNull();
    expect(lift.height).toBe(height);
    lift.reset();
    expect([lift.floor, lift.phase, lift.destination, lift.height, lift.doorShut(0)]).toEqual([0, 'open', null, 4, false]);
    expect(run(lift, 5)).toEqual([]);
  });
});

/** Doors to the North on both floors, as in the Token Tap's South wall. */
const SPEC: LiftSpec = { x: -4, z: 6, faces: 'north' };
const SIDES = ['north', 'south', 'east', 'west'] as const;

describe('where the lift is', () => {
  it("its car fits under the basement's ceiling", () => {
    expect(LIFT_CAR.h).toBeLessThan(BASEMENT_CEILING_M);
  });

  it.each(SIDES)('its car, doorway and landings line up, facing %s', (faces) => {
    const spec = { ...SPEC, faces };
    const way = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[faces];
    const [car, door] = [liftCar(spec), liftDoor(spec)];
    const size = ({ minX, maxX, minZ, maxZ }: FloorRect) => [maxX - minX, maxZ - minZ];
    const sideways = way[0] !== 0;
    expect(size(car)[sideways ? 1 : 0]).toBeCloseTo(LIFT_CAR.w, 9);
    expect(size(car)[sideways ? 0 : 1]).toBeCloseTo(LIFT_CAR.d, 9);
    expect(size(door)[sideways ? 1 : 0]).toBeCloseTo(LIFT_DOOR.w, 9);
    for (const floor of [0, -1] as const) {
      const landing = liftLanding(spec, floor);
      const out = LIFT_CAR.d / 2 + LIFT_WALL_M + 0.75;
      expect(landing.x).toBeCloseTo(spec.x + way[0] * out, 9);
      expect(landing.z).toBeCloseTo(spec.z + way[1] * out, 9);
      // He faces the doors.
      expect(Math.sin(landing.yaw)).toBeCloseTo(-way[0], 9);
      expect(Math.cos(landing.yaw)).toBeCloseTo(-way[1], 9);
      expect(inCar(spec, landing)).toBe(false);
      expect(inLiftDoorway(spec, landing)).toBe(false);
      expect(inCar(spec, { x: spec.x, z: spec.z, floor })).toBe(true);
      expect(liftLandings(spec, floor)).toHaveLength(3);
      for (const p of liftLandings(spec, floor)) expect([p.floor ?? 0, inLiftDoorway(spec, p)]).toEqual([floor, false]);
    }
  });

  it('whoever the shut door would touch is in the doorway', () => {
    const door = liftDoor(SPEC);
    const mid = (door.minZ + door.maxZ) / 2;
    expect(inLiftDoorway(SPEC, { x: -4, z: mid })).toBe(true);
    expect(inLiftDoorway(SPEC, { x: -4, z: door.maxZ + PLAYER_RADIUS_M })).toBe(true);
    expect(inLiftDoorway(SPEC, { x: -4, z: door.minZ - PLAYER_RADIUS_M })).toBe(true);
    expect(inLiftDoorway(SPEC, { x: -4, z: door.maxZ + 0.5 })).toBe(false);
    expect(inLiftDoorway(SPEC, SPEC)).toBe(false);
  });

  it('nothing solid is in the car or its doorway, and it is shut in on every other side', () => {
    for (const faces of SIDES) {
      const spec: LiftSpec = { ...SPEC, faces, ownFront: [0, -1] };
      const solids = liftSolids(spec);
      const hits = (x: number, y: number, z: number) => solids.some(({ rect, from, to }) =>
        x > rect.minX && x < rect.maxX && z > rect.minZ && z < rect.maxZ && y > from && y < to);
      const car = liftCar(spec);
      for (const floor of [0, -1] as const) {
        const y = FLOOR_Y[floor];
        for (let x = car.minX + 0.05; x < car.maxX; x += 0.1) {
          for (let z = car.minZ + 0.05; z < car.maxZ; z += 0.1) {
            expect([hits(x, y + 0.1, z), hits(x, y + LIFT_CAR.h - 0.05, z), hits(x, y + LIFT_CAR.h + 0.05, z)]).toEqual([false, false, true]);
          }
        }
        // Out from the middle, all round: only the doorway is open.
        const landing = liftLanding(spec, floor);
        for (let i = 0; i < 360; i++) {
          const [dx, dz] = [Math.sin((i * Math.PI) / 180), Math.cos((i * Math.PI) / 180)];
          let out = true;
          for (let r = 0; r < 2.6; r += 0.02) out &&= !hits(spec.x + dx * r, y + 1, spec.z + dz * r);
          const to = Math.atan2(landing.x - spec.x, landing.z - spec.z);
          const off = Math.abs(Math.atan2(Math.sin(to - (i * Math.PI) / 180), Math.cos(to - (i * Math.PI) / 180)));
          const half = Math.atan2(LIFT_DOOR.w / 2, LIFT_CAR.d / 2 + LIFT_WALL_M);
          if (Math.abs(off - half) > 0.05) expect(out, `${faces}, ${i} degrees`).toBe(off < half);
        }
      }
    }
  });
});

/** Both halves of the question, in the order the guards were given. */
function guardsForLift(guards: readonly LiftGuard[], { to, ends }: { to: FloorId; ends: Readonly<Record<FloorId, XZ>> }, walk: Walk): Errand[] {
  const { sent, others } = guardsWhoSaw(guards, ends[to], walk);
  const errands = [...sent.map(({ id }) => ({ id, to })), ...guardsWhoHear(others, { to, ends }, walk)];
  return errands.sort((a, b) => guards.findIndex(({ id }) => id === a.id) - guards.findIndex(({ id }) => id === b.id));
}

describe('who runs where when the lift goes', () => {
  const ends = { 0: { x: 0, z: 0 }, [-1]: { x: 0, z: 0, floor: -1 as const } };
  /** 5 m a storey on foot, as by a stair at the lift's very side. */
  const walk = (a: XZ, b: XZ) => flatDistance(a, b) + ((a.floor ?? 0) === (b.floor ?? 0) ? 0 : 20);
  const guard = (id: string, x: number, more: Partial<LiftGuard> = {}): LiftGuard =>
    ({ id, x, z: 0, after: true, sinceSeen: null, ...more });
  const go = (guards: readonly LiftGuard[], to: FloorId = -1, by = walk) => guardsForLift(guards, { to, ends }, by);

  it('those within 12 m of either end who are after him go to the end they hear', () => {
    expect(LIFT_NOISE_M).toBe(12);
    expect(go([
      guard('near', 5), guard('edge', 12), guard('far', 12.1),
      guard('below', 11, { floor: -1 }), guard('below far', 13, { floor: -1 }),
      guard('calm', 1, { after: false }),
    ])).toEqual([{ id: 'near', to: 0 }, { id: 'edge', to: 0 }, { id: 'below', to: -1 }]);
  });

  it('hears by the real walk, not through a wall', () => {
    const round = (a: XZ, b: XZ) => walk(a, b) + (b.x > 3 || a.x > 3 ? 10 : 0);
    expect(go([guard('behind the wall', 5), guard('beside', 2)], -1, round)).toEqual([{ id: 'beside', to: 0 }]);
  });

  it('between two ends he hears he takes the nearer, and of two as near the one it goes to', () => {
    const near = (a: XZ, b: XZ) => flatDistance(a, b) + ((a.floor ?? 0) === (b.floor ?? 0) ? 0 : 3);
    expect(go([guard('up', 2)], -1, near)).toEqual([{ id: 'up', to: 0 }]);
    expect(go([guard('between', 2)], -1, () => 6)).toEqual([{ id: 'between', to: -1 }]);
    expect(go([guard('between', 2)], 0, () => 6)).toEqual([{ id: 'between', to: 0 }]);
  });

  it('one who saw him board makes for the other end, however far', () => {
    expect(SAW_HIM_SECONDS).toBe(2);
    expect(go([
      guard('saw', 5, { sinceSeen: 0 }), guard('just', 5, { sinceSeen: 2 }), guard('before', 5, { sinceSeen: 2.1 }),
      guard('saw from afar', 15, { sinceSeen: 0.5 }), guard('not after him', 5, { sinceSeen: 0, after: false }),
    ])).toEqual([
      { id: 'saw', to: -1 }, { id: 'just', to: -1 }, { id: 'before', to: 0 }, { id: 'saw from afar', to: -1 },
    ]);
  });

  it('with no way there he goes to the end he hears', () => {
    const cut = (a: XZ, b: XZ) => ((a.floor ?? 0) === (b.floor ?? 0) ? flatDistance(a, b) : Infinity);
    expect(go([guard('saw', 5, { sinceSeen: 0 }), guard('saw far', 15, { sinceSeen: 0 })], -1, cut)).toEqual([{ id: 'saw', to: 0 }]);
  });
});

describe('what it costs to ask who comes', () => {
  /** As `pathDistance` does it: one search of the whole graph for each new start, kept till the next. */
  function counting() {
    let from: XZ | null = null;
    let searches = 0;
    const asked: XZ[] = [];
    const walk = (a: XZ, b: XZ) => {
      if (from !== a) searches++;
      from = a;
      asked.push(b);
      return flatDistance(a, b) + ((a.floor ?? 0) === (b.floor ?? 0) ? 0 : 20);
    };
    return { walk, asked, get searches() { return searches; } };
  }
  const ends = { 0: { x: 0, z: 0 }, [-1]: { x: 0, z: 0, floor: -1 as const } };
  const guard = (id: string, x: number, sinceSeen: number | null = null): LiftGuard => ({ id, x, z: 0, after: true, sinceSeen });

  it('one search from each end at most, however many guards', () => {
    const count = counting();
    const five = [1, 2, 3, 4, 5].map((n) => guard(`g${n}`, n, n % 2 ? 0 : null));
    expect(guardsForLift(five, { to: -1, ends }, count.walk)).toHaveLength(5);
    expect(count.searches).toBe(2);
  });

  it('none for those too far off even in a straight line, but for one who saw him', () => {
    const count = counting();
    expect(guardsForLift([guard('far', 13), guard('farther', 40)], { to: -1, ends }, count.walk)).toEqual([]);
    expect(count.searches).toBe(0);
    expect(guardsForLift([guard('far', 13), guard('saw', 40, 0)], { to: -1, ends }, count.walk)).toEqual([{ id: 'saw', to: -1 }]);
    expect([count.searches, count.asked.length]).toEqual([1, 1]);
  });

  it('one search in each half, each from its own end', () => {
    const count = counting();
    const { sent, others } = guardsWhoSaw([guard('saw', 3, 0), guard('hears', 4)], ends[-1], count.walk);
    expect([sent.map(({ id }) => id), count.searches]).toEqual([['saw'], 1]);
    expect(guardsWhoHear(others, { to: -1, ends }, count.walk)).toEqual([{ id: 'hears', to: 0 }]);
    expect([count.searches, count.asked.length]).toEqual([2, 3]);
  });

  it('none from the other end for one who saw him and has a way', () => {
    const count = counting();
    guardsForLift([guard('saw', 2, 0)], { to: -1, ends }, count.walk);
    expect(count.searches).toBe(1);
  });
});

const worlds: PhysicsWorld[] = [];
afterEach(() => {
  for (const world of worlds.splice(0)) world.dispose();
});

const EVERYWHERE = { ownFront: [0, -1] as const };

/** The player's real movement in a small building with the lift in it, on both floors. */
async function shaft(spec: LiftSpec = { ...SPEC, ...EVERYWHERE }) {
  const physics = await PhysicsWorld.create([]);
  worlds.push(physics);
  physics.setGround((x, z, y) => groundBelow(x, z, y, []));
  const scene = new THREE.Scene();
  const interactables = new InteractableManager();
  const model = new GoodsLift3d(scene, physics, interactables, spec);
  const keys = new Set<string>();
  const player = Object.assign(Object.create(ArcadeWorld.prototype), {
    physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
    grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
  }) as { yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number }; updateMovement(dt: number): void };
  return {
    scene, physics, interactables, model, player,
    put: (x: number, y: number, z: number) => physics.setPlayerPosition(x, y, z),
    step(hz: number, yaw: number, ...held: string[]) {
      player.yaw = yaw;
      player.stamina.value = 1;
      keys.clear();
      for (const key of held) keys.add(key);
      player.updateMovement(1 / hz);
      return physics.getPlayerPosition();
    },
    /** What `ArcadeWorld.shiftPlayer` has to do: the same spot a storey up or down, moving as he was. */
    shift(floor: FloorId) {
      const { x, y, z } = physics.getPlayerPosition();
      physics.setPlayerPosition(x, y + (floor === 0 ? 4 : -4), z);
    },
  };
}

/** What he does all through a ride: round the car, against its walls and its door, jumping. */
const restless = (i: number, hz: number): [number, ...string[]] => {
  const t = i / hz;
  const yaw = Math.floor(t * 1.7) * 2.1;
  const held = [...(t % 1.3 < 1 ? ['KeyW'] : []), ...(t % 0.9 < 0.5 ? ['Space'] : []), ...(t % 2 < 1 ? ['ShiftLeft'] : [])];
  return [yaw, ...held];
};

describe('his body in the lift', () => {
  it.each(RATES)('rides with him walking and jumping, on one floor or the other and never in anything, at %i Hz', async (hz) => {
    for (const from of [0, -1] as const) {
      const w = await shaft();
      const lift = new GoodsLift();
      lift.reset(from);
      w.put(SPEC.x, FLOOR_Y[from], SPEC.z);
      const car = liftCar(SPEC);
      const r = PLAYER_RADIUS_M - 0.01;
      lift.ride();
      let shifts = 0;
      let jumped = 0;
      let last = { x: SPEC.x, z: SPEC.z, over: 0 };
      for (let i = 0; i < 10.5 * hz; i++) {
        // On his feet in the middle till the doors are shut.
        const before = lift.floor;
        const p = w.step(hz, ...(lift.phase === 'moving' ? restless(i, hz) : ([0] as [number])));
        const over = p.y - FLOOR_Y[before];
        const speed = w.player.verticalVelocity;
        const label = `from ${from}, frame ${i}`;
        if (lift.step(1 / hz, CLEAR) === 'halfway') {
          w.shift(lift.floor);
          shifts++;
          // The same spot of the car, in the middle of a jump or not, and as fast as he was.
          const q = w.physics.getPlayerPosition();
          expect([q.x, q.z], label).toEqual([p.x, p.z]);
          expect(q.y - FLOOR_Y[lift.floor], label).toBeCloseTo(over, 5);
          expect(w.player.verticalVelocity, label).toBe(speed);
        }
        w.model.show(lift, true, false);
        // No frame takes him farther than his legs and his fall do, before, at or after the change of floors.
        expect(Math.hypot(p.x - last.x, p.z - last.z), label).toBeLessThan(7.6 / hz + 0.005);
        expect(Math.abs(over - last.over), label).toBeLessThan(7.5 / hz + 0.005);
        last = { x: p.x, z: p.z, over };
        jumped = Math.max(jumped, over);
        // In the car on one of the floors at every instant, for everybody who asks where he is.
        const now = w.physics.getPlayerPosition();
        const place = placeOfFeet(now);
        expect(place.floor ?? 0, label).toBe(lift.floor);
        expect(inCar(SPEC, place), label).toBe(true);
        expect([now.x > car.minX + r, now.x < car.maxX - r, now.z > liftDoor(SPEC).maxZ + r, now.z < car.maxZ - r], label).toEqual([true, true, true, true]);
        expect(over, label).toBeGreaterThan(-1e-4);
        // His eye stays under the roof, and only that floor is drawn.
        expect(over + EYE_HEIGHT_M, label).toBeLessThan(LIFT_CAR.h - 0.05);
        expect([...floorsInView(now, [])], label).toEqual([lift.floor]);
      }
      expect([shifts, lift.floor, lift.phase]).toEqual([1, from === 0 ? -1 : 0, 'open']);
      expect(jumped).toBeGreaterThan(0.4);
      // And he comes down on the floor there, keys working.
      for (let i = 0; i < 2 * hz; i++) w.step(hz, 0);
      expect(w.physics.getPlayerPosition().y).toBeCloseTo(FLOOR_Y[lift.floor], 3);
      const { x, z } = w.physics.getPlayerPosition();
      for (let i = 0; i < hz / 5; i++) w.step(hz, z > SPEC.z ? 0 : Math.PI, 'KeyW');
      expect(flatDistance(placeOfFeet(w.physics.getPlayerPosition()), { x, z })).toBeGreaterThan(0.3);
    }
  });

  it('he walks in by the open door, not by a shut one, and out on the other floor', async () => {
    const w = await shaft();
    const lift = new GoodsLift();
    const out = liftLanding(SPEC, 0);
    const SOUTH = Math.PI;
    w.model.show(lift, false, false);
    w.put(out.x, 0, out.z);
    for (let i = 0; i < 120; i++) w.step(60, SOUTH, 'KeyW');
    expect(inCar(SPEC, placeOfFeet(w.physics.getPlayerPosition()))).toBe(true);
    // The other floor's is shut meanwhile.
    w.put(out.x, -4, out.z);
    for (let i = 0; i < 120; i++) w.step(60, SOUTH, 'KeyW');
    expect(w.physics.getPlayerPosition().z).toBeLessThan(liftDoor(SPEC).minZ - PLAYER_RADIUS_M + 0.01);
    lift.reset(-1);
    w.model.show(lift, false, false);
    w.put(SPEC.x, -4, SPEC.z);
    for (let i = 0; i < 60; i++) w.step(60, 0, 'KeyW');
    expect(w.physics.getPlayerPosition().z).toBeLessThan(liftDoor(SPEC).minZ - PLAYER_RADIUS_M);
  });

  it('a door that shuts beside him never holds him, nor moves him more than his skin', async () => {
    const w = await shaft();
    const lift = new GoodsLift();
    const door = liftDoor(SPEC);
    for (let z = door.minZ - 0.8; z < door.maxZ + 0.8; z += 0.02) {
      if (inLiftDoorway(SPEC, { x: SPEC.x, z })) continue;
      lift.reset(0);
      w.model.show(lift, false, false);
      w.put(SPEC.x, 0, z);
      w.model.show(shutAt(0), false, false);
      const p = w.step(60, Math.PI / 2, 'KeyW');
      expect(Math.abs(p.z - z), `z ${z.toFixed(2)}`).toBeLessThan(5e-3);
      expect(SPEC.x - p.x).toBeGreaterThan(0.05);
    }
  });
});

describe('a door just shut', () => {
  it.each(RATES)('stops him in the very next frame, running, at %i Hz', async (hz) => {
    const w = await shaft();
    const door = liftDoor(SPEC);
    for (const [z, yaw] of [[door.maxZ + 0.41, 0], [door.minZ - 0.41, Math.PI]]) {
      w.model.show(new GoodsLift(), false, false);
      w.put(SPEC.x, 0, z);
      w.model.show(shutAt(0), false, false);
      for (let i = 0; i < hz; i++) {
        const p = w.step(hz, yaw, 'KeyW', 'ShiftLeft');
        expect(yaw === 0 ? p.z > door.maxZ + 0.34 : p.z < door.minZ - 0.34, `z ${p.z}`).toBe(true);
      }
    }
  });
});

/** A lift just off, with that floor's door shut and the car still at it. */
function shutAt(floor: FloorId): GoodsLift {
  const lift = new GoodsLift();
  lift.reset(floor);
  lift.ride();
  run(lift, 1.1);
  expect(lift.phase).toBe('moving');
  return lift;
}

const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;

describe('guards and the lift', () => {
  const from = liftLanding(SPEC, 0);
  /** One guard before the doors on open floor. `canWalk` keeps every guard out of the car, as `securityGuards.ts` is to. */
  async function guarded() {
    const w = await shaft();
    const caught = vi.fn();
    const world = Object.assign(Object.create(w.interactables) as InteractableManager, {
      canWalk: (a: XZ, b: XZ) => !inCar(SPEC, b) && w.interactables.canWalk(a, b),
    });
    const nodes = [{ x: from.x, z: from.z - 1, neighbors: [1] }, { x: from.x, z: from.z - 6, neighbors: [0] }];
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, world, caught, undefined, undefined, () => 0.4);
    guards.getAgents().slice(1).forEach((g, i) => Object.assign(g, { x: 1000 + 10 * i, z: -1000 }));
    const [guard] = guards.getAgents();
    Object.assign(guard, { x: from.x, z: from.z - 4, yaw: 0 });
    const eye = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);
    return { ...w, guards, guard, caught, eye };
  }

  it('one after him catches him wherever he stands in the open car, from its doorway, and never gets in', async () => {
    const car = liftCar(SPEC);
    const r = PLAYER_RADIUS_M;
    for (const spot of [SPEC, { x: car.minX + r, z: car.maxZ - r }, { x: car.maxX - r, z: car.maxZ - r }, { x: car.minX + r, z: car.minZ + r }]) {
      const w = await guarded();
      w.model.show(new GoodsLift(), false, false);
      let seconds = 0;
      while (!w.caught.mock.calls.length && seconds < 6) {
        w.guards.update(1 / 32, w.eye(spot), true);
        expect(inCar(SPEC, w.guard)).toBe(false);
        seconds += 1 / 32;
      }
      expect(seconds, `${spot.x}, ${spot.z}`).toBeLessThan(1.5 + GUARD_CORNER_SECONDS);
    }
  });

  it('in the doorway he keeps the doors from shutting', async () => {
    const w = await guarded();
    w.guards.holdCatches();
    const lift = new GoodsLift();
    lift.ride();
    lift.step(0.1, CLEAR);
    w.model.show(lift, true, false);
    let reopened = false;
    for (let i = 0; i < 30; i++) {
      w.guards.update(1 / 32, w.eye({ x: SPEC.x, z: SPEC.z + 0.4 }), true);
      reopened ||= lift.step(1 / 32, { powerOut: false, doorwayClear: !inLiftDoorway(SPEC, w.guard) }) === 'reopening';
      w.model.show(lift, true, false);
    }
    expect(reopened).toBe(true);
  });

  it('nobody sees or catches him behind the shut door; when it opens the one before it does', async () => {
    const w = await guarded();
    w.model.show(shutAt(0), true, false);
    Object.assign(w.guard, { x: from.x, z: from.z, yaw: from.yaw });
    for (let i = 0; i < 64; i++) {
      w.guards.update(1 / 32, w.eye(SPEC), true);
      Object.assign(w.guard, { yaw: from.yaw });
    }
    expect([w.guards.isPursuing(), w.caught.mock.calls.length]).toEqual([false, 0]);
    w.model.show(new GoodsLift(), true, false);
    for (let i = 0; i < 64 && !w.caught.mock.calls.length; i++) w.guards.update(1 / 32, w.eye(SPEC), true);
    expect(w.caught).toHaveBeenCalled();
  });
});

describe('the lift, drawn', () => {
  const meshes = (root: THREE.Object3D) => {
    const all: THREE.Mesh[] = [];
    root.traverseVisible((o) => { if (o instanceof THREE.Mesh) all.push(o); });
    return all;
  };
  const drawCalls = (scene: THREE.Scene, floor: FloorId) => meshes(floorGroup(scene, floor))
    .reduce((n, { material }) => n + (Array.isArray(material) ? material.length : 1), 0);
  /** What his look meets of what is drawn on his floor. */
  const look = (scene: THREE.Scene, eye: THREE.Vector3, to: THREE.Vector3) => {
    scene.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(eye, to.clone().sub(eye).normalize(), 0, 20);
    const [hit] = ray.intersectObjects(meshes(floorGroup(scene, placeOfFeet({ ...eye, y: eye.y - EYE_HEIGHT_M }).floor ?? 0)), false);
    return hit ?? null;
  };
  /** In the middle of the car on that floor, and a point of its open front. */
  const eyeOn = (floor: FloorId) => new THREE.Vector3(SPEC.x, FLOOR_Y[floor] + EYE_HEIGHT_M, SPEC.z);
  const front = (floor: FloorId, across: number, up: number) =>
    new THREE.Vector3(SPEC.x + across, FLOOR_Y[floor] + up, liftCar(SPEC).minZ - 0.04);

  it('takes few draw calls, no light and no texture', async () => {
    const { scene, model } = await shaft();
    for (const lift of [new GoodsLift(), shutAt(0), shutAt(-1)]) {
      for (const inside of [false, true]) {
        model.show(lift, inside, false);
        for (const floor of [0, -1] as const) expect(drawCalls(scene, floor)).toBeLessThanOrEqual(9);
      }
    }
    scene.traverse((o) => {
      expect(o).not.toBeInstanceOf(THREE.Light);
      if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) expect((m as THREE.MeshBasicMaterial).map ?? null).toBeNull();
    });
  });

  it('the shaft passes by the front, and the car stands still round him', async () => {
    const { scene, model } = await shaft();
    const lift = new GoodsLift();
    lift.ride();
    const strip = () => scene.getObjectByName('lift_shaft') as THREE.Mesh;
    const seen: number[] = [];
    const car = new Map<FloorId, string>();
    for (let i = 0; i < 620; i++) {
      lift.step(1 / 60, CLEAR);
      model.show(lift, true, false);
      if (lift.phase !== 'moving') {
        expect(strip().visible).toBe(false);
        continue;
      }
      expect(strip().visible).toBe(true);
      const eye = eyeOn(lift.floor);
      const hit = look(scene, eye, front(lift.floor, 0.3, 1.2))!;
      expect(hit.object.name).toBe('lift_shaft');
      // How high in the shaft the point he looks at is: the car's height and his look's.
      const up = strip().worldToLocal(hit.point.clone()).y;
      seen.push(up);
      if (i % 30 === 0) {
        for (const [across, height] of [[0, 0.1], [-0.8, 0.1], [0.8, 2.1], [0, 2.1]]) {
          expect(look(scene, eye, front(lift.floor, across, height))!.object.name).toBe('lift_shaft');
        }
        const shell = look(scene, eye, eye.clone().add(new THREE.Vector3(1, 0.2, 0)))!;
        const at = `${shell.object.name} ${shell.distance.toFixed(4)}`;
        expect(car.get(lift.floor) ?? at).toBe(at);
        car.set(lift.floor, at);
      }
    }
    // Smoothly, the change of floor halfway included, and a whole storey of it.
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.02);
    expect(seen[0] - seen[seen.length - 1]).toBeCloseTo(4, 1);
    expect(new Set(car.values()).size).toBe(1);
  });

  it('the shaft starts and ends as the shut door it hides', async () => {
    const { scene, model } = await shaft();
    const colour = (hit: THREE.Intersection) => {
      const attribute = (hit.object as THREE.Mesh).geometry.getAttribute('color');
      return [0, 1, 2].map((i) => attribute.getComponent(hit.face!.a, i).toFixed(3)).join();
    };
    for (const floor of [0, -1] as const) {
      const lift = shutAt(floor);
      // The last instant of its doors, by the picture alone: nothing has moved yet.
      vi.spyOn(lift, 'height', 'get').mockReturnValue(floor === 0 ? 4 : 0);
      for (let up = 0.1; up < LIFT_DOOR.h; up += 0.2) {
        model.show(lift, true, false);
        const shaftHit = look(scene, eyeOn(floor), front(floor, 0.2, up))!;
        expect(shaftHit.object.name).toBe('lift_shaft');
        model.show(lift, false, false);
        const doorHit = look(scene, eyeOn(floor), front(floor, 0.2, up))!;
        expect(doorHit.object.name).toBe('lift_door_inside');
        expect(colour(shaftHit), `${up.toFixed(2)} up`).toBe(colour(doorHit));
      }
    }
  });

  it('its door hangs shut wherever the car is not, and opens on the landing', async () => {
    const { scene, model } = await shaft();
    const lift = new GoodsLift();
    const outside = (floor: FloorId) => {
      const { x, z } = liftLanding(SPEC, floor);
      const eye = new THREE.Vector3(x, FLOOR_Y[floor] + EYE_HEIGHT_M, z);
      return look(scene, eye, new THREE.Vector3(x, FLOOR_Y[floor] + 1.2, SPEC.z))!.object.name;
    };
    model.show(lift, false, false);
    expect([outside(0), outside(-1)]).toEqual(['lift_car', 'lift_door']);
    model.show(shutAt(0), false, false);
    expect([outside(0), outside(-1)]).toEqual(['lift_door', 'lift_door']);
  });

  it('shut, the door is a wall to sight and to walking; open, it is neither', async () => {
    const { model, interactables } = await shaft();
    for (const floor of [0, -1] as const) {
      const inside = { ...SPEC, floor };
      const landing = liftLanding(SPEC, floor);
      const passes = () => [
        interactables.canWalk(landing, { x: SPEC.x, z: SPEC.z, floor }),
        interactables.hasLineOfSight(new THREE.Vector3(landing.x, eyeLevelAt(landing), landing.z), new THREE.Vector3(SPEC.x, eyeLevelAt(inside), SPEC.z)),
      ];
      const lift = new GoodsLift();
      lift.reset(floor);
      model.show(lift, false, false);
      expect(passes()).toEqual([true, true]);
      model.show(shutAt(floor), false, false);
      expect(passes()).toEqual([false, false]);
    }
  });

  it('where nobody else builds its walls they are drawn, on that floor alone', async () => {
    const { scene } = await shaft({ ...SPEC, ownFront: [-1] });
    for (const floor of [0, -1] as const) {
      const eye = new THREE.Vector3(SPEC.x + 1.2, FLOOR_Y[floor] + 0.5, SPEC.z - 3);
      const front = look(scene, eye.clone().setY(eye.y + EYE_HEIGHT_M - 0.5), new THREE.Vector3(SPEC.x + 1.2, FLOOR_Y[floor] + 0.5, SPEC.z));
      const side = look(scene, new THREE.Vector3(SPEC.x + 3, FLOOR_Y[floor] + EYE_HEIGHT_M, SPEC.z), new THREE.Vector3(SPEC.x, FLOOR_Y[floor] + 1, SPEC.z));
      expect([front?.object.name === 'lift_walls', side?.object.name === 'lift_walls']).toEqual(floor === 0 ? [false, false] : [true, true]);
    }
  });

  it('its pointer turns with the car, on both floors alike', async () => {
    const { scene, model } = await shaft();
    const lift = new GoodsLift();
    const turns = () => [0, -1].map((floor) => floorGroup(scene, floor as FloorId).getObjectByName('lift_pointer')!.rotation.z);
    const angles: number[] = [];
    lift.ride();
    for (let i = 0; i < 620; i++) {
      lift.step(1 / 60, CLEAR);
      model.show(lift, false, false);
      const [up, down] = turns();
      expect(up).toBe(down);
      angles.push(up);
    }
    expect(Math.abs(angles[0] - angles[angles.length - 1])).toBeCloseTo((Math.PI * 2) / 3, 6);
  });

  it('has a button at each landing and in the car, within reach and in plain sight', async () => {
    const { scene, model } = await shaft();
    model.show(new GoodsLift(), false, false);
    scene.updateMatrixWorld(true);
    for (const floor of [0, -1] as const) {
      const [call, ride] = [model.button(floor === 0 ? 'lift_call_middle' : 'lift_call_basement'), model.button(floor === 0 ? 'lift_down' : 'lift_up')];
      const landing = liftLanding(SPEC, floor);
      for (const [button, from] of [[call, landing], [ride, SPEC]] as const) {
        const at = button.getWorldPosition(new THREE.Vector3());
        const eye = new THREE.Vector3(from.x, FLOOR_Y[floor] + EYE_HEIGHT_M, from.z);
        expect(at.y - FLOOR_Y[floor]).toBeGreaterThan(1);
        expect(eye.distanceTo(at)).toBeLessThan(2);
        const box = new THREE.Box3().setFromObject(button).getCenter(new THREE.Vector3());
        expect(look(scene, eye, box)!.object).toBe(button);
      }
    }
  });

  it('its buttons say whether it can come: free, on its way, or without power', async () => {
    const { model } = await shaft();
    const colour = () => (model.button('lift_down').material as THREE.MeshBasicMaterial).color.getHex();
    model.show(new GoodsLift(), false, false);
    const free = colour();
    model.show(shutAt(0), false, false);
    const busy = colour();
    model.show(new GoodsLift(), false, true);
    expect(new Set([free, busy, colour()]).size).toBe(3);
  });

  it('a power cut dims the car and gives it back', async () => {
    const { scene, model } = await shaft();
    const lighting = new LightingController(scene);
    const shell = floorGroup(scene, 0).getObjectByName('lift_car') as THREE.Mesh;
    const colour = () => (shell.material as THREE.MeshBasicMaterial).color.getHex();
    const lit = colour();
    lighting.setPowerOut(true);
    model.show(new GoodsLift(), false, true);
    expect(colour()).toBeLessThan(lit);
    lighting.setPowerOut(false);
    model.show(new GoodsLift(), false, false);
    expect(colour()).toBe(lit);
    lighting.dispose();
  });

  it('takes itself out and frees what it made, once each', async () => {
    const { scene, model } = await shaft();
    const freed = new Map<object, number>();
    const owned = new Set<THREE.BufferGeometry | THREE.Material>();
    scene.traverse((o) => { if (o instanceof THREE.Mesh) for (const it of [o.geometry, ...[o.material].flat()]) owned.add(it); });
    for (const it of owned) (it as THREE.Material).addEventListener('dispose', () => freed.set(it, (freed.get(it) ?? 0) + 1));
    expect(owned.size).toBeGreaterThan(5);
    model.dispose();
    expect([...owned].map((it) => freed.get(it))).toEqual([...owned].map(() => 1));
    scene.traverse((o) => expect(o).not.toBeInstanceOf(THREE.Mesh));
  });
});

describe("the vent's grilles, drawn", () => {
  it('one on each wall, one draw call each, facing the room, and gone on dispose', () => {
    const scene = new THREE.Scene();
    const grilles = new VentGrilles3d(scene, [
      { id: 'vent_restroom', x: 1, z: 2, floor: 0, yaw: Math.PI / 2, stand: [{ x: 1.8, z: 2 }] },
      { id: 'vent_storage', x: 5, z: 6, floor: -1, yaw: 0, stand: [{ x: 5, z: 6.8 }] },
    ]);
    scene.updateMatrixWorld(true);
    for (const [id, floor, at, out] of [
      ['vent_restroom', 0, { x: 1, z: 2 }, new THREE.Vector3(1, 0, 0)], ['vent_storage', -1, { x: 5, z: 6 }, new THREE.Vector3(0, 0, 1)],
    ] as const) {
      const grille = grilles.grille(id);
      expect(grille.parent).toBe(floorGroup(scene, floor));
      const eye = new THREE.Vector3(at.x, FLOOR_Y[floor] + EYE_HEIGHT_M, at.z).addScaledVector(out, 0.8);
      const middle = new THREE.Box3().setFromObject(grille).getCenter(new THREE.Vector3());
      const [hit] = new THREE.Raycaster(eye, middle.sub(eye).normalize()).intersectObject(grille);
      expect(hit.object).toBe(grille);
      expect(hit.distance).toBeLessThan(2);
      const box = new THREE.Box3().setFromObject(grille);
      expect(box.min.y).toBeGreaterThan(FLOOR_Y[floor]);
      expect(inRect({ x: box.min.x + 1e-3, z: box.min.z + 1e-3 }, { minX: at.x - 0.5, maxX: at.x + 0.5, minZ: at.z - 0.5, maxZ: at.z + 0.5 })).toBe(true);
    }
    grilles.dispose();
    scene.traverse((o) => expect(o).not.toBeInstanceOf(THREE.Mesh));
  });
});
