import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineId } from '../../src/sim/types';
import { CabinetRecordPlates } from '../../src/world/cabinetRecordPlates';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const ASSIGNMENT: MachineId[] = ['snake', 'pong_blitz', 'snake'];

function plateOf(cabinet: THREE.Object3D): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  return cabinet.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
}

function ctxOf(plate: ReturnType<typeof plateOf>): Mock2dContext {
  const canvas = plate.material.map!.image as HTMLCanvasElement;
  return canvas.getContext('2d') as unknown as Mock2dContext;
}

describe('CabinetRecordPlates', () => {
  let mockDoc: { restore: () => void };
  let plates: CabinetRecordPlates;
  let cabinets: THREE.Group[];

  beforeEach(() => {
    mockDoc = createMock2dDocument();
    plates = new CabinetRecordPlates(3);
    cabinets = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    cabinets.forEach((cabinet, i) => plates.attach(i, cabinet));
  });

  afterEach(() => {
    mockDoc.restore();
    vi.unstubAllGlobals();
  });

  const draws = () => cabinets.map((cab) => ctxOf(plateOf(cab)).fillText.mock.calls.length);

  it('parents one 0.70 x 0.12 plate between the screen and the marquee', () => {
    const plate = plateOf(cabinets[0]);
    expect(plate.geometry.parameters).toMatchObject({ width: 0.7, height: 0.12 });
    expect(plate.position.toArray()).toEqual([0, 1.7, 0.37]);
  });

  it('draws each plate once across identical updates', () => {
    for (let i = 0; i < 3; i++) plates.update([60, 61, 62], ASSIGNMENT, null);
    expect(draws()).toEqual([1, 1, 1]);
    expect(ctxOf(plateOf(cabinets[1])).fillText.mock.calls[0][0]).toBe("TODAY'S BEST 61");
  });

  it('redraws only the plate whose record changed', () => {
    plates.update([60, 60, 60], ASSIGNMENT, null);
    plates.update([60, 75, 60], ASSIGNMENT, null);
    expect(draws()).toEqual([1, 2, 1]);
  });

  it('redraws only the challenge game plates, with a separate white star', () => {
    plates.update([60, 60, 60], ASSIGNMENT, null);
    plates.update([60, 60, 60], ASSIGNMENT, 'snake');
    // The star and the gold text are two draws.
    expect(draws()).toEqual([3, 1, 3]);
  });

  it('redraws the challenge plates without the star once the challenge is cleared', () => {
    const records = [60, 60, 60];
    plates.update(records, ASSIGNMENT, 'snake');
    plates.update(records, ASSIGNMENT, null);
    // Star + text, then text alone; the other game's plate is left as it was.
    expect(draws()).toEqual([3, 1, 3]);
    expect(ctxOf(plateOf(cabinets[0])).fillText.mock.calls.at(-1)![0]).toBe("TODAY'S BEST 60");
  });

  it('re-parents on attach and forces a redraw', () => {
    plates.update([60, 60, 60], ASSIGNMENT, null);
    const plate = plateOf(cabinets[0]);
    const next = new THREE.Group();
    plates.attach(0, next);
    expect(plate.parent).toBe(next);
    expect(cabinets[0].children).toHaveLength(0);
    plates.update([60, 60, 60], ASSIGNMENT, null);
    expect(ctxOf(plate).fillText).toHaveBeenCalledTimes(2);
  });

  it('disposes every texture and material and the shared geometry, and detaches', () => {
    const meshes = cabinets.map(plateOf);
    const spies = [
      vi.spyOn(meshes[0].geometry, 'dispose'),
      ...meshes.map((m) => vi.spyOn(m.material, 'dispose')),
      ...meshes.map((m) => vi.spyOn(m.material.map!, 'dispose')),
    ];
    plates.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    for (const cabinet of cabinets) expect(cabinet.children).toHaveLength(0);
  });
});
