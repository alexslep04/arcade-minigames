/**
 * A run as it can be saved between two shifts: on a passed shift's report, or on a prepared day.
 * `makeCheckpoint` saves a state, `readCheckpoint` takes back anything that was stored and refuses
 * what no run could have left, and `restoreRun` gives the state to play on with. Nothing is settled,
 * rolled or started here. Pure; draws no rng.
 *
 * Every field of `GameState` has its own line in the tables below, and the compiler asks for a new
 * one. Fields nobody knows are dropped. Amounts that are only a matter of balance (quotas, prices,
 * house records) are not compared with today's, so a change of balance spoils no save.
 */
import { createDeedState, isHeistOpen } from './arcadeDeed';
import { BACCARAT_DECK_COUNT, createInitialBaccaratState } from './baccarat';
import { createInitialBarBuffs } from './bar';
import { randomBreakdowns } from './cabinets';
import { createInitialCasinoWarState } from './casinoWar';
import {
  ACTIVE_SPOTS_PER_SHIFT, BLACKJACK_DECK_COUNT, CABINETS_PER_MACHINE, COUNTERFEITS_PER_SHIFT, CUSTOMER_NPC_COUNT,
  DEED_PAYMENTS, EVENTS, FENCE_DISGUISE_STOCK_SIZE, GLASSES_PER_JOB, JOB_REWARD_CENTS, JOBS_PER_SHIFT, LOCAL_PLAYER_ID,
  MACHINES, MAX_CARRIED_DISGUISES, SCAVENGE_SPOT_ZONES, SHIFT_DURATION_SECONDS, STOCKROOM_BOXES_PER_JOB,
  TOTAL_ARCADE_CABINET_SLOTS, UPGRADES,
} from './config';
import { isContrabandTool } from './contraband';
import { createCrimeState } from './crime';
import { createEmptyShiftStats, createInitialBlackjackState } from './engine';
import { isItemJobType, isJobItemFetched, TOOL_LABELS } from './equipment';
import { areEventsConflicting } from './events';
import { createHeistState } from './heist';
import { createInitialHighLowDiceState } from './highLowDice';
import {
  boardNumber, isBoardFinished, isExtraJob, jobId, jobsDoneThisShift, jobTargetCount, repairSlots, RESTORE_POWER_JOB_ID,
} from './jobs';
import { createInitialMoneyWheelState } from './moneyWheel';
import { createInitialPlinkoState } from './plinko';
import { createPowerState } from './power';
import { createInitialRouletteState } from './roulette';
import { shiftsWorked } from './runTotals';
import { createInitialScratchOffState } from './scratchOff';
import { createShelves } from './shelves';
import { createSecurityState } from './staffWing';
import { createInitialThreeCardMonteState } from './threeCardMonte';
import { TIPS, TIPS_PER_SHIFT } from './tips';
import type {
  CabinetEconomyState, Card, CustomerPurse, DailyChallenge, DeedState, DisguiseId, Find, GameState, HeistState, JobStatus,
  JobType, LoanSharkState, MachineId, PlayerShiftStats, PlayerState, PowerState, Rank, ScavengeSpot,
  SecurityKey, ShelvesState, ShiftJob, ShiftJobsState, ShiftReport, StaffState, Suit, UpgradeId, UpgradeLevels, Wallet,
} from './types';
import { carriedDisguises, DISGUISES, wearableDisguises } from './wardrobe';

type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

/** Where a run rests. A lost one ('fired') is over, and a shift under way is never saved. */
export type BoundaryPhase = 'pre_shift' | 'report';

/** Plain data, the same after a trip through JSON. */
export interface RunCheckpoint {
  readonly version: 1;
  readonly day: number;
  readonly phase: BoundaryPhase;
  /** To look at only: `restoreRun` gives a state to play with. */
  readonly state: DeepReadonly<GameState>;
}

/** Whether the run can be saved as it is now. */
export function canSaveRun(state: GameState): boolean {
  return makeCheckpoint(state) !== null;
}

/** The run as it is now, or null while it cannot be saved. Never throws; shares nothing with `state`. */
export function makeCheckpoint(state: GameState): RunCheckpoint | null {
  try {
    return readCheckpoint({ version: 1, day: state.shift, phase: state.phase, state: withClearedTables(state) });
  } catch {
    return null;
  }
}

/** A checkpoint out of anything at all, or null when it is not one. Never throws; shares nothing with `value`. */
export function readCheckpoint(value: unknown): RunCheckpoint | null {
  try {
    const { version, day, phase, state: saved } = plain(value);
    if (version !== 1) return null;
    const state = gameState(saved);
    return phase === state.phase && day === state.shift && holdsTogether(state)
      ? { version, day, phase: boundaryPhase(phase), state }
      : null;
  } catch {
    return null;
  }
}

/** A state to play on from there, new every time. */
export function restoreRun(checkpoint: RunCheckpoint): GameState {
  return structuredClone(checkpoint.state) as GameState;
}

/**
 * A report without the last bets, a hand left at clock-out and the drinks still working. `NEXT_SHIFT` puts
 * the same in their place without a look at them, except for the two shoes, so the run goes on no differently.
 */
function withClearedTables(state: GameState): GameState {
  if (state.phase !== 'report') return state;
  const players = Object.entries(state.players).map(([id, player]): [string, PlayerState] => [id, {
    ...player,
    blackjack: { ...createInitialBlackjackState(), shoe: player.blackjack.shoe },
    baccarat: { ...noBaccaratShoe(), shoe: player.baccarat.shoe },
    roulette: createInitialRouletteState(),
    highLowDice: createInitialHighLowDiceState(),
    moneyWheel: createInitialMoneyWheelState(),
    casinoWar: createInitialCasinoWarState(),
    plinko: createInitialPlinkoState(),
    threeCardMonte: createInitialThreeCardMonteState(),
    scratchOff: createInitialScratchOffState(),
    lastSlotsResult: null,
    barBuffs: createInitialBarBuffs(),
  }]);
  return { ...state, players: Object.fromEntries(players) };
}

// Checkers: each returns its own copy of a good value, and throws at any other.

type Checker<T> = (value: unknown) => T;

function refuse(): never {
  throw new Error('not a saved run');
}

/** The value as an object of JSON's kind: no array, no Map, no class of its own. */
function plain(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return refuse();
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null ? value as Record<string, unknown> : refuse();
}

/** One checker for every field of T, optional ones included; any other field is dropped. */
function object<T extends object>(fields: { [K in keyof T]-?: Checker<T[K]> }): Checker<T> {
  return (value) => {
    const from = plain(value);
    const copy: Partial<T> = {};
    for (const key of Object.keys(fields) as (keyof T & string)[]) {
      const field = fields[key](Object.hasOwn(from, key) ? from[key] : undefined);
      if (field !== undefined) copy[key] = field;
    }
    return copy as T;
  };
}

function list<T>(item: Checker<T>, min = 0, max = Infinity): Checker<T[]> {
  return (value) => (Array.isArray(value) && value.length >= min && value.length <= max ? Array.from(value, item) : refuse());
}

const isUnique = (values: readonly unknown[]): boolean => new Set(values).size === values.length;

/** A list with nothing in it twice. */
function setOf<T extends string>(item: Checker<T>, min?: number, max?: number): Checker<T[]> {
  const items = list(item, min, max);
  return (value) => {
    const copy = items(value);
    return isUnique(copy) ? copy : refuse();
  };
}

function oneOf<const T>(values: readonly T[]): Checker<T> {
  return (value) => (values.includes(value as T) ? value as T : refuse());
}

/** The names a type has, as the keys of a record that must have them all. */
const nameOf = <Name extends string>(names: Record<Name, unknown>): Checker<Name> => oneOf(Object.keys(names) as Name[]);

const nullable = <T>(check: Checker<T>): Checker<T | null> => (value) => (value === null ? null : check(value));
const optional = <T>(check: Checker<T>): Checker<T | undefined> => (value) => (value === undefined ? undefined : check(value));

/** Finite. JSON has no -0, so neither has a checkpoint: + 0 makes it 0. */
const number = (min: number, max: number): Checker<number> => (value) =>
  (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value + 0 : refuse());

/** A count, or cents: a debt or a quota left to grow may pass the safe integers. */
const whole = (max = Infinity, min = 0): Checker<number> => {
  const inRange = number(min, max);
  return (value) => (Number.isInteger(value) ? inRange(value) : refuse());
};

const text: Checker<string> = (value) => (typeof value === 'string' ? value : refuse());
const matching = (pattern: RegExp): Checker<string> => (value) => (pattern.test(text(value)) ? value as string : refuse());

/** Whether `value` has all that `expected` has, and its lists are no longer. */
function isLike(value: unknown, expected: unknown): boolean {
  if (typeof expected !== 'object' || expected === null) return value === expected;
  if (Array.isArray(expected)) {
    return Array.isArray(value) && value.length === expected.length && expected.every((item, i) => isLike(value[i], item));
  }
  const fields = plain(value);
  return Object.entries(expected).every(([key, field]) => Object.hasOwn(fields, key) && isLike(fields[key], field));
}

/** Only the value a shift starts with. */
const untouched = <T>(create: () => T): Checker<T> => (value) => {
  const fresh = create();
  return isLike(value, fresh) ? fresh : refuse();
};

// The tables.

const flag = oneOf([true, false]);
const count = whole();
const net = whole(Infinity, -Infinity);
const boundaryPhase = oneOf<BoundaryPhase>(['pre_shift', 'report']);
const machineId = nameOf(MACHINES);
const eventId = nameOf(EVENTS);
const toolId = nameOf(TOOL_LABELS);
const disguiseId = nameOf(DISGUISES);
const lastSlot = TOTAL_ARCADE_CABINET_SLOTS - 1;

/** One entry per cabinet slot. */
const perSlot = <T>(item: Checker<T>): Checker<T[]> => list(item, TOTAL_ARCADE_CABINET_SLOTS, TOTAL_ARCADE_CABINET_SLOTS);

const perMachine = object(Object.fromEntries(Object.keys(MACHINES).map((id) => [id, count])) as Record<MachineId, Checker<number>>);

const upgradeLevels = object(Object.fromEntries(
  Object.values(UPGRADES).map(({ id, maxLevel }) => [id, whole(maxLevel)]),
) as Record<UpgradeId, Checker<number>>) satisfies Checker<UpgradeLevels>;

const card = object<Card>({
  suit: nameOf<Suit>({ spades: 1, hearts: 1, diamonds: 1, clubs: 1 }),
  rank: nameOf<Rank>({ A: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, J: 1, Q: 1, K: 1 }),
});
const CARDS_PER_DECK = 52;

const noBaccaratShoe = () => ({ ...createInitialBaccaratState(() => 0), shoe: [] });

/** A table without a hand on it. What is left of its shoe is kept from shift to shift. */
function emptyTable<T extends { shoe: Card[] }>(create: () => T, decks: number): Checker<T> {
  const empty = untouched(create);
  const shoe = list(card, 0, decks * CARDS_PER_DECK);
  return (value) => {
    const table = plain(value);
    return { ...empty({ ...table, shoe: [] }), shoe: shoe(table.shoe) };
  };
}

/** `wallet_<shift it was hidden in>_<n>` */
const WALLET_ID = /^wallet_([1-9]\d*)_\d+$/;
const walletId = matching(WALLET_ID);
const shiftOfWallet = (id: string): number => Number(WALLET_ID.exec(id)?.[1]);
const wallets = list(object<Wallet>({ id: walletId, cashCents: count }));
const securityKeys = list(object<SecurityKey>({ shift: whole(Infinity, 1), maintenance: optional(oneOf([true])) }));

const shiftStats = object<PlayerShiftStats>({
  ticketsEarned: count,
  machinePlays: perMachine,
  machineTickets: perMachine,
  blackjackHandsPlayed: count,
  blackjackNetCents: net,
  rouletteSpins: count,
  rouletteNetCents: net,
  slotsSpins: count,
  slotsNetCents: net,
  casinoNetCents: net,
  freePlaysTriggered: count,
  refundsTriggered: count,
  cashSpentCents: count,
});

const player = object<PlayerState>({
  id: oneOf([LOCAL_PLAYER_ID]),
  // Every tool in hand went home as the shift ended.
  staff: object<StaffState>({ heldTool: oneOf([null]), overrideCards: count }),
  pockets: object<PlayerState['pockets']>({
    wallets,
    plushies: count,
    // Confiscated at every shift's end.
    securityKeys: list(refuse),
    radios: count,
    counterfeits: count,
  }),
  locker: object<PlayerState['locker']>({
    tool: nullable(toolId),
    wallets,
    plushies: count,
    disguises: setOf(disguiseId),
    securityKeys,
    cashCents: count,
    tickets: count,
    counterfeits: count,
  }),
  wardrobe: object<PlayerState['wardrobe']>({
    unlocked: setOf(disguiseId),
    equipped: disguiseId,
    wantedOutfitsThisShift: setOf(disguiseId),
    clawPaid: oneOf([false]),
  }),
  crime: object<PlayerState['crime']>({
    stolenCashCents: count,
    stolenTickets: count,
    arrestsThisShift: count,
    shakedownActive: oneOf([false]),
    alarmOutfit: oneOf([null]),
  }),
  tips: optional(setOf(oneOf(TIPS.map(({ id }) => id)), 1)),
  cashCents: count,
  nextShiftDeductionCents: count,
  penalty: object<PlayerState['penalty']>({ pendingNextShift: flag, activeThisShift: flag }),
  blackjack: emptyTable(createInitialBlackjackState, BLACKJACK_DECK_COUNT),
  roulette: untouched(createInitialRouletteState),
  baccarat: emptyTable(noBaccaratShoe, BACCARAT_DECK_COUNT),
  highLowDice: untouched(createInitialHighLowDiceState),
  moneyWheel: untouched(createInitialMoneyWheelState),
  casinoWar: untouched(createInitialCasinoWarState),
  plinko: untouched(createInitialPlinkoState),
  threeCardMonte: untouched(createInitialThreeCardMonteState),
  scratchOff: untouched(createInitialScratchOffState),
  lastSlotsResult: oneOf([null]),
  activeMachine: oneOf([null]),
  loan: object<LoanSharkState>({
    debtCents: count, overdueShifts: count, borrowedThisShift: flag, lastGarnishedCents: count,
  }),
  barBuffs: untouched(createInitialBarBuffs),
  shiftStats,
});

const FINDS: { [K in Find['kind']]: Checker<Extract<Find, { kind: K }>> } = {
  cash: object<Extract<Find, { kind: 'cash' }>>({ kind: oneOf(['cash']), cents: count }),
  tickets: object<Extract<Find, { kind: 'tickets' }>>({ kind: oneOf(['tickets']), tickets: count }),
  wallet: object<Extract<Find, { kind: 'wallet' }>>({ kind: oneOf(['wallet']), walletId, cashCents: count }),
};
const findKind = nameOf(FINDS);
const find: Checker<Find> = (value) => FINDS[findKind(plain(value).kind)](value);

const job = object<ShiftJob>({
  id: text,
  type: nameOf(JOB_REWARD_CENTS),
  target: count,
  status: nameOf<JobStatus>({ open: 1, done: 1 }),
  progress: count,
});

/** Only a passed shift's: the run goes on after no other. */
const shiftReport = object<ShiftReport>({
  shift: whole(Infinity, 1),
  quota: count,
  quotaMet: oneOf([true]),
  quotaWaived: optional(oneOf([true])),
  ticketsBeforeDeduction: count,
  excessTickets: count,
  ticketsCarriedOver: count,
  cashCarriedOverCents: count,
  counterfeitsCarriedOver: count,
  lockerCashCents: count,
  lockerTickets: count,
  lockerCounterfeits: count,
  timeRemainingSeconds: number(0, SHIFT_DURATION_SECONDS),
  ticketsEarned: count,
  machinePlays: perMachine,
  machineTickets: perMachine,
  casinoNetCents: net,
  blackjackNetCents: net,
  rouletteNetCents: net,
  slotsNetCents: net,
  freePlaysTriggered: count,
  refundsTriggered: count,
  title: text,
  remark: text,
  hrNote: text,
  jobsCompleted: count,
  equipmentFineCents: count,
  unreturnedTools: setOf(toolId),
  contraband: object<ShiftReport['contraband']>({
    skimmerTaken: flag, clippersTaken: flag, keysTaken: count, penaltyNextShift: flag,
  }),
});

/** Far more shifts than any quota lets a run have. Its quota takes a step of work for each. */
const MAX_DAY = 1000;

const gameState = object<GameState>({
  phase: boundaryPhase,
  shift: whole(MAX_DAY, 1),
  timeRemainingSeconds: number(0, SHIFT_DURATION_SECONDS),
  tickets: count,
  quota: count,
  deed: object<DeedState>({
    payments: oneOf([0, 1, 2, 3, 4]),
    paidThisBreak: flag,
    quotaStep: whole(MAX_DAY),
    owner: nullable(nameOf<NonNullable<DeedState['owner']>>({ bought: 1, stolen: 1 })),
  }),
  heist: object<HeistState>({
    code: nullable(matching(/^\d{4}$/)),
    dialsOpen: oneOf([0, 1, 2, 3]),
    deed: oneOf(['vault', 'gone']),
    sealed: flag,
  }),
  activeEvents: setOf(eventId),
  lastEvents: setOf(eventId),
  jackpotMachineId: nullable(machineId),
  machineSlotAssignment: perSlot(machineId),
  cabinetRecords: perSlot(count),
  cabinets: object<CabinetEconomyState>({
    coinBoxCents: perSlot(count),
    hopperTickets: perSlot(count),
    hopperPulledTickets: perSlot(count),
    broken: perSlot(flag),
    boostRunsLeft: perSlot(count),
    // The clock steps it down an interval at a time, so a wild one would never let go.
    nextBreakdownAtSeconds: number(-SHIFT_DURATION_SECONDS, SHIFT_DURATION_SECONDS),
  }),
  jobs: object<ShiftJobsState>({
    // The board's own, then the power's.
    list: list(job, JOBS_PER_SHIFT, JOBS_PER_SHIFT + 1),
    bonusAwarded: flag,
    previousRepairSlots: list(whole(lastSlot)),
    board: optional(whole(Infinity, 1)),
    doneOnEarlierBoards: optional(count),
  }),
  shelves: object<ShelvesState>({
    seed: count,
    // Cleared at every shift's end.
    stored: (value) => (Object.keys(plain(value)).length === 0 ? {} : refuse()),
  }),
  scavenge: object<GameState['scavenge']>({
    spots: list(object<ScavengeSpot>({
      spot: whole(SCAVENGE_SPOT_ZONES.length - 1), find, found: flag,
    }), ACTIVE_SPOTS_PER_SHIFT, ACTIVE_SPOTS_PER_SHIFT),
  }),
  fence: object<GameState['fence']>({
    walletPriceCents: count,
    stock: list(object<GameState['fence']['stock'][number]>({ disguiseId, priceCents: count }), 0, FENCE_DISGUISE_STOCK_SIZE),
    cardSold: flag,
    counterfeitsSold: whole(COUNTERFEITS_PER_SHIFT),
    tipsSold: optional(whole(TIPS_PER_SHIFT, 1)),
  }),
  purses: list(object<CustomerPurse>({
    cash: count,
    tickets: count,
    cashLeft: count,
    ticketsLeft: count,
    coin: nameOf<CustomerPurse['coin']>({ cash: 1, tickets: 1 }),
  }), CUSTOMER_NPC_COUNT, CUSTOMER_NPC_COUNT),
  security: object<GameState['security']>({
    guardsLifted: setOf(text),
    safeCracked: flag,
    drawerTaken: flag,
    stockroomTaken: flag,
    evidence: object<GameState['security']['evidence']>({ cashCents: count, tickets: count, wallets }),
  }),
  // Both come back on as a shift ends.
  power: object<PowerState>({ outage: oneOf([false]), powerCut: flag, camerasDown: oneOf([false]), camerasCut: flag }),
  dailyChallenge: object<DailyChallenge>({ machineId, targetScore: count, awarded: flag }),
  upgrades: upgradeLevels,
  teamArcadePlaysThisRun: count,
  teamArcadePlaysThisShift: count,
  teamMachinePlaysThisShift: perMachine,
  players: (value) => {
    const players = plain(value);
    // Anybody else would be lost without a word.
    return Object.keys(players).length === 1 ? { [LOCAL_PLAYER_ID]: player(players[LOCAL_PLAYER_ID]) } : refuse();
  },
  lastReport: nullable(shiftReport),
  totalTicketsEarned: count,
  totalCashGambledCents: count,
  runTotals: object<GameState['runTotals']>({ cashEarnedCents: count, jobsDone: count, timesCaught: count }),
});

// What the fields must be to each other.

function holdsTogether(state: GameState): boolean {
  const me = state.players[LOCAL_PLAYER_ID];
  return isDayLaidOut(state) && isDeedSound(state) && areJobsSound(state) && areThingsInOnePlace(state, me)
    && (state.phase === 'pre_shift' ? isPrepared(state, me) : isSettled(state, me));
}

/** Two or three cabinets of every game, the shelves that go with them, and events that go together. */
function isDayLaidOut({ shift, machineSlotAssignment: slots, shelves, activeEvents, jackpotMachineId }: GameState): boolean {
  return Object.keys(MACHINES).every((id) => {
    const extra = slots.filter((slot) => slot === id).length - CABINETS_PER_MACHINE;
    return extra === 0 || extra === 1;
  })
    && shelves.seed === createShelves(shift, slots).seed
    && !activeEvents.some((a) => activeEvents.some((b) => areEventsConflicting(a, b)))
    && activeEvents.includes('jackpot_night') === (jackpotMachineId !== null);
}

function isDeedSound(state: GameState): boolean {
  const { shift, deed, heist } = state;
  const { payments, paidThisBreak, quotaStep, owner } = deed;
  const escaped = heist.deed === 'gone';
  return payments < shift
    && (owner === 'bought') === (payments === DEED_PAYMENTS)
    // The vault opens with the last payment but one.
    && (owner !== 'stolen' || isHeistOpen({ ...state, deed: { ...deed, owner: null } }))
    && (!paidThisBreak || payments > 0)
    // A payment or the escape sends the quota back; else it climbs with the days.
    && (isLike(deed, { ...createDeedState(), quotaStep }) ? quotaStep === shift : quotaStep <= shift)
    && escaped === (quotaStep === 0)
    && (!escaped || owner === 'stolen')
    && escaped === (heist.dialsOpen === 3)
    && !(heist.sealed && heist.dialsOpen > 0)
    && (escaped || isHeistOpen(state) || isLike(heist, createHeistState()));
}

/** The most `progress` a job of this type reaches. */
function fullProgress(type: JobType): number {
  if (type === 'collect_glasses') return GLASSES_PER_JOB;
  if (type === 'restock_stockroom') return 2 * STOCKROOM_BOXES_PER_JOB;
  return isItemJobType(type) ? 1 : 0;
}

function areJobsSound(state: GameState): boolean {
  const { jobs, cabinets, power } = state;
  const board = boardNumber(jobs);
  return jobs.list.every((each, i) => {
    const extra = i >= JOBS_PER_SHIFT;
    return isExtraJob(each) === extra
      && each.id === (extra ? RESTORE_POWER_JOB_ID : jobId(board, i))
      && each.target < jobTargetCount(each.type, TOTAL_ARCADE_CABINET_SLOTS)
      && each.progress <= fullProgress(each.type)
      && (!extra || power.powerCut);
  })
    && isUnique(jobs.list.map(({ type, target }) => `${type} ${target}`))
    // One pair of hands: one load, or some glasses.
    && jobs.list.filter((each) => each.status === 'open' && isJobItemFetched(each)).length <= 1
    && repairSlots(jobs.list.filter(({ status }) => status === 'open')).every((slot) => cabinets.broken[slot])
    && jobs.bonusAwarded === isBoardFinished(state)
    && jobs.doneOnEarlierBoards === (jobs.board === undefined ? undefined : board * JOBS_PER_SHIFT);
}

/** Nothing is in two places, and nothing is from a shift not yet worked. Hands and shelves are empty already. */
function areThingsInOnePlace(state: GameState, me: PlayerState): boolean {
  const { scavenge: { spots }, security: { evidence }, shift, lastReport, fence } = state;
  const { pockets, locker, wardrobe } = me;
  const worked = shiftsWorked(state);
  const held = [...pockets.wallets, ...locker.wallets, ...evidence.wallets].map(({ id }) => id);
  const today = spots.flatMap((spot) => (spot.find.kind === 'wallet' ? [{ id: spot.find.walletId, found: spot.found }] : []));
  const owns = (id: DisguiseId): boolean => wardrobe.unlocked.includes(id);
  const taken = lastReport?.contraband;
  return isUnique([...held, ...today.filter(({ found }) => !found).map(({ id }) => id)])
    && held.every((id) => shiftOfWallet(id) <= worked)
    && today.every(({ id }) => shiftOfWallet(id) === shift)
    && isUnique(spots.map(({ spot }) => spot))
    && locker.securityKeys.every((key) => key.shift <= worked)
    // Any other tool went home from the locker.
    && (locker.tool === null || isContrabandTool(locker.tool))
    && !(taken?.skimmerTaken && locker.tool === 'skimmer')
    && !(taken?.clippersTaken && locker.tool === 'wireClippers')
    && owns('default')
    && locker.disguises.every((id) => id !== 'default' && owns(id))
    && wearableDisguises(me).includes(wardrobe.equipped)
    && carriedDisguises(me).length <= MAX_CARRIED_DISGUISES
    && isUnique(fence.stock.map((item) => item.disguiseId));
}

/** A day nobody has started: what a shift changes is as `NEXT_SHIFT` or `START_RUN` leaves it. */
function isPrepared(state: GameState, me: PlayerState): boolean {
  const { shift, lastReport, jobs, cabinets, fence } = state;
  const stats = createEmptyShiftStats();
  return state.timeRemainingSeconds === SHIFT_DURATION_SECONDS
    && (shift === 1 ? lastReport === null : lastReport?.shift === shift - 1)
    && isLike(state.heist, createHeistState())
    && isLike(state.security, createSecurityState())
    && isLike(state.power, createPowerState())
    && state.teamArcadePlaysThisShift === 0
    && isLike(state.teamMachinePlaysThisShift, stats.machinePlays)
    && !state.dailyChallenge.awarded
    && !fence.cardSold && fence.counterfeitsSold === 0 && fence.tipsSold === undefined
    && state.purses.every((purse) => purse.cashLeft === purse.cash && purse.ticketsLeft === purse.tickets)
    && state.scavenge.spots.every(({ found }) => !found)
    && jobs.board === undefined && jobs.list.length === JOBS_PER_SHIFT
    && jobs.list.every(({ status, progress }) => status === 'open' && progress === 0)
    && randomBreakdowns(state).length === 0
    && [...cabinets.boostRunsLeft, ...cabinets.hopperPulledTickets].every((n) => n === 0)
    && isLike(me.crime, createCrimeState())
    && isLike(me.shiftStats, stats)
    && me.wardrobe.wantedOutfitsThisShift.length === 0
    && me.nextShiftDeductionCents === 0
    && !me.penalty.pendingNextShift
    && !me.loan.borrowedThisShift;
}

/** A passed shift, settled once: its report says what the state holds. */
function isSettled(state: GameState, me: PlayerState): boolean {
  const { lastReport: report, quota, runTotals } = state;
  if (!report) return false;
  const waived = report.quotaWaived === true;
  return report.shift === state.shift
    && report.quota === quota
    && report.timeRemainingSeconds === state.timeRemainingSeconds
    && waived === (state.heist.deed === 'gone')
    && report.excessTickets === report.ticketsBeforeDeduction - (waived ? 0 : quota)
    && report.ticketsCarriedOver === state.tickets
    && report.cashCarriedOverCents === me.cashCents
    && report.counterfeitsCarriedOver === me.pockets.counterfeits
    && report.lockerCashCents === me.locker.cashCents
    && report.lockerTickets === me.locker.tickets
    && report.lockerCounterfeits === me.locker.counterfeits
    && report.equipmentFineCents === me.nextShiftDeductionCents
    && report.contraband.penaltyNextShift === me.penalty.pendingNextShift
    && report.jobsCompleted === jobsDoneThisShift(state)
    // The report copies most of the shift's numbers; written over it, they change nothing.
    && isLike({ ...report, ...me.shiftStats }, report)
    && runTotals.jobsDone >= report.jobsCompleted
    && runTotals.timesCaught >= me.crime.arrestsThisShift;
}
