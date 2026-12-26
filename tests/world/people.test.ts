import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CROWD_BODY_RADIUS_M,
  GHOST_AFTER_S,
  GHOST_MIN_SECONDS,
  BODY_MAX_Y,
  BODY_MIN_Y,
  CHOKE_RADIUS_M,
  GHOST_RELEASE_M,
  MAX_STEER_OFFSET_M,
  PLAYER_WAIT_GIVE_UP_S,
  STEP_ASIDE_HOLD_S,
  STEP_ASIDE_M,
  STEP_ASIDE_AFTER_S,
  StaticObstacleGrid,
  TURN_MAX_WAIT_S,
  type Chokepoint,
  type CrowdBody,
  type PlayerMoveSample,
  type XZ,
} from '../../src/world/crowd';
import { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { CASINO_COUCH_SEATS } from '../../src/world/casinoFurnishing';
import { SeatOccupancy, type CasinoSeatSpot } from '../../src/world/casinoSeats';
import { NpcManager, type NpcAgentState, type NpcRestroomContext } from '../../src/world/npcs';
import { People } from '../../src/world/people';
import { PLAYER_RADIUS_M, PhysicsWorld, type AgentBody, type StaticBoxRecord } from '../../src/world/physics';
import { StallOccupancy } from '../../src/world/restroomTraffic';
import {
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  type ArcadeWorld,
  type CabinetAnchor,
} from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { buildArcade, realPhysics } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const DT = 0.05;
const NOBODY: ReadonlySet<string> = new Set();
/** Contact with a capsule, centre to centre: both radii and the controller's 0.05 m gap. */
const CONTACT_M = CROWD_BODY_RADIUS_M + PLAYER_RADIUS_M + 0.05;

const body = (id: string, x: number, z: number, over: Partial<CrowdBody> = {}): CrowdBody => ({
  id, kind: 'customer', x, z, heading: null, fixed: false, pursuing: false, ...over,
});
const openFloor = () => new StaticObstacleGrid([]);
const frames = (seconds: number) => Math.round(seconds / DT);

const worlds: PhysicsWorld[] = [];
async function createPhysics(): Promise<PhysicsWorld> {
  const physics = await PhysicsWorld.create();
  worlds.push(physics);
  return physics;
}
afterEach(() => {
  for (const world of worlds.splice(0)) world.dispose();
});

/** Records what `People` asks of the physics. */
function stubPhysics() {
  const bodies: AgentBody[] = [];
  const last = new Map<AgentBody, { x: number; z: number; solid: boolean }>();
  const physics = {
    addAgentBody: vi.fn(() => {
      const agent = {} as AgentBody;
      bodies.push(agent);
      return agent;
    }),
    setAgentBody: vi.fn((agent: AgentBody, x: number, z: number, solid: boolean) => {
      last.set(agent, { x, z, solid });
    }),
    removeAgentBody: vi.fn(),
    stepAgents: vi.fn(),
  };
  return { physics, bodies, at: (i: number) => last.get(bodies[i]) };
}

/** The player pushing straight against something that doesn't give. */
const PUSH_NORTH: PlayerMoveSample = { desired: { x: 0, z: 0.2 }, moved: { x: 0, z: 0 } };

describe('agent capsules', () => {
  const walkNorth = (physics: PhysicsWorld, steps = 40): number => {
    for (let i = 0; i < steps; i++) physics.movePlayer(new THREE.Vector3(0, 0, 0.1));
    return physics.getPlayerPosition().z;
  };

  it('a customer capsule stops the player\'s character controller', async () => {
    const physics = await createPhysics();
    physics.setAgentBody(physics.addAgentBody(), 0, -4, true);
    physics.stepAgents();
    const z = walkNorth(physics);
    expect(z).toBeLessThanOrEqual(-4 - CROWD_BODY_RADIUS_M - PLAYER_RADIUS_M + 0.06);
    expect(z).toBeGreaterThan(-4 - CONTACT_M - 0.06);
  });

  it('a non-solid capsule lets the player through', async () => {
    const physics = await createPhysics();
    physics.setAgentBody(physics.addAgentBody(), 0, -4, false);
    physics.stepAgents();
    expect(walkNorth(physics)).toBeCloseTo(-2.2, 2);
  });

  it('a new capsule blocks nobody until it is placed, nor a removed one after', async () => {
    const physics = await createPhysics();
    physics.setPlayerPosition(0, 0, -2);
    const agent = physics.addAgentBody();
    physics.stepAgents();
    expect(walkNorth(physics)).toBeCloseTo(2, 2);
    physics.setPlayerPosition(0, 0, -2);
    physics.setAgentBody(agent, 0, 0, true);
    physics.removeAgentBody(agent);
    physics.stepAgents();
    expect(walkNorth(physics)).toBeCloseTo(2, 2);
  });

  it('the next move meets a capsule where it went this frame, however far that was', async () => {
    const physics = await createPhysics();
    const agent = physics.addAgentBody();
    physics.setAgentBody(agent, 15, 10, true);
    physics.stepAgents();
    physics.setPlayerPosition(0, 0, 0);
    physics.setAgentBody(agent, 0, 0.75, true);
    physics.stepAgents();
    const met = physics.movePlayer(new THREE.Vector3(0, 0, 0.5));
    expect(met.z).toBeLessThanOrEqual(0.06);
    expect(met.z).toBeGreaterThan(-0.01);
    expect(Math.abs(met.x)).toBeLessThan(0.01);
    physics.setPlayerPosition(0, 0, 0);
    physics.setAgentBody(agent, 15, 10, true);
    physics.stepAgents();
    expect(physics.movePlayer(new THREE.Vector3(0, 0, 0.5)).z).toBeCloseTo(0.5, 3);
  });

  it('the extra step leaves the player\'s controller alone, mid-jump too', async () => {
    const run = async (extraSteps: number) => {
      const physics = await createPhysics();
      const agent = physics.addAgentBody();
      const path: number[][] = [];
      for (let i = 0; i < 40; i++) {
        const y = i < 10 ? 0.08 : i < 20 ? -0.08 : 0;
        const p = physics.movePlayer(new THREE.Vector3(0.03, y, 0.08));
        for (let k = 0; k < extraSteps; k++) {
          physics.setAgentBody(agent, 5 + i * 0.1, 5, true);
          physics.stepAgents();
        }
        expect(physics.getPlayerPosition().toArray()).toEqual(p.toArray());
        path.push([...p.toArray(), Number(physics.isGrounded())]);
      }
      return path;
    };
    expect(await run(3)).toEqual(await run(0));
  });

  it('records every static box with its collider', async () => {
    const physics = await createPhysics();
    const before = physics.getStaticBoxes().length;
    const collider = physics.addStaticBox(1, 2, 3, 0.1, 0.2, 0.3);
    physics.addAgentBody();
    expect(physics.getStaticBoxes()).toHaveLength(before + 1);
    const record = physics.getStaticBoxes()[before];
    expect(record).toMatchObject({ x: 1, y: 2, z: 3, hx: 0.1, hy: 0.2, hz: 0.3 });
    expect(record.collider).toBe(collider);
  });
});

describe('People', () => {
  it('a ghost turns solid again only once clear of the player', () => {
    const { physics, at } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    const player: XZ = { x: 0, z: 0 };
    const npc = body('a', 0, 0.7, { fixed: true });
    // Placed clear of the player, then met.
    people.syncBodies([npc], { x: 0, z: -5 }, NOBODY);
    expect(people.isSolid('a')).toBe(true);
    const frame = (move: PlayerMoveSample | null) => {
      const ctx = people.beginFrame(DT, [npc], player, move);
      people.syncBodies([npc], player, NOBODY);
      return ctx;
    };
    for (let i = 1; i < frames(GHOST_AFTER_S); i++) {
      expect(frame(PUSH_NORTH).ghosts.has('a')).toBe(false);
      expect(at(0)!.solid).toBe(true);
    }
    expect(frame(PUSH_NORTH).ghosts.has('a')).toBe(true);
    expect(at(0)!.solid).toBe(false);
    expect(people.isSolid('a')).toBe(false);

    // Overlapping the player it stays off, long past the 2 s.
    player.z = 0.5;
    for (let i = 0; i < frames(GHOST_MIN_SECONDS + 3); i++) {
      expect(frame(null).ghosts.has('a')).toBe(true);
      expect(at(0)!.solid).toBe(false);
    }
    player.z = npc.z + GHOST_RELEASE_M - 0.01;
    frame(null);
    expect(at(0)!.solid).toBe(false);
    player.z = npc.z + GHOST_RELEASE_M;
    frame(null);
    expect(at(0)!.solid).toBe(true);
    expect(people.isSolid('a')).toBe(true);
    expect(frame(null).ghosts.has('a')).toBe(false);
  });

  it('a ghost clear of the player still stays off for 2 s', () => {
    const { physics } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    const npc = body('a', 0, 0.7, { fixed: true });
    people.syncBodies([npc], { x: 0, z: -5 }, NOBODY);
    const frame = (player: XZ, move: PlayerMoveSample | null) => {
      people.beginFrame(DT, [npc], player, move);
      people.syncBodies([npc], player, NOBODY);
      return people.isSolid('a');
    };
    for (let i = 0; i < frames(GHOST_AFTER_S); i++) frame({ x: 0, z: 0 }, PUSH_NORTH);
    for (let i = 1; i < frames(GHOST_MIN_SECONDS); i++) expect(frame({ x: 0, z: 5 }, null)).toBe(false);
    expect(frame({ x: 0, z: 5 }, null)).toBe(true);
  });

  it('a non-solid guard is never a blocker, and turns solid again only once clear', () => {
    const { physics } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    const guard = body('guard_0', 0, 0.7, { kind: 'guard' });
    const customer = body('a', 0.3, 0.6);
    const escort = new Set(['guard_0']);
    const player: XZ = { x: 0, z: 0 };
    people.syncBodies([guard, customer], { x: 0, z: -5 }, escort);
    const asides = new Set<string>();
    const ghosts = new Set<string>();
    for (let i = 0; i < frames(GHOST_AFTER_S + 0.5); i++) {
      const ctx = people.beginFrame(DT, [guard, customer], player, PUSH_NORTH);
      for (const id of ctx.stepAside.keys()) asides.add(id);
      for (const id of ctx.ghosts) ghosts.add(id);
      // He doesn't collide with the player, so he neither waits for nor gives way to them.
      expect(ctx.ghosts.has('guard_0')).toBe(true);
      people.syncBodies([guard, customer], player, escort);
      expect(people.isSolid('guard_0')).toBe(false);
    }
    expect([...asides]).toEqual(['a']);
    expect(ghosts.has('a')).toBe(true);

    // The escort is over with the player inside his capsule.
    const after = () => {
      people.beginFrame(DT, [guard, customer], player, null);
      people.syncBodies([guard, customer], player, NOBODY);
      return people.isSolid('guard_0');
    };
    player.z = 0.4;
    for (let i = 0; i < frames(5); i++) expect(after()).toBe(false);
    player.z = guard.z - GHOST_RELEASE_M;
    expect(after()).toBe(true);
    player.z = 0.04;
    expect(after()).toBe(true); // solid from then on, touching or not
    player.z = 0.1;
    expect(after()).toBe(false); // but never overlapping the player
  });

  it('gives each id one capsule and switches off one that is missing', () => {
    const { physics, at } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    const far: XZ = { x: 20, z: 20 };
    people.syncBodies([body('a', 1, 2), body('b', 3, 4)], far, NOBODY);
    people.syncBodies([body('b', 3, 5)], far, NOBODY);
    expect(at(0)).toEqual({ x: 1, z: 2, solid: false });
    expect(at(1)).toEqual({ x: 3, z: 5, solid: true });
    expect([people.isSolid('a'), people.isSolid('b'), people.isSolid('nobody')]).toEqual([false, true, false]);
    // It comes back on the player: off until clear.
    people.syncBodies([body('a', 1, 2), body('b', 3, 5)], { x: 1, z: 2.5 }, NOBODY);
    expect(people.isSolid('a')).toBe(false);
    people.syncBodies([body('a', 1, 2), body('b', 3, 5)], far, NOBODY);
    expect(people.isSolid('a')).toBe(true);
    expect(physics.addAgentBody).toHaveBeenCalledTimes(2);
    expect(physics.stepAgents).toHaveBeenCalledTimes(4);
  });

  const door: Chokepoint = { id: 'door', x: 10, z: 0 };
  /** Two walkers meeting at the door, and a player pushing against a third body. */
  const crowded = () => [
    body('in', 10, 0, { heading: { x: 0, z: 1 } }),
    body('out', 10, 1.5, { heading: { x: 0, z: -1 } }),
    body('wall', 0, 0.7),
  ];

  it('beginFrame with dt 0 advances no clock', () => {
    const { physics } = stubPhysics();
    const people = new People(physics, openFloor(), [door]);
    const bodies = crowded();
    const player: XZ = { x: 0, z: 0 };
    for (let i = 0; i < 300; i++) {
      const ctx = people.beginFrame(0, bodies, player, PUSH_NORTH);
      expect([...ctx.waiting]).toEqual(['out']);
      expect(ctx.stepAside.size + ctx.ghosts.size).toBe(0);
    }
    // The clocks start from nothing.
    for (let i = 1; i <= frames(TURN_MAX_WAIT_S); i++) {
      const ctx = people.beginFrame(DT, bodies, player, PUSH_NORTH);
      expect(ctx.waiting.has('out')).toBe(true);
      expect(ctx.stepAside.has('wall')).toBe(i === frames(STEP_ASIDE_AFTER_S));
      expect(ctx.ghosts.has('wall')).toBe(i === frames(GHOST_AFTER_S));
    }
    expect(people.beginFrame(DT, bodies, player, PUSH_NORTH).waiting.size).toBe(0);
  });

  it('beginFrame shares this frame\'s grid, floor, points and player', () => {
    const { physics } = stubPhysics();
    const floor = openFloor();
    const people = new People(physics, floor, [door]);
    const a = body('a', 1, 1);
    expect(people.beginFrame(DT, [body('b', 1, 1)], { x: 0, z: 0 }, null).grid.near(1, 1, 0.5)).toHaveLength(1);
    const ctx = people.beginFrame(DT, [a], { x: 3, z: 4 }, null);
    expect(ctx.grid.near(1, 1, 0.5)).toEqual([a]);
    expect(ctx.floor).toBe(floor);
    expect(ctx.chokepoints).toEqual([door]);
    expect(ctx.player).toEqual({ x: 3, z: 4 });
  });

  it('customers in a pursuing guard\'s way step aside, along with the player\'s blockers', () => {
    const { physics } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    const bodies = [
      body('guard_0', 10, 0, { kind: 'guard', pursuing: true, heading: { x: 0, z: 1 } }),
      body('ahead', 10.2, 1.5),
      body('wall', 0, 0.7),
    ];
    let both = 0;
    for (let i = 0; i < frames(GHOST_AFTER_S); i++) {
      const { stepAside } = people.beginFrame(DT, bodies, { x: 0, z: 0 }, PUSH_NORTH);
      expect(stepAside.get('ahead')).toEqual({ x: 1, z: 0 });
      if (stepAside.has('wall')) both++;
    }
    expect(both).toBe(1);
    expect(people.beginFrame(DT, [bodies[2]], { x: 0, z: 0 }, null).stepAside.size).toBe(0);
  });

  it('reset clears the turns, the block clock and the ghosts, but never puts a body on the player', () => {
    const { physics } = stubPhysics();
    const people = new People(physics, openFloor(), [door]);
    const bodies = crowded();
    const player: XZ = { x: 0, z: 0 };
    people.syncBodies(bodies, { x: 0, z: -5 }, NOBODY);
    const frame = () => {
      const ctx = people.beginFrame(DT, bodies, player, PUSH_NORTH);
      people.syncBodies(bodies, player, NOBODY);
      return ctx;
    };
    for (let i = 0; i <= frames(GHOST_AFTER_S); i++) frame();
    expect(frame().ghosts.has('wall')).toBe(true);
    expect(frame().waiting.size).toBe(0); // its 3 s are up
    people.reset();
    expect([...people.beginFrame(DT, bodies, player, null).waiting]).toEqual(['out']);
    people.syncBodies(bodies, player, NOBODY);
    expect(people.isSolid('wall')).toBe(false); // still 0.7 m from the player
    people.reset();
    people.syncBodies(bodies, { x: 0, z: -5 }, NOBODY);
    expect(people.isSolid('wall')).toBe(true); // no 2 s to serve
    // The block clock starts again.
    for (let i = 1; i < frames(GHOST_AFTER_S); i++) expect(frame().ghosts.has('wall')).toBe(false);
    expect(frame().ghosts.has('wall')).toBe(true);
  });

  it('dispose removes every capsule', () => {
    const { physics, bodies } = stubPhysics();
    const people = new People(physics, openFloor(), []);
    people.syncBodies([body('a', 1, 2), body('b', 3, 4)], { x: 9, z: 9 }, NOBODY);
    people.dispose();
    expect(physics.removeAgentBody.mock.calls.map(([agent]) => agent)).toEqual(bodies);
    expect(people.isSolid('a')).toBe(false);
    people.dispose();
    expect(physics.removeAgentBody).toHaveBeenCalledTimes(2);
  });
});

describe('the player against real capsules', () => {
  /** Walks the player North for `seconds` through `People`, as the frame loop does. */
  async function pushNorth(bodies: CrowdBody[], start: XZ, seconds: number) {
    const physics = await createPhysics();
    const people = new People(physics, openFloor(), []);
    physics.setPlayerPosition(start.x, 0, start.z);
    people.syncBodies(bodies, { x: start.x, z: -9 }, NOBODY);
    const step = 4.8 * DT;
    const path: XZ[] = [];
    let move: PlayerMoveSample | null = null;
    let asideAt = -1;
    let ghostAt = -1;
    for (let i = 1; i <= frames(seconds); i++) {
      const before = physics.getPlayerPosition();
      const ctx = people.beginFrame(DT, bodies, { x: before.x, z: before.z }, move);
      if (asideAt < 0 && ctx.stepAside.size > 0) asideAt = i * DT;
      if (ghostAt < 0 && ctx.ghosts.size > 0) ghostAt = i * DT;
      people.syncBodies(bodies, { x: before.x, z: before.z }, NOBODY);
      const after = physics.movePlayer(new THREE.Vector3(0, 0, step));
      move = { desired: { x: 0, z: step }, moved: { x: after.x - before.x, z: after.z - before.z } };
      path.push({ x: after.x, z: after.z });
    }
    return { path, asideAt, ghostAt, people };
  }

  it.each([0.7, 1.0, 1.26, 1.35])('two standing bodies %f m apart stop the player, who is through by 3 s', async (gap) => {
    const bodies = [body('a', -gap / 2, 0), body('b', gap / 2, 0)];
    const { path, asideAt, ghostAt, people } = await pushNorth(bodies, { x: 0, z: -1 }, GHOST_AFTER_S + 1);
    // Held in front of them: about 0.70 m from each centre.
    const held = path[frames(2)];
    expect(held.z).toBeLessThan(0);
    for (const b of bodies) expect(Math.hypot(held.x - b.x, held.z - b.z)).toBeCloseTo(CONTACT_M, 1);
    // They were met within the first 0.3 s.
    expect(asideAt).toBeGreaterThan(STEP_ASIDE_AFTER_S);
    expect(asideAt).toBeLessThan(STEP_ASIDE_AFTER_S + 0.3);
    expect(ghostAt).toBeGreaterThan(GHOST_AFTER_S);
    expect(ghostAt).toBeLessThan(GHOST_AFTER_S + 0.3);
    expect(path[path.length - 1].z).toBeGreaterThan(1.5);
    expect(people.isSolid('a')).toBe(false);
  });

  it('two standing bodies 1.5 m apart let the player pass', async () => {
    const { path, ghostAt } = await pushNorth([body('a', -0.75, 0), body('b', 0.75, 0)], { x: 0, z: -1 }, 1);
    expect(path[path.length - 1].z).toBeGreaterThan(3);
    expect(ghostAt).toBe(-1);
  });

  const DIRECTIONS = Array.from({ length: 8 }, (_, i): XZ =>
    ({ x: Math.cos((i * Math.PI) / 4), z: Math.sin((i * Math.PI) / 4) }));
  const at = (id: string, from: XZ, dir: XZ, distance: number) =>
    body(id, from.x + dir.x * distance, from.z + dir.z * distance);
  /** One frame: a sync, then one step of the player. Returns how far they went beyond the step they asked for. */
  const frame = (physics: PhysicsWorld, people: People, bodies: CrowdBody[], dir: XZ, step = 0.24): number => {
    const before = physics.getPlayerPosition();
    people.beginFrame(DT, bodies, { x: before.x, z: before.z }, null);
    people.syncBodies(bodies, { x: before.x, z: before.z }, NOBODY);
    const after = physics.movePlayer(new THREE.Vector3(dir.x * step, 0, dir.z * step));
    return Math.hypot(after.x - before.x, after.z - before.z) - step;
  };

  it.each([
    { name: 'new', first: false, gone: false },
    { name: 'returning', first: true, gone: true },
    { name: 'snapping across the room', first: true, gone: false },
  ])('a $name body never throws the player', async ({ first, gone }) => {
    const spot: XZ = { x: 5, z: 5 };
    let solid = 0;
    for (const distance of [0.8, 0.801, 0.75, 0.7, 0.4]) {
      for (const side of DIRECTIONS) {
        const physics = await createPhysics();
        const people = new People(physics, openFloor(), []);
        for (const dir of DIRECTIONS) {
          physics.setPlayerPosition(spot.x, 0, spot.z);
          const id = first ? 'a' : `a${dir.x},${dir.z}`;
          if (first) people.syncBodies([body(id, -8, -5)], spot, NOBODY);
          if (gone) people.syncBodies([], spot, NOBODY);
          expect(frame(physics, people, [at(id, spot, side, distance)], dir)).toBeLessThan(0.01);
          expect(physics.getPlayerPosition().y).toBeCloseTo(0, 3);
          expect(people.isSolid(id)).toBe(distance >= GHOST_RELEASE_M);
          if (people.isSolid(id)) solid++;
        }
        people.dispose();
      }
    }
    expect(solid).toBeGreaterThan(0);
  });

  it('a body that snaps next to the player stays off until clear; one that walks there stays solid', () => {
    const player: XZ = { x: 0, z: 0 };
    const sync = (dt: number, fromZ: number, toZ: number) => {
      const people = new People(stubPhysics().physics, openFloor(), []);
      people.syncBodies([body('a', 0, fromZ)], player, NOBODY);
      expect(people.isSolid('a')).toBe(true);
      people.beginFrame(dt, [body('a', 0, fromZ)], player, null);
      people.syncBodies([body('a', 0, toZ)], player, NOBODY);
      return people;
    };
    // A chasing guard's step on a normal and on the slowest frame, and a customer's.
    expect(sync(1 / 60, 0.8, 0.7).isSolid('a')).toBe(true);
    expect(sync(0.1, 1.3, 0.7).isSolid('a')).toBe(true);
    expect(sync(1 / 60, 0.82, 0.79).isSolid('a')).toBe(true);
    // The same 0.6 m in a fast frame, and any move while time stands still, is a snap.
    const snapped = sync(1 / 60, 1.3, 0.7);
    expect(snapped.isSolid('a')).toBe(false);
    expect(sync(0, 1.3, 0.7).isSolid('a')).toBe(false);
    // Standing there doesn't make it solid; the player leaving does.
    for (let i = 0; i < 100; i++) snapped.syncBodies([body('a', 0, 0.7)], player, NOBODY);
    expect(snapped.isSolid('a')).toBe(false);
    snapped.syncBodies([body('a', 0, 0.7)], { x: 0, z: -0.1 }, NOBODY);
    expect(snapped.isSolid('a')).toBe(true);
    // A snap that ends clear of the player is no matter.
    expect(sync(1 / 60, 9, 0.8).isSolid('a')).toBe(true);
  });

  it('in Pause a customer walks on solid while every clock stands still', () => {
    const player: XZ = { x: 0, z: 0 };
    const people = new People(stubPhysics().physics, openFloor(), []);
    const at = (z: number) => [body('a', 0, z)];
    people.syncBodies(at(1.2), player, NOBODY);
    for (let i = 1; i <= 6; i++) {
      people.beginFrame(0, at(1.2 - (i - 1) * 0.08), player, null, DT);
      people.syncBodies(at(1.2 - i * 0.08), player, NOBODY);
      expect(people.isSolid('a'), `step ${i}`).toBe(true);
    }
    // Pushing at it for longer than it takes to make a ghost.
    const push: PlayerMoveSample = { desired: { x: 0, z: 0.2 }, moved: { x: 0, z: 0 } };
    for (let i = 0; i < frames(GHOST_AFTER_S + 1); i++) {
      const ctx = people.beginFrame(0, at(0.72), player, push, DT);
      expect(ctx.stepAside.size + ctx.ghosts.size).toBe(0);
      people.syncBodies(at(0.72), player, NOBODY);
    }
    expect(people.isSolid('a')).toBe(true);
    // A jump across the room is still a snap.
    people.syncBodies(at(9), player, NOBODY);
    people.beginFrame(0, at(9), player, null, DT);
    people.syncBodies(at(0.7), player, NOBODY);
    expect(people.isSolid('a')).toBe(false);
  });

  it.each([1.6, 6])('a body walking %f m/s past or into the player never carries them along', async (speed) => {
    for (const offset of [0, 0.3, 0.6]) {
      for (const dir of DIRECTIONS) {
        const physics = await createPhysics();
        const people = new People(physics, openFloor(), []);
        physics.setPlayerPosition(0, 0, 0);
        for (let i = 0; i < (4 / speed) * 60; i++) {
          const walker = body('a', offset, -2 + (speed * i) / 60);
          expect(frame(physics, people, [walker], { x: dir.x * (i % 2 ? 1 : -1), z: dir.z * (i % 2 ? 1 : -1) }, 0.02))
            .toBeLessThan(0.01);
        }
        const { x, y, z } = physics.getPlayerPosition();
        expect(Math.hypot(x, z)).toBeLessThan(0.5);
        expect(y).toBeCloseTo(0, 3);
        people.dispose();
      }
    }
  });

  it.each([0, 0.2, 0.4, 0.6])('a player put %f m from a solid body can walk off any way', async (overlap) => {
    for (const dir of DIRECTIONS) {
      const physics = await createPhysics();
      const people = new People(physics, openFloor(), []);
      const stander = [body('a', 0, overlap)];
      people.syncBodies(stander, { x: 5, z: 5 }, NOBODY);
      expect(people.isSolid('a')).toBe(true);
      physics.setPlayerPosition(0, 0, 0);
      for (let i = 0; i < 20; i++) frame(physics, people, stander, dir);
      const { x, z } = physics.getPlayerPosition();
      expect(Math.hypot(x, z), `${dir.x},${dir.z}`).toBeGreaterThan(3);
      expect(people.isSolid('a')).toBe(true);
    }
  });
});

describe('customers in the real arcade', () => {
  const nodes = createCustomerNavigationGraph();
  const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

  /** The arcade with its colliders and doors live, 30 customers, and the frame as main.ts runs it. */
  async function openArcade(seed: number) {
    const mockDoc = createMock2dDocument();
    const { world, staticBoxes, populated } = await buildArcade();
    const { physics, setDoorCollider } = await realPhysics(staticBoxes);
    worlds.push(physics);
    const built = (world as unknown as { physics: { getStaticBoxes(): unknown } }).physics;
    Object.assign(world, {
      physics: {
        getStaticBoxes: built.getStaticBoxes,
        setColliderEnabled: (collider: { id: number }, on: boolean) => setDoorCollider({ collider }, on),
        getPlayerPosition: () => physics.getPlayerPosition(),
        addAgentBody: () => physics.addAgentBody(),
        setAgentBody: (...args: Parameters<PhysicsWorld['setAgentBody']>) => physics.setAgentBody(...args),
        removeAgentBody: (agent: AgentBody) => physics.removeAgentBody(agent),
        stepAgents: () => physics.stepAgents(),
      },
    });
    const { cabinetAnchors, casinoSeatSpots, barSeatSpots } = populated as unknown as {
      cabinetAnchors: CabinetAnchor[]; casinoSeatSpots: CasinoSeatSpot[]; barSeatSpots: CasinoSeatSpot[];
    };
    const rng = vi.fn(seeded(seed));
    const customers = await NpcManager.create(
      new THREE.Scene(), new AssetRegistry(), nodes, cabinetAnchors, null, rng);
    mockDoc.restore();
    const restroom: NpcRestroomContext = {
      occupancy: new StallOccupancy(),
      canCloseStall: () => true,
      setStallDoor: (id, open, locked) => world.setStallDoorState(id, open, locked),
      isStallDoorOpen: (id) => world.isDoorOpen(id),
      stallDoorCenter: (id) => world.getStallDoorCenter(id),
    };
    const casino = { occupancy: new SeatOccupancy(), spots: [...casinoSeatSpots, ...barSeatSpots, ...CASINO_COUCH_SEATS] };
    const people = world.createPeople();
    physics.setPlayerPosition(0, 0, -21); // out of the way
    /** One frame; the player then tries to walk by `step`. */
    let move: PlayerMoveSample | null = null;
    const tick = (step: XZ | null = null, staff: readonly CrowdBody[] = []) => {
      const at = physics.getPlayerPosition();
      world.updateOuterDoorTraffic(customers.getAgents(), at, staff, DT);
      const ctx = people.beginFrame(DT, [...customers.getBodies(), ...staff], at, move);
      customers.update(DT, null, restroom, casino, ctx);
      const bodies = customers.getBodies();
      people.syncBodies([...bodies, ...staff], at, NOBODY);
      move = null;
      if (step) {
        const to = physics.movePlayer(new THREE.Vector3(step.x, 0, step.z));
        move = { desired: step, moved: { x: to.x - at.x, z: to.z - at.z } };
      }
      return { ctx, bodies };
    };
    return {
      world, physics, people, customers, casino, rng, tick,
      close: () => {
        people.dispose();
        customers.dispose();
      },
    };
  }

  /** What `getStaticFloor` is made of. */
  function solidBoxes(world: ArcadeWorld): StaticBoxRecord[] {
    const { physics, doors } = world as unknown as {
      physics: { getStaticBoxes(): StaticBoxRecord[] }; doors: Map<string, { collider: unknown }>;
    };
    const leaves = new Set([...doors.values()].map((door) => door.collider));
    return physics.getStaticBoxes().filter((b) =>
      !leaves.has(b.collider) && b.y + b.hy > BODY_MIN_Y && b.y - b.hy < BODY_MAX_Y);
  }

  /** Two customers walking the given legs; the rest stand idle outside the arcade. */
  function stage(customers: NpcManager, legs: readonly (readonly [XZ, XZ])[]): void {
    (customers.getAgents() as NpcAgentState[]).forEach((npc, i) => {
      const leg = legs[i];
      Object.assign(npc, { path: [], targetSlotId: null, targetMachineId: null, targetStallId: null, targetSeatId: null });
      Object.assign(npc, leg
        ? { activity: 'roaming', x: leg[0].x, z: leg[0].z, targetX: leg[1].x, targetZ: leg[1].z }
        : { activity: 'lounging', stateTimer: Infinity, x: 100 + i * 5, z: 100 });
    });
    customers.resetSteering();
  }

  it('customers walking opposite ways down the hall keep apart', async () => {
    const { customers, tick, close } = await openArcade(1);
    stage(customers, [[nodes[14], nodes[15]], [nodes[15], nodes[14]]]);
    let closest = Infinity;
    let passed = false;
    for (let i = 0; i < frames(5); i++) {
      const [a, b] = tick().bodies;
      closest = Math.min(closest, gap(a, b));
      if (passed || a.x < b.x) continue;
      passed = true;
      // Each on its own right: +Z going +X, -Z going -X.
      expect(a.z - nodes[14].z).toBeGreaterThanOrEqual(0.25);
      expect(b.z - nodes[14].z).toBeLessThanOrEqual(-0.25);
    }
    expect(passed).toBe(true);
    expect(closest).toBeGreaterThanOrEqual(0.6);
    close();
  });

  it('customers take the West restroom door in turn', async () => {
    const { customers, tick, close } = await openArcade(1);
    const door = { x: -31, z: -10.5 };
    const [inside, outside] = [{ x: -33, z: -10.5 }, { x: -29, z: -10.5 }];
    stage(customers, [[inside, nodes[26]], [outside, nodes[37]]]);
    const through = [false, false];
    let waited = 0;
    for (let i = 0; i < frames(8); i++) {
      const { ctx, bodies } = tick();
      const near = bodies.slice(0, 2).map((b) => gap(b, door) <= CHOKE_RADIUS_M);
      expect(near[0] && near[1], `${i * DT} s`).toBe(false);
      near.forEach((n, k) => { through[k] ||= n; });
      if (ctx.waiting.size > 0) waited += DT;
    }
    expect(through).toEqual([true, true]);
    expect(waited).toBeGreaterThan(0);
    expect(waited).toBeLessThan(TURN_MAX_WAIT_S);
    close();
  });

  // The player opened a table or a minigame mid-chase: the guards stand still, the customers don't.
  it.each([
    { where: 'the hall', guard: { x: -6, z: 16.6 }, goal: { x: -6, z: 30 }, from: nodes[14], to: nodes[15], seconds: 9 },
    { where: 'a doorway', guard: { x: -31, z: -10.5 }, goal: { x: -20, z: -10.5 }, from: { x: -33, z: -10.5 }, to: nodes[26],
      seconds: 7 },
  ])('a paused chase in $where holds nobody', async ({ guard, goal, from, to, seconds }) => {
    const { customers, tick, close } = await openArcade(1);
    const guards = await SecurityGuardManager.create(new THREE.Scene(), new AssetRegistry(), createGuardNavigationGraph(),
      new InteractableManager(), vi.fn(), undefined, undefined, () => 0);
    Object.assign(guards.getAgents()[0], { ...guard, mode: 'pursuing', path: [], pathGoal: null, lastKnownPlayerPos: goal });
    stage(customers, [[from, to]]);
    const [chaser] = guards.getBodies(true);
    expect(chaser).toMatchObject({ pursuing: true, fixed: false });
    expect(chaser.heading).not.toBeNull();
    const [frozen] = guards.getBodies(false);
    expect(frozen).toEqual({ ...chaser, pursuing: false, heading: null });
    let arrived = Infinity;
    for (let i = 0; i < frames(20) && arrived === Infinity; i++) {
      const { ctx } = tick(null, [frozen]);
      expect(ctx.stepAside.size).toBe(0);
      if (gap(customers.getAgents()[0], to) < 0.2) arrived = i * DT;
    }
    expect(arrived).toBeLessThan(seconds);
    guards.dispose();
    close();
  });

  /**
   * As long as a walker may be held in one place: a turn at a doorway, the player in the way, and a
   * step aside for the player, one after the other.
   */
  const LONGEST_HOLD_S = TURN_MAX_WAIT_S + PLAYER_WAIT_GIVE_UP_S + STEP_ASIDE_HOLD_S;

  it.each([1, 7, 42])('four busy minutes with 30 customers: nobody gets stuck, seed %i', async (seed) => {
    const { world, physics, customers, casino, rng, tick, close } = await openArcade(seed);
    const floor = world.getStaticFloor();
    const solids = solidBoxes(world);
    // Where the walks cross; he stands at each for 25 s, then walks straight on to the next.
    const stops = [nodes[3], nodes[5], nodes[9], nodes[10], nodes[23], nodes[10], nodes[9], nodes[8]];
    physics.setPlayerPosition(stops[0].x, 0, stops[0].z);
    let stop = 0;
    let stood = 0;
    let walking = 0;
    let longestWalk = 0;
    const since = new Map<string, { x: number; z: number; seconds: number }>();
    const longest = { seconds: 0, id: '', x: 0, z: 0 };
    const seen = new Set<string>();
    const plans = () => customers.getAgents().map((npc) => {
      const goal = npc.path[npc.path.length - 1] ?? { x: npc.targetX, z: npc.targetZ };
      return `${npc.activity} ${npc.targetX} ${npc.targetZ} ${goal.x} ${goal.z}`;
    }).join();
    let plan = plans();
    for (let i = 0; i < frames(240); i++) {
      const at = physics.getPlayerPosition();
      const left = gap(at, stops[stop]);
      let step: XZ | null = null;
      if (left > 0.3) {
        walking += DT;
        longestWalk = Math.max(longestWalk, walking);
        step = { x: ((stops[stop].x - at.x) / left) * 4.8 * DT, z: ((stops[stop].z - at.z) / left) * 4.8 * DT };
      } else {
        walking = 0;
        stood += DT;
        if (stood >= 25 && stop < stops.length - 1) {
          stood = 0;
          stop++;
        }
      }
      const draws = rng.mock.calls.length;
      const { bodies } = tick(step);
      const agents = customers.getAgents();
      const before = plan;
      plan = plans();
      // Holding and steering draw nothing: only a new plan does.
      if (plan === before) expect(rng.mock.calls.length).toBe(draws);

      bodies.forEach((b, k) => {
        const npc = agents[k];
        const label = `${b.id} (${npc.activity}) at ${b.x.toFixed(2)}, ${b.z.toFixed(2)}, ${(i * DT).toFixed(2)} s`;
        seen.add(npc.activity);
        const offset = gap(b, npc);
        if (!(offset <= (b.fixed ? 0 : Math.max(MAX_STEER_OFFSET_M, STEP_ASIDE_M) + 1e-6))) {
          expect.fail(`${label}: ${offset} m off its route`);
        }
        // Clear of every wall and prop, except on the last step into a seat, which is one.
        const bySeat = casino.spots.some((spot) => gap(spot, b) < 1);
        // The grid is coarse: it only tells who is worth measuring.
        if (!b.fixed && !bySeat && floor.blockedDisc(b.x, b.z, 0.2)) {
          const clear = Math.min(...solids.map((s) =>
            Math.hypot(Math.max(0, Math.abs(b.x - s.x) - s.hx), Math.max(0, Math.abs(b.z - s.z) - s.hz))));
          if (clear < 0.15) expect.fail(`${label}: ${clear} m from something solid`);
        }

        const last = since.get(b.id);
        if (!last || !b.heading || gap(last, b) > 0.5) {
          since.set(b.id, { x: b.x, z: b.z, seconds: 0 });
        } else if ((last.seconds += DT) > longest.seconds) {
          Object.assign(longest, { seconds: last.seconds, id: b.id, x: b.x, z: b.z });
        }
      });
      for (const claim of ['targetSlotId', 'targetStallId', 'targetSeatId'] as const) {
        const held = agents.map((npc) => npc[claim]).filter((id) => id !== null);
        if (new Set(held).size !== held.length) expect.fail(`two customers share a ${claim} at ${i * DT} s`);
      }
    }
    expect(longest.seconds, `${longest.id} at ${longest.x}, ${longest.z}`).toBeLessThan(LONGEST_HOLD_S);
    expect(longest.seconds).toBeGreaterThan(1); // the player was in somebody's way
    // The walks between stops take up to 2.3 s; anybody in the player's way is out of it by 3 s.
    expect(stop).toBe(stops.length - 1);
    expect(longestWalk).toBeLessThan(2.3 + GHOST_AFTER_S + 1);
    expect([...seen].sort()).toEqual(['gambling', 'lounging', 'playing_machine', 'roaming', 'using_stall']);
    close();
  }, 120_000);
});
