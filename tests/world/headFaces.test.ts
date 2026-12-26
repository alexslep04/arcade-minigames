import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DisguiseId } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';
import { buildPortraitFigure } from '../../src/world/arcadeTvs';
import { AssetRegistry, buildMaintenanceWorker } from '../../src/world/assets';
import { buildFenceNpc } from '../../src/world/fenceNpc';
import { buildFrank } from '../../src/world/loanShark';
import { createMock2dDocument } from './mock2d';

type Axis = 'x' | 'y' | 'z';

const AXES: Axis[] = ['x', 'y', 'z'];
/** Parallel faces closer than this flicker; the epsilon absorbs float error. */
const MIN_GAP_M = 0.01 - 1e-6;

const assets = new AssetRegistry();
/** Every humanoid body; add a new one as a [name, build] pair. */
const BUILDERS: [name: string, build: () => THREE.Object3D | Promise<THREE.Object3D>][] = [
  ['manager_npc', () => assets.instantiate('manager_npc')],
  ['bartender_npc', () => assets.instantiate('bartender_npc')],
  ['customer_npc', () => assets.instantiate('customer_npc')],
  ['security_guard_npc', () => assets.instantiate('security_guard_npc')],
  ['maintenance worker', buildMaintenanceWorker],
  ['fence_npc', buildFenceNpc],
  ['frank', buildFrank],
  ...(Object.keys(DISGUISES) as DisguiseId[]).map((id): [string, () => THREE.Object3D] =>
    [`portrait ${id}`, () => buildPortraitFigure(DISGUISES[id].palette, id)]),
];

/** Faces of `part`'s world box that lie within 1 cm of a same-facing face of `head` and overlap it. */
function faceClashes(head: THREE.Box3, part: THREE.Box3, axes: Axis[]): string[] {
  return axes.flatMap((axis) => {
    const overlaps = AXES.filter((other) => other !== axis).every(
      (other) => Math.min(head.max[other], part.max[other]) > Math.max(head.min[other], part.min[other]),
    );
    if (!overlaps) return [];
    return (['min', 'max'] as const)
      .filter((side) => Math.abs(head[side][axis] - part[side][axis]) < MIN_GAP_M)
      .map((side) => `${side} ${axis}`);
  });
}

/** The world axes a mesh has flat faces on: a cylinder's caps only, on whichever axis it lies along. */
function flatAxes(mesh: THREE.Mesh): Axis[] {
  if (!(mesh.geometry instanceof THREE.CylinderGeometry)) return AXES;
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion()));
  return AXES.filter((axis) => Math.abs(along[axis]) > 0.99);
}

/** The world boxes of a body's head and of the hair and hat crowns on it. */
async function headParts(build: (typeof BUILDERS)[number][1]) {
  const body = await build();
  body.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  body.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const boxOf = (mesh: THREE.Mesh) => new THREE.Box3().setFromObject(mesh);
  const heads = meshes.filter((mesh) => mesh.name === 'head');
  expect(heads).toHaveLength(1);
  return {
    head: boxOf(heads[0]),
    worn: meshes
      .filter((mesh) => mesh.name === 'hair' || mesh.name === 'hat_crown')
      .map((mesh) => ({ mesh, box: boxOf(mesh) })),
  };
}

describe('hair and headwear faces', () => {
  // Frank's suit is drawn on a canvas.
  let mock: ReturnType<typeof createMock2dDocument>;
  beforeAll(() => { mock = createMock2dDocument(); });
  afterAll(() => mock.restore());

  it.each(BUILDERS)('%s: no hair or headwear face sits on a head face', async (_name, build) => {
    const { head, worn } = await headParts(build);
    expect(worn.length).toBeGreaterThan(0);
    for (const { mesh, box } of worn) {
      expect(faceClashes(head, box, flatAxes(mesh)), mesh.name).toEqual([]);
    }
  });

  it('the manager and bartender hair stand 1 cm proud of the forehead', async () => {
    for (const id of ['manager_npc', 'bartender_npc'] as const) {
      const { head, worn } = await headParts(() => assets.instantiate(id));
      expect(head.max.z, id).toBeCloseTo(0.15, 6);
      expect(worn.map(({ mesh }) => mesh.name), id).toEqual(['hair']);
      expect(worn[0].box.max.z, id).toBeCloseTo(0.16, 6);
    }
  });
});
