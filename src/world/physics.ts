import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

const PLAYER_RADIUS = 0.35;
const PLAYER_HALF_HEIGHT = 0.55;
const PLAYER_CENTER_Y = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;

let rapierInitPromise: Promise<void> | null = null;

function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;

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
      PLAYER_RADIUS,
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
    return this.world.createCollider(colliderDesc);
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

    const corrected = this.controller.computedMovement();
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
