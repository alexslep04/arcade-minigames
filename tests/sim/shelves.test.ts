import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { handsFullReason, heldItem, TOOL_IDS, toolPlace } from '../../src/sim/equipment';
import {
  bayOfJob,
  bayOfTool,
  isShelfBayId,
  isShelfSeed,
  openBays,
  SHELF_BAY_IDS,
  SHELF_JOB_ITEMS,
  SHELF_RACKS,
  SHELF_TIERS,
  shelfLayout,
  shelfPutRefusal,
  shelvedTools,
} from '../../src/sim/shelves';
import type { Action, GameState, JobType, PlayerState, ShelfBayId, ShiftJob, ToolId } from '../../src/sim/types';
import { withTool } from './testHelpers';

const job = (n: number, type: JobType, target = 0): ShiftJob => ({ id: `job_${n}`, type, target, status: 'open', progress: 0 });
/** A shift with these jobs on the board. */
function shift(...list: ShiftJob[]): GameState {
  const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  return list.length ? { ...state, jobs: { ...state.jobs, list } } : state;
}
const me = (s: GameState): PlayerState => s.players[P];
const act = (s: GameState, action: Partial<Action> & { type: Action['type'] }) => dispatch(s, { playerId: P, ...action } as Action, () => 0.5);
const put = (s: GameState, bay: ShelfBayId) => act(s, { type: 'SHELF_PUT', bay });
const take = (s: GameState, bay: ShelfBayId) => act(s, { type: 'SHELF_TAKE', bay });
const fetchItem = (s: GameState, jobId: string) => act(s, { type: 'JOB_TAKE_ITEM', jobId });
const deliver = (s: GameState, jobId: string) => act(s, { type: 'JOB_DELIVER_ITEM', jobId });
const clockOut = (s: GameState) => act(s, { type: 'CLOCK_OUT' });
const quotaMet = (s: GameState): GameState => ({ ...s, tickets: s.quota });
const baysOf = (s: GameState) => [...openBays(s.shelves.seed)];
const withPlayer = (s: GameState, patch: Partial<PlayerState>): GameState => ({ ...s, players: { ...s.players, [P]: { ...me(s), ...patch } } });

/** In a hand, in a locker and on a shelf: how often a tool is off its home spot. */
const copies = (s: GameState, tool: ToolId): number =>
  Object.values(s.players).filter((p) => p.staff.heldTool === tool).length
  + Object.values(s.players).filter((p) => p.locker.tool === tool).length
  + Object.values(s.shelves.stored).filter((entry) => entry?.item.kind === 'tool' && entry.item.tool === tool).length;

describe('the daily shelf layout', () => {
  const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761) >>> 0);

  it('names every bay by its rack, side, tier and column', () => {
    const bays = shelfLayout(1);
    expect(bays.map((b) => b.id)).toEqual(SHELF_BAY_IDS);
    expect(new Set(SHELF_BAY_IDS).size).toBe(SHELF_BAY_IDS.length);
    expect(SHELF_BAY_IDS.length).toBe(SHELF_RACKS.reduce((n, { columns }) => n + columns * 2 * SHELF_TIERS, 0));
    for (const { id, rack, side, tier, column } of bays) expect(id).toBe(`shelf_${rack}_${side}_${tier}_${column}`);
    expect(['shelf_0_0_0_0', 'shelf_9_0_0_0', 'shelf_0_2_0_0', 'shelf_0_0_0', 'toString', 'soap_shelf'].map(isShelfBayId))
      .toEqual([true, false, false, false, false, false]);
    expect([0, 4294967295, 7, 1.5, -1, 4294967296, NaN, '7', null].map(isShelfSeed))
      .toEqual([true, true, true, false, false, false, false, false, false]);
  });

  it('is the same for the same seed, and another for another', () => {
    const before = JSON.stringify(shelfLayout(SEEDS[3]));
    shelfLayout(SEEDS[4]);
    expect(JSON.stringify(shelfLayout(SEEDS[3]))).toBe(before);
    expect(new Set(SEEDS.map((seed) => JSON.stringify([...openBays(seed)]))).size).toBe(SEEDS.length);
  });

  it('has room on every tier of every face, runs of more than one size, and never in a job pickup', () => {
    const runs = new Set<number>();
    const groups = new Set<number>();
    for (const seed of SEEDS) {
      const bays = shelfLayout(seed);
      expect([...openBays(seed)]).toEqual(bays.filter((b) => b.open).map((b) => b.id));
      for (const [rack, { columns, reserved }] of SHELF_RACKS.entries()) {
        for (const side of [0, 1] as const) {
          for (let tier = 0; tier < SHELF_TIERS; tier++) {
            const row = bays.filter((b) => b.rack === rack && b.side === side && b.tier === tier);
            expect(row.length).toBe(columns);
            const open = row.filter((b) => b.open);
            expect(open.length, `${seed}: ${rack} ${side} ${tier}`).toBeGreaterThan(0);
            // Mostly goods still.
            expect(open.length).toBeLessThan(columns / 2);
            expect(open.some((b) => reserved[side].includes(b.column))).toBe(false);
            for (const run of row.map((b) => (b.open ? 'o' : '.')).join('').match(/o+/g)!) runs.add(run.length);
            for (const b of row) if (!b.open) groups.add(row.filter((o) => !o.open && o.group === b.group).length);
          }
        }
      }
    }
    expect([...runs].sort()).toEqual([1, 2, 3]);
    expect([...groups].sort()).toEqual([1, 2, 3]);
  });
});

/** Taken from the code before V9's shelves: `[seed, [what is rolled for the day, draws so far, ...]]` for three days. */
const BEFORE = [
  [1, ['634a951f', 498, 'e0bf8634', 686, '40b63ae6', 874]],
  [977, ['54cefc95', 498, '52f20793', 686, 'cf22731f', 874]],
  [20270101, ['42864109', 498, 'be4f2b2b', 686, '8540e2ad', 874]],
] as const;

describe("the day's shelves", () => {
  it.each(BEFORE)('seed %i: a new layout every day, without a draw, and every roll as before', (first, before) => {
    let [seed, calls] = [first as number, 0];
    const rng = () => { calls++; return (seed = (seed * 16807) % 2147483647) / 2147483647; };
    const print = ({
      machineSlotAssignment, cabinets, jobs, scavenge, fence, purses, dailyChallenge, activeEvents, jackpotMachineId,
    }: GameState): string => {
      const rolled = [machineSlotAssignment, cabinets, jobs, scavenge, fence, purses, dailyChallenge, activeEvents, jackpotMachineId];
      let hash = 0x811c9dc5;
      for (const c of JSON.stringify(rolled)) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0;
      return hash.toString(16);
    };
    let s = createInitialState(rng);
    const seen: unknown[] = [print(s), calls];
    const layouts = [s.shelves.seed];
    for (let day = 0; day < 2; day++) {
      s = dispatch(s, { type: 'START_SHIFT', playerId: P }, rng);
      s = dispatch({ ...s, tickets: s.quota + 40 }, { type: 'CLOCK_OUT', playerId: P }, rng);
      s = dispatch(s, { type: 'NEXT_SHIFT' }, rng);
      seen.push(print(s), calls);
      layouts.push(s.shelves.seed);
      expect(s.shelves.stored).toEqual({});
    }
    expect(seen).toEqual(before);
    expect(new Set(layouts).size).toBe(3);
    expect(layouts.every(isShelfSeed)).toBe(true);
  });

  it('is plain data', () => {
    let s = withTool(shift(), P, 'mop');
    s = put(s, baysOf(s)[0]);
    expect(JSON.parse(JSON.stringify(s.shelves))).toEqual(s.shelves);
    expect(s.shelves.stored).toEqual({ [baysOf(s)[0]]: { item: { kind: 'tool', tool: 'mop' }, playerId: P } });
  });
});

describe('putting things on the shelves and taking them back', () => {
  it.each(TOOL_IDS)('the %s goes on a shelf and comes back, and is never in two places', (tool) => {
    const s = withTool(shift(), P, tool);
    const [bay] = baysOf(s);
    const stored = put(s, bay);
    expect([heldItem(stored, P), copies(stored, tool), toolPlace(stored, tool), bayOfTool(stored.shelves, tool)]).toEqual([null, 1, 'shelf', bay]);
    // Neither twice, nor at its home spot meanwhile.
    expect(put(stored, bay)).toBe(stored);
    expect(act(stored, { type: 'TAKE_TOOL', tool })).toBe(stored);
    expect(act(stored, { type: 'RETURN_TOOL', tool })).toBe(stored);
    const back = take(stored, bay);
    expect(back).toEqual(s);
    expect(take(back, bay)).toBe(back);
    // Home again, it can be taken there as ever.
    expect(toolPlace(act(back, { type: 'RETURN_TOOL', tool }), tool)).toBeNull();
  });

  it('a stored tool leaves the hands free for another, and the two can change places', () => {
    let s = withTool(shift(), P, 'toolkit');
    const [a, b] = baysOf(s);
    s = withTool(put(s, a), P, 'repairKit');
    expect(me(s).staff.heldTool).toBe('repairKit');
    // Full hands take nothing, and a full bay takes nothing.
    expect(take(s, a)).toBe(s);
    expect(put(s, a)).toBe(s);
    expect(shelfPutRefusal(s, P, a)).not.toBeNull();
    s = take(put(s, b), a);
    expect([me(s).staff.heldTool, shelvedTools(s.shelves, P)]).toEqual(['toolkit', ['repairKit']]);
  });

  it('the locker and the shelves keep a tool each', () => {
    let s = withTool(shift(), P, 'mop');
    const [a] = baysOf(s);
    s = act(s, { type: 'LOCKER_STORE', item: { kind: 'tool' } });
    s = put(withTool(s, P, 'plunger'), a);
    for (const tool of ['mop', 'plunger'] as const) expect(act(s, { type: 'TAKE_TOOL', tool })).toBe(s);
    s = act(s, { type: 'LOCKER_TAKE', item: { kind: 'tool' } });
    expect(take(s, a)).toBe(s);
    s = take(act(s, { type: 'LOCKER_STORE', item: { kind: 'tool' } }), a);
    expect([me(s).staff.heldTool, me(s).locker.tool, copies(s, 'mop'), copies(s, 'plunger')]).toEqual(['plunger', 'mop', 1, 1]);
  });

  it('a tool another player holds, keeps or has shelved is not at its home spot', () => {
    const s = withTool(shift(), P, 'mop');
    const two: GameState = { ...s, players: { ...s.players, two: { ...me(shift()), id: 'two' } } };
    const other = (state: GameState) => dispatch(state, { type: 'TAKE_TOOL', playerId: 'two', tool: 'mop' });
    const [bay] = baysOf(s);
    for (const state of [two, act(two, { type: 'LOCKER_STORE', item: { kind: 'tool' } }), put(two, bay)]) expect(other(state)).toBe(state);
    // Whoever takes it off the shelf answers for it.
    const swapped = dispatch(put(two, bay), { type: 'SHELF_TAKE', playerId: 'two', bay });
    expect([swapped.players.two.staff.heldTool, shelvedTools(swapped.shelves, P), copies(swapped, 'mop')]).toEqual(['mop', [], 1]);
  });

  it('only on a free bay, only in a shift, and not with a guard on him', () => {
    const s = withTool(shift(), P, 'mop');
    const open = openBays(s.shelves.seed);
    for (const bay of SHELF_BAY_IDS) expect(put(s, bay) !== s, bay).toBe(open.has(bay));
    for (const bay of ['shelf_9_0_0_0', 'nowhere'] as ShelfBayId[]) {
      expect(put(s, bay)).toBe(s);
      expect(take(s, bay)).toBe(s);
    }
    const [bay] = baysOf(s);
    const stored = put(s, bay);
    for (const from of [s, stored]) {
      for (const no of [{ ...from, phase: 'pre_shift' as const }, { ...from, phase: 'report' as const },
        withPlayer(from, { crime: { ...me(from).crime, shakedownActive: true } })]) {
        expect(put(no, bay)).toBe(no);
        expect(take(no, bay)).toBe(no);
      }
    }
    expect(dispatch(s, { type: 'SHELF_PUT', playerId: 'nobody', bay })).toBe(s);
    // With nothing in hand there is nothing to put down.
    expect(put(shift(), bay)).toEqual(shift());
  });

  it('big loads, glasses and the deed stay in the hands, each with a reason', () => {
    const s = shift(job(0, 'take_trash'), job(1, 'restock_vending'), job(2, 'restock_stockroom'), job(3, 'restock_bar'));
    const [bay] = baysOf(s);
    const loads = s.jobs.list.map(({ id }) => fetchItem(s, id));
    const glasses = act(shift(job(0, 'collect_glasses')), { type: 'JOB_PICK_GLASS' });
    const deed: GameState = { ...s, heist: { ...s.heist, deed: 'hands' } };
    for (const state of [...loads, glasses, deed]) {
      expect(heldItem(state, P)).not.toBeNull();
      expect(put(state, bay)).toBe(state);
    }
    expect([...loads, glasses, deed].map((state) => shelfPutRefusal(state, P, bay))).toEqual([
      'The trash bag is too big for a shelf', 'The drinks crate is too big for a shelf', 'The prize box is too big for a shelf',
      'The bottle crate is too big for a shelf', "Glasses don't go on the shelves", 'Carry the deed out first',
    ]);
    expect(shelfPutRefusal(withTool(s, P, 'mop'), P, bay)).toBeNull();
  });

  it('being caught sends the tool in hand home and leaves the shelf alone', () => {
    let s = withTool(shift(), P, 'skimmer');
    const [bay] = baysOf(s);
    s = withTool(put(s, bay), P, 'mop');
    s = act(act(s, { type: 'MARK_OUTFIT_WANTED' }), { type: 'SECURITY_SHAKEDOWN_BEGIN' });
    expect([me(s).crime.shakedownActive, toolPlace(s, 'mop'), toolPlace(s, 'skimmer')]).toEqual([true, null, 'shelf']);
    // What is not on him brings nobody after him.
    expect(me(s).penalty.pendingNextShift).toBe(false);
  });
});

describe('job supplies on the shelves', () => {
  const SUPPLIES = [['refill_soap', 'soap'], ['load_ticket_rolls', 'ticket_roll']] as const;
  it('are only the small ones', () => expect(SHELF_JOB_ITEMS).toEqual(['soap', 'ticket_roll']));

  it.each(SUPPLIES)('%s: the item keeps its job, frees the hands, and there is no second one', (type, kind) => {
    const s = shift(job(0, type, 5), job(1, 'clean_spill'));
    const [bay] = baysOf(s);
    const inHand = fetchItem(s, 'job_0');
    const stored = put(inHand, bay);
    expect(stored.shelves.stored).toEqual({ [bay]: { item: { kind, jobId: 'job_0' }, playerId: P } });
    expect([heldItem(stored, P), handsFullReason(stored, P), bayOfJob(stored.shelves, 'job_0')]).toEqual([null, null, bay]);
    expect(fetchItem(stored, 'job_0')).toBe(stored);
    // Not from the shelf either.
    expect(deliver(stored, 'job_0')).toBe(stored);
    const mopping = withTool(stored, P, 'mop');
    expect(heldItem(mopping, P)).toEqual({ kind: 'tool', tool: 'mop' });
    expect(take(mopping, bay)).toBe(mopping);
    const back = take(act(mopping, { type: 'RETURN_TOOL', tool: 'mop' }), bay);
    expect(back).toEqual(inHand);
    expect(deliver(back, 'job_0').jobs.list[0].status).toBe('done');
  });

  it('a job closed any other way takes its item off the shelf at once', () => {
    const s = shift(job(0, 'refill_soap', 1), job(1, 'clean_spill'));
    const [bay, other] = baysOf(s);
    const stored = withTool(put(fetchItem(s, 'job_0'), bay), P, 'mop');
    const left = (jobs: GameState['jobs']) => {
      const closed: GameState = { ...stored, jobs };
      // Any action that goes through does it: here the last job of the board is done, by him.
      return act(closed, { type: 'JOB_COMPLETE', jobId: 'job_1' });
    };
    const [soap, spill] = stored.jobs.list;
    for (const jobs of [
      { ...stored.jobs, list: [{ ...soap, status: 'done' as const }, spill] },
      { ...stored.jobs, list: [spill] },
      { ...stored.jobs, list: [job(0, 'take_trash'), spill] },
    ]) {
      const after = left(jobs);
      expect(after.shelves.stored).toEqual({});
      expect(take(after, bay)).toBe(after);
    }
    // While it is open nothing touches it, nor ever the tools.
    expect(bayOfJob(left(stored.jobs).shelves, 'job_0')).toBe(bay);
    const both = put(stored, other);
    const gone = act({ ...both, jobs: { ...both.jobs, list: [spill] } }, { type: 'JOBS_REFRESH', busyTargets: [] });
    expect(gone.jobs.list).toEqual([spill]);
    const refreshed = act({ ...both, jobs: { ...both.jobs, list: [{ ...soap, status: 'done' }] } }, { type: 'JOBS_REFRESH', busyTargets: [] });
    expect(refreshed.jobs.board).toBe(1);
    expect(Object.keys(refreshed.shelves.stored)).toEqual([other]);
  });

  it('of two alike, one handed in at the other job leaves the shelf with the one still needed', () => {
    const s = shift(job(0, 'refill_soap', 1), job(1, 'refill_soap', 2), job(2, 'clean_spill'));
    const [bay] = baysOf(s);
    const one = put(fetchItem(s, 'job_0'), bay);
    const two = fetchItem(one, 'job_1');
    expect(heldItem(two, P)).toEqual({ kind: 'soap', jobId: 'job_1' });
    const handedIn = deliver(two, 'job_0');
    expect(handedIn.jobs.list.map((j) => [j.status, j.progress])).toEqual([['done', 1], ['open', 1], ['open', 0]]);
    expect([heldItem(handedIn, P), bayOfJob(handedIn.shelves, 'job_1')]).toEqual([null, bay]);
    expect(fetchItem(handedIn, 'job_1')).toBe(handedIn);
    const done = deliver(take(handedIn, bay), 'job_1');
    expect([done.jobs.list[1].status, done.shelves.stored, heldItem(done, P)]).toEqual(['done', {}, null]);
  });
});

describe('the shelves at the end of a shift', () => {
  const shelved = (...tools: ToolId[]): GameState => {
    let s = shift(job(0, 'refill_soap', 1), job(1, 'clean_spill'));
    tools.forEach((tool, i) => { s = put(withTool(s, P, tool), baysOf(s)[i]); });
    return s;
  };
  const report = (s: GameState) => s.lastReport!;

  it.each(['repairKit', 'toolkit'] as const)('the %s left on one is fined once and is home again', (tool) => {
    const s = quotaMet(shelved(tool));
    const ended = clockOut(s);
    expect([report(ended).unreturnedTools, report(ended).equipmentFineCents]).toEqual([[tool], 100]);
    expect([ended.shelves, me(ended).nextShiftDeductionCents, toolPlace(ended, tool)]).toEqual([{ ...s.shelves, stored: {} }, 100, null]);
    expect(clockOut(ended)).toBe(ended);
    const next = act(act(ended, { type: 'NEXT_SHIFT' }), { type: 'START_SHIFT' });
    expect([next.shelves.stored, next.shelves.seed === s.shelves.seed, me(next).nextShiftDeductionCents]).toEqual([{}, false, 0]);
    expect(me(withTool(next, P, tool)).staff.heldTool).toBe(tool);
  });

  it('each tool out counts once, wherever it is, and for whoever put it there', () => {
    let s = shelved('mop', 'plunger');
    s = act(withTool(s, P, 'cabinetKey'), { type: 'LOCKER_STORE', item: { kind: 'tool' } });
    s = withTool(s, P, 'toolkit');
    s = { ...s, players: { ...s.players, two: { ...me(shift()), id: 'two' } } };
    const ended = clockOut(quotaMet(s));
    expect([...report(ended).unreturnedTools].sort()).toEqual(['cabinetKey', 'mop', 'plunger', 'toolkit']);
    expect([me(ended).nextShiftDeductionCents, ended.players.two.nextShiftDeductionCents]).toEqual([400, 0]);
  });

  it('the clock running out settles them as clocking out does', () => {
    const ended = act(quotaMet(shelved('mop')), { type: 'TICK_TIMER', deltaSeconds: 1e6 });
    expect([ended.phase, report(ended).unreturnedTools, ended.shelves.stored]).toEqual(['report', ['mop'], {}]);
  });

  it.each([['skimmer', 'skimmerTaken'], ['wireClippers', 'clippersTaken']] as const)('the %s left on one is confiscated as from a hand, with no fine', (tool, taken) => {
    const ended = clockOut(quotaMet(shelved(tool)));
    expect(report(ended).contraband).toMatchObject({ [taken]: true, penaltyNextShift: true });
    expect([report(ended).unreturnedTools, me(ended).nextShiftDeductionCents, me(ended).locker.tool, toolPlace(ended, tool)]).toEqual([[], 0, null, null]);
    expect(me(act(ended, { type: 'NEXT_SHIFT' })).penalty.activeThisShift).toBe(true);
    // The locker still keeps it.
    const kept = act(withTool(shift(), P, tool), { type: 'LOCKER_STORE', item: { kind: 'tool' } });
    expect([me(clockOut(quotaMet(kept))).locker.tool, me(clockOut(quotaMet(kept))).penalty.pendingNextShift]).toEqual([tool, false]);
  });

  it('a supply left on one is gone with its job, and nobody has it in hand after the bell', () => {
    const s = shelved();
    const stored = put(fetchItem(s, 'job_0'), baysOf(s)[0]);
    const ended = clockOut(quotaMet(stored));
    expect([ended.shelves.stored, heldItem(ended, P), report(ended).jobsCompleted]).toEqual([{}, null, 0]);
    // A new board has the same ids: nothing is fetched for it yet.
    const next = act(act(ended, { type: 'NEXT_SHIFT' }), { type: 'START_SHIFT' });
    expect([heldItem(next, P), next.shelves.stored, next.jobs.list.every((j) => j.progress === 0)]).toEqual([null, {}, true]);
  });

  it('a run that ends, and a new one, leave nothing on them', () => {
    const s = shelved('mop');
    const fired = clockOut(s);
    expect([fired.phase, fired.shelves.stored, report(fired).unreturnedTools]).toEqual(['fired', {}, []]);
    for (const from of [s, fired]) expect(act(from, { type: 'START_RUN' }).shelves).toEqual(createInitialState(() => 0.5).shelves);
  });
});
