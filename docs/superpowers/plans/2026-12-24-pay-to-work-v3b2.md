# Pay to Work V3B2 — Staff Equipment, Controls & Floor Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make staff powers physical (collected tools and a key, with F/G/C keys), show witnesses walking to security, and polish the floor: SFX for every game, restored starting cash, a readable wall job board, 26 customers, a furnished Token Tap lounge, six South Hall cabinets, and an owned-only inventory.

**Architecture:**
- **Sim (pure, in `src/sim/`):** equipment ownership, per-action requirements, the shift-end fine and catch returns, in a new `equipment.ts`.
- **Pure UI-side models (no three):** prompt lines, keybinds, inventory, reporters and lounge slides. Each gets a unit test.
- **World and `main.ts`:** the geometry and wiring, verified by nav and raycast tests plus the Playwright smoke.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-24-pay-to-work-v3b2-design.md`. Read it with this plan; section refs (§4.x) point there.

**Branch:** `2026-12-24-pay-to-work-v3b2` (already created; the design commit `8050318` is on it).

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`. Pure helpers receive injected storage and rng.
- **DOM:**
  - zero `innerHTML` (use `createElement`/`textContent` only);
  - every on-screen key prompt goes through `formatPrompt` with the live keybind map;
  - Esc closes overlays without opening Pause.
- **Tests:** deterministic. No unmocked `Math.random`; inject rng. Seed every `createInitialState` you touch.
- **Geometry:**
  - the floor collider top stays at y = -0.05;
  - every new prop has accurate colliders and occluders and must not block a nav-graph edge (assert with `InteractableManager.canWalk`).
- **Lifecycle and GPU:**
  - new modes and timers tear down on timer expiry, `handleShiftEnded` and `handleRestartRun` (reuse the `openStealth`/`forfeitStealth` pattern);
  - canvases redraw only on content change, and all GPU resources are disposed.
- **Scope:** no V2B online multiplayer.
- **Verification for every task:** `npm test`, `npx tsc --noEmit`, `npm run build`. The commit trailer is the implementer's own model line.
- **Copy and values** (verbatim from the spec):

| Item | Value |
|---|---|
| Fine | `MISSING_EQUIPMENT_FINE_CENTS = 100` |
| Customers | `CUSTOMER_NPC_COUNT = 26` (floor 22 if fps fails) |
| Bar visit chance | `BAR_VISIT_CHANCE = 0.25`, visit 20–45 s |
| Report timeout | `REPORT_TIMEOUT_SECONDS = 25` |
| Board reach | `job_board` reach 4.5 m, all else 3.0 m |
| Extra cabinets | `EXTRA_CABINET_SLOTS = 6` (46 cabinets) |
| Default keys | Work F, Skim G, Change Disguise C |
| Witness toast | `Someone saw that — they're heading for security.` |

## Review Focus

1. **Rebinding collisions.** A v1 save that already uses F, G or C for something must load without losing a binding or ending up with two actions on one key (Task 2 test `migrates v1 saves without collisions`).
2. **Prompts after a swap.** With Interact and Work swapped (E↔F), `[E]`/`[F]` tokens must not double-substitute (Task 2 test `formatPrompt is single-pass`).
3. **Shift ends mid-hold or mid-report.** A held G skim or F mop, or a reporter walking, when the timer hits zero or the run restarts, must not settle into the next shift (Task 3 and Task 5 teardown tests).
4. **Owning nothing.** With no key, card or tools, Hold E on a cabinet must open nothing, toast where the key is, and not consume the hold as a play (Task 3 test `hold E without access does not open or play`).
5. **Cash floor.** A fine larger than cash at shift end leaves cash at 0, not negative, and the carryover is computed after the fine (Task 1 test `fine floors at zero before carryover`).

---

### Task 1: Sim — starting cash, equipment state, requirements, fine, catch return

**Files:**
- Create: `src/sim/equipment.ts`
- Test: `src/sim/equipment.test.ts`
- Modify:
  - `src/sim/types.ts` (`StaffState`, `ToolId`, actions, `ShiftReport.equipmentFineCents`);
  - `src/sim/config.ts` (`SHIFT_SCHEDULE_TABLE`, `+100` step);
  - `src/sim/engine.ts` (`createPlayerState`, `START_SHIFT`, `evaluateShift`, `TAKE_TOOL`/`RETURN_TOOL` dispatch);
  - `src/sim/cabinets.ts` (`applyTamper` checks);
  - `src/sim/jobs.ts` (`panelEntries` reasons, job completion gating);
  - `src/sim/crime.ts` (`SECURITY_SHAKEDOWN_BEGIN` returns tools);
  - `src/sim/report.ts`;
  - `src/ui/shiftReport.ts` (fine line);
  - existing tests that relied on the auto-granted Toolkit and Key.

**Interfaces:**
- **Produces, in `types.ts`:**
  - `type ToolId = 'cabinetKey' | 'toolkit' | 'mop' | 'skimmer'`
  - `StaffState` = `{ cabinetKey: boolean; toolkit: boolean; mop: boolean; skimmer: boolean; overrideCards: number; jobCashCents: number }`
  - Actions:
    - `{ type: 'TAKE_TOOL'; playerId: PlayerId; tool: ToolId }`
    - `{ type: 'RETURN_TOOL'; playerId: PlayerId; tool: ToolId }`
  - `ShiftReport.equipmentFineCents: number`
- **Produces, in `equipment.ts`:**
  - `TOOL_IDS: readonly ToolId[]` (order: cabinetKey, toolkit, mop, skimmer)
  - `STAFF_EQUIPMENT: readonly ToolId[]` = cabinetKey, toolkit, mop
  - `TOOL_LABELS: Record<ToolId, string>` = `{ cabinetKey: 'Cabinet Key', toolkit: 'Toolkit', mop: 'Mop', skimmer: 'Skimmer' }`
  - `MISSING_EQUIPMENT_FINE_CENTS = 100`
  - `type GatedAction = 'repair' | 'collect' | 'unjam' | 'skim' | 'pull' | 'boost' | 'wipe' | 'mop'`
  - `missingRequirement(staff: StaffState, action: GatedAction): string | null`
  - `canOpenPanel(staff: StaffState): boolean`
  - `carriedTools(staff: StaffState): ToolId[]`
  - `carriedStaffEquipment(staff: StaffState): ToolId[]`
  - `returnAllTools(staff: StaffState): StaffState`
  - `applyToolAction(state: GameState, action: Extract<Action, { type: 'TAKE_TOOL' | 'RETURN_TOOL' }>): GameState`

- [ ] **Step 1: Write failing tests** in `src/sim/equipment.test.ts`, plus a budget test in the existing config test file.

```ts
it('restores pre-halving budgets', () => {
  expect([1,2,3,4,5,6,7,8,9,10].map((s) => getShiftSchedule(s).baseBudgetCents))
    .toEqual([1000,1000,1100,1100,1200,1200,1300,1300,1400,1500]);
  expect(getShiftSchedule(11).baseBudgetCents).toBe(1500);
  expect(getShiftSchedule(12).baseBudgetCents).toBe(1600);
});
it('START_RUN grants no tools', () => { /* every TOOL_IDS flag false, overrideCards 0 */ });
it('TAKE_TOOL / RETURN_TOOL flip one flag, only during a shift, and are no-ops when already in that state', () => {});
it('requirement reasons', () => {
  const none = { ...emptyStaff };
  expect(missingRequirement(none, 'repair')).toBe('Needs the Cabinet Key');
  expect(missingRequirement({ ...none, cabinetKey: true }, 'repair')).toBe('Needs the Toolkit');
  expect(missingRequirement({ ...none, cabinetKey: true }, 'skim')).toBe('Needs the Skimmer');
  expect(missingRequirement({ ...none, cabinetKey: true }, 'pull')).toBeNull();
  expect(missingRequirement({ ...none, cabinetKey: true }, 'collect')).toBeNull();
  expect(missingRequirement({ ...none, cabinetKey: true }, 'unjam')).toBe('Needs the Toolkit');
  expect(missingRequirement(none, 'mop')).toBe('Needs the Mop');
  expect(missingRequirement(none, 'boost')).toBe('Needs the Toolkit');
  expect(missingRequirement({ ...none, toolkit: true }, 'wipe')).toBe('Needs an Override Card');
});
it('canOpenPanel with key or ≥1 card only', () => {});
it('skim without Skimmer is refused; with key + skimmer it applies', () => {});
it('panelEntries shows the missing-requirement reason before the existing reasons', () => {});
it('JOB_COMPLETE for repair / unjam / clean_spill and JOB_COLLECT_COIN_BOX are no-ops without their tools', () => {});
it('passed shift: $1.00 fine per carried staff item (not skimmer), tools reset, report shows fine', () => {});
it('fine floors at zero before carryover', () => { /* cash 150, three items carried → cash 0 then carryover of 0 */ });
it('failed (run-ending) shift: no fine, tools reset', () => {});
it('shakedown begin returns every carried tool', () => {});
```

- [ ] **Step 2: Run** `npx vitest run src/sim/equipment.test.ts`. Expect FAIL: module not found.

- [ ] **Step 3: Implement.**
  - **Check order** in `missingRequirement`: Cabinet Key, then Toolkit, Skimmer or Mop, then Override Card. Boost/wipe need Toolkit plus a card; collect and pull need only the key.
  - **Fine:** apply it in `evaluateShift`'s passed branch to `cashCents` before `carriedCash` is computed, as `Math.max(0, cash - fine)`.
  - **Reset tools:**
    - with `returnAllTools` in both shift-end branches and in `START_SHIFT`;
    - in `SECURITY_SHAKEDOWN_BEGIN`, alongside the job-cash confiscation.
  - **Shift report:** `shiftReport.ts` shows "Missing equipment fine: −$X.XX" only when > 0.
  - **Existing tests** that tampered or repaired with the free tools must now dispatch `TAKE_TOOL` first. Add a helper `withTools(state, playerId, tools: ToolId[])` in `src/sim/testHelpers.ts`, creating the file if it doesn't exist.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expect all PASS.

- [ ] **Step 5: Commit** `feat(sim): V3B2 equipment — tools taken not granted, per-action requirements, missing-equipment fine, restored budgets`.

---

### Task 2: Keybinds — Work, Skim, Change Disguise; single-pass formatPrompt; v1 migration

**Files:**
- Modify:
  - `src/ui/keybinds.ts`;
  - the Settings rebind list (`src/ui/pauseMenu.ts`, only if it doesn't already iterate `KEY_ACTIONS`).
- Test: `src/ui/keybinds.test.ts`

**Interfaces:**
- **Produces:**
  - `KeyAction` gains `'work' | 'skim' | 'changeDisguise'`. `KEY_ACTIONS` labels: `'Work (Repair / Unjam / Collect / Mop)'`, `'Skim'`, `'Change Disguise'`.
  - Defaults: `work: 'KeyF'`, `skim: 'KeyG'`, `changeDisguise: 'KeyC'`.
  - `KEYBINDS_VERSION = 2`.
  - `formatPrompt(prompt, b)` maps the tokens below to the bound key labels:

| Token | Action |
|---|---|
| `[E]`, `[Hold E]` | interact |
| `[F]`, `[Hold F]` | work |
| `[G]`, `[Hold G]` | skim |
| `[C]` | changeDisguise |

- [ ] **Step 1: Write failing tests.**

```ts
it('defaults F/G/C', () => expect(DEFAULT_KEY_BINDINGS.work).toBe('KeyF'));
it('migrates v1 saves without collisions', () => {
  // v1 save with interact on KeyF: work must not also be KeyF; every code unique; old 8 preserved
});
it('v1 save with no conflicts gets F/G/C', () => {});
it('formatPrompt is single-pass', () => {
  const swapped = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyF', work: 'KeyE' };
  expect(formatPrompt('[E] Play · [F] Repair · [Hold G] Skim · [C] Change', swapped))
    .toBe('[F] Play · [E] Repair · [Hold G] Skim · [C] Change');
});
it('controlsSummary lists Work, Skim and Disguise keys', () => {});
```

- [ ] **Step 2: Run** `npx vitest run src/ui/keybinds.test.ts`. Expect FAIL.

- [ ] **Step 3: Implement.**
  - `formatPrompt` uses one regex pass, `/\[(Hold )?([EFGC])\]/g`, mapping each letter to its action.
  - The v1 loader keeps the 8 stored actions. Each new action takes its default if that default is unused; otherwise it takes the first unused code from `['KeyR','KeyT','KeyV','KeyX','KeyZ','KeyB','KeyN','KeyM']`.
  - Save always writes v2.

- [ ] **Step 4: Run** `npm test`. Expect PASS.

- [ ] **Step 5: Commit** `feat(keybinds): Work/Skim/Change Disguise actions, single-pass prompt tokens, v1→v2 migration`.

---

### Task 3: Controls wiring — E play / Hold E panel gate, F work, G skim, prompt lines, clock-out warning

**Files:**
- Create: `src/cabinetActions.ts` (pure)
- Test: `src/cabinetActions.test.ts`
- Modify:
  - `src/ui/hud.ts` (`hint` accepts lines);
  - `src/world/interactables.ts` (spill prompt);
  - `src/stealthFlow.ts` (`clockOutConfirm`, `confiscationToast`);
  - `src/main.ts` (key handlers, panel gate);
  - `src/jobActions.ts` (F entry points);
  - `src/ui/panelMenu.ts` (disabled reasons already render; check only).

**Interfaces:**
- **Consumes:** Task 1 `missingRequirement`, `canOpenPanel`, `carriedStaffEquipment`, `TOOL_LABELS`; Task 2 tokens.
- **Produces:**
  - `interface PromptLine { text: string; enabled: boolean }`
  - `type WorkTarget = { kind: 'repair'; slot: number; jobId: string } | { kind: 'collect'; slot: number; jobId: string } | { kind: 'unjam'; claw: number; jobId: string } | { kind: 'mop'; spill: number; jobId: string }`
  - `cabinetPromptLines(state: GameState, playerId: PlayerId, slot: number): PromptLine[]`
  - `workTargetFor(state: GameState, hitId: InteractableId | null): WorkTarget | null`
  - `clockOutConfirm(jobCashCents: number, equipment: ToolId[], warnedAtMs: number | null, nowMs: number)`, returning the same shape as today
  - `confiscationToast(lootCents: number, tickets: number, jobCashCents: number, tools: ToolId[])`
  - `HudUpdateOptions.hint?: string | readonly PromptLine[] | null`

- [ ] **Step 1: Write failing tests.**

```ts
it('cabinet lines with nothing carried', () => {
  expect(cabinetPromptLines(s, P, 3)).toEqual([
    { text: '[Hold E] Open Panel — Needs the Cabinet Key', enabled: false },
  ]);
});
it('repair job + key + toolkit', () => { /* includes { text: '[F] Repair (Job)', enabled: true } */ });
it('repair job + key, no toolkit', () => { /* '[F] Repair (Job) — Needs the Toolkit', enabled false */ });
it('coin box > 0 → skim line', () => { /* '[Hold G] Skim' or '[Hold G] Skim — Needs the Skimmer' */ });
it('override card only → panel line enabled', () => {});
it('workTargetFor: spill → mop, claw jammed → unjam, broken cabinet with job → repair, nothing → null', () => {});
it('clockOutConfirm names carried equipment', () => {
  expect(clockOutConfirm(0, ['cabinetKey','toolkit'], null, 0).warning)
    .toBe('Return the Cabinet Key and Toolkit first, or pay $1.00 each. Press [E] on the manager again to clock out anyway.');
});
it('clockOutConfirm with job cash and equipment mentions both', () => {});
it('confiscationToast names returned tools', () => { /* 'Security took back your Cabinet Key and Skimmer.' appended */ });
it('hold E without access does not open or play', () => { /* TapOrHold → 'hold' + !canOpenPanel → returns 'no-access'; play not triggered */ });
```

- [ ] **Step 2: Run** `npx vitest run src/cabinetActions.test.ts src/stealthFlow.test.ts`. Expect FAIL.

- [ ] **Step 3: Implement.**
  - **Pure module:** `cabinetActions.ts` holds the line and target logic. Line order: Hold E panel, then the F job line, then the Hold G skim line.
  - **`main.ts`:**
    - **Hold E on a cabinet:** with `!canOpenPanel`, toast `You need the Cabinet Key (hook at the manager booth) or an Override Card.` and do nothing else.
    - **F keydown:**
      - repair → existing wiring puzzle;
      - collect → `JOB_COLLECT_COIN_BOX`;
      - unjam → the existing unjam hold;
      - mop → the existing spill hold, driven by F instead of E;
      - with a missing requirement, toast the reason.
    - **G:** a `HoldToAct` with the skim entry's `holdSeconds`, then `settleTamper('skim', slot)`, armed like the panel's holds.
    - **Teardown:** cancel the F/G holds in `handleShiftEnded`/`handleRestartRun`.
  - **Spill prompt** becomes `[Hold F] Mop spill (Job)` (or disabled with the reason).
  - **HUD:**
    - renders `PromptLine[]` as one child div per line, muted when disabled;
    - rebuilds DOM only when the joined text and flags change;
    - prompt text passes through `formatPrompt`.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit && npm run build`. Expect PASS.

- [ ] **Step 5: Commit** `feat(controls): E play / Hold E panel gate, F work, G skim, cabinet prompt lines, equipment clock-out warning`.

---

### Task 4: World — key hook, maintenance closet, wall job board with face and 4.5 m reach

**Files:**
- Create:
  - `src/world/maintenanceCloset.ts` (annex geometry, tool spots);
  - `src/world/jobBoardFace.ts` (canvas texture);
  - `src/ui/jobBoardFaceModel.ts` (pure line layout).
- Modify:
  - `src/world/scene.ts` (remove the counter board and sign; add the wall board, key hook and closet; nav nodes);
  - `src/world/interactables.ts` (per-id reach; tool spot prompts);
  - `src/main.ts` (E on tool spots dispatches `TAKE_TOOL`/`RETURN_TOOL`; board face update).
- Test:
  - `src/world/maintenanceCloset.test.ts`
  - `src/ui/jobBoardFaceModel.test.ts`
  - `src/world/interactables.test.ts`

**Interfaces:**
- **Consumes:** Task 1 `ToolId`, `TOOL_LABELS`, `TAKE_TOOL`/`RETURN_TOOL`; `buildJobBoardView` (`src/ui/jobBoardModel.ts`).
- **Produces:**
  - `type ToolSpotId = \`tool_spot_${ToolId}\`` (added to `InteractableId`)
  - `MAINTENANCE_CLOSET_BOUNDS` (exported const)
  - `INTERACT_RANGE_OVERRIDES: Partial<Record<InteractableId, number>> = { job_board: 4.5 }`
  - `jobBoardFaceLines(view: JobBoardView): { text: string; tag: 'OPEN' | 'CARRYING' | 'DONE' | 'FAILED' }[]`
  - `class JobBoardFace { update(view: JobBoardView): void; dispose(): void }`
  - `toolSpotPrompt(tool: ToolId, carried: boolean): string`, giving `[E] Take Toolkit` / `[E] Return Toolkit`

- [ ] **Step 1: Write failing tests.**
  - `toolSpotPrompt` text.
  - `jobBoardFaceLines` maps statuses and keeps job order.
  - **Raycast tests:**
    - `job_board is hit at 4.4 m from the counter-front stand point (z ≈ MANAGER_BOOTH_BOUNDS.minZ - 0.5, eye 1.6 m)`;
    - `manager does not occlude the board`;
    - `a cabinet at 3.2 m is not hit`.
  - **Nav tests:**
    - `closet doorway edge is walkable`;
    - `key hook and closet props block no nav edge` (`canWalk` over every graph edge);
    - `each tool spot is within 3.0 m of a walkable point`.
  - `JobBoardFace.update with an unchanged view does not redraw` (count `needsUpdate` sets via an injected draw spy).

- [ ] **Step 2: Run** the three test files. Expect FAIL.

- [ ] **Step 3: Implement.**
  - **Closet:** an exterior annex built like the restroom annex: floor collider extension at top y = -0.05, walls as occluders, an open doorway, light.
    - North wall near the manager booth, keeping the span V3D needs free; East wall if the North is blocked.
    - Tool rack (toolkit), mop bucket (mop) and a locker (skimmer). Each spot shows its item mesh only while the item isn't carried.
  - **Key hook:** a post on the booth's customer side, within reach. The key mesh toggles the same way.
  - **Board:** 2.4 × 1.4 m on the divider's north face behind the manager, bottom edge ≈ 2.0 m. Its canvas header is `JOB BOARD`.
  - **Remove** the counter board, its collider and `job_board_sign`.
  - **Raycaster:** `far` = max override (4.5). A hit beyond its own range (default 3.0) is ignored, so the next nearer candidate wins.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit && npm run build`. Expect PASS.

- [ ] **Step 5: Commit** `feat(world): maintenance closet tool spots, booth key hook, wall job board with live face and 4.5 m reach`.

---

### Task 5: Witness reporters

**Files:**
- Create: `src/reporters.ts` (pure state machine)
- Test: `src/reporters.test.ts`
- Modify:
  - `src/world/npcs.ts` (a reporter mode: walk to a point, "!" sprite, `cancelReport(id)`);
  - `src/main.ts` (`settleTamper` customer branch; per-frame update; teardown).

**Interfaces:**
- **Produces:**
  - `interface PendingReport { npcId: string; outfit: DisguiseId; at: { x: number; z: number }; elapsed: number }`
  - `REPORT_TIMEOUT_SECONDS = 25`
  - `REPORT_ARRIVE_RADIUS_M = 1.5`
  - `stepReports(reports: readonly PendingReport[], dt: number, distanceToGuard: (npcId: string) => number | null): { pending: PendingReport[]; landed: PendingReport[] }`
  - Sim action `{ type: 'MARK_OUTFIT_WANTED'; playerId; outfit?: DisguiseId }`. The optional `outfit` flags that outfit instead of the equipped one. (`src/sim/types.ts`, `src/sim/wardrobe.ts`)

- [ ] **Step 1: Write failing tests.**
  - `lands when within 1.5 m of a guard`.
  - `lands at 25 s even with no guard`.
  - `MARK_OUTFIT_WANTED with outfit flags that outfit, not the equipped one`.
  - `two witnesses → two reports, each lands once`.
  - `cleared on teardown`: a `clearReports()` helper returns `[]`, and `main` calls it in `handleShiftEnded`, `handleRestartRun` and on catch.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**
  - **`settleTamper`:**
    - guard line of sight → unchanged and immediate;
    - else a customer witness → push a report with the current outfit and the eye position, show the toast `Someone saw that — they're heading for security.`, call `npcManager.startReport(id, nearestGuardXZ)` (the NPC walks a nav route, "!" overhead), and do **not** mark wanted yet.
  - **On landing:** `MARK_OUTFIT_WANTED` with that outfit, `guards.alert(at)`, and `npcManager.endReport(id)`.
  - **Reporter NPCs** are excluded from being chosen as a new witness.
  - Pickpocket and wardrobe witnesses are unchanged.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expect PASS.

- [ ] **Step 5: Commit** `feat(stealth): tamper witnesses walk to a guard to report; outfit at the time is flagged on arrival or 25 s timeout`.

---

### Task 6: Change disguise anywhere in a restroom (C key)

**Files:**
- Modify:
  - `src/main.ts` (`openWardrobe`/`settleWardrobe`/`openInventory` gate on the restroom, not the stall; C handler);
  - `src/world/scene.ts` (`getPlayerRestroom(pos): 'west_restroom' | 'south_restroom' | null` on the world);
  - `src/world/interactables.ts` (remove `getStallMirrorHit` and the stall mirror prompt);
  - `src/ui/inventoryModel.ts` (`ctx.insideRestroom`; hint text);
  - `src/stealthFlow.ts` (`stallChangeOutcome` unchanged).
- Test:
  - `src/ui/inventoryModel.test.ts`
  - `src/world/restroomZone.test.ts`

**Interfaces:**
- **Produces:**
  - `buildInventoryView(state, playerId, ctx: { insideRestroom: boolean; pursued: boolean })`
  - `INVENTORY_EQUIP_HINT = 'Change in a restroom'`
  - `restroomChangeHint(insideRestroom: boolean, wardrobe, changeKeyLabel: string): string | null`, giving `Press [C] to change disguise`. It replaces `stallChangeHint`, and its text goes through `formatPrompt`.

- [ ] **Step 1: Write failing tests.**
  - `getPlayerRestroom` returns the zone for a point mid-floor in each annex and inside a stall, and null in the hall.
  - `canEquip true anywhere in a restroom during a shift`.
  - Hint text.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**
  - **C** in a restroom during a shift opens the existing wardrobe modal.
  - **`doorOpen` passed to the modal:** inside a stall it is `!stall.doorClosed`; on the open floor it is `true`.
  - **Witnesses:** `settleWardrobe` keeps its witness check: guard line of sight or `findCustomerWitness`.
  - **Outside a restroom:** C toasts `Change in a restroom`.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expect PASS.

- [ ] **Step 5: Commit** `feat(wardrobe): Change Disguise key anywhere in a restroom; stall mirror removed`.

---

### Task 7: Inventory — owned only, Tools section, empty state

**Files:**
- Modify:
  - `src/ui/inventoryModel.ts`
  - `src/ui/inventoryModal.ts`
- Test: `src/ui/inventoryModel.test.ts`

**Interfaces:**
- **Consumes:** Task 1 `carriedTools`, `TOOL_LABELS`; Task 6 `ctx.insideRestroom`.
- **Produces:**
  - `InventoryView.tools: { id: ToolId; label: string; value: string }[]`. Values:
    - Cabinet Key: `Opens panels and coin boxes — return to the hook`
    - Toolkit: `Repairs and unjams — return to the closet`
    - Mop: `Cleans spills — return to the closet`
    - Skimmer: `Empties coin boxes into your pocket`
  - `InventoryView.disguises` contains owned only; the `owned` field is removed.
  - `InventoryView.empty: boolean`

- [ ] **Step 1: Write failing tests.**
  - `unowned disguises are omitted`.
  - `tools listed only when carried, in TOOL_IDS order`.
  - `Override Cards row only when > 0`.
  - `Toolkit/Cabinet Key no longer appear in items`.
  - `empty is true when no tools, no cards, no job cash, no jobs, and only the default uniform`.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**
  - The modal renders sections in the order: Outfit, Disguises, Tools, Items, Jobs.
  - Empty sections are hidden.
  - When `empty` is true, show `Your pockets are empty.`
  - Cash and Tickets rows stay in Items. They are always "possessed", so `empty` ignores them.

- [ ] **Step 4: Run** `npm test`. Expect PASS.

- [ ] **Step 5: Commit** `feat(inventory): owned-only disguises, Tools section, empty state`.

---

### Task 8: South Hall — two rows of three cabinets (46 total)

**Files:**
- Modify:
  - `src/sim/config.ts` (`EXTRA_CABINET_SLOTS = 6`);
  - `src/world/scene.ts` (replace the two South Hall transforms; remove orphaned nav or prop references);
  - any fixed-length test fixtures that assume 42 cabinets.
- Test: `src/world/southHallRows.test.ts`

**Interfaces:**
- **Produces:** `TOTAL_ARCADE_CABINET_SLOTS === 46`. Slot indices 40–45 are the South Hall rows: 40–42 west at x ≈ -7.3, -5.5, -3.7 and 43–45 east at x ≈ 2.7, 4.5, 6.3, z ≈ 14.5, rotY π.

- [ ] **Step 1: Write failing tests.**
  - `46 slots`.
  - `cabinet economy arrays have length 46 after START_RUN`.
  - `rows block no nav edge`.
  - `≥0.6 m clearance from prize claw and the south restroom approach`.
  - `every new cabinet's play spot is walkable`.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**
  - Adjust x/z within the spec to pass clearance.
  - The NPC machine spots and record plates follow from the slot list.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit && npm run build`. Expect PASS.

- [ ] **Step 5: Commit** `feat(world): South Hall cabinet rows — 3 + 3 facing North (46 cabinets)`.

---

### Task 9: Token Tap lounge, lounge TV, NPC bar visits, 26 customers

**Files:**
- Create:
  - `src/world/tokenTapLounge.ts` (props, colliders, occluders, seat spots);
  - `src/world/loungeTv.ts` (canvas TV);
  - `src/world/loungeTvContent.ts` (pure slides).
- Modify:
  - `src/world/scene.ts` (build the lounge; register seat spots);
  - `src/world/npcs.ts` (`CUSTOMER_NPC_COUNT = 26`, `BAR_VISIT_CHANCE = 0.25`, bar visit before casino, dwell 20–45 s);
  - `src/world/casinoSeats.ts` (new `CasinoSeatSpot.kind` value `'couch'` if the seated pose differs);
  - `src/main.ts` (TV update and dispose).
- Test:
  - `src/world/loungeTvContent.test.ts`
  - `src/world/tokenTapLounge.test.ts`
  - `src/world/npcs.test.ts`

**Interfaces:**
- **Produces:**
  - `type LoungeSlide = { kind: 'scores'; rows: { name: string; record: number }[] } | { kind: 'league' } | { kind: 'specials' } | { kind: 'ad' }`
  - `buildLoungeSlides(state: GameState): LoungeSlide[]`, where `scores` holds the top 3 cabinet records with machine names
  - `LOUNGE_SLIDE_SECONDS = 8`
  - `class LoungeTv { update(dt: number, slides: LoungeSlide[]): void; dispose(): void }`, which redraws only on slide index change or when the content key changes
  - `TOKEN_TAP_LOUNGE_SEATS: readonly CasinoSeatSpot[]` (4 couch seats)
  - `BAR_SEAT_IDS` (the 4 stool ids plus the 4 lounge ids)

- [ ] **Step 1: Write failing tests.**
  - `scores slide picks top 3 records`.
  - `TV redraw count unchanged when slides and index unchanged`.
  - **Lounge layout:**
    - `lounge props block no nav edge`;
    - `props sit within x ∈ [-31,-15], z ∈ [2,23] and clear of the bar U-counter and stools by ≥0.6 m`.
  - **NPCs (seeded rng):**
    - `with rng < 0.25 an idle NPC picks a free bar/lounge seat`;
    - `bar visit dwell is within [20,45] s`;
    - `26 customers spawn`.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**
  - **Props:**
    - two couches facing across a coffee table, with a rug;
    - an armchair;
    - the TV on the wall the lounge faces, about 2.6 m wide;
    - two floor lamps, plants, a `TOKEN TAP` neon sign, a jukebox and a dartboard.
  - **Colliders:** each prop's collider fits its mesh. Wall-mounted items need no floor collider.
  - **Disposal:** dispose all geometries, materials and textures in the lounge teardown.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit && npm run build`. Expect PASS.

- [ ] **Step 5: Commit** `feat(world): Token Tap lounge with live TV; busier bar; 26 customers`.

---

### Task 10: SFX — new sound set and arcade games

**Files:**
- Modify:
  - `src/audio/sfx.ts` (new methods; per-id rate limit);
  - `src/main.ts` (`MINIGAME_FACTORIES` pass `sound` to every arcade game);
  - the constructors and event points of `targetGallery.ts`, `airHockey.ts`, `pinballBlitz.ts`, `asteroids.ts`, `centipedeZap.ts`, `missileCommand.ts`, `pacMaze.ts`, `crossyLane.ts`, `flappyNeon.ts`, `dinoRunner.ts`, `memoryMatrix.ts`, `reactionRush.ts`, `rhythmBeat.ts`, `clawMachine.ts` and `pickpocket.ts`.
- Test:
  - `src/audio/sfx.test.ts`
  - one event test per game in its existing test file (or a new `*.sfx.test.ts`), with a mocked `SoundManager`.

**Interfaces:**
- **Produces, on `SoundManager`:**

```
playShot(), playTargetHit(), playBullseye(), playBomb(), playMiss(),
playPuckWall(), playPaddleHit(speed01: number), playGoalFor(), playGoalAgainst(),
playFlipper(), playBumper(), playDrain(),
playExplosion(), playLifeLost(), playPellet(), playPowerUp(), playStep(), playPoint(), playCrash(),
playCorrect(), playWrong(), playRoundStart(), playNoteHit(), playNoteMiss(),
playClawMotorStart(), playClawMotorStop(), playClawDrop(), playClawGrab(),
playLiftTick(), playFumble()
```

  - `SFX_MIN_INTERVAL_MS = 40` (per method)
  - Constructors become `(sound: SoundManager, onFinish)`, matching `SnakeMinigame`. Pickpocket and claw take `sound` as a new first parameter.

- [ ] **Step 1: Write failing tests.**
  - **Rate limit** (`sfx.test.ts`, with a mocked AudioContext): `playPuckWall twice within 40 ms schedules one voice`.
  - **Target Gallery** (scripted hits on a normal, golden and bomb target): `target gallery: blue → playTargetHit, golden → playBullseye, bomb → playBomb`.
  - **Air Hockey** (puck placed against a wall and against a paddle): `air hockey: wall bounce → playPuckWall; paddle contact → playPaddleHit`.
  - **Every other arcade game:** one test per listed game for its primary event (spec §4.1 table).

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.** Synthesise with the existing oscillator, noise and envelope helpers in `sfx.ts`:
  - **Bullseye:** brighter and two-tone.
  - **Bomb:** a low filtered-noise burst.
  - **Paddle hit:** pitch scales with `speed01`.
  - **Claw motor:** start and stop drive a looping hum. The game always calls stop on teardown.

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expect PASS.

- [ ] **Step 5: Commit** `feat(audio): SFX for every arcade game; target gallery and air hockey sound sets`.

---

### Task 11: SFX — casino views and partial-coverage pass

**Files:**
- Modify:
  - `src/audio/sfx.ts` (`playDiceRoll()`, `playWheelTick()`, `playPegTick()`, `playScratch()`, `playChip()`; reuse `playCardDeal`/`playWin`/`playLose`);
  - `baccaratView.ts`, `casinoWarView.ts`, `diceView.ts`, `moneyWheelView.ts`, `monteView.ts`, `plinkoView.ts`, `scratchOffView.ts` (sound via their callbacks/options object, as `blackjackView` does);
  - any core-event gap in `snake.ts`, `laserDodge.ts`, `stackAttack.ts`, `pongBlitz.ts`, `slotsView.ts`, `spaceShooter.ts`, `whackAMole.ts`, `brickBreaker.ts`, `blackjackView.ts`, `rouletteView.ts`.
- Test: per-view sound tests with a mocked `SoundManager`.

**Interfaces:**
- **Consumes:** Task 10's rate limit (pegs and wheel ticks rely on it).

- [ ] **Step 1: Write failing tests.**
  - One per casino view: deal/roll/spin/peg/scratch plays its sound, a win plays `playWin` and a loss plays `playLose`.
  - One per partial game whose gap you fill. List the gaps found in the task report.

- [ ] **Step 2: Run.** Expect FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. Expect PASS.

- [ ] **Step 5: Commit** `feat(audio): casino view SFX and core-event coverage pass`.

---

### Task 12: Verification, TV cards and Playwright smoke

**Files:**
- Modify:
  - `src/world/tvContent.ts` (a Help Wanted card hint: "Tools in the maintenance closet");
  - `.superpowers/sdd/2026-12-24-pay-to-work-v3b2/smoke-v3b2.cjs` (new, from the V3B smoke).

- [ ] **Step 1: Write the smoke script** (system Chrome via playwright-core from `.superpowers/sdd/2026-12-23-pay-to-work-v2c-3b/node_modules`, dev server on http://127.0.0.1:4000). Steps:
  1. take the key at the hook and the toolkit in the closet; F-repair a broken cabinet (wiring puzzle completes);
  2. take the skimmer; Hold G on a cabinet with cash, and assert cash increased;
  3. return the key and toolkit; clock out with no warning;
  4. enter a restroom, press C, and change outfit;
  5. stand at the counter front and screenshot the board;
  6. screenshot the lounge TV;
  7. average fps over 10 s on the main floor must be ≥ 55 with 26 customers.

- [ ] **Step 2: Run** `node .superpowers/sdd/2026-12-24-pay-to-work-v3b2/smoke-v3b2.cjs`. Expect all checks PASS.
  - If fps < 55, lower `CUSTOMER_NPC_COUNT` stepwise, not below 22, and record the ruling.

- [ ] **Step 3: Run the full gate.**
  - `npm test`, `npx tsc --noEmit`, `npm run build`.
  - `grep -rn innerHTML src` returns nothing.
  - `grep -rnE "from 'three'|rapier|window\.|document\.|localStorage" src/sim` returns nothing.

- [ ] **Step 4: Commit** `chore: V3B2 TV hint and smoke verification`.
