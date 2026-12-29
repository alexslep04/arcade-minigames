import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CROWD_BODY_HALF_HEIGHT_M, CROWD_BODY_RADIUS_M, type StaticBoxLike } from './crowd';
import { SLAB_BOTTOM_Y, STAIRS, type StairSpec } from './floors';
import { addMiddleSlab } from './middleSlab';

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
/** The steepest a stair may be, in metres down for each along: ground that rises faster is a wall, and that falls faster an edge. */
const STEEPEST = 1;
/** The most the ground may be over his feet beside that. */
const GROUND_SLACK_M = 0.05;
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
  /** The middle floor's slab, by handle. */
  private readonly slabHandles = new Set<number>();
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
  ): RAPIER.Collider {
    const colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(
      cx,
      cy,
      cz,
    );
    const collider = this.world.createCollider(colliderDesc);
    if (cy + hy <= 0 && cy + hy > SLAB_BOTTOM_Y) this.slabHandles.add(collider.handle);
    this.staticBoxes.push({ x: cx, y: cy, z: cz, hx, hy, hz, collider });
    return collider;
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

    const { x, z, ground } = this.stepOverGround(current, here, corrected);
    const walking = moveY === 0 && current.y <= here + (PLAYER_CENTER_Y + WALK_M);
    const fall = current.y - PLAYER_CENTER_Y - ground;
    let y = Math.max(ground + PLAYER_CENTER_Y, current.y + (moveY === 0 ? 0 : corrected.y));
    if (walking && fall <= STEEPEST * Math.hypot(x - current.x, z - current.z) + WALK_M) y = ground + PLAYER_CENTER_Y;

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
    return this.ground(x, z, this.playerBody.translation().y - PLAYER_CENTER_Y + STEEPEST * reach);
  }

  /** Where the move takes him and the ground there. Ground that rises like no stair, the side of one say, stops him; he slides along it. */
  private stepOverGround(
    from: { x: number; y: number; z: number }, here: number, move: { x: number; z: number },
  ): { x: number; z: number; ground: number } {
    const top = Math.max(here, from.y - PLAYER_CENTER_Y) + GROUND_SLACK_M;
    for (const [dx, dz] of [[move.x, move.z], [move.x, 0], [0, move.z]]) {
      const reach = Math.hypot(dx, dz);
      const ground = this.groundAt(from.x + dx, from.z + dz, reach);
      if (ground <= top + STEEPEST * reach) return { x: from.x + dx, z: from.z + dz, ground };
    }
    return { x: from.x, z: from.z, ground: here };
  }

  /**
   * On a flight near its head the slab beside it is no obstacle: the ground carries him over its
   * edge. With his feet on the middle floor or farther down it is solid, a floor and a ceiling.
   */
  private computeMovement(x: number, y: number, z: number): void {
    const feet = this.playerBody.translation().y - PLAYER_CENTER_Y;
    const inSlab = feet < -ON_GROUND_M && feet + STEEPEST * Math.hypot(x, z) > SLAB_BOTTOM_Y;
    this.controller.computeColliderMovement(this.playerCollider, { x, y, z }, undefined, undefined,
      inSlab ? (other) => !this.slabHandles.has(other.handle) : undefined);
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
