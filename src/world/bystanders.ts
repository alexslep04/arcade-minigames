import type * as THREE from 'three';
import { displaced, type XZ } from './crowd';
import type { InteractableManager } from './interactables';
import type { NpcManager } from './npcs';
import type { WorkerManager } from './workers';

/** Everyone who may see the player do wrong and walk off to report it: the customers and the workers. */
export interface Bystanders {
  /** `rangeM`: how far they see; BYSTANDER_WITNESS_M if not given. */
  findWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string, rangeM?: number): string | null;
  hasWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string, rangeM?: number): boolean;
  turnToward(id: string, eye: THREE.Vector3): void;
  /** Where they are; a worker, where his body stands. */
  getAgent(id: string): Readonly<XZ> | null;
  startReport(id: string, target: XZ): boolean;
  endReport(id: string): void;
  cancelReport(id: string): void;
  reportWalkDone(id: string): boolean;
}

/** Asks the customers first, then the workers. A call about one person goes to whoever has them, by id. */
export function createBystanders(customers: NpcManager, workers: WorkerManager | null): Bystanders {
  const ownerOf = (id: string) => (id.startsWith('worker_') ? workers : customers);
  const findWitness: Bystanders['findWitness'] = (eye, world, excludeId, rangeM) =>
    (rangeM === undefined
      ? customers.findWitness(eye, world, excludeId)
      : customers.findWitness(eye, world, excludeId, undefined, rangeM)) ??
    workers?.findWitness(eye, world, excludeId, rangeM) ?? null;
  return {
    findWitness,
    hasWitness: (...asked) => findWitness(...asked) !== null,
    turnToward: (id, eye) => ownerOf(id)?.turnToward(id, eye),
    getAgent: (id) => {
      if (!id.startsWith('worker_')) return customers.getAgent(id);
      const worker = workers?.getAgent(id);
      return worker ? displaced(worker.steer, worker.x, worker.z) : null;
    },
    startReport: (id, target) => ownerOf(id)?.startReport(id, target) ?? false,
    endReport: (id) => ownerOf(id)?.endReport(id),
    cancelReport: (id) => ownerOf(id)?.cancelReport(id),
    reportWalkDone: (id) => ownerOf(id)?.reportWalkDone(id) ?? false,
  };
}
