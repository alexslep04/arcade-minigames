# Pay to Work V3C2 — Security Room, Cameras, Contraband & Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the Skimmer behind a locked security room that only a guard's key opens, add cameras that see like a guard while a guard sits at the monitors, carry consequences into the next shift, allow repeat pickpocketing, make disguises items, and ship the user's fixes: no coin job, a separate Lost and Found, honest charging, plain out-of-order screens, missing sounds and four payout changes.

**Architecture:**
- **Cleanup first** (Tasks 1–6). They touch the same files the later tasks read: the coin bag leaves `StaffState` and `HeldItem`, and the prize counter leaves the Lost & Found spot.
- **Sim (pure):** the new data goes on the existing state: `locker.disguises` (Task 7), `GameState.purses` (Task 8), and keys, the penalty and `GameState.security` (Task 9). New rules live in `src/sim/contraband.ts`. Everything plugs into `dispatch` like `crime.ts`.
- **World:** `src/world/securityRoom.ts` builds the room on the `hingedDoor.ts` door. `SecurityGuardManager` gains desk visits, a tail guard and guard pickpocket targets. `src/world/securityCameras.ts` holds the cameras, lamps and monitor feeds.
- **`main.ts`:** one `securitySees(eye, range?)` replaces every guard-sight question (Task 11). Task 12 adds the live cameras to it.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v3c2-design.md`. Section refs (§3.x) point there. Lines the spec marks *(controller call)* are carried as written.

**Branch:** `2026-12-25-pay-to-work-v3c2`, stacked on `2026-12-24-pay-to-work-v3c` (a84a606). Plan written at 255c4f5.

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- **Seeded runs keep their values:** every new roll in `createInitialState` and `NEXT_SHIFT` is drawn after all existing rolls. The only new sim roll is the purses (Task 8), drawn after `createFence` in both places. Removing the coin job keeps two draws per job (Task 1), so every later roll keeps its position. These tests pin it:
  - `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`. Task 1 re-records only `jobs` and `broken`.
  - Task 1's `draws exactly two values per job`.
  - `tests/sim/fence.test.ts`, which Task 8 changes to `the fence is drawn just before the purses`.
  - Task 8's `is drawn after every other roll` in `tests/sim/purses.test.ts`.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes overlays without opening Pause.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:** the floor collider top stays at y = -0.05. Solid props get accurate colliders and occluders. Every nav-graph edge stays walkable (`InteractableManager.canWalk`) with all 24 hiding spots registered.
- **Lifecycle and GPU:** holds, overlays and the fence window end on timer expiry, `handleShiftEnded` and `handleRestartRun`. No per-frame canvas redraw. Dispose all GPU resources, including every render target.
- **Scope:** no V2B online multiplayer. No payout changes beyond §3.11. Dez does not buy the Skimmer. No other V3D content (North staff wing, keycards and door codes).
- **Browser tests (user's hard rule):** agents do not run a browser or start or stop a server unless the user says so for that run. With the go-ahead, use only `.superpowers/sdd/run-browser-test.ps1`: headless, with the pointer-lock stub installed before the page loads. If its check fails, stop. Do not change pointer lock in gameplay. Do not stop the dev server on port 4000. The user runs the final browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.

| Item | Value | Task |
|---|---|---|
| Job types | repair, clean_spill, unjam_claw, collect_glasses (no `collect_coins`) | 1 |
| Reaction Rush | hit 10 → **30**, perfect bonus 5 → **15** | 2 |
| Air Hockey | **100** per goal (was 22); shutout bonus stays 15 | 2 |
| Whack-a-Mole | at most **15** tickets per strike, streak bonus included (was 8–24) | 2 |
| Stack Attack | per floor 8 → **4**, floor increment 4 → **2**, perfect bonus 12 → **6** | 2 |
| Pre-start Esc | no charge, no play, no Double Trouble or free play used, records untouched | 3 |
| Lost & Found | bin at (-11.6, -14.6), sign `LOST AND FOUND`; `[E] Lost & Found — Return Wallet (+100 Tickets)` | 6 |
| Prize Counter | kiosk at (-13.6, -13.8), rotY π; in a shift `Prize Counter — Upgrades open before your shift` | 6 |
| Disguise limit | uniform + at most 1 carried; refusal `You're already carrying a disguise. Store it in your locker first.` | 7 |
| Purses | per customer: cash 200–800¢, tickets 80–300 (`POCKET_BOUNDS`), plus a coin flip; `CUSTOMER_NPC_COUNT = 30` | 8 |
| Empty customer | `Their pockets are empty` | 8 |
| Guard key zone | `GUARD_KEY_ZONE_PERCENT = 3` (¼ of the 12 % customer centre), × `zoneScaleByLevel`; no partial zone; marker 140 %/s × `markerSpeedScaleByLevel` | 9, 11 |
| Keys | one per guard per shift; valid only in the shift it was lifted (`key.shift === state.shift`) | 9 |
| Dez key prices | valid `KEY_PRICE_VALID_CENTS = 200`, expired `KEY_PRICE_EXPIRED_CENTS = 100` | 9 |
| Penalty cash | `max(0, floor((carried + budget) / 2) − deduction)`; `budget` is after Frank's garnish | 9 |
| Penalty | one shift, never stacks; halved cash and a tail guard | 9, 11 |
| Security room | `SECURITY_ROOM_BOUNDS = { minX: 13.18, maxX: 16.82, minZ: -23, maxZ: -15.18, doorZMin: -18.25, doorZMax: -16.75, doorHeight: 2.6 }` | 10 |
| Door | `security_door`, labelled `SECURITY`; closes `SECURITY_DOOR_CLOSE_SECONDS = 4` s after nobody is in the doorway | 10 |
| Door prompts | `[E] Open Security Door` / `Security Door — Locked (needs a key)` / `[E] Close Security Door` | 10 |
| TV screens | 14 → 12 (`tv_pair_lobby_east` removed) | 10 |
| Guard visits | one guard at a time; visits 30–60 s; gaps 20–45 s; aim: a guard inside about half the shift | 11 |
| Tail guard | an extra guard, 3–6 m behind the player | 11 |
| Cameras | 8; cone half-angle 45°; range 14 m; lamp flashes at 1.5 Hz while live | 12 |
| Feeds | 256×144, at most one feed rendered per frame, only while the player is in the room or within 2.5 m of the doorway | 12 |
| Tail HUD line | `A guard is tailing you this shift` | 13 |

## Review Focus

1. **Trapped in the security room.** The door shuts by itself after 4 s. A player inside must always be able to open it, with no key, an expired key, or after a shakedown took the keys (Task 10, `opens from the inside without a key`).
2. **Esc before Space on a free play.** Leaving the start screen of a Loyalty Card, Free Samples or Double Trouble play must leave the free play still due. The next real play must get it (Task 3, `a cancelled free play is still due next time`).
3. **Where the Skimmer is at shift end.** In hand: confiscated, no $1.00 fine, penalty next shift. In the locker: kept, no fine, no penalty. On its shelf: nothing happens. A passed shift and a run-ending shift must both settle this correctly (Task 9, `the Skimmer at shift end`).
4. **The tail guard and an honest player.** He must never catch, never stand in a doorway the player needs, and never wait forever at a stall door (Task 11, `the tail never catches an honest player` and `waits outside a stall`).
5. **The cameras go live while Dez's window is open.** The deals disable without reopening the window, and a click in the same frame is refused (Task 12, `Dez refuses while a live camera sees the player`).

Also pinned by tests: the penalty does not stack (Task 9), repeat lifts never exceed a purse (Task 8), and feeds stop rendering when the player leaves the room (Task 12).

---

### Task 1: Sim — remove the coin box job

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/config.ts` (`JOB_REWARD_CENTS`, `PANEL_HOLD_SECONDS.collect`), `src/sim/jobs.ts`, `src/sim/equipment.ts`, `src/sim/locker.ts`, `src/sim/crime.ts`, `src/sim/engine.ts`, `src/sim/report.ts`
- Modify callers: `src/cabinetActions.ts`, `src/jobActions.ts`, `src/stealthFlow.ts`, `src/main.ts`, `src/ui/inventoryModel.ts`, `src/ui/jobBoardModel.ts`, `src/ui/jobBoardFaceModel.ts`, `src/ui/shiftReport.ts`, `src/ui/toolbarModel.ts`, `src/world/jobBoardFace.ts`, `src/world/interactables.ts` (`manager`), `src/world/cabinetStatus.ts`
- Test: `tests/sim/jobs.test.ts`, `tests/sim/equipment.test.ts`, `tests/sim/cabinets.test.ts`, `tests/sim/locker.test.ts`, `tests/sim/report.test.ts`, `tests/sim/scavenge.test.ts`, `tests/ui/cabinetActions.test.ts`, `tests/ui/jobActions.test.ts`, `tests/ui/jobBoard.test.ts`, `tests/ui/jobBoardFaceModel.test.ts`, `tests/ui/inventory.test.ts`, `tests/ui/locker.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/ui/toolbar.test.ts`, `tests/ui/uiViews.test.ts`, `tests/world/interactables.test.ts`, `tests/world/cabinetStatus.test.ts`

**Interfaces — Produces:**
- `JobType = 'repair' | 'clean_spill' | 'unjam_claw' | 'collect_glasses'`; `JobStatus = 'open' | 'done'`. Nothing sets `carrying` or `failed` any more, so both go.
- `StaffState = { heldTool: ToolId | null; overrideCards: number }`
- `HeldItem = { kind: 'tool'; tool: ToolId } | { kind: 'glasses'; jobId: string; count: number }`
- Gone: `JOB_COLLECT_COIN_BOX`, `JOB_DELIVER_COIN_BOX`, `failCarryingJobs`, `returnBlockedReason`, `deliveryToast`, `JobActions.handInCoins`, `WorkTarget`'s `collect`, `GatedAction`'s `collect`, `JOB_ACTION_LABELS.collect`, `ShiftReport.jobCashForfeitedCents`.
- `buildShiftReport(state, playerId, passed, cashCarriedOverCents, excessTickets, equipmentFineCents = 0, unreturnedTools = [])`
- `confiscationToast(lootCents, tickets, tools, wallets = 0)`. The `jobCashCents` parameter is removed.
- `jobProtectedSlots` returns repair targets only.

- [ ] **Step 1: Write the failing tests.**

```ts
it('never generates a coin box job', () => { /* 500 seeds × 10 shifts: no type outside the four */ });
it('draws exactly two values per job', () => {
  // count rng calls in generateShiftJobs(rng, 46, []): 2 * JOBS_PER_SHIFT
});
it('still caps each type at MAX_JOBS_PER_TYPE and keeps repair targets off previous ones', () => {});
it('the panel offers no collect entry, and skimming fails no job', () => {});
it('the manager offers no hand-in', () => {
  // shift, quota met: '[E] Clock Out Early — Quota Met!'; no prompt contains 'Hand In Coins'
});
it('a held Cabinet Key goes back with no coin rule', () => {
  // the tool spot reads '[E] Return Cabinet Key', actionable; handsFullReason is 'Put back the Cabinet Key first'
});
it('the toolbar shows a held tool by name only', () => { /* 'Cabinet Key' */ });
it('the job board face has OPEN and DONE tags only', () => {});
it('the shift report has no coin line', () => {});
```

In `tests/sim/scavenge.test.ts` (`leaves the existing seeded rolls unchanged`), re-record `jobs` and `broken` for both shifts from the new code. Every other pinned field must stay as it is.

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement.**
  - `generateShiftJobs`: drop `collect_coins` from `JOB_TYPES` and `targetCounts`, and drop the `collect_coins`/`repair` clash in `assign`. Keep one draw per type and one per target.
  - `TOOL_VALUES.cabinetKey` in `inventoryModel.ts` becomes `Opens panels and pulls hoppers — return to the hook`.
  - Remove every coin rule, prompt and text listed in the Interfaces block, with their tests.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V3C2 remove the coin box job and the coin bag`.

---

### Task 2: Payouts

**Files:**
- Modify: `src/minigames/reactionRush.ts` (`HIT_TICKETS`, `PERFECT_BONUS_TICKETS`, footer :140, legend :518, start banner :557), `src/minigames/airHockey.ts` (`GOAL_TICKETS`, JSDoc :38, start banner :670), `src/minigames/whackAMole.ts` (`whackHole`), `src/sim/config.ts` (`WHACK_A_MOLE_CONFIG`, `STACK_ATTACK_CONFIG`)
- Test: `tests/minigames/v2c2BatchB.test.ts`, `tests/minigames/v2c2RevisionsGames.test.ts`, `tests/minigames/whackAMole.test.ts`, `tests/minigames/stackAttack.test.ts`, `tests/sim/config.test.ts`

**Interfaces — Produces:** `WHACK_A_MOLE_CONFIG.maxTicketsPerStrike = 15`; `STACK_ATTACK_CONFIG = { baseTicketsPerFloor: 4, floorIncrement: 2, perfectBonus: 6 }`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('Reaction Rush pays 30 a hit and 45 a perfect hit', () => { /* v2c2BatchB :293 becomes toBe(45); add the plain hit: 30 */ });
it('Reaction Rush texts quote the new numbers', () => {
  // footer contains 'PERFECT CENTER +15'; legend 'CYAN ZONE: +30 TICKETS   •   GOLD CORE: +45 TICKETS';
  // start banner '+30 HIT  •  +15 PERFECT CENTER  •  1 MISS = OUT'
});
it('Air Hockey pays 100 base tickets a goal and keeps the 15 shutout bonus', () => {});
it('Air Hockey start banner reads +100 PER GOAL', () => {});
it('Whack-a-Mole never pays more than 15 for one strike', () => {
  // 1st hit 8; 8th consecutive hit 15; 17th 15 (whackAMole.test :105 was ticketsPerMole + 16)
});
it('Stack Attack pays half', () => { /* floor 0 → 4, floor 3 → 10, perfect floor 3 → 16; config.test pins {4, 2, 6} */ });
```

- [ ] **Step 2: Run** the five test files. Expect FAIL.
- [ ] **Step 3: Implement.** Build the Reaction Rush and Air Hockey texts from the constants, not literals. Whack-a-Mole: `ticketsAwarded = Math.min(maxTicketsPerStrike, ticketsPerMole + streakBonus)`. Its `+N NEXT` hint shows what the next strike really adds.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V3C2 payout changes for Reaction Rush, Air Hockey, Whack-a-Mole and Stack Attack`.

---

### Task 3: No charge before a game starts

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/engine.ts`, `src/minigames/types.ts`, all 20 cabinet games in `src/minigames/`, `src/cabinetActions.ts`, `src/main.ts` (`MinigameFactory`, `handleMinigameComplete`)
- Test: `tests/sim/engine.test.ts`, `tests/minigames/arcadeStart.test.ts` (new), `tests/ui/cabinetActions.test.ts`

**Interfaces — Produces:**
- Action `{ type: 'CANCEL_MACHINE_ENTRY'; playerId: PlayerId }`. It undoes `PAY_MACHINE_ENTRY` exactly:
  - cash `+= paidCents` and `cashSpentCents -= paidCents`
  - `freePlaysTriggered -= wasFree ? 1 : 0`
  - `teamArcadePlaysThisRun` and `teamArcadePlaysThisShift` each go down by 1
  - `teamMachinePlaysThisShift[id]` goes back to `priorMachinePlaysThisShift`
  - `activeMachine = null`
  It does nothing outside a shift or with no active machine. `machinePlays`, records, Liquid Luck and Spare Change are never touched.
- `interface ArcadeMinigame extends MinigameController { hasStarted(): boolean }` in `src/minigames/types.ts`. `MinigameFactory` returns it. The claw and pickpocket games keep `MinigameController`.
- `arcadeExitAction(playerId: PlayerId, machineId: MachineId, result: MinigameResult, started: boolean): Action` in `cabinetActions.ts`. It returns `CANCEL_MACHINE_ENTRY` when `!started`; otherwise `RECORD_ARCADE_RESULT` with `forfeited: !result.completedNaturally`.

Every game has a start screen except Brick Breaker. It starts on its first launch (Space or click): add a `launchedOnce` flag, because `launched` resets after a board clear.

- [ ] **Step 1: Write the failing tests.**

```ts
it('CANCEL_MACHINE_ENTRY refunds the fee and every counter', () => {
  // pay then cancel: state equals the pre-pay state except activeMachine stays null
});
it('a cancelled free play is still due next time', () => { /* Loyalty Card, Free Samples, Double Trouble each */ });
it('does nothing with no active machine or outside a shift', () => {});
it.each(ALL_MACHINE_IDS)('%s: hasStarted is false on the start screen and true after the start', () => {});
it('Brick Breaker starts on its first launch and stays started after a board clear', () => {});
it('arcadeExitAction cancels before the start and records after it', () => {});
```

- [ ] **Step 2: Run** the three test files. Expect FAIL.
- [ ] **Step 3: Implement.** In `handleMinigameComplete`, read `activeMinigame.hasStarted()` before `unmountActiveMinigame()`. Then dispatch `arcadeExitAction(...)` in place of `recordArcadeResult`. The forfeit button already goes through `handleEscape`, so it follows the same path. The timer-expiry path (`forceEnd`) and the shakedown escort game do not change.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V3C2 leaving a game before it starts costs nothing`.

---

### Task 4: Out-of-order screens

**Files:**
- Modify: `src/world/assets.ts` (`createOutOfOrderTexture`, `bindLiveScreenTexture`, the `out_of_order_cabinet` case), `src/world/cabinetStatus.ts` (`StatusLayout`, `CABINET_STATUS_LAYOUT`), `src/world/scene.ts` (`setCabinetStatus`, cabinet reassignment)
- Test: `tests/world/cabinetScreens.test.ts`, `tests/world/cabinetStatus.test.ts`, `tests/world/world.test.ts`

**Interfaces — Produces:**
- `setCabinetScreenOutOfOrder(cabinet: THREE.Object3D, outOfOrder: boolean): void` in `assets.ts`. While on, it:
  - shows one shared out-of-order texture (the canvas `createOutOfOrderTexture` draws) on the screen mesh
  - takes the cabinet's updater out of `activeScreenUpdaters`
  - sets `userData.outOfOrder`
  Turned off, it restores `attractTexture` and the updater. `bindLiveScreenTexture(cabinet, null)` restores the out-of-order card when the flag is set.
- `StatusLayout.signText: string | null`. `CABINET_STATUS_LAYOUT.signText` is `null`, so cabinets get no floating sign (the wrench and sparkle markers stay). The claws keep `JAMMED`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a broken cabinet shows only the static OUT OF ORDER card and stops its attract updater', () => {
  // updateCabinetScreens(…) 60×: its canvas never redraws; the screen map is the shared card
});
it('repair restores the attract texture and the animation', () => {});
it('the decorative cabinets and broken ones share one card texture', () => {});
it('cabinets get no floating sign; claws keep JAMMED', () => {});
it('reassigning the cabinets keeps a broken slot on the card', () => {});
it('dispose frees the shared card once', () => {});
```

- [ ] **Step 2: Run** the three test files. Expect FAIL.
- [ ] **Step 3: Implement.** `ArcadeWorld.setCabinetStatus` calls `setCabinetScreenOutOfOrder` only when a slot's broken flag changes, and again after a reassignment rebuilds the cabinets.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C2 plain out-of-order screens`.

---

### Task 5: Sound audit

**Files:**
- Modify: `src/minigames/asteroids.ts`, `centipedeZap.ts`, `missileCommand.ts`, `pacMaze.ts`, `crossyLane.ts`, `dinoRunner.ts`, `rhythmBeat.ts`, `targetGallery.ts`, `pinballBlitz.ts`, `airHockey.ts`
- Test: `tests/minigames/arcade.sfx.test.ts`

The audit found these gaps, by main moment (start, hit, miss or damage, game over or win). Use existing `SoundManager` methods only; no new method is needed.

| Game | Add |
|---|---|
| asteroids | start `playRoundStart`; wave clear `playWin` |
| centipedeZap | start `playRoundStart`; wave clear `playWin` |
| missileCommand | start `playRoundStart`; wave clear `playWin`; all bases lost `playLose` |
| pacMaze | start `playRoundStart`; maze clear `playWin` |
| crossyLane, dinoRunner | start `playRoundStart` |
| rhythmBeat | song complete `playWin` |
| targetGallery | start `playRoundStart`; time up `playWin` |
| pinballBlitz | start `playRoundStart`; plunger launch `playShot`; rollover `playPoint`; drop target `playTargetHit`; spinner `playPegTick` |
| airHockey | start (first serve) `playRoundStart`; shutout at the bell `playWin` |

Already complete:
- snake, brickBreaker, spaceShooter, whackAMole, stackAttack, laserDodge, pongBlitz, flappyNeon, memoryMatrix, reactionRush
- the claw: `main.ts` plays the win and loss
- pickpocket
- every casino view

- [ ] **Step 1: Write the failing tests** in `arcade.sfx.test.ts`, one per row, in its style: `it.each([...])('%s: starting plays playRoundStart')`, `'a wave clear plays playWin'`, `'a rollover plays playPoint'`, and so on.
- [ ] **Step 2: Run** `npx vitest run tests/minigames/arcade.sfx.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** each call at the moment named. A game-over sound plays once, never alongside the damage sound already played in the same frame.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(audio): V3C2 missing game sounds`. The task report repeats the table above as "added".

---

### Task 6: Layout — bench, Lost and Found, Prize Counter, Prize Claw #2

**Files:**
- Create: `src/world/lostAndFound.ts`
- Modify: `src/world/scene.ts` (`benchPlacements`, prize terminal, `CLAW_MACHINE_PLACEMENTS`, `MANAGER_BOOTH_BOUNDS`), `src/world/interactables.ts`, `src/world/scavengeSpots.ts`, `src/main.ts`, `src/scavengeActions.ts` (`findToast`), `src/ui/inventoryModel.ts` (`WALLET_RETURN_HINT`), `src/world/tvContent.ts` (`lostFound`)
- Test: `tests/world/lostAndFound.test.ts` (new), `tests/world/world.test.ts`, `tests/world/npcs.test.ts`, `tests/world/interactables.test.ts`, `tests/world/scavengeSpots.test.ts`, `tests/world/scavengeProps.test.ts`, `tests/ui/inventory.test.ts`, `tests/world/tvContent.test.ts`

**Interfaces — Produces:**
- `MANAGER_BOOTH_BOUNDS.prizeX/prizeZ` become `lostFoundX: -11.6, lostFoundZ: -14.6`
- `PRIZE_COUNTER_PLACEMENT = { x: -13.6, z: -13.8, rotY: Math.PI }`
- `InteractableId` gains `'lost_and_found'`
- `buildLostAndFound(scene: THREE.Scene, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager): void`. It builds:
  - a low bin about 0.8 × 0.7 × 0.6 m, with a collider and an occluder
  - a `lost_and_found_sign` canvas sign reading `LOST AND FOUND` on the divider face (z = -13.18) above it
  - the `lost_and_found` registration on the bin
- `WALLET_RETURN_HINT = 'Return it at the Lost & Found'`

Prompts:

| Id | Before a shift | In a shift |
|---|---|---|
| `lost_and_found` | `Lost & Found — Open during your shift`, not actionable | with a wallet `[E] Lost & Found — Return Wallet (+100 Tickets)`; without `Lost & Found — Bring lost wallets here`, not actionable |
| `prize_counter` | `[E] Prize Counter — Team Upgrades` | `Prize Counter — Upgrades open before your shift`, not actionable |

Hiding spots:
- **0:** moves to (-13.5, 0.05, -21.35), `beside the potted plant`.
- **3:** keeps its place, `by the Lost and Found bin`.

Move either up to 0.5 m if a test needs it, and list each move in the report.

**Prize Claw #2** (`claw_machine_1`) gets a free wall in a public area, clear of nav edges and doorways. The builder chooses it and names it in the report. It must stay out of the security room's footprint (Task 10).

- [ ] **Step 1: Write the failing tests.**

```ts
it('the lobby bench between the staff doors is gone', () => { /* no static box at (-10.5, 0.42, -21.8) */ });
it('the Lost and Found bin and sign stand where the kiosk stood', () => {});
it('the Prize Counter stands at the old claw spot facing the lobby, with its collider', () => {});
it('Prize Claw #2 stands on a public wall, aimable, clear of doorways and nav edges', () => {});
it('prompts by phase', () => { /* the table above */ });
it('E on the bin returns the oldest wallet; E on the counter opens upgrades only before a shift', () => {});
it('every nav edge stays walkable and both new spots can be aimed at', () => {});
it('wallet texts say Lost & Found', () => {
  // findToast(wallet): '… Return it at the Lost & Found, sell it to Dez, or empty it.'
  // TV lines: 'REWARDS FOR HONEST FOLKS', '100 TICKETS PER WALLET', 'AT THE LOST & FOUND'
});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** In `main.ts`, the `prize_counter` branch keeps only the shop. The new `lost_and_found` branch calls `scavengeActions.returnWallet()` during a shift.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C2 Lost and Found bin, moved Prize Counter and claw, no lobby bench`.

---

### Task 7: Disguises as items

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/wardrobe.ts`, `src/sim/locker.ts`, `src/sim/fence.ts`, `src/ui/fenceModel.ts`, `src/ui/wardrobeModal.ts`, `src/ui/inventoryModel.ts`, `src/ui/inventoryModal.ts`, `src/main.ts` (claw press, `openWardrobe`)
- Test: `tests/sim/crimeAndWardrobe.test.ts`, `tests/sim/locker.test.ts`, `tests/sim/fence.test.ts`, `tests/ui/fence.test.ts`, `tests/ui/inventory.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`

**Interfaces — Produces:**
- `PlayerState.locker.disguises: DisguiseId[]`. This is always a subset of `wardrobe.unlocked`, which still means "owned" for Dez's stock and the claw.
- `LockerItem` gains `{ kind: 'disguise'; disguiseId: DisguiseId }`
- `wardrobe.ts`:
  - `carriedDisguise(player: PlayerState): DisguiseId | null`: owned, not `default`, not in the locker
  - `wearableDisguises(player: PlayerState): DisguiseId[]`: `['default']`, plus the carried one
  - `DISGUISE_CARRY_REFUSAL = "You're already carrying a disguise. Store it in your locker first."`
  - `UNIFORM_FIRST_REASON = 'Change into your uniform first'`
- `InventoryView.disguisesInLocker: number`. The modal shows `${n} more in your locker` when n > 0.
- `WardrobeModal` options gain `wearable: DisguiseId[]` and list only those.

Rules:
- **`CLAW_PAY_TICKETS`** refuses while a disguise is carried. No tickets are taken.
- **`FENCE_BUY` of a disguise** refuses while one is carried. Its row is disabled with `DISGUISE_CARRY_REFUSAL`. The card row stays as it is.
- **`EQUIP_DISGUISE`** accepts only `wearableDisguises`.
- **`LOCKER_STORE` of a disguise:** only the carried one, and only while wearing `default` (else `UNIFORM_FIRST_REASON`).
- **`LOCKER_TAKE` of a disguise:** only with none carried (else `DISGUISE_CARRY_REFUSAL`).
- **The claw press** in `main.ts`: while a disguise is carried, `sound.playWrong()` and a toast of `DISGUISE_CARRY_REFUSAL` replace the ticket check.
- **`restroomChangeHint`** shows only when a disguise is carried.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a claw win or a Dez purchase is carried', () => {});
it('the claw refuses to start while a disguise is carried and takes no tickets', () => {});
it('Dez disables disguise rows with the carry reason, and FENCE_BUY refuses', () => {});
it('stores the carried disguise only in uniform, and takes one only with none carried', () => {});
it('equipping a locker disguise is refused', () => {});
it('a shakedown leaves locker disguises alone; START_RUN empties the locker', () => {});
it('the wardrobe offers the uniform and the carried disguise only', () => {});
it('the inventory lists uniform and carried, then "2 more in your locker"', () => {});
it('wanted flags stay per outfit across a store and take', () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** The locker window gets its disguise rows in Task 13.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V3C2 one disguise on you, the rest in your locker`.

---

### Task 8: Customer purses and repeat pickpocketing

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/config.ts` (`CUSTOMER_NPC_COUNT` moves here; `src/world/npcs.ts` re-exports it), `src/sim/crime.ts`, `src/sim/engine.ts`, `src/stealthFlow.ts` (drop `PocketCache`), `src/minigames/pickpocket.ts`, `src/main.ts` (`startPickpocket`, `settlePickpocket`, the pickpocket target block in `tick`)
- Test: `tests/sim/purses.test.ts` (new), `tests/sim/crimeAndWardrobe.test.ts`, `tests/sim/fence.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`

**Interfaces — Produces:**
- `interface CustomerPurse { cash: number; tickets: number; cashLeft: number; ticketsLeft: number; coin: 'cash' | 'tickets' }`
- `GameState.purses: CustomerPurse[]`. Index i belongs to `customer_${i}`.
- `crime.ts`:
  - `createPurses(rng: Rng): CustomerPurse[]`: for each customer in order, cash, then tickets (both within `POCKET_BOUNDS`), then the coin flip (`rng() < 0.5 ? 'cash' : 'tickets'`). That is three draws per customer.
  - `purseFor(state: GameState, npcId: string): CustomerPurse | null`
  - `liftPocket(purse: CustomerPurse, area: PocketArea): 'cash' | 'tickets' | null`: the area rule (arcade tickets, casino cash, elsewhere `coin`), then the other pocket if that one is empty, then null when both are empty
  - `purseEmpty(purse: CustomerPurse): boolean`
- `PICKPOCKET_RESOLVE` becomes `{ playerId; npcId; area: PocketArea; percent; witnessed? }`. Loot is `min(left, floor(start × percent / 100))` from the pocket `liftPocket` picks.
- `crime.pickpocketedNpcIds`, `rollNpcPocket` and `PocketCache` are removed. `NpcPocket` stays as the minigame's display: `{ kind, amount: left }`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('rolls one purse per customer inside POCKET_BOUNDS', () => {});
it('is drawn after every other roll', () => { /* the expectFenceDrawnLast pattern, with createPurses */ });
it('the fence is drawn just before the purses', () => { /* fence.test: replace expectFenceDrawnLast; drop the last 3 × CUSTOMER_NPC_COUNT draws */ });
it('the same customer can be lifted again and again', () => {});
it('each lift takes its percent of the starting amount, capped at what is left', () => {});
it('an empty pocket falls back to the other; both empty refuses', () => {});
it('the area rule picks the pocket, and the coin is fixed per customer', () => {});
it('purses are re-rolled by NEXT_SHIFT and START_RUN', () => {});
it('witness, wanted and busted rules are unchanged', () => {});
it('a shakedown still takes stolen loot', () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.**
  - The target block drops the exclusion set.
  - A customer whose purse is empty stays the aimed target, but the prompt is `Their pockets are empty`. It is not actionable, and no hold starts.
  - The minigame title shows what is left in the pocket the lift would take from.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V3C2 customer purses and repeat pickpocketing`.

---

### Task 9: Sim — keys, contraband, confiscation and the penalty

**Files:**
- Create: `src/sim/contraband.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/crime.ts` (`guardKeyZones`, `SECURITY_SHAKEDOWN_BEGIN`), `src/sim/equipment.ts` (`toolsOut`), `src/sim/locker.ts`, `src/sim/fence.ts`, `src/sim/engine.ts` (`createPlayerState`, `createInitialState`, `returnEveryonesItems`, `evaluateShift`, `NEXT_SHIFT`, `dispatch`), `src/sim/report.ts`
- Test: `tests/sim/contraband.test.ts` (new), `tests/sim/equipment.test.ts`, `tests/sim/locker.test.ts`, `tests/sim/fence.test.ts`, `tests/sim/report.test.ts`

**Interfaces — Produces:**
- `types.ts`:
  - `interface SecurityKey { shift: number }`
  - `PlayerState.pockets.securityKeys: SecurityKey[]` and `PlayerState.locker.securityKeys: SecurityKey[]`
  - `PlayerState.penalty: { pendingNextShift: boolean; activeThisShift: boolean }`
  - `GameState.security: { keysLifted: string[] }`, holding guard ids. It is reset by `createInitialState` and `NEXT_SHIFT` with no roll.
  - `LockerItem` gains `{ kind: 'key'; shift: number }`
  - `FENCE_SELL` item gains `{ kind: 'key'; shift: number }`
  - Action `{ type: 'PICKPOCKET_GUARD'; playerId: PlayerId; guardId: string; success: boolean; witnessed?: boolean }`
  - `ShiftReport.contraband: { skimmerTaken: boolean; keysTaken: number; penaltyNextShift: boolean }`
- `config.ts`: `GUARD_KEY_ZONE_PERCENT = 3`, `KEY_PRICE_VALID_CENTS = 200`, `KEY_PRICE_EXPIRED_CENTS = 100`
- `crime.ts`: `guardKeyZones(stickyFingersLevel: number): { zones: PickpocketZone[]; markerSpeed: number }`. The zones are Busted, a centred success zone with `prize: 100`, then Busted. `PickpocketZone.prize` becomes `0 | 25 | 50 | 100`.
- `contraband.ts`:
  - `isKeyValid(key: SecurityKey, shift: number): boolean`
  - `hasValidSecurityKey(state: GameState, playerId: PlayerId): boolean`: pockets only
  - `carriesContraband(player: PlayerState): boolean`: the Skimmer in hand, or any pocket key
  - `penaltyStartingCash(carriedCents: number, budgetCents: number, deductionCents: number): number`
  - `applyGuardPickpocket(state: GameState, action): GameState`
- `buildShiftReport(…, equipmentFineCents = 0, unreturnedTools = [], contraband = NO_CONTRABAND)`

Rules:
- **`PICKPOCKET_GUARD`:**
  - Refused outside a shift, during a shakedown, with the claw paid, at a machine, or when the guard's key is already lifted.
  - On success: add `{ shift }` to the pockets and the guard to `keysLifted`.
  - On failure: `markWanted`. The world starts the shakedown (Task 11).
  - When witnessed: `markWanted`.
- **Shakedown (`SECURITY_SHAKEDOWN_BEGIN`):** it also clears `pockets.securityKeys`. If `carriesContraband` was true just before, set `penalty.pendingNextShift`. The Skimmer goes home through `returnAllTools`, as now.
- **Shift end (both branches of `evaluateShift`):**
  - A Skimmer in hand is confiscated: `skimmerTaken` and `pendingNextShift`. It is not fined.
  - Pocket keys are confiscated (`keysTaken`) with no penalty.
  - The locker's Skimmer and keys stay.
  - `toolsOut` and the $1.00 fine leave the Skimmer out.
  - `returnEveryonesItems` (also run by `START_SHIFT`) keeps a locker Skimmer.
  - `penaltyNextShift` in the report is `pendingNextShift` after all of this.
- **`NEXT_SHIFT`:**
  - With `pendingNextShift`: cash = `penaltyStartingCash(player.cashCents, remainingBudgetCents, player.nextShiftDeductionCents)`.
  - Then `activeThisShift = pendingNextShift` and `pendingNextShift = false`.
  - Penalties never stack.
- **The fence** buys a pocket key: valid 200¢, expired 100¢, as clean cash. It still refuses the Skimmer.
- **The locker** stores and takes keys of any validity, any number.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a key is valid only in the shift it was lifted', () => {});
it('each guard gives one key per shift, and again next shift', () => {});
it('a failed lift marks the outfit wanted and gives no key', () => {});
it('guardKeyZones: one zone 3 % wide, no partial zone, wider with Sticky Fingers', () => {
  // level 0: 3; level 1: 3.75; level 2: 4.5; marker speed 140, 119, 98
});
it('a shakedown takes the Skimmer and every pocket key, and sets the penalty', () => {});
it('a shakedown with nothing on you sets no penalty', () => {});
it('the Skimmer at shift end', () => {
  // in hand: confiscated, no fine, penalty; in locker: kept across NEXT_SHIFT, no fine; on the shelf: nothing
});
it('pocket keys are confiscated at shift end with no penalty; locker keys stay', () => {});
it('the penalty halves starting cash after the garnish, then deducts, never below $0', () => {
  // carried 1500 + budget 2000 → 1750; with a $1.00 deduction → 1650
});
it('penalties do not stack and last one shift', () => {});
it('Dez pays $2.00 for a valid key and $1.00 for an expired one', () => {});
it('the locker stores and takes keys; stored keys are not contraband', () => {});
it('the report names what was taken and the penalty to come', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/contraband.test.ts` and the others. Expect FAIL.
- [ ] **Step 3: Implement** to the rules above.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V3C2 security room keys, contraband and the next-shift penalty`.

---

### Task 10: World — the security room

**Files:**
- Create: `src/world/securityRoom.ts`
- Modify: `src/world/hingedDoor.ts`, `src/world/scene.ts` (`loungeWestNorth` split around the doorway, `pillarPositions`, `ARCADE_TV_MOUNTS`, `OUTER_DOORWAYS`, `createGuardNavigationGraph`, `updateOuterDoorTraffic`, `closeStaffDoors`), `src/world/maintenanceCloset.ts` (skimmer locker removed), `src/world/interactables.ts`, `src/world/tvContent.ts` (`tvFeed` count), `src/world/securityGuards.ts` (`inStaffRoom`), `src/reporters.ts` (`STAFF_AREAS`), `src/main.ts` (door press, context), `docs/superpowers/specs/2026-12-24-pay-to-work-v3d-design.md` (a "Revised by V3C2" note)
- Test: `tests/world/securityRoom.test.ts` (new), `tests/world/maintenanceCloset.test.ts`, `tests/world/employeeRoom.test.ts`, `tests/world/interactables.test.ts`, `tests/world/arcadeTvs.test.ts`, `tests/world/tvContent.test.ts`, `tests/world/world.test.ts`, `tests/ui/reporters.test.ts`

**Interfaces — Produces:**
- `SECURITY_ROOM_BOUNDS` from the value table, and `SECURITY_DOOR_CLOSE_SECONDS = 4`
- `SECURITY_DESK_SEAT = { x: 15.3, z: -20.0, yaw: Math.PI / 2 }`: the guard faces the monitor wall at x = 16.82. Nudge up to 0.3 m.
- `isInSecurityRoom(p: { x: number; z: number }): boolean` and `nearSecurityRoom(p): boolean` (inside, or within 2.5 m of the doorway centre (13, -17.5))
- `buildSecurityRoom(scene, physics, interactables, toolSpots: ToolSpotItems): { door: HingedDoor; monitorScreens: THREE.Mesh[] }`. It builds:
  - the south wall at z = -15, with a collider and an occluder
  - a desk and chair
  - a monitor wall with 8 screen meshes named `security_monitor_${i}`
  - the Skimmer shelf on the south wall's inside face, as `tool_spot_skimmer`
  - one point light (6 m range)
  - the `SECURITY` sign over the lobby side of the doorway
- `HingedDoorSpec` gains `wall?: 'north' | 'east'`. The `east` variant takes `zMin`, `zMax`, `roomX` and `hinge: 'north' | 'south'`, and its leaf swings into the room (+X). Build it in the north frame under a parent rotated −π/2; `inSweep` and the collider map world points into that frame.
- `OuterDoorId` gains `'security_door'` (label `Security Door`; staff-only; guards may open it)
- `InteractableContext.securityDoorUnlocked?: boolean`. `main.ts` passes `hasValidSecurityKey(state, LOCAL_PLAYER_ID) || isInSecurityRoom(playerPos)`.
- Guard nodes 53–55: front (11.4, -17.5) joined to lobby nodes 2 and 4, inside (14.4, -17.5), then the desk seat. Customers never get them.
- `STAFF_AREAS` gains the room, with its wait point at the front node
- `ARCADE_TV_SCREEN_COUNT = 12` in `tvContent.ts`; `tvFeed`'s default count uses it

Door rules:
- **The player:** a closed door opens only when `securityDoorUnlocked`. Otherwise the prompt is the locked line and E plays `playLose` with the toast `Security Door — Locked (needs a key)`. An open door can always be closed.
- **Self-closing:** `updateOuterDoorTraffic` gains `dt`. Once the door has been open for `SECURITY_DOOR_CLOSE_SECONDS` with no player or guard in its swing or within 1.2 m of the doorway, it closes. The timer restarts whenever someone is there.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the room fills x 13–17 from the north wall to z = -15, with a floor at y = -0.05 and solid walls', () => {});
it('the east pillar and tv_pair_lobby_east are gone; 12 TV screens remain and the rotation shows every card', () => {});
it('the lobby wall is whole around the doorway: panels, lintel and colliders', () => {});
it('the door is locked without a valid key and opens with one', () => {});
it('an expired key does not open it', () => {});
it('opens from the inside without a key', () => {});
it('closes 4 s after the doorway clears, never on a body', () => {});
it('guards open it and walk to the desk; customers and reporters never enter', () => {});
it('the Skimmer shelf is in the room, takeable and aimable; the closet has no skimmer spot', () => {});
it('every nav edge stays walkable, with the door passable for guards', () => {});
it('closeStaffDoors shuts it at a new shift', () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement** to the rules above. Make sure no camera from Task 12 needs this room: the room has none.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C2 security room with a locked self-closing door and the Skimmer shelf`.

---

### Task 11: World — guard visits, guard pickpocketing and the tail

**Files:**
- Create: `src/world/guardVisits.ts` (pure)
- Modify: `src/world/securityGuards.ts`, `src/minigames/pickpocket.ts`, `src/scavengeActions.ts` (`emptyWallet`), `src/main.ts`
- Test: `tests/world/guardVisits.test.ts` (new), `tests/world/securityGuards.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`, `tests/ui/scavengeActions.test.ts`

**Interfaces:**
- **Consumes:** `SECURITY_DESK_SEAT` and nodes 53–55 (Task 10), `PICKPOCKET_GUARD` and `guardKeyZones` (Task 9), `penalty.activeThisShift` (Task 9).
- **Produces:**
  - `guardVisits.ts`:
    - `SECURITY_VISIT_SECONDS = [30, 60]` and `SECURITY_VISIT_GAP_SECONDS = [20, 45]`
    - `class GuardVisitSchedule { constructor(rng: () => number); reset(): void; step(dt: number, seated: boolean): 'send' | 'release' | null; abort(): void }`. Its states are gap, then send and wait for the guard to sit, then visit, then release, then a new gap.
  - `SecurityGuardManager`:
    - `setSecurityDesk(desk: { x: number; z: number; yaw: number } | null): void`
    - `isMonitoring(): boolean`
    - `reset(shift: number, opts?: { tail?: boolean }): void`
    - `findPickpocketTarget(eye: THREE.Vector3, forward: THREE.Vector3): { id: string } | null`
    - `TAIL_DISTANCE_M = [3, 6]`
    - `Guard.mode` gains `'visiting' | 'monitoring' | 'tailing'`
    - `create` builds `guardCount(Infinity) + 1` meshes. The tail's id is `guard_tail`.
  - `PickpocketMinigame` options: `{ target: { kind: 'customer'; pocket: NpcPocket; distracted: boolean } | { kind: 'guard' }; stickyFingersLevel: number }`. A guard target uses `guardKeyZones` and the title `Pickpocket / Security Room Key`. The finish value is the zone's prize, as now.
  - `main.ts`: `securitySees(eye: THREE.Vector3, range?: number): boolean` (guards only until Task 12). It replaces all five `guards?.hasLineOfSight` calls, including Dez's `guardSees`.

Rules:
- **Visits:**
  - On `send`, the nearest patrolling guard by `pathDistance` (never the tail or the escort) walks to the desk and sits, using `COUCH_POSE`. He is then in mode `monitoring`.
  - On `release`, he patrols again.
  - Pursuit or an escort aborts the visit. A monitoring guard ignores `alert()`, but still pursues a wanted player he sees.
- **Trespass:** while the player is in the room, unwanted, and `securitySees(eye)`: `MARK_OUTFIT_WANTED`, `guards.alert(eye)`, `playLose` and the toast `Security: "You can't be in here!"`.
- **Guard pickpocketing:**
  - Same rules as customers: within 2 m, from behind, line of sight. Any mode but pursuing or escorting.
  - A guard whose key is in `state.security.keysLifted` shows `Their pockets are empty`.
  - The nearer of the guard and customer targets wins.
  - A success toasts `Lifted a security room key.`
  - A failure (prize 0) dispatches `PICKPOCKET_GUARD` with `success: false`, then `startShakedown(guardId)` at once.
  - Witness rules are the customers'.
- **The tail:** when `opts.tail` is set, an extra guard starts on the guard node nearest 4.5 m from `SPAWN_POS`.
  - Beyond 6 m he walks after the player at `GUARD_CHASE_SPEED_MPS` until within 4.5 m. Under 3 m he stands.
  - He plans through every door a guard can open, waits outside stalls, and sees and pursues like any guard.
  - `main.ts` passes `tail: player.penalty.activeThisShift` at every `guards.reset`.
- **Emptying a wallet** while `securitySees(eye)` marks the outfit wanted, alerts the guards and toasts `Security saw you empty that wallet!` (see the notes).

- [ ] **Step 1: Write the failing tests.**

```ts
it('the schedule keeps a guard seated about half of a 720 s shift', () => {
  // seeds 1–20, seated 10 s after each send: seated share within [0.4, 0.6]; visits 30–60 s
});
it('only one guard visits at a time, and the tail and escort never do', () => {});
it('a guard walks through the security door to the desk, sits facing the monitors, and leaves on release', () => {});
it('a monitoring guard ignores alerts but pursues a wanted player he sees', () => {});
it('guards are pickpocket targets only from behind, within 2 m, with line of sight', () => {});
it('a failed lift on a guard starts a shakedown at once', () => {});
it('the tail keeps 3–6 m behind and follows through the closet door', () => {});
it('waits outside a stall', () => {});
it('the tail never catches an honest player', () => {});
it('a trespasser seen by a guard is marked wanted', () => {});
it('emptying a wallet in sight of a guard marks the outfit wanted', () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement** to the rules above.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C2 guards visit the security room, carry keys, and tail a penalised player`.

---

### Task 12: World — cameras, lamps and monitor feeds

**Files:**
- Create: `src/world/securityCameras.ts`
- Modify: `src/world/scene.ts` (build, `render`, `dispose`), `src/main.ts` (`securitySees`, the live flag)
- Test: `tests/world/securityCameras.test.ts` (new), `tests/ui/fence.test.ts`

**Interfaces:**
- **Consumes:** `monitorScreens`, `nearSecurityRoom` (Task 10); `isMonitoring` (Task 11); `securitySees` (Task 11).
- **Produces:**
  - `interface SecurityCameraSpec { id: string; zone: 'lobby' | 'hall' | 'west' | 'snack' | 'bar' | 'casino'; x: number; y: number; z: number; yaw: number; pitch: number }`
  - `SECURITY_CAMERAS: readonly SecurityCameraSpec[]`: 8 cameras. Lobby 1, central hall 2, West Wing 1, snack lounge 1, Token Tap floor 1, casino 2. The builder places them and lists them in the report.
  - `CAMERA_VIEW_HALF_ANGLE_DEG = 45`, `CAMERA_RANGE_M = 14`, `CAMERA_LAMP_FLASH_HZ = 1.5`
  - `cameraSeesPoint(cam: SecurityCameraSpec, eye: THREE.Vector3, world: Pick<InteractableManager, 'hasLineOfSight'>): boolean`
  - `class SecurityCameras { constructor(scene: THREE.Scene, interactables: InteractableManager); setLive(live: boolean): void; update(dt: number): void; sees(eye: THREE.Vector3): boolean; dispose(): void }`. `sees` is false while not live.
  - `MONITOR_FEED_WIDTH = 256`, `MONITOR_FEED_HEIGHT = 144`
  - `class SecurityMonitors { constructor(screens: THREE.Mesh[], cameras: readonly SecurityCameraSpec[]); update(renderer: Pick<THREE.WebGLRenderer, 'render' | 'setRenderTarget' | 'getRenderTarget'>, scene: THREE.Scene, active: boolean, live: boolean): void; dispose(): void }`. It renders at most one feed per call and none when inactive. It hides the monitor screens during the feed render and restores the previous render target. A small `REC` dot on each screen flashes while live.
  - `ArcadeWorld.setSecurityCamerasLive(live: boolean): void` and `ArcadeWorld.securityCamerasSee(eye: THREE.Vector3): boolean`. `render()` runs the monitors with `active = nearSecurityRoom(playerPos)`.

`main.ts` calls `world.setSecurityCamerasLive(guards?.isMonitoring() ?? false)` each frame. `securitySees` becomes `guards seeing || world.securityCamerasSee(eye)`. Every crime that a guard seeing would trigger now also fires on a live camera: theft, tampering, skimming, pickpocketing, emptying a wallet, a failed lift, trespass, and Dez's refusal. Each goes through the existing outcome code: marked wanted, then `guards.alert`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('has 8 cameras in the agreed zones', () => {});
it('no camera sees into a restroom, the closet, the employee room or the security room', () => {});
it('no camera sees the spot in front of Dez', () => { /* the standing point of fenceNpc.test's aim test */ });
it('a camera sees through its cone and range, and not through occluders', () => {});
it('lamps are dark when not live and flash at 1.5 Hz when live', () => {});
it('feeds are 256×144, render one per frame in turn, and only near the room', () => {});
it('feeds stop rendering when the player leaves the room', () => {});
it('dispose frees every render target, lamp material and geometry', () => {});
it('Dez refuses while a live camera sees the player', () => { /* the overlay refresh disables deals; a click is refused */ });
```

- [ ] **Step 2: Run** both test files. Expect FAIL.
- [ ] **Step 3: Implement** to the interfaces above. Feeds use a `PerspectiveCamera` per camera (fov 60, aspect 16:9).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C2 security cameras, red lamps and live monitor feeds`.

---

### Task 13: UI — shakedown, report, tail line, locker and Dez

**Files:**
- Modify: `src/stealthFlow.ts` (`confiscationToast`, `clockOutConfirm`, `TAIL_OBJECTIVE_TEXT`), `src/ui/shiftReport.ts`, `src/ui/lockerModel.ts`, `src/ui/lockerModal.ts`, `src/ui/fenceModel.ts`, `src/ui/inventoryModel.ts`, `src/ui/inventoryModal.ts`, `src/main.ts` (`startShakedown`, HUD `objective`, clock-out)
- Test: `tests/ui/stealthFlow.test.ts`, `tests/ui/uiViews.test.ts`, `tests/ui/locker.test.ts`, `tests/ui/fence.test.ts`, `tests/ui/inventory.test.ts`

**Interfaces — Produces:**
- `confiscationToast(lootCents, tickets, tools, wallets = 0, contraband: { keys: number; penalty: boolean } = { keys: 0, penalty: false })`
- `clockOutConfirm(equipment, endsRun, warnedAt, nowMs, holdingSkimmer = false)`. `ClockOutWarnedAt.reason` gains `'contraband'`.
- `TAIL_OBJECTIVE_TEXT = 'A guard is tailing you this shift'`
- `InventoryView.pockets.keys: string[]`: key labels

Copy:
- **Keys:** `Security Room Key (valid)` / `Security Room Key (expired)`, in the locker, the Inventory and Dez's sell tab. Each key is one row. Dez's price is 200¢ or 100¢.
- **Shakedown toast**, appended:
  - `Security took ${n} security room key${n === 1 ? '' : 's'}.`
  - when penalised: `Next shift: half your starting cash, and a guard on your tail.`
- **Report lines:**
  - `Security confiscated the Skimmer you were holding.`
  - `Security confiscated ${n} security room key${s}.`
  - `Next shift: your starting cash is halved and a guard tails you.`
- **Clock-out with the Skimmer in hand:** `Clocking out with the Skimmer gets it confiscated: next shift your starting cash is halved and a guard tails you. Press [E] on the manager again to clock out anyway.`
- **Locker:**
  - Disguise rows (from Task 7) show icon and name, with blocked reasons.
  - A stored Skimmer's note: `A stored Skimmer stays here across shifts.`
  - Any other stored tool keeps its note.
- **Inventory tool texts:** the Skimmer reads `Empties coin boxes into your pocket — contraband if you're caught`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the shakedown toast names keys and the penalty', () => {});
it('the report shows each contraband line', () => {});
it('the HUD objective reads the tail line during a penalty shift, and the escort line wins', () => {});
it('the clock-out warns once about the Skimmer, and a second press goes through', () => {});
it('the locker lists keys and disguises with their reasons', () => {});
it('Dez lists each carried key at its price; locker keys are not offered', () => {});
it('the Inventory lists carried keys under Pockets', () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** In `startShakedown`, read the keys and `carriesContraband` before the dispatch. HUD objective: `escortObjective ?? (state.phase === 'shift' && penalty.activeThisShift ? { text: TAIL_OBJECTIVE_TEXT, bearingRad: null } : null)`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(ui): V3C2 contraband toasts, report lines, tail line, locker and Dez rows`.

---

### Task 14: Browser smoke and screenshot scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`, `shots-v3c2.cjs`, `perf-v3c2.cjs`, `smoke-v3c-on-v3c2.cjs`

- [ ] **Step 1: Write `smoke-v3c2.cjs`**, based on `smoke-v3c.cjs` with its safety header unchanged. Give it lettered sections that can each run alone. Cover:
  - no coin job on the board
  - Esc before Space refunding
  - the out-of-order card
  - Lost & Found return and the Prize Counter shop
  - the claw refusal while carrying a disguise
  - repeat lifts and an empty purse
  - a guard key lift and a failed lift's shakedown
  - the locked door, opening it with a key, and its self-close
  - taking the Skimmer, then confiscation at shift end with halved cash next shift and the tail line
  - camera lamps live while a guard sits; a camera catch
  - Dez buying keys
  - locker keys and disguises
  - Esc never opening Pause
- [ ] **Step 2: Write `shots-v3c2.cjs`:** the room from the doorway, the monitors, a lit camera, the Lost and Found sign, the moved counter and claw, an out-of-order cabinet, the locker window, Dez's key rows, the tail line (1280×720). Write `perf-v3c2.cjs`, based on `perf-v3c.cjs`: fps at spawn, in the lobby, and inside the room with feeds on.
- [ ] **Step 3: Write `smoke-v3c-on-v3c2.cjs`** from `smoke-v3c.cjs`. Change only the checks this slice changed on purpose (the coin hand-in, the Skimmer fine, the Prize Counter wallet return), and list each change.
- [ ] **Step 4: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them; the user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Task 7 and Task 13 split the locker window.** Task 7 owns the disguise rules, the claw and Dez refusals and the wardrobe and Inventory lists. Task 13 owns the window rows for keys and disguises, as the given breakdown puts them. A reviewer can judge the sim rules without the window.
- **`securitySees` starts in Task 11, not Task 12.** Trespass and guard-sight checks need it first. Task 12 only adds the cameras, so each task stays testable alone.
- **Emptying a wallet** has no witness check today. §3.2 lists it as something a guard seeing would trigger, so Task 11 adds a security-sight check (guards, then cameras), with no customer witness. Drop it if the user disagrees.
- **The Skimmer clock-out warning** (Task 13) is not in the spec. It reuses the equipment warning the Skimmer loses in Task 9, so clocking out is never a silent penalty.
- No other merges or splits.
