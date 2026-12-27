import { describe, it, expect } from 'vitest';
import {
  advanceShiftLoan,
  borrowFromLoanShark,
  createInitialLoanState,
  repayLoanShark,
} from '../../src/sim/loanShark';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { LOCAL_PLAYER_ID, LOAN_SHARK_CONFIG } from '../../src/sim/config';
import type { GameState } from '../../src/sim/types';
import { withCash } from './testHelpers';

function shiftState(overrides: Partial<GameState> = {}): GameState {
  const base = withCash(createInitialState(), 1000);
  return { ...base, phase: 'shift', ...overrides };
}

describe('Loan Shark sim (100% Cash-only)', () => {
  it('createInitialLoanState initializes zeroed debt state', () => {
    expect(createInitialLoanState()).toEqual({
      debtCents: 0,
      overdueShifts: 0,
      borrowedThisShift: false,
      lastGarnishedCents: 0,
    });
  });

  it('allows borrowing $5, $10, or $15 presets during shift, sets 2x debt, and never modifies quota or tickets', () => {
    for (const principal of LOAN_SHARK_CONFIG.loanPresetsCents) {
      const start = shiftState({ tickets: 123, quota: 500 });
      const next = borrowFromLoanShark(start, LOCAL_PLAYER_ID, principal);

      expect(next.players[LOCAL_PLAYER_ID].cashCents).toBe(1000 + principal);
      expect(next.players[LOCAL_PLAYER_ID].loan).toEqual({
        debtCents: principal * 2,
        overdueShifts: 0,
        borrowedThisShift: true,
        lastGarnishedCents: 0,
      });
      expect(next.tickets).toBe(123);
      expect(next.quota).toBe(500);
    }
  });

  it('rejects borrowing non-preset amounts, when already in debt, outside shift, or during an active session', () => {
    const start = shiftState();

    // Non-preset amount
    expect(borrowFromLoanShark(start, LOCAL_PLAYER_ID, 750)).toBe(start);
    expect(borrowFromLoanShark(start, LOCAL_PLAYER_ID, 0)).toBe(start);
    expect(borrowFromLoanShark(start, LOCAL_PLAYER_ID, -500)).toBe(start);

    // Outside shift (pre_shift, report, fired)
    const preShift = createInitialState();
    expect(borrowFromLoanShark(preShift, LOCAL_PLAYER_ID, 500)).toBe(preShift);

    // Already in debt
    const inDebt = borrowFromLoanShark(start, LOCAL_PLAYER_ID, 500);
    expect(borrowFromLoanShark(inDebt, LOCAL_PLAYER_ID, 500)).toBe(inDebt);

    // During active arcade machine play
    const inArcade = dispatch(start, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(borrowFromLoanShark(inArcade, LOCAL_PLAYER_ID, 500)).toBe(inArcade);

    // During active blackjack hand
    const inBj: GameState = {
      ...start,
      players: {
        ...start.players,
        [LOCAL_PLAYER_ID]: {
          ...start.players[LOCAL_PLAYER_ID],
          blackjack: {
            ...start.players[LOCAL_PLAYER_ID].blackjack,
            phase: 'player_turn',
          },
        },
      },
    };
    expect(borrowFromLoanShark(inBj, LOCAL_PLAYER_ID, 500)).toBe(inBj);

    // During pending roulette bets
    const inRoulette: GameState = {
      ...start,
      players: {
        ...start.players,
        [LOCAL_PLAYER_ID]: {
          ...start.players[LOCAL_PLAYER_ID],
          roulette: {
            ...start.players[LOCAL_PLAYER_ID].roulette,
            pendingBets: [
              { id: 'b1', betType: 'red', amountCents: 100 },
            ],
          },
        },
      },
    };
    expect(borrowFromLoanShark(inRoulette, LOCAL_PLAYER_ID, 500)).toBe(inRoulette);
  });

  it('supports partial and full repayment during pre_shift and shift, clamping to min(amount, debt, cash)', () => {
    const start = shiftState({ tickets: 250, quota: 500 });
    const borrowed = borrowFromLoanShark(start, LOCAL_PLAYER_ID, 500); // cash=1000, debt=1000

    // Partial repayment of $5.00
    const partial = repayLoanShark(borrowed, LOCAL_PLAYER_ID, 500);
    expect(partial.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(partial.players[LOCAL_PLAYER_ID].loan.debtCents).toBe(500);
    expect(partial.tickets).toBe(250);
    expect(partial.quota).toBe(500);

    // Full repayment in pre_shift with overpayment clamped to remaining debt
    const preShiftOverdue: GameState = {
      ...partial,
      phase: 'pre_shift',
      players: {
        ...partial.players,
        [LOCAL_PLAYER_ID]: {
          ...partial.players[LOCAL_PLAYER_ID],
          loan: {
            ...partial.players[LOCAL_PLAYER_ID].loan,
            overdueShifts: 2,
          },
        },
      },
    };
    const cleared = repayLoanShark(preShiftOverdue, LOCAL_PLAYER_ID, 9999);
    expect(cleared.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
    expect(cleared.players[LOCAL_PLAYER_ID].loan.debtCents).toBe(0);
    expect(cleared.players[LOCAL_PLAYER_ID].loan.overdueShifts).toBe(0);

    // Clamping to available cash when cash < debt and cash < amount
    const lowCash: GameState = {
      ...borrowed,
      players: {
        ...borrowed.players,
        [LOCAL_PLAYER_ID]: {
          ...borrowed.players[LOCAL_PLAYER_ID],
          cashCents: 300,
        },
      },
    };
    const paidAllCash = repayLoanShark(lowCash, LOCAL_PLAYER_ID, 1000);
    expect(paidAllCash.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(paidAllCash.players[LOCAL_PLAYER_ID].loan.debtCents).toBe(700);
  });

  it('rejects repayment when no debt, invalid amount, zero cash, or in report/fired phase', () => {
    const start = shiftState();
    expect(repayLoanShark(start, LOCAL_PLAYER_ID, 500)).toBe(start);

    const borrowed = borrowFromLoanShark(start, LOCAL_PLAYER_ID, 500);
    expect(repayLoanShark(borrowed, LOCAL_PLAYER_ID, 0)).toBe(borrowed);
    expect(repayLoanShark(borrowed, LOCAL_PLAYER_ID, -100)).toBe(borrowed);

    const reportPhase: GameState = { ...borrowed, phase: 'report' };
    expect(repayLoanShark(reportPhase, LOCAL_PLAYER_ID, 500)).toBe(reportPhase);

    const zeroCash: GameState = {
      ...borrowed,
      players: {
        ...borrowed.players,
        [LOCAL_PLAYER_ID]: {
          ...borrowed.players[LOCAL_PLAYER_ID],
          cashCents: 0,
        },
      },
    };
    expect(repayLoanShark(zeroCash, LOCAL_PLAYER_ID, 500)).toBe(zeroCash);
  });

  it('advanceShiftLoan applies no extra interest or garnishment on first shift after borrowing, then +50% interest and garnishment of half the carried cash at overdueShifts >= 2', () => {
    // Zero debt -> clean reset, all the cash kept
    const clean = advanceShiftLoan(createInitialLoanState(), 1000);
    expect(clean).toEqual({
      nextLoan: createInitialLoanState(),
      remainingCashCents: 1000,
      garnishedCents: 0,
    });

    // Borrowed $5 (debt $10) in Shift 1 -> advancing to Shift 2 (overdueShifts 0 -> 1)
    const shift1Loan = {
      debtCents: 1000,
      overdueShifts: 0,
      borrowedThisShift: true,
      lastGarnishedCents: 0,
    };
    const shift2 = advanceShiftLoan(shift1Loan, 1000);
    expect(shift2.garnishedCents).toBe(0);
    expect(shift2.remainingCashCents).toBe(1000);
    expect(shift2.nextLoan).toEqual({
      debtCents: 1000,
      overdueShifts: 1,
      borrowedThisShift: false,
      lastGarnishedCents: 0,
    });

    // Unpaid through Shift 2 -> advancing to Shift 3 (overdueShifts 1 -> 2, carrying $11.00 = 1100)
    // Debt compounds +50%: 1000 * 1.5 = 1500
    // Max garnish: floorToHalfDollar(1100 * 0.5) = 550
    const shift3 = advanceShiftLoan(shift2.nextLoan, 1100);
    expect(shift3.garnishedCents).toBe(550);
    expect(shift3.remainingCashCents).toBe(550);
    expect(shift3.nextLoan).toEqual({
      debtCents: 950,
      overdueShifts: 2,
      borrowedThisShift: false,
      lastGarnishedCents: 550,
    });

    // When garnishment pays off the remaining debt completely, overdueShifts resets to 0
    const smallOverdue = {
      debtCents: 200,
      overdueShifts: 1,
      borrowedThisShift: false,
      lastGarnishedCents: 0,
    };
    // Compounds to 300, maxGarnish = 500 -> garnished = 300, debtAfter = 0, overdueShifts = 0
    const clearedByGarnish = advanceShiftLoan(smallOverdue, 1000);
    expect(clearedByGarnish.garnishedCents).toBe(300);
    expect(clearedByGarnish.remainingCashCents).toBe(700);
    expect(clearedByGarnish.nextLoan).toEqual({
      debtCents: 0,
      overdueShifts: 0,
      borrowedThisShift: false,
      lastGarnishedCents: 300,
    });
  });

  it('Frank takes half of everything owned, pockets first', () => {
    /** The shift after a report with this cash, $20 owed and one shift overdue. */
    const collect = (cashCents: number, stored: number, fine = 0, debtCents = 2000) => {
      const base = createInitialState(() => 0.5);
      const player = base.players[LOCAL_PLAYER_ID];
      const report: GameState = {
        ...base,
        phase: 'report',
        players: {
          [LOCAL_PLAYER_ID]: {
            ...player,
            cashCents,
            nextShiftDeductionCents: fine,
            locker: { ...player.locker, cashCents: stored },
            loan: { debtCents, overdueShifts: 1, borrowedThisShift: false, lastGarnishedCents: 0 },
          },
        },
      };
      const next = dispatch(report, { type: 'NEXT_SHIFT' }, () => 0.5).players[LOCAL_PLAYER_ID];
      return [next.cashCents, next.locker.cashCents, next.loan.lastGarnishedCents, next.loan.debtCents];
    };
    // Half of $14 is in the pockets.
    expect(collect(1000, 400)).toEqual([300, 400, 700, 2300]);
    // Half of $24: the $4 carried, then $8 from the locker.
    expect(collect(400, 2000)).toEqual([0, 1200, 1200, 1800]);
    // An empty pocket hides nothing, and he never takes more than the debt ($3 with interest).
    expect(collect(0, 2000)).toEqual([0, 1000, 1000, 2000]);
    expect(collect(100, 2000, 0, 200)).toEqual([0, 1800, 300, 0]);
    // The tool fine follows Frank and never reaches the locker.
    expect(collect(1000, 400, 100)).toEqual([200, 400, 700, 2300]);
    expect(collect(400, 2000, 100)).toEqual([0, 1200, 1200, 1800]);
  });

  it('wires LOAN_BORROW and LOAN_REPAY through engine dispatch', () => {
    let state = shiftState();
    state = dispatch(state, {
      type: 'LOAN_BORROW',
      playerId: LOCAL_PLAYER_ID,
      principalCents: 1000,
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(2000);
    expect(state.players[LOCAL_PLAYER_ID].loan.debtCents).toBe(2000);

    state = dispatch(state, {
      type: 'LOAN_REPAY',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 2000,
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(0);
    expect(state.players[LOCAL_PLAYER_ID].loan.debtCents).toBe(0);
  });
});
