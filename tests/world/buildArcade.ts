import * as THREE from 'three';
import { vi } from 'vitest';
import { AssetRegistry } from '../../src/world/assets';
import { groundBelow } from '../../src/world/floors';
import type { GoodsLift3d } from '../../src/world/goodsLift3d';
import { InteractableManager } from '../../src/world/interactables';
import type { JobBoardFace } from '../../src/world/jobBoardFace';
import type { ToolSpotItems } from '../../src/world/maintenanceCloset';
import { PhysicsWorld } from '../../src/world/physics';
import { QuotaBoard } from '../../src/world/quotaBoard';
import { ArcadeWorld, type CabinetAnchor } from '../../src/world/scene';
import type { SecurityCameras } from '../../src/world/securityCameras';
import type { ShelfStock } from '../../src/world/shelfStock';

export type StaticBox = { x: number; y: number; z: number; hx: number; hy: number; hz: number };

/** The recorded boxes that are the middle floor's slab. */
const slabBoxes = new WeakSet<StaticBox>();

/** Real physics from the recorded colliders; `setDoorCollider` switches a door's one by its build entry. */
export async function realPhysics(staticBoxes: readonly StaticBox[]) {
  const physics = await PhysicsWorld.create();
  // After every step Rapier's wrapper looks through all colliders for new ones made by a cut soft body. There are none here,
  // and with the hundreds of an arcade that took longer than the step.
  (physics as unknown as { world: { colliders: { mapNewColliders(): void } } }).world.colliders.mapNewColliders = () => {};
  const colliders = staticBoxes.map((box) =>
    physics.addStaticBox(box.x, box.y, box.z, box.hx, box.hy, box.hz, slabBoxes.has(box)));
  physics.setGround(groundBelow);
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
    addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number, slab = false) => {
      staticBoxes.push({ x, y, z, hx, hy, hz });
      if (slab) slabBoxes.add(staticBoxes[staticBoxes.length - 1]);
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
      securityCameras: SecurityCameras; goodsLift: GoodsLift3d; shelfStock: ShelfStock;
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
    goodsLift: populated.goodsLift,
  }) as ArcadeWorld;
  const registered = (id: string) => register.mock.calls.find(([rid]) => rid === id)?.[1];
  return { scene, staticBoxes, interactables, registered, doors, populated, world, physics: physicsStub };
}

/** A real ArcadeWorld, lights and all, over stub physics and renderer. Stubs `window` and needs a 2D document mock. */
export async function buildWorld() {
  const listeners = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal('window', { ...listeners, innerWidth: 800, innerHeight: 600 });
  Object.assign(document, listeners);
  const arcade = await buildArcade();
  const { scene, physics, interactables, populated } = arcade;
  Object.assign(physics, { setPlayerPosition: vi.fn(), dispose: vi.fn() });
  const worldClass = ArcadeWorld as unknown as {
    buildLighting(scene: THREE.Scene): void;
    new (...args: unknown[]): ArcadeWorld;
  };
  worldClass.buildLighting(scene);
  const renderer = { dispose: vi.fn(), domElement: { parentElement: null } };
  const world = new worldClass({}, renderer, scene, new THREE.PerspectiveCamera(), physics,
    new AssetRegistry(), interactables, new QuotaBoard(), populated);
  return { ...arcade, world };
}
