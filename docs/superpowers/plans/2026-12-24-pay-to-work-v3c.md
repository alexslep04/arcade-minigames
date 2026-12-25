# Pay to Work V3C — Scavenging & the Fence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the player search glinting spots for cash, tickets and lost wallets, and trade with Dez, a fence who buys wallets and plushies and sells disguises and an Override Card.

**Architecture:**
- **Sim (pure):** `src/sim/scavenge.ts` owns finds and wallets; `src/sim/fence.ts` owns prices, stock and deals. Both plug into `dispatch` like `crime.ts`.
- **Pure models (no three, no DOM):** spot data, find toasts, the fence view and the Inventory view, each unit tested.
- **World and `main.ts`:** a `ScavengeProps` class modelled on `JobProps`, Dez on the shared humanoid, and overlays opened through `openStealth`.

**Tech Stack:** TypeScript, Vite, Three.js, @dimforge/rapier3d-compat, Vitest, Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-24-pay-to-work-v3c-design.md`. Section refs (§3.x) point there. §3.5 wins where it differs from the older text.

**Branch:** `2026-12-24-pay-to-work-v3c`, stacked on `2026-12-24-pay-to-work-v3b2` (13e21e0).

## Global Constraints

- **`src/sim/` stays pure:** no `three`, rapier, `window`, `document` or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- **Seeded runs keep their values:** every new roll in `createInitialState` and `NEXT_SHIFT` is drawn after all existing rolls.
- **DOM:** zero `innerHTML`. Every on-screen key prompt goes through `formatPrompt` with the live keybind map. Esc closes overlays without opening Pause.
- **Tests:** deterministic, under `tests/**`. No unmocked `Math.random`.
- **Geometry:** the floor collider top stays at y = -0.05. Solid props get accurate colliders and occluders. Every nav-graph edge stays walkable (`InteractableManager.canWalk`) with all 24 spots registered.
- **Lifecycle and GPU:** holds and the fence window end on timer expiry, `handleShiftEnded` and `handleRestartRun`. No per-frame canvas redraw. Dispose all GPU resources.
- **Scope:** no V2B online multiplayer. No keycards, door codes or tools as random finds. Dez does not buy the Skimmer.
- **Browser tests (user's hard rule):** only through `.superpowers/sdd/run-browser-test.ps1`, headless, with the pointer-lock stub installed before the page loads. If its check fails, stop. Do not change pointer lock in gameplay. Do not stop the dev server on port 4000.
- **Every task:** `npm test`, `npx tsc --noEmit` and `npm run build` pass before the commit.

| Item | Value |
|---|---|
| Spots | 24 candidates, `ACTIVE_SPOTS_PER_SHIFT = 8` |
| Glint range | 6 m |
| Search | `[Hold E] Search`, `SEARCH_HOLD_SECONDS = 1` |
| Find weights | coins 45, bill 15, tickets 35 |
| Coins / bill / tickets | 25–150¢ / $1–$5 whole dollars / 10–60 |
| Wallets per shift | 1 guaranteed, 2nd at 50% |
| Wallet cash inside | 400–1000¢ |
| Wallet return reward | `WALLET_RETURN_TICKETS = 100` |
| Wallet sale price | 600–1200¢, one price per shift |
| Plushie sale price | `PLUSHIE_PRICE_CENTS = 200` |
| Override Card | `FENCE_CARD_PRICE_CENTS = 1000`, 1 per shift |
| Disguise stock | up to 3 locked disguises per shift, 50¢ steps |
| Common: tourist_shirt, chef_hat | 800–1100¢ |
| Uncommon: neon_shades, fake_mustache | 1200–1500¢ |
| Rare: trench_coat, mascot_head | 1600–2000¢ |
| Refusal | `Not now — you're hot.` |

## Review Focus

1. **A disguise won from the claw while it is in Dez's stock.** It must vanish from Buy, and buying it must cost nothing (Task 2, `stock hides and refuses a disguise won from the claw`).
2. **The shift ending mid-search or mid-deal.** No find or sale may settle afterwards, and the held key must not carry into the next shift (Task 3 and Task 5 teardown tests).
3. **A guard walking in while the fence window is open.** Buttons disable without reopening the window, and a click in the same frame is refused (Task 2 `guardSees refuses`, Task 5 `re-checks the refusal while open`).
4. **Carrying wallets across shifts.** Two shifts can leave three or more wallets. Each has its own id and cash, and every one can be returned, sold or emptied once (Task 1, `wallet ids stay unique across shifts`).
5. **A spot you can see but not reach.** Every spot must be searchable from somewhere the player can stand (Task 3, `every spot can be aimed at from a clear standing point`).

---

### Task 1: Sim — finds, wallets and confiscation

**Files:**
- Create: `src/sim/scavenge.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts` (`createInitialState`, `createPlayerState`, `NEXT_SHIFT`, `dispatch`), `src/sim/crime.ts` (`SECURITY_SHAKEDOWN_BEGIN`), `src/sim/jobs.ts` (export `awardTickets`)
- Test: `tests/sim/scavenge.test.ts`

**Interfaces — Produces:**
- `types.ts`:
  - `type ScavengeZone = 'lobby' | 'hall' | 'west' | 'snack' | 'bar' | 'restroom' | 'casino'`
  - `type Find = { kind: 'coins' | 'bill'; cents: number } | { kind: 'tickets'; tickets: number } | { kind: 'wallet'; walletId: string; cashCents: number }`
  - `interface ScavengeSpot { spot: number; find: Find; found: boolean }`
  - `interface Wallet { id: string; cashCents: number }`
  - `GameState.scavenge: { spots: ScavengeSpot[] }`
  - `PlayerState.pockets: { wallets: Wallet[]; plushies: number }`
  - Actions, all with `playerId`: `{ type: 'SEARCH_SPOT'; spot: number }`, `{ type: 'RETURN_WALLET'; walletId: string }`, `{ type: 'EMPTY_WALLET'; walletId: string }`
- `config.ts`: the constants in the table above, and `SCAVENGE_SPOT_ZONES: readonly ScavengeZone[]` (24 entries: lobby ×4, hall ×4, west ×4, snack ×3, bar ×4, restroom ×3, casino ×2, in that order)
- `scavenge.ts`:
  - `generateScavenge(rng: Rng, shift: number): GameState['scavenge']`
  - `createPockets(): PlayerState['pockets']`
  - `applyScavenge(state: GameState, action: ScavengeAction): GameState`

- [ ] **Step 1: Write the failing tests.** Use a seeded rng; loop 500 seeds for the distribution and range tests.

```ts
it('activates 8 distinct spots covering all 7 zones', () => {});
it('places 1 or 2 wallets, and both counts occur', () => {});
it('keeps every find inside its range, with whole-dollar bills', () => {});
it('rolls ordinary finds at 45:15:35', () => { /* each share within 0.03 of weight / 95 */ });
it('wallet ids stay unique across shifts', () => { /* ids are `wallet_${shift}_${n}` */ });
it('coins and bills add clean cash', () => { /* cash up; crime.stolenCashCents unchanged */ });
it('tickets count toward quota and as earned', () => { /* tickets, totalTicketsEarned, shiftStats.ticketsEarned */ });
it('a wallet goes to pockets and changes no cash', () => {});
it('a spot pays once, and an inactive spot pays nothing', () => { /* returns the same state object */ });
it('returning a wallet pays 100 earned tickets and removes only that wallet', () => {});
it('emptying a wallet pays its cash as stolen loot', () => { /* cash and stolenCashCents both rise by cashCents */ });
it('all three actions do nothing outside a shift, during a shakedown, or with an unknown id', () => {});
it('a shakedown takes wallets and emptied cash but leaves plushies and found cash', () => {});
it('pockets persist through NEXT_SHIFT and reset on START_RUN', () => {});
it('leaves the existing seeded rolls unchanged', () => { /* jobs, assignment and records equal the values recorded before this change */ });
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/scavenge.test.ts`. Expect FAIL (module not found).
- [ ] **Step 3: Implement.** `generateScavenge` draws one spot per zone in `ScavengeZone` order, then one from all remaining spots, then the first wallet's position, then the 50% roll and the second position, then each find.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V3C scavenging — seeded finds, lost wallets, confiscation`.

---

### Task 2: Sim — the fence and plushies

**Files:**
- Create: `src/sim/fence.ts`
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/engine.ts`, `src/sim/wardrobe.ts` (`CLAW_WIN_PRIZE`), `src/main.ts` (claw toast only)
- Test: `tests/sim/fence.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`

**Interfaces:**
- **Consumes:** `PlayerState.pockets` from Task 1.
- **Produces:**
  - `GameState.fence: { walletPriceCents: number; stock: { disguiseId: DisguiseId; priceCents: number }[]; cardSold: boolean }`
  - Actions, both with `playerId` and `guardSees: boolean`:
    - `{ type: 'FENCE_SELL'; item: { kind: 'wallet'; walletId: string } | { kind: 'plushie' } }`
    - `{ type: 'FENCE_BUY'; item: { kind: 'disguise'; disguiseId: DisguiseId } | { kind: 'card' } }`
  - `fence.ts`:
    - `DISGUISE_PRICE_RANGES: Record<Exclude<DisguiseId, 'default'>, readonly [number, number]>`
    - `createFence(rng: Rng, unlocked: readonly DisguiseId[]): GameState['fence']`
    - `fenceStock(state: GameState, playerId: PlayerId): GameState['fence']['stock']` (stock minus owned)
    - `fenceRefusal(player: PlayerState, guardSees: boolean): string | null`
    - `applyFence(state: GameState, action: FenceAction): GameState`

- [ ] **Step 1: Write the failing tests.**

```ts
it('stocks 3 distinct locked disguises inside their price ranges, in 50¢ steps', () => {});
it('stocks fewer when fewer are locked, and none when all are owned', () => {});
it('fixes one wallet price per shift between $6 and $12', () => {});
it('selling a wallet pays the shift price as clean cash', () => { /* stolenCashCents unchanged; the cash inside is not added */ });
it('selling a plushie pays $2 and removes one', () => {});
it('buying a disguise unlocks it, charges cash and does not equip it', () => {});
it('stock hides and refuses a disguise won from the claw', () => {});
it('sells one Override Card per shift, and again next shift', () => {});
it('refuses when the player is short of cash', () => {});
it('wanted outfit refuses', () => expect(fenceRefusal(wantedPlayer, false)).toBe("Not now — you're hot."));
it('guardSees refuses', () => { /* FENCE_SELL and FENCE_BUY return the same state object */ });
it('does nothing outside a shift or during a shakedown', () => {});
it('a claw win with every disguise owned gives 75 tickets and a plushie', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/fence.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Draw the fence after `generateScavenge` in both places. Add purchases to `shiftStats.cashSpentCents`, as `bar.ts` does. The claw toast becomes: `PRIZE CLAW: You own every disguise, so here's +75 Tickets back and a plushie. Dez buys those!` (use the constant for 75).
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5: Commit** `feat(sim): V3C fence — shift prices, disguise stock, override card, plushies`.

---

### Task 3: World — hiding spots, glints and searching

**Files:**
- Create: `src/world/scavengeSpots.ts` (pure data), `src/world/scavengeProps.ts`, `src/scavengeActions.ts` (pure)
- Modify: `src/world/interactables.ts` (id, prompt), `src/world/scene.ts` (build, sync, dispose), `src/main.ts` (hold, toast, teardown)
- Test: `tests/world/scavengeSpots.test.ts`, `tests/world/scavengeProps.test.ts`, `tests/ui/scavengeActions.test.ts`

**Interfaces:**
- **Consumes:** `SCAVENGE_SPOT_ZONES`, `GameState.scavenge`, `SEARCH_SPOT`.
- **Produces:**
  - `SCAVENGE_SPOTS: readonly { x: number; y: number; z: number; zone: ScavengeZone; where: string }[]`
  - `type ScavengeSpotId = \`scavenge_${number}\`` and `isScavengeSpotId(id: string): id is ScavengeSpotId`
  - `class ScavengeProps { constructor(scene, interactables); sync(state: GameState): void; update(dt: number, eye: THREE.Vector3): void; dispose(): void }`
  - `findToast(find: Find, where: string): string`

Spot table, in zone order. Move a spot up to 0.5 m if a test needs it, and list each move in the task report.

| # | Zone | x, y, z | `where` |
|---|---|---|---|
| 0 | lobby | -10.5, 0.05, -21.35 | under the bench |
| 1 | lobby | 8.0, 0.05, -21.35 | under the bench |
| 2 | lobby | -2.6, 0.05, -22.3 | by the entrance mat |
| 3 | lobby | -11.6, 0.05, -15.3 | by the prize counter |
| 4 | hall | -8.0, 0.05, -2.0 | beside a cabinet |
| 5 | hall | 4.0, 0.05, -9.9 | beside a cabinet |
| 6 | hall | -9.2, 0.05, 5.4 | beside a cabinet |
| 7 | hall | 12.2, 0.05, -6.8 | beside a cabinet |
| 8 | west | -23.0, 0.05, 0.3 | under the bench |
| 9 | west | -30.2, 0.05, -4.6 | beside the vending machine |
| 10 | west | -29.4, 0.05, -15.3 | by the trash bin |
| 11 | west | -23.0, 0.05, -12.9 | behind a cabinet |
| 12 | snack | -9.5, 0.05, 20.2 | under the booth |
| 13 | snack | 7.5, 0.05, 20.2 | under the booth |
| 14 | snack | 12.0, 0.05, 15.0 | beside the vending machine |
| 15 | bar | -27.6, 0.55, 4.3 | between the couch cushions |
| 16 | bar | -27.6, 0.55, 6.9 | between the couch cushions |
| 17 | bar | -22.5, 0.05, 19.8 | under the booth |
| 18 | bar | -18.0, 0.05, 19.8 | under the booth |
| 19 | restroom | -31.7, 0.92, -8.2 | by the sink |
| 20 | restroom | -31.7, 0.92, -6.2 | by the sink |
| 21 | restroom | 2.3, 0.92, 23.7 | by the sink |
| 22 | casino | 28.2, 0.05, -4.7 | beside the slots |
| 23 | casino | 18.2, 0.05, -12.1 | by the trash bin |

- [ ] **Step 1: Write the failing tests.** Use `buildArcade()` for the world tests.

```ts
it('has 24 spots whose zones match SCAVENGE_SPOT_ZONES', () => {});
it('keeps every spot at least 0.6 m from spill spots, tool spots and other scavenge spots', () => {});
it('every nav edge stays walkable with all 24 spots registered', () => { /* customer and guard graphs */ });
it('every spot can be aimed at from a clear standing point', () => {
  // some point within 2.8 m, at eye height, at least 0.35 m clear of every static box, whose ray to the spot hits scavenge_N first
});
it('registers only active, unfound spots, and only during a shift', () => {});
it('shows a glint only within 6 m of the eye', () => {});
it('dispose unregisters every spot and frees shared resources', () => {});
it('findToast wording', () => {
  expect(findToast({ kind: 'coins', cents: 85 }, 'under the bench')).toBe('Found 85¢ under the bench.');
  expect(findToast({ kind: 'coins', cents: 125 }, 'by the sink')).toBe('Found $1.25 by the sink.');
  expect(findToast({ kind: 'bill', cents: 300 }, 'by the sink')).toBe('Found $3.00 by the sink.');
  expect(findToast({ kind: 'tickets', tickets: 40 }, 'by the sink')).toBe('Found 40 tickets by the sink.');
  expect(findToast({ kind: 'wallet', walletId: 'wallet_1_0', cashCents: 500 }, 'by the sink'))
    .toBe('Found a lost wallet by the sink. Return it at the Prize Counter, sell it to Dez, or empty it.');
});
it('a search hold cut off by shift end or restart never dispatches', () => {});
```

- [ ] **Step 2: Run** the three test files. Expect FAIL.
- [ ] **Step 3: Implement.**
  - **`ScavengeProps`** follows `JobProps`: shared geometry and materials, an invisible hit volume about 0.35 m wide, and hidden props unregistered. The glint is one additive mesh per spot on one shared material, pulsed by scale.
  - **Hold:** `new HoldToAct(SEARCH_HOLD_SECONDS)`, fed like `pickpocketHold`: Interact held, walking, in a shift, not escorted. Show hold progress the way the spill hold does. A tap does nothing.
  - **On completion:** dispatch `SEARCH_SPOT`, toast, then `playCoinInsert` (cash), `playTicketPayout` (tickets) or `playCorrect` (wallet). Do not run any witness check.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat(world): V3C hiding spots with glints and hold-to-search`.

---

### Task 4: Lost & Found, Pockets and the TV card

**Files:**
- Modify: `src/ui/inventoryModel.ts`, `src/ui/inventoryModal.ts`, `src/world/interactables.ts` (`prize_counter` shift prompt), `src/world/tvContent.ts`, `src/main.ts`, `src/style.css`
- Test: `tests/ui/inventory.test.ts`, `tests/world/interactables.test.ts`, `tests/world/tvContent.test.ts`

**Interfaces:**
- **Consumes:** `PlayerState.pockets`, `RETURN_WALLET`, `EMPTY_WALLET`.
- **Produces:**
  - `InventoryView.pockets: { wallets: { id: string; label: string; canEmpty: boolean }[]; plushies: number }`
  - `type InventoryChoice = { kind: 'equip'; id: DisguiseId } | { kind: 'empty'; walletId: string }`, and `InventoryModal.mount`'s `finish` takes `InventoryChoice | null`
  - `WALLET_RETURN_HINT = 'Return it at the Prize Counter'`

- [ ] **Step 1: Write the failing tests.**

```ts
it('shows Pockets after Tools, and hides it when nothing is carried', () => {});
it('labels a wallet with its cash and offers Return (disabled, with hint) and Empty', () => { /* 'Lost Wallet — $7.25 inside' */ });
it('disables Empty outside a shift', () => {});
it('lists plushies as one row with a count', () => { /* 'Claw Plushie ×2', value 'Dez pays $2.00 each' */ });
it('a wallet or plushie means the inventory is not empty', () => {});
it('Empty finishes with that wallet id', () => {});
it('prize counter in a shift offers a return only when carrying a wallet', () => {
  // with:    '[E] Lost & Found — Return Wallet (+100 Tickets)', actionable
  // without: 'Lost & Found — Upgrades open before your shift', not actionable
});
it('prize counter before a shift still opens Team Upgrades', () => {});
it('adds the LOST & FOUND card to the TV rotation', () => {
  // lines: 'REWARDS FOR HONEST FOLKS', '100 TICKETS PER WALLET', 'AT THE PRIZE COUNTER'
});
```

- [ ] **Step 2: Run** the three test files. Expect FAIL.
- [ ] **Step 3: Implement.**
  - **Return:** one press returns the oldest wallet, plays `playTicketPayout` and toasts `Lost & Found: "Aren't you a sweetheart!" +100 Tickets.`
  - **Empty:** closes the Inventory, plays `playCoinInsert` and toasts `Emptied the wallet: +$7.25. That's hot cash.` A forced close must not empty anything.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V3C lost & found, pockets inventory section and TV card`.

---

### Task 5: Dez and the fence window

**Files:**
- Create: `src/world/fenceNpc.ts`, `src/ui/fenceModel.ts` (pure), `src/ui/fenceModal.ts`
- Modify: `src/world/interactables.ts` (id `'fence'`), `src/world/scene.ts`, `src/main.ts` (`StealthMode` gains `'fence'`), `src/style.css`
- Test: `tests/world/fenceNpc.test.ts`, `tests/ui/fence.test.ts`

**Interfaces:**
- **Consumes:** everything Task 2 produces.
- **Produces:**
  - `FENCE_SEAT = { x: -27, z: 21.4, yaw: Math.PI }` (nudge up to 0.2 m to sit on the bench)
  - `buildFenceNpc(): THREE.Group`, named `fence_npc`
  - `buildFenceView(state: GameState, playerId: PlayerId, guardSees: boolean): FenceView`
  - `interface FenceDeal { key: string; label: string; priceCents: number; enabled: boolean; reason: string | null; action: FenceDealAction }`, where `FenceDealAction` is `FENCE_SELL` or `FENCE_BUY` without `playerId` and `guardSees`
  - `interface FenceView { cashCents: number; refusal: string | null; line: string; sell: FenceDeal[]; buy: FenceDeal[] }`
  - `class FenceModal { mount(container, view, onDeal: (a: FenceDealAction) => void, onClose: () => void): void; refresh(view: FenceView): void; handleEscape(): void; unmount(): void }`

- [ ] **Step 1: Write the failing tests.**

```ts
it('seats Dez in the back booth facing North, with a collider', () => {});
it('can be aimed at from in front of the booth', () => { /* the ray hits 'fence' within 3 m */ });
it('leaves all six glasses on his table reachable', () => { /* glass_0_* and glass_3_* */ });
it('prompts by phase', () => {
  // shift:     '[E] Talk to Dez', actionable
  // pre_shift: 'Dez: "Catch me when you\'re on the clock."', not actionable
});
it('Sell lists each wallet and one plushie row; Buy lists stock and the card', () => {});
it('gives a reason on disabled deals', () => { /* 'Not enough cash', 'Sold out' */ });
it('a refusal disables every deal and shows the reason', () => {});
it('shows an empty line per tab', () => {
  // Sell: 'Nothing I want. Come back with something.'  Buy with every disguise owned: 'You own every outfit I can get.'
});
it('switches tabs, stays open after a deal and keeps the chosen tab on refresh', () => {});
it('Esc closes once', () => {});
it('re-checks the refusal while open', () => {});
it('a forced close settles no deal', () => {});
```

- [ ] **Step 2: Run** both test files. Expect FAIL.
- [ ] **Step 3: Implement.**
  - **Look:** `buildHumanoid` with a cap, coat 0x8a6a3f and pants 0x2b2b2b, plus coat tails, a collar and dark sunglasses. Reuse the seated pose from `npcs.ts`. He is not in `NpcManager`, so he can never be pickpocketed or act as a witness.
  - **Overlay:** `openStealth<null>('fence', …)`. Each deal dispatches straight away with a freshly computed `guardSees`. The overlay's `update` rebuilds the view and calls `refresh` only when it changed.
  - **Sounds:** `playCoinInsert` for a sale, `playCorrect` for a purchase, `playWrong` for a refused click.
  - **Toasts:** a bought disguise says `Dez: "Looks good on you." Change into it in any restroom.`
  - **Lines:** four greeting lines, chosen by shift number, not at random.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expect PASS.
- [ ] **Step 5: Commit** `feat: V3C Dez the fence — back booth NPC and sell/buy window`.

---

### Task 6: Browser smoke and frame rate

**Files:**
- Create: `.superpowers/sdd/2026-12-24-pay-to-work-v3c/smoke-v3c.cjs` (git-ignored)
- Modify: only what a failure requires

- [ ] **Step 1: Write the smoke script**, based on `smoke-v3b2.cjs` with its safety header unchanged. Cover:
  - searching a cash spot, a ticket spot and a wallet spot, with the toast and totals
  - returning a wallet, and emptying one from the Inventory
  - selling a wallet and buying a disguise from Dez, then finding it in the wardrobe
  - the refusal while wanted
  - Esc closing the fence window without opening Pause
  - the shift ending with the fence window open
- [ ] **Step 2: Run** it through `run-browser-test.ps1`. Expect every check to pass, no console errors and unchanged cursor limits.
- [ ] **Step 3: Look at screenshots** of a glint, Dez, both fence tabs and the Pockets section. Fix anything clipped, overlapping or unreadable.
- [ ] **Step 4: Measure fps** at spawn, the lobby and the Token Tap with `perf-customers.cjs`. Expect at least 55 in each.
- [ ] **Step 5: Re-run** `smoke-v3b2.cjs`. Expect 50/50, updating only checks whose wording this slice changed on purpose.
- [ ] **Step 6: Commit** any fixes as `fix: V3C smoke findings`.
