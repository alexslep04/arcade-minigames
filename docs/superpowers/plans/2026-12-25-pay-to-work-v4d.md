# Pay to Work V4D — People Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every NPC a solid body the player cannot walk through, make the crowd steer apart, keep to lanes and take doorways in turn without ever trapping the player, add maintenance workers who run real cabinet repairs and show-only odd jobs, and make guards follow up on where they last saw a wanted player, through doors and on camera reports.

**Architecture:**
- **Pure crowd core first** (Tasks 1–2). `src/world/crowd.ts` holds every steering decision as pure code with no `three` or rapier: an agent grid, a static-obstacle grid built from the recorded colliders, per-agent steering offsets, doorway turns and the player's safety net. Every manager keeps its own route logic unchanged. The crowd only adds an *offset* to each logical position, and a *hold* that pauses route advance.
- **One registry for doors and areas** (Task 3). `src/world/doorRegistry.ts` replaces `OUTER_DOORWAYS`, `isGuardOpenableDoor`'s string test, `STAFF_AREAS`' list and `inStaffRoom`. It answers who may open which door, which areas customers and workers enter, and where a guard searches after following someone through a door. V4E adds its doors and rooms here.
- **Bodies** (Task 4). `PhysicsWorld` records its static boxes and gains kinematic capsule bodies. `src/world/people.ts` is the frame orchestrator: it builds the crowd context once per frame, and it syncs the rapier capsules, including the non-solid ones.
- **Managers join the crowd** (Tasks 5–6). `NpcManager` and `SecurityGuardManager` take an optional `CrowdContext`. Without one they behave exactly as today, so the existing tests keep passing. Guards become 4 / 5 a shift.
- **Guards follow up** (Task 7). The pure `src/world/guardSearch.ts` covers the heading, the 2 m lead, the follow-through, the area search and the camera clock. The guard manager gains `investigateAt`.
- **Workers** (Tasks 8–10). The sim gains one rng-free action, `WORKER_REPAIR_CABINET`. The worker state machine is pure (`src/world/workerBrain.ts`, routing in `src/world/navPlan.ts`). `src/world/workers.ts` adds meshes, props, witnessing and the priority-repair API that V4F uses. `src/world/bystanders.ts` lets every witness and report call site in `main.ts` treat customers and workers alike.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat 0.21, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, §3 V4D (D1–D3), with §4–§7 where they apply. Lines the spec marks *(controller call)* are carried as written. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4d`, stacked on `2026-12-25-pay-to-work-v4c`. Plan written at 9d224fa.

**Builds on** (used by name):
- **V4A:**
  - `RESTROOM_AREAS` in `areas.ts`, matching the deeper annexes (West `minX -38.1`, South `maxZ 30.1`)
  - `src/world/stallLayout.ts` (`STALL_ZS`, `STALL_ANCHOR_X`, `STALL_LOCAL`)
  - `CASINO_COUCH_SEATS`, kind `couch`: customers sit there in activity `gambling`
  - Frank's fitted colliders at `FRANK_SEAT`
- **V4B:**
  - `MAINTENANCE_ROOM_BOUNDS`, `MAINTENANCE_DOOR_ID = 'closet_door'`, `MAINTENANCE_FRIDGE`, `MAINTENANCE_DISPOSAL` (each `{ x, z, w, d, h, stand }`) and `MAINTENANCE_REST_SPOTS` (3 seats: `{ x, z, yaw, approach }`)
  - `TRASH_BINS`, `VENDING_MACHINES`, `SOUTH_ANNEX_ROOT` and `stallWorldPoint(k, south, localAlong)`
  - `EMPLOYEE_RESTROOM_BOUNDS`, `EMPLOYEE_STALL`, the doors `employee_restroom_door` and `employee_stall_door`, and guard nodes 56–57
  - `openJobTargets(state, type)`
- **V4C:** nothing beyond the 48 slots.
- **Today's code:** `SPILL_SPOTS` (`jobSpots.ts`), `jobProtectedSlots`, and `stepBreakdowns` (`cabinets.ts`).

**Contract for later slices** (exact signatures in Tasks 3, 7 and 10):
- **V4E** registers a door by appending a `DoorSpec` to `DOOR_SPECS`, and an area by appending an `AreaSpec` to `AREA_SPECS`, both in `src/world/doorRegistry.ts`. A new outer door id also joins `OuterDoorId`, and its leaf goes into `doors` through `registerHingedDoor` as today. With that done:
  - door traffic, the guard and worker door rules, follow-through searches, reporter wait points, the worker graph and the doorway chokepoints all pick the door up with no other change
  - guard nav nodes for a new room are still added in `createGuardNavigationGraph`, as V4B did
  - V4E switches `security_door` to `access: 'keycard'`, and gives its three locked rooms `'keycard'`
  - player rules are not in the registry; V4E adds them
- **V4F** uses:
  - `WorkerManager.requestPriorityRepair({ id, spot, seconds, onDone })`, `cancelPriorityRepair(id)` and `priorityRepairStatus(id)`
  - `SecurityGuardManager.investigateAt(spot, count, heading?)`
  - `main.ts`'s `reportCameraSighting(eye)`, the camera "wanted player seen → two nearest free guards" path

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- **Pure world modules:** `crowd.ts`, `guardSearch.ts`, `navPlan.ts` and `workerBrain.ts` import no `three`, no rapier, and no module that does. `import type` is allowed.
- **Seeded runs keep their values.** This slice adds no roll to `createInitialState` or `NEXT_SHIFT`, and job generation is untouched. `WORKER_REPAIR_CABINET` draws nothing. These tests pass unchanged, with no re-record:
  - `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`
  - `tests/sim/jobs.test.ts` `draws exactly two values per job`
  - `tests/sim/fence.test.ts` `the fence is drawn just before the purses`
  - `tests/sim/purses.test.ts` `is drawn after every other roll`
- **World rng:** worker choices use the manager's injected rng (default `() => Math.random()`, as for guards). Tests pass a seeded Park-Miller rng.
- **No crowd, no change:** every manager method that gains a `crowd?: CrowdContext` parameter behaves exactly as today without one. Existing NPC and guard tests pass unchanged unless a task names them.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes overlays without opening Pause. This slice adds no prompt.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:**
  - The floor collider top stays at y = -0.05.
  - Solid props get accurate colliders and occluders.
  - Every nav-graph edge stays walkable (`InteractableManager.canWalk`), and all 24 `SCAVENGE_SPOTS` stay registered.
  - NPC capsules are kinematic rapier bodies only. They are never occluders and never in `canWalk`.
- **Lifecycle and GPU:**
  - The crowd, worker jobs, priority repairs, reports and ghosts reset on `handleShiftEnded`, `handleRestartRun` and the next shift's start (beside `resetGuards`).
  - No per-frame canvas redraw.
  - `WorkerManager.dispose` frees each shared geometry and material once. `People.dispose` removes every agent body.
- **Performance:** about 40 agents: 30 customers, up to 5 guards plus the tail, up to 3 workers. They run at 55 fps or more. The crowd costs O(agents × neighbours) a frame, and there is one extra `world.step()` for the capsules. Static-obstacle tests are grid lookups. Steering never raycasts. `canWalk` stays in route planning, and the walkers' look-ahead for doors (`blockingDoors`) stays as the guards already use it.
- **Scope:** no V2B online multiplayer. Nothing from V4E or V4F: no staff wing, keycard, outage, electrical room or camera sabotage. Priority repairs exist only as an API.
- **Browser tests (the user's hard rule):**
  - Agents do not run a browser, and do not start or stop a server, unless the user says so for that run.
  - With the go-ahead, run only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`, after `node .superpowers/sdd/check-browser-scripts.cjs` passes.
  - Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads.
  - Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

### Value table

**Bodies and steering** (`src/world/crowd.ts` unless noted)

| Item | Value | Task |
|---|---|---|
| Body | capsule `CROWD_BODY_RADIUS_M = 0.3`, half-height `CROWD_BODY_HALF_HEIGHT_M = 0.6` (1.8 m tall, centre y 0.9). One kinematic position-based rapier body per customer, guard and worker | 1, 4 |
| Player | `PLAYER_RADIUS_M = 0.35`, now exported from `physics.ts` (value unchanged) | 4 |
| Unique NPCs | the bartender, Frank and Dez keep their static colliders. The manager gains `addStaticBox(-8.1, 0.9, -14.7, 0.3, 0.9, 0.3)` *(plan call)* | 4 |
| Agent grid | `CROWD_CELL_M = 1.0` | 1 |
| Static grid | `STATIC_CELL_M = 0.1` over `STATIC_GRID_BOUNDS = { minX: -42, maxX: 32, minZ: -34, maxZ: 34 }`. A box counts when its top is above `BODY_MIN_Y = 0.1` and its bottom below `BODY_MAX_Y = 1.9`. Door colliders are excluded. Outside the bounds counts as blocked | 1, 4 |
| Separation | within `SEPARATION_RADIUS_M = 0.7`, centre to centre, the push is `(0.7 − d)` along the away vector. Head-on (\|dot\| > 0.9 with the heading), the push turns to the walker's right. Two bodies on one point: the lower id is pushed +X | 1 |
| Lane | `LANE_OFFSET_M = 0.35` to the right of travel, where `right(h) = { x: -h.z, z: h.x }` (heading −Z gives +X). It tapers to 0 within `LANE_TAPER_M = 1.0` of the leg's two ends, and of any chokepoint's radius | 1 |
| Offset | at most `MAX_STEER_OFFSET_M = 0.6`, eased at `STEER_EASE_MPS = 0.8`. If the body's disc would be blocked, the offset halves, then goes to 0 | 1 |
| Player clearance | `PLAYER_CLEARANCE_M = 0.7`. An NPC within it and heading toward the player (dot ≥ 0.3) holds its route. A customer held for `PLAYER_WAIT_GIVE_UP_S = 3` gives up its destination *(plan call)*; staff keep waiting | 1, 5 |
| Fixed bodies | customers `playing_machine`, `gambling` (casino seats, stools, couches) and `using_stall`; the `monitoring` guard; a seated or working worker. Offset 0, solid where they are, and they never step aside | 1, 5, 6, 10 |
| Turns | `CHOKE_RADIUS_M = 0.7`, `CHOKE_APPROACH_M = 1.6`, `TURN_MAX_WAIT_S = 3` | 2 |
| One-person gaps | nav edges sampled every `GAP_SAMPLE_M = 0.25`. A gap is where the clear width is under `ONE_PERSON_GAP_M = 1.3`, not within `GAP_DOOR_SKIP_M = 1.0` of a doorway. Gaps within `GAP_MERGE_M = 1.5` merge; ids `gap_${i}` | 2, 4 |
| Blocked player | movement input is held, the player moved less than `BLOCK_MOVED_RATIO = 0.3` of the desired step, and an NPC is within `BLOCK_CONTACT_M = 0.8` ahead (dot ≥ 0.3). Being free for `BLOCK_CLEAR_GRACE_S = 0.3` resets the clock | 2 |
| Step aside | at `STEP_ASIDE_AFTER_S = 1.5`, each movable blocker steps `STEP_ASIDE_M = 0.8` sideways, away from the player's line, at `STEP_ASIDE_SPEED_MPS = 1.6`. It holds there for `STEP_ASIDE_HOLD_S = 2`, with its route paused | 2 |
| Ghost | at `GHOST_AFTER_S = 3`, every blocker stops colliding with the player for at least `GHOST_MIN_SECONDS = 2`, and until it is `GHOST_RELEASE_M = 0.8` clear | 2, 4 |
| Escort | the escorting guard is never solid to the player. After the escort he turns solid again once 0.8 m clear | 4, 6 |
| Pursuit | a customer within `PURSUIT_CLEAR_AHEAD_M = 2.0` ahead of a pursuing guard, and within `PURSUIT_CLEAR_SIDE_M = 0.7` of his line, steps aside. Pursuers ignore customers in separation and never wait a turn | 2, 6 |

**Doors and areas** (`src/world/doorRegistry.ts`)

| Item | Value | Task |
|---|---|---|
| Access | `mayOpen`: customer → `public`, `stall`. Worker → `public`, `staff`, `keycard`. Guard → `public`, `staff`, `keycard`. Nobody but customers opens `stall` through traffic | 3 |
| Doors | `restroom_door` public (-31.0, -10.5) → `west_restroom`; `south_restroom_door` public (-1.0, 23.0) → `south_restroom`; `closet_door` staff (-7.2, -23.25) → `maintenance_room`; `employee_door` staff (-12.65, -23.25) → `employee_room`; `security_door` staff (13, -17.5), `autoCloseSeconds: 4` → `security_room`; `employee_restroom_door` staff (-14.37, -25.8) → `employee_restroom`; the 10 stall doors at `stallWorldPoint(k, south, STALL_LOCAL.doorZ)` and `employee_stall_door` at (-16.08, -24.83): `stall`, area null | 3 |
| Areas | `west_restroom` (restroom, `RESTROOM_AREAS[0]`, customers ✓, workers ✓, follow ✓); `south_restroom` (restroom, `RESTROOM_AREAS[1]`, ✓ ✓ ✓); `maintenance_room` (staff_room, customers ✗, workers ✓, follow ✓, wait (-7.2, -21.2)); `employee_room` (staff_room, ✗, workers ✗, follow ✓, wait (-12.65, -21.2)); `security_room` (locked_room, ✗, workers ✓, follow ✗ *(plan call: V4E decides for the locked rooms)*, wait (11.4, -17.5)); `employee_restroom` (restroom, ✗, workers ✗, follow ✓, wait (-12.65, -21.2)) | 3 |
| Search points (x, z, yaw) | West: (-32.2, -10.5, −π/2), (-33.4, -12.9, −π/2), (-33.4, -9.1, −π/2). South: (-1.0, 24.2, 0), (-3.4, 25.4, 0), (0.4, 25.4, 0). Maintenance: (-7.2, -24.6, π), (-5.6, -25.3, π/2), (-8.0, -25.4, −π/2). Employee room: (-12.65, -24.6, π), (-11.4, -25.4, π). Employee restroom: (-14.97, -25.8, −π/2), (-15.0, -24.4, -1.95). Security room: (14.4, -17.5, π/2). Yaw is `atan2(dx, dz)`. The builder may nudge a point up to 0.3 m to pass the reachability test, and lists each nudge | 3 |
| Worker graph | the guard graph minus every node inside an area with `workers: false`: nodes 52, 56 and 57 (after V4B) | 3 |

**Guards**

| Item | Value | Task |
|---|---|---|
| Count | `guardCount(shift) = shift >= 5 ? 5 : 4`, plus the penalty tail. Meshes `guardCount(Infinity) + 1 = 6` | 6 |
| Start spacing | `GUARD_START_SPACING_M = 8`. A guard with no node 8 m clear takes the floor node farthest from every placed guard and at least 8 m from the spawn *(plan call)* | 6 |
| Heading | from the guard's own sightings over the last `SIGHT_TRAIL_SECONDS = 0.5`. None if the player moved less than `HEADING_MIN_MOVE_M = 0.2` | 7 |
| Lead | `LAST_KNOWN_LEAD_STEPS_M = [2, 1.5, 1, 0.5]`: the first lead that `canWalk` from the sighting is used, else the sighting itself | 7 |
| Follow-through | the sighting is inside a follow area; or it is within `FOLLOW_DOOR_RADIUS_M = 2.5` of one of the area's doorways, the heading points at that doorway, and `seen + heading × (dist + 1)` lies inside the area | 7 |
| Searches | open floor: spin for `GUARD_SEARCH_SECONDS = 3` (today's 3 s). Area: `GUARD_AREA_SEARCH_SECONDS = 6` from reaching the first point, standing `AREA_POINT_LOOK_SECONDS = 1.5` at each point facing its yaw, cycling the points. Never into a stall | 7 |
| Free guard | mode `patrolling`, `investigating` or `visiting` (a visit is cut short) | 7 |
| Camera report | `CAMERA_REPORT_GUARDS = 2`, at most every `CAMERA_REPORT_INTERVAL_S = 2` while a live camera sees the wanted player; the first sighting fires at once | 7 |

**Workers**

| Item | Value | Task |
|---|---|---|
| Count | `workerCount(shift) = shift >= 5 ? 3 : 2` *(controller call)*; ids `worker_${i}` | 9 |
| Speed | `WORKER_WALK_SPEED_MPS = 1.6` (the customer walk, `BASE_WALK_SPEED_MPS`); never runs | 9 |
| On site | odd-job work `WORKER_WORK_SECONDS = [5, 15]` (one draw). Taking a crate at the fridge and dumping a bag at the disposal take `WORKER_HANDOFF_SECONDS = 2` *(plan call)* | 9 |
| Rest | `WORKER_REST_SECONDS = [15, 30]` on a free `MAINTENANCE_REST_SPOTS` seat *(plan call)*. A real breakdown nobody has claimed ends a rest at once | 9 |
| Jobs | `fix_cabinet` (real; the cabinet anchor, toolkit), `empty_bin` (bin stand → disposal, trash bag), `restock_vending` (fridge → machine stand, crate), `mop_spill` (the `SPILL_SPOTS` point, mop). An unclaimed breakdown always comes first; otherwise one draw picks a kind among those with targets, and one draw the target | 9 |
| Never targets | open player jobs: `take_trash` bins, `restock_vending` machines, `clean_spill` spots and repair slots (already protected from breakdowns). Two workers never share a target | 9 |
| Draw order | `reset`: one rest draw per worker. `pickWorkerJob`: kind (only with no breakdown), target, then work seconds | 9 |
| Sites | cabinets: `getCabinetAnchors()` position and `facingYaw`, by slot. Bins: the first of +Z, −Z, +X, −X at 0.75 m whose 0.3 m disc is clear and reachable, facing the bin. Vending: `stand`, yaw `atan2(m.x − stand.x, m.z − stand.z)` (west −π/2, snack π/2). Fridge (-4.9, -26.6, π/2); disposal (-5.15, -24.0, π/2); spills: the spot, yaw 0 | 10 |
| Look *(plan call)* | orange coveralls (shirt and pants `0xd9661a`), navy cap `0x1f3a5f` (`headwear: 'cap'`), a pale grey chest patch `0xe6e6e6`. Asset `maintenance_worker_npc` | 10 |
| Props | toolkit (red box 0.3 × 0.12 × 0.15), trash bag (black, r 0.2), crate (0.4 × 0.25 × 0.3), mop (1.2 m stick and head) on the right hand; shared geometry and materials | 10 |
| Witness | as customers: 8 m, 55° half-cone, line of sight from (x, 1.65, z). Not while reporting | 10 |
| Report | walks at 1.6 m/s to `reporterDestination`, lingers `WORKER_REPORT_LINGER_SECONDS = 3`, then rests; the odd job is dropped. A worker on a priority repair cannot set off, so the instant rule applies *(plan call)* | 9, 10 |
| Turn toward | `WORKER_LOOK_SECONDS = 2`, then the job resumes *(plan call)* | 9 |
| Priority repair | the nearest free worker by route length (ties by id) takes the oldest queued request. Free means no priority repair and not reporting. It interrupts rest and odd jobs. V4F passes `seconds: 30` | 9 |

## Review Focus

1. **A player boxed in.** This covers a stall doorway, the restroom spine, and two machine players with a lounger between them. Movable blockers step aside by 1.5 s, and every blocker is non-solid by 3 s. Nobody turns solid again on top of the player. (Task 2 `a boxed-in player is free by 3 s`; Task 4 `a ghost turns solid again only once clear of the player`.)
2. **The end of an escort.** The escort guard is never solid to his escort. When the escort ends with the player inside his capsule, the capsule stays off until they are 0.8 m apart. (Task 6 `the escort guard never blocks the escort, before or after`.)
3. **A worker's repair at the bell.** A repair in progress at shift end, a restart, or a new shift never lands. The sim refuses `WORKER_REPAIR_CABINET` outside a shift. Workers start the next shift resting with no job. (Task 8 `refused outside a shift`; Task 10 `a repair in progress at the bell never lands`.)
4. **Past a door versus through it.** A wanted player walking along a corridor past a restroom door is not followed in. A player last seen stepping through the door is. A player hiding in a closed stall is looked for from outside: the guard never opens the stall and leaves after about 6 s. (Task 7 `walking past a door is not going through it`; `follows into the restroom, never into a stall`.)
5. **A doorway with the player standing in it.** NPCs on both sides take turns, and none waits more than 3 s for a turn. An NPC held by the player never becomes a permanent holder that blocks everyone. Customers give up after 3 s. (Task 2 `no doorway stalls longer than 3 s`; Task 5 `customers held by the player find another way`.)

Also pinned by tests:
- a priority repair interrupts a resting worker and the nearest one goes (Task 9)
- the camera clock fires at once, then every 2 s (Task 7)
- the static grid ignores the floor and door colliders (Task 1, Task 4)
- workers never open stall doors or enter the employee room (Task 3)

---

### Task 1: Pure crowd core — grids and steering

**Files:**
- Create: `src/world/crowd.ts`
- Test: `tests/world/crowd.test.ts` (new)

**Interfaces — Produces:**
- `type XZ = { x: number; z: number }`, `type CrowdKind = 'customer' | 'guard' | 'worker'`, and every constant in the "Bodies and steering" table marked Task 1
- `interface CrowdBody { id: string; kind: CrowdKind; x: number; z: number; heading: XZ | null; fixed: boolean; pursuing: boolean }`. Positions are displaced positions. `heading` is a unit vector while walking, else null.
- `interface Chokepoint { id: string; x: number; z: number }`
- `class CrowdGrid { constructor(cellM?: number); rebuild(bodies: readonly CrowdBody[]): void; near(x: number, z: number, radius: number, out?: CrowdBody[]): CrowdBody[] }`. `near` returns the bodies within `radius` (inclusive), in insertion order.
- `interface StaticBoxLike { x: number; y: number; z: number; hx: number; hy: number; hz: number }`
- `class StaticObstacleGrid { constructor(boxes: readonly StaticBoxLike[], bounds?: typeof STATIC_GRID_BOUNDS, cellM?: number); blockedDisc(x: number, z: number, radius: number): boolean; clearWidth(x: number, z: number, nx: number, nz: number, maxM: number): number }`. The constructor rasterises once into a `Uint8Array`. `clearWidth` walks both ways along (nx, nz) to the first blocked cell, up to `maxM` each way, and returns the sum.
- `interface SteerState { ox: number; oz: number; legFrom: XZ; legTo: XZ | null; aside: XZ | null; asideLeft: number; playerWait: number }` and `createSteerState(x: number, z: number): SteerState`
- `interface CrowdContext { grid: CrowdGrid; floor: StaticObstacleGrid; player: XZ | null; chokepoints: readonly Chokepoint[]; waiting: ReadonlySet<string>; stepAside: ReadonlyMap<string, XZ>; ghosts: ReadonlySet<string> }`
- `interface SteerInput { id: string; kind: CrowdKind; x: number; z: number; target: XZ | null; fixed: boolean; pursuing: boolean }`. `x`, `z` are the logical position; `target` is the current route point, or null when standing.
- `displaced(s: SteerState, x: number, z: number): XZ`
- `crowdHold(s: SteerState, input: SteerInput, ctx: CrowdContext, dt: number): boolean`. It is true when any of these holds:
  - `ctx.waiting` has the id
  - a step-aside is active
  - not pursuing, not in `ctx.ghosts`, and the player is within `PLAYER_CLEARANCE_M` of the displaced position with heading·(player − pos) ≥ 0.3 × distance
  It adds `dt` to `s.playerWait` while the player is the reason, and resets it to 0 otherwise.
- `stepSteer(s: SteerState, input: SteerInput, ctx: CrowdContext, dt: number): void`. It updates the offset, in this order:

  ```
  if ctx.stepAside has id: s.aside = that unit vector × STEP_ASIDE_M, s.asideLeft = STEP_ASIDE_HOLD_S
  if input.target differs from s.legTo: s.legFrom = (x, z), s.legTo = target
  target offset T:
    fixed            → 0 (no separation)
    s.asideLeft > 0  → s.aside (asideLeft −= dt)
    otherwise        → lane + separation, |T| ≤ MAX_STEER_OFFSET_M
      lane = right(heading) × LANE_OFFSET_M × min(1, dFrom/LANE_TAPER_M, dTo/LANE_TAPER_M, (dChoke − CHOKE_RADIUS_M)/LANE_TAPER_M), only while moving
      separation = Σ over ctx.grid.near(P, SEPARATION_RADIUS_M), self excluded, customers skipped when pursuing,
                   the player included unless ghosted: (SEPARATION_RADIUS_M − d) × unit(P − Pn), head-on turned right
  move (ox, oz) toward T by at most STEER_EASE_MPS × dt (aside: STEP_ASIDE_SPEED_MPS × dt)
  if floor.blockedDisc(x + ox, z + oz, CROWD_BODY_RADIUS_M): try half the offset, then 0
  ```

- [ ] **Step 1: Write the failing tests.**

```ts
it('CrowdGrid finds neighbours across cell borders and nothing beyond the radius', () => {
  // bodies at (0,0), (0.95,0), (1.05,0), (3,0): near(0,0,1) → the first two; near(1,0,0.1) → (0.95,0) and (1.05,0)
});
it('StaticObstacleGrid blocks discs against tall boxes only', () => {
  // floor box (0,-0.3,0, 20,0.25,16) and a 0.08 m mat: blockedDisc false everywhere; a counter box centred (0,0.55,0) half (1,0.55,0.3):
  // blockedDisc(0, 0.55, 0.3) true, blockedDisc(0, 0.65, 0.3) false; (50, 0) true (outside the bounds)
});
it('clearWidth measures a 1.2 m gap between two walls', () => { /* walls x −0.6 and +0.6 faces: width 1.2 ± 0.1 */ });
it('two walkers on one line keep to their right and pass 0.7 m apart', () => {
  // A at (0,-5) → (0,5), B at (0,5) → (0,-5), step both 0.05 s with stepSteer and crowdHold for 6 s at 1.6 m/s:
  // at the crossing |displaced A − displaced B| ≥ 0.65; right(+Z) = (−1, 0), so A.ox ≈ −0.35 and B.ox ≈ +0.35
});
it('the lane tapers to zero at the leg ends and near a chokepoint', () => {
  // 0.5 m from the leg's end: |offset| ≤ 0.18; on a chokepoint centre: 0
});
it('separation eases two idle bodies on one point apart, the lower id toward +X', () => {
  // both at (0,0), no target: after 2 s, distance ≥ 0.69 and customer_0.ox > 0
});
it('a fixed body keeps a zero offset and is not pushed', () => {});
it('an offset never pushes a body into a wall; the logical position is the fallback', () => {
  // walker 0.35 m from a wall with the lane pointing at it: displaced disc never blocked, ox → 0
});
it('crowdHold: a waiting id, an active step-aside, and the player ahead hold; the player behind does not', () => {
  // player 0.6 m ahead: true and playerWait grows by dt; player 0.6 m behind: false and playerWait 0; ghosted: false; pursuing: false
});
it('a step-aside moves 0.8 m sideways at 1.6 m/s and holds 2 s', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/crowd.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. No import of `three` or rapier.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D pure crowd grids and steering`.

---

### Task 2: Pure crowd core — doorway turns and the player's safety net

**Files:**
- Modify: `src/world/crowd.ts`
- Test: `tests/world/crowdTurns.test.ts` (new)

**Interfaces:**
- **Consumes:** Task 1.
- **Produces:**
  - the Task 2 constants in the value table
  - `class TurnTaking { constructor(points: readonly Chokepoint[]); step(dt: number, movers: readonly CrowdBody[]): ReadonlySet<string>; holderOf(pointId: string): string | null; reset(): void }`. Movers are the bodies with a heading that are not fixed. Per point:
    - *inside* means within `CHOKE_RADIUS_M`. *Approaching* means within `CHOKE_APPROACH_M`, not inside, with heading·(c − p) > 0.
    - The holder stays while inside or approaching. Otherwise the holder is the first inside by id order, else the earliest approacher (first frame seen, ties by id).
    - A pursuer is never told to wait, and takes the turn at once.
    - Every other approacher waits, until it has waited `TURN_MAX_WAIT_S` at that point. From then it passes until it leaves the approach zone.
    - Bodies inside never wait.
    The returned set is the waiting ids.
  - `interface PlayerMoveSample { desired: XZ; moved: XZ }` (horizontal deltas of the last player step)
  - `class PlayerBlockTracker { step(dt: number, player: XZ, move: PlayerMoveSample | null, bodies: readonly CrowdBody[]): { stepAside: ReadonlyMap<string, XZ>; ghosts: ReadonlySet<string> }; reset(): void }`
    - `stepAside` holds entries only on the frame the 1.5 s mark passes. It covers the non-fixed blockers. The unit direction is perpendicular to `desired`, on the blocker's side of the player's line (right when level).
    - `ghosts` is the current set. A ghost is added at 3 s, and released once at least `GHOST_MIN_SECONDS` have passed and it is `GHOST_RELEASE_M` clear.
  - `pursuitStepAsides(bodies: readonly CrowdBody[]): Map<string, XZ>`: customers ahead of a pursuing guard (value table), each with the unit perpendicular away from his line
  - `findOnePersonGaps(edges: readonly (readonly [XZ, XZ])[], floor: StaticObstacleGrid, doorways: readonly XZ[]): Chokepoint[]`

- [ ] **Step 1: Write the failing tests.**

```ts
it('two walkers meeting at a doorway: one goes, the other waits, then goes', () => {
  // point (0,0); A from (0,-1.5) heading +Z, B from (0,1.5) heading −Z, both 1.6 m/s; A first by id:
  // A never waits; B waits while A is inside, then passes; never both inside at once
});
it('no doorway stalls longer than 3 s', () => {
  // A stands inside forever with a heading; B approaching waits exactly while waited < 3, then is released and stays released
});
it('a pursuer never waits and takes the turn', () => {});
it('the earliest approacher holds the turn; ties go by id', () => {});
it('a boxed-in player is free by 3 s', () => {
  // player (0,0) pressing +Z (desired 0.16/frame, moved 0); blockers: customer_1 at (0,0.7) moving none, customer_2 seated at (0.5,0.5):
  // stepAside fires once at 1.5 s for customer_1 only, direction ⊥ +Z; at 3.0 s ghosts = {customer_1, customer_2};
  // the ghosts stay until 2 s have passed and each is ≥ 0.8 m away
});
it('moving freely resets the block clock after 0.3 s', () => {});
it('pursuitStepAsides clears customers in a pursuing guard\'s line only', () => {
  // guard (0,0) heading +Z, pursuing: a customer at (0.2, 1.5) → aside (1, 0); at (0, 2.5), beyond 2 m → none; at (1, 1), beside → none
});
it('findOnePersonGaps finds a 1.0 m slot once and ignores doorways and open floor', () => {
  // two boxes leaving a 1.0 m slot on an edge: one gap at the slot; the same slot within 1 m of a doorway: none; a 3 m aisle: none
});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/crowdTurns.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D doorway turns, step-aside and ghosting`.

---

### Task 3: The door and area registry

**Files:**
- Create: `src/world/doorRegistry.ts`
- Modify: `src/world/scene.ts` (`OUTER_DOORWAYS` removed; `isGuardOpenableDoor`, `closeStaffDoors`, `updateOuterDoorTraffic`, `openDoorForWorker`, `createWorkerNavigationGraph`, `ArcadeWorld.getWorkerNavigationGraph`), `src/reporters.ts` (`STAFF_AREAS` from the registry), `src/world/securityGuards.ts` (`inStaffRoom` → `isInStaffArea`)
- Test: `tests/world/doorRegistry.test.ts` (new), `tests/world/world.test.ts`, `tests/ui/reporters.test.ts` and `tests/world/securityGuards.test.ts` (both must pass unchanged)

**Interfaces — Produces** (V4E extends exactly these):
- `doorRegistry.ts`. It imports bounds only from `areas.ts`, `stallLayout.ts`, `maintenanceCloset.ts`, `employeeRoom.ts`, `employeeRestroom.ts`, `securityRoom.ts` and `northAnnex.ts`, never from `scene.ts` (an import cycle).
  - `type DoorAccess = 'public' | 'staff' | 'keycard' | 'stall'`
  - `type DoorUser = 'customer' | 'worker' | 'guard'`
  - `type AreaId = 'west_restroom' | 'south_restroom' | 'maintenance_room' | 'employee_room' | 'security_room' | 'employee_restroom'`
  - `type AreaKind = 'restroom' | 'staff_room' | 'locked_room'`
  - `interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }`
  - `interface DoorSpec { id: DoorInteractableId; access: DoorAccess; doorway: XZ; area: AreaId | null; autoCloseSeconds?: number }`
  - `interface SearchPoint { x: number; z: number; yaw: number }`
  - `interface AreaSpec { id: AreaId; kind: AreaKind; bounds: readonly Rect[]; customers: boolean; workers: boolean; guardFollow: boolean; searchPoints: readonly SearchPoint[]; waitPoint: XZ | null }`. `waitPoint` is required when `customers` is false.
  - `DOOR_SPECS: readonly DoorSpec[]` and `AREA_SPECS: readonly AreaSpec[]`, the value-table rows in that order
  - `mayOpen(user: DoorUser, access: DoorAccess): boolean`
  - `doorSpec(id: string): DoorSpec | null`, `areaSpec(id: AreaId): AreaSpec`, `areaAt(p: XZ): AreaSpec | null`
  - `isInStaffArea(p: XZ): boolean`: inside an area with `customers: false`
  - `doorChokepoints(): Chokepoint[]`: every door whose access is not `stall`; id is the door id, at its doorway
  - `interface SearchArea { id: AreaId; bounds: readonly Rect[]; doorways: readonly XZ[]; points: readonly SearchPoint[] }`. The pure `guardSearch.ts` (Task 7) takes it with `import type` only.
  - `followAreas(): SearchArea[]`: the areas with `guardFollow`, each with the doorways of its doors
- `scene.ts`:
  - `isGuardOpenableDoor(id)` is `mayOpen('guard', doorSpec(id)?.access ?? 'stall')`.
  - `closeStaffDoors` shuts every door whose access is not `public` or `stall`.
  - `updateOuterDoorTraffic(agents, player, staff = [], dt = 0, securityDoorUnlocked = false)` loops `DOOR_SPECS` (non-stall). `entry.npcNear = mayOpen('customer', spec.access) && agents.some(near)`. The third argument is now guards and workers (renamed `staff`; the behaviour is unchanged).
  - `ArcadeWorld.openDoorForWorker(id: DoorInteractableId): boolean` is `openDoorForGuard`'s twin, with `mayOpen('worker', …)`.
  - `createWorkerNavigationGraph(): WaypointNode[]`: the guard graph with every node inside a `workers: false` area removed, and neighbours remapped. `ArcadeWorld.getWorkerNavigationGraph()` returns it.
- `reporters.ts`: `STAFF_AREAS` = the `customers: false` areas in registry order, each `{ bounds: bounds[0], waitPoint }`. The shape and order are unchanged.
- `securityGuards.ts`: start-node picks use `isInStaffArea`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('who opens what', () => {
  // mayOpen table: customer public ✓ staff ✗ keycard ✗ stall ✓; worker public ✓ staff ✓ keycard ✓ stall ✗; guard same as worker
});
it('every door in the scene is registered once, with the value-table access and doorway', async () => {
  // buildArcade doors map keys === DOOR_SPECS ids (as a set); each doorway within 0.05 m of the table
});
it('isGuardOpenableDoor agrees with the registry: never a stall door, the employee stall included', () => {});
it('every area\'s search points are clear and reachable in turn', async () => {
  // each point ≥ 0.35 m from every static box with top > 0.1; canWalk(previous point, point) with guard-openable doors passable;
  // the first point is canWalk-reachable from its door's outside guard node
});
it('STAFF_AREAS keeps its order and wait points', () => { /* maintenance (-7.2,-21.2), employee, security (11.4,-17.5), employee restroom */ });
it('the worker graph leaves out the employee room and its restroom', () => {
  // length = guard graph − 3; no node inside EMPLOYEE_ROOM_BOUNDS or EMPLOYEE_RESTROOM_BOUNDS; every edge canWalk with worker doors passable
});
it('door traffic: customers hold public doors only; staff hold every door they may open', async () => {
  // a customer 1 m from closet_door: stays shut; a worker passed as staff at the maintenance doorway after openDoorForWorker: held open
});
it('closeStaffDoors shuts the staff doors and leaves the restroom doors alone', async () => {});
it('doorChokepoints lists the six non-stall doors', () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The restroom bounds come from `RESTROOM_AREAS`. The South search points map through `SOUTH_ANNEX_ROOT` (world = (layout z + 9.5, −8 − layout x)).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `refactor(world): V4D one registry for doors and areas`.

---

### Task 4: Bodies — capsules, the static floor and the People orchestrator

**Files:**
- Create: `src/world/people.ts`
- Modify: `src/world/physics.ts`, `src/world/scene.ts` (the manager's collider; `getStaticFloor`, `getChokepoints`, `getPlayerMoveSample`, `getPlayerHeading`, `createPeople`; `updateMovement` records the move)
- Test: `tests/world/people.test.ts` (new), `tests/world/world.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–3.
- **Produces:**
  - `physics.ts`:
    - `export const PLAYER_RADIUS_M = 0.35`
    - `interface StaticBoxRecord extends StaticBoxLike { collider: RAPIER.Collider }`; `addStaticBox` records each box, and `getStaticBoxes(): readonly StaticBoxRecord[]` returns them
    - `interface AgentBody { readonly body: RAPIER.RigidBody; readonly collider: RAPIER.Collider }`
    - `addAgentBody(): AgentBody`: kinematic position-based, capsule (`CROWD_BODY_HALF_HEIGHT_M`, `CROWD_BODY_RADIUS_M`), centre y 0.9
    - `setAgentBody(agent: AgentBody, x: number, z: number, solid: boolean): void`: `setNextKinematicTranslation` plus `collider.setEnabled(solid)`
    - `removeAgentBody(agent: AgentBody): void`
    - `stepAgents(): void`: one `world.step()`, so the next `movePlayer` meets the capsules where they are this frame
  - `people.ts`:
    - `class People { constructor(physics: Pick<PhysicsWorld, 'addAgentBody' | 'setAgentBody' | 'removeAgentBody' | 'stepAgents'>, floor: StaticObstacleGrid, chokepoints: readonly Chokepoint[]) }`
    - `beginFrame(dt: number, bodies: readonly CrowdBody[], player: XZ, move: PlayerMoveSample | null): CrowdContext`. It rebuilds the grid, steps `TurnTaking` and `PlayerBlockTracker`, and merges `pursuitStepAsides` into `stepAside`. With dt 0 no clock advances.
    - `syncBodies(bodies: readonly CrowdBody[], player: XZ, nonSolid: ReadonlySet<string>): void`
      - It creates a capsule for a new id. A known id missing this frame is disabled.
      - A body is solid unless it is a ghost or in `nonSolid`.
      - A body that was not solid stays off until it is `GHOST_RELEASE_M` from the player.
      - It ends with `stepAgents()`.
    - `isSolid(id: string): boolean`, `reset(): void` (clears turns, block clock, ghosts and pending re-solids), `dispose(): void`
  - `ArcadeWorld`:
    - `getStaticFloor(): StaticObstacleGrid`: built once, after populate, from `physics.getStaticBoxes()` minus every door entry's collider
    - `getChokepoints(): readonly Chokepoint[]`: `doorChokepoints()` plus `findOnePersonGaps` over the customer and guard graph edges
    - `getPlayerMoveSample(): PlayerMoveSample | null`: from the last `updateMovement`; null when no horizontal input
    - `getPlayerHeading(): XZ | null`: the unit direction of the last real move, null after 0.5 s without one
    - `createPeople(): People`

- [ ] **Step 1: Write the failing tests.**

```ts
it('a customer capsule stops the player\'s character controller', async () => {
  // real PhysicsWorld: addAgentBody, setAgentBody(a, 0, -4, true), stepAgents; 40 movePlayer steps of 0.1 m toward +Z from (0,-6.2):
  // player z ≤ -4 − 0.3 − 0.35 + 0.06
});
it('a non-solid capsule lets the player through', async () => { /* same with solid false: player passes z −4 */ });
it('the static floor ignores the floor and door colliders', async () => {
  // buildArcade: getStaticFloor-equivalent from staticBoxes minus door colliders; blockedDisc false at every doorway centre (doors closed)
  // and at SPAWN_POS; true inside the bar counter
});
it('the unique NPCs are solid: the manager, the bartender, Frank and Dez stand inside static boxes', async () => {});
it('a ghost turns solid again only once clear of the player', () => {
  // People with a stub physics: ghosted id overlapping the player: setAgentBody(..., false) until 0.8 m apart after 2 s, then true
});
it('beginFrame with dt 0 advances no clock', () => {});
it('getPlayerMoveSample and getPlayerHeading follow the last step', () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `updateMovement` keeps `desiredDelta`'s x and z and the actual displacement `nextPos − previous`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D solid NPC capsules and the People frame`.

---

### Task 5: Customers in the crowd, and the frame wiring

**Files:**
- Modify: `src/world/npcs.ts` (`stepNpcAgent` `hold`, `giveUpDestination`, `NpcEntry.steer`, `update`, `getBodies`, `getCustomers`, `findWitness`, `applyVisualAnimation`), `src/world/securityGuards.ts` (`getBodies` only), `src/main.ts` (People per frame, resets)
- Test: `tests/world/npcs.test.ts`, `tests/world/people.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–4.
- **Produces:**
  - `stepNpcAgent(npc, dt, waypoints, machineSpots, occupiedByPlayer, takenSlots?, rng?, restroom?, casino?, hold = false)`. With `hold`, a `roaming` or `reporting` NPC does not advance along its route. Every timer still runs.
  - `giveUpDestination(npc: NpcAgentState, waypoints: readonly WaypointXZ[], restroom: NpcRestroomContext | undefined, casino: NpcCasinoContext | undefined, rng: () => number): void`. It releases a stall or seat reservation and picks a free waypoint, like `abandonStall` and `leaveCasinoSeat`.
  - `NpcManager.update(dt, activePlayerCabinet, restroom?, casino?, crowd?: CrowdContext)`. With `crowd`, for each customer it:
    - computes `crowdHold`, and passes it as `hold`
    - calls `giveUpDestination` at `playerWait ≥ PLAYER_WAIT_GIVE_UP_S`
    - runs `stepSteer`
    `fixed` is `playing_machine`, `gambling` or `using_stall`. `target` is (targetX, targetZ) while roaming or reporting and more than 1e-4 away, else null.
  - `NpcManager.getBodies(): CrowdBody[]`: kind `customer`, displaced positions
  - The displaced position is used by the mesh, by `getCustomers().position` (so the pickpocket reach and facing), and by the `findWitness` origin. Routing, door traffic and `getAgents` keep the logical position.
  - `SecurityGuardManager.getBodies(): CrowdBody[]`: kind `guard`, logical positions until Task 6; `fixed` while monitoring; `pursuing` in mode `pursuing`; heading toward the next path point or goal while moving
  - `main.ts`:
    - `people = world.createPeople()` after the managers exist.
    - Each frame, before `npcManager.update`: `crowd = people.beginFrame(liveDt, bodies(), playerXZ, world.getPlayerMoveSample())`. `liveDt` is 0 in pause and title. `bodies()` concatenates `npcManager.getBodies()`, `guards.getBodies()` and (from Task 10) `workers.getBodies()`.
    - Pass `crowd` to `npcManager.update`.
    - After it, before `world.update`: `people.syncBodies(bodies(), playerXZ, nonSolid)`, where `nonSolid` holds the escort guard's id.
    - `people.reset()` beside every `resetGuards()` (shift end, restart, new shift).

- [ ] **Step 1: Write the failing tests.**

```ts
it('without a crowd every customer steps exactly as before', () => { /* a seeded 600-frame run: positions equal to the hold=false path */ });
it('hold pauses a walking customer but not its timers', () => {});
it('customers walking opposite ways down the hall keep apart', async () => {
  // real arcade, People with real floor: two customers on the node 14 ↔ 15 edge in opposite directions, 0.05 s frames:
  // displaced distance never under 0.6 m; at the midpoint their lateral offsets have opposite signs ≥ 0.25
});
it('customers take the West restroom door in turn', async () => {
  // one leaving, one entering: never both within CHOKE_RADIUS_M of the doorway at once before 3 s
});
it('customers held by the player find another way', () => {
  // player standing on a customer's route: it holds, never comes within 0.65 m, and after 3 s picks a new destination
});
it('a seated, machine-playing or stall customer is solid where it sits', () => {
  // getBodies: fixed true, position === the spot; stepSteer leaves offset 0
});
it('the mesh, pickpocket position and witness origin follow the displaced position', () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `NpcEntry` gains `steer: SteerState`. `NpcAgentState` does not change.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D customers steer, keep lanes and take turns`.

---

### Task 6: Guards in the crowd, and a few more guards

**Files:**
- Modify: `src/world/securityGuards.ts` (`guardCount`, `reset`, `Guard.steer`, `update`, `move`, `sees`, `findPickpocketTarget`, `getBodies`), `src/main.ts` (pass `crowd`; the escort's `nonSolid`)
- Test: `tests/world/securityGuards.test.ts`, `tests/world/people.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–5.
- **Produces:**
  - `guardCount(shift) = shift >= 5 ? 5 : 4`, exported. `create` builds `guardCount(Infinity) + 1 = 6` meshes; the tail is slot 5.
  - `reset`'s start pick: the first node in the guard's share of the graph that is 8 m clear. Failing that, the floor node that maximises the minimum distance to the guards already placed, at least 8 m from `SPAWN_POS`.
  - `SecurityGuardManager.update(dt, eye, wanted, crowd?: CrowdContext)`. With `crowd`, each guard not `monitoring`:
    - skips `move` this frame when `crowdHold` is true (a pursuer never holds for the player or a turn)
    - then runs `stepSteer` (`pursuing` for mode `pursuing`)
    The tail and the escort steer like the rest.
  - Sight origin (`sees`), `findPickpocketTarget` reach, and the mesh use the displaced position. Routing, `pathDistance`, door waits and the catch keep the logical one *(plan call)*.
  - `getBodies()` now reports displaced positions.
  - `main.ts` puts `guards.getEscortGuard()?.id` in `nonSolid` for the whole escort.

- [ ] **Step 1: Write the failing tests.**

```ts
it('has 4 guards in shifts 1–4 and 5 from shift 5', async () => {
  // replaces 'has 3 guards in shifts 1–4 and 4 from shift 5': scene children 6; [1,4],[2,4],[4,4],[5,5],[9,5],[1,4]
});
it('starts guards on distinct floor nodes, 8 m apart in shift 1 and at least 6 m apart in shift 5', async () => {
  // replaces the spacing test; deterministic between rng 0 and 0.999; ≥ 8 m from the spawn; outside every staff area
});
it('without a crowd guards move exactly as before', () => {});
it('a patrolling guard waits his turn at a doorway; a pursuing one never does', async () => {});
it('a pursuing guard pushes past customers, who step aside', async () => {
  // real arcade hall: a customer standing on the guard's line 1.5 m ahead gets a step-aside; the guard's logical path is not held
});
it('the escort guard never blocks the escort, before or after', async () => {
  // People + real physics: during the escort the player walks through the guard; endEscort with the player inside his capsule:
  // the capsule stays off until 0.8 m apart, then on
});
it('a seated monitoring guard is solid at the desk and never offset', () => {});
```

In `tests/world/securityGuards.test.ts`:
- Replace the two V3C Task 5 tests (`has 3 guards…` and `starts guards on distinct nodes…`) with the two above.
- In `patrols past clean outfits and scales with shift`, change the counts 3 → 4 and 4 → 5.
- A test that the extra guard disturbs (a second sighting, catch or door hold) parks that guard far away, as the V3C2 tests park guards. Its assertions do not change. List each such test in the report.

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. R17 (floor-only starts, pinned for shifts 1 and 5), R21 (patrols skip nodes 53–55) and R8 (the monitoring guard ignores alerts) are untouched.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D guards steer in the crowd; four and five guards a shift`.

---

### Task 7: Guards follow up — last known position, doors and camera reports

**Files:**
- Create: `src/world/guardSearch.ts`
- Modify: `src/world/securityGuards.ts` (`Guard` sight trail and area search, `investigate`, `search`, `alert`, `investigateAt`, `setSearchAreas`), `src/main.ts` (`alertGuards`, `reportCameraSighting`, `setSearchAreas(followAreas())`, clock resets)
- Test: `tests/world/guardSearch.test.ts` (new), `tests/world/securityGuards.test.ts`

**Interfaces:**
- **Consumes:** `followAreas`, `SearchArea`, `SearchPoint` (Task 3); `getPlayerHeading` (Task 4).
- **Produces** (V4F uses `investigateAt` and `reportCameraSighting`):
  - `guardSearch.ts` (pure):
    - the Guards constants in the value table
    - `headingFromTrail(trail: readonly { x: number; z: number; t: number }[]): XZ | null`
    - `projectLastKnown(seen: XZ, heading: XZ | null, canWalk: (a: XZ, b: XZ) => boolean): XZ`
    - `followThrough(seen: XZ, heading: XZ | null, areas: readonly SearchArea[]): SearchArea | null`
    - `class CameraSightingClock { constructor(intervalS?: number); step(dt: number, seenWanted: boolean): boolean; reset(): void }`. It is true on the first frame seen, then every `intervalS` while seen. An unseen frame re-arms it.
  - `SecurityGuardManager`:
    - `setSearchAreas(areas: readonly SearchArea[]): void`. The default is none, so existing tests keep today's behaviour.
    - Each frame a guard sees the wanted player, he pushes `{ x, z, t }` onto his trail, keeping 0.5 s.
    - When a pursuer loses sight: `area = followThrough(last, heading, areas)`. With an area, the goal is its first point and the search is the area search. Otherwise the goal is `projectLastKnown(last, heading, canWalk with this guard's doors)` and the search is the 3 s spin.
    - `alert(position: WaypointXZ, heading: WaypointXZ | null = null): void`: same recipients as today (not escorting, not monitoring), each through the same goal rule.
    - `investigateAt(spot: WaypointXZ, count: number, heading: WaypointXZ | null = null): string[]`. It sends the `count` nearest free guards by `pathDistance` (ties by id), through the same goal rule, and returns their ids in that order. Free means `patrolling`, `investigating` or `visiting`; a visit is cut short by the existing abort.
    - Area search: walk to the first point (or the nearest reachable one). From arrival, `searchRemaining = 6`. At each point he stands 1.5 s facing its yaw, then walks to the next, wrapping round. At 0 he resumes patrol. Stall doors stay shut: the graph has no stall nodes, and `canOpen` refuses them.
  - `main.ts`:
    - `alertGuards(at: Vector3): void` calls `guards?.alert(at, world?.getPlayerHeading() ?? null)`. It replaces every `guards?.alert(eye)` whose position is the player's eye now. A landed report keeps `guards?.alert(report.at)`.
    - `reportCameraSighting(eye: Vector3): void` calls `guards?.investigateAt(eye, CAMERA_REPORT_GUARDS, world?.getPlayerHeading() ?? null)`.
    - Each live guard frame: `if (cameraClock.step(dt, isOutfitWanted() && world.securityCamerasSee(eye))) reportCameraSighting(eye)`.
    - `cameraClock.reset()` beside `resetGuards()`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('headingFromTrail: null when still or under 0.2 m, else the unit direction over 0.5 s', () => {});
it('projectLastKnown leads 2 m, shortening to stay walkable', () => {
  // open: seen (0,0) heading +X → (2,0); a wall at x 1.6 → (1,0); wall at 0.4 → seen
});
it('followThrough: inside an area, or stepping through its door', () => {
  // West restroom: seen (-30.2,-10.5) heading −X → west_restroom; seen (-32.5,-12) inside → west_restroom
});
it('walking past a door is not going through it', () => {
  // seen (-30.2,-10.5) heading +Z (along the West Wing wall) → null; heading +X (away) → null; 3 m from the doorway → null
});
it('the camera clock fires at once, then every 2 s, and re-arms when unseen', () => {
  // steps of 0.1: true at t 0, 2.0, 4.0; unseen at 4.5, seen at 4.6 → true
});
it('a guard who loses a running player goes 2 m past where he last saw him', async () => {
  // open world: player seen moving +Z for 0.5 s at 3 m/s, then hidden: the guard stops 2 m beyond the last sighting and spins 3 s
});
it('follows into the restroom, never into a stall', async () => {
  // real arcade, setSearchAreas(followAreas()): player last seen at (-30.4,-10.5) heading −X, then hidden in closed stall_door_2:
  // the guard opens restroom_door, visits the search points facing −π/2 at each, getPlayerStallState(guard).insideStall stays false,
  // no stall door opens, and he patrols again 6 ± 0.2 s after reaching the first point
});
it('follows into the maintenance room and the employee restroom; not into the security room', async () => {});
it('investigateAt sends the two nearest free guards and skips the pursuer, the escort, the monitor and the tail', async () => {});
it('alert with a heading uses the same goal rule', async () => {});
it('a live camera seeing a wanted player sends two guards; an unwanted player sends none', () => {
  // main-level helper test: the clock and investigateAt spy
});
```

Tests in `tests/world/securityGuards.test.ts` that saw a moving player and then lost him may now end up to 2 m further on. Update only their end positions, and list each one in the report.

- [ ] **Step 2: Run** `npx vitest run tests/world/guardSearch.test.ts tests/world/securityGuards.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The 3 s literal in `investigate` becomes `GUARD_SEARCH_SECONDS`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D guards follow up on the last known position, through doors and on camera reports`.

---

### Task 8: Sim — a worker repairs a random breakdown

**Files:**
- Modify: `src/sim/types.ts` (`Action`), `src/sim/cabinets.ts`, `src/sim/engine.ts` (`dispatch`)
- Test: `tests/sim/cabinets.test.ts`

**Interfaces — Produces:**
- Action `{ type: 'WORKER_REPAIR_CABINET'; slotIndex: number }`
- `randomBreakdowns(state: GameState): number[]`: broken slots not in `jobProtectedSlots(state)`, ascending
- `applyWorkerRepair(state: GameState, slotIndex: number): GameState`. It sets `cabinets.broken[slotIndex] = false`. It returns `state` itself when:
  - the phase is not `shift`
  - the slot is out of range
  - the slot is not broken
  - the slot is a repair-job target
  It draws nothing and pays nothing.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a worker clears a random breakdown', () => {
  // stage broken[7] true, no repair job on 7: WORKER_REPAIR_CABINET 7 → broken[7] false; cash, tickets, jobs unchanged
});
it('never touches a repair job target or a working cabinet', () => { /* returns the same state object */ });
it('refused outside a shift', () => { /* phase 'report' and 'title': same state */ });
it('draws no rng', () => { /* a throwing rng passed to dispatch is never called */ });
it('randomBreakdowns lists broken slots that are not repair targets', () => {});
it('a repaired slot can break again later and frees room under the cap', () => {
  // 3 random breakdowns (MAX_BROKEN_CABINETS); repair one; the next stepBreakdowns tick may break another
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/cabinets.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `dispatch` routes the action to `applyWorkerRepair`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. The seeded-roll tests in the Global Constraints pass unchanged.
- [ ] **Step 5: Commit** `feat(sim): V4D workers repair random cabinet breakdowns`.

---

### Task 9: The worker brain and route planning (pure)

**Files:**
- Create: `src/world/navPlan.ts`, `src/world/workerBrain.ts`
- Test: `tests/world/navPlan.test.ts` (new), `tests/world/workerBrain.test.ts` (new)

**Interfaces:**
- **Consumes:** `SteerState`, `crowdHold`, `stepSteer`, `CrowdContext` (Task 1); `randomBreakdowns` (Task 8); `openJobTargets` (V4B); `SPILL_SPOTS`, `TRASH_BIN_COUNT`, `VENDING_MACHINE_COUNT`.
- **Produces** (V4F uses the priority-repair names):
  - `navPlan.ts`:
    - `planRoute(graph: readonly WaypointXZ[], from: XZ, to: XZ, canWalk: (a: XZ, b: XZ) => boolean): XZ[] | null`. It is Dijkstra over walkable edges. Off-graph ends connect through walkable segments, and a direct walk returns `[to]`. It returns null when the target is unreachable. The route ends with `to`.
    - `routeLength(from: XZ, route: readonly XZ[]): number`
  - `workerBrain.ts`:
    - the Workers constants in the value table, and `workerCount(shift: number): number`
    - `type WorkerJobKind = 'fix_cabinet' | 'empty_bin' | 'restock_vending' | 'mop_spill'` and `type WorkerProp = 'toolkit' | 'trash_bag' | 'crate' | 'mop'`
    - `interface WorkerSite { x: number; z: number; yaw: number }`
    - `interface WorkerSites { cabinets: readonly WorkerSite[]; bins: readonly WorkerSite[]; vending: readonly WorkerSite[]; spills: readonly WorkerSite[]; fridge: WorkerSite; disposal: WorkerSite; restSeats: readonly { seat: WorkerSite; approach: XZ }[] }`
    - `interface WorkerJobOptions { brokenSlots: readonly number[]; bins: readonly number[]; vending: readonly number[]; spills: readonly number[] }`
    - `workerJobOptions(state: GameState): WorkerJobOptions`. It lists `randomBreakdowns`, plus every bin, machine and spill index that is not the target of an open player job of its type.
    - `interface WorkerLeg { site: WorkerSite; seconds: number; prop: WorkerProp | null }` and `interface WorkerJob { kind: WorkerJobKind | 'priority'; target: number; legs: readonly WorkerLeg[] }`
    - `pickWorkerJob(rng: () => number, options: WorkerJobOptions, sites: WorkerSites): WorkerJob | null`. The legs are:
      - fix: `[anchor, toolkit]`
      - bin: `[bin stand, trash_bag], [disposal 2 s, trash_bag]`
      - restock: `[fridge 2 s, null], [machine stand, crate]`
      - mop: `[spot, mop]`
      The 5–15 s roll goes on the main leg.
    - `interface PriorityRepair { id: string; spot: WorkerSite; seconds: number; onDone: () => void }`
    - `interface WorkerNav { route(from: XZ, to: XZ): XZ[] | null; doorAhead(from: XZ, to: XZ): boolean }`. `doorAhead` is true while a closed door the worker may open is in the next metre. The nav opens it, and the worker waits that frame.
    - `type WorkerMode = 'resting' | 'walking' | 'working' | 'reporting' | 'watching'`
    - `interface WorkerAgent { id: string; x: number; z: number; yaw: number; mode: WorkerMode; job: WorkerJob | null; leg: number; timer: number; path: XZ[]; seat: number | null; seated: boolean; priority: PriorityRepair | null; prop: WorkerProp | null; steer: SteerState }`
    - `type WorkerEvent = { kind: 'repaired_cabinet'; slot: number; workerId: string } | { kind: 'priority_done'; id: string; workerId: string }`
    - `class WorkerBrain`:
      - `constructor(rng: () => number)`
      - `reset(count: number, sites: WorkerSites): void`: worker i seated on rest seat i, `resting`, with one rest draw each
      - `getAgents(): readonly Readonly<WorkerAgent>[]`
      - `step(dt: number, options: WorkerJobOptions, nav: WorkerNav, crowd?: CrowdContext): WorkerEvent[]`
      - `requestPriorityRepair(repair: PriorityRepair): void`, `cancelPriorityRepair(id: string): void`, `priorityRepairStatus(id: string): 'queued' | 'walking' | 'working' | null`
      - `startReport(id: string, target: XZ): boolean`, `endReport(id: string): void`, `cancelReport(id: string): void`, `reportWalkDone(id: string): boolean`
      - `turnToward(id: string, at: XZ): void`

Rules:
- **Rest:** standing up moves the worker to the seat's approach. A worker heading to rest takes the lowest free seat.
- **Claims:** the targets of every worker's current job. `pickWorkerJob` sees options minus the claims, so two workers never share a target.
- **A fix target gone** from `brokenSlots` before the work ends is dropped, and the worker goes to rest, with no event.
- **Finishing:**
  - A fix emits `repaired_cabinet`.
  - A priority repair calls `onDone()` once and emits `priority_done`.
  Either way the worker then goes to rest.
- **Priority:** the queue is assigned at the start of each `step`. The worker drops his job, stands up and walks, with the toolkit prop. A request no worker can route to stays queued. `cancelPriorityRepair` removes a queued request, or sends its worker to rest.
- **Movement:**
  - Each walking frame: `crowdHold` (if `crowd`), then `nav.doorAhead`, then advance at 1.6 m/s, then `stepSteer`.
  - On arrival he faces the site's yaw.
  - Resting, seated and working workers are `fixed`.
- **Reports:**
  - `startReport` is refused on a priority repair or while already reporting. Otherwise the worker drops his odd job and walks to the target.
  - `endReport` means `watching` for 3 s, then he walks to rest.
  - `cancelReport` sends him straight to rest.
- **`turnToward`:** `watching` for 2 s facing the point, then the walk or work resumes. It is ignored while reporting or on a priority repair.

- [ ] **Step 1: Write the failing tests.**

```ts
it('planRoute walks the graph around a wall and returns null when sealed off', () => {});
it('workerCount: 2 in shifts 1–4, 3 from shift 5', () => {});
it('workerJobOptions leaves out every open player job target', () => {
  // staged open take_trash on bin 2, restock_vending on 4, clean_spill on 6, repair on slot 9: bins without 2, vending without 4, spills without 6
});
it('a breakdown always comes first; otherwise one draw for the kind and one for the target', () => {
  // counting rng: with brokenSlots [7]: 2 draws (target, seconds), job fix_cabinet 7; without: 3 draws (kind, target, seconds)
});
it('a fix takes its rolled seconds on site and emits repaired_cabinet once', () => {
  // straight-line nav stub, seeded rng: arrival, then exactly leg.seconds (5–15) later one event; then resting
});
it('two workers never share a target', () => {});
it('a bin run carries the bag to the disposal; a restock takes a crate from the fridge', () => { /* legs, props, 2 s handoffs */ });
it('workers rest 15–30 s between jobs, and a new breakdown ends a rest at once', () => {});
it('a priority repair interrupts a resting worker and the nearest one goes', () => {
  // two workers 5 m and 20 m from the spot: the near one walks, works 30 s, onDone called once, priority_done once, then rests;
  // status queued → walking → working → null
});
it('a second request waits for a free worker; cancel drops it', () => {});
it('a worker on a priority repair refuses to report', () => {});
it('a reporter walks at customer speed, lingers 3 s and rests; the odd job is dropped', () => {});
it('turnToward holds 2 s, then the job resumes', () => {});
it('workers walk at 1.6 m/s and never faster', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/navPlan.test.ts tests/world/workerBrain.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. No `three` or rapier import; `WaypointXZ` and `GameState` are type-only imports.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4D worker brain and route planning`.

---

### Task 10: Workers in the arcade

**Files:**
- Create: `src/world/workers.ts`, `src/world/bystanders.ts`
- Modify: `src/world/assets.ts` (`AssetId` `maintenance_worker_npc`, `buildMaintenanceWorker`, `instantiate` case), `src/world/scene.ts` (`getWorkerSites`), `src/main.ts` (create, reset, update, events, door traffic `staff`, witness and report call sites, `bodies()`)
- Test: `tests/world/workers.test.ts` (new), `tests/world/headFaces.test.ts` (add `buildMaintenanceWorker`), `tests/ui/reporters.test.ts` (unchanged)

**Interfaces:**
- **Consumes:** Tasks 3, 5, 8 and 9.
- **Produces** (V4F uses the priority-repair methods):
  - `assets.ts`: `buildMaintenanceWorker(): THREE.Group`. It is `buildHumanoid({ shirt: 0xd9661a, pants: 0xd9661a, hat: 0x1f3a5f, headwear: 'cap' })` plus a 0.16 × 0.1 chest patch in `0xe6e6e6`.
  - `ArcadeWorld.getWorkerSites(): WorkerSites`, from the value-table rules. Cabinets are indexed by slot number. A bin with no clear stand throws at build time; the test pins all six.
  - `workers.ts`, `class WorkerManager`:
    - `static create(scene: THREE.Scene, assets: AssetRegistry, graph: readonly WaypointXZ[], world: InteractableManager, doors: GuardDoorControl, rng?: () => number): Promise<WorkerManager>`. It builds 3 meshes, hidden past the shift's count.
    - `reset(shift: number, sites: WorkerSites): void`
    - `update(dt: number, options: WorkerJobOptions, crowd?: CrowdContext): WorkerEvent[]`. It steps the brain with a `WorkerNav` built from `planRoute` over the worker graph. `canWalk` passes doors with `mayOpen('worker', …)`. `doorAhead` mirrors the guards' 1 m look-ahead and opens through `doors.open`. Then it poses the meshes:
      - seated (`COUCH_POSE`)
      - walking (`applyWalkPose`)
      - working (arms at −0.6)
      - the job's prop on the right hand
    - `getAgents(): readonly Readonly<WorkerAgent>[]` and `getBodies(): CrowdBody[]` (kind `worker`)
    - `findWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string): string | null` and `hasWitness(...)`: the customers' rule, never while `reporting`
    - delegates: `turnToward(id, eye)`, `getAgent(id)`, `startReport`, `endReport`, `cancelReport`, `reportWalkDone`, `requestPriorityRepair(repair: PriorityRepair): void`, `cancelPriorityRepair(id: string): void`, `priorityRepairStatus(id: string): 'queued' | 'walking' | 'working' | null`
    - `dispose(): void`: each shared geometry and material once
  - `bystanders.ts`:
    - `interface Bystanders { findWitness(eye, world, excludeId?): string | null; hasWitness(eye, world, excludeId?): boolean; turnToward(id, eye): void; getAgent(id): Readonly<XZ> | null; startReport(id, target): boolean; endReport(id): void; cancelReport(id): void; reportWalkDone(id): boolean }`
    - `createBystanders(customers: NpcManager, workers: WorkerManager | null): Bystanders`. Customers are asked first, then workers. Calls are routed by id: `worker_` goes to the workers.
  - `main.ts`:
    - `workers = await WorkerManager.create(…, world.getWorkerNavigationGraph(), …, { canOpen: (id) => mayOpen('worker', doorSpec(id)?.access ?? 'stall'), isOpen, open: (id) => { world?.openDoorForWorker(id); }, inDoorway })`
    - `workers.reset(state.shift, world.getWorkerSites())` beside every `resetGuards()`
    - In a shift, not paused, after `guards.update`: `for (const e of workers.update(dt, workerJobOptions(state), crowd)) if (e.kind === 'repaired_cabinet') applyAction({ type: 'WORKER_REPAIR_CABINET', slotIndex: e.slot })`
    - `updateOuterDoorTraffic`'s staff list is guards plus workers.
    - `bystanders` replaces `npcManager` at every witness and report call site: `hasWitness` in `settlePickpocket` and `settleGuardPickpocket`, `findCustomerWitness`, `turnToward`, `getAgent` in `reporterGuardDistance` and `startReporter`, `startReport`, `endReport`, `rerouteReporters` and `cancelReporter`.
    - Pickpocket targets stay customers and guards only.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a worker reads as a worker', () => {
  // shirt colour === pants colour 0xd9661a, cap headwear navy, chest patch present; not in the customer palette or the guard colours
});
it('2 workers in shift 1 and 3 in shift 5 start seated in the maintenance room', async () => {});
it('every worker site is clear and reachable on the worker graph', async () => {
  // all 48 cabinet anchors, 6 bin stands, 6 machine stands, 8 spill spots, fridge, disposal and 3 rest approaches:
  // 0.3 m disc clear in the static floor (cabinet anchors may touch their own cabinet), planRoute from node 50 not null
});
it('a worker opens the maintenance door, walks out to a broken cabinet, works with the toolkit and the slot is repaired', async () => {
  // real arcade, seeded rng, staged state broken[12] random: WORKER_REPAIR_CABINET dispatched once; broken[12] false
});
it('workers never open a stall door, never enter the employee room or its restroom', async () => {});
it('a repair in progress at the bell never lands', async () => {
  // worker working on slot 12 when handleShiftEnded runs: no WORKER_REPAIR_CABINET after it; next reset: seated, no job
});
it('a worker witnesses like a customer and reports to a guard', async () => {
  // within 8 m, facing, LOS: bystanders.findWitness → 'worker_0'; startReport walks him at 1.6 m/s; not while reporting
});
it('bystanders asks customers first, then workers, and routes calls by id', () => {});
it('a worker is solid, and steps aside for a blocked player', () => {});
it('dispose frees each shared geometry and material once', () => {});
```

Add `['maintenance worker', buildMaintenanceWorker]` to `BUILDERS` in `headFaces.test.ts`.

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4D maintenance workers fix, empty, restock, mop and witness`.

---

### Task 11: Browser smoke, screenshot and frame-rate scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4d/smoke-v4d.cjs`, `shots-v4d.cjs`, `perf-v4d.cjs`

- [ ] **Step 1: Write `smoke-v4d.cjs`**, based on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`.
  - Keep its header unchanged: the headless launch, the pointer-lock init script between `newPage` and `goto`, and the `window.qa` rewrite. Add `get workers(){return workers}` and `get people(){return people}` to the injected `qa`.
  - Give it lettered sections that can each run alone:
    - **A:** walk into a standing customer. The player stops at about 0.65 m; within 1.5 s the customer steps aside.
    - **B:** wedge between two machine players and press forward. By 3 s `qa.people.isSolid` is false for both, and the player gets through.
    - **C:** two customers staged at the West restroom door from both sides. One waits, and both are through within 4 s.
    - **D:** customers on one hall edge in both directions keep to their right.
    - **E:** caught and escorted. The player walks through his escort guard, and the guard is solid again after the escort.
    - **F:** a wanted player seen stepping into the West restroom, then hidden in a stall. A guard follows in, looks along the stalls, never opens one, and leaves within 7 s.
    - **G:** the camera report. With a guard at the desk and the player wanted under a camera, two guards head for the spot.
    - **H:** workers. Two in shift 1 and three in shift 5. A staged random breakdown is repaired by a worker with the toolkit, and the cabinet works again. Standing 1.5 m behind a worker shows no pickpocket prompt.
    - **I:** a worker witnesses a tamper and walks to a guard.
    - **J:** four guards in shift 1, five in shift 5.
    - **K:** Esc never opens Pause during any of the above.
- [ ] **Step 2: Write `shots-v4d.cjs`** (1280×720): a busy hall with lanes, a doorway queue, a worker at a cabinet with the toolkit, a worker with a trash bag, the workers resting on the bench, a guard searching the restroom. Write `perf-v4d.cjs`, based on `perf-v3c2.cjs`: shift 5 with the penalty tail, so 30 customers, 5 guards, the tail and 3 workers. It samples fps for 10 s at the spawn, in the hall, in the Token Tap and in the casino, and fails under 55.
- [ ] **Step 3: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them. The user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Why offsets, not new route code.**
  - Every manager's route logic (stalls, seats, doors, desk visits, the tail and the escort) has deep tests.
  - The crowd never edits a route. It adds a bounded offset to the logical position, and a hold that pauses route advance.
  - Without a `CrowdContext`, everything behaves exactly as before. Tasks 5–7 can therefore land one manager at a time.
- **Physical NPCs only stop the player.** Capsules are kinematic. NPCs never collide with each other physically: separation keeps them apart softly, as D1 asks ("ease apart"). That keeps rapier cheap with about 40 bodies.
- **The static grid comes from the recorded colliders.** One source of truth, no hand-made map. Doors are left out because their colliders toggle; doorways are chokepoints instead.
- **The registry comes before the bodies** (Task 3). Door traffic, chokepoints, the worker graph and the guards' follow-through all read it, and V4E only appends to it.
- **`investigateAt` and the camera clock are in V4D.** D3 needs them now, and V4F only adds callers.
- **The priority-repair API is in V4D, but nothing calls it yet.** V4F's power and camera repairs are its first users. Task 9 tests it fully.
- No other merges or splits.
