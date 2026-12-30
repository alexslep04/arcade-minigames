import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, describe } from 'vitest';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { BASEMENT_CEILING_Y } from '../../src/world/basementLayout';
import { BODY_MAX_Y } from '../../src/world/crowd';
import { AREA_SPECS, type AreaId } from '../../src/world/doorRegistry';
import { FLOOR_Y, floorOf } from '../../src/world/floors';
import { NORTH_ANNEX_HEIGHT } from '../../src/world/northAnnex';
import type { PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld } from '../../src/world/scene';
import { STOCKROOM_BOXES } from '../../src/world/storageLayout';
import { buildArcade, realPhysics } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** The top of a standing player's capsule over their feet. */
const PLAYER_HEIGHT_M = 1.8;
const DT = 1 / 60;
const NORTH_ANNEXES: readonly AreaId[] = ['maintenance_room', 'employee_room', 'employee_restroom', 'staff_wing',
  'manager_office'];
/** Rooms with things to climb: more tries. */
const CLIMBED: readonly AreaId[] = [...NORTH_ANNEXES, 'vault', 'electrical_room', 'storage_hall', 'prize_cage'];
/** One place to anybody on foot: no door is between these (V7). */
const BELOW: readonly AreaId[] = ['storage_hall', 'service_corridor'];

/** The player's real movement against the arcade's real colliders, every door shut. */
describe('nobody jumps out of the map (V4E)', () => {
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let physics: PhysicsWorld;
  const keys = new Set<string>();
  let player: { yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number; exhausted: boolean };
    camera: THREE.Camera; updateMovement(dt: number): void };

  beforeAll(async () => {
    const mock = createMock2dDocument();
    try {
      arcade = await buildArcade();
    } finally {
      mock.restore();
    }
    ({ physics } = await realPhysics(arcade.staticBoxes));
    player = Object.assign(Object.create(ArcadeWorld.prototype), {
      physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
      grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
    });
  });
  afterAll(() => physics.dispose());

  const put = ({ x, y, z }: { x: number; y: number; z: number }) => {
    physics.setPlayerPosition(x, y, z);
    Object.assign(player, { grounded: true, verticalVelocity: 0 });
  };
  const step = (yaw: number, ...held: string[]) => {
    player.yaw = yaw;
    player.stamina.value = 1;
    keys.clear();
    for (const key of held) keys.add(key);
    player.updateMovement(DT);
    return physics.getPlayerPosition();
  };
  const room = (id: AreaId) => AREA_SPECS.find((area) => area.id === id)!;
  const within = (id: AreaId, { x, z }: { x: number; z: number }) =>
    room(id).bounds.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
  const onBoxes = { x: STOCKROOM_BOXES.x, y: STOCKROOM_BOXES.y + STOCKROOM_BOXES.h, z: STOCKROOM_BOXES.z };

  it('not from the prize boxes over the shelves or out of the cage, W and Space held', () => {
    for (const x of [-7, -6.85, -6.75]) {
      for (const yaw of [-0.3, -0.15, 0, 0.1]) {
        for (const run of [[], ['ShiftLeft']]) {
          put({ ...onBoxes, x });
          for (let i = 0; i < 240; i++) {
            const p = step(yaw, 'KeyW', 'Space', ...run);
            expect(within('prize_cage', p) && p.y + PLAYER_HEIGHT_M <= BASEMENT_CEILING_Y,
              `${x}, yaw ${yaw}, ${run}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
          }
        }
      }
    }
  });

  /** Jumps about at random for `runs` runs, each from a spot stood on before, high ones first: where he got out, or null. */
  const wayOut = (id: AreaId, runs: number): string | null => {
    let seed = 4242;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const [start] = room(id).searchPoints;
    const ground = FLOOR_Y[floorOf(start)];
    // With no door between two rooms, he is still inside in the other one.
    const inside = AREA_SPECS.filter((area) => area.id === id || (BELOW.includes(id) && BELOW.includes(area.id)));
    const spots = [{ x: start.x, y: ground, z: start.z, tried: 0 }];
    const known = new Set<string>();
    for (let run = 0; run < runs; run++) {
      let from = spots[0];
      let best = -1;
      for (let i = 0; i < 12; i++) {
        const spot = spots[Math.floor(random() * spots.length)];
        const worth = random() * (spot.y - ground + 0.3) / (1 + spot.tried);
        if (worth > best) [from, best] = [spot, worth];
      }
      from.tried++;
      put(from);
      for (let leg = 0; leg < 3; leg++) {
        const yaw = random() < 0.5 ? Math.floor(random() * 4) * Math.PI / 2 : random() * 7;
        const held = ['Space', ...(random() < 0.9 ? ['KeyW'] : []), ...(random() < 0.4 ? ['ShiftLeft'] : [])];
        for (let i = 10 + Math.floor(random() * 40); i > 0; i--) {
          const p = step(yaw, ...held);
          if (!inside.some((area) => within(area.id, p))) return `run ${run}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
          const key = `${Math.round(p.x / 0.4)},${Math.round(p.y / 0.15)},${Math.round(p.z / 0.4)}`;
          if (!player.grounded || known.has(key)) continue;
          known.add(key);
          spots.push({ x: p.x, y: p.y, z: p.z, tried: 0 });
        }
      }
    }
    expect(spots.length, id).toBeGreaterThan(20);
    return null;
  };

  it.each(AREA_SPECS.map((area) => area.id))('not by jumping about at random: %s', (id) => {
    // Before the ceilings, every room with something to climb was left within 150 runs.
    expect(wayOut(id, CLIMBED.includes(id) ? 160 : 60)).toBeNull();
  });

  it.each([
    ['employee_room', 'before the first locker', -13.975, 0, -27.7], ['employee_room', 'before the last locker', -11.725, 0, -27.7],
    ['employee_room', 'on the bench', -16.6, 0.48, -26.0], ['employee_room', 'on the table', -10.03, 0.75, -26.0],
    ['employee_room', 'on the couch', -10.59, 0.45, -24.1], ['employee_room', 'on the back of the couch', -10.59, 0.85, -23.85],
    ['employee_restroom', 'on the sink', -12.425, 0.86, -30.05], ['employee_restroom', 'on the toilet', -12.65, 0.9, -31.88],
    ['employee_restroom', 'beside the stall', -13.4, 0, -30.75],
  ] as const)('%s: not from %s, whichever way he jumps', (id, _from, x, y, z) => {
    for (let k = 0; k < 8; k++) {
      put({ x, y, z });
      for (let i = 0; i < 90; i++) {
        const p = step(k * Math.PI / 4, 'KeyW', 'Space', 'ShiftLeft');
        expect(within(id, p) && p.y + PLAYER_HEIGHT_M <= NORTH_ANNEX_HEIGHT && p.y > -0.1,
          `way ${k}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
      }
    }
  });

  it('nobody is stuck on or behind the manager\'s desk: from anywhere over it he gets back to the floor', () => {
    const b = room('manager_office').bounds[0];
    for (let x = b.minX + 0.36; x < -24; x += 0.2) {
      for (let z = b.minZ + 0.36; z < -28.6; z += 0.15) {
        put({ x, y: 1.35, z });
        player.grounded = false;
        for (let i = 0; i < 60; i++) step(0);
        // South over the desk, jumping.
        let p = physics.getPlayerPosition();
        for (let i = 0; i < 120 && !(p.y < 0.01 && p.z > -28.75); i++) p = step(Math.PI, 'KeyW', 'Space');
        expect(p.z, `${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThan(-28.75);
        expect(within('manager_office', p)).toBe(true);
      }
    }
  });

  it('a ceiling is over every North annex, out of the crowd\'s and the cameras\' way', () => {
    for (const id of NORTH_ANNEXES) {
      for (const r of room(id).bounds) {
        for (const x of [r.minX, r.maxX]) {
          for (const z of [r.minZ, Math.min(r.maxZ, -23.5)]) {
            const over = arcade.staticBoxes.filter((b) => b.y - b.hy >= NORTH_ANNEX_HEIGHT - 1e-6 && b.y - b.hy < NORTH_ANNEX_HEIGHT + 1e-6 &&
              Math.abs(x - b.x) <= b.hx + 1e-6 && Math.abs(z - b.z) <= b.hz + 1e-6);
            expect(over.length, `${id} ${x}, ${z}`).toBeGreaterThan(0);
            for (const b of over) expect(b.y - b.hy).toBeGreaterThan(BODY_MAX_Y);
          }
        }
      }
    }
    // Nothing new for the rays: straight up from the floor there is no occluder at the ceiling.
    const from = new THREE.Vector3(-19.5, 1.6, -27.8);
    expect(arcade.interactables.hasLineOfSight(from, new THREE.Vector3(-19.5, 4.5, -27.8))).toBe(true);
  });

  it('a head bumped on the ceiling comes straight down again', () => {
    for (const held of [['Space'], ['Space', 'KeyD']]) {
      put(onBoxes);
      let top = -Infinity;
      let stuck = 0;
      let down = false;
      let last = onBoxes.y;
      for (let i = 0; i < 60 && !down; i++) {
        const { y } = step(0, ...(i === 0 ? held : held.slice(1)));
        top = Math.max(top, y);
        if (i > 0 && Math.abs(y - last) < 1e-3) stuck++;
        down = y < top - 0.05;
        last = y;
      }
      expect(top).toBeGreaterThan(BASEMENT_CEILING_Y - PLAYER_HEIGHT_M - 0.12);
      expect(top).toBeLessThanOrEqual(BASEMENT_CEILING_Y - PLAYER_HEIGHT_M);
      expect(down).toBe(true);
      expect(stuck, `${held}`).toBeLessThanOrEqual(2);
    }
  });
});
