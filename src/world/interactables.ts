import * as THREE from 'three';
import { LOCAL_PLAYER_ID } from '../sim/config';
import {
  getEffectiveMachineCostCents,
  isBankrupt,
  isNextArcadePlayFree,
} from '../sim/engine';
import type { GameState, MachineId } from '../sim/types';

export type InteractableId =
  | 'manager'
  | 'prize_counter'
  | 'snake'
  | 'brick_breaker'
  | 'blackjack';

export interface InteractableHit {
  id: InteractableId;
  prompt: string;
  actionable: boolean;
}

const INTERACT_RANGE_METERS = 2.8;
const CENTER_NDC = new THREE.Vector2(0, 0);

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function findInteractableId(object: THREE.Object3D | null): InteractableId | null {
  let current: THREE.Object3D | null = object;
  while (current) {
    const id = current.userData?.interactableId as InteractableId | undefined;
    if (id) {
      return id;
    }
    current = current.parent;
  }
  return null;
}

export class InteractableManager {
  private readonly raycaster = new THREE.Raycaster();
  private readonly objects = new Map<InteractableId, THREE.Object3D>();

  constructor() {
    this.raycaster.near = 0.05;
    this.raycaster.far = INTERACT_RANGE_METERS;
  }

  register(id: InteractableId, object: THREE.Object3D): void {
    object.userData.interactableId = id;
    this.objects.set(id, object);
  }

  update(
    camera: THREE.Camera,
    state: GameState,
    playerId: string = LOCAL_PLAYER_ID,
  ): InteractableHit | null {
    if (state.phase === 'report' || state.phase === 'fired') {
      return null;
    }

    const targets = Array.from(this.objects.values());
    if (targets.length === 0) {
      return null;
    }

    this.raycaster.setFromCamera(CENTER_NDC, camera);
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) {
      return null;
    }

    const id = findInteractableId(hits[0].object);
    if (!id) {
      return null;
    }

    return this.buildHit(id, state, playerId);
  }

  private buildHit(
    id: InteractableId,
    state: GameState,
    playerId: string,
  ): InteractableHit {
    if (state.phase === 'pre_shift') {
      switch (id) {
        case 'manager':
          return {
            id,
            prompt: '[E] Clock In — Start Shift',
            actionable: true,
          };
        case 'prize_counter':
          return {
            id,
            prompt: '[E] Prize Counter — Team Upgrades',
            actionable: true,
          };
        case 'snake':
        case 'brick_breaker':
        case 'blackjack':
          return {
            id,
            prompt: 'Locked until Shift starts',
            actionable: false,
          };
      }
    }

    // state.phase === 'shift'
    switch (id) {
      case 'snake':
      case 'brick_breaker': {
        const label = id === 'snake' ? 'Snake' : 'Brick Breaker';
        const machineId = id as MachineId;
        if (isNextArcadePlayFree(state)) {
          return {
            id,
            prompt: `[E] Play ${label} — FREE (Loyalty Card)`,
            actionable: true,
          };
        }
        if (isNextArcadePlayFree(state, machineId)) {
          return {
            id,
            prompt: `[E] Play ${label} — FREE (Free Samples)`,
            actionable: true,
          };
        }
        const costCents = getEffectiveMachineCostCents(state, machineId);
        const cashCents = state.players[playerId]?.cashCents ?? 0;
        const price = formatDollars(costCents);
        if (cashCents >= costCents) {
          return {
            id,
            prompt: `[E] Play ${label} — ${price}`,
            actionable: true,
          };
        }
        return {
          id,
          prompt: `Play ${label} — ${price} (Not enough cash)`,
          actionable: false,
        };
      }

      case 'blackjack':
        return {
          id,
          prompt: '[E] Play Blackjack (Lucky Lounge)',
          actionable: true,
        };

      case 'prize_counter':
        return {
          id,
          prompt: 'Prize Counter — Open during Pre-Shift only',
          actionable: false,
        };

      case 'manager': {
        if (state.tickets >= state.quota) {
          return {
            id,
            prompt: '[E] Clock Out Early — Quota Met!',
            actionable: true,
          };
        }
        if (isBankrupt(state, playerId)) {
          return {
            id,
            prompt: '[E] Clock Out — Out of Funds',
            actionable: true,
          };
        }
        return {
          id,
          prompt: 'Manager: "Hit your quota first!"',
          actionable: false,
        };
      }
    }
  }
}
