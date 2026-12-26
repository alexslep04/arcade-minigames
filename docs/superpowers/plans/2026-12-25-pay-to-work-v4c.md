# Pay to Work V4C — New Games Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add four cabinet games (Skee-Roll, Hoop Shot, Neon Drift, Wire Runner) that follow the existing minigame contract, and fill the 48 cabinet slots with 24 games × 2 cabinets, retiring the "extra" third copies without moving any later seeded roll.

**Architecture:**
- **One task per game** (Tasks 1–4). Each game lives in `src/minigames/<game>.ts` in the house shape: pure exported state functions (`create…State`, `step…`, scoring) that the tests drive, plus an `ArcadeMinigame` class on `ArcadeFrame`. Each task also adds the game's payout config to `src/sim/config.ts` and its attract-screen cabinet (`AssetId` + screen texture + `instantiate` case) to `src/world/assets.ts`. A game is fully testable before it is registered.
- **Task 1 also adds a shared contract suite**, `tests/minigames/cabinetContract.ts`, which every new game runs: start screen, `hasStarted()`, start sound, Esc before and after the start, `forceEnd`, collect after game over, unmount.
- **Registration last** (Task 5): `MachineId`, `ALL_MACHINE_IDS`, `MACHINES`, factories, asset map, report titles, score profiles, `EXTRA_CABINET_SLOTS = 0`. The slot shuffle keeps its draw count with discarded draws, so every roll after it keeps its position.
- **Tickets** flow only through `MinigameResult.baseTickets` → `arcadeExitAction` / `arcadeTimeUpAction` → `RECORD_ARCADE_RESULT`, like every existing game. V4B's Lucky Lime, Liquid Luck, boosts, Ticket Printer and Double Trouble therefore apply to the new games with no game-side code.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Web Audio (existing `SoundManager` methods only).

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, section **V4C**, plus §4–§7 where they touch games. Lines the spec marks *(controller call)* are carried as written. Values this plan had to choose are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4c`, stacked on `2026-12-25-pay-to-work-v4b`. Plan written at 6b371b2.

**Depends on V4A (pinned contract):** V4A appends cabinet slots 46 and 47 to the machine-slot list in `src/world/scene.ts` and raises `EXTRA_CABINET_SLOTS` from 6 to 8, so at this slice's base `TOTAL_ARCADE_CABINET_SLOTS` is 48 with 20 games, and every "46" in the tests named below already reads 48. Nothing from V4B is used except the shared ticket path.

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected. The game files in `src/minigames/` may use `Math.random` only as a default argument to an injected `rng`, as `stepWhackAMole` does.
- **Seeded runs keep their values.** This slice adds no new roll. Removing the extra cabinets would cut `createShuffledMachineSlotAssignment` from 55 draws (8 extra picks + 47 shuffle swaps at the base) to 47, shifting every roll after it (daily challenge, baccarat shoe, jobs, economy, scavenge, fence, purses). Task 5 keeps the count by discarding `RETIRED_EXTRA_CABINET_DRAWS = 8` draws where the extra picks were. These tests pin it:
  - Task 5's `the slot assignment draws exactly 55 values` (`tests/sim/engine.test.ts`).
  - `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`. Task 5 re-records only `slots`, `dailyChallenge` and the cabinet records (derived from the slots, no rng). `jobs`, `broken`, `nextBreakdownAtSeconds`, coin boxes, hoppers and boosts must stay exactly as the base has them.
  - The jobs test `draws exactly two values per job` is untouched; no job changes.
- **DOM:** zero `innerHTML`. Game overlays use `ArcadeFrame` and canvas only. Esc reaches a game only through `handleEscape()` from `main.ts`, so it never opens Pause. World prompts are unchanged and still go through `formatPrompt`.
- **Tests:** deterministic, under `tests/**`, with no unmocked `Math.random` (the minigame tests mock it to 0.5 as `arcadeStart.test.ts` does, or pass a seeded rng).
- **The minigame contract** (spec V4C), for every new game:
  - It opens on a start screen and `hasStarted()` is false. Only a fresh Space keydown starts it, and that press does nothing else (no roll, shot, drift or steer).
  - Frames on the start screen are silent. The start plays `playRoundStart` once.
  - Leaving before the start costs nothing (`CANCEL_MACHINE_ENTRY` via `hasStarted()`, already in `main.ts`).
  - Esc after the start, before the natural end, forfeits: `{ baseTickets: 0, completedNaturally: false }`.
  - After the natural end, Space, Enter or Esc collects `{ baseTickets: earned, completedNaturally: true }` once.
  - `forceEnd()` returns `{ baseTickets: earned so far, completedNaturally: true }` and never calls `onComplete`.
  - `update(dt)` ignores non-finite or non-positive `dt` and clamps to 0.25 s.
  - It has sounds at start, hit, miss and end, using existing `SoundManager` methods only *(plan call: no new sound method)*. An end sound replaces, never joins, a miss sound in the same frame (V3C2 rule).
  - Out-of-order screens come from the shared V3C2 card (`setCabinetScreenOutOfOrder`). Records, house records and record plates come from `MACHINE_SCORE_PROFILES` and the existing plates. Each game has its own attract screen.
- **Lifecycle and GPU:** attract screens redraw at most 20 times a second through `registerCabinetScreenUpdater`, as every existing cabinet does, and use `getScreenContext` (`willReadFrequently`). Overlays remove every window and canvas listener on `unmount`. The timer-expiry and shift-end paths in `main.ts` already call `forceEnd` and `hasStarted`; nothing new is needed there.
- **Scope:** no V2B online multiplayer. No change to any existing game's payout. Nothing from V4D–V4F. Lucky Lime is V4B's; this slice does not touch it.
- **Browser tests (user's hard rule):** agents do not run a browser or start or stop a server unless the user says so for that run. With the go-ahead, only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`. Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads. `node .superpowers/sdd/check-browser-scripts.cjs` must pass first. Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

| Item | Value | Task |
|---|---|---|
| Ids, names, cost | `skee_roll` `Skee-Roll`, `hoop_shot` `Hoop Shot`, `neon_drift` `Neon Drift`, `wire_runner` `Wire Runner`; appended to `ALL_MACHINE_IDS` in that order; `baseCostCents: 100` | 5 |
| Slots | 24 games × `CABINETS_PER_MACHINE` 2 = 48; `EXTRA_CABINET_SLOTS = 0` *(controller call)* | 5 |
| Draw count | `RETIRED_EXTRA_CABINET_DRAWS = 8` discarded draws before the shuffle; 55 draws in all | 5 |
| Score profiles | `skee_roll { houseRecord: 40, skilledRun: 70 }`, `neon_drift { houseRecord: 50, skilledRun: 90 }`; `hoop_shot`, `wire_runner` keep `{ 60, 120 }` *(plan call)* | 5 |
| Challenge targets | Skee-Roll 60, Neon Drift 75, Hoop Shot 90, Wire Runner 90 (`challengeTargetFor`) | 5 |
| Skee-Roll payout | 9 balls; rings 50/30/20/10 by distance, two 100 pockets, else 0; tickets = score ÷ 10 (spec); best run 90 | 1 |
| Skee-Roll geometry *(plan call)* | 480×480; target centre (240, 150); ring radii 50 ≤ 20, 30 ≤ 40, 20 ≤ 62, 10 ≤ 86 px; pockets at (170, 64) and (310, 64), radius 12; aim x ∈ [130, 350] at 160 px/s; power is a 1.2 s triangle wave; landing y = 290 − 250 × power; roll 0.8 s | 1 |
| Hoop Shot payout | 45 s; 3 per basket; +5 on every 5th basket of a streak; the hoop slides after 10 baskets (spec) | 2 |
| Hoop Shot tuning *(plan call)* | power is a 1.4 s triangle wave, reset per ball; landing x = 220 + 200 × power; hoop home x 360; basket when \|landing − hoop\| ≤ 16 px at arrival; flight 0.9 s; slide 360 + 60·sin(2πt / 3 s); a ball in the air at the buzzer still counts | 2 |
| Neon Drift payout | 3 laps; 20 per lap; +2 per clean drift (spec); a clean drift pays once per corner per lap *(plan call)*; best run 108 | 3 |
| Neon Drift tuning *(plan call)* | 60 s race clock; crash: 1.5 s stall, respawn at the last checkpoint, clock running, then 1 s without collisions; 8-waypoint track, half-width 34 px; max speed 140 px/s; 6 cones; 2 traffic cars at 70 px/s | 3 |
| Wire Runner payout | 15 per level cleared (spec); one touch ends the run (spec); `maxLevels: 10` *(plan call)*, best run 150 | 4 |
| Wire Runner tuning *(plan call)* | level length 1800 px, points every 120 px, y ∈ [90, 390], step ≤ 90 px; speed `min(330, 150 + 20(n−1))` px/s; half-width `max(22, 46 − 3(n−1))` px; spark radius 5 px; steer `0.9 × speed + 60` px/s; 1 s intro between levels | 4 |
| Report titles *(plan call)* | `Lane Legend`, `Free Throw Ace`, `Drift King`, `Steady Hand` | 5 |

## Review Focus

1. **The starting Space press.** Space starts every game and is also Skee-Roll's roll, Hoop Shot's shot and Neon Drift's drift. The press that starts a game must do only that. A Space still held from the start must not start a drift until it is released and pressed again (Task 1 contract `only a fresh Space starts the game, and that press does nothing else`; Task 3 `a Space held from the start is not a drift`).
2. **A long frame.** A tab switch or hitch hands the game `dt` up to 0.25 s. At 330 px/s the spark moves 82 px, and the car 35 px, which is more than a cone. Collisions must not tunnel (Task 3 `a 0.25 s frame cannot pass through a cone`; Task 4 `a 0.25 s step still detects a touch inside it`).
3. **Gaming the lap count.** Reversing over the line, or crashing and respawning, must never count a lap or skip a checkpoint (Task 3 `driving backward over the line counts no lap` and `a respawn keeps the checkpoint`).
4. **Every Wire Runner level can be cleared.** The circuit is random, so a steep step at a narrow level 10 must still be followable at the steer speed (Task 4 `a steering bot clears all ten levels on twenty seeds`).
5. **A new game's records.** NPC sessions set cabinet records. Skee-Roll can never score more than 90, so an NPC record must never pass a game's best possible run, or the plate shows a record no one can beat and the daily challenge cannot be won (Task 5 `NPC scores and challenge targets stay under each new game's best run`).

Also pinned by tests: the buzzer-beater rule (Task 2), a drift that ends in a crash pays nothing (Task 3), and the draw count (Task 5).

---

### Task 1: Skee-Roll and the shared contract suite

**Files:**
- Create: `src/minigames/skeeRoll.ts`, `tests/minigames/cabinetContract.ts`, `tests/minigames/skeeRoll.test.ts`
- Modify: `src/sim/config.ts` (`SKEE_ROLL_CONFIG`), `src/world/assets.ts` (`AssetId`, `createSkeeRollScreenTexture`, `instantiate` case), `tests/minigames/sfxHarness.ts` (export `MountEnv`)
- Test: `tests/minigames/skeeRoll.test.ts`, `tests/world/cabinetScreens.test.ts`

**Interfaces — Produces:**
- `tests/minigames/sfxHarness.ts`: `export type MountEnv = ReturnType<typeof mountEnv>`
- `tests/minigames/cabinetContract.ts`:
  - `export type CabinetCtor = new (sound: SoundManager, onComplete: (r: MinigameResult) => void) => ArcadeMinigame`
  - `export interface ContractHooks { earn(game: ArcadeMinigame, env: MountEnv): number; finish(game: ArcadeMinigame, env: MountEnv): number }`. `earn` drives a started game until it has earned some tickets and is still running, and returns them. `finish` drives a started game to its natural end and returns its total.
  - `export function describeCabinetContract(name: string, Game: CabinetCtor, hooks: ContractHooks): void`
- `src/sim/config.ts`: `SKEE_ROLL_CONFIG = { balls: 9, ticketDivisor: 10, pocketScore: 100 } as const`
- `src/minigames/skeeRoll.ts`:
  - `type SkeePoints = 0 | 10 | 20 | 30 | 50 | 100`
  - `interface SkeeRollState { ballsLeft: number; score: number; aimX: number; meterTime: number; rolling: { x: number; y: number; elapsed: number } | null; lastPoints: SkeePoints | null; gameOver: boolean }`
  - `createSkeeRollState(): SkeeRollState`: 9 balls, aim 240, meter 0
  - `skeePower(meterTime: number): number`: triangle wave, 0 → 1 → 0 over `SKEE_POWER_PERIOD_SECONDS = 1.2`
  - `skeeLanding(aimX: number, power: number): { x: number; y: number }`: `{ x: aimX, y: 290 − 250 × power }`
  - `scoreSkeeRoll(x: number, y: number): SkeePoints`: a pocket (within 12 px of (170, 64) or (310, 64)) scores 100; else by distance from (240, 150): ≤ 20 → 50, ≤ 40 → 30, ≤ 62 → 20, ≤ 86 → 10; else 0
  - `releaseSkeeBall(state: SkeeRollState): boolean`: false while rolling or over; otherwise starts a roll at `skeeLanding(aimX, skeePower(meterTime))`
  - `stepSkeeRoll(state: SkeeRollState, dt: number, aimDir: -1 | 0 | 1): { landed: SkeePoints | null; finished: boolean }`: moves the aim (clamped to [130, 350]) and the meter while no ball rolls. It lands a roll after `SKEE_ROLL_SECONDS = 0.8`, adds its points, decrements `ballsLeft` and resets `meterTime` to 0. `finished` is true on the ninth landing.
  - `skeeTickets(score: number): number`: `Math.floor(score / SKEE_ROLL_CONFIG.ticketDivisor)`
  - `class SkeeRollMinigame implements ArcadeMinigame`, with the constructor `(sound: SoundManager, onComplete: (result: MinigameResult) => void)`
- `AssetId` gains `'cabinet_skee_roll'`

Frame and copy *(plan call)*:
- Title `SKEE-ROLL // LANE-77`, accent `#f59e0b`, primary stat `BALL` (`1/9` … `9/9`), canvas 480×480.
- Footer: `SPACE TO START & ROLL  •  A/D OR ARROWS TO AIM  •  SCORE ÷ 10 = TICKETS  •  ESC TO FORFEIT`.
- Start banner `PRESS SPACE TO START`, subtitle `AIM WITH A/D, SPACE STOPS THE POWER METER\n9 BALLS  •  RINGS 10–100  •  SCORE ÷ 10 = TICKETS`.
- Game over `ALL BALLS ROLLED`, detail `SCORE: ${score}  •  +${tickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`.
- Cabinet: marquee `SKEE-ROLL`, accents `0xf59e0b` / `0x22d3ee`, body `0x1f1408`. The attract screen draws `SKEE-ROLL`, the rings and a ball rolling up the lane, and blinks `INSERT COIN`, at 256×192 and 20 Hz like `createCentipedeZapScreenTexture`.

Sounds: the start plays `playRoundStart`. A landing of 100 plays `playBullseye`; 10–50 plays `playPoint`; 0 plays `playMiss`. The ninth landing plays `playWin` only. A release plays nothing.

- [ ] **Step 1: Write the shared contract suite** in `tests/minigames/cabinetContract.ts`. `describeCabinetContract` wraps a `describe(`${name} cabinet contract`)` with `Math.random` mocked to 0.5 and every mounted game unmounted after each test:

```ts
it('getDisplayCanvas is null before mount and a 480×480 canvas after', () => {});
it('opens on a silent start screen; letters, Enter and arrows do not start it', () => {
  // update(1/60) ×2, press 'a', 'd', 'ArrowLeft', 'ArrowUp', 'Enter': hasStarted() false, no sound called
});
it('only a fresh Space starts the game, and that press does nothing else', () => {
  // press ' ': hasStarted() true; called(sound) is exactly ['playRoundStart']; update(1/60): still only that
});
it('Esc on the start screen forfeits 0 without starting', () => {
  // handleEscape(): onComplete once with { baseTickets: 0, completedNaturally: false }; hasStarted() false
});
it('Esc after the start forfeits every ticket earned', () => {
  // start; hooks.earn(...) > 0; handleEscape(): { baseTickets: 0, completedNaturally: false }
});
it('forceEnd returns tickets earned so far as a finished play and calls nothing', () => {
  // start; n = hooks.earn(...); forceEnd() toEqual { baseTickets: n, completedNaturally: true }; onComplete not called; handleEscape() afterwards does nothing
});
it('after the natural end, Space, Enter or Esc collects once', () => {
  // it.each over ' ', 'Enter', Esc: start; n = hooks.finish(...); collect; onComplete once with { baseTickets: n, completedNaturally: true }; a second press adds nothing
});
it('ignores a bad dt and does nothing after unmount', () => {
  // update(NaN), update(-1), update(0) change nothing; unmount(); press ' ' and update(1): no sound, no onComplete
});
```

- [ ] **Step 2: Write the failing Skee-Roll tests** in `tests/minigames/skeeRoll.test.ts`:

```ts
it('scores the rings by distance and the two 100 pockets', () => {
  // (240,150)→50; (270,150)→30; (240,205)→20; (320,150)→10; (170,64)→100; (310,64)→100; (240,40)→0; (240,260)→0
});
it('power is a 1.2 s triangle wave', () => { /* skeePower(0)=0, (0.3)=0.5, (0.6)=1, (0.9)=0.5, (1.2)=0 */ });
it('power maps to distance up the lane', () => { /* skeeLanding(240, 0.56).y ≈ 150; skeeLanding(240, 1).y = 40 */ });
it('the aim stays within [130, 350]', () => { /* 5 s of aimDir -1 → 130; of +1 → 350 */ });
it('a release while a ball is rolling is ignored', () => {});
it('nine balls, then the game ends with score ÷ 10 tickets', () => {
  // release at the 50-ring power 9 times: score 450, skeeTickets 45, gameOver, finished on the 9th landing only
});
it('SKEE_ROLL_CONFIG is { balls: 9, ticketDivisor: 10, pocketScore: 100 }', () => {});
it.each([[100, 'playBullseye'], [50, 'playPoint'], [10, 'playPoint'], [0, 'playMiss']])(
  'a landing of %i plays %s', () => {});
it('the ninth landing plays playWin only, even in the gutter', () => {});
describeCabinetContract('Skee-Roll', SkeeRollMinigame, { earn: /* one roll into the 50 ring → 5 */, finish: /* nine rolls */ });
```

In `tests/world/cabinetScreens.test.ts`, add a `describe('V4C attract screens')` with `it.each(['cabinet_skee_roll'])`, to which Tasks 2–4 add their ids:

```ts
it.each(V4C_CABINETS)('%s has a live attract screen that redraws at most 20 times a second', async (id) => {
  // instantiate: a mesh with userData.isLiveScreen; the screen canvas used willReadFrequently;
  // 30 × updateCabinetScreens(1/60): between 1 and 10 redraws of that canvas
});
it.each(V4C_CABINETS)('%s shows the shared OUT OF ORDER card and stops redrawing when broken', async (id) => {});
```

- [ ] **Step 3: Run** `npx vitest run tests/minigames/skeeRoll.test.ts tests/world/cabinetScreens.test.ts`. Expect FAIL (module not found).
- [ ] **Step 4: Implement** to the Interfaces block, on the `StackAttackMinigame` pattern: `started`, `finished`, a window `keydown` and `keyup` listener for held aim keys, `[ESC] COLLECT` once the game is over, and `update` stepping only after the start. The roll animates the ball from the lane foot to its landing point over 0.8 s.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 6: Commit** `feat(minigames): V4C Skee-Roll and the shared cabinet contract suite`.

---

### Task 2: Hoop Shot

**Files:**
- Create: `src/minigames/hoopShot.ts`, `tests/minigames/hoopShot.test.ts`
- Modify: `src/sim/config.ts` (`HOOP_SHOT_CONFIG`), `src/world/assets.ts` (`'cabinet_hoop_shot'`, `createHoopShotScreenTexture`, `instantiate` case)
- Test: `tests/minigames/hoopShot.test.ts`, `tests/world/cabinetScreens.test.ts` (add `'cabinet_hoop_shot'` to `V4C_CABINETS`)

**Interfaces:**
- **Consumes:** `describeCabinetContract`, `ContractHooks`, `MountEnv` (Task 1).
- **Produces:**
  - `HOOP_SHOT_CONFIG = { durationSeconds: 45, ticketsPerBasket: 3, streakLength: 5, streakBonus: 5, slideAfterBaskets: 10 } as const`
  - `interface HoopShotState { timeRemaining: number; meterTime: number; ball: { landingX: number; elapsed: number } | null; baskets: number; streak: number; slideTime: number | null; baseTickets: number; gameOver: boolean }`
  - `createHoopShotState(): HoopShotState`: 45 s, no ball, `slideTime` null
  - `hoopPower(meterTime: number): number`: triangle wave over `HOOP_POWER_PERIOD_SECONDS = 1.4`
  - `hoopX(slideTime: number | null): number`: 360 while null; otherwise `360 + 60 × sin(2π × slideTime / 3)`
  - `shootHoop(state: HoopShotState): boolean`: false with a ball in the air, the clock at 0, or game over; otherwise the ball's `landingX = 220 + 200 × hoopPower(meterTime)`
  - `stepHoopShot(state: HoopShotState, dt: number): { result: 'basket' | 'miss' | null; bonus: number; slideStarted: boolean; finished: boolean }`:
    - It runs the clock (not below 0) and, with no ball in the air, the meter.
    - After `HOOP_FLIGHT_SECONDS = 0.9` it resolves the ball against `hoopX(slideTime)` at that moment: a basket when within `RIM_TOLERANCE_PX = 16`.
    - A basket adds 3, plus 5 when the streak reaches a multiple of 5. A miss resets the streak.
    - The 10th basket sets `slideTime = 0` (`slideStarted`); `slideTime` then advances with the clock.
    - `meterTime` resets to 0 when a ball resolves.
    - `finished` is true once the clock is at 0 and no ball is in the air. A ball in the air at the buzzer resolves first and counts *(plan call)*.
  - `class HoopShotMinigame implements ArcadeMinigame`
  - `AssetId` gains `'cabinet_hoop_shot'`

Frame and copy *(plan call)*:
- Title `HOOP SHOT // COURT-45`, accent `#fb923c`, primary stat `TIME` (whole seconds), canvas 480×480. Side view: shooter at x 60, hoop and backboard at the right, the power meter at the left edge.
- Footer: `SPACE TO START & SHOOT  •  +${ticketsPerBasket} PER BASKET  •  +${streakBonus} EVERY ${streakLength} IN A ROW  •  ESC TO FORFEIT`, built from the config.
- Hint: `STREAK ${streak}  •  BASKETS ${baskets}`, plus `  •  HOOP MOVING` once sliding.
- Start banner `PRESS SPACE TO START`, subtitle `SPACE STOPS THE POWER METER\n45 SECONDS  •  THE HOOP MOVES AFTER 10 BASKETS`.
- Game over `TIME!`, detail `BASKETS: ${baskets}  •  +${baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`.
- Cabinet: marquee `HOOP SHOT`, accents `0xfb923c` / `0xf8fafc`, body `0x2a1306`; the attract screen shows a ball arcing into a hoop.

Sounds: the start plays `playRoundStart`. A basket plays `playPoint`, or `playBullseye` when it earns the streak bonus. The basket that starts the slide also plays `playPowerUp`. A miss plays `playMiss`. The buzzer plays `playWin`; when the last ball missed in the same frame, `playWin` plays alone.

- [ ] **Step 1: Write the failing tests** in `tests/minigames/hoopShot.test.ts`:

```ts
it('HOOP_SHOT_CONFIG is { 45, 3, 5, 5, 10 }', () => {});
it('pays 3 a basket and +5 on every fifth in a row', () => {
  // 5 baskets → 20; 10 baskets → 40; 4 baskets, a miss, 5 baskets → 12 + 20 = 32
});
it('a miss resets the streak', () => {});
it('a basket is judged against the hoop where it is when the ball arrives', () => {
  // slideTime 0 at release; landingX = 360 + 60·sin(2π·0.9/3) ± 10 → basket; landingX 360 → miss
});
it('the hoop stands still until the 10th basket, then slides ±60 px every 3 s', () => {
  // slideStarted true on the 10th basket only; hoopX(0.75) = 420; hoopX(2.25) = 300
});
it('Space during a flight is ignored, and the meter restarts at each new ball', () => {});
it('the clock runs 45 s; a ball in the air at the buzzer still counts', () => {
  // shoot at 0.5 s left with a basket power: finished only after it resolves; baseTickets includes it; no shot after 0
});
it.each([['basket', 'playPoint'], ['fifth in a row', 'playBullseye'], ['miss', 'playMiss']])('a %s plays %s', () => {});
it('the tenth basket also plays playPowerUp', () => {});
it('the buzzer plays playWin once, alone when the last ball missed', () => {});
describeCabinetContract('Hoop Shot', HoopShotMinigame, { earn: /* one basket → 3 */, finish: /* run the clock out */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/minigames/hoopShot.test.ts tests/world/cabinetScreens.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. The ball's drawn arc is a parabola from the hand to `landingX` at rim height, over 0.9 s.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(minigames): V4C Hoop Shot`.

---

### Task 3: Neon Drift

**Files:**
- Create: `src/minigames/neonDrift.ts`, `tests/minigames/neonDrift.test.ts`
- Modify: `src/sim/config.ts` (`NEON_DRIFT_CONFIG`), `src/world/assets.ts` (`'cabinet_neon_drift'`, `createNeonDriftScreenTexture`, `instantiate` case)
- Test: `tests/minigames/neonDrift.test.ts`, `tests/world/cabinetScreens.test.ts` (add `'cabinet_neon_drift'`)

**Interfaces:**
- **Consumes:** `describeCabinetContract` (Task 1).
- **Produces:**
  - `NEON_DRIFT_CONFIG = { laps: 3, ticketsPerLap: 20, ticketsPerCleanDrift: 2, timeLimitSeconds: 60, crashStallSeconds: 1.5 } as const`
  - `NEON_DRIFT_TRACK: readonly { x: number; y: number }[]`: the clockwise centreline waypoints, in order:
    - W0 (100, 80), W1 (380, 80), W2 (410, 180), W3 (300, 240)
    - W4 (410, 310), W5 (380, 400), W6 (100, 400), W7 (70, 240)
    - The track closes back to W0. Each waypoint is a checkpoint and a corner.
  - Constants:
    - track and car: `TRACK_HALF_WIDTH_PX = 34`, `CAR_RADIUS_PX = 7`, `CAR_MAX_SPEED_PX_S = 140`
    - cones: `CONE_RADIUS_PX = 6`
    - zones: `CHECKPOINT_RADIUS_PX = 50`, `CORNER_ZONE_RADIUS_PX = 70`
    - drifting: `CLEAN_DRIFT_MIN_SECONDS = 0.4`, `DRIFT_MIN_SPEED_RATIO = 0.5`
    - respawn and physics: `RESPAWN_GRACE_SECONDS = 1`, `PHYSICS_STEP_SECONDS = 1 / 120`
  - `trackPointAt(segment: number, t: number, offset: number): { x: number; y: number }`: the point a fraction `t` along segment `segment` (W[i] → W[i+1 mod 8]), moved `offset` px to the right of travel
  - `distanceToTrack(p: { x: number; y: number }): number`: the shortest distance to the centreline polyline
  - `NEON_DRIFT_CONES`: six cones, each `trackPointAt(seg, t, +16)`, at (0, 0.35), (0, 0.7), (2, 0.5), (5, 0.3), (5, 0.7), (6, 0.5)
  - Traffic: two cars at `TRAFFIC_LANE_OFFSET_PX = -12` (left of travel), starting at (segment 2, t 0) and (segment 6, t 0), moving with the race at `TRAFFIC_SPEED_PX_S = 70`. They never crash.
  - `interface NeonDriftInput { steer: -1 | 0 | 1; throttle: boolean; brake: boolean; drift: boolean }`
  - `interface NeonDriftState { car: { x: number; y: number; heading: number; vx: number; vy: number }; traffic: { distance: number }[]; nextCheckpoint: number; laps: number; timeRemaining: number; stall: number; grace: number; drift: { held: number; corners: number[] } | null; paidCorners: number[]; cleanDrifts: number; baseTickets: number; gameOver: boolean; result: 'won' | 'timeout' | null }`
  - `createNeonDriftState(): NeonDriftState`: the car at `trackPointAt(0, 0.1, 0)` heading along segment 0; `nextCheckpoint` 1; 60 s
  - `stepNeonDrift(state: NeonDriftState, dt: number, input: NeonDriftInput): { crashed: boolean; lapCompleted: boolean; cleanDrift: boolean; finished: 'won' | 'timeout' | null }`. It sub-steps at `PHYSICS_STEP_SECONDS` and does no rng.
    - **Crash:** `distanceToTrack + CAR_RADIUS > TRACK_HALF_WIDTH`, or touching a cone or a traffic car (circle overlap). It is ignored during `grace`.
    - **After a crash:** the car stalls 1.5 s while the clock runs, then respawns on W[nextCheckpoint − 1] heading to W[nextCheckpoint] at speed 0. `grace` is then 1 s.
    - **Checkpoints:** reaching within 50 px of W[nextCheckpoint] advances it. Reaching W0 when it is next completes a lap, adds 20 and clears `paidCorners`.
    - **Drifts:** a drift is `input.drift` held at ≥ 50 % of max speed. It records every corner zone the car enters. When it ends without a crash and lasted ≥ 0.4 s, it pays 2 for one recorded corner not yet in `paidCorners`, and that corner is paid. A drift that ends in a crash pays nothing.
    - **End:** the third lap ends the race with `'won'`. The clock reaching 0 ends it with `'timeout'`, keeping every ticket earned.
  - `class NeonDriftMinigame implements ArcadeMinigame`. Controls: W/↑ throttle, S/↓ brake, A/← and D/→ steer, Space held to drift. The Space that started the game is not a drift until it has been released.
  - `AssetId` gains `'cabinet_neon_drift'`

Physics: the heading turns at 2.6 rad/s × steer, × 1.5 while drifting. Velocity eases toward the heading at a grip of 8/s, or 2.5/s while drifting, which gives the slide. Coasting slows the car at 60 px/s², and the brake at 260 px/s². Throttle accelerates at 160 px/s² up to 140 px/s *(plan call)*.

Frame and copy *(plan call)*:
- Title `NEON DRIFT // TURBO-84`, accent `#e879f9`, primary stat `LAP` (`1/3`), canvas 480×480.
- Hint: `TIME ${s}s  •  CLEAN DRIFTS ${n}`.
- Footer: `SPACE TO START  •  W/S GAS & BRAKE  •  A/D STEER  •  HOLD SPACE TO DRIFT  •  ESC TO FORFEIT`.
- Start banner `PRESS SPACE TO START`, subtitle `3 LAPS IN 60 SECONDS  •  +${ticketsPerLap} PER LAP\n+${ticketsPerCleanDrift} PER CLEAN DRIFT  •  CRASHES COST TIME`.
- Game over: `FINISH!` or `TIME UP`, detail `LAPS: ${laps}/3  •  +${baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`.
- Cabinet: marquee `NEON DRIFT`, accents `0xe879f9` / `0x22d3ee`, body `0x1a0b24`; the attract screen shows a car looping the track.

Sounds: the start plays `playRoundStart`. A lap plays `playCorrect`, a clean drift `playPoint`, a crash `playCrash`. The win plays `playWin`. Time up plays `playLose`, and alone if a crash fell in the same frame.

- [ ] **Step 1: Write the failing tests** in `tests/minigames/neonDrift.test.ts`:

```ts
it('NEON_DRIFT_CONFIG is { 3, 20, 2, 60, 1.5 }', () => {});
it('the track is a closed loop and every cone and traffic lane lies on it', () => {
  // each cone: distanceToTrack ≤ TRACK_HALF_WIDTH_PX - CONE_RADIUS_PX, with ≥ 2 car widths free on its left;
  // the centreline clears every cone by > CAR_RADIUS_PX + CONE_RADIUS_PX
});
it('passing every checkpoint in order counts a lap and pays 20', () => {
  // place the car on W1…W7 then W0, stepping 1/120 at speed 0: laps 1, baseTickets 20, lapCompleted once
});
it('driving backward over the line counts no lap', () => { /* W7 then W0 from the start: laps 0 */ });
it('leaving the track crashes, stalls 1.5 s with the clock running, and respawns at the last checkpoint', () => {});
it('a respawn keeps the checkpoint and gives 1 s without collisions', () => {});
it('touching a cone or a traffic car crashes', () => {});
it('a 0.25 s frame cannot pass through a cone', () => {
  // car 20 px before a cone's centre, heading through it at 140 px/s, grace 0: clear at both ends of the
  // 35 px move (20 and 15 px > 13), so only the sub-steps can see the hit; one step(0.25) reports crashed
});
it('a clean drift through a corner pays 2, once per corner per lap', () => {});
it('a drift shorter than 0.4 s, or one ending in a crash, pays nothing', () => {});
it('a Space held from the start is not a drift', () => {
  // controller: press ' ' (start), keep it held, drive into the W1 corner: no drift; release and press again: drift
});
it('three laps win; the clock running out ends the race keeping what was earned', () => {
  // laps 3 → finished 'won', baseTickets 60 + 2 × cleanDrifts; timeout at 60 s → 'timeout', tickets kept
});
it.each([['lap', 'playCorrect'], ['clean drift', 'playPoint'], ['crash', 'playCrash']])('a %s plays %s', () => {});
it('a win plays playWin; time up plays playLose alone', () => {});
describeCabinetContract('Neon Drift', NeonDriftMinigame, { earn: /* stage one lap → 20 */, finish: /* stage three laps */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/minigames/neonDrift.test.ts tests/world/cabinetScreens.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block. Draw the track once to an offscreen canvas at mount and blit it each frame.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(minigames): V4C Neon Drift`.

---

### Task 4: Wire Runner

**Files:**
- Create: `src/minigames/wireRunner.ts`, `tests/minigames/wireRunner.test.ts`
- Modify: `src/sim/config.ts` (`WIRE_RUNNER_CONFIG`), `src/world/assets.ts` (`'cabinet_wire_runner'`, `createWireRunnerScreenTexture`, `instantiate` case)
- Test: `tests/minigames/wireRunner.test.ts`, `tests/world/cabinetScreens.test.ts` (add `'cabinet_wire_runner'`)

**Interfaces:**
- **Consumes:** `describeCabinetContract` (Task 1).
- **Produces:**
  - `WIRE_RUNNER_CONFIG = { ticketsPerLevel: 15, maxLevels: 10 } as const`
  - Constants:
    - circuit: `WIRE_LEVEL_LENGTH_PX = 1800`, `WIRE_POINT_SPACING_PX = 120`, `WIRE_Y_RANGE = [90, 390]`, `WIRE_MAX_STEP_PX = 90`
    - spark: `SPARK_SCREEN_X = 120`, `SPARK_RADIUS_PX = 5`
    - timing: `WIRE_INTRO_SECONDS = 1`, `WIRE_PHYSICS_STEP_SECONDS = 1 / 120`
  - `wireSpeed(level: number): number` = `min(330, 150 + 20 × (level − 1))`
  - `wireHalfWidth(level: number): number` = `max(22, 46 − 3 × (level − 1))`
  - `sparkSteerSpeed(level: number): number` = `0.9 × wireSpeed(level) + 60`
  - `interface WireLevel { level: number; points: number[]; speed: number; halfWidth: number }`
  - `createWireLevel(level: number, rng: () => number): WireLevel`:
    - It has 16 points, one every 120 px.
    - Points 0 and 1 are 240 (the lead-in).
    - Each later point is `clamp(prev + (rng() × 2 − 1) × 90, 90, 390)`, one draw per point.
  - `circuitYAt(level: WireLevel, s: number): number`: linear between points, clamped to the ends
  - `interface WireRunnerState { level: WireLevel; distance: number; sparkY: number; intro: number; levelsCleared: number; baseTickets: number; gameOver: boolean; result: 'touched' | 'all_clear' | null }`
  - `createWireRunnerState(rng: () => number = Math.random): WireRunnerState`: level 1, spark at 240, `intro` 1 s
  - `stepWireRunner(state: WireRunnerState, dt: number, steer: -1 | 0 | 1, rng: () => number = Math.random): { touched: boolean; cleared: boolean; finished: 'touched' | 'all_clear' | null }`. It sub-steps at 1/120 s.
    - **During the intro:** nothing moves.
    - **Otherwise:** `distance` advances at the level speed and the spark moves at the steer speed (clamped to the canvas).
    - **A touch** is `|sparkY − circuitYAt(distance)| + SPARK_RADIUS_PX > halfWidth`, and ends the run with `'touched'`.
    - **Reaching 1800 px** clears the level and adds 15. The 10th clear ends the run with `'all_clear'`. Otherwise the next level is generated, `distance` 0, the spark at 240 and `intro` 1 s.
  - `class WireRunnerMinigame implements ArcadeMinigame`. W/↑ and S/↓ steer (held). It passes `Math.random` to the step.
  - `AssetId` gains `'cabinet_wire_runner'`

Frame and copy *(plan call)*:
- Title `WIRE RUNNER // SPARK-10`, accent `#22d3ee`, primary stat `LEVEL` (`1/10`), canvas 480×480.
- The circuit scrolls left past the spark at x 120 and is drawn as two glowing walls. A `LEVEL n` card shows during each intro.
- Footer: `SPACE TO START  •  W/S OR ARROWS TO STEER  •  +${ticketsPerLevel} PER LEVEL  •  ONE TOUCH ENDS IT  •  ESC TO FORFEIT`.
- Start banner `PRESS SPACE TO START`, subtitle `KEEP THE SPARK OFF THE WALLS\nEACH LEVEL IS FASTER  •  +${ticketsPerLevel} PER LEVEL`.
- Game over: `SHORT CIRCUIT` or `ALL CIRCUITS CLEAR`, detail `LEVELS: ${levelsCleared}  •  +${baseTickets} BASE TICKETS\nSPACE / ENTER / ESC TO COLLECT`.
- Cabinet: marquee `WIRE RUNNER`, accents `0x22d3ee` / `0xfacc15`, body `0x061a22`; the attract screen shows a spark threading a zig-zag circuit.

Sounds: the start plays `playRoundStart`. A level clear plays `playCorrect`; the next level's start plays nothing more. The touch is both the miss and the end: it plays `playLose` only. The tenth clear plays `playWin` only.

- [ ] **Step 1: Write the failing tests** in `tests/minigames/wireRunner.test.ts`:

```ts
it('WIRE_RUNNER_CONFIG is { 15, 10 }', () => {});
it('each level is faster and narrower', () => {
  // wireSpeed 1..10: 150,170,…,330; wireHalfWidth: 46,43,…,22, 22 at 10; sparkSteerSpeed(10) = 357
});
it('a level is 16 points with a flat lead-in, inside [90, 390], steps ≤ 90', () => { /* 20 seeds */ });
it('createWireLevel draws one value per point after the lead-in', () => { /* counting rng: 14 */ });
it('the intro holds everything still for 1 s', () => {});
it('touching a wall ends the run with no further tickets', () => {
  // clear one level (15), then hold the spark still into a kink: finished 'touched', baseTickets 15
});
it('a 0.25 s step still detects a touch inside it', () => {
  // level 10 (half-width 22), points [240, 240, 330, 240, …], intro 0, distance 199, sparkY 299.25, no steer:
  // one step(0.25) ends at distance ≈ 281 with the spark on the line at both ends, but the spike's tip
  // passes ≈ 31 px away (> 17): touched
});
it('clearing a level pays 15 and starts the next on the circuit centre', () => {});
it('a steering bot clears all ten levels on twenty seeds', () => {
  // bot steers toward circuitYAt(distance + 10) at dt 1/60: finished 'all_clear', baseTickets 150, never touched
});
it('a level clear plays playCorrect; the touch plays playLose only; the tenth clear plays playWin only', () => {});
describeCabinetContract('Wire Runner', WireRunnerMinigame, { earn: /* clear level 1 → 15 */, finish: /* touch a wall */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/minigames/wireRunner.test.ts tests/world/cabinetScreens.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** to the Interfaces block.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(minigames): V4C Wire Runner`.

---

### Task 5: Register the games — 24 games × 2 cabinets

**Files:**
- Modify: `src/sim/types.ts` (`MachineId`), `src/sim/config.ts` (`ALL_MACHINE_IDS`, `EXTRA_CABINET_SLOTS`, `MACHINE_SCORE_PROFILES`, `MACHINES`), `src/sim/engine.ts` (`createShuffledMachineSlotAssignment`, `createEmptyMachineRecord`), `src/sim/report.ts` (`createEmptyMachineCounts`, `MACHINE_SPECIALIST_TITLES`, `TITLE_REMARKS`), `src/main.ts` (imports, `MINIGAME_FACTORIES`), `src/world/assets.ts` (`MACHINE_ASSET_ID`), `src/world/scene.ts` (`defaultMachines`, the slot comments at :2475 and :3364), `src/world/npcs.ts` (comment at :1312)
- Test: `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`, `tests/sim/records.test.ts`, `tests/sim/scavenge.test.ts`, `tests/sim/report.test.ts`, `tests/ui/uiViews.test.ts`, `tests/ui/cabinetActions.test.ts`, `tests/minigames/arcadeStart.test.ts`, `tests/minigames/v2c2RevisionsGames.test.ts`, `tests/world/baccaratAndDice3d.test.ts`, `tests/world/world.test.ts`, `tests/world/cabinetScreens.test.ts`

**Interfaces:**
- **Consumes:** `SkeeRollMinigame`, `HoopShotMinigame`, `NeonDriftMinigame`, `WireRunnerMinigame`, and the four cabinet `AssetId`s (Tasks 1–4).
- **Produces:**
  - `MachineId` gains `'skee_roll' | 'hoop_shot' | 'neon_drift' | 'wire_runner'`, after `'centipede_zap'`.
  - `ALL_MACHINE_IDS` ends `…, 'centipede_zap', 'skee_roll', 'hoop_shot', 'neon_drift', 'wire_runner'` (24 ids).
  - `EXTRA_CABINET_SLOTS = 0`, documented as "kept at 0: every game has exactly two cabinets (V4C)". `TOTAL_ARCADE_CABINET_SLOTS` is 48.
  - `MACHINE_SCORE_PROFILES`: the default `{ houseRecord: 60, skilledRun: 120 }` for every id, overridden by `skee_roll: { houseRecord: 40, skilledRun: 70 }` and `neon_drift: { houseRecord: 50, skilledRun: 90 }`.
  - `MACHINES` entries, each at `baseCostCents: 100` *(plan call: descriptions)*:
    - `skee_roll`: `Skee-Roll`, `Time the power meter and aim nine balls up the ramp. Rings score 10–100; tickets are your score ÷ 10.`
    - `hoop_shot`: `Hoop Shot`, `45 seconds of free throws on a power meter. 3 tickets a basket, +5 for every 5 in a row; the hoop slides after 10.`
    - `neon_drift`: `Neon Drift`, `Top-down neon racer. Three laps against the clock: 20 tickets a lap, +2 per clean drift. Crashes cost time.`
    - `wire_runner`: `Wire Runner`, `Steer a spark through a twisting circuit. One touch and it's over; 15 tickets per level cleared.`
  - In `engine.ts`, `RETIRED_EXTRA_CABINET_DRAWS = 8` (not exported). `createShuffledMachineSlotAssignment` discards that many `rng()` draws, then Fisher–Yates shuffles `[...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS]` with the same `roll` helper as today. That is 8 + 47 = 55 draws, the base count. The comment says why: the retired third-copy picks keep later seeded rolls in place.
  - `MACHINE_SPECIALIST_TITLES` *(plan call)*: `skee_roll: 'Lane Legend'`, `hoop_shot: 'Free Throw Ace'`, `neon_drift: 'Drift King'`, `wire_runner: 'Steady Hand'`. `TITLE_REMARKS`:
    - `'Lane Legend'`: `Facilities found nine balls in the 100 pocket and one in the ceiling tiles.`
    - `'Free Throw Ace'`: `Your free-throw form is now the break room's only motivational poster.`
    - `'Drift King'`: `Legal asks that you stop calling the mop cart "your ride".`
    - `'Steady Hand'`: `Maintenance would like those hands on the wiring closet. Unpaid, naturally.`
  - `MACHINE_ASSET_ID`: `skee_roll: 'cabinet_skee_roll'`, `hoop_shot: 'cabinet_hoop_shot'`, `neon_drift: 'cabinet_neon_drift'`, `wire_runner: 'cabinet_wire_runner'`.
  - `MINIGAME_FACTORIES` gains the four, in the existing one-line style.
  - `scene.ts`: `defaultMachines = [...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS]`, with no third spread and no slice.

Every other "extra" assumption checked:
- `CabinetRecordPlates` and `CabinetStatusOverlays` are sized by `machineSlots.length` and keyed by slot. They need no change.
- The challenge star now lights two plates per game, because there are two cabinets.
- `tvContent`, `loungeTvContent`, `jobBoardModel`, `hud`, `shiftReport` and `interactables` read `MACHINES` by id and work as they are.
- The jackpot pick in `NEXT_SHIFT` and `pickDailyChallenge` keep one draw each. Only the game a value maps to changes, because the list is longer.

- [ ] **Step 0: Measure the base.** At the branch base, before any change, count the `rng()` calls of one `createShuffledMachineSlotAssignment(counting)`. Expect 55. If V4A left a different count, set `RETIRED_EXTRA_CABINET_DRAWS` to (that count − 47), use that number in the test below, and name it in the task report.
- [ ] **Step 1: Write the failing tests.**

```ts
// tests/sim/config.test.ts
it('defines all 24 skill-based arcade machines at $1.00, 2 cabinets each and no extras (48 slots)', () => {
  // ALL_MACHINE_IDS toHaveLength(24), toEqual the 20 + 4 in order; EXTRA_CABINET_SLOTS 0; TOTAL_ARCADE_CABINET_SLOTS 48;
  // MACHINES.skee_roll.name 'Skee-Roll' … 'Wire Runner'; existing per-id loop unchanged
});
it('the new games\' score profiles', () => { /* skee_roll {40,70}, neon_drift {50,90}, hoop_shot and wire_runner {60,120} */ });

// tests/sim/engine.test.ts
// expectSlotAssignment: 48 slots, every game exactly twice (replaces "plus six/eight extras")
it('createShuffledMachineSlotAssignment / shuffleMachineSlots returns a deterministic 48-slot permutation with 2 of every MachineId', () => {});
it('the slot assignment draws exactly 55 values', () => { /* counting rng */ });
it('the same seed reproduces the assignment and different seeds differ', () => {}); // replaces the "extras" test
it('%s gives 48 house records and a fresh challenge', () => {
  // cabinetRecords toEqual createCabinetRecords(state.machineSlotAssignment);
  // targetScore toBe challengeTargetFor(state.dailyChallenge.machineId)
});
// 'NEXT_SHIFT resets records…' and 'leaves the record alone on a forfeit…': expect createCabinetRecords(assignment), not Array(48).fill(60)
it('a new game\'s result is paid through RECORD_ARCADE_RESULT with every multiplier', () => {
  // on a skee_roll slot, 40 base tickets with liquidLuckPlaysRemaining 1 →
  // tickets toBe Math.round(calculateTicketPayout(...) × LIQUID_LUCK_TICKET_MULTIPLIER); record = 40
});

// tests/sim/records.test.ts
// 'starts every slot at its house record': toEqual the assignment mapped through MACHINE_SCORE_PROFILES
// 'never repeats the previous game…': targetScore toBe challengeTargetFor(machineId); seen.size 23
// 'clamps an out-of-range roll': ALL_MACHINE_IDS[23] ('wire_runner')
it('NPC scores and challenge targets stay under each new game\'s best run', () => {
  // rollNpcSessionScore(id, () => 0.999999): skee_roll 63 (≤ 90), neon_drift 79 (≤ 108), hoop_shot 95, wire_runner 95 (≤ 150);
  // challengeTargetFor: skee_roll 60, neon_drift 75, hoop_shot 90, wire_runner 90
});

// tests/ui/cabinetActions.test.ts
it.each(['skee_roll', 'hoop_shot', 'neon_drift', 'wire_runner'])(
  '%s leaves through arcadeExitAction like every game', () => { /* not started → CANCEL; started → RECORD_ARCADE_RESULT */ });

// tests/minigames/arcadeStart.test.ts: GAMES gains the four classes (the it.each over ALL_MACHINE_IDS then covers them)
// tests/minigames/v2c2RevisionsGames.test.ts: 'maps all 24 MachineIds to 24 unique cabinet AssetIds', plus the four new pairs
// tests/world/baccaratAndDice3d.test.ts and tests/world/world.test.ts: ALL_MACHINE_IDS toHaveLength(24);
//   the applyMachineSlotAssignment test's `initial` becomes [...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS]
it('the default layout puts every one of the 24 games on exactly two cabinets', async () => {}); // world.test, built arcade
// tests/sim/report.test.ts, tests/ui/uiViews.test.ts, tests/sim/engine.test.ts makeAllMachinesPlayed: add the four ids
it('the new games have specialist titles with remarks', () => {
  // a shift with the most tickets on neon_drift → title 'Drift King', remark the 'Drift King' line
});
```

If V4B's Lucky Lime buff exists at the base, add a second row to `a new game's result is paid through RECORD_ARCADE_RESULT…` that sets it, using the names from V4B's Interfaces block, and expect its +10 %.

In `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`:
- Re-record `slots` and `dailyChallenge` for both shifts from the new code.
- Move `records` out of `untouched` and assert `records` equals `createCabinetRecords(slots)` for each shift.
- Every other pinned field keeps the value the base has. If one changes, the draw count is wrong: stop and fix that, not the test.

- [ ] **Step 2: Run** the test files above. Expect FAIL (`tsc` also fails until the full `Record<MachineId, …>` maps are filled).
- [ ] **Step 3: Implement** to the Interfaces block. Update the stale comments: "46 playable", "cabinet_0..45" and "third copy" become 48, `cabinet_0..47` and "two of each game".
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4C register four new games — 24 games on 48 cabinets, no extras`.

---

### Task 6: Browser smoke and screenshot scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4c/smoke-v4c.cjs`, `shots-v4c.cjs`, `perf-v4c.cjs`

- [ ] **Step 1: Write `smoke-v4c.cjs`.** Base it on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`, with its safety header, its `window.qa` route injection, its `check`/`info` helpers and its lettered sections that each boot their own page load. Reach a game by finding its slot in `qa.state.machineSlotAssignment` and calling `qa.press('cabinet_N')`; drive the game with real key presses. Sections:
  - **A:** the slots. There are 48, and each of the 24 games appears exactly twice. Each new game's name shows in its cabinet prompt.
  - **B:** Esc on each new game's start screen refunds the fee, and the play count is unchanged.
  - **C:** Skee-Roll. Nine real Space rolls. The ticket gain equals the game's `floor(score / 10)` through the payout path (`state.tickets` delta ≥ base). Then Esc mid-game in a second run forfeits.
  - **D:** Hoop Shot. A full 45 s run to the buzzer with Space presses. The result banner reads `TIME!` and the tickets are credited.
  - **E:** Neon Drift. Holding W crashes into the first bend. The crash stall shows, and the clock keeps running. Esc forfeits.
  - **F:** Wire Runner. With no steering, the run ends with `SHORT CIRCUIT`, and `[ESC] COLLECT` pays 0 or the cleared levels.
  - **G:** a broken new-game cabinet (INJECT: set its `broken` flag) shows the static `OUT OF ORDER` card and refuses entry.
  - **H:** the timer running out during a started new game records it. On its start screen, it refunds (R14).
  - **I:** Esc never opens Pause from any new game.
- [ ] **Step 2: Write `shots-v4c.cjs`** at 1280×720: each new game's start screen and mid-play, each new cabinet's attract screen from 2 m, and a broken new cabinet. Write `perf-v4c.cjs`, based on `perf-v3c2.cjs`: fps at spawn and while each new game runs for 10 s. Neon Drift is expected to be the heaviest; the target is 55 fps or more.
- [ ] **Step 3: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on each new script. Do NOT run them; the user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Games before registration.** `MachineId` feeds several full `Record<MachineId, …>` maps (factories, asset ids, report titles, test fixtures). A game added to the union before its class exists would break `tsc`. So Tasks 1–4 build and test each game and its cabinet art on their own, and Task 5 flips all four on at once. A reviewer can reject one game without touching the others.
- **Cabinet art lives with its game.** The new `AssetId` and attract screen can be built and tested before the id is mapped in `MACHINE_ASSET_ID`.
- **The shared contract suite** is in Task 1 because Skee-Roll is its first user. Tasks 2–4 only call it.
- **Score profiles** are the one place the new games touch existing tests beyond their counts. Skee-Roll's best run is 90, below the default record ceiling of 95 an NPC can set, so its profile must drop. That makes the records per slot rather than a flat 60, and Task 5 changes the record tests to derive from the assignment.
- No other merges or splits.
