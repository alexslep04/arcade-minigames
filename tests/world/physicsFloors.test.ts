import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import type { AssetRegistry } from '../../src/world/assets';
import { StaticObstacleGrid, createSteerState, findOnePersonGaps, stepSteer, type CrowdBody } from '../../src/world/crowd';
import {
  EYE_HEIGHT_M, FLOOR_Y, SLAB_BOTTOM_Y, cutForStairs, groundBelow, type FloorId, type FloorRect, type StairSpec,
} from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import { addMiddleSlab } from '../../src/world/middleSlab';
import { NpcManager, type NpcAgentState } from '../../src/world/npcs';
import { People } from '../../src/world/people';
import { PhysicsWorld } from '../../src/world/physics';
import { playerSeat } from '../../src/world/playerSeats';
import { ArcadeWorld } from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { WorkerManager } from '../../src/world/workers';

/** V7 Task 2: the player's own body and controls on a made-up stair, and everybody's height. */

const WALK_MPS = 4.8;
const SPRINT_MPS = 7.6;
const PLAYER_HEIGHT_M = 1.8;
const RATES = [10, 20, 30, 60, 144, 240];

/** Down to the North, 4 m over 6 m, from the middle floor at z 0 to a room below from z -6 on. */
const STRAIGHT: StairSpec = {
  id: 'straight',
  flights: [{ minX: 0, maxX: 2, minZ: -6, maxZ: 0, axis: 'z', from: -4, to: 0 }],
  top: { x: 1, z: 1 }, bottom: { x: 1, z: -7, floor: -1 }, via: [],
};
/** As steep as any may be. */
const STEEP: StairSpec = { ...STRAIGHT, id: 'steep', flights: [{ ...STRAIGHT.flights[0], minZ: -4 }] };
/** Down to the North, over a landing, and on down to the East. */
const TURNING: StairSpec = {
  id: 'turning',
  flights: [
    { minX: 0, maxX: 2, minZ: -4, maxZ: 0, axis: 'z', from: -2, to: 0 },
    { minX: 0, maxX: 2, minZ: -6, maxZ: -4, axis: 'z', from: -2, to: -2 },
    { minX: 2, maxX: 6, minZ: -6, maxZ: -4, axis: 'x', from: -2, to: -4 },
  ],
  top: { x: 1, z: 1 }, bottom: { x: 7, z: -5, floor: -1 }, via: [{ x: 1, z: -5 }],
};

const worlds: PhysicsWorld[] = [];
afterEach(() => {
  for (const world of worlds.splice(0)) world.dispose();
});

/** The player's real movement over that stair, with the middle floor's slab round it. */
async function walkerOn(stair: StairSpec | null) {
  const stairs = stair ? [stair] : [];
  const physics = await PhysicsWorld.create(stairs);
  worlds.push(physics);
  const ground = (x: number, z: number, y: number) => groundBelow(x, z, y, stairs);
  physics.setGround(ground);
  addMiddleSlab(physics, 0, 0, 20, 20, stairs);
  const keys = new Set<string>();
  const player = Object.assign(Object.create(ArcadeWorld.prototype), {
    physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
    grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
  }) as {
    yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number }; camera: THREE.Camera;
    updateMovement(dt: number): void;
  };
  const put = (x: number, y: number, z: number, grounded = true) => {
    physics.setPlayerPosition(x, y, z);
    Object.assign(player, { grounded, verticalVelocity: 0 });
  };
  /** One frame with these keys down. */
  const step = (hz: number, yaw: number, ...held: string[]) => {
    player.yaw = yaw;
    player.stamina.value = 1;
    keys.clear();
    for (const key of held) keys.add(key);
    player.updateMovement(1 / hz);
    return physics.getPlayerPosition();
  };
  /** How far his feet are over the ground right under them. */
  const over = ({ x, y, z }: THREE.Vector3) => y - ground(x, z, y);
  return { physics, player, put, step, over };
}
type Walker = Awaited<ReturnType<typeof walkerOn>>;
/** The height of his feet. */
const feetOf = (w: Walker) => w.physics.getPlayerPosition().y;

/** The walls of STRAIGHT or STEEP: both sides from below the foot to over the head, and the middle floor's wall over the foot. */
function addWalls(physics: PhysicsWorld, stair: StairSpec): void {
  const [{ minX, maxX, minZ, maxZ }] = stair.flights;
  for (const x of [minX - 0.1, maxX + 0.1]) physics.addStaticBox(x, -0.5, (minZ + maxZ) / 2, 0.1, 3.5, (maxZ - minZ) / 2);
  physics.addStaticBox((minX + maxX) / 2, 1.5, minZ - 0.1, (maxX - minX) / 2 + 0.2, 1.5, 0.1);
}

const NORTH = 0;
const SOUTH = Math.PI;
const GAITS = [[WALK_MPS, ['KeyW']], [SPRINT_MPS, ['KeyW', 'ShiftLeft']]] as const;

describe('the player on a stair', () => {
  it.each(RATES)('walks down a flight without leaving the ground, at %i Hz', async (hz) => {
    for (const stair of [STRAIGHT, STEEP]) {
      for (const [speed, held] of GAITS) {
        const w = await walkerOn(stair);
        addWalls(w.physics, stair);
        w.put(1, 0, 1);
        let last = w.physics.getPlayerPosition();
        while (last.z > -8) {
          const p = w.step(hz, NORTH, ...held);
          const label = `${stair.id}, ${speed} m/s, z ${p.z.toFixed(2)}`;
          expect(Math.abs(w.over(p)), label).toBeLessThan(1e-5);
          expect([w.player.grounded, w.player.verticalVelocity], label).toEqual([true, 0]);
          expect(last.z - p.z, label).toBeCloseTo(speed / hz, 2);
          expect(w.player.camera.position.y, label).toBeCloseTo(p.y + EYE_HEIGHT_M, 6);
          last = p;
        }
        expect(last.y).toBeCloseTo(-4, 5);
      }
    }
  });

  it.each(RATES)('walks up at the same speed over the floor, at %i Hz', async (hz) => {
    for (const stair of [STRAIGHT, STEEP]) {
      for (const [speed, held] of GAITS) {
        const w = await walkerOn(stair);
        addWalls(w.physics, stair);
        w.put(1, -4, -8);
        let last = w.physics.getPlayerPosition();
        while (last.z < 1) {
          const p = w.step(hz, SOUTH, ...held);
          const label = `${stair.id}, ${speed} m/s, z ${p.z.toFixed(2)}`;
          expect(p.z - last.z, label).toBeCloseTo(speed / hz, 2);
          expect(Math.abs(w.over(p)), label).toBeLessThan(1e-5);
          expect(w.player.grounded, label).toBe(true);
          last = p;
        }
        expect(last.y).toBeCloseTo(0, 5);
      }
    }
  });

  it('goes down over a landing and round the corner, and back up', async () => {
    for (const hz of [20, 60, 144]) {
      const w = await walkerOn(TURNING);
      const go = (yaw: number, there: (p: THREE.Vector3) => boolean) => {
        for (let i = 0; i < hz * 5; i++) {
          const p = w.step(hz, yaw, 'KeyW');
          expect(Math.abs(w.over(p)), `${hz} Hz ${p.toArray()}`).toBeLessThan(1e-5);
          expect(w.player.grounded).toBe(true);
          if (there(p)) return p;
        }
        throw new Error('he never got there');
      };
      w.put(1, 0, 1);
      expect(go(NORTH, (p) => p.z < -4.9).y).toBeCloseTo(-2, 5);
      expect(go(-Math.PI / 2, (p) => p.x > 7).y).toBeCloseTo(-4, 5);
      expect(go(Math.PI / 2, (p) => p.x < 1).y).toBeCloseTo(-2, 5);
      expect(go(SOUTH, (p) => p.z > 1).y).toBeCloseTo(0, 5);
    }
  });

  it('stands still anywhere on a flight without creeping', async () => {
    const w = await walkerOn(STRAIGHT);
    for (const z of [-0.05, -1.7, -3, -5.95]) {
      w.put(1, groundBelow(1, z, 0, [STRAIGHT]), z);
      // Also after a step, and after a jump on the spot.
      for (const keys of [[], ['KeyW'], ['Space']]) {
        w.step(60, NORTH, ...keys);
        for (let i = 0; i < 60; i++) w.step(60, NORTH);
        const settled = w.physics.getPlayerPosition();
        expect(Math.abs(w.over(settled)), `${z} ${keys}`).toBeLessThan(1e-3);
        for (let i = 0; i < 600; i++) w.step(60, NORTH);
        expect(w.physics.getPlayerPosition().toArray(), `${z} ${keys}`).toEqual(settled.toArray());
      }
    }
  });

  it.each(RATES)('jumps and lands on a flight, at %i Hz', async (hz) => {
    for (const [yaw, way] of [[NORTH, 'down'], [SOUTH, 'up']] as const) {
      for (const held of [[], ['KeyW'], ['KeyW', 'ShiftLeft']]) {
        const label = `${way} ${held}`;
        const w = await walkerOn(STRAIGHT);
        addWalls(w.physics, STRAIGHT);
        w.put(1, way === 'down' ? -1 / 3 : -3.6, way === 'down' ? -0.5 : -5.4);
        w.step(hz, yaw, 'Space', ...held);
        let highest = 0;
        let landed = false;
        for (let i = 0; i < hz * 1.5; i++) {
          const p = w.step(hz, yaw, ...held);
          expect(w.over(p), label).toBeGreaterThan(-1e-5);
          highest = Math.max(highest, w.over(p));
          // Once down he is down: no bounce.
          if (landed) expect(w.over(p), label).toBeLessThan(1e-3);
          landed ||= w.player.grounded && w.player.verticalVelocity === 0;
        }
        expect(landed, label).toBe(true);
        if (way === 'down' || !held.length) expect(highest, label).toBeGreaterThan(0.7);
      }
    }
  });

  it('jumps all the way down from the head, and up with the key held, without getting above the foot or under the floor', async () => {
    for (const hz of [20, 60, 144]) {
      for (const stair of [STRAIGHT, STEEP]) {
        const w = await walkerOn(stair);
        addWalls(w.physics, stair);
        for (const x of [0.45, 1, 1.55]) {
          w.put(x, 0, 0.3);
          let p = w.physics.getPlayerPosition();
          for (let i = 0; i < hz * 3; i++) p = w.step(hz, NORTH, 'KeyW', 'ShiftLeft', ...(i < 2 ? ['Space'] : []));
          expect(p.y, `down ${hz} ${stair.id}`).toBeCloseTo(-4, 5);
          expect(p.z).toBeLessThan(-7);
          w.put(x, -4, -7);
          for (let i = 0; i < hz * 4 && p.z < 3; i++) {
            p = w.step(hz, SOUTH, 'KeyW', 'Space');
            expect(w.over(p)).toBeGreaterThan(-1e-5);
          }
          expect(p.z, `up ${hz} ${stair.id}`).toBeGreaterThanOrEqual(3);
          expect(p.y).toBeGreaterThan(-1e-5);
        }
      }
    }
  });

  it('steps onto and off the head and the foot at any angle', async () => {
    const w = await walkerOn(STRAIGHT);
    addWalls(w.physics, STRAIGHT);
    for (const hz of [20, 60, 144]) {
      for (const [y, z, yaw] of [[0, 0.4, NORTH], [-4 / 3 * 0.3, -0.6, SOUTH], [-4, -6.4, SOUTH], [-3.6, -5.4, NORTH]]) {
        for (const turn of [-1.3, -0.9, -0.4, 0.4, 0.9, 1.3]) {
          w.put(1, y, z);
          for (let i = 0; i < hz; i++) {
            const p = w.step(hz, yaw + turn, 'KeyW');
            expect(Math.abs(w.over(p)), `${hz} Hz, from ${z}, turned ${turn}, at ${p.toArray()}`).toBeLessThan(1e-5);
            expect(w.player.grounded).toBe(true);
          }
        }
      }
    }
  });

  it('cannot walk off the side of a flight', async () => {
    const w = await walkerOn(STRAIGHT);
    addWalls(w.physics, STRAIGHT);
    for (const side of [-1, 1]) {
      for (const turn of [0.5, 1, Math.PI / 2, 2.2]) {
        w.put(1, -4 / 3, -2);
        for (let i = 0; i < 90; i++) {
          const p = w.step(60, side * turn, 'KeyW', 'ShiftLeft', ...(i % 20 < 10 ? ['Space'] : []));
          if (p.z < 0 && p.z > -6) expect(p.x > 0.3 && p.x < 1.7, `${p.toArray()}`).toBe(true);
        }
      }
    }
  });

  it('off an open edge he falls to the floor below, and from there the side of the flight is a wall', async () => {
    for (const hz of [20, 60, 144]) {
      const w = await walkerOn(STRAIGHT);
      // From 1.2 m over the floor below, East, his head clear of the slab.
      w.put(1, -2.8, -4.2);
      let p = w.physics.getPlayerPosition();
      let last = p;
      for (let i = 0; i < hz * 1.2; i++) {
        p = w.step(hz, -Math.PI / 2, 'KeyW');
        expect(last.y - p.y, 'no drop at once').toBeLessThan(9 / hz + 0.01);
        last = p;
      }
      expect(p.y).toBeCloseTo(-4, 5);
      expect(w.player.grounded).toBe(true);
      expect(p.x).toBeGreaterThan(2);
      // Back West, jumping, where the flight is higher than he jumps.
      w.put(4, -4, -2);
      for (let i = 0; i < hz * 2; i++) p = w.step(hz, Math.PI / 2, 'KeyW', ...(i % 7 ? [] : ['Space']));
      expect(p.x, `${hz} Hz`).toBeGreaterThanOrEqual(2);
      expect(p.y).toBeLessThan(-2.9);
    }
  });
});

describe('the middle floor and the one below', () => {
  it('a ceiling stops a jump downstairs', async () => {
    const w = await walkerOn(null);
    w.physics.addStaticBox(5, -3.4, 5, 1, 0.6, 1); // a crate, its top 1.2 m up
    let highest = -Infinity;
    let hits = 0;
    w.put(5, -2.75, 5, false);
    for (let i = 0; i < 300; i++) {
      highest = Math.max(highest, w.step(60, 0, 'Space').y);
      if (w.physics.hitCeiling()) hits++;
    }
    expect(hits).toBeGreaterThan(1);
    expect(highest + PLAYER_HEIGHT_M).toBeGreaterThan(SLAB_BOTTOM_Y - 0.1);
    expect(highest + PLAYER_HEIGHT_M).toBeLessThanOrEqual(SLAB_BOTTOM_Y);
    // Off the crate he lands on the basement's floor, and jumps from it as from any other.
    for (let i = 0; i < 90; i++) w.step(60, 0, 'KeyW');
    expect(w.physics.getPlayerPosition().y).toBeCloseTo(-4, 5);
    let top = -Infinity;
    for (let i = 0; i < 40; i++) top = Math.max(top, w.step(60, 0, ...(i === 0 ? ['Space'] : [])).y);
    expect(top + 4).toBeGreaterThan(0.95);
    expect(top + 4).toBeLessThan(1.1);
  });

  it('a fall downstairs ends on the floor there, however fast and at any rate', async () => {
    const w = await walkerOn(null);
    for (const hz of RATES) {
      for (const speed of [0, -5, -40]) {
        w.put(3, -2.7, 3, false);
        w.player.verticalVelocity = speed;
        for (let i = 0; i < hz * 2; i++) expect(w.step(hz, 1, 'KeyW').y).toBeGreaterThan(-4 - 1e-5);
        expect(w.physics.getPlayerPosition().y, `${hz} ${speed}`).toBeCloseTo(-4, 5);
        expect([w.player.grounded, w.player.verticalVelocity]).toEqual([true, 0]);
      }
    }
  });

  /** Outside the flights nobody's feet are ever between the slab's underside and the floor, nor his body in the slab. */
  const inFloor = ({ x, y, z }: THREE.Vector3, stair: StairSpec) =>
    y < -1e-5 && y > SLAB_BOTTOM_Y - PLAYER_HEIGHT_M + 0.02 && groundBelow(x, z, -1, [stair]) === FLOOR_Y[-1] &&
    !stair.flights.some((f) => x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ);

  it.each(RATES)('nobody is ever inside the middle floor beside a stair, whatever he does, at %i Hz', async (hz) => {
    for (const stair of [STRAIGHT, STEEP, TURNING]) {
      const w = await walkerOn(stair);
      let seed = 99;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let run = 0; run < 120; run++) {
        // On the middle floor round the stair, or on a flight.
        const [x, z] = [random() * 10 - 3, random() * 10 - 8];
        w.put(x, groundBelow(x, z, 0, [stair]), z);
        let yaw = random() * 7;
        const gait = random() < 0.5 ? ['KeyW'] : ['KeyW', 'ShiftLeft'];
        for (let i = 0; i < hz * 1.5; i++) {
          if (random() < 6 / hz) yaw = random() < 0.5 ? Math.floor(random() * 4) * Math.PI / 2 : random() * 7;
          const p = w.step(hz, yaw, ...gait, ...(random() < 0.3 ? ['Space'] : []));
          const label = `${stair.id} run ${run}, frame ${i}: ${p.toArray()}`;
          expect(inFloor(p, stair), label).toBe(false);
          expect(w.over(p), label).toBeGreaterThan(-1e-5);
          // Standing, he isn't falling faster and faster.
          expect(w.player.verticalVelocity, label).toBeGreaterThan(-20);
        }
      }
    }
  });

  it.each(RATES)('the floor beside an open flight stops him, from just under it to below its underside, at %i Hz', async (hz) => {
    for (const stair of [STRAIGHT, STEEP]) {
      const drop = 4 / -stair.flights[0].minZ;
      for (const feet of [-0.05, -0.1, -0.27, -0.4, -0.5, -0.55, -0.6]) {
        for (const [, held] of GAITS) {
          for (const [side, edge] of [[-1, 2], [1, 0]]) {
            const w = await walkerOn(stair);
            w.put(1, feet, feet / drop);
            for (let i = 0; i < hz * 2; i++) {
              const p = w.step(hz, side * Math.PI / 2, ...held);
              const label = `${stair.id}, feet ${feet}, ${held}, to x ${edge}: ${p.toArray()}`;
              expect(inFloor(p, stair), label).toBe(false);
              // From a hand's breadth down he may get up on it, no more.
              if (feet <= -0.27) expect(Math.abs(p.x - 1), label).toBeLessThan(0.7);
              expect(w.player.verticalVelocity, label).toBeGreaterThan(-20);
            }
          }
        }
      }
    }
  });

  it.each(RATES)('stepping into the opening from above over its side, he lands on the flight, at %i Hz', async (hz) => {
    for (const z of [-0.1, -0.3, -0.6, -1, -1.8]) {
      for (const [, held] of GAITS) {
        const w = await walkerOn(STRAIGHT);
        w.put(-0.6, 0, z);
        let entered = false;
        for (let i = 0; i < hz * 2; i++) {
          const p = w.step(hz, -Math.PI / 2, ...(entered && feetOf(w) < -0.01 && w.player.grounded ? [] : held));
          entered ||= p.x > 0;
          const label = `z ${z}, ${held}: ${p.toArray()}`;
          expect(inFloor(p, STRAIGHT), label).toBe(false);
          expect(w.over(p), label).toBeGreaterThan(-1e-5);
        }
        expect([w.player.grounded, w.player.verticalVelocity]).toEqual([true, 0]);
        expect(Math.abs(w.over(w.physics.getPlayerPosition()))).toBeLessThan(1e-3);
      }
    }
  });

  it('a wall from the basement up to the middle floor is solid near the head of a flight too', async () => {
    for (const hz of [20, 60, 144]) {
      const w = await walkerOn(STRAIGHT);
      w.physics.addStaticBox(2.1, -2, -3, 0.1, 2, 3); // from -4 to 0
      w.physics.addStaticBox(1, -0.2, -0.5, 1, 0.2, 0.05); // and one across, as thick as the slab
      w.put(1, -4 / 3, -2);
      for (let i = 0; i < hz * 2; i++) expect(w.step(hz, SOUTH, 'KeyW').z, `${hz}`).toBeLessThan(-0.9);
      w.put(1, -0.5, -0.95 + 0.2);
      for (let i = 0; i < hz * 2; i++) expect(w.step(hz, -Math.PI / 2, 'KeyW').x, `${hz}`).toBeLessThan(1.65);
    }
  });

  it('on the middle floor and in the basement a walk never changes his height', async () => {
    const w = await walkerOn(STRAIGHT);
    for (const y of [0, -4]) {
      w.put(-10, y, 10);
      const { y: before } = w.physics.getPlayerPosition();
      for (let i = 0; i < 300; i++) expect(w.step(60, i / 50, 'KeyW').y).toBe(before);
    }
  });

  it('a slab is cut only where a flight goes through', () => {
    const slab: FloorRect = { minX: -10, maxX: 10, minZ: -5, maxZ: 10 };
    expect(cutForStairs(slab)).toEqual([slab]);
    const area = (rects: FloorRect[]) => rects.reduce((sum, r) => sum + (r.maxX - r.minX) * (r.maxZ - r.minZ), 0);
    const pieces = cutForStairs(slab, [TURNING]);
    // The landing and the lower flight stick out of it by a metre.
    expect(area(pieces)).toBeCloseTo(300 - 8 - 2 - 4, 9);
    for (let x = -9.95; x < 10; x += 0.1) {
      for (let z = -4.95; z < 10; z += 0.1) {
        const under = pieces.filter((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ).length;
        expect(under, `${x}, ${z}`).toBe(groundBelow(x, z, 0, [TURNING]) < 0 ? 0 : 1);
      }
    }
  });
});

describe('the ground', () => {
  it('is the highest floor that is not over his head, or the stair', () => {
    expect([1, 0, -1e-7, -0.2, -1.9, -4].map((y) => groundBelow(9, 9, y))).toEqual([0, 0, 0, -4, -4, -4]);
    expect([1, -1.9, -4].map((y) => groundBelow(1, -3, y, [STRAIGHT]))).toEqual([-2, -2, -2]);
  });
});

describe('everybody else at another height', () => {
  const person = (over: Partial<CrowdBody> = {}): CrowdBody =>
    ({ id: 'a', kind: 'customer', x: 0, z: 0, heading: null, fixed: false, pursuing: false, ...over });

  it('a body below does not stop a player above, nor the other way round', async () => {
    const w: Walker = await walkerOn(null);
    const agent = w.physics.addAgentBody();
    const passes = (playerY: number, bodyY: number) => {
      w.physics.setAgentBody(agent, 0, 0, true, bodyY);
      w.physics.stepAgents();
      w.put(0, playerY, 2);
      for (let i = 0; i < 60; i++) w.step(60, NORTH, 'KeyW');
      return w.physics.getPlayerPosition().z < -1;
    };
    expect([passes(0, -4), passes(-4, 0), passes(0, 0), passes(-4, -4)]).toEqual([true, true, false, false]);
  });

  it('a person\'s capsule stands on the ground of his floor', () => {
    const setAgentBody = vi.fn();
    const people = new People(
      { addAgentBody: () => ({}) as never, setAgentBody, removeAgentBody: vi.fn(), stepAgents: vi.fn() },
      new StaticObstacleGrid([]), []);
    people.syncBodies([person(), person({ id: 'b', floor: -1 })], { x: 9, z: 9 }, new Set());
    expect(setAgentBody.mock.calls.map((call) => call[4])).toEqual([0, -4]);
    // Gone, his capsule goes off where it was.
    people.syncBodies([], { x: 9, z: 9 }, new Set());
    expect(setAgentBody).toHaveBeenLastCalledWith(expect.anything(), 0, 0, false, 0);
  });

  it('a box downstairs is no obstacle upstairs', () => {
    const crate = { x: 0, y: -3.4, z: 0, hx: 0.5, hy: 0.6, hz: 0.5 };
    const table = { x: 5, y: 0.4, z: 0, hx: 0.5, hy: 0.4, hz: 0.5 };
    const shaft = { x: -5, y: -0.5, z: 0, hx: 0.5, hy: 3.5, hz: 0.5 };
    const slab = { x: 0, y: -0.3, z: 0, hx: 20, hy: 0.25, hz: 20 };
    const blocked = (floor?: FloorId) => {
      const grid = new StaticObstacleGrid([crate, table, shaft, slab], floor);
      return [0, 5, -5, 10].map((x) => grid.blockedDisc(x, 0, 0.3));
    };
    expect(blocked()).toEqual([false, true, true, false]);
    expect(blocked(-1)).toEqual([true, false, true, false]);
  });

  it('the crowd steers by the obstacles of the floor each of them is on', () => {
    // Nothing upstairs, and downstairs a wall to the right of the way they walk.
    const open = new StaticObstacleGrid([]);
    const basement = new StaticObstacleGrid([{ x: 0, y: -3, z: 0.45, hx: 10, hy: 1, hz: 0.1 }], -1);
    const people = new People(
      { addAgentBody: () => ({}) as never, setAgentBody: vi.fn(), removeAgentBody: vi.fn(), stepAgents: vi.fn() }, open, [], basement);
    const lane = (floor: FloorId) => {
      const s = createSteerState(0, 0);
      for (let i = 0; i < 40; i++) {
        const at = { x: i * 0.05, z: 0, floor };
        const ctx = people.beginFrame(0.05, [], { x: 9, z: 9 }, null);
        stepSteer(s, { id: 'a', kind: 'customer', ...at, target: { x: 6, z: 0, floor }, fixed: false, pursuing: false }, ctx, 0.05);
      }
      return s.oz;
    };
    expect(lane(0)).toBeGreaterThan(0.3);
    expect(lane(-1)).toBe(0);
  });

  it('a narrow gap is looked for among the obstacles of its own floor', () => {
    const post = (z: number) => ({ x: 0, y: -3, z, hx: 0.3, hy: 1, hz: 0.5 });
    const boxes = [post(1), post(-1)];
    const gaps = (floor: FloorId) => findOnePersonGaps(
      [[{ x: -2, z: 0, floor }, { x: 2, z: 0, floor }]], new StaticObstacleGrid(boxes), [], new StaticObstacleGrid(boxes, -1));
    expect(gaps(0)).toEqual([]);
    expect(gaps(-1)).toEqual([expect.objectContaining({ floor: -1 })]);
  });

  const GRAPH = [{ x: 0, z: 0, neighbors: [1] }, { x: 3, z: 0, neighbors: [0] }];
  const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
  /** How far each of these stands over the ground at `y`. */
  const heights = (scene: THREE.Scene, y: number) => {
    const all = scene.children.filter((child) => child.visible).map((child) => child.position.y - y);
    expect(all.length).toBeGreaterThan(0);
    return all;
  };

  it('guards, customers and workers stand, walk and sit on the ground of their floor', async () => {
    for (const floor of [0, -1] as const) {
      const y = FLOOR_Y[floor];
      const guardScene = new THREE.Scene();
      const guards = await SecurityGuardManager.create(guardScene, assets, GRAPH, new InteractableManager(), vi.fn(),
        undefined, undefined, () => 0);
      guards.getAgents().forEach((g) => Object.assign(g, { floor }));
      for (let i = 0; i < 20; i++) guards.update(0.05, new THREE.Vector3(500, EYE_HEIGHT_M, 500), true);
      for (const over of heights(guardScene, y)) expect(over).toBeGreaterThanOrEqual(-1e-9);
      for (const over of heights(guardScene, y)) expect(over).toBeLessThan(0.1);

      const customerScene = new THREE.Scene();
      const npcs = await NpcManager.create(customerScene, assets, GRAPH.map((n) => ({ ...n, neighbors: [...n.neighbors] })), []);
      const states = npcs.getAgents() as NpcAgentState[];
      states.forEach((s, i) => Object.assign(s, { floor, activity: i % 2 ? 'lounging' : 'roaming' }));
      npcs.update(0.05, null);
      for (const over of heights(customerScene, y)) expect(Math.abs(over)).toBeLessThan(0.1);

      const workerScene = new THREE.Scene();
      const site = (x: number, z: number) => ({ x, z, yaw: 0, floor });
      const workers = await WorkerManager.create(workerScene, assets, [], new InteractableManager(),
        { canOpen: () => true, isOpen: () => true, open: vi.fn() }, () => 0);
      const sites = {
        cabinets: [], bins: [], vending: [], spills: [], fridge: site(0, 0), disposal: site(0, 0),
        restSeats: [0, 1, 2].map((i) => ({ seat: site(i, 0), approach: { x: i, z: 1, floor } })),
      };
      workers.reset(1, sites);
      const [seated] = heights(workerScene, y);
      expect(Math.abs(seated)).toBeLessThan(0.6);
      Object.assign(workers.getAgents()[0], { seated: false });
      workers.update(0.05, { brokenSlots: [], bins: [], vending: [], spills: [] });
      expect(Math.abs(heights(workerScene, y)[0])).toBeLessThan(0.6);
    }
  });
});

describe('the poses the game puts him in', () => {
  it('a seat of the basement is sat in and got up from down there', async () => {
    const w = await walkerOn(null);
    const world = Object.assign(w.player, { cameraOverride: false, inputEnabled: true }) as unknown as ArcadeWorld;
    const seat = { ...playerSeat('security_chair_seat')!, x: 5, z: 5, floor: -1 as const };
    world.setPlayerPose(new THREE.Vector3(5, -4, 6), 0);
    expect(world.getPlayerPlace()).toEqual({ x: 5, z: 6, floor: -1 });
    expect(w.player.camera.position.y).toBeCloseTo(-4 + EYE_HEIGHT_M, 6);
    world.sitPlayer(seat);
    expect(world.getPlayerPosition().y).toBeCloseTo(-4, 5);
    (world as unknown as { stepGlide(dt: number): void }).stepGlide(5);
    expect(w.player.camera.position.y).toBeCloseTo(-4 + seat.eyeY, 6);
    world.standPlayer({ x: 5, y: -4, z: 6 });
    expect(w.player.grounded).toBe(true);
    // Off the ground there, he falls to it.
    world.standPlayer({ x: 5, y: -3, z: 6 });
    expect(w.player.grounded).toBe(false);
    for (let i = 0; i < 60; i++) w.step(60, 0);
    expect(world.getPlayerPosition().y).toBeCloseTo(-4, 5);
    // A rounding error under the middle floor is still on it.
    world.standPlayer({ x: 5, y: -2e-8, z: 6 });
    expect(w.player.grounded).toBe(true);
    expect(world.getPlayerPlace()).toEqual({ x: 5, z: 6 });
  });
});
