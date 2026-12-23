# Pay to Work — V2C-2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver **V2C-2** of *Pay to Work*: expand the multi-room arcade building to **~3× floor area (`62m × 46m × 5.0m`, `2,852 m²`)**, ship **10 new 1-life skill-based arcade minigames** (17 total, all randomized daily across 17 active cabinet slots), and add **2 new physical 3D Lucky Lounge gambling games** (**Baccarat** and **High-Low Dice**, 5 casino games total).

**Architecture:** Extends `src/sim/` (zero Three.js/Rapier/DOM imports) with 10 new `MachineId`s, pure `src/sim/baccarat.ts`, and pure `src/sim/highLowDice.ts`. Implements 10 `MinigameController` games mounting inside `ArcadeFrame` with live 3D cabinet mirroring (`getDisplayCanvas()`). Scales `ArcadeWorld` to a `62m × 46m × 5.0m` interconnected mega-arcade with 17 active cabinet slots, a 3-stall off-hallway Restroom, expanded Token Tap Bar, and Grand Lucky Lounge housing physical 3D `BaccaratTable3D` and `DiceTable3D` (reusing `SeatedTableController`), plus an expanded obstacle-free BFS navigation graph with 10 roaming NPCs.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md) + user revision: expand arcade map to ~3× current floor area (`36m × 26m = 936 m²` → `62m × 46m = 2,852 m²`).

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Multiplayer-Ready State:** Per-player cash, Baccarat hand state, High-Low Dice state, loan debt, bar buffs, and shift stats live under `players: Record<PlayerId, PlayerState>`; shared tickets, quota, timer (`480`s), stacked events, upgrades, and `machineSlotAssignment` (length `17`) live at the root `GameState`.
- **1-Life Skill Minigame Standard:** All 10 new arcade games mount inside `ArcadeFrame`, wait for `Space` to start (never auto-start on coin insert), default to 1 life, expose `getDisplayCanvas()` for live 3D cabinet mirroring, cost `$1.00` base, and target ~60–140 base tickets per skilled 30–60s run.
- **Cash-Only Casino Games:** Baccarat and High-Low Dice wager and pay out **Cash only** (never tickets or quota), using `$0.50` rounding where fractional (Baccarat Banker `0.95:1`).
- **Safe DOM:** Use `createElement` + `textContent` across all UI/views (zero `innerHTML`).
- **Zero Rapier Floor Jitter & Full Occlusion:** Floor collider top MUST stay at `y = -0.05` (matching `0.05` character controller skin offset). Every corridor/room wall, divider, counter, pillar, and cabinet must be registered as a raycast occluder.
- **Scope Boundary:** Do NOT implement V2C-3 (pickpocketing, security guards, disguises) or V2B (Colyseus online multiplayer) in V2C-2.

## Review Focus

1. **Baccarat Punto Banco third-card & payout rules:** Natural `8`/`9` on either side stands immediately; Player draws on `0–5` and stands on `6–7`; Banker follows the exact Punto Banco third-card tableau when Player drew; Tie pushes Player/Banker bets (returns stake) and pays `8:1` on Tie bets; Banker wins pay `1 + 0.95` rounded to nearest `50` cents (`floor/round` consistent with `roundHalfDollar`). *(Pinned in Task 1)*
2. **High-Low Dice animation-to-result integrity:** `DiceTable3D` must animate two tumbling 3D dice inside the dice pit and settle their top faces to match the exact `[die1, die2]` rolled by `src/sim/highLowDice.ts` BEFORE revealing the winning/losing banner in `DiceView`. *(Pinned in Tasks 4 & 6)*
3. **17-slot daily cabinet shuffle & GPU disposal:** `machineSlotAssignment` contains all 17 unique `MachineId`s; `applyMachineSlotAssignment` swaps all 17 slots cleanly, updates interactables and `NpcManager` anchors, and disposes replaced procedural meshes/materials/textures without leaks. *(Pinned in Tasks 1 & 5)*
4. **3× Mega-Arcade (`62m × 46m`) nav graph & collision clearance:** Every edge in `createArcadeNavigationGraph()` must avoid all corridor walls, cabinet islands, pillars, Bar counter/stools (`>= 1.2m` walk-up gap), Restroom walls, and all 4 Lucky Lounge casino tables + Frank's booth, with the East Corridor archway as the sole Lucky Lounge crossing. *(Pinned in Task 5)*
5. **`Esc`, Pointer Lock & shift-end teardown for Baccarat, High-Low Dice, and all 17 minigames:** Pressing `Esc` while seated at Baccarat or High-Low Dice stands up cleanly (`requestLock = false`, no Pause menu); timer expiry (`TICK_TIMER` hitting `0`) cleanly forces-end any active minigame or stands the player up from Baccarat/Dice before showing the Shift Report. *(Pinned in Task 7)*

---

## File Map

| File | Responsibility |
|---|---|
| `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts` | Expand `MachineId` to 17 games, add `BaccaratState`, `HighLowDiceState`, `BACCARAT_BET` / `BACCARAT_RESET` / `DICE_ROLL` / `DICE_RESET` actions, 17-element `machineSlotAssignment` |
| `src/sim/baccarat.ts` | Pure 6-deck Punto Banco Baccarat simulation with Player/Banker/Tie bets and `$0.50`-rounded Banker commission |
| `src/sim/highLowDice.ts` | Pure 2d6 High-Low Dice simulation (`under_7` 1:1, `over_7` 1:1, `exact_7` 4:1) |
| `src/minigames/asteroids.ts`, `flappyNeon.ts`, `pacMaze.ts`, `crossyLane.ts`, `missileCommand.ts` | Batch A: 5 new 1-life skill arcade minigames inside `ArcadeFrame` |
| `src/minigames/reactionRush.ts`, `dinoRunner.ts`, `memoryMatrix.ts`, `targetGallery.ts`, `rhythmBeat.ts` | Batch B: 5 new 1-life skill arcade minigames inside `ArcadeFrame` |
| `src/world/assets.ts` | 10 new distinct procedural cabinet assets + attract-screen renderers |
| `src/world/baccaratTable3d.ts` | Physical 3D 3-seat Baccarat table with Player/Banker 3D card felt slots & seat anchors |
| `src/world/diceTable3d.ts` | Physical 3D 3-seat High-Low Dice table with felt-lined dice pit and 2 animated pip-textured 3D dice |
| `src/world/interactables.ts` | Add `baccarat_seat_0..2`, `dice_seat_0..2`, `stall_door_2` |
| `src/world/scene.ts`, `src/world/npcs.ts` | 3× expanded `62m × 46m × 5.0m` multi-room mega-arcade with 17 active cabinet slots, 3-stall Restroom, expanded Bar, Grand Lucky Lounge, obstacle-free BFS nav graph, 10 roaming NPCs |
| `src/minigames/baccaratView.ts`, `src/minigames/diceView.ts`, `src/style.css` | Compact seated Cash-betting overlays for physical 3D Baccarat & High-Low Dice |
| `src/main.ts` | Wire all 17 arcade games, 3D Baccarat & High-Low Dice seating/views, `Esc`/pointer-lock, and audio |

---

### Task 1: Sim Expansion — 17 `MachineId`s, Pure `Baccarat` & `HighLowDice` Sims + Engine Actions

**Files:**
- Modify: `src/sim/types.ts`
- Modify: `src/sim/config.ts`
- Create: `src/sim/baccarat.ts`
- Create: `src/sim/highLowDice.ts`
- Modify: `src/sim/engine.ts`
- Create: `tests/sim/baccarat.test.ts`
- Create: `tests/sim/highLowDice.test.ts`
- Modify: `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`

**Interfaces:**
- Produces in `src/sim/types.ts`:
  - `MachineId`: adds `'asteroids' | 'flappy_neon' | 'pac_maze' | 'crossy_lane' | 'missile_command' | 'reaction_rush' | 'dino_runner' | 'memory_matrix' | 'target_gallery' | 'rhythm_beat'` (17 total)
  - `BaccaratBetTarget = 'player' | 'banker' | 'tie'`
  - `BaccaratOutcome = 'player_win' | 'banker_win' | 'tie' | null`
  - `BaccaratState = { phase: 'betting' | 'resolved'; shoe: Card[]; playerHand: Card[]; bankerHand: Card[]; betTarget: BaccaratBetTarget | null; betCents: number; outcome: BaccaratOutcome; payoutCents: number; playerTotal: number; bankerTotal: number }`
  - `DiceBetTarget = 'under_7' | 'over_7' | 'exact_7'`
  - `HighLowDiceState = { phase: 'betting' | 'resolved'; betTarget: DiceBetTarget | null; betCents: number; dice: [number, number] | null; total: number | null; won: boolean | null; payoutCents: number }`
  - `PlayerState` adds `baccarat: BaccaratState` and `highLowDice: HighLowDiceState`
  - `Action` adds:
    - `{ type: 'BACCARAT_BET'; playerId: PlayerId; target: BaccaratBetTarget; betCents: number }`
    - `{ type: 'BACCARAT_RESET'; playerId: PlayerId }`
    - `{ type: 'DICE_ROLL'; playerId: PlayerId; target: DiceBetTarget; betCents: number }`
    - `{ type: 'DICE_RESET'; playerId: PlayerId }`
- Produces in `src/sim/config.ts`:
  - `ALL_MACHINE_IDS` (17 entries), `MACHINES` (all 17 configs, `baseCostCents: 100`)
  - `BACCARAT_CONFIG = { minBetCents: 100, betPresetsCents: [100, 200, 500] as const }`
  - `HIGH_LOW_DICE_CONFIG = { minBetCents: 50, betPresetsCents: [50, 100, 200, 500] as const }`
- Produces in `src/sim/baccarat.ts`:
  - `createInitialBaccaratState(rng?: Rng): BaccaratState`
  - `baccaratHandTotal(hand: readonly Card[]): number`
  - `resolveBaccaratBet(state: GameState, playerId: PlayerId, target: BaccaratBetTarget, betCents: number, rng?: Rng): GameState`
  - `resetBaccaratTable(state: GameState, playerId: PlayerId): GameState`
- Produces in `src/sim/highLowDice.ts`:
  - `createInitialHighLowDiceState(): HighLowDiceState`
  - `resolveHighLowDiceRoll(state: GameState, playerId: PlayerId, target: DiceBetTarget, betCents: number, rng?: Rng): GameState`
  - `resetHighLowDiceTable(state: GameState, playerId: PlayerId): GameState`

- [ ] **Step 1: Write failing tests in `tests/sim/baccarat.test.ts` and `tests/sim/highLowDice.test.ts`**
  - **Review Focus #1 (Baccarat):** test natural 8/9 stand, Player draw on 0–5 / stand on 6–7, Banker third-card tableau (e.g. Banker 3 draws unless Player's 3rd card is 8; Banker 5 draws on 4–7; Banker 6 draws on 6–7; Banker 7 stands), Player win `2×` return, Banker win `1 + 0.95` rounded to nearest `50` cents (`$1.00 → $2.00`, `$2.00 → $4.00`, `$5.00 → $9.50`, `$10.00 → $19.50`), Tie pushes Player/Banker bets (returns `betCents`) and pays `9×` (`8:1` + stake) on Tie bets, rejects bets `< minBetCents` or `> cashCents` or outside `shift`, and never mutates `tickets`/`quota`.
  - **High-Low Dice:** test `under_7` wins on `2..6` (`2×` return), `over_7` wins on `8..12` (`2×` return), `exact_7` wins on `7` (`5×` return = `4:1` + stake), losses return `0`, rejects invalid bets/phase, never mutates `tickets`/`quota`.
  - **Config & Engine:** update `tests/sim/config.test.ts` and `tests/sim/engine.test.ts` to assert `ALL_MACHINE_IDS.length === 17` and `machineSlotAssignment` contains all 17 unique `MachineId`s on `START_RUN` and `NEXT_SHIFT`.
- [ ] **Step 2: Run tests to verify they fail**
  - Run: `npx vitest run tests/sim/baccarat.test.ts tests/sim/highLowDice.test.ts`
  - Expected: FAIL (modules not found).
- [ ] **Step 3: Implement `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/baccarat.ts`, `src/sim/highLowDice.ts`, and `src/sim/engine.ts`**
  - Re-use shoe creation/shuffle helpers (no circular imports; keep `src/sim/` pure).
  - Reset `baccarat` and `highLowDice` cleanly on `NEXT_SHIFT` and `START_RUN` (preserving shoe on `NEXT_SHIFT` or creating fresh shoe on `START_RUN`), and track `gamblingNetCents` in `player.shiftStats`.
- [ ] **Step 4: Run full sim test suite & typecheck**
  - Run: `npx vitest run tests/sim/ && npx tsc --noEmit` (in PowerShell: `npx vitest run tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`)
  - Expected: All sim tests PASS, 0 TS errors.
- [ ] **Step 5: Commit**

```bash
git add src/sim/ tests/sim/
git commit -m "feat(sim): expand to 17 machines and add pure Baccarat and High-Low Dice sims"
```

---

### Task 2: 5 New 1-Life Skill Arcade Minigames — Batch A (Action & Reflex)

**Files:**
- Create: `src/minigames/asteroids.ts`
- Create: `src/minigames/flappyNeon.ts`
- Create: `src/minigames/pacMaze.ts`
- Create: `src/minigames/crossyLane.ts`
- Create: `src/minigames/missileCommand.ts`
- Create: `tests/minigames/v2c2BatchA.test.ts`

**Interfaces:**
- Consumes: `ArcadeFrame` (`src/minigames/arcadeFrame.ts`), `MinigameController` / `MinigameResult` (`src/minigames/types.ts`)
- Produces:
  - `AsteroidsMinigame implements MinigameController` (`constructor(onFinish: (result: MinigameResult) => void)`)
  - `FlappyNeonMinigame implements MinigameController` (`constructor(onFinish: (result: MinigameResult) => void)`)
  - `PacMazeMinigame implements MinigameController` (`constructor(onFinish: (result: MinigameResult) => void)`)
  - `CrossyLaneMinigame implements MinigameController` (`constructor(onFinish: (result: MinigameResult) => void)`)
  - `MissileCommandMinigame implements MinigameController` (`constructor(onFinish: (result: MinigameResult) => void)`)

- [ ] **Step 1: Implement all 5 Batch A games following the exact `ArcadeFrame` contract**
  - Every game waits on `PRESS SPACE TO START` (`phase = 'ready'`), runs with **1 life**, renders crisp retro-neon 60fps Canvas 2D visuals, exposes `getDisplayCanvas()` returning the live game `<canvas>`, cleans up all window listeners on `unmount()`, and targets ~60–140 base tickets per skilled 30–60s run:
    1. **Asteroids:** `A/D` or `Left/Right` rotate, `W/Up` thrust, `Space` fire; large rocks split into medium → small; wave clears grant bonus tickets; 1 ship hit = game over.
    2. **Flappy Neon:** `Space` / `W` / `Up` / click flaps through neon gates; +8 tickets per gate cleared + milestone bonuses; 1 collision = game over.
    3. **Pac-Maze:** `WASD` / Arrows navigate compact 15×13 retro maze; eat dots (+2) and power pellets to chomp 3 patrolling ghosts (+15); clearing all dots resets maze with +30 bonus; 1 non-frightened ghost hit = game over.
    4. **Crossy Lane:** `WASD` / Arrows hop upward across alternating neon highway & river-log lanes; +6 tickets per new highest row; car hit or water fall = game over.
    5. **Missile Command:** Move crosshair with Mouse or `WASD`/Arrows, `Space`/Click fires interceptor blasts from central launcher; destroy incoming warheads (+8 each) before they destroy the 3 arcade bases (all 3 destroyed = game over; surviving waves adds +20).
- [ ] **Step 2: Write unit tests in `tests/minigames/v2c2BatchA.test.ts`**
  - Verify for all 5 classes: starts in ready state (does not end/score before `Space`), `getDisplayCanvas()` returns an `HTMLCanvasElement` while mounted, `Space` starts gameplay, `forceEnd()` returns `{ baseTickets >= 0, completedNaturally: false }`, and `unmount()` cleans up without throwing.
- [ ] **Step 3: Run tests & typecheck**
  - Run: `npx vitest run tests/minigames/v2c2BatchA.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`
  - Expected: All tests PASS, 0 TS errors.
- [ ] **Step 4: Commit**

```bash
git add src/minigames/asteroids.ts src/minigames/flappyNeon.ts src/minigames/pacMaze.ts src/minigames/crossyLane.ts src/minigames/missileCommand.ts tests/minigames/v2c2BatchA.test.ts
git commit -m "feat(minigames): add Asteroids, Flappy Neon, Pac-Maze, Crossy Lane, and Missile Command"
```

---

### Task 3: 5 New 1-Life Skill Arcade Minigames — Batch B (Speed, Pattern & Rhythm)

**Files:**
- Create: `src/minigames/reactionRush.ts`
- Create: `src/minigames/dinoRunner.ts`
- Create: `src/minigames/memoryMatrix.ts`
- Create: `src/minigames/targetGallery.ts`
- Create: `src/minigames/rhythmBeat.ts`
- Create: `tests/minigames/v2c2BatchB.test.ts`

**Interfaces:**
- Consumes: `ArcadeFrame`, `MinigameController`, `MinigameResult`
- Produces:
  - `ReactionRushMinigame implements MinigameController`
  - `DinoRunnerMinigame implements MinigameController`
  - `MemoryMatrixMinigame implements MinigameController`
  - `TargetGalleryMinigame implements MinigameController`
  - `RhythmBeatMinigame implements MinigameController`

- [ ] **Step 1: Implement all 5 Batch B games following the exact `ArcadeFrame` contract**
  - Every game waits on `PRESS SPACE TO START`, defaults to **1 life**, exposes `getDisplayCanvas()`, cleans up listeners on `unmount()`, and targets ~60–140 base tickets per skilled run:
    6. **Reaction Rush:** Oscillating neon cursor across a bar with shrinking target zone; press `Space` inside the zone (+10 base + perfect center +5, speed increases each round); 1 miss = game over.
    7. **Dino Runner:** Side-scrolling runner (`Space`/`W`/`Up` jump, `S`/`Down` duck) over ground spikes and low neon drones with escalating speed; tickets earned per obstacle cleared + survival milestones; 1 hit = game over.
    8. **Memory Matrix:** 3×3 (expanding to 4×4 at round 5) neon tile grid flashes an increasing sequence; click tiles or press `1–9` to repeat; +12 tickets per cleared round; 1 wrong tile = game over.
    9. **Target Gallery:** 35-second neon shooting gallery with moving targets (normal +8, golden bullseye +18) and red bomb decoys (shooting a bomb = instant 1-life game over); aim with Mouse or `WASD`/Arrows + Click/`Space`.
    10. **Rhythm Beat:** 4-lane (`D F J K` or `Left Down Up Right`) falling neon notes; hitting notes inside the hit window awards +4/+6 tickets + streak bonus; missing a note or wrong-lane tap on an empty beat window = 1-life game over (with graceful 45-second song finish bonus).
- [ ] **Step 2: Write unit tests in `tests/minigames/v2c2BatchB.test.ts`**
  - Same lifecycle contract checks as Batch A for all 5 classes (`ready` state before `Space`, `getDisplayCanvas()`, `Space` starts, `forceEnd()`, `unmount()`).
- [ ] **Step 3: Run tests & typecheck**
  - Run: `npx vitest run tests/minigames/v2c2BatchB.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`
  - Expected: All tests PASS, 0 TS errors.
- [ ] **Step 4: Commit**

```bash
git add src/minigames/reactionRush.ts src/minigames/dinoRunner.ts src/minigames/memoryMatrix.ts src/minigames/targetGallery.ts src/minigames/rhythmBeat.ts tests/minigames/v2c2BatchB.test.ts
git commit -m "feat(minigames): add Reaction Rush, Dino Runner, Memory Matrix, Target Gallery, and Rhythm Beat"
```

---

### Task 4: 10 New Cabinet Assets + Physical 3D `BaccaratTable3D` & `DiceTable3D` + Interactables

**Files:**
- Modify: `src/world/assets.ts`
- Create: `src/world/baccaratTable3d.ts`
- Create: `src/world/diceTable3d.ts`
- Modify: `src/world/interactables.ts`
- Create: `tests/world/baccaratAndDice3d.test.ts`

**Interfaces:**
- Consumes: `SeatAnchor` (`src/world/seatedTable.ts`), `BaccaratState`, `HighLowDiceState` (`src/sim/types.ts`)
- Produces in `src/world/assets.ts`:
  - `AssetId` adds `'cabinet_asteroids' | 'cabinet_flappy_neon' | 'cabinet_pac_maze' | 'cabinet_crossy_lane' | 'cabinet_missile_command' | 'cabinet_reaction_rush' | 'cabinet_dino_runner' | 'cabinet_memory_matrix' | 'cabinet_target_gallery' | 'cabinet_rhythm_beat'`
  - Distinct marquee colors, side-art accent trims, and attract-screen canvas art for all 10 new cabinets.
- Produces in `src/world/baccaratTable3d.ts`:
  - `BaccaratTable3D` with `group: THREE.Group`, `seats: SeatAnchor[]` (`baccarat_seat_0..2`), `syncHand(state: BaccaratState): void`, `dispose(): void` — renders Player & Banker 3D cards face-up on green/gold felt with `PLAYER` / `BANKER` / `TIE` zones.
- Produces in `src/world/diceTable3d.ts`:
  - `DiceTable3D` with `group: THREE.Group`, `seats: SeatAnchor[]` (`dice_seat_0..2`), `startRoll(targetDice: [number, number], onComplete?: () => void): void`, `update(dt: number): void`, `isRolling(): boolean`, `reset(): void`, `dispose(): void`
  - **Review Focus #2:** Two 6-sided pip-textured 3D dice tumble and bounce inside the wooden-walled felt dice pit for ~1.1s and deterministically orient their top (`+Y`) face to match `targetDice[0]` and `targetDice[1]` before invoking `onComplete`.
- Produces in `src/world/interactables.ts`:
  - `BaccaratSeatId = 'baccarat_seat_0' | 'baccarat_seat_1' | 'baccarat_seat_2'`
  - `DiceSeatId = 'dice_seat_0' | 'dice_seat_1' | 'dice_seat_2'`
  - `DoorInteractableId` adds `'stall_door_2'`
  - Prompts for all 17 `MachineId`s, Baccarat seats (`[E] Sit at Baccarat`), Dice seats (`[E] Sit at High-Low Dice`), and `stall_door_2`.

- [ ] **Step 1: Write failing tests in `tests/world/baccaratAndDice3d.test.ts`**
  - Verify `BaccaratTable3D` exposes 3 seats (`baccarat_seat_0..2`) and `syncHand()` mounts the expected Player + Banker 3D card meshes and clears them when reset.
  - **Review Focus #2:** Verify `DiceTable3D.startRoll([3, 6], onComplete)` sets `isRolling() === true`, does NOT fire `onComplete` before animation finishes, and once `update(dt)` completes the roll, `isRolling() === false`, `onComplete` fires once, and each die's world `+Y` face normal matches the face for `3` and `6`.
  - Verify `InteractableManager` resolves prompts for `baccarat_seat_0`, `dice_seat_0`, `stall_door_2`, and new `MachineId`s (`asteroids`, `rhythm_beat`).
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/world/baccaratAndDice3d.test.ts`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/world/assets.ts`, `src/world/baccaratTable3d.ts`, `src/world/diceTable3d.ts`, and `src/world/interactables.ts`**
- [ ] **Step 4: Run tests & typecheck**
  - Run: `npx vitest run tests/world/baccaratAndDice3d.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`
  - Expected: PASS, 0 TS errors.
- [ ] **Step 5: Commit**

```bash
git add src/world/assets.ts src/world/baccaratTable3d.ts src/world/diceTable3d.ts src/world/interactables.ts tests/world/baccaratAndDice3d.test.ts
git commit -m "feat(world): add 10 cabinet assets and physical 3D Baccarat and High-Low Dice tables"
```

---

### Task 5: 3× Expanded Multi-Room Mega-Arcade (`62m × 46m × 5.0m`) + 17 Active Cabinet Slots + Expanded Nav Graph & NPCs

**Files:**
- Modify: `src/world/scene.ts`
- Modify: `src/world/npcs.ts`
- Modify: `tests/world/world.test.ts`
- Modify: `tests/world/npcs.test.ts`

**Interfaces:**
- Consumes: `BaccaratTable3D`, `DiceTable3D`, all 17 `ALL_MACHINE_IDS` & `cabinet_*` `AssetId`s
- Produces on `ArcadeWorld`:
  - `ROOM_WIDTH = 62`, `ROOM_DEPTH = 46`, `ROOM_HEIGHT = 5.0` (`2,852 m²`, `3.05×` V2C-1's `936 m²`)
  - `17` playable `CABINET_SLOTS` in the Central Retro Arcade Hall (North & South Concourses) wired to `applyMachineSlotAssignment(assignment: readonly MachineId[]): Promise<boolean>`
  - `getBaccaratTable(): BaccaratTable3D`, `getDiceTable(): DiceTable3D`, `getBaccaratSeatAnchor(id: BaccaratSeatId): SeatAnchor | null`, `getDiceSeatAnchor(id: DiceSeatId): SeatAnchor | null`
  - `update()` advances `diceTable.update(dt)` alongside `rouletteTable.update(dt)`
  - `createArcadeNavigationGraph()` covering all rooms/corridors of the `62m × 46m` mega-arcade (Lobby, North/South Arcade Concourses, South Lounge, West Corridor, Restroom vestibule, Token Tap Bar, East Corridor archway, Grand Lucky Lounge)
- Produces in `src/world/npcs.ts`:
  - `DEFAULT_NPC_COUNT = 10` (up from 6) so the 3× larger mega-arcade feels lively without crowding.

- [ ] **Step 1: Redesign `ArcadeWorld` in `src/world/scene.ts` to `62m × 46m × 5.0m`**
  - Keep floor collider top at `y = -0.05` (zero Rapier jitter).
  - Zones:
    1. **North Grand Lobby** (`x ∈ [-15, 15], z ∈ [-23, -13]`): Manager Desk, Prize Counter, Overhead Quota Board, waiting benches, neon entrance archway.
    2. **Central Retro Arcade Hall** (`x ∈ [-15, 13], z ∈ [-13, 15]`): 4 staggered neon-lit cabinet islands + wall alcoves housing all **17 playable cabinet slots** + 4 decorative Out-of-Order cabinets, neon pillars, benches, vending machines, trash bins.
    3. **South Arcade Lounge** (`x ∈ [-15, 13], z ∈ [15, 23]`): Lounge seating booths, prize trophy cases, vending machines.
    4. **West Corridor & Separate Enclosed Restroom** (`x ∈ [-31, -15], z ∈ [-23, 2]`): Dedicated West hallway with flush `RESTROOMS` sign & interactive door (`restroom_door`) opening into tiled restroom (`x ∈ [-31, -21], z ∈ [-18, -4]`) with vanity/sinks/mirror and 3 walk-in stalls (`stall_door_0..2`).
    5. **South-West Wing — The Token Tap (Expanded Sit-Down Bar)** (`x ∈ [-31, -15], z ∈ [2, 23]`): Wide archway from West Corridor, long wooden bar counter with `>= 1.2m` clear center walk-up gap between barstools, Bartender NPC well inside `3.0m` interaction range, neon menu board, back-bar bottles, and 3 cozy sit-down booth tables.
    6. **East Corridor → Grand Lucky Lounge** (`x ∈ [13, 31], z ∈ [-23, 23]`): Sole velvet-trimmed archway crossing at `x ∈ [13, 17], z ∈ [-3, 3]`, opening into expanded casino hall (`x ∈ [17, 31], z ∈ [-23, 23]`) housing Blackjack (3 seats), 6-seat Roulette, Baccarat (3 seats), High-Low Dice (3 seats), 3 Slot Machines, and Frank's VIP Loan Booth.
  - Register every wall, divider, pillar, counter, booth, and casino table base as both Rapier static collider and raycast occluder.
  - Update `CABINET_ASSET_BY_MACHINE` to map all 17 `MachineId`s to their distinct `cabinet_*` `AssetId`.
- [ ] **Step 2: Update `createArcadeNavigationGraph()` and `NpcManager` (`DEFAULT_NPC_COUNT = 10`)**
  - **Review Focus #3 & #4:** Update `tests/world/world.test.ts` and `tests/world/npcs.test.ts` to verify:
    - Building dimensions are `62 × 46` (`>= 2,700 m²`, ~3× previous `936 m²`).
    - All nav graph edges are symmetric, connected from Lobby node `0`, clear of every wall/island/pillar/bar/casino-table AABB, and the East Corridor archway is the sole crossing into `x >= 17`.
    - `TOKEN_TAP_BAR_LAYOUT` keeps `>= 1.0m` center walk-up gap and bartender distance `< 2.2m`.
    - `applyMachineSlotAssignment` swaps all 17 unique `MachineId`s cleanly.
- [ ] **Step 3: Run world & NPC test suites + typecheck**
  - Run: `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`
  - Expected: All world/NPC tests PASS, 0 TS errors.
- [ ] **Step 4: Commit**

```bash
git add src/world/scene.ts src/world/npcs.ts tests/world/world.test.ts tests/world/npcs.test.ts
git commit -m "feat(world): expand arcade to 3x mega-arcade (62x46m) with 17 cabinet slots, Baccarat, and Dice"
```

---

### Task 6: Seated Casino Views — `BaccaratView` & `DiceView` + CSS

**Files:**
- Create: `src/minigames/baccaratView.ts`
- Create: `src/minigames/diceView.ts`
- Modify: `src/style.css`
- Create: `tests/ui/baccaratAndDiceViews.test.ts`

**Interfaces:**
- Consumes: `BaccaratState`, `BaccaratBetTarget`, `HighLowDiceState`, `DiceBetTarget`, `BACCARAT_CONFIG`, `HIGH_LOW_DICE_CONFIG`
- Produces:
  - `BaccaratView` — compact bottom-docked safe-DOM seated overlay (leaves top ~70% viewport clear for physical 3D cards on felt): choose target (`Player 1:1`, `Banker 0.95:1`, `Tie 8:1`), choose Cash chip (`$1 / $2 / $5`), click `Deal`, view Player vs Banker totals & Cash payout banner, click `New Hand` or `Stand Up (Esc)`.
  - `DiceView` — compact bottom-docked safe-DOM seated overlay (leaves top ~70% viewport clear for tumbling 3D dice): choose target (`Under 7 (1:1)`, `Over 7 (1:1)`, `Exact 7 (4:1)`), choose Cash chip (`$0.50 / $1 / $2 / $5`), click `Roll Dice`, shows `Rolling...` while `isRolling` is true (**Review Focus #2**: never reveals outcome/total while `isRolling === true`), reveals `[d1] + [d2] = total` and payout once dice settle, click `Roll Again` or `Stand Up (Esc)`.

- [ ] **Step 1: Write failing tests in `tests/ui/baccaratAndDiceViews.test.ts`**
  - Verify `BaccaratView` renders Player/Banker/Tie target buttons, chip presets, disables unaffordable bets, dispatches `onBet(target, betCents)` / `onReset()` / `onExit()`, and uses zero `innerHTML`.
  - **Review Focus #2:** Verify `DiceView` hides the outcome banner and rolled numbers while `rolling === true` and displays the exact total and payout once `rolling === false`.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/ui/baccaratAndDiceViews.test.ts`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/minigames/baccaratView.ts`, `src/minigames/diceView.ts`, and bottom-docked styles in `src/style.css`**
- [ ] **Step 4: Run UI tests & typecheck**
  - Run: `npx vitest run tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`
  - Expected: All UI tests PASS, 0 TS errors.
- [ ] **Step 5: Commit**

```bash
git add src/minigames/baccaratView.ts src/minigames/diceView.ts src/style.css tests/ui/baccaratAndDiceViews.test.ts
git commit -m "feat(ui): add seated BaccaratView and High-Low DiceView overlays"
```

---

### Task 7: Main Loop Wiring — All 17 Arcade Minigames, Seated 3D Baccarat & High-Low Dice, Esc/Pointer-Lock & Audio

**Files:**
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: all 10 new `MinigameController` classes, `BaccaratView`, `DiceView`, `ArcadeWorld.getBaccaratTable()`, `ArcadeWorld.getDiceTable()`, `ArcadeWorld.getBaccaratSeatAnchor()`, `ArcadeWorld.getDiceSeatAnchor()`, `BACCARAT_BET`, `BACCARAT_RESET`, `DICE_ROLL`, `DICE_RESET`, `stall_door_2`

- [ ] **Step 1: Wire all 17 arcade games and 2 new physical 3D casino tables in `src/main.ts`**
  - Add `'baccarat'` and `'high_low_dice'` to `AppMode`.
  - Extend `createMinigame(machineId, onFinish)` factory to instantiate all 17 `MachineId`s (all 10 new games + 7 existing).
  - Add `KeyE` handling for `baccarat_seat_0..2` (sit via `world.sitAtSeat(anchor)`, set mode `'baccarat'` before `exitPointerLock()`, mount `BaccaratView`, sync 3D table `baccaratTable.syncHand(player.baccarat)`).
  - Add `KeyE` handling for `dice_seat_0..2` (sit via `world.sitAtSeat(anchor)`, set mode `'high_low_dice'` before `exitPointerLock()`, mount `DiceView`; on `DICE_ROLL`, trigger `diceTable.startRoll(rolledDice, onSettled)` with `rolling = true` so outcome/SFX reveal only when dice finish tumbling!).
  - **Review Focus #5:** Pressing `Esc` in `'baccarat'` or `'high_low_dice'` stands up cleanly (`requestLock = false`, never opens Pause); `handleShiftEnded`, `handleRestartRun`, and pre-expiry `tick()` cleanly exit `'baccarat'` and `'high_low_dice'` (standing up camera, unmounting views, resetting dice table).
  - Ensure `stall_door_2` toggles via `world.toggleDoor('stall_door_2')` just like `stall_door_0..1`.
- [ ] **Step 2: Run full verification suite**
  - Run: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }`
  - Expected: All tests PASS (0 failures), zero TypeScript errors, clean Vite production build.
- [ ] **Step 3: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire V2C-2 17 arcade games and physical 3D Baccarat and High-Low Dice tables"
```
