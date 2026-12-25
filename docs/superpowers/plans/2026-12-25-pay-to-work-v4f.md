# Pay to Work V4F — Lights Out Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the electrical room work: cut the power or the camera wires with the wire clippers (each once a shift), black the arcade out under red emergency panels with dark machines and short-range witnesses, send a guard and a maintenance worker, let the player restore power on an extra job, hold a player caught in the dark until the lights return, and kill all nine cameras on a camera cut.

**Architecture:**
- **Sim first** (Tasks 1–2). `src/sim/power.ts` owns `GameState.power` and the four power actions, and refuses the "dark" machine actions in one gate at the top of `dispatch`. The Restore Power job is a real `ShiftJob` of type `restore_power` in `jobs.list`, so V4E's `hasJobPass` finds it with no change. It is an *extra* job: one `countedJobs` filter keeps it out of every count and the bonus. Nothing draws rng.
- **Rules** (Task 3). `src/outageRules.ts` is pure, like `stealthFlow.ts`: witness ranges, the pickpocket witness rule, the zone scale and the held-escort phase. Every witness site in `main.ts` already goes through `securitySees` and the V4D `bystanders`; those two helpers take the ranges, so no crime site changes.
- **World** (Tasks 4–6):
  - `src/world/lighting.ts` registers every light once. An outage only toggles uniforms: each PointLight turns emergency-red in its own slot, unlit and emissive materials dim, and one hidden `InstancedMesh` of red ceiling panels shows. No light is added or removed, so no shader recompiles.
  - The cabinet status selector adds an `outOfOrder` row (broken or dark), so V3C2's card covers the outage.
  - The 9th camera joins `SECURITY_CAMERAS`. Cameras gain a "down" state, and the monitors gain a `NO SIGNAL` card.
- **Play** (Tasks 7–9):
  - `src/outageResponse.ts` watches `state.power` once a frame and fires each edge once. On those edges it changes the lights and cameras, sends the guard, asks a worker for the 30 s repair, ends the play in progress and releases a held escort.
  - `src/sabotageActions.ts` runs the two 3 s E holds. `JobActions` gains the 5 s F hold for the Restore Power job.
  - The escort gains a `held` phase, so every escort gate and lifecycle path in `main.ts` covers the hold.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat 0.21, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, §3 V4F (F1–F4), with §4–§7 where they apply. V3D §3.4 supplies the 6 m guard sight. Lines the spec marks *(controller call)* are carried as written. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4f`, stacked on `2026-12-25-pay-to-work-v4e`. Plan written at 5dba6d8.

**Builds on** (used by name):
- **V4B:**
  - Tools: `ToolId` `wireClippers` (contraband) and `repairKit`; `isContrabandTool`.
  - Jobs: `JOB_TYPES`, `jobTargetCount`, `JOB_REWARD_CENTS`, `jobTask`, `jobCompletionToast`.
  - Holds and buffs: `JobActions.updateWorkHold(dt, held, hitId)`, `WorkTarget`, `workTargetFor`; `buffEffects(state, playerId).holdRate`.
  - Vending and the jukebox: `VEND_BUY`, `VendingMachines`, `jukeboxVolume`, `sound.updateJukebox`.
- **V4C:** the 24 games and 48 slots; `arcadeTimeUpAction` and `hasStarted` apply to them unchanged.
- **V4D:**
  - Workers: `WorkerManager.requestPriorityRepair(repair: PriorityRepair)`, `cancelPriorityRepair(id)`, `priorityRepairStatus(id)`; `PriorityRepair = { id; spot: WorkerSite; seconds; onDone }`, `WorkerSite = { x; z; yaw }`.
  - Guards: `SecurityGuardManager.investigateAt(spot, count, heading?)`; `main.ts` `alertGuards(at)` and `reportCameraSighting(eye)`.
  - Witnesses: `bystanders` (`findWitness`, `hasWitness`, customers then workers).
  - Doors and areas: `AREA_SPECS`, `areaAt`, `People` with `nonSolid`.
- **V4E:**
  - `staffWingLayout.ts`: `ELECTRICAL_ROOM_BOUNDS`, `ELECTRICAL_DOOR_ID = 'electrical_door'`, `ELECTRICAL_MAIN_PANEL` and `ELECTRICAL_CAMERA_PANEL` (`WingSpot`, each with a `stand`), and `ELECTRICAL_CAMERA_MOUNT = { x: -26.65, y: 2.8, z: -26.05, yaw: -2.557, pitch: -0.471 }`.
  - `buildStaffWing(...)`. `ArcadeWorld.getStaffWingLights(): { lights; panels }`.
  - `src/sim/staffWing.ts`: `JOB_PASSES` (empty), `hasJobPass`, `canEnterLockedRoom`, `LockedRoomId`.
  - `lockedRoomAt`, `checkLockedRooms(live)` and `lockedRoomTrespass` (unchanged); `WING_HOLD_RANGE_M = 1.2`; `StaffWingActions` (the hold pattern).
  - The guard bar: `guardBarZones(stickyLevel)`, `GuardBarZone`, and the `PickpocketMinigame` guard target `{ kind: 'guard', zones }`.
  - `tvFeed`'s `alarm` input; `isAlarmActive`. Guard nodes 66 and 69 and the `electrical_room` area (follow ✓, point (-28.5, -27.5, π)).

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected. `src/outageRules.ts` imports no `three`, no rapier and no DOM.
- **Seeded runs keep their values.** No roll is added to `createInitialState` or `NEXT_SHIFT`: `power` is a plain reset. `POWER_CUT`, `CAMERA_CUT`, `POWER_RESTORED`, `CAMERAS_RESTORED` and the Restore Power job draw nothing. Job generation still draws exactly two values per job, and `restore_power` is never in its pool (`JOB_TYPES` keeps V4E's ten types). Nothing is re-recorded. These pass unchanged:
  - `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`
  - `tests/sim/jobs.test.ts` `draws exactly two values per job`
  - `tests/sim/fence.test.ts` `the fence is drawn just before the purses`
  - `tests/sim/purses.test.ts` `is drawn after every other roll`
  - Task 1's `no roll is added to createInitialState or NEXT_SHIFT` and Task 2's `the power cut posts the job with no draw, and the pool never draws it`.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map (`[Hold E]`, `[Hold F]`). Esc closes overlays without opening Pause. A hold is never an overlay, so Esc does nothing to it.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:**
  - The floor collider top stays at y = -0.05.
  - This slice adds no solid prop. The emergency panels and the 9th camera are ceiling-hung, with no collider.
  - The 9th monitor sits on the existing monitor wall. Its backing collider grows with it (Task 6).
  - Every nav-graph edge stays walkable (`InteractableManager.canWalk`), and all 25 `SCAVENGE_SPOTS` stay registered.
- **Lifecycle and GPU:**
  - The sabotage and restore holds end on completion, release, a 1.2 m walk-off, `handleShiftEnded`, `handleRestartRun` and a shakedown start.
  - The outage and the camera cut end with the shift (the sim clears them in `evaluateShift`). `OutageResponse.reset()` runs beside every `resetGuards()`.
  - A held escort ends at the bell (as an escort cut off by the bell), on a restart (silent), or when the power returns (the walk starts).
  - No per-frame canvas redraw: the `NO SIGNAL` card, the claw `OUT OF ORDER` sign and the TV card are each drawn once.
  - `LightingController.dispose` frees the panel geometry and material. `SecurityMonitors.dispose` frees the `NO SIGNAL` texture.
- **Performance:**
  - An outage changes uniforms and `visible` flags only. The scene keeps its light count and light types, and no material gets `needsUpdate`, so no shader recompiles.
  - Each toggle traverses the scene once. Nothing runs per frame for the outage beyond `OutageResponse.step`'s two boolean compares.
  - 55 fps or more with every V4 system on (Task 10's `perf-v4f.cjs`).
- **Scope:** no V2B online multiplayer. No balance change beyond the values below. This is the last V4 slice: nothing is left for a later one.
- **Browser tests (the user's hard rule):**
  - Agents do not run a browser, and do not start or stop a server, unless the user says so for that run.
  - With the go-ahead, run only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`, after `node .superpowers/sdd/check-browser-scripts.cjs` passes.
  - Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads.
  - Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

### Value table

**Power and sabotage** (`src/sim/power.ts`, `config.ts`)

| Item | Value | Task |
|---|---|---|
| State | `PowerState = { outage: false, powerCut: false, camerasDown: false, camerasCut: false }`. It is set by `createInitialState` and `NEXT_SHIFT`. `evaluateShift` (both branches) clears `outage` and `camerasDown` | 1 |
| `POWER_CUT` | Needs: a shift, no `shakedownActive`, `staff.heldTool === 'wireClippers'`, `!powerCut`. Sets `outage` and `powerCut`. Task 2 adds: appends the Restore Power job. `witnessed` → `markWanted`. At most once a shift *(controller call)* | 1, 2 |
| `CAMERA_CUT` | the same rules on `camerasCut`, setting `camerasDown`; independent of the power cut; both in one visit is fine | 1 |
| `POWER_RESTORED` / `CAMERAS_RESTORED` | shift only. Each clears its flag. `POWER_RESTORED` also removes an open `restore_power` job (Task 2) | 1, 2 |
| Dark actions | refused while `outage`: `PAY_MACHINE_ENTRY`, `CLAW_PAY_TICKETS`, `SLOTS_SPIN`, `MONEY_WHEEL_SPIN`, `SCRATCH_BUY`, `VEND_BUY`, `NPC_MACHINE_SESSION`. Live-dealer tables and the bar stay open *(controller call)*. Plinko is not listed in F3 and stays open *(plan call)* | 1 |
| Holds | cut: `SABOTAGE_HOLD_SECONDS = 3` (E, clippers in hand); restore: `RESTORE_POWER_HOLD_SECONDS = 5` (F, Repair Kit). Both × `holdRate`; both break beyond `WING_HOLD_RANGE_M` | 8 |

**The Restore Power job** (`jobs.ts`, `staffWing.ts`)

| Item | Value | Task |
|---|---|---|
| Job | `{ id: RESTORE_POWER_JOB_ID = 'restore_power', type: 'restore_power', target: 0, status: 'open', progress: 0 }`, appended to `jobs.list` by `POWER_CUT`. Not in `JOB_TYPES`; `EXTRA_JOB_TYPES = ['restore_power']`; `jobTargetCount('restore_power') = 1` | 2 |
| Pay | `JOB_REWARD_CENTS.restore_power = 50`. The saboteur may take it | 2 |
| Finish | `JOB_COMPLETE` with the Repair Kit in hand: `GatedAction` `'restore'` → `REQUIRED_TOOL.restore = 'repairKit'`, missing text `Needs the Repair Kit`. It sets `power.outage = false` at once | 2 |
| Pass | `JOB_PASSES.restore_power = 'electrical_room'`. A pass lost while inside the room lasts until the player leaves the room *(plan call: `JobPassGrace`)* | 2, 8 |
| Extra | `countedJobs(jobs)` drops `EXTRA_JOB_TYPES`. It feeds `jobsDoneCount`, `openJobCount`, the all-jobs bonus, the HUD total, `ShiftReport.jobsTotal` and the board's `jobs` rows | 2 |
| Worker first | `POWER_RESTORED` removes the open job; nothing is paid | 2 |
| Copy | board `Restore Power: take the Repair Kit to the main power panel in the electrical room (pass included) — $0.50`, shown apart as `JobBoardView.extra`; face tag `EXTRA` (`#ff5c5c`) while open, `DONE` after; toast `Power restored! +$0.50.` | 2 |

**Outage rules** (`src/outageRules.ts`, `crime.ts`)

| Item | Value | Task |
|---|---|---|
| Witness ranges | customers and workers `BYSTANDER_WITNESS_M = 8` → `OUTAGE_BYSTANDER_WITNESS_M = 3`; guards `GUARD_SIGHT_M = 16` → `OUTAGE_GUARD_SIGHT_M = 6`; cameras keep 14 m (backup power) | 3 |
| Guard sight | 6 m in an outage for every guard sight: crimes, spotting a wanted player, the catch *(plan call, from V3D §3.4)* | 3, 7 |
| Pickpocket witnesses | in an outage, security only (a guard within 6 m, or a live camera); customers and workers never *(plan call: "bystanders" are V4D's `bystanders`)*. The target still busts you in a bust zone | 3 |
| Customer zones | `OUTAGE_POCKET_ZONE_SCALE = 2` on the centre and both bands. The success span is capped at `POCKET_MAX_SUCCESS_SPAN_PERCENT = 96`, the widest span Sticky Fingers already reaches, keeping its centre:band ratio *(plan call)*. Ends: undistracted L0 `[6, 38, 62, 94, 100]`; undistracted L1 and L2 `[2, 36.909, 63.091, 98, 100]` (±0.001); distracted, any level, `[2, 26, 74, 98, 100]`. Marker speed unchanged | 3 |
| Guard bar | loot widths × 2 on top of Sticky Fingers, gaps 6: L0 `[22, 38, 44, 56, 62, 78, 100]`; L1 `[16.5, 36.5, 42.5, 57.5, 63.5, 83.5, 100]`; L2 `[11, 35, 41, 59, 65, 89, 100]` | 3 |
| Sampling | the zones are fixed when the lift starts *(plan call)* | 3 |

**Lighting** (`src/world/lighting.ts`)

| Item | Value | Task |
|---|---|---|
| Registered | every `THREE.Light` under the main scene when `ArcadeWorld` finishes building: the hemisphere, the 20 `buildLighting` PointLights, the annex, room and wing lights. The TV portrait scene's lights are not in the main scene | 4 |
| Lights off | each PointLight takes `EMERGENCY_LIGHT_COLOR = 0xff2a1f` and `EMERGENCY_LIGHT_SCALE = 0.12` × its intensity; its distance and position are kept. The emergency glow uses the light's own slot *(plan call)* | 4 |
| Hemisphere | sky `0x3a0d0d`, ground `0x0e0406`, intensity `0.3` (was `0x9cb6ff`, `0x251a3a`, 0.95) *(plan call)* | 4 |
| Neon | every `MeshBasicMaterial` colour and every `emissiveIntensity` × `OUTAGE_NEON_SCALE = 0.2`, unless `material.userData.keepLit` | 4 |
| `keepLit` | cabinet screens, TV screens, monitor screens and REC dots, camera lamps, `CabinetStatusOverlays` signs and wrenches, V4B `SOLD OUT`, `OUT OF ORDER` and `EMPTY` plates, scavenge glints, the emergency panels | 4 |
| Panels | `EMERGENCY_PANEL_SIZE = { w: 0.6, h: 0.05, d: 0.25 }`, colour `0xff3020`, one `InstancedMesh`, visible only in an outage. One panel per PointLight at (x, ceiling − 0.03, z), where the ceiling is 5.0 above a light higher than 3.8, 3.8 above a light higher than 3.2, else 3.2. Plus `EXTRA_EMERGENCY_PANELS`: wing corridor (-24.0, 3.17, -24.5) and manager's office (-23.95, 3.17, -27.5), which have no light of their own | 4 |

**Machines, screens, cameras**

| Item | Value | Task |
|---|---|---|
| Cabinets | `outOfOrder[slot] = broken[slot] \|\| outage`. Every screen shows the V3C2 card. `blockedSlots` holds all 48, so NPC players are shooed | 5 |
| Claws | `CLAW_OUTAGE_LAYOUT`: `CLAW_STATUS_LAYOUT` with `signText 'OUT OF ORDER'`, `signWidth 1.1`. The JAMMED sign hides while out; an unjam job's wrench stays | 5 |
| Press | E on a dark claw, slot machine, scratch kiosk, money wheel or Fizz-O-Matic: `playWrong`, toast `The power's out.` *(plan call)*. A dark cabinet behaves exactly like a broken one (its panel opens with a panel tool) | 5 |
| TVs | `powerOutageCard()`: kind `tech_difficulties`, title `TECHNICAL DIFFICULTIES`, lines `POWER OUTAGE`, `PLEASE STAND BY`, accent `#ff5c5c`. Order: alarm > outage > wanted > rotation *(plan call)* | 5 |
| In progress | a cabinet game ends as at time-up (`arcadeTimeUpAction`: started → recorded, start screen → refunded). The claw is forfeited as at time-up. The slots, money wheel and scratch views close as the timer-expiry block closes them | 7 |
| 9th camera | `{ id: 'camera_electrical', zone: 'electrical', ...ELECTRICAL_CAMERA_MOUNT, ceilingY: NORTH_ANNEX_HEIGHT }` (3.2). Live like the others; `SecurityCameraSpec.ceilingY` defaults to 5 | 6 |
| 9th monitor | `SECURITY_MONITOR_COUNT = 9`. `security_monitor_8` is centred above the 2 × 4 grid at (16.758, 2.45, -20.0). The backing and its collider grow to y 1.15..2.75 (centre 1.95, half 0.8) | 6 |
| Cameras down | `sees` is false even while monitored; lamps dark and still; every monitor shows one shared `NO SIGNAL` card (256 × 144, white on black, drawn once); no feed renders; REC dots dark | 6 |
| Response, power | `ELECTRICAL_SEARCH_SPOT = { x: -28.5, z: -27.5 }`: `investigateAt(spot, 1)`. A worker priority repair `POWER_REPAIR_ID = 'power'` at (-29.6, -28.2, yaw π), `OUTAGE_REPAIR_SECONDS = 30`, `onDone` → `POWER_RESTORED` | 7 |
| Response, cameras | the monitoring guard, if any, `sendMonitorTo(ELECTRICAL_SEARCH_SPOT)`. The desk closes while the cameras are down (`setSecurityDesk(null)`) and reopens after. A worker repair `CAMERA_REPAIR_ID = 'cameras'` at (-27.6, -28.2, π), 30 s, `onDone` → `CAMERAS_RESTORED` | 7 |
| Seen | `witnessed` is sampled before the cut is dispatched, so a live room camera sees its own cut. A seen cut: the sim marks wanted; `main.ts` calls `alertGuards(eye)` and `playLose` | 8 |
| Held | caught in an outage: `SECURITY_SHAKEDOWN_BEGIN` as usual, then the escort is `{ guardId, phase: 'held' }`: movement held, the guard escorting. Power back → the cabinet pick and walk as today. The bell during the hold → `forfeitEscort("Shift's over! ")` | 9 |

**Prompts** (`interactables.ts`; ✗ = not actionable; pre-shift prompts are `''`)

| Id | Prompt | Task |
|---|---|---|
| `electrical_main_panel` | Power on and not cut, with clippers: `[Hold E] Cut the Power`. Without: `Main Power Panel — Needs the Wire Clippers` ✗. Already cut, power back: `Main Power Panel — Already cut this shift` ✗. Outage, open job, Repair Kit: `[Hold F] Restore Power (Job)`. Without the kit: `Restore Power (Job) — Needs the Repair Kit` ✗ | 6 |
| `electrical_camera_panel` | Cameras up and not cut, with clippers: `[Hold E] Cut the Camera Wires`. Without: `Camera System Panel — Needs the Wire Clippers` ✗. Down: `Camera System Panel — NO SIGNAL` ✗. Back up: `Camera System Panel — Already cut this shift` ✗ | 6 |
| Cabinet in the dark | `OUT OF ORDER${recordSuffix}`, actionable as a broken cabinet (`canOpenPanel`) | 5 |
| Claw in the dark | `${clawName} — OUT OF ORDER` ✗. A jammed claw's unjam prompt is unchanged | 5 |
| Slots, kiosk, wheel, vending | `${name} — Power out` ✗. A SOLD OUT machine with a crate in hand still takes it (`[E] Restock Fizz-O-Matic (Job)`) *(plan call)* | 5 |

**Copy** (`src/outageRules.ts`) *(plan call)*

| Item | Text | Task |
|---|---|---|
| Power cut | `Lights out! You cut the power.`; seen: `Lights out... but someone saw you! Security has your description.` | 8 |
| Camera cut | `Camera wires cut. Every monitor shows NO SIGNAL.`; seen: `Camera wires cut... but someone saw you! Security has your description.` | 8 |
| Power back, cameras back | `The lights are back on.` (not after the player's own restore, which toasts the job), `The security cameras are back online.` | 7 |
| Held | appended to the shakedown toast: `Guard: "Nobody moves till the lights come back on."`; objective `HELD_IN_THE_DARK_OBJECTIVE = 'Held by Security until the power comes back'` | 9 |
| Sounds | `SoundManager.playPowerDown()` (a falling 0.8 s sawtooth) when the power goes; `playPowerUp()` (a rising 0.5 s triangle) when it returns | 7 |

## Review Focus

1. **Cutting the camera that is watching you.** The 9th camera is live (a guard is at the desk) when the player cuts the camera wires. The act is seen: the outfit is marked wanted and the guards head for the spot, even though the cut then kills that camera. The same holds for the power cut under a live room camera. (Task 8 `the room's live camera sees its own cut`.)
2. **Caught in the dark at the bell.** A player held in the dark when the shift ends gets the bell's escort toast (`Shift's over! …`) and a failed shakedown cut. A restart releases the hold silently. Either way the next shift starts lit, unheld, with both cuts unused. (Task 9 `a shakedown begun in the dark settles as a failed one at the bell`; Task 9 `a restart releases the hold`.)
3. **The extra job never counts.** The bonus pays when the four counted jobs are done, and then only once, whatever the Restore Power job does. With three done plus the restore, no bonus. The HUD reads `n/4`, and the report says 4 jobs. No seeded value moves. (Task 2 `the Restore Power job never counts toward the four or the bonus`.)
4. **Two restorers at once.** A worker finishes while the player is mid-way through the 5 s F hold, or the player finishes while the worker is on site. The power comes back once, and only the player's own restore pays. A finished worker never dispatches a second restore, and the player's hold never pays after the worker. (Task 8 `whoever finishes first restores once`; Task 7 `restored by the job: the worker's repair is cancelled`.)
5. **The pass ends while you are inside.** The Restore Power job is done, or a worker removes it, while the player stands in the electrical room without a keycard. The room's live camera must not raise an `INTRUDER ALERT` until the player has left the room. (Task 8 `a pass lost inside its room lasts until the player leaves it`.)

Also pinned by tests:
- Lights return exactly to their values after five toggles, and a material recoloured during the outage keeps its new colour (Task 4).
- An outage toggle changes no material's `version` and no light count (Task 4).
- A pickpocket in the dark asks no bystander at all (Task 3).
- Nothing fires outside a shift (Task 7).

**Last: the frame rate with every V4 system on.** The user runs `perf-v4f.cjs` (Task 10). The setup is shift 5 with the penalty tail: 30 customers, 5 guards and the tail, 3 workers, the alarm, a power outage and a camera cut. It holds 55 fps or more at the spawn, the hall, the Token Tap, the casino, the wing corridor and the security room with the feeds on. The frame that switches the outage takes under 50 ms.

---

### Task 1: Sim — power state, the two cuts and the dark machines

**Files:**
- Create: `src/sim/power.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts` (`createInitialState`, `NEXT_SHIFT`, `evaluateShift`, `dispatch`)
- Test: `tests/sim/power.test.ts` (new)

**Interfaces — Produces:**
- `types.ts`: `interface PowerState { outage: boolean; powerCut: boolean; camerasDown: boolean; camerasCut: boolean }`; `GameState.power: PowerState`; actions `{ type: 'POWER_CUT'; playerId: PlayerId; witnessed?: boolean }`, `{ type: 'CAMERA_CUT'; playerId: PlayerId; witnessed?: boolean }`, `{ type: 'POWER_RESTORED' }`, `{ type: 'CAMERAS_RESTORED' }`.
- `config.ts`: `SABOTAGE_HOLD_SECONDS = 3`, `RESTORE_POWER_HOLD_SECONDS = 5`, `OUTAGE_REPAIR_SECONDS = 30`.
- `power.ts`:
  - `createPowerState(): PowerState`
  - `isPowerOut(state: GameState): boolean`: `phase === 'shift' && power.outage`
  - `DARK_ACTIONS: ReadonlySet<Action['type']>` (value table)
  - `refusedInTheDark(state: GameState, action: Action): boolean`
  - `applyPower(state: GameState, action: PowerAction): GameState`. It returns `state` itself on any refusal.
- `dispatch`: `if (refusedInTheDark(state, action)) return state;` first, then routes the four actions to `applyPower`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('POWER_CUT needs the clippers in hand, a shift and no shakedown, and works once a shift', () => {
  // no tool, the toolkit, pre-shift, shakedownActive → same state; clippers → outage, powerCut;
  // POWER_RESTORED then POWER_CUT again → same state
});
it('CAMERA_CUT is independent of the power cut, once a shift, and both work in one visit', () => {});
it('a witnessed cut marks the outfit wanted; an unseen one does not', () => {});
it('the cuts and the restores draw nothing', () => { /* a throwing rng passed to dispatch is never called */ });
it('the dark refuses machine plays, the claw, slots, the wheel, scratch cards, sodas and NPC sessions', () => {
  // each DARK_ACTIONS action → same state object while outage
});
it('the tables, the bar and plinko stay open in the dark', () => {
  // BJ_PLACE_BET, BAR_BUY_DRINK, PLINKO_DROP each change state while outage
});
it('POWER_RESTORED and CAMERAS_RESTORED end their outage only in a shift', () => {});
it('the outage ends with the shift; NEXT_SHIFT and START_RUN start lit with both cuts unused', () => {
  // TICK_TIMER to 0 during an outage, passed and fired: outage false, camerasDown false
});
it('no roll is added to createInitialState or NEXT_SHIFT', () => {
  // counting rng: the call counts equal the ones recorded at this task's base commit (write them into the test)
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/power.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `markWanted` is the existing crime helper. The four seeded-roll tests in the Global Constraints pass with no re-record.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4F power cuts, camera cuts and dark machines`.

---

### Task 2: Sim and board — the Restore Power job

**Files:**
- Modify: `src/sim/types.ts` (`JobType`), `src/sim/config.ts` (`JOB_REWARD_CENTS`), `src/sim/jobs.ts`, `src/sim/equipment.ts` (`GatedAction`, `REQUIRED_TOOL`), `src/sim/power.ts`, `src/sim/staffWing.ts` (`JOB_PASSES`), `src/sim/report.ts` (`jobsTotal`), `src/ui/jobBoardModel.ts`, `src/ui/jobBoardFaceModel.ts`, `src/world/jobBoardFace.ts` (`TAG_COLORS`), `src/ui/jobBoardModal.ts` (the extra row), `src/stealthFlow.ts` (`jobCompletionToast`), `src/main.ts` (the HUD `jobs.total`)
- Test: `tests/sim/restorePower.test.ts` (new), `tests/sim/jobs.test.ts`, `tests/sim/staffWing.test.ts`, `tests/sim/report.test.ts`, `tests/ui/jobBoard.test.ts`, `tests/ui/jobBoardFaceModel.test.ts`

**Interfaces — Produces:**
- `JobType` gains `'restore_power'`. Every exhaustive `Record` or `switch` over `JobType` gains its row (value table); `JOB_TYPES` does not.
- `jobs.ts`:
  - `RESTORE_POWER_JOB_ID = 'restore_power'`
  - `EXTRA_JOB_TYPES: readonly JobType[] = ['restore_power']`
  - `isExtraJob(job: ShiftJob): boolean`
  - `countedJobs(jobs: ShiftJobsState): ShiftJob[]`
  - `restorePowerJob(): ShiftJob`
  - `jobsDoneCount`, `openJobCount` and `awardBonusIfComplete` read `countedJobs`.
  - `applyJob`'s `JOB_COMPLETE` on `restore_power` needs the `'restore'` gate and sets `power.outage = false`.
- `equipment.ts`: `GatedAction` gains `'restore'`; `REQUIRED_TOOL.restore = 'repairKit'`; `missingRequirement` gives `Needs the Repair Kit`.
- `power.ts`: `POWER_CUT` appends `restorePowerJob()`. `POWER_RESTORED` removes an open `restore_power` job.
- `staffWing.ts`: `JOB_PASSES = { restore_power: 'electrical_room' }`.
- `jobBoardModel.ts`: `JobBoardView.extra: { label: string; status: JobStatus } | null`, while `JobBoardView.jobs` holds the counted jobs only.
- `jobBoardFaceModel.ts`: `JobBoardFaceTag` gains `'EXTRA'`; the extra line comes last, tagged `EXTRA` while open and `DONE` after.
- `ShiftReport.jobsTotal` is `countedJobs(state.jobs).length`. `main.ts` passes `total: countedJobs(state.jobs).length` to the HUD.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the power cut posts the job with no draw, and the pool never draws it', () => {
  // POWER_CUT with a throwing rng: jobs.list gains { id 'restore_power', type 'restore_power', status 'open' };
  // 2000 seeds × generateShiftJobs: no restore_power; JOB_TYPES has V4E's ten and not restore_power
});
it('restoring needs the Repair Kit and turns the power on at once, paying 50¢', () => {
  // JOB_COMPLETE restore_power with the toolkit → same state; with repairKit → done, outage false, +50 cents
});
it('the saboteur may take it', () => { /* the player who cut completes it */ });
it('the Restore Power job never counts toward the four or the bonus', () => {
  // four done then restore done: one bonus; three done plus restore done: no bonus;
  // jobsDoneCount 4 (and 3); openJobCount ignores it; report jobsTotal 4
});
it('the job is an electrical room pass while open, and only for that room', () => {
  // hasJobPass and canEnterLockedRoom: electrical_room true, manager_office and security_room false; done → false
});
it('a worker\'s repair removes the job and pays nothing', () => {});
it('a Restore Power job open at the bell costs nothing and is gone next shift', () => {});
it('the board lists it apart, as EXTRA, after the four', () => {
  // buildJobBoardView: jobs length 4, extra.label 'Restore Power: take the Repair Kit to the main power panel in the
  // electrical room (pass included) — $0.50'; face lines: 5th tagged EXTRA; after done DONE; toast 'Power restored! +$0.50.'
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/restorePower.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The board modal shows the extra row under the four, styled like them. `tests/sim/jobs.test.ts` `draws exactly two values per job` passes unchanged.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4F the Restore Power extra job`.

---

### Task 3: Outage witness and pickpocket rules

**Files:**
- Create: `src/outageRules.ts`
- Modify: `src/sim/config.ts`, `src/sim/crime.ts` (`pickpocketZones`, `guardBarZones`), `src/minigames/pickpocket.ts` (`zoneScale` option), `src/world/npcs.ts` (`findWitness`, `hasWitness`), `src/world/workers.ts` (the same), `src/world/bystanders.ts`, `src/world/securityGuards.ts` (`GUARD_SIGHT_RANGE_M`, `setSightRange`, `hasLineOfSight`, `update`), `src/main.ts` (`securitySees`, `findCustomerWitness`, `settlePickpocket`, `settleGuardPickpocket`, `startPickpocket`, `startGuardPickpocket`)
- Test: `tests/ui/outageRules.test.ts` (new), `tests/sim/guardBar.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`, `tests/world/npcs.test.ts`, `tests/world/workers.test.ts`, `tests/world/securityGuards.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`

**Interfaces — Produces:**
- `config.ts`: `BYSTANDER_WITNESS_M = 8`, `OUTAGE_BYSTANDER_WITNESS_M = 3`, `GUARD_SIGHT_M = 16`, `OUTAGE_GUARD_SIGHT_M = 6`, `OUTAGE_POCKET_ZONE_SCALE = 2`, `POCKET_MAX_SUCCESS_SPAN_PERCENT = 96`.
- `outageRules.ts`:
  - `witnessRanges(outage: boolean): { bystanderM: number; guardM: number }`
  - `guardSightRange(outage: boolean, range?: number): number`: `min(range ?? GUARD_SIGHT_M, outage ? OUTAGE_GUARD_SIGHT_M : Infinity)`
  - `pickpocketWitnessed(i: { outage: boolean; bystanders: () => boolean; security: () => boolean }): boolean`. In an outage `bystanders` is never called.
  - `pocketZoneScale(outage: boolean): number`
- `crime.ts`:
  - `pickpocketZones(distracted: boolean, stickyFingersLevel: number, zoneScale = 1)`. The scale multiplies the centre and bands; a success span above 96 is scaled down to 96 (value-table ends).
  - `guardBarZones(stickyLevel: number, zoneScale = 1)`. The scale multiplies the loot widths; the gaps stay 6.
- `PickpocketMinigame` options gain `zoneScale?: number` (default 1), used for customer targets. A guard target's zones arrive already scaled.
- `findWitness(eye, world, excludeId?, rangeM = BYSTANDER_WITNESS_M)` and `hasWitness(...)` on `Bystanders` and `WorkerManager`. `NpcManager` takes `rangeM` after its `filter`.
- `SecurityGuardManager`:
  - `GUARD_SIGHT_RANGE_M = GUARD_SIGHT_M` (exported)
  - `setSightRange(m: number): void` (default 16). `update`'s spotting and catch use it, as does `hasLineOfSight(eye, range = this.sightRange)`.
  - `reset` keeps the range; `OutageResponse` owns it (Task 7).
- `main.ts`:
  - `securitySees(eye, range?)` asks guards with `guardSightRange(isPowerOut(state), range)`; cameras are unchanged.
  - `findCustomerWitness(eye)` and every `bystanders.hasWitness` call pass `witnessRanges(...).bystanderM`.
  - Both pickpocket settles use `pickpocketWitnessed`.
  - `startPickpocket` passes `zoneScale: pocketZoneScale(isPowerOut(state))`, and `startGuardPickpocket` passes `guardBarZones(level, pocketZoneScale(...))`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('witnessRanges: 8 and 16 with the power on, 3 and 6 in an outage', () => {});
it('guardSightRange keeps a smaller asked range and caps at 6 in an outage', () => {
  // (false, 8) → 8; (true, 8) → 6; (true) → 6; (false) → 16
});
it('a pickpocket in the dark asks no bystander; security still counts', () => {
  // outage: bystanders spy never called; security true → true; power on: either → true
});
it('customer zones double in an outage, the success span capped at 96', () => {
  // the value-table ends at L0/L1/L2, distracted and not; marker speed unchanged
});
it('the guard bar\'s loot zones double in an outage', () => { /* the value-table ends */ });
it('a customer 5 m away witnesses with the power on but not in the dark; at 2.5 m she does', () => {
  // NpcManager.findWitness with rangeM 8 and 3; the same for a worker through bystanders
});
it('in the dark a guard spots a wanted player at 5 m but not at 8 m, and catches only within sight', async () => {
  // setSightRange(6); a guard facing the player at 8 m stays patrolling; at 5 m pursues
});
it('zoneScale doubles a customer lift\'s zones; a guard\'s zones come as given', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/outageRules.test.ts tests/sim/guardBar.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The 16 literals in `SecurityGuardManager.update` become `this.sightRange`. Every existing witness, guard and pickpocket test passes unchanged, because every default keeps today's values.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4F short-range witnesses and wider pocket zones in the dark`.

---

### Task 4: World — the lighting controller and emergency panels

**Files:**
- Create: `src/world/lighting.ts`
- Modify: `src/world/scene.ts` (construct after `populate`; `setPowerOut`, `getLighting`; `dispose`); the `keepLit` tags:
  - `src/world/assets.ts`: the cabinet screen material
  - `src/world/arcadeTvs.ts`: `screenMaterial`
  - `src/world/securityRoom.ts`: the monitor screens
  - `src/world/securityCameras.ts`: the lamp and REC dot materials
  - `src/world/cabinetStatus.ts`: the sign and wrench materials
  - `src/world/vendingMachines.ts`: the `SOLD OUT` card
  - `src/world/jobProps.ts`: the `OUT OF ORDER` and `EMPTY` plates
  - `src/world/tokenTapLounge.ts`: the jukebox plate
  - `src/world/scavengeProps.ts`: `glintMaterial`
- Test: `tests/world/lighting.test.ts` (new)

**Interfaces — Produces:**
- `lighting.ts`:
  - the Lighting constants in the value table, `EXTRA_EMERGENCY_PANELS`, and `keepLit(material: THREE.Material): void` (sets `userData.keepLit = true`)
  - `emergencyCeilingY(lightY: number): number`
  - `class LightingController`:
    - `constructor(scene: THREE.Scene)`. It registers every `THREE.Light` under `scene` with its colour, ground colour and intensity, and builds the panel `InstancedMesh` (hidden).
    - `readonly lights: readonly THREE.Light[]`, `readonly panels: THREE.InstancedMesh`
    - `setPowerOut(out: boolean): void`. It is a no-op when unchanged.
      - Out: light values switch, then one traversal dims each unique non-`keepLit` material and records its original and dimmed values.
      - On: each recorded value is restored only where the material still holds the dimmed value.
    - `isPowerOut(): boolean`, `dispose(): void`
- `ArcadeWorld`: `setPowerOut(out: boolean): void` (the lighting part; Task 5 adds the claw signs), `getLighting(): LightingController`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('registers every light in the built arcade, the staff wing\'s included, and no TV portrait light', async () => {
  // count of THREE.Light under the scene === controller.lights.length; getStaffWingLights().lights ⊂ lights
});
it('power out: every PointLight turns emergency red at 12%, the hemisphere dim red; power on restores exactly', async () => {
  // five out/on cycles: every colour, ground colour and intensity equals its original, no drift
});
it('neon and emissive dim to 20%; keepLit materials do not', async () => {
  // a spine neon MeshBasicMaterial: colour × 0.2; a cabinet accent emissiveIntensity × 0.2;
  // a cabinet screen, a monitor screen, a camera lamp and a status sign: unchanged; staff wing panels dimmed
});
it('emergency panels: one over each PointLight plus the corridor and the office, visible only in an outage', async () => {
  // instance count = PointLights + 2; each panel at its light's x, z and emergencyCeilingY(y) − 0.03;
  // every AREA_SPECS area holds at least one panel; panels.visible false → true → false
});
it('an outage recompiles nothing and traverses once per change', async () => {
  // every material.version and the light count unchanged across a toggle; scene.traverse spied: 1 on out,
  // 0 on a repeated setPowerOut(true)
});
it('a material changed while dark keeps its new value when the power returns', () => {
  // dim, then set a dimmed material's colour to 0x00ff00; setPowerOut(false) leaves 0x00ff00
});
it('dispose frees the panel geometry and material once', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/lighting.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `ArcadeWorld` builds the controller as the constructor's last step, after the V4E wing is in the scene.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4F lighting controller with emergency panels`.

---

### Task 5: World — dark machines, prompts and TVs

**Files:**
- Modify: `src/world/cabinetStatus.ts` (`CabinetStatusView.outOfOrder`, `CabinetStatus.clawsOut`, `CLAW_OUTAGE_LAYOUT`, the selector), `src/world/scene.ts` (`setCabinetStatus`, `setClawStatus`, the claw outage overlay), `src/world/interactables.ts` (dark prompts), `src/world/tvContent.ts` (`powerOutageCard`, `tvFeed`), `src/main.ts` (the dark press, `setClawStatus` and `tvFeed` inputs)
- Test: `tests/world/outageMachines.test.ts` (new), `tests/world/cabinetStatus.test.ts`, `tests/world/tvContent.test.ts`, `tests/world/interactables.test.ts`

**Interfaces — Produces:**
- `cabinetStatus.ts`:
  - `CabinetStatusView.outOfOrder: readonly boolean[]`: `cabinets.broken` itself while the power is on, an all-true array while out.
  - `CabinetStatus.clawsOut: boolean`
  - The selector re-derives when `state.power` changes, too. `blockedSlots` holds every slot while out.
  - `CLAW_OUTAGE_LAYOUT`
- `ArcadeWorld`:
  - `setCabinetStatus` swaps screens on `outOfOrder`, not `broken`.
  - `setClawStatus(jammed, jobTargets, powerOut = false)`. While out, the JAMMED signs hide and a second `CabinetStatusOverlays(CLAW_MACHINE_PLACEMENTS.length, CLAW_OUTAGE_LAYOUT)` shows `OUT OF ORDER` on each claw.
- `interactables.ts`: the dark prompts in the Prompts table, read from `state.power.outage`.
- `tvContent.ts`: `powerOutageCard(): TvCard`; `tvFeed`'s context gains `outage?: boolean`, ordered as in the value table.
- `main.ts`:
  - E on a dark claw, slot machine, scratch kiosk, money wheel or vending machine (not a crate restock): `sound.playWrong()` and the toast `The power's out.`
  - `playCabinet` treats a dark slot as broken.
  - `tvFeed(..., { ..., outage: isPowerOut(state) })`

- [ ] **Step 1: Write the failing tests.**

```ts
it('every cabinet screen shows the OUT OF ORDER card in an outage and its own screen after', async () => {
  // a broken slot stays on the card after the power returns; attract updaters stop while out and resume after
});
it('NPC players leave the cabinets in an outage', () => { /* blockedSlots.size 48; NpcManager.setBlockedSlots shoos */ });
it('claws show OUT OF ORDER, the JAMMED sign hides, and an unjam job\'s wrench stays', async () => {});
it('prompts in the dark', () => {
  // the Prompts-table rows for cabinets (broken and not), claws (jammed and not), slots, kiosk, wheel, vending,
  // a SOLD OUT machine with a crate; blackjack and the bar unchanged
});
it('TVs show TECHNICAL DIFFICULTIES in an outage; INTRUDER ALERT wins; the wanted poster waits', () => {
  // tvFeed with outage: every card is powerOutageCard; with alarm too: INTRUDER ALERT; wanted + outage: outage
});
it('the dark card and sign are drawn once', async () => { /* 60 updates while out: no canvas redraw */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/world/outageMachines.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The claw outage sign material is `keepLit`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4F dark machines and TECHNICAL DIFFICULTIES`.

---

### Task 6: World — the electrical room's panels, the 9th camera and dead cameras

**Files:**
- Modify: `src/world/securityCameras.ts` (`SecurityCameraSpec.zone`, `ceilingY`, the 9th spec, `setDown`, `SecurityMonitors.setNoSignal`), `src/world/securityRoom.ts` (`SECURITY_MONITOR_COUNT`, the 9th screen and backing), `src/world/staffWing.ts` (register the panels), `src/world/interactables.ts` (ids and prompts), `src/world/scene.ts` (`setCamerasDown`), `src/world/securityGuards.ts` (`sendMonitorTo`)
- Test: `tests/world/electricalRoom.test.ts` (new), `tests/world/securityCameras.test.ts`, `tests/world/securityRoom.test.ts`, `tests/world/securityGuards.test.ts`

**Interfaces — Produces:**
- `securityCameras.ts`:
  - `SecurityCameraSpec.zone` gains `'electrical'`, and `ceilingY?: number` (default 5) sets the drop rod.
  - `SECURITY_CAMERAS[8]` is the value-table spec.
  - `SecurityCameras.setDown(down: boolean): void`, `isDown(): boolean`. While down, `sees` is false and the lamps are dark and still. `setLive` keeps tracking the desk.
  - `SecurityMonitors.setNoSignal(on: boolean): void`. It swaps every screen's `map` to one shared `NO SIGNAL` `CanvasTexture`, or back to its feed, with `needsUpdate` on the swap only. While on, `update` renders nothing and the REC dots stay dark.
- `ArcadeWorld.setCamerasDown(down: boolean): void`. `securityCamerasSee` is false while down.
- `InteractableId` gains `'electrical_main_panel' | 'electrical_camera_panel'`. `buildStaffWing` registers V4E's two panel meshes under them; the `WingSpot` ids take the same strings. Their prompts are in the Prompts table.
- `SecurityGuardManager.sendMonitorTo(spot: WaypointXZ): string | null`. The `monitoring` guard leaves through the visit abort and follows `investigateAt`'s goal rule to `spot`. It returns his id, or null when nobody is monitoring.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the 9th camera hangs at the electrical mount, its rod up to the 3.2 m ceiling, live like the others', async () => {});
it('it sees both panel stands and nothing outside the electrical room', async () => {
  // eyes at both stands (y 1.65): sees; the corridor, office and door front with the door shut: not
});
it('a 9th monitor shows the electrical feed; feeds still render one per frame in turn', async () => {
  // security_monitor_8 at (16.758, 2.45, -20.0); its backing collider spans y 1.15..2.75
});
it('cameras down: blind even while monitored, lamps dark and still, every monitor NO SIGNAL, no feed', async () => {
  // setLive(true) + setDown(true): sees false; 60 updates: lamp never lit, renderer.render not called,
  // the NO SIGNAL canvas drawn once; setDown(false): feeds and flashing return
});
it('both panels are aimable from their stands and registered', async () => {});
it('panel prompts follow the power, the cuts, the tool in hand and the job', () => { /* the Prompts-table rows */ });
it('sendMonitorTo stands the monitoring guard up and sends him to search the electrical room', async () => {
  // he opens electrical_door, reaches the room's search point; null when nobody monitors
});
it('dispose frees the NO SIGNAL texture once', () => {});
```

In `tests/world/securityCameras.test.ts`:
- `has 8 cameras in the agreed zones` becomes `has 9 cameras in the agreed zones`; the 9th is `electrical`.
- The private-area tests (`no camera sees into …` and `no feed shows a private area`) exempt `camera_electrical` inside `ELECTRICAL_ROOM_BOUNDS` only.

- [ ] **Step 2: Run** `npx vitest run tests/world/electricalRoom.test.ts tests/world/securityCameras.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The 9th camera's feed uses the same `createFeedCamera`. Its private-area check is its own test above.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4F electrical room panels, a 9th camera and NO SIGNAL`.

---

### Task 7: Play — the outage response

**Files:**
- Create: `src/outageResponse.ts`
- Modify: `src/audio/sfx.ts` (`playPowerDown`, `playPowerUp`), `src/main.ts` (create it; `step` each frame; `reset` beside every `resetGuards()`; `endArcadePlayAsTimeUp()` taken from the timer-expiry block; closing the dark views)
- Test: `tests/ui/outageResponse.test.ts` (new), `tests/audio/sfx.test.ts`

**Interfaces:**
- **Consumes:**
  - Task 1: `isPowerOut`, `POWER_RESTORED`, `CAMERAS_RESTORED`.
  - Task 3: `setSightRange`.
  - Tasks 4–6: `setPowerOut`, `setCamerasDown`, `sendMonitorTo`.
  - V4D: `investigateAt`, `requestPriorityRepair`, `cancelPriorityRepair`.
- **Produces:**
  - `outageResponse.ts`:
    - `POWER_REPAIR_ID = 'power'`, `CAMERA_REPAIR_ID = 'cameras'`, `ELECTRICAL_SEARCH_SPOT`
    - `interface OutageResponseDeps`:

      ```ts
      interface OutageResponseDeps {
        world: { setPowerOut(out: boolean): void; setCamerasDown(down: boolean): void };
        guards(): Pick<SecurityGuardManager, 'investigateAt' | 'sendMonitorTo' | 'setSecurityDesk' | 'setSightRange'> | null;
        workers(): Pick<WorkerManager, 'requestPriorityRepair' | 'cancelPriorityRepair'> | null;
        desk: SecurityDesk;
        dispatch(action: Action): void;
        sound: { playPowerDown(): void; playPowerUp(): void };
        toast(text: string): void;
        powerOut(): void;
        powerBack(byJob: boolean): void;
      }
      ```

    - `class OutageResponse`:
      - `constructor(deps: OutageResponseDeps)`
      - `step(state: GameState): void`: compares `isPowerOut(state)` and `phase === 'shift' && power.camerasDown` with the last frame, and fires each edge once:
        - power out: `setPowerOut(true)`, `setSightRange(6)`, `investigateAt(ELECTRICAL_SEARCH_SPOT, 1)`, the `power` repair, `playPowerDown`, `powerOut()`
        - power back: `setPowerOut(false)`, `setSightRange(16)`, `cancelPriorityRepair('power')`, `playPowerUp`. Without the job, the toast `The lights are back on.` Then `powerBack(byJob)`.
        - cameras down: `setCamerasDown(true)`, `sendMonitorTo`, `setSecurityDesk(null)`, the `cameras` repair
        - cameras back: `setCamerasDown(false)`, `setSecurityDesk(desk)`, `cancelPriorityRepair('cameras')`, the toast
        - `byJob` is true when the `restore_power` job is `done` in this state.
      - `reset(): void`: lights on, cameras up, range 16, desk set, both repairs cancelled, last state forgotten. It fires no toast or sound.
  - `main.ts`:
    - `endArcadePlayAsTimeUp(): void` is the timer-expiry block's arcade part (`hasStarted`, `forceEnd`, `arcadeTimeUpAction`). The timer block now calls it.
    - `powerOut` calls it, forfeits a `claw_machine` stealth, and closes `slots`, `money_wheel` and `scratch_off` the way the timer block does. The player is back to walking.
    - `outage.step(state)` runs each frame after the workers update and before the render.

- [ ] **Step 1: Write the failing tests.**

```ts
it('power out: lights off, guards see 6 m, the nearest guard investigates, a worker is asked for 30 s, once', () => {
  // stub deps; step(cut state) twice: each call exactly once; the repair spot (-29.6, -28.2, π), seconds 30
});
it('the worker\'s onDone dispatches POWER_RESTORED; the next step brings the lights back and calls powerBack once', () => {});
it('restored by the job: the worker\'s repair is cancelled and no lights-back toast shows', () => {
  // byJob true; cancelPriorityRepair('power') once
});
it('cameras down: the monitor is sent, the desk closes, a worker is asked; cameras up: the desk reopens', () => {});
it('reset at the shift end, restart and next shift: lights on, cameras up, repairs cancelled, no edge fires again', () => {});
it('nothing fires outside a shift', () => { /* a report-phase state with outage true: no call */ });
it('playPowerDown and playPowerUp schedule their tones', () => { /* sfx.test mock AudioContext */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/outageResponse.test.ts tests/audio/sfx.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `handleShiftEnded` calls `outage.reset()` after `forfeitEscort()`; `handleRestartRun` and `handleNextShift` beside `resetGuards()`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4F the arcade responds to an outage and a camera cut`.

---

### Task 8: Play — cutting and restoring at the panels

**Files:**
- Create: `src/sabotageActions.ts`
- Modify: `src/outageRules.ts` (copy, `JobPassGrace`), `src/jobActions.ts` (`updateWorkHold`, `startWork`), `src/cabinetActions.ts` (`WorkTarget`, `workTargetFor`), `src/main.ts` (E routing, the tick, lifecycle, `witnessed`, `alertGuards` on a seen cut, `checkLockedRooms`' pass input, HUD `holdProgress`)
- Test: `tests/ui/sabotageActions.test.ts` (new), `tests/ui/jobActions.test.ts`, `tests/ui/outageRules.test.ts`

**Interfaces:**
- **Consumes:** `POWER_CUT`, `CAMERA_CUT`, `SABOTAGE_HOLD_SECONDS` (Task 1); `RESTORE_POWER_JOB_ID`, the `'restore'` gate (Task 2); the panel ids (Task 6); `WING_HOLD_RANGE_M`, `hasJobPass`, `lockedRoomAt` (V4E); `buffEffects().holdRate` (V4B).
- **Produces:**
  - `sabotageActions.ts`:
    - `type SabotageId = 'electrical_main_panel' | 'electrical_camera_panel'`
    - `class SabotageActions`:
      - `constructor(deps: { getState(): GameState; dispatch(a: Action): void; witnessed(): boolean; onSeen(): void; toast(t: string): void; sound: { playUiClick(): void; playWrong(): void } })`
      - `start(id: SabotageId, stand: XZ): boolean`. Without the clippers in hand, or once that cut is spent, it plays `playWrong`, toasts the prompt's reason and returns false.
      - `update(dt: number, player: XZ, holding: boolean): void`: the caller passes `dt × holdRate`
      - `cancel(): void`, `get active(): SabotageId | null`, `get progress(): number`
    - Completion runs `witnessed()` first, then dispatches `POWER_CUT` or `CAMERA_CUT` with it, then toasts the value-table line. `onSeen()` runs only when witnessed and the state changed.
  - `outageRules.ts`:
    - the Copy constants
    - `class JobPassGrace { step(room: LockedRoomId | null, hasPass: boolean): boolean; reset(): void }`. It is true while `hasPass`, or while the player is still in the room where he last held a pass.
  - `cabinetActions.ts`: `WorkTarget` gains `{ kind: 'restore_power'; jobId: string }`. `workTargetFor('electrical_main_panel')` returns it while the job is open.
  - `JobActions.updateWorkHold`: a fourth `HoldToAct(RESTORE_POWER_HOLD_SECONDS)` with the Repair Kit on that target dispatches `JOB_COMPLETE`. A target that stops resolving (the job removed) resets the hold.
  - `main.ts`:
    - The E keydown on a panel id starts `sabotage.start(id, ELECTRICAL_*_PANEL.stand)`.
    - The tick runs `sabotage.update(dt * effects.holdRate, playerXZ, eKeyHeld && mode === 'walking' && !escort)`.
    - `witnessed` is `securitySees(eye) || bystanders.hasWitness(eye, world, undefined, witnessRanges(isPowerOut(state)).bystanderM)`.
    - `onSeen` calls `alertGuards(eye)` and `sound.playLose(0.15)`.
    - `sabotage.cancel()` runs beside `jobActions.cancel()` at the shift end, a restart and a shakedown start.
    - `checkLockedRooms` passes `hasPass: passGrace.step(room, hasJobPass(state, LOCAL_PLAYER_ID, room))` when `room` is set. `passGrace.reset()` runs beside `resetGuards()`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a 3 s E hold with the clippers cuts the power once', () => {
  // 2.9 s: nothing; 3.0 s: POWER_CUT once; holding on: no second dispatch
});
it('without the clippers, or once that cut is spent, it refuses with the reason and starts no hold', () => {});
it('letting go, walking 1.2 m off, or cancel() cuts nothing', () => {});
it('the room\'s live camera sees its own cut', () => {
  // call order: witnessed() before dispatch; real ArcadeWorld: cameras live, player at the camera panel stand:
  // witnessed true, CAMERA_CUT { witnessed: true }, then cameras down; onSeen once; the outfit wanted
});
it('an unseen cut calls no onSeen', () => {});
it('holdRate 1.25 finishes a cut at 2.4 s', () => {});
it('the hold ends at the shift end, restart and a shakedown start', () => {});
it('Restore Power: hold F 5 s with the Repair Kit at the main panel restores the power and pays 50¢', () => {});
it('without the kit: playLose and "Needs the Repair Kit"', () => {});
it('whoever finishes first restores once', () => {
  // at 3 s into the F hold, POWER_RESTORED: the hold resets, no JOB_COMPLETE, no pay;
  // the player first: JOB_COMPLETE once, then OutageResponse cancels the worker (Task 7)
});
it('a pass lost inside its room lasts until the player leaves it; it never starts outside', () => {
  // electrical_room + pass → true; pass false still inside → true; corridor → false; back in, no pass → false
});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/sabotageActions.test.ts tests/ui/jobActions.test.ts tests/ui/outageRules.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `lockedRoomTrespass` and `lockedDoorAlarm` are unchanged.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(play): V4F cut the power or the cameras, and restore the power`.

---

### Task 9: Play — caught in the dark

**Files:**
- Modify: `src/world/scene.ts` (`setMovementHeld`), `src/outageRules.ts` (`escortStartPhase`, the held copy), `src/main.ts` (`escort` phase `held`, `startShakedown` split into the catch and `beginEscortWalk(guardId)`, `releaseHeldEscort`, `resolveEscort`, the objective, `powerBack`)
- Test: `tests/ui/outageRules.test.ts`, `tests/world/world.test.ts`, `tests/sim/power.test.ts`

**Interfaces:**
- **Consumes:** `OutageResponse` `powerBack` (Task 7); `isPowerOut` (Task 1).
- **Produces:**
  - `ArcadeWorld.setMovementHeld(held: boolean): void`. While held, `updateMovement` ignores the move and jump keys, and gravity still applies. Looking around works. `getPlayerMoveSample()` is null.
  - `outageRules.ts`: `escortStartPhase(outage: boolean): 'held' | 'walking'`, `HELD_IN_THE_DARK_OBJECTIVE`, `HELD_IN_THE_DARK_TOAST`.
  - `main.ts`:
    - `escort` becomes `{ guardId: string; phase: 'held' } | { guardId; slotId; slotIndex; machineId; target; elapsed; phase: 'walking' | 'playing' } | null`. Every `escort.slotId` reader narrows on the phase; the escort cabinet is `null` while held.
    - `startShakedown`: after the begin and the confiscation toast, in an outage it calls `guards.beginEscort(guardId)`, sets the held escort and `setMovementHeld(true)`, and appends `HELD_IN_THE_DARK_TOAST`. Otherwise it calls `beginEscortWalk(guardId)`, today's cabinet pick and walk, including the no-cabinet fail.
    - `releaseHeldEscort()`: a held escort releases the movement and calls `beginEscortWalk`. `powerBack` calls it.
    - `resolveEscort` releases the movement. A held escort settles with `slotIndex -1`, a failed resolve.
    - While held, `escortObjective = { text: HELD_IN_THE_DARK_OBJECTIVE, bearingRad: null }`. The walk's flee and timeout checks run only in `walking`.
    - `handleRestartRun` and `handleNextShift` also call `world.setMovementHeld(false)`.

Rules:
- The bell during a hold reaches it through the timer-expiry `forfeitEscort("Shift's over! ")`, exactly like a walking escort.
- A restart goes through `forfeitEscort()`, silent.
- Every existing escort gate holds while held: no pickpocketing, no outfit change, other targets muted, the TV poster, `nonSolid` for the escort guard.

- [ ] **Step 1: Write the failing tests.**

```ts
it('escortStartPhase: held in an outage, walking otherwise', () => {});
it('setMovementHeld stops walking and jumping but not looking; releasing restores both', async () => {
  // held: 30 frames of forward input move the player < 0.01 m; yaw still follows the mouse; unheld: moves again
});
it('a shakedown begun in the dark settles as a failed one at the bell, and the next shift starts lit', () => {
  // POWER_CUT, SECURITY_SHAKEDOWN_BEGIN, then SECURITY_SHAKEDOWN_RESOLVE (slotIndex -1, forfeited) as forfeitEscort
  // sends it: the fail cut; TICK_TIMER to 0 → report; NEXT_SHIFT: outage false, powerCut false
});
it('a restart releases the hold', () => { /* START_RUN after a dark BEGIN: shakedownActive false, power reset */ });
it('the held objective reads "Held by Security until the power comes back"', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/outageRules.test.ts tests/world/world.test.ts tests/sim/power.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The main-level flow (hold, release into the walk, the bell during the hold) is checked by Task 10's smoke section G.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(play): V4F a player caught in the dark is held until the lights return`.

---

### Task 10: Browser smoke, screenshot and frame-rate scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4f/smoke-v4f.cjs`, `shots-v4f.cjs`, `perf-v4f.cjs`

- [ ] **Step 1: Write `smoke-v4f.cjs`**, based on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`.
  - Keep its header: the headless launch, the pointer-lock init script between `newPage` and `goto`, and the `window.qa` rewrite. Add `get workers(){return workers}` and `get outage(){return outage}` to `qa`.
  - Lettered sections that each run alone, staging a keycard, the clippers and the Repair Kit through `qa`:
    - **A:** in the electrical room, `[Hold E] Cut the Power` for 3 s.
      - The lights turn red and the panels show, with neon at 20 %.
      - The TVs read `TECHNICAL DIFFICULTIES`. Cabinets show the card and refuse play.
      - The claw shows `OUT OF ORDER`, and a Fizz-O-Matic reads `Power out`.
      - Blackjack and the bar still open.
    - **B:** the board lists the Restore Power job as `EXTRA` and the HUD still reads `n/4`. Hold F 5 s with the Repair Kit: the lights return and the player gets +$0.50.
    - **C:** a worker walks to the electrical room and repairs for 30 s; the lights return and the job leaves the board. A guard searches the room.
    - **D:** a dark pickpocket shows the wider zones. A customer 4 m in front does not witness; a guard 5 m away does.
    - **E:** a tamper in the dark: a customer at 2.5 m witnesses, one at 4 m does not; a guard at 5 m does, one at 8 m does not.
    - **F:** camera cut. All 9 lamps are dark, every monitor reads `NO SIGNAL`, the monitoring guard leaves the desk, and a worker restores the cameras in 30 s. A cut under the live room camera marks the outfit wanted.
    - **G:** caught in the dark.
      - The player is held, with the objective line showing. Power back starts the escort walk.
      - Rerun with the clock near 0: the bell gives `Shift's over!` and the fail cut.
    - **H:** each cut works once a shift; both cuts in one visit; both reset next shift.
    - **I:** Esc never opens Pause during any hold.
- [ ] **Step 2: Write `shots-v4f.cjs`** (1280×720) in the dark: the lobby, hall, casino, West restroom, wing corridor and electrical room. Also take a TECHNICAL DIFFICULTIES TV, an OUT OF ORDER cabinet row and claw, the NO SIGNAL monitor wall and the 9th camera.
- [ ] **Step 3: Write `perf-v4f.cjs`**, based on `perf-v3c2.cjs`, with every V4 system on.
  - Setup: shift 5 with the penalty tail, 30 customers, 5 guards and the tail, 3 workers, the alarm active, then a power cut and a camera cut.
  - Sample 10 s each at the spawn, the hall, the Token Tap, the casino, the wing corridor, and the security room with the cameras up and feeds on (before the camera cut).
  - Record the longest frame around each outage toggle.
  - Fail under 55 fps, or on a toggle frame of 50 ms or more.
- [ ] **Step 4: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them. The user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Order.**
  - Sim first (1–2), so every later task reads finished rules.
  - The rules (3) come before the world, because `SecurityGuardManager.setSightRange` is consumed in Task 7.
  - World tasks 4–6 each own one visible part.
  - Task 7 reacts to `state.power` before Task 8 lets the player change it, so no commit leaves a cut without its blackout.
  - Task 9 last, because it needs Task 7's `powerBack`.
- **Spec coverage.**
  - F1 → Task 6 (the room's panels and camera; V4E built the room).
  - F2 → Tasks 1, 8.
  - F3:
    - lights → Task 4
    - machines and TVs → Tasks 1, 5, 7
    - pickpocketing and witnesses → Task 3
    - caught in the dark → Task 9
    - cameras on backup → Tasks 3, 6
    - the response → Task 7
    - the Restore Power job → Tasks 2, 8
  - F4 → Tasks 1, 6, 7, 8.
  - §4 TVs → Task 5. §7 "outage rules", "the dark-catch hold", "camera sabotage" and "lights off and on" → Tasks 1–9.
- **Why reuse the light slots.** Today's lights are untracked, and adding emergency lights would change the scene's light count. In three.js that recompiles every lit material on the frame the power goes, a visible hitch. Turning each light red in place keeps the count, so the blackout costs only uniform writes. The red panels are one hidden `InstancedMesh`.
- **Plan calls worth the user's eye:**
  - the 96 % cap on dark customer zones
  - guards seeing only 6 m for everything in the dark (V3D's rule)
  - security, not bystanders, still seeing a dark pickpocket
  - plinko staying open
  - TV order (alarm, outage, wanted)
  - the pass grace inside the electrical room
  - the desk closing while the cameras are down
- No other merges or splits.
