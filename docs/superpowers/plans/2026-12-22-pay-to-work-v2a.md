# Pay to Work — V2A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade *Pay to Work* from the V1 MVP into the rich solo **V2A** build: a larger multi-zone 3D arcade (with Lucky Lounge & Bathroom), struggling-arcade corporate satire flavor, aggressively scaled upgrades, 1-life fast-paced arcade minigames in a standardized large viewport with live 3D cabinet screens, 5 new skill-based arcade games (7 total), physical 3D seated Blackjack & Roulette tables, Slots, and general roaming/playing customer NPCs + atmospheric Loan Shark.

**Architecture:** Extends V1's Approach A cleanly. All new economy, multi-event stacking, Roulette, and Slots rules remain pure, serializable TypeScript inside `src/sim/` (zero Three.js/Rapier/DOM imports, keyed by `players: Record<PlayerId, PlayerState>` so V2B Colyseus multiplayer drops right in). A shared `ArcadeFrame` shell standardizes all 7 arcade minigame displays and exposes their `<canvas>` directly to `ArcadeWorld` for live 3D cabinet `CanvasTexture` mirroring. A reusable `SeatedTableController` drives both physical 3D Blackjack and physical 3D Roulette tables with multi-seat anchors ready for V2B multiplayer.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-22-pay-to-work-v2-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-22-pay-to-work-v2-design.md)

## Global Constraints

- **Platform:** Modern desktop web browsers (Chrome, Firefox, Edge) with keyboard + mouse (Pointer Lock); zero runtime CDN dependencies (Steam/Electron ready).
- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Multiplayer-Ready State:** Per-player cash, active casino sessions (Blackjack, Roulette), and shift stats stay under `players: Record<PlayerId, PlayerState>` (`"local"` in V2A); shared tickets, quota, timer, stacked `activeEvents`, and team-wide upgrades/counters stay at the root `GameState`.
- **Two-Currency Rule:** Cash (integer cents, `$X.XX`) is spent only on arcade machines and Lucky Lounge casino games; casino games pay Cash only (never Tickets). Tickets (integer) pay quotas and buy team-wide upgrades only.
- **Single Balance Config:** All tunable economy numbers, aggressive upgrade cost curves, 1-life arcade defaults, 8 event configs, Roulette/Slots payouts, and storyline copy live in `src/sim/config.ts`.
- **Safe DOM:** Use `createElement` + `textContent` across all UI and minigame overlays (zero `innerHTML`).
- **Scope Boundary:** Do NOT implement V2B networking/lobbies or V3 stealing/pickpocketing, security guards, disguises, interactive loan shark loans, or NPC wagers.

## Review Focus

1. **Shift timer expires while seated at 3D Blackjack/Roulette or spinning Slots:** Unfinished Blackjack hands and unspun Roulette chips must be refunded before quota evaluation, seated camera must smoothly/cleanly exit back to report modal, and Slots must not credit a post-expiry spin. *(Pinned in Tasks 2, 7, 8, 11)*
2. **Multi-event stacking conflicts:** Simultaneous events on Shifts 4+ must never pair contradictory modifiers (`happy_hour` + `inflation` or `happy_hour` + `high_stakes`) or cause machine costs to drop below `$0.50` (unless free via Loyalty Card) or make a shift mathematically broken. *(Pinned in Task 1)*
3. **Live 3D cabinet screen cleanup & GPU texture safety:** Binding a minigame's live `<canvas>` to a 3D cabinet's `CanvasTexture` must restore the attract-mode texture on exit/unmount/forfeit/timer-expiry without leaking GPU textures or updating unmounted canvases. *(Pinned in Tasks 3, 6, 11)*
4. **Seated casino camera & `Esc` transitions:** Pressing `Esc` while seated at 3D Blackjack or 3D Roulette must stand the player up (blocked mid-Blackjack hand or mid-Roulette wheel spin) without triggering the Pause menu, and must restore walking position outside the table collider so the player never clips inside the table. *(Pinned in Tasks 7, 8, 11)*
5. **1-life arcade minigame fairness (`Space` to start & zero double-completions):** Every single one of the 7 arcade games must wait for `Space` before hazards/movement start (no instant unavoidable deaths on mount), and `handleEscape()` / `forceEnd()` / natural game-over must never invoke `onComplete` twice. *(Pinned in Tasks 3, 4, 5)*

---

## File Map

| File | Responsibility |
|---|---|
| `src/sim/types.ts` | Expand `MachineId` (7 games), `EventId` (8 events), `activeEvents: EventId[]`, `machinePlays`/`machineTickets` maps, `RouletteState`, `SlotsResult`, new `Action` variants |
| `src/sim/config.ts` | Revised aggressive upgrade costs, `BRICK_BREAKER_CONFIG.lives = 1`, configs for all 5 new arcade games + Roulette + Slots, 8 event configs + conflict pairs, struggling-arcade Manager/HR copy |
| `src/sim/events.ts` | Multi-event stacking roller (`rollShiftEvents` respecting conflict pairs and shift count curve) + combined cost/ticket/quota modifier helpers |
| `src/sim/report.ts` | Dynamic 7-machine shift report builder, combined casino P&L, struggling-arcade Merit Raise remarks, updated employee titles |
| `src/sim/roulette.ts` | Pure European Roulette engine (`0–36`, outside/dozen/straight bets, spin resolution, unspun-bet refund, Cash-only) |
| `src/sim/slots.ts` | Pure 3-reel Slots engine (`$0.50/$1.00/$2.00` bet tiers, weighted reels, Cash-only payout table) |
| `src/sim/engine.ts` | Multi-event modifiers, generalized 7-machine stats, Roulette & Slots dispatch wiring, updated `isBankrupt` and timer-expiry refunds |
| `src/minigames/types.ts` | Add `getDisplayCanvas(): HTMLCanvasElement | null` to `MinigameController` |
| `src/minigames/arcadeFrame.ts` | Standardized large viewport overlay frame (`~85–90%` screen) + unified start/game-over banner helpers shared by all 7 arcade games |
| `src/minigames/snake.ts`, `brickBreaker.ts` | Migrate to `ArcadeFrame`, expose `getDisplayCanvas()`, set Brick Breaker to 1 life |
| `src/minigames/spaceShooter.ts`, `whackAMole.ts` | New 1-life skill-based arcade games (pure logic + `ArcadeFrame` controllers) |
| `src/minigames/stackAttack.ts`, `laserDodge.ts`, `pongBlitz.ts` | 3 additional 1-life skill-based arcade games (pure logic + `ArcadeFrame` controllers) |
| `src/world/assets.ts` | New procedural low-poly props (5 new cabinets, `roulette_table`, `slot_machine`, `loan_shark_npc`, `customer_npc`, `bathroom_stall`) + live screen texture bindings |
| `src/world/scene.ts`, `physics.ts`, `interactables.ts`, `quotaBoard.ts` | Larger `28m × 22m × 4.5m` multi-zone arcade (Lobby, Main Hall, Lucky Lounge, Bathroom), `setLiveCabinetScreen()`, multi-seat interactables, multi-event Quota Board |
| `src/world/seatedTable.ts` | Reusable multi-seat 3D casino table framework (seat anchors, camera lerp in/out, safe stand-up position) |
| `src/world/blackjackTable3d.ts`, `src/minigames/blackjackView.ts` | Physical 3D cards & chips on Blackjack felt + compact bottom-docked action bar |
| `src/world/rouletteTable3d.ts`, `src/minigames/rouletteView.ts`, `src/minigames/slotsView.ts` | Physical 3D spinning Roulette wheel/chips + bottom-docked betting bar + Lucky Lounge Slots overlay |
| `src/world/npcs.ts` | General Customer NPCs (`roaming | playing_machine | lounging`) + atmospheric Loan Shark ("Frank") |
| `src/ui/hud.ts`, `upgradeShop.ts`, `shiftReport.ts` | Multi-event HUD badges, aggressive upgrade costs, dynamic 7-machine Shift Report & struggling-arcade HR flavor |
| `src/main.ts` | Wire 7 live-screen cabinets, 3D seated Blackjack & Roulette, Slots, NPCs, Manager quips, and safe timer-expiry/Esc transitions |

---

### Task 1: Economy Rebalancing, 7-Machine Types, 8 Stacked Events & Storyline Copy

**Files:**
- Modify: `src/sim/types.ts`
- Modify: `src/sim/config.ts`
- Modify: `src/sim/events.ts`
- Modify: `src/sim/report.ts`
- Modify: `src/sim/engine.ts`
- Modify: `tests/sim/config.test.ts`
- Modify: `tests/sim/engine.test.ts`
- Modify: `tests/sim/report.test.ts`

**Interfaces:**
- Consumes: existing `src/sim/*`
- Produces:
  - `MachineId = 'snake' | 'brick_breaker' | 'space_shooter' | 'whack_a_mole' | 'stack_attack' | 'laser_dodge' | 'pong_blitz'`
  - `EventId = 'happy_hour' | 'inflation' | 'high_stakes' | 'jackpot_night' | 'free_samples' | 'corporate_greed' | 'one_hit_wonder' | 'ticket_flood'`
  - `GameState.activeEvents: EventId[]` (replaces single `activeEvent`; keep helper `getActiveEventIds(state)` or update consumers cleanly across tasks)
  - `PlayerShiftStats`: `machinePlays: Record<MachineId, number>`, `machineTickets: Record<MachineId, number>`, `casinoNetCents: number`, `blackjackHandsPlayed: number`, `rouletteSpins: number`, `slotsSpins: number`
  - `src/sim/config.ts`: revised `UPGRADES` costs (`[350,700,1300,2400,4200]`, `[300,650,1200,2200,3800]`, `[350,850,1800]`, `[400,1000]`, `[250,650,1400]`, `[500,1200]`), `BRICK_BREAKER_CONFIG.lives = 1`, `SPACE_SHOOTER_CONFIG`, `WHACK_A_MOLE_CONFIG`, `STACK_ATTACK_CONFIG`, `LASER_DODGE_CONFIG`, `PONG_BLITZ_CONFIG`, `ROULETTE_CONFIG`, `SLOTS_CONFIG`, `EVENTS` (8 events with struggling-arcade PA copy), `EVENT_CONFLICTS`, `MANAGER_QUIPS`, `HR_MERIT_RAISE_REMARKS`
  - `src/sim/events.ts`: `getEventCountForShift(shift: number, rng?: () => number): number`, `rollShiftEvents(shift: number, previousEvents: readonly EventId[], rng?: () => number): EventId[]`, `getCombinedEventModifiers(events: readonly EventId[], machineId?: MachineId, machinePlayIndexThisShift?: number): { costMultiplier: number; ticketMultiplier: number; quotaMultiplier: number; freeFirstPlay: boolean }`

- [ ] **Step 1: Write failing tests for revised upgrade costs, 1-life Brick Breaker, 7 machines, 8 stacked events + conflict rules, and dynamic shift reports**

Update `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`, and `tests/sim/report.test.ts` asserting:
- All 6 upgrades match the revised aggressive V2 cost arrays verbatim.
- `BRICK_BREAKER_CONFIG.lives === 1` and `Object.keys(MACHINES)` has all 7 skill-based machine IDs.
- `rollShiftEvents`: Shift 1 returns `[]`; Shifts 2–3 return 1 event; Shifts 4–6 return 1–2 non-conflicting events; Shifts 7+ return 2–3 non-conflicting events; never pairs `happy_hour` with `inflation` or `high_stakes` (**Review Focus #2**).
- `corporate_greed` multiplies shift quota by `1.2×` (rounded to nearest `50`); `free_samples` makes the first play on each machine free; `one_hit_wonder` pays `2×` on the first play of a machine and `0.75×` after; `ticket_flood` pays `1.5×` tickets; `jackpot_night` pays `2.5×` on a designated machine (or all machines if no target).
- `isBankrupt` checks cheapest machine cost (accounting for `free_samples` & Loyalty Card) and cheapest casino bet (`SLOTS_CONFIG.betPresetsCents[0]`, `ROULETTE_CONFIG.minBetCents`, `MIN_BLACKJACK_BET_CENTS`).
- `ShiftReport` reports per-machine counts/tickets across all 7 machines and includes struggling-arcade Merit Raise remark when advancing shifts.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/sim/`
Expected: FAIL on new V2A assertions.

- [ ] **Step 3: Implement updates in `src/sim/types.ts`, `config.ts`, `events.ts`, `report.ts`, and `engine.ts`**

Note: Also update any V1 call sites that read `state.activeEvent` or `snakePlays`/`brickBreakerPlays` ONLY inside `src/sim/` here; Task 10/11 will update `src/ui/`, `src/world/`, and `src/main.ts` — wait: to keep `npx tsc --noEmit` green at every task boundary, keep a lightweight compatibility getter or update `src/world/quotaBoard.ts`, `src/ui/hud.ts`, `src/ui/shiftReport.ts`, and `src/main.ts` to read `state.activeEvents[0] ?? null` and `machinePlays`/`machineTickets` cleanly in this task (or keep `activeEvents: EventId[]` alongside updating the 4 small reference lines so `tsc --noEmit` stays 100% green after Task 1!). Let's explicitly keep `tsc --noEmit` green after every single task.

- [ ] **Step 4: Run sim tests and typecheck**

Run: `npx vitest run tests/sim/; npx tsc --noEmit`
Expected: All sim tests PASS, zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add src/sim/ tests/sim/ src/ui/ src/world/quotaBoard.ts src/main.ts
git commit -m "feat(sim): rebalance V2A economy, add 7-machine types, 8 stacked events, and storyline copy"
```

---

### Task 2: Pure European Roulette & 3-Reel Slots Casino Engines

**Files:**
- Create: `src/sim/roulette.ts`
- Create: `src/sim/slots.ts`
- Modify: `src/sim/engine.ts` (wire `ROULETTE_PLACE_BET`, `ROULETTE_CLEAR_BETS`, `ROULETTE_SPIN`, `ROULETTE_CANCEL_BETS`, `SLOTS_SPIN`, and timer-expiry refund for unspun Roulette bets)
- Test: `tests/sim/roulette.test.ts`
- Test: `tests/sim/slots.test.ts`

**Interfaces:**
- Consumes: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`
- Produces:
  - `src/sim/roulette.ts`:
    - `RED_NUMBERS: ReadonlySet<number>` (standard European 18 red numbers)
    - `getRouletteColor(n: number): 'green' | 'red' | 'black'`
    - `createInitialRouletteState(): RouletteState`
    - `evaluateRouletteBetPayout(bet: RouletteBet, winningNumber: number): number` (total returned cents: `2×` for red/black/odd/even/low/high, `3×` for dozens, `36×` for straight number, `0` on miss)
    - `placeRouletteBet(state, playerId, betType, amountCents, straightNumber?): GameState`
    - `clearRouletteBets(state, playerId): GameState` (refunds all unspun bets to `player.cashCents`)
    - `spinRoulette(state, playerId, rng?): GameState` (rolls `0..36`, settles all bets in Cash, updates `casinoNetCents` & `rouletteSpins`, never touches `state.tickets`)
  - `src/sim/slots.ts`:
    - `SlotSymbol = 'cherry' | 'lemon' | 'bell' | 'star' | 'seven' | 'ticket_trap'` (all Cash payouts — e.g. `seven` 3x = `15×`, `star` 3x = `8×`, `bell` 3x = `5×`, `lemon` 3x = `3×`, `cherry` 3x = `2×`, any two cherries = `1×` push)
    - `spinSlots(state, playerId, betCents, rng?): GameState` (validates `betCents` in `SLOTS_CONFIG.betPresetsCents` and `<= player.cashCents`, rolls 3 reels, credits Cash payout, updates `player.lastSlotsResult`, `casinoNetCents`, `slotsSpins`, never touches `state.tickets`)

- [ ] **Step 1: Write failing tests in `tests/sim/roulette.test.ts` and `tests/sim/slots.test.ts`**

Assert:
- European `0` is `'green'` and loses all red/black/odd/even/low/high/dozen bets while winning straight `0` at `36×` total return (`35:1` profit).
- Placing multiple bets in one round deducts cash, `ROULETTE_CLEAR_BETS` refunds all unspun chips cleanly, `ROULETTE_SPIN` pays exact Cash payouts and never modifies `state.tickets`.
- **Review Focus #1:** `TICK_TIMER` hitting `0` while unspun Roulette bets exist refunds those chips to `player.cashCents` before quota/carryover evaluation.
- `spinSlots`: verifies exact Cash payout multipliers for 3-of-a-kind symbols, 2-cherry push, loss (`0`), rejects invalid bet amounts or insufficient cash, and never modifies `state.tickets`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/sim/roulette.test.ts tests/sim/slots.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/sim/roulette.ts`, `src/sim/slots.ts`, and wire into `src/sim/engine.ts`**
- [ ] **Step 4: Run full sim test suite and typecheck**

Run: `npx vitest run tests/sim/; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/sim/roulette.ts src/sim/slots.ts src/sim/engine.ts tests/sim/roulette.test.ts tests/sim/slots.test.ts
git commit -m "feat(sim): add pure European Roulette and 3-reel Slots casino engines"
```

---

### Task 3: Standardized Large Arcade Frame & Live Screen Interface (Refactor Snake & 1-Life Brick Breaker)

**Files:**
- Modify: `src/minigames/types.ts`
- Create: `src/minigames/arcadeFrame.ts`
- Modify: `src/minigames/snake.ts`
- Modify: `src/minigames/brickBreaker.ts`
- Modify: `src/style.css` (standardized `.arcade-frame-*` responsive large viewport classes)
- Modify: `tests/minigames/snake.test.ts`
- Modify: `tests/minigames/brickBreaker.test.ts`

**Interfaces:**
- Consumes: `MinigameController`, `MinigameResult`
- Produces:
  - `src/minigames/types.ts`: `MinigameController.getDisplayCanvas(): HTMLCanvasElement | null`
  - `src/minigames/arcadeFrame.ts`:
    - `export interface ArcadeFrameOptions { title: string; accentColor: string; canvasWidth: number; canvasHeight: number; footerText: string; onActionClick: () => void }`
    - `export class ArcadeFrame` (`readonly root: HTMLElement`, `readonly canvas: HTMLCanvasElement`, `readonly ctx: CanvasRenderingContext2D | null`, `setPrimaryStat(label: string, value: string): void`, `setTickets(tickets: number): void`, `setHint(text: string): void`, `setActionButton(text: string, variant: 'forfeit' | 'continue'): void`, `setFooterText(text: string): void`, `drawStartBanner(subtitle: string): void`, `drawGameOverBanner(headline: string, detail: string): void`, `unmount(): void`)

- [ ] **Step 1: Write failing tests for `getDisplayCanvas()` and 1-life Brick Breaker**

Update `tests/minigames/snake.test.ts` and `tests/minigames/brickBreaker.test.ts`:
- Assert `game.getDisplayCanvas()` returns the mounted `<canvas>` while mounted and `null` after `unmount()`.
- Update `brickBreaker.test.ts` for `BRICK_BREAKER_CONFIG.lives === 1` (single missed ball triggers immediate `gameOver: true`).

- [ ] **Step 2: Run minigame tests to verify failure**

Run: `npx vitest run tests/minigames/`
Expected: FAIL (`getDisplayCanvas` missing, Brick Breaker lives assertion fails).

- [ ] **Step 3: Implement `src/minigames/arcadeFrame.ts`, update `types.ts`, and migrate `snake.ts` & `brickBreaker.ts`**

`ArcadeFrame` renders a consistent, large cabinet bezel occupying ~88% of viewport height (`height: min(88vh, 860px)`, responsive width preserving canvas aspect ratio via CSS `aspect-ratio`, crisp pixel/neon scaling, zero `innerHTML`). Both Snake and Brick Breaker mount through `ArcadeFrame` and expose `getDisplayCanvas()`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/minigames/; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/minigames/types.ts src/minigames/arcadeFrame.ts src/minigames/snake.ts src/minigames/brickBreaker.ts src/style.css tests/minigames/
git commit -m "feat(minigames): add standardized large ArcadeFrame shell and 1-life Brick Breaker"
```

---

### Task 4: New Skill-Based Arcade Games (Part 1) — Space Shooter & Whack-a-Mole

**Files:**
- Create: `src/minigames/spaceShooter.ts`
- Create: `src/minigames/whackAMole.ts`
- Test: `tests/minigames/spaceShooter.test.ts`
- Test: `tests/minigames/whackAMole.test.ts`

**Interfaces:**
- Consumes: `SPACE_SHOOTER_CONFIG`, `WHACK_A_MOLE_CONFIG` from `src/sim/config.ts`; `MinigameController`, `MinigameResult` from `src/minigames/types.ts`; `ArcadeFrame` from `src/minigames/arcadeFrame.ts`; `SoundManager` from `src/audio/sfx.ts`
- Produces:
  - `src/minigames/spaceShooter.ts`: `SpaceShooterState`, `createSpaceShooterState()`, `stepSpaceShooter(state, dt, moveDir, firing, rng?)`, `class SpaceShooterMinigame implements MinigameController`
  - `src/minigames/whackAMole.ts`: `WhackAMoleState`, `createWhackAMoleState()`, `stepWhackAMole(state, dt, rng?)`, `whackHole(state, holeIndex)`, `class WhackAMoleMinigame implements MinigameController`

- [ ] **Step 1: Write failing tests in `tests/minigames/spaceShooter.test.ts` and `tests/minigames/whackAMole.test.ts`**

Assert:
- **Space Shooter:** Waits for `Space` to start; destroying an alien awards `SPACE_SHOOTER_CONFIG.ticketsPerAlien`, clearing all aliens awards `waveClearBonus` and spawns faster wave 2; 1 enemy bullet hit OR alien reaching player row ends run immediately (`gameOver: true`); `handleEscape()` forfeits with `0` tickets; `forceEnd()` returns earned tickets; `getDisplayCanvas()` returns live canvas.
- **Whack-a-Mole:** Waits for `Space` to start; 45s countdown timer; whacking an active mole awards tickets + increments streak bonus; whacking a bomb mole ends run immediately (`gameOver: true`, keeping tickets earned so far); timer reaching `0` completes naturally; supports both mouse click on hole and `QWE/ASD/ZXC` keyboard keys; `getDisplayCanvas()` returns live canvas.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/minigames/spaceShooter.test.ts tests/minigames/whackAMole.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/minigames/spaceShooter.ts` and `src/minigames/whackAMole.ts` using `ArcadeFrame`**
- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/minigames/; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/minigames/spaceShooter.ts src/minigames/whackAMole.ts tests/minigames/spaceShooter.test.ts tests/minigames/whackAMole.test.ts
git commit -m "feat(minigames): add 1-life Space Shooter and Whack-a-Mole arcade games"
```

---

### Task 5: New Skill-Based Arcade Games (Part 2) — Stack Attack, Laser Dodge & Pong Blitz

**Files:**
- Create: `src/minigames/stackAttack.ts`
- Create: `src/minigames/laserDodge.ts`
- Create: `src/minigames/pongBlitz.ts`
- Test: `tests/minigames/stackAttack.test.ts`
- Test: `tests/minigames/laserDodge.test.ts`
- Test: `tests/minigames/pongBlitz.test.ts`

**Interfaces:**
- Consumes: `STACK_ATTACK_CONFIG`, `LASER_DODGE_CONFIG`, `PONG_BLITZ_CONFIG` from `src/sim/config.ts`; `MinigameController`, `MinigameResult`, `ArcadeFrame`, `SoundManager`
- Produces:
  - `src/minigames/stackAttack.ts`: `StackAttackState`, `createStackAttackState()`, `stepStackAttack(state, dt)`, `dropStackBlock(state)`, `class StackAttackMinigame implements MinigameController`
  - `src/minigames/laserDodge.ts`: `LaserDodgeState`, `createLaserDodgeState(rng?)`, `stepLaserDodge(state, dt, moveX, moveY, rng?)`, `class LaserDodgeMinigame implements MinigameController`
  - `src/minigames/pongBlitz.ts`: `PongBlitzState`, `createPongBlitzState()`, `stepPongBlitz(state, dt, paddleDir)`, `class PongBlitzMinigame implements MinigameController`

- [ ] **Step 1: Write failing tests for all 3 pure engines + controllers**

Assert for each:
- Waits for `Space` to start (**Review Focus #5**), `handleEscape()` forfeits cleanly, `forceEnd()` returns earned tickets without double-firing `onComplete`, `getDisplayCanvas()` returns live canvas.
- **Stack Attack:** Partial overlap trims active block width and awards escalating floor tickets; perfect alignment awards bonus; zero overlap ends run immediately (`gameOver: true`).
- **Laser Dodge:** Collecting golden ticket orb awards tickets + respawns orb; telegraphed beam transitions `warning → active → done`; hitting an `active` beam ends run immediately (`gameOver: true`, 1 life), while overlapping a `warning` beam does NOT kill.
- **Pong Blitz:** Returning ball with player paddle increments rally count, increases ball speed, and awards tickets; scoring past AI awards bonus; missing 1 ball past player edge ends run immediately (`gameOver: true`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/minigames/stackAttack.test.ts tests/minigames/laserDodge.test.ts tests/minigames/pongBlitz.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `stackAttack.ts`, `laserDodge.ts`, and `pongBlitz.ts` using `ArcadeFrame`**
- [ ] **Step 4: Run full minigames test suite and typecheck**

Run: `npx vitest run tests/minigames/; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/minigames/stackAttack.ts src/minigames/laserDodge.ts src/minigames/pongBlitz.ts tests/minigames/stackAttack.test.ts tests/minigames/laserDodge.test.ts tests/minigames/pongBlitz.test.ts
git commit -m "feat(minigames): add 1-life Stack Attack, Laser Dodge, and Pong Blitz arcade games"
```

---

### Task 6: Larger Multi-Zone 3D Arcade Layout, New Props & Live Cabinet Screen Binding

**Files:**
- Modify: `src/world/assets.ts`
- Modify: `src/world/quotaBoard.ts`
- Modify: `src/world/interactables.ts`
- Modify: `src/world/physics.ts`
- Modify: `src/world/scene.ts`

**Interfaces:**
- Consumes: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`
- Produces:
  - `src/world/assets.ts`: procedural low-poly builders + `.glb` swap hook for all 7 cabinets (`snake_cabinet`, `brick_breaker_cabinet`, `space_shooter_cabinet`, `whack_a_mole_cabinet`, `stack_attack_cabinet`, `laser_dodge_cabinet`, `pong_blitz_cabinet`), `out_of_order_cabinet`, `blackjack_table`, `roulette_table`, `slot_machine`, `front_counter`, `prize_terminal`, `manager_npc`, `loan_shark_npc`, `customer_npc`, `bathroom_stall`; plus `bindLiveScreenTexture(cabinet: THREE.Object3D, liveCanvas: HTMLCanvasElement | null): void` and `updateLiveScreenTextures(): void`.
  - `src/world/interactables.ts`: `InteractableId = 'manager' | 'prize_counter' | MachineId | 'blackjack_seat_0' | 'blackjack_seat_1' | 'blackjack_seat_2' | 'roulette_seat_0' | 'roulette_seat_1' | 'roulette_seat_2' | 'slots_0' | 'slots_1' | 'slots_2' | 'loan_shark'`.
  - `src/world/scene.ts`: `ArcadeWorld` with `28m × 22m × 4.5m` multi-zone floor plan (Front Lobby, Main Retro Arcade Hall with 7 playable cabinets + decorative aisles, Lucky Lounge behind neon velvet archway with Blackjack + Roulette + 3 Slot Machines + Frank, and South-West Arcade Bathroom), `setLiveCabinetScreen(machineId: MachineId | 'slots_0' | 'slots_1' | 'slots_2', canvas: HTMLCanvasElement | null): void`, `getScene(): THREE.Scene`, `getCamera(): THREE.PerspectiveCamera`, `getCabinetAnchor(machineId: MachineId): { position: THREE.Vector3; facingYaw: number }`, `getRoomWaypoints(): THREE.Vector3[]`, `getBlackjackTableObject(): THREE.Object3D`, `getRouletteTableObject(): THREE.Object3D`.

- [ ] **Step 1: Expand `src/world/assets.ts` with all new procedural props and live `CanvasTexture` screen swapping**

Ensure every playable arcade cabinet and slot machine tags its screen mesh with `userData.screenMesh = true` and preserves its default attract-mode `CanvasTexture` in `userData.attractTexture` so `bindLiveScreenTexture(cabinet, null)` disposes the temporary live `CanvasTexture` cleanly and restores the attract screen (**Review Focus #3**).

- [ ] **Step 2: Update `src/world/quotaBoard.ts` and `src/world/interactables.ts`**

- `quotaBoard.ts`: display up to 3 stacked active event badges cleanly alongside Shift #, 9–5 clock (`Math.floor`), `MM:SS`, and `Tickets / Quota`.
- `interactables.ts`: support all 7 arcade machines, 3 Blackjack seats (`[E] Sit at Blackjack — Seat 1`), 3 Roulette seats (`[E] Sit at Roulette — Seat 1`), 3 Slot machines (`[E] Play Slots (Lucky Lounge)`), and Loan Shark (`Frank — "Keep winning, kid. We'll talk business soon."`, `actionable: false`).

- [ ] **Step 3: Upgrade `src/world/scene.ts` and `src/world/physics.ts` to the `28m × 22m × 4.5m` multi-zone arcade**

Add interior partition walls with wide walk-through archways separating the **Lucky Lounge** (East wing) and **Arcade Bathroom** (South-West corner with tiled floor, sinks/mirror, and stalls), matching static Rapier box colliders for every wall and prop, and `setLiveCabinetScreen(...)` called cleanly on every `update()`.

- [ ] **Step 4: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean Vite build.

- [ ] **Step 5: Commit**

```bash
git add src/world/
git commit -m "feat(world): build larger multi-zone arcade with 7 live-screen cabinets, Lucky Lounge, and Bathroom"
```

---

### Task 7: Reusable Seated Casino Table Framework & Physical 3D Blackjack Table

**Files:**
- Create: `src/world/seatedTable.ts`
- Create: `src/world/blackjackTable3d.ts`
- Modify: `src/minigames/blackjackView.ts`
- Modify: `src/style.css` (compact bottom-docked casino bar styles)

**Interfaces:**
- Consumes: `THREE`, `GameState`, `PlayerId`, `Card`, `Action`, `SoundManager`, `evaluateHand`, `getAllInBetCents`
- Produces:
  - `src/world/seatedTable.ts`:
    - `export interface SeatAnchor { id: string; seatIndex: number; cameraPos: THREE.Vector3; lookAt: THREE.Vector3; standUpPos: THREE.Vector3; standUpYaw: number; cardOrigin: THREE.Vector3; cardForward: THREE.Vector3; cardRight: THREE.Vector3 }`
    - `export class SeatedTableController` (`sitAt(anchor: SeatAnchor, camera: THREE.PerspectiveCamera): void`, `standUp(): { position: THREE.Vector3; yaw: number } | null`, `isSeated(): boolean`, `getActiveSeat(): SeatAnchor | null`, `updateCamera(dt: number, camera: THREE.PerspectiveCamera): void`)
  - `src/world/blackjackTable3d.ts`:
    - `export class BlackjackTable3D` (`constructor(tableObject: THREE.Object3D)`, `getSeats(): SeatAnchor[]`, `syncState(state: GameState, activeSeatIndex: number, playerId: PlayerId): void`, `update(dt: number): void`, `dispose(): void`)
  - `src/minigames/blackjackView.ts`: compact bottom-docked casino HUD bar (transparent upper viewport so the 3D table & cards are completely visible!) with same `mount/render/canClose/unmount` contract.

- [ ] **Step 1: Implement `src/world/seatedTable.ts` and `src/world/blackjackTable3d.ts`**

- `SeatedTableController`: smoothly lerps camera position & look-at quaternion from standing into the chosen `SeatAnchor` (~0.35s easing); `standUp()` returns a guaranteed safe `standUpPos` outside the table's Rapier collider (**Review Focus #4**).
- `BlackjackTable3D`: builds 3 `SeatAnchor`s along the player arc of the Blackjack table; renders crisp physical 3D card meshes (`0.11m × 0.16m × 0.004m`) with cached rank/suit `CanvasTexture`s on the green felt for the dealer's row and the seated player's slot (ready to render all 3 seats simultaneously in V2B!). Dealer hole card spawns physically face-down (`rotation.z = Math.PI`) during `'player_turn'` and animates a smooth 180° flip on `'resolved'`; renders 3D poker chip stacks for active wagers.

- [ ] **Step 2: Refactor `src/minigames/blackjackView.ts` to compact bottom-docked controls**

Replace the full-screen opaque backdrop with a sleek translucent bottom casino bar showing Cash, live player/dealer hand total badges, outcome toast, bet buttons (`$1 / $2 / $5 / All-In`), `Hit / Stand / Double Down`, and `Stand Up (Esc)` (disabled during `'player_turn'`).

- [ ] **Step 3: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean build.

- [ ] **Step 4: Commit**

```bash
git add src/world/seatedTable.ts src/world/blackjackTable3d.ts src/minigames/blackjackView.ts src/style.css
git commit -m "feat(casino): add reusable SeatedTableController and physical 3D Blackjack cards on felt"
```

---

### Task 8: Physical 3D Roulette Table & Lucky Lounge Slot Machine

**Files:**
- Create: `src/world/rouletteTable3d.ts`
- Create: `src/minigames/rouletteView.ts`
- Create: `src/minigames/slotsView.ts`

**Interfaces:**
- Consumes: `SeatAnchor` from `src/world/seatedTable.ts`; `GameState`, `Action`, `PlayerId` from `src/sim/types.ts`; `ROULETTE_CONFIG`, `SLOTS_CONFIG` from `src/sim/config.ts`; `getRouletteColor` from `src/sim/roulette.ts`; `SoundManager` from `src/audio/sfx.ts`
- Produces:
  - `src/world/rouletteTable3d.ts`: `class RouletteTable3D` (`constructor(tableObject: THREE.Object3D)`, `getSeats(): SeatAnchor[]`, `startSpinAnimation(winningNumber: number, onSpinComplete: () => void): void`, `isSpinning(): boolean`, `syncBets(state: GameState, playerId: PlayerId): void`, `update(dt: number): void`, `dispose(): void`)
  - `src/minigames/rouletteView.ts`: `class RouletteView` (`constructor(sound: SoundManager)`, `mount(container, onDispatch, onSpinRequest, onClose)`, `render(state, playerId, spinning: boolean)`, `canClose(state, playerId, spinning: boolean): boolean`, `unmount()`)
  - `src/minigames/slotsView.ts`: `class SlotsView` (`constructor(sound: SoundManager)`, `mount(container, onDispatch, onClose)`, `render(state, playerId)`, `update(dt)`, `getDisplayCanvas(): HTMLCanvasElement | null`, `canClose(): boolean`, `handleEscape(): void`, `unmount()`)

- [ ] **Step 1: Implement `src/world/rouletteTable3d.ts` and `src/minigames/rouletteView.ts`**

- `RouletteTable3D`: builds 3 `SeatAnchor`s around the Roulette table, renders 3D chip stacks on the betting felt corresponding to placed bets, and animates a physical 3D spinning wheel + counter-orbiting white ball (~2.4s deceleration) landing on the winning pocket color/sector before firing `onSpinComplete`.
- `RouletteView`: bottom-docked casino bar leaving the 3D spinning wheel and felt visible; chip selector (`$0.50 / $1.00 / $2.00 / $5.00`), outside bets (`RED`, `BLACK`, `ODD`, `EVEN`, `1–18`, `19–36`, `1st 12`, `2nd 12`, `3rd 12`), straight number selector (`0–36`), `Clear Bets`, `SPIN`, winning number badge, and `Stand Up (Esc)` disabled while spinning.

- [ ] **Step 2: Implement `src/minigames/slotsView.ts`**

Neon 3-reel Slots canvas inside a large Lucky Lounge cabinet overlay (exposes `getDisplayCanvas()` so the 3D slot machine cabinet mirrors the live spinning reels!), `$0.50 / $1.00 / $2.00` bet buttons, `Space` or `PULL LEVER` button triggering animated reel spin synced to `SLOTS_SPIN`, Cash-only win celebration, and `Esc` to exit between spins.

- [ ] **Step 3: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean build.

- [ ] **Step 4: Commit**

```bash
git add src/world/rouletteTable3d.ts src/minigames/rouletteView.ts src/minigames/slotsView.ts
git commit -m "feat(casino): add physical 3D Roulette table and Lucky Lounge Slot Machine"
```

---

### Task 9: General Roaming & Playing Customer NPCs + Atmospheric Loan Shark

**Files:**
- Create: `src/world/npcs.ts`
- Test: `tests/world/npcs.test.ts`

**Interfaces:**
- Consumes: `THREE`, `AssetRegistry` from `src/world/assets.ts`; `MachineId` from `src/sim/types.ts`
- Produces:
  - `src/world/npcs.ts`:
    - `export type NpcActivity = 'roaming' | 'playing_machine' | 'lounging'`
    - `export interface NpcAgentState { id: string; activity: NpcActivity; x: number; z: number; yaw: number; targetX: number; targetZ: number; targetMachineId: MachineId | null; stateTimer: number; distracted: boolean }`
    - `export function createCustomerNpcState(id: string, spawnX: number, spawnZ: number): NpcAgentState`
    - `export function stepNpcAgent(npc: NpcAgentState, dt: number, waypoints: readonly { x: number; z: number }[], machineSpots: readonly { machineId: MachineId; x: number; z: number; yaw: number }[], occupiedByPlayer: MachineId | null, rng?: () => number): void`
    - `export class NpcManager` (`static create(scene: THREE.Scene, assets: AssetRegistry, waypoints: readonly THREE.Vector3[], machineSpots: readonly { machineId: MachineId; position: THREE.Vector3; facingYaw: number }[]): Promise<NpcManager>`, `update(dt: number, activePlayerMachine: MachineId | null): void`, `dispose(): void`)

- [ ] **Step 1: Write failing tests in `tests/world/npcs.test.ts`**

Assert:
- `stepNpcAgent` moves a `'roaming'` NPC smoothly toward its target waypoint and transitions cleanly when arriving.
- Entering `'playing_machine'` sets `npc.distracted = true` and aligns `npc.yaw` toward the cabinet.
- If `occupiedByPlayer === npc.targetMachineId`, the NPC immediately leaves `'playing_machine'` and switches back to `'roaming'` so the player is never visually overlapped at a cabinet.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/world/npcs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/world/npcs.ts`**

Spawn 7 stylized low-poly Customer NPCs with varied outfit colors roaming the Main Hall, Front Lobby, and Lucky Lounge, stopping to play unoccupied cabinets (`playing_machine`) with subtle idle/bobbing motion, plus atmospheric Loan Shark ("Frank") positioned in the Lucky Lounge corner with subtle idle breathing/head look.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/world/npcs.test.ts; npx tsc --noEmit`
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/world/npcs.ts tests/world/npcs.test.ts
git commit -m "feat(world): add roaming and machine-playing customer NPCs and atmospheric Loan Shark"
```

---

### Task 10: UI Updates — Multi-Event HUD, Revised Shop & 7-Machine Shift Report

**Files:**
- Modify: `src/ui/hud.ts`
- Modify: `src/ui/upgradeShop.ts`
- Modify: `src/ui/shiftReport.ts`
- Modify: `src/style.css`

**Interfaces:**
- Consumes: updated `GameState`, `ShiftReport`, `EVENTS`, `UPGRADES`, `MACHINES` from `src/sim/*`
- Produces: updated `HudView`, `UpgradeShopModal`, `ShiftReportModal` supporting stacked `activeEvents[]`, revised aggressive upgrade prices, dynamic 7-machine Shift Report breakdown, combined Casino P&L, and struggling-arcade corporate satire remarks.

- [ ] **Step 1: Update `src/ui/hud.ts`, `src/ui/upgradeShop.ts`, `src/ui/shiftReport.ts`, and `src/style.css`**

- `HudView`: render a horizontal pill row for `state.activeEvents` (1–3 simultaneous event badges with category colors) and keep `"Click to look around"` hint crisp.
- `UpgradeShopModal`: ensure large aggressive costs format cleanly (`1,300 🎟️`, `4,200 🎟️`).
- `ShiftReportModal`: list every arcade machine played that shift dynamically (from `report.machinePlays` / `report.machineTickets`), show combined Lucky Lounge Casino Net P&L (Blackjack + Roulette + Slots), and display the struggling-arcade Merit Raise / HR Termination flavor copy.

- [ ] **Step 2: Verify TypeScript compilation and Vite build**

Run: `npx tsc --noEmit; npm run build`
Expected: Zero TS errors and clean Vite build.

- [ ] **Step 3: Commit**

```bash
git add src/ui/ src/style.css
git commit -m "feat(ui): update HUD for stacked events and Shift Report for 7 arcade games and casino P&L"
```

---

### Task 11: Main Loop Wiring — 7 Live Cabinets, 3D Seated Casino, Slots, NPCs & Full Verification

**Files:**
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: all `src/sim/*`, `src/world/*`, `src/minigames/*`, `src/ui/*`, `src/audio/sfx.ts`
- Produces: Complete playable V2A application in `#app`.

- [ ] **Step 1: Wire all V2A systems in `src/main.ts`**

- Expand `AppMode` to `'title' | 'walking' | 'minigame' | 'blackjack' | 'roulette' | 'slots' | 'shop' | 'report' | 'pause'`.
- Wire all **7 arcade cabinets** via a clean factory map (`snake`, `brick_breaker`, `space_shooter`, `whack_a_mole`, `stack_attack`, `laser_dodge`, `pong_blitz`):
  - On mount: `world.setLiveCabinetScreen(machineId, minigame.getDisplayCanvas())`.
  - On complete/forfeit/unmount/timer-expiry: `world.setLiveCabinetScreen(machineId, null)` (**Review Focus #3**).
- Wire **Physical 3D Seated Blackjack** (`blackjack_seat_0..2`): sit via `seatedTable.sitAt(...)`, mount bottom-bar `BlackjackView`, sync `blackjackTable3d.syncState(...)`, stand up safely to `standUpPos` on `Esc` or Leave button (without opening Pause menu — **Review Focus #4**).
- Wire **Physical 3D Seated Roulette** (`roulette_seat_0..2`): sit via `seatedTable.sitAt(...)`, mount bottom-bar `RouletteView`, sync `rouletteTable3d.syncBets(...)`, trigger `rouletteTable3d.startSpinAnimation(...)` on spin, stand up safely when not spinning.
- Wire **Lucky Lounge Slots** (`slots_0..2`): mount `SlotsView`, bind `world.setLiveCabinetScreen(slotId, slotsView.getDisplayCanvas())`, clear on exit.
- Wire `NpcManager.create(...)` and call `npcManager.update(dt, activeMachineId)` every frame.
- Wire rotating struggling-arcade Manager quips on Clock-In / early rejection / Clock-Out, and announce stacked PA events cleanly (once per shift on Pre-Shift entry, avoiding duplicate toasts on Clock-In).
- **Timer expiry cleanup (Review Focus #1):** Before dispatching the final `TICK_TIMER` at `0`: finalize any active arcade minigame (`forceEnd()` + `RECORD_ARCADE_RESULT` + clear live screen), stand up from `seatedTable` if seated, unmount `BlackjackView` / `RouletteView` / `SlotsView`, and let `TICK_TIMER` refund any unfinished Blackjack hand or unspun Roulette chips cleanly before transitioning to `ShiftReportModal`.

- [ ] **Step 2: Run full verification suite**

Run: `npm test; npx tsc --noEmit; npm run build`
Expected: All unit tests PASS (0 failures, 0 flakiness), zero TypeScript errors, clean Vite production bundle in `dist/`.

- [ ] **Step 3: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire V2A 7 live-screen arcade games, 3D seated casino tables, Slots, and NPCs"
```
