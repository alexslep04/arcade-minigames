import * as THREE from 'three';
import { BoxBatch, unseenBox } from './boxBatch';
import { floorGroup } from './floorView';
import { FLOOR_Y, type FloorRect } from './floors';
import { HIDE_CRATE_SIZE, type HideCrate, type HideCrateId } from './hideCrates';

/**
 * V7 B: the crates one can hide in. Each is hollow, its lid hinged at the back and a little open at
 * the front, so it tells from the solid ones and somebody inside looks out through the slit.
 */

const { w: W, h: H, d: D } = HIDE_CRATE_SIZE;
const LID_AJAR_RAD = THREE.MathUtils.degToRad(14);
const LID_OPEN_RAD = THREE.MathUtils.degToRad(75);
const LID_RAD_PER_SECOND = 3.5;
/** From the call to when it starts to fall. */
const LID_UP_SECONDS = 0.7;

/** The frame's planks stand out from the boards by this much. */
const FRAME_OUT_M = 0.02;
const BOARD_M = 0.03;
const PLANK_M = 0.12;
const LINING_M = 0.01;

/** Seen from above in the crate's own frame: its slit faces +Z. */
const rect = (minX: number, maxX: number, minZ: number, maxZ: number): FloorRect => ({ minX, maxX, minZ, maxZ });
/** The four sides of a box without its middle, `inset` in from the crate's own outline. */
function sides(inset: number, thick: number): FloorRect[] {
  const [x, z] = [W / 2 - inset, D / 2 - inset];
  return [
    rect(-x, x, z - thick, z), rect(-x, x, -z, thick - z),
    rect(-x, thick - x, thick - z, z - thick), rect(x - thick, x, thick - z, z - thick),
  ];
}

/** One shape made of all that `fill` adds. */
function shape(fill: (batch: BoxBatch) => void, material: THREE.Material): Part {
  const batch = new BoxBatch();
  fill(batch);
  return { geometry: batch.build(material).geometry, material };
}

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material }
interface Crate { group: THREE.Group; solid: THREE.Mesh; lid: THREE.Group; inside: THREE.Mesh[]; upFor: number }

const inFrame = FRAME_OUT_M + BOARD_M;

/** Builds the crates into their floors' groups. Who places them gives them their colliders and registers them. */
export class HideCrates3d {
  private readonly crates = new Map<string, Crate>();
  private readonly parts: Part[];

  constructor(scene: THREE.Object3D, crates: readonly HideCrate[]) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 0.6, metalness: 0.05 });
    const plank = new THREE.MeshStandardMaterial({ color: 0xa9794a, roughness: 0.85 });
    // Unlit: no lamp throws a shadow in there.
    const dark = new THREE.MeshBasicMaterial({ color: 0x0b0705 });

    const boards = shape((b) => {
      for (const side of sides(FRAME_OUT_M, BOARD_M)) b.add(side, 0.02, H - 0.005);
      b.add(rect(-W / 2 + inFrame, W / 2 - inFrame, -D / 2 + inFrame, D / 2 - inFrame), 0.02, 0.04);
    }, wood);
    const frame = shape((b) => {
      for (const from of [0, H - PLANK_M]) for (const side of sides(0, BOARD_M)) b.add(side, from, from + PLANK_M);
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          const [cx, cz] = [x * (W - PLANK_M) / 2, z * (D - BOARD_M) / 2];
          b.add(rect(cx - PLANK_M / 2, cx + PLANK_M / 2, cz - BOARD_M / 2, cz + BOARD_M / 2), PLANK_M, H - PLANK_M);
        }
      }
    }, plank);
    const lining = shape((b) => {
      for (const side of sides(inFrame, LINING_M)) b.add(side, 0.04, H);
      b.add(rect(-W / 2 + inFrame, W / 2 - inFrame, -D / 2 + inFrame, D / 2 - inFrame), 0.04, 0.05);
    }, dark);
    // The lid's own frame: its hinge at the origin, its front at D.
    const lidBoards = shape((b) => b.add(rect(-W / 2, W / 2, 0, D), 0, 0.03), wood);
    const lidPlanks = shape((b) => {
      for (const z of [0, (D - PLANK_M) / 2, D - PLANK_M]) b.add(rect(-W / 2, W / 2, z, z + PLANK_M), 0.03, 0.055);
    }, plank);
    const lidLining = shape((b) => b.add(rect(-W / 2, W / 2, 0, D), -LINING_M, 0), dark);
    const unseen = unseenBox(rect(-W / 2, W / 2, -D / 2, D / 2), 0, H);
    this.parts = [boards, frame, lining, lidBoards, lidPlanks, lidLining,
      { geometry: unseen.geometry, material: unseen.material as THREE.Material }];

    const mesh = (name: string, { geometry, material }: Part) => {
      const made = new THREE.Mesh(geometry, material);
      made.name = name;
      return made;
    };
    for (const { id, x, z, floor, yaw } of crates) {
      const group = new THREE.Group();
      group.name = id;
      group.position.set(x, FLOOR_Y[floor], z);
      group.rotation.y = yaw;
      const lid = new THREE.Group();
      lid.name = 'crate_lid';
      lid.position.set(0, H, -D / 2);
      lid.rotation.x = -LID_AJAR_RAD;
      const inside = [mesh('crate_inside', lining), mesh('crate_inside_lid', lidLining)];
      for (const part of inside) part.visible = false;
      const solid = unseen.clone();
      solid.name = 'crate_solid';
      lid.add(mesh('crate_lid_boards', lidBoards), mesh('crate_lid_planks', lidPlanks), inside[1]);
      group.add(mesh('crate_boards', boards), mesh('crate_frame', frame), inside[0], solid, lid);
      floorGroup(scene, floor).add(group);
      this.crates.set(id, { group, solid, lid, inside, upFor: 0 });
    }
  }

  /** The steel bed, wheels and handle travel with the wood. */
  addTruck(id: HideCrateId): void {
    const { group } = this.crates.get(id)!;
    const steel = new THREE.MeshStandardMaterial({ color: 0x637783, metalness: 0.6 });
    const truck = shape(b => {
      b.add(rect(-0.66, 0.66, -0.51, 0.51), -0.06, 0.02);
      for (const x of [-0.5, 0.5]) {
        b.add(rect(x - 0.025, x + 0.025, 0.52, 0.57), -0.04, 0.92);
        for (const z of [-0.36, 0.36]) b.add(rect(x - 0.06, x + 0.06, z - 0.09, z + 0.09), -0.16, -0.06);
      }
      b.add(rect(-0.525, 0.525, 0.52, 0.57), 0.9, 0.95);
    }, steel);
    this.parts.push(truck);
    group.add(new THREE.Mesh(truck.geometry, steel));
  }

  /** All of it, to aim at. */
  group(id: HideCrateId): THREE.Object3D | null {
    return this.crates.get(id)?.group ?? null;
  }

  /** The box without its lid, never drawn: what hides who is behind it. */
  solid(id: HideCrateId): THREE.Mesh | null {
    return this.crates.get(id)?.solid ?? null;
  }

  /** The lid goes up, stays a moment and falls to again: for the player, and for a guard who looks in. */
  openLid(id: HideCrateId): void {
    const crate = this.crates.get(id);
    if (crate) crate.upFor = LID_UP_SECONDS;
  }

  /** Dark inside for the player in that crate; null for none. */
  showInside(id: HideCrateId | null): void {
    for (const [each, { inside }] of this.crates) for (const part of inside) part.visible = each === id;
  }

  update(dt: number): void {
    for (const crate of this.crates.values()) {
      const to = crate.upFor > 0 ? LID_OPEN_RAD : LID_AJAR_RAD;
      const at = -crate.lid.rotation.x;
      const turn = LID_RAD_PER_SECOND * dt;
      crate.lid.rotation.x = -(at < to ? Math.min(to, at + turn) : Math.max(to, at - turn));
      crate.upFor = Math.max(0, crate.upFor - dt);
    }
  }

  dispose(): void {
    // Out of the scene, so its sweep does not free them again.
    for (const { group } of this.crates.values()) group.removeFromParent();
    this.crates.clear();
    for (const { geometry } of this.parts) geometry.dispose();
    for (const material of new Set(this.parts.map((part) => part.material))) material.dispose();
  }
}
