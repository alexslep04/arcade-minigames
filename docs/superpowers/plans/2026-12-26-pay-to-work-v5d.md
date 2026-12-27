# Pay to Work V5D — The Deed and the Heist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the player buy the arcade in four payments that each reset the quota and unlock a perk, or steal the deed from the casino vault once three are paid, with an ending for each.

**Architecture:** Two pure sim modules own the rules: `src/sim/arcadeDeed.ts` (payments, perks, quota step, ownership) and `src/sim/heist.ts` (code, vault, dials, deed, getaway). The vault is one more locked room and one more guard area, so doors, trespass, chases and searches use the systems that exist. The vault's dials are the manager's safe dial with a difficulty.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-pay-to-work-v5-design.md`, §6 (D1–D6), with §7. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-26-pay-to-work-v5d`, from `main` with V5C merged.

## Global Constraints

- `src/sim/` stays pure: no `three`, rapier, DOM or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- A fresh shift makes the same number of random draws in the same order as today. New draws happen only on new actions: the vault code is drawn when the manager's safe is cracked while the heist is open. The protected tests `leaves the existing seeded rolls unchanged` and `draws exactly two values per job` pass unedited.
- Money is whole cents and never goes below 0. Money paid into the deed is never lost.
- The shift number, events and prices never reset. Only the quota's step does.
- An action that can't happen returns `state` itself.
- Everything the player can do has a visible prompt or button. When something is refused, the reason is shown.
- Every key prompt goes through `formatPrompt`. No `innerHTML`.
- Pointer lock behaviour doesn't change: new windows take and give back the pointer the way the safe dial and the shop do.
- Guards reach every place the player can stand, the vault included. Customers and workers never enter the lobby or the vault.
- Quota numbers, upgrade prices and casino bets don't change.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time. Vitest always runs with `--maxWorkers=2`. Nothing runs in the background.
- `npx tsc --noEmit`, `npm run build` and the full test run pass before every commit.

## Review Focus

- A run that wins, keeps playing, and later fails or starts again.
- The shift ending, a catch, a restart, a power cut or Pause at every step of the heist.
- Getting locked in, or a guard locked out.
- The deed in hands: every other thing that needs hands, and every way to change outfit.
- Winning twice, paying twice in one break, or paying after winning.

---

### Task 1: Payments, quota steps and perks (rules)

**Files:**
- Create: `src/sim/arcadeDeed.ts`
- Modify: `src/sim/config.ts`, `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/jobs.ts`, `src/sim/report.ts`, `src/stealthFlow.ts` (`shakedownLeavesFollower`)
- Test: create `tests/sim/arcadeDeed.test.ts`; modify the engine, jobs, report and stealthFlow tests

**Interfaces (produces):**
- `DEED_PAYMENT_CENTS = 25000`, `DEED_PAYMENTS = 4`, `DEED_FREE_GAMES = 3`, `DEED_JOB_PAY_BONUS = 0.25`

```ts
/** GameState.deed */
export interface DeedState {
  payments: 0 | 1 | 2 | 3 | 4;
  /** At most one payment between two shifts. */
  paidThisBreak: boolean;
  /** Which step of the quota schedule this shift is on; 1 is the first. */
  quotaStep: number;
  owner: 'bought' | 'stolen' | null;
}
export type DeedPerk = 'free_games' | 'job_pay' | 'first_catch' | 'owner';
export function hasPerk(state: GameState, perk: DeedPerk): boolean;
/** Why no payment can be made now, or null. */
export function deedPaymentRefusal(state: GameState, playerId: PlayerId): string | null;
export function isHeistOpen(state: GameState): boolean; // three payments or more, and no owner
```

- Action `{ type: 'DEED_PAY'; playerId: PlayerId }`

**Rules:**
- `DEED_PAY` works only before a shift, once per break, with $250 owned. It pays with `spendCash`: carried first, then the locker.
- Each payment sets `quotaStep` to 1 and works out this coming shift's quota again, with its event's multiplier. `NEXT_SHIFT` adds 1 to the step and clears `paidThisBreak`.
- The quota comes from `getShiftSchedule(quotaStep)`. The report's "next shift" quota uses the next step.
- The fourth payment sets `owner: 'bought'`.
- **Perks** come with payments 1, 2 and 3, and an owner of either kind has all of them:
  - `free_games`: the first three arcade games each shift cost nothing. Backing out of one before it starts gives it back. The Loyalty Card and Free Play events work as today.
  - `job_pay`: +25% on job pay, added to Overtime Pay's percentage, so level 1 with the perk pays 145%. The board bonus is unchanged *(plan call)*.
  - `first_catch`: after the first catch of a shift no guard follows. A contraband guard still does.

- [ ] **Step 1: Write the failing tests.**

```ts
it('takes $250 from pockets first, then the locker', () => {});
it('allows one payment a break and none in a shift, short of cash, or once owned', () => {});
it('sends the coming quota back to 500, event multiplier included, and it climbs again', () => {});
it('leaves the shift number, events and prices alone', () => {});
it('first three games free: the fourth costs, a cancelled one is given back', () => {});
it('job pay adds up with Overtime Pay on the board, the payment and the toast', () => {});
it('only the first catch of a shift goes without a follower', () => {});
it('the fourth payment makes the player the owner with every perk', () => {});
it('missing quota after winning still ends the run, and a new run owns nothing', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/arcadeDeed.test.ts --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5D buy the arcade in four payments (rules)`.

---

### Task 2: The deed on the upgrades screen

**Files:**
- Create: `src/ui/deedModel.ts`
- Modify: `src/ui/upgradeShop.ts`, `src/ui/inventoryModel.ts`, `src/main.ts`, the shop's styles
- Test: create `tests/ui/deedModel.test.ts`; modify `tests/ui/upgradeShop.test.ts`, `tests/ui/inventoryModel.test.ts`

**Interfaces (produces):**
- `buildDeedView(state, playerId): DeedView` with four rows `{ payment, perk, status: 'paid' | 'next' | 'later' }`, the cash owned split into carried and locker, the button's label, its refusal, and the boss's message or null.

**Rules:**
- The section sits above the upgrades and is titled `Buy the Arcade`. It shows the four payments, what each unlocks, and `$250 of $1,000 paid`.
- The button reads `Pay $250`. Beside it: `Your next quota goes back to 500.` Refusals: `Not enough cash`, or `One payment between shifts`.
- After the third payment the boss's message shows until the run is won: `The Boss: "The last papers? My lawyer is on vacation. Ask me again after the next shift."` and `Two ways to finish: pay the last $250, or steal the deed from the casino vault.` A toast says the same at the start of the next shift, once.
- Once won, the section says how, and that every perk is on.
- The Inventory lists the perks that are on.
- A press can't pay twice, and the shop's double-click rules apply. Escape and the payment step for counterfeits work as before.

- [ ] **Step 1: Write the failing tests** for each rule.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5D pay for the deed between shifts`.

---

### Task 3: Run totals and the ending screens

**Files:**
- Create: `src/ui/endingScreen.ts`, `src/ui/endingModel.ts`
- Modify: `src/sim/types.ts`, `src/sim/engine.ts`, the sim modules that pay cash, `src/main.ts`, styles
- Test: create `tests/sim/runTotals.test.ts`, `tests/ui/endingScreen.test.ts`

**Interfaces (produces):**
- `GameState.runTotals: { cashEarnedCents: number; jobsDone: number; timesCaught: number }`. Tickets won is the existing `totalTicketsEarned`, and shifts worked is the number of shifts started.
- Cash earned counts jobs and board bonuses, finds, sales, wallet rewards and thefts as they are paid, and each shift's casino net when it is above zero, at shift end *(plan call)*. Loans, refunds, and cash moved to or from the locker never count.
- `EndingScreen.show(view, { onKeepPlaying, onNewRun })`. `buildEndingView(state, how: 'bought' | 'stolen')`.

**Rules:**
- **Bought:** `THE ARCADE IS YOURS`. The boss signs it over. **Stolen:** `YOU WALKED OUT WITH THE DEED`. He has nothing left to sell. Each has a drawing of its own made in CSS or canvas, two or three lines of text, and the five totals.
- **Keep playing** after buying returns to the upgrades screen. After stealing it goes on to the shift report. **New run** restarts, through the same path as today's restart.
- The screen opens once per win. Escape does nothing on it: one of the two buttons has to be chosen. The pointer is free while it is open.

- [ ] **Step 1: Write the failing tests.** Totals: each source counted once, borrowing and storing not at all. Screen: texts, both buttons, one opening per win.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement**, with `bought` wired to the fourth payment. Task 6 wires `stolen`.
- [ ] **Step 4: Run the gates and commit** `feat: V5D run totals and an ending for buying the arcade`.

---

### Task 4: The heist (rules)

**Files:**
- Create: `src/sim/heist.ts`
- Modify: `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/staffWing.ts`, `src/sim/crime.ts`, `src/sim/contraband.ts`, `src/sim/equipment.ts`, `src/sim/wardrobe.ts`, `src/sim/report.ts`, and what lists held items
- Test: create `tests/sim/heist.test.ts`; modify the crime, contraband, equipment and wardrobe tests

**Interfaces (produces):**

```ts
/** GameState.heist; a new one every shift, with no draw. */
export interface HeistState {
  /** Four digits, known once the manager's safe is open. This shift only. */
  code: string | null;
  /** How many of the three dials are open. */
  dialsOpen: 0 | 1 | 2 | 3;
  deed: 'vault' | 'hands' | 'gone';
  /** Shut for the rest of the shift after a catch. */
  sealed: boolean;
}
export type VaultKeypadRefusal = string | null;
export function vaultKeypadRefusal(state: GameState, playerId: PlayerId): VaultKeypadRefusal;
export function isVaultCode(state: GameState, digits: string): boolean;
export function carriesDeed(state: GameState): boolean;
```

- Actions: `{ type: 'HEIST_DIAL_OPEN'; playerId; dial: 0 | 1 | 2 }`, `{ type: 'HEIST_ESCAPE'; playerId }`. `SECURITY_SHAKEDOWN_BEGIN` gains `inVault?: boolean`, true for a catch in the vault or its lobby.
- `LockedRoomId` gains `vault_lobby` and `vault`. `HeldItem` gains `{ kind: 'deed' }`, labelled `The Deed`.

**Rules:**
- Cracking the manager's safe while the heist is open also gives the code, drawn after the cash. With the heist closed the safe draws what it does today.
- The keypad's refusals, in order: `The arcade is already yours`, `Locked` (heist closed), `Sealed until next shift`. A wrong code only says `Wrong code`. With no code found, every code is wrong.
- A keycard valid this shift opens the lobby. The vault needs the code. No job gives a pass to either.
- Dials open in order. The third needs empty hands, and puts the deed in them.
- With the deed in hands: the outfit is wanted, `isAlarmActive` is true whatever is worn, and every outfit changed into is wanted at once. Hands are full: no tool, job item, glass, claw or cabinet play. Nothing puts the deed down.
- **A catch** in the vault, the lobby, or with the deed sets `sealed`, sends the deed back, and doesn't count carried keycards toward the next-shift guard. They are still taken. A contraband tool in hand still counts. Everything else about a catch is unchanged.
- **The shift ending**, by time or clock-out, sends the deed back and judges the quota as usual.
- **`HEIST_ESCAPE`** needs the deed in hands and no shakedown. It ends the shift as a pass with no quota taken: half of all carried tickets, and cash and counterfeits as at any shift end. It sets `owner: 'stolen'` and `quotaStep` so the next shift is step 1. The report says `Quota waived`.
- Live bets, an unfinished game and drinks settle at the escape the way they do at clock-out.

- [ ] **Step 1: Write the failing tests** for each rule, plus: a fresh shift draws as before; the code changes every shift and is gone the next; escape then `NEXT_SHIFT` gives quota 500 and a closed heist.
- [ ] **Step 2: Run** `npx vitest run tests/sim/heist.test.ts --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement.** The Inventory shows `Vault code: 4821` with `Works this shift only.`, and The Deed among what is held.
- [ ] **Step 4: Run the gates and commit** `feat: V5D the heist's rules`.

---

### Task 5: The vault in the world

**Files:**
- Modify: `src/world/vaultLayout.ts`, `src/world/vault.ts`, `src/world/lockedRooms.ts`, `src/world/doorRegistry.ts`, `src/world/securityCameras.ts`, the guard nav data, `src/world/interactables.ts`, `src/world/scene.ts`, `src/main.ts`
- Create: `src/ui/vaultKeypad.ts`
- Test: `tests/world/vault.test.ts`, `tests/world/lockedRooms.test.ts`, `tests/world/securityCameras.test.ts`, a guard door test for the vault, create `tests/ui/vaultKeypad.test.ts`

**Interfaces (produces):**
- Doors `vault_lobby_door` (keycard, on the old restroom doorway) and `vault_door`. Interactables `vault_keypad`, `vault_dials`. Area `vault`, inside `VAULT_ROOM_BOUNDS`.
- Camera `camera_vault_lobby`, zone `vault`: it sees the whole lobby and nothing inside the vault, door open or shut.
- `VaultKeypad`: digits by key or click, clear, four digits then a check, Escape to leave.

**Rules:**
- The lobby is a locked room like the manager's office: no entry without a keycard, always a way out, and being seen inside raises the alarm.
- The keypad works in a power cut. Its prompt gives the refusal, or `[E] Enter the code`.
- The right code opens the vault door. It closes once the player is inside, or after 6 seconds *(plan call)*, and opens again from inside with `[E]`. It never closes on anyone.
- The vault holds a deed safe with three dials at the back, shelves and a light. Nothing in it hides the player from a guard at the door.
- **Guards** can open both doors. One who chases the player there, or comes to check a noise, opens the vault door and looks in.
- Keycard entry shows the guard no more than a manager's office entry does today.

- [ ] **Step 1: Write the failing tests:** each prompt, both doors from both sides, the camera's view, guard reach over the lobby and the vault with the doors shut, no customer or worker inside, the keypad's keys, and a catch or shift end while the keypad is open.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** Check the frame cost of the eleventh camera and monitor by reading how feeds take turns.
- [ ] **Step 4: Run the gates and commit** `feat: V5D the vault, its keypad and its camera`.

---

### Task 6: The dials, the getaway and the stolen ending

**Files:**
- Modify: `src/ui/safeDialModel.ts`, `src/ui/safeDial.ts`, `src/main.ts`, `src/stealthFlow.ts`, `src/world/securityGuards.ts`, `src/world/interactables.ts`, `src/world/scene.ts`
- Create: `src/heistFlow.ts` for what can be tested outside `main.ts`
- Test: the safe dial tests, `tests/ui/stealthFlow.test.ts`, `tests/world/securityGuards.test.ts`, create `tests/ui/heistFlow.test.ts`

**Interfaces (produces):**
- `createSafeDial(rng, difficulty?)`. The manager's safe is unchanged. The vault's three:

| Dial | Turn | Window | Time limit |
|---|---|---|---|
| 1 | 3.0 s | 8 | 15 s |
| 2 | 2.5 s | 7 | 15 s |
| 3 | 2.1 s | 6 | 15 s |

- A mistake is a miss or running out of time. It starts that dial again from its first number, with new numbers, and makes a noise.
- `VAULT_NOISE_RANGE_M = 20`, `DEED_ALERT_SECONDS = 10` *(plan calls)*

**Rules:**
- The dials open one after another in one window titled `Dial 1 of 3`. Leaving keeps the dials already open.
- **Noise:** the nearest free guard within 20 m by path comes to look, opens the vault and checks it. Nobody in range, nobody comes. It doesn't raise the alarm or mark the outfit.
- **Taking the deed** raises the alarm at once. Every 10 seconds until it ends, every guard learns where the player is. The HUD objective reads `Carry the deed out of the front entrance`, and hands show `The Deed`.
- **The front entrance** has a prompt only while the deed is in hand: `[E] Walk out with the deed`. It works from the lobby side of the doors, within normal reach, and not during a catch.
- Walking out ends the shift, opens the stolen ending, then the report if the player keeps playing. The siren and every pursuit stop.
- A catch closes the dial or keypad window first, as it does for the manager's safe. The toast adds `The deed goes back. The vault is sealed until next shift.` when it applies.
- Time running out with the deed in hand says `You didn't make it out. The deed goes back.`

- [ ] **Step 1: Write the failing tests** for each rule that `heistFlow.ts`, the dial model and the guard manager hold.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** Keep `main.ts` to wiring.
- [ ] **Step 4: Run the gates and commit** `feat: V5D steal the deed`.

---

### Task 7: Browser smoke script (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-26-pay-to-work-v5d/smoke-v5d.cjs`, on the pattern of V5C's

- [ ] **Step 1: Write it.** Headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. One section each for:
  - A: four payments, the quota after each, the perks, the bought ending and both its buttons
  - B: the safe's code, the lobby, the keypad with a wrong and the right code, the vault from inside and out again
  - C: the three dials, the deed, the alarm, the walk out, the stolen ending and the report
  - D: a catch in the vault, the sealed keypad, and the next shift
  - E: the frame rate in the vault lobby and with the alarm on
- [ ] **Step 2: Run** `node --check` on it, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the script itself; the user does.

---

## Coverage

| Spec | Task |
|---|---|
| D1 the deed, D2 quota resets, D3 perks | 1, 2 |
| D4 the boss stalls | 2 |
| D5 the heist | 4, 5, 6 |
| D6 the endings | 3, 6 |
