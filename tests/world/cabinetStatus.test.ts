import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import {
  CLAW_STATUS_LAYOUT,
  CabinetStatusOverlays,
  createCabinetStatusSelector,
  type CabinetStatusView,
} from '../../src/world/cabinetStatus';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const NONE = [false, false, false];

function view(partial: Partial<CabinetStatusView> = {}): CabinetStatusView {
  return { broken: NONE, jobTargets: new Set(), boosted: NONE, ...partial };
}

const part = (cabinet: THREE.Object3D, name: string) =>
  cabinet.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

describe('CabinetStatusOverlays', () => {
  let mockDoc: { restore: () => void };
  let overlays: CabinetStatusOverlays;
  let cabinets: THREE.Group[];

  beforeEach(() => {
    mockDoc = createMock2dDocument();
    overlays = new CabinetStatusOverlays(3);
    cabinets = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    cabinets.forEach((cabinet, i) => overlays.attach(i, cabinet));
  });

  afterEach(() => {
    mockDoc.restore();
    vi.unstubAllGlobals();
  });

  const visible = (name: string) => cabinets.map((c) => part(c, name).visible);

  it('starts hidden and shows each marker only on its own slots', () => {
    for (const name of ['status_sign', 'status_wrench', 'status_sparkle']) {
      expect(visible(name)).toEqual(NONE);
    }
    overlays.update(view({
      broken: [true, false, false],
      jobTargets: new Set([1]),
      boosted: [false, false, true],
    }));
    expect(visible('status_sign')).toEqual([true, false, false]);
    expect(visible('status_wrench')).toEqual([false, true, false]);
    expect(visible('status_sparkle')).toEqual([false, false, true]);
  });

  it('touches nothing on an identical repeat, even with a fresh job-target set', () => {
    const broken = [true, false, false];
    overlays.update({ broken, jobTargets: new Set([1]), boosted: NONE });
    let writes = 0;
    for (const cabinet of cabinets) {
      for (const child of cabinet.children) {
        let value = child.visible;
        Object.defineProperty(child, 'visible', {
          get: () => value,
          set: (next: boolean) => { writes++; value = next; },
        });
      }
    }
    overlays.update({ broken, jobTargets: new Set([1]), boosted: NONE });
    expect(writes).toBe(0);
    overlays.update({ broken, jobTargets: new Set([2]), boosted: NONE });
    expect(visible('status_wrench')).toEqual([false, false, true]);
  });

  it('re-parents on attach and reapplies the current state', () => {
    const state = view({ broken: [true, false, false] });
    overlays.update(state);
    const next = new THREE.Group();
    overlays.attach(0, next);
    expect(cabinets[0].children).toHaveLength(0);
    overlays.update(state);
    expect(part(next, 'status_sign').visible).toBe(true);
  });

  it('shares one sign texture, drawn once with the OUT OF ORDER copy', () => {
    const maps = cabinets.map((c) => part(c, 'status_sign').material.map!);
    expect(new Set(maps).size).toBe(1);
    const ctx = (maps[0].image as HTMLCanvasElement).getContext('2d') as unknown as Mock2dContext;
    overlays.update(view({ broken: [true, true, true] }));
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    expect(ctx.fillText.mock.calls[0][0]).toBe('OUT OF ORDER');
  });

  it('draws JAMMED with the claw layout', () => {
    const claws = new CabinetStatusOverlays(1, CLAW_STATUS_LAYOUT);
    const claw = new THREE.Group();
    claws.attach(0, claw);
    const map = part(claw, 'status_sign').material.map!;
    const ctx = (map.image as HTMLCanvasElement).getContext('2d') as unknown as Mock2dContext;
    expect(ctx.fillText.mock.calls[0][0]).toBe('JAMMED');
    claws.dispose();
  });

  it('never intercepts raycasts (prompts and line of sight ignore the overlays)', () => {
    const caster = new THREE.Raycaster();
    cabinets[0].updateMatrixWorld(true);
    for (const child of cabinets[0].children) {
      const target = child.position;
      caster.set(new THREE.Vector3(target.x, target.y, 5), new THREE.Vector3(0, 0, -1));
      expect(caster.intersectObject(child, true)).toEqual([]);
    }
  });

  it('disposes every shared geometry, material and texture and detaches', () => {
    const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
    for (const child of cabinets[0].children as THREE.Mesh[]) {
      const material = child.material as THREE.MeshBasicMaterial;
      resources.add(child.geometry).add(material);
      if (material.map) resources.add(material.map);
    }
    // Three geometries, three materials, one texture.
    expect(resources.size).toBe(7);
    const disposed = new Set<unknown>();
    for (const resource of resources) {
      (resource as THREE.Material).addEventListener('dispose', () => disposed.add(resource));
    }
    overlays.dispose();
    expect(disposed.size).toBe(7);
    for (const cabinet of cabinets) expect(cabinet.children).toHaveLength(0);
  });
});

describe('createCabinetStatusSelector', () => {
  const job = (id: string, type: ShiftJob['type'], target: number,
    status: ShiftJob['status'] = 'open'): ShiftJob => ({ id, type, target, status, progress: 0 });

  function stateWith(list: ShiftJob[]): GameState {
    const base = createInitialState(() => 0.5);
    return {
      ...base,
      cabinets: {
        ...base.cabinets,
        broken: base.cabinets.broken.map((_, i) => i === 3),
        boostRunsLeft: base.cabinets.boostRunsLeft.map((_, i) => (i === 4 ? 2 : 0)),
      },
      jobs: { ...base.jobs, list },
    };
  }

  it('derives markers, jammed claws and blocked slot ids from open jobs only', () => {
    const status = createCabinetStatusSelector()(stateWith([
      job('a', 'repair', 3),
      job('b', 'collect_coins', 5),
      job('c', 'unjam_claw', 2),
      job('d', 'collect_coins', 6, 'carrying'),
      job('e', 'clean_spill', 1),
    ]));
    expect([...status.cabinets.jobTargets].sort()).toEqual([3, 5]);
    expect(status.cabinets.boosted[4]).toBe(true);
    expect(status.cabinets.boosted[3]).toBe(false);
    expect(status.jammedClaws).toEqual([false, false, true]);
    expect([...status.clawJobTargets]).toEqual([2]);
    expect([...status.blockedSlots]).toEqual(['cabinet_3']);
  });

  it('returns the same object until cabinets or jobs are replaced', () => {
    const select = createCabinetStatusSelector();
    const state = stateWith([]);
    const first = select(state);
    expect(select({ ...state, tickets: 5 })).toBe(first);
    expect(select({ ...state, jobs: { ...state.jobs } })).not.toBe(first);
  });
});
