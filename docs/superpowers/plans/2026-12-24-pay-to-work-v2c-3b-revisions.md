# Pay to Work — V2C-3B Revisions Implementation Plan (Guard Rigs, Inventory & Keybinds, Seamless Bar, Restroom NPCs, Witnessed Changes, Arcade TVs, Walk-Up Dice & Faster Monte)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the post-playtest **V2C-3B Revisions**. Security guards reuse the customer NPC body and a walk cycle that speeds up with movement (navy uniform, yellow accents, security cap). Add a safe-DOM **Inventory** (`I`) and a **rebindable Keybinds** section in the Esc menu, with every prompt showing the bound keys. Rebuild the bar as **one seamless U-shaped counter**. Customers occasionally **use restroom stalls**, which locks the stall door. **Witnessed changes** (door open, customer or guard sees you) burn the new outfit and alert security. Add **8 arcade TVs** that cycle live info and switch to a **WANTED poster** with a portrait of your known look. **Dice** gets walk-up betting like roulette: press E on a felt spot to bet, E on the dice to roll. **Three-Card Monte** shuffles about 2.6× faster with 11 swaps.

**Architecture:** New pure modules:
- `src/ui/keybinds.ts`: binding map, rebind-with-swap, labels, prompt formatting, versioned localStorage.
- `src/ui/inventoryModel.ts`: inventory sections.
- `src/world/restroomTraffic.ts`: stall occupancy, door auto-open rule, visit rolls.
- `src/world/tvContent.ts`: TV cards and the wanted poster.
- `src/world/characterRig.ts`: speed-scaled walk pose.

Existing pure modules get new functions: `src/sim/highLowDice.ts` (pending dice bets), `src/sim/threeCardMonte.ts` (swap schedule) and `src/stealthFlow.ts` (witness outcome). Three.js-side changes:
- `buildHumanoid()` in `assets.ts` is shared by customers, guards and the TV portrait.
- New `ArcadeTvManager` (`src/world/arcadeTvs.ts`) uses a single 256×256 render target for the portrait.
- `DiceTable3D` gets felt hit zones and chip stacks through a shared `src/world/casinoChips.ts`.
- `ArcadeWorld` gets stall locks, outer-door traffic and a customer-only restroom nav graph.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** User playtest revision list (2026-12-24) + [docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md).  
**Branch:** `2026-12-24-pay-to-work-v2c-3b-revisions` (already created, do not switch).

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`, `localStorage`). The new pure helpers `src/ui/keybinds.ts`, `src/ui/inventoryModel.ts`, `src/world/restroomTraffic.ts`, `src/world/tvContent.ts` must not import `three` or touch DOM globals either. Storage is injected as `Pick<Storage, 'getItem' | 'setItem'> | null`.
- **Safe DOM:** Zero `innerHTML` anywhere (use `createElement` / `textContent`).
- **Scope Boundary:** Do NOT implement V2B Colyseus online multiplayer.
- **Floor & Colliders:** Floor collider top stays at `y = -0.05`. Every new or rebuilt prop has accurate Rapier colliders and is registered as an occluder: the bar counter, the TVs, and the dice hit zones. Dice hit zones are interactables on the already-occluding dice table, so they need no new collider.
- **Deterministic Tests:** No unmocked `Math.random()` in new tests. Every new random roll takes an injected `rng: () => number`, for example `NpcManager.create(..., rng)`, stall durations, visit chance and the Monte schedule.
- **Guards Never Open Doors (recorded ruling):**
  - `SecurityGuardManager` keeps using `createArcadeNavigationGraph()` unchanged, with no restroom nodes.
  - Only customer NPCs trigger restroom door auto-open.
  - Guards keep using `InteractableManager.canWalk`, which reads live door transforms, so they can never path through a closed door.
- **Keybinds:**
  - localStorage key: `payToWork.keybinds`.
  - Payload: `{"version":1,"bindings":{...}}`.
  - Defaults: `moveForward KeyW`, `moveBack KeyS`, `moveLeft KeyA`, `moveRight KeyD`, `sprint ShiftLeft`, `jump Space`, `interact KeyE`, `inventory KeyI`.
  - `Escape` is fixed and never bindable.
  - Minigame-internal keys (Space, Whack-a-Mole `Q W E A S D Z X C`, etc.) are out of scope.
- **Witness Rules:**
  - Customer: 110° forward cone (`cos 55°`), `≤ 8 m`, raycast LOS.
  - Guard: 110° cone, `≤ 16 m`, raycast LOS.
  - A witnessed change marks the new outfit wanted and calls `guards.alert(eye)`.
- **Restroom Traffic:**
  - Visit chance `RESTROOM_VISIT_CHANCE = 0.12` per destination pick.
  - Stall time `6 + rng() * 9` seconds (6–15 s).
  - Outer door auto-open radius `2.0 m` from the doorway centre.
  - The outer door never closes while the player is within `1.2 m` of the doorway centre.
  - An NPC never closes a stall door while the player is inside that stall or within `0.9 m` of its door centre.
- **Dice:**
  - `$0.50` (`HIGH_LOW_DICE_CONFIG.minBetCents = 50`) per E press.
  - Payouts unchanged: UNDER 7 and OVER 7 return 2× the stake (1:1); EXACT 7 returns 5× the stake (4:1).
- **Monte:**
  - `MONTE_SWAP_COUNT 7 → 11`.
  - The fixed `0.42 s` per swap becomes a linear ramp from `MONTE_SWAP_START_SECONDS = 0.19` to `MONTE_SWAP_END_SECONDS = 0.13`. The mean is 0.16 s, 38% of the old value.
  - The `0.95 s` token preview is unchanged.
- **TVs:**
  - 8 TVs, `TV_CARD_SECONDS = 8`, canvas `512 × 288`.
  - Redraw a canvas only when its card key changes.
  - Portrait render target `256 × 256`, rendered once per wanted-outfit change.
- **Shell:** Commands are written for PowerShell. In Git Bash, replace `; if ($LASTEXITCODE -eq 0) { X }` with `&& X`.

## Review Focus

1. **Keybind persistence & prompts reflect bindings:**
   - Corrupt or old localStorage falls back to defaults without throwing.
   - A rebind that conflicts swaps the two actions.
   - `Escape` can never be bound.
   - Movement, sprint, jump, interact (tap and hold for pickpocket), inventory, the title controls line, every `[E]` / `[Hold E]` prompt, and the stall hint all use the live map.

   *(Pinned in Tasks 5 & 7)*
2. **Esc routing for the Inventory:**
   - Esc closes the Inventory without opening Pause, both when the pointer was locked and when it was not.
   - Esc while capturing a rebind cancels the capture and does not resume the game.
   - The Inventory tears down on timer expiry, `handleShiftEnded` and `handleRestartRun`.

   *(Pinned in Tasks 5 & 7)*
3. **Stall lock vs player entry, and never trapping the player:**
   - An NPC never picks the player's stall.
   - An NPC never closes or locks a stall the player is in or standing at.
   - A locked stall shows `Stall Occupied`, cannot be toggled, and unlocks when the NPC leaves.
   - Auto-closing outer doors never re-enable a collider on top of the player.

   *(Pinned in Task 8)*
4. **Restroom nav/doors vs guards-don't-open-doors:**
   - The guard graph is unchanged.
   - Restroom nodes are excluded from random roaming and spawning.
   - Only customer agents hold outer doors open.
   - Every customer restroom edge passes `canWalk` with the doors open, and the stall-interior edges fail with the stall doors closed.

   *(Pinned in Task 8)*
5. **Witness matrix:** Door {open, closed} × customer witness {yes, no} × guard LOS {yes, no}:
   - Any witness: outfit marked wanted + `guards.alert(eye)` + a toast naming who saw it.
   - Customer witness: that NPC `turnToward`s the player.
   - No witness: clean change.
   - NPCs inside a stall never witness.

   *(Pinned in Tasks 6 & 8)*
6. **TV redraw cost & GPU disposal:**
   - Canvases redraw only on card-key change.
   - The shift card shows whole minutes, so it redraws at most once per minute.
   - The portrait renders once per outfit change.
   - `ArcadeTvManager.dispose()` frees 8 canvas textures, the render target, and the portrait scene's geometries and materials.

   *(Pinned in Task 9)*
7. **Dice bet settlement:**
   - Chips deduct cash on placement.
   - Clear refunds the chips.
   - A roll settles all pending bets with unchanged payouts.
   - Pending dice bets block out-of-funds and machine entry, and are refunded on timer expiry.
   - The seated modal cannot double-roll while walk-up bets are pending.
   - Chips stay visible until the roll animation completes.

   *(Pinned in Task 2)*

---

### Task 1: Three-Card Monte — 11 Faster, Ramping Swaps

**Files:**
- Modify: `src/sim/config.ts` (`MONTE_SWAP_COUNT` and new swap timing constants, near line 69)
- Modify: `src/sim/threeCardMonte.ts` (export `monteSwapDurations`)
- Modify: `src/world/monteTable3d.ts` (`MonteTable3D.startShuffle`)
- Test: `tests/sim/v2c3aCasino.test.ts`, `tests/world/v2c3aCasino3d.test.ts`

**Exact values:**
- Old: `MONTE_SWAP_COUNT = 7`, with a hard-coded `0.42` s per swap in `startShuffle` (`duration = preview + 0.42 * swaps.length`, `progress = (time - preview) / 0.42`), so a shuffle takes 2.94 s.
- New: `MONTE_SWAP_COUNT = 11`, `MONTE_SWAP_START_SECONDS = 0.19`, `MONTE_SWAP_END_SECONDS = 0.13`, so a shuffle takes ≈ 1.76 s. The `preview = 0.95` and the cup arc depth `0.42 * sin(angle)` are unchanged.
- `monteSwapDurations(count = MONTE_SWAP_COUNT): number[]` returns a linear ramp: `d[i] = START + (END - START) * (count === 1 ? 0 : i / (count - 1))`.

- [ ] **Step 1:** Write failing tests:
  - In `tests/sim/v2c3aCasino.test.ts`:
    - `monteSwapDurations()` has length 11.
    - The first value is `0.19` and the last is `0.13`, and the values are strictly decreasing.
    - The mean is ≤ `0.42 * 0.40`.
    - `monteSwapDurations(1)` equals `[0.19]`.
    - The existing `monte.swaps` length assertion now expects 11.
    - Seeded `rng` sequences still produce identical swaps and winning cup.
  - In `tests/world/v2c3aCasino3d.test.ts`, add a case for an 11-swap shuffle stepped at `dt = 0.02`:
    - It completes (`isAnimating() === false`) after `0.95 + sum(durations)` s plus one frame.
    - The cups never come closer than `0.34` m.
    - The final slot order equals applying the swaps.
    - The token ends at `xAt(winningCup)`.
- [ ] **Step 2:** Add the constants to `config.ts` and re-export them from `threeCardMonte.ts` next to `MONTE_SWAP_COUNT`. Implement `monteSwapDurations`. In `startShuffle`, build the schedule once:
  - Compute `durations = monteSwapDurations(swaps.length)` and cumulative start times.
  - Set `duration = preview + sum`.
  - Find the active swap index by scanning the cumulative times instead of dividing by `0.42`. The arc fraction is `(time - preview - start[k]) / durations[k]`.
  - Keep the existing `while (completed < k)` slot swapping.
- [ ] **Step 3:** Run `npx vitest run tests/sim/v2c3aCasino.test.ts tests/world/v2c3aCasino3d.test.ts tests/ui/v2c3aCasinoViews.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(casino): speed up Three-Card Monte to 11 ramping swaps (0.19s→0.13s)`).

---

### Task 2: Walk-Up High-Low Dice Betting (Roulette-Style Felt Spots, Roll on the Dice)

**Files:**
- Modify: `src/sim/types.ts` (`HighLowDiceState.pendingBets`, `DiceBet`, 3 new `Action`s)
- Modify: `src/sim/highLowDice.ts`, `src/sim/engine.ts`
- Create: `src/world/casinoChips.ts` (chip stack rendering shared by roulette and dice)
- Modify: `src/world/rouletteTable3d.ts` (use `casinoChips.ts`; behaviour unchanged)
- Modify: `src/world/diceTable3d.ts` (`registerDirectInteractables`, `setHighlightedBetId`, `syncBets`)
- Modify: `src/world/interactables.ts` (dice ids, parsing, prompts)
- Modify: `src/main.ts` (E handlers, highlight, dice seat guard, `loungeEntryWarning`)
- Test: `tests/sim/highLowDice.test.ts`, `tests/world/baccaratAndDice3d.test.ts`, `tests/world/rouletteAndSlots.test.ts` (chip regression)

**Interfaces:**
- `DiceBet = { target: DiceBetTarget; amountCents: number }`. `HighLowDiceState` gains `pendingBets: DiceBet[]`, and `createInitialHighLowDiceState()` returns `pendingBets: []`.
- `Action` adds:
  - `{ type: 'DICE_PLACE_BET'; playerId; target: DiceBetTarget; amountCents: number }`
  - `{ type: 'DICE_CLEAR_BETS'; playerId }`
  - `{ type: 'DICE_ROLL_BETS'; playerId }`
- `export function diceBetPayoutCents(target, betCents, total): number`:
  - `under_7` with total < 7 → `2×`
  - `over_7` with total > 7 → `2×`
  - `exact_7` with total === 7 → `5×`
  - else `0`

  Refactor `resolveHighLowDiceRoll` to use it, so the payouts cannot drift.
- `placeDiceBet(state, playerId, target, amountCents)` follows `placeRouletteBet`'s guards:
  - Rejects unless the phase is `shift`, there is no `activeMachine`, and blackjack is not in `player_turn`.
  - The amount must be an integer, `≥ 50`, `% 50 === 0` and `≤ cashCents`.
  - Deducts cash and merges into an existing entry for the same target.
  - If `highLowDice.phase === 'resolved'`, starts a fresh round first (`phase 'betting'`, results cleared).
- `clearDiceBets` refunds the sum and empties `pendingBets`.
- `rollDiceBets(state, playerId, rng)`:
  - Requires `pendingBets.length > 0`.
  - Rolls `d1, d2` with the existing `rollDie`.
  - Cash `+= Σ payout`, because stakes were already deducted.
  - Sets `highLowDice = { phase: 'resolved', betTarget: single target or null, betCents: Σ stake, dice, total, won: Σpayout > 0, payoutCents: Σpayout, pendingBets: [] }`.
  - Adds Σ stake to `totalCashGambledCents` and `shiftStats.cashSpentCents`, and `Σpayout − Σstake` to `shiftStats.casinoNetCents`.
- `resolveHighLowDiceRoll` (the seated `DiceView` path) also rejects when `highLowDice.pendingBets.length > 0`.
- Engine: treat `highLowDice.pendingBets` exactly like `roulette.pendingBets` in four places:
  - the out-of-funds check (`if (player.roulette.pendingBets.length > 0) return false;`, around line 329)
  - the `PAY_MACHINE_ENTRY` guard (around line 525)
  - the `TICK_TIMER` expiry refund block (around line 709), which must refund and empty them
  - shift and run resets
- `src/world/casinoChips.ts`:
  - Move `ChipDenomSpec`, `CHIP_DENOMS`, `createChipTopTexture`, `buildChipBreakdown`, the cached chip materials and the chip geometry out of `rouletteTable3d.ts`.
  - Expose `class ChipStackRenderer { constructor(chipRadius, chipHeight); render(group: THREE.Group, stacks: { x: number; z: number; cents: number }[], baseY: number): void; clear(group): void; dispose(): void }`.
  - `RouletteTable3D.syncBets` keeps its signature-dedupe and calls `render`.
- Interactable ids (`interactables.ts`):
  - `DiceBetInteractableId = 'dice_bet_under_7' | 'dice_bet_exact_7' | 'dice_bet_over_7'`
  - `DiceDirectId = DiceBetInteractableId | 'dice_roll' | 'dice_clear_bets'`, added to `InteractableId`
  - `isDiceBetId(id)` and `parseDiceBetId(id) → { target, label }`. The labels are `UNDER 7 (1:1)`, `EXACT 7 (4:1)` and `OVER 7 (1:1)`.
  - `InteractableContext.diceRolling?: boolean`
- Prompts mirror roulette:
  - `dice_roll`:
    - while rolling: `Dice — Rolling...` (not actionable)
    - with bets: `[E] Roll Dice (Total Bet: $X.XX)`
    - otherwise: `Dice — Place $0.50 bets on the felt first` (not actionable)
  - `dice_clear_bets`:
    - while rolling: `Clear Dice Bets — Dice Rolling...` (not actionable)
    - with bets: `[E] Clear Dice Bets ($X.XX)`
    - otherwise: `Clear Dice Bets — No bets placed` (not actionable)
  - Bet spot:
    - while rolling: `Betting Closed — Dice Rolling...`
    - normally: `[E] Bet $0.50 on UNDER 7 (1:1) (Current: $1.00)`
    - with too little cash: `Bet $0.50 on UNDER 7 (1:1) (Not enough cash)` (not actionable)
- `DiceTable3D.registerDirectInteractables(interactables)` places transparent hit meshes in table-local space. Reuse a shared invisible `hitZoneMaterial` and track the geometries for disposal.
  - The zones match the painted felt (canvas 1024 wide → `x = (cx/1024 − 0.5) × 2.34`): under at `x = −0.683`, exact at `0`, over at `+0.683`. Each is `0.60 × 0.018 × 0.30` at `z = DICE_ZONES_CENTER_Z (0.28)`, `y = DICE_TABLE_FELT_Y + 0.009`.
  - `dice_roll` is a `1.15 × 0.16 × 0.40` box over the pit at `(0, 0.935 + 0.08, DICE_PIT_CENTER_Z = −0.22)`.
  - `dice_clear_bets` is a `0.14 × 0.06 × 0.30` plaque at `(1.08, DICE_TABLE_FELT_Y + 0.03, 0.28)`.
- `setHighlightedBetId(id | null)` adds a gold hover quad like roulette's and hides it while rolling. `syncBets(state, playerId)` renders one chip stack per target at the zone centres and dedupes on a signature.

- [ ] **Step 1:** Write failing tests:
  - In `tests/sim/highLowDice.test.ts`:
    - Placement deducts `50` and merges into the same target.
    - Rejected placements: odd amounts, `< 50`, more than cash, outside the shift, during a machine play.
    - Clear refunds exactly.
    - Rolling with no bets is a no-op.
    - Multi-bet roll with `rng` forcing a total of `7`: an exact `$1.00` bet and an under `$0.50` bet pay `$5.00`; cash ends at `start − 1.50 + 5.00`.
    - Forced total `4`: under pays 2×, over pays 0.
    - Payouts match `diceBetPayoutCents` for every total from 2 to 12.
    - Seated `DICE_ROLL` is rejected while walk-up bets are pending.
    - Pending dice bets block the out-of-funds firing and `PAY_MACHINE_ENTRY`.
    - `TICK_TIMER` to 0 refunds pending dice bets.
  - In `tests/world/baccaratAndDice3d.test.ts`:
    - All 5 dice ids register on an `InteractableManager` spy, at the local positions above (±0.01).
    - `syncBets` builds chip meshes only for targets with bets and clears them when bets empty.
    - Highlight visibility follows the id.
    - `dispose()` frees the hit-zone geometries.
    - The prompt strings above (roll, clear, spot) for: no bets, bets, rolling, and too little cash.
  - In `tests/world/rouletteAndSlots.test.ts`, assert roulette `syncBets` still produces the same chip count per stack.
- [ ] **Step 2:** Implement the sim, types and engine changes. Move the chip code into `casinoChips.ts` and switch `RouletteTable3D` to it. Implement the dice 3D zones and the interactable prompts. Pass `diceRolling: world.getDiceTable().isRolling()` in the `world.update` context in `src/main.ts`.
- [ ] **Step 3:** Wire up `src/main.ts`. In the walking `KeyE` dispatch, next to the `isRouletteBetId` branch:
  - `isDiceBetId(hitId)`:
    - Do nothing outside the shift or while rolling.
    - On a cash shortfall, play `sound.playLose()` and toast `Not enough cash ($0.50 per chip)!`.
    - Otherwise dispatch `DICE_PLACE_BET` (50), play `sound.playCoinInsert()`, and call `world.getDiceTable().syncBets(state, LOCAL_PLAYER_ID)`.
  - `dice_clear_bets` → `DICE_CLEAR_BETS`, toast `Dice bets cleared & refunded.`, then `syncBets`.
  - `dice_roll`:
    - With no bets, toast `Place at least one $0.50 bet on the felt first!`.
    - Otherwise dispatch `DICE_ROLL_BETS` and play the coin sound. Do NOT `syncBets` yet, so the chips stay on the felt during the animation.
    - Call `diceTable.startRoll(highLowDice.dice, onComplete)`. `onComplete` calls `syncBets` (which clears the chips), plays win or lose, and toasts `DICE: d1 + d2 = T — YOU WIN +$X.XX!` or `DICE: d1 + d2 = T — No Win.`.
  - `isDiceSeatId` with walk-up bets pending → toast `Roll or clear your dice bets first.` and do not sit.
  - Extend `loungeEntryWarning(pendingBets, spinning)` callers to count dice pending bets too, with the message `Spin or clear your table bets first.`.
  - In `tick`, next to `rouletteTable3d?.setHighlightedBetId(...)`, call `world.getDiceTable().setHighlightedBetId(mode === 'walking' ? currentHit?.id ?? null : null)`. The existing `cashOverrideCents` dice branch already hides the payout until the dice land.

  Decision: walk-up dice uses a fixed `$0.50` chip per E press. This mirrors roulette's walk-up felt, which has no amount cycling; the presets exist only in the seated modals.

  Decision: the seated `DiceView` stays. A walk-up roll is not blocked by pending roulette bets, because each walk-up table settles independently.
- [ ] **Step 4:** Run `npx vitest run tests/sim/ tests/world/baccaratAndDice3d.test.ts tests/world/rouletteAndSlots.test.ts tests/ui/baccaratAndDiceViews.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(casino): walk-up High-Low Dice felt betting with E-to-roll and shared chip stacks`).

---

### Task 3: Seamless One-Piece Token Tap Bar Counter

**Files:**
- Modify: `src/world/assets.ts` (`buildBarCounter()`, around line 3537)
- Modify: `src/world/scene.ts` (`TOKEN_TAP_BAR_LAYOUT`, around line 220, and the bar block under `// 3. "The Token Tap" Expanded Sit-Down Bar`, around line 2486: remove the `for (const side of [-1, 1])` wing loop)
- Test: `tests/world/world.test.ts`, `tests/world/npcs.test.ts` (`solidObstacles`: replace `bar_counter`, `bar_north_return` and `bar_south_return`)

**Current defect:**
- The `bar_counter` asset is a 4.4 × 1.0 × 0.72 box rotated `π/2` at `(-27.4, 12.0)`, with a 4.54 × 0.08 × 0.88 top at y 1.0–1.08.
- `scene.ts` adds two separate "wing" groups (`wingWidth = counterX + 30.8 = 3.4`) centred at `x = -29.1, z = 12 ± 2.22`. Each is 0.6 deep and has its own 0.1-tall top at y 1.0–1.1.
- The wings overlap half the front body and z-fight with the top.

**New single U footprint (world coordinates, open to the West back-bar wall):**
- `TOKEN_TAP_BAR_LAYOUT` becomes:
  ```
  counterX: -27.4, counterHalfX: 0.36,
  counterZ: 12.0, counterHalfZ: 2.6,
  frontMinZ: 10.12, frontMaxZ: 13.88,
  returnMinX: -30.8, returnDepth: 0.72,
  northReturnZ: [9.40, 10.12], southReturnZ: [13.88, 14.60],
  topOverhang: 0.08, topY: 1.0, topThickness: 0.08
  ```
  The bartender, stool and booth fields are unchanged. Update the existing `counterHalfZ` assertion to `2.6`.
- Three non-overlapping body blocks share faces exactly. They are named `bar_counter_body_front`, `bar_counter_body_north` and `bar_counter_body_south`, all y 0–1.0:
  - front: `x ∈ [-27.76, -27.04]`, `z ∈ [10.12, 13.88]`
  - north return: `x ∈ [-30.8, -27.04]`, `z ∈ [9.40, 10.12]`
  - south return: `x ∈ [-30.8, -27.04]`, `z ∈ [13.88, 14.60]`
- One top mesh, `bar_counter_top`: an `ExtrudeGeometry` from a single U-shaped `THREE.Shape`. The outline is the union of the three blocks, grown by `0.08` on the patron faces (`x = -27.04`, `z = 9.40`, `z = 14.60`) and flush on the inner faces and at `x = -30.8`. Depth is `0.08`, rotated to lie flat at y 1.0–1.08, with mitred outer corners. Use mahogany `0x5c2e17`, roughness `0.28`.
- One front panel mesh, `bar_counter_front_panel`: an `ExtrudeGeometry` of a 0.04-thick U band hugging the three patron faces. It is `0.62` tall and centred at y `0.54`, with no separate overlapping boxes.
- One brass footrail, `bar_counter_footrail`: a `TubeGeometry` (radius `0.025`) along a `CurvePath`. The path runs 0.10 m outside the patron faces at y `0.22`, with `QuadraticBezierCurve3` rounded corners of radius `0.12`.
- An amber LED strip: the same path at y `0.98`, 0.03 m inside the top edge, radius `0.015`.
- Keep the tap tower, the brass brackets and the pint glasses. The tap tower stays where it renders today, at world `(-27.5, 13.2)` on the front run: the old local `x = -1.2` is rotated by `π/2`. The bartender ray at `z = 12` stays clear.
- The group origin stays at `(counterX, 0, counterZ)` with `rotation.y = 0`. Build all geometry in group-local coordinates (world − origin).
- Colliders: exactly 3 `physics.addStaticBox` calls matching each body plus its patron-side overhang, `hy = 0.55` centred at y `0.55`:
  - front `x ∈ [-27.76, -26.96]`, `z ∈ [10.12, 13.88]`
  - north `x ∈ [-30.8, -26.96]`, `z ∈ [9.32, 10.12]`
  - south `x ∈ [-30.8, -26.96]`, `z ∈ [13.88, 14.68]`

  Register the single group as one occluder.

- [ ] **Step 1:** Write failing tests in `tests/world/world.test.ts`. Use the `buildArcade()` harness from the `V2C-3B Claw Machines & stall privacy (Task 5)` describe, which spies `addStaticBox`.
  - `AssetRegistry.instantiate('bar_counter')` contains exactly one mesh named `bar_counter_top` and exactly 3 meshes matching `bar_counter_body_*`.
  - The world-space `Box3`s of the bodies overlap pairwise by ≤ `1e-6` m³.
  - Each return touches the front body (face gap ≤ `1e-4`).
  - The top's bounding box spans `x ∈ [-30.8, -26.96]` and `z ∈ [9.32, 14.68]` (±0.01) and lies within y `[0.999, 1.081]`.
  - No other mesh's top face lies within ±0.005 of y `1.08` inside the top's XZ bounds (no z-fighting).
  - `staticBoxes` contains the 3 boxes above (±0.01) and no box centred at `x = -29.1, z = 9.78 / 14.22` (the old wings are gone).
  - Update the existing Token Tap test so that:
    - `counterX − counterHalfX = −27.76` is greater than the bartender front `−27.9`
    - the walk-up distance stays below `2.2`
    - the stool z values lie in `[frontMinZ − 0.3, frontMaxZ + 0.3]`
- [ ] **Step 2:** Rebuild `buildBarCounter()` and update the bar block in `scene.ts`.
- [ ] **Step 3:** Update `solidObstacles` in `tests/world/npcs.test.ts`:
  - `bar_counter`: `-27.76..-26.96 × 10.12..13.88`
  - `bar_north_return`: `-30.8..-26.96 × 9.32..10.12`
  - `bar_south_return`: `-30.8..-26.96 × 13.88..14.68`

  Confirm that zero nav edges hit them, and that `bartender` is still reachable (interact ray from `x = -26.6, z = 12` hits `bartender` first in the existing interactables test pattern).
- [ ] **Step 4:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): rebuild Token Tap bar as one seamless U-shaped counter with matching colliders`).

---

### Task 4: Shared Character Rig — Guards Use the NPC Body & a Speed-Scaled Walk Cycle

**Files:**
- Create: `src/world/characterRig.ts`
- Modify: `src/world/assets.ts` (refactor `buildCustomerNpc()` around line 3293 into `buildHumanoid(look)`; `buildSecurityGuard()` around line 3008 becomes a guard look of `buildHumanoid`)
- Modify: `src/world/npcs.ts` (`NpcManager.applyVisualAnimation` uses `characterRig`)
- Modify: `src/world/securityGuards.ts` (keep rig refs per mesh, animate legs and arms from actual speed, dedupe disposal)
- Test: `tests/world/securityGuards.test.ts`, `tests/world/npcs.test.ts`, `tests/world/world.test.ts` (asset smoke)

**Interfaces:**
- `assets.ts` exports:
  ```ts
  export interface HumanoidLook {
    shirt: number; pants: number; hat: number; skin?: number; accent?: number;
    headwear: 'cap' | 'security_cap' | 'none';
    guardTrim?: boolean;
  }
  export function buildHumanoid(look: HumanoidLook): THREE.Group
  ```
  - It is the existing customer body unchanged: legs as hip pivots `left_leg` / `right_leg` at y `0.72`, arms as shoulder pivots `left_arm` / `right_arm` at y `1.22`, torso `0.46 × 0.56 × 0.24`, head `0.3` box at y `1.46`.
  - It keeps the `tintRole` `'shirt'` / `'hat'` user data and `userData.shirtMaterial` / `hatMaterial` / `pantsMaterial`.
  - `buildCustomerNpc()` becomes `buildHumanoid({ shirt: 0x3a86ff, pants: 0x262c3d, hat: 0xff006e, headwear: 'cap' })`. The customer tint path in `cloneAndTintCustomerMesh` must keep working byte-for-byte.
- Guard look (`buildSecurityGuard()`):
  ```
  shirt 0x1b2a5c (dark navy), pants 0x101a3a, hat 0x101a3a, accent 0xffce48 (yellow),
  headwear 'security_cap', guardTrim true
  ```
  - `security_cap`: a `0.33 × 0.12 × 0.31` crown, a `0.30 × 0.03 × 0.16` stiff brim, a `0.335 × 0.03 × 0.315` yellow hat band, and a `0.06 × 0.06 × 0.01` yellow cap badge on the front.
  - `guardTrim`:
    - a yellow chest badge `0.07 × 0.09 × 0.015` at `(0.12, 1.10, 0.125)`
    - a yellow epaulette `0.14 × 0.03 × 0.15` on each sleeve, parented to the arm pivots so it swings with the arms
    - a black belt `0.48 × 0.06 × 0.25` at y `0.74` with a yellow buckle
    - a small flashlight on the `right_arm` pivot

  No `tintRole` on guard meshes. Remove the old block-figure `buildSecurityGuard` body entirely; AssetId `'security_guard_npc'` stays.
- `src/world/characterRig.ts` (imports only `type * as THREE`):
  ```ts
  export const BASE_WALK_SPEED_MPS = 1.6;
  export const WALK_PHASE_PER_METER = 7 / 1.6; // 4.375 rad/m — matches the old Math.sin(animPhase * 7) at 1.6 m/s
  export const MAX_PHASE_RATE = 30;
  export function walkPhaseRate(speedMps: number): number   // min(MAX, speed * WALK_PHASE_PER_METER), 0 for speed < 0.05
  export function strideAmplitude(speedMps: number): { leg: number; arm: number; bob: number }
  //   speed ≤ 1.6 → { 0.45, 0.35, 0.05 }; speed ≥ 6.8 → { 0.80, 0.70, 0.08 }; linear between
  export interface CharacterRig { root; leftLeg; rightLeg; leftArm; rightArm } // Object3D | null
  export function findRig(root: THREE.Object3D): CharacterRig
  export function applyWalkPose(rig: CharacterRig, phase: number, speedMps: number, x: number, z: number): void
  //   stride = sin(phase); legs ±stride*leg; arms ∓stride*arm; root y = |stride|*bob; speed < 0.05 → neutral pose at y 0
  ```
- `NpcManager`:
  - Roaming uses `applyWalkPose` with `speed = WALK_SPEED_MPS (1.6)`, advancing `animPhase` by `dt * walkPhaseRate(1.6)`. The pose must look identical to today.
  - The `playing_machine` and `lounging` poses are unchanged.
- `SecurityGuardManager`:
  - `create()` stores `rigs = meshes.map(findRig)` and `phases: number[]`.
  - In `update()`, record `(x, z)` before `this.move(g, dt)`, then `speed = distance / dt`, `phase += dt * walkPhaseRate(speed)`, then `applyWalkPose(rig, phase, speed, g.x, g.z)` and set the yaw.
  - Patrol speed is `1.8` m/s and pursuit or investigation is `6.8` m/s, so a sprinting guard's legs cycle about 4.25× faster with larger strides.
  - The searching spin (no translation) gives the neutral pose.
  - `dispose()` dedupes geometries and materials through `Set`s like `NpcManager.dispose`.

- [ ] **Step 1:** Write failing tests:
  - New `tests/world/characterRig.test.ts`:
    - `walkPhaseRate(1.6) ≈ 7`, `walkPhaseRate(6.8) ≈ 29.75`, `walkPhaseRate(0) === 0`, and the cap is 30.
    - Amplitude endpoints and midpoint.
    - `applyWalkPose` on `findRig(buildHumanoid(...))` rotates `left_leg.rotation.x` and `right_leg.rotation.x` opposite each other, and leaves them at 0 when the speed is 0.
  - In `tests/world/securityGuards.test.ts`:
    - Use a real asset registry: `new AssetRegistry()` instead of the empty-group stub, in a new test only.
    - A guard mesh has `left_leg`, `right_leg`, `left_arm` and `right_arm`, plus meshes using `0x1b2a5c` and `0xffce48`.
    - After `update(0.1, …)` while patrolling, the leg rotation is non-zero.
    - When pursuing, the per-update phase delta is ≥ 3.5× the patrol delta.
    - `dispose()` calls each geometry's `dispose` exactly once (spy).
  - In `tests/world/npcs.test.ts`, add one assertion that customer tinting still recolours `torso` and the cap.
- [ ] **Step 2:** Implement `characterRig.ts`, `buildHumanoid` and the guard look, then update `NpcManager` and `SecurityGuardManager`.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): guards share the NPC humanoid rig with navy/yellow uniform, security cap and speed-scaled walk cycle`).

---

### Task 5: Rebindable Keybinds — Pure Binding Map, Esc Settings Section, Live Prompts

**Files:**
- Create: `src/ui/keybinds.ts`
- Modify: `src/ui/pauseMenu.ts` (`PauseMenuModal`: Controls section)
- Modify: `src/world/scene.ts` (only the `ArcadeWorld` input code: `onKeyDownBound` / `onKeyUpBound` around line 656, `updateMovement` around line 3201, plus a new `setKeyBindings()`)
- Modify: `src/stealthFlow.ts` (`pickpocketPrompt` stays `[Hold E] …`; formatting happens at display time)
- Modify: `src/main.ts` (load and save bindings, `keydown` / `keyup` matching, prompt formatting, title controls text)
- Modify: `src/style.css` (`.pause-keybinds`, `.pause-keybind-row`, `.is-capturing`)
- Test: `tests/ui/keybinds.test.ts` (new), `tests/ui/uiViews.test.ts` (pause menu)

**Interfaces (`src/ui/keybinds.ts`, pure):**
```ts
export type KeyAction = 'moveForward' | 'moveBack' | 'moveLeft' | 'moveRight' | 'sprint' | 'jump' | 'interact' | 'inventory';
export const KEY_ACTIONS: readonly { id: KeyAction; label: string }[]; // 'Move Forward','Move Back','Move Left','Move Right','Sprint','Jump','Interact','Inventory'
export type KeyBindings = Readonly<Record<KeyAction, string>>;
export const DEFAULT_KEY_BINDINGS: KeyBindings; // KeyW KeyS KeyA KeyD ShiftLeft Space KeyE KeyI
export const KEYBINDS_STORAGE_KEY = 'payToWork.keybinds';
export const KEYBINDS_VERSION = 1;
export const RESERVED_CODES: ReadonlySet<string>; // 'Escape', 'MetaLeft', 'MetaRight'
export function normalizeCode(code: string): string; // ShiftRight→ShiftLeft, ControlRight→ControlLeft, AltRight→AltLeft
export function rebind(b: KeyBindings, action: KeyAction, code: string): KeyBindings;
//   normalised; reserved or empty → unchanged; same as current → unchanged; if another action has it → swap
export function matchesAction(b: KeyBindings, action: KeyAction, code: string): boolean; // compares normalised codes
export function keyLabel(code: string): string;
//   KeyE→'E', Digit1→'1', Space→'Space', ShiftLeft→'Shift', ControlLeft→'Ctrl', AltLeft→'Alt',
//   ArrowUp→'↑' (and the other arrows), Numpad5→'Num 5', otherwise the raw code
export function formatPrompt(prompt: string, b: KeyBindings): string;
//   replaces every '[E]' with `[${keyLabel(b.interact)}]` and '[Hold E]' with `[Hold ${…}]`
export function controlsSummary(b: KeyBindings): string;
//   e.g. 'WASD Move · Shift Sprint · Space Jump · Mouse Look · E Interact · I Inventory · Esc Pause'
//   (movement shown as the 4 labels joined when not WASD)
export function loadKeyBindings(storage: Pick<Storage, 'getItem'> | null): KeyBindings;
//   try/catch; JSON must be { version: 1, bindings }; each known action must be a non-empty, non-reserved string;
//   any duplicate normalised code or any invalid entry → return DEFAULT_KEY_BINDINGS (whole map); unknown keys ignored
export function saveKeyBindings(storage: Pick<Storage, 'setItem'> | null, b: KeyBindings): void; // try/catch, never throws
```

**Wiring:**
- `ArcadeWorld.setKeyBindings(b)` stores the map, and `keys` stores `normalizeCode(e.code)`.
  - `updateMovement` uses the bound codes for forward, back, left, right and jump, and `sprint` replaces `ShiftLeft || ShiftRight`.
  - `onKeyDownBound` calls `preventDefault()` for the bound jump code instead of the literal `'Space'`.
  - The default bindings are set in the constructor so existing tests keep passing.
- `PauseMenuModal`:
  - `open(sensitivity, volume, bindings)` adds a "Controls" section listing `KEY_ACTIONS` rows: a label and a button showing `keyLabel`. A fixed, disabled row reads `Pause / Back — Esc (fixed)`.
  - Clicking a row's button enters capture: the button text becomes `Press a key… (Esc to cancel)` and gets the `.is-capturing` class.
  - A `window` `keydown` listener registered with `{ capture: true }` handles the capture. It calls `preventDefault()` and `stopImmediatePropagation()`. `Escape` cancels the capture. Any other code calls `callbacks.onRebind(action, code)`.
  - A `Reset to Defaults` button calls `callbacks.onResetKeybinds()`.
  - `setKeyBindings(b)` refreshes the labels. `isCapturingKey()` is exposed.
  - `close()` and `unmount()` cancel the capture and remove the listener.
  - `PauseMenuCallbacks` adds `onRebind(action, code)` and `onResetKeybinds()`.
- `src/main.ts`:
  - `let keyBindings = loadKeyBindings(typeof localStorage === 'undefined' ? null : localStorage)` at bootstrap, followed by `world.setKeyBindings(keyBindings)`.
  - `onRebind`: `keyBindings = rebind(...)`, then save, `world.setKeyBindings`, `pauseMenu.setKeyBindings`.
  - Reset sets `DEFAULT_KEY_BINDINGS` and runs the same updates.
  - Replace every `event.code === 'KeyE'` check (the `keyup` handler, the `eKeyHeld` set and the dispatch guard `if (event.code !== 'KeyE') return;`) with `matchesAction(keyBindings, 'interact', event.code)`.
  - The `mode === 'pause'` Esc branch returns early if `pauseMenu.isCapturingKey()`. This is a belt-and-braces check, since the capture listener already stops propagation.
  - `promptText` passes through `formatPrompt(…, keyBindings)`, covering both pickpocket and `currentHit.prompt`.
  - The title `controls.textContent = controlsSummary(keyBindings)`.

  Decision: Left and Right modifier variants are treated as one binding. This keeps today's "either Shift sprints" behaviour without adding multi-key bindings.

- [ ] **Step 1:** Write failing tests in `tests/ui/keybinds.test.ts`:
  - Defaults.
  - `rebind` swaps on conflict (`interact → KeyW` makes `moveForward` become `KeyE`).
  - `rebind` ignores `Escape` and `MetaLeft`.
  - `ShiftRight` normalises to `ShiftLeft` and conflicts with sprint.
  - `matchesAction(…, 'sprint', 'ShiftRight')` is true.
  - `keyLabel` table.
  - `formatPrompt('[E] Open Stall Door', {...interact: 'KeyF'})` gives `[F] Open Stall Door`, and `[Hold E] Pickpocket` gives `[Hold F] Pickpocket`.
  - `loadKeyBindings` falls back to defaults for: `null` storage, a throwing `getItem`, invalid JSON, `version: 2`, a non-string entry, a reserved code, and duplicates.
  - A valid round trip through a fake storage.
  - `saveKeyBindings` swallows a throwing `setItem`.
- [ ] **Step 2:** Write failing pause-menu tests in `tests/ui/uiViews.test.ts` using `tests/ui/mockDom.ts` (give the mock document a `defaultView` `EventTarget` as `tests/ui/pickpocketAndWardrobe.test.ts` does):
  - 8 action rows and 1 fixed Esc row.
  - Clicking `Interact` and dispatching a `keydown` `{ code: 'KeyF' }` calls `onRebind('interact', 'KeyF')`, and the event is stopped.
  - Esc during capture cancels without calling `onRebind`.
  - `Reset to Defaults` calls `onResetKeybinds`.
  - No `innerHTML` assignments.
- [ ] **Step 3:** Implement `keybinds.ts`, the pause menu Controls section and the `ArcadeWorld` input changes, then wire up `main.ts`. Add a `tests/world/world.test.ts` case: with `setKeyBindings({...DEFAULT, moveForward: 'ArrowUp'})`, the `updateMovement` input reads `ArrowUp` and ignores `KeyW`. Use the existing world stub pattern with a physics stub whose `movePlayer` records the delta.
- [ ] **Step 4:** Run `npx vitest run tests/ui/ tests/world/world.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(ui): rebindable keybinds with swap-on-conflict, persisted settings and live key prompts`).

---

### Task 6: Witnessed Disguise Changes — Open-Door Changes, Full Witness Matrix & Disguise Palettes

**Files:**
- Modify: `src/sim/wardrobe.ts` (`DISGUISES` gains a `palette` per disguise)
- Modify: `src/stealthFlow.ts` (`stallChangeOutcome`)
- Modify: `src/world/interactables.ts` (`getStallMirrorHit` no longer requires a closed door)
- Modify: `src/world/npcs.ts` (`findWitness`; `hasWitness` delegates to it)
- Modify: `src/main.ts` (`restroomCustomerWitness` → `findCustomerWitness`, `settleWardrobe`, `openWardrobe`, the `getStallMirrorHit` call in `tick`)
- Test: `tests/ui/stealthFlow.test.ts`, `tests/minigames/clawMachine.test.ts` (the `getStallMirrorHit` cases), `tests/world/securityGuards.test.ts` (witness), `tests/sim/crimeAndWardrobe.test.ts`

**Current state (verified):**
- `getStallMirrorHit(insideStallDoor, doorClosed, aimedHit)` returns `[E] Change Disguise` only when `doorClosed`. Changes therefore happen only behind closed doors, where witnesses are nearly impossible.
- `restroomCustomerWitness` limits witnesses to NPCs in the same annex.
- `stallChangeOutcome` sets `alertGuards: customerWitness && !guardSees`.

**Interfaces:**
- `DISGUISES: Record<DisguiseId, { name; icon; palette: DisguisePalette }>`, where `export interface DisguisePalette { shirt: number; pants: number; hat: number; accent: number }`:

  | Disguise | shirt | pants | hat | accent |
  | --- | --- | --- | --- | --- |
  | `default` | `0xd62839` | `0x1d2433` | `0xd62839` | `0xffd166` |
  | `trench_coat` | `0x8a6a3f` | `0x2b2b2b` | `0x4a3b2a` | `0x1a1a1a` |
  | `neon_shades` | `0xff2bd6` | `0x7b2cff` | `0x00e5ff` | `0x111111` |
  | `chef_hat` | `0xf5f5f5` | `0x3c3c3c` | `0xffffff` | `0xe63946` |
  | `tourist_shirt` | `0xff9f1c` | `0xd9c48f` | `0xf2e3b3` | `0x2ec4b6` |
  | `fake_mustache` | `0x1f2a44` | `0x14161f` | `0x3b2414` | `0x3b2414` |
  | `mascot_head` | `0xffd700` | `0xffd700` | `0xffc300` | `0xb8860b` |

- `getStallMirrorHit(insideStallDoor: DoorInteractableId | null, aimedHit)`. The `doorClosed` parameter is removed. Aiming at any door still returns the door hit, so the player can close it first.
- `stallChangeOutcome({ guardSees, customerWitness })` returns `{ markWanted: guardSees || customerWitness, alertGuards: guardSees || customerWitness, seenBy: guardSees ? 'security' : customerWitness ? 'customer' : null }`.
- `NpcManager.findWitness(eye, world, excludeId?, filter?): string | null` keeps the same cone, range and LOS rules, and the same exclusions (`distracted`, `playing_machine`). It returns the first witness id. `hasWitness` returns `findWitness(...) !== null`.
- `main.ts`:
  - `findCustomerWitness(eye)` calls `npcManager.findWitness(eye, world.getInteractableManager())` with no same-annex filter.
  - `settleWardrobe(disguiseId)` re-checks at selection time: `stall.insideStall`, `guardSees = guards?.hasLineOfSight(eye)`, `witnessId = findCustomerWitness(eye)`.
  - It dispatches `EQUIP_DISGUISE`, then on `markWanted` dispatches `MARK_OUTFIT_WANTED` and calls `guards?.alert(eye)`.
  - If `witnessId`, it calls `npcManager.turnToward(witnessId, eye)`.
  - Toasts:
    - customer: `Someone saw you change! Security has your new look.`
    - security: `Security saw you change! This look is burned.`
    - clean: keep the existing clean and still-remembered toasts
  - `openWardrobe` computes `witnessed` the same way, so the modal's "Witness spotted!" and "Door open!" notices are live.
  - The `tick` call becomes `getStallMirrorHit(stall.insideStall ? stall.doorId : null, currentHit)`.

  Decision: the same-restroom filter is dropped. The 8 m range, the facing cone and the raycast LOS already stop witnesses from seeing through walls, and an NPC outside a wide-open restroom door genuinely can see the player.

- [ ] **Step 1:** Write failing tests:
  - In `tests/ui/stealthFlow.test.ts`, the full matrix as `it.each` over `{guardSees, customerWitness}` × 4. Expected `markWanted` / `alertGuards` / `seenBy`: `ff → false/false/null`, `tf → true/true/'security'`, `ft → true/true/'customer'`, `tt → true/true/'security'`.
  - In `tests/minigames/clawMachine.test.ts`, the new `getStallMirrorHit` signature:
    - inside a stall with no aim → the mirror hit
    - aiming at a door → the door
    - not in a stall → passthrough
    - `south_stall_door_4` → `south_stall_mirror_4`
  - In `tests/world/securityGuards.test.ts`:
    - `findWitness` returns the id of a facing NPC within 8 m.
    - It returns `null` for an NPC behind, beyond 8 m, or distracted.
    - It returns `null` when a closed stall door pivot (registered door interactable) blocks LOS, and the id once the door pivot is rotated open (`rotation.y = -π/2`).
  - In `tests/sim/crimeAndWardrobe.test.ts`, every `DisguiseId` has a palette of 4 integers in `[0, 0xffffff]` and all 7 shirt colours are distinct.
- [ ] **Step 2:** Implement the palettes, `stallChangeOutcome`, `getStallMirrorHit`, `findWitness` and the `main.ts` changes. Remove `restroomCustomerWitness`.
- [ ] **Step 3:** Run `npx vitest run tests/ui/ tests/minigames/clawMachine.test.ts tests/world/securityGuards.test.ts tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(stealth): allow open-door stall changes, report any witness to security, and add disguise palettes`).

---

### Task 7: Inventory Modal (`I`) & Disguise Discoverability

**Files:**
- Create: `src/ui/inventoryModel.ts` (pure)
- Create: `src/ui/inventoryModal.ts` (`InventoryModal`, safe-DOM)
- Modify: `src/ui/hud.ts` (`HudUpdateOptions.hint?: string | null` and a `.hud-hint` line under the prompt)
- Modify: `src/style.css` (`.inventory-panel`, `.inventory-section`, `.inventory-equip[disabled]`, `.hud-hint`)
- Modify: `src/main.ts` (`StealthMode` adds `'inventory'`; `openInventory`; key handling; stall hint; first-unlock tip)
- Test: `tests/ui/inventory.test.ts` (new)

**Interfaces:**
- `buildInventoryView(state: GameState, playerId: PlayerId, ctx: { insideStall: boolean; pursued: boolean }): InventoryView`:
  ```ts
  interface InventoryView {
    items: { label: string; value: string }[];
    outfit: { id: DisguiseId; icon: string; name: string; wanted: boolean; pursued: boolean };
    disguises: { id: DisguiseId; icon: string; name: string; owned: boolean; equipped: boolean; wanted: boolean; canEquip: boolean }[];
    equipHint: string | null; // 'Change in a restroom stall' when !insideStall, else null
  }
  ```
  - `items`, in order:
    - `Cash $X.XX`
    - `Tickets N / Quota Q`
    - `Hot Loot` (`$X.XX + N Tickets — returned if caught`), only when `crime.stolenCashCents + crime.stolenTickets > 0`
    - `Loan Debt $X.XX`, when `loan.debtCents > 0`
    - `Corporate Espresso — active this shift`, when `barBuffs.espressoActive`
    - `Liquid Luck — N plays`, when `> 0`
    - one row per `UPGRADES` entry with `state.upgrades[id] > 0`: `Name Lv L/Max`
  - `disguises` lists all 7 `DISGUISES` in declaration order.
  - `canEquip = owned && !equipped && ctx.insideStall && state.phase === 'shift'`.
- `InventoryModal.mount(container, view, finish: (id: DisguiseId | null) => void)`:
  - Three sections: "Items", "Wearing" (with a `WANTED` / `PURSUED` badge), and "Disguises".
  - Locked disguises render a disabled `🔒 Locked — win it from a Prize Claw` button.
  - Owned disguises render `Equip` (disabled when `!canEquip`), followed by `equipHint`.
  - A `Close (Esc / I)` button.
  - `handleEscape()` finishes `null`. `unmount()` removes the root.
  - Use the same `stealth-overlay` / `stealth-panel` classes as `WardrobeModal`.
- `main.ts`:
  - `openInventory()` returns unless `mode === 'walking'` and a world exists.
  - It computes `insideStall` from `world.getPlayerStallState(world.getPlayerPosition())` and calls `openStealth<DisguiseId | null>('inventory', null, finish => ({ mount, handleEscape, unmount }), (id, forced) => { if (id && !forced) settleWardrobe(id); })`.
  - `settleWardrobe` from Task 6 re-checks the stall and witnesses, so the equip rules and outcomes are identical to the E wardrobe.
  - In the `keydown` handler, after the `Escape` block and before the interact check:
    - `matchesAction(keyBindings, 'inventory', event.code)` with `mode === 'walking'` opens the Inventory.
    - The same key with `mode === 'inventory'` calls `stealth.escape()` (toggle close).
  - The existing stealth Esc branch (`if (stealth && mode === stealth.mode)`) already closes it without Pause. `openStealth` sets `overlayReleasedLock`, so the pointer-lock release cannot open Pause.
- Discoverability:
  - In `tick`, while `mode === 'walking'`, `state.phase === 'shift'` and `stall.insideStall`, pass `hint: \`Press [${keyLabel(keyBindings.inventory)}] to change disguise\`` to `hud.update`. Otherwise pass `null`.
  - The contextual prompt stays `[E] Change Disguise`, formatted by Task 5.
  - In `settleClaw`, when a prize unlocks and the module-level `let disguiseTipShown = false` is still false, set it and queue a second toast 5.6 s after the prize toast: `New disguise! Step into any restroom stall and press [${interact}] or open your Inventory [${inventory}] to change.` Use `keyLabel` on the live bindings.

  Decision: the Inventory reuses `openStealth`, so Esc, pointer lock, timer expiry, `handleShiftEnded` and `handleRestartRun` teardown come for free. The E-key `WardrobeModal` stays as the quick path, and both settle through `settleWardrobe`.

  Decision: the first-unlock tip is shown once per page session and not persisted, so a fresh run on a new visit gets the tip again.

- [ ] **Step 1:** Write failing tests in `tests/ui/inventory.test.ts`:
  - `buildInventoryView` with:
    - default state → items contain Cash and Tickets but no Hot Loot
    - with stolen loot → a Hot Loot row
    - an upgrade at level 2 → `Sticky Fingers Lv 2/2`
    - the wanted equipped outfit → `outfit.wanted`
    - outside a stall → every `canEquip` false and `equipHint === 'Change in a restroom stall'`
    - inside a stall during the shift → owned, non-equipped disguises `canEquip` true
    - locked disguises → `owned` false
  - `InventoryModal` with mock DOM:
    - 3 section headings.
    - Equip buttons disabled outside a stall, with the hint text present.
    - Clicking an enabled Equip calls `finish('chef_hat')` exactly once.
    - `handleEscape` calls `finish(null)`.
    - Locked rows are disabled.
    - No `innerHTML`.
  - HUD: `hud.update(..., { hint: 'Press [I] to change disguise' })` renders the text, and `hint: null` hides it.
- [ ] **Step 2:** Implement `inventoryModel.ts`, `inventoryModal.ts`, the HUD hint and the CSS.
- [ ] **Step 3:** Wire up `main.ts` (mode, keys, hint, tip). In `tests/ui/stealthFlow.test.ts`, add a test that `createStealthSession` forfeits an open inventory session with `null` on forfeit. This documents the teardown contract.
- [ ] **Step 4:** Run `npx vitest run tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(ui): inventory modal with items, outfit and disguise collection, stall change hint and first-unlock tip`).

---

### Task 8: Customer Restroom Visits — Restroom Nav, Auto-Opening Outer Doors & Locked Occupied Stalls

**Files:**
- Create: `src/world/restroomTraffic.ts` (pure)
- Modify: `src/world/scene.ts`:
  - export `createCustomerNavigationGraph()` next to `createArcadeNavigationGraph()`, around line 60
  - the `InteractiveDoorEntry` fields
  - `toggleDoor`, around line 3009
  - new `setStallDoorState`, `isDoorLocked`, `getLockedDoors`, `updateRestroomDoorTraffic`, `getStallDoorCenter`, `getCustomerNavigationGraph`
- Modify: `src/world/npcs.ts` (stall-visit states in `stepNpcAgent` / `NpcManager`; restroom nodes excluded from roaming and spawning; `findWitness` excludes `using_stall`; optional `rng` injection)
- Modify: `src/world/interactables.ts` (`InteractableContext.lockedDoors`; `Stall Occupied` prompt)
- Modify: `src/main.ts` (create NPCs with the customer graph; per-frame player-stall sync and door traffic; locked-door E handling)
- Test: `tests/world/restroomTraffic.test.ts` (new), `tests/world/npcs.test.ts`, `tests/world/world.test.ts`

**Restroom nav nodes:**
- Build the nodes in the West-annex layout frame, using `STALL_ZS = [-14.8, -12.9, -11.0, -9.1, -7.2]` and `STALL_CENTER_X = -36.65`:
  - entry `E = (-32.2, -10.5)`
  - spine `S_k = (-33.4, STALL_ZS[k])`, chained S0–S1–S2–S3–S4; E links to S2 and S3
  - stall interior `T_k = (-36.3, STALL_ZS[k])`, linked only to `S_k`
- These nodes clear the vanity (`x ∈ [-32.08, -31.36]`, `z ∈ [-8.82, -5.58]`), the partitions (`z = sz ± 0.65`) and the toilet (`x ≤ -36.73`).
- West nodes use the layout coordinates as-is. For the South annex, add `fromAnnexLayout(x, z, true)`, the inverse of `toAnnexLayout`: `world.x = z + 9.5`, `world.z = -8 - x`. This gives E south = `(-1.0, 24.2)`, S_k = `(sz + 9.5, 25.4)` and T_k = `(sz + 9.5, 28.3)`.
- `createCustomerNavigationGraph()` returns a copy of the 37 base nodes plus 22 restroom nodes (indices 37–58).
  - Each restroom node is tagged `zone: 'west_restroom' | 'south_restroom'`, and each T node also gets `stallId` (`stall_door_k` / `south_stall_door_k`).
  - West E is linked both ways to base node 26 `(-27.5, -10.5)`, and South E to base node 15 `(-1.0, 18.0)`.
  - `WaypointNode` / `WaypointXZ` gain optional `zone?` and `stallId?`.
  - `createArcadeNavigationGraph()` and `SecurityGuardManager` stay untouched.

**`src/world/restroomTraffic.ts` (pure):**
```ts
export type StallDoorId = `${'' | 'south_'}stall_door_${0 | 1 | 2 | 3 | 4}`;
export const ALL_STALL_DOOR_IDS: readonly StallDoorId[]; // 10
export const RESTROOM_VISIT_CHANCE = 0.12;
export const OUTER_DOOR_NPC_RADIUS_M = 2.0;
export const OUTER_DOOR_PLAYER_CLEAR_M = 1.2;
export const STALL_DOOR_PLAYER_CLEAR_M = 0.9;
export function rollStallSeconds(rng: () => number): number; // 6 + rng() * 9
export function resolveOuterDoorOpen(i: { playerOpen: boolean; npcNear: boolean; playerInSwing: boolean; currentlyOpen: boolean }): boolean;
//   playerOpen || npcNear || (currentlyOpen && playerInSwing)
export class StallOccupancy {
  setPlayerStall(id: StallDoorId | null): void;
  freeStalls(): StallDoorId[];                 // not reserved, not occupied, not the player's
  pickFree(rng): StallDoorId | null;
  reserve(id, npcId): boolean;                 // fails if reserved/occupied/player's
  occupy(id, npcId): boolean;                  // only the reserving npc; fails if player's stall
  release(id, npcId): void;                    // clears reservation/occupancy held by npcId
  isLocked(id): boolean;                       // occupied by an NPC
  lockedIds(): ReadonlySet<StallDoorId>;
  holderOf(id): string | null;
}
```

**`ArcadeWorld` doors:**
- `InteractiveDoorEntry` gains `playerOpen: boolean`, `locked: boolean` and `outer: boolean` (true for `restroom_door` / `south_restroom_door`).
- `toggleDoor(id)`:
  - On a locked door, return `entry.isOpen` without changing anything.
  - On an outer door, flip `playerOpen` and recompute.
  - On a stall door, behave as today.
  - In all cases, keep the `physics.setColliderEnabled(entry.collider, !entry.isOpen)` invariant.
- `setStallDoorState(id, open, locked)` sets `isOpen` and `locked` and updates the collider.
- `updateRestroomDoorTraffic(agents: readonly { x: number; z: number }[], player: { x: number; z: number })`:
  - Runs per outer door, with doorway centres at West `(-31.0, -10.5)` and South `(-1.0, 23.0)`.
  - `npcNear` is any customer agent within `2.0` m. `playerInSwing` means the player is within `1.2` m.
  - Applies `resolveOuterDoorOpen` and updates the collider only when the state changes.
- `getStallDoorCenter(id)` returns the West layout point `(-35.93, sz)`, mapped through `fromAnnexLayout` for the South annex.
- `getLockedDoors()` returns the set of locked door ids.
- `ArcadeWorld.update` passes `lockedDoors` into the interactables context.

**NPC stall visits:**
- `NpcActivity` adds `'using_stall'`, and `NpcAgentState` adds `targetStallId: StallDoorId | null`.
- `stepNpcAgent` gains a trailing optional `restroom?: NpcRestroomContext`:
  ```ts
  { occupancy: StallOccupancy;
    canCloseStall(id): boolean;   // player not inside and > 0.9 m from its door centre
    setStallDoor(id, open: boolean, locked: boolean): void }
  ```
  1. **Choose.** In `pickNextDestination`, if `restroom` is present and `rng() < RESTROOM_VISIT_CHANCE`:
     - `id = occupancy.pickFree(rng)`.
     - If `id` and `occupancy.reserve(id, npc.id)`: `setStallDoor(id, true, false)` (open it so the NPC visibly walks in), set `targetStallId = id`, and route with `assignNpcRoute` to the T node whose `stallId === id`.
     - Random roaming (`pickFreeWaypoint`) only picks nodes without `zone`.
  2. **Arrive** at T (roaming, empty path, `targetStallId` set):
     - If `occupancy.occupy(id, npc.id) && restroom.canCloseStall(id)`: set `activity = 'using_stall'`, `stateTimer = rollStallSeconds(rng)`, `distracted = true`, face the door (`yaw` toward the door centre), and call `setStallDoor(id, false, true)`.
     - Otherwise: `release`, `targetStallId = null`, then `pickFreeWaypoint` (which leaves the restroom via BFS).
  3. **Using.** When `stateTimer ≤ 0`: `setStallDoor(id, true, false)`, `release`, `targetStallId = null`, `activity = 'roaming'`, `pickFreeWaypoint`.
- `NpcManager`:
  - `create(scene, assets, waypoints, cabinetAnchors, loanShark = null, rng = Math.random)` stores `rng` and passes it to every `stepNpcAgent`. Spawn indices skip `zone` nodes.
  - `update(dt, cabinet, restroom?)`.
  - `turnToward` is a no-op for `using_stall`. On an NPC walking to a reserved stall, it first calls `occupancy.release` and clears `targetStallId`.
  - `findWitness` and `findPickpocketTarget` skip `using_stall` agents.
- `InteractableManager.buildHit` for a door id in `context.lockedDoors` returns `{ prompt: 'Stall Occupied', actionable: false }`.
- `main.ts`:
  - `NpcManager.create(..., world.getCustomerNavigationGraph(), ...)`. Guards keep `world.getNavigationGraph()`.
  - Create one `StallOccupancy` at bootstrap.
  - Each frame, before `npcManager.update`:
    - `occupancy.setPlayerStall(stall.insideStall ? stall.doorId : null)`
    - `world.updateRestroomDoorTraffic(npcManager.getAgents(), world.getPlayerPosition())`
    - then `npcManager.update(dt, cabinet, { occupancy, canCloseStall: id => …, setStallDoor: (id, o, l) => world.setStallDoorState(id, o, l) })`
  - `canCloseStall` uses `getPlayerStallState` and `getStallDoorCenter`.
  - The `isDoorInteractableId(hitId)` E branch: if `world.isDoorLocked(hitId)`, play `sound.playLose()`, toast `Occupied! Someone's in there.`, and return.

  Decision: outer doors auto-open only for customer NPCs and only briefly (radius 2.0 m). A guard can pass or see through only during that window, because it reads live door state; guards never trigger the opening, which preserves the hiding ruling.

  Decision: there is no queueing at full stalls. An NPC only chooses a free stall, which keeps the state machine small and avoids crowds blocking the corridor.

- [ ] **Step 1:** Write failing tests in `tests/world/restroomTraffic.test.ts`:
  - `rollStallSeconds(() => 0) === 6` and `rollStallSeconds(() => 0.999…) < 15`.
  - The `resolveOuterDoorOpen` truth table, including "stays open while player in swing".
  - `StallOccupancy`:
    - `reserve` fails for the player's stall and for a stall another NPC holds.
    - `occupy` fails for a non-holder and once the player enters the reserved stall.
    - `release` frees the stall.
    - `lockedIds` only lists occupied stalls.
    - `pickFree` with seeded `rng`.
- [ ] **Step 2:** Write failing tests in `tests/world/npcs.test.ts`, all with seeded `rng`:
  - `createCustomerNavigationGraph()`:
    - Has 59 nodes, with symmetric neighbours.
    - Base nodes 0–36 are equal to `createArcadeNavigationGraph()` apart from the two added links on nodes 26 and 15.
    - The 10 T nodes carry unique `stallId`s.
  - An NPC with `rng` forcing a visit:
    - Reserves a stall, opens it, routes to T, then on arrival locks it (`setStallDoor(id,false,true)`) and enters `using_stall`.
    - After `rollStallSeconds` it unlocks and opens the door, releases the stall, and its next target has no `zone`.
  - With the player in the reserved stall, `occupy` fails and the NPC leaves without ever calling `setStallDoor(…, false, true)`.
  - With `canCloseStall` false, the NPC never locks the stall.
  - `turnToward` on a reserving NPC releases its reservation.
  - Random roaming over 500 seeded picks never targets a `zone` node.
  - Spawn positions are never `zone` nodes.
  - `findWitness` ignores a `using_stall` NPC that faces the player.
- [ ] **Step 3:** Write failing tests in `tests/world/world.test.ts` using the `buildArcade()` harness:
  - With every restroom and stall door pivot rotated open (`pivot.rotation.y = entry.openAngle`, then `updateMatrixWorld`), every edge of `createCustomerNavigationGraph()` passes `interactables.canWalk`.
  - With `stall_door_2` closed, the edge `S_2 → T_2` fails `canWalk`, and the West entry edge fails with `restroom_door` closed. This proves guards (who only use `canWalk`) cannot pass closed doors.
  - `setStallDoorState('stall_door_1', false, true)`:
    - makes `toggleDoor('stall_door_1')` a no-op
    - enables the collider
    - makes the interactables prompt `Stall Occupied` (not actionable)
  - `updateRestroomDoorTraffic`:
    - opens `restroom_door` for an agent 1.5 m away
    - closes it when the agent leaves
    - never closes it while the player is 1.0 m from the doorway centre
    - respects a player-opened door
- [ ] **Step 4:** Implement `restroomTraffic.ts`, the scene and door APIs, the NPC states, the interactables prompt and the `main.ts` wiring.
- [ ] **Step 5:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): customers visit restroom stalls via auto-opening doors and lock occupied stalls`).

---

### Task 9: Arcade TVs with Live Cards & WANTED Poster Portraits + Full Verification

**Files:**
- Create: `src/world/tvContent.ts` (pure)
- Create: `src/world/arcadeTvs.ts` (`ArcadeTvManager`, `TvPortraitRenderer`)
- Modify: `src/world/scene.ts`:
  - export `ARCADE_TV_PLACEMENTS`
  - create and place the TVs in `populateArcade` after the pillar loop (`// 12 Architectural Neon Pillars`, around line 2236)
  - add `setTvFeed()`
  - dispose in `dispose()`
- Modify: `src/main.ts` (build the feed each frame in `tick`)
- Test: `tests/world/tvContent.test.ts` (new), `tests/world/arcadeTvs.test.ts` (new), `tests/world/world.test.ts`

**`src/world/tvContent.ts` (pure; imports only `src/sim` config and types):**
```ts
export const TV_CARD_SECONDS = 8;
export interface TvCard { kind: 'shift' | 'jackpot' | 'specials' | 'news' | 'upgrades' | 'wanted'; title: string; lines: string[]; accent: string; disguiseId?: DisguiseId }
export const ARCADE_HEADLINES: readonly string[]; // ≥ 10 funny lines, e.g. 'LOCAL MAN STILL BELIEVES CLAW MACHINE IS FAIR', 'MANAGER DECLARES PIZZA PARTY; PIZZA NOT INCLUDED'
export function buildTvCards(state: GameState, playerId: PlayerId): TvCard[];
//   exactly 4, in order:
//   shift    — 'SHIFT N' / `${Math.ceil(timeRemainingSeconds/60)} MIN LEFT` / `TICKETS ${tickets} / ${quota}`
//              (pre-shift: 'CLOCK IN AT THE MANAGER BOOTH')
//   jackpot  — jackpotMachineId ? `JACKPOT: ${MACHINES[id].name}` : 'PRIZE COUNTER: TEAM UPGRADES',
//              plus up to 2 active EVENTS names
//   specials — 'TOKEN TAP SPECIALS' + 2 DRINKS names with $ prices + 'CASINO: HIGH-LOW DICE PAYS 4:1 ON 7'
//   news     — 'ARCADE NEWS' + ARCADE_HEADLINES[(shift * 7 + cycle) % len] where cycle is supplied by selectTvCard
//   upgrades — 'ON SALE AT THE PRIZE COUNTER' + up to 3 UPGRADES not maxed: `${name} — ${costs[level]} TKT`
export function selectTvCard(cards: TvCard[], tvIndex: number, elapsedSeconds: number): TvCard;
//   cycle = floor(elapsedSeconds / 8); card = cards[(cycle + tvIndex) % cards.length]
//   news cards get their headline resolved with this cycle (deterministic, no Math.random)
export function knownAppearance(wardrobe: PlayerState['wardrobe']): DisguiseId | null;
//   equipped if wanted, else the last entry of wantedOutfitsThisShift, else null
export function wantedPosterCard(disguiseId: DisguiseId): TvCard;
//   kind 'wanted', title 'WANTED', lines [DISGUISES[id].name, 'REWARD: 500 TICKETS', 'REPORT TO ARCADE SECURITY'], accent '#ff2a2a'
export function tvFeed(state, playerId, ctx: { pursued: boolean; elapsedSeconds: number }, tvCount = 8): { cards: TvCard[]; portrait: DisguiseId | null };
//   wanted = current outfit wanted || ctx.pursued; if wanted and knownAppearance → all TVs show that poster
//   (pursued with no wanted entry falls back to the equipped outfit); else per-TV selectTvCard
export function tvCardKey(card: TvCard): string; // kind|title|lines.join('|')|disguiseId
```

**`src/world/arcadeTvs.ts`:**
- `ArcadeTvManager`:
  - `constructor(portrait: TvPortraitRenderer | null)`.
  - `addTv(placement): THREE.Group`:
    - Bezel: `BoxGeometry(1.28, 0.76, 0.08)`, colour `0x111318`.
    - Screen: `PlaneGeometry(1.2, 0.675)` with `MeshBasicMaterial({ map: CanvasTexture(512 × 288) })`, 0.041 in front.
    - Portrait overlay: `PlaneGeometry(0.36, 0.36)` at local `(-0.33, 0.02, 0.043)`, sharing one `MeshBasicMaterial({ map: portrait.texture })`. It is visible only on wanted cards.
    - A mount bracket.
  - `update(feed)`: for each TV, if `tvCardKey(card) !== lastKey[i]`, redraw that canvas and set `texture.needsUpdate = true`.
    - Normal cards use a dark gradient background with the accent bar, the title in `bold 44px monospace` and the lines in `28px`.
    - The wanted card uses a red background, `WANTED` in `bold 64px`, and leaves the frame region for the portrait.
    - If `feed.portrait !== lastPortrait`, call `portrait.render(DISGUISES[id].palette)` once.
  - `dispose()` disposes every canvas texture, geometry and material it created, plus the portrait renderer.
- `TvPortraitRenderer`:
  - `constructor(renderer: Pick<THREE.WebGLRenderer, 'setRenderTarget' | 'render' | 'getRenderTarget'>)`.
  - Owns `new THREE.WebGLRenderTarget(256, 256)`, a mini `THREE.Scene` (hemisphere light plus a key light, background `0xb8b0a0`) and a `PerspectiveCamera(30, 1, 0.1, 10)` aimed at the head and torso (`y ≈ 1.3`).
  - `render(palette)`:
    - Disposes the previous figure.
    - Builds `buildHumanoid({ shirt, pants, hat, accent, headwear: 'cap' })` from Task 4.
    - Saves the current render target, renders into its own, then restores the saved target.
  - `texture` returns the render target's texture.
  - `dispose()` frees the render target and the figure.
- `ARCADE_TV_PLACEMENTS` (8; `y = 3.0` screen centre, bottom edge 2.62, above any walking or jumping capsule). Each TV gets `interactables.registerOccluder(group)` and `physics.addStaticBox` over its bezel volume:

  | TV | Where | Position |
  | --- | --- | --- |
  | `tv_0` | Lobby pillar `(-13.2, -17.5)` | face `+X` at `x = -12.84` |
  | `tv_1` | Lobby pillar `(11.2, -17.5)` | face `−X` at `x = 10.84` |
  | `tv_2` | Hall pillar `(-13.2, -9.2)` | face `+X` at `x = -12.84` |
  | `tv_3` | Hall pillar `(11.2, 11.8)` | face `−X` at `x = 10.84` |
  | `tv_4` | West Wing pillar `(-19.8, -21.2)` | face `+Z` at `z = -20.84` |
  | `tv_5` | South Lounge pillar `(-13.2, 16.5)` | face `+X` at `x = -12.84` |
  | `tv_6` | Token Tap north wall | `(-24.5, 3.0, 2.25)`, face `+Z` |
  | `tv_7` | Lucky Lounge east wall | interior face of the East wall at `z = 0`, face `−X` (measure the wall mesh; inset 0.06) |

  - Pillar TVs mount flush to the pillar's `0.32` half-extent + 0.04.
  - The TVs must not overlap the quota board at `(-1.0, 4.05, -13.28)`, the bar menu board at `(-30.78, 3.45, 12.0)` or any zone sign. Add a test for this.
- `ArcadeWorld.setTvFeed(feed)` calls `tvManager.update(feed)`. `ArcadeWorld.create` builds `new TvPortraitRenderer(this.renderer)`. The `populateArcade` test harness passes `null` (posters still draw, without a portrait). `dispose()` calls `tvManager.dispose()` before `disposeObjectTree(this.scene)`.
- `main.ts`: keep `let tvElapsed = 0`. In `tick`, add `tvElapsed += dt` when not paused, then call `world.setTvFeed(tvFeed(state, LOCAL_PLAYER_ID, { pursued: guards?.isPursuing() ?? false, elapsedSeconds: tvElapsed }))`.

  Decision: the shift card shows whole minutes left, not `M:SS`, so each TV redraws at most once per in-game minute.

  Decision: the portrait is a render-target texture on a separate overlay plane rather than `readRenderTargetPixels` into the canvas. This avoids a GPU→CPU stall and still renders once per outfit change.

- [ ] **Step 1:** Write failing tests in `tests/world/tvContent.test.ts`:
  - `buildTvCards` returns 4 cards with the expected kinds and titles for a pre-shift state and a mid-shift state (`timeRemainingSeconds = 301` → `6 MIN LEFT`).
  - Jackpot text uses `MACHINES[jackpotMachineId].name`.
  - Upgrades skip maxed ones.
  - `selectTvCard` staggers TV 0 and TV 1 and advances every 8 s.
  - The news headline is deterministic for the same `(shift, elapsed)` and changes over cycles.
  - `knownAppearance` covers equipped wanted, changed clean after a wanted outfit, and none.
  - `tvFeed` returns all `wanted` cards plus a portrait id when wanted, and when pursued with a clean equipped outfit and no wanted entries (falls back to equipped). It returns normal cards and `portrait: null` once wanted clears.
- [ ] **Step 2:** Write failing tests in `tests/world/arcadeTvs.test.ts`. Use the `createMock2dDocument()` helper from `tests/world/world.test.ts` (or move it into a shared `tests/world/mock2d.ts`), and a renderer stub `{ setRenderTarget: vi.fn(), render: vi.fn(), getRenderTarget: vi.fn(() => null) }`.
  - 3 `update` calls with an identical feed redraw each canvas only once: spy on `fillText` counts, or check `texture.version` increments once.
  - Changing one TV's card redraws only that TV.
  - Wanted → `render` is called once across repeated updates; changing the outfit calls it again; the portrait overlays are visible only on wanted cards.
  - `dispose()` calls `dispose` on all 8 canvas textures, the render target and the figure materials.
- [ ] **Step 3:** Write failing tests in `tests/world/world.test.ts` using `buildArcade()`:
  - 8 TV groups are registered as occluders, with 8 matching static boxes (±0.02).
  - Every TV bottom is ≥ 2.6 m.
  - No TV `Box3` intersects the quota board, the bar menu board or any pillar collider beyond its mount face.
  - Every `createArcadeNavigationGraph()` and `createCustomerNavigationGraph()` edge still passes `canWalk`.
- [ ] **Step 4:** Implement `tvContent.ts`, `arcadeTvs.ts`, the scene placement and `setTvFeed`, and the `main.ts` feed.
- [ ] **Step 5:** Run the full verification: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }`. Then grep `src/` for `innerHTML` (expect 0 hits) and grep `src/sim/` for `three|rapier|document|window|localStorage` (expect 0 hits). Commit (`feat(world): add 8 arcade TVs with live cards and WANTED poster portraits; V2C-3B revisions verified`).
