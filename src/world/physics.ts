import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CROWD_BODY_HALF_HEIGHT_M, CROWD_BODY_RADIUS_M, type StaticBoxLike } from './crowd';
import { SLAB_BOTTOM_Y, STAIRS, STEEPEST_FLIGHT, type FloorRect, type StairSpec } from './floors';
import { SLAB_TOP_Y, addMiddleSlab } from './middleSlab';

export const PLAYER_RADIUS_M = 0.35;
const PLAYER_HALF_HEIGHT = 0.55;
const PLAYER_CENTER_Y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS_M;
/** A rise or fall that got no farther than this hangs. */
const HUNG_MAX_M = 1e-5;
const HUNG_NUDGE_M = 1e-3;
/** A rise that got less of its way than this, against a face pointing at least this far down, met a ceiling. */
const CEILING_MAX_RISE_SHARE = 0.1;
const CEILING_NORMAL_Y = -0.7;
/** Feet this little over the ground stand on it. */
const ON_GROUND_M = 0.001;
/** Near enough to the ground to walk, not fall. */
const WALK_M = 0.005;
/** The most the ground may be over his feet beside what the steepest flight rises there: more is a wall. */
const GROUND_SLACK_M = 0.05;
/** His body for the slab beside a stair: his capsule and nearly all of the controller's skin of 0.05 m. */
const SLAB_CLEARANCE_M = PLAYER_RADIUS_M + 0.04;
/** This close to a slab's edge the ground is what leads up to it. */
const SLAB_EDGE_M = 1e-3;
const AGENT_CENTER_Y = CROWD_BODY_HALF_HEIGHT_M + CROWD_BODY_RADIUS_M;

let rapierInitPromise: Promise<void> | null = null;

function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

/** A static box and the collider made from it. */
export interface StaticBoxRecord extends StaticBoxLike {
  collider: RAPIER.Collider;
}

/** The capsule of one customer, guard or worker. */
export interface AgentBody {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
}

export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly staticBoxes: StaticBoxRecord[] = [];
  /** The people's colliders, by handle: none of them is a ceiling. */
  private readonly agentHandles = new Set<number>();
  private ceilingHit = false;
  /** The pieces of the middle floor's slab, seen from above, by their colliders' handles. */
  private readonly slabs = new Map<number, FloorRect>();
  private ground: (x: number, z: number, y: number) => number = () => 0;

  private constructor(world: RAPIER.World, stairs: readonly StairSpec[]) {
    this.world = world;

    // The slab under the middle of the arcade, 40 m x 32 m. The rooms add the rest.
    addMiddleSlab(this, 0, 0, 20, 16, stairs);

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      0,
      PLAYER_CENTER_Y,
      -6.2,
    );
    this.playerBody = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.capsule(
      PLAYER_HALF_HEIGHT,
      PLAYER_RADIUS_M,
    );
    this.playerCollider = this.world.createCollider(
      colliderDesc,
      this.playerBody,
    );

    this.controller = this.world.createCharacterController(0.05);
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(false);
  }

  /** `stairs` go through its slab; `setGround` tells it what he walks on. */
  static async create(stairs: readonly StairSpec[] = STAIRS): Promise<PhysicsWorld> {
    await ensureRapierInitialized();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    return new PhysicsWorld(world, stairs);
  }

  /**
   * The ground: `ground(x, z, y)` is the lowest his feet may be there, with `y` the highest he
   * could be standing at. It needs no collider under it, on a stair or on a floor.
   */
  setGround(ground: (x: number, z: number, y: number) => number): void {
    this.ground = ground;
  }

  addStaticBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    /** A piece of the middle floor's slab: see `addMiddleSlab`. */
    slab = false,
  ): RAPIER.Collider {
    const colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(
      cx,
      cy,
      cz,
    );
    const collider = this.world.createCollider(colliderDesc);
    if (slab) this.slabs.set(collider.handle, { minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz });
    this.staticBoxes.push({ x: cx, y: cy, z: cz, hx, hy, hz, collider });
    return collider;
  }

  /** A moving solid, deliberately outside the baked floor grids. */
  movingBox(hx: number, hy: number, hz: number): (at: THREE.Vector3) => void {
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz));
    return at => collider.setTranslation(at);
  }

  /** Every static box so far, door leaves and the slab included. */
  getStaticBoxes(): readonly StaticBoxRecord[] {
    return this.staticBoxes;
  }

  /** A person's capsule, off until `setAgentBody` places it. */
  addAgentBody(): AgentBody {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, AGENT_CENTER_Y, 0),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(CROWD_BODY_HALF_HEIGHT_M, CROWD_BODY_RADIUS_M).setEnabled(false),
      body,
    );
    this.agentHandles.add(collider.handle);
    return { body, collider };
  }

  /**
   * Takes effect at the next `stepAgents`. Only a solid capsule stops the player. It is
   * placed there, not driven: the controller carries the player along with a capsule that
   * has a velocity, which a jump across the room would make enormous. `y` is the ground under it.
   */
  setAgentBody(agent: AgentBody, x: number, z: number, solid: boolean, y = 0): void {
    const position = { x, y: y + AGENT_CENTER_Y, z };
    agent.body.setTranslation(position, true);
    agent.body.setNextKinematicTranslation(position);
    agent.collider.setEnabled(solid);
  }

  removeAgentBody(agent: AgentBody): void {
    this.agentHandles.delete(agent.collider.handle);
    this.world.removeRigidBody(agent.body); // and its collider
  }

  /** Moves the capsules now, so the next `movePlayer` meets them where they are this frame. */
  stepAgents(): void {
    this.world.step();
  }

  setColliderEnabled(collider: RAPIER.Collider, enabled: boolean): void {
    collider.setEnabled(enabled);
  }

  /**
   * A step without a fall or rise (y 0) keeps him on the ground, up and down a stair as fast as on a
   * floor, and free of vertical depenetration jitter. Off an edge he stays up, no longer grounded.
   */
  movePlayer(desiredDelta: THREE.Vector3): THREE.Vector3 {
    const current = this.playerBody.translation();
    const here = this.groundAt(current.x, current.z);
    const moveY = desiredDelta.y;

    this.computeMovement(desiredDelta.x, moveY, desiredDelta.z);
    if (moveY !== 0) this.freeHungPlayer(desiredDelta.x, moveY, desiredDelta.z);

    const corrected = this.controller.computedMovement();
    // Asked after the retry: a hung rise it freed met no ceiling.
    this.ceilingHit = moveY > 0 && corrected.y < moveY * CEILING_MAX_RISE_SHARE && this.touchesOverhead();

    const walking = moveY === 0 && current.y <= here + (PLAYER_CENTER_Y + WALK_M);
    const heightAt = (x: number, z: number, ground: number): number => {
      const fall = current.y - PLAYER_CENTER_Y - ground;
      if (walking && fall <= STEEPEST_FLIGHT * Math.hypot(x - current.x, z - current.z) + WALK_M) return ground + PLAYER_CENTER_Y;
      return Math.max(ground + PLAYER_CENTER_Y, current.y + (moveY === 0 ? 0 : corrected.y));
    };
    let { x, z, ground } = this.stepOverGround(current, here, corrected);
    let y = heightAt(x, z, ground);
    const clear = this.clearOfSlab(current, x, z, y);
    if (clear) {
      ({ x, z } = clear);
      ground = this.groundAt(x, z);
      y = heightAt(x, z, ground);
    }

    this.playerBody.setNextKinematicTranslation({ x, y, z });
    this.world.step();

    const updated = this.playerBody.translation();
    return new THREE.Vector3(
      updated.x,
      updated.y - PLAYER_CENTER_Y,
      updated.z,
    );
  }

  /** The ground under or just over his feet at a point `reach` metres from him. */
  private groundAt(x: number, z: number, reach = 0): number {
    return this.ground(x, z, this.playerBody.translation().y - PLAYER_CENTER_Y + STEEPEST_FLIGHT * reach);
  }

  /** Where the move takes him and the ground there. Ground that rises like no stair, the side of one say, stops him; he slides along it. */
  private stepOverGround(
    from: { x: number; y: number; z: number }, here: number, move: { x: number; z: number },
  ): { x: number; z: number; ground: number } {
    const top = Math.max(here, from.y - PLAYER_CENTER_Y) + GROUND_SLACK_M;
    for (const [dx, dz] of [[move.x, move.z], [move.x, 0], [0, move.z]]) {
      const reach = Math.hypot(dx, dz);
      const ground = this.groundAt(from.x + dx, from.z + dz, reach);
      if (ground <= top + STEEPEST_FLIGHT * reach) return { x: from.x + dx, z: from.z + dz, ground };
    }
    return { x: from.x, z: from.z, ground: here };
  }

  /**
   * Where he goes instead of (x, z) if his body would be in the middle floor's slab beside a stair
   * there; null if it wouldn't. He keeps to his side of its edge, and slides along it. Only at the
   * head, where the flight leads up to the edge, may he be over it.
   */
  private clearOfSlab(from: { x: number; y: number; z: number }, x: number, z: number, y: number): { x: number; z: number } | null {
    // On his way up through its top counts too: he is no higher than where he comes from.
    const feet = Math.min(from.y, y) - PLAYER_CENTER_Y;
    if (feet >= -ON_GROUND_M || feet <= SLAB_BOTTOM_Y - 2 * PLAYER_CENTER_Y) return null;
    // How far his capsule, a line with a radius, is over or under the slab, and so how near its edge may be.
    const gap = Math.max(0, feet + PLAYER_RADIUS_M - SLAB_TOP_Y, SLAB_BOTTOM_Y - (feet + PLAYER_RADIUS_M + 2 * PLAYER_HALF_HEIGHT));
    if (gap >= SLAB_CLEARANCE_M) return null;
    const pieces = [...this.slabs.values()];
    const over = (p: { x: number; z: number }) => pieces.some((r) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ);
    // From on top of it or from under it, it is solid to him.
    if (over(from)) return null;
    const near = Math.sqrt(SLAB_CLEARANCE_M ** 2 - gap ** 2);
    const at = { x, z };
    // Out of one piece he may be in the next, at an inner corner of the opening.
    for (let pass = 0; pass < 2; pass++) {
      for (const slab of pieces) this.keepBeside(slab, from, at, near);
    }
    if (at.x === x && at.z === z) return null;
    return over(at) ? { x: from.x, z: from.z } : at;
  }

  /** Moves `at` back to `near` from the slab's edge on the side `from` is on, if it is nearer. */
  private keepBeside(slab: FloorRect, from: { x: number; z: number }, at: { x: number; z: number }, near: number): void {
    const edge = {
      x: Math.min(Math.max(at.x, slab.minX), slab.maxX),
      z: Math.min(Math.max(at.z, slab.minZ), slab.maxZ),
    };
    if (Math.hypot(at.x - edge.x, at.z - edge.z) >= near && (at.x !== edge.x || at.z !== edge.z)) return;
    // The side he is on is the one he is farthest out on.
    const [axis, line, out] = ([
      ['x', slab.minX, -1, slab.minX - from.x], ['x', slab.maxX, 1, from.x - slab.maxX],
      ['z', slab.minZ, -1, slab.minZ - from.z], ['z', slab.maxZ, 1, from.z - slab.maxZ],
    ] as const).reduce((best, side) => (side[3] > best[3] ? side : best));
    edge[axis] = line + out * SLAB_EDGE_M;
    if (this.groundAt(edge.x, edge.z) >= SLAB_TOP_Y) return; // the head
    at[axis] = line + out * near;
  }

  /**
   * On a flight near its head the slab is no obstacle to the controller, which would catch on its
   * edge: the ground carries him over it, and `clearOfSlab` keeps him out of it elsewhere. With his
   * feet on the middle floor or farther down it is solid, a floor and a ceiling.
   */
  private computeMovement(x: number, y: number, z: number): void {
    const feet = this.playerBody.translation().y - PLAYER_CENTER_Y;
    const inSlab = feet < -ON_GROUND_M && feet + STEEPEST_FLIGHT * Math.hypot(x, z) > SLAB_BOTTOM_Y;
    this.controller.computeColliderMovement(this.playerCollider, { x, y, z }, undefined, undefined,
      inSlab ? (other) => !this.slabs.has(other.handle) : undefined);
  }

  /**
   * Straight along the side of something round, a rise or fall can come out as no move at
   * all, frame after frame: the player would hang in the air beside a person. Asks again
   * from a hair farther out.
   */
  private freeHungPlayer(x: number, y: number, z: number): void {
    const moved = this.controller.computedMovement();
    if (Math.abs(moved.y) > HUNG_MAX_M || this.controller.computedGrounded()) return;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const normal = this.controller.computedCollision(i)?.normal1;
      const side = normal ? Math.hypot(normal.x, normal.z) : 0;
      if (!normal || side < 0.5) continue;
      this.computeMovement(x + (normal.x / side) * HUNG_NUDGE_M, y, z + (normal.z / side) * HUNG_NUDGE_M);
      return;
    }
  }

  /** Whether something solid overhead, not a person, is touched by the move just computed. */
  private touchesOverhead(): boolean {
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const hit = this.controller.computedCollision(i);
      if (hit?.collider && hit.normal1.y <= CEILING_NORMAL_Y && !this.agentHandles.has(hit.collider.handle)) return true;
    }
    return false;
  }

  /** Whether the last `movePlayer` was a rise that a ceiling stopped. */
  hitCeiling(): boolean {
    return this.ceilingHit;
  }

  isGrounded(): boolean {
    return (
      this.controller.computedGrounded() ||
      this.isOnGround(0.01)
    );
  }

  /** Whether his feet are on the ground itself, not on something that stands on it. */
  isOnGround(within = ON_GROUND_M): boolean {
    const { x, y, z } = this.playerBody.translation();
    return y - PLAYER_CENTER_Y <= this.groundAt(x, z) + within;
  }

  getPlayerPosition(): THREE.Vector3 {
    const pos = this.playerBody.translation();
    return new THREE.Vector3(pos.x, pos.y - PLAYER_CENTER_Y, pos.z);
  }

  setPlayerPosition(x: number, y: number, z: number): void {
    this.playerBody.setTranslation(
      { x, y: y + PLAYER_CENTER_Y, z },
      true,
    );
    this.playerBody.setNextKinematicTranslation({
      x,
      y: y + PLAYER_CENTER_Y,
      z,
    });
    this.world.step();
  }

  dispose(): void {
    this.world.removeCharacterController(this.controller);
    this.world.free();
  }
}
