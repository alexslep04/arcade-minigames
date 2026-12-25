import * as THREE from 'three';
import { vi } from 'vitest';
import { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import type { JobBoardFace } from '../../src/world/jobBoardFace';
import type { ToolSpotItems } from '../../src/world/maintenanceCloset';
import { PhysicsWorld } from '../../src/world/physics';
import { QuotaBoard } from '../../src/world/quotaBoard';
import { ArcadeWorld, type CabinetAnchor } from '../../src/world/scene';
import type { SecurityCameras } from '../../src/world/securityCameras';

export type StaticBox = { x: number; y: number; z: number; hx: number; hy: number; hz: number };

/** Real physics from the recorded colliders; `setDoorCollider` switches a door's one by its build entry. */
export async function realPhysics(staticBoxes: readonly StaticBox[]) {
  const physics = await PhysicsWorld.create();
  const colliders = staticBoxes.map(({ x, y, z, hx, hy, hz }) => physics.addStaticBox(x, y, z, hx, hy, hz));
  return {
    physics,
    /** The stub numbers colliders from 1 in build order. */
    setDoorCollider: (entry: { collider: { id: number } }, enabled: boolean) =>
      physics.setColliderEnabled(colliders[entry.collider.id - 1], enabled),
  };
}

/** The whole arcade built headlessly, recording every static collider. Needs a 2D document mock. */
export async function buildArcade() {
  const scene = new THREE.Scene();
  const staticBoxes: StaticBox[] = [];
  const colliders: { id: number }[] = [];
  const physicsStub = {
    addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      staticBoxes.push({ x, y, z, hx, hy, hz });
      const collider = { id: staticBoxes.length };
      colliders.push(collider);
      return collider;
    }),
    getStaticBoxes: () => staticBoxes.map((box, i) => ({ ...box, collider: colliders[i] })),
    setColliderEnabled: vi.fn(),
    getPlayerPosition: vi.fn(() => new THREE.Vector3(0, 0, 0)),
  };
  const assets = new AssetRegistry();
  const interactables = new InteractableManager();
  const register = vi.spyOn(interactables, 'register');
  const quotaBoard = new QuotaBoard();
  const doors = new Map();
  const worldClass = ArcadeWorld as unknown as {
    buildRoomShell: (s: THREE.Scene, p: unknown, i: InteractableManager) => void;
    buildZonePartitions: (s: THREE.Scene, p: unknown, i: InteractableManager, d: Map<string, unknown>) => void;
    populateArcade: (s: THREE.Scene, p: unknown, a: AssetRegistry, i: InteractableManager,
      q: QuotaBoard, d: Map<string, unknown>) => Promise<{
      toolSpots: ToolSpotItems; jobBoardFace: JobBoardFace; cabinetAnchors: CabinetAnchor[];
      securityCameras: SecurityCameras;
    }>;
  };
  worldClass.buildRoomShell(scene, physicsStub, interactables);
  worldClass.buildZonePartitions(scene, physicsStub, interactables, doors);
  const populated = await worldClass.populateArcade(scene, physicsStub, assets, interactables, quotaBoard, doors);
  scene.updateMatrixWorld(true);
  quotaBoard.dispose();
  // The door logic of a live world (toggles, traffic, swing animation) over these doors.
  const world = Object.assign(Object.create(ArcadeWorld.prototype), {
    doors,
    physics: physicsStub,
    inputEnabled: false,
    cameraOverride: true,
    stamina: { value: 1, exhausted: false },
    quotaBoard: { update: vi.fn() },
    interactables,
    securityCameras: populated.securityCameras,
  }) as ArcadeWorld;
  const registered = (id: string) => register.mock.calls.find(([rid]) => rid === id)?.[1];
  return { scene, staticBoxes, interactables, registered, doors, populated, world, physics: physicsStub };
}
