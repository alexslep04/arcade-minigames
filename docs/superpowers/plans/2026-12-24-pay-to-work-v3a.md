# Pay to Work — V3A Implementation Plan (Crime-Loop Rebalance, Escorted Shakedowns & a Living Casino)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver V3A:
- Richer, area-based pickpocket loot with 50% / 25% payout zones and a repurposed Sticky Fingers.
- A harder claw machine, where a catch is positional and a separate GRIP meter decides the hold.
- 42 cabinets: two benches become `cabinet_40` / `cabinet_41`.
- Per-cabinet daily records with house records, and a daily arcade challenge.
- An escorted high-score shakedown with a 10% pass fee and a 50% fail cut.
- Guards that open every door except stall doors, and NPCs that close stall doors behind them.
- Slightly slower guards and halved starting cash.
- Customers gambling in Lucky Lounge seats, with 18 customers.
- Real-looking ceiling-hung and wall-arm TVs with Daily Challenge and Today's Records cards.

**Architecture:**

New pure modules:
- `src/sim/records.ts`: house records, NPC session scores, daily challenge, record updates.
- `src/world/areas.ts`: which pocket area an `(x, z)` point is in.
- `src/world/casinoSeats.ts`: casino seat spots and seat occupancy.
- `src/world/recordDisplay.ts`: cabinet record-plate text.

Existing pure modules gain functions:
- `src/sim/crime.ts`: area pockets, `pickpocketZones`, shakedown cut math.
- `src/stealthFlow.ts`: escort rules.
- `src/world/restroomTraffic.ts`: guard-opened doors.

Three.js-side changes:
- `SecurityGuardManager` gains door opening, an `escorting` mode and nav path distance.
- `NpcManager` gains NPC session-end events, stall-door closing and a `gambling` activity with a seated pose.
- `ArcadeWorld` gains cabinet record plates, a guard nav graph with restroom common nodes, casino seat spots and the rebuilt TV mounts.
- `src/main.ts` replaces the random-game shakedown with an escort flow, and `HudView` gains an objective line with a bearing arrow.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-24-pay-to-work-v3a-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-24-pay-to-work-v3a-design.md). Read its §4 "Interactions" before any task. Where it conflicts with older V2 docs or plans, V3A wins: guards open every door except stall doors; a shakedown fail costs 50% of cash, not all of it; records, shakedowns and the challenge use raw `baseTickets`.
**Branch:** `2026-12-24-pay-to-work-v3a` (already created from `2026-12-24-pay-to-work-v3-design`; do not switch).

## Global Constraints

- **Pure simulation boundary:** `src/sim/` has zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`, `localStorage`). The new pure helpers `src/world/areas.ts`, `src/world/casinoSeats.ts` and `src/world/recordDisplay.ts` must not import `three` or touch DOM globals either. Storage and rng are always injected.
- **Safe DOM:** zero `innerHTML` anywhere (use `createElement` / `textContent`).
- **Deterministic tests:** no unmocked `Math.random()` in new or changed tests. Every new random roll takes an injected `rng: () => number`.
- **Floor & colliders:** the floor collider top stays at `y = -0.05`. Every new or moved prop gets accurate colliders and is registered as an occluder: the 2 new cabinets, and the TV screens, poles and arms. No prop may block a nav-graph edge; tests check edges with `InteractableManager.canWalk`.
- **Prompts:** every on-screen key prompt goes through `formatPrompt` with the live keybind map. That covers `Seat Taken`, `Walk to …`, the cabinet record line, the challenge line and the escort cabinet prompt.
- **Overlays & modes:** Esc closes overlays without opening Pause. Every new mode, including the escort, tears down on timer expiry, `handleShiftEnded` and `handleRestartRun`. Reuse the `openStealth` / `forfeitStealth` pattern.
- **GPU hygiene:** redraw canvases only when their content key changes, and dispose every geometry, material, texture and render target created.
- **Scope:** do NOT implement V2B Colyseus online multiplayer. Do not build any V3B–V3D feature: no broken cabinets, jobs, toolkit, staff wing or casino restroom. Where V3A says "playable", it only excludes claw machines for now.
- **Exact values (spec):**
  - Budget table `$5.00, $5.00, $5.50, $5.50, $6.00, $6.00, $6.50, $6.50, $7.00, $7.50`, then +$0.50 every even shift.
  - Pockets: cash `200–800¢`, tickets `80–300`. Centre zone pays `50%`, bands pay `25%`. Sticky Fingers L1 = zones ×1.25 and marker ×0.85; L2 = zones ×1.5 and marker ×0.70.
  - Claw: swing `±40 px` with a `1.4 s` period, catch radius `32 px`, grip `= 100·s^2.2`.
  - Slots: `42`. Records use raw `baseTickets`. The challenge target is ≈1.5× the house record, rounded to 5, and pays `200` tickets once.
  - Shakedown: pass fee `10%` and fail cut `50%` of current cash, both rounded down. A pass needs a score strictly above the record.
  - Escort: flee if more than `6 m` from the guard or more than `30 s` elapse. The guard follows at `1.5 m`.
  - Guard chase `6.0 m/s`, patrol `1.8 m/s`, door pause `0.4 s`.
  - NPC closes a stall door once `1.2 m` clear of it. Seated gambling lasts `20–60 s`. `18` customers.
  - TV screen `≈1.5 × 0.85 m`, bezel `≈0.04 m`, tilt `8°` down, 14 screens.
- **Shell:** commands are written for PowerShell. In Git Bash, replace `; if ($LASTEXITCODE -eq 0) { X }` with `&& X`.

## Review Focus

1. **Escort can never soft-lock or double-resolve the player.**
   - Every escort exit dispatches `SECURITY_SHAKEDOWN_RESOLVE` exactly once and returns the guard to patrol: pass, fail, Esc forfeit, flee by distance, 30 s timeout, timer expiry, shift end and restart.
   - Blocked interactions never leave the player stuck. The two outer restroom doors stay usable, and the escort cabinet is always reachable: the NPC on it is shooed.
   - Other guards cannot catch the player again mid-escort.

   *(Pinned in Tasks 4 & 7)*
2. **Shakedown money math.**
   - The pass fee is `floor(cash × 0.10)` and the fail cut is `floor(cash × 0.50)`.
   - Only a strict beat passes, and a pass sets the record. A tie, a forfeit, a flee, or a shift ending mid-escort fails.
   - `evaluateShift` settles an active shakedown as a 50% fail, not all cash.
   - Tickets are never touched.

   *(Pinned in Task 4)*
3. **Records stay comparable.**
   - Records, the challenge and the shakedown all compare raw `baseTickets`. Boosted payouts never leak in.
   - Records reset to house records on every shift and on `START_RUN`, sized to the 42-slot assignment.
   - NPC session scores never exceed `skilledRun`.
   - The challenge pays once per shift, never from a shakedown run, never on a forfeited run, and never picks the same game two shifts in a row.

   *(Pinned in Tasks 4 & 5)*
4. **The closed stall stays the one safe spot.**
   - Guards never toggle, open or path into a stall door or stall interior node.
   - A closed stall blocks guard line of sight.
   - Guard-opened outer doors auto-close only when no guard, customer or player is in the swing radius, so a collider is never re-enabled on an agent.
   - An NPC never closes a stall the player is in or standing at (0.9 m), or a stall another NPC has reserved.

   *(Pinned in Task 6)*
5. **Seat occupancy is two-way exclusive.**
   - An NPC never takes the player's seat, and the player cannot sit in an NPC's seat. The prompt reads `Seat Taken` and is not actionable.
   - Walk-up roulette and dice felt bets stay usable.
   - Seated gamblers are distracted for pickpocketing and get cash pockets, yet still witness through their facing cone.

   *(Pinned in Task 8)*
6. **Pocket lock-in.** The first open of the pickpocket minigame on an NPC, even one cancelled with Esc, fixes that NPC's loot kind and amount for the shift. Moving the NPC into another area cannot re-roll it. *(Pinned in Task 1)*
7. **TV cost & disposal at 14 screens.**
   - Each canvas redraws only when its card key changes.
   - The portrait renders once per wanted change.
   - `dispose()` frees all 14 canvas textures and every mount geometry and material.
   - No TV blocks a nav edge or intersects a fixture.

   *(Pinned in Task 9)*

---

### Task 1: Halved Budgets & Pickpocket Rebalance (Area Loot, 50/25 Zones, Sticky Fingers)

**Files:**
- Modify: `src/sim/config.ts` (`SHIFT_SCHEDULE_TABLE`, `getShiftSchedule`, `StickyFingersConfig`, `UPGRADES.sticky_fingers`)
- Modify: `src/sim/crime.ts` (pocket bounds and areas, `pickpocketZones`, `PICKPOCKET_RESOLVE` validation; remove `stealCapPercent`)
- Create: `src/world/areas.ts` (pure)
- Modify: `src/minigames/pickpocket.ts`, `src/ui/upgradeShop.ts`, `src/main.ts` (`startPickpocket`, `npcPockets.pocketFor`)
- Test: `tests/sim/config.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`, `tests/sim/engine.test.ts` (starting-cash expectations), `tests/ui/pickpocketAndWardrobe.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/world/areas.test.ts` (new), `tests/ui/uiViews.test.ts` (upgrade shop text, if asserted)

**Interfaces:**
- `config.ts`:
  - `SHIFT_SCHEDULE_TABLE` budgets become `500, 500, 550, 550, 600, 600, 650, 650, 700, 750`. Quotas are unchanged.
  - Past the table, `baseBudgetCents += 50` on each even shift instead of `100`. Shift 11 → `{750, 18650}`, shift 12 → `{800, 25750}`. Update the doc comment.
  - `StickyFingersConfig` replaces `capPercentByLevel` with `zoneScaleByLevel: readonly number[]` and `markerSpeedScaleByLevel: readonly number[]`.
  - `UPGRADES.sticky_fingers`: `zoneScaleByLevel: [1, 1.25, 1.5]`, `markerSpeedScaleByLevel: [1, 0.85, 0.7]`, description `'Wider pickpocket grab zones (+25% / +50%) and a slower marker (−15% / −30%).'`. Costs and `maxLevel` are unchanged.
- `crime.ts`:
  ```ts
  export const POCKET_BOUNDS = { cash: [200, 800], tickets: [80, 300] } as const;
  export type PocketArea = 'arcade' | 'casino' | 'restroom' | 'bar';
  export const PICKPOCKET_CENTER_PERCENT = 50;
  export const PICKPOCKET_BAND_PERCENT = 25;
  export function rollNpcPocket(rng: Rng, area: PocketArea): NpcPocket;
  //   arcade → 'tickets', casino → 'cash' (no rng consumed for kind);
  //   restroom | bar → rng() < 0.5 ? 'cash' : 'tickets';
  //   then amount = min + floor(rng() * (max - min + 1))
  export interface PickpocketZone { end: number; prize: 0 | 25 | 50 }
  export function pickpocketZones(distracted: boolean, stickyFingersLevel: number): { zones: PickpocketZone[]; markerSpeed: number };
  ```
  - `pickpocketZones` details:
    - Let `s = zoneScaleByLevel[level] ?? 1`, `c = (distracted ? 32 : 12) * s` and `b = 16 * s`.
    - The zone ends are `50 - c/2 - b` (prize 0), `50 - c/2` (25), `50 + c/2` (50), `50 + c/2 + b` (25) and `100` (0).
    - `markerSpeed = (distracted ? 90 : 140) * (markerSpeedScaleByLevel[level] ?? 1)`. The units are % of track per second, as today.
  - `PICKPOCKET_RESOLVE`:
    - The pocket must lie within `POCKET_BOUNDS`.
    - `percent` must be exactly `0`, `25` or `50`; anything else returns the state unchanged.
    - `loot = Math.floor(amount * percent / 100)`. All other rules are unchanged.
  - Delete `stealCapPercent` and fix its importers.
- `src/world/areas.ts` (pure, no imports from `scene.ts`):
  ```ts
  export const CASINO_AREA = { minX: 17, maxX: 29.2, minZ: -17.2, maxZ: 17.2 };
  export const BAR_AREA = { minX: -31, maxX: -15, minZ: 2, maxZ: 23 };
  export const RESTROOM_AREAS = [ { minX: -37.5, maxX: -31, minZ: -16, maxZ: -5 }, { minX: -6.5, maxX: 4.5, minZ: 23, maxZ: 29.5 } ];
  export function pocketAreaAt(x: number, z: number): PocketArea; // restroom → casino → bar → 'arcade' (bounds inclusive)
  ```
- `PickpocketMinigame` builds its zones and marker speed from `pickpocketZones(options.distracted, options.stickyFingersLevel)`. The zone labels are `50%`, `25%` and `Busted`, and the title is unchanged.
- `upgradeShop.ts` Sticky Fingers summary:
  - `fmt(l) = \`Grab zones +${Math.round((zoneScale[l]-1)*100)}%, marker −${Math.round((1-speedScale[l])*100)}%\``.
  - Maxed: `${fmt(level)} (Maxed)`. Otherwise: `${fmt(level)} → ${fmt(level+1)}`.
- `main.ts` `startPickpocket`:
  - `npcPockets.pocketFor(npcId, () => rollNpcPocket(Math.random, pocketAreaAt(agent.x, agent.z)))`, where `agent` is the matching entry of `npcManager.getAgents()`.
  - If the NPC is missing, fall back to `'arcade'`.
  - `PocketCache` keeps caching per NPC per shift. Its first call locks both the kind and the amount, even when the minigame is then cancelled.

- [ ] **Step 1:** Write failing tests:
  - `config.test.ts`: the new 10-row budget table, shift 11 = 750 and shift 12 = 800.
  - `crimeAndWardrobe.test.ts`:
    - `rollNpcPocket` per area with scripted rng. Arcade `[0]` → `{tickets, 80}`. Casino `[0.999999]` → `{cash, 800}`. Bar `[0.4, 0]` → `{cash, 200}`. Restroom `[0.6, 0.999999]` → `{tickets, 300}`.
    - Over 1,000 seeded rolls per area, every amount lies within the bounds.
    - `PICKPOCKET_RESOLVE` with a cash 400 pocket: percent 50 → +200¢ stolen; 25 → +100¢; 10 → unchanged state; amount 150 (below the new minimum) → unchanged.
    - Sticky Fingers level never changes the loot percent.
  - `pickpocketZones` table:
    - normal L0 ends `[28, 44, 56, 72, 100]`, speed 140
    - distracted L0 `[18, 34, 66, 82, 100]`, speed 90
    - normal L2 `[17, 41, 59, 83, 100]`, speed 98
    - distracted L2 `[2, 26, 74, 98, 100]`, speed 63
    - L1 normal speed `119`
  - `tests/world/areas.test.ts`:
    - `pocketAreaAt(23, 0) === 'casino'`, `(-25, 10) === 'bar'`, `(-34, -10) === 'restroom'`, `(-1, 26) === 'restroom'`, `(0, 0) === 'arcade'` and `(-20, -10) === 'arcade'`.
    - The restroom rectangles equal `RESTROOM_ANNEX_BOUNDS` / `SOUTH_RESTROOM_ANNEX_BOUNDS` from `scene.ts` (import them in the test only).
  - `stealthFlow.test.ts`: `PocketCache.pocketFor('npc_1', rollA)` followed by `pocketFor('npc_1', rollB)` (a different area) returns the first pocket and never calls `rollB`.
  - `pickpocketAndWardrobe.test.ts`:
    - Update the zone-width and label assertions to the new zones.
    - A grab at 50% of the track gives `50`, and a grab inside a band gives `25`.
    - At Sticky Fingers L2 the marker covers less ground per second (speed 98 vs 140).
- [ ] **Step 2:** Implement the config, `crime.ts`, `areas.ts`, the minigame and the upgrade-shop changes, then the `main.ts` call. Fix every test that assumed a `$10.00` starting budget (grep `tests/` for `1000` near `cashCents` / `baseBudgetCents`).
- [ ] **Step 3:** Run `npx vitest run tests/sim/ tests/ui/ tests/world/areas.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(crime): halve shift budgets, double pockets with area-based loot, 50/25 payout zones and zone-widening Sticky Fingers`).

---

### Task 2: Claw Machine — Positional Catch, Wider Swing & a Slow GRIP Meter

**Files:**
- Modify: `src/minigames/clawMachine.ts`
- Modify: `src/main.ts` (pass `Math.random` explicitly to `new ClawMachineMinigame`)
- Test: `tests/minigames/clawMachine.test.ts`

**Interfaces (`clawMachine.ts`):**
```ts
export const CLAW_CAPSULE_RADIUS_PX = 32;
export const CLAW_SWING_PX = 40;
export const CLAW_SWING_PERIOD_S = 1.4;
export function clawCatch(x: number): number; // nearest capsule index if |x − center(i)| ≤ 32, else −1
export function createGripSignal(rng: () => number): (t: number) => number;
//   consumes exactly 3 rng() calls for phases p1..p3 = rng() * 2π;
//   s(t) = 0.5 + 0.5 * (0.5 sin(2πt/4.6 + p1) + 0.3 sin(2πt/2.9 + p2) + 0.2 sin(2πt/7.3 + p3));
//   returns 100 * s^2.2 (0..100)
export class ClawMachineMinigame {
  constructor(onComplete: (grabbed: boolean) => void, rng = Math.random, gripSignal = createGripSignal(rng));
}
```
Behaviour:
- **Aim:** `x = rail + 40 * sin(2π * elapsed / 1.4)`. The rail speed (180 px/s) and its clamp are unchanged. Remove the dotted aim line entirely.
- **GRIP meter:** a grip clock advances in `update` while aiming. The primary stat shows `Math.round(gripSignal(clock)) + '%'` and no longer reflects position. The hint becomes `'One drop • Catch a capsule • GRIP decides if it holds'`.
- **Drop:**
  - `locked = gripSignal(clock)` and `caught = clawCatch(x)`.
  - Only if `caught >= 0`, `held = rng() * 100 < locked`. A miss consumes no rng.
- **Lift:**
  - A held capsule rides the claw to the end, and `onComplete(true)`.
  - A caught capsule that is not held rides up from 0.6 s, visibly slips at 1.0 s, falls back to its rest y (328), and `onComplete(false)`.
  - An empty grab calls `onComplete(false)`.
  - The total drop time of 1.6 s is unchanged.
- The `CLAW_MACHINE_TICKET_COST` (150), prizes and the plushie consolation are untouched.

- [ ] **Step 1:** Replace the `clawGrip` tests with failing tests:
  - `clawCatch`: `60 → 0`, `92 → 0`, `93 → −1`, `120 → −1`, `300 → 2`, `452 → 3`.
  - Grip distribution, using 5 seeds of a small LCG `rng` in the test and sampling `t = 0..600` step `0.05`:
    - the fraction with grip `< 25` is in `[0.40, 0.65]`;
    - the fraction `> 90` is `≤ 0.07`;
    - the fraction `> 50` is `≥ 0.08`;
    - consecutive samples differ by `≤ 9`;
    - some `t` has `|g(t) − g(t + 4.6)| > 10` (not periodic at the main term).
  - `createGripSignal` calls `rng` exactly 3 times.
  - Game with `gripSignal = () => 80`, positioned at a capsule centre:
    - rng `0.5` → `done([[true]])`;
    - rng `0.9` → slip → `done([[false]])`;
    - between capsules → rng not called at drop and `done([[false]])`.
  - The primary stat shows `'80%'` while aiming.
  - With a recording mock `ctx`, no `fillRect` call has width 2 and height 7 (the aim line is gone).
  - Keep the forfeit / forced-teardown test.
- [ ] **Step 2:** Implement, and pass `Math.random` explicitly in `main.ts`.
- [ ] **Step 3:** Run `npx vitest run tests/minigames/clawMachine.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(claw): positional catch, wider 1.4s swing, no aim line and a slow power-curved GRIP hold roll`).

---

### Task 3: 42 Cabinets — Two Benches Become `cabinet_40` & `cabinet_41`

**Files:**
- Modify: `src/sim/config.ts` (`EXTRA_CABINET_SLOTS`, `TOTAL_ARCADE_CABINET_SLOTS`)
- Modify: `src/sim/engine.ts` (`createShuffledMachineSlotAssignment`)
- Modify: `src/world/scene.ts` (`slotTransforms` at ~2206, the bench list at ~2454, comments that say 40)
- Modify: `src/world/npcs.ts` (comment only)
- Test: `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`, `tests/world/world.test.ts`, `tests/world/npcs.test.ts`

**Interfaces / values:**
- `export const EXTRA_CABINET_SLOTS = 2;` and `TOTAL_ARCADE_CABINET_SLOTS = ALL_MACHINE_IDS.length * CABINETS_PER_MACHINE + EXTRA_CABINET_SLOTS` (42).
- `createShuffledMachineSlotAssignment(rng)`:
  - `i1 = clampIndex(floor(rng() * 20))`, then `i2 = clampIndex(floor(rng() * 19))`; if `i2 >= i1`, `i2++`.
  - `slots = [...ALL, ...ALL, ALL[i1], ALL[i2]]`, then the existing clamped Fisher–Yates over 42 entries.
  - Result: two distinct games appear 3 times and every other game appears 2 times.
- `scene.ts`:
  - Append slot 40 `{ x: -5.5, z: 14.5, rotY: Math.PI }` and slot 41 `{ x: 4.5, z: 14.5, rotY: Math.PI }`. Each faces north into the hall, and its NPC anchor lands at `z ≈ 13.32`.
  - Remove the two benches at `(-5.5, 14.5)` and `(4.5, 14.5)` (mesh, occluder and static box); keep the other 3.
  - The new cabinets get the same collider as every non-side-facing cabinet, `addStaticBox(x, 1.0, z, 0.52, 1.0, 0.5)`, plus the same registration, live screen and anchor through the existing slot loop.
  - Fix every hard-coded 40/39 (listed in the test files below).

- [ ] **Step 1:** Write failing tests:
  - `config.test.ts`: `TOTAL_ARCADE_CABINET_SLOTS === 42`.
  - `engine.test.ts`: `expectEveryMachineAppearsTwice` becomes `expectSlotAssignment(assignment)`:
    - length 42;
    - every id appears at least twice;
    - exactly two ids appear 3 times;
    - no id appears 4 times.

    Also: two different seeds yield different extra pairs, and the same seed reproduces the same assignment.
  - `world.test.ts`:
    - `cabinet_41` resolves via `getSlotMachineId`.
    - The length-mismatch error now reads `/Expected 42 machine IDs/`.
    - The `buildArcade()` static boxes include `(-5.5, 1, 14.5, 0.52, 1, 0.5)` and `(4.5, 1, 14.5, 0.52, 1, 0.5)`, and no bench-sized box (`hx 1.02, hz 0.34`) is centred at `z = 14.5`.
    - Every edge of both the arcade and customer graphs still passes `canWalk` (doors open for the customer graph).
    - Every cabinet anchor of slots 40/41 has `canWalk` from the nearest arcade-graph node.
  - `npcs.test.ts`: in `solidObstacles`, replace `bench_south_w` / `bench_south_e` with `cabinet_40 {-6.02, -4.98, 14.0, 15.0}` and `cabinet_41 {3.98, 5.02, 14.0, 15.0}`. Zero arcade-graph edges intersect them.
- [ ] **Step 2:** Implement the config, engine and scene changes, and update the remaining 40-assumptions and test titles.
- [ ] **Step 3:** Run `npx vitest run tests/sim/ tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): replace the two south-hall benches with cabinet_40/41 for 42 seeded slots`).

---

### Task 4: Per-Cabinet Daily Records, Daily Challenge & 10% / 50% Shakedown Math (Sim)

**Files:**
- Create: `src/sim/records.ts`
- Modify: `src/sim/config.ts` (`MACHINE_SCORE_PROFILES`, shakedown and challenge constants; remove `SHAKEDOWN_TARGET_TICKETS`)
- Modify: `src/sim/types.ts`
- Modify: `src/sim/crime.ts`, `src/sim/engine.ts`
- Modify: `src/stealthFlow.ts` (`shakedownBannerText`)
- Modify: `src/main.ts` (minimal wiring so the build stays green, listed below)
- Test: `tests/sim/records.test.ts` (new), `tests/sim/engine.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`, `tests/ui/stealthFlow.test.ts`

**Interfaces:**
- `config.ts`:
  ```ts
  export interface MachineScoreProfile { houseRecord: number; skilledRun: number }
  export const MACHINE_SCORE_PROFILES: Record<MachineId, MachineScoreProfile>; // every game { houseRecord: 60, skilledRun: 120 }
  export const SHAKEDOWN_PASS_FEE_RATE = 0.10;
  export const SHAKEDOWN_FAIL_CUT_RATE = 0.50;
  export const DAILY_CHALLENGE_REWARD_TICKETS = 200;
  export const DAILY_CHALLENGE_TARGET_MULTIPLIER = 1.5;
  ```
  Decision: every game uses house 60 and skilled 120. All 20 games were tuned to "~60–140 base tickets per skilled run" (V2C spec), and 60 is 50% of 120. The old flat shakedown bar was also 60. Retune per game after playtest.
- `types.ts`:
  - `export interface DailyChallenge { machineId: MachineId; targetScore: number; awarded: boolean }`.
  - `GameState` adds `cabinetRecords: number[]` (length = `machineSlotAssignment.length`) and `dailyChallenge: DailyChallenge`.
  - `ActiveMachinePlay` adds `slotIndex?: number`.
  - `PAY_MACHINE_ENTRY` adds `slotIndex?: number`.
  - New action `{ type: 'NPC_MACHINE_SESSION'; slotIndex: number }`.
  - `SECURITY_SHAKEDOWN_RESOLVE` becomes `{ playerId; slotIndex: number; baseTickets: number; forfeited?: boolean }`.
- `records.ts` (pure):
  ```ts
  export function createCabinetRecords(assignment: readonly MachineId[]): number[]; // houseRecord per slot
  export function rollNpcSessionScore(machineId: MachineId, rng: Rng): number;
  //   min(skilledRun, floor(houseRecord * (0.4 + 1.2 * rng() ** 2)))   → 24..96 for 60/120
  export function challengeTargetFor(machineId: MachineId): number; // round(1.5 * houseRecord / 5) * 5 → 90
  export function pickDailyChallenge(previous: MachineId | null, rng: Rng): DailyChallenge;
  //   uniform over ALL_MACHINE_IDS minus previous (one rng() call, clamped index); awarded false
  export function applyRecordScore(records: readonly number[], slotIndex: number, score: number): number[];
  //   returns the SAME array when slotIndex invalid or floor(score) <= records[slotIndex]; else a copy with the new value
  export function describeDailyChallenge(c: DailyChallenge): string;
  //   `Daily Challenge: score ${target}+ on ${MACHINES[id].name} for +200 tickets.`
  ```
- `crime.ts`:
  - `export function shakedownCutCents(cashCents: number, passed: boolean): number` returns `Math.floor(cashCents * (passed ? 0.10 : 0.50))`.
  - `resolveShakedown(player, passed)` sets `cashCents: cash − shakedownCutCents(cash, passed)`; the rest is unchanged.
  - `SECURITY_SHAKEDOWN_RESOLVE` requires `shakedownActive`. Then:
    - `passed = !forfeited && Number.isInteger(slotIndex) && 0 <= slotIndex < records.length && Number.isFinite(baseTickets) && floor(baseTickets) > records[slotIndex]`;
    - on a pass, the state's `cabinetRecords` becomes `applyRecordScore(...)`;
    - tickets are untouched.

  `applyCrime` must now return the updated `cabinetRecords` on the `GameState`.
- `engine.ts`:
  - **Initial state:** `createInitialState` computes the assignment first, then `cabinetRecords = createCabinetRecords(assignment)`, then `dailyChallenge = pickDailyChallenge(null, rng)`. `NEXT_SHIFT` does the same with `previous = state.dailyChallenge.machineId`.
  - **`PAY_MACHINE_ENTRY`:** stores `slotIndex` only if it is an integer in range and `assignment[slotIndex] === machineId`; otherwise it stores `undefined`. Payment is unchanged.
  - **`RECORD_ARCADE_RESULT`:** when `!forfeited`, with `raw = Math.max(0, Math.floor(baseTickets))`:
    - if `active.slotIndex !== undefined`, then `cabinetRecords = applyRecordScore(records, slotIndex, raw)`;
    - if `!dailyChallenge.awarded && machineId === dailyChallenge.machineId && raw >= targetScore`, then add 200 to `tickets`, `totalTicketsEarned` and `shiftStats.ticketsEarned` (not `machineTickets`), and set `awarded: true`.
  - **`NPC_MACHINE_SESSION`:** only during the `shift` phase and with a valid slot. It sets `cabinetRecords = applyRecordScore(records, slot, rollNpcSessionScore(assignment[slot], rng))`.
  - **`evaluateShift`:** an active shakedown settles as failed, which is now a 50% cut.
- `stealthFlow.ts`: `shakedownBannerText(machineName: string, record: number)` returns `` `SECURITY SHAKEDOWN: Beat today's best of ${record} on ${machineName} — or lose half your wallet.` ``. Keep `pickShakedownMachine` until Task 7 removes it.
- `main.ts` (interim, replaced by Task 7):
  - `PAY_MACHINE_ENTRY` passes `slotIndex` parsed from `activeCabinetSlotId` (`cabinet_N`).
  - `startShakedown` chooses `slotIndex = state.machineSlotAssignment.indexOf(machineId)` and shows the banner with `state.cabinetRecords[slotIndex]`.
  - `settleShakedown` dispatches the new resolve shape.
  - Toasts: pass `Guard: "Nice score, kid. Processing fee." (−$X.XX)`; fail `Guard: "Weak. Half your wallet, thanks." (−$X.XX)`. X is the cash difference before and after the dispatch.

- [ ] **Step 1:** Write failing tests in `tests/sim/records.test.ts`:
  - `createCabinetRecords` of a 42-slot assignment returns 42 × `60`.
  - `rollNpcSessionScore` gives `24` for rng `0` and `96` for rng `0.999999`. Over 2,000 seeded rolls it never exceeds `skilledRun`, and around 20–40% beat 60.
  - With the profile temporarily mocked to `houseRecord 110`, `rollNpcSessionScore` is capped at `120`.
  - `challengeTargetFor('snake') === 90`.
  - `pickDailyChallenge('snake', rng)` over 500 seeded calls never returns `'snake'` and covers all other 19 games.
  - `applyRecordScore` returns the same array for a tie, a lower score or an invalid slot, and a new array for a beat.
  - `describeDailyChallenge` text.
- [ ] **Step 2:** Write failing engine and crime tests:
  - `START_RUN` / `createInitialState` give records of length 42, all 60, and a challenge.
  - `NEXT_SHIFT` resets records to 60 and never repeats the challenge machine.
  - **Paid run:** `PAY_MACHINE_ENTRY {slotIndex: 3}` then `RECORD_ARCADE_RESULT baseTickets 74` gives `records[3] === 74`, with Ticket Printer at level 5 and Double Trouble active, which proves the record is raw. A forfeited run leaves the record unchanged. A `slotIndex` whose machine mismatches is ignored.
  - **Challenge:** the first run ≥ 90 on the challenge game pays +200 tickets once. A second qualifying run pays nothing extra. A run on another game pays nothing.
  - **NPC sessions:** `NPC_MACHINE_SESSION` with rng `0.999999` sets the slot to 96; outside the shift it is a no-op.
  - **Shakedown** at $10.00 cash with the slot's record at 60:
    - `baseTickets 61` → cash `900` and record `61`;
    - `60` (tie) → cash `500` and record unchanged;
    - `forfeited` → `500`;
    - invalid slot → `500`;
    - cash `999` and fail → `500` (floor of 499.5 is 499, so 999 − 499 = 500);
    - tickets are unchanged in every case.
  - A timer expiry with an active shakedown leaves 50% of cash before carryover.
  - `crimeAndWardrobe.test.ts`: update the old "fail = 0" expectations.
  - `stealthFlow.test.ts`: the banner text.
- [ ] **Step 3:** Implement, apply the interim `main.ts` wiring, and fix the compile errors from the removed `SHAKEDOWN_TARGET_TICKETS`.
- [ ] **Step 4:** Run `npx vitest run tests/sim/ tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(sim): per-cabinet daily records with house records, NPC session scores, daily challenge and 10%/50% shakedown cuts`).

---

### Task 5: Showing Records & the Challenge — NPC Session Hook, Cabinet Record Plates, Prompts & Quip

**Files:**
- Create: `src/world/recordDisplay.ts` (pure)
- Create: `src/world/cabinetRecordPlates.ts` (`CabinetRecordPlates`)
- Modify: `src/world/npcs.ts` (`stepNpcAgent` returns the finished slot; `NpcManager.update` returns `MachineSlotInteractableId[]`)
- Modify: `src/world/interactables.ts` (cabinet prompt suffix)
- Modify: `src/world/scene.ts` (`ArcadeWorld.setCabinetRecords`; plates re-attached in `applyMachineSlotAssignment`; disposal)
- Modify: `src/main.ts` (dispatch `NPC_MACHINE_SESSION`, challenge toast, shift-start quip line, `setCabinetRecords` each frame)
- Test: `tests/world/recordDisplay.test.ts` (new), `tests/world/cabinetRecordPlates.test.ts` (new), `tests/world/npcs.test.ts`, `tests/world/world.test.ts` (prompt)

**Interfaces:**
- `recordDisplay.ts`:
  ```ts
  export function cabinetPlateText(record: number, isChallenge: boolean): string;
  //   isChallenge ? `★ TODAY'S BEST ${record}` : `TODAY'S BEST ${record}`
  export function cabinetPromptSuffix(record: number | undefined, challenge: { machineId: MachineId; targetScore: number; awarded: boolean } | null, machineId: MachineId): string;
  //   (record !== undefined ? ` · Today's Best ${record}` : '') + (challenge && !challenge.awarded && challenge.machineId === machineId ? ` · ★ Challenge ${challenge.targetScore}` : '')
  ```
- `stepNpcAgent(...)` now returns `MachineSlotInteractableId | null`: the slot id whose `playing_machine` session ended naturally (`stateTimer ≤ 0`) during this step. It returns `null` when the player took the cabinet or for any other transition. `NpcManager.update(...)` returns the collected ids (`readonly MachineSlotInteractableId[]`, a fresh array per call). Nothing else about NPC behaviour changes.
- `CabinetRecordPlates`:
  - **Shape:** one plate per slot, a `PlaneGeometry(0.70, 0.12)` with a 256 × 44 `CanvasTexture`, parented to the slot's current cabinet group at local `(0, 1.70, 0.37)`, between the screen top and the marquee bottom. Adjust by ±0.03 if it clips the screen or the marquee in the smoke screenshot.
  - **API:**
    - `attach(slotIndex: number, cabinet: THREE.Object3D): void` re-parents the plate and resets its last key.
    - `update(records: readonly number[], assignment: readonly MachineId[], challengeMachineId: MachineId | null): void` redraws a plate only when its `cabinetPlateText` changes.
    - `dispose(): void`.
  - **Look:** a dark `#0b0c10` background with gold `#ffd166` text in bold 26px monospace, and a white star when the game is the challenge.
- `ArcadeWorld`:
  - Owns one `CabinetRecordPlates`. It calls `attach(i, cabinet)` for every slot in the initial placement loop and in `applyMachineSlotAssignment`.
  - `setCabinetRecords(records, assignment, challengeMachineId)` forwards to `update`.
  - `dispose()` disposes the plates.
- `InteractableManager.buildHit`: every actionable or non-actionable cabinet prompt that names the game, including `Machine in Use`, gets `cabinetPromptSuffix(state.cabinetRecords[slotIndex], state.dailyChallenge, machineId)` appended. `slotIndex` is parsed from `cabinet_N`.
- `main.ts`:
  - For each slot id returned by `npcManager.update`, during the shift, dispatch `NPC_MACHINE_SESSION`.
  - After `RECORD_ARCADE_RESULT`, if `dailyChallenge.awarded` flipped to true, toast `★ DAILY CHALLENGE COMPLETE! +200 Tickets` and play the win sound.
  - The shift-start toast becomes `` `${nextManagerQuip('clockIn')} ${describeDailyChallenge(state.dailyChallenge)}` ``.
  - Each frame, call `world.setCabinetRecords(state.cabinetRecords, state.machineSlotAssignment, state.dailyChallenge.machineId)`. This is cheap, because plates redraw on key change only.

- [ ] **Step 1:** Write failing tests:
  - `recordDisplay.test.ts`: both functions, including an awarded challenge (no star suffix) and another game (no suffix).
  - `npcs.test.ts` (seeded rng): an NPC that reaches `playing_machine` and runs out its timer makes `stepNpcAgent` return its slot id exactly once. An NPC displaced by the player returns `null`.
  - `cabinetRecordPlates.test.ts` (with `createMock2dDocument`):
    - 3 updates with identical inputs draw each plate once (count `fillText` calls).
    - Changing one record redraws one plate.
    - Changing the challenge machine redraws only that game's plates.
    - `attach` to a new group re-parents the plate and forces a redraw.
    - `dispose` disposes every texture, the geometry and the materials.
  - `world.test.ts`: with a state whose `cabinetRecords[0] = 74` and whose challenge is slot 0's machine, the `cabinet_0` prompt ends `· Today's Best 74 · ★ Challenge 90`.
- [ ] **Step 2:** Implement and wire.
- [ ] **Step 3:** Run `npx vitest run tests/world/ tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): cabinet record plates, record and challenge prompts, NPC session scores and challenge quip`).

---

### Task 6: Guards Open Doors (Never Stall Doors), Slower Chase, NPCs Close Stall Doors

**Files:**
- Modify: `src/world/interactables.ts` (`canWalk` door filter, `blockingDoors`)
- Modify: `src/world/scene.ts` (export `createGuardNavigationGraph`, `ArcadeWorld.getGuardNavigationGraph`, `openDoorForGuard`, guard-opened state in `updateRestroomDoorTraffic`)
- Modify: `src/world/restroomTraffic.ts` (`resolveOuterDoorOpen` gains `guardOpened`)
- Modify: `src/world/securityGuards.ts` (speed constants, door control, investigation into restrooms)
- Modify: `src/world/npcs.ts` (stall-door closing after a visit; `NpcRestroomContext.stallDoorCenter`)
- Modify: `src/main.ts` (guards get the guard graph and a door control; `npcRestroom.stallDoorCenter`)
- Test: `tests/world/restroomTraffic.test.ts`, `tests/world/securityGuards.test.ts`, `tests/world/npcs.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- **`InteractableManager`:**
  - `canWalk(from, to, passDoor?: (id: DoorInteractableId) => boolean): boolean`. Door objects for which `passDoor(id)` is true are skipped in `blocked()`; everything else is unchanged.
  - `blockingDoors(from, to): DoorInteractableId[]` returns the door ids whose live geometry blocks the walking sweep from→to.
- **Guard graph:** `createGuardNavigationGraph(): WaypointNode[]` is the arcade graph (nodes 0–36) plus, from the customer graph, the 2 restroom entry nodes and the 10 spine nodes. They are re-indexed, with their `zone` tags kept and links to base nodes 26 and 15 preserved. There are **no stall-interior nodes**, and no node has a `stallId`. `ArcadeWorld.getGuardNavigationGraph()` returns it.
- **`restroomTraffic.ts`:** `resolveOuterDoorOpen({ ..., guardOpened?: boolean })` returns `playerOpen || npcNear || guardOpened === true || (currentlyOpen && (playerInSwing || guardInSwing))`.
- **`ArcadeWorld`:**
  - `openDoorForGuard(id: DoorInteractableId): boolean`:
    - only outer doors (`entry.outer`); a stall id returns `false` and changes nothing;
    - otherwise it sets `entry.guardOpened = true`, opens the door and disables the collider.
  - `updateRestroomDoorTraffic`:
    - clears `guardOpened` once no guard is within `OUTER_DOOR_NPC_RADIUS_M` (2.0) of the doorway centre;
    - a door then closes only when nobody (player, guard or customer) is in its swing radius.
  - `isGuardOpenableDoor(id)` is `!id.includes('stall_door')`.
- **`securityGuards.ts`:**
  ```ts
  export const GUARD_PATROL_SPEED_MPS = 1.8;
  export const GUARD_CHASE_SPEED_MPS = 6.0;
  export const GUARD_DOOR_PAUSE_SECONDS = 0.4;
  export interface GuardDoorControl { canOpen(id: DoorInteractableId): boolean; open(id: DoorInteractableId): void }
  static create(scene, assets, graph, world, onCatchPlayer, onPursuit?, doors?: GuardDoorControl)
  ```
  - **Route planning:** every `canWalk` in `route()`, `move()` and `reset()` passes `doors?.canOpen` as `passDoor`, so planned paths may cross closed openable doors.
  - **Doors in the way:** in `move()`, before stepping toward `next`, compute `blocking = world.blockingDoors(g, next).filter(doors.canOpen)`.
    - If any are blocking, the guard stands still and accumulates `doorWait`.
    - Once `doorWait ≥ 0.4`, it calls `doors.open(id)` for each blocking id, once per id while waiting.
    - It resets `doorWait` when nothing blocks.
  - **The catch** still requires the strict `canWalk(g, eye)` with no `passDoor`, so a guard never catches through a door.
  - **Speed:** `step = dt * (goal ? GUARD_CHASE_SPEED_MPS : GUARD_PATROL_SPEED_MPS) / remaining`.
  - **Investigation:** an investigation goal inside a closed stall falls back, through the existing nearest-reachable-node rule, to that stall's spine node. The guard searches for 3 s and resumes patrol. It never calls `open` with a stall id, because `canOpen` rejects stall ids.
  - **Patrol rng:** replace the patrol `Math.random()` in `route()` with an injected `rng` (a `create` parameter defaulting to `Math.random`), so the tests are deterministic.
- **`npcs.ts`:**
  - `NpcRestroomContext` gains `stallDoorCenter(id: StallDoorId): { x: number; z: number }`, and `NpcAgentState` gains `exitingStallId: StallDoorId | null`.
  - When `using_stall` ends, the NPC opens the door (as today) and sets `exitingStallId = id` before `abandonStall`.
  - On every later step, while `exitingStallId` is set and `distance(npc, stallDoorCenter(id)) ≥ 1.2`:
    - if `restroom.canCloseStall(id) && occupancy.holderOf(id) === null`, call `setStallDoor(id, false, false)`;
    - then clear `exitingStallId` either way (skipping when the player is inside or within 0.9 m).
- **`main.ts`:**
  - Guards are created with `world.getGuardNavigationGraph()` and `{ canOpen: isGuardOpenableDoor, open: id => world.openDoorForGuard(id) }`.
  - `npcRestroom.stallDoorCenter = id => world.getStallDoorCenter(id)`.

- [ ] **Step 1:** Write failing tests:
  - `restroomTraffic.test.ts`: the `guardOpened` truth-table rows.
  - `world.test.ts` (`buildArcade()` harness):
    - **Graph shape:** `createGuardNavigationGraph()` has 49 nodes, no `stallId`, symmetric neighbours, and every edge `canWalk` with `passDoor = isGuardOpenableDoor` while the doors are closed. With `restroom_door` closed, the West entry edge fails a plain `canWalk`.
    - **`blockingDoors`** over the West entry edge returns `['restroom_door']`.
    - **`openDoorForGuard`:** `openDoorForGuard('stall_door_2')` returns false and leaves the collider enabled. `openDoorForGuard('restroom_door')` opens it.
    - **Auto-close:** after `updateRestroomDoorTraffic([], farPlayer, [guardAt1.5m])` the door stays open; with the guard gone and no one within 1.2 m it closes; with the player 1.0 m from the doorway it never closes.
    - **Stall LOS:** with `stall_door_2` closed, `hasLineOfSight` from the spine node S2 at eye height to the stall interior point is false.
  - `securityGuards.test.ts`, with a real `InteractableManager` from the harness and a seeded rng:
    - **Into the restroom:** a guard investigating a goal in the West restroom common area with `restroom_door` closed calls `open('restroom_door')` no earlier than 0.4 s after reaching the door, then enters, and never calls `open` with a stall id.
    - **Closed stall:** a guard investigating a last-known position inside closed `stall_door_2` ends `patrolling` within 30 simulated seconds, never comes within 0.5 m of the stall interior point, and never calls `open('stall_door_2')`.
    - **Speed:** a pursuing guard covers `6.0 × dt` (±1e-6) per unobstructed update.
  - `npcs.test.ts` (seeded):
    - after a stall visit, the NPC calls `setStallDoor(id, false, false)` once it is ≥ 1.2 m from the door centre;
    - with `canCloseStall` false, it never closes the door;
    - with another NPC holding the stall, it never closes the door;
    - the closed stall is then `pickFree`-able.
- [ ] **Step 2:** Implement and wire.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(guards): guards open every door except stalls, chase at 6.0 m/s, and NPCs close stall doors behind them`).

---

### Task 7: Escorted High-Score Shakedown (Replaces the Random-Game Shakedown)

**Files:**
- Modify: `src/stealthFlow.ts` (escort constants and pure helpers; remove `pickShakedownMachine`)
- Modify: `src/world/securityGuards.ts` (`escorting` mode, `beginEscort`, `endEscort`, `pathDistance`)
- Modify: `src/world/npcs.ts` (`NpcManager.shooFromCabinet`)
- Modify: `src/ui/hud.ts` (`HudUpdateOptions.objective`), `src/style.css` (`.hud-objective`, `.hud-objective-arrow`)
- Modify: `src/main.ts` (escort state machine, interaction gating, prompt, teardown)
- Test: `tests/ui/stealthFlow.test.ts`, `tests/world/securityGuards.test.ts`, `tests/world/npcs.test.ts`, `tests/ui/uiViews.test.ts` (HUD objective)

**Interfaces:**
- **`stealthFlow.ts`:**
  ```ts
  export const ESCORT_FLEE_DISTANCE_M = 6;
  export const ESCORT_TIME_LIMIT_S = 30;
  export const ESCORT_FOLLOW_DISTANCE_M = 1.5;
  export function escortStatus(i: { playerToGuardM: number; elapsedS: number }): 'walking' | 'fled' | 'timeout';
  //   playerToGuardM > 6 → 'fled'; else elapsedS > 30 → 'timeout'; else 'walking'
  export function pickEscortCabinet(candidates: readonly { slotId: MachineSlotInteractableId; distance: number }[]): MachineSlotInteractableId | null;
  //   smallest finite distance; ties → lower slot index; none finite → null
  export function escortObjectiveText(gameName: string): string; // `Walk to ${gameName} — Security is watching`
  export function escortCabinetPrompt(record: number): string;   // `[E] Play for Security — Beat Today's Best ${record}`
  export function escortBlockedToast(): string;                 // 'Security is watching — get to the machine.'
  ```
- **`SecurityGuardManager`:**
  - `mode` gains `'escorting'`.
  - `pathDistance(from: WaypointXZ, to: WaypointXZ): number` runs Dijkstra over the guard graph using `canWalk` with the door filter. It returns `Infinity` when the target is unreachable. Off-graph endpoints are connected through walkable segments, as in `route()`.
  - `beginEscort(guardId: string): void` puts that guard in `escorting` and every other guard in `patrolling`.
  - `endEscort(): void` puts everyone in `patrolling` and resets `caught`.
  - `getEscortGuard(): Readonly<Guard> | null`.
  - In `update`, the escorting guard targets the player's position. It moves at `GUARD_CHASE_SPEED_MPS` but stops while within `ESCORT_FOLLOW_DISTANCE_M` and faces the player. It uses the same door handling, never triggers a catch, and the other guards skip pursuit and catch while an escort is active.
  - The `caught` early-return no longer freezes the escorting guard.
- **`NpcManager.shooFromCabinet(slotId)`:** any NPC playing at, or walking to, that slot drops it (`roaming`, `distracted = false`, `pickFreeWaypoint`). The method returns whether one was displaced.
- **HUD:** `HudUpdateOptions.objective?: { text: string; bearingRad: number | null } | null` renders a `.hud-objective` line (top centre, under the shift info) with a `.hud-objective-arrow` element whose `style.transform = rotate(${bearingRad}rad)`. It is hidden when `null`, and the DOM is updated only when the text or the rounded bearing changes.
- **`main.ts` escort flow:**
  1. **Catch.** `startShakedown(guardId)`:
     - The existing guard clause and `SECURITY_SHAKEDOWN_BEGIN` run, followed by the confiscation toast.
     - Candidates are `world.getCabinetAnchors()`, scored by `guards.pathDistance(playerPos, anchor.position)`. Pick with `pickEscortCabinet`. If there is no cabinet, resolve as a fail at once.
     - `npcManager.shooFromCabinet(slotId)`, then `guards.beginEscort(guardId)`.
     - `escort = { guardId, slotId, slotIndex, machineId, elapsed: 0, phase: 'walking' }`. The mode stays `'walking'`.
  2. **Walk.** Each `tick` while `escort.phase === 'walking'` and `mode === 'walking'` (Pause freezes the escort clock):
     - `elapsed += dt`, and check `escortStatus`.
     - `'fled'` or `'timeout'` → `resolveEscort({ baseTickets: 0, forfeited: true })`.
     - Pass `objective: { text: escortObjectiveText(name), bearingRad }` to the HUD. `bearingRad` is the angle from the camera forward to the anchor, in the XZ plane.
     - Call `guards.update(dt, eye, isOutfitWanted())` as before; the manager handles the escort internally.
  3. **Gating.** While an escort is active:
     - The interact key only works on `escort.slotId` and on `restroom_door` / `south_restroom_door`. Anything else toasts `escortBlockedToast()` and does nothing.
     - The inventory key is ignored.
     - The pickpocket scan and hold are disabled.
     - When aiming at the escort cabinet, the prompt is `formatPrompt(escortCabinetPrompt(record), keyBindings)`.
  4. **Play.** E on the escort cabinet:
     - `escort.phase = 'playing'`.
     - Open the existing `openStealth<MinigameResult>('shakedown', …)` overlay with `createMinigame(machineId, …)`, the banner `shakedownBannerText(name, record)`, and `world.setLiveCabinetScreen(slotId, canvas)` (cleared on settle).
     - The settle calls `resolveEscort(result, forced)`.
  5. **Resolve.** `resolveEscort(result, forced)` is idempotent (it returns if `escort === null`):
     - dispatch `SECURITY_SHAKEDOWN_RESOLVE { slotIndex, baseTickets, forfeited: forced || !completedNaturally }` while the phase is still `shift`;
     - toast the Task 4 pass or fail text with the cut;
     - `guards.endEscort()`, `guards.clearPursuit()`, and `escort = null`.
  6. **Teardown.** `forfeitEscort()` calls `resolveEscort({ baseTickets: 0, completedNaturally: false }, true)`. It is called:
     - in the timer-expiry block **before** `TICK_TIMER`, right after `forfeitStealth()`, which settles a playing escort through its overlay;
     - in `handleShiftEnded`;
     - in `handleRestartRun`, before `START_RUN`; there the dispatch is skipped if the phase is not `shift`, but the guard and escort are still cleared.
  - Remove `pickShakedownMachine` and the Task 4 interim slot lookup.

- [ ] **Step 1:** Write failing tests:
  - `stealthFlow.test.ts`:
    - the `escortStatus` boundaries (6.0 → walking, 6.01 → fled, 30 → walking, 30.01 → timeout, and fled taking priority);
    - `pickEscortCabinet`: smallest distance, the tie rule, all `Infinity` → `null`;
    - the copy helpers.
  - `securityGuards.test.ts`:
    - after `beginEscort`, the escort guard ends each update within `[1.5 − 0.1, …]` of a stationary player and never fires `onCatchPlayer`;
    - with the player walking away at 4.8 m/s for 3 s, the guard keeps within 6 m;
    - a second guard with LOS to a wanted player during the escort does not pursue;
    - `endEscort` → all patrolling;
    - `pathDistance` is finite to a hall cabinet anchor and `Infinity` to an enclosed point.
  - `npcs.test.ts`: `shooFromCabinet` displaces a playing NPC and an NPC en route, and returns false otherwise.
  - `uiViews.test.ts`: the HUD objective renders its text and arrow rotation, hides on `null`, uses no `innerHTML`, and skips DOM writes for an identical objective.
- [ ] **Step 2:** Implement the pure helpers, the guard escort, the NPC shoo and the HUD objective.
- [ ] **Step 3:** Wire `main.ts` as above and remove the random-game path.
- [ ] **Step 4:** Run `npx vitest run tests/ui/ tests/world/ tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(stealth): escorted high-score shakedown to the nearest cabinet with flee/timeout fails and full teardown`).

---

### Task 8: Customers Gamble in the Lucky Lounge — Seats, Seated Pose, `Seat Taken`, 18 Customers

**Files:**
- Create: `src/world/casinoSeats.ts` (pure)
- Modify: `src/world/scene.ts` (`ArcadeWorld.getCasinoSeatSpots()`, built from the registered seat objects)
- Modify: `src/world/npcs.ts` (`gambling` activity, casino destination, seated pose, witness and distracted rules, `CUSTOMER_NPC_COUNT = 18`)
- Modify: `src/world/interactables.ts` (`InteractableContext.takenSeats`, the `Seat Taken` prompt)
- Modify: `src/main.ts` (one `SeatOccupancy`; player seat sync; pass `casino` context to `npcManager.update`; block sitting in taken seats; pickpocket distracted flag)
- Test: `tests/world/casinoSeats.test.ts` (new), `tests/world/npcs.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- **`casinoSeats.ts`:**
  ```ts
  export interface CasinoSeatSpot {
    id: string;                       // e.g. 'blackjack_seat_0', 'slots_3', 'plinko_1'
    interactableId: string;           // the player's seat/fixture id it blocks (same as id)
    kind: 'seat' | 'stand';
    x: number; z: number; yaw: number;   // where the NPC sits/stands and faces
    approach: { x: number; z: number };  // aisle point routed through before the final step
  }
  export const CASINO_VISIT_CHANCE = 0.2;
  export function rollGambleSeconds(rng: () => number): number; // 20 + rng() * 40
  export class SeatOccupancy {           // same contract as StallOccupancy
    setPlayerSeat(id: string | null): void;
    pickFree(spots: readonly CasinoSeatSpot[], rng): CasinoSeatSpot | null; // not reserved/occupied/player's
    reserve(id, npcId): boolean; occupy(id, npcId): boolean; release(id, npcId): void;
    holderOf(id): string | null; takenIds(): ReadonlySet<string>; // reserved or occupied by an NPC
  }
  ```
- **`ArcadeWorld.getCasinoSeatSpots(): CasinoSeatSpot[]`** returns 34 spots.
  - **24 seats:**
    - blackjack ×2: `blackjack_seat_0..2` and `blackjack_1_seat_0..2`
    - `roulette_seat_0..5`
    - `baccarat_seat_0..2`
    - `dice_seat_0..2`
    - `casino_war_seat_0..2`
    - `monte_seat_0..2`

    Each sits at the world position of its registered seat object, facing the table centre.
  - **10 stands:**
    - `slots_0..7` at `(27.3, z_i)` facing `+X` (`yaw = π/2`);
    - `plinko_0` / `plinko_1` at `(18.9, z)` facing `−X`.
  - **No money wheel or scratch kiosk spots.** Decision: the spec leaves these optional, and skipping them keeps the walk-up fixtures clear for the player.
  - **`approach`** is the aisle point at `x = 20.95` (seats with `x < 23`, plinko) or `x = 26` (seats with `x ≥ 23`, slots), at the spot's `z`.
- **NPC casino visits (`npcs.ts`):**
  - **State:** `NpcActivity` adds `'gambling'`, and `NpcAgentState` adds `targetSeatId: string | null`.
  - **Context:** `NpcCasinoContext = { occupancy: SeatOccupancy; spots: readonly CasinoSeatSpot[] }`. `stepNpcAgent` and `NpcManager.update` gain a trailing optional `casino?`.
  - **Choose:** in `pickNextDestination`, after the restroom roll, if `casino && rng() < CASINO_VISIT_CHANCE`:
    - pick a free spot and reserve it;
    - route to the nearest lounge node, then `approach`, then the spot.
  - **Arrive:**
    - If `occupy` succeeds: `activity = 'gambling'`, `stateTimer = rollGambleSeconds(rng)`, `distracted = true`, snap to `(x, z, yaw)`.
    - Otherwise `release` and `pickFreeWaypoint`.
  - **Leave:** at timer end, `release`, `roaming`, `distracted = false`, `pickFreeWaypoint`.
  - **Seated pose** (`kind 'seat'`): both legs at `rotation.x = −π/2` and root `y = −0.22`, with the arms resting forward at `−0.5` plus a slow card-flick idle (`sin(phase*3) * 0.08`). A `stand` uses the `playing_machine` pose.
  - **Interruptions:** `turnToward` on a gambling NPC releases its seat first. `findWitness` stops skipping `distracted` and skips only the `playing_machine` / `using_stall` activities, so gamblers witness through their seat facing.
  - **Customer data:** `getCustomers()` entries gain `distracted: boolean`, true for `playing_machine` or `gambling`. `main.ts` uses it, instead of `isPlayingMachine`, for the pickpocket distracted flag.
  - `CUSTOMER_NPC_COUNT = 18`, with palette colours chosen by `i % RETRO_PALETTE.length`.
- **Interactables:** `InteractableContext.takenSeats?: ReadonlySet<string>`. For any id in it, `buildHit` returns `{ prompt: 'Seat Taken', actionable: false }`. Roulette and dice bet ids are never in the set.
- **`main.ts`:**
  - Create `const seatOccupancy = new SeatOccupancy()`.
  - `setPlayerSeat(id)` is called when the player sits, mounts a slot or plinko, or uses any seated or standing fixture listed above. It is called with `null` on stand-up or teardown.
  - Pass `takenSeats: seatOccupancy.takenIds()` into the `world.update` context, and `{ occupancy: seatOccupancy, spots: world.getCasinoSeatSpots() }` (cached once) into `npcManager.update`.
  - The E handler re-checks `takenIds().has(hitId)` before sitting and does nothing if the seat is taken.
- **Smoke frame rate:** if the browser smoke test shows a sustained frame-rate drop below 50 fps with 18 customers on the test machine, revert to 14 and record it in the task report (spec §3.8).

- [ ] **Step 1:** Write failing tests:
  - `casinoSeats.test.ts`:
    - `rollGambleSeconds(() => 0) === 20` and `rollGambleSeconds(() => 0.999999) < 60`;
    - the `SeatOccupancy` reserve/occupy/release contract: the player's seat is never pickable or reservable; `occupy` fails for a non-holder; `takenIds` lists reserved and occupied seats.
  - `world.test.ts` (`buildArcade()`):
    - `getCasinoSeatSpots()` has 34 spots with unique ids: 24 `seat` and 10 `stand`;
    - every `interactableId` is registered;
    - every spot's `nearestLoungeNode → approach` and `approach → spot` segment passes `canWalk`;
    - the `Seat Taken` prompt appears for a taken `blackjack_seat_1` and not for `roulette_bet_red`.
  - `npcs.test.ts` (seeded rng forcing a casino visit):
    - the NPC reserves a spot, routes via `approach`, sits (`gambling`, `distracted`), stays 20–60 s, then releases the seat and leaves for a non-zone node;
    - the player's seat is never chosen over 500 seeded picks;
    - `findWitness` returns a gambling NPC facing the player within 8 m;
    - `getCustomers()` marks it `distracted`;
    - the seated pose puts both legs at `−π/2`;
    - `CUSTOMER_NPC_COUNT === 18`.
- [ ] **Step 2:** Implement and wire.
- [ ] **Step 3:** Run `npx vitest run tests/world/ tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(npcs): customers gamble in Lucky Lounge seats with seated poses, Seat Taken prompts and 18 customers`).

---

### Task 9: TVs That Look Like TVs — Ceiling-Hung Pairs & Wall Arms, New Cards + Full Verification

**Files:**
- Modify: `src/world/arcadeTvs.ts` (new model, mounts and 14 screens)
- Modify: `src/world/tvContent.ts` (the `challenge` and `records` cards; escorted poster subline; `tvCount` default 14)
- Modify: `src/world/scene.ts` (replace `ARCADE_TV_PLACEMENTS` with `ARCADE_TV_MOUNTS`; place, collide, occlude)
- Modify: `src/main.ts` (`tvFeed` ctx `escorted: escort !== null`)
- Test: `tests/world/arcadeTvs.test.ts`, `tests/world/tvContent.test.ts`, `tests/world/world.test.ts`

**Interfaces:**
- **`arcadeTvs.ts`:**
  ```ts
  export const TV_SCREEN = { width: 1.5, height: 0.85 };       // canvas stays 512×288 (16:9)
  export const TV_BEZEL = { border: 0.04, depth: 0.06 };        // bezel box 1.58 × 0.93 × 0.06, glossy black
  export const TV_TILT_RAD = 8 * Math.PI / 180;                  // screen pitched down toward the floor
  export type TvMount =
    | { id: string; kind: 'ceiling_pair'; x: number; z: number; rotY: number; screenY: number } // two screens, rotY and rotY+π
    | { id: string; kind: 'wall_arm'; x: number; y: number; z: number; rotY: number };          // arm projects 0.25 m from the wall
  addMount(mount: TvMount): THREE.Group;   // returns the mount group; screens are appended to the internal entry list in order
  ```
  - **Each screen** contains:
    - the bezel: `MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.25, metalness: 0.3 })`;
    - the canvas screen plane;
    - a glass sheen plane: `MeshBasicMaterial`, white, `transparent`, `opacity 0.06`, `depthWrite false`, 0.002 in front;
    - a rear housing `1.2 × 0.6 × 0.08` with 5 dark vent slots;
    - a logo badge plane `0.12 × 0.03` on the bottom bezel;
    - a red emissive power LED `0.012` cube at the bottom-right of the bezel;
    - the existing portrait overlay, scaled to the new screen.
  - **Ceiling pair:**
    - a drop pole (cylinder r 0.03) from `ROOM_HEIGHT` (5.0) to the yoke top;
    - a yoke bar;
    - two screens back-to-back, each pitched down by `TV_TILT_RAD`.
  - **Wall arm:** a wall plate, a 0.25 m arm and one screen with the same tilt.
  - **Geometry sharing:** shared geometries and materials are created once per manager. Every screen still gets its own canvas texture and material.
- **`ARCADE_TV_MOUNTS`** (in `scene.ts`; 6 pairs give screens `tv_0..tv_11`, 2 walls give `tv_12`, `tv_13`):
  - Pairs sit over open floor 1.4 m out from the old pillar along the old facing, with `screenY = 3.1` (bottom edge ≥ 2.6 after tilt):
    - `(-11.8, -17.5)`, rotY `π/2`
    - `(9.8, -17.5)`, rotY `−π/2`
    - `(-11.8, -9.2)`, rotY `π/2`
    - `(9.8, 11.8)`, rotY `−π/2`
    - `(-19.8, -19.8)`, rotY `0`
    - `(-11.8, 16.5)`, rotY `π/2`

    The builder may shift a pair by up to ±1 m if a test or the smoke screenshot shows a clash with a cabinet sightline, truss or sign.
  - Walls: the Token Tap north wall at `(-24.5, 3.1, 2.25 + 0.25)` with rotY 0, and the Lucky Lounge east wall at `(28.94 − 0.25, 3.1, 0)` with rotY `−π/2`.
  - **Physics:** each screen gets a `physics.addStaticBox` over its bezel volume (an axis-aligned box ignoring the tilt), and each mount group is registered as an occluder. The poles and arms need no collider, because they sit above 3.5 m and above head height respectively, but they are part of the occluder group.
- **`tvContent.ts`:**
  - `TvCard.kind` adds `'challenge' | 'records'`. `buildTvCards` appends two cards, for 7 in total:
    - **`challenge`:** title `'DAILY CHALLENGE'`, lines `[MACHINES[id].name, \`SCORE ${target}+ FOR 200 TICKETS\`, awarded ? 'COMPLETED ★' : 'ANY CABINET COUNTS']`, accent `'#ffd700'`.
    - **`records`:** title `"TODAY'S RECORDS"`, lines = the top 3 records by value, one per distinct game (ties → lower slot), each formatted `` `${name} — ${record}` ``. Accent `'#56f4df'`.
  - `wantedPosterCard(id, escorted = false)`: when escorted, `lines[1]` is `'BEING ESCORTED'` instead of the reward line.
  - `tvFeed(state, playerId, ctx: { pursued; escorted; elapsedSeconds }, tvCount = 14)`. While escorted, every screen shows the escorted poster.

- [ ] **Step 1:** Write failing tests:
  - `tvContent.test.ts`:
    - 7 cards with the expected kinds;
    - challenge card text for an unawarded and an awarded challenge;
    - records card ordering, the distinct-game rule and the tie rule;
    - the escorted poster subline on all 14 screens;
    - the default `tvCount` is 14.
  - `arcadeTvs.test.ts` (mock 2d document, renderer stub):
    - `addMount` of a pair gives 2 screens and a wall mount gives 1, so 6 pairs + 2 walls = 14 screen entries;
    - redraw-on-key-change only, across 3 identical updates;
    - the portrait renders once per wanted change;
    - the screen plane is 1.5 × 0.85;
    - the screen normal is pitched 8° (±0.5°) below horizontal;
    - `dispose()` disposes all 14 canvas textures, every shared geometry and material, and the portrait.
  - `world.test.ts` (`buildArcade()`):
    - **Count and height:** screens `tv_0..tv_13` exist, and every screen's world `Box3` has `min.y ≥ 2.55`.
    - **Clearances:** every mount group is an occluder, with one static box per screen (±0.03). No screen box intersects the quota board, bar menu board, lounge sign, Token Tap sign, any truss or any cabinet. Pairs do not intersect each other.
    - **Nav:** every arcade, customer and guard graph edge still passes `canWalk` (doors open where needed).
- [ ] **Step 2:** Implement the model, mounts, cards and feed context.
- [ ] **Step 3:** Run the full verification: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }`. Then grep `src/` for `innerHTML` (expect 0 hits) and `src/sim/` for `three|rapier|document|window|localStorage` (expect 0 hits).
- [ ] **Step 4:** Browser smoke. Adapt `.superpowers/sdd/2026-12-24-pay-to-work-v2c-3b-revisions/smoke.cjs` (or `smoke-tvs.cjs`) into this plan's SDD workspace, using the Vite dev server on `http://127.0.0.1:4000` (start one only if none is running). Use playwright-core from `.superpowers/sdd/2026-12-23-pay-to-work-v2c-3b/node_modules` with system Chrome. Capture screenshots of:
  1. a TV pair;
  2. an escort walk-through (outfit marked wanted via a dispatched `MARK_OUTFIT_WANTED`, then wait for a catch, then the HUD objective visible);
  3. an NPC seated at blackjack with `Seat Taken` showing;
  4. an NPC closing a stall door.

  Also log the average frame rate with 18 customers. Record the results in the task report. Commit (`feat(world): ceiling-hung TV pairs and wall-arm TVs with Daily Challenge and Today's Records cards; V3A verified`).
