# Pay to Work V9 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — Let players resume between days, make the casino a separate floor, fill out the South Hall and food court, and make basement storage and directions useful.

**Architecture** — Keep the title screen outside the simulation. Store validated day-boundary snapshots and let the existing simulation own item transfers. Derive visible props, physics, interaction targets and walking routes from the same layout data.

**Tech stack** — TypeScript, Vite, Three.js, Rapier, browser storage and Vitest.

**Spec** — The six requests of 1 January 2027, captured below. Baseline is `main` at `7848e68`. This draft supersedes the open balcony in [the V8 design](../specs/2026-12-30-pay-to-work-v8-design.md). V9 is a working name.

## Global constraints

- Draft only. Wait for approval to implement. Follow [the project handover](../handoff/HANDOVER.md) for gates and branch rules. Its historical V7 status predates V8.
- Keep the vault, its entrance, fire exit, restrooms, both casino stair routes and vending bank in place. Preserve prices, payouts, pointer lock, key bindings and user settings.
- Keep storage, DOM and Three.js outside `src/sim`. No new dependency or server is needed. The user owns browser testing. Do not run smoke scripts or change the server.

## Decisions for review

| Question | Proposed behavior |
| --- | --- |
| What counts as a day? | One in-game shift. Keep one local checkpoint per day in the current saved run. Show the newest first, with day, phase and cash. Save manually. Saving again for that day replaces its entry. |
| What happens on a load? | A saved report reopens the settled report. A saved pre-shift day reopens that day's prepared state. Only Continue on the report advances the day. No active shift can be restored. |
| Can I pause mid-shift? | Resume unpauses the current session. Save Run stays visible and disabled with a reason. Return to Home warns that unsaved play will be lost. |
| Can I start again safely? | New Game and Restart Run leave saved days intact. Confirm before the first save of a different run replaces the old history, or before saving over an earlier day discards its later days. Cancel leaves both intact. |
| How many new machines? | Two playable cabinets behind the three near the fire exit, matching the opposite divider. The arcade goes from 48 to 50 slots. |
| What fits on shelves? | Start with all hand tools, including the repair kit and toolkit, plus small carried job supplies such as a ticket roll or soap refill. Keep large loads, quest objects, money and equipped outfits out. Shelves are temporary storage for the current day. |
| Which stair names? | South Staircase to the lounge, West Staircase to the staff hall, East Staircase to the food court. Use the existing map names, with “North end” as a location cue for the West route if needed. Keep Fire Exit distinct. |

A day save is local to the browser profile and site address. Saving on localhost:4000 will not make a save available on a different port or device. There is no automatic save on exit in this draft.

## Review focus

1. Saving after the bell and reopening the report twice must never pay out twice or skip a day. Tasks 6–8.
2. An interrupted write, corrupt slot or older save must not destroy the last usable day. Task 7.
3. A kit left on a shelf must not also appear on its home hook, in a locker or in another player's hands. Tasks 4–5.
4. Closing the balcony must preserve the south flight above the basement escape passage and keep guards from seeing through the slab. Task 1.
5. A player leaving a booth or using the new cabinets must not block the restroom or fire exit. Tasks 2–3.

## Work order and verification

The physical layout work can be reviewed separately from shelving and saves. Finish the cabinet count and shelf state before freezing the save format. Each task below has its own test cycle. Paths are relative to the repository root. For each task run `npm.cmd test -- <listed test paths>` before and after the change. A failing test must expose the stated behavior, then pass without weakening existing checks.

Before each planned commit run `$env:GATE_WORKERS='4'; & 'C:/Program Files/Git/bin/bash.exe' docs/superpowers/handoff/gates.sh` and require `GATES PASS`. Commit only that task's files on the working branch. No merge into main without approval.

### Task 1 — Enclose both casino stairs

**Files** — Modify `src/world/foodCourt.ts`, `stairs.ts`, `floorView.ts`, `lighting.ts` and `floors.ts` in the same directory. Test in `tests/world/casinoStairs.test.ts`, `floorView.test.ts`, `lighting.test.ts` and `vault.test.ts`.

**Interface** — Derive the openings from `CASINO_STAIRS` and the wall height from `FLOOR_Y[1]` and the casino ceiling. Keep the existing stair endpoints and `floorsInView` signature.

- [ ] Write failing ray tests from both floors, both camera feeds and the landings. Cover standing, seated and jumping eye heights. Check walking up and down both flights and through the passage below.
- [ ] Run the tests and reproduce the view through the west balcony and above the partial stair walls.
- [ ] Replace the glass rail with an opaque wall from the casino deck to its ceiling. Close the atrium sightline at the floor break. Extend the stair side walls, currently ending at 7.5 m, to the roof. Keep only the two walkable landing openings. Use a short return at each top turn if a downward sightline persists.
- [ ] Give every closure a matching sight blocker and collider. Preserve rail clearance, signs and headroom. Remove the broad cross-floor rendering override in `FloorView.show`. Draw both connected floors only during a stair transition, with openings masked by actual geometry. Update ceiling lights and outage panels where the ceiling changes.
- [ ] Rerun tests. No view of the other public room from either floor. At most the top turn is visible from the last steps. No invisible wall, missing tread, camera leak or flicker at the transition.
- [ ] Gate and commit `feat: enclose both casino staircases`.

### Task 2 — Complete the South Hall cabinet island

**Files** — Modify `src/world/scene.ts`, `src/sim/config.ts`, `src/sim/engine.ts`. Test `tests/world/southHallRows.test.ts`, `world.test.ts`, `tests/sim/config.test.ts`, `engine.test.ts`, `cabinets.test.ts` and `records.test.ts`.

**Interface** — Retain `createShuffledMachineSlotAssignment(rng): MachineId[]`. Use `TOTAL_ARCADE_CABINET_SLOTS` everywhere counts refer to playable cabinets.

- [ ] Write tests pinning slots 0–47 and checking two additional playable machines, their facing, divider, usable stands, record plates and job targets.
- [ ] Run and confirm the east row ends at three machines with no divider behind it.
- [ ] Mirror `SOUTH_HALL_SPINE` behind slots 43–45 at x 2.7, 4.5 and 6.3. Start the new divider at center (4.5, 15.08), width 5.2 m. Append slots 48–49 facing south near (3.6, 15.66) and (5.4, 15.66). Check the snack lounge furniture, walking lanes and exit swing before fixing these coordinates.
- [ ] Set `EXTRA_CABINET_SLOTS` to 2. Keep two copies of every game and select two distinct third copies from the existing game list. Use four of the eight retired random draws for the two choices and two additional shuffle steps. Verify the subsequent random draw stays unchanged. Update the initial scene assignment and parallel arrays, including records, economy, breakdowns and overlays.
- [ ] Rerun tests. Play, repair and reset each new slot. Walk from Token Tap to the restroom, out through the fire exit from inside, and past both ends of the new island. Check customer approaches and guard routes.
- [ ] Gate and commit `feat: add the east South Hall divider and two playable cabinets`.

### Task 3 — Give the food court two rows of booths

**Files** — Modify `src/world/playerSeats.ts`, `foodCourt.ts` and `scene.ts`. Test `tests/world/playerSeats.test.ts`, `seating.test.ts`, `vendingMachines.test.ts`, `casinoRestroom.test.ts` and `vault.test.ts`.

**Interface** — Keep `DINER_TABLES` as the source for `DINER_BENCHES`, seat targets, stand points, meshes, lights and collision boxes.

- [ ] Write failing tests for eight tables, sixteen benches, 32 usable seats, one reachable exit per seat and clear paths to every dispenser, the counter and both east doors.
- [ ] Run and verify the existing single row has four tables at x 23.4.
- [ ] Shift the original row west and add its eastern partner. Try x 21.5 and 25.3 at z ±4.6 and ±9.1. Keep existing seat IDs on the first row. Leave the east entrance crossing and a continuous center aisle clear. Test stand points with a neighboring seat occupied.
- [ ] Adjust only ground-floor paths around the booths. First separate the upstairs aisle coordinates in `withCasinoRoutes` from the ground nodes it currently copies. Preserve casino approaches, restroom routing and vault access. Tune booth offsets if the player or crowd cannot pass.
- [ ] Rerun tests with all seats, vending interactions, an open vault stair door and active crowd routes. Confirm the vault coordinates and casino tables are unchanged.
- [ ] Gate and commit `feat: add a second row of food court booths`.

### Task 4 — Make the basement signs readable from both directions

**Files** — Modify `src/world/basementLayout.ts`, `basement.ts` and, if text fitting requires it, `northAnnex.ts`. Test `tests/world/basement.test.ts`, `stairs.test.ts` and `westStairs.test.ts`.

**Interface** — Give hanging sign data a front label and a back label. Include the destination and viewer-relative arrow on each face.

- [ ] Write failing tests for every generic stair label, face normal, arrow direction and available text width.
- [ ] Run and confirm one double-sided textured plane currently mirrors the back.
- [ ] Use two outward-facing single-sided planes rotated 180° apart, separated by the panel thickness. Keep wall signs single-sided. Fit long captions on two lines and preserve walking headroom.
- [ ] Trace each junction to the actual landing. Apply the destination names above, including the signs inside storage. Reverse left/right arrows when viewed from the other side and preserve one-way fire-exit guidance.
- [ ] Rerun tests from each approach. Check that readable glyphs, arrows and destination agree on both faces.
- [ ] Gate and commit `fix: label basement routes and render readable sign backs`.

### Task 5 — Give shelves real, varied storage spaces

**Files** — Create `src/sim/shelves.ts` and `tests/sim/shelves.test.ts`. Modify `src/sim/types.ts`, `engine.ts`, `equipment.ts`, `jobs.ts`, `locker.ts`, `src/world/storageLayout.ts`, `storageProps.ts`, `interactables.ts`, `scene.ts`, `src/main.ts` and `src/jobActions.ts`. Extend `tests/world/storage.test.ts`, `interactables.test.ts`, `tests/sim/equipment.test.ts` and `locker.test.ts`.

**Interface** — Use stable bay IDs built from rack, side, tier and column. Define `ShelfItem` as a tagged union of a tool ID or an eligible job item with its job ID. Store a daily layout seed and occupied bays in `GameState`. Use `SHELF_PUT` and `SHELF_TAKE` actions with player and bay IDs. One pure layout function supplies both availability checks and rendered gaps. Put the logical bay counts in the simulation and map them to shelf coordinates in the world. The simulation must not import world geometry.

- [ ] Write failing tests for repeatable layouts, a different seed, at least one usable gap on every reachable tier of each rack face, filled bays, repeated presses, full hands and attempting to take a shelved tool at its original source.
- [ ] Run and confirm shelving currently has no ownership or placement state.
- [ ] Divide both faces of each general storage rack into bays. Vary goods, group sizes and open runs using a dedicated seeded generator. Keep gaps stable for the day. Reserve marked job pickup areas, locked loot, structural boards and inaccessible corners. Preserve the solid rack backing and current hiding behavior.
- [ ] Transfer the actual held item atomically. Do not copy it. A stored job item must cease to fill the hand while retaining its job association. Block duplicate pickups, delivery from a shelf, remote grabs through the backing and placement of oversized items. Apply the same rules to every usable gap.
- [ ] Add visible stored props, precise interaction targets on the aisle side of the rack occluder, and prompts such as “Place Toolkit” and “Take Toolkit”. Update hand, locker and home-tool prompts immediately. Restore the original gap on retrieval.
- [ ] Apply existing end-of-shift rules once. Record the depositing player so `toolsOut` can count each unreturned ordinary tool once at settlement. Confiscate contraband left on shelves at the bell, preserve locker rules, expire abandoned job items, and clear shelf contents on the next day or restart. Test the repair kit and toolkit separately. Prove that a job canceled or completed by a worker cannot leave a second usable item behind.
- [ ] Rerun tests including both rack orientations, all tiers, a return trip after walking away, and storing a tool before taking a different one.
- [ ] Gate and commit `feat: add daily shelf layouts and reversible item storage`.

### Task 6 — Define a day checkpoint

**Files** — Create `src/sim/runCheckpoint.ts` and `tests/sim/runCheckpoint.test.ts`. Inspect `src/sim/types.ts`, `engine.ts`, `report.ts` and `runTotals.ts`. Extend `tests/sim/engine.test.ts`.

**Interface** — `canSaveRun(state: GameState): boolean`, `makeCheckpoint(state: GameState): RunCheckpoint | null`, `readCheckpoint(value: unknown): RunCheckpoint | null`. Version 1 carries the day, a boundary phase and validated plain simulation data. Storage metadata stays outside the simulation.

- [ ] Write failing round-trip tests for day one, a prepared later day and a settled report. Reject a live shift even when paused, fired or terminal outcomes, malformed reports and inconsistent slot counts.
- [ ] Run and confirm the missing checkpoint boundary. Audit each run-owned value against `START_RUN`, `START_SHIFT`, `NEXT_SHIFT` and report settlement.
- [ ] Permit only `pre_shift` and a nonterminal `report` with a matching settled report. Preserve cash, tickets, quota, upgrades, debt, deed, inventories, locker, totals, events, jobs, layout, cabinet records, shelf state and all already-rolled daily values. Encode non-JSON values explicitly if the audit finds any. Exclude timers in flight, live minigames, poses, audio, meshes, dialogs and input state.
- [ ] Validate nested fields, legal IDs, finite numbers, lengths, item ownership and phase/day consistency before accepting a snapshot. Restore a fresh copy. Never replay shift settlement or reroll a prepared day on load.
- [ ] Rerun with fixed random inputs. Continuing a loaded report must match continuing the original exactly once. Loading pre-shift must leave the clock stopped and all 50 assignments intact.
- [ ] Gate and commit `feat: validate run checkpoints between shifts`.

### Task 7 — Store and select saved days

**Files** — Create `src/runSaves.ts`, `tests/ui/runSaves.test.ts`. Consume Task 6's codec. Keep the existing key-binding storage independent.

**Interface** — `RunSaves` accepts a browser storage adapter. Expose `list()`, `load(day)` and `save(checkpoint, options)` with explicit success, confirmation-needed and failure results. Save metadata includes a run ID, in-game day, phase, save time and format version.

- [ ] Write failing tests with fake storage for missing data, same-day replacement, earlier-day branching, new-run replacement, unsupported versions, damaged entries, disabled storage and quota errors.
- [ ] Run the tests and verify no real browser or filesystem persistence is required.
- [ ] Store one versioned history under a game-specific localStorage key. Validate the candidate before one atomic write. Keep the prior value on failure. Preserve valid entries if a single day is unreadable. Do not silently overwrite unknown versions. Confirm destructive replacements before changing history.
- [ ] Rerun tests with a fresh adapter instance to simulate closing and reopening the game. Verify the selected day loads, untouched days remain, cancellation changes nothing and errors never show “Saved”.
- [ ] Gate and commit `feat: persist local day saves and handle recovery`.

### Task 8 — Connect Home, Escape and the report

**Files** — Create `src/ui/homeScreen.ts`, `tests/ui/homeScreen.test.ts`, `tests/ui/dayTransitions.test.ts` and `tests/ui/pauseMenu.test.ts`. Modify `src/ui/pauseMenu.ts`, `shiftReport.ts`, `guidebookModel.ts` and `src/main.ts`. Extend `tests/ui/guidebook.test.ts`.

**Interface** — Use `HomeScreen` callbacks `onNewGame()` and `onLoadDay(day: number)`. Add `onSaveRun()` and `onReturnHome()` to the pause callbacks. Both report and Escape invoke the same checked save handler.

- [ ] Write failing UI tests for boot, empty history, selecting an older day, escaping the picker, active-shift refusal, report saving, failed saves and canceling a return home.
- [ ] Run and confirm the current boot bypasses Home and Escape has just two run actions.
- [ ] Show exactly **New Game** and **Load Saved Game** on Home. Explain when loading is unavailable. The picker lists saved days and offers Back. Keep gameplay controls, timers, movement and pointer capture inactive while Home or the picker owns focus.
- [ ] Reuse the cleanup in `handleRestartRun` for transitions. Split cleanup from starting a fresh run so loading never dispatches `START_RUN`. Restore world layout, props, shelves, doors, guards, counters, HUD and the correct report or pre-shift screen. Ensure late asynchronous callbacks from an old session cannot overwrite the new one.
- [ ] Order Escape actions as **Resume**, **Restart Run**, **Save Run**, **Return to Home**. Retain sensitivity, volume and key settings. Cover Escape in pre-shift and on the report, including the case where a child dialog must close first. Disable Save Run outside eligible phases and explain when saving opens. Provide direct report access to Save Run and Return to Home even when the report captures Escape. Resume returns to the same paused screen.
- [ ] Confirm unsaved loss before restarting or returning home. Stop the old session fully and retain the last explicit save. Keep pointer acquisition tied to the existing user gesture. Document local-only saves and the day boundary in the guidebook.
- [ ] Rerun the UI tests plus Tasks 6–7. Check repeated Home → Load → Home cycles, stale callbacks, canceled confirmations and saved-report continuation without duplicate rewards.
- [ ] Gate and commit `feat: add Home and between-day save controls`.

## Final acceptance

- [ ] Review the branch against its starting commit. Run all gates and record the results. Leave later roadmap features and the vault move out of this change.
- [ ] User playtest — Save at a report, reload the page, select that day and continue. Save before starting the next shift, load it, start play and confirm Save Run is disabled. Pause and resume. Return home and verify unsaved progress is discarded only after confirmation.
- [ ] User playtest — Walk both casino stairs in each direction, check views at the rails and turns, use both new machines, leave a booth on either side, reach the fire exit and vault, read every tunnel sign from both approaches, then stash and retrieve two different tools.
