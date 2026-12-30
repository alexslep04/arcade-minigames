import * as THREE from 'three';
import { createInitialState } from '../../src/sim/engine';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import type { CrowdContext, XZ } from '../../src/world/crowd';
import { DOOR_SPECS, doorSpec, mayOpen } from '../../src/world/doorRegistry';
import { floorOf, placeOf } from '../../src/world/floors';
import type { DoorInteractableId } from '../../src/world/interactables';
import { createWorkerNavigationGraph } from '../../src/world/scene';
import type { WorkerAgent, WorkerJobOptions } from '../../src/world/workerBrain';
import { WorkerManager } from '../../src/world/workers';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { rememberWalks } from './rememberWalks';

export const DT = 1 / 32;
export const NO_JOBS: WorkerJobOptions = { brokenSlots: [], bins: [], vending: [], spills: [] };
const FAR = { x: 1000, z: 1000 };

export const workerOpens = (id: DoorInteractableId) => mayOpen('worker', doorSpec(id)?.access ?? 'stall');
export const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
export const parkMiller = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

interface Leaf { pivot: THREE.Object3D; isOpen: boolean; closedAngle: number; openAngle: number }

/** The real arcade with its doors live and a shift's workers on their seats, as main.ts runs them. */
export async function workerArcade({ shift = 1, seed = 7 } = {}) {
  // Left in place: a reporter's marker is drawn on the first report.
  createMock2dDocument();
  const built = await buildArcade();
  const { world, interactables, populated, doors } = built;
  rememberWalks(interactables);
  // The mock canvases record every draw call, and nobody looks at the screens.
  clearCabinetScreenUpdaters();
  clearLiveScreenTextures();
  Object.assign(world, { cabinetAnchors: populated.cabinetAnchors });
  const opened: DoorInteractableId[] = [];
  const graph = createWorkerNavigationGraph();
  const scene = new THREE.Scene();
  const workers = await WorkerManager.create(scene, new AssetRegistry(), graph, interactables, {
    canOpen: workerOpens,
    isOpen: (id) => world.isDoorOpen(id),
    open: (id) => { opened.push(id); world.openDoorForWorker(id); },
    inDoorway: (p) => world.isInDoorway(p),
  }, parkMiller(seed));
  const sites = world.getWorkerSites();
  workers.reset(shift, sites);
  const state = createInitialState(() => 0.5);
  const leafOf = (id: string) => doors.get(id) as Leaf;
  /** The leaf has come to rest. */
  const settled = (id: string) => {
    const leaf = leafOf(id);
    return Math.abs(leaf.pivot.rotation.y - (leaf.isOpen ? leaf.openAngle : leaf.closedAngle)) < 0.01;
  };
  const doorsStep = (staff: readonly XZ[], dt = DT) => {
    world.updateOuterDoorTraffic([], FAR, staff, dt);
    world.update(dt, state);
  };
  /** One frame. `holders` stand about like staff and hold doors. */
  const step = (options: WorkerJobOptions = NO_JOBS, holders: readonly XZ[] = [], crowd?: CrowdContext) => {
    const events = workers.update(DT, options, crowd);
    doorsStep([...workers.getAgents(), ...holders]);
    return events;
  };
  /** Every door but the stalls' shut, or open and at rest. */
  const setDoors = (open: boolean) => {
    const outer = DOOR_SPECS.filter(({ access }) => access !== 'stall');
    if (open) for (const { id } of outer) world.openDoorForWorker(id);
    for (let i = 0; i < 8; i++) doorsStep(open ? outer.map(({ doorway }) => doorway) : [], 1);
  };
  return { ...built, workers, sites, graph, scene, state, opened, step, doorsStep, setDoors, settled, leafOf };
}

/** Puts a worker on his feet at `at`, with nothing to do for a while. */
export function standAt(w: Readonly<WorkerAgent>, at: XZ): void {
  Object.assign(w, {
    x: at.x, z: at.z, floor: floorOf(at), seated: false, seat: null, mode: 'resting', timer: 1000, job: null, priority: null,
    prop: null, path: [],
    steer: { ox: 0, oz: 0, legFrom: placeOf(at), legTo: null, aside: null, asideLeft: 0, playerWait: 0 },
  });
}
