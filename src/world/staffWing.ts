import * as THREE from 'three';
import { WEST_STAIRS } from './floors';
import { buildHingedDoor, type HingedDoor } from './hingedDoor';
import type { InteractableManager } from './interactables';
import { hangPanelClearOf } from './lighting';
import { FRAME_T, NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, buildNorthAnnexShell, createSignTexture, frontDoorOpening } from './northAnnex';
import type { PhysicsWorld } from './physics';
import {
  OFFICE_CABINET,
  OFFICE_CHAIR,
  OFFICE_DESK,
  OFFICE_DESK_DRAWER,
  OFFICE_SAFE,
  STAFF_WING_BOUNDS,
  STAFF_WING_WEST_DOOR,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  WING_CORRIDOR_END_X,
  WING_CORRIDOR_WALL,
  WING_LIGHTS,
  WING_ROOM_DOORS,
  WING_ROOM_DOORWAY,
  WING_ROOM_WALL,
  type WingPropSpot,
  type WingSpot,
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
  { office_door: 0x5b3a24, stockroom_door: 0x4a5a66 };

/** The staff wing: its shell, the walls between its rooms, four doors, the two lights and the props. The West stairs build themselves. */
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
    { sign: 'STAFF ONLY', floor: 0x4c5058, wall: 0x56606c, frame: 0x8a6d1f, light: false }, undefined,
    { frontDoor: { ...STAFF_WING_WEST_DOOR, sign: 'STAFF ONLY' }, well: WEST_STAIRS.well.block });
  // Hung on the East jamb: the leaf opens against the corridor's end wall, clear of the way West.
  const doors = [buildHingedDoor(scene, physics, interactables,
    { id: 'staff_wing_door', ...opening, hinge: 'east', color: 0x3b4a5e }),
  // And the second on its West one: open, it hides from the hallway's camera nobody who comes in or goes to the stairs.
  buildHingedDoor(scene, physics, interactables, {
    id: 'staff_wing_west_door', ...frontDoorOpening(STAFF_WING_BOUNDS, STAFF_WING_WEST_DOOR), hinge: 'west', color: 0x3b4a5e,
  })];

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

  // The wall along the corridor, split around the doorways with a lintel over each. The stairs' door brings its own frame.
  const wallZ = (WING_CORRIDOR_WALL.minZ + WING_CORRIDOR_WALL.maxZ) / 2;
  const wallT = WING_CORRIDOR_WALL.maxZ - WING_CORRIDOR_WALL.minZ;
  const { width, height: doorH, roomZ } = WING_ROOM_DOORWAY;
  const frameD = (wallZ - roomZ) * 2;
  const [stairsDoor] = WEST_STAIRS.well.doors;
  solid(stairsDoor.min - minX, height, wallT, wallMat, (minX + stairsDoor.min) / 2, height / 2, wallZ);
  solid(stairsDoor.max - stairsDoor.min, height - stairsDoor.height, wallT, wallMat,
    (stairsDoor.min + stairsDoor.max) / 2, (stairsDoor.height + height) / 2, wallZ);
  let from = stairsDoor.max;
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

  // The wall between the two rooms, from the back wall to the corridor's.
  const backD = WING_CORRIDOR_WALL.minZ - minZ;
  solid(WING_ROOM_WALL.maxX - WING_ROOM_WALL.minX, height, backD, wallMat,
    (WING_ROOM_WALL.minX + WING_ROOM_WALL.maxX) / 2, height / 2, minZ + backD / 2);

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
    hangPanelClearOf(light, 'z', z, 0.3);
    wing.add(light);
    return light;
  });

  const caseMat = material(new THREE.MeshStandardMaterial({ color: 0x5d6672, roughness: 0.45, metalness: 0.6 }));
  const coverMat = material(new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.4, metalness: 0.7 }));
  const leverMat = material(new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 }));

  /** A solid prop filling its spot's box, made of parts at world coordinates. Parts must reach every side of the box. */
  const prop = ({ id, x, z, w, d, h, y }: Omit<WingSpot, 'stand'>, parts: readonly THREE.Mesh[]) => {
    const group = new THREE.Group();
    group.name = id;
    group.add(...parts);
    wing.add(group);
    interactables.registerOccluder(group);
    physics.addStaticBox(x, y + h / 2, z, w / 2, h / 2, d / 2);
    return group;
  };
  const usable = (spot: WingPropSpot, parts: readonly THREE.Mesh[]) => interactables.register(spot.id, prop(spot, parts));

  const woodMat = material(new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 0.6, metalness: 0.05 }));
  const plankMat = material(new THREE.MeshStandardMaterial({ color: 0xa9794a, roughness: 0.85 }));
  const cardMat = material(new THREE.MeshStandardMaterial({ color: 0xb98d5a, roughness: 0.95 }));
  const darkMat = material(new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.6, metalness: 0.35 }));
  const goldMat = material(new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.4, metalness: 0.5 }));
  const purpleMat = material(new THREE.MeshStandardMaterial({ color: 0x7b2cbf, roughness: 0.7 }));

  // The desk: a top, two pedestals and a front board, with the drawer let into the front.
  {
    const { x, z, w, d, h } = OFFICE_DESK;
    const front = z + d / 2;
    const { x: dx, z: dz, w: dw, h: dh, d: dd, y: dy } = OFFICE_DESK_DRAWER;
    const drawer = new THREE.Group();
    drawer.name = OFFICE_DESK_DRAWER.id;
    drawer.add(
      box(dw, dh, dd - 0.015, plankMat, dx, dy + dh / 2, dz - 0.0075),
      box(0.18, 0.03, 0.015, goldMat, dx, dy + dh / 2, front - 0.0075),
    );
    const desk = prop(OFFICE_DESK, [
      box(w, 0.05, d, woodMat, x, h - 0.025, z),
      ...[-1, 1].map((side) => box(0.4, h - 0.05, d - 0.04, woodMat, x + side * (w / 2 - 0.2), (h - 0.05) / 2, z - 0.02)),
      box(w - 0.8, h - 0.05, 0.04, woodMat, x, (h - 0.05) / 2, front - dd - 0.02),
    ]);
    desk.add(drawer);
    interactables.register(OFFICE_DESK_DRAWER.id, drawer);
  }
  // The chair faces the door, its back to the wall.
  {
    const { x, z } = OFFICE_CHAIR;
    prop({ id: 'office_chair', x, z, w: 0.5, d: 0.5, h: 1.1, y: 0 }, [
      box(0.5, 0.06, 0.5, darkMat, x, 0.03, z),
      box(0.08, 0.4, 0.08, caseMat, x, 0.26, z),
      box(0.5, 0.1, 0.5, darkMat, x, 0.5, z),
      box(0.5, 0.55, 0.08, darkMat, x, 0.825, z - 0.21),
    ]);
  }
  // The filing cabinet beside it: three drawers.
  {
    const { x, z, w, d, h } = OFFICE_CABINET;
    const front = z + d / 2;
    prop(OFFICE_CABINET, [
      box(w, h, d - 0.04, caseMat, x, h / 2, z - 0.02),
      ...[0, 1, 2].flatMap((i) => {
        const y = 0.23 + i * 0.42;
        return [box(w - 0.08, 0.38, 0.02, coverMat, x, y, front - 0.03), box(0.2, 0.03, 0.02, darkMat, x, y + 0.08, front - 0.01)];
      }),
    ]);
  }
  // The safe: its door, dial and handle on the front.
  {
    const { x, z, w, d, h } = OFFICE_SAFE;
    const front = z + d / 2;
    const dialShape = new THREE.CylinderGeometry(0.09, 0.09, 0.03, 24);
    shared.push(dialShape);
    const dial = new THREE.Mesh(dialShape, goldMat);
    dial.rotation.x = Math.PI / 2;
    dial.position.set(x, h * 0.6, front - 0.015);
    usable(OFFICE_SAFE, [
      box(w, h, d - 0.05, caseMat, x, h / 2, z - 0.025),
      box(w - 0.1, h - 0.1, 0.02, darkMat, x, h / 2, front - 0.04),
      dial,
      box(0.2, 0.03, 0.03, coverMat, x, h * 0.35, front - 0.015),
    ]);
  }
  // The shelves: posts and boards, with boxed prizes on them.
  {
    const { x, z, w, d, h } = STOCKROOM_SHELVES;
    const parts: THREE.Mesh[] = [];
    // The posts stand 1 cm inside the boards' edges.
    for (const px of [-w / 2 + 0.04, 0, w / 2 - 0.04]) {
      for (const pz of [-d / 2 + 0.04, d / 2 - 0.04]) parts.push(box(0.06, h - 0.01, 0.06, caseMat, x + px, (h - 0.01) / 2, z + pz));
    }
    const boards = [0.12, 0.8, 1.48, h - 0.02];
    for (const y of boards) parts.push(box(w, 0.04, d, coverMat, x, y, z));
    const goods = [cardMat, purpleMat, goldMat, cardMat, leverMat, cardMat];
    boards.slice(0, 3).forEach((y, row) => goods.forEach((_, i) => {
      const size = 0.28 + ((i + row) % 3) * 0.06;
      parts.push(box(size, size, 0.34, goods[(i + row * 2) % goods.length], x + (i - 2.5) * 0.58, y + 0.02 + size / 2, z));
    }));
    prop(STOCKROOM_SHELVES, parts);
  }
  // The crates: a plank frame round a box, with a lid stripe for what is inside.
  for (const [spot, stripe] of [[STOCKROOM_TICKET_CRATE, goldMat], [STOCKROOM_DISGUISE_CRATE, purpleMat]] as const) {
    const { x, z, w, d, h } = spot;
    usable(spot, [
      box(w - 0.04, h - 0.02, d - 0.04, woodMat, x, (h - 0.02) / 2, z),
      ...[0.06, h - 0.06].map((y) => box(w, 0.12, d, plankMat, x, y, z)),
      box(w - 0.3, 0.16, d - 0.02, stripe, x, h / 2, z),
    ]);
  }
  // The prize boxes: two side by side and one on top, taped shut.
  {
    const { x, z, w, d, h } = STOCKROOM_BOXES;
    usable(STOCKROOM_BOXES, [
      ...[-1, 1].map((side) => box(w, 0.5, d / 2 - 0.01, cardMat, x, 0.25, z + side * (d / 4 + 0.005))),
      box(w - 0.06, h - 0.51, d * 0.6, cardMat, x, 0.5 + (h - 0.51) / 2, z),
      box(0.08, 0.01, d * 0.6, plankMat, x, h - 0.005, z),
    ]);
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
