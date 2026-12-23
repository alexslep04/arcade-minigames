# Pay to Work — V2C-1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver **V2C-1** of *Pay to Work*: 8-minute shifts, steep economy & upgrade difficulty overhaul, 3s/6s sprint stamina system with top-of-screen HUD bar, Cash-only Sit-Down Bar ("The Token Tap"), Cash-only interactive Loan Shark ("Frank") with 2× debt & compounding interest, redesigned multi-room hallway arcade (with separate off-hallway Restroom, Bar, and East Corridor to Lucky Lounge), and randomized daily arcade cabinet assignments.

**Architecture:** Extends V2A's clean decoupled simulation (`src/sim/` pure TypeScript, zero Three.js/Rapier/DOM imports) with `src/sim/loanShark.ts`, `src/sim/bar.ts`, and deterministic `machineSlotAssignment` shuffling. Adds pure `src/world/stamina.ts` driving `ArcadeWorld` sprint physics and `HudView`'s top stamina bar. Redesigns `ArcadeWorld` into a `36m × 26m × 4.5m` multi-room hallway floorplan with obstacle-free BFS NPC navigation and dynamic daily cabinet slot swapping (`applyMachineSlotAssignment`) that cleanly prepares 10 reserved slots for V2C-2's upcoming games.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md)

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Multiplayer-Ready State:** Per-player cash, loan debt, bar buffs, and shift stats live under `players: Record<PlayerId, PlayerState>`; shared tickets, quota, timer (`480`s), stacked events, upgrades, and `machineSlotAssignment` live at the root `GameState`.
- **Cash-Only Bar & Loan Shark:** All bar drinks (*Corporate Espresso $2.00*, *Liquid Luck Beer $3.00*, *House Tap Water Free*) and all Loan Shark debt/repayment/interest are **100% Cash-based** and never alter the ticket quota.
- **Safe DOM:** Use `createElement` + `textContent` across all UI/modals (zero `innerHTML`).
- **Wall Occlusion & Clean GPU Disposal:** Every corridor/room wall, counter, and pillar must be registered as a raycast occluder; daily cabinet reshuffling must dispose replaced cabinet meshes/textures cleanly without GPU leaks.
- **Scope Boundary:** Do NOT implement V2C-2's 10 new arcade games / 2 new casino games, V2C-3's stealing/security guards, or V2B multiplayer in V2C-1.

## Review Focus

1. **Loan Shark overdue interest & garnishment math:** Borrowing `$5.00` sets `debtCents = 1000` (`2×`); on each subsequent shift where `debtCents > 0`, interest compounds `+50%` rounded to nearest `50` cents; once `overdueShifts >= 2`, morning budget garnishment deducts at most `50%` of the day's budget AND never exceeds `debtCents` (no negative debt or negative cash). *(Pinned in Task 1)*
2. **Sprint stamina exhaustion & Espresso buff:** Normal sprint drains `1.0 → 0.0` in exactly `3.0s` and refills `0.0 → 1.0` in exactly `6.0s`; hitting `0.0` locks sprinting until `>= 0.10` so holding Shift never stutters. Corporate Espresso halves drain (`6.0s` sprint) and boosts sprint speed by `+20%` without breaking walk speed. *(Pinned in Task 2)*
3. **Multi-room navigation graph & hallway collisions:** Every edge in `createArcadeNavigationGraph()` must avoid all corridor walls, Bar counter, Restroom walls, cabinet alcoves, and Lucky Lounge tables, with the East Corridor archway as the sole Lucky Lounge crossing. *(Pinned in Task 4)*
4. **Daily cabinet reshuffle live-screen & interactable cleanup:** Re-assigning cabinets on `NEXT_SHIFT` / `START_RUN` must clear any active live screen texture, unregister stale interactable references, register new `MachineId`s on the shuffled slots, update `NpcManager`'s `CabinetAnchor`s, and dispose replaced geometries/materials/textures. *(Pinned in Task 5)*
5. **`Esc` & Pointer Lock transitions for Bar & Loan Shark modals:** Pressing `Esc` inside `BarModal` or `LoanSharkModal` must close only the modal (`requestLock = false`) without opening the Pause menu. *(Pinned in Task 6)*

---

## File Map

| File | Responsibility |
|---|---|
| `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts` | 8-min shift (`480`s), steep V2C quota & upgrade curves, `DrinkId`, `LoanSharkState`, `BarBuffState`, `machineSlotAssignment`, Liquid Luck `+25%` payout hook |
| `src/sim/loanShark.ts` | Pure cash-only Loan Shark borrowing (`2×`), partial/full repayment, `+50%` compounding overdue interest, and 50% morning budget garnishment |
| `src/sim/bar.ts` | Pure cash-only Bar drink purchases (*Corporate Espresso*, *Liquid Luck Beer*, *House Tap Water*) |
| `src/world/stamina.ts` | Pure 3s-drain / 6s-regen sprint stamina controller with exhaustion lockout and Corporate Espresso buff |
| `src/ui/barModal.ts`, `src/ui/loanSharkModal.ts` | Safe-DOM Cash-only modals for "The Token Tap" bar and Frank's VIP Loans |
| `src/ui/hud.ts`, `src/style.css` | Top-of-screen Stamina Bar, active drink buff indicator, modal styles |
| `src/world/assets.ts`, `src/world/scene.ts`, `src/world/interactables.ts`, `src/world/npcs.ts` | Redesigned `36m × 26m × 4.5m` multi-room hallway arcade (Lobby, Main Hall, West Corridor + separate Restroom, South-West Sit-Down Bar, East Corridor + Lucky Lounge), Bartender & decorative props, dynamic `applyMachineSlotAssignment()` |
| `src/main.ts` | Wire Bar, Loan Shark, Stamina HUD, daily cabinet reshuffling, and morning garnishment toasts |

---

### Task 1: Economy Overhaul — 8-Min Shifts, Steep Curves, Cash-Only Loan Shark & Bar Sim

**Files:**
- Modify: `src/sim/types.ts`
- Modify: `src/sim/config.ts`
- Create: `src/sim/loanShark.ts`
- Create: `src/sim/bar.ts`
- Modify: `src/sim/engine.ts`
- Test: `tests/sim/loanShark.test.ts`
- Test: `tests/sim/bar.test.ts`
- Modify: `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`

**Interfaces:**
- Produces in `src/sim/types.ts`:
  - `DrinkId = 'espresso' | 'liquid_luck' | 'tap_water'`
  - `LoanSharkState = { debtCents: number; overdueShifts: number; borrowedThisShift: boolean; lastGarnishedCents: number }`
  - `BarBuffState = { espressoActive: boolean; liquidLuckPlaysRemaining: number; boughtDrinksThisShift: DrinkId[] }`
  - `PlayerState` adds `loan: LoanSharkState` and `barBuffs: BarBuffState`
  - `GameState` adds `machineSlotAssignment: MachineId[]`
  - `Action` adds `LOAN_BORROW` (`{ type: 'LOAN_BORROW'; playerId: PlayerId; principalCents: number }`), `LOAN_REPAY` (`{ type: 'LOAN_REPAY'; playerId: PlayerId; amountCents: number }`), `BAR_BUY_DRINK` (`{ type: 'BAR_BUY_DRINK'; playerId: PlayerId; drinkId: DrinkId }`)
- Produces in `src/sim/config.ts`:
  - `SHIFT_DURATION_SECONDS = 480`
  - V2C `SHIFT_SCHEDULE_TABLE` (`500, 750, 1150, 1700, 2450, 3500, 5000, 7000, 9800, 13500`; shifts 11+ `× 1.38` rounded to nearest `50`)
  - V2C `UPGRADES` costs (`ticket_printer`: `[500, 1200, 2600, 5500, 11000]`, `deep_pockets`: `[450, 1100, 2400, 5000, 10000]`, `loyalty_card`: `[600, 1600, 4000]`, `piggy_bank`: `[700, 1800]`, `spare_change`: `[450, 1200, 3000]`, `double_trouble`: `[800, 2200]`)
  - `DRINKS: Record<DrinkId, DrinkConfig>` (`espresso: 200`, `liquid_luck: 300`, `tap_water: 0`)
  - `LOAN_SHARK_CONFIG` (`loanPresetsCents: [500, 1000, 1500]`, `initialDebtMultiplier: 2`, `overdueInterestRate: 0.5`, `garnishAfterOverdueShifts: 2`, `garnishBudgetRate: 0.5`)
- Produces in `src/sim/loanShark.ts`:
  - `createInitialLoanState(): LoanSharkState`
  - `borrowFromLoanShark(state, playerId, principalCents): GameState`
  - `repayLoanShark(state, playerId, amountCents): GameState`
  - `advanceShiftLoan(loan: LoanSharkState, morningBudgetCents: number): { nextLoan: LoanSharkState; remainingBudgetCents: number; garnishedCents: number }`
- Produces in `src/sim/bar.ts`:
  - `createInitialBarBuffs(): BarBuffState`
  - `buyBarDrink(state, playerId, drinkId): GameState`

- [ ] **Step 1: Write failing tests in `tests/sim/loanShark.test.ts`, `tests/sim/bar.test.ts`, and update `tests/sim/config.test.ts` & `tests/sim/engine.test.ts` (RED)**
  - Assert `SHIFT_DURATION_SECONDS === 480`, steep quota curve (Shifts 1–10 + 11+ `1.38×`), and steep upgrade cost curves.
  - Assert `LOAN_BORROW` adds `principalCents` to `cashCents`, sets `debtCents = principalCents * 2`, rejects if `debtCents > 0` or invalid preset, and NEVER modifies `state.quota` or `state.tickets`.
  - Assert `LOAN_REPAY` deducts from `cashCents` and `debtCents` (clamped to `Math.min(amountCents, debtCents, cashCents)`), resetting `overdueShifts = 0` when paid in full.
  - **Review Focus #1:** Assert `NEXT_SHIFT` with unpaid debt increments `overdueShifts`, applies `+50%` compounding interest (`roundToNearestHalfDollar`) on subsequent unpaid shifts (`overdueShifts >= 2`), and garnishes up to `50%` of morning budget (never exceeding `debtCents` or driving cash negative).
  - Assert `BAR_BUY_DRINK`: `espresso` costs `$2.00` Cash and sets `espressoActive = true`; `liquid_luck` costs `$3.00` Cash and sets `liquidLuckPlaysRemaining = 3` (adding `+25%` tickets on the next 3 arcade plays and decrementing); `tap_water` costs `$0.00` Cash; buff drinks cannot be bought twice in the same shift; buffs reset on `NEXT_SHIFT`.
  - Assert `machineSlotAssignment` contains all 7 `ALL_MACHINE_IDS` (permutation) and shuffles deterministically via injected `rng` on `NEXT_SHIFT`.

- [ ] **Step 2: Run `npx vitest run tests/sim/` (RED)**
- [ ] **Step 3: Implement `src/sim/loanShark.ts`, `src/sim/bar.ts`, and update `src/sim/types.ts`, `config.ts`, `engine.ts`**
- [ ] **Step 4: Run `npm test; npx tsc --noEmit` (GREEN)**
- [ ] **Step 5: Commit**

```bash
git add src/sim/ tests/sim/
git commit -m "feat(sim): 8-min shifts, steeper economy, cash-only Loan Shark, Bar drinks, and daily cabinet shuffle"
```

---

### Task 2: Sprint Stamina System & Top-of-Screen Stamina Bar

**Files:**
- Create: `src/world/stamina.ts`
- Modify: `src/world/scene.ts` (wire `SprintStamina` into `updateMovement`, accept `espressoActive` in `update`, expose `getStaminaSnapshot()`)
- Modify: `src/ui/hud.ts` (add top-of-screen Stamina Bar + Espresso/Liquid Luck active buff pills)
- Modify: `src/style.css` (stamina bar & buff pill styles)
- Test: `tests/world/stamina.test.ts`

**Interfaces:**
- Produces in `src/world/stamina.ts`:
  - `export interface StaminaState { value: number; exhausted: boolean }` (`value` in `[0, 1]`)
  - `export const SPRINT_DRAIN_SECONDS = 3.0`
  - `export const SPRINT_REGEN_SECONDS = 6.0`
  - `export const STAMINA_RESUME_THRESHOLD = 0.1`
  - `export function createStaminaState(): StaminaState`
  - `export function stepSprintStamina(state: StaminaState, wantsSprint: boolean, isMoving: boolean, dt: number, espressoActive?: boolean): { canSprint: boolean; speedMultiplier: number }`
- Produces on `ArcadeWorld`: `getStaminaState(): Readonly<StaminaState>`
- Produces on `HudView`: `HudUpdateOptions` adds `stamina?: StaminaState; showStamina?: boolean; espressoActive?: boolean; liquidLuckPlaysRemaining?: number`

- [ ] **Step 1: Write failing tests in `tests/world/stamina.test.ts` (RED)**
  - **Review Focus #2:** Holding sprint while moving drains `1.0 → 0.0` in `3.0s`, sets `exhausted = true`, blocks sprinting until regenerating past `0.10`, and fully refills `0.0 → 1.0` in `6.0s` when not sprinting.
  - Standing still while holding Shift does NOT drain stamina.
  - With `espressoActive = true`, drain takes `6.0s`, regen is faster (`3.5s`), and `speedMultiplier === 1.2` while sprinting.

- [ ] **Step 2: Run `npx vitest run tests/world/stamina.test.ts` (RED)**
- [ ] **Step 3: Implement `src/world/stamina.ts`, wire into `src/world/scene.ts`, and add top-of-screen Stamina Bar to `src/ui/hud.ts` + `src/style.css`**
- [ ] **Step 4: Run `npm test; npx tsc --noEmit; npm run build` (GREEN)**
- [ ] **Step 5: Commit**

```bash
git add src/world/stamina.ts src/world/scene.ts src/ui/hud.ts src/style.css tests/world/stamina.test.ts
git commit -m "feat(world,ui): add 3s/6s sprint stamina system and top-of-screen HUD stamina bar"
```

---

### Task 3: Sit-Down Bar Modal & Interactive Loan Shark Modal

**Files:**
- Create: `src/ui/barModal.ts`
- Create: `src/ui/loanSharkModal.ts`
- Modify: `src/style.css`
- Test: `tests/ui/barAndLoan.test.ts`

**Interfaces:**
- Consumes: `GameState`, `PlayerId`, `DrinkId` from `src/sim/types.ts`; `DRINKS`, `LOAN_SHARK_CONFIG` from `src/sim/config.ts`
- Produces:
  - `src/ui/barModal.ts`: `class BarModal` (`mount(container, onBuy: (drinkId: DrinkId) => void, onClose: () => void)`, `open(state, playerId)`, `update(state, playerId)`, `close()`, `isOpen()`, `unmount()`)
  - `src/ui/loanSharkModal.ts`: `class LoanSharkModal` (`mount(container, onBorrow: (principalCents: number) => void, onRepay: (amountCents: number) => void, onClose: () => void)`, `open(state, playerId)`, `update(state, playerId)`, `close()`, `isOpen()`, `unmount()`)

- [ ] **Step 1: Write failing tests in `tests/ui/barAndLoan.test.ts` (RED)**
  - `BarModal`: displays all 3 drinks (*Corporate Espresso $2.00*, *Liquid Luck Beer $3.00*, *House Tap Water Free*), Cash-only (no Ticket prices), disables buff drinks once bought this shift or when cash is insufficient, keeps Tap Water clickable.
  - `LoanSharkModal`: shows `$5/$10/$15` borrow buttons (each stating `Owe $10/$20/$30 next shift`) when `debtCents === 0`; shows current debt, overdue warning, and repay buttons (`Pay $5.00`, `Pay Full Debt`) while hiding/disabling borrow buttons when `debtCents > 0`; zero `innerHTML`.

- [ ] **Step 2: Run `npx vitest run tests/ui/barAndLoan.test.ts` (RED)**
- [ ] **Step 3: Implement `src/ui/barModal.ts`, `src/ui/loanSharkModal.ts`, and styles in `src/style.css`**
- [ ] **Step 4: Run `npm test; npx tsc --noEmit; npm run build` (GREEN)**
- [ ] **Step 5: Commit**

```bash
git add src/ui/barModal.ts src/ui/loanSharkModal.ts src/style.css tests/ui/barAndLoan.test.ts
git commit -m "feat(ui): add Cash-only Token Tap Bar modal and Frank's Loan Shark modal"
```

---

### Task 4: Redesigned Multi-Room Hallway Arcade Architecture

**Files:**
- Modify: `src/world/assets.ts` (add procedural props + `.glb` swap hooks for `bar_counter`, `bartender_npc`, `bar_stool`, `vending_machine`, `arcade_bench`, `potted_plant`, `trash_bin`, `neon_pillar`)
- Modify: `src/world/interactables.ts` (add `'bartender'` interactable; make `'loan_shark'` actionable in `pre_shift` & `shift` with dynamic prompt showing debt if owed, e.g. `[E] Talk to Frank — Debt: $10.00` or `[E] Talk to Frank (VIP Loans)`)
- Modify: `src/world/physics.ts` (expand ground collider to cover `36m × 26m` building with margin)
- Modify: `src/world/scene.ts` (redesigned `36m × 26m × 4.5m` multi-room hallway building + obstacle-free `createArcadeNavigationGraph()`)
- Modify: `tests/world/npcs.test.ts` (update obstacle AABB check list for the new hallway floorplan)
- Modify: `tests/world/world.test.ts` (cover `'bartender'` and actionable `'loan_shark'` prompts)

**Interfaces:**
- Produces in `src/world/scene.ts`:
  - Interconnected **`36m × 26m × 4.5m`** building (`x ∈ [-18, 18]`, `z ∈ [-13, 13]`):
    - **Front Entrance & Lobby (North-Center, `x ∈ [-6, 6], z ∈ [-13, -7]`):** Manager desk, Prize Counter, Quota Board, benches, potted plants, player spawn `(0, 0, -5.5)`.
    - **Main Retro Arcade Hall (Center, `x ∈ [-10, 6], z ∈ [-6, 11]`):** Staggered neon cabinet alcoves, neon pillars, vending machines, trash bins, **7 playable cabinet slots** + **10 reserved "COMING SOON / OUT OF ORDER" cabinet slots** (for V2C-2's 10 new games!) + decorative cabinets.
    - **West Hallway (`x ∈ [-13, -10]`) → Separate Enclosed Restroom (`x ∈ [-18, -13], z ∈ [-4, 4]`):** Completely separate room off the West hallway (NOT inside the gaming floor!) accessed through a properly labeled flush hallway **`RESTROOMS`** entrance door (`restroom_door`), with tiled floor, sinks/mirrors, and 2 walk-in stalls (`stall_door_0`, `stall_door_1`).
    - **South-West Room (`x ∈ [-18, -10.5], z ∈ [5.5, 13]`): "The Token Tap" Sit-Down Bar:** Accessible off the West/South corridor; wooden bar counter, barstools, backlit bottle shelves, neon sign, booth seating, and **Bartender NPC** (`bartender`).
    - **East Corridor (`x ∈ [6, 9], z ∈ [-2, 2]`) → Expanded Lucky Lounge (`x ∈ [9, 18], z ∈ [-12, 12]`):** Proper corridor leading into the moody red/gold casino wing housing Blackjack (3 seats), extended Roulette (6 seats, numbered wheel, direct `$0.50` felt betting), 3 Slot Machines, space reserved for V2C-2 Baccarat & High-Low Dice tables, and **Frank's VIP Loan Booth** (`loan_shark`).
  - Symmetric, obstacle-free `createArcadeNavigationGraph()` routing NPCs through Lobby, Main Hall aisles, West Corridor, Bar entrance, and East Corridor → Lucky Lounge (**Review Focus #3**).
  - Every wall, corridor partition, pillar, bar counter, and stall registered as a raycast occluder.

- [ ] **Step 1: Add new decorative/bar prop builders in `src/world/assets.ts` and `'bartender'` / actionable `'loan_shark'` in `src/world/interactables.ts`**
- [ ] **Step 2: Redesign `src/world/scene.ts` (`36m × 26m × 4.5m` multi-room hallway layout + updated `createArcadeNavigationGraph()`) and expand ground collider in `src/world/physics.ts`**
- [ ] **Step 3: Update obstacle AABB assertions in `tests/world/npcs.test.ts`, Roulette table world coordinates in `tests/world/rouletteAndSlots.test.ts` (if moved), and prompt tests in `tests/world/world.test.ts`**
- [ ] **Step 4: Run `npm test; npx tsc --noEmit; npm run build`**
Expected: All tests PASS, zero TS errors, clean Vite build.
- [ ] **Step 5: Commit**

```bash
git add src/world/ tests/world/
git commit -m "feat(world): redesign arcade into multi-room hallway building with off-hallway Restroom and Token Tap Bar"
```

---

### Task 5: Randomized Daily Cabinet Assignments (`applyMachineSlotAssignment`)

**Files:**
- Modify: `src/world/interactables.ts` (add `unregister(id: InteractableId): void`)
- Modify: `src/world/scene.ts` (add `applyMachineSlotAssignment(assignment: readonly MachineId[]): Promise<void>` on `ArcadeWorld`)
- Modify: `src/world/npcs.ts` (add `setCabinetAnchors(anchors: readonly CabinetAnchor[]): void` on `NpcManager`)
- Modify: `tests/world/world.test.ts` (verify slot re-assignment updates interactable IDs & anchors cleanly and disposes replaced cabinets)

**Interfaces:**
- Produces on `ArcadeWorld`: `applyMachineSlotAssignment(assignment: readonly MachineId[]): Promise<void>`
- Produces on `NpcManager`: `setCabinetAnchors(anchors: readonly CabinetAnchor[]): void`

- [ ] **Step 1: Implement `InteractableManager.unregister`, `ArcadeWorld.applyMachineSlotAssignment`, and `NpcManager.setCabinetAnchors`**
  - **Review Focus #4:** Before swapping cabinets, clear all live cabinet screens (`setLiveCabinetScreen(id, null)`), remove old cabinet meshes from `scene`, dispose their geometries/materials/textures cleanly, unregister old machine IDs, instantiate the new shuffled `AssetId` at each physical slot transform, register new `MachineId`s & `liveScreenTargets`, and rebuild `cabinetAnchors`.
- [ ] **Step 2: Add unit test in `tests/world/world.test.ts` verifying `unregister` and `NpcManager.setCabinetAnchors` redirect roaming NPCs to updated cabinet positions**
- [ ] **Step 3: Run `npm test; npx tsc --noEmit; npm run build`**
- [ ] **Step 4: Commit**

```bash
git add src/world/interactables.ts src/world/scene.ts src/world/npcs.ts tests/world/world.test.ts
git commit -m "feat(world): support randomized daily arcade cabinet assignments with clean GPU disposal"
```

---

### Task 6: Main Loop Wiring — Stamina, Bar, Interactive Loan Shark & Daily Cabinet Shuffling

**Files:**
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: `BarModal`, `LoanSharkModal`, `ArcadeWorld.applyMachineSlotAssignment`, `ArcadeWorld.getStaminaState`, `NpcManager.setCabinetAnchors`, `DRINKS`, `LOAN_SHARK_CONFIG`, `BAR_BUY_DRINK`, `LOAN_BORROW`, `LOAN_REPAY`

- [ ] **Step 1: Wire V2C-1 systems in `src/main.ts`**
  - Add `'bar'` and `'loan_shark'` to `AppMode`.
  - Mount `BarModal` and `LoanSharkModal`; open on `KeyE` for `'bartender'` (during `shift`) and `'loan_shark'` (during `pre_shift` or `shift`).
  - **Review Focus #5:** Pressing `Esc` in `'bar'` or `'loan_shark'` closes only that modal (`requestLock = false`) without opening Pause.
  - On `BAR_BUY_DRINK`: play `sound.playCoinInsert()` / `sound.playUiClick()` and show flavor toast (including funny House Tap Water toast!).
  - On `LOAN_BORROW` / `LOAN_REPAY`: play `sound.playCoinInsert()` / `sound.playWin()` and update modal.
  - Pass `espressoActive: player.barBuffs.espressoActive` into `world.update(dt, state, ...)` and pass `stamina: world.getStaminaState()`, `showStamina: mode === 'walking'`, `espressoActive`, `liquidLuckPlaysRemaining` into `hud.update(...)`.
  - Call `await world.applyMachineSlotAssignment(state.machineSlotAssignment)` + `npcManager.setCabinetAnchors(world.getCabinetAnchors())` on bootstrap, `handleNextShift`, and `handleRestartRun`.
  - On `handleNextShift`: if `player.loan.lastGarnishedCents > 0`, show prominent toast `"Frank's Collections: -$X.XX garnished from your morning budget!"`.
  - Close `barModal` and `loanSharkModal` cleanly on `handleShiftEnded` and `handleRestartRun`.

- [ ] **Step 2: Run full verification suite**

Run: `npm test; npx tsc --noEmit; npm run build`
Expected: All tests PASS (0 failures), zero TypeScript errors, clean Vite production build.

- [ ] **Step 3: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire V2C-1 stamina bar, Token Tap bar, interactive Loan Shark, and daily cabinet shuffle"
```
