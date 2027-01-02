/**
 * Plays whole runs through the real `dispatch`, at random but from a seed: for tests that need
 * the states a run can really reach between shifts. Not every move is possible; `dispatch` refuses those.
 */
import { isHeistOpen } from '../../src/sim/arcadeDeed';
import { GLASSES_PER_JOB, LOCAL_PLAYER_ID as P, LOAN_SHARK_CONFIG, SCAVENGE_SPOT_ZONES, UPGRADES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { TOOL_IDS } from '../../src/sim/equipment';
import { openBays } from '../../src/sim/shelves';
import { tipOffers } from '../../src/sim/tips';
import { DISGUISES } from '../../src/sim/wardrobe';
import type { Action, DisguiseId, DrinkId, GameState, GuardLoot, JobType, Rng, ShelfBayId, ShiftJob, ToolId, UpgradeId } from '../../src/sim/types';

/** The same numbers from 0 to 1 for the same seed. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LOOT: readonly GuardLoot[] = ['bust', 'radio', 'keycard', 'cash'];
const DRINKS: readonly DrinkId[] = ['espresso', 'liquid_luck', 'double_shot', 'cold_brew', 'lounge_lizard', 'high_roller', 'tap_water'];
const OUTFITS = Object.keys(DISGUISES) as DisguiseId[];

const JOB_TOOLS: Partial<Record<JobType, ToolId>> = {
  repair: 'toolkit', unjam_claw: 'toolkit', clean_spill: 'mop', repair_jukebox: 'jukeboxKey', unclog_toilet: 'plunger',
  restore_power: 'repairKit',
};

function emptyHands(s: GameState): Action[] {
  const held = s.players[P].staff.heldTool;
  return held ? [{ type: 'RETURN_TOOL', playerId: P, tool: held }] : [];
}

/** All it takes to do a job with empty hands. */
function jobSteps({ id: jobId, type }: ShiftJob): Action[] {
  const from = { playerId: P } as const;
  const tool = JOB_TOOLS[type];
  if (tool) return [{ type: 'TAKE_TOOL', ...from, tool }, { type: 'JOB_COMPLETE', ...from, jobId }, { type: 'RETURN_TOOL', ...from, tool }];
  if (type !== 'collect_glasses') return [{ type: 'JOB_TAKE_ITEM', ...from, jobId }, { type: 'JOB_DELIVER_ITEM', ...from, jobId }];
  return [...Array.from({ length: GLASSES_PER_JOB }, (): Action => ({ type: 'JOB_PICK_GLASS', ...from })), { type: 'JOB_COMPLETE', ...from, jobId }];
}

/** One thing a player might do in a shift, as the actions it takes. */
function shiftMove(s: GameState, rng: Rng): Action[] {
  const upTo = (n: number) => Math.floor(rng() * n);
  const pick = <T>(list: readonly T[]): T => list[upTo(list.length)];
  const me = s.players[P];
  const slotIndex = upTo(s.machineSlotAssignment.length);
  const machineId = s.machineSlotAssignment[slotIndex];
  const betCents = pick([50, 100, 200, 500]);
  const walletId = [...me.pockets.wallets, ...me.locker.wallets][0]?.id ?? 'wallet_1_0';
  const keyShift = [...me.pockets.securityKeys, ...me.locker.securityKeys][0]?.shift ?? s.shift;
  const witnessed = rng() < 0.3;
  const from = { playerId: P } as const;
  const job = pick(s.jobs.list);
  const play = (baseTickets: number): Action[] => [
    { type: 'PAY_MACHINE_ENTRY', ...from, machineId, slotIndex },
    { type: 'RECORD_ARCADE_RESULT', ...from, machineId, baseTickets, forfeited: rng() < 0.1 },
  ];
  const moves: (() => Action[])[] = [
    () => play(upTo(900) + rng()),
    () => play(upTo(900)),
    () => [{ type: 'PAY_MACHINE_ENTRY', ...from, machineId, slotIndex }],
    () => [{ type: 'CANCEL_MACHINE_ENTRY', ...from }],
    () => Array.from({ length: 40 }, (): Action => ({ type: 'NPC_MACHINE_SESSION', slotIndex })),
    () => [{ type: 'WORKER_REPAIR_CABINET', slotIndex }],
    () => [{ type: 'CABINET_TAMPER', ...from, slotIndex, tamper: pick(['skim', 'pull', 'boost', 'wipe'] as const) }],
    // A whole visit to a cabinet with the right tool.
    () => [
      ...emptyHands(s),
      ...Array.from({ length: 60 }, (): Action => ({ type: 'NPC_MACHINE_SESSION', slotIndex })),
      { type: 'TAKE_TOOL', ...from, tool: 'skimmer' },
      { type: 'CABINET_TAMPER', ...from, slotIndex, tamper: 'skim' },
      ...(rng() < 0.8 ? [{ type: 'RETURN_TOOL', ...from, tool: 'skimmer' } as const] : []),
    ],
    () => [{ type: 'TAKE_TOOL', ...from, tool: pick(TOOL_IDS) }],
    () => emptyHands(s),
    () => [{ type: 'SHELF_PUT', ...from, bay: pick([...openBays(s.shelves.seed)]) }],
    () => (Object.keys(s.shelves.stored) as ShelfBayId[]).slice(0, 1).map((bay) => ({ type: 'SHELF_TAKE', ...from, bay })),
    () => {
      const type = pick(['LOCKER_STORE', 'LOCKER_STORE', 'LOCKER_TAKE'] as const);
      const item = pick([
        { kind: 'tool' }, { kind: 'wallet', walletId }, { kind: 'plushie' }, { kind: 'disguise', disguiseId: pick(OUTFITS) },
        { kind: 'key', shift: keyShift }, { kind: 'cash', cents: 1 + upTo(3000) }, { kind: 'tickets', count: 1 + upTo(300) },
        { kind: 'counterfeits', count: 1 + upTo(500) },
      ] as const);
      return [{ type, ...from, item }];
    },
    // Lifts a keycard, and keeps it and a wallet safe.
    () => [
      { type: 'PICKPOCKET_GUARD', ...from, guardId: `guard_${upTo(6)}`, loot: 'keycard' },
      { type: 'LOCKER_STORE', ...from, item: { kind: 'key', shift: s.shift } },
      { type: 'LOCKER_STORE', ...from, item: { kind: 'wallet', walletId } },
    ],
    // Does one of the board's jobs from start to end, or stops on the way.
    () => {
      const steps = [...emptyHands(s), ...jobSteps(job)];
      return rng() < 0.2 ? steps.slice(0, upTo(steps.length)) : steps;
    },
    // The whole board, and the next one.
    () => [
      ...emptyHands(s), ...s.jobs.list.filter(({ status }) => status === 'open').flatMap(jobSteps),
      { type: 'JOBS_REFRESH', ...from, busyTargets: [] },
    ],
    () => [{ type: 'JOB_DELIVER_ITEM', ...from, jobId: job.id }],
    () => [{ type: 'JOBS_REFRESH', ...from, busyTargets: [] }],
    () => [{ type: 'SEARCH_SPOT', ...from, spot: upTo(SCAVENGE_SPOT_ZONES.length) }],
    () => [{ type: 'SEARCH_SPOT', ...from, spot: pick(s.scavenge.spots).spot }],
    () => [{ type: pick(['RETURN_WALLET', 'EMPTY_WALLET'] as const), ...from, walletId }],
    () => [{
      type: 'FENCE_SELL', ...from, guardSees: false,
      item: pick([{ kind: 'wallet', walletId }, { kind: 'plushie' }, { kind: 'key', shift: keyShift }, { kind: 'radio' }] as const),
    }],
    () => [{
      type: 'FENCE_BUY', ...from, guardSees: false,
      item: pick([
        { kind: 'disguise', disguiseId: pick(OUTFITS) }, { kind: 'card' }, { kind: 'counterfeits', count: pick([500, 1000]) },
        { kind: 'tip', tipId: tipOffers(s, P)[0]?.id ?? 'skimmer' },
      ] as const),
    }],
    () => [{ type: 'CLAW_PAY_TICKETS', ...from }],
    () => [{ type: 'CLAW_PAY_TICKETS', ...from }, { type: 'CLAW_WIN_PRIZE', ...from }],
    () => [{ type: 'CLAW_CANCEL', ...from }],
    () => [{ type: 'EQUIP_DISGUISE', ...from, disguiseId: pick(OUTFITS) }],
    () => [{ type: 'MARK_OUTFIT_WANTED', ...from, outfit: pick(OUTFITS) }],
    () => [{
      type: 'PICKPOCKET_RESOLVE', ...from, npcId: `customer_${upTo(30)}`, witnessed,
      area: pick(['arcade', 'casino', 'restroom', 'bar'] as const), percent: pick([0, 25, 50]),
    }],
    () => [{ type: 'PICKPOCKET_GUARD', ...from, guardId: `guard_${upTo(6)}`, loot: pick(LOOT), witnessed }],
    () => [{ type: pick(['SAFE_CRACK', 'DESK_DRAWER_TAKE', 'EVIDENCE_TAKE'] as const), ...from, witnessed }],
    () => [{ type: 'STOCKROOM_TAKE', ...from, choice: pick(['tickets', 'disguise'] as const), witnessed }],
    () => [{ type: 'TRESPASS_ALARM', ...from }],
    () => [
      { type: 'TAKE_TOOL', ...from, tool: 'wireClippers' }, { type: pick(['POWER_CUT', 'CAMERA_CUT'] as const), ...from, witnessed },
      { type: 'RETURN_TOOL', ...from, tool: 'wireClippers' },
    ],
    () => [{ type: pick(['POWER_RESTORED', 'CAMERAS_RESTORED'] as const) }],
    () => [{ type: 'MARK_OUTFIT_WANTED', ...from }, { type: 'SECURITY_SHAKEDOWN_BEGIN', ...from, inVault: rng() < 0.3 }],
    () => [{ type: 'SECURITY_SHAKEDOWN_RESOLVE', ...from, slotIndex, baseTickets: upTo(1500) }],
    () => [{ type: 'HEIST_DIAL_OPEN', ...from, dial: s.heist.dialsOpen === 3 ? 0 : s.heist.dialsOpen }],
    () => [{ type: 'TICK_TIMER', deltaSeconds: rng() * 30 }],
    () => [{ type: 'BJ_PLACE_BET', ...from, amountCents: pick([100, 200, Math.floor(me.cashCents / 50) * 50]) }],
    () => [{ type: pick(['BJ_HIT', 'BJ_STAND', 'BJ_DOUBLE_DOWN', 'BJ_CANCEL_ACTIVE_HAND'] as const), ...from }],
    () => [{ type: 'ROULETTE_PLACE_BET', ...from, betType: pick(['red', 'straight'] as const), straightNumber: 17, amountCents: betCents }],
    () => [{ type: pick(['ROULETTE_SPIN', 'ROULETTE_CLEAR_BETS'] as const), ...from }],
    () => [{ type: 'SLOTS_SPIN', ...from, amountCents: betCents }],
    () => [{ type: 'BACCARAT_BET', ...from, target: pick(['player', 'banker', 'tie'] as const), betCents }],
    () => [{ type: pick(['DICE_ROLL', 'DICE_ROLL'] as const), ...from, target: 'over_7', betCents }],
    () => [{ type: 'DICE_PLACE_BET', ...from, target: 'under_7', amountCents: betCents }],
    () => [{ type: 'DICE_ROLL_BETS', ...from }],
    () => [{ type: 'MONEY_WHEEL_SPIN', ...from, tier: 1, betCents }],
    () => [{ type: 'CASINO_WAR_BET', ...from, betCents }],
    () => [{ type: pick(['CASINO_WAR_GO_TO_WAR', 'CASINO_WAR_SURRENDER', 'CASINO_WAR_RESET'] as const), ...from }],
    () => [{ type: 'PLINKO_DROP', ...from, column: upTo(5), betCents }],
    () => [{ type: 'MONTE_START', ...from, betCents }],
    () => [{ type: 'MONTE_PICK', ...from, cupIndex: pick([0, 1, 2] as const) }],
    () => [{ type: 'SCRATCH_BUY', ...from, tierId: pick(['employee_appreciation', 'tax_refund'] as const) }],
    () => [{ type: 'SCRATCH_REVEAL', ...from, panelIndex: pick([0, 1, 2] as const) }],
    () => [{ type: 'LOAN_BORROW', ...from, principalCents: pick(LOAN_SHARK_CONFIG.loanPresetsCents) }],
    () => (rng() < 0.3 ? [{ type: 'LOAN_REPAY', ...from, amountCents: 1 + upTo(1500) }] : []),
    () => [{ type: 'BAR_BUY_DRINK', ...from, drinkId: pick(DRINKS) }],
    () => [rng() < 0.5 ? { type: 'VEND_BUY', ...from, machine: upTo(6) } : { type: 'VEND_BUY', ...from, machine: 'deluxe', soda: 'glow_grape' }],
  ];
  return pick(moves)();
}

/** What a player might do between two shifts. */
function breakMove(s: GameState, rng: Rng): Action {
  const upgradeId = (Object.keys(UPGRADES) as UpgradeId[])[Math.floor(rng() * 7)];
  const roll = rng();
  if (roll < 0.25) return { type: 'LOAN_REPAY', playerId: P, amountCents: 1 + Math.floor(rng() * 1500) };
  if (roll < 0.35) return { type: 'CASINO_WAR_RESET', playerId: P };
  const cost = UPGRADES[upgradeId].costs[s.upgrades[upgradeId]] ?? 0;
  return { type: 'BUY_UPGRADE', playerId: P, upgradeId, counterfeits: rng() < 0.5 ? 0 : Math.floor(rng() * cost) };
}

/**
 * One run of up to `days` shifts, fired or not. `onBoundary` sees every state the run rests in between
 * shifts, each change made there included. A `keen` player always makes quota and saves up for the deed.
 */
export function playRun(seed: number, days: number, keen: boolean, onBoundary: (state: GameState) => void): GameState {
  const rng = seeded(seed);
  let s = createInitialState(rng);
  const act = (...actions: Action[]) => { for (const action of actions) s = dispatch(s, action, rng); };
  const from = { playerId: P } as const;
  for (let day = 1; day <= days; day++) {
    onBoundary(s);
    for (let i = 0; i < 4; i++) {
      const before = s;
      if (keen && i === 3) act({ type: 'DEED_PAY', ...from });
      else act(breakMove(s, rng));
      if (s !== before) onBoundary(s);
    }
    act({ type: 'START_SHIFT', ...from });
    for (let i = 20 + Math.floor(rng() * 70); i > 0 && s.phase === 'shift'; i--) act(...shiftMove(s, rng));
    if (s.phase === 'shift' && (keen || rng() < 0.9)) {
      // Enough tickets for quota, out of one cabinet, and the power on to play it.
      act({ type: 'SECURITY_SHAKEDOWN_RESOLVE', ...from, slotIndex: 0, baseTickets: 0 }, { type: 'POWER_RESTORED' }, { type: 'CLAW_CANCEL', ...from });
      act({ type: 'BJ_CANCEL_ACTIVE_HAND', ...from }, { type: 'ROULETTE_CLEAR_BETS', ...from }, { type: 'DICE_CLEAR_BETS', ...from });
      const active = s.players[P].activeMachine;
      if (active) act({ type: 'RECORD_ARCADE_RESULT', ...from, machineId: active.machineId, baseTickets: 0 });
      // Customers' coins pay for it, and with a keen player for the deed.
      act(...emptyHands(s));
      for (let i = keen ? 500 : 10; i > 0; i--) act({ type: 'NPC_MACHINE_SESSION', slotIndex: 7 });
      act({ type: 'TAKE_TOOL', ...from, tool: 'skimmer' }, { type: 'CABINET_TAMPER', ...from, slotIndex: 7, tamper: 'skim' });
      if (rng() < 0.9) act({ type: 'RETURN_TOOL', ...from, tool: 'skimmer' });
      const slotIndex = s.cabinets.broken.indexOf(false);
      const machineId = s.machineSlotAssignment[slotIndex];
      act({ type: 'PAY_MACHINE_ENTRY', ...from, machineId, slotIndex },
        { type: 'RECORD_ARCADE_RESULT', ...from, machineId, baseTickets: 2 * s.quota + Math.floor(rng() * 2000) });
      if (keen) act({ type: 'LOCKER_STORE', ...from, item: { kind: 'cash', cents: Math.min(26_000, s.players[P].cashCents) } });
      // With the heist on, sometimes some of the dials, and the deed behind the last one.
      if (isHeistOpen(s)) {
        act(...emptyHands(s));
        for (let i = Math.floor(rng() * 4); i > 0; i--) act({ type: 'HEIST_DIAL_OPEN', ...from, dial: s.heist.dialsOpen as 0 | 1 | 2 });
      }
      // A last move or two, so that a shift ends in the middle of things.
      for (let i = Math.floor(rng() * 5); i > 0 && s.phase === 'shift'; i--) act(...shiftMove(s, rng));
    }
    if (s.heist.deed === 'hands') act({ type: 'HEIST_ESCAPE', ...from });
    act(rng() < 0.5 ? { type: 'CLOCK_OUT', ...from } : { type: 'TICK_TIMER', deltaSeconds: 1000 });
    if (s.phase === 'fired') return s;
    onBoundary(s);
    act({ type: 'NEXT_SHIFT' });
  }
  return s;
}
