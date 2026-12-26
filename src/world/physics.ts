import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CROWD_BODY_HALF_HEIGHT_M, CROWD_BODY_RADIUS_M, type StaticBoxLike } from './crowd';

export const PLAYER_RADIUS_M = 0.35;
const PLAYER_HALF_HEIGHT = 0.55;
const PLAYER_CENTER_Y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS_M;
/** A rise or fall that got no farther than this hangs. */
const HUNG_MAX_M = 1e-5;
const HUNG_NUDGE_M = 1e-3;
/** A rise that got less of its way than this, against a face pointing at least this far down, met a ceiling. */
const CEILING_MAX_RISE_SHARE = 0.1;
const CEILING_NORMAL_Y = -0.7;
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

  private constructor(world: RAPIER.World) {
    this.world = world;

    // Expanded ground plane box covering the 36m x 26m multi-room arcade floor with margin.
    // Top face sits at y = -0.05 (matching the 0.05m character controller skin offset)
    // so the player capsule bottom at y = 0.0 never penetrates the floor skin and
    // horizontal walking stays completely jitter-free.
    this.addStaticBox(0, -0.3, 0, 20, 0.25, 16);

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

  static async create(): Promise<PhysicsWorld> {
    await ensureRapierInitialized();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    return new PhysicsWorld(world);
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
    this.staticBoxes.push({ x: cx, y: cy, z: cz, hx, hy, hz, collider });
    return collider;
  }

  /** Every static box so far, door leaves and the floor included. */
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
   * has a velocity, which a jump across the room would make enormous.
   */
  setAgentBody(agent: AgentBody, x: number, z: number, solid: boolean): void {
    const position = { x, y: AGENT_CENTER_Y, z };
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

  movePlayer(desiredDelta: THREE.Vector3): THREE.Vector3 {
    // Keep strictly horizontal grounded movement free of vertical floor depenetration jitter
    const moveY =
      desiredDelta.y === 0 &&
      this.playerBody.translation().y <= PLAYER_CENTER_Y + 0.005
        ? 0
        : desiredDelta.y;

    this.controller.computeColliderMovement(this.playerCollider, {
      x: desiredDelta.x,
      y: moveY,
      z: desiredDelta.z,
    });
    if (moveY !== 0) this.freeHungPlayer(desiredDelta.x, moveY, desiredDelta.z);

    const corrected = this.controller.computedMovement();
    // Asked after the retry: a hung rise it freed met no ceiling.
    this.ceilingHit = moveY > 0 && corrected.y < moveY * CEILING_MAX_RISE_SHARE && this.touchesOverhead();
    const current = this.playerBody.translation();

    const nextX = current.x + corrected.x;
    const nextY =
      moveY === 0
        ? PLAYER_CENTER_Y
        : Math.max(PLAYER_CENTER_Y, current.y + corrected.y);
    const nextZ = current.z + corrected.z;

    this.playerBody.setNextKinematicTranslation({
      x: nextX,
      y: nextY,
      z: nextZ,
    });
    this.world.step();

    const updated = this.playerBody.translation();
    return new THREE.Vector3(
      updated.x,
      updated.y - PLAYER_CENTER_Y,
      updated.z,
    );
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
      this.controller.computeColliderMovement(this.playerCollider, {
        x: x + (normal.x / side) * HUNG_NUDGE_M,
        y,
        z: z + (normal.z / side) * HUNG_NUDGE_M,
      });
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
      this.playerBody.translation().y <= PLAYER_CENTER_Y + 0.01
    );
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
