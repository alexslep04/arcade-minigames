# Pay to Work — V2C-3B Implementation Plan (Claw Machines, Pickpocketing, Corrupt Security Guards & Restroom Disguises)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver **V2C-3B** of *Pay to Work* (on top of V2C-3A): Ticket-cost **Claw Machines** unlocking a **run-persistent disguise wardrobe**, hold-`E` **Pickpocketing** timing-bar minigame (with distraction bonus & `Sticky Fingers` 25%/50% upgrades), patrolling/pursuing **Corrupt Security Guards** (unlimited sprint on direct LOS, last-known investigation, shakedown score-threshold minigame: pass = walk free, fail = lose all remaining cash), and **private unwitnessed Restroom Stall Disguise changing** across both West and South Restroom annexes.

**Architecture:** Adds pure simulation modules `src/sim/wardrobe.ts` (6 unlockable disguises, active outfit, wanted outfits per shift, claw prize rolls) and `src/sim/crime.ts` (NPC pocket rolls, pickpocket resolution, `Sticky Fingers` upgrade scaling, stolen loot tracking, corrupt guard shakedown pass/fail resolution). Adds `ClawMachineMinigame` and `PickpocketMinigame` (`ArcadeFrame` / safe-DOM), `WardrobeModal`, `SecurityGuardManager` (3D patrolling/pursuing guards using the BFS nav graph + Three.js raycast LOS against world occluders), and 3 physical 3D Claw Machines + stall disguise hooks in `ArcadeWorld`.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** [docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-23-pay-to-work-v2c-3-design.md)  
**Prerequisite:** V2C-3A merged to `main` (provides both West and South 5-stall exterior Restroom annexes).

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Ticket-Only Claw Machines:** Claw Machines (`150` Tickets/play) deduct from shared `tickets` — **never Cash**.
- **Run-Persistent Wardrobe:** Unlocked disguises persist across shifts for the current run and reset on `START_RUN`. `wantedOutfitsThisShift` clears on `NEXT_SHIFT`.
- **Corrupt Guard Shakedown:** Getting caught returns stolen loot and launches a random arcade minigame with a target score (`60` base tickets). Pass = clear wanted status & zero extra penalty; Fail / forfeit = `cashCents = 0` (tickets and run stay intact!).
- **Safe DOM:** Zero `innerHTML` across all UI/modals/minigames.
- **Scope Boundary:** Do NOT implement V2B Colyseus online multiplayer.

## Review Focus

1. **Corrupt Guard Shakedown Loot & Cash Accounting:** Passing shakedown returns stolen loot, clears wanted status, and leaves player's pre-theft cash untouched; failing shakedown returns stolen loot, zeroes `cashCents`, clears wanted status, and never deducts extra tickets or ends the run. *(Pinned in Task 1)*
2. **Claw Machine Ticket Economy & Duplicate Handling:** Playing a Claw Machine deducts `150` Tickets (rejected if `tickets < 150`); grabbing a capsule unlocks a random unowned disguise, or grants a `75`-ticket plushie consolation refund if all 6 disguises are already owned. *(Pinned in Tasks 1 & 2)*
3. **Disguise Privacy & Line-of-Sight Guard Rules:** Changing outfits inside a stall while a Security Guard has direct LOS (e.g. stall door open) does NOT cancel pursuit and marks the *new* outfit wanted; changing into a *clean* outfit behind a closed stall door with no guard LOS clears pursuit cleanly once guard loses LOS. *(Pinned in Tasks 4 & 6)*
4. **Pickpocket Hold-`E` & Once-Per-NPC Guard:** Pickpocketing requires standing behind an NPC (`dot > 0.2`) and holding `E` for `0.4s`, tracks `pickpocketedNpcIds` per shift (max once per NPC per shift), gives distracted (machine-playing) NPCs wider sweet spots, and alerts Security on miss or nearby witness LOS. *(Pinned in Tasks 3 & 6)*
5. **`Esc`, Pointer Lock & Shift-End Teardown:** Active Pickpocket, Claw Machine, Wardrobe Modal, or Corrupt Guard Shakedown minigame tears down cleanly on `Esc` (no Pause menu) and on `TICK_TIMER` expiry / `handleShiftEnded` / `handleRestartRun`. *(Pinned in Task 6)*

---

### Task 1: Pure Sim — Wardrobe, Claw Machine, Pickpocketing, `Sticky Fingers` Upgrade & Corrupt Guard Shakedown

**Files:**
- Create: `src/sim/wardrobe.ts`
- Create: `src/sim/crime.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`
- Create: `tests/sim/crimeAndWardrobe.test.ts`

**Interfaces:**
- `DisguiseId = 'default' | 'trench_coat' | 'neon_shades' | 'chef_hat' | 'tourist_shirt' | 'fake_mustache' | 'mascot_head'`
- `UpgradeId` adds `'sticky_fingers'` (`maxLevel: 2`, costs `[600, 1600]`, steal caps `10% → 25% → 50%`)
- `CLAW_MACHINE_TICKET_COST = 150`, `SHAKEDOWN_TARGET_TICKETS = 60`
- `PlayerState` adds `wardrobe: { unlocked: DisguiseId[]; equipped: DisguiseId; wantedOutfitsThisShift: DisguiseId[] }` and `crime: { stolenCashCents: number; stolenTickets: number; pickpocketedNpcIds: string[]; arrestsThisShift: number }`
- `Action` adds: `CLAW_PAY_TICKETS`, `CLAW_WIN_PRIZE`, `EQUIP_DISGUISE`, `MARK_OUTFIT_WANTED`, `PICKPOCKET_RESOLVE`, `SECURITY_SHAKEDOWN_RESOLVE`.

- [ ] **Step 1:** Write failing TDD unit tests in `tests/sim/crimeAndWardrobe.test.ts` covering Review Focus #1 & #2 (claw ticket deduction, all 6 unlocks + duplicate consolation, `Sticky Fingers` 10%/25%/50% caps, once-per-NPC per shift, shakedown pass vs fail cash zeroing, shift/run resets).
- [ ] **Step 2:** Implement `src/sim/wardrobe.ts`, `src/sim/crime.ts`, and wire into `types.ts`, `config.ts`, `engine.ts`.
- [ ] **Step 3:** Run `npx vitest run tests/sim/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(sim): add wardrobe, ticket claw machine, pickpocketing, and corrupt guard shakedown sims`).

---

### Task 2: Ticket-Cost `ClawMachineMinigame` + 3D Claw Machine Asset & Interactables

**Files:**
- Create: `src/minigames/clawMachine.ts` (`ClawMachineMinigame implements MinigameController`)
- Modify: `src/world/assets.ts` (add `'claw_machine'` 3D glass cabinet with hanging capsules + `'security_guard_npc'` distinct blue uniform/cap/flashlight model)
- Modify: `src/world/interactables.ts` (add `ClawMachineId = 'claw_machine_0' | 'claw_machine_1' | 'claw_machine_2'` and `StallMirrorId` / disguise prompt inside closed stalls)
- Create: `tests/minigames/clawMachine.test.ts`

- [ ] **Step 1:** Implement `ClawMachineMinigame` inside `ArcadeFrame` (`Space` ready screen, `A/D` claw positioning, `Space` drop & grab alignment roll, returns whether a prize capsule was grabbed) + deterministic tests in `tests/minigames/clawMachine.test.ts`.
- [ ] **Step 2:** Add procedural `'claw_machine'` and `'security_guard_npc'` assets in `src/world/assets.ts` and `claw_machine_0..2` prompts (`[E] Play Prize Claw (150 Tickets)`) in `src/world/interactables.ts`.
- [ ] **Step 3:** Run `npx vitest run tests/minigames/clawMachine.test.ts tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(minigames): add Ticket-cost Claw Machine minigame and 3D claw/guard assets`).

---

### Task 3: `PickpocketMinigame` & Safe-DOM `WardrobeModal` + HUD Wanted/Outfit Indicator

**Files:**
- Create: `src/minigames/pickpocket.ts` (`PickpocketMinigame`)
- Create: `src/ui/wardrobeModal.ts` (`WardrobeModal`)
- Modify: `src/ui/hud.ts`, `src/style.css`
- Create: `tests/ui/pickpocketAndWardrobe.test.ts`

- [ ] **Step 1:** Implement `PickpocketMinigame` (horizontal segmented timing bar: red Busted edges, tiered Cash/Ticket steal % zones scaled by `Sticky Fingers` level, wider/slower zones when `distracted === true`, `Space` to stop indicator).
- [ ] **Step 2:** Implement `WardrobeModal` (safe-DOM zero `innerHTML`, lists all unlocked disguises with `Clean` vs `WANTED` badges, warns if stall door is open / witnessed).
- [ ] **Step 3:** Add compact HUD outfit badge + pulsing `WANTED` / `PURSUED` alert pill in `src/ui/hud.ts` + hold-`E` progress ring CSS in `src/style.css`.
- [ ] **Step 4:** Write unit tests in `tests/ui/pickpocketAndWardrobe.test.ts`, run `npx vitest run tests/ui/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }`, and commit (`feat(ui): add Pickpocket timing minigame, WardrobeModal, and HUD wanted/outfit indicators`).

---

### Task 4: `SecurityGuardManager` — Roaming Patrol, Raycast LOS Pursuit, Unlimited Sprint & Witness Detection

**Files:**
- Create: `src/world/securityGuards.ts` (`SecurityGuardManager`)
- Modify: `src/world/npcs.ts` (expose NPC world positions, facing vectors, `isPlayingMachine`, and nearby-witness LOS helper)
- Create: `tests/world/securityGuards.test.ts`

**Exact Behaviors:**
- Spawns **2 Security Guards** (3 on Shift 5+) patrolling the mega-arcade BFS navigation graph.
- **LOS Check:** Raycasts from guard eye (`y = 1.65`) to player eye against world occluders (`<= 16m`, `110°` forward FOV).
- **Pursuit:** If player is wearing an outfit in `wantedOutfitsThisShift` and guard has LOS → enters `'pursuing'` state with **unlimited sprint (`6.8 m/s`)** directly toward player (routing via BFS when corners intervene).
- **Last-Known Investigation:** If LOS breaks, guard sprints to `lastKnownPlayerPos`, searches `3.0s`, then returns to `'patrolling'`.
- **Catch Trigger:** Distance `<= 1.3m` while `'pursuing'` fires `onCatchPlayer(guardId)` callback.
- **Closed-Stall Privacy:** Closed stall doors are registered occluders, naturally blocking guard LOS so changing into a clean outfit inside a closed stall shakes off pursuit!

- [ ] **Step 1:** Write failing tests in `tests/world/securityGuards.test.ts` verifying patrol, LOS detection of wanted outfit, ignoring clean outfit, unlimited-sprint pursuit, last-known investigation on LOS break, and catch trigger.
- [ ] **Step 2:** Implement `src/world/securityGuards.ts` and `NpcManager` pickpocket/witness accessors.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): add SecurityGuardManager with LOS pursuit, unlimited sprint, and witness checks`).

---

### Task 5: Place 3 Claw Machines & Stall Disguise Anchors in `ArcadeWorld`

**Files:**
- Modify: `src/world/scene.ts`
- Modify: `tests/world/world.test.ts`, `tests/world/npcs.test.ts`

- [ ] **Step 1:** Place 3 physical 3D Claw Machines (`claw_machine_0..2`) in the Lobby / Prize area / South Lounge with colliders, occluders, and interactable registrations; add interior stall-privacy check helper (`getPlayerStallState(pos): { insideStall: boolean; doorClosed: boolean; restroom: 'west' | 'south' | null }`) covering all 10 stalls across both West and South Restroom annexes!
- [ ] **Step 2:** Verify 0 nav-graph obstacle hits against the 3 new Claw Machines in `tests/world/npcs.test.ts` and test `getPlayerStallState` in `tests/world/world.test.ts`.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): place 3 Claw Machines and stall privacy checks across both restrooms`).

---

### Task 6: Main Loop Wiring — Hold-`E` Pickpocketing, Claw Machines, Corrupt Guard Shakedown & Stall Wardrobe

**Files:**
- Modify: `src/main.ts`

- [ ] **Step 1:** Wire `'claw_machine'`, `'pickpocket'`, `'wardrobe'`, and `'shakedown'` into `AppMode`:
  - `claw_machine_0..2` on `KeyE` → deduct `150` Tickets via `CLAW_PAY_TICKETS`, launch `ClawMachineMinigame`, dispatch `CLAW_WIN_PRIZE` on grab with toast announcing unlocked disguise!
  - Hold `KeyE` (`0.4s`) behind a non-pickpocketed Customer NPC → launch `PickpocketMinigame`; on finish, dispatch `PICKPOCKET_RESOLVE` (and check nearby witness LOS → `MARK_OUTFIT_WANTED` + alert `SecurityGuardManager`).
  - Inside any of the 10 stalls with door closed → `[E] Change Disguise` opens `WardrobeModal` (`EQUIP_DISGUISE`); if guard currently has LOS, new outfit is immediately marked wanted.
  - `SecurityGuardManager.onCatchPlayer` → launch **Corrupt Security Shakedown** (random arcade minigame, `60` base ticket target, `$0` entry); on finish dispatch `SECURITY_SHAKEDOWN_RESOLVE(passed)` with funny corrupt-guard toast (`"Nice score, kid. I didn't see nothin'."` vs `"Weak. Hand over your wallet."`).
  - Ensure `Esc`, Pointer Lock, timer expiry, `handleShiftEnded`, and `handleRestartRun` tear down every mode cleanly.
- [ ] **Step 2:** Run full verification: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }` and commit (`feat: wire V2C-3B Claw Machines, Pickpocketing, Corrupt Security Guards, and Restroom Disguises`).
