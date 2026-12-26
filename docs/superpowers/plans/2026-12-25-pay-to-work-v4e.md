# Pay to Work V4E — Staff Wing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open a staff wing behind the North wall (a corridor, the manager's office with a safe and a desk drawer, the prize stockroom, and the shell of the electrical room), turn the V3C2 key into a Security Keycard that opens three locked rooms, give guard pickpocketing one bar with radio, keycard and cash zones, add an evidence locker to the security room, make being seen in a locked room without a job pass sound a full alarm, add a Restock job, and build a casino restroom off the Lucky Lounge.

**Architecture:**
- **Sim first** (Tasks 1–2). Task 1 reshapes `PICKPOCKET_GUARD` around one bar (`guardBarZones`, `GuardLoot`) and renames the key to the Security Keycard in copy only. Task 2 adds `src/sim/staffWing.ts`: locked-room rules, job passes, the alarm, and the safe, drawer, stockroom and evidence payoffs. All of it is rng-injected, with no roll in `createInitialState` or `NEXT_SHIFT`.
- **Casino restroom** (Task 3). The West annex layout, turned half a turn, on the outside of the casino's east wall. `buildAnnex` and `populateStalls` take a `RestroomAnnexSpec` (`west`, `south`, `casino`) instead of `south: boolean`. Three stalls `casino_stall_door_0..2` join `ALL_STALL_DOOR_IDS`, so traffic, stall changes, loot and guards pick them up.
- **Staff wing** (Tasks 4–5). A pure data module, `src/world/staffWingLayout.ts`, holds every bound, door, spot and node. The builder, `src/world/staffWing.ts`, reuses V4B's `buildNorthAnnexShell` with the shell light turned off, and adds two wing lights, partitions, four hinged doors and the props. Doors and areas join V4D's registry; guard nodes are appended in `createGuardNavigationGraph`.
- **Play** (Tasks 6–8). `src/world/lockedRooms.ts` answers which keycard doors the player may open. `main.ts` swaps the security-room trespass and door alarm for one locked-room alarm, and `SecurityGuardManager.raiseAlarm` sends the guards. The safe is a DOM dial (`src/ui/safeDial.ts`). The drawer, stockroom crates and evidence locker are 2 s holds in `src/staffWingActions.ts`.
- **Restock job** (Task 9). The tenth job type, `restock_stockroom`, still two draws per job; the casino spill spot joins in the same task, so the seeded jobs are re-recorded once.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat 0.21, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, §3 V4E (E1–E6), with §4–§7 where they apply. V3D §3.6 supplies the casino restroom's detail; V4 wins on any conflict. Lines the spec marks *(controller call)* are carried as written. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4e`, stacked on `2026-12-25-pay-to-work-v4d`. Plan written at f179179.

**Builds on** (used by name):
- **V4A:** `MAX_CARRIED_DISGUISES = 2`, `disguiseCarryRefusal(player)`, `DISGUISE_CARRY_REFUSAL`; `src/world/stallLayout.ts` (`STALL_ZS`, `STALL_ANCHOR_X = -36.65`, `STALL_LOCAL`, `STALL_MIN_CLEAR_M`); `RESTROOM_ANNEX_BOUNDS`; `ArcadeWorld.getStallInteriorPoint`; the casino furnishing (couch, suit signs, palms, drinks cart, sconces) and the 48 slots.
- **V4B:** `CONTRABAND_TOOLS`, `NO_CONTRABAND`; the 9 `JOB_TYPES`, `JobItemKind`, `HeldItem`, `JOB_TAKE_ITEM` / `JOB_DELIVER_ITEM`, `jobTypeCap`, `JOB_ITEM_KIND`, `isItemJobType`, `JOB_ITEM_LABELS`, `heldItemHint`, `jobTask`, `jobCompletionToast`, `JobActions.updateItemHold`; `TOILET_COUNT = 10`; `SOUTH_ANNEX_ROOT`, `stallWorldPoint`; `buildNorthAnnexShell(scene, physics, interactables, bounds, look, westDoor?)`; `EMPLOYEE_RESTROOM_BOUNDS` and guard nodes 56–57; `PlayerRestroomZone`; `markerSpeedScale` on `PickpocketMinigame`; dispatch passes `rng` to new handlers.
- **V4D:** `src/world/doorRegistry.ts` (`DoorSpec`, `AreaSpec`, `DOOR_SPECS`, `AREA_SPECS`, `mayOpen`, `doorSpec`, `areaAt`, `isInStaffArea`, `doorChokepoints`, `followAreas`); `updateOuterDoorTraffic(agents, player, staff, dt, securityDoorUnlocked)`; `openDoorForWorker`; `createWorkerNavigationGraph`; `registerHingedDoor`; `STAFF_AREAS`; `SecurityGuardManager.investigateAt(spot, count, heading?)` and `alert(position, heading)`; `reportCameraSighting(eye)`; `bystanders` (customers and workers) at every witness site.

**Contract for V4F** (exact signatures in Tasks 2, 4, 5 and 6):
- `staffWingLayout.ts`: `ELECTRICAL_ROOM_BOUNDS`, `ELECTRICAL_DOOR_ID = 'electrical_door'`, `ELECTRICAL_MAIN_PANEL` and `ELECTRICAL_CAMERA_PANEL` (each `WingSpot`: `{ id, x, z, w, d, h, y, stand: SearchPoint }`), and `ELECTRICAL_CAMERA_MOUNT = { x, y, z, yaw, pitch }` for the 9th camera. V4E builds the panels' meshes and colliders but registers no interactable on them; V4F does.
- `src/sim/staffWing.ts`: `JOB_PASSES: Partial<Record<JobType, LockedRoomId>>` is empty in V4E. V4F adds `restore_power: 'electrical_room'`; `hasJobPass` and `canEnterLockedRoom` then honour it with no other change.
- `stealthFlow.ts` `lockedRoomTrespass(...)` and `main.ts`'s `checkLockedRooms` are the trespass check; V4F does not change them.
- `ArcadeWorld.getStaffWingLights(): { lights: readonly THREE.PointLight[]; panels: readonly THREE.Mesh[] }` for V4F's lighting controller.

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- **Pure world data:** `staffWingLayout.ts` and `lockedRooms.ts` import no `three` and no rapier (`import type` is allowed).
- **Seeded runs keep their values.** No roll is added to `createInitialState` or `NEXT_SHIFT`. New draws happen only inside actions (`PICKPOCKET_GUARD` cash, `SAFE_CRACK`, `STOCKROOM_TAKE` disguise). Job generation keeps exactly two draws per job. These tests pass, and only Task 9 re-records anything (`jobs`, and `broken` if it moves, in the first one):
  - `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`
  - `tests/sim/jobs.test.ts` `draws exactly two values per job`
  - `tests/sim/fence.test.ts` `the fence is drawn just before the purses`
  - `tests/sim/purses.test.ts` `is drawn after every other roll`
  - Task 3's 25th scavenge spot changes which spots are picked but not the draw count (`generateScavenge` draws independently of the pool size), so no pinned value moves.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes the safe dial and every hold without opening Pause.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:**
  - The floor collider top stays at y = -0.05; the casino annex gets its own floor box at the same top.
  - Solid props get accurate colliders and occluders.
  - Every nav-graph edge stays walkable (`InteractableManager.canWalk`), and all 25 `SCAVENGE_SPOTS` stay registered.
- **Lifecycle and GPU:**
  - The safe dial and every wing hold end on timer expiry, `handleShiftEnded`, `handleRestartRun` and a shakedown start.
  - The alarm ends with the shift, a restart, a shakedown's resolve and an outfit change.
  - No per-frame canvas redraw (the dial redraws only when its pointer moves, as a DOM transform).
  - The wing builder frees its shared geometries and materials once in `ArcadeWorld.dispose`.
- **Performance:** this slice adds 3 `PointLight`s (2 in the wing, 1 in the casino restroom) and no shadow caster. 55 fps or more in the casino and the wing.
- **Scope:** no V2B online multiplayer. Nothing from V4F: no power cut, no outage, no camera sabotage, no Restore Power job, no 9th camera, no panel interaction.
- **Browser tests (the user's hard rule):**
  - Agents do not run a browser, and do not start or stop a server, unless the user says so for that run.
  - With the go-ahead, run only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`, after `node .superpowers/sdd/check-browser-scripts.cjs` passes.
  - Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads.
  - Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

### Value table

**Keycard and the guard bar** (`config.ts`, `crime.ts`, `contraband.ts`)

| Item | Value | Task |
|---|---|---|
| Zones | `GUARD_BAR_ZONE_PERCENT = { radio: 8, keycard: 6, cash: 8 }`, `GUARD_BAR_BUST_GAP_PERCENT = 6`; layout `bust \| radio \| bust \| keycard \| bust \| cash \| bust`; the edge busts split the rest evenly. `GUARD_KEY_ZONE_PERCENT` is removed | 1 |
| Ends (Sticky Fingers L0 / L1 / L2, loot × 1 / 1.25 / 1.5, gaps fixed) | L0 `[33, 41, 47, 53, 59, 67, 100]`; L1 `[30.25, 40.25, 46.25, 53.75, 59.75, 69.75, 100]`; L2 `[27.5, 39.5, 45.5, 54.5, 60.5, 72.5, 100]`. Marker speed as today (`markerSpeedScaleByLevel`) | 1 |
| Swept press | the best zone the swept span touches, ranked keycard > cash > radio > bust | 1 |
| Loot | radio → `pockets.radios + 1`; keycard → `pockets.securityKeys` `{ shift }`; cash → one draw, `100 × between(GUARD_CASH_DOLLARS = [3, 12])` cents, added to cash and `crime.stolenCashCents`. Bust → no loot, wanted, the world starts the shakedown | 1 |
| Once per guard | every `PICKPOCKET_GUARD` adds the guard to `security.guardsLifted` (renamed from `keysLifted`), bust included | 1 |
| Dez | radio `RADIO_PRICE_CENTS = 800`, clean cash *(plan call)*; keycards as today: `KEY_PRICE_VALID_CENTS = 200`, `KEY_PRICE_EXPIRED_CENTS = 100` | 1 |
| Radios | not contraband; a shakedown keeps them; not lockable; kept across shifts *(plan call)* | 1 |
| Names | copy only: `Security Keycard (valid)` / `(expired)`; code keeps `SecurityKey` and `securityKeys` *(plan call)* | 1 |

**Wing payoffs and the alarm** (`src/sim/staffWing.ts`, `config.ts`)

| Item | Value | Task |
|---|---|---|
| Locked rooms | `LockedRoomId = 'security_room' \| 'manager_office' \| 'electrical_room'`. Entry: a keycard valid this shift, or an open job of a type whose `JOB_PASSES` entry is that room. `JOB_PASSES` is `{}` in V4E | 2 |
| Safe | `SAFE_PAYOUT_DOLLARS = [15, 40]`, one draw, once a shift; stolen cash *(plan call)*; `witnessed` marks wanted *(plan call)* | 2 |
| Drawer | 1 Override Card a shift (`staff.overrideCards + 1`), 2 s hold, `witnessed` marks wanted | 2, 8 |
| Stockroom | once a shift: `STOCKROOM_TICKETS = 150` as stolen tickets *(plan call)*, or one draw over the locked disguises (`DISGUISE_IDS` not in `wardrobe.unlocked`, in id order). A carry refusal or no locked disguise refuses and does not spend the shift's take. `witnessed` marks wanted *(plan call)* | 2, 8 |
| Evidence | `SECURITY_SHAKEDOWN_BEGIN` adds what it confiscates: `min(cash, stolenCash)` cents, `min(tickets, stolenTickets)` tickets, all wallets. Never the resolve's cut, never contraband. `EVIDENCE_TAKE` returns everything as stolen loot; `witnessed` marks wanted. Cleared at `NEXT_SHIFT` | 2 |
| Alarm | `TRESPASS_ALARM`: marks the equipped outfit wanted and sets `crime.alarmOutfit = equipped`. Active while `alarmOutfit === wardrobe.equipped` *(plan call: it follows the outfit, as wanted does)*. A failed resolve under it takes `SHAKEDOWN_ALARM_CUT_RATE = 1` of cash; a pass pays the usual fee. Any resolve clears it | 2 |
| Holds | `WING_HOLD_SECONDS = 2` (drawer, crates, evidence); the hold breaks beyond `WING_HOLD_RANGE_M = 1.2` of the stand | 2, 8 |

**Casino restroom** (`stallLayout.ts`, `casinoRestroom` spec in `scene.ts`)

| Item | Value | Task |
|---|---|---|
| Placement | the West layout turned π: world = `(CASINO_ANNEX_ROOT.x − lx, CASINO_ANNEX_ROOT.z − lz)`, `CASINO_ANNEX_ROOT = { x: -2.0, z: -12.5 }`; stalls `CASINO_STALL_LAYOUT_KS = [1, 2, 3]` → world z 0.4, −1.5, −3.4 | 3 |
| Bounds | `CASINO_RESTROOM_BOUNDS = { minX: 29.0, maxX: 36.1, minZ: -5.9, maxZ: 1.5, doorZMin: -2.9, doorZMax: -1.1 }`; the third `RESTROOM_AREAS` rect | 3 |
| Shell | own floor box centre (32.72, -0.3, -2.2), half (3.72, 0.25, 4.04); the casino east wall and its lower gold trim split around the doorway with a lintel; sign `RESTROOM` 1.6 m at y 3.05; vanity with 2 sinks, counter centre (29.72, -4.8), sinks at z −4.3 and −5.3 | 3 |
| Light | `casino_restroom_light`: `PointLight(0xfff1dc, 14, 10, 1.25)` at (32.5, 3.45, -2.2) | 3 |
| Doors | `casino_restroom_door` public, doorway (29.17, -2.0), area `casino_restroom`; `casino_stall_door_${0\|1\|2}` stall, `ALL_STALL_DOOR_IDS` indices 10–12 | 3 |
| Area | `casino_restroom`: restroom, customers ✓, workers ✓, follow ✓; points (30.2, -2.0, π/2), (31.4, 0.4, π/2), (31.4, -3.4, π/2) | 3 |
| Customer nodes | 59 front (27.6, -2.0) ↔ 30; 60 entry (30.2, -2.0) ↔ 59, 62, 63; spine 61 (31.4, 0.4), 62 (31.4, -1.5), 63 (31.4, -3.4) chained; interiors 64–66 at x 34.9, the spine's z, each with its `stallId` | 3 |
| Guard nodes | 58 front ↔ the guard twin of customer node 30; 59 entry; 60–62 spine. The derived part of the guard graph skips customer nodes ≥ 59, so 49–57 keep their indices | 3 |
| Visits | a customer whose need fires inside `CASINO_AREA` uses the casino annex; others pick as today; a full annex falls back to today's pick *(plan call)* | 3 |
| Toilets | `TOILET_COUNT` stays 10: casino toilets and sinks are not job targets *(plan call)* | 3 |
| Scavenge | spot 24 at (29.7, 0.92, -4.3), zone `restroom`, label `by the sink`; 25 spots | 3 |
| Spill | `SPILL_SPOTS` gains (31.2, -0.5) area `restrooms`; `SPILL_SPOT_COUNT` 8 → 9 | 9 |

**Staff wing** (`src/world/staffWingLayout.ts`)

| Item | Value | Task |
|---|---|---|
| Bounds | `STAFF_WING_BOUNDS = { minX: -30.66, maxX: -17.5, minZ: -29.3, maxZ: -23.0, doorXMin: -20.25, doorXMax: -18.75, doorHeight: 2.6 }`; shell look sign `STAFF ONLY`, `light: false` | 4 |
| Corridor | z −23.5..−25.5; partition z −25.7..−25.5 | 4 |
| Rooms | electrical x −30.66..−26.3; partition −26.3..−26.1; office −26.1..−21.8; partition −21.8..−21.6; stockroom −21.6..−17.5; all z −25.7..−29.3 | 4 |
| Room doors | frame 1.5, clear 1.38, `roomZ = -25.72`, `NorthWallDoorSpec`: `electrical_door` centre x −28.5 hinge east; `office_door` −22.9 hinge west; `stockroom_door` −19.5 hinge east. Signs `ELECTRICAL`, `MANAGER`, `STOCKROOM` | 4 |
| Registry | `staff_wing_door` staff (-19.5, -23.25) → `staff_wing`; `stockroom_door` staff (-19.5, -25.6) → `prize_stockroom`; `office_door` keycard, `autoCloseSeconds: 4` (-22.9, -25.6) → `manager_office`; `electrical_door` keycard, 4 s (-28.5, -25.6) → `electrical_room`; `security_door` → `keycard` | 4 |
| Areas | `staff_wing` (staff_room, rect x −30.66..−17.5 z −25.5..−23.0, ✗ ✓ ✓, points (-19.5, -24.5, −π/2), (-22.9, -24.5, −π/2), (-28.5, -24.5, −π/2)); `prize_stockroom` (staff_room, ✗ ✓ ✓, (-19.5, -27.5, π)); `manager_office` (locked_room, ✗ ✓ ✓, (-22.9, -27.5, π)); `electrical_room` (locked_room, ✗ ✓ ✓, (-28.5, -27.5, π)); all wait (-19.5, -21.2). `security_room` `guardFollow` → true. Guards follow into every room; only stall doors stop them *(plan call, per spec)* | 4 |
| Guard nodes | 63 front (-19.5, -21.2) ↔ 16's guard twin; 64 (-19.5, -24.5) ↔ 63; 65 (-22.9, -24.5) ↔ 64; 66 (-28.5, -24.5) ↔ 65; 67 stockroom (-19.5, -27.5) ↔ 64; 68 office (-22.9, -27.5) ↔ 65; 69 electrical (-28.5, -27.5) ↔ 66 | 4 |
| Patrols | skip every node inside a `locked_room` area (53–55, 68, 69); the corridor and stockroom are patrolled | 4 |
| Lights | `staff_wing_light_east` `PointLight(0xfff1dc, 10, 8, 1.3)` at (-21.0, 2.9, -26.4); `staff_wing_light_west` `(0xfff1dc, 10, 7, 1.3)` at (-28.4, 2.9, -26.9); an emissive ceiling panel under each | 4 |
| Electrical | `ELECTRICAL_MAIN_PANEL` x −29.6, 1.0 w × 1.6 h × 0.3 d, front z −29.0, y 0.6..2.2, stand (-29.6, -28.2, π); `ELECTRICAL_CAMERA_PANEL` x −27.6, 0.8 × 1.2 × 0.25, y 0.9..2.1, stand (-27.6, -28.2, π); `ELECTRICAL_CAMERA_MOUNT = { x: -26.65, y: 2.8, z: -26.05, yaw: -2.557, pitch: -0.471 }` | 4 |
| Office | desk x −25.8..−24.2 z −28.45..−27.75 h 0.76, chair (-25.0, -28.95); `office_desk_drawer` on the desk's south face *(plan call)*, stand (-25.0, -27.0); `office_safe` x −22.45..−21.85 z −29.25..−28.65 h 0.9, stand (-22.15, -27.8) | 5 |
| Stockroom | shelves x −21.4..−17.7 z −29.3..−28.8 h 2.2; `stockroom_ticket_crate` (-20.9, -28.45) 0.7 × 0.6 × 0.6, stand (-20.9, -27.6); `stockroom_disguise_crate` (-18.3, -28.45), stand (-18.3, -27.6); `stockroom_boxes` (-21.2, -26.9) 0.6 × 0.9 h × 0.8, stand (-20.5, -27.0) | 5 |
| Evidence locker | security room x 13.55..14.45 z −23.0..−22.5 h 1.9, `evidence_locker`, stand (14.0, -21.7) | 5 |

**Play** (`lockedRooms.ts`, `staffWingActions.ts`, `safeDial.ts`)

| Item | Value | Task |
|---|---|---|
| Keycard doors | `KEYCARD_DOORS: Record<KeycardDoorId, LockedRoomId>`: `security_door` → `security_room`, `office_door` → `manager_office`, `electrical_door` → `electrical_room`. Always open from inside the room | 6 |
| Locked prompt | `KEYCARD_DOOR_LOCKED_PROMPT = 'Staff only — keycard required'` (replaces `SECURITY_DOOR_LOCKED_PROMPT`) | 6 |
| Trespass | in a locked room, no job pass for it, not escorted, alarm not active, and `securitySees(eye)` → alarm. Wanted or not *(plan call)* | 6 |
| Door alarm | R21 for all three doors: entering a locked room without keycard or pass, unescorted → the same alarm *(plan call)*. Toast `Door alarm! You don't have a keycard.` | 6 |
| Alarm response | `guards.raiseAlarm(at, heading)`: every guard but the escort, the monitoring guard (R8) and one mid-shakedown runs to the spot *(plan call: the monitor stays)*; `sound.playAlarm()` (two-tone, 1.2 s); toast `INTRUDER ALERT! Every guard is on the way.` (4 s); TVs show `INTRUDER ALERT` while active, ahead of the wanted poster | 6 |
| Safe dial | 3 numbers, dial 0–99, one turn `SAFE_DIAL_TURN_SECONDS = 3.0`, window `SAFE_WINDOW_NUMBERS = 8` wide, direction flips after each hit, a miss locks 0.5 s, limit `SAFE_TIME_LIMIT_SECONDS = 15` *(plan call; about 10 s played well)*. Targets from the world's rng | 7 |

## Review Focus

1. **Trapped in a locked room.** A keycard door always opens from inside, keycard or not, expired or confiscated. The auto-close never shuts a door on the player or a guard in its sweep. (Task 6 `a keycard door always opens from inside`.)
2. **The alarm's end.** The alarm ends on a clean outfit change, at the shift's end, on a restart, and on any shakedown resolve. A failed resolve under it takes all cash; a pass pays only the usual fee; without it a failure keeps today's 50%. (Task 2 `the alarm follows the outfit and ends with the shakedown and the shift`.)
3. **Once per guard, bust included.** A bust, a radio, a keycard and cash each spend the guard for the shift. A bust gives nothing and marks wanted. Only the cash zone draws. (Task 1 `once per guard per shift, whichever zone`.)
4. **The evidence locker holds loot only.** A shakedown on a player with clean cash, stolen cash, stolen tickets, wallets, a Skimmer and a keycard puts only the stolen cash, stolen tickets and wallets in it. The resolve's cut never lands there. Taking it back makes it stolen loot again. (Task 2 `the evidence locker holds loot only`.)
5. **The stockroom at the carry limit.** With two disguises carried, or nothing left locked, the disguise crate refuses with the reason and the shift's take is not spent, so the tickets are still there. (Task 2 `a refused disguise does not spend the stockroom`.)

Also pinned by tests:
- guards follow into the locked rooms and the wing, never into a casino stall (Task 4, Task 3)
- no camera sees into the casino restroom (Task 3)
- a prize box in hand at the bell is gone next shift (Task 9)
- the safe dial's Esc pays nothing and leaves the safe crackable (Task 7)

---

### Task 1: Sim — the Security Keycard and the guard bar

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/types.ts`, `src/sim/crime.ts`, `src/sim/contraband.ts`, `src/sim/fence.ts`, `src/sim/engine.ts` (dispatch passes `rng`; `keysLifted` → `guardsLifted`), `src/minigames/pickpocket.ts`, `src/stealthFlow.ts`, `src/ui/inventoryModel.ts`, `src/ui/fenceModel.ts`, `src/fenceActions.ts`, `src/ui/shiftReport.ts`, `src/ui/lockerModel.ts`, `src/world/interactables.ts` (copy), `src/main.ts` (`settleGuardPickpocket`, `startGuardPickpocket`)
- Test: `tests/sim/guardBar.test.ts` (new); `tests/sim/contraband.test.ts`, `tests/sim/fence.test.ts`, `tests/ui/inventory.test.ts`, `tests/ui/locker.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/ui/uiViews.test.ts`, `tests/ui/fence.test.ts` (copy updates only)

**Interfaces — Produces:**
- `types.ts`: `type GuardLoot = 'bust' | 'radio' | 'keycard' | 'cash'`; `pockets.radios: number` (0 at the run's start, kept by `NEXT_SHIFT`); `GameState.security.guardsLifted: string[]`; action `{ type: 'PICKPOCKET_GUARD'; playerId; guardId: string; loot: GuardLoot; witnessed?: boolean }`; `FENCE_SELL` gains `{ kind: 'radio' }`.
- `crime.ts`: `interface GuardBarZone { end: number; loot: GuardLoot }`; `guardBarZones(stickyLevel: number): GuardBarZone[]` (7 zones, the value-table ends). `PickpocketZone.prize` is `0 | 25 | 50` again.
- `contraband.ts`: `applyGuardPickpocket(state, action, rng): GameState`. Refused (state unchanged) if the guard is in `guardsLifted`. Cash draws exactly once; nothing else draws.
- `pickpocket.ts`: `PickpocketMinigame` takes `{ kind: 'guard', zones: GuardBarZone[] }` for guards; title `Pickpocket / Security Guard`; zone classes `pocket-zone--${loot}`; a legend row `Radio · Keycard · Cash`; `finish` reports `number | GuardLoot | null` (null on Esc).
- `stealthFlow.ts`: `guardLiftOutcome(loot: GuardLoot, cashCents: number, witnessed: boolean): { toast: string; wanted: boolean; shakedown: boolean }`. Toasts: `Lifted a Security Keycard.`, `Lifted a guard radio. Dez pays $8.00 for it.`, `Lifted $X.XX from the guard.`; seen suffix ` ... but someone saw you! Security has your description.`; `GUARD_LIFT_BUSTED_TOAST = 'Busted lifting from a guard!'`. `confiscationToast` says `Security took n security keycard(s).`
- `inventoryModel.ts`: `securityKeyLabel` → `Security Keycard (valid)` / `Security Keycard (expired)`; a radio row `Guard Radio ×n` with detail `Dez pays $8.00 each` when `radios > 0`.
- `fenceModel.ts`: a `Sell Guard Radio — $8.00` row while `radios > 0`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('guardBarZones: the value-table ends at each Sticky Fingers level', () => {
  // L0 [33,41,47,53,59,67,100] loot order bust,radio,bust,keycard,bust,cash,bust; L1 and L2 as the table
});
it('the swept press takes the best zone it touches: keycard > cash > radio > bust', () => {});
it('once per guard per shift, whichever zone', () => {
  // for each loot: first dispatch lands, second on the same guard returns the same state object; a bust adds the guard too
});
it('a bust gives nothing and marks wanted; a witnessed success marks wanted; an unseen success does not', () => {});
it('cash draws once and lands as stolen cash; radio and keycard draw nothing', () => {
  // counting rng: cash → 1 call, 100*between([3,12]) cents added to cashCents and crime.stolenCashCents; others → 0 calls
});
it('a shakedown takes the keycard and guard-lift cash, keeps radios, and sets the penalty for the keycard', () => {});
it('Dez buys a radio for $8.00 clean and keycards at $2.00 / $1.00', () => {});
it('radios survive NEXT_SHIFT; guardsLifted resets', () => {});
it('copy: Security Keycard labels, confiscation, lift toasts', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/guardBar.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. `main.ts` builds the minigame from `guardBarZones(stickyLevel)` with `markerSpeedScale` as today, dispatches `PICKPOCKET_GUARD` with the loot (Esc dispatches nothing and spends nothing), and starts the shakedown on `shakedown: true`. Update the copy tests; keep every other assertion.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4E Security Keycard and the one-bar guard lift`.

---

### Task 2: Sim — locked rooms, job passes, the alarm and the wing payoffs

**Files:**
- Create: `src/sim/staffWing.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/crime.ts` (`SECURITY_SHAKEDOWN_BEGIN` records evidence; `resolveShakedown` under the alarm), `src/sim/engine.ts` (dispatch; `createSecurityState()` at both resets)
- Test: `tests/sim/staffWing.test.ts` (new)

**Interfaces — Produces:**
- `types.ts`:
  - `GameState.security: { guardsLifted: string[]; safeCracked: boolean; drawerTaken: boolean; stockroomTaken: boolean; evidence: { cashCents: number; tickets: number; wallets: Wallet[] } }`
  - `crime.alarmOutfit: DisguiseId | null` (null in `createCrimeState`)
  - actions: `{ type: 'SAFE_CRACK'; playerId; witnessed?: boolean }`, `{ type: 'DESK_DRAWER_TAKE'; playerId; witnessed?: boolean }`, `{ type: 'STOCKROOM_TAKE'; playerId; choice: 'tickets' | 'disguise'; witnessed?: boolean }`, `{ type: 'EVIDENCE_TAKE'; playerId; witnessed?: boolean }`, `{ type: 'TRESPASS_ALARM'; playerId }`
- `staffWing.ts`:
  - `type LockedRoomId = 'security_room' | 'manager_office' | 'electrical_room'`; `LOCKED_ROOMS: readonly LockedRoomId[]`
  - `JOB_PASSES: Partial<Record<JobType, LockedRoomId>> = {}`
  - `hasJobPass(state, playerId, room): boolean`: an open job (not done) of a type mapped to `room`
  - `canEnterLockedRoom(state, playerId, room): boolean`: `hasValidSecurityKey || hasJobPass`
  - `isAlarmActive(player): boolean`: `crime.alarmOutfit !== null && crime.alarmOutfit === wardrobe.equipped`
  - `createSecurityState(): GameState['security']`
  - `stockroomRefusal(player, choice): string | null`: `'Stockroom already raided this shift'`, `disguiseCarryRefusal(player)`, or `'No new outfits in stock'`
  - `applyStaffWing(state, action, rng): GameState`. Every action is refused outside the shift phase and once its flag is set. `EVIDENCE_TAKE` is refused while the evidence is empty.
- `config.ts`: `SAFE_PAYOUT_DOLLARS = [15, 40]`, `STOCKROOM_TICKETS = 150`, `WING_HOLD_SECONDS = 2`, `WING_HOLD_RANGE_M = 1.2`, `SHAKEDOWN_ALARM_CUT_RATE = 1`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a keycard valid this shift opens every locked room; an expired one opens none', () => {});
it('a job pass opens only its room', () => {
  // patch JOB_PASSES.repair = 'manager_office' in the test (restore after): an open repair job → manager_office only; done job → none
});
it('the safe pays once a shift with one draw, as stolen cash', () => {
  // counting rng: 1 call; 1500..4000 cents; second SAFE_CRACK returns the same state
});
it('the drawer gives one Override Card a shift; witnessed marks wanted', () => {});
it('the stockroom gives 150 stolen tickets or one locked disguise, once a shift', () => {});
it('a refused disguise does not spend the stockroom', () => {
  // two carried → refusal text, stockroomTaken false, then 'tickets' works; all unlocked → 'No new outfits in stock'
});
it('the evidence locker holds loot only', () => {
  // cash 1000 (stolen 400), stolenTickets 30, 2 wallets, skimmer held, a keycard → BEGIN → evidence {400, 30, 2 wallets};
  // RESOLVE fail → evidence unchanged; EVIDENCE_TAKE → cash +400, stolenCash +400, tickets +30, stolenTickets +30, wallets back; evidence empty
});
it('evidence taken while seen marks wanted; empty evidence is refused; NEXT_SHIFT clears it', () => {});
it('the alarm follows the outfit and ends with the shakedown and the shift', () => {
  // TRESPASS_ALARM → wanted + active; EQUIP_DISGUISE to a clean outfit → inactive; equipping the alarmed outfit again → active
  // (alarmOutfit stays until a resolve or the shift ends); RESOLVE pass → cleared, fee only; NEXT_SHIFT and restart → null
});
it('a failed shakedown under the alarm takes all cash; without it, 50%', () => {});
it('no roll is added to createInitialState or NEXT_SHIFT', () => { /* counting rng equal before/after this task's state shape */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/staffWing.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The stockroom disguise joins `wardrobe.unlocked` the way V4A counts a carried disguise. `resolveShakedown` takes `alarm: boolean` and clears `alarmOutfit` on every resolve.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS; the four pinning tests pass with no re-record.
- [ ] **Step 5: Commit** `feat(sim): V4E locked rooms, job passes, alarm and wing payoffs`.

---

### Task 3: World — the casino restroom

**Files:**
- Modify: `src/world/stallLayout.ts`, `src/world/scene.ts` (`buildAnnex`, `populateStalls`, `annexFrame`, `getPlayerRestroom`, `getPlayerStallState`, `getStallDoorCenter`, the customer and guard graphs, the east wall split), `src/world/areas.ts`, `src/world/restroomTraffic.ts`, `src/world/interactables.ts` (`DoorInteractableId`, `isDoorInteractableId`, `OUTER_DOOR_LABELS`), `src/world/doorRegistry.ts`, `src/world/scavengeSpots.ts`, `src/sim/config.ts` (`SCAVENGE_SPOT_ZONES` gains `'restroom'`)
- Test: `tests/world/casinoRestroom.test.ts` (new); `tests/world/scavengeSpots.test.ts`, `tests/world/scavengeProps.test.ts`, `tests/sim/scavenge.test.ts` (24 → 25); `tests/world/doorRegistry.test.ts` (`doorChokepoints` lists seven)

**Interfaces — Produces:**
- `stallLayout.ts`: `type AnnexId = 'west' | 'south' | 'casino'`; `CASINO_ANNEX_ROOT`; `CASINO_STALL_LAYOUT_KS = [1, 2, 3] as const`; `annexWorldPoint(annex, layout: XZ): XZ` and `annexLayoutPoint(annex, world: XZ): XZ` (the South mapping as V4B, the casino one as the table); `casinoStallWorldPoint(i: 0 | 1 | 2, localAlong: number): XZ`; `CASINO_RESTROOM_BOUNDS`.
- `scene.ts`: `interface RestroomAnnexSpec { annex: AnnexId; stallKs: readonly number[]; doorId: OuterDoorId; stallDoorId(i: number): StallDoorId; sinks: readonly number[]; light: { name: string; intensity: number; distance: number } }`; `buildAnnex(scene, physics, interactables, doors, spec)` and `populateStalls(..., spec)`; the West and South calls pass their specs and build exactly what they build today.
- `restroomTraffic.ts`: `StallDoorId` gains `` `casino_stall_door_${0 | 1 | 2}` ``; `ALL_STALL_DOOR_IDS` appends them (indices 10–12); `annexOf(id): AnnexId`.
- `areas.ts`: `RESTROOM_AREAS[2] = CASINO_RESTROOM_BOUNDS` rect; `RestroomZone` gains `'casino_restroom'`; `PlayerStallState.restroom` gains `'casino'`.
- `doorRegistry.ts`: `AreaId` gains `'casino_restroom'`; the door, stall-door and area rows of the table.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the casino annex mirrors the West layout half a turn', () => {
  // annexWorldPoint('casino', {x:-32.2,z:-10.5}) ≈ (30.2,-2.0); round-trip annexLayoutPoint; stalls at z 0.4,-1.5,-3.4
});
it('builds three casino stalls with doors that open and lock like the others', async () => {});
it('the West and South annexes are unchanged', async () => { /* collider boxes of both annexes equal a snapshot taken before the refactor */ });
it('the doorway is clear: wall, trim and lintel split, TV, sconces and slots untouched', async () => {});
it('every new customer and guard edge is walkable; guard nodes 49–57 keep their positions', async () => {});
it('guards search the casino restroom from the spine and never enter a stall', async () => {});
it('a casino customer visits the casino restroom and uses a casino stall', () => {});
it('getPlayerRestroom and getPlayerStallState report the casino restroom and its stalls', async () => {});
it('pocketAreaAt counts the casino restroom as restroom', () => {});
it('no camera sees into the casino restroom', async () => { /* securityCamerasSee false at entry, spine and each interior */ });
it('the 25th scavenge spot sits by the casino sink and is registered', async () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/casinoRestroom.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Refactor `buildAnnex` / `populateStalls` / `annexFrame` to `RestroomAnnexSpec` first and run the West/South snapshot test green before adding the casino. Then the casino spec: sinks at layout z −8.2 and −7.2, stalls at layout ks 1–3, the shell walls trimmed to `CASINO_RESTROOM_BOUNDS`, the door hinged at its north jamb and swinging into the annex. Split `perimeter(29.17, 0, .34, 34.68)` and the lower gold trim at z −2.9..−1.1, with a lintel from y 2.6 to the wall top. Update the 24 → 25 counts.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4E casino restroom off the Lucky Lounge`.

---

### Task 4: World — the staff wing shell, doors, nav and lights

**Files:**
- Create: `src/world/staffWingLayout.ts`, `src/world/staffWing.ts`
- Modify: `src/world/northAnnex.ts` (`NorthAnnexLook.light?: boolean`, default true), `src/world/scene.ts` (North wall doorway at the wing; `createGuardNavigationGraph` nodes 63–69; `ArcadeWorld.getStaffWingLights()`; `dispose`), `src/world/interactables.ts` (`OuterDoorId` gains `staff_wing_door`, `stockroom_door`, `office_door`, `electrical_door`; labels `Staff Only`, `Stockroom`, `Manager's Office`, `Electrical Room`), `src/world/doorRegistry.ts`, `src/world/securityGuards.ts` (patrol exclusion), `src/reporters.ts` (order)
- Test: `tests/world/staffWing.test.ts` (new); `tests/world/doorRegistry.test.ts` (eleven chokepoints), `tests/ui/reporters.test.ts` (four new areas after the employee restroom), `tests/world/securityGuards.test.ts`

**Interfaces — Produces:**
- `staffWingLayout.ts` (pure):
  - `STAFF_WING_BOUNDS`, `STAFF_WING_CORRIDOR: Rect`, `ELECTRICAL_ROOM_BOUNDS: Rect`, `MANAGER_OFFICE_BOUNDS: Rect`, `PRIZE_STOCKROOM_BOUNDS: Rect`
  - `interface WingDoor { id: OuterDoorId; centreX: number; hinge: 'east' | 'west'; sign: string }`; `WING_ROOM_DOORS: readonly WingDoor[]`; `ELECTRICAL_DOOR_ID = 'electrical_door'`
  - `interface WingSpot { id: string; x: number; z: number; w: number; d: number; h: number; y: number; stand: SearchPoint }`; `ELECTRICAL_MAIN_PANEL`, `ELECTRICAL_CAMERA_PANEL`; `ELECTRICAL_CAMERA_MOUNT`
  - `WING_GUARD_NODES: readonly { x: number; z: number }[]` (63–69 in order) and `WING_GUARD_EDGES`
- `staffWing.ts`: `buildStaffWing(scene, physics, interactables, doors): { lights: THREE.PointLight[]; panels: THREE.Mesh[]; dispose(): void }`. Shell via `buildNorthAnnexShell(…, STAFF_WING_BOUNDS, { sign: 'STAFF ONLY', …, light: false })`; partitions as walls with colliders and occluders; three room doors via `registerHingedDoor`; the electrical panels' meshes and colliders.
- `doorRegistry.ts`: `AreaId` gains `'staff_wing' | 'prize_stockroom' | 'manager_office' | 'electrical_room'`; the registry rows of the table; `isLockedRoomNode(p: XZ): boolean` (inside a `locked_room` area).
- `securityGuards.ts`: patrol picks skip `isLockedRoomNode` (replaces `isSecurityRoomNode`).

- [ ] **Step 1: Write the failing tests.**

```ts
it('the wing fits behind the North wall: west of the employee restroom, inside the floor', () => {
  // STAFF_WING_BOUNDS.maxX + 0.34 <= EMPLOYEE_RESTROOM_BOUNDS.minX - 0.34 + 0.02 tolerance; minX - 0.34 >= -31.0; no overlap with any annex bound
});
it('the STAFF ONLY doorway is in the North wall at x < -17.5 and walkable', async () => {});
it('three rooms off one corridor, each behind its own hinged door', async () => {});
it('every wing door is registered with the table access, the keycard doors auto-close in 4 s', async () => {});
it('guard nodes 63–69 are where the table says and every edge is walkable', async () => {});
it('guards follow into the wing and every locked room; the worker graph reaches every wing room', async () => {});
it('patrols skip the security room, office and electrical room, and visit the corridor and stockroom', () => {});
it('the wing has two lights and no shell light; getStaffWingLights returns both with their panels', async () => {});
it('the electrical panels and camera mount sit inside ELECTRICAL_ROOM_BOUNDS, clear of the door sweep', () => {});
it('each room door sweep is clear of every prop collider', async () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/staffWing.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Add `STAFF_WING_DOOR` to the North wall's `northDoorways` (x −20.25..−18.75). Switch `security_door` to `keycard`. Update the chokepoint count (7 → 11) and the reporters order test. The registry imports `staffWingLayout.ts`, never `scene.ts`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4E staff wing shell, doors, nav and lights`.

---

### Task 5: World — wing props and interactables

**Files:**
- Modify: `src/world/staffWingLayout.ts` (the office, stockroom and evidence spots), `src/world/staffWing.ts` (desk, chair, safe, shelves, crates, boxes), `src/world/securityRoom.ts` (evidence locker), `src/world/interactables.ts` (ids and prompts)
- Test: `tests/world/staffWingProps.test.ts` (new), `tests/world/securityRoom.test.ts`

**Interfaces — Produces:**
- `staffWingLayout.ts`: `OFFICE_DESK`, `OFFICE_DESK_DRAWER`, `OFFICE_SAFE`, `STOCKROOM_SHELVES`, `STOCKROOM_TICKET_CRATE`, `STOCKROOM_DISGUISE_CRATE`, `STOCKROOM_BOXES` (each `WingSpot`); `securityRoom.ts`: `EVIDENCE_LOCKER: WingSpot`.
- `interactables.ts` ids: `office_safe`, `office_desk_drawer`, `stockroom_ticket_crate`, `stockroom_disguise_crate`, `stockroom_boxes`, `evidence_locker`. `InteractableContext` gains `wing: { safeCracked; drawerTaken; stockroomTaken; stockroomDisguiseRefusal: string | null; evidence: { cashCents; tickets; wallets: number } }`. Prompts:
  - safe `[E] Crack the Safe` / `Safe (empty)`
  - drawer `Hold [E] Search the Desk Drawer` / `Desk drawer (empty)`
  - ticket crate `Hold [E] Take 150 Tickets`; disguise crate `Hold [E] Take an Outfit`, or the refusal greyed out; both `Stockroom already raided this shift` once taken
  - evidence `Hold [E] Take Evidence ($X.XX, n tickets, n wallets)` / `Evidence locker (empty)`
  - `stockroom_boxes` shows nothing until Task 9

- [ ] **Step 1: Write the failing tests.**

```ts
it('every prop has a collider matching its mesh and an occluder', async () => {});
it('every stand is clear (0.35 m), reachable from its room node, and faces its prop', async () => {});
it('the evidence locker fits the security room without blocking the desk, shelf or door', async () => {});
it('prompts follow the context and the live keybinds', () => {});
it('no electrical panel is interactable yet', async () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/staffWingProps.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block, sharing geometry and materials across the props.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4E wing props, safe, drawer, crates and evidence locker`.

---

### Task 6: Play — keycard doors, the door alarm and the trespass alarm

**Files:**
- Create: `src/world/lockedRooms.ts`
- Modify: `src/main.ts` (door press, `updateOuterDoorTraffic` call, `checkTrespass` and `checkSecurityDoorAlarm` → `checkLockedRooms`, `raiseTrespassAlarm`, TV inputs), `src/stealthFlow.ts`, `src/world/scene.ts` (`updateOuterDoorTraffic`'s last parameter), `src/world/interactables.ts` (`unlockedKeycardDoors`, `KEYCARD_DOOR_LOCKED_PROMPT`), `src/world/securityGuards.ts` (`raiseAlarm`), `src/audio/sfx.ts` (`playAlarm`), `src/world/tvContent.ts` (`intruderAlertCard`), `src/world/securityRoom.ts` (`securityDoorUnlocked` removed)
- Test: `tests/world/lockedRooms.test.ts` (new); `tests/ui/stealthFlow.test.ts`, `tests/world/securityGuards.test.ts`, `tests/world/tvContent.test.ts`, `tests/audio/sfx.test.ts`, `tests/world/interactables.test.ts`, `tests/world/securityRoom.test.ts`

**Interfaces — Produces:**
- `lockedRooms.ts`: `type KeycardDoorId = 'security_door' | 'office_door' | 'electrical_door'`; `KEYCARD_DOORS`; `lockedRoomAt(p: XZ): LockedRoomId | null`; `keycardDoorUnlocked(state, playerId, door: KeycardDoorId, pos: XZ): boolean` (inside its room, or `canEnterLockedRoom`); `unlockedKeycardDoors(state, playerId, pos): Set<KeycardDoorId>`.
- `scene.ts`: `updateOuterDoorTraffic(agents, player, staff = [], dt = 0, playerDoors: ReadonlySet<KeycardDoorId> = new Set())`: the player holds a keycard door only if it is in `playerDoors`.
- `stealthFlow.ts`: `lockedRoomTrespass(i: { room: LockedRoomId | null; hasPass: boolean; alarmActive: boolean; escorted: boolean; securitySees: () => boolean }): boolean` (sight checked last); `lockedDoorAlarm(i: { wasRoom: LockedRoomId | null; room: LockedRoomId | null; canEnter: boolean; escorted: boolean }): boolean`; `INTRUDER_ALERT_TOAST`, `DOOR_ALARM_TOAST`. `trespassSpotted`, `securityDoorAlarm`, `TRESPASS_TOAST` and `SECURITY_DOOR_ALARM_TOAST` are removed.
- `securityGuards.ts`: `raiseAlarm(at: XZ, heading?: XZ): number` returns how many guards go; each runs at the pursuit speed and pursues on sight by today's rule.
- `sfx.ts`: `playAlarm(): void`. `tvContent.ts`: `intruderAlertCard()` (`INTRUDER ALERT` / `All guards respond`); `tvFeed` takes `alarm: boolean` and shows it ahead of the wanted poster.
- `main.ts`: `checkLockedRooms(live)` runs each walking frame in place of both old checks; `raiseTrespassAlarm(eye)` dispatches `TRESPASS_ALARM`, calls `raiseAlarm`, plays the siren and shows the toast.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a keycard door always opens from inside', () => {
  // keycardDoorUnlocked true for a player inside each room with no keycard, an expired one, and after a shakedown took it
});
it('outside, a valid keycard opens all three; a pass opens only its room; neither shows the locked prompt', () => {});
it('the player holds a keycard door open only if he may open it (R21)', async () => {});
it('trespass: only in a locked room, without a pass, unescorted, once per alarm', () => {
  // corridor/stockroom → false; keycard alone → true when seen; pass → false; alarmActive → false; sight not called when room null
});
it('the door alarm trips on a keyless step into any locked room', () => {});
it('raiseAlarm sends every guard but the escort, the monitor and a shakedown', () => {});
it('the TVs show INTRUDER ALERT while the alarm is active, ahead of WANTED', () => {});
it('playAlarm schedules a two-tone siren', () => {});
it('an auto-closing keycard door waits while anyone stands in its sweep', async () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/world/lockedRooms.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The door press opens a keycard door when `keycardDoorUnlocked`, else shows `KEYCARD_DOOR_LOCKED_PROMPT` with `playWrong`. Escorts pass through as today.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(play): V4E keycard doors and the locked-room alarm`.

---

### Task 7: Play — the safe dial

**Files:**
- Create: `src/ui/safeDialModel.ts` (pure), `src/ui/safeDial.ts` (DOM)
- Modify: `src/main.ts` (`StealthMode` gains `'safe'`; `GUARD_LIVE_MODES` includes it; `office_safe` press; shift end, restart and shakedown close it), `src/style.css`
- Test: `tests/ui/safeDial.test.ts` (new)

**Interfaces — Produces:**
- `safeDialModel.ts`: `interface SafeDialState { targets: [number, number, number]; index: 0 | 1 | 2 | 3; pointer: number; direction: 1 | -1; lockUntil: number; elapsed: number }`; `createSafeDial(rng): SafeDialState` (exactly three draws: the first target is `floor(draw × 100)`, each next one is `(last + 20 + floor(draw × 60)) % 100`); `stepSafeDial(s, dt): SafeDialState`; `pressSafeDial(s, prevPointer): { state: SafeDialState; hit: boolean }` (swept: a hit if the span from `prevPointer` to `pointer` crosses the window); `safeDialResult(s): 'open' | 'timeout' | null`.
- `safeDial.ts`: `class SafeDial { open(rng, onDone: (r: 'open' | 'timeout' | 'cancel') => void): void; close(): void }`. A ring of 0–99 ticks, three lamps, a timer bar; built with `createElement`/`textContent`; the interact key presses, Esc cancels.
- `main.ts`: `'open'` dispatches `SAFE_CRACK` (`witnessed` from `securitySees || bystanders`), `playWin`, toast `Safe cracked! +$X.XX (stolen).`; `'timeout'` → `playLose`, toast `The safe stayed shut.`; `'cancel'` → nothing. The safe stays crackable after a timeout or cancel.

- [ ] **Step 1: Write the failing tests.**

```ts
it('exactly three draws make three targets, each 20–79 steps on from the last', () => {});
it('a press inside the window lights a lamp and flips the direction; a miss locks for 0.5 s', () => {});
it('a press swept across the window counts', () => {});
it('three hits open; 15 s without them times out', () => {});
it('Esc cancels without Pause and pays nothing; the safe stays crackable', () => {});
it('the dial closes at the shift end, on restart and when a shakedown starts', () => {});
it('builds with no innerHTML', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/safeDial.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The pointer is a CSS rotation set from `requestAnimationFrame` while open; nothing redraws when closed.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(play): V4E safe dial minigame`.

---

### Task 8: Play — drawer, stockroom and evidence holds

**Files:**
- Create: `src/staffWingActions.ts`
- Modify: `src/main.ts` (hold routing, interactable context `wing`, toasts, lifecycle)
- Test: `tests/ui/staffWingActions.test.ts` (new)

**Interfaces — Produces:**
- `staffWingActions.ts`: `class StaffWingActions { constructor(deps: { dispatch(a: Action): void; witnessed(): boolean; toast(t: string): void; sound: { playCoinInsert(): void; playWrong(): void } }); start(id: WingHoldId, stand: XZ): void; update(dt: number, player: XZ, holding: boolean): void; cancel(): void; get active(): WingHoldId | null; get progress(): number }`; `type WingHoldId = 'office_desk_drawer' | 'stockroom_ticket_crate' | 'stockroom_disguise_crate' | 'evidence_locker'`.
- Completion dispatches with `witnessed` sampled at completion: `DESK_DRAWER_TAKE` (toast `Took an Override Card.`), `STOCKROOM_TAKE` (`Took 150 tickets from the stockroom.` / `Took a new outfit: NAME.`), `EVIDENCE_TAKE` (`Took back the evidence: $X.XX, n tickets, n wallets.`). A seen take adds the seen suffix from Task 1.
- A refusal (`stockroomRefusal`) shows its text with `playWrong` and starts no hold.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a 2 s hold completes once and dispatches the take', () => {});
it('letting go, walking 1.2 m away or cancel() takes nothing', () => {});
it('witnessed is sampled at completion', () => {});
it('the disguise crate at the carry limit shows the refusal and starts no hold', () => {});
it('the hold ends at shift end, restart and a shakedown start', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/ui/staffWingActions.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block; the hold bar reuses the HUD's existing hold progress.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(play): V4E drawer, stockroom and evidence holds`.

---

### Task 9: The Restock job and the casino spill spot

**Files:**
- Modify: `src/sim/types.ts` (`JobType`, `JobItemKind`), `src/sim/jobs.ts`, `src/sim/config.ts` (`STOCKROOM_BOXES_PER_JOB = 2`), `src/world/jobSpots.ts` (`SPILL_SPOTS`), `src/ui/jobBoardModel.ts`, `src/jobActions.ts`, `src/world/interactables.ts` (`stockroom_boxes`, `prize_counter` during a shift), `src/main.ts`
- Test: `tests/sim/restockJob.test.ts` (new); `tests/sim/jobs.test.ts`, `tests/sim/scavenge.test.ts` (re-record), `tests/world/jobSpots.test.ts`, the V4D worker-sites test (8 → 9 spill spots)

**Interfaces — Produces:**
- `JobType` appends `'restock_stockroom'` (10th, last in `JOB_TYPES`); target count 1, cap 1; two draws per job.
- `JobItemKind` gains `'prize_box'`; `JOB_ITEM_KIND.restock_stockroom = 'prize_box'`; `JOB_ITEM_LABELS.prize_box = 'Prize Box'`.
- Progress 0..4: odd means a box in hand; the job is done at the second delivery. `heldItem` for this type is `progress % 2 === 1`; other item jobs keep `progress >= 1`.
- Copy: board `Restock the Prize Counter: carry 2 boxes from the prize stockroom (n/2)`; `[E] Take Prize Box (Job) (n/2)` at `stockroom_boxes`; `[E] Deliver Prize Box (Job) (n/2)` at `prize_counter`; hands full `Deliver the prize box first`; hint `Take the prize box to the Prize Counter (n/2)`; toast `Prize Counter restocked! +$0.50.` Pay 50¢. No job pass.
- `SPILL_SPOTS` appends (31.2, -0.5, `restrooms`); `SPILL_SPOT_COUNT = 9`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('restock_stockroom joins the pool and job generation still draws exactly two values per job', () => {});
it('two boxes one at a time finish the job and pay 50¢', () => {
  // take → progress 1 (heldItem prize_box), deliver → 2 (no item), take → 3, deliver → done, +50 cents
});
it('one box at a time: a second take with a box in hand is refused', () => {});
it('a prize box in hand at the bell is gone next shift and cannot go in the locker', () => {});
it('the casino spill spot can host a clean_spill job', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/restockJob.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Then re-record, once, in `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`: `jobs`, and `broken` only if it moved; every other pinned value must match unchanged. Name the re-recorded values in the commit body.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(jobs): V4E Restock the Prize Counter and the casino spill spot`.

---

### Task 10: Browser smoke, screenshot and frame-rate scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4e/smoke-v4e.cjs`, `shots-v4e.cjs`, `perf-v4e.cjs`

- [ ] **Step 1: Write `smoke-v4e.cjs`**, based on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`. Keep its header: the headless launch, the pointer-lock init script between `newPage` and `goto`, and the `window.qa` rewrite. Lettered sections that each run alone:
  - **A:** the STAFF ONLY door opens with no keycard; the corridor, stockroom and the three room doors are where the table puts them.
  - **B:** at the office door without a keycard, the prompt reads `Staff only — keycard required` and the door stays shut; with a valid keycard it opens and auto-closes after 4 s.
  - **C:** inside the office with the door shut and no keycard, the door opens from inside.
  - **D:** a guard sees the player in the office with a keycard: `INTRUDER ALERT` toast, the TVs show `INTRUDER ALERT`, guards run in; a failed shakedown takes all cash.
  - **E:** the safe dial opens with E, Esc closes it without Pause, and a staged hit sequence pays once.
  - **F:** drawer, stockroom and evidence holds each pay once; the evidence after a staged shakedown holds only stolen loot.
  - **G:** the guard bar shows seven zones in the value-table order.
  - **H:** the casino restroom door opens, three stalls work, a stall change swaps the outfit, and a casino customer visits.
  - **I:** the Restock job: two boxes delivered at the Prize Counter pay 50¢.
- [ ] **Step 2: Write `shots-v4e.cjs`** (1280×720): the STAFF ONLY door from the West Wing, the corridor, the office, the stockroom, the electrical room, the evidence locker, the casino restroom doorway from the lounge and its stalls. Write `perf-v4e.cjs`, based on `perf-v3c2.cjs`: shift 5, full crowd; 10 s samples in the casino facing the restroom, inside the casino restroom, in the wing corridor and in the office; fails under 55 fps.
- [ ] **Step 3: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them. The user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Order.** Sim first (1–2), so the world and play tasks wire to finished rules. The casino restroom (3) comes before the wing (4) because its guard nodes take indices 58–62 and the wing's take 63–69. Task 9 comes last among the code tasks so the seeded jobs are re-recorded once, with both the new type and the new spill spot in.
- **Spec coverage.** E1 → Tasks 4, 5; E2 → Tasks 1, 2, 6; E3 → Task 1; E4 → Tasks 2, 5, 7, 8; E5 → Tasks 2, 6, 9; E6 → Tasks 3, 9. §4 (shakedown, Dez, TVs, locker) → Tasks 1, 2, 6.
- **For V4F.** The electrical room is a finished room with no behaviour: its door, bounds, panel spots and camera mount are exported, and `JOB_PASSES` waits for `restore_power`.
- **Balance.** The safe's $15–$40 is flagged by the spec for the balance pass; this plan does not change it.
