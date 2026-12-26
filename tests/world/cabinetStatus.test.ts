import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, ShiftJob } from '../../src/sim/types';
import {
  CABINET_STATUS_LAYOUT,
  CLAW_STATUS_LAYOUT,
  CabinetStatusOverlays,
  createCabinetStatusSelector,
  type CabinetStatusView,
} from '../../src/world/cabinetStatus';
import { createMock2dDocument, type Mock2dContext } from './mock2d';

const NONE = [false, false, false];

function view(partial: Partial<CabinetStatusView> = {}): CabinetStatusView {
  return { outOfOrder: NONE, jobTargets: new Set(), boosted: NONE, ...partial };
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
    for (const name of ['status_wrench', 'status_sparkle']) {
      expect(visible(name)).toEqual(NONE);
    }
    overlays.update(view({
      outOfOrder: [true, false, false],
      jobTargets: new Set([1]),
      boosted: [false, false, true],
    }));
    expect(visible('status_wrench')).toEqual([false, true, false]);
    expect(visible('status_sparkle')).toEqual([false, false, true]);
  });

  it('cabinets get no floating sign; claws keep JAMMED', () => {
    expect(CABINET_STATUS_LAYOUT.signText).toBeNull();
    overlays.update(view({ outOfOrder: [true, true, true] }));
    for (const cabinet of cabinets) {
      expect(cabinet.getObjectByName('status_sign')).toBeUndefined();
      expect(cabinet.getObjectByName('status_wrench')).toBeDefined();
      expect(cabinet.getObjectByName('status_sparkle')).toBeDefined();
    }

    const claws = new CabinetStatusOverlays(2, CLAW_STATUS_LAYOUT);
    const clawGroups = [new THREE.Group(), new THREE.Group()];
    clawGroups.forEach((claw, i) => claws.attach(i, claw));
    claws.update(view({ outOfOrder: [true, false] }));
    expect(clawGroups.map((claw) => part(claw, 'status_sign').visible)).toEqual([true, false]);
    claws.dispose();
  });

  it('touches nothing on an identical repeat, even with a fresh job-target set', () => {
    const outOfOrder = [true, false, false];
    overlays.update({ outOfOrder, jobTargets: new Set([1]), boosted: NONE });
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
    overlays.update({ outOfOrder, jobTargets: new Set([1]), boosted: NONE });
    expect(writes).toBe(0);
    overlays.update({ outOfOrder, jobTargets: new Set([2]), boosted: NONE });
    expect(visible('status_wrench')).toEqual([false, false, true]);
  });

  it('re-parents on attach and reapplies the current state', () => {
    const state = view({ jobTargets: new Set([0]) });
    overlays.update(state);
    const next = new THREE.Group();
    overlays.attach(0, next);
    expect(cabinets[0].children).toHaveLength(0);
    overlays.update(state);
    expect(part(next, 'status_wrench').visible).toBe(true);
  });

  it('shares one JAMMED sign texture across the claws, drawn once', () => {
    const claws = new CabinetStatusOverlays(3, CLAW_STATUS_LAYOUT);
    const clawGroups = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    clawGroups.forEach((claw, i) => claws.attach(i, claw));
    const maps = clawGroups.map((c) => part(c, 'status_sign').material.map!);
    expect(new Set(maps).size).toBe(1);
    const ctx = (maps[0].image as HTMLCanvasElement).getContext('2d') as unknown as Mock2dContext;
    claws.update(view({ outOfOrder: [true, true, true] }));
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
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
    const claws = new CabinetStatusOverlays(3, CLAW_STATUS_LAYOUT);
    const clawGroups = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    clawGroups.forEach((claw, i) => claws.attach(i, claw));
    // Cabinets: two geometries and two materials. Claws add the sign's three.
    for (const [owner, group, count] of [
      [overlays, cabinets[0], 4], [claws, clawGroups[0], 7],
    ] as const) {
      const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
      for (const child of group.children as THREE.Mesh[]) {
        const material = child.material as THREE.MeshBasicMaterial;
        resources.add(child.geometry).add(material);
        if (material.map) resources.add(material.map);
      }
      expect(resources.size).toBe(count);
      const disposed = new Set<unknown>();
      for (const resource of resources) {
        (resource as THREE.Material).addEventListener('dispose', () => disposed.add(resource));
      }
      owner.dispose();
      expect(disposed.size).toBe(count);
    }
    for (const group of [...cabinets, ...clawGroups]) expect(group.children).toHaveLength(0);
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
      job('b', 'repair', 5),
      job('c', 'unjam_claw', 2),
      job('d', 'repair', 6, 'done'),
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

  it('an outage puts every machine out of order, and the power gives back what was not broken', () => {
    const select = createCabinetStatusSelector();
    const state: GameState = { ...stateWith([job('a', 'repair', 3), job('c', 'unjam_claw', 2)]), phase: 'shift' };
    const lit = select(state);
    expect(lit.cabinets.outOfOrder).toBe(state.cabinets.broken);
    expect(lit.clawsOut).toBe(false);

    const cut: GameState = { ...state, power: { ...state.power, outage: true, powerCut: true } };
    const dark = select(cut);
    expect(dark).not.toBe(lit);
    expect(select(cut)).toBe(dark);
    expect(dark.clawsOut).toBe(true);
    expect(dark.cabinets.outOfOrder).toEqual(state.cabinets.broken.map(() => true));
    expect(dark.blockedSlots.size).toBe(48);
    // The jobs go on: their wrenches and the jam are as they were.
    expect(dark.cabinets.jobTargets).toEqual(new Set([3]));
    expect(dark.jammedClaws).toEqual(lit.jammedClaws);
    expect(dark.clawJobTargets).toEqual(new Set([2]));

    // One mended and another broken in the dark: both show only once the power is back.
    const broken = state.cabinets.broken.map((_, i) => i === 7);
    const changed: GameState = { ...cut, cabinets: { ...cut.cabinets, broken } };
    expect(select(changed).cabinets.outOfOrder).toBe(dark.cabinets.outOfOrder);
    const back = select({ ...changed, power: { ...changed.power, outage: false } });
    expect(back.cabinets.outOfOrder).toBe(broken);
    expect([...back.blockedSlots]).toEqual(['cabinet_7']);
    expect(back.clawsOut).toBe(false);
  });
});
