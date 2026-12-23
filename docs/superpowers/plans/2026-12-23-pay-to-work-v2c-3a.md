# Pay to Work — V2C-3A Implementation Plan (Fixes, Counters, 2nd Restroom & Packed Lucky Lounge)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver **V2C-3A** of *Pay to Work*: fix Air Hockey's corner-trapping AI, make High-Low Dice's 3 betting zones 100% unobstructed, enclose the Bartender on 3 sides and trim the Manager's redundant rear counter, add a **2nd exterior 5-stall Restroom annex** off the South Lounge, and remodel the Lucky Lounge into a tighter, packed VIP casino (`12m × 34m`) with **5 new fast-paced gambling games** (Big Money Wheel, Casino War, Neon Plinko, Three-Card Monte, Lucky Scratch-Off Kiosk), **8 Lucky Slots**, and **2× Blackjack**.

**Architecture:** Adds 5 pure Cash-only casino simulations in `src/sim/` (`moneyWheel.ts`, `casinoWar.ts`, `plinko.ts`, `threeCardMonte.ts`, `scratchOff.ts`) with per-player state under `PlayerState`. Builds physical 3D casino fixtures (`MoneyWheel3D`, `CasinoWarTable3D`, `PlinkoMachine3D`, `MonteTable3D`, `ScratchKiosk3D`) and safe-DOM overlays. Extends `ArcadeWorld`'s floor collider (`y = -0.05`) to cover both West and South exterior restroom annexes, shrinks the Lucky Lounge to `x ∈ [17, 29], z ∈ [-17, 17]`, and verifies obstacle-free BFS navigation.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md)

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Cash-Only Casino Games:** All 5 new gambling games wager and pay out **Cash only** (never tickets or quota), rounding fractional payouts to nearest `50` cents (`roundHalfDollar`).
- **Safe DOM:** Zero `innerHTML` across all UI/views.
- **Zero Rapier Floor Jitter & Full Occlusion:** Floor collider top stays strictly at `y = -0.05` across main hall (`x ∈ [-31, 31], z ∈ [-23, 23]`), West Restroom annex (`x ∈ [-37.5, -31.0]`), AND South Restroom annex (`z ∈ [23.0, 29.5]`).
- **Scope Boundary:** Do NOT implement V2C-3B (Claw Machines, Pickpocketing, Security Guards, Disguises) or V2B multiplayer in V2C-3A.

## Review Focus

1. **Air Hockey anti-trap & stall-breaker:** Puck pinned in a top corner with AI nearby must break free within `<= 2.0s` (never trapped indefinitely) without teleporting through walls or awarding phantom goals. *(Pinned in Task 1)*
2. **High-Low Dice felt visibility:** Dice pit must sit behind `UNDER 7 / EXACT 7 / OVER 7` zones (`pitZ < zonesZ`), rim height `<= 0.07m`, and resting dice bottoms `>= feltY` so all three betting options are 100% unobstructed from all 3 seats. *(Pinned in Task 1)*
3. **5 New Pure Casino Sims Cash & Edge-Case Math:** Casino War tie → Surrender returns `50%` rounded to `$0.50` / Go to War validates extra cash; Big Money Wheel, Neon Plinko, Three-Card Monte (`2.5×` rounded to `$0.50`), and Scratch-Off never allow negative cash or mutate tickets/quota. *(Pinned in Task 2)*
4. **3D Animation-to-Result Integrity:** Big Money Wheel stops on the exact rolled segment, Neon Plinko chip lands in the exact rolled multiplier bucket, and Three-Card Monte shuffles & reveals the exact rolled winning cup BEFORE displaying win/loss payouts. *(Pinned in Tasks 3 & 5)*
5. **2nd Exterior Restroom Annex & Tighter Lucky Lounge Clearance:** South Restroom annex (`z ∈ [23.0, 29.5]`) sits strictly outside `z = +23.0` behind a single flush `RESTROOM` door (`south_restroom_door`) with 5 stalls (`south_stall_door_0..4`); tighter Lucky Lounge (`x ∈ [17, 29], z ∈ [-17, 17]`) houses all tables, 8 slots, and Frank with zero nav-graph obstacle intersections; Bartender enclosed on 3 sides, Manager enclosed on 3 sides (no rear counter). *(Pinned in Task 4)*

---

### Task 1: Quick Fixes — Air Hockey Corner-Trap AI & Unobstructed High-Low Dice Table

**Files:**
- Modify: `src/minigames/airHockey.ts`
- Modify: `src/world/diceTable3d.ts`
- Modify: `tests/minigames/v2c2RevisionsGames.test.ts`
- Modify: `tests/world/baccaratAndDice3d.test.ts`

- [ ] **Step 1:** Add failing test in `tests/minigames/v2c2RevisionsGames.test.ts` placing the Air Hockey puck in the top-left corner at low velocity and running 150 frames (`2.5s`) — assert the puck escapes the corner pocket (`hypot(puckX - cornerX, puckY - cornerY) > 70`).
- [ ] **Step 2:** Implement corner backoff AI + `1.2s` stall-breaker center-pop impulse in `src/minigames/airHockey.ts`.
- [ ] **Step 3:** Reposition `DiceTable3D`'s pit cleanly to the back half (`pitZ = -0.22`, lower bevelled rim `0.06m`) and paint `UNDER 7 (1:1)`, `EXACT 7 (4:1)`, `OVER 7 (1:1)` cleanly across the front half (`z ≈ +0.26`), keeping resting dice cleanly above felt; add geometry clearance assertion in `tests/world/baccaratAndDice3d.test.ts`.
- [ ] **Step 4:** Run `npx vitest run tests/minigames/v2c2RevisionsGames.test.ts tests/world/baccaratAndDice3d.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`fix: prevent Air Hockey AI corner trapping and uncover High-Low Dice betting zones`).

---

### Task 2: 5 New Pure Cash-Only Casino Sims (`MoneyWheel`, `CasinoWar`, `Plinko`, `ThreeCardMonte`, `ScratchOff`)

**Files:**
- Create: `src/sim/moneyWheel.ts`
- Create: `src/sim/casinoWar.ts`
- Create: `src/sim/plinko.ts`
- Create: `src/sim/threeCardMonte.ts`
- Create: `src/sim/scratchOff.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`
- Create: `tests/sim/v2c3aCasino.test.ts`

**Interfaces:**
- `PlayerState` adds `moneyWheel`, `casinoWar`, `plinko`, `threeCardMonte`, `scratchOff` sub-states.
- `Action` adds:
  - `MONEY_WHEEL_SPIN` / `MONEY_WHEEL_RESET`
  - `CASINO_WAR_BET` / `CASINO_WAR_SURRENDER` / `CASINO_WAR_GO_TO_WAR` / `CASINO_WAR_RESET`
  - `PLINKO_DROP` / `PLINKO_RESET`
  - `MONTE_START` / `MONTE_PICK` / `MONTE_RESET`
  - `SCRATCH_BUY` / `SCRATCH_REVEAL` / `SCRATCH_RESET`
- All 5 update `cashCents` and `shiftStats.casinoNetCents` ONLY (zero ticket/quota changes) and reset cleanly on `NEXT_SHIFT` / `START_RUN`.

- [ ] **Step 1:** Write comprehensive TDD unit tests in `tests/sim/v2c3aCasino.test.ts` covering all 5 games, tie/war/surrender rules, `$0.50` rounding, insufficient-cash guards, and zero ticket/quota mutation.
- [ ] **Step 2:** Implement the 5 pure sim modules + `types.ts` / `config.ts` / `engine.ts` wiring.
- [ ] **Step 3:** Run `npx vitest run tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(sim): add pure Money Wheel, Casino War, Plinko, Three-Card Monte, and Scratch-Off sims`).

---

### Task 3: Physical 3D Casino Fixtures & Interactables (`MoneyWheel3D`, `CasinoWarTable3D`, `PlinkoMachine3D`, `MonteTable3D`, `ScratchKiosk3D`)

**Files:**
- Create: `src/world/moneyWheel3d.ts`
- Create: `src/world/casinoWarTable3d.ts`
- Create: `src/world/plinkoMachine3d.ts`
- Create: `src/world/monteTable3d.ts`
- Modify: `src/world/assets.ts` (add `'scratch_kiosk'` procedural asset)
- Modify: `src/world/interactables.ts` (add `slots_3..7`, `blackjack_1_seat_0..2`, `money_wheel`, `casino_war_seat_0..2`, `plinko_0`, `plinko_1`, `monte_seat_0..2`, `scratch_kiosk`, `south_restroom_door`, `south_stall_door_0..4`)
- Create: `tests/world/v2c3aCasino3d.test.ts`

- [ ] **Step 1:** Write failing tests in `tests/world/v2c3aCasino3d.test.ts` verifying animation-to-result integrity for `MoneyWheel3D` (lands on exact target segment before `onComplete`), `PlinkoMachine3D` (chip lands in exact target bucket before `onComplete`), `MonteTable3D` (shuffles 3 cups cleanly and lifts picked cup), `CasinoWarTable3D` (renders Player & Dealer 3D cards on felt + 3 seats), and new interactable IDs/prompts.
- [ ] **Step 2:** Implement all 3D fixtures, `scratch_kiosk` asset, and `interactables.ts` expansions (with clean `dispose()` on every 3D fixture).
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): add 3D Money Wheel, Casino War, Plinko, Three-Card Monte, Scratch Kiosk, and interactables`).

---

### Task 4: World Remodel — 3-Sided Counters, 2nd Exterior Restroom Annex & Tighter Packed Lucky Lounge

**Files:**
- Modify: `src/world/scene.ts`
- Modify: `tests/world/world.test.ts`, `tests/world/npcs.test.ts`

**Exact Spatial Changes:**
1. **Manager Booth:** Remove South (4th) counter wall/collider/occluder; keep North, West, and East counter walls cleanly against the Lobby/Hall wall.
2. **Bartender Counter:** Add North & South side counter wing returns (`x ∈ [-30.8, counterX]`) enclosing the Bartender on 3 sides against the West back-bar wall while preserving `>= 1.2m` stool walk-up gap and `< 2.2m` bartender reach.
3. **2nd Exterior Restroom Annex (South Lounge):**
   - Split South exterior wall (`z = +23.0`) around a single doorway cutout (`x ∈ [-1.9, -0.1]`, flush `RESTROOM` sign + `south_restroom_door`).
   - Build separate enclosed annex strictly outside `z = +23.0` (`x ∈ [-6.5, 4.5], z ∈ [23.0, 29.5]`, `71.5 m²`), extend floor collider (`y` top = `-0.05`) to cover `z ∈ [-24, 30.5]`, add 3-sink vanity + mirror + **5 interactive walk-in stalls** (`south_stall_door_0..4`). Export `SOUTH_RESTROOM_ANNEX_BOUNDS`.
4. **Compact, Packed Lucky Lounge (`x ∈ [17, 29], z ∈ [-17, 17]`):**
   - Pull East exterior casino wall from `x = 31` → `x = 29` and North/South casino walls from `z = ±23` → `z = ±17` (East Corridor archway stays sole crossing at `z ∈ [-3, 3]`).
   - Place: **2× Blackjack** (`blackjack_0`, `blackjack_1`), **Roulette**, **Baccarat**, **High-Low Dice**, **Big Money Wheel**, **Casino War**, **2× Neon Plinko**, **Three-Card Monte**, **Lucky Scratch-Off Kiosk**, **8× Lucky Slots** (two 4-machine banks), and **Frank's VIP Booth**, plus warm chandeliers, velvet ropes, and potted trees.
   - Update `createArcadeNavigationGraph()` and `solidObstacles` in `tests/world/npcs.test.ts` to verify 0 edge intersections across the remodeled floorplan.

- [ ] **Step 1:** Implement world remodel in `src/world/scene.ts`.
- [ ] **Step 2:** Update `tests/world/world.test.ts` and `tests/world/npcs.test.ts` for 3-sided counters, South Restroom annex (5 stalls + floor collider), tighter Lucky Lounge, and 0 nav-edge obstacle hits.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): remodel 3-sided counters, add South exterior restroom annex, and pack Lucky Lounge`).

---

### Task 5: Casino Views (`MoneyWheelView`, `CasinoWarView`, `PlinkoView`, `MonteView`, `ScratchOffView`) + CSS

**Files:**
- Create: `src/minigames/moneyWheelView.ts`
- Create: `src/minigames/casinoWarView.ts`
- Create: `src/minigames/plinkoView.ts`
- Create: `src/minigames/monteView.ts`
- Create: `src/minigames/scratchOffView.ts`
- Modify: `src/style.css`
- Create: `tests/ui/v2c3aCasinoViews.test.ts`

- [ ] **Step 1:** Write failing safe-DOM tests in `tests/ui/v2c3aCasinoViews.test.ts` (including throwing `innerHTML` traps and animation-masking checks so payouts stay hidden while wheel/chip/cups animate!).
- [ ] **Step 2:** Implement all 5 compact bottom-docked/kiosk views + styles.
- [ ] **Step 3:** Run `npx vitest run tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(ui): add Money Wheel, Casino War, Plinko, Three-Card Monte, and Scratch-Off views`).

---

### Task 6: Main Loop Wiring — 5 New Casino Games, 2nd Blackjack, 8 Slots, South Restroom Doors & Full Verification

**Files:**
- Modify: `src/main.ts`

- [ ] **Step 1:** Wire all 5 new casino modes (`'money_wheel'`, `'casino_war'`, `'plinko'`, `'three_card_monte'`, `'scratch_off'`), 2nd Blackjack table seats, `slots_0..7`, and `south_restroom_door` / `south_stall_door_0..4` with clean `setMode` before `exitPointerLock()`, spoiler-free animation cash masking, `Esc` stand-up (`requestLock = false`), and full shift-end / restart / timer-expiry teardown.
- [ ] **Step 2:** Run full verification: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }` and commit (`feat: wire V2C-3A packed Lucky Lounge games and South exterior restroom`).
