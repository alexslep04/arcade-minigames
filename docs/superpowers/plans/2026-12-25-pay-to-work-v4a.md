# Pay to Work V4A — Fixes and Floor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the user's fixes and floor changes: a glasses job spread over the Token Tap and handed to the bartender, the visual and audio fixes, half-rate ticket carry-over, deeper stalls, a spine and two new slots on the South Hall row, a seated Frank and a furnished casino, and a two-disguise carry limit.

**Architecture:**
- **Sim first** (Tasks 1–2). Ticket carry-over and the disguise limit are pure rules in `src/sim/` with their UI copy. No new rolls.
- **Glasses** (Task 3). The layouts are pure data in `src/world/jobSpots.ts`; the tray goes; the bartender's E press goes through `JobActions.interact` before the bar menu, which is the "job item fills your hands" path later job items reuse.
- **Fixes** (Task 4). One prop removed, two hair meshes resized, the claw sounds quietened, plus one test that checks every humanoid builder for hair or hat faces sitting on a head face.
- **Geometry** (Tasks 5–6). Stall numbers move to a new pure module `src/world/stallLayout.ts`, so V4B's toilet job and V4E's casino restroom can reuse them. The South Hall spine and slots 46–47 go into `scene.ts`, and `EXTRA_CABINET_SLOTS` rises to 8.
- **Casino** (Tasks 7–8). Frank moves out of `assets.ts` into `src/world/loanShark.ts` on the `buildHumanoid` rig. The rest of the furniture lives in `src/world/casinoFurnishing.ts`, with exported layout constants.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-25-pay-to-work-v4-design.md`, §3 V4A (A1–A7), with §4–§7 where they apply. Lines the spec marks *(controller call)* are carried as written. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-25-pay-to-work-v4a`, stacked on `2026-12-25-pay-to-work-v4` (6b371b2). Plan written at 6b371b2.

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- **Seeded runs:** this slice adds no roll.
  - Glasses keep one target draw per job: `GLASSES_SET_COUNT` stays 4, now counting layouts (Task 3). `tests/sim/jobs.test.ts` `draws exactly two values per job` must pass unchanged.
  - **One deliberate re-record (Task 6).** Raising `EXTRA_CABINET_SLOTS` from 6 to 8 makes the slot shuffle (the first roll in `createInitialState` and `NEXT_SHIFT`) draw 4 more values. Every roll after it moves.
  - Task 6 re-records only these fields of `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged`: `slots`, `jobs`, `broken`, `nextBreakdownAtSeconds`, `dailyChallenge`, and the `untouched` arrays (now length 48). `second.activeEvents` stays `['jackpot_night']`, because `rollShiftEvents` draws before the shuffle.
  - `tests/sim/fence.test.ts` `the fence is drawn just before the purses` and `tests/sim/purses.test.ts` `is drawn after every other roll` pass unchanged.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes overlays without opening Pause.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:**
  - The floor collider top stays at y = -0.05. Its box (centre (-3.5, -0.3, 3.25), half (35.5, 0.25, 27.25)) already covers the moved annex walls (Task 5). Do not change it.
  - Solid props get accurate colliders and occluders. Every nav-graph edge stays walkable (`InteractableManager.canWalk`), and all 24 hiding spots (`SCAVENGE_SPOTS`) stay registered.
- **Lifecycle and GPU:**
  - The claw's idle fade ends with the game (`forceEnd`, `unmount`).
  - No per-frame canvas redraw. Sign textures are drawn once.
  - Every new geometry, material and texture is freed: `disposeObjectTree(scene)` for scene-owned meshes, plus the owning module's `dispose()` for anything shared.
- **Scope:** no V2B online multiplayer. Nothing from V4B–V4F: no new job types or tools, no new games (slots 46–47 get the existing default assignment), no NPC bodies.
- **Browser tests (the user's hard rule):**
  - Agents do not run a browser, and do not start or stop a server, unless the user says so for that run.
  - With the go-ahead, run only `powershell -NoProfile -ExecutionPolicy Bypass -File .superpowers/sdd/run-browser-test.ps1 <script.cjs>`, after `node .superpowers/sdd/check-browser-scripts.cjs` passes.
  - Every script runs headless and installs `page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); document.exitPointerLock = () => {}; })` before the page loads.
  - Never change pointer lock in gameplay. Never stop the dev server on port 4000. The user runs the browser pass.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.
- **Commits:** every commit ends with the `Co-Authored-By:` trailer from the session's attribution instructions. Never commit secrets.

| Item | Value | Task |
|---|---|---|
| Ticket carry-over | `TICKET_CARRYOVER_RATE = 0.5`; carried = `floor(max(0, excess) × 0.5)`. Piggy Bank `carryoverRatesByLevel` [0.5, 0.75, 1.0] stays cash-only | 1 |
| Report row | label `Tickets carried over:`, value `${X} (half of your extra ${Y})` *(plan call: one metric row replaces `Excess Tickets Banked`)* | 1 |
| Disguise limit | `MAX_CARRIED_DISGUISES = 2`; refusal `You're already carrying two disguises. Store one in your locker first.` | 2 |
| Storing a disguise | any carried one except the worn one (else `Change into your uniform first`) *(plan call; was "only in uniform")* | 2 |
| Glasses layouts | 4 (`GLASSES_SET_COUNT` unchanged). Each has one `table`, one `bar_end` and one `booth` spot | 3 |
| Layout 0 | table (-27.05, 0.45, 5.45); bar_end (-28.0, 1.08, 14.35); booth (-22.8, 0.835, 20.4) | 3 |
| Layout 1 | table (-28.10, 0.45, 5.75); bar_end (-28.0, 1.08, 9.65); booth (-18.3, 0.835, 20.4) | 3 |
| Layout 2 | table (-27.05, 0.45, 5.78); bar_end (-29.0, 1.08, 14.35); booth (-17.7, 0.835, 20.75) | 3 |
| Layout 3 | table (-28.10, 0.45, 5.45); bar_end (-29.0, 1.08, 9.65); booth (-22.2, 0.835, 20.75) | 3 |
| Glass surfaces | lounge coffee table top y 0.45 (x -28.25..-26.95, z 5.3..5.9, bowl at x -27.35, r 0.13); counter return tops y 1.08 (south return z 13.88..14.68, north return z 9.32..10.12, x -30.8..-26.96); booth table tops y 0.835 (x ±0.725, z 20.175..21.025). Dez's table (x -27) gets no glass *(plan call)* | 3 |
| Bartender, full set | `[E] Hand Over Glasses (3/3)`, actionable, completes the job | 3 |
| Bartender, otherwise | `[E] Order Drinks — The Token Tap` (unchanged) | 3 |
| HUD hint | `Bring all 3 glasses to the bartender (n/3)` while 1–3 glasses are held *(plan call: also at 3/3)*. It sits below the cabinet and restroom hints | 3 |
| Job board | `Collect 3 glasses in the Token Tap and hand them to the bartender (n/3)` | 3 |
| Hands full | `Hand the glasses to the bartender first` (was `Return the glasses first`) *(plan call)* | 3 |
| Desk monitor | the 0.46 × 0.32 × 0.08 box at (-7.05, 1.30, -16) is removed | 4 |
| Hair | every hair or headwear face is at least 0.01 m from the parallel head face it overlaps. Manager and bartender hair go from depth 0.32 to 0.34 at z -0.01, so the front face moves from z 0.15 to 0.16 | 4 |
| Claw hum | `CLAW_MOTOR_GAIN` 0.07 → `0.0175`. After `CLAW_HUM_IDLE_FADE_AFTER_S = 3` s with neither A nor D held, it fades over `CLAW_HUM_IDLE_FADE_OUT_S = 0.5` s *(plan call)*. A or D, or the drop, brings it back | 4 |
| Claw drop / grab | every tone gain 0.16 → `0.08` | 4 |
| Stall frame | `bathroom_stall` local: +Z toward the door. Partitions run local z -1.33..0.73 (was -0.73..0.73). Door plane 0.72. Toilet collider centre -1.0 (was -0.4), half along 0.32, across 0.25, up 0.45. Back wall face -1.45 (was -0.85). Interior node -0.25 (was +0.35) | 5 |
| Stall depth | `STALL_EXTENSION_M = 0.6`. Toilet front (local -0.68) to the door collider's inner face (0.64): 1.32 m clear, `STALL_MIN_CLEAR_M = 1.3` | 5 |
| Annex walls | `RESTROOM_ANNEX_BOUNDS.minX` -37.5 → **-38.1**; `SOUTH_RESTROOM_ANNEX_BOUNDS.maxZ` 29.5 → **30.1**; `RESTROOM_AREAS` in `areas.ts` match | 5 |
| Stall nodes | West interior nodes x -36.3 → **-36.9**, the South annex through `fromAnnexLayout` | 5 |
| South Hall spine | centre (-5.5, 1.125, 15.08), 5.2 × 2.25 × 0.14 (x -8.1..-2.9, z 15.01..15.15), pink neon top bar, collider and occluder | 6 |
| New slots | appended to the slot list. Slot **46** at (-6.4, 15.66) and slot **47** at (-4.6, 15.66), both rotY 0 (facing the snack lounge). Play spots at z 16.84 | 6 |
| Slot count | `EXTRA_CABINET_SLOTS` 6 → **8**, so `TOTAL_ARCADE_CABINET_SLOTS = 48` with 20 games (V4C later adds 4 games and sets it to 0) | 6 |
| Frank | `FRANK_SEAT = { x: 26.7, z: 14.4, yaw: -Math.PI * 0.72 }`, `buildHumanoid` posed with `COUCH_POSE` | 7 |
| Frank's armchair | centre (26.74, 14.43), same yaw; 0.8 × 0.8, seat 0.48, back 0.95 | 7 |
| Frank's side table | centre (26.15, 15.05), radius 0.24, height 0.55 | 7 |
| Corner couch | north arm x 17.4–21.0, z -17.0 to -16.15; west arm x 17.4–18.25, z -16.15 to -13.5; seat 0.45, back 0.9, arms 0.16 | 8 |
| Couch coffee table | centre (19.65, -14.8), 1.3 × 0.8, height 0.42 | 8 |
| Couch seats | `casino_couch_seat_0` (20.3, -16.525, yaw 0), `_1` (19.3, -16.525, yaw 0). Both: approach (20.75, -15.675), entry (seat x, -15.675). `_2` (17.875, -14.8, yaw π/2): approach (18.625, -13.1), entry (18.625, -14.8). Kind `couch` | 8 |
| Suit signs | 1.1 m square at y 3.3. ♠ (28.97, -13.0) and ♥ (28.97, 10.5) face west; ♦ (20.0, -16.97) and ♣ (25.5, -16.97) face south. No collider | 8 |
| Carpet runners | 1.2 m wide, y 0.012. West aisle x 20.95, z -12.9..12.9. East aisle x 26.0, z -15.5..12.8 | 8 |
| Potted palms | (28.4, -16.4) and (17.8, 16.4); collider half (0.3, 0.65, 0.3) | 8 |
| Drinks cart | centre (28.45, 14.3), 0.5 (x) × 0.95 (y) × 0.9 (z) | 8 |
| Wall sconces | 6, emissive only (no light), at y 2.7: (17.22, -12.0), (17.22, 11.7), (28.96, -3.5), (28.96, 3.5), (21.0, 16.96), (24.5, 16.96). No collider | 8 |

## Review Focus

1. **E on the bartender with glasses.** Holding 3/3, E must hand the glasses over and must not open the drinks menu. With 1–2, E opens the menu and the hint stays. After the hand-in, E opens the menu again (Task 3, `E on the bartender hands over a full set, and orders drinks otherwise`).
2. **Two glasses jobs at once.** Their layouts never share a spot, and only one set can be in hand. Handing over completes only the full job, and the other job's glasses stay on their tables (Task 3, `two open glasses jobs`).
3. **Wearing one disguise while carrying another.** Wearing A with B carried:
   - B can be stored; A cannot.
   - The claw and Dez refuse a third.
   - The locker refuses a take at two.
   - The wardrobe lists the uniform, A and B.
   (Task 2, `wearing one disguise and carrying another`.)
4. **The back of a deeper stall.** A player standing at the new back of a stall (local x -1.3) still counts as inside it. NPCs never shut the door on the player there. A guard still never paths in (Task 5, `the deeper stall still counts as inside, to the back wall`).
5. **The claw hum after an idle fade.** Moving again restarts it. Esc during the fade leaves no oscillator running. A hidden page then shown again does not restart a faded hum (Task 4, `the hum fades after 3 s idle and comes back on A or D`).

Also pinned by tests: an odd or zero excess (1 → 0 tickets, 0 → 0) in Task 1, Frank aimable at his seated height in Task 7, and the couch approach clear of blackjack 0 in Task 8.

---

### Task 1: Sim — half the extra tickets carry over

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/report.ts`, `src/sim/types.ts` (`ShiftReport`), `src/sim/engine.ts` (`evaluateShift`), `src/ui/shiftReport.ts`
- Test: `tests/sim/engine.test.ts`, `tests/sim/report.test.ts`, `tests/ui/uiViews.test.ts`

**Interfaces — Produces:**
- `config.ts`: `TICKET_CARRYOVER_RATE = 0.5`
- `report.ts`: `carriedOverTickets(excessTickets: number): number`, which returns `Math.floor(Math.max(0, excessTickets) * TICKET_CARRYOVER_RATE)`
- `ShiftReport`: `excessTicketsBanked` is replaced by `excessTickets: number` (Y) and `ticketsCarriedOver: number` (X). A fired report has both at 0.
- `buildShiftReport` keeps its signature. Its `excessTickets` argument is Y, and it computes X with `carriedOverTickets`.
- `shiftReport.ts`: `ticketCarryRow(report: ShiftReport): { label: 'Tickets carried over:'; value: string }`. The value is `${X.toLocaleString()} (half of your extra ${Y.toLocaleString()})`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('CLOCK_OUT carries half the excess tickets and Piggy Bank cash as before', () => {
  // engine.test :910 case: tickets 650, quota 500 → state.tickets 75; report.excessTickets 150,
  // report.ticketsCarriedOver 75; cash at lv0/1/2 still 150/250/… (cash rule unchanged)
});
it('carriedOverTickets floors half and never goes negative', () => {
  // 0 → 0, 1 → 0, 3 → 1, 151 → 75, 1000 → 500, -5 → 0
});
it('the Piggy Bank does not change the ticket carry-over', () => {
  // piggy_bank 0, 1, 2 with excess 150: tickets 75 every time
});
it('a fired report carries no tickets', () => { /* excessTickets 0, ticketsCarriedOver 0 */ });
it('the report shows the carry row', () => {
  // uiViews: a passed report with excess 150 → a row whose th is 'Tickets carried over:'
  // and td '75 (half of your extra 150)'; no 'Excess Tickets Banked' row
});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/engine.test.ts tests/sim/report.test.ts tests/ui/uiViews.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** In `evaluateShift`'s passed branch, set `tickets: carriedOverTickets(excessTickets)`. Update the fixtures in `uiViews.test.ts` (:334, :402, :436, :462) to the two new fields.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V4A half of the extra tickets carry into the next shift`.

---

### Task 2: Two disguises on you

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/wardrobe.ts`, `src/sim/locker.ts`, `src/sim/fence.ts`, `src/ui/fenceModel.ts`, `src/ui/lockerModel.ts`, `src/ui/inventoryModel.ts`, `src/main.ts` (the claw press at :2540, `openWardrobe`)
- Test: `tests/sim/crimeAndWardrobe.test.ts`, `tests/sim/locker.test.ts`, `tests/sim/fence.test.ts`, `tests/ui/fence.test.ts`, `tests/ui/locker.test.ts`, `tests/ui/inventory.test.ts`, `tests/ui/pickpocketAndWardrobe.test.ts`

**Interfaces — Produces** (V4E's stockroom reuses the limit and the refusal helper):
- `config.ts`: `MAX_CARRIED_DISGUISES = 2`
- `wardrobe.ts`:
  - `DISGUISE_CARRY_REFUSAL = "You're already carrying two disguises. Store one in your locker first."`
  - `carriedDisguises(player: Pick<PlayerState, 'wardrobe' | 'locker'>): DisguiseId[]`: owned, not `default`, not in the locker, in `wardrobe.unlocked` order. It replaces `carriedDisguise`, which is removed with every caller moved over.
  - `disguiseCarryRefusal(player: Pick<PlayerState, 'wardrobe' | 'locker'>): string | null` returns `DISGUISE_CARRY_REFUSAL` when `carriedDisguises(player).length >= MAX_CARRIED_DISGUISES`, else null. Every refusal goes through it.
  - `wearableDisguises(player)` returns `['default', ...carriedDisguises(player)]`.
  - `UNIFORM_FIRST_REASON` is unchanged.

Rules:
- **`CLAW_PAY_TICKETS`, `FENCE_BUY` of a disguise, and `LOCKER_TAKE` of a disguise** refuse while `disguiseCarryRefusal` is non-null. No tickets or cash are taken.
- **`CLAW_WIN_PRIZE`:** the prize is carried. The locker fallback stays for a full hand, which cannot happen in play.
- **`LOCKER_STORE` of a disguise:**
  - A disguise that is not carried is refused with `NOT_CARRYING_DISGUISE_REASON`.
  - The one being worn is refused with `UNIFORM_FIRST_REASON`.
  - Any other carried disguise is stored.
- **Dez:** his disguise rows are disabled with the refusal at two.
- **The claw press in `main.ts`:** `playWrong` plus a toast of the refusal, before any ticket check.
- **`restroomChangeHint`** shows when at least one disguise is carried.
- **Locker window:** one carrying row per carried disguise.
- **Wardrobe:** `wearable: wearableDisguises(player)` (already wired) now lists up to three.

- [ ] **Step 1: Write the failing tests.**

```ts
it('carries up to two disguises from the claw and Dez', () => { /* a claw win, then a Dez buy: both carried */ });
it('the claw, Dez and the locker refuse a third with the two-disguise text', () => {
  // CLAW_PAY_TICKETS unchanged state and tickets; FENCE_BUY unchanged; LOCKER_TAKE unchanged;
  // lockerBlockedReason(take) and the Dez row reason === DISGUISE_CARRY_REFUSAL
});
it('wearing one disguise and carrying another', () => {
  // wear A, carry B: store B ok; store A → 'Change into your uniform first';
  // wearableDisguises → ['default', A, B] (unlocked order); EQUIP_DISGUISE of a locker disguise refused
});
it('disguiseCarryRefusal is null below two and the text at two', () => {});
it('the wardrobe offers the uniform and both carried disguises', () => {});
it('the locker lists one carrying row per carried disguise', () => {});
it('the restroom hint shows with one or two carried', () => {});
```

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement** to the rules above. Update the existing one-disguise tests to the new text and limit.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V4A carry up to two disguises`.

---

### Task 3: Glasses spread over the Token Tap, handed to the bartender

**Files:**
- Modify: `src/world/jobSpots.ts`, `src/world/jobProps.ts` (tray removed), `src/world/interactables.ts` (`glasses_return` removed; `bartender` prompt), `src/sim/jobs.ts`, `src/sim/equipment.ts` (`handsFullReason` copy), `src/sim/config.ts` (comment on `GLASSES_SET_COUNT`), `src/jobActions.ts`, `src/ui/jobBoardModel.ts`, `src/ui/toolbarModel.ts`, `src/main.ts` (HUD `hint`, the comment at :2528)
- Test: `tests/world/jobSpots.test.ts`, `tests/world/world.test.ts` (glasses block :2384–:2640), `tests/world/interactables.test.ts`, `tests/ui/jobActions.test.ts`, `tests/ui/jobBoard.test.ts`, `tests/ui/toolbar.test.ts`, `tests/sim/equipment.test.ts`

**Interfaces — Produces** (V4B's job items reuse the hand-in path and the hint):
- `jobSpots.ts`:
  - `type GlassPlace = 'table' | 'bar_end' | 'booth'`
  - `interface GlassSpot { x: number; y: number; z: number; place: GlassPlace }`
  - `GLASSES_SETS: readonly (readonly GlassSpot[])[]`, indexed by a `collect_glasses` job's target. These are the 4 layouts in the value table, each listed table, bar_end, booth.
  - `GLASSES_RETURN` is removed.
- `jobs.ts`: `glassesReadyJob(state: GameState): ShiftJob | null` returns the first open `collect_glasses` job with `progress >= GLASSES_PER_JOB`.
- `interactables.ts`: `InteractableId` loses `'glasses_return'`. The `bartender` prompt in a shift:
  - `glassesReadyJob` non-null: `[E] Hand Over Glasses (${GLASSES_PER_JOB}/${GLASSES_PER_JOB})`, actionable
  - otherwise: `[E] Order Drinks — The Token Tap`
  - Pre-shift: unchanged.
- `JobActions.interact(hitId)`:
  - For `bartender` in a shift with `glassesReadyJob`: it finishes that job (the existing `finishJob`: coin sound and the `Glasses returned! +$0.50.` toast) and returns true.
  - For `bartender` otherwise it returns false, so `main.ts` opens the bar menu.
  - `glasses_return` handling is removed.
- `toolbarModel.ts`: `heldItemHint(item: HeldItem | null): string | null`.
  - Glasses: `Bring all ${GLASSES_PER_JOB} glasses to the bartender (${count}/${GLASSES_PER_JOB})`.
  - Tools and null: null. V4B adds its job items here.
- `main.ts`: `hint: cabinetLines.length > 0 ? cabinetLines : (restroomHint ?? jobItemHint)`. `jobItemHint` is `heldItemHint(heldItem(state, LOCAL_PLAYER_ID))` while walking in a shift, else null.
- `handsFullReason` for glasses:
  - `Finish collecting the glasses first` below 3 (unchanged)
  - `Hand the glasses to the bartender first` at 3

- [ ] **Step 1: Write the failing tests.**

```ts
// jobSpots.test
it('has 4 layouts of 3 spots, one table, one bar end and one booth each', () => {
  // GLASSES_SETS.length === GLASSES_SET_COUNT; each layout's places sorted === ['bar_end', 'booth', 'table']
});
it('pins the layouts', () => { /* the exact coordinates of the value table */ });
it('never puts two glasses, across all layouts, close enough to share a hit volume', () => {
  // every pair of the 12 spots ≥ 0.25 m apart (was: sets plus the tray)
});
// world.test
it('stands every glass on its surface, with nothing else on top there', async () => {
  // table → lounge_coffee_table top (y 0.45), bar_end → bar_counter_top (1.08), booth → a booth table top (0.835);
  // |spot.y − surface max y| ≤ 0.05; a downward ray at the spot's x,z hits that surface first;
  // no glass on Dez's table (|x + 27| > 0.8 for booth spots)
});
it('every glass can be aimed at from open floor', async () => {
  // stand points: table → (-26.45, 5.6); bar_end south (z > 12) → (x, 15.25), north → (x, 8.75);
  // booth → (x, 19.4). From eye height, aim at (spot.y + 0.06): id `glass_${set}_${k}`, prompt '[E] Pick up glass (Job)'
});
it('builds no return tray', async () => { /* no 'glasses_return' object or registration */ });
// interactables / jobActions
it('the bartender offers the hand-over only with a full set', () => {
  // progress 0, 1, 2 → '[E] Order Drinks — The Token Tap'; 3 → '[E] Hand Over Glasses (3/3)', actionable
});
it('E on the bartender hands over a full set, and orders drinks otherwise', () => {
  // progress 3: interact('bartender') === true, job done, +50¢, playCoinInsert, toast 'Glasses returned! +$0.50.';
  // a second interact('bartender') === false; progress 2: false and the job stays open
});
it('two open glasses jobs', () => {
  // jobs 0 (target 1, progress 3) and 1 (target 3, progress 0): hand-over completes job 0 only;
  // layouts 1 and 3 share no spot
});
// toolbar / jobBoard / equipment
it('heldItemHint reads the glasses count and nothing for tools', () => {
  // count 1 → 'Bring all 3 glasses to the bartender (1/3)'; count 3 → '(3/3)'; mop → null; null → null
});
it('the job board names the bartender', () => {
  // 'Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $0.50'
});
it('a full set of glasses blocks tools with the bartender text', () => {
  // handsFullReason at 3 → 'Hand the glasses to the bartender first'
});
```

Keep the existing pick and hide tests (:2454–:2560): they use set indices only.

- [ ] **Step 2: Run** the test files above. Expect FAIL.
- [ ] **Step 3: Implement.**
  - `JobProps` builds one prop per `GlassSpot`, named `glass_${set}_${k}` as before. Drop the tray's geometry, material, hit box and registration.
  - `jobActions.interact` checks `bartender` before its prop-id early return.
  - `main.ts` needs no new branch, because `jobActions.interact(hitId)` already runs before the `bartender` branch (:2529 vs :2644).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. `tests/sim/jobs.test.ts` `draws exactly two values per job` passes with no edit.
- [ ] **Step 5: Commit** `feat: V4A glasses spread over the Token Tap and handed to the bartender`.

---

### Task 4: Desk monitor, hair flicker and claw sounds

**Files:**
- Modify: `src/world/scene.ts` (delete `deskMonitor`, :2416–:2426), `src/world/assets.ts` (`buildManagerNpc` :3134–:3140, `buildBartenderNpc` :3956–:3968: name the meshes `head` and `hair`, hair depth 0.34), `src/audio/sfx.ts`, `src/minigames/clawMachine.ts`
- Create: `tests/world/headFaces.test.ts`
- Test: `tests/world/world.test.ts`, `tests/audio/sfx.test.ts`, `tests/minigames/clawMachine.test.ts`

**Interfaces — Produces:**
- `sfx.ts`:
  - `CLAW_MOTOR_GAIN = 0.0175`
  - `playClawMotorStop(fadeSeconds: number = CLAW_MOTOR_RAMP_S): void` ramps to 0.0001 over `fadeSeconds` and stops the oscillator then.
  - `playClawDrop` and `playClawGrab` tone gains are 0.08.
- `clawMachine.ts`:
  - `CLAW_HUM_IDLE_FADE_AFTER_S = 3` and `CLAW_HUM_IDLE_FADE_OUT_S = 0.5`
  - While aiming, a private idle clock counts up while neither A nor D is held. At 3 s it calls `playClawMotorStop(CLAW_HUM_IDLE_FADE_OUT_S)` once.
  - Holding A or D resets the clock and calls `playClawMotorStart()`.
  - The drop calls `playClawMotorStart()` before `playClawDrop()`.
  - The visibility handler restarts the hum only while aiming with the idle clock under 3 s, or during the drop as now.
- Every humanoid builder names its head mesh `head`. The manager and bartender hair meshes are named `hair`. The cap crowns in `buildHumanoid` (customer cap and security cap) are named `hat_crown`, and so is Frank's fedora crown in Task 7.
- The test compares the head only with `hair` and `hat_crown` meshes. A brim or band can share a plane with the head only inside the crown, where neither face is visible.

Builders under test: `manager_npc`, `bartender_npc`, `customer_npc`, `security_guard`, `buildFenceNpc()`, and `buildFrank()` (added to the list in Task 7).

- [ ] **Step 1: Write the failing tests.**

```ts
// headFaces.test
/** Faces of `part`'s world box that lie within 1 cm of a same-facing face of `head` and overlap it. */
function faceClashes(head: THREE.Box3, part: THREE.Box3, axes: ('x' | 'y' | 'z')[]): string[];
it.each(BUILDERS)('%s: no hair or headwear face sits on a head face', (name, build) => {
  // for every mesh named 'hair' or 'hat_crown': boxes check all 3 axes, cylinders 'y' only (cap faces);
  // only same-facing faces count; expect(faceClashes(...)).toEqual([]) with tolerance 0.01 − 1e-6;
  // every builder has a 'head' and at least one 'hair' or 'hat_crown' (Dez: his cap)
});
it('the manager and bartender hair stand 1 cm proud of the forehead', () => { /* front z 0.16 vs head 0.15 */ });
// world.test
it('the manager counter has no desk monitor', async () => {
  // no mesh with BoxGeometry params (0.46, 0.32, 0.08) within 0.5 m of (-7.05, 1.30, -16)
});
// sfx.test
it('the claw motor hum plays at a quarter of its old level', () => { /* first ramp level 0.0175 */ });
it('playClawMotorStop fades over the time it is given', () => {
  // stop(0.5) at t=2: ramp to 0.0001 at 2.5; osc.stop at ≥ 2.5
});
it('no claw sound is louder than the other games\' sounds', () => {
  // peak gain of playClawDrop and playClawGrab = 0.08; the hum's 0.0175;
  // each ≤ the median peak gain of the other ONE_SHOTS
});
// clawMachine.test
it('the hum fades after 3 s idle and comes back on A or D', () => {
  // Space; update(2.9): no stop; update(0.2): playClawMotorStop(0.5) once; update(1): still once;
  // keydown KeyD, update(0.016): playClawMotorStart called again; Esc during a fade: stop is safe, no start
});
it('a hidden page shown again does not restart a faded hum', () => {});
it('the drop restarts a faded hum for the descent', () => {});
```

- [ ] **Step 2: Run** the four test files. Expect FAIL.
- [ ] **Step 3: Implement.** Fix any other builder `headFaces.test` flags by moving the part at least 1 cm proud or behind. List each move in the report.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `fix: V4A no desk monitor, no hair flicker, quieter claw`.

---

### Task 5: Deeper stalls in both restrooms

**Files:**
- Create: `src/world/stallLayout.ts` (pure data)
- Modify: `src/world/assets.ts` (`buildBathroomStall`), `src/world/scene.ts` (`RESTROOM_ANNEX_BOUNDS`, `SOUTH_RESTROOM_ANNEX_BOUNDS`, `STALL_ZS` and `STALL_CENTER_X` moved out, `populateStalls`, `createCustomerNavigationGraph`, `getPlayerStallState`), `src/world/areas.ts`
- Test: `tests/world/world.test.ts` (:1113 bounds), `tests/world/restroomZone.test.ts`, `tests/world/npcs.test.ts`, `tests/world/securityGuards.test.ts` (:1271 interior point), `tests/world/areas.test.ts`, `tests/world/stallLayout.test.ts` (new)

**Interfaces — Produces** (V4B's toilet job, V4B's employee restroom and V4E's casino restroom reuse these):
- `stallLayout.ts`, no imports:
  - `STALL_ZS = [-14.8, -12.9, -11.0, -9.1, -7.2] as const` (West layout frame)
  - `STALL_ANCHOR_X = -36.65`: the stall asset origin. It was `STALL_CENTER_X`; it is no longer the centre.
  - `STALL_EXTENSION_M = 0.6`
  - `STALL_LOCAL` (+Z toward the door):

    ```ts
    {
      halfWidth: 0.65,
      frontZ: 0.73,
      backZ: -1.33,
      doorZ: 0.72,
      backWallZ: -1.45,
      toiletZ: -1.0,
      toiletHalf: { along: 0.32, across: 0.25, up: 0.45 },
      interiorZ: -0.25,
    }
    ```
  - `STALL_MIN_CLEAR_M = 1.3`
  - `stallToiletClearance(): number`, the door collider's inner face (`doorZ - 0.08`) minus the toilet front (`toiletZ + toiletHalf.along`). It is 1.32.
- `scene.ts` re-exports `STALL_ZS` and adds:
  - `ArcadeWorld.getStallInteriorPoint(id: StallDoorId): { x: number; z: number }`, the interior node position (`STALL_ANCHOR_X + STALL_LOCAL.interiorZ`, the stall's z) mapped through `fromAnnexLayout`
  - `RESTROOM_ANNEX_BOUNDS.minX = -38.1` and `SOUTH_RESTROOM_ANNEX_BOUNDS.maxZ = 30.1`
- `bathroom_stall` asset:
  - The partitions are 2.06 long, centred at local z -0.3.
  - The back legs move to -1.18.
  - The toilet parts (base, rim, tank, handle) move by -0.6 in local z.
  - The door, pilasters and headrail stay at the front.
- `populateStalls` colliders, in the West frame:
  - partitions `addBox(anchor - 0.3, 1.05, sz ± 0.65, 1.04, 1.05, 0.05)`
  - toilet `addBox(anchor - 1.0, 0.45, sz, 0.32, 0.45, 0.25)`
  - door unchanged
- `getPlayerStallState`: inside means `local.x >= STALL_ANCHOR_X + STALL_LOCAL.backWallZ` and `<= STALL_ANCHOR_X + STALL_LOCAL.doorZ`.
- Interior nodes are at `STALL_ANCHOR_X + STALL_LOCAL.interiorZ` = -36.9.

- [ ] **Step 1: Write the failing tests.**

```ts
it('stallToiletClearance is at least 1.3 m', () => { /* 1.32 */ });
it('every stall in both annexes leaves 1.3 m between the toilet and the closed door', async () => {
  // from the static boxes of each of the 10 stalls: door collider inner face − toilet box front ≥ 1.3
});
it('the annex back walls moved out 0.6 m, with colliders, occluders and floor under them', async () => {
  // West wall collider centre x -38.27; South equivalent z 30.27; RESTROOM_ANNEX_BOUNDS.minX -38.1;
  // SOUTH maxZ 30.1; the floor collider (unchanged) spans both; RESTROOM_AREAS match
});
it('partitions run back to the new wall, leaving no gap a player fits through', async () => {});
it('the deeper stall still counts as inside, to the back wall', async () => {
  // getPlayerStallState at West (-37.95, -11.0) and its South mapping: insideStall true, doorId stall_door_2
});
it('stall interior nodes sit 0.6 m deeper, clear of the toilet', () => {
  // customer graph stall nodes at x -36.9 (West) and the mapped South points; ≥ 0.3 m from the toilet box
});
it('every nav edge stays walkable and guards still never enter a stall', async () => {});
```

Update `world.test.ts` :1113 (`minX` -38.1) and `securityGuards.test.ts` :1271 (`{ x: -36.9, z: -11.0 }`).

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** Everything that derives from the bounds (walls, floor and ceiling planes, light panels) moves with them. Check that no `SCAVENGE_SPOTS` entry and no `SPILL_SPOTS` entry moves.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4A stalls 0.6 m deeper in both restrooms`.

---

### Task 6: South Hall spine and two new slots (46 → 48)

**Files:**
- Modify: `src/sim/config.ts` (`EXTRA_CABINET_SLOTS`), `src/world/scene.ts` (`slotTransforms`, `addIslandSpine` call, header comments "46-Cabinet")
- Test: `tests/world/southHallRows.test.ts`, `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`, `tests/sim/cabinets.test.ts`, `tests/sim/records.test.ts`, `tests/sim/jobs.test.ts`, `tests/sim/scavenge.test.ts`, `tests/minigames/v2c2RevisionsGames.test.ts` (:345)

**Interfaces — Produces** (contract with V4C):
- `EXTRA_CABINET_SLOTS = 8`, so `TOTAL_ARCADE_CABINET_SLOTS = 20 × 2 + 8 = 48`. V4C adds 4 games and sets `EXTRA_CABINET_SLOTS = 0`, giving 24 × 2 = 48.
- Slot **46** is `{ x: -6.4, z: 15.66, rotY: 0 }` and slot **47** is `{ x: -4.6, z: 15.66, rotY: 0 }`. They are appended to the **end** of `slotTransforms`, so slots 0–45 keep their indices. Each gets a collider half (0.52, 1, 0.5).
- `SOUTH_HALL_SPINE = { x: -5.5, z: 15.08, w: 5.2, d: 0.14 } as const`, exported from `scene.ts` and built with `addIslandSpine(..., spineNeonPink)`.
- Slot 46's and 47's anchors stand at z 16.84, facing south (+Z).

- [ ] **Step 1: Write the failing tests.**

```ts
it('48 slots', () => { /* TOTAL_ARCADE_CABINET_SLOTS 48; config.test: 20 games × 2 + 8 */ });
it('the North row has a 2.25 m spine behind it like the islands', async () => {
  // a static box (-5.5, 1.125, 15.08, 2.6, 1.125, 0.07) and an occluder mesh 5.2 × 2.25 × 0.14;
  // the existing "nothing else solid inside the cabinet's footprint" check still passes for slots 40-45
});
it('slots 46 and 47 face the snack lounge on the spine\'s south side', async () => {
  // cabinet_46 at (-6.4, 15.66), cabinet_47 at (-4.6, 15.66), rotation.y 0, one cabinet collider each,
  // no other solid inside their footprints, clear of the snack booths by ≥ 1 m
});
it("slots 46 and 47's play spots are walkable from the nearest node", async () => {
  // anchors at z 16.84; nothing solid within body radius 0.3; canWalk from node 14 (for 46) and 15 (for 47)
});
it('rows and spine block no nav edge', async () => { /* the existing test, unchanged */ });
it('createShuffledMachineSlotAssignment gives 48 slots: every game twice plus 8 distinct extras', () => {});
```

Replace the literal 46 with `TOTAL_ARCADE_CABINET_SLOTS` wherever it means the slot count (`cabinets.test`, `engine.test`, `records.test`, `jobs.test` `SLOTS`, `scavenge.test` `untouched`, `v2c2RevisionsGames.test` :345). Re-record in `scavenge.test` exactly the fields the Global Constraints name, and update its comment to say V4A Task 6 re-recorded them for the 48-slot shuffle.

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** Slots 46 and 47 take their machines from `defaultMachines` and the run's shuffle like any slot.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. List every re-recorded value in the report.
- [ ] **Step 5: Commit** `feat(world): V4A South Hall spine and slots 46–47`.

---

### Task 7: Frank, seated on the humanoid rig

**Files:**
- Create: `src/world/loanShark.ts`
- Modify: `src/world/assets.ts` (remove `buildLoanSharkNpc` and the `'loan_shark_npc'` asset id; export `createPinstripeSuitTexture`), `src/world/tokenTapLounge.ts` (export `buildSofa` and `addFittedColliders`), `src/world/scene.ts` (the Frank block at :3156–:3161)
- Test: `tests/world/loanShark.test.ts` (new), `tests/world/headFaces.test.ts` (adds `buildFrank`), `tests/world/world.test.ts` (:1301 walk-up)

**Interfaces — Produces** (V4D's bodies use the seat and colliders):
- `loanShark.ts`:
  - `FRANK_SEAT = { x: 26.7, z: 14.4, yaw: -Math.PI * 0.72 } as const`
  - `FRANK_ARMCHAIR = { x: 26.74, z: 14.43, size: 0.8, seatH: 0.48, backH: 0.95, backD: 0.16, armW: 0.12, armH: 0.62 } as const`
  - `FRANK_SIDE_TABLE = { x: 26.15, z: 15.05, radius: 0.24, height: 0.55 } as const`
  - `buildFrank(): THREE.Group`, named `loan_shark_npc`. It is `buildHumanoid({ shirt, pants, hat, headwear: 'none' })` dressed as today:
    - a pinstripe jacket (shared `createPinstripeSuitTexture`)
    - a shirt V-front, crimson tie and pocket square
    - dark shades and a gold watch on the left forearm
    - an **untilted** fedora: brim, crown (named `hat_crown`) and crimson band, brim bottom at least 1 cm above the head top
  - He is posed with `COUCH_POSE`: `position.y = COUCH_POSE.y`, both legs at `COUCH_POSE.leg` and both arms at `COUCH_POSE.arm`.
  - `addFrankCorner(scene, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables): THREE.Group` builds:
    - the armchair (`buildSofa` with 1 cushion, fitted colliders, occluder), named `frank_armchair`
    - the side table (collider half (0.24, 0.275, 0.24), occluder), named `frank_side_table`
    - Frank at `FRANK_SEAT`, with his torso and head colliders fitted like Dez's, registered as an occluder and as `loan_shark`
  - It returns Frank. `PopulateResult.loanSharkObject` holds him, so `NpcManager`'s idle sway keeps working from his seated base.
- His interactions and prompts are unchanged.

- [ ] **Step 1: Write the failing tests.**

```ts
it('Frank sits on the humanoid rig at his corner', () => {
  // findRig(buildFrank()) has all four limbs; legs at COUCH_POSE.leg; position.y COUCH_POSE.y
});
it('he sits in an armchair with a small side table beside him, both solid', async () => {
  // frank_armchair and frank_side_table exist at the value-table spots; static boxes cover each;
  // both registered occluders; the old (26.7, 0.9, 14.4, 0.35, 0.9, 0.35) box is gone
});
it('the corner blocks no nav edge and keeps the walk-up spot clear', async () => {
  // canWalk on every customer and guard edge; nothing solid within 0.3 m of (26.7, 13)
});
it('his prompts are unchanged and he is aimable at his seated height', async () => {
  // world.test :1301 walkUp('loan_shark', 26.7, 13, 26.7, 1.15, 14.4) → '[E] Talk to Frank (VIP Cash Loans)'
});
it('dispose frees the shared suit texture', async () => {});
```

Add `['frank', buildFrank]` to `BUILDERS` in `headFaces.test.ts`.

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** The VIP booth (backdrop and cocktail table at (27.5, 15.2)) stays.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4A Frank sits in an armchair on the humanoid rig`.

---

### Task 8: Casino furnishing and the corner couch

**Files:**
- Create: `src/world/casinoFurnishing.ts`
- Modify: `src/world/scene.ts` (build call after the casino tables; `PopulateResult`; `getCasinoCouchSeatSpots`), `src/main.ts` (:2178 `npcCasino.spots`)
- Test: `tests/world/casinoFurnishing.test.ts` (new), `tests/world/npcs.test.ts`, `tests/world/securityCameras.test.ts` (must pass unchanged)

**Interfaces — Produces:**
- `casinoFurnishing.ts`:
  - `CASINO_COUCH = { minX: 17.4, maxX: 21.0, minZ: -17.0, maxZ: -13.5, depth: 0.85, seatH: 0.45, backH: 0.9, backD: 0.2, armW: 0.16, armH: 0.6 } as const`
  - `CASINO_COUCH_TABLE = { x: 19.65, z: -14.8, w: 1.3, d: 0.8, h: 0.42 } as const`
  - `CASINO_COUCH_SEATS: readonly CasinoSeatSpot[]`: the three spots in the value table, kind `couch`, `interactableId === id`
  - `CASINO_SUIT_SIGNS: readonly { suit: '♠' | '♥' | '♦' | '♣'; x: number; y: number; z: number; rotY: number }[]`
  - `CASINO_RUNNERS: readonly { x: number; zMin: number; zMax: number }[]`, with width `CASINO_RUNNER_WIDTH = 1.2`
  - `CASINO_PALMS: readonly { x: number; z: number }[]`
  - `CASINO_DRINKS_CART = { x: 28.45, z: 14.3, w: 0.5, h: 0.95, d: 0.9 } as const`
  - `CASINO_SCONCES: readonly { x: number; y: number; z: number; rotY: number }[]`
  - `buildCasinoFurnishing(scene: THREE.Scene, physics: Pick<PhysicsWorld, 'addStaticBox'>, interactables: InteractableManager): { props: readonly THREE.Object3D[]; dispose(): void }`
    - The couch is two `buildSofa` arms: the north arm faces +Z, and the west arm faces +X (rotY π/2). Every part gets a fitted collider, and the couch is an occluder.
    - The coffee table, palms and drinks cart each get a collider and an occluder.
    - Signs, runners and sconces have no collider.
    - The four signs' canvas textures are drawn once. `dispose()` frees them. Meshes go with `disposeObjectTree`.
- `ArcadeWorld.getCasinoCouchSeatSpots(): CasinoSeatSpot[]` returns copies, like `getBarSeatSpots`.
- `main.ts`: `spots: [...world.getCasinoSeatSpots(), ...world.getBarSeatSpots(), ...world.getCasinoCouchSeatSpots()]`. Kind `couch` makes them bar-visit lounging seats (`isBarSeat`) with `COUCH_POSE`, which is the lounging activity *(controller call)*.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the L couch fills the NW corner, clear of blackjack 0', async () => {
  // couch colliders inside x 17.4–21.0, z -17.0 to -13.5; ≥ 0.7 m from blackjack_0's box (x 21.7..24.3, z -15.68..-14.32)
});
it('each couch seat is reachable: node 28 → approach → entry stays ≥ 0.3 m from every solid box', async () => {
  // for each seat: segments (20.95,-12.5)→approach and approach→entry: canWalk true, and the 2D distance to every
  // static box with top > 0.1 is ≥ 0.3 (the couch and table are below the 0.85 m canWalk ray);
  // the seat lies within 0.8 m of its entry
});
it('customers lounge on the casino couch', () => {
  // NpcManager with spots = bar seats + CASINO_COUCH_SEATS, rng forcing a bar visit and the casino couch pick:
  // the NPC walks approach → entry → seat, its activity becomes 'lounging', and its pose is COUCH_POSE
});
it('signs hang on the east and north walls, flush, one per suit', async () => {
  // ♠ ♥ at x 28.97 rotY -π/2; ♦ ♣ at z -16.97 rotY 0; y 3.3; textures drawn once (no redraw on update)
});
it('runners lie on the two aisles above the lounge carpet', async () => { /* y 0.012, x 20.95 and 26.0 */ });
it('palms, the drinks cart and the coffee table are solid', async () => { /* colliders and occluders at the table's spots */ });
it('sconces sit above head height with no light', async () => { /* y 2.7; no new THREE.Light in the scene */ });
it('every nav edge stays walkable and every casino seat stays reachable', async () => {});
it('dispose frees every sign texture once', async () => {});
```

- [ ] **Step 2: Run** the test files. Expect FAIL.
- [ ] **Step 3: Implement.** If a `securityCameras.test.ts` probe fails because a palm shadows its camera, move that palm up to 0.5 m along its wall and list the move in the report.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V4A casino couch, suit signs, runners, palms, drinks cart and sconces`.

---

### Task 9: Browser smoke and screenshot scripts (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-25-pay-to-work-v4a/smoke-v4a.cjs`, `shots-v4a.cjs`

- [ ] **Step 1: Write `smoke-v4a.cjs`**, based on `.superpowers/sdd/2026-12-25-pay-to-work-v3c2/smoke-v3c2.cjs`.
  - Keep its header unchanged: headless launch, the pointer-lock init script between `newPage` and `goto`, and the `window.qa` route injection.
  - Give it lettered sections that can each run alone, with its `COPY` block taken verbatim from the value table.
  - Cover:
    - **A:** a staged glasses job. Three spots in three places; pick all three; the hint text; the bartender prompt and E hands over; then E opens the bar menu.
    - **B:** the job board line.
    - **C:** no desk monitor (scene query).
    - **D:** the claw hum fades after 3 s idle (spy on `SoundManager`).
    - **E:** a staged report shows `Tickets carried over:` with half the excess.
    - **F:** walk into the back of West stall 2 and close the door. Inside, and the door closes.
    - **G:** cabinets 46 and 47 are playable from their play spots.
    - **H:** Frank is seated and talkable.
    - **I:** a customer lounges on the casino couch (staged).
    - **J:** carry two disguises; the claw, Dez and the locker refuse a third with the new text.
    - **K:** Esc never opens Pause.
- [ ] **Step 2: Write `shots-v4a.cjs`** (1280×720): the Token Tap from the bar end showing a spread layout, the bartender's hand-over prompt, the manager's and bartender's heads close up, a deep stall from its door, the South Hall spine with slots 46–47, Frank in his armchair, the NW couch corner, the casino from the west aisle with the signs and runners.
- [ ] **Step 3: Check, without opening a browser:** `node .superpowers/sdd/check-browser-scripts.cjs` exits 0, and `node --check` passes on both scripts. Do NOT run them. The user runs browser tests, or gives the go-ahead for one run.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS. There is nothing to commit: the scripts are git-ignored. Record them in the ledger.

---

## Notes on the breakdown

- **Order.** Tasks 1–2 are pure sim and UI with no world dependency. Task 3 needs neither. Task 6 is the only seeded re-record, and it comes after every task that adds tests pinning seeded jobs, so the re-record happens once.
- **Task 4 owns the head-face test; Task 7 extends it.** Frank's new fedora is checked by the same rule as the manager's hair.
- **`STALL_CENTER_X` is renamed `STALL_ANCHOR_X`** (Task 5). After the extension the asset origin is no longer the stall's centre, and V4B/V4E read these names.
- **Frank's sway:** `NpcManager` keeps bobbing and turning him around his seated base. A 1.2 cm bob reads as breathing in a chair, so it stays.
- **No merges or splits** beyond the spec's A1–A7: A6 is two tasks (Frank, then the rest), because a reviewer could approve one and reject the other.
