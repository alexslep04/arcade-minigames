# Pay to Work — V2C-2 Revisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the post-playtest **V2C-2 Revisions**: halve base mouse sensitivity (`0.0022 → 0.0011`), expand to **20 unique 1-life arcade games × 2 cabinets each = 40 playable cabinet slots** with per-slot occupancy & live screens, relocate the Restroom into a **half-size (`6.5m × 11.0m`) 5-stall exterior annex** behind a single flush `RESTROOM` door on the main West exterior wall, move the **Manager into a fully 4-sided enclosed counter** to the right of "Shift Starting" with the **Prize Counter** next to it, and fill the mega-arcade with rich decorations (more potted trees, neon pillars, benches, vending machines, display cases) and **14 roaming NPCs**.

**Architecture:** Extends `src/sim/` with 3 new `MachineId`s (20 total) and a 40-slot shuffled `machineSlotAssignment` (2 copies of each game). Introduces slot-indexed cabinet interactable IDs (`cabinet_0..39`) so duplicate cabinets of the same game have independent NPC occupancy and independent 3D live screen bindings. Moves the Restroom strictly outside the main West exterior wall (`x ∈ [-37.5, -31.0]`) so players can never walk around its exterior from inside the arcade.

**Tech Stack:** TypeScript, Vite, Three.js, `@dimforge/rapier3d-compat`, Vitest, Web Audio API.

**Spec:** User playtest revision list (2026-12-23) + [docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md](file:///C:/Users/adsle/arcade-minigames/docs/superpowers/specs/2026-12-22-pay-to-work-v2c-design.md).

## Global Constraints

- **Pure Simulation Boundary:** `src/sim/` must have zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals (`window`, `document`).
- **Halved Mouse Sensitivity:** `BASE_MOUSE_SENSITIVITY = 0.0011` (half of previous `0.0022`) in both `src/main.ts` and `ArcadeWorld`'s default sensitivity.
- **1-Life Skill Minigame Standard:** All 3 new games (`pinball_blitz`, `air_hockey`, `centipede_zap`) mount inside `ArcadeFrame`, wait on `PRESS SPACE TO START`, default to 1 life, expose `getDisplayCanvas()`, cost `$1.00` base, and target ~60–140 base tickets per skilled run.
- **Safe DOM:** Zero `innerHTML` across all UI/minigames.
- **Zero Rapier Floor Jitter & Full Occlusion:** Floor collider top MUST stay at `y = -0.05` and cover both the main hall (`x ∈ [-31, 31]`) AND the exterior Restroom annex (`x ∈ [-37.5, -31]`). Every wall, divider, 4-sided manager counter wall, pillar, tree, and prop must have accurate colliders and occluders.
- **Exterior Restroom Isolation:** The Restroom sits strictly outside `x = -31` (`x ∈ [-37.5, -31.0], z ∈ [-16.0, -5.0]`, `71.5 m²` ≈ half of old `140 m²`), reachable ONLY through a single flush `RESTROOM` doorway in the West exterior wall (`z ∈ [-11.4, -9.6]`), with **5 interactive walk-in stalls** (`stall_door_0..4`).

## Review Focus

1. **Duplicate cabinet slot isolation:** With 2 cabinets per game (40 slots), an NPC occupying `cabinet_k` (say Snake #1) must NOT block the player from playing `cabinet_m` (Snake #2), and playing `cabinet_m` must mirror live video ONLY onto `cabinet_m`'s 3D screen. *(Pinned in Tasks 3, 4 & 5)*
2. **Exterior Restroom annex floor & wall sealing:** Players walking through `restroom_door` at `x = -31` must stand on the solid `y = -0.05` floor collider all the way to `x = -37.5`, cannot fall off the map or walk around the restroom's exterior from inside the arcade, and all 5 stall doors (`stall_door_0..4`) must open/close cleanly without overlapping. *(Pinned in Task 4)*
3. **4-sided enclosed Manager booth reachability:** All 4 counter walls around the Manager must form a closed collider box so players cannot walk inside the booth, while the Manager inside remains comfortably reachable (`< 2.5m`) over the front counter (`[E] Talk to Manager`) and the Prize Counter sits immediately adjacent. *(Pinned in Task 4)*
4. **40-cabinet dense layout nav graph clearance:** Every edge in `createArcadeNavigationGraph()` must avoid all 40 cabinets, 4-sided Manager booth, Prize Counter, 16+ potted trees, pillars, benches, vending machines, display cases, Bar, and Lucky Lounge tables, with East Corridor (`z ∈ [-3, 3]`) as the sole crossing into `x >= 17`. *(Pinned in Task 4)*
5. **Deterministic tests & GPU disposal:** All 40 cabinet slots swap cleanly in `applyMachineSlotAssignment()` with zero GPU leaks, and all 3 new minigames have deterministic unit tests (no unmocked `Math.random()` flakes). *(Pinned in Tasks 2 & 4)*

---

### Task 1: Sim & Sensitivity — 20 `MachineId`s, 40-Slot Duplicate `machineSlotAssignment`, Halved Mouse Sensitivity

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`, `src/sim/report.ts`
- Modify: `src/world/assets.ts` (temporary `MACHINE_ASSET_ID` fallbacks for 3 new IDs until Task 2)
- Modify: `src/world/scene.ts` (default `mouseSensitivity = 0.0011`)
- Modify: `src/main.ts` (`BASE_MOUSE_SENSITIVITY = 0.0011` + temporary `MINIGAME_FACTORIES` fallbacks until Task 5)
- Modify: `tests/sim/config.test.ts`, `tests/sim/engine.test.ts`

**Interfaces:**
- `MachineId`: adds `'pinball_blitz' | 'air_hockey' | 'centipede_zap'` (20 total)
- `CABINETS_PER_MACHINE = 2`, `TOTAL_ARCADE_CABINET_SLOTS = 40` exported from `src/sim/config.ts`
- `createShuffledMachineSlotAssignment(rng)` returns length `40` with exactly `2` occurrences of every `MachineId` in `ALL_MACHINE_IDS`.
- `BASE_MOUSE_SENSITIVITY = 0.0011` exported/used in `src/main.ts`.

- [ ] **Step 1:** Update `tests/sim/config.test.ts` and `tests/sim/engine.test.ts` for 20 machines and 40-slot duplicate assignment (2 of every `MachineId`).
- [ ] **Step 2:** Implement changes in `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`, `src/sim/report.ts`, `src/world/assets.ts`, `src/world/scene.ts`, and `src/main.ts`.
- [ ] **Step 3:** Run `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(sim): add 3 new games (20 total), 40 duplicate cabinet slots, and halve mouse sensitivity`).

---

### Task 2: 3 New 1-Life Skill Arcade Minigames + 3 New Cabinet Assets

**Files:**
- Create: `src/minigames/pinballBlitz.ts` (`PinballBlitzMinigame`)
- Create: `src/minigames/airHockey.ts` (`AirHockeyMinigame`)
- Create: `src/minigames/centipedeZap.ts` (`CentipedeZapMinigame`)
- Modify: `src/world/assets.ts` (add `'cabinet_pinball_blitz' | 'cabinet_air_hockey' | 'cabinet_centipede_zap'` + distinct marquees & attract screens; map all 20 `MACHINE_ASSET_ID` entries 1:1)
- Create: `tests/minigames/v2c2RevisionsGames.test.ts`

- [ ] **Step 1:** Implement `PinballBlitzMinigame`, `AirHockeyMinigame`, and `CentipedeZapMinigame` following `ArcadeFrame` + 1-life + `Space` ready screen + `getDisplayCanvas()` + ~60–140 base tickets.
- [ ] **Step 2:** Add 3 distinct procedural cabinets + attract screens in `src/world/assets.ts`.
- [ ] **Step 3:** Add deterministic lifecycle + gameplay tests in `tests/minigames/v2c2RevisionsGames.test.ts`.
- [ ] **Step 4:** Run `npx vitest run tests/minigames/ tests/world/baccaratAndDice3d.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(minigames): add Neon Pinball, Air Hockey, Centipede Zap and cabinet assets`).

---

### Task 3: Slot-Indexed Cabinet Interactables (`cabinet_0..39`) & 5-Stall Restroom Doors (`stall_door_0..4`)

**Files:**
- Modify: `src/world/interactables.ts`
- Modify: `src/world/scene.ts` (minimal compile update for `stall_door_3..4` in `getDoorOpenStates()` if needed)
- Modify: `tests/world/baccaratAndDice3d.test.ts`

**Interfaces:**
- `MachineSlotInteractableId = \`cabinet_${number}\``
- `DoorInteractableId = 'restroom_door' | 'stall_door_0' | 'stall_door_1' | 'stall_door_2' | 'stall_door_3' | 'stall_door_4'`
- `isMachineSlotId(id: string): id is MachineSlotInteractableId`
- `InteractableManager.registerMachineSlot(slotId: MachineSlotInteractableId, machineId: MachineId, object: THREE.Object3D): void`
- `InteractableManager.getSlotMachineId(slotId: MachineSlotInteractableId): MachineId | null`
- **Review Focus #1:** `InteractableManager` checks `occupiedMachines` using the exact `slotId` (`cabinet_k`), so an NPC on `cabinet_0` (Snake #1) marks only `cabinet_0` as "Machine in Use" while `cabinet_1` (Snake #2) stays playable!

- [ ] **Step 1:** Write failing tests for slot-indexed duplicate cabinets (per-slot occupancy + prompt resolution) and `stall_door_3..4`.
- [ ] **Step 2:** Implement in `src/world/interactables.ts`.
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): support slot-indexed duplicate cabinets and 5 restroom stall doors`).

---

### Task 4: Dense Mega-Arcade Redesign — 40 Playable Cabinets, Exterior 5-Stall Restroom Annex, 4-Sided Enclosed Manager Booth + Prize Counter, Rich Decorations & 14 NPCs

**Files:**
- Modify: `src/world/scene.ts`
- Modify: `src/world/npcs.ts`
- Modify: `tests/world/world.test.ts`, `tests/world/npcs.test.ts`

**Key Spatial Requirements:**
1. **Exterior Half-Size 5-Stall Restroom Annex:**
   - Main West exterior wall at `x = -31` is solid from `z = -23` to `z = +23` with a single doorway cutout at `z ∈ [-11.4, -9.6]` labeled `RESTROOM` flush on the interior face of `x = -31`.
   - Separate annex room strictly outside `x = -31`: `x ∈ [-37.5, -31.0]` (`6.5m`), `z ∈ [-16.0, -5.0]` (`11.0m` = `71.5 m²`, half of old `140 m²`).
   - Floor collider (`y` top = `-0.05`) and ceiling extend to cover `x ∈ [-38.5, 31.5]` so the annex has solid floor and zero jitter.
   - Inside annex: 5 compact walk-in stalls along `x = -37.5` (`stall_door_0..4` at `z = -14.8, -12.9, -11.0, -9.1, -7.2`), vanity with 3 sinks & mirror along the East/North wall, tiled floor/walls, warm lighting.
2. **4-Sided Enclosed Manager Counter + Adjacent Prize Counter:**
   - Moved closer to the Lobby/Hall divider wall (`z = -13.28`), to the **right** of "Shift Starting" (when facing South `+Z` from spawn at `(-1, 0, -21)` → right is negative X: `x ∈ [-10.8, -5.6], z ∈ [-16.2, -13.35]`).
   - Fully enclosed on all 4 sides with waist-high counter walls + Rapier colliders + occluders; Manager NPC stands inside (`x = -8.2, z = -14.8`), facing North (`rotation.y = Math.PI`), comfortably reachable (`< 2.5m`) from outside the North/East/West counter edges.
   - Prize Counter / Team Upgrade Station moved directly next to the Manager's counter (`x = -12.2, z = -14.5`, facing North).
3. **40 Playable Arcade Cabinets (2× All 20 Games) + Rich Decorations:**
   - Fill the Central Hall AND newly reclaimed West Arcade Wing (where the old interior restroom used to sit!) with **40 playable cabinet slots** (`cabinet_0..39`) arranged in crisp back-to-back neon islands and wall banks, plus decorative OOO cabinets.
   - Add **16+ potted trees** (`potted_plant`), additional architectural neon pillars, lounge benches, vending machines, prize/trophy display cases, and trash bins throughout the Lobby, Central Hall, West Wing, South Lounge, and Lucky Lounge so every sightline feels rich and busy.
   - `applyMachineSlotAssignment(assignment)` handles all 40 slots with per-slot interactables (`cabinet_0..39`), per-slot live screen targets (`setLiveCabinetScreen(slotId, canvas)`), and clean GPU disposal.
4. **Obstacle-Free Nav Graph & 14 NPCs:**
   - Update `createArcadeNavigationGraph()` and `solidObstacles` in `tests/world/npcs.test.ts` (including all 40 cabinets, 4-sided Manager booth, Prize Counter, all trees, pillars, benches, vending machines, Bar, and Lucky Lounge tables).
   - Bump `CUSTOMER_NPC_COUNT = 14` in `src/world/npcs.ts`; `CabinetAnchor.machineId` becomes `MachineSlotInteractableId` (`cabinet_0..39`) so NPCs occupy individual physical cabinets!

- [ ] **Step 1:** Implement the redesigned dense layout, exterior 5-stall restroom annex, 4-sided Manager booth + Prize Counter, 40 cabinet slots, rich decorations, nav graph, and 14 NPCs in `src/world/scene.ts` and `src/world/npcs.ts`.
- [ ] **Step 2:** Update `tests/world/world.test.ts` and `tests/world/npcs.test.ts` to assert Review Focus #1–#5 (40 slots, exterior restroom isolation + 5 stalls, 4-sided Manager booth + adjacent Prize Counter, obstacle-free nav graph against all props, 14 NPCs).
- [ ] **Step 3:** Run `npx vitest run tests/world/; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }` and commit (`feat(world): dense 40-cabinet arcade, exterior 5-stall restroom, enclosed manager booth, rich decor`).

---

### Task 5: Main Loop Wiring — 20 Games, Per-Slot Cabinet Play/Live-Screen/Occupancy & Full Verification

**Files:**
- Modify: `src/main.ts`

- [ ] **Step 1:** Wire `PinballBlitzMinigame`, `AirHockeyMinigame`, `CentipedeZapMinigame` in `MINIGAME_FACTORIES`.
- [ ] **Step 2:** Update `KeyE` machine launch & live screen binding in `src/main.ts` to use `isMachineSlotId(hitId)` → resolve `machineId = world.getSlotMachineId(hitId)`, start `PLAY_MACHINE(machineId)`, and bind `world.setLiveCabinetScreen(hitId, canvas)` to the exact physical cabinet slot!
- [ ] **Step 3:** Verify `stall_door_0..4` all toggle on `KeyE` and `BASE_MOUSE_SENSITIVITY === 0.0011`.
- [ ] **Step 4:** Run full verification: `npm test; if ($LASTEXITCODE -eq 0) { npx tsc --noEmit }; if ($LASTEXITCODE -eq 0) { npm run build }` and commit (`feat: wire 20 games across 40 per-slot arcade cabinets and 5 restroom stalls`).
