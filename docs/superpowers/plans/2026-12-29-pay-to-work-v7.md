# Pay to Work V7: Downstairs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the building a real basement with several ways in and out, move electrical, storage and the vault down there, and let the player hide in big crates.

**Architecture:** Floors are stacked for real. One pure module knows the floors, the stairs and the height of the ground at any point; a position carries its floor, and distances, sight, crowd, routes and rooms all ask that module. The world is built floor by floor into groups, and only the floors in view are drawn and lit. Rooms keep their rules and move by data.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Web Audio, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-pay-to-work-v7-design.md`

**Branch:** `2026-12-29-pay-to-work-v7`

**Progress and what is left:** `docs/superpowers/handoff/HANDOVER.md`. Read it before going on with this plan; it says which tasks are done and overrides this file where they differ.

## Global Constraints

- `src/sim/` stays pure and seeded: no `three`, rapier, DOM or `localStorage`, and no import from `src/world/` or `src/ui/`.
- Existing seeded rolls don't change, except where a new job type joins the board (Task 12). The protected tests `leaves the existing seeded rolls unchanged` and `draws exactly two values per job` pass unedited.
- No price, payout or job reward that exists now changes. No change to the four (five from shift 5) guards of the middle floor.
- Nobody sees, hears, catches, queues behind, bumps into or reports anyone through a floor.
- `floor` missing from a position means the middle floor, 0. The basement is -1.
- An action that can't happen returns `state` itself. When something is refused, the reason is shown.
- Every key prompt goes through `formatPrompt`. No `innerHTML`. No image or audio files.
- Pointer lock behaviour doesn't change.
- The number of lights in the scene never changes while playing. New props dispose with the scene.
- Nothing new reads `LOCAL_PLAYER_ID` in `src/sim/`, or assumes one player where the code beside it doesn't.
- The game is playable and every room reachable after each task. An existing test changes only where a task moves or changes what it pins, and the report lists each.
- Windows are usable at 1024x768.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time. Vitest always runs with `--maxWorkers=2`. Nothing runs in the background.
- `npx tsc --noEmit`, `npm run build` and the full test run pass before every commit.

## Review Focus

- A guard, customer, camera or worker straight above or below the player: no sight, catch, prompt, bump, wait or report.
- A chase over the stairs, both ways, and back again halfway: the guard follows, never teleports, never sticks, never stands in the wall.
- The player where a floor changes when something else happens: a catch, the bell, Pause, a restart, a power cut, on the stairs, in the lift, in the vent or in a crate. He ends on free floor of the right storey with the keys working.
- The deed on every way out: stairs, lift, fire exit and crate, and refused at the vent.
- A door, crate or prop that leaves someone nowhere to stand, or one of the new ways out blocked by an open leaf.

---

### Task 1: Floors, as data (DONE)

**Files:**
- Create: `src/world/floors.ts`, `tests/world/floors.test.ts`
- Modify: `crowd.ts` (`XZ`), `npcs.ts` (`WaypointXZ`, `WaypointNode`, `witnesses`), `navPlan.ts`, `areas.ts`, `doorRegistry.ts`, `lockedRooms.ts`, `guardSearch.ts`, `securityGuards.ts`, `workers.ts`, `workerBrain.ts`, `bystanders.ts`, `people.ts`, `jukeboxes.ts`, `seating.ts`, `securityRoom.ts`, `vault.ts`, `scene.ts` (door and stall distance checks), `src/reporters.ts`, `src/stealthFlow.ts`, `src/main.ts`

**Interfaces — produces:**
```ts
export type FloorId = -1 | 0;
export const FLOOR_Y: Readonly<Record<FloorId, number>>; // { [-1]: -4, 0: 0 }
export interface Flight { minX: number; maxX: number; minZ: number; maxZ: number; axis: 'x' | 'z'; from: number; to: number } // y at the min and max end of `axis`; from === to is a landing
export interface StairSpec { id: string; flights: readonly Flight[]; top: XZ; bottom: XZ; via: readonly XZ[] } // via: the landings, top to bottom
export const STAIRS: readonly StairSpec[]; // empty until Task 4
export function floorOf(p: { floor?: FloorId }): FloorId;
export function floorAtY(y: number): FloorId;          // below the halfway height is -1
export function sameFloor(a, b): boolean;
export function distanceOnFloor(a, b): number;          // Infinity on different floors
export function groundY(p: { x: number; z: number; floor?: FloorId }, stairs?): number;
export function stairAt(p: XZ, stairs?): StairSpec | null;
```
`XZ` and `WaypointXZ` gain `floor?: FloorId`. No two flights of any stairs share a point seen from above, and none lies over or under a room; a test pins that for `STAIRS`.

- [ ] **Step 1:** Failing tests in `floors.test.ts`: `a missing floor is the middle one`; `people straight above each other are infinitely far apart`; `ground height runs evenly along a flight and is flat on a landing`; `floorAtY changes halfway down`. Use a made-up stair.
- [ ] **Step 2:** Implement `floors.ts`.
- [ ] **Step 3:** Go through **every** `Math.hypot`, `distanceTo`, rectangle test and copied `{ x, z }` in `src/` outside `minigames/`, `assets.ts` and `*3d.ts`. For each, decide: both points always on one floor by construction (leave), or people and things that may differ (ask the floor). Put the list with each decision in the report. A copy of a position keeps its floor.
- [ ] **Step 4:** For each kind, a failing test first with one party on floor -1 right under the other: `witnesses`, `hasLineOfSight` and catch range, `hearNoise`, `alert`, reporters' waiting and walking, area and locked-room lookup, door swing and doorway checks, seats, jukebox volume, trash and prop reach. Then fix.
- [ ] **Step 5:** Gates. No existing test is edited. Commit `feat: V7 positions know their floor`.

### Task 2: Moving on real ground (DONE)

**Files:** Modify `physics.ts`, `scene.ts` (`updateMovement`, `setPlayerPose`, `sitPlayer`, `standPlayer`, `getPlayerMoveSample`), `crowd.ts` (`CrowdGrid`, `StaticObstacleGrid`), `people.ts`, `npcs.ts`, `workers.ts`, `securityGuards.ts` (figures' height). Tests: `tests/world/physicsFloors.test.ts`, `crowd.test.ts`.

**Interfaces — produces:**
- `PhysicsWorld.setGround(ground: (x: number, z: number, y: number) => number)`: the lowest the player's feet may be there. Default 0 everywhere. Walking down a flight he keeps to the ground, up to the fall that a step of that slope makes; off an edge he falls.
- `addStaticBox` is unchanged. The middle floor's slab gets its real thickness, so a body can be under it.
- `getPlayerPosition()` returns the real y; `world.getPlayerPlace(): XZ` returns x, z and floor.
- `StaticObstacleGrid` is built for one floor: its height band is measured from `FLOOR_Y[floor]`. `getStaticFloor(floor)`.
- `setAgentBody(agent, x, z, solid, y = 0)`.
- `PlayerSeat` positions and every pose set by main.ts keep the y of their floor.

- [ ] **Step 1:** Failing tests on a small physics world with a made-up stair and a room below: `walks down a flight without leaving the ground`; `walks up at the same speed over the floor`; `jumps and lands on a flight`; `cannot walk off the side of a flight`; `a body below does not stop a player above`; `a box downstairs is no obstacle upstairs`; `a ceiling stops a jump downstairs`.
- [ ] **Step 2:** Implement. The present no-jitter rule on flat ground holds: standing still or walking on a level floor never changes y.
- [ ] **Step 3:** Gates. Commit `feat: V7 stairs can be walked`.

### Task 3: Drawing and lighting one floor (DONE)

**Files:** Create `src/world/floorView.ts`, `tests/world/floorView.test.ts`. Modify `scene.ts`, `lighting.ts`, the security feeds and `securityCameras.ts`.

**Interfaces — produces:**
- `class FloorView { constructor(groups: Record<FloorId, THREE.Object3D>); show(floors: ReadonlySet<FloorId>): void; around<T>(floor: FloorId, draw: () => T): T }`: hidden floors are not drawn; `around` shows one floor for a single render and puts things back.
- `floorsInView(p: XZ & { y: number }): ReadonlySet<FloorId>`: the player's floor, and both while on a stair.
- `LightPool`: the scene's fixed set of point lights. Each floor declares its lights as data (`LightSpec { name, x, y, z, color, intensity, distance }`); the pool shows those of the floor in view, unused ones at intensity 0. The pool's size is today's count and never changes. On a stair the nearest lights of both floors share it.
- `SecurityCameraSpec` gains `floor?: FloorId`; each feed renders its own floor with that floor's lights.
- The outage's dimming and red panels work on what a floor declares, wherever the player is.

- [ ] **Step 1:** Failing tests: `the light count is the same on each floor and on the stairs`; `an outage begun upstairs is dark downstairs, and ends in both`; `a feed of another floor leaves the player's view as it was`; `the middle floor's lights are exactly today's`.
- [ ] **Step 2:** Implement. Everything built now goes in the middle floor's group; aiming rays and sight rays still meet hidden floors' occluders.
- [ ] **Step 3:** Gates. Commit `feat: V7 only the floor in view is drawn`.

### Task 4: The basement's shell and the South stairs (DONE)

**Files:** Create `src/world/basementLayout.ts` (pure data), `src/world/basement.ts`, `src/world/stairs.ts` (builds any `StairSpec`), tests `basement.test.ts`, `stairs.test.ts`, `floorChase.test.ts`. Modify `floors.ts` (`STAIRS`), `scene.ts` (South wall doorway, navigation graphs), `doorRegistry.ts`, `outerDoors.ts`, `navPlan.ts`, `securityGuards.ts`, `workers.ts`, `areas.ts`.

**Interfaces — produces:**
- `BASEMENT_CEILING_M = 3.2`. `STORAGE_HALL_BOUNDS`, `SERVICE_CORRIDOR` (a loop of rects round it), `BASEMENT_WEST_BOUNDS`, `BASEMENT_EAST_BOUNDS`, with solid ground between the two.
- `stairs.ts`: `buildStairs(spec, root, physics, interactables)`: steps, rails no one can jump, walls and a door top and bottom where the spec has one.
- South stairs: door `south_stairs_door` (staff) in the South wall between x 8.82 and 11.8; the plant at (10.5, 21.8) moves or goes. The stairwell is outside the wall, East of x 4.84.
- Navigation nodes carry a floor; stairs join them through `via`. An edge between floors is a stair edge and needs no ray. `planRoute`, guard and worker routes and `pathDistance` work over both floors.
- Areas `storage_hall`, `service_corridor`: kind `staff_room`, no customers, workers and guards yes, search points of their own.

- [ ] **Step 1:** Failing tests: `every basement room is reachable on foot from the arcade` (walked with the player's body, `floorWalk.ts`); `the corridor is a loop: shut off at any one place, both sides can still be reached`; `no customer route goes below`; `a guard chases the player down the South stairs and catches them`; `a guard who loses the player on the stairs searches the floor they were heading for`; `the player turning back on the landing is still followed`; `two guards and the player pass on the stairs without sticking`; `the South wall's booth, case and restroom are clear of the door's leaf`.
- [ ] **Step 2:** Implement. Rooms that later tasks fill are walled off until then, not empty floor. Low warm light, bare concrete, pipes under the ceiling, and signs to each way out.
- [ ] **Step 3:** Gates. Commit `feat: V7 a basement and stairs down to it`.

### Task 5: Electrical moves down; the staff hallway opens (DONE)

**Files:** Modify `staffWingLayout.ts`, `staffWing.ts`, `basementLayout.ts`, `basement.ts`, `doorRegistry.ts`, `lockedRooms.ts`, `floors.ts`, `outageResponse.ts`, `outageRules.ts`, `sabotageActions.ts`, `securityCameras.ts`, `lighting.ts`, `scene.ts`. Tests: `electricalRoom`, `staffWing*`, `guardDoorsWing`, `workerDoorsWing`, `lightsOut`, `priorityRepairs`, `mapEscape`.

**What it does:**
- The electrical room, with both panels, its camera, keycard door, job pass and close time, is in the basement's South end beside the South stairs' foot. It has a second keycard door, `electrical_storage_door`, to the storage side. Both doors open from inside.
- The old room becomes the West stairs: from the hallway down to the corridor. It may reach North of z -30.3. The slope is no steeper than 40 degrees.
- A second staff door, `staff_wing_west_door`, through the North wall at about x -28, into the West wing, clear of the plant and pillar there.
- `ELECTRICAL_SEARCH_SPOT` moves. A cut brings the nearest guard **of the middle floor** (`investigateAt` gains a filter).
- Hallway camera: re-aimed so that both hallway doors and the head of the stairs are in view.

- [ ] **Step 1:** Failing tests: `the hallway has a way out at both ends`; `with a guard at either hallway door the player can still leave`; `a cut in the basement is mended by a worker who walks there, and by the player's job`; `the guard sent to a cut comes from the middle floor`; `from either electrical door a player can get out with the other one watched`; `both of its doors take a keycard and shut themselves`.
- [ ] **Step 2:** Implement; update what pins the old places.
- [ ] **Step 3:** Gates. Commit `feat: V7 the electrical room is downstairs and the staff hallway has more ways out`.

### Task 6: Storage and the prize cage (DONE)

**Files:** Create `src/world/storageProps.ts`, `tests/world/storage.test.ts`. Modify `basementLayout.ts`, `basement.ts`, `staffWingLayout.ts`, `staffWing.ts`, `maintenanceCloset.ts`, `employeeRoom.ts`, `jobActions.ts`, `staffWingActions.ts`, `scavengeSpots.ts`, `interactables.ts`, `doorRegistry.ts`.

**What it does:**
- Storage hall: rows of shelves too tall to climb or see over, aisles at least 1.8 m wide, a walk-in fridge, supplies by kind. `maintenance_fridge` and `soap_shelf` keep their ids and move here. Shelf goods can't be taken except for a job.
- Prize cage in the hall: wire walls that can be seen through, a staff door `prize_cage_door`, and everything from the old stockroom with its ids, rules and refusals.
- The old stockroom becomes the passage from the hallway to the Break Room, through a staff door `break_room_wing_door` clear of the bench, the restroom door and the lockers. No open leaf can trap anyone.
- Maintenance keeps its tools; the freed floor there holds a shelf of cleaning goods.

- [ ] **Step 1:** Failing tests: `soap, drinks and prize boxes are fetched from the basement and handed in upstairs`; `a guard sees a theft through the cage's wire`; `raiding the stock keeps every old rule`; `from the lobby one can walk through the Break Room and the hallway to the West wing`; `every aisle has two ends`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 storage and the prize cage`.

### Task 7: The vault downstairs (DONE)

**Files:** Modify `vaultLayout.ts`, `vault.ts`, `floors.ts`, `basementLayout.ts`, `basement.ts`, `doorRegistry.ts`, `lockedRooms.ts`, `lockedRoomWatch.ts`, `heistFlow.ts`, `scene.ts`, `securityCameras.ts`, `src/main.ts`. Tests: `vault*`, `heistGetaway`, `heistFlow`, `guardDoorsVault`.

**What it does:**
- The old lobby and vault become the East stairs behind the same keycard door, down to the vault hallway: camera, keypad and vault door as in the old lobby, then the vault with its safe and shelves.
- From the hallway's far end a passage runs West under the casino and up the fire stairs, in the strip x 13.18 to 16.82, to `fire_exit_door` in the arcade hall's East wall between the pillars at z 11.8 and 14.2.
- `fire_exit_door`: access `exit`. The player and guards open it from inside only, by its push bar; from the hall it has no prompt but says it has no handle when aimed at. When the player opens it: `TRESPASS_ALARM`, the siren, `raiseAlarm` at the door. It shuts itself after 4 s once clear and works again.
- `VAULT_NOISE_RANGE_M` is raised to the least that reaches the casino's middle and the lounge from the safe, so a mistake brings the nearest guard as it did.

- [ ] **Step 1:** Failing tests: `there is no way from the vault side to the West side of the basement`; `the vault side has two ways out`; `the fire exit marks the outfit and sends the guards`; `it does not open from the hall`; `guards follow through it`; `a mistake at a dial brings the guard nearest by walking, over the stairs`; `a catch in the vault or its hallway is the heist's`; `the deed can be carried out by either stair to the front entrance`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 the vault is downstairs with two ways out`.

### Task 8: The goods lift and the vent (DONE)

**Files:** Create `src/world/goodsLift.ts` (pure state) and `goodsLift3d.ts`, `src/world/vent.ts`, `src/crossings.ts` (the player's side of both), tests `goodsLift.test.ts`, `vent.test.ts`, `crossings.test.ts`. Modify `interactables.ts`, `scene.ts`, `securityGuards.ts`, `src/main.ts`, `sfx.ts`.

**Interfaces — produces:**
- `class GoodsLift { floor: FloorId; phase: 'open' | 'closing' | 'moving' | 'opening'; call(floor): boolean; ride(): boolean; step(dt, { powerOut, doorwayClear }): LiftEvent | null; reset() }`. `LIFT_RIDE_SECONDS = 8`, doors 1 s each way, `LIFT_NOISE_M = 12`.
- Prompts: `[E] Call the Lift`, `[E] Go Up`, `[E] Go Down`; in an outage `No power`. The shaft is in the Token Tap's South wall between two booths, and in the storage hall.
- The player rides standing in the car. Guards in earshot of either end who are after the player go to that end; one who saw him board runs for the other by the stairs. No guard gets in. When the doors open, the guard at them can catch.
- `vent`: hold E 2 s, `[E] Crawl into the Vent`, then app mode `crawling` for 4 s under a dark screen, in guard-live modes but unseen. Refused with anything in both hands, the deed too, and while escorted: `Your hands are full`. Ends: the West restroom's wall clear of the stalls, and storage. A guard after the player who saw it runs for the other end.
- A catch, the bell, Pause and a restart leave the lift and vent clean.

- [ ] **Step 1:** Failing tests for each line above, and `a player in the car or the vent when the shift ends stands on free floor`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 a goods lift and a vent`.

### Task 9: The basement's guard and camera (DONE)

**Files:** Modify `securityGuards.ts`, `guardVisits.ts`, `guardSearch.ts`, `securityCameras.ts`, the monitor wall, `outageResponse.ts`, `heistFlow.ts`. Create `tests/world/basementGuard.test.ts`.

**What it does:**
- One more guard, `guard_basement`, every shift. He walks a round of the corridor and storage and never leaves the West side of the basement unless he is chasing or called. The desk's visits, the tail and outage calls never take him. `guardCount` stays as it is for the middle floor.
- Calls that go to every guard (alarm, deed) include him. `mayWaitAtStairs`: when three or more guards chase onto a floor with two or more stairs, one goes to the head of the stair nearest the player that nobody else took.
- Camera `camera_basement` over the corridor, live like the others. The monitor wall shows twelve.

- [ ] **Step 1:** Failing tests: `there are as many guards upstairs as before`; `his round passes every aisle end and both stair feet within 90 s`; `he follows a chase upstairs and goes home after it`; `a guard waits at a stair head in a chase of three`; `the camera feed shows the basement to a player upstairs`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 a guard and a camera downstairs`.

### Task 10: Hiding in crates (HALF DONE: see the handover)

**Files:** Create `src/world/hideCrates.ts` (spots and pure rules), `src/world/hideCrates3d.ts`, `src/hiding.ts` (`HidingController`), tests `hideCrates.test.ts`, `hiding.test.ts`. Modify `interactables.ts`, `scene.ts`, `securityGuards.ts`, `bystanders.ts`, `reporters.ts`, `heistFlow.ts` (`DeedAlert`), `src/main.ts`, `sfx.ts`.

**Interfaces — produces:**
- `HIDE_CRATES: readonly HideCrate[]`: `{ id: 'hide_crate_${n}', x, z, floor, yaw, stand: readonly XZ[] }`; five in storage, two in the corridor, one in the vault hallway; each has two places to climb out.
- App mode `hiding`, guard-live. `HidingController.enter(id)`, `leave()`, `forceOut()`, `crateId`. In 0.8 s held, out 0.5 s by E. Looking is limited to 35 degrees each way through the slit.
- `playerHidden(): boolean`, asked by every one who sees the player: guards, cameras, customers, workers, the locked-room watch, the crowd. Hidden, he has no body.
- `guards.watchCrate(id, seenAt)`: seen getting in, or seen in the 2 s before, sends that guard to open it.
- Checks: `CRATE_ROUND_CHANCE = 1/3` a round, one crate at random; after losing the player within `CRATE_SEARCH_RADIUS_M = 8` of crates, up to 3, nearest first, each skipped at 1/3. Random draws come from the guards' own rng.
- He knocks 1.5 s before the lid opens. Footsteps of guards within 10 m are heard, louder nearer, only while hiding.
- Found: wanted, alarm or deed: the usual catch. Else the toast `Guard: "Out of there. Back to work."` and he is out. Never a penalty.
- `DeedAlert.step` gets `hidden`: the calls stop, and begin anew on leaving.
- Anything may be in hand. Refused only while escorted, and in a crate a guard is opening.

- [ ] **Step 1:** Failing tests for each line above, and: `leaving during the knock works, and the guard sees it`; `a hidden player with the deed is not called out`; `the bell ends hiding and the deed goes back`; `Pause and the inventory come back to hiding`; `a crate whose both sides are taken lets him out on the nearest free floor`; `a power cut changes nothing inside`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 hide in the big crates`.

### Task 11: The rolling crate (NOT STARTED)

**Files:** Create `src/world/rollingCrate.ts`, `tests/world/rollingCrate.test.ts`. Modify `hideCrates.ts`, `workerBrain.ts`, `workers.ts`, `goodsLift.ts`, `src/hiding.ts`, `scene.ts`.

**What it does:**
- A ninth hiding crate stands on a trolley in storage. About once in 100 to 160 s of a shift a free worker pushes it to the lift, rides with it, leaves it in the South lounge, and after 40 s or so one brings it back.
- A player inside goes along, looking out. He can climb out whenever it stands or rolls, not between floors. Workers never look in. Guards treat it as any crate when it stands, and never open one that moves.
- An outage, a priority repair or the end of the shift: the worker leaves it where it is clear of doors and routes, or it is back in its place next shift.

- [ ] **Step 1:** Failing tests: `the trip goes to the lounge and back with no one stuck`; `the player rides inside and comes out on the middle floor`; `it never stops in a doorway or the lift`; `with the bell mid-trip the player stands on free floor`; `the lift waits for no one else while it is aboard`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 a crate that travels`.

### Task 12: Two jobs from storage (DONE)

**Files:** Modify `src/sim/jobs.ts`, `equipment.ts`, `config.ts`, `types.ts`, `jobBoardModel.ts`, `toolbarModel.ts`, `jobActions.ts`, `jobSpots.ts`, `jobProps.ts`, `storageProps.ts`. Tests: `tests/sim/jobs.test.ts`, `jobActions`, `jobProps`.

**What it does:**
- `restock_bar`: `Restock the Bar`. Take a bottle crate (`bottle_crate`) from storage, hand it in at the Token Tap's bar. $3.
- `load_ticket_rolls`: `Load Ticket Rolls`. Take a roll (`ticket_roll`) from storage, load it at a marked cabinet that isn't broken or in use. $3.
- Both are carried like the drinks crate, need no tool, and join `EXTRA_JOB_TYPES` at the end. The two-values-per-job rule holds. Buying a drink at the bar with a bottle crate in hand hands it in first.

- [ ] **Step 1:** Failing sim tests: rolls, targets, carrying, handing in, refusals, reward 300, both gone at a new shift; then the world ones. A test that every seeded roll changed only by the larger pool.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 two jobs from storage`.

### Task 13: Words and sounds (NOT STARTED)

**Files:** Modify `guidebookModel.ts`, `src/sim/tips.ts`, `jobBoardModel.ts`, `interactables.ts`, `sfx.ts`, `hud.ts` if an objective names a place. Tests: `guidebook`, `tips`, `sfx`.

**What it does:**
- Every sentence, sign, prompt, toast, job text and tip that names electrical, the stockroom, the drinks or soap, the hallway or the vault is true now. Search all of `src/`; list each in the report with what it was checked against.
- Guidebook: page 3 says supplies are in the basement and how to get there; page 7 says a big crate with its lid ajar hides you, and that guards sometimes look inside. Pages stay within 90 words, tips within 60.
- A low, very quiet hum in the basement at `BASEMENT_HUM_GAIN = 0.004`, a soft wave, silent in an outage, in Pause and with the tab hidden. Jukeboxes aren't heard through a floor; on a stair they fade with the way walked.

- [ ] **Step 1:** Failing tests: `no text names a place that has moved`; `the hum is one voice, and stops`; `the tune fades on the stairs without starting again`.
- [ ] **Step 2:** Implement. **Step 3:** Gates. Commit `feat: V7 the words and sounds of the new building`.

### Task 14: Browser smoke script (to be written, not run; NOT STARTED)

**Files:** Create (git-ignored) `.superpowers/sdd/2026-12-29-pay-to-work-v7/smoke-v7.cjs`, on the pattern of `smoke-v6.cjs`. Check `smoke-v5a..d` and `smoke-v6` for places that moved.

- [ ] **Step 1: Write it**, headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. Sections: A each way between the floors, both ways; B the rooms downstairs; C a power cut from the basement and the run to the office; D the vault, both ways out, with the deed; E crates: in, out, knock, found, with the deed, the rolling one; F the new jobs; G the frame rate in each room and on the stairs. Screenshots of every new room, stair, crate and view, at 1024x768.
- [ ] **Step 2: Run** `node --check` on each script touched, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the scripts; the user does.

## Coverage

| Spec | Task |
|---|---|
| A1, A2 hallway and freed rooms | 5, 6 |
| A3 stairs, lift, vent, fire exit | 4, 5, 7, 8 |
| A4 West side | 4, 5, 6 |
| A5 vault side | 7 |
| B crates, rolling crate | 10, 11 |
| C work | 6, 12 |
| D people and cameras | 5, 9 |
| E two floors | 1, 2, 3, 4, 13 |
| F words | 13 |
