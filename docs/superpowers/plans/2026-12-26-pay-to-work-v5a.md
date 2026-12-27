# Pay to Work V5A — Fixes, Payouts and the Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Override Card and the tool kits clear, let any three glasses finish a glasses job, raise five games' payouts (Wire Runner becomes endless), change scavenging finds, and have the guard who catches you follow you until the shift ends.

**Architecture:** Rules and numbers change in `src/sim/` first, and the text, world props and wiring read from them. Glasses stay a count in the sim; the world tracks which physical glasses are gone. The follower reuses the penalty tail's behaviour: `SecurityGuardManager` holds one tail id instead of assuming a fixed one.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-pay-to-work-v5-design.md`, §3 (A1–A6), with §7. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-26-pay-to-work-v5a`, from `2026-12-26-pay-to-work-v5-design`.

## Global Constraints

- `src/sim/` stays pure: no `three`, rapier, DOM or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- A fresh shift makes the same number of random draws in the same order as today. `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged` and `tests/sim/jobs.test.ts` `draws exactly two values per job` pass unedited.
- Everything the player can do has a visible prompt. When something is refused, the reason is shown.
- Every key prompt goes through `formatPrompt`. No `innerHTML`.
- Pointer lock behaviour doesn't change.
- Starting cash, job pay, the job board refresh, locker storage and layout belong to later parts. Don't touch them.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time; Vitest with `--maxWorkers=2`; nothing in the background.
- Before every commit `bash .superpowers/sdd/2026-12-26-pay-to-work-v5a/gates.sh` ends with `GATES PASS`. Push the branch after each accepted task. Never push `main`.
- Existing tests that pin a value or text this plan changes are updated to the new one. Nothing else about them is loosened.

## Review Focus

1. **Glasses from both sets in one hand.** The player takes two glasses from one job's set and one from the other's. The job finishes, and the other three glasses are still out and finish the second job (Task 2).
2. **Caught twice, or caught by a contraband tail.** There is never more than one follower, and the first one stays (Task 6).
3. **A long frame in Wire Runner.** A 0.25 s frame pays the same tickets and detects the same touch as many short ones (Task 4).
4. **A catch settled with no game.** When there is no cabinet to play or the escort times out, the guard still follows; at the bell nobody does (Task 6).
5. **Buying a card with one already owned.** The count goes from ×1 to ×2 in Pockets, and never appears twice (Task 1).

---

### Task 1: Clear names for the card and the kits

**Files:**
- Modify: `src/sim/equipment.ts`, `src/sim/jobs.ts`, `src/ui/inventoryModel.ts`, `src/ui/inventoryModal.ts`, `src/ui/jobBoardModel.ts`, `src/ui/jobBoardModal.ts`, `src/ui/fenceModel.ts`, `src/fenceActions.ts`, `src/cabinetActions.ts`, `src/staffWingActions.ts`, `src/world/interactables.ts`
- Test: `tests/ui/inventory.test.ts`, `tests/ui/fence.test.ts`, `tests/ui/jobBoard.test.ts`, `tests/sim/equipment.test.ts`, `tests/world/interactables.test.ts`, and other tests pinning the old text

**Interfaces (produces):**
- `equipment.ts`:
  - `OVERRIDE_CARD_LABEL = 'Technician Override Card'`
  - `TOOL_LABELS.repairKit = 'Electrical Kit'`. The id `repairKit` stays.
  - `TOOL_PURPOSE: Record<ToolId, string>`:

    | Tool | Text |
    |---|---|
    | `cabinetKey` | `opens panels and pulls hoppers` |
    | `toolkit` | `repairs cabinets, unjams claws, boosts and wipes` |
    | `mop` | `cleans spills` |
    | `skimmer` | `empties coin boxes into your pocket` |
    | `jukeboxKey` | `opens the jukebox for repairs` |
    | `plunger` | `unclogs toilets` |
    | `wireClippers` | `cuts wires` |
    | `repairKit` | `restores the power after a cut` |
- `jobs.ts`: `jobTool(type: JobType): ToolId | null`, from `COMPLETION_REQUIREMENTS` and `REQUIRED_TOOL`.
- `InventoryView.pockets.overrideCards: number`. The `items` row goes.

**Text:**
- Every player-facing "Override Card" becomes `Technician Override Card`, for example `Needs a Technician Override Card` and `Boost payout (Technician Override Card)`.
- Inventory Pockets row: `Technician Override Card ×2`, value `Boosts a game or wipes its record; use with the Toolkit`.
- Inventory tool rows: the purpose, capitalised, then today's ending. Example: `Restores the power after a cut — return to the maintenance room`.
- Taking a tool: `[E] Take Toolkit — repairs cabinets, unjams claws, boosts and wipes`. `[E] Return Toolkit` is unchanged.
- A job that needs a tool ends with it: `Repair Snake (cabinet 8) — $0.75 · Needs: Toolkit`. The jukebox, toilet and power jobs drop the tool from their sentence. The power job reads `Restore Power: use the main power panel in the electrical room (pass included) — $0.50 · Needs: Electrical Kit`.
- Dez's toast on a card: `Technician Override Card bought. It's in your Pockets.`

- [ ] **Step 1: Reproduce the bug.** In `tests/ui/inventory.test.ts`, start a shift with $10, dispatch the real `FENCE_BUY` card action from `buildFenceView`, build the Inventory view and mount the real modal. Record in the task report whether the old row appears, and in which section. If the card is missing, find where it is lost and fix that cause before going on.
- [ ] **Step 2: Write the failing tests.**

```ts
it('a card bought from Dez shows in Pockets under the name he sold it by', () => {
  expect(section(container, 'Pockets')).toContain('Technician Override Card ×1');
  expect(section(container, 'Items')).not.toContain('Override');
});
it('a second card makes one row of ×2', () => { /* exactly one matching row */ });
it('buying a card toasts its name', () => {
  expect(toasts).toEqual(["Technician Override Card bought. It's in your Pockets."]);
});
it('each job names the tool it needs', () => {
  expect(JOB_TYPES.map(jobTool)).toEqual([
    'toolkit', 'mop', 'toolkit', null, null, 'jukeboxKey', null, null, 'plunger', null,
  ]);
  expect(jobTool('restore_power')).toBe('repairKit');
});
it('taking a tool says what it is for', () => {
  expect(promptFor('repairKit')).toBe('[E] Take Electrical Kit — restores the power after a cut');
});
```

- [ ] **Step 3: Run** the listed test files. Expect FAIL on the new tests.
- [ ] **Step 4: Implement** to the Interfaces and Text blocks. The Pockets section also shows when only cards are carried. Every job line must still fit the wall board by `layoutJobText` without a cut (`tests/world/jobBoardFace.test.ts`).
- [ ] **Step 5: Check** `grep -rnE "Repair Kit|Override Card" src` finds only `Technician Override Card` text and code comments.
- [ ] **Step 6: Run the gates and commit** `fix: V5A name the Override Card and the kits clearly`.

---

### Task 2: Any three glasses

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/equipment.ts`, `src/sim/jobs.ts`, `src/jobActions.ts`, `src/world/jobProps.ts`, `src/world/interactables.ts`, `src/world/scene.ts`, `src/main.ts`
- Test: `tests/sim/jobs.test.ts`, `tests/sim/equipment.test.ts`, `tests/ui/jobActions.test.ts`, `tests/world/jobProps.test.ts`, `tests/world/interactables.test.ts`

**Interfaces (produces):**
- Action `{ type: 'JOB_PICK_GLASS'; playerId: PlayerId }`. It no longer has a `jobId`.
- `glassPickJob(state: GameState): ShiftJob | null` in `jobs.ts`: the open glasses job already in hand, else the first open one. Null when a full set is in hand or no glasses job is open.
- `glassBlockedReason(state: GameState, playerId: PlayerId): string | null`: null with fewer than three glasses in hand, otherwise `handsFullReason`.
- `JobProps.pickGlass(set: number, index: number): boolean`, and the same on `ArcadeWorld` and the `JobActions` deps.

**Rules for the props:**
- A glasses job's set is out while **any** glasses job is open, even after that set's own job is done.
- A picked glass stays gone until the job list changes. All sets hide once no glasses job is open.
- If total glasses progress is more than the remembered picks, the difference is hidden in list order, as today. If it is less, the picks are forgotten, as today.

- [ ] **Step 1: Write the failing tests.**

```ts
it('picks count toward the job in hand, whichever set they came from', () => {
  // two open jobs; three picks
  expect(progress(state)).toEqual([3, 0]);
  expect(dispatch(state, pick)).toBe(state); // a full set in hand
});
it('two jobs finish with six glasses in any order', () => {
  // pick 3, complete job_0, pick 3, complete job_1: both done, $1.00 paid
});
it('mixed sets: the three left on the tables finish the second job', () => {
  // pick set 1 glasses 0 and 1, set 3 glass 0; finish the first job
  expect(visibleGlasses(props)).toEqual(['glass_1_2', 'glass_3_1', 'glass_3_2']);
});
it('every glass hides once the last glasses job is done', () => {});
it('a glass from the other set can be picked up with one in hand', () => {
  expect(aim(otherSetGlass)).toEqual({ id: otherSetGlass, prompt: '[E] Pick up glass (Job)', actionable: true });
});
it('a fourth glass is refused: hand in the three first', () => {
  expect(aim(otherSetGlass)!.prompt).toBe('[E] Pick up glass (Job) — Hand the glasses to the bartender first');
});
```

- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. In `JobActions`, still check `glassBlockedReason` before the prop leaves its table.
- [ ] **Step 4: Run the gates and commit** `fix: V5A any three glasses finish a Collect Glasses job`.

---

### Task 3: Payouts for Skee-Roll, Neon Drift, Hoop Shot and Brick Breaker

**Files:**
- Modify: `src/sim/config.ts`, `src/minigames/skeeRoll.ts`, `src/minigames/neonDrift.ts`, `src/minigames/hoopShot.ts`, `src/minigames/brickBreaker.ts`
- Test: `tests/sim/config.test.ts`, `tests/sim/records.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`, `tests/sim/engine.test.ts`, and the four games' test files

**Interfaces (produces):**
- `SKEE_ROLL_CONFIG = { balls: 9, pocketScore: 100 }`. `ticketDivisor` and `skeeTickets` go; tickets are `state.score`.
- `HOOP_SHOT_CONFIG`: `ticketsPerBasket: 30`, `streakBonus: 50`.
- `NEON_DRIFT_CONFIG`: `ticketsPerRing: 15`, `ticketsPerLap: 100`, `ticketsPerCleanDrift: 2`. `NeonDriftStepResult` gains `ringPassed: boolean`.
- `BRICK_BREAKER_CONFIG`: `rowTickets: [12, 12, 9, 9, 6]`, `boardClearBonus: 150`.
- `MACHINE_SCORE_PROFILES`:

| Game | `houseRecord` | `skilledRun` | `maxRun` |
|---|---|---|---|
| `skee_roll` | 400 | 700 | 900 |
| `neon_drift` | 330 | 590 | 708 |
| `hoop_shot` | 600 | 1200 | none |
| `brick_breaker` | 180 | 360 | none |

- [ ] **Step 1: Write the failing tests.**

```ts
it('Skee-Roll pays its score', () => { /* a 570 game ends with baseTickets 570 */ });
it('each of the 8 rings pays 15, and the finish line adds 100', () => {
  // one lap with no clean drift
  expect(state.baseTickets).toBe(8 * 15 + 100);
});
it('a basket pays 30 and the fifth in a row 80', () => {});
it('a cleared board pays 630', () => { /* 10 x (12+12+9+9+6) + 150 */ });
it('a perfect run is the most each capped game can pay', () => {
  expect(MACHINE_SCORE_PROFILES.skee_roll.maxRun).toBe(9 * 100);
  expect(MACHINE_SCORE_PROFILES.neon_drift.maxRun).toBe(3 * (8 * 15 + 100 + 8 * 2));
});
```

- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement.** Each ring shows a `+15` popup, and the finish line shows one popup with the sum. The next ring is drawn as a clear ring at the car's scale *(plan call: radius 18 px, up from 10)*. Update every start banner, footer and `MACHINES` description that quotes the old numbers.
- [ ] **Step 4: Run the gates and commit** `feat: V5A bigger payouts for four arcade games`.

---

### Task 4: Wire Runner is endless

**Files:**
- Modify: `src/minigames/wireRunner.ts`, `src/sim/config.ts`
- Test: `tests/minigames/wireRunner.test.ts`, `tests/sim/config.test.ts`, `tests/sim/records.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`

**Interfaces (produces):**
- `WIRE_RUNNER_CONFIG = { ticketsPerSecond: 5 }`
- Profile `wire_runner`: `houseRecord: 200`, `skilledRun: 340`, no `maxRun`.
- `WIRE_SECTION_PX = 1800`. With `n = distance / WIRE_SECTION_PX`, not rounded:
  - `wireSpeedAt(distance): number` = `min(330, 150 + 20n)`
  - `wireHalfWidthAt(distance): number` = `max(22, 46 − 3n)` up to `n = 9`, then `max(8, 22 − 0.5(n − 9))` *(plan call)*
- `sparkSteerSpeed(distance): number` = `0.9 × wireSpeedAt(distance) + 60`
- State:

```ts
export interface WireRunnerState {
  /** Circuit heights every WIRE_POINT_SPACING_PX; `points[0]` is point number `firstPoint`. */
  points: number[];
  firstPoint: number;
  distance: number;
  sparkY: number;
  /** Seconds until the spark moves; only at the start of the run. */
  intro: number;
  survived: number;
  baseTickets: number;
  gameOver: boolean;
}
```

- `stepWireRunner(state, dt, steer, rng): { touched: boolean }`
- `baseTickets = floor(5 × survived)`. The intro doesn't count.
- The levels, their card, `levelsCleared` and `all_clear` go.

- [ ] **Step 1: Write the failing tests**, replacing the level tests.

```ts
it('speeds up and narrows without a jump', () => {
  expect([0, 1, 9, 20].map((n) => wireSpeedAt(n * 1800))).toEqual([150, 170, 330, 330]);
  expect([0, 1, 8, 9, 11, 60].map((n) => wireHalfWidthAt(n * 1800))).toEqual([46, 43, 22, 22, 21, 8]);
});
it('pays 5 tickets a second, and nothing for the intro', () => {
  // flat circuit: 1 s intro, then 10.1 s
  expect(state.baseTickets).toBe(50);
});
it('one long frame equals many short ones', () => {
  // the same 0.25 s as one step and as 30: equal distance, survived, tickets and touch
});
it('never runs out: a perfectly steered run passes 20 sections with no pause', () => {
  expect(state.gameOver).toBe(false);
  expect(state.points.length).toBeLessThan(20); // points behind the board are dropped
});
it('each new point draws one value and moves at most 90 px, inside 90 to 390', () => {});
it('a touch ends the run and keeps the tickets', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/minigames/wireRunner.test.ts --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement.** Generate points far enough ahead that the board's right edge is always covered. Draw each wall with the half width at that point's own distance, so what you see is what touches. The header shows `TIME` with whole seconds. The game-over banner reads `SHORT CIRCUIT`, then `SURVIVED: 47s  •  +235 BASE TICKETS`. A correct-answer sound plays every 10 seconds survived *(plan call)*. Update the footer, start banner and `MACHINES` description.
- [ ] **Step 4: Run the gates and commit** `feat: V5A Wire Runner is one endless circuit`.

---

### Task 5: Scavenging finds

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/scavenge.ts`, `src/sim/types.ts`, and any text that handles `'bill'`
- Test: `tests/sim/scavenge.test.ts`, `tests/ui/scavengeActions.test.ts`

**Interfaces (produces):**
- `FIND_WEIGHTS = { cash: 60, tickets: 35 }`, `CASH_FIND_CENTS = [50, 150]`, `TICKET_FIND_RANGE = [50, 300]`
- `Find` kinds are `cash`, `tickets` and `wallet`. `coins` and `bill` go, with their two constants.

- [ ] **Step 1: Write the failing tests.**

```ts
it('ordinary finds are $0.50 to $1.50 or 50 to 300 tickets', () => {
  // over 2,000 seeded shifts, every find is in range, and both ends of each range are reached within 5%
});
it('still draws two values per ordinary find', () => { /* the draw count for a shift is unchanged */ });
```

- [ ] **Step 2: Run** the two files. Expect FAIL.
- [ ] **Step 3: Implement.** Wallets are unchanged. `leaves the existing seeded rolls unchanged` passes unedited.
- [ ] **Step 4: Run the gates and commit** `feat: V5A new scavenging finds`.

---

### Task 6: The guard who caught you follows you

**Files:**
- Modify: `src/world/securityGuards.ts`, `src/main.ts`, `src/stealthFlow.ts`
- Test: `tests/world/securityGuards.test.ts`, `tests/ui/stealthFlow.test.ts`

**Interfaces (produces):**
- `SecurityGuardManager.followPlayer(guardId: string): boolean`. That guard becomes the tail until `reset`. It returns false, changing nothing, when there is already a tail or no such guard.
- A private `tailId: string | null` replaces the check against `TAIL_GUARD_ID` in `resumePatrol`. `reset` sets it to `TAIL_GUARD_ID` on a penalty shift and to null otherwise.
- `stealthFlow.ts`: `FOLLOWED_TOAST = 'The guard is sticking with you until the shift ends.'`

- [ ] **Step 1: Write the failing tests.**

```ts
it('the guard who caught the player tails them after the escort, and the others patrol', () => {
  guards.beginEscort('guard_1');
  expect(guards.followPlayer('guard_1')).toBe(true);
  guards.endEscort();
  expect(modes(guards)).toMatchObject({ guard_0: 'patrolling', guard_1: 'tailing', guard_2: 'patrolling' });
});
it('keeps to the tail distance from wherever the escort ended', () => { /* settles 3 to 6 m behind */ });
it('there is only ever one follower', () => {
  guards.followPlayer('guard_1');
  expect(guards.followPlayer('guard_2')).toBe(false);
});
it('on a penalty shift the tail stays the only follower', () => {
  guards.reset(3, { tail: true });
  expect(guards.followPlayer('guard_1')).toBe(false);
});
it('after chasing the player he goes back to following', () => { /* clearPursuit leaves him tailing */ });
it('the follower is never sent to the monitors', () => {});
it('a new shift frees him', () => {
  guards.reset(4);
  expect(guards.getAgents().every((g) => g.mode === 'patrolling')).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/securityGuards.test.ts --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement the manager.**
- [ ] **Step 4: Wire `main.ts`.** Call `followPlayer` with the catching guard's id before `guards.endEscort()` in both places a shakedown settles: `resolveEscort`, and the no-cabinet branch of `beginEscortWalk`. Do it only while `state.phase === 'shift'`. When it returns true, add `FOLLOWED_TOAST` to the result toast, so that it doesn't replace it. A passed shakedown is followed too.
- [ ] **Step 5: Check the bell and restart by reading.** Both settle through `resolveEscort` and are followed by `resetGuards` before play goes on. State in the report the lines that prove it.
- [ ] **Step 6: Run the gates and commit** `feat: V5A a guard follows you after a catch`.

---

### Task 7: Browser smoke script (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-26-pay-to-work-v5a/smoke-v5a.cjs`, on the pattern of `.superpowers/sdd/2026-12-25-pay-to-work-v4f/smoke-v4f.cjs`

- [ ] **Step 1: Write it.** Headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. One section each for:
  - a card bought from Dez appearing in Pockets
  - the two kits' prompts
  - two glasses jobs finished with mixed glasses
  - each of the five games opening and showing its new numbers
  - a catch, then the same guard following
- [ ] **Step 2: Run** `node --check` on it, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the script itself; the user does.

---

## Coverage

| Spec | Task |
|---|---|
| A1 Override Card, A2 kits | 1 |
| A3 Collect Glasses | 2 |
| A4 payouts and records | 3, 4 |
| A5 scavenging | 5 |
| A6 the guard | 6 |
