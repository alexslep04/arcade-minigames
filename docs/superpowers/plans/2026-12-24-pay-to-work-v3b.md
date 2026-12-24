# Pay to Work — V3B Implementation Plan (Arcade Jobs, the Dual-Use Toolkit & Machine Rigging)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver V3B:
- 12-minute shifts.
- A run-persistent **Toolkit** and **Cabinet Key**, plus stackable **Technician Override Cards**.
- A **Job Board** at the manager booth with 4 re-randomised jobs per shift: repair, collect a coin box, clean a spill, unjam a claw, collect glasses. Completing all 4 pays a bonus.
- Coin boxes and ticket hoppers on all 42 cabinets.
- Random cabinet breakdowns.
- A tap/hold **cabinet panel** that offers job actions and four tampering actions (skim, pull, boost, wipe), judged by one suspicion rule and the existing witness rules.
- Two new TV cards.

**Architecture:**

New pure modules:
- `src/sim/cabinets.ts`: per-slot coin box, hopper, broken and boost state, tampering math, breakdown scheduling.
- `src/sim/jobs.ts`: job generation, job progress and rewards, the suspicion rule, panel-menu entries.
- `src/world/jobSpots.ts`: fixed spill and glasses candidate positions; no `three`.

Both sim modules plug into `dispatch` in `src/sim/engine.ts` like `crime.ts` does.

Three.js side:
- `ArcadeWorld` gains:
  - a `job_board` interactable;
  - cabinet status overlays: `OUT OF ORDER` sign, wrench marker, boost sparkle;
  - per-shift spill decals and glasses props;
  - a glasses return tray.
- `NpcManager` treats broken slots as taken.

`src/main.ts`:
- Replaces the keydown-to-play cabinet path with tap-vs-hold.
- Hosts the panel menu (`src/ui/panelMenu.ts`) and the wiring puzzle (`src/ui/wiringPuzzle.ts`) through `openStealth`.
- Runs the job and tamper holds through `HoldToAct`.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-24-pay-to-work-v3b-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-24-pay-to-work-v3b-design.md). Read §3.5 (one suspicion rule) and §4 (interactions) before any task. Where it conflicts with older V2 docs or plans, V3 wins.
**Branch:** `2026-12-24-pay-to-work-v3b` (already created from `main` after the V3A merge; do not switch).

## Global Constraints

- **Pure simulation boundary:**
  - `src/sim/` has zero imports from `three`, `@dimforge/rapier3d-compat` or DOM globals (`window`, `document`, `localStorage`).
  - `src/world/jobSpots.ts` must not import `three` or touch DOM globals.
  - Every new random roll takes an injected `rng: () => number`.
- **rng order:** draw every new random value (jobs, breakdown schedule) **after** all existing draws in `createInitialState` and `NEXT_SHIFT`, so existing seeded tests keep their values.
- **Safe DOM:** zero `innerHTML` (`createElement` / `textContent` only).
- **Deterministic tests:** no unmocked `Math.random()` in new or changed tests; inject rng everywhere, including guard/NPC managers built in tests.
- **Floor & colliders:**
  - The floor collider top stays at `y = -0.05`.
  - The job board gets an accurate collider and is registered as an occluder.
  - Spill decals, glasses, the return tray and cabinet overlays are collider-free, and none may sit inside another collider.
  - No prop blocks a nav-graph edge; tests check every arcade, customer and guard edge with `InteractableManager.canWalk`.
- **Prompts:**
  - Every on-screen key prompt goes through `formatPrompt` with the live keybind map. `formatPrompt` maps `[E]` and `[Hold E]`.
  - Number-key hints in the panel menu are literal digits.
- **Overlays & modes:**
  - Esc closes the panel menu, the job board and the wiring puzzle without opening Pause.
  - All three are `openStealth` sessions, so they tear down on timer expiry, `handleShiftEnded` and `handleRestartRun`.
  - An armed job/tamper hold is also cleared there, and when an escort starts.
- **GPU hygiene:** redraw canvases only when their content key changes; dispose every geometry, material and texture created, including per-shift spill and glasses props when they are rebuilt.
- **Scope:**
  - Do NOT implement V2B Colyseus online multiplayer.
  - No V3C/V3D features: no Dez/fence, no scavenging, no stockroom/breaker jobs.
  - Override Cards come only from the all-jobs bonus in V3B.
- **Exact values (spec):**
  - `SHIFT_DURATION_SECONDS = 720`; quotas unchanged.
  - Jobs per shift `4`, at most `2` of one type. Rewards: repair `60`, collect `40`, spill `30`, unjam `40`, glasses `35`. All-jobs bonus `+150` tickets and `1` Override Card, once per shift.
  - Coin box starts at `200¢` and gains `+100¢` per finished NPC session; player plays add nothing; no cap; resets each shift.
  - Hopper starts at `120` tickets and never refills; the player may pull at most `floor(120 × 0.40) = 48` per cabinet per shift.
  - Boost: next `3` paid, unforfeited runs on that cabinet pay `×1.5` tickets (rounded), consumed one per run.
  - Wipe: the slot's record returns to its game's `houseRecord`.
  - Boost and Wipe each consume `1` Override Card.
  - Breakdowns every `120–180 s` (uniform, seeded), at most `3` broken at once.
  - Repair targets start the shift broken; a slot that was a repair target last shift is excluded.
  - Hold times: panel open `0.6 s`; collect `2 s`; spill `3 s`; unjam `3 s`; each tamper `3 s`; wiring puzzle `10 s`.
  - Witnesses: customers `110°/8 m/LOS` (`findCustomerWitness`), guards `110°/16 m/LOS` (`guards.hasLineOfSight(eye)`), stall occupants never.
- **Exact copy (spec):**
  - `[E] Job Board`
  - `[E] Open panel (Key/Toolkit)`
  - `[E] Repair (Job)`
  - `Needs an Override Card`
  - `Someone saw you messing with that machine!`
  - `OUT OF ORDER`
  - HUD tracker `Jobs N/4`
- **Shell:** commands are written for PowerShell. In Git Bash, replace `; if ($LASTEXITCODE -eq 0) { X }` with `&& X`.

## Controller rulings baked into this plan (spec §5 "left to the builder", and gaps)

- **Tap vs hold:** on a playable cabinet, a key-up before `0.6 s` plays; reaching `0.6 s` opens the panel. A broken cabinet or a jammed claw cannot be played, so a **tap** there opens the panel directly; this is what makes the spec's `[E] Repair (Job)` literal.
- **Delivering coin boxes:** opening the Job Board during a shift while carrying job cash delivers it first, with a toast, and then shows the board.
- **Skimming your own collect target:** skimming the coin box of an open collect job **fails that job**, since the box is gone. It is judged as tampering. This stops a skim-then-collect-an-empty-box exploit.
- **Unjam targets:** an assigned unjam target claw starts the shift **jammed**, mirroring the repair-target rule. It cannot be played until unjammed.
- **Returning glasses:** glasses go to a new `glasses_return` tray on the Token Tap bar counter, not to the bartender, so the bar menu is unchanged.
- **Breakdown eligibility:** a breakdown never hits a slot that is already broken, the player's active slot, or the target of any assigned repair or collect job.
- **Panel menu:** it is a world-live mode. Guards and customers keep moving, pointer lock is released and the player stands still. A guard catch while it is open forfeits it first.

## Review Focus

1. **A tap still plays, and a hold never also plays.**
   - Key-up before `0.6 s` on a playable cabinet runs the existing pay-and-play path exactly once.
   - Reaching `0.6 s` opens the panel and the later key-up does nothing.
   - Changing target mid-press cancels both.
   - The escort cabinet keeps its existing immediate start.
   - Pickpocket holds are unaffected.

   *(Pinned in Task 6)*
2. **Money is conserved across collect, skim and pull.**
   - A coin box can be emptied once; collect and skim both zero it.
   - Pull never exceeds `48` per slot per shift, even over repeated pulls, and never exceeds the hopper.
   - Skimmed cash and pulled tickets land in `stolenCashCents` / `stolenTickets`, so a shakedown returns them.
   - Undelivered job cash is confiscated by a shakedown and moves into cash at shift end **before** the Piggy Bank carryover is applied.

   *(Pinned in Tasks 1 & 2)*
3. **The suspicion rule has no loophole.** Only an open job of the matching type on that exact target is legitimate. These are all tampering and always witness-checked:
   - a finished job;
   - a job action on the wrong target;
   - any skim, pull, boost or wipe, including on your own job target.

   *(Pinned in Tasks 2 & 6)*
4. **Broken means broken everywhere.**
   - The player cannot play a broken slot.
   - NPCs never pick one, and an NPC on a slot when it breaks is shooed.
   - Escort candidates exclude broken slots.
   - Breakdowns never exceed 3 and never hit the player's active slot.
   - A repaired slot becomes playable at once.

   *(Pinned in Tasks 1, 4 & 7)*
5. **Every new mode tears down.**
   - The panel menu, an armed hold, the job board and the wiring puzzle all close on timer expiry, shift end, restart and guard catch.
   - Esc never opens Pause from any of them.
   - A cancelled wiring puzzle (Esc or 10 s timeout) leaves the repair job open.

   *(Pinned in Tasks 3, 6 & 7)*

---

### Task 1: Sim — 12-Minute Shifts, Staff Items & the Cabinet Economy

**Files:**
- Create: `src/sim/cabinets.ts`
- Modify: `src/sim/config.ts`, `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/crime.ts`
- Test: `tests/sim/cabinets.test.ts` (new), `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`

**Interfaces:**
- Produces, config:
  - `SHIFT_DURATION_SECONDS = 720`
  - `COIN_BOX_START_CENTS = 200`, `COIN_BOX_NPC_SESSION_CENTS = 100`
  - `HOPPER_START_TICKETS = 120`, `HOPPER_PULL_CAP_RATE = 0.4`
  - `BOOST_RUNS = 3`, `BOOST_PAYOUT_MULTIPLIER = 1.5`
  - `BREAKDOWN_INTERVAL_SECONDS = [120, 180] as const`, `MAX_BROKEN_CABINETS = 3`
- Produces, types:
  - `CabinetEconomyState = { coinBoxCents: number[]; hopperTickets: number[]; hopperPulledTickets: number[]; broken: boolean[]; boostRunsLeft: number[]; nextBreakdownAtSeconds: number }`, with arrays parallel to `machineSlotAssignment`.
  - `GameState.cabinets: CabinetEconomyState`
  - `PlayerState.staff: { toolkit: boolean; cabinetKey: boolean; overrideCards: number; jobCashCents: number }`
  - `TamperAction = 'skim' | 'pull' | 'boost' | 'wipe'`
  - Action `{ type: 'CABINET_TAMPER'; playerId: PlayerId; slotIndex: number; tamper: TamperAction }`
- Produces, `cabinets.ts`:
  - `createCabinetEconomy(slotCount: number, rng: Rng): CabinetEconomyState`, which schedules the first breakdown at `SHIFT_DURATION_SECONDS − (120 + 60·rng())`.
  - `hopperPullAllowance(c: CabinetEconomyState, slot: number): number`, `= min(hopperTickets[slot], floor(120·0.4) − hopperPulledTickets[slot])`, clamped at 0.
  - `applyTamper(state: GameState, action): GameState`
  - `stepBreakdowns(state: GameState, nextTimeRemaining: number, protectedSlots: ReadonlySet<number>, rng: Rng): CabinetEconomyState`
  - `boostedTickets(tickets: number): number`, `= Math.round(tickets × 1.5)`

- [ ] **Step 1: Write failing tests** in `tests/sim/cabinets.test.ts`:
  - `createInitialState(rng)` gives 42 coin boxes at `200`, 42 hoppers at `120`, none broken, no boosts. The player has `staff = { toolkit: true, cabinetKey: true, overrideCards: 0, jobCashCents: 0 }`.
  - `NPC_MACHINE_SESSION { slotIndex: 5 }` adds `100` to `coinBoxCents[5]` even when the record is unchanged (rng `() => 0`). Player `RECORD_ARCADE_RESULT` adds nothing.
  - `skim` moves the whole box into `cashCents` and `crime.stolenCashCents`, and the box becomes `0`. A second skim is a no-op (`state` unchanged by reference).
  - `pull`:
    - the first pull adds `48` tickets to `tickets`, `stolenTickets` and `hopperPulledTickets`, and the hopper becomes `72`;
    - a second pull is a no-op;
    - with `hopperPulledTickets[slot] = 30`, a pull gives `18`.
  - With `overrideCards: 0`, `boost` and `wipe` are no-ops.
  - With `overrideCards: 2`:
    - `boost` sets `boostRunsLeft = 3` and leaves `1` card;
    - `wipe` sets `cabinetRecords[slot] = 60` (`houseRecord`) after a raised record of `95`, leaving `0` cards.
  - Boosted payout:
    - On a boosted slot, a paid run with `baseTickets` giving `40` awards `60`, and `boostRunsLeft` drops to `2`.
    - A free play (`wasFree`) and a forfeited run do not consume a boost.
    - `cabinetRecords` still gets the raw score.
  - `SECURITY_SHAKEDOWN_BEGIN` returns skimmed cash and pulled tickets (existing loot path), and sets `staff.jobCashCents` to `0`.
  - `evaluateShift` adds `jobCashCents` to cash **before** carryover: cash `400`, job cash `200`, Piggy Bank L0 (50%) carries `300`.
  - `NEXT_SHIFT` resets the economy (boxes `200`, hoppers `120`, pulled `0`, broken all false except repair targets (Task 2), boosts `0`) and keeps `overrideCards`. `START_RUN` resets `overrideCards` to `0`.
  - `stepBreakdowns` with rng `() => 0`:
    - breaks the lowest eligible slot when time crosses `nextBreakdownAtSeconds`, then reschedules `120` s later;
    - with 3 already broken it breaks nothing but still reschedules;
    - it never breaks a `protectedSlots` member.
  - Phase guard: every new action is a no-op outside `phase === 'shift'`.
- [ ] **Step 2: Run** `npx vitest run tests/sim/cabinets.test.ts`. Expected: FAIL, because `cabinets.ts` is missing.
- [ ] **Step 3: Implement.**
  - **Config:** set `SHIFT_DURATION_SECONDS = 720` and update `tests/sim/config.test.ts`.
  - **Constants and `cabinets.ts`:** add the constants, the types and `cabinets.ts`.
  - **Engine:**
    - Route `CABINET_TAMPER` to `applyTamper`.
    - In `NPC_MACHINE_SESSION`, always add the coin-box cents.
    - In `RECORD_ARCADE_RESULT`, apply the boost after Liquid Luck, only when `active.slotIndex` has `boostRunsLeft > 0`, `!active.wasFree` and the run is not forfeited.
    - In `TICK_TIMER`, call `stepBreakdowns`. `protectedSlots` = the player's `activeMachine.slotIndex` plus the Task 2 job targets, so leave a hook such as `jobProtectedSlots(state)` that returns an empty set until Task 2.
    - In `evaluateShift`, move job cash into cash first.
  - **Crime:** in `crime.ts` `SECURITY_SHAKEDOWN_BEGIN`, zero `jobCashCents`.
  - **Repo hygiene:** grep `src` for shift-length literals (`480`, `8 min`, `8:00`) outside minigame board sizes and fix any hit.
- [ ] **Step 4: Run** `npx vitest run tests/sim; npx tsc --noEmit`. Expected: all sim tests PASS (update any test that hard-coded 480 to import the constant), and tsc is clean.
- [ ] **Step 5: Commit** `feat(sim): 12-minute shifts, toolkit and cabinet key, coin boxes, hoppers, boosts, wipes and breakdowns`

---

### Task 2: Sim — Jobs, the All-Jobs Bonus, the Suspicion Rule & Panel Entries

**Files:**
- Create: `src/sim/jobs.ts`
- Modify: `src/sim/config.ts`, `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/cabinets.ts`, `src/sim/crime.ts`, `src/sim/report.ts`
- Test: `tests/sim/jobs.test.ts` (new), `tests/sim/report.test.ts`

**Interfaces:**
- Consumes: Task 1's `CabinetEconomyState`, `PlayerState.staff`, `TamperAction`, and the `jobProtectedSlots` hook.
- Produces, config:
  - `JOBS_PER_SHIFT = 4`, `MAX_JOBS_PER_TYPE = 2`
  - `JOB_REWARD_TICKETS: Record<JobType, number> = { repair: 60, collect_coins: 40, clean_spill: 30, unjam_claw: 40, collect_glasses: 35 }`
  - `ALL_JOBS_BONUS_TICKETS = 150`, `ALL_JOBS_BONUS_OVERRIDE_CARDS = 1`
  - `SPILL_SPOT_COUNT = 8`, `GLASSES_SET_COUNT = 4`, `GLASSES_PER_JOB = 3`, `CLAW_MACHINE_COUNT = 3`
- Produces, types:
  - `JobType = 'repair' | 'collect_coins' | 'clean_spill' | 'unjam_claw' | 'collect_glasses'`
  - `JobStatus = 'open' | 'carrying' | 'done' | 'failed'`
  - `ShiftJob = { id: string; type: JobType; target: number; status: JobStatus; progress: number }`. `target` is a slot index (repair, collect), a spill spot, a claw index or a glasses set.
  - `ShiftJobsState = { list: ShiftJob[]; bonusAwarded: boolean; previousRepairSlots: number[] }`
  - `GameState.jobs: ShiftJobsState`
- Produces, actions:
  - `JOB_COMPLETE { playerId; jobId }` for repair, clean_spill, unjam_claw and collect_glasses (glasses need `progress === 3`).
  - `JOB_COLLECT_COIN_BOX { playerId; jobId }`
  - `JOB_DELIVER_COIN_BOX { playerId }`
  - `JOB_PICK_GLASS { playerId; jobId }`
- Produces, `jobs.ts`:
  - `generateShiftJobs(rng: Rng, slotCount: number, previousRepairSlots: readonly number[]): ShiftJob[]`
  - `jobProtectedSlots(state: GameState): Set<number>`, which replaces the Task 1 hook.
  - `isJammedClaw(state, clawIndex: number): boolean`
  - `isLegitimateAction(jobs: ShiftJobsState, kind: PanelActionKind, target: number): boolean`
  - `PanelActionKind = 'repair' | 'collect' | 'unjam' | TamperAction`
  - `panelEntries(state: GameState, playerId: PlayerId, target: { kind: 'cabinet'; slot: number } | { kind: 'claw'; claw: number }): PanelEntry[]`
  - `PanelEntry = { kind: PanelActionKind; label: string; enabled: boolean; reason: string | null; legitimate: boolean; holdSeconds: number }`
  - `openJobCount(state): number`, `jobsDoneCount(state): number`
- Produces, report: `ShiftReport` gains `jobsCompleted: number; jobsTotal: number; jobCashPocketedCents: number`.

- [ ] **Step 1: Write failing tests** in `tests/sim/jobs.test.ts`.

  **Job generation and shift start:**
  - `generateShiftJobs` with seeded rngs over 200 seeds:
    - always 4 jobs, ≤2 per type, ids `job_0..job_3`;
    - same-type targets are distinct;
    - repair targets never in `previousRepairSlots`;
    - collect targets never equal a repair target;
    - every target is in range (slots `<42`, spills `<8`, claws `<3`, glasses sets `<4`).
  - After `createInitialState` / `NEXT_SHIFT`, every repair target slot is `broken`, and `previousRepairSlots` holds last shift's repair slots.
  - `isJammedClaw` is true exactly for open unjam targets.

  **Job actions:**
  - `JOB_COMPLETE` on an open repair job:
    - adds `60` to `tickets`, `totalTicketsEarned` and `shiftStats.ticketsEarned`;
    - unbreaks the slot;
    - sets status `done`.
    - Repeating it is a no-op.
  - Collect:
    - `JOB_COLLECT_COIN_BOX` moves the box into `staff.jobCashCents` with status `carrying` and the box at `0`.
    - `JOB_DELIVER_COIN_BOX` pays `40` and sets status `done`. Job cash is cleared, and the player's `cashCents` is unchanged: the cash goes to the arcade.
  - Glasses: `JOB_PICK_GLASS` ×3, then `JOB_COMPLETE` pays `35`. `JOB_COMPLETE` at `progress 2` is a no-op, and a 4th pick does not exceed `3`.

  **Bonus, undelivered cash and confiscation:**
  - All-jobs bonus: completing the 4th job adds `150` + its reward and `overrideCards + 1`, and sets `bonusAwarded`; nothing more is awarded afterwards.
  - Undelivered collect at shift end: status `failed`, no bonus, and `report.jobCashPocketedCents` equals the carried amount. `report.jobsCompleted` / `jobsTotal` are correct.
  - Shakedown begin while carrying: job cash `0`, and the collect job becomes `failed`.
  - Skim on an open collect target's slot: the box is taken as stolen cash and that job becomes `failed` (ruling).

  **Suspicion rule and panel entries:**
  - `isLegitimateAction`:
    - true only for `repair` on an open repair target, `collect` on an open collect target, and `unjam` on an open unjam claw;
    - false for a `done` job, the wrong slot, and every tamper kind even on a job target.
  - `panelEntries` for a collect-target slot:
    - lists `collect` first (`legitimate: true`, `holdSeconds 2`), then `skim`, `pull`, `boost`, `wipe` (`holdSeconds 3`);
    - with `overrideCards 0`, boost and wipe are `enabled: false`, `reason: 'Needs an Override Card'`;
    - `pull` is disabled at allowance `0`, and `skim` at box `0`.
  - `panelEntries` for a broken repair target lists `repair` (`holdSeconds 10`) first.
  - `panelEntries` for a non-target claw is empty; for the jammed target claw it is `[unjam]`.
  - `stepBreakdowns` never breaks a `jobProtectedSlots` member.

- [ ] **Step 2: Run** `npx vitest run tests/sim/jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `jobs.ts` and wire it in:
  - **Generation:** draw types first, uniformly from the 5 types, re-drawing any type that already appears twice; then draw targets. Generate in `createInitialState` and `NEXT_SHIFT` **after** all existing rng draws. Mark the repair targets broken in the fresh economy.
  - **Rewards:** award the ticket reward in the same three counters that `RECORD_ARCADE_RESULT` uses.
  - **Report:** extend `buildShiftReport`, computing pocketed cash before `evaluateShift` zeroes it.
  - **Shift-end ordering:** in `evaluateShift`, record pocketed cash, fail carrying jobs, then move cash, then apply carryover.
- [ ] **Step 4: Run** `npx vitest run tests/sim; npx tsc --noEmit`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(sim): shift jobs with rewards and all-jobs bonus, override cards, suspicion rule and panel entries`

---

### Task 3: Inventory, HUD Tracker, Job Board Modal & Shift-Report Jobs Row

**Files:**
- Create: `src/ui/jobBoardModal.ts`
- Modify:
  - `src/ui/inventoryModel.ts`, `src/ui/inventoryModal.ts`
  - `src/ui/hud.ts`
  - `src/ui/shiftReport.ts`
  - `src/world/scene.ts` (job board prop and collider/occluder at the manager booth)
  - `src/world/interactables.ts` (`'job_board'` id and prompt)
  - `src/main.ts` (open board; deliver; tracker)
- Test: `tests/ui/inventory.test.ts`, `tests/ui/jobBoard.test.ts` (new), `tests/ui/uiViews.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- Consumes: Task 2's `ShiftJob`, `JOB_REWARD_TICKETS`, `openJobCount`, `jobsDoneCount`, `JOB_DELIVER_COIN_BOX`, and the `ShiftReport` job fields.
- Produces:
  - `describeJob(job: ShiftJob, names: { slot: (i: number) => string }): string`, in `src/ui/jobBoardModal.ts`. Examples: `Repair Snake (cabinet 7) — 60 Tickets`, `Collect the coin box from Pong Blitz (cabinet 12) — 40 Tickets`, `Clean a spill near the bar — 30 Tickets`, `Unjam Prize Claw 2 — 40 Tickets`, `Collect 3 glasses at Token Tap (2/3) — 35 Tickets`.
  - `class JobBoardModal { mount(container, view: JobBoardView, finish: () => void): void; handleEscape(): void; unmount(): void }`
  - `InventoryView.jobs: { label: string; status: JobStatus }[]`, and `InventoryView.items` gains `Toolkit`, `Cabinet Key`, `Override Cards ×N` and, when > 0, `Job Cash` (`$X.XX — deliver at the Job Board`).
  - `HudUpdateOptions.jobs?: { done: number; total: number } | null`, rendered as `Jobs N/4`.
  - `SPILL_SPOT_LABELS` and other names come from Task 5. Until then `describeJob` uses `near the bar | near the restrooms | in the snack alcove` keyed by an injected `spillArea(i)`.

- [ ] **Step 1: Write failing tests.**
  - **Inventory:** with `tests/ui/mockDom.ts`, the inventory view and modal show the Toolkit, Cabinet Key and Override Card count, a Jobs section with 4 rows and their statuses, and Job Cash only when non-zero. Assert on `textContent` only.
  - **Job board:**
    - The modal lists the 4 `describeJob` lines with ✓ on done and ✗ on failed jobs, plus the bonus line `Finish all 4: +150 Tickets & an Override Card`.
    - Esc calls `finish` once.
    - `unmount` removes the root.
    - It has no `innerHTML` (grep check in the test file, as in existing UI tests).
  - **HUD:** `update({ jobs: { done: 1, total: 4 } })` renders `Jobs 1/4` and does not touch the DOM on an identical repeat (signature check, as for buffs). `jobs: null` hides it.
  - **Shift report:** renders `Jobs 3/4` and, when `jobCashPocketedCents > 0`, the manager line `Manager: "That coin box came back light. No bonus for you."`
  - **World:** the `job_board` interactable exists within 2.5 m of `MANAGER_BOOTH_BOUNDS.managerX/Z`, has a collider and occluder, intersects no other collider, and every arcade/customer/guard nav edge still passes `canWalk`.
- [ ] **Step 2: Run** `npx vitest run tests/ui tests/world/world.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Job board prop:** a wall-mounted cork board on the booth's outside face. Pick a spot that keeps nav edges clear, and keep the `[E] Job Board` prompt (via `formatPrompt`).
  - **Opening it (`main.ts`):** opens through `openStealth('job_board', …)` in `pre_shift` and `shift`.
  - **Delivery:** in `shift`, when `staff.jobCashCents > 0`, dispatch `JOB_DELIVER_COIN_BOX` before mounting, then toast `Delivered $X.XX to the arcade: +N Tickets (40 per coin box).`
  - **All-jobs bonus:** when it lands, any path that dispatches a job completion shows the manager quip `Manager: "All four done? Here's a little something — don't tell corporate."` once.
  - **HUD:** passes `jobs` each frame during a shift.
- [ ] **Step 4: Run** `npm test; npx tsc --noEmit`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(ui): job board at the manager booth, jobs in inventory and HUD, jobs row on the shift report`

---

### Task 4: Cabinet Status Overlays, NPC Avoidance & Escort Exclusion

**Files:**
- Create: `src/world/cabinetStatus.ts`
- Modify: `src/world/scene.ts`, `src/world/npcs.ts`, `src/stealthFlow.ts`, `src/main.ts`
- Test: `tests/world/cabinetStatus.test.ts` (new), `tests/world/npcs.test.ts`, `tests/ui/stealthFlow.test.ts`

**Interfaces:**
- Consumes: `state.cabinets.broken`, `boostRunsLeft`, `state.jobs`, `isJammedClaw`.
- Produces:
  - `class CabinetStatusOverlays { constructor(slotCount: number); attach(slot: number, cabinet: THREE.Object3D): void; update(view: CabinetStatusView): void; dispose(): void }`
  - `CabinetStatusView = { broken: readonly boolean[]; jobTargets: ReadonlySet<number>; boosted: readonly boolean[] }`. Change detection is by array identity plus a job-target signature, the same pattern as `CabinetRecordPlates`.
  - `ArcadeWorld.setCabinetStatus(view)` and `ArcadeWorld.setClawStatus(jammed: readonly boolean[], jobTargets: ReadonlySet<number>)`. The claw gets a `JAMMED` sign and a wrench marker.
  - `NpcManager.setBlockedSlots(slots: ReadonlySet<string>)`. Blocked slot ids are merged into the taken set every update, and newly blocked occupied slots are shooed (`shooFromCabinet`).
  - `pickEscortCabinet(candidates, blocked?: ReadonlySet<MachineSlotInteractableId>)`
- Overlay meshes:
  - A red `OUT OF ORDER` canvas plane over the screen; one shared texture, drawn once.
  - A yellow wrench marker above the cabinet: one shared geometry and material, bobbing.
  - A faint boost sparkle: `THREE.Points`, 12 points, additive, one shared geometry.

- [ ] **Step 1: Write failing tests.**
  - **Overlays:**
    - `update` shows the sign only on broken slots, the wrench only on job targets, and the sparkle only on `boostRunsLeft > 0`.
    - An identical repeat touches nothing (spy on `visible` writes or a counter).
    - `dispose` disposes every shared geometry, material and texture.
  - **NPCs:**
    - With slot 3 blocked, `stepNpcAgent` destination picks never choose `cabinet_3` over 500 seeded rolls.
    - Blocking a slot an NPC is playing shoos it (activity leaves `playing_machine` and the slot is released).
  - **Escort:** `pickEscortCabinet` skips blocked slots even when nearest, and returns `null` when all are blocked.
- [ ] **Step 2: Run** the three test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Per-frame wiring (`main.ts`):** pass `setCabinetStatus` / `setClawStatus` / `npcManager.setBlockedSlots` each frame from state; overlays early-return when unchanged.
  - **Broken cabinet tap:** while the Task 6 panel is not yet built, a tap on a broken slot toasts `OUT OF ORDER — needs a repair.`, and a tap on a jammed claw toasts `JAMMED — needs a Toolkit.`. Task 6 replaces both with the panel.
  - **Escort:** pass broken slots as `blocked` to `pickEscortCabinet`.
  - **Playing a broken slot:** if the player somehow is on a slot when it breaks, the run finishes normally. Breakdowns already skip the active slot (Task 1).
- [ ] **Step 4: Run** `npm test; npx tsc --noEmit`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(world): out-of-order signs, job wrench markers and boost sparkle; NPCs and escorts avoid broken cabinets`

---

### Task 5: Spill Decals, Glasses & the Return Tray

**Files:**
- Create: `src/world/jobSpots.ts`, `src/world/jobProps.ts`
- Modify: `src/world/scene.ts`, `src/world/interactables.ts`
- Test: `tests/world/jobSpots.test.ts` (new), `tests/world/world.test.ts`

**Interfaces:**
- Consumes: `SPILL_SPOT_COUNT = 8`, `GLASSES_SET_COUNT = 4`, `GLASSES_PER_JOB = 3`, `state.jobs`.
- Produces, `jobSpots.ts` (pure):
  - `SPILL_SPOTS: readonly { x: number; z: number; area: 'bar' | 'restrooms' | 'snack' }[]`, length 8: 3 near the Token Tap bar, 3 in the restroom hallways (not inside stalls), and 2 in the snack alcove (`x ∈ [-15, 13]`, `z ∈ [15, 23]`).
  - `GLASSES_SETS: readonly (readonly { x: number; y: number; z: number }[])[]`, 4 sets × 3 glasses on Token Tap table tops.
  - `GLASSES_RETURN = { x, y, z }`, on the bar counter top.
- Produces, interactable ids: `spill_${n}`, `glass_${set}_${k}` and `glasses_return`, with `isSpillId`, `isGlassId` and `parseGlassId` helpers.
- Produces, `class JobProps`:
  - `constructor(scene, interactables)`
  - `sync(jobs: ShiftJobsState): void`: shows decals and glasses for open jobs only; a picked glass is hidden; it rebuilds only when the jobs signature changes.
  - `dispose(): void`
  - `ArcadeWorld.setJobProps(jobs)`
- Prompts:
  - `[Hold E] Clean spill (Job)`
  - `[E] Pick up glass (Job)`
  - `[E] Return glasses (N/3)` when carrying a full set, otherwise `Return glasses here (N/3)`, non-actionable.

- [ ] **Step 1: Write failing tests.**
  - **Spot list:**
    - Every `SPILL_SPOTS` point is on open floor, at least 0.6 m from any static collider box, and reachable: it lies within 1.5 m of a customer nav node with a `canWalk` segment to it.
    - Each glass sits on a table top: inside a table collider's XZ footprint, with `y` within 0.05 m of the top.
    - `GLASSES_RETURN` is on the counter.
    - The pure-module check passes: no `three` import.
  - **World:**
    - After `setJobProps` with one spill and one glasses job, exactly those props are visible and registered.
    - A second identical call creates no new geometry.
    - Every nav edge still passes `canWalk`.
    - `dispose` frees the decal and glass geometries and materials.
- [ ] **Step 2: Run** the test files. Expected: FAIL.
- [ ] **Step 3: Implement** with shared geometries: a translucent decal `CircleGeometry` at `y = 0.002` and a small glowing `CylinderGeometry` glass. No colliders.
- [ ] **Step 4: Run** `npm test; npx tsc --noEmit`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(world): per-shift spill decals, Token Tap glasses and a glasses return tray`

---

### Task 6: Tap-vs-Hold, the Panel Menu, Action Holds & the Witness Check

**Files:**
- Create: `src/ui/panelMenu.ts`
- Modify: `src/stealthFlow.ts`, `src/main.ts`, `src/ui/hud.ts`, `src/world/interactables.ts`
- Test: `tests/ui/panelMenu.test.ts` (new), `tests/ui/stealthFlow.test.ts`

**Interfaces:**
- Consumes: Task 2's `panelEntries`, `isLegitimateAction` and `CABINET_TAMPER`; Task 4's status; `findCustomerWitness`, `guards.hasLineOfSight(eye)`, `guards.alert(eye)`, `npcManager.turnToward`.
- Produces, `stealthFlow.ts`:
  - `PANEL_HOLD_SECONDS = 0.6`
  - `class TapOrHold { constructor(holdSeconds = 0.6); press(target: string): void; update(dt: number, held: boolean, currentTarget: string | null): 'hold' | null; release(currentTarget: string | null): 'tap' | null; cancel(): void }`
    - `release` returns `'tap'` only if the press is live, under 0.6 s, and on the same target.
    - Reaching 0.6 s returns `'hold'` once; after that `release` returns `null`.
    - A target change cancels.
  - `tamperOutcome(legitimate: boolean, witnessed: boolean): { markWanted: boolean; alertGuards: boolean; toast: string | null }`. When tampering is witnessed, the toast is `Someone saw you messing with that machine!`.
- Produces, `panelMenu.ts`: `class PanelMenu { mount(container, title: string, entries: PanelEntry[], finish: (kind: PanelActionKind | null) => void): void; handleKey(code: string): boolean; handleEscape(): void; unmount(): void }`.
  - Keys: `Digit1..Digit6` pick an enabled entry by index; ArrowUp/ArrowDown move the highlight; the interact key picks the highlighted entry. Disabled entries show `reason`. Buttons are clickable.
- **Main flow:**
  1. On interact keydown over a `cabinet_N` (or a jammed claw) during a shift with no escort, `TapOrHold.press`.
     - A broken slot or jammed claw opens the panel immediately on tap (ruling).
     - Over a playable cabinet, the existing pay-and-play code moves into a `playCabinet(hitId)` function called on `'tap'`.
  2. `'hold'` opens the panel via `openStealth('cabinet_panel', null, …)`. Pointer lock is released.
     - Guards, NPCs and the timer keep updating in `cabinet_panel`, so the guard-update condition becomes `mode === 'walking' || mode === 'cabinet_panel'`.
     - The player does not move.
     - The panel auto-closes if a guard catches the player; the catch path calls `forfeitStealth()` first.
  3. A chosen entry arms `armedAction = { kind, target, legitimate, hold: new HoldToAct(entry.holdSeconds) }`. The HUD prompt reads `[Hold E] <label>` with the ring (`holdProgress`). The hold fills while E is held on that target.
     - Looking away, or the target turning invalid, disarms the action.
     - So do Esc, timer expiry, `handleShiftEnded`, `handleRestartRun` and an escort start.
  4. On completion (other than repair, which is Task 7):
     - Dispatch the action.
     - If `!legitimate`, compute `witnessed = findCustomerWitness(eye) !== null || guards.hasLineOfSight(eye)`, then apply `tamperOutcome`: `MARK_OUTFIT_WANTED`, `guards.alert(eye)` and turn the witness toward the player.
     - Toasts on success: `Skimmed $X.XX from the coin box.`, `Pulled N Tickets from the hopper.`, `Boosted: next 3 paid runs pay +50%.` and `Record wiped back to the house score (N).`
  5. Prompts:
     - A playable cabinet shows `[E] Play · [Hold E] Open panel (Key/Toolkit)`. When the cabinet is a job target, ` (Job)` is appended to the panel half.
     - A broken repair target shows `[E] Repair (Job)`.
     - Other broken cabinets show `OUT OF ORDER · [E] Open panel (Key/Toolkit)`.
     - The existing record/challenge suffix is kept.
- [ ] **Step 1: Write failing tests.**
  - **`TapOrHold`:**
    - tap at `0.3 s` → `'tap'`;
    - hold → `'hold'` at `0.6 s` and a later `release` → `null`;
    - a target change mid-press → neither;
    - `cancel` → neither.
  - **`tamperOutcome`:**
    - `(true, true)` → no mark, no alert, no toast;
    - `(false, false)` → no mark;
    - `(false, true)` → mark, alert and the exact toast.
  - **`PanelMenu`** (mockDom): renders entries in order with labels; `Digit2` picks entry 2; a disabled entry cannot be picked and shows `Needs an Override Card`; Esc finishes `null` once; zero `innerHTML`.
- [ ] **Step 2: Run** `npx vitest run tests/ui`. Expected: FAIL.
- [ ] **Step 3: Implement** as above. Number keys route to `PanelMenu.handleKey` only in `cabinet_panel` mode. Esc goes through the existing `stealth.overlay.handleEscape()` path, which needs no Pause because pointer lock was already released with `overlayReleasedLock`.
- [ ] **Step 4: Run** `npm test; npx tsc --noEmit; npm run build`. Expected: PASS, clean, built.
- [ ] **Step 5: Commit** `feat(stealth): tap-to-play or hold for the cabinet panel, armed holds and the one-rule witness check for tampering`

---

### Task 7: Job Actions — Wiring Puzzle, Collect, Unjam, Spills & Glasses

**Files:**
- Create: `src/ui/wiringPuzzle.ts`
- Modify: `src/main.ts`, `src/stealthFlow.ts`
- Test: `tests/ui/wiringPuzzle.test.ts` (new), `tests/ui/stealthFlow.test.ts`

**Interfaces:**
- Consumes: Task 2's job actions, Task 5's ids and props, and Task 6's armed-hold flow and `PanelEntry.holdSeconds`.
- Produces: `class WiringPuzzle { constructor(rng: Rng, onDone: (solved: boolean) => void); mount(container): void; update(dt: number): void; handleEscape(): void; unmount(): void }`.
  - Three coloured wire ends on the left (red, yellow, blue) and three shuffled terminals on the right, on a canvas.
  - Click a wire, then its matching terminal, to connect. A wrong terminal flashes and does not connect.
  - All three connected means `onDone(true)`.
  - A visible 10 s bar; timeout or Esc means `onDone(false)`.
  - It redraws only when its state key changes (time is bucketed to 0.1 s).
- **Main flow:**
  - **Repair:** choosing `repair` opens `openStealth('wiring', false, …)`. `true` dispatches `JOB_COMPLETE` with the toast `Repaired! +60 Tickets.`. `false` or forced keeps the job open with the toast `Repair abandoned — the job's still yours.`
  - **Collect:** completing it dispatches `JOB_COLLECT_COIN_BOX` with the toast `Collected $X.XX — deliver it at the Job Board.`
  - **Unjam:** completing it dispatches `JOB_COMPLETE`; the claw becomes playable.
  - **Spill:** `spill_N` uses a plain `HoldToAct(3)` on `[Hold E]`, no panel; completion dispatches `JOB_COMPLETE`.
  - **Glasses:** `glass_*` tap → `JOB_PICK_GLASS`. `glasses_return` tap with `progress 3` → `JOB_COMPLETE`.
  - **Witnesses:** none of these job actions is witness-checked (alibi).
  - **Feedback:** every completion plays `sound.playTicketPayout()`, toasts `+N Tickets`, and the all-jobs quip from Task 3 when the bonus lands.
- [ ] **Step 1: Write failing tests.**
  - **`WiringPuzzle`** (mock2d canvas):
    - connecting all three with the correct clicks → `onDone(true)` once;
    - a wrong terminal does not connect;
    - `update(10.01)` → `onDone(false)` once;
    - Esc → `onDone(false)` once;
    - no redraw on `update(0.01)` within the same 0.1 s bucket;
    - the terminal shuffle uses the injected rng.
  - **`stealthFlow`:** add the pure helper `jobCompletionToast(job: ShiftJob, reward: number): string` and test the exact strings above.
- [ ] **Step 2: Run** `npx vitest run tests/ui`. Expected: FAIL.
- [ ] **Step 3: Implement** the puzzle and wire the job actions into the Task 6 flow. Clear any armed hold in `handleShiftEnded` and `handleRestartRun`, as before.
- [ ] **Step 4: Run** `npm test; npx tsc --noEmit; npm run build`. Expected: PASS, clean, built.
- [ ] **Step 5: Commit** `feat(jobs): wiring-puzzle repairs, coin-box collection, unjamming, spill cleaning and glasses runs`

---

### Task 8: TV Cards, Full Verification & Browser Smoke

**Files:**
- Modify: `src/world/tvContent.ts`, `src/main.ts`
- Test: `tests/world/tvContent.test.ts`
- Smoke: `.superpowers/sdd/2026-12-24-pay-to-work-v3b/smoke-v3b.cjs`, adapted from `.superpowers/sdd/2026-12-24-pay-to-work-v3a/smoke-v3a-final.cjs`. `playwright-core` is in `.superpowers/sdd/2026-12-23-pay-to-work-v2c-3b/node_modules`, uses system Chrome, and runs against the dev server on `http://127.0.0.1:4000`. Leave the server running if you did not start it.

**Interfaces:**
- Consumes: `openJobCount(state)`, `state.cabinets.broken`, `machineSlotAssignment`.
- Produces: `TvCard.kind` gains `'help_wanted' | 'tech_difficulties'`.
  - `help_wanted`: title `HELP WANTED`, line `N JOBS OPEN — SEE THE JOB BOARD`. Only during a shift with `N > 0`.
  - `tech_difficulties`: title `TECHNICAL DIFFICULTIES`, lines = up to 3 `<Game> — OUT OF ORDER`. Only when any slot is broken.

- [ ] **Step 1: Write failing tests** in `tests/world/tvContent.test.ts`:
  - both cards appear in the rotation exactly when their conditions hold;
  - their exact text;
  - the card key changes when the open-job count or the broken set changes, so the TV redraws only then.
- [ ] **Step 2: Run** `npx vitest run tests/world/tvContent.test.ts`. Expected: FAIL. Then implement and re-run. Expected: PASS.
- [ ] **Step 3: Full verification:**
  - `npm test`: all pass.
  - `npx tsc --noEmit`: clean.
  - `npm run build`: built.
  - `git grep -n "innerHTML" -- src`: no real use.
  - `git grep -nE "from 'three'|rapier|window\.|document\.|localStorage" -- src/sim src/world/jobSpots.ts`: no hits.
- [ ] **Step 4: Browser smoke** (Playwright, screenshots in the workspace). Check each of these:
  1. A tap on a cabinet plays it, and a hold opens the panel.
  2. Esc on the panel returns to walking with no Pause.
  3. Full job loop: open the board, then do each assigned job type present. Force the job list via the debug state if needed, through the same `applyAction` path. Then confirm `Jobs 4/4`, `+150` and `Override Cards ×1` in Inventory.
  4. A witnessed skim with a customer facing the player gives the toast, a wanted outfit and guard pursuit.
  5. Repair-as-alibi: complete a repair in full view of a customer and a guard, and confirm no wanted mark.
  6. A broken cabinet shows `OUT OF ORDER` and cannot be played.
  7. Both TV cards render.
  8. FPS stays ≥ 55 on the main floor.
- [ ] **Step 5: Commit** `feat(world): Help Wanted and Technical Difficulties TV cards; V3B verified`
