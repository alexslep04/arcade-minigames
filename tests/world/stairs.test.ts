import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CROWD_BODY_RADIUS_M } from '../../src/world/crowd';
import { AssetRegistry } from '../../src/world/assets';
import { LIGHT_POOL_SIZE } from '../../src/world/lighting';
import { BASEMENT_LIGHTS } from '../../src/world/basementLayout';
import { followAreas } from '../../src/world/doorRegistry';
import { floorGroup, floorsInView, moveToFloor, stairsGroup, viewpoint } from '../../src/world/floorView';
import { SOUTH_STAIRS, STAIRS, firstStop, flatDistance, floorAtY, floorOf, floorUnderfoot, groundY, placeOf, stairAt, stairEndAhead, stairLine, walkTowards, type FloorId, type Place, type StairSpec, type StairWell, type XZ } from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import { People } from '../../src/world/people';
import type { ArcadeWorld } from '../../src/world/scene';
import { createGuardNavigationGraph } from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { buildStairs } from '../../src/world/stairs';
import { WAY_DOWN, walker } from './basementWalk';
import { buildArcade, buildWorld } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const { flights, well, top, bottom, via } = SOUTH_STAIRS;
const UP = [...WAY_DOWN].reverse();
const inside = ({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) =>
  x > minX && x < maxX && z > minZ && z < maxZ;

describe('the South stairs in the built arcade', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let built: Awaited<ReturnType<typeof buildWorld>>;
  let world: ArcadeWorld;
  let scene: THREE.Scene;
  let feet: THREE.Vector3;

  beforeAll(async () => {
    mock = createMock2dDocument();
    built = await buildWorld();
    ({ world, scene } = built);
    feet = new THREE.Vector3();
    built.physics.getPlayerPosition.mockImplementation(() => feet.clone());
  });
  afterAll(() => {
    mock.restore();
    vi.unstubAllGlobals();
  });

  /** One of the stairs' doors all the way open or shut. */
  const swing = (id: string, open: boolean) => {
    const { pivot, openAngle, closedAngle } = built.doors.get(id);
    pivot.rotation.y = open ? openAngle : closedAngle;
    pivot.updateWorldMatrix(true, true);
  };

  it('nothing solid is in anybody\'s way on a flight, and no collider under its lower half', () => {
    const faults: string[] = [];
    for (const flight of flights) {
      for (let x = flight.minX + 0.05; x < flight.maxX; x += 0.2) {
        for (let z = flight.minZ + 0.05; z < flight.maxZ; z += 0.2) {
          const y = groundY({ x, z });
          for (const b of built.staticBoxes) {
            if (Math.abs(b.x - x) > b.hx || Math.abs(b.z - z) > b.hz) continue;
            if (b.y - b.hy < y + 3.1) faults.push(`${x}, ${z}: ${JSON.stringify(b)}`);
          }
        }
      }
    }
    expect(faults).toEqual([]);
  });

  it("nothing of a stair is an obstacle to the crowd along its walking line", () => {
    for (const stair of STAIRS) {
      const line = stairLine(stair);
      const blocked: string[] = [];
      line.slice(1).forEach((to, i) => {
        const from = line[i];
        for (let k = 0; k <= 100; k++) {
          const p = { x: from.x + (to.x - from.x) * k / 100, z: from.z + (to.z - from.z) * k / 100 };
          const at = { ...p, floor: floorUnderfoot({ ...p, floor: i + 2 === line.length ? stair.bottom.floor : stair.top.floor }) };
          if (world.getStaticFloor(floorOf(at)).blockedDisc(at.x, at.z, CROWD_BODY_RADIUS_M)) blocked.push(`${at.x.toFixed(2)}, ${at.z.toFixed(2)}, ${floorOf(at)}`);
        }
      });
      expect(blocked, stair.id).toEqual([]);
    }
    // Their walls are still walls: the one between the two flights, and those round the landing.
    for (const at of [{ x: 9.05, z: 26 }, { x: 9, z: 30 }, { x: 11.3, z: 29 }]) expect(world.getStaticFloor().blockedDisc(at.x, at.z, 0.05)).toBe(true);
    expect(world.getStaticFloor(-1).blockedDisc(9.05, 26, 0.05)).toBe(true);
  });

  it('is walled in all round to over the head of whoever jumps, but for its door and its foot', () => {
    const { block, head, foot, doors: [door] } = well;
    const open = [...flights, head, foot];
    const gaps: string[] = [];
    for (let x = block.minX + 0.02; x < block.maxX; x += 0.1) {
      for (let z = block.minZ + 0.02; z < block.maxZ; z += 0.1) {
        if (open.some((r) => inside(r, x, z))) continue;
        for (const y of [-3.9, -2, 0.1, 1.5, 3]) {
          if (!built.staticBoxes.some((b) => Math.abs(b.x - x) <= b.hx && Math.abs(b.y - y) <= b.hy && Math.abs(b.z - z) <= b.hz)) {
            gaps.push(`${x.toFixed(2)}, ${y}, ${z.toFixed(2)}`);
          }
        }
      }
    }
    // Rects of the block that touch an open place are cut to it exactly, so only rounding could leave a gap.
    expect(gaps).toEqual([]);
    // The wall between the two flights hides whoever is on the other one.
    const eye = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + 1.65, p.z);
    expect(built.interactables.hasLineOfSight(eye({ x: 9.6, z: 26 }), eye({ x: 8.5, z: 26 }))).toBe(false);
    expect(built.interactables.hasLineOfSight(eye({ x: 9.6, z: 26 }), eye(via[0]))).toBe(true);
    expect(door.outside).toBeLessThan(head.minZ);
    // 1.5 m or more behind the door: the first step.
    expect(flights[0].minZ - door.inside).toBeGreaterThanOrEqual(1.5);
  });

  it("the South wall's booth, case and restroom are clear of the door's leaf", () => {
    const door = built.doors.get('south_stairs_door');
    const own = built.staticBoxes[door.collider.id - 1];
    const { pivot, closedAngle, openAngle } = door;
    const others = built.staticBoxes.filter((b) => b !== own && b.y + b.hy > 0.05 && b.y - b.hy < 2.3);
    const corner = new THREE.Vector3();
    const local = new THREE.Box3().setFromObject(pivot).getSize(new THREE.Vector3());
    const wide = Math.max(local.x, local.z);
    const hits: string[] = [];
    for (let k = 1; k <= 20; k++) {
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * k / 20;
      pivot.updateWorldMatrix(true, true);
      const hinge = pivot.getWorldPosition(new THREE.Vector3());
      // Along the leaf's middle line, away from the hinge itself.
      for (let d = 0.12; d <= wide - 0.02; d += 0.05) {
        corner.set(d, 1, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), pivot.rotation.y).add(hinge);
        for (const b of others) {
          if (Math.abs(b.x - corner.x) < b.hx && Math.abs(b.z - corner.z) < b.hz) hits.push(`${k}/20 at ${d.toFixed(2)}: ${JSON.stringify(b)}`);
        }
        // It opens into the stairwell, so nothing in the lounge can be in its way.
        expect(corner.z).toBeGreaterThan(23);
        expect(corner.x).toBeGreaterThan(well.head.minX);
      }
    }
    pivot.rotation.y = closedAngle;
    pivot.updateWorldMatrix(true, true);
    expect(hits).toEqual([]);
    // And in front of it there is room for a body over all its width.
    const floor = world.getStaticFloor();
    for (let x = 9.6; x <= 10.3; x += 0.1) {
      for (let z = 21.4; z <= 22.6; z += 0.1) expect(floor.blockedDisc(x, z, 0.35), `${x}, ${z}`).toBe(false);
    }
  });

  it('a frame upstairs, on the stairs and below draws the right floors, whoever is on the stairs included', () => {
    const drawn: boolean[][] = [];
    Object.assign((world as unknown as { renderer: object }).renderer, {
      getRenderTarget: () => null, setRenderTarget: () => {},
      render: () => drawn.push([floorGroup(scene, 0).visible, stairsGroup(scene).visible, floorGroup(scene, -1).visible]),
    });
    const lights = () => {
      let count = 0;
      scene.traverseVisible((o) => { if (o instanceof THREE.Light) count++; });
      return count;
    };
    const at = (p: XZ, jump = 0) => {
      feet.set(p.x, groundY(p) + jump, p.z);
      world.render();
      return drawn.pop();
    };
    const total = lights();
    const middle = [true, true, false];
    const both = [true, true, true];
    const below = [false, true, true];
    expect(at(top)).toEqual(middle);
    expect(at({ x: 10, z: 24 })).toEqual(middle);
    for (const p of [{ x: 10, z: 25.2 }, via[0], via[1], { x: 8, z: 25.2 }]) {
      expect(at(p), `${p.x}, ${p.z}`).toEqual(both);
      expect(lights()).toBe(total);
      expect(at(p, 1), `jump at ${p.x}, ${p.z}`).toEqual(both);
    }
    expect(at(bottom)).toEqual(below);
    expect(at({ x: -20, z: 27, floor: -1 })).toEqual(below);
    expect(lights()).toBe(total);
    expect(at(top)).toEqual(middle);
    const { pool } = world.getLighting();
    expect(pool.lights).toHaveLength(LIGHT_POOL_SIZE);
    // 29 upstairs as ever, 26 in the basement beside the vault's own, 6 of them the storage hall's and 4 on the vault's side, 2 on each of the stairs and 3 on the East ones (R23).
    expect([LIGHT_POOL_SIZE, BASEMENT_LIGHTS.length]).toEqual([29, 26]);
    expect((stairsGroup(scene).userData.lights as { lights: unknown[] }[]).map((stair) => stair.lights.length)).toEqual([2, 2, 3, 2]);
  });

  /**
   * The East stairs have the most, for the far end of the hall, 50 m off, straight through the door from the
   * first flight: 4%. With two lamps like the others it was 9%, over in about a frame of a sprint (R23).
   */
  const MOST = { east_stairs: 0.045 } as Readonly<Record<string, number>>;
  it('on none of the stairs does the light of a place in view change by more than 2.5% of full light in a 5 cm step, but 4.5% on the East ones', () => {
    const { pool } = world.getLighting();
    for (const { well: { doors } } of STAIRS as readonly { well: StairWell }[]) for (const { id } of doors) swing(id, true);
    const places: THREE.Vector3[] = [];
    for (const y of [1, -3]) for (let x = -33; x <= 36; x += 1.5) for (let z = -31; z <= 23; z += 1.5) places.push(new THREE.Vector3(x, y, z));
    const lightAt = (at: THREE.Vector3) => pool.lights.filter(({ intensity }) => intensity > 0).reduce((sum, { color, intensity, distance, decay, position }) => {
      const far = position.distanceTo(at);
      if (far >= distance) return sum;
      const light = intensity / Math.max(far ** decay, 0.01) * (1 - (far / distance) ** 4) ** 2;
      return Math.max(color.r, color.g, color.b) * light + sum;
    }, 0);
    let full = 0;
    for (const floor of [0, -1] as const) {
      pool.show(new Set([floor]));
      full = Math.max(full, ...places.map(lightAt));
    }
    for (const stair of STAIRS) {
      const [begin, ...line] = stairLine(stair);
      const at: Place = placeOf(begin);
      let before: number[] | null = null;
      for (const to of line) {
        while (flatDistance(at, to) > 0.05) {
          walkTowards(at, to, 0.05 / flatDistance(at, to));
          const p = { x: at.x, y: groundY(at), z: at.z };
          pool.show(floorsInView(p), viewpoint(p));
          const now = places.map(lightAt);
          const eye = new THREE.Vector3(p.x, p.y + 1.65, p.z);
          before?.forEach((was, i) => {
            // Right beside a lamp there is more than what counts as full: there it is a share of its own light.
            const change = Math.abs(now[i] - was) / Math.max(full, was);
            if (change <= (MOST[stair.id] ?? 0.025)) return;
            expect(built.interactables.hasLineOfSight(eye, places[i]), `${stair.id} at ${eye.toArray()}: ${change} at ${places[i].toArray()}`).toBe(false);
          });
          before = now;
        }
      }
    }
    for (const { well: { doors } } of STAIRS as readonly { well: StairWell }[]) for (const { id } of doors) swing(id, false);
    feet.set(top.x, 0, top.z);
    world.render();
  }, 180_000);

  it('a power cut on any of the stairs is dark on both floors and ends in both', () => {
    for (const { via: [landing], bottom: foot } of STAIRS) {
      feet.set(landing.x, groundY(landing), landing.z);
      world.render();
      const { allPanels, pool } = world.getLighting();
      const look = () => pool.lights.map((l) => [l.intensity, l.color.getHex()]);
      const before = look();
      world.setPowerOut(true);
      expect(allPanels.map(({ visible }) => visible)).toEqual([true, true, true, true]);
      expect(new Set(pool.lights.filter((l) => l.intensity > 0).map((l) => l.color.getHex())).size).toBe(1);
      expect(look()).not.toEqual(before);
      // It ends when he is down.
      feet.set(foot.x, -4, foot.z);
      world.render();
      world.setPowerOut(false);
      expect(allPanels.some(({ visible }) => visible)).toBe(false);
      feet.set(landing.x, groundY(landing), landing.z);
      world.render();
      expect(look()).toEqual(before);
    }
  });

  describe("a guard's figure and capsule", () => {
    const crew = async () => {
      const root = floorGroup(scene, 0);
      const before = new Set(root.children);
      const guards = await SecurityGuardManager.create(root as unknown as THREE.Scene,
        { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry, createGuardNavigationGraph(), built.interactables,
        vi.fn(), vi.fn(), { canOpen: () => true, isOpen: () => true, open: () => {}, inShutStall: () => false }, () => 0.37);
      guards.setSearchAreas(followAreas());
      const figures = root.children.filter((child) => !before.has(child));
      return { guards, figures };
    };
    const openDoor = (open: boolean) => {
      const door = built.doors.get('south_stairs_door');
      door.pivot.rotation.y = open ? door.openAngle : door.closedAngle;
      door.pivot.updateWorldMatrix(true, true);
    };

    it('stand on the steps, in view from both floors, and go back upstairs with a new shift', async () => {
      openDoor(true);
      const { guards, figures } = await crew();
      const bodies = { addAgentBody: vi.fn(() => ({})), setAgentBody: vi.fn(), removeAgentBody: vi.fn(), stepAgents: vi.fn() };
      const people = new People(bodies as never, world.getStaticFloor(), [], world.getStaticFloor(-1));
      const [guard] = guards.getAgents();
      const [figure] = figures;
      Object.assign(guard, placeOf(top));
      guards.investigateAt({ ...bottom }, 1, { x: 0, z: -1 });
      const seen = new Set<string>();
      const eye = new THREE.Vector3(1000, 1.65, 1000);
      let steepest = 0;
      let last = groundY(guard);
      for (let i = 0; i < 32 * 8 && !(guard.floor === -1 && !stairAt(guard)); i++) {
        guards.update(1 / 32, eye, true);
        const ground = groundY(guard);
        figure.updateWorldMatrix(true, false);
        // His walk bobs a few centimetres.
        expect(figure.position.y - ground).toBeGreaterThan(-1e-6);
        expect(figure.position.y - ground).toBeLessThan(0.08);
        const group = stairAt(guard) ? stairsGroup(scene) : floorGroup(scene, guard.floor ?? 0);
        expect(figure.parent).toBe(group);
        seen.add(group.name);
        people.syncBodies(guards.getBodies(true).filter(({ id }) => id === guard.id), { x: 1000, z: 1000 }, new Set());
        expect(bodies.setAgentBody.mock.lastCall![4]).toBeCloseTo(ground, 6);
        steepest = Math.max(steepest, Math.abs(ground - last));
        last = ground;
      }
      expect([...seen]).toEqual(['floor_0', stairsGroup(scene).name, 'floor_-1']);
      // 6 m/s at 32 Hz on a slope of 2 in 3: no jump in his height.
      expect(steepest).toBeLessThan(0.14);
      // The bell and a new shift: everybody is on his own floor again, the middle one but for the basement's guard, and his figure as well.
      guards.reset(1);
      for (const g of guards.getAgents()) expect([g.floor ?? 0, stairAt(g)]).toEqual([g.home, null]);
      expect(guards.getAgents().map((g) => g.home)).toEqual([0, 0, 0, 0, -1]);
      expect(figure.parent).toBe(floorGroup(scene, 0));
      expect(figure.position.y).toBe(0);
      figures.forEach((f) => f.removeFromParent());
      openDoor(false);
    });
  });

  it('a new run begun on the stairs puts the player upstairs, on his feet', () => {
    const place = vi.fn((x: number, y: number, z: number) => { feet.set(x, y, z); });
    Object.assign(built.physics, { setPlayerPosition: place });
    feet.set(via[1].x, groundY(via[1]), via[1].z);
    world.resetPlayerPosition();
    expect(floorAtY(feet.y)).toBe(0);
    expect(feet.y).toBe(0);
    expect(stairAt({ x: feet.x, z: feet.z })).toBeNull();
  });
});

describe('walking the South stairs with the player\'s body', () => {
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let mock: ReturnType<typeof createMock2dDocument>;
  let body: Awaited<ReturnType<typeof walker>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    body = await walker(arcade);
  });
  afterAll(() => {
    body.physics.dispose();
    mock.restore();
  });

  it.each([10, 60, 240])('down and up at %i Hz, on the ground all the way', (hz) => {
    for (const [way, end] of [[WAY_DOWN, -4], [UP, 0]] as const) {
      for (const run of [[], ['ShiftLeft']]) {
        body.put(way[0]);
        let off = 0;
        const stuck = body.walk(way, 1 / hz, (feet) => {
          off = Math.max(off, Math.abs(feet.y - groundY({ x: feet.x, z: feet.z, floor: floorAtY(feet.y) })));
          return run;
        });
        expect(stuck).toBeNull();
        expect(off, `${run} to ${end}`).toBeLessThan(0.12);
        expect(body.physics.getPlayerPosition().y).toBeCloseTo(end, 1);
      }
    }
  });

  it.each([10, 60, 240])('with a jump at the head and at the foot at %i Hz he lands on the stairs or a floor, never in one', (hz) => {
    // Up the steps at a sprint a jump is no higher than the run, so this is over all of them.
    let highest = 0;
    for (const [way, end] of [[WAY_DOWN, -4], [UP, 0]] as const) {
      for (const run of [[], ['ShiftLeft']]) {
        // A jump begun at each point round the first and the last step.
        for (const from of [24.4, 24.8, 25.05, 25.15, 25.5, 26]) {
          for (const nearTop of [true, false]) {
            body.put(way[0]);
            let jumped = false;
            const stuck = body.walk(way, 1 / hz, (feet) => {
              const ground = groundY({ x: feet.x, z: feet.z, floor: floorAtY(feet.y) });
              expect(feet.y - ground, `${from} ${nearTop} ${run} at ${feet.x}, ${feet.y}, ${feet.z}`).toBeGreaterThan(-0.12);
              highest = Math.max(highest, feet.y - ground);
              const here = nearTop === feet.x > 9 && (way === WAY_DOWN === nearTop ? feet.z >= from : feet.z <= from);
              if (jumped || !here) return run;
              jumped = true;
              return [...run, 'Space'];
            });
            expect(stuck, `${from} ${nearTop} ${run}`).toBeNull();
            expect(jumped).toBe(true);
          }
        }
        // Settle.
        for (let i = 0; i < hz; i++) body.step(way[way.length - 1], 1 / hz);
        expect(body.physics.getPlayerPosition().y).toBeCloseTo(end, 1);
      }
    }
    expect(highest).toBeGreaterThan(0.8);
  }, 60_000);
});

describe('who goes where on a stair', () => {
  const DOWN = { end: bottom, heading: { x: 0, z: -1 } };
  const UPWARDS = { end: top, heading: { x: 0, z: -1 } };

  it.each<[string, XZ, XZ, typeof DOWN | null]>([
    ['down the first flight', { x: 10, z: 26 }, { x: 0, z: 1 }, DOWN],
    ['up it', { x: 10, z: 26 }, { x: 0, z: -1 }, UPWARDS],
    ['over the landing', { x: 9, z: 29 }, { x: -1, z: 0 }, DOWN],
    ['just round the corner to it', { x: 9.1, z: 29 }, { x: -0.29, z: 0.957 }, DOWN],
    ['back over it', { x: 9, z: 29 }, { x: 1, z: 0 }, UPWARDS],
    ['down the second', { x: 8, z: 26 }, { x: 0, z: -1 }, DOWN],
    ['up the second', { x: 8, z: 26 }, { x: 0, z: 1 }, UPWARDS],
    ['across a flight', { x: 10, z: 26 }, { x: 1, z: 0 }, null],
    ['out by the door at its head', { x: 10, z: 24 }, { x: 0, z: -1 }, UPWARDS],
    ['in by it', { x: 10, z: 24 }, { x: 0, z: 1 }, DOWN],
    ['to it from the passage', { x: 8, z: 24.5, floor: -1 }, { x: 0, z: 1 }, UPWARDS],
    ['off it into the passage', { x: 8, z: 24.5, floor: -1 }, { x: 0, z: -1 }, DOWN],
    ['straight under its head', { x: 10, z: 24, floor: -1 }, { x: 0, z: -1 }, null],
    ['not on it', { x: 10, z: 20 }, { x: 0, z: 1 }, null],
  ])('%s', (_, at, heading, want) => {
    const got = stairEndAhead(at, heading);
    if (!want) return expect(got).toBeNull();
    expect(got?.end).toEqual(want.end);
    expect(got?.heading.x).toBeCloseTo(want.heading.x);
    expect(got?.heading.z).toBeCloseTo(want.heading.z);
  });

  /** The door's sides turned to the wall it is in: `off` metres before its middle, on the floor's side. */
  const doorways = STAIRS.flatMap((stair) => (stair.well?.doors ?? []).map((door) => {
    const inwards = Math.sign(door.inside - door.outside);
    const at = (off: number, aside = 0): XZ => {
      const [along, across] = [(door.min + door.max) / 2 + aside, (door.outside + door.inside) / 2 - inwards * off];
      return { ...(door.wall === 'east' ? { x: across, z: along } : { x: along, z: across }), floor: floorOf(door) };
    };
    const way = (sign: number): XZ => (door.wall === 'east' ? { x: sign * inwards, z: 0 } : { x: 0, z: sign * inwards });
    return { name: door.id, stair, at, way, reach: door.followM ?? 2.5, half: (door.max - door.min) / 2, wallM: Math.abs(door.inside - door.outside),
      ends: floorOf(door) === 0 ? [stair.bottom, stair.top] : [stair.top, stair.bottom], exitOnly: 'exitOnly' in door };
  }));

  it.each(doorways)('$name: who goes in by it is on the way to the other end, who comes out to this one', ({ stair, at, way, reach, wallM, ends: [far, near], exitOnly }) => {
    const [IN, OUT] = [way(1), way(-1)];
    // Nobody is on the way in by a fire exit before he is past its leaf, following through.
    expect(stairEndAhead(at(-wallM / 2 + 0.01), IN)?.end).toBe(far);
    for (const off of [reach - 0.1, 1, 0.3, 0]) expect(stairEndAhead(at(off), IN)?.end, `${off} m`).toBe(exitOnly ? undefined : far);
    expect(stairEndAhead(at(0), OUT)?.end).toBe(near);
    // Farther off, past it, out on the floor or along the wall he isn't.
    expect(stairEndAhead(at(reach + 0.1), IN)).toBeNull();
    expect(stairEndAhead(at(1, 1), IN)).toBeNull();
    expect(stairEndAhead(at(1), OUT)).toBeNull();
    expect(stairEndAhead(at(0), { x: OUT.z, z: OUT.x })).toBeNull();
    // On another floor there is no such door.
    const elsewhere = { ...at(1), floor: floorOf(at(1)) === 0 ? -1 : 0 } as XZ;
    expect(stairEndAhead(elsewhere, IN, [stair])).toBeNull();
  });

  it.each(doorways)('$name: sliding along the wall 0.4 m from it towards the door is not going in, from either side', ({ at, way, half, wallM }) => {
    const { x, z } = way(1);
    for (const side of [1, -1]) {
      for (let degrees = 0; degrees <= 15; degrees++) {
        const turn = degrees * Math.PI / 180;
        const [inwards, along] = [Math.sin(turn), -side * Math.cos(turn)];
        const heading = x === 0 ? { x: along, z: inwards * z } : { x: inwards * x, z: along };
        for (let aside = half; aside < 3.5; aside += 0.05) {
          expect(stairEndAhead(at(0.4 + wallM / 2, side * aside), heading), `${side * aside} m, ${degrees} degrees`).toBeNull();
        }
      }
    }
  });

  it('the same in an East wall, and at the foot of a stair', () => {
    const well = { ...SOUTH_STAIRS.well, doors: [{ ...SOUTH_STAIRS.well.doors[0], wall: 'east' as const, floor: -1 as const, min: 10, max: 11.5, outside: 0, inside: 0.34 }] };
    const stair: StairSpec = { ...SOUTH_STAIRS, well };
    expect(stairEndAhead({ x: -1, z: 10.75, floor: -1 }, { x: 1, z: 0 }, [stair])?.end).toBe(top);
    expect(stairEndAhead({ x: 0.2, z: 10.75, floor: -1 }, { x: -1, z: 0 }, [stair])?.end).toBe(bottom);
    expect(stairEndAhead({ x: -1, z: 10.75, floor: -1 }, { x: 0, z: 1 }, [stair])).toBeNull();
  });

  it('the first stop on the way to another floor is the stairs, and on them the next corner', () => {
    const cabinet = { x: -10, z: 0 };
    expect(firstStop({ x: -20, z: 27, floor: -1 }, cabinet)).toEqual(bottom);
    expect(firstStop({ x: 8, z: 26, floor: -1 }, cabinet)).toEqual(via[1]);
    expect(firstStop({ x: 8.2, z: 29 }, cabinet)).toEqual(via[0]);
    expect(firstStop({ x: 10, z: 28.9 }, cabinet)).toEqual(top);
    expect(firstStop({ x: 10, z: 24 }, cabinet)).toEqual(cabinet);
    // At the foot of them he goes on at once, not only from the first step.
    expect(firstStop(bottom, cabinet)).toEqual(via[1]);
    expect(firstStop({ x: 7.7, z: 24.6, floor: -1 }, cabinet)).toEqual(via[1]);
    expect(firstStop({ x: 6.5, z: 23.6, floor: -1 }, cabinet)).toEqual(bottom);
    expect(firstStop({ x: 5, z: 0 }, cabinet)).toEqual(cabinet);
    expect(firstStop({ x: 5, z: 0 }, bottom)).toEqual(top);
  });

  it('a figure moves only between the floors\' groups', () => {
    const scene = new THREE.Scene();
    const figure = new THREE.Group();
    scene.add(figure);
    moveToFloor(figure, bottom);
    expect(figure.parent).toBe(scene);
    floorGroup(scene, 0).add(figure);
    for (const [at, group] of [[bottom, floorGroup(scene, -1)], [via[0], stairsGroup(scene)], [top, floorGroup(scene, 0)]] as const) {
      moveToFloor(figure, at);
      expect(figure.parent).toBe(group);
    }
  });
});

describe('any stair', () => {
  it('has steps, rails, lamps and a door at the bottom where the spec has one', () => {
    const mock = createMock2dDocument();
    const spec: StairSpec = {
      id: 'made_up',
      flights: [
        { minX: 0, maxX: 4, minZ: 0, maxZ: 2, axis: 'x', from: 0, to: -4 },
      ],
      top: { x: -1, z: 1 }, bottom: { x: 7, z: 1, floor: -1 }, via: [{ x: 2, z: 1 }],
      well: {
        block: { minX: -2.3, maxX: 6.3, minZ: -0.3, maxZ: 2.3 },
        head: { minX: -2, maxX: 0, minZ: 0, maxZ: 2 },
        foot: { minX: 4, maxX: 6, minZ: 0, maxZ: 2, floor: -1 },
        doors: [{ id: 'south_stairs_door', wall: 'east', floor: -1 as FloorId, min: 0.3, max: 1.7, height: 2.2, outside: 6.3, inside: 6, hinge: 'north', sign: 'UP' }],
      },
    };
    try {
      const scene = new THREE.Scene();
      const interactables = new InteractableManager();
      const boxes: { y: number; hy: number }[] = [];
      const physics = { addStaticBox: vi.fn((_x: number, y: number, _z: number, _hx: number, hy: number) => {
        boxes.push({ y, hy });
        return {} as never;
      }) };
      const { doors } = buildStairs(spec, scene, physics, interactables);
      expect(doors).toHaveLength(1);
      const leaf = new THREE.Box3().setFromObject(doors[0].pivot);
      expect(floorGroup(scene, -1).getObjectById(doors[0].pivot.id)).toBe(doors[0].pivot);
      expect(leaf.min.y).toBeCloseTo(-4, 1);
      expect(leaf.max.y).toBeLessThan(-1.7);
      expect(() => buildStairs({ ...spec, well: undefined }, scene, physics, interactables)).toThrow('no walls');
      expect(boxes.every(({ y, hy }) => y - hy >= -4 - 1e-6)).toBe(true);
    } finally {
      mock.restore();
    }
  });
});
