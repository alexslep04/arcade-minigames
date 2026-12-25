# Pay to Work V4B — Maintenance and Drinks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the maintenance closet into a real back room, add five odd jobs with job items and four tools, make the six Fizz-O-Matics sell random 60 s sodas, add four bar drinks, and add an employee restroom off the employee room.

**Architecture:**
- **Sim first** (Tasks 1–4). New tools and contraband, the five job types with job items, the vending sale, and the drinks are pure rules in `src/sim/`, with their UI copy wherever an exhaustive `Record` or `switch` forces it. A job item is an open item job with `progress === 1`, the same way glasses are counted today, so the sim gains no new hand state. Every buff is read through one pure function, `buffEffects(state, playerId)` in `src/sim/buffs.ts`.
- **World** (Tasks 5–8):
  - The maintenance room grows in `maintenanceCloset.ts`.
  - The employee restroom is a new annex in `src/world/employeeRestroom.ts`.
  - The Fizz-O-Matics move out of `scene.ts` into `src/world/vendingMachines.ts`.
  - The jukebox gains a broken look and a quiet tune.
  - Trash bins, soap dispensers and toilets become job props in `JobProps`.
  - Every job-target position is pure data in `src/world/jobSpots.ts`. Tasks 5–8 build from it, the job board names places from it, and V4D reads it.
- **Play** (Tasks 9–10). `JobActions` takes the new E and F flows. `main.ts` reads `buffEffects` once a frame and hands each number to the system it changes: stamina, glints, the pickpocket marker, hold timers, NPC distraction, and the HUD chips.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, §3 V4B (B1–B5), with §4–§7 where they apply. Lines the spec marks *(controller call)* are carried as written. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4b`, stacked on `2026-12-25-pay-to-work-v4a`. Plan written at bbaa97a.

**Builds on V4A** (its Interfaces blocks, used by name):
- `HeldItem` glasses and `glassesReadyJob`
- `heldItemHint(item)` in `toolbarModel.ts`, and the `jobItemHint` HUD line in `main.ts`
- `handsFullReason` glasses text `Hand the glasses to the bartender first`
- `JobActions.interact('bartender')`
- `MAX_CARRIED_DISGUISES` and `disguiseCarryRefusal`
- `src/world/stallLayout.ts`: `STALL_ZS`, `STALL_ANCHOR_X = -36.65`, `STALL_LOCAL` (`toiletZ -1.0`, `backWallZ -1.45`, `doorZ 0.72`, `frontZ 0.73`, `halfWidth 0.65`, `interiorZ -0.25`, `toiletHalf`)
- `RESTROOM_ANNEX_BOUNDS.minX = -38.1` and `SOUTH_RESTROOM_ANNEX_BOUNDS.maxZ = 30.1`
- `TOTAL_ARCADE_CABINET_SLOTS = 48`

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected. (`src/ui/jobBoardModel.ts` already reads pure data from `src/world/jobSpots.ts`; `jobSpots.ts` imports only `stallLayout.ts`.)
- **Seeded runs keep their values.** This slice adds no roll to `createInitialState` or `NEXT_SHIFT`.
  - **Jobs.** Job generation keeps exactly two draws per job: one type draw, then one target draw. The same draws now map onto nine types, so the types and targets they pick change.
    - Task 2 re-records only `jobs` and `broken`, for both shifts, in `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`. `broken` follows the repair targets. Every other pinned field keeps its V4A value.
    - `tests/sim/jobs.test.ts` `draws exactly two values per job` passes with its assertion unchanged (`2 * JOBS_PER_SHIFT`).
    - `tests/sim/fence.test.ts` `the fence is drawn just before the purses` and `tests/sim/purses.test.ts` `is drawn after every other roll` pass unchanged.
    - Any other test that leaned on a seeded job type sets its jobs explicitly instead of re-recording.
  - **Sales.** `VEND_BUY` draws exactly one value from `dispatch`'s rng at the moment of the sale (Task 3), never in shift setup.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes overlays without opening Pause.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:**
  - The floor collider top stays at y = -0.05. Each new annex adds its own floor box, as `buildNorthAnnexShell` does.
  - Solid props get accurate colliders and occluders. Wall-mounted boards and labels have none.
  - Every nav-graph edge stays walkable (`InteractableManager.canWalk`), and all 24 `SCAVENGE_SPOTS` stay registered.
  - Every player stand point named in the value table is at least 0.35 m (the player radius) from every static box.
- **Lifecycle and GPU:**
  - Holds end on timer expiry, `handleShiftEnded` and `handleRestartRun`, as the existing `HoldToAct` holds do.
  - No per-frame canvas redraw: every sign, label, `SOLD OUT`, `OUT OF ORDER` and `EMPTY` texture is drawn once.
  - Dispose every geometry, material and texture: `disposeObjectTree(scene)` for scene-owned meshes, plus the owning module's `dispose()` for shared ones.
- **Scope:** no V2B online multiplayer. Nothing from V4C–V4F:
  - no workers (V4D only reads this slice's exported spots)
  - no outage or dark machines
  - no use for the Repair Kit beyond taking and returning it
  - no staff wing
- **Browser tests (the user's hard rule):**
  - Agents do not run a browser, and do not start or stop a server, unless the user says so for that run.
  - With the go-ahead, run only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`, after `node .superpowers/sdd/check-browser-scripts.cjs` passes.
  - Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads.
  - Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

### Value table

**Tools and contraband**

| Item | Value | Task |
|---|---|---|
| New tools | `jukeboxKey` `Jukebox Key`, `plunger` `Plunger`, `wireClippers` `Wire Clippers`, `repairKit` `Repair Kit`; appended to `TOOL_IDS` in that order | 1 |
| Panel tools | only the Cabinet Key, Toolkit and Skimmer (or an Override Card) open a panel | 1 |
| Contraband | `CONTRABAND_TOOLS = ['skimmer', 'wireClippers']`: no $1.00 fine; confiscated from a hand at shift end with the penalty; kept in the locker; a shakedown takes them | 1 |
| Clippers lines | report `Security confiscated the Wire Clippers you were holding.`; clock-out `Clocking out with the Wire Clippers gets them confiscated: next shift your starting cash is halved and a guard tails you. Press [E] on the manager again to clock out anyway.`; locker `Stored Wire Clippers stay here across shifts.` | 1 |

**Jobs**

| Item | Value | Task |
|---|---|---|
| Job types | `repair`, `clean_spill`, `unjam_claw`, `collect_glasses`, `take_trash`, `repair_jukebox`, `restock_vending`, `refill_soap`, `unclog_toilet`, in that order | 2 |
| Pay | `take_trash` 50, `repair_jukebox` 75, `restock_vending` 50, `refill_soap` 50, `unclog_toilet` 50 (cents) | 2 |
| Targets | bins `TRASH_BIN_COUNT = 6`, `JUKEBOX_COUNT = 1`, `VENDING_MACHINE_COUNT = 6`, `SOAP_DISPENSER_COUNT = 6`, `TOILET_COUNT = 10` | 2 |
| Per-type cap | `min(MAX_JOBS_PER_TYPE, target count)`: the jukebox gets at most 1 job a shift *(plan call: there is one jukebox)* | 2 |
| Holds | trash bag `TRASH_PULL_HOLD_SECONDS = 1` (E); jukebox `JUKEBOX_REPAIR_HOLD_SECONDS = 3` (F); toilet `UNCLOG_HOLD_SECONDS = 3` (F) | 2, 9 |
| Item names | `Trash Bag`, `Drinks Crate`, `Soap Refill` | 2 |
| Hands full *(plan call)* | `Dump the trash bag first`, `Deliver the drinks crate first`, `Refill the soap dispenser first` | 2 |
| Item hints *(plan call)* | `Take the trash bag to the garbage disposal in the maintenance room`, `Bring the crate to the SOLD OUT Fizz-O-Matic`, `Bring the refill to the empty soap dispenser` | 2 |
| Board lines *(plan call)* | `Take the trash from the marked bin to the garbage disposal`; `Repair the Token Tap jukebox with the Jukebox Key`; `Bring a crate from the maintenance fridge to the SOLD OUT Fizz-O-Matic (${area})`; `Bring a soap refill from the maintenance shelf to the empty dispenser (${restroom})`; `Unclog the OUT OF ORDER toilet (${restroom}, stall ${k + 1}) with the plunger` | 2 |
| Board place names | vending `West Wing` / `snack lounge`; restrooms `West restroom` / `South restroom` | 2 |
| Toasts | `Trash taken out! +$0.50.`, `Jukebox fixed! +$0.75.`, `Fizz-O-Matic restocked! +$0.50.`, `Soap refilled! +$0.50.`, `Toilet unclogged! +$0.50.` | 2 |

**Vending and drinks**

| Item | Value | Task |
|---|---|---|
| Vending | `VENDING_PRICE_CENTS = 50`; `SODA_BUFF_SECONDS = 60` of shift time; one roll `SODA_IDS[floor(rng() × 6)]` | 3 |
| Sodas | `fizz_rush` Fizz Rush `Sprint speed +20%`; `steady_cola` Steady Cola `Pickpocket marker 15% slower`; `glow_grape` Glow Grape `Hidden finds glint from 10 m`; `quick_ginger` Quick Ginger `Hold actions 25% faster`; `endless_energy` Endless Energy `Sprinting doesn't drain stamina`; `lucky_lime` Lucky Lime `Your next arcade play pays +10% tickets` | 3 |
| Soda effects | `FIZZ_RUSH_SPRINT_MULTIPLIER = 1.2`, `STEADY_COLA_MARKER_SCALE = 0.85`, `GLOW_GRAPE_GLINT_RANGE_METERS = 10`, `QUICK_GINGER_HOLD_SPEEDUP = 0.25`, `LUCKY_LIME_TICKET_MULTIPLIER = 1.1` | 3 |
| Lucky Lime | stays the vending buff until a counted arcade play uses it, a new soda replaces it, or the shift ends *(plan call)*. Applied after Liquid Luck, before the boost | 3 |
| Bar drinks | `double_shot` Double Shot 250; `lounge_lizard` Lounge Lizard 200; `high_roller` High Roller 400; `cold_brew` Cold Brew 150 (cents); each `limitPerShift: 1` | 4 |
| Drink effects | `DOUBLE_SHOT_REGEN_MULTIPLIER = 2`; `LOUNGE_LIZARD_SECONDS = 180`; `HIGH_ROLLER_BETS = 5`, `HIGH_ROLLER_WINNINGS_BONUS = 0.1` of the profit; `COLD_BREW_HOLD_SPEEDUP = 0.15` | 4 |
| Hold rate | `(1 + 0.25 × ginger) × (1 + 0.15 × cold brew)`: 1.25, 1.15 or 1.4375 *(plan call: the rates multiply)* | 3, 4 |
| Holds it speeds *(plan call)* | pickpocket, search, armed panel actions (tamper and unjam), mop, jukebox, plunger, trash pull. The spec's "repair" means these timed repair holds; the cabinet wiring puzzle is a puzzle, not a hold, so its 10 s limit stays. The tap-or-hold panel opener is unchanged | 10 |
| High Roller *(plan call)* | every settled bet counts, win, push or loss; a win adds `floor((payout − stake) × 0.1)` as clean cash | 4 |
| Lounge Lizard *(plan call)* | while it runs, `lounging` customers count as distracted too (today only machine players and gamblers are) | 4, 10 |

**Maintenance room**

| Item | Value | Task |
|---|---|---|
| Bounds | `MAINTENANCE_ROOM_BOUNDS = { minX: -9.0, maxX: -3.7, minZ: -27.3, maxZ: -23.0, doorXMin: -7.95, doorXMax: -6.45, doorHeight: 2.6 }`. Interior 5.3 × 3.8 = 20.1 m², was 3.5 × 2.9 = 10.2. The east wall's outer face is at x -3.36, behind the North wall; the entrance frame (x -3.3..1.3) is on the lobby side | 5 |
| Door | `closet_door` kept, hinge east. Label `Maintenance Door` *(plan call)*. The leaf's sweep, x -7.89..-6.51 and z -24.88..-23.5, stays empty | 5 |
| Key board | 0.8 × 0.5 board on the room face of the North wall, centre (-8.5, 1.45, -23.515), facing -Z. Hooks at x -8.7 (`CABINET KEY`) and -8.3 (`JUKEBOX KEY`), a label under each. Stand point (-8.4, -24.25). The booth hook at (-9.75, -16.45) is removed | 5 |
| Tool rack | bench centre (-7.2, -27.075), 2.6 × 0.45, top 0.9, collider half (1.3, 0.45, 0.225); pegboard 2.6 × 1.0 on the back wall, centre y 1.45 | 5 |
| Rack spots | `toolkit` x -8.15 (bench), `plunger` -7.5 (pegboard), `wireClippers` -6.85 (pegboard), `repairKit` -6.2 (bench). Labels `TOOLKIT`, `PLUNGER`, `WIRE CLIPPERS`, `REPAIR KIT` at y 1.9. Stand points (x, -26.4) | 5 |
| Mop bucket | centre (-5.55, -26.95), collider half (0.23, 0.2, 0.23), label `MOP` on the wall above at y 1.6 | 5 |
| Fridge | `{ x: -4.075, z: -26.6, w: 0.75, d: 0.9, h: 1.95 }` (w along x), glass door facing -X, cans on 4 shelves and 2 crates below; stand (-4.9, -26.6) | 5 |
| Soap shelf | `{ x: -3.875, z: -25.5, w: 0.35, d: 1.0, h: 1.5 }`, label `SOAP`; stand (-4.6, -25.5) | 5 |
| Garbage disposal | `{ x: -4.25, z: -24.0, w: 1.0, d: 0.9, h: 1.3 }`, a compactor with its chute hatch on the -X face, hazard stripes and the label `GARBAGE DISPOSAL`; stand (-5.15, -24.0) | 5 |
| Bench | x -9.0..-8.6, z -26.6..-24.8, seat 0.45; collider centre (-8.8, 0.225, -25.7), half (0.2, 0.225, 0.9) | 5 |
| Rest spots (V4D) | seats (-8.78, z, yaw π/2) for z -26.2, -25.7, -25.2; approach (-8.2, same z) | 5 |

**Employee restroom**

| Item | Value | Task |
|---|---|---|
| Bounds | `EMPLOYEE_RESTROOM_BOUNDS = { minX: -16.8, maxX: -14.54, minZ: -27.0, maxZ: -23.0 }`. West wall x -17.14..-16.8, back wall z -27.34..-27.0, height 3.2. The east wall is the employee room's west wall | 6 |
| Bathroom door | doorway in the employee room's west wall, z -26.4..-25.2, height 2.4, 0.06 jambs. Leaf `employee_restroom_door`, an east-wall door with `roomX -14.2` and hinge `south`, swinging into the employee room. Label `Bathroom Door`; sign `BATHROOM` at (-14.18, 2.75, -25.8). The lockers stay put | 6 |
| Stall | anchor (-16.08, -25.55), rotY 0 (local +Z = world +Z): back face z -27.0, door plane -24.83, toilet centre -26.55, partitions' outer faces x -16.78 and -15.38. Door `employee_stall_door`; its colliders follow V4A's `populateStalls` rules in this frame | 6 |
| Sink | counter centre (-14.95, 0.43, -23.725), 0.6 × 0.86 × 0.45, collider half (0.3, 0.43, 0.225); mirror on the North wall's back face at y 1.6 | 6 |
| Light | one `PointLight(0xfff1dc, 10, 7, 1.3)` at (-15.67, 2.9, -25.25) | 6 |
| Guard nodes | 56 (-12.9, -25.8) ↔ 52; 57 (-14.97, -25.8) ↔ 56 through the door. Customers never get them | 6 |
| Left for V4E | x -31.0..-17.14 behind the North wall (z < -23.5) is free. The lobby North wall has no doorway west of x -13.4 | 6 |

**Job spots** (`src/world/jobSpots.ts`; V4D reads these)

| Item | Value | Task |
|---|---|---|
| Trash bins | `TRASH_BINS`: (-4.2, -21.8), (-29.8, -14.8), (12.2, -11.5), (-14.2, 3.2), (-14.2, 14.8), (18.2, -11.5) (moved from `scene.ts`). Marked bin: a gold `THREE.Points` sparkle of 10 points, size 0.12, in a 0.4 m cloud at y 1.05; hit box 0.56 × 0.9 × 0.56 | 2, 8 |
| Fizz-O-Matics | `VENDING_MACHINES[i]`, id `vending_${i}`: 0–3 at x -30.2, z -18.2 / -16.6 / -3.6 / -2.0, rotY π/2, area `west`, stand x -29.2. 4–5 at x 12.1, z 16.0 / 17.8, rotY -π/2, area `snack`, stand x 11.1 | 2, 7 |
| `SOLD OUT` | a 0.62 × 0.4 plane over the display at local (-0.08, 1.24, 0.39), one shared texture | 7 |
| Soap dispensers | `SOAP_DISPENSERS`: countertop pump bottles (r 0.04, h 0.16). West (-31.5, 0.95, -7.88 / -6.88 / -5.88); South (1.62 / 2.62 / 3.62, 0.95, 23.5). Marked: a red body and an `EMPTY` tag 0.24 × 0.08 at +0.2 m; hit sphere r 0.14 | 2, 8 |
| Toilets | `TOILET_SPOTS` (index = `ALL_STALL_DOOR_IDS` order). West (-37.65, `STALL_ZS[k]`); South (`STALL_ZS[k]` + 9.5, 29.65). Hit box 0.7 (along) × 0.9 × 0.6 at y 0.45. `OUT OF ORDER` plate 0.5 × 0.16 at y 2.25 on the stall front (local along `frontZ + 0.02`), facing out | 2, 8 |
| South mapping | `SOUTH_ANNEX_ROOT = { x: 9.5, z: -8 }`: South world = (layout z + 9.5, -8 − layout x) | 2 |
| Jukebox | `JUKEBOX_SPOT = { x: -22.4, z: 2.5, frontZ: 2.81 }`. Broken: glow tubes and record window dark, a red `OUT OF ORDER` plate 0.6 × 0.3 at y 1.05 on the front | 7 |
| Jukebox tune *(plan call)* | an 8-note triangle arpeggio, 0.25 s a note, scheduled ≤ 0.4 s ahead. Peak gain `JUKEBOX_MAX_GAIN = 0.03` × volume; volume 1 within 2 m, falling linearly to 0 at `JUKEBOX_AUDIBLE_RANGE_M = 12`. Silent when broken, paused or on the title | 7 |

**Prompts** (all through `formatPrompt`)

| Id | Prompt | Task |
|---|---|---|
| `vending_${i}` | pre-shift `Fizz-O-Matic — Opens when your shift starts` ✗. Shift: sold out holding a crate `[E] Restock Fizz-O-Matic (Job)`; sold out `Fizz-O-Matic — SOLD OUT` ✗; `[E] Fizz-O-Matic — $0.50`; short of cash `Fizz-O-Matic — $0.50 (Not enough cash)` ✗ | 7 |
| `jukebox` | broken in a shift: `[Hold F] Repair Jukebox (Job)`, or `… — Needs the Jukebox Key` ✗; otherwise `Jukebox — Now Playing` ✗ | 7 |
| `maintenance_fridge` | `[E] Take Drinks Crate (Job)`, or with full hands `… — ${reason}` ✗. Holding a crate `Drinks Fridge — You're carrying a crate` ✗. No crate needed `Drinks Fridge — No machine needs restocking` ✗ | 5 |
| `soap_shelf` | `[E] Take Soap Refill (Job)` / `… — ${reason}` ✗ / `Soap Shelf — You're carrying a refill` ✗ / `Soap Shelf — No dispenser needs a refill` ✗ | 5 |
| `garbage_disposal` | holding a bag `[E] Dump Trash Bag (Job)`; otherwise `Garbage Disposal` ✗ | 5 |
| `trash_bin_${i}` (marked only) | `[Hold E] Pull Trash Bag (Job)` / `… — ${reason}` ✗ | 8 |
| `soap_dispenser_${i}` (marked only) | holding a refill `[E] Refill Soap (Job)`; otherwise `Soap Dispenser — Empty (refills are in the maintenance room)` ✗ | 8 |
| `toilet_${i}` (marked only) | `[Hold F] Unclog Toilet (Job)` / `… — Needs the Plunger` ✗ | 8 |
| out-of-order stall door | `Stall Door — Out of Order` ✗ | 8 |
| Pre-shift | the fridge, shelf, disposal, bins, dispensers and toilets show an empty prompt, like spills | 5, 8 |

**HUD and copy**

| Item | Value | Task |
|---|---|---|
| Sale toast | `Fizz-O-Matic: ${name}! ${effect} for 60 s.`; Lucky Lime `Fizz-O-Matic: Lucky Lime! Your next arcade play pays +10% tickets.` | 7 |
| Buff chips *(plan call)* | `☕ ESPRESSO (+20% Sprint)`, `🍺 LIQUID LUCK (${n} plays +25%)` (both unchanged), `☕ DOUBLE SHOT (2× stamina recovery)`, `🧊 COLD BREW (holds 15% faster)`, `🦎 LOUNGE LIZARD · ${m}:${ss}`, `🎲 HIGH ROLLER (${n} bets +10%)`, `🥤 ${NAME} · ${s}s` (seconds rounded up), `🍋 LUCKY LIME · next play +10%` | 10 |
| Keybind label | F: `Work (Repair / Unjam / Mop / Plunge)` *(plan call)* | 9 |

## Review Focus

1. **One crate, two SOLD OUT machines.** A crate taken "for" machine A and delivered at machine B must restock B. A's job stays open and can take a new crate from the fridge. Soap refills follow the same rule. (Task 2 `a crate restocks whichever SOLD OUT machine it is delivered to`; Task 9 `E on either SOLD OUT machine with a crate restocks it`.)
2. **A job item in hand when the player wants a tool.** The hands are full and the reason names the next step. The locker refuses to store the item. The item can always be handed in: the disposal is always reachable, and the target stays marked while its job is open. (Task 2 `job items block tools and tools block job items`; Task 9 `every held item has an actionable hand-in somewhere`.)
3. **Plunging in the out-of-order stall.** The door is held open and cannot be closed, and customers never reserve the stall. A customer already inside when the job opens finishes first, and the door opens after they leave. Once the job is done, the door works normally. (Task 8 `an out-of-order stall`.)
4. **Lucky Lime and a play that never counted.** Esc before the start, the start-screen refund at the bell, a forfeit and the shakedown escort game all leave it pending. The first counted play uses it, even after 60 s. (Task 3 `Lucky Lime waits for the next counted play`.)
5. **Wire clippers at shift end.** In hand: confiscated, no fine, penalty next shift. In the locker: kept, no fine. On the rack: nothing. A shakedown sends them back to the rack and sets the penalty. Passed and fired shifts settle alike. (Task 1 `wire clippers are contraband like the Skimmer`.)

Also pinned by tests: the jukebox never gets two jobs (Task 2); High Roller counts pushes and losses without paying on them (Task 4); no tool but the Cabinet Key, Toolkit and Skimmer opens a panel (Task 1).

---

### Task 1: Sim — four tools, and the wire clippers as contraband

**Files:**
- Modify: `src/sim/types.ts` (`ToolId`, `ShiftReport.contraband`), `src/sim/equipment.ts`, `src/sim/contraband.ts`, `src/sim/engine.ts` (`returnEveryonesItems`), `src/stealthFlow.ts` (`clockOutConfirm`), `src/ui/shiftReport.ts` (`contrabandReportLines`), `src/ui/lockerModel.ts` (`storedToolNote`), `src/ui/inventoryModel.ts` (`TOOL_VALUES`), `src/main.ts` (:2697, the clock-out call)
- Test: `tests/sim/contraband.test.ts`, `tests/sim/equipment.test.ts`, `tests/sim/report.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/ui/locker.test.ts`, `tests/ui/inventory.test.ts`, `tests/ui/fence.test.ts`, `tests/ui/uiViews.test.ts`

**Interfaces — Produces:**
- `ToolId = 'cabinetKey' | 'toolkit' | 'mop' | 'skimmer' | 'jukeboxKey' | 'plunger' | 'wireClippers' | 'repairKit'`
- `equipment.ts`:
  - `TOOL_IDS` in that order, and `TOOL_LABELS` gains `Jukebox Key`, `Plunger`, `Wire Clippers` and `Repair Kit`.
  - `PANEL_TOOLS: readonly ToolId[] = ['cabinetKey', 'toolkit', 'skimmer']`. `canOpenPanel(staff)` is true when the held tool is in `PANEL_TOOLS`, or when the player has an Override Card.
  - `toolsOut(player)` leaves out every contraband tool.
- `contraband.ts`:
  - `CONTRABAND_TOOLS: readonly ToolId[] = ['skimmer', 'wireClippers']`
  - `isContrabandTool(tool: ToolId | null): boolean`
  - `carriesContraband(player)`: a contraband tool in hand, or any pocket key.
  - `confiscateAtShiftEnd` takes a contraband tool from the hand and sets `pendingNextShift`.
  - `NO_CONTRABAND = { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false }`
- `ShiftReport.contraband: { skimmerTaken: boolean; clippersTaken: boolean; keysTaken: number; penaltyNextShift: boolean }`
- `engine.ts` `returnEveryonesItems`: a locker tool for which `isContrabandTool` is true stays in the locker. Every other tool goes home.
- `stealthFlow.ts`:
  - `clockOutConfirm(equipment, endsRun, warnedAt, nowMs, heldContraband: ToolId | null = null)`. The `contraband` reason fires when `isContrabandTool(heldContraband)`.
  - `CLIPPERS_CLOCK_OUT_WARNING` (value table). `SKIMMER_CLOCK_OUT_WARNING` is unchanged.
  - `contrabandClockOutWarning(tool: ToolId): string` picks between the two.
- `TOOL_VALUES` *(plan call)*:
  - `cabinetKey`: `Opens panels and pulls hoppers — return to the key board`
  - `toolkit`: `Repairs and unjams — return to the maintenance room`
  - `mop`: `Cleans spills — return to the maintenance room`
  - `jukeboxKey`: `Opens the jukebox for repairs — return to the key board`
  - `plunger`: `Unclogs toilets — return to the maintenance room`
  - `wireClippers`: `Cuts wires — contraband if you're caught`
  - `repairKit`: `Heavy-duty electrical repairs — return to the maintenance room`

- [ ] **Step 1: Write the failing tests.**

```ts
it('the four new tools are taken and returned like any tool, one at a time', () => {
  // TAKE_TOOL plunger, then TAKE_TOOL jukeboxKey is refused with 'Put back the Plunger first'; RETURN_TOOL frees the hands
});
it('only the Cabinet Key, Toolkit, Skimmer or a card opens a panel', () => {
  // canOpenPanel: cabinetKey/toolkit/skimmer true; mop/jukeboxKey/plunger/wireClippers/repairKit false; any tool + card true
});
it('every tool except the Skimmer and the clippers is fined $1.00 at shift end', () => {
  // each of the 6 fined tools in hand → toolsOut [tool], nextShiftDeductionCents 100; skimmer, wireClippers → []
});
it('wire clippers are contraband like the Skimmer', () => {
  // in hand at a passed and at a fired shift end: heldTool null, contraband.clippersTaken, penaltyNextShift, no fine;
  // in the locker: kept through NEXT_SHIFT and START_SHIFT, no fine, no penalty; on the rack: nothing;
  // SECURITY_SHAKEDOWN_BEGIN while holding them: heldTool null, pendingNextShift true; carriesContraband true in hand, false in the locker
});
it('the report names the clippers taken', () => {
  // contrabandReportLines({ ...NO_CONTRABAND, clippersTaken: true, penaltyNextShift: true }, true)
  // → ['Security confiscated the Wire Clippers you were holding.', 'Next shift: your starting cash is halved and a guard tails you.']
});
it('the clock-out warns once about held clippers, then goes through', () => {
  // clockOutConfirm([], false, null, 0, 'wireClippers').warning === CLIPPERS_CLOCK_OUT_WARNING; a second press within 5 s → null
});
it('the locker notes stored clippers stay across shifts', () => { /* 'Stored Wire Clippers stay here across shifts.' */ });
it('the inventory names each new tool with its line', () => {});
it('Dez lists no tool to sell, the clippers included', () => { /* fenceModel sell rows while holding wireClippers: none for tools */ });
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `main.ts` passes `isContrabandTool(heldTool) ? heldTool : null` to `clockOutConfirm` and shows `contrabandClockOutWarning(tool)`. Update every `NO_CONTRABAND`-shaped fixture to include `clippersTaken`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4B four new tools; wire clippers are contraband`.

---

### Task 2: Sim — five new jobs and job items

**Files:**
- Modify: `src/sim/types.ts` (`JobType`, `JobItemKind`, `HeldItem`, actions), `src/sim/config.ts`, `src/sim/jobs.ts`, `src/sim/equipment.ts`, `src/sim/engine.ts` (`dispatch`), `src/world/jobSpots.ts`, `src/world/stallLayout.ts`, `src/ui/jobBoardModel.ts`, `src/ui/toolbarModel.ts`, `src/stealthFlow.ts` (`jobCompletionToast`)
- Test: `tests/sim/jobs.test.ts`, `tests/sim/equipment.test.ts`, `tests/sim/locker.test.ts`, `tests/sim/scavenge.test.ts`, `tests/world/jobSpots.test.ts`, `tests/world/stallLayout.test.ts`, `tests/ui/jobBoard.test.ts`, `tests/ui/toolbar.test.ts`, `tests/ui/stealthFlow.test.ts`

**Interfaces — Produces:**
- `types.ts`:
  - `JobType` gains `'take_trash' | 'repair_jukebox' | 'restock_vending' | 'refill_soap' | 'unclog_toilet'`.
  - `JobItemKind = 'trash' | 'crate' | 'soap'`
  - `HeldItem` gains `{ kind: JobItemKind; jobId: string }`.
  - Actions `{ type: 'JOB_TAKE_ITEM'; playerId: PlayerId; jobId: string }` and `{ type: 'JOB_DELIVER_ITEM'; playerId: PlayerId; jobId: string }`.
  - `ShiftJob.progress` doc: glasses picked so far, or 1 while an item job's item is in hand.
- `config.ts`: `JOB_REWARD_CENTS` for the nine types; `TRASH_BIN_COUNT = 6`, `JUKEBOX_COUNT = 1`, `VENDING_MACHINE_COUNT = 6`, `SOAP_DISPENSER_COUNT = 6`, `TOILET_COUNT = 10`; `TRASH_PULL_HOLD_SECONDS = 1`, `JUKEBOX_REPAIR_HOLD_SECONDS = 3`, `UNCLOG_HOLD_SECONDS = 3`.
- `jobs.ts`:
  - `JOB_TYPES` (exported, value-table order)
  - `jobTargetCount(type: JobType, slotCount: number): number`
  - `jobTypeCap(type: JobType, slotCount: number): number` = `Math.min(MAX_JOBS_PER_TYPE, jobTargetCount(type, slotCount))`
  - `type ItemJobType = 'take_trash' | 'restock_vending' | 'refill_soap'`, `JOB_ITEM_KIND: Record<ItemJobType, JobItemKind>` (`trash`, `crate`, `soap`), `isItemJobType(type: JobType): type is ItemJobType`
  - `openJobTargets(state: GameState, type: JobType): number[]`: the targets of the open jobs of that type, in list order
  - `generateShiftJobs`: a type's pool filter uses `jobTypeCap`. Still one draw per type, then one per target, repair targets first.
  - `COMPLETION_REQUIREMENTS` gains `repair_jukebox: 'jukebox'` and `unclog_toilet: 'plunge'`.
  - `applyJob` handles the two new actions. `JOB_COMPLETE` refuses item job types.
- `equipment.ts`:
  - `GatedAction` gains `'jukebox' | 'plunge'`, and `REQUIRED_TOOL` maps them to `jukeboxKey` and `plunger`.
  - `JOB_ITEM_LABELS: Record<JobItemKind, string>` (value table).
  - `heldItem` checks the held tool, then glasses, then an open item job with `progress >= 1` → `{ kind: JOB_ITEM_KIND[type], jobId }`.
  - `handsFullReason` adds the item texts from the value table.
- `jobSpots.ts` (pure data, imports only `stallLayout.ts`), each array's length equal to its count constant:
  - `TRASH_BINS: readonly { x: number; z: number }[]`
  - `VENDING_MACHINES: readonly { id: VendingId; x: number; z: number; rotY: number; area: 'west' | 'snack'; stand: { x: number; z: number } }[]`, where `VendingId = \`vending_${number}\``
  - `SOAP_DISPENSERS: readonly { x: number; y: number; z: number; restroom: 'west' | 'south' }[]`
  - `TOILET_SPOTS: readonly { x: number; z: number; restroom: 'west' | 'south'; stall: number }[]`
  - `JUKEBOX_SPOT = { x: -22.4, z: 2.5, frontZ: 2.81 } as const`
- `stallLayout.ts`:
  - `SOUTH_ANNEX_ROOT = { x: 9.5, z: -8 } as const`
  - `stallWorldPoint(k: number, south: boolean, localAlong: number): { x: number; z: number }`. West is (`STALL_ANCHOR_X + localAlong`, `STALL_ZS[k]`). South maps that point through the root.
- `jobBoardModel.ts`: `jobTask` adds the five lines from the value table.
- `stealthFlow.ts`: `jobCompletionToast` adds the five toasts.
- `toolbarModel.ts`: `describeHeld` gives the item names, and `heldItemHint(item)` gives the item hints.

Item rules:
- **`JOB_TAKE_ITEM`:** the job is open, is an item type and has `progress` 0, and `handsFullReason` is null. It sets `progress` to 1.
- **`JOB_DELIVER_ITEM`:** the target job is open and is an item type. The player holds an item of that kind, from any job (the carrier).
  - The target job is done and paid, with the all-jobs bonus check.
  - When the carrier is a different job, its `progress` goes back to 0.
  - The world sends trash to the carrier's own id (the disposal has no target). It sends a crate or a refill to the job of the machine or dispenser it was delivered at.
- **Shift end, shakedown and locker:** a carried item costs nothing at shift end and is gone with the next shift's jobs. A shakedown leaves it in hand. The locker refuses it through `handsFullReason`, as it does glasses.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the pool has nine types with their pay', () => { /* JOB_TYPES order; JOB_REWARD_CENTS per the value table */ });
it('draws exactly two values per job', () => {}); // unchanged: 2 * JOBS_PER_SHIFT
it('caps each type at MAX_JOBS_PER_TYPE and the jukebox at one job', () => {
  // 2000 seeds: no type more than twice, repair_jukebox at most once, every target < its jobTargetCount, all nine types seen
});
it('pays 75¢ for a repair or the jukebox and 50¢ for every other job', () => {}); // replaces the 75/50 test
it('pulling a bag, taking a crate or a refill fills the hands', () => {
  // JOB_TAKE_ITEM on each: progress 1; heldItem { kind: 'trash' | 'crate' | 'soap', jobId }; a second take refused
});
it('an item job is finished only by delivering its item', () => { /* JOB_COMPLETE on take_trash: state unchanged */ });
it('a crate restocks whichever SOLD OUT machine it is delivered to', () => {
  // restock jobs A (target 1) and B (target 4); take for A; JOB_DELIVER_ITEM B: B done +50¢, A open with progress 0; hands empty
});
it('job items block tools and tools block job items, with the next step named', () => {
  // holding a crate: TAKE_TOOL refused, handsFullReason 'Deliver the drinks crate first'; holding the mop: JOB_TAKE_ITEM refused
});
it('the jukebox needs the Jukebox Key and the toilet the plunger', () => {
  // JOB_COMPLETE without → unchanged; missingRequirement texts 'Needs the Jukebox Key', 'Needs the Plunger'; with → done, 75¢ / 50¢
});
it('a carried item costs nothing at shift end and cannot be stored', () => {
  // LOCKER_STORE tool while holding soap: unchanged; lockerBlockedReason 'Refill the soap dispenser first'; CLOCK_OUT: no fine
});
it('the job spots match their counts and the scene\'s stall mapping', () => {
  // lengths 6, 6, 6, 10; TOILET_SPOTS[2] = (-37.65, -11.0), [7] = (-1.5, 29.65); SOUTH_ANNEX_ROOT equals
  // (SOUTH.minX − WEST.minZ, SOUTH.minZ + WEST.maxX)
});
it('the job board names both steps', () => {
  // each value-table line + ' — $0.50' (jukebox ' — $0.75'), e.g. restock target 4 → '… Fizz-O-Matic (snack lounge) — $0.50';
  // toilet target 7 → 'Unclog the OUT OF ORDER toilet (South restroom, stall 3) with the plunger — $0.50'
});
it('completion toasts, item names and hints', () => { /* value table */ });
```

In `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`, re-record `jobs` and `broken` for both shifts from the new code. Note in its comment that V4B Task 2 re-recorded them for the nine-type pool. Every other field must keep its V4A value; if one moves, the draw count is wrong.

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `generateShiftJobs` builds the counts table before the type loop, so the caps can use it.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. List every re-recorded value in the report.
- [ ] **Step 5: Commit** `feat(sim): V4B five new jobs with job items`.

---

### Task 3: Sim — Fizz-O-Matic sales and soda buffs

**Files:**
- Create: `src/sim/vending.ts`, `src/sim/buffs.ts`
- Modify: `src/sim/types.ts` (`SodaId`, `BarBuffState.vending`, `VEND_BUY`), `src/sim/config.ts`, `src/sim/bar.ts` (`createInitialBarBuffs`), `src/sim/engine.ts` (`dispatch`, `RECORD_ARCADE_RESULT`)
- Test: `tests/sim/vending.test.ts` (new), `tests/sim/buffs.test.ts` (new), `tests/sim/engine.test.ts`

**Interfaces — Produces** (V4C's ticket-path test uses the Lucky Lime names):
- `types.ts`:
  - `SodaId = 'fizz_rush' | 'steady_cola' | 'glow_grape' | 'quick_ginger' | 'endless_energy' | 'lucky_lime'`
  - `BarBuffState.vending: { soda: SodaId; endsAtSeconds: number } | null`. `endsAtSeconds` is the `timeRemainingSeconds` at which it ends. `createInitialBarBuffs` sets it to null, so `NEXT_SHIFT` and `START_RUN` clear it.
  - Action `{ type: 'VEND_BUY'; playerId: PlayerId; machine: number }`
- `config.ts`: the vending and soda constants from the value table, and `SODAS: Record<SodaId, { name: string; effect: string }>`.
- `vending.ts`:
  - `SODA_IDS` (value-table order)
  - `rollSoda(rng: Rng): SodaId`: one draw, clamped like `pickFrom`
  - `isVendingSoldOut(state: GameState, machine: number): boolean`: an open `restock_vending` job targets the machine
  - `soldOutMachines(state: GameState): boolean[]` (length `VENDING_MACHINE_COUNT`)
  - `applyVending(state: GameState, action: Extract<Action, { type: 'VEND_BUY' }>, rng: Rng): GameState`
- `buffs.ts`:
  - `activeSoda(player: PlayerState, timeRemainingSeconds: number): SodaId | null`. Lucky Lime stays active regardless of the time; any other soda is active while `timeRemainingSeconds > endsAtSeconds`.
  - `sodaSecondsLeft(player: PlayerState, timeRemainingSeconds: number): number | null`: `Math.ceil` of the time left, or null for Lucky Lime and for no soda
  - `luckyLimePending(player: PlayerState): boolean`
  - The effects interface:

    ```ts
    interface BuffEffects {
      sprintSpeedMultiplier: number;
      staminaDrainFree: boolean;
      staminaRegenMultiplier: number;
      pickpocketMarkerScale: number;
      glintRangeMeters: number;
      holdRate: number;
      loungeLizard: boolean;
    }
    ```
  - `NEUTRAL_BUFFS: BuffEffects`: 1, false, 1, 1, `GLINT_RANGE_METERS`, 1, false
  - `buffEffects(state: GameState, playerId: PlayerId): BuffEffects`. Outside a shift it returns `NEUTRAL_BUFFS`. This task fills the soda fields; Task 4 fills the drink fields.
- `VEND_BUY` rules:
  - It refuses when:
    - the phase is not a shift
    - the machine is not 0–5
    - the machine is sold out
    - cash is under 50¢
    - `activeMachine` is set
    - `shakedownActive` is set
  - Otherwise it takes 50¢ (also added to `shiftStats.cashSpentCents`), draws one soda, and sets `vending = { soda, endsAtSeconds: timeRemainingSeconds − SODA_BUFF_SECONDS }`. That replaces any soda, Lucky Lime included.
- `RECORD_ARCADE_RESULT`: `useLuckyLime = !forfeited && luckyLimePending(player)`.
  - `ticketsAwarded` goes raw → Liquid Luck (`Math.round(raw × 1.25)`) → Lucky Lime (`Math.round(x × LUCKY_LIME_TICKET_MULTIPLIER)`) → boost.
  - When used, `vending` becomes null.
  - Records and the daily challenge still use the raw score.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a sale costs 50¢ and draws exactly one value', () => {
  // counting rng: 1 call; rng 0 → fizz_rush; 0.999999 → lucky_lime; (k + 0.5) / 6 → SODA_IDS[k]; cash −50, cashSpentCents +50
});
it('refuses a SOLD OUT machine, short cash, a machine play, a shakedown, a bad index and the pre-shift', () => {});
it('a soda lasts 60 s of shift time', () => {
  // buy at 600: TICK_TIMER 59.9 → activeSoda set, sodaSecondsLeft 1; +0.2 → null
});
it('a new soda replaces the old one, Lucky Lime included', () => {});
it('buffs end with the shift', () => { /* NEXT_SHIFT and START_RUN: vending null */ });
it('Lucky Lime waits for the next counted play', () => {
  // pending through 120 s of ticks; CANCEL_MACHINE_ENTRY and a forfeited RECORD_ARCADE_RESULT keep it;
  // SECURITY_SHAKEDOWN_RESOLVE keeps it; the next counted play with base 100 and Liquid Luck: 125 → 138 tickets, vending null;
  // the play after pays no bonus
});
it('buffEffects maps each soda to its effect and is neutral outside a shift', () => {
  // fizz_rush sprint 1.2; steady_cola marker 0.85; glow_grape glint 10; quick_ginger holdRate 1.25;
  // endless_energy drainFree; lucky_lime: no field changes; phase 'report' → NEUTRAL_BUFFS
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/vending.test.ts tests/sim/buffs.test.ts tests/sim/engine.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `dispatch` routes `VEND_BUY` to `applyVending(state, action, rng)`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4B Fizz-O-Matic sales and soda buffs`.

---

### Task 4: Sim — four bar drinks and High Roller

**Files:**
- Modify: `src/sim/types.ts` (`DrinkId`, `BarBuffState`), `src/sim/config.ts` (`DRINKS`, constants), `src/sim/bar.ts`, `src/sim/buffs.ts`, `src/sim/engine.ts` (`dispatch`), `src/ui/barModal.ts` (`DRINK_ORDER`)
- Test: `tests/sim/bar.test.ts`, `tests/sim/buffs.test.ts`, `tests/sim/config.test.ts`, `tests/ui/barAndLoan.test.ts`

**Interfaces:**
- **Consumes:** `BuffEffects`, `buffEffects`, `createInitialBarBuffs` (Task 3).
- **Produces:**
  - `DrinkId` gains `'double_shot' | 'lounge_lizard' | 'high_roller' | 'cold_brew'`. The `DRINKS` keys are, in order, `espresso`, `liquid_luck`, `double_shot`, `cold_brew`, `lounge_lizard`, `high_roller`, `tap_water`. Copy *(plan call)*:
    - Double Shot: description `Stamina recovers twice as fast for the rest of the shift.`, toast `Two shots, no chaser. Your lungs have filed a complaint with HR.`
    - Cold Brew: description `Hold actions are 15% faster for the rest of the shift.`, toast `Cold brew acquired. Your hands are now 15% more efficient.`
    - Lounge Lizard: description `Customers are distracted twice as often for 3 minutes — easier pickings.`, toast `Smooth. For the next 3 minutes everybody's attention is somewhere else.`
    - High Roller: description `+10% casino winnings on your next 5 bets.`, toast `High Roller: the house pays you a little extra on your next 5 bets.`
  - `BarBuffState` gains `doubleShotActive: boolean`, `coldBrewActive: boolean`, `loungeLizardEndsAtSeconds: number | null` and `highRollerBetsLeft: number`. `buyBarDrink` sets them: `timeRemainingSeconds − 180` for Lounge Lizard, and 5 bets for High Roller.
  - `buffs.ts`:
    - `buffEffects` adds the drinks:
      - `staminaRegenMultiplier` is 2 with Double Shot.
      - `holdRate` multiplies by 1.15 with Cold Brew.
      - `loungeLizard` is true while `timeRemainingSeconds > loungeLizardEndsAtSeconds`.
    - `loungeLizardSecondsLeft(player: PlayerState, timeRemainingSeconds: number): number | null`
    - `CASINO_SETTLING_ACTIONS: ReadonlySet<Action['type']>`: `BJ_PLACE_BET`, `BJ_HIT`, `BJ_STAND`, `BJ_DOUBLE_DOWN`, `ROULETTE_SPIN`, `SLOTS_SPIN`, `BACCARAT_BET`, `DICE_ROLL`, `DICE_ROLL_BETS`, `MONEY_WHEEL_SPIN`, `CASINO_WAR_BET`, `CASINO_WAR_SURRENDER`, `CASINO_WAR_GO_TO_WAR`, `PLINKO_DROP`, `MONTE_PICK`, `SCRATCH_REVEAL`
    - `casinoSettlement(before: PlayerState, after: PlayerState, action: Action): { stakeCents: number; payoutCents: number } | null`. It returns null unless the action settled a bet. "Payout" is everything returned, stake included:
      - Blackjack, baccarat, High-Low dice (`DICE_ROLL` and `DICE_ROLL_BETS`), money wheel, plinko, monte: the game's state object changed and its `phase` is `'resolved'`. Stake is `betCents`; payout is `payoutCents`.
      - Casino war: the same, with stake `betCents + warBetCents`.
      - Scratch-off: the same, with stake `ticketCostCents`.
      - Roulette: a spin that changed `lastWinningNumber` or the result object. Stake is `lastTotalWageredCents`; payout is `lastPayoutCents`.
      - Slots: a new `lastSlotsResult`. Stake and payout are its `betCents` and `payoutCents`.
    - `applyHighRoller(before: GameState, after: GameState, action: Action): GameState`. With `highRollerBetsLeft > 0` and a settlement, it takes one bet. On a profit it adds `Math.floor((payout − stake) × HIGH_ROLLER_WINNINGS_BONUS)` to `cashCents` and to `shiftStats.casinoNetCents`.
  - `dispatch` passes every action in `CASINO_SETTLING_ACTIONS` through `applyHighRoller(state, next, action)`.
  - `barModal.ts`: `DRINK_ORDER` is the `DRINKS` key order.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the menu has seven drinks; the new four cost 250, 150, 200 and 400 cents, one per shift', () => {
  // config.test keys order; a second BAR_BUY_DRINK of each new drink is refused
});
it('Double Shot doubles stamina recovery for the rest of the shift', () => { /* staminaRegenMultiplier 2; after NEXT_SHIFT 1 */ });
it('Cold Brew makes holds 15% faster and stacks with Quick Ginger', () => { /* 1.15; with ginger 1.4375 */ });
it('Lounge Lizard lasts 3 minutes of shift time', () => { /* true at +179.9 s, false at +180.1 s; secondsLeft */ });
it('High Roller pays 10% of the profit on a win, for the next five bets', () => {
  // slots bet 100, payout 300: +20 cash and casinoNet; a losing spin counts (bets 3 left), a push pays nothing and counts;
  // after five, a win pays no bonus
});
it.each([
  'blackjack', 'roulette', 'slots', 'baccarat', 'dice', 'dice felt', 'money wheel', 'casino war', 'plinko', 'monte', 'scratch-off',
])('%s: a settled winning bet gets the High Roller bonus', () => {
  // a staged winning bet: cash after = the game's own payout + floor(profit × 0.1); highRollerBetsLeft − 1
});
it('placing a bet that does not settle, or a reset, takes no High Roller bet', () => {
  // BJ_PLACE_BET without a natural, ROULETTE_PLACE_BET, *_RESET: highRollerBetsLeft unchanged
});
it('the bar modal lists the new drinks before tap water and disables one already bought', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/bar.test.ts tests/sim/buffs.test.ts tests/sim/config.test.ts tests/ui/barAndLoan.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Before relying on a field, confirm with one test per game that `payoutCents` (or that game's own field) is the full return, stake included. If a game stores only the net, convert it in that game's rule and say so in the report.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4B Double Shot, Cold Brew, Lounge Lizard and High Roller`.

---

### Task 5: World — the maintenance room

**Files:**
- Modify: `src/world/maintenanceCloset.ts` (rename `MAINTENANCE_CLOSET_BOUNDS` → `MAINTENANCE_ROOM_BOUNDS` and `buildMaintenanceCloset` → `buildMaintenanceRoom`; `buildKeyHook` removed), `src/world/scene.ts` (the booth hook call at :2444, North wall segments, guard graph comment), `src/world/interactables.ts` (ids, prompts, `OUTER_DOOR_LABELS.closet_door`), `src/world/securityGuards.ts`, `src/reporters.ts`
- Test: `tests/world/maintenanceCloset.test.ts`, `tests/world/employeeRoom.test.ts`, `tests/world/interactables.test.ts`, `tests/world/npcs.test.ts`, `tests/world/world.test.ts`, `tests/world/securityCameras.test.ts` (must pass unchanged)

**Interfaces:**
- **Consumes:** `TOOL_IDS`, `TOOL_LABELS` (Task 1); `heldItem`, `handsFullReason`, `openJobTargets` (Task 2).
- **Produces** (V4D reads these):
  - `MAINTENANCE_ROOM_BOUNDS` (value table), and `MAINTENANCE_DOOR_ID = 'closet_door'`
  - `MAINTENANCE_FRIDGE`, `MAINTENANCE_SOAP_SHELF` and `MAINTENANCE_DISPOSAL`: `{ x, z, w, d, h, stand: { x, z } }`, with `w` along x
  - `MAINTENANCE_KEY_BOARD = { x: -8.5, y: 1.45, z: -23.515, w: 0.8, h: 0.5, hooks: { cabinetKey: -8.7, jukeboxKey: -8.3 }, stand: { x: -8.4, z: -24.25 } }`
  - `MAINTENANCE_TOOL_RACK = { x: -7.2, z: -27.075, w: 2.6, d: 0.45, benchH: 0.9, spots: { toolkit: -8.15, plunger: -7.5, wireClippers: -6.85, repairKit: -6.2 }, standZ: -26.4 }`
  - `MAINTENANCE_MOP_BUCKET = { x: -5.55, z: -26.95 }`
  - `MAINTENANCE_REST_SPOTS: readonly { x: number; z: number; yaw: number; approach: { x: number; z: number } }[]` (3, value table)
  - `buildMaintenanceRoom(scene, physics, interactables, toolSpots: ToolSpotItems): HingedDoor`. It builds everything in the value table:
    - every tool spot as its own group named `tool_spot_${tool}`, with an invisible 0.45 × 0.5 × 0.35 hit box so it can be aimed at *(plan call)*
    - the label plates, each one canvas texture drawn once
    - `maintenance_fridge`, `soap_shelf` and `garbage_disposal` registered on their groups
  - `InteractableId` gains `'maintenance_fridge' | 'soap_shelf' | 'garbage_disposal'`. Their prompts are in the value table: an empty prompt before a shift, and state-derived prompts in a shift.
  - The guard nodes 49–50, `STAFF_AREAS` and `inStaffRoom` read the renamed bounds.

- [ ] **Step 1: Write the failing tests.**

```ts
it('is about twice the old floor area, behind the North wall and clear of the entrance', async () => {
  // interior (maxX − minX) × (NORTH_WALL_BACK_Z − minZ) = 20.14 m², ≥ 1.9 × 10.15; east wall outer face −3.36 < −3.3;
  // floor collider top −0.05 under the whole room; walls are colliders and occluders
});
it('keeps its door, now labelled Maintenance Door; customers never enter', async () => {});
it('the key board holds the Cabinet Key and the Jukebox Key; the booth hook is gone', async () => {
  // tool_spot_cabinetKey and tool_spot_jukeboxKey within 0.3 m of their hooks; no tool spot within 2 m of (-9.75, -16.45)
});
it('the rack holds the toolkit, plunger, clippers and repair kit under their labels, with the mop bucket beside it', async () => {});
it('every tool spot, the fridge, the shelf and the disposal is aimable from its stand point', async () => {
  // eye at stand + 1.65 m, aim at the spot centre → that id
});
it('every stand point is walkable from the room node and clear of solids', async () => {
  // canWalk from guard node 50 to each stand point and each rest approach; ≥ 0.35 m from every static box;
  // the door's sweep box holds no static box
});
it('fridge, shelf and disposal prompts follow the jobs and the hands', () => {
  // each row of the value table; pre-shift ''
});
it('every nav edge stays walkable; cameras still see nothing inside', async () => {});
```

Update the old closet tests: the bounds test, `key hook and closet props block no nav edge` (now the room's props) and the tool-spot visibility test (all 8 tools).

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The shell (`buildNorthAnnexShell`) takes the new bounds unchanged. `ToolSpotItems.sync` already handles any tool.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4B maintenance room with key board, tool rack, fridge, soap shelf and disposal`.

---

### Task 6: World — the employee restroom

**Files:**
- Create: `src/world/employeeRestroom.ts`
- Modify: `src/world/northAnnex.ts`, `src/world/employeeRoom.ts`, `src/world/scene.ts` (`getPlayerRestroom`, `getPlayerStallState`, `OUTER_DOORWAYS`, `createGuardNavigationGraph`, door registration), `src/world/interactables.ts` (door ids and labels, `isDoorInteractableId`), `src/world/securityGuards.ts` (`inStaffRoom`), `src/reporters.ts` (`STAFF_AREAS`)
- Test: `tests/world/employeeRestroom.test.ts` (new), `tests/world/employeeRoom.test.ts`, `tests/world/restroomZone.test.ts`, `tests/world/securityGuards.test.ts`, `tests/ui/reporters.test.ts`, `tests/world/world.test.ts`

**Interfaces — Produces:**
- `northAnnex.ts`:
  - `interface SideDoorway { zMin: number; zMax: number; height: number }`
  - `buildNorthAnnexShell(scene, physics, interactables, bounds, look, westDoor?: SideDoorway): DoorOpening`. With `westDoor`, the west wall is split around the doorway, and a lintel and 0.06 m frame jambs and head are added, each with a collider and an occluder.
- `employeeRoom.ts`: `EMPLOYEE_RESTROOM_DOOR: SideDoorway = { zMin: -26.4, zMax: -25.2, height: 2.4 }`, passed to the shell, with the `BATHROOM` sign above it.
- `employeeRestroom.ts`:
  - `EMPLOYEE_RESTROOM_BOUNDS` (value table)
  - `EMPLOYEE_STALL = { anchorX: -16.08, anchorZ: -25.55, rotY: 0 } as const`
  - `isInEmployeeRestroom(p: { x: number; z: number }): boolean`
  - `employeeStallLocal(p: { x: number; z: number }): { along: number; across: number }`
  - `buildEmployeeRestroom(scene, physics, interactables, assets): Promise<{ door: HingedDoor; stall: { pivot: THREE.Object3D; collider: RAPIER.Collider } }>`. It builds:
    - the west and back walls, floor, ceiling and light
    - the room face of the North wall
    - the stall (`bathroom_stall`), with V4A's partition, toilet and door colliders in its frame
    - the sink and its mirror
    - the `employee_restroom_door` leaf: `buildHingedDoor` with `wall: 'east'`, the clear opening, `roomX: -14.2` and `hinge: 'south'`
- `interactables.ts`:
  - `OuterDoorId` gains `'employee_restroom_door'` (label `Bathroom Door`).
  - `DoorInteractableId` gains `'employee_stall_door'` (label `Stall Door`).
  - `isGuardOpenableDoor` is unchanged: it already refuses any id containing `stall_door`.
- `scene.ts`:
  - `OUTER_DOORWAYS.employee_restroom_door = { x: -14.37, z: -25.8, staffOnly: true }`, so `closeStaffDoors` shuts it at a new shift.
  - The stall door is registered in `doors` like `populateStalls` does (`outer: false`). It is not a `StallDoorId`, so NPC traffic never touches it.
  - `type PlayerRestroomZone = RestroomZone | 'employee_restroom'`. `getPlayerRestroom` and `ArcadeWorld.getPlayerRestroom` return it.
  - `PlayerStallState.restroom` gains `'employee'`. In there, the stall interior runs `along ∈ [STALL_LOCAL.backWallZ, STALL_LOCAL.doorZ]` with `|across| ≤ 0.6`, and `doorId` is `employee_stall_door`.
  - Guard nodes 56 and 57 (value table).
- `STAFF_AREAS` and `inStaffRoom` include `EMPLOYEE_RESTROOM_BOUNDS`. The reporter's wait point is the employee room's.
- For V4D: `EMPLOYEE_RESTROOM_BOUNDS` is exported so workers' paths can exclude it. Workers never use this restroom (B5).

- [ ] **Step 1: Write the failing tests.**

```ts
it('the annex fills x -16.8..-14.54 behind the North wall, leaving x -31..-17.14 free for V4E', async () => {
  // walls collide and occlude; floor top −0.05; no static box with centre x < −17.14 and z < −23.5
});
it('a BATHROOM door in the employee room\'s west wall, left of the lockers, opens into the employee room', async () => {
  // prompt '[E] Open Bathroom Door'; open leaf's sweep clear of every locker box; frame, lintel and wall segments solid
});
it('one stall and a sink: 1.3 m between the toilet and the closed door', async () => {
  // door collider inner face − toilet box front ≥ STALL_MIN_CLEAR_M; partitions reach the back wall; sink solid
});
it('is a restroom for changing disguises, with its stall counted as a stall', async () => {
  // getPlayerRestroom(-15.0, -24.2) 'employee_restroom'; getPlayerStallState inside at (-16.08, -26.2): employee_stall_door;
  // closing the stall door → doorClosed true
});
it('guards open the bathroom door but never the stall; customers never come in', async () => {
  // guard graph 56 ↔ 52, 57 ↔ 56, canWalk with the door passable; isGuardOpenableDoor('employee_stall_door') false;
  // no customer node inside the bounds; the stall door is not in ALL_STALL_DOOR_IDS
});
it('closeStaffDoors shuts the bathroom door at a new shift', async () => {});
it('every nav edge stays walkable and the employee room still works', async () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `main.ts` needs no change: its wardrobe and hint checks use the truthiness of `getPlayerRestroom`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4B employee restroom off the employee room`.

---

### Task 7: World — working Fizz-O-Matics and the jukebox

**Files:**
- Create: `src/world/vendingMachines.ts`
- Modify: `src/world/scene.ts` (the vending loop at :2724 moves out; `setVendingSoldOut`, `setJukeboxBroken`), `src/world/tokenTapLounge.ts` (jukebox), `src/world/interactables.ts`, `src/audio/sfx.ts`, `src/main.ts` (the vending press, per-frame sync, the jukebox volume)
- Test: `tests/world/vendingMachines.test.ts` (new), `tests/world/tokenTapLounge.test.ts`, `tests/world/interactables.test.ts`, `tests/audio/sfx.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- **Consumes:** `VENDING_MACHINES`, `JUKEBOX_SPOT` (Task 2); `VEND_BUY`, `SODAS`, `soldOutMachines`, `isVendingSoldOut` (Task 3); `openJobTargets` (Task 2).
- **Produces:**
  - `vendingMachines.ts`:
    - `isVendingId(id: string): id is VendingId` and `parseVendingId(id: string): number | null`
    - `buildVendingMachines(scene, physics, interactables, assets): Promise<VendingMachines>`. It keeps today's colliders (half (0.46, 1.0, 0.5)) and occluders, and registers `vending_${i}` on each group.
    - `class VendingMachines { setSoldOut(soldOut: readonly boolean[]): void; dispose(): void }`. `setSoldOut` touches only machines whose flag changed. The shared `SOLD OUT` texture is drawn once and freed in `dispose`.
  - `tokenTapLounge.ts`: the jukebox group is registered as `jukebox`. The lounge result gains `setJukeboxBroken(broken: boolean): void`, which swaps the glow colours and shows the `OUT OF ORDER` plate on change only.
  - `ArcadeWorld.setVendingSoldOut(soldOut: readonly boolean[]): void` and `ArcadeWorld.setJukeboxBroken(broken: boolean): void`
  - `InteractableId` gains `VendingId | 'jukebox'`, with the value-table prompts.
  - `sfx.ts`:
    - `JUKEBOX_MAX_GAIN = 0.03`, `JUKEBOX_AUDIBLE_RANGE_M = 12`, `JUKEBOX_FULL_VOLUME_RANGE_M = 2`
    - `jukeboxVolume(distanceM: number): number`
    - `SoundManager.updateJukebox(volume01: number): void`. It schedules the next notes up to 0.4 s ahead of the audio clock while the volume is above 0, and schedules nothing at 0. It does nothing before `unlock()`.
  - `main.ts`:
    - Each frame in a shift: `world.setVendingSoldOut(soldOutMachines(state))` and `world.setJukeboxBroken(openJobTargets(state, 'repair_jukebox').length > 0)`.
    - `sound.updateJukebox(...)`: 0 when broken, paused or on the title; otherwise `jukeboxVolume` of the camera's distance to the jukebox.
    - E on a vending id, after `jobActions.interact`, dispatches `VEND_BUY`. On a sale it plays `playCoinInsert` and shows the sale toast; a refusal plays `playWrong`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('six machines stand where the decor stood, solid and registered as vending_0..5', async () => {});
it('a SOLD OUT machine shows the card and says so; the card is drawn once', async () => {
  // setSoldOut([F,T,F,F,F,F]): only machine 1's plane visible; repeated calls redraw nothing; dispose frees the texture once
});
it('vending prompts by phase, stock, cash and a carried crate', () => { /* the value-table rows */ });
it('E buys a soda and toasts what it does', () => {
  // main handler with a seeded rng: VEND_BUY dispatched, toast 'Fizz-O-Matic: Glow Grape! Hidden finds glint from 10 m for 60 s.'
});
it('the broken jukebox is dark with an OUT OF ORDER light, and lights up when fixed', () => {});
it('jukebox prompts', () => { /* value table */ });
it('jukeboxVolume is 1 within 2 m and falls to 0 at 12 m', () => { /* 0 → 1, 2 → 1, 7 → 0.5, 12 → 0, 20 → 0 */ });
it('updateJukebox schedules notes ahead at a gain no louder than 0.03, and nothing at 0', () => {
  // mock AudioContext: volume 1 → oscillators started at t..t+0.4, peak 0.03; volume 0 → none; before unlock → none
});
it('every nav edge stays walkable; each vending stand point is clear and aimable', async () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The `vending_machine` asset is unchanged.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4B working Fizz-O-Matics and a jukebox that can break`.

---

### Task 8: World — trash bins, soap dispensers and toilets

**Files:**
- Modify: `src/world/jobProps.ts`, `src/world/scene.ts` (trash bins built from `TRASH_BINS`; `setOutOfOrderStalls`), `src/world/restroomTraffic.ts` (`StallOccupancy`), `src/world/interactables.ts`, `src/main.ts` (per-frame sync, the context)
- Test: `tests/world/jobProps.test.ts` (new), `tests/world/restroomTraffic.test.ts`, `tests/world/npcs.test.ts`, `tests/world/interactables.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- **Consumes:** `TRASH_BINS`, `SOAP_DISPENSERS`, `TOILET_SPOTS`, `stallWorldPoint`, `openJobTargets`, `heldItem` (Task 2).
- **Produces:**
  - `interactables.ts`:
    - ids `` `trash_bin_${number}` ``, `` `soap_dispenser_${number}` `` and `` `toilet_${number}` ``, each with an `is…Id` and `parse…Id` helper
    - `InteractableContext.outOfOrderStalls?: ReadonlySet<DoorInteractableId>`
  - `JobProps` builds the following once, from shared geometry and materials:
    - 6 bin sparkles with hit boxes
    - 6 always-visible soap dispensers, each with an `EMPTY` tag and a hit sphere
    - 10 toilet hit boxes, each with an `OUT OF ORDER` plate
    - `sync(jobs)` shows and registers only the marked targets: open `take_trash` bins whose bag is still in the bin (`progress` 0), open `refill_soap` dispensers and open `unclog_toilet` toilets.
  - `StallOccupancy.setOutOfOrder(ids: readonly StallDoorId[]): void`. `freeStalls` and `reserve` skip those stalls; an occupant keeps its stall until it leaves.
  - `ArcadeWorld.setOutOfOrderStalls(ids: readonly StallDoorId[]): void`. While a stall is out of order and no NPC holds it, its door is held open. It does work only when the set changes or a door needs reopening.
  - `main.ts`, each frame in a shift:
    - `outOfOrder = openJobTargets(state, 'unclog_toilet').map((i) => ALL_STALL_DOOR_IDS[i])`
    - `world.setOutOfOrderStalls(outOfOrder)` and `stallOccupancy.setOutOfOrder(outOfOrder)`
    - the context's `outOfOrderStalls` is a set of `outOfOrder`; an E press on such a door does nothing
  - The value-table prompts for bins, dispensers, toilets and the out-of-order door.

- [ ] **Step 1: Write the failing tests.**

```ts
it('only marked targets show and can be aimed at', async () => {
  // a take_trash job on bin 2: its sparkle visible and trash_bin_2 registered; others hidden/unregistered;
  // after JOB_TAKE_ITEM the sparkle and hit box go; same for dispenser 4 and toilet 7
});
it('the six dispensers always stand by their sinks; the empty one is red with an EMPTY tag', async () => {
  // each ≥ 0.3 m from every SCAVENGE_SPOTS entry; aiming from the sink's stand point hits soap_dispenser_i, not a hiding spot
});
it('a marked bin is hit before the hiding spot beside it', async () => { /* bins 1 and 5 from their open sides */ });
it('the OUT OF ORDER plate sits on the marked stall\'s front, facing out', async () => {});
it('an out-of-order stall', () => {
  // occupancy: freeStalls and reserve skip it; an NPC already holding it keeps it and releases normally;
  // world: door held open once the NPC has left; prompt 'Stall Door — Out of Order', not actionable;
  // after the job is done: setOutOfOrderStalls([]) and the door toggles again
});
it('customers never pick the out-of-order stall', () => { /* NpcManager with a seeded rng, 500 picks */ });
it('bin, dispenser and toilet prompts', () => { /* the value-table rows, pre-shift '' */ });
it('dispose frees every shared geometry, material and texture once', () => {});
it('every nav edge stays walkable', async () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The bin, dispenser and toilet props have no colliders: the bins keep their own, and the dispensers sit on the counter.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4B marked trash bins, soap dispensers and out-of-order toilets`.

---

### Task 9: Play — doing the new jobs

**Files:**
- Modify: `src/jobActions.ts`, `src/cabinetActions.ts` (`WorkTarget`, `workTargetFor`), `src/main.ts` (the E and F handlers, tick holds), `src/ui/keybinds.ts` (the F label)
- Test: `tests/ui/jobActions.test.ts`, `tests/ui/cabinetActions.test.ts`, `tests/ui/keybinds.test.ts`, `tests/ui/uiViews.test.ts` (:521), `tests/world/interactables.test.ts`

**Interfaces:**
- **Consumes:** the Task 2 actions and holds; the ids and prompts from Tasks 5, 7 and 8.
- **Produces:**
  - `WorkTarget` gains `{ kind: 'jukebox'; jobId: string }` and `{ kind: 'plunge'; toilet: number; jobId: string }`. `workTargetFor` maps `jukebox` (with an open `repair_jukebox` job) and `toilet_${i}`.
  - `JobActions`:
    - `updateWorkHold(dt: number, held: boolean, hitId: string | null): void` replaces `updateSpillHold`. One `HoldToAct` per kind:
      - mop on a spill, 3 s
      - the Jukebox Key on `jukebox`, `JUKEBOX_REPAIR_HOLD_SECONDS`
      - the plunger on `toilet_${i}`, `UNCLOG_HOLD_SECONDS`
      Completing one dispatches `JOB_COMPLETE` through `finishJob`.
    - `updateItemHold(dt: number, held: boolean, hitId: string | null): void`: E held on a marked `trash_bin_${i}` for `TRASH_PULL_HOLD_SECONDS` dispatches `JOB_TAKE_ITEM` for that bin's job, then plays `playUiClick` and toasts `Pulled the trash bag.`
    - `interact(hitId)` returns true, and acts, for:
      - `trash_bin_*`: nothing (the hold fills in the tick)
      - `garbage_disposal` with a bag: `JOB_DELIVER_ITEM` with the carrier's id
      - `maintenance_fridge` / `soap_shelf`: `JOB_TAKE_ITEM` for the first open job of that type with `progress` 0, then `playUiClick` and the toast `Took a drinks crate.` / `Took a soap refill.`
      - `soap_dispenser_*` with a refill, and `vending_*` that is SOLD OUT with a crate: `JOB_DELIVER_ITEM` for that target's job
      For a `vending_*` it did not restock, it returns false, so `main.ts` sells a soda.
    - `holdProgress` is the largest of its holds.
  - `main.ts`:
    - The E keydown returns early for `trash_bin_*`, as it does for hiding spots.
    - The tick calls `jobActions.updateItemHold(dt, eKeyHeld && walking && !escort, hitId)` and `jobActions.updateWorkHold(dt, workKeyHeld && walking && !escort, hitId)`.
    - `startWork` lets `jukebox` and `plunge` fill in the tick, like `mop`.
  - `keybinds.ts`: the F label `Work (Repair / Unjam / Mop / Plunge)`.

- [ ] **Step 1: Write the failing tests.**

```ts
it.each(['take_trash', 'repair_jukebox', 'restock_vending', 'refill_soap', 'unclog_toilet'])(
  '%s can be finished end to end from its board line', () => {
  // staged job; follow the board line with JobActions and fake holds; job done, paid, coin sound, the toast
});
it('a bag is pulled by holding E 1 s on the marked bin, and only there', () => {
  // 0.9 s: nothing; 1.0 s: progress 1; an unmarked bin id or a hiding spot: nothing
});
it('E on either SOLD OUT machine with a crate restocks it', () => {});
it('a vending machine that is not sold out falls through to the sale', () => { /* interact('vending_0') === false */ });
it('the jukebox and the toilet need their tool, toasting what is missing', () => {
  // work(): playLose + 'Needs the Jukebox Key' / 'Needs the Plunger'
});
it('every held item has an actionable hand-in somewhere', () => {
  // for each item with its job open: some registered id's prompt starts '[E]' and is actionable (disposal, vending_i, soap_dispenser_i)
});
it('the hint names the next step while carrying', () => { /* heldItemHint per item through the HUD hint line */ });
it('the F key label names the plunger', () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Holds cancel on the existing `jobActions.cancel()` calls (shift end, restart, overlays).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4B the new jobs can be done end to end`.

---

### Task 10: Play — buffs take effect, and the HUD chips

**Files:**
- Create: `src/ui/buffChips.ts`
- Modify: `src/world/stamina.ts`, `src/world/scene.ts` (`update` options, `updateMovement`, `updateScavengeSpots`), `src/world/scavengeProps.ts` (`update`), `src/minigames/pickpocket.ts` (options), `src/world/npcs.ts` (`setLoungeLizard`, `getCustomers`), `src/ui/hud.ts` (buff row), `src/style.css` (new pill modifiers), `src/main.ts`
- Test: `tests/world/stamina.test.ts`, `tests/world/scavengeProps.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`, `tests/world/npcs.test.ts`, `tests/ui/buffChips.test.ts` (new), `tests/ui/uiViews.test.ts`

**Interfaces:**
- **Consumes:** `buffEffects`, `activeSoda`, `sodaSecondsLeft`, `loungeLizardSecondsLeft`, `SODAS` (Tasks 3–4).
- **Produces:**
  - `stamina.ts`:
    - `interface StaminaMods { speedMultiplier: number; regenMultiplier: number; drainFree: boolean }` and `NO_STAMINA_MODS`
    - `stepSprintStamina(state, wantsSprint, isMoving, dt, espressoActive?, mods: StaminaMods = NO_STAMINA_MODS)`:
      - the sprint multiplier is `(espresso ? 1.2 : 1) × mods.speedMultiplier`
      - drain is skipped when `drainFree`
      - the regen time is `(espresso ? 3.5 : 6) / regenMultiplier`
  - `ArcadeWorld.update(..., options?: { espressoActive?: boolean; paused?: boolean; stamina?: StaminaMods })`
  - `ArcadeWorld.updateScavengeSpots(dt, state, glintRangeMeters = GLINT_RANGE_METERS)` and `ScavengeProps.update(dt, eye, rangeMeters = GLINT_RANGE_METERS)`
  - `PickpocketMinigame` options gain `markerSpeedScale?: number` (default 1). It multiplies the marker speed for customer and guard targets.
  - `NpcManager.setLoungeLizard(active: boolean): void`. While it is set, `getCustomers()` reports `lounging` customers as distracted.
  - `buffChips.ts`:
    - `interface BuffChip { id: 'espresso' | 'luck' | 'double-shot' | 'cold-brew' | 'lounge-lizard' | 'high-roller' | 'soda'; text: string }`
    - `buffChips(state: GameState, playerId: PlayerId): BuffChip[]`. The chips come in the value-table order, and there are none outside a shift.
  - `hud.ts`: the options gain `buffChips?: readonly BuffChip[]`, and `liquidLuckPlaysRemaining` is removed. The row rebuilds only when the joined chip texts change, each pill classed `hud-buff-pill hud-buff-pill--${id}`.
  - `main.ts` reads `const effects = buffEffects(state, LOCAL_PLAYER_ID)` once a frame and:
    - passes `stamina: { speedMultiplier: effects.sprintSpeedMultiplier, regenMultiplier: effects.staminaRegenMultiplier, drainFree: effects.staminaDrainFree }`
    - passes `effects.glintRangeMeters` to `updateScavengeSpots`
    - passes `markerSpeedScale: effects.pickpocketMarkerScale` when a lift starts
    - calls `npcManager.setLoungeLizard(effects.loungeLizard)`
    - passes `dt * effects.holdRate` to `pickpocketHold`, `scavengeActions.updateHold`, the armed panel hold in `updatePanelHolds`, and both `JobActions` holds

- [ ] **Step 1: Write the failing tests.**

```ts
it('Fizz Rush multiplies sprint speed, with Espresso too', () => { /* 1.2; with espresso 1.44 */ });
it('Endless Energy sprints without draining; Double Shot recovers twice as fast', () => {
  // drainFree: value stays 1 after 5 s sprinting; regen ×2: from 0 to 1 in 3 s (1.75 s with espresso)
});
it('Glow Grape shows glints from 10 m', () => { /* a glint 8 m away: hidden at 6, visible at 10 */ });
it('Steady Cola slows the pickpocket marker by 15%', () => { /* customer and guard: speed × 0.85 */ });
it('Lounge Lizard counts lounging customers as distracted', () => { /* off: false; on: true; roaming stays false */ });
it('the hold rate speeds every listed hold', () => {
  // holdRate 1.25: a 1 s search completes at 0.8 s; a 3 s mop at 2.4 s; the wiring puzzle limit stays 10 s
});
it('buffChips lists each active buff with its time', () => {
  // soda glow_grape with 42.3 s left → '🥤 GLOW GRAPE · 43s'; lucky_lime → '🍋 LUCKY LIME · next play +10%';
  // lounge lizard 161 s → '🦎 LOUNGE LIZARD · 2:41'; high roller 3 → '🎲 HIGH ROLLER (3 bets +10%)'; report phase → []
});
it('the HUD rebuilds the buff row only when a chip text changes', () => {
  // 60 updates with the same chips: one replaceChildren; seconds tick: one more
});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Move the existing espresso and Liquid Luck pill texts into `buffChips` unchanged, and update their HUD tests to pass chips.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4B sodas and drinks take effect, with HUD buff chips`.

---

### Task 11: Browser smoke and screenshot scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4b/smoke-v4b.cjs`, `shots-v4b.cjs`, `perf-v4b.cjs`

- [ ] **Step 1: Write `smoke-v4b.cjs`**, based on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`.
  - Keep its header unchanged: headless launch, the pointer-lock init script between `newPage` and `goto`, and the `window.qa` route injection.
  - Give it lettered sections that can each run alone, with its `COPY` block taken verbatim from the value table. Stage jobs through `qa` where a seed would be needed.
  - Cover:
    - **A:** the maintenance room. Walk in; both keys hang on the board; the rack's four tools and the mop bucket; the fridge, shelf and disposal prompts.
    - **B:** take out the trash. The sparkle on the marked bin, a 1 s E hold, the hint, then E at the disposal pays 50¢.
    - **C:** the jukebox. The broken prompt, take the Jukebox Key, hold F 3 s, then `Jukebox — Now Playing`. Spy on `SoundManager.updateJukebox`: above 0 near it after the fix.
    - **D:** restock. The SOLD OUT prompt refuses a sale; take a crate, deliver it, then a sale works.
    - **E:** soap. The marked dispenser, take a refill, deliver it.
    - **F:** unclog. The out-of-order stall's door is open and not closable; plunge with the plunger; the door works again.
    - **G:** a soda sale. The chip shows its name and seconds; a staged Lucky Lime adds 10 % to the next cabinet play.
    - **H:** the four bar drinks and their chips; High Roller on a winning slots spin.
    - **I:** the clippers. Take them, the clock-out warning, confiscation and the penalty next shift; stored in the locker, they are kept.
    - **J:** the employee restroom. Open the BATHROOM door, close the stall, change a disguise there.
    - **K:** a job item blocks a tool, with the hint text.
    - **L:** Esc never opens Pause from the bar menu.
- [ ] **Step 2: Write `shots-v4b.cjs`** (1280×720): the maintenance room from its door and from the back; the key board; the rack labels; the fridge; a marked bin; a SOLD OUT machine; the broken jukebox; an empty dispenser; an out-of-order stall; the BATHROOM door and the stall inside; the HUD with three chips. Write `perf-v4b.cjs`, based on `perf-v3c2.cjs`: fps at spawn, in the maintenance room, and in the Token Tap with the jukebox playing.
- [ ] **Step 3: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them. The user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Order.** Tasks 1–4 are pure sim, with only the copy their exhaustive maps force. Task 2 is the only seeded re-record. Tasks 5–8 each own a part of the world and its prompts; Task 9 wires the presses and holds; Task 10 wires the buffs. A reviewer can approve the room (Task 5) without the job flow (Task 9).
- **Job items as `progress`.** Like glasses, an item in hand is the job's progress, so a shakedown, a shift end or a restart needs no new cleanup, and the locker refuses items through the existing `handsFullReason` path.
- **Job-spot data lives in `jobSpots.ts` from Task 2**, before the props that show it. The job board can name places from the start, and V4D has one source for bins, machines, dispensers and toilets.
- **The jukebox tune** is not in the spec's words, but "broken: silent" only means something if the jukebox plays when it works. It is one quiet, distance-faded loop that stops when frames stop. Drop it if the user prefers a silent jukebox.
- **No Repair Kit use** in this slice. V4F gives it the power panel.
- No other merges or splits.
