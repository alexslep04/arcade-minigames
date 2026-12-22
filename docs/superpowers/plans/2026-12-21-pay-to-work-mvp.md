# Pay to Work — V1 MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the playable solo Version 1 MVP of *Pay to Work* — a first-person 3D browser arcade survival roguelite with Snake, Brick Breaker, Blackjack, 6 team-wide upgrades, 3 random shift events, and an end-of-shift employee performance report.

**Architecture:** Single Vite + TypeScript client app with a pure, engine-agnostic simulation core (`src/sim/`, zero Three.js/Rapier/DOM imports) keyed by `playerId` so V2 Colyseus multiplayer can move `src/sim/` directly onto a server. A Three.js + Rapier first-person 3D world (`src/world/`) with a Blender `.glb`-ready asset registry drives 2D Canvas/DOM minigame overlays (`src/minigames/`), lightweight HUD/modals (`src/ui/`), and procedural Web Audio SFX (`src/audio/`).

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-21-pay-to-work-mvp-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-21-pay-to-work-mvp-design.md)

## Global Constraints

- **Platform:** Modern desktop web browsers (Chrome, Firefox, Edge) with keyboard + mouse (Pointer Lock); no runtime CDN dependencies (Steam/Electron packaging ready).
- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Multiplayer-Ready State:** Per-player cash, active Blackjack hand, and shift stats live under `players: Record<PlayerId, PlayerState>` (using `"local"` in V1); shared tickets, quota, timer, events, and team-wide upgrades/counters sit on the root `GameState`.
- **Two-Currency Rule:** Cash (stored in integer cents, displayed as `$X.XX`) is spent only on arcade machines and Blackjack bets; Blackjack pays Cash only. Tickets (integer) pay quotas and buy team-wide upgrades only.
- **Single Balance Config:** All tunable economy numbers (12-minute shift = `720`s, quota/budget curve, machine costs/payouts, upgrade costs/caps, event modifiers) live in `src/sim/config.ts`.
- **No Unspecified Features:** Do not add V2 features (multiplayer networking, pickpocketing, loan shark, guards, consumables, extra minigames).

## Review Focus

1. **Shift timer expires mid-minigame or mid-Blackjack hand:** Arcade minigames immediately end and award tickets earned up to that point; an unfinished Blackjack hand refunds the active wager before quota evaluation. *(Pinned in Tasks 2, 3, 10)*
2. **Bankruptcy check under modified machine prices:** A player with `$0.50` is NOT bankrupt during *Happy Hour* (machines cost `$0.50`) or when *Loyalty Card* makes the next play free, but IS bankrupt during normal shifts or *Inflation*. *(Pinned in Task 2)*
3. **Rapid opposing key presses in Snake within a single tick:** Pressing two orthogonal directions (e.g., Up then Left while moving Right) before the next grid step must not reverse Snake into itself. *(Pinned in Task 6)*
4. **Blackjack multiple Aces and `$0.50` 3:2 payout rounding:** Multiple Aces soften one at a time (`A+A+9 = 21`, `A+A+A+9 = 12`), and 3:2 payouts on odd `$0.50` bets round cleanly to the nearest `50` cents with no fractional cents. *(Pinned in Task 3)*
5. **`Esc` key & Pointer Lock transitions:** Pressing `Esc` exits an active arcade minigame (and is blocked mid-Blackjack hand) without simultaneously opening the Pause menu; closing modals cleanly restores walking controls on click. *(Pinned in Tasks 8, 9, 10)*

---

## File Map

| File | Responsibility |
|---|---|
| `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/style.css` | Vite + TypeScript + Vitest toolchain, app shell, and HUD/modal CSS |
| `src/sim/types.ts` | Serializable types for `GameState`, `PlayerState`, `Action`, `BlackjackState`, `ShiftReport` |
| `src/sim/config.ts` | Single source of truth for all economy, quota, machine, upgrade, and event numbers |
| `src/sim/events.ts` | Random shift event selection (no back-to-back repeats) and cost/ticket multiplier helpers |
| `src/sim/report.ts` | End-of-shift employee report builder and deterministic satirical title selector |
| `src/sim/blackjack.ts` | Pure 6-deck shoe, soft-Ace hand evaluation, dealer AI (stands on all 17s), 3:2 payout math |
| `src/sim/engine.ts` | Pure state reducer (`createInitialState`, `dispatch`, `getEffectiveMachineCost`, `calculateTicketPayout`, `isBankrupt`) |
| `src/audio/sfx.ts` | Procedural Web Audio API synthesizer (`SoundManager`) with volume control |
| `src/world/assets.ts` | Procedural low-poly Three.js mesh builders + `GLTFLoader` swap registry for Blender `.glb` models |
| `src/world/quotaBoard.ts` | Dynamic `CanvasTexture` overhead LED board (Shift, 9–5 clock, MM:SS, Tickets/Quota, Event) |
| `src/world/physics.ts` | Rapier WASM world, static colliders, kinematic first-person capsule controller |
| `src/world/interactables.ts` | Center-screen raycaster (`2.8m`), highlight tracking, context-aware `[E]` prompt text |
| `src/world/scene.ts` | `16m × 12m × 4m` neon 3D arcade room, Pointer Lock look, live cabinet screen textures |
| `src/minigames/types.ts` | Shared `MinigameController` and `MinigameResult` interfaces |
| `src/minigames/snake.ts` | Pure Snake step/scoring logic + 2D Canvas overlay (`20×20` grid) |
| `src/minigames/brickBreaker.ts` | Pure Brick Breaker physics/scoring logic + 2D Canvas overlay (5×10 bricks, 3 lives) |
| `src/minigames/blackjackView.ts` | Blackjack table overlay wired to `src/sim/blackjack.ts` via `dispatch` |
| `src/ui/hud.ts` | Top-bar HUD, PA announcement toast, bankruptcy banner, crosshair, `[E]` prompt |
| `src/ui/upgradeShop.ts` | Pre-Shift Prize Counter modal displaying all 6 team-wide upgrades |
| `src/ui/shiftReport.ts` | End-of-Shift Employee Performance Report & Fired/Game Over Termination Notice modals |
| `src/ui/pauseMenu.ts` | Pause menu (Resume, Mouse Sensitivity, Master Volume, Restart Run) |
| `src/main.ts` | Application bootstrap, `requestAnimationFrame` loop, wiring `sim` ↔ `world` ↔ `minigames` ↔ `ui` ↔ `audio` |

---

### Task 1: Project Scaffolding, Config & Simulation Types

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `src/style.css`
- Create: `src/sim/types.ts`
- Create: `src/sim/config.ts`
- Test: `tests/sim/config.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `src/sim/types.ts`: `PlayerId`, `Phase` (`'pre_shift' | 'shift' | 'report' | 'fired'`), `EventId` (`'happy_hour' | 'inflation' | 'high_stakes'`), `UpgradeId` (`'ticket_printer' | 'deep_pockets' | 'loyalty_card' | 'piggy_bank' | 'spare_change' | 'double_trouble'`), `MachineId` (`'snake' | 'brick_breaker'`), `Suit`, `Rank`, `Card`, `BlackjackPhase`, `BlackjackHandState`, `PlayerShiftStats`, `PlayerState`, `UpgradeLevels`, `ShiftReport`, `GameState`, `Action`
  - `src/sim/config.ts`: `SHIFT_DURATION_SECONDS` (`720`), `LOCAL_PLAYER_ID` (`'local'`), `MIN_BLACKJACK_BET_CENTS` (`100`), `BLACKJACK_BET_PRESETS_CENTS` (`[100, 200, 500]`), `getShiftSchedule(shift: number): { baseBudgetCents: number; quota: number }`, `MACHINES`, `UPGRADES`, `EVENTS`, `SNAKE_CONFIG`, `BRICK_BREAKER_CONFIG`

- [ ] **Step 1: Initialize npm project and install dependencies**

Create `package.json` (ESM `"type": "module"`, scripts `"dev": "vite"`, `"build": "tsc --noEmit && vite build"`, `"test": "vitest run"`), `tsconfig.json` (strict TS, `ES2022`, `bundler` resolution, `noEmit: true`), `vite.config.ts`, `index.html` (root `#app` container loading `/src/main.ts`), and base `src/style.css`.

Run: `npm install three @dimforge/rapier3d-compat; npm install -D vite typescript vitest @types/three`
Expected: `node_modules` installed with zero errors.

- [ ] **Step 2: Write the failing test for `src/sim/config.ts`**

Create `tests/sim/config.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  SHIFT_DURATION_SECONDS,
  getShiftSchedule,
  UPGRADES,
  EVENTS,
  MACHINES,
} from '../../src/sim/config';

describe('sim config', () => {
  it('sets shift duration to 12 minutes (720s)', () => {
    expect(SHIFT_DURATION_SECONDS).toBe(720);
  });

  it('matches spec quota and budget table for shifts 1-10', () => {
    expect(getShiftSchedule(1)).toEqual({ baseBudgetCents: 1000, quota: 500 });
    expect(getShiftSchedule(2)).toEqual({ baseBudgetCents: 1000, quota: 650 });
    expect(getShiftSchedule(5)).toEqual({ baseBudgetCents: 1200, quota: 1500 });
    expect(getShiftSchedule(10)).toEqual({ baseBudgetCents: 1500, quota: 5000 });
  });

  it('scales shifts 11+ by +$1 every 2 shifts and 1.28x quota rounded to nearest 50', () => {
    expect(getShiftSchedule(11)).toEqual({ baseBudgetCents: 1500, quota: 6400 });
    expect(getShiftSchedule(12)).toEqual({ baseBudgetCents: 1600, quota: 8200 });
  });

  it('defines 2 arcade machines, 6 team-wide upgrades with caps, and 3 events', () => {
    expect(Object.keys(MACHINES)).toEqual(['snake', 'brick_breaker']);
    expect(Object.keys(UPGRADES)).toHaveLength(6);
    expect(UPGRADES.ticket_printer.costs).toEqual([250, 400, 600, 850, 1200]);
    expect(UPGRADES.deep_pockets.costs).toEqual([200, 350, 550, 800, 1100]);
    expect(UPGRADES.loyalty_card.costs).toEqual([200, 450, 800]);
    expect(UPGRADES.piggy_bank.costs).toEqual([250, 500]);
    expect(UPGRADES.spare_change.costs).toEqual([150, 350, 650]);
    expect(UPGRADES.double_trouble.costs).toEqual([350, 700]);
    expect(Object.keys(EVENTS)).toEqual(['happy_hour', 'inflation', 'high_stakes']);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/sim/config.test.ts`
Expected: FAIL (module `../../src/sim/config` not found).

- [ ] **Step 4: Implement `src/sim/types.ts` and `src/sim/config.ts`**

Create `src/sim/types.ts` with all serializable simulation types and discriminated union `Action` (`START_RUN`, `BUY_UPGRADE`, `START_SHIFT`, `PAY_MACHINE_ENTRY`, `RECORD_ARCADE_RESULT`, `CLOCK_OUT`, `TICK_TIMER`, `NEXT_SHIFT`, `BJ_PLACE_BET`, `BJ_HIT`, `BJ_STAND`, `BJ_DOUBLE_DOWN`, `BJ_CANCEL_ACTIVE_HAND`).

Create `src/sim/config.ts` with exact values from Spec Sections 5.1–5.5:
- `SHIFT_DURATION_SECONDS = 720`
- Shift 1–10 schedule table + Shift 11+ formula (`+$1.00` on even shifts `12, 14, ...`, `Math.round((prevQuota * 1.28) / 50) * 50`)
- `MACHINES`: `snake` (`baseCostCents: 100`), `brick_breaker` (`baseCostCents: 100`)
- `SNAKE_CONFIG`: `gridSize: 20`, `ticketsPerFood: 15`, `milestones: [{ food: 10, bonus: 50 }, { food: 20, bonus: 100 }]`
- `BRICK_BREAKER_CONFIG`: `rows: 5`, `cols: 10`, `lives: 3`, `rowTickets: [4, 4, 3, 3, 2]` (top to bottom), `boardClearBonus: 50`
- `UPGRADES`: all 6 upgrades with exact `maxLevel`, `costs`, and effect metadata
- `EVENTS`: `happy_hour` (`costMultiplier: 0.5, ticketMultiplier: 1`), `inflation` (`costMultiplier: 1.5, ticketMultiplier: 1`), `high_stakes` (`costMultiplier: 2, ticketMultiplier: 2.5`) with spec PA announcements.

- [ ] **Step 5: Run tests and typecheck**

Run: `npx vitest run tests/sim/config.test.ts; npx tsc --noEmit`
Expected: PASS and zero TS errors.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts index.html src/style.css src/sim/types.ts src/sim/config.ts tests/sim/config.test.ts
git commit -m "chore: scaffold Vite TypeScript project with sim types and balance config"
```

---

### Task 2: Pure Simulation Core — Economy, Upgrades, Events & Shift Lifecycle

**Files:**
- Create: `src/sim/events.ts`
- Create: `src/sim/report.ts`
- Create: `src/sim/engine.ts`
- Test: `tests/sim/engine.test.ts`
- Test: `tests/sim/report.test.ts`

**Interfaces:**
- Consumes: `src/sim/types.ts`, `src/sim/config.ts`
- Produces:
  - `src/sim/events.ts`: `rollShiftEvent(shift: number, previousEvent: EventId | null, rng?: () => number): EventId | null`, `getEventModifiers(eventId: EventId | null): { costMultiplier: number; ticketMultiplier: number }`
  - `src/sim/report.ts`: `buildShiftReport(state: GameState, playerId: PlayerId, passed: boolean, cashCarriedOverCents: number, excessTickets: number): ShiftReport`, `selectEmployeeTitle(stats: PlayerShiftStats, quota: number, ticketsEarned: number, timeRemainingSec: number): string`
  - `src/sim/engine.ts`: `roundToNearestHalfDollar(cents: number): number`, `floorToHalfDollar(cents: number): number`, `createInitialState(rng?: () => number): GameState`, `getEffectiveMachineCostCents(state: GameState, machineId: MachineId): number`, `isNextArcadePlayFree(state: GameState): boolean`, `calculateTicketPayout(state: GameState, baseTickets: number): number`, `isBankrupt(state: GameState, playerId: PlayerId): boolean`, `dispatch(state: GameState, action: Action, rng?: () => number): GameState`

- [ ] **Step 1: Write failing tests for engine economy, upgrades, events, bankruptcy, and shift evaluation**

Create `tests/sim/engine.test.ts` covering:
- Initial state: Shift 1, `pre_shift`, `$10.00` cash (`1000` cents), `0` tickets, `500` quota, `activeEvent: null`.
- `BUY_UPGRADE`: deducts tickets, increments level; rejects when insufficient tickets, at max level, or outside `pre_shift`.
- `getEffectiveMachineCostCents`: Happy Hour `$1.00 → $0.50`, Inflation `$1.00 → $1.50`, High Stakes `$1.00 → $2.00`; Loyalty Card level 1 makes every 5th play free (`0` cents), level 2 every 4th, level 3 every 3rd.
- `calculateTicketPayout`: Ticket Printer Lv 2 (`+30%`) × High Stakes (`2.5×`) × Double Trouble (`2×` on first play of shift) = `Math.round(base * 1.3 * 2.5 * 2)`.
- `PAY_MACHINE_ENTRY` + `RECORD_ARCADE_RESULT`: deducts cost, increments team play counters, credits tickets, triggers Spare Change refund deterministically when injected `rng()` is below threshold.
- `isBankrupt`: player with `$0.50` (`50` cents) and `tickets < quota` is **NOT** bankrupt during `happy_hour` (machine costs `$0.50`) or when `isNextArcadePlayFree(state)` is true, **IS** bankrupt during normal shifts or `inflation`.
- `CLOCK_OUT` & `TICK_TIMER` hitting `0`:
  - Quota met: deducts quota, carries 100% excess tickets, carries 50% (default) / 75% (Piggy Bank Lv 1) / 100% (Piggy Bank Lv 2) unspent cash floored to nearest `50` cents, transitions to `report` with populated `lastReport`.
  - Quota missed: transitions to `fired`.
  - `NEXT_SHIFT`: increments shift, adds base daily budget + Deep Pockets (`+$2.00/lv`), rolls non-repeating random event for Shift 2+, resets shift timer to `720` and per-shift counters.

Create `tests/sim/report.test.ts` testing deterministic title priority (*High Roller* ≥ `$10` net BJ profit, *Problem Gambler* ≤ `-$5` net BJ loss, *Snake Charmer* / *Wall Breaker* ≥ 75% tickets from one game, *Overachiever* ≥ `1.5×` quota, *Bare Minimum* within 5% of quota, *Clock Watcher* > 360s remaining, fallback *Adequate Cog*).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/sim/engine.test.ts tests/sim/report.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/sim/events.ts`, `src/sim/report.ts`, and `src/sim/engine.ts`**

Implement pure functions matching the exact signatures in **Interfaces** and rules in Spec Sections 5.1–5.6. Keep `dispatch` pure (returning a new `GameState` without mutating the input).

- [ ] **Step 4: Run tests and verify they pass**

Run: `npx vitest run tests/sim/engine.test.ts tests/sim/report.test.ts; npx tsc --noEmit`
Expected: All tests PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/sim/events.ts src/sim/report.ts src/sim/engine.ts tests/sim/engine.test.ts tests/sim/report.test.ts
git commit -m "feat(sim): implement economy, upgrades, events, bankruptcy, and shift lifecycle"
```

---

### Task 3: Pure Blackjack Engine (`src/sim/blackjack.ts`)

**Files:**
- Create: `src/sim/blackjack.ts`
- Modify: `src/sim/engine.ts` (wire `BJ_PLACE_BET`, `BJ_HIT`, `BJ_STAND`, `BJ_DOUBLE_DOWN`, `BJ_CANCEL_ACTIVE_HAND`, and mid-hand refund on `TICK_TIMER` expiry)
- Test: `tests/sim/blackjack.test.ts`

**Interfaces:**
- Consumes: `src/sim/types.ts`, `src/sim/config.ts`, `roundToNearestHalfDollar`, `floorToHalfDollar` from `src/sim/engine.ts`
- Produces:
  - `src/sim/blackjack.ts`: `createShoe(decks?: number, rng?: () => number): Card[]`, `evaluateHand(cards: Card[]): { total: number; soft: boolean; isBust: boolean; isBlackjack: boolean }`, `placeBlackjackBet(state: GameState, playerId: PlayerId, betCents: number | 'all_in', rng?: () => number): GameState`, `hitBlackjack(state: GameState, playerId: PlayerId, rng?: () => number): GameState`, `standBlackjack(state: GameState, playerId: PlayerId, rng?: () => number): GameState`, `doubleDownBlackjack(state: GameState, playerId: PlayerId, rng?: () => number): GameState`, `cancelActiveBlackjackHand(state: GameState, playerId: PlayerId): GameState`

- [ ] **Step 1: Write failing tests for Blackjack rules and edge cases**

Create `tests/sim/blackjack.test.ts` asserting:
- 6-deck shoe starts with `312` cards and auto-reshuffles when `< 78` cards remain before a new hand.
- `evaluateHand`: `A + K` = `{ total: 21, soft: true, isBlackjack: true }`; `A + A + 9` = `{ total: 21, soft: true, isBlackjack: false }`; `A + A + A + 9` = `{ total: 12, soft: false, isBust: false }`; `10 + 7 + 5` = `{ total: 22, isBust: true }`.
- Natural Blackjack pays 3:2 rounded to nearest `50` cents (`$1.00` bet returns `$2.50`; `$1.50` bet returns `$3.50` or `$4.00` — specifically `bet + roundToNearestHalfDollar(bet * 1.5)` = `150 + 250 = 400` cents, zero fractional cents).
- Dealer stands on all 17s (including soft 17: `A + 6`).
- Double Down doubles bet, draws exactly 1 card, and automatically resolves dealer turn; rejected if player has >2 cards or insufficient cash.
- All-In bet floors cash to nearest `50` cents and requires at least `100` cents (`$1.00`).
- Blackjack never awards tickets; updates `player.shiftStats.blackjackNetCents` accurately.
- **Timer expiry mid-hand:** `TICK_TIMER` hitting `0` while a Blackjack hand is in `'player_turn'` refunds the active wager to `player.cashCents` before evaluating the shift quota.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/sim/blackjack.test.ts`
Expected: FAIL (module `../../src/sim/blackjack` not found).

- [ ] **Step 3: Implement `src/sim/blackjack.ts` and wire actions into `src/sim/engine.ts`**

Implement pure Blackjack helpers and wire `BJ_PLACE_BET`, `BJ_HIT`, `BJ_STAND`, `BJ_DOUBLE_DOWN`, and `BJ_CANCEL_ACTIVE_HAND` into `dispatch`, plus refunding any active Blackjack hand when `TICK_TIMER` triggers shift end.

- [ ] **Step 4: Run full sim test suite**

Run: `npx vitest run tests/sim/; npx tsc --noEmit`
Expected: All sim tests PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/sim/blackjack.ts src/sim/engine.ts tests/sim/blackjack.test.ts
git commit -m "feat(sim): add pure 6-deck Blackjack engine and timer-expiry refund"
```

---

### Task 4: Procedural Web Audio SFX (`src/audio/sfx.ts`)

**Files:**
- Create: `src/audio/sfx.ts`
- Test: `tests/audio/sfx.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `src/audio/sfx.ts`: `class SoundManager` with `unlock(): void`, `setVolume(volume: number): void`, `getVolume(): number`, `playUiClick(): void`, `playCoinInsert(): void`, `playTicketPayout(): void`, `playSnakeEat(): void`, `playSnakeCrash(): void`, `playBrickHit(): void`, `playBrickBreak(): void`, `playCardDeal(): void`, `playWin(): void`, `playLose(): void`, `playPaChime(): void`, `playShiftBell(): void`

- [ ] **Step 1: Write failing test for `SoundManager`**

Create `tests/audio/sfx.test.ts` verifying:
- `setVolume` clamps to `[0, 1]` and `getVolume()` reflects it.
- Calling every `play*()` method in a Node/Vitest environment (where `AudioContext` is undefined) does not throw.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/audio/sfx.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/audio/sfx.ts`**

Build `SoundManager` using lazy `AudioContext` creation on `unlock()`, a master `GainNode`, and short synthesized oscillator/envelope tones for each arcade/casino/PA effect.

- [ ] **Step 4: Run test and typecheck**

Run: `npx vitest run tests/audio/sfx.test.ts; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/audio/sfx.ts tests/audio/sfx.test.ts
git commit -m "feat(audio): add procedural Web Audio SFX manager"
```

---

### Task 5: 3D Arcade World, Asset Registry, Quota Board & Rapier First-Person Controller

**Files:**
- Create: `src/world/assets.ts`
- Create: `src/world/quotaBoard.ts`
- Create: `src/world/physics.ts`
- Create: `src/world/interactables.ts`
- Create: `src/world/scene.ts`

**Interfaces:**
- Consumes: `GameState`, `MachineId` from `src/sim/types.ts`; `getEffectiveMachineCostCents`, `isNextArcadePlayFree`, `isBankrupt` from `src/sim/engine.ts`
- Produces:
  - `src/world/assets.ts`: `AssetId`, `AssetRegistry` (`registerGlb(id, url)`, `instantiate(id): Promise<THREE.Object3D>`)
  - `src/world/quotaBoard.ts`: `QuotaBoard` (`mesh: THREE.Mesh`, `update(state: GameState): void`)
  - `src/world/physics.ts`: `PhysicsWorld` (`static create(): Promise<PhysicsWorld>`, `addStaticBox(cx, cy, cz, hx, hy, hz)`, `movePlayer(desiredDelta: THREE.Vector3, dt: number): THREE.Vector3`, `setPlayerPosition(x, y, z)`)
  - `src/world/interactables.ts`: `InteractableId` (`'manager' | 'prize_counter' | 'snake' | 'brick_breaker' | 'blackjack'`), `InteractableHit`, `InteractableManager` (`register(id, mesh)`, `update(camera, state): InteractableHit | null`)
  - `src/world/scene.ts`: `ArcadeWorld` (`static create(container: HTMLElement): Promise<ArcadeWorld>`, `requestPointerLock()`, `exitPointerLock()`, `isPointerLocked(): boolean`, `setMouseSensitivity(s: number)`, `resetPlayerPosition()`, `update(dt: number, state: GameState): InteractableHit | null`, `render()`, `dispose()`)

- [ ] **Step 1: Implement `src/world/assets.ts` and `src/world/quotaBoard.ts`**

- `assets.ts`: procedural low-poly Three.js group builders for `snake_cabinet` (green neon + animated canvas screen), `brick_breaker_cabinet` (cyan/magenta neon + animated canvas screen), `out_of_order_cabinet` (dimmed cabinet with "OUT OF ORDER" screen), `blackjack_table` (green felt alcove table + dealer placard), `front_counter`, `prize_terminal`, and `manager_npc` (expressive low-poly boxy employee behind counter), plus `GLTFLoader` override support via `registerGlb`.
- `quotaBoard.ts`: `1024×256` `CanvasTexture` mounted above the front counter displaying `SHIFT #`, 9:00 AM–5:00 PM in-game clock, `MM:SS` countdown, `TICKETS: X / QUOTA`, and active event name.

- [ ] **Step 2: Implement `src/world/physics.ts` and `src/world/interactables.ts`**

- `physics.ts`: async init of `@dimforge/rapier3d-compat`, static box colliders for all 4 walls (`16m × 12m`), front counter, cabinets, and Blackjack table, plus a Rapier `KinematicCharacterController` (`0.35m` radius capsule) so WASD movement slides smoothly along walls and cabinets without snagging.
- `interactables.ts`: raycasts from camera center within `2.8m`, returns `{ id, prompt }` reflecting current phase/cost (e.g. during `pre_shift`: Manager → `[E] Clock In (Start Shift)`, Prize Counter → `[E] Prize Counter (Upgrades)`, cabinets/Blackjack → `Locked until Shift starts`; during `shift`: Snake/Brick Breaker → `[E] Play Snake — $1.00` or `FREE (Loyalty Card)`, Blackjack → `[E] Play Blackjack`, Manager → `[E] Clock Out Early (Quota Met)` when `tickets >= quota`, `[E] Clock Out (Out of Funds)` when bankrupt, or `Manager: "Hit your quota first!"`).

- [ ] **Step 3: Implement `src/world/scene.ts`**

Assemble the `16m × 12m × 4m` arcade room with patterned carpet texture, neon wall strips, Front Counter (North), Main Arcade Floor (Center/West with Snake, Brick Breaker, and 4 decorative Out-of-Order cabinets), and Lucky Lounge alcove (East/Back corner with warm red/gold lighting and Blackjack table). Wire WASD movement + Pointer Lock yaw/pitch look + window resize handling + live attract-mode animation on cabinet screens.

- [ ] **Step 4: Verify TypeScript compilation and Vite bundle**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TypeScript errors, clean Vite production build (including Rapier WASM bundling).

- [ ] **Step 5: Commit**

```bash
git add src/world/assets.ts src/world/quotaBoard.ts src/world/physics.ts src/world/interactables.ts src/world/scene.ts
git commit -m "feat(world): build first-person 3D arcade, Rapier physics, quota board, and GLB-ready assets"
```

---

### Task 6: Minigame Interface & Snake (`src/minigames/snake.ts`)

**Files:**
- Create: `src/minigames/types.ts`
- Create: `src/minigames/snake.ts`
- Test: `tests/minigames/snake.test.ts`

**Interfaces:**
- Consumes: `SNAKE_CONFIG` from `src/sim/config.ts`; `SoundManager` from `src/audio/sfx.ts`
- Produces:
  - `src/minigames/types.ts`: `MinigameResult` (`{ baseTickets: number; completedNaturally: boolean }`), `MinigameController` (`mount(container: HTMLElement): void`, `update(dt: number): void`, `forceEnd(): MinigameResult`, `unmount(): void`)
  - `src/minigames/snake.ts`: `Direction`, `SnakeState`, `createSnakeState(rng?: () => number): SnakeState`, `queueDirection(state: SnakeState, next: Direction): void`, `stepSnake(state: SnakeState, rng?: () => number): { ateFood: boolean; crashed: boolean }`, `calculateSnakeBaseTickets(foodEaten: number): number`, `class SnakeMinigame implements MinigameController`

- [ ] **Step 1: Write failing tests for pure Snake logic and rapid-key reversal protection**

Create `tests/minigames/snake.test.ts` asserting:
- `calculateSnakeBaseTickets(0)` = `0`, `(9)` = `135`, `(10)` = `200` (`150 + 50`), `(20)` = `450` (`300 + 50 + 100`).
- Eating food increments length and `foodEaten` and spawns new food on an unoccupied cell.
- Wall collision and self collision set `crashed: true`.
- **Review Focus #3:** Starting moving `'right'`, calling `queueDirection(state, 'up')` then `queueDirection(state, 'left')` before `stepSnake` executes `'up'` on tick 1 and `'left'` on tick 2 (never reversing directly into `'left'` on tick 1 and crashing).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/minigames/snake.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/minigames/types.ts` and `src/minigames/snake.ts`**

Implement pure Snake grid engine (`20×20`, 2-slot input queue preventing 180° reversals, speed ramp from `0.14s` down to `0.07s` per step) and `SnakeMinigame` 2D Canvas overlay with live score/tickets header, WASD/Arrows controls, `Esc` forfeit (returns `{ baseTickets: 0, completedNaturally: false }`), and `forceEnd()` (returns current `baseTickets` earned so far on timer expiry).

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/minigames/snake.test.ts; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/minigames/types.ts src/minigames/snake.ts tests/minigames/snake.test.ts
git commit -m "feat(minigames): add MinigameController interface and Snake minigame"
```

---

### Task 7: Brick Breaker Minigame (`src/minigames/brickBreaker.ts`)

**Files:**
- Create: `src/minigames/brickBreaker.ts`
- Test: `tests/minigames/brickBreaker.test.ts`

**Interfaces:**
- Consumes: `BRICK_BREAKER_CONFIG` from `src/sim/config.ts`; `MinigameController`, `MinigameResult` from `src/minigames/types.ts`; `SoundManager` from `src/audio/sfx.ts`
- Produces:
  - `src/minigames/brickBreaker.ts`: `Brick`, `BrickBreakerState`, `createBrickGrid(): Brick[]`, `createBrickBreakerState(): BrickBreakerState`, `stepBrickBreaker(state: BrickBreakerState, dt: number, paddleDir: -1 | 0 | 1): { brickBroken: boolean; boardCleared: boolean; lifeLost: boolean; gameOver: boolean }`, `class BrickBreakerMinigame implements MinigameController`

- [ ] **Step 1: Write failing tests for Brick Breaker grid, scoring, board clear, and lives**

Create `tests/minigames/brickBreaker.test.ts` asserting:
- `createBrickGrid()` creates 50 bricks (5 rows × 10 cols) with top rows worth `4`, middle rows worth `3`, bottom row worth `2` tickets.
- Breaking a brick adds its `tickets` value to `state.baseTickets` and removes it from play.
- Breaking the final brick adds `+50` board clear bonus, increments `boardsCleared`, spawns a fresh 50-brick grid, and increases ball speed.
- Ball falling below the bottom decrements `lives` (from `3` → `2` → `1` → `0`, triggering `gameOver: true` at `0`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/minigames/brickBreaker.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/minigames/brickBreaker.ts`**

Implement pure Brick Breaker physics/scoring (`stepBrickBreaker`) and `BrickBreakerMinigame` 2D Canvas overlay (`A/D`, Left/Right arrows, or mouse horizontal move; `Space` to launch ball; live lives/tickets/board HUD; `Esc` to forfeit; `forceEnd()` returns tickets earned so far).

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/minigames/brickBreaker.test.ts; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/minigames/brickBreaker.ts tests/minigames/brickBreaker.test.ts
git commit -m "feat(minigames): add Atari Breakout-style Brick Breaker minigame"
```

---

### Task 8: Blackjack Table Overlay (`src/minigames/blackjackView.ts`)

**Files:**
- Create: `src/minigames/blackjackView.ts`

**Interfaces:**
- Consumes: `GameState`, `Action`, `PlayerId` from `src/sim/types.ts`; `BLACKJACK_BET_PRESETS_CENTS`, `MIN_BLACKJACK_BET_CENTS` from `src/sim/config.ts`; `evaluateHand` from `src/sim/blackjack.ts`; `SoundManager` from `src/audio/sfx.ts`
- Produces:
  - `src/minigames/blackjackView.ts`: `class BlackjackView` (`mount(container: HTMLElement, onDispatch: (action: Action) => void, onClose: () => void): void`, `render(state: GameState, playerId: PlayerId): void`, `canClose(state: GameState, playerId: PlayerId): boolean`, `unmount(): void`)

- [ ] **Step 1: Implement `src/minigames/blackjackView.ts`**

Build the green-felt Lucky Lounge Blackjack overlay:
- Header showing current Cash (`$X.XX`) and a **Leave Table (`Esc`)** button (disabled while `activeBlackjack.phase === 'player_turn'`).
- Between hands (`idle` or `resolved`): wager buttons for `$1.00`, `$2.00`, `$5.00`, and **All-In** (disabled if insufficient cash) + **Deal**; shows outcome banner (`BLACKJACK! +$X.XX`, `YOU WIN +$X.XX`, `PUSH`, `DEALER WINS -$X.XX`).
- During hand (`player_turn`): dealer cards (second card face-down), player cards + live total, **Hit**, **Stand**, and **Double Down** (enabled only on 2 cards when player has enough cash to match bet).
- `canClose(state, playerId)` returns `true` only when no hand is currently in `'player_turn'`.

- [ ] **Step 2: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean Vite build.

- [ ] **Step 3: Commit**

```bash
git add src/minigames/blackjackView.ts
git commit -m "feat(minigames): add Blackjack table overlay wired to sim"
```

---

### Task 9: HUD, Prize Counter Shop, Shift Report, Fired Screen & Pause Menu (`src/ui/`)

**Files:**
- Create: `src/ui/hud.ts`
- Create: `src/ui/upgradeShop.ts`
- Create: `src/ui/shiftReport.ts`
- Create: `src/ui/pauseMenu.ts`
- Modify: `src/style.css` (polish layout and arcade neon/corporate-satire styling for all overlays)

**Interfaces:**
- Consumes: `GameState`, `PlayerId`, `UpgradeId`, `ShiftReport` from `src/sim/types.ts`; `UPGRADES`, `EVENTS` from `src/sim/config.ts`; `isBankrupt` from `src/sim/engine.ts`
- Produces:
  - `src/ui/hud.ts`: `class HudView` (`mount(container)`, `update(state, playerId, promptText: string | null)`, `showToast(message: string, durationMs?: number)`, `setVisible(visible: boolean)`)
  - `src/ui/upgradeShop.ts`: `class UpgradeShopModal` (`mount(container, onBuy: (id: UpgradeId) => void, onClose: () => void)`, `open(state)`, `update(state)`, `close()`, `isOpen(): boolean`)
  - `src/ui/shiftReport.ts`: `class ShiftReportModal` (`mount(container, onNextShift: () => void, onNewRun: () => void)`, `showReport(report: ShiftReport)`, `showFired(state: GameState, playerId: PlayerId)`, `hide()`, `isOpen(): boolean`)
  - `src/ui/pauseMenu.ts`: `class PauseMenuModal` (`mount(container, callbacks: { onResume: () => void; onRestart: () => void; onSensitivityChange: (v: number) => void; onVolumeChange: (v: number) => void })`, `open(sensitivity: number, volume: number)`, `close()`, `isOpen(): boolean`)

- [ ] **Step 1: Implement `src/ui/hud.ts`**

Top-left Cash (`$X.XX`) and Tickets (`X / Quota 🎟️`), top-center Shift #, 9:00 AM–5:00 PM clock + `MM:SS` countdown, active Event badge, transient PA announcement/refund toast, persistent `"Out of Funds — Report to Manager to Clock Out"` banner when `isBankrupt(state, playerId)` is true during `shift`, center crosshair dot, and bottom-center `[E]` prompt.

- [ ] **Step 2: Implement `src/ui/upgradeShop.ts`**

Pre-Shift Prize Counter modal listing all 6 team-wide upgrades from `UPGRADES` with level pips (`Lv X / Max`), effect description, next-level ticket cost, Buy button (disabled when maxed or `tickets < cost`), live ticket balance, and Close (`Esc`) button.

- [ ] **Step 3: Implement `src/ui/shiftReport.ts` and `src/ui/pauseMenu.ts`**

- `shiftReport.ts`: renders End-of-Shift Employee Performance Report (corporate memo styling, quota met, excess tickets, cash carried over, time remaining, Snake/Brick Breaker games played, Blackjack net P&L, free plays/refunds, satirical Employee Title, "Proceed to Next Shift" button) and Fired / Termination Notice modal (shifts survived, total tickets earned, satirical HR remark, "Start New Run" button).
- `pauseMenu.ts`: Resume, Mouse Sensitivity slider (`0.2`–`2.5`), Master Volume slider (`0`–`100%`), Restart Run button.

- [ ] **Step 4: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean Vite build.

- [ ] **Step 5: Commit**

```bash
git add src/ui/hud.ts src/ui/upgradeShop.ts src/ui/shiftReport.ts src/ui/pauseMenu.ts src/style.css
git commit -m "feat(ui): add HUD, Prize Counter shop, employee shift report, fired screen, and pause menu"
```

---

### Task 10: Main Application Wiring & End-to-End Verification

**Files:**
- Create: `src/main.ts`

**Interfaces:**
- Consumes: `src/sim/*`, `src/world/scene.ts`, `src/minigames/*`, `src/ui/*`, `src/audio/sfx.ts`
- Produces: Complete playable browser application mounted in `#app`.

- [ ] **Step 1: Implement `src/main.ts`**

Bootstrap `ArcadeWorld`, `SoundManager`, `HudView`, `UpgradeShopModal`, `ShiftReportModal`, `PauseMenuModal`, and initial `GameState` (`createInitialState()`). Wire:
- Click-to-play start overlay ("PAY TO WORK — Click to Clock In") that unlocks Web Audio and requests Pointer Lock.
- `E` interaction handler based on `ArcadeWorld.update(dt, state)` hit:
  - `manager`: during `pre_shift` → `START_SHIFT` + shift bell SFX + PA toast; during `shift` → if `tickets >= quota` or `isBankrupt(state, LOCAL_PLAYER_ID)` → `CLOCK_OUT`, else toast `"Manager: Hit your quota first!"`.
  - `prize_counter`: during `pre_shift` → exit Pointer Lock & open `UpgradeShopModal`.
  - `snake` / `brick_breaker`: during `shift` → pay entry (`PAY_MACHINE_ENTRY`), play coin SFX (or show Loyalty Card free-play toast), exit Pointer Lock, mount minigame overlay; on finish, dispatch `RECORD_ARCADE_RESULT`, play ticket payout SFX, show toast (including Spare Change refund if triggered), unmount overlay, and prompt click to resume walking.
  - `blackjack`: during `shift` → exit Pointer Lock, mount `BlackjackView` wired to `dispatch`.
- `requestAnimationFrame` loop:
  - When `state.phase === 'shift'` and not paused, dispatch `TICK_TIMER` with clamped `dt`.
  - **Review Focus #1:** If `TICK_TIMER` transitions `phase` out of `'shift'` while Snake or Brick Breaker is mounted, call `forceEnd()`, dispatch `RECORD_ARCADE_RESULT` (before or as part of timer expiry — specifically check if `timeRemainingSec - dt <= 0` and finalize any active arcade minigame first so its earned tickets count toward the shift quota!), unmount the minigame/Blackjack overlay, and open `ShiftReportModal` (`showReport` or `showFired`).
- **Review Focus #5 (`Esc` & Pointer Lock state machine):**
  - Track active mode (`'walking' | 'minigame' | 'blackjack' | 'shop' | 'report' | 'pause'`).
  - Pressing `Esc` in `'minigame'` exits the minigame without opening Pause; in `'blackjack'` closes only if `blackjackView.canClose(state, LOCAL_PLAYER_ID)`; in `'shop'` closes the shop; pointer-lock loss during `'walking'` opens `PauseMenuModal`.

- [ ] **Step 2: Run full test suite, typecheck, and production build**

Run: `npx vitest run; npx tsc --noEmit; npm run build`
Expected: All unit tests PASS, zero TypeScript errors, clean Vite production bundle in `dist/`.

- [ ] **Step 3: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire main game loop, interactions, modals, and shift transitions"
```
