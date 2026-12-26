import * as THREE from 'three';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { FRAME_T, NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, buildNorthAnnexShell, createSignTexture } from './northAnnex';
import type { PhysicsWorld } from './physics';
import {
  ELECTRICAL_CAMERA_PANEL,
  ELECTRICAL_MAIN_PANEL,
  STAFF_WING_BOUNDS,
  WING_CORRIDOR_END_X,
  WING_CORRIDOR_WALL,
  WING_LIGHTS,
  WING_ROOM_DOORS,
  WING_ROOM_DOORWAY,
  WING_ROOM_WALLS,
} from './staffWingLayout';

export interface StaffWing {
  /** The wing's four doors, for the world's door registry. */
  doors: readonly HingedDoor[];
  lights: THREE.PointLight[];
  /** The glowing ceiling panels, one per light in the same order. They share a material. */
  panels: THREE.Mesh[];
  /** Frees everything the wing shares between its own meshes. The shell and the doors go with the scene. */
  dispose(): void;
}

const DOOR_COLORS: Readonly<Record<string, number>> =
  { electrical_door: 0x8a6a1f, office_door: 0x5b3a24, stockroom_door: 0x4a5a66 };

/** The staff wing: its shell, the walls between its rooms, four doors, the two lights and the electrical panels. */
export function buildStaffWing(
  scene: THREE.Scene,
  physics: Pick<PhysicsWorld, 'addStaticBox'>,
  interactables: InteractableManager,
): StaffWing {
  const { minX, maxX, minZ } = STAFF_WING_BOUNDS;
  const height = NORTH_ANNEX_HEIGHT;
  const wing = new THREE.Group();
  wing.name = 'staff_wing';
  scene.add(wing);

  const opening = buildNorthAnnexShell(scene, physics, interactables, STAFF_WING_BOUNDS,
    { sign: 'STAFF ONLY', floor: 0x4c5058, wall: 0x56606c, frame: 0x8a6d1f, light: false });
  // Hung on the East jamb: the leaf opens against the corridor's end wall, clear of the way West.
  const doors = [buildHingedDoor(scene, physics, interactables,
    { id: 'staff_wing_door', ...opening, hinge: 'east', color: 0x3b4a5e })];

  // Every box is this one, scaled.
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const shared: { dispose(): void }[] = [unitBox];
  const material = <M extends THREE.Material>(made: M): M => {
    shared.push(made);
    return made;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(unitBox, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    wing.add(mesh);
    return mesh;
  };
  const solid = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = box(w, h, d, mat, x, y, z);
    interactables.registerOccluder(mesh);
    physics.addStaticBox(x, y, z, w / 2, h / 2, d / 2);
    return mesh;
  };

  const wallMat = material(new THREE.MeshStandardMaterial({ color: 0x56606c, roughness: 0.85, metalness: 0.1 }));
  const frameMat = material(new THREE.MeshStandardMaterial({ color: 0x8a6d1f, roughness: 0.5, metalness: 0.4 }));

  // The wall along the corridor, split around the room doorways with a lintel over each.
  const wallZ = (WING_CORRIDOR_WALL.minZ + WING_CORRIDOR_WALL.maxZ) / 2;
  const wallT = WING_CORRIDOR_WALL.maxZ - WING_CORRIDOR_WALL.minZ;
  const { width, height: doorH, roomZ } = WING_ROOM_DOORWAY;
  const frameD = (wallZ - roomZ) * 2;
  let from: number = minX;
  for (const { id, centreX, hinge, sign } of WING_ROOM_DOORS) {
    const xMin = centreX - width / 2;
    const xMax = centreX + width / 2;
    solid(xMin - from, height, wallT, wallMat, (from + xMin) / 2, height / 2, wallZ);
    solid(width, height - doorH, wallT, wallMat, centreX, (doorH + height) / 2, wallZ);
    for (const x of [xMin + FRAME_T / 2, xMax - FRAME_T / 2]) solid(FRAME_T, doorH, frameD, frameMat, x, doorH / 2, wallZ);
    solid(width, FRAME_T, frameD, frameMat, centreX, doorH - FRAME_T / 2, wallZ);
    from = xMax;

    const texture = createSignTexture(sign);
    const plate = new THREE.PlaneGeometry(1.2, 0.3);
    const face = material(new THREE.MeshBasicMaterial({ map: texture }));
    shared.push(texture, plate);
    const board = new THREE.Mesh(plate, face);
    board.name = `${id}_sign`;
    board.position.set(centreX, 2.8, WING_CORRIDOR_WALL.maxZ + 0.02);
    wing.add(board);

    doors.push(buildHingedDoor(scene, physics, interactables, {
      id, xMin: xMin + FRAME_T, xMax: xMax - FRAME_T, height: doorH - FRAME_T, roomZ, hinge, color: DOOR_COLORS[id],
    }));
  }
  solid(maxX - from, height, wallT, wallMat, (from + maxX) / 2, height / 2, wallZ);

  // The corridor's end wall, solid through to the shell's.
  solid(maxX - WING_CORRIDOR_END_X, height, NORTH_WALL_BACK_Z - WING_CORRIDOR_WALL.maxZ, wallMat,
    (WING_CORRIDOR_END_X + maxX) / 2, height / 2, (NORTH_WALL_BACK_Z + WING_CORRIDOR_WALL.maxZ) / 2);

  // The walls between the rooms, from the back wall to the corridor's.
  const backD = WING_CORRIDOR_WALL.minZ - minZ;
  for (const wall of WING_ROOM_WALLS) {
    solid(wall.maxX - wall.minX, height, backD, wallMat, (wall.minX + wall.maxX) / 2, height / 2, minZ + backD / 2);
  }

  const panelMat = material(new THREE.MeshStandardMaterial(
    { color: 0xfff4e0, emissive: 0xfff4e0, emissiveIntensity: 1, roughness: 0.6 }));
  const panels: THREE.Mesh[] = [];
  const lights = WING_LIGHTS.map(({ name, x, y, z, distance }) => {
    const panel = box(1.0, 0.05, 0.3, panelMat, x, height - 0.025, z);
    panel.name = `${name}_panel`;
    panels.push(panel);
    const light = new THREE.PointLight(0xfff1dc, 10, distance, 1.3);
    light.name = name;
    light.position.set(x, y, z);
    wing.add(light);
    return light;
  });

  // The electrical panels: a steel case with its door proud of it, and a lever or a lamp strip.
  const caseMat = material(new THREE.MeshStandardMaterial({ color: 0x5d6672, roughness: 0.45, metalness: 0.6 }));
  const coverMat = material(new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 }));
  const leverMat = material(new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 }));
  const lampMat = material(new THREE.MeshBasicMaterial({ color: 0x4cc9f0 }));
  for (const [spot, detail] of [[ELECTRICAL_MAIN_PANEL, leverMat], [ELECTRICAL_CAMERA_PANEL, lampMat]] as const) {
    const { id, x, z, w, d, h, y } = spot;
    const front = z + d / 2;
    const midY = y + h / 2;
    solid(w, h, d, caseMat, x, midY, z).name = id;
    box(w - 0.12, h - 0.12, 0.012, coverMat, x, midY, front + 0.006);
    box(detail === leverMat ? 0.08 : w - 0.3, detail === leverMat ? 0.3 : 0.05, 0.02, detail, x, midY + h / 4, front + 0.022);
  }

  return {
    doors,
    lights,
    panels,
    dispose() {
      wing.removeFromParent(); // so the scene sweep does not free it again
      for (const resource of shared) resource.dispose();
    },
  };
}
