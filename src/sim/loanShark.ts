import { LOAN_SHARK_CONFIG } from './config';
import { ownedCashCents, spendCash } from './savings';
import type { GameState, LoanSharkState, PlayerId, PlayerState } from './types';

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

function floorHalfDollar(cents: number): number {
  return Math.floor(cents / 50) * 50;
}

export function createInitialLoanState(): LoanSharkState {
  return {
    debtCents: 0,
    overdueShifts: 0,
    borrowedThisShift: false,
    lastGarnishedCents: 0,
  };
}

/**
 * Cash-only Loan Shark borrowing. Never modifies state.quota or state.tickets.
 */
export function borrowFromLoanShark(
  state: GameState,
  playerId: PlayerId,
  principalCents: number,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn' ||
    player.roulette.pendingBets.length > 0
  ) {
    return state;
  }
  if (player.loan.debtCents > 0) {
    return state;
  }
  if (!LOAN_SHARK_CONFIG.loanPresetsCents.includes(principalCents)) {
    return state;
  }

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + principalCents,
        loan: {
          debtCents: principalCents * LOAN_SHARK_CONFIG.initialDebtMultiplier,
          overdueShifts: 0,
          borrowedThisShift: true,
          lastGarnishedCents: 0,
        },
      },
    },
  };
}

/**
 * Cash-only Loan Shark repayment. Valid during pre_shift or shift.
 * Never modifies state.quota or state.tickets.
 */
export function repayLoanShark(
  state: GameState,
  playerId: PlayerId,
  amountCents: number,
): GameState {
  if (state.phase !== 'pre_shift' && state.phase !== 'shift') {
    return state;
  }
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn' ||
    player.roulette.pendingBets.length > 0
  ) {
    return state;
  }
  if (player.loan.debtCents <= 0 || player.cashCents <= 0) {
    return state;
  }

  const paid = Math.min(
    Math.floor(amountCents),
    player.loan.debtCents,
    player.cashCents,
  );
  if (paid <= 0) {
    return state;
  }

  const nextDebt = player.loan.debtCents - paid;

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - paid,
        loan: {
          ...player.loan,
          debtCents: nextDebt,
          overdueShifts: nextDebt === 0 ? 0 : player.loan.overdueShifts,
        },
      },
    },
  };
}

/**
 * Advances a player's Loan Shark balance across a shift transition.
 * - First shift after borrowing (nextOverdue === 1): 2x due date, no extra compounding yet.
 * - Subsequent overdue shifts (nextOverdue >= 2): +50% interest rounded to nearest $0.50,
 *   and Frank takes up to half (floored to $0.50) of the cash the player owns, locker included.
 */
export function advanceShiftLoan(
  loan: LoanSharkState,
  ownedCents: number,
): {
  nextLoan: LoanSharkState;
  remainingCashCents: number;
  garnishedCents: number;
} {
  if (loan.debtCents <= 0) {
    return {
      nextLoan: createInitialLoanState(),
      remainingCashCents: ownedCents,
      garnishedCents: 0,
    };
  }

  const nextOverdue = loan.overdueShifts + 1;
  const debtWithInterest =
    nextOverdue >= 2
      ? roundHalfDollar(
          loan.debtCents * (1 + LOAN_SHARK_CONFIG.overdueInterestRate),
        )
      : loan.debtCents;

  let garnished = 0;
  if (nextOverdue >= LOAN_SHARK_CONFIG.garnishAfterOverdueShifts) {
    const maxGarnish = floorHalfDollar(
      ownedCents * LOAN_SHARK_CONFIG.garnishCashRate,
    );
    garnished = Math.min(maxGarnish, debtWithInterest, ownedCents);
  }

  const debtAfter = debtWithInterest - garnished;
  const remainingCashCents = ownedCents - garnished;

  return {
    nextLoan: {
      debtCents: debtAfter,
      overdueShifts: debtAfter === 0 ? 0 : nextOverdue,
      borrowedThisShift: false,
      lastGarnishedCents: garnished,
    },
    remainingCashCents,
    garnishedCents: garnished,
  };
}

/** `advanceShiftLoan` for a player: Frank empties the pockets before he opens the locker. */
export function collectLoan(player: PlayerState): PlayerState {
  const { nextLoan, garnishedCents } = advanceShiftLoan(player.loan, ownedCashCents(player));
  // Never null: he takes at most half of what is owned.
  const paid = spendCash(player, garnishedCents) ?? player;
  return { ...paid, loan: nextLoan };
}
