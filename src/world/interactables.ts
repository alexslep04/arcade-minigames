import * as THREE from 'three';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID, MACHINES } from '../sim/config';
import {
  getEffectiveMachineCostCents,
  isBankrupt,
  isNextArcadePlayFree,
} from '../sim/engine';
import type { GameState, MachineId } from '../sim/types';

export type SlotInteractableId = 'slots_0' | 'slots_1' | 'slots_2';

export type BlackjackSeatId =
  | 'blackjack_seat_0'
  | 'blackjack_seat_1'
  | 'blackjack_seat_2';

export type RouletteSeatId =
  | 'roulette_seat_0'
  | 'roulette_seat_1'
  | 'roulette_seat_2';

export type InteractableId =
  | 'manager'
  | 'prize_counter'
  | MachineId
  | BlackjackSeatId
  | RouletteSeatId
  | SlotInteractableId
  | 'loan_shark';

export interface InteractableHit {
  id: InteractableId;
  prompt: string;
  actionable: boolean;
}

const MACHINE_ID_SET = new Set<string>(ALL_MACHINE_IDS);

export function isMachineInteractableId(id: InteractableId): id is MachineId {
  return MACHINE_ID_SET.has(id);
}

export function isBlackjackSeatId(id: InteractableId): id is BlackjackSeatId {
  return (
    id === 'blackjack_seat_0' ||
    id === 'blackjack_seat_1' ||
    id === 'blackjack_seat_2'
  );
}

export function isRouletteSeatId(id: InteractableId): id is RouletteSeatId {
  return (
    id === 'roulette_seat_0' ||
    id === 'roulette_seat_1' ||
    id === 'roulette_seat_2'
  );
}

export function isSlotInteractableId(
  id: InteractableId,
): id is SlotInteractableId {
  return id === 'slots_0' || id === 'slots_1' || id === 'slots_2';
}

const INTERACT_RANGE_METERS = 3.0;
const CENTER_NDC = new THREE.Vector2(0, 0);

const LOAN_SHARK_PROMPT =
  'Frank (Lucky Lounge Boss): "Keep winning, kid. We\'ll talk business soon."';

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function getSeatNumber(id: BlackjackSeatId | RouletteSeatId): number {
  const lastChar = id.charAt(id.length - 1);
  const parsed = Number.parseInt(lastChar, 10);
  return Number.isFinite(parsed) ? parsed + 1 : 1;
}

function findInteractableId(
  object: THREE.Object3D | null,
): InteractableId | null {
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
    if (id === 'loan_shark') {
      return {
        id,
        prompt: LOAN_SHARK_PROMPT,
        actionable: false,
      };
    }

    if (state.phase === 'pre_shift') {
      if (id === 'manager') {
        return {
          id,
          prompt: '[E] Clock In — Start Shift',
          actionable: true,
        };
      }
      if (id === 'prize_counter') {
        return {
          id,
          prompt: '[E] Prize Counter — Team Upgrades',
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Locked until Shift starts',
        actionable: false,
      };
    }

    // state.phase === 'shift'
    if (isMachineInteractableId(id)) {
      const label = MACHINES[id].name;
      const isJackpot =
        state.activeEvents.includes('jackpot_night') &&
        state.jackpotMachineId === id;
      const jackpotSuffix = isJackpot ? ' ★ 2.5x' : '';

      if (isNextArcadePlayFree(state)) {
        return {
          id,
          prompt: `[E] Play ${label} — FREE (Loyalty Card)${jackpotSuffix}`,
          actionable: true,
        };
      }
      if (isNextArcadePlayFree(state, id)) {
        return {
          id,
          prompt: `[E] Play ${label} — FREE (Free Samples)${jackpotSuffix}`,
          actionable: true,
        };
      }

      const costCents = getEffectiveMachineCostCents(state, id);
      const cashCents = state.players[playerId]?.cashCents ?? 0;
      const price = formatDollars(costCents);
      if (cashCents >= costCents) {
        return {
          id,
          prompt: `[E] Play ${label} — ${price}${jackpotSuffix}`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: `Play ${label} — ${price} (Not enough cash)`,
        actionable: false,
      };
    }

    if (isBlackjackSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at Blackjack — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (isRouletteSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at Roulette — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (isSlotInteractableId(id)) {
      return {
        id,
        prompt: '[E] Play Slots (Lucky Lounge)',
        actionable: true,
      };
    }

    if (id === 'prize_counter') {
      return {
        id,
        prompt: 'Prize Counter — Open during Pre-Shift only',
        actionable: false,
      };
    }

    // id === 'manager'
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
