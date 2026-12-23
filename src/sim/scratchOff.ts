import { SCRATCH_PAYOUT_TABLE, SCRATCH_TIERS } from './config';
import type {
  GameState,
  PlayerId,
  PlayerState,
  Rng,
  ScratchOffState,
  ScratchPanelIndex,
  ScratchTierId,
} from './types';

export { SCRATCH_PAYOUT_TABLE, SCRATCH_TIERS };
export type { ScratchTierConfig } from './config';

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

export function createInitialScratchOffState(): ScratchOffState {
  return {
    phase: 'idle',
    tierId: null,
    ticketCostCents: 0,
    panels: null,
    revealed: [false, false, false],
    multiplier: 0,
    payoutCents: 0,
    credited: false,
  };
}

/** Weighted draw from SCRATCH_PAYOUT_TABLE. */
export function rollScratchMultiplier(rng: Rng = Math.random): number {
  const total = SCRATCH_PAYOUT_TABLE.reduce((sum, e) => sum + e.weight, 0);
  const roll = Math.max(0, Math.min(total - 1e-9, rng() * total));
  let cum = 0;
  for (const entry of SCRATCH_PAYOUT_TABLE) {
    cum += entry.weight;
    if (roll < cum) {
      return entry.multiplier;
    }
  }
  return SCRATCH_PAYOUT_TABLE[SCRATCH_PAYOUT_TABLE.length - 1].multiplier;
}

/** Three matching symbols = the prize multiplier; a 0x ticket shows a non-matching decoy set. */
function buildPanels(multiplier: number, rng: Rng): [number, number, number] {
  if (multiplier > 0) {
    return [multiplier, multiplier, multiplier];
  }
  const decoys = SCRATCH_PAYOUT_TABLE.map((e) => e.multiplier).filter((m) => m > 0);
  const pick = (): number =>
    decoys[Math.max(0, Math.min(decoys.length - 1, Math.floor(rng() * decoys.length)))];
  const a = pick();
  const b = pick();
  let c = pick();
  if (a === b && b === c) {
    c = decoys[(decoys.indexOf(c) + 1) % decoys.length];
  }
  return [a, b, c];
}

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

export function buyScratchTicket(
  state: GameState,
  playerId: PlayerId,
  tierId: ScratchTierId,
  rng: Rng = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn' ||
    player.roulette.pendingBets.length > 0 ||
    player.scratchOff.phase === 'scratching'
  ) {
    return state;
  }
  const tier = SCRATCH_TIERS.find((t) => t.id === tierId);
  if (!tier || tier.costCents > player.cashCents) {
    return state;
  }

  const multiplier = rollScratchMultiplier(rng);
  const payoutCents = roundHalfDollar(tier.costCents * multiplier);
  const panels = buildPanels(multiplier, rng);

  return withPlayer(
    { ...state, totalCashGambledCents: state.totalCashGambledCents + tier.costCents },
    {
      ...player,
      cashCents: player.cashCents - tier.costCents,
      scratchOff: {
        phase: 'scratching',
        tierId: tier.id,
        ticketCostCents: tier.costCents,
        panels,
        revealed: [false, false, false],
        multiplier,
        payoutCents,
        credited: false,
      },
      shiftStats: {
        ...player.shiftStats,
        cashSpentCents: player.shiftStats.cashSpentCents + tier.costCents,
        casinoNetCents: player.shiftStats.casinoNetCents - tier.costCents,
      },
    },
  );
}

/** Credits the predetermined prize exactly once (used on final reveal and shift expiry). */
export function settleScratchTicket(player: PlayerState): PlayerState {
  const so = player.scratchOff;
  if (so.phase !== 'scratching' || so.credited) {
    return player;
  }
  return {
    ...player,
    cashCents: player.cashCents + so.payoutCents,
    scratchOff: {
      ...so,
      phase: 'resolved',
      revealed: [true, true, true],
      credited: true,
    },
    shiftStats: {
      ...player.shiftStats,
      casinoNetCents: player.shiftStats.casinoNetCents + so.payoutCents,
    },
  };
}

export function revealScratchPanel(
  state: GameState,
  playerId: PlayerId,
  panelIndex: ScratchPanelIndex,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.scratchOff.phase !== 'scratching' ||
    (panelIndex !== 0 && panelIndex !== 1 && panelIndex !== 2) ||
    player.scratchOff.revealed[panelIndex]
  ) {
    return state;
  }
  const revealed = [...player.scratchOff.revealed] as [boolean, boolean, boolean];
  revealed[panelIndex] = true;
  const updated: PlayerState = {
    ...player,
    scratchOff: { ...player.scratchOff, revealed },
  };
  if (revealed.every(Boolean)) {
    return withPlayer(state, settleScratchTicket(updated));
  }
  return withPlayer(state, updated);
}

export function resetScratchOff(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (!player || player.scratchOff.phase === 'scratching') {
    return state;
  }
  return withPlayer(state, { ...player, scratchOff: createInitialScratchOffState() });
}
