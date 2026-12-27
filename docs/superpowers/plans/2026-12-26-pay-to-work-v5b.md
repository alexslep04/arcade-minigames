# Pay to Work V5B — Money Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pay jobs properly on a job board that never runs out, let the locker keep cash, tickets and counterfeits whole across shifts, and have Dez sell counterfeit tickets that buy upgrades at a risk.

**Architecture:** Rules live in `src/sim/`. A small new module, `src/sim/savings.ts`, owns "spend what is carried first, then the locker", and every between-shift payment uses it. The world only decides when to ask for a new board, and which cabinets are busy. Windows render pure view models.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-pay-to-work-v5-design.md`, §4 (B2–B5), with §7. B1 is already built. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-26-pay-to-work-v5b`, from `main` with the starting-cash change merged.

## Global Constraints

- `src/sim/` stays pure: no `three`, rapier, DOM or `localStorage`, and no import from `src/world/` or `src/ui/`. Rng is injected.
- A fresh shift makes the same number of random draws in the same order as today. New draws happen only on new actions: a board refresh, or an upgrade bought with a risky share of fakes. `tests/sim/scavenge.test.ts` `leaves the existing seeded rolls unchanged` and `tests/sim/jobs.test.ts` `draws exactly two values per job` pass unedited.
- Money is whole cents, tickets and counterfeits are whole numbers, and none ever goes below 0. A move or payment never creates or destroys any.
- `state.tickets` stays the carried tickets. Only those count toward quota, show on the quota board and pay the Prize Claw.
- An action that can't happen returns `state` itself.
- Everything the player can do has a visible prompt or button. When something is refused, the reason is shown.
- Every key prompt goes through `formatPrompt`. No `innerHTML`.
- Pointer lock behaviour, quotas, upgrade prices and casino bets don't change.
- Layout, the deed and the heist belong to later parts. Don't touch them.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time. Vitest always runs with `--maxWorkers=2`. Nothing runs in the background.
- `npx tsc --noEmit`, `npm run build` and the full test run pass before every commit.

## Review Focus

- A player closing the locker, being caught, timing out, being fired or restarting at any point: nothing is duplicated or lost.
- Stolen money moved to the locker and back.
- A board that refreshes while the player holds an item, is in a shakedown, has a panel, puzzle or the job board open, or as the shift ends.
- A shop price paid from carried tickets, locker tickets, carried fakes and locker fakes at once.
- Old text that still says jobs are four a shift, or that only carried tickets can buy upgrades.

---

### Task 1: Job pay and the endless board

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/jobs.ts`, `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/report.ts`, `src/main.ts`, `src/ui/jobBoardModel.ts`, `src/ui/jobBoardModal.ts`, `src/ui/shiftReport.ts`, `src/world/jobBoardFace.ts` and its model
- Test: `tests/sim/jobs.test.ts`, `tests/sim/config.test.ts`, `tests/ui/jobBoardModel.test.ts`, `tests/world/jobProps.test.ts`, and the shift report's tests

**Interfaces (produces):**
- `JOB_REWARD_CENTS`: `repair` and `repair_jukebox` 400, every other type 300, `restore_power` included. `ALL_JOBS_BONUS_CENTS = 500`. Overtime Pay raises job pay as it does today, and not the board bonus.
- `ShiftJobsState` gains `board: number` (0 for the shift's first) and `doneOnEarlierBoards: number`.
- Job ids are `job_${board * JOBS_PER_SHIFT + i}`, so the first board keeps `job_0` to `job_3` and no id repeats in a shift.
- Action `{ type: 'JOBS_REFRESH'; playerId: PlayerId; busySlots: readonly number[] }`, handled in `applyJob`'s module with the injected rng.
- `generateShiftJobs(rng, slotCount, previousRepairSlots, taken?)` where `taken` lists `{ type, target }` pairs a new board may not use. A type with no target left leaves the pool.
- `isBoardFinished(state): boolean`, true when every counted job is done.
- `jobsDoneThisShift(state): number`, all boards. The HUD keeps the current board's count.
- `JOB_BOARD_REFRESH_SECONDS = 2.5` *(plan call)*.

**Rules:**
- `JOBS_REFRESH` does nothing outside the shift, during a shakedown, or before the board is finished.
- The new board avoids every target of the board just finished, whatever its type. Repairs also avoid `busySlots`. An open Restore Power job stays, outside the four.
- The bonus cash is paid for every board. The free Technician Override Card comes only with board 0.
- The next shift's "don't repeat a repair" rule uses the last board of the shift before.

- [ ] **Step 1: Write the failing tests.**

```ts
it('pays $4 for repairs and the jukebox, $3 for the rest, and $5 a board', () => {});
it('a finished board is replaced by four new open jobs with new ids', () => {
  const next = dispatch(finished, { type: 'JOBS_REFRESH', playerId, busySlots: [] }, rng);
  expect(countedJobs(next.jobs).map((j) => j.id)).toEqual(['job_4', 'job_5', 'job_6', 'job_7']);
  expect(next.jobs).toMatchObject({ board: 1, doneOnEarlierBoards: 4, bonusAwarded: false });
});
it('never reuses a target from the board just finished', () => { /* 2,000 seeds */ });
it('never breaks a busy cabinet', () => { /* 2,000 seeds, busySlots [0, 1, 2] */ });
it('always finds four jobs, even with every cabinet busy', () => {});
it('the card comes with the first board only, the cash with every board', () => {});
it('is refused while a job is open, in a shakedown and outside the shift', () => {});
it('an open Restore Power job survives a refresh', () => {});
it('the report counts jobs from every board', () => {});
```

- [ ] **Step 2: Run** `npx vitest run tests/sim/jobs.test.ts tests/ui/jobBoardModel.test.ts --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement the sim and the views.** The report line reads `Arcade Jobs: 9 done`. The modal's bonus line names the card only on board 0. A finished board says `New jobs coming…`.
- [ ] **Step 4: Wire `main.ts`.** In the tick, count shift time while `isBoardFinished`. After `JOB_BOARD_REFRESH_SECONDS`, and outside a shakedown or escort, dispatch the refresh once. `busySlots` holds the slots customers are playing at or walking to, the one the player has open (game, panel or puzzle), and an escort's. The four-done toast names the bonus, and a toast says `Four new jobs are on the board.` when they are posted. An open job board window shows the new jobs without being reopened. A restart or shift end clears the timer.
- [ ] **Step 5: Check the world by reading.** Spills, broken cabinets, jams, glasses, trash, SOLD OUT signs, soap, clogs, the jukebox and prize boxes all have to appear for the new board and be gone from the old. State in the report the lines that prove it for each.
- [ ] **Step 6: Run the gates and commit** `feat: V5B better job pay and an endless job board`.

---

### Task 2: The locker keeps cash, tickets and counterfeits (rules)

**Files:**
- Create: `src/sim/savings.ts`
- Modify: `src/sim/types.ts`, `src/sim/locker.ts`, `src/sim/engine.ts`, `src/sim/loanShark.ts`, `src/sim/report.ts`, `src/ui/shiftReport.ts`
- Test: create `tests/sim/savings.test.ts`; modify `tests/sim/locker.test.ts`, `tests/sim/engine.test.ts`, `tests/sim/loanShark.test.ts`, and the shift report's tests

**Interfaces (produces):**
- `PlayerState.locker` gains `cashCents`, `tickets`, `counterfeits`. `PlayerState.pockets` gains `counterfeits`. All start at 0.
- `LockerItem` gains `{ kind: 'cash'; cents: number }`, `{ kind: 'tickets'; count: number }`, `{ kind: 'counterfeits'; count: number }`. An amount that isn't a positive whole number, or is more than there is, is refused with no change.
- `src/sim/savings.ts`:

```ts
/** Carried plus stored. */
export function ownedCashCents(player: PlayerState): number;
export function ownedTickets(state: GameState, playerId: PlayerId): number;
export function ownedCounterfeits(player: PlayerState): number;
/** Each spends what is carried first, then the locker; null when both together fall short. */
export function spendCash(player: PlayerState, cents: number): PlayerState | null;
export function spendTickets(state: GameState, playerId: PlayerId, count: number): GameState | null;
export function spendCounterfeits(player: PlayerState, count: number): PlayerState | null;
/** Carried tickets above the quota: what "Store extra tickets" moves. */
export function extraTickets(state: GameState): number;
/** What the 90-second notice says, or null when nothing carried would be cut. */
export function savingsReminder(state: GameState, playerId: PlayerId): string | null;
```

- `ShiftReport` gains `lockerCashCents`, `lockerTickets`, `lockerCounterfeits` and `counterfeitsCarriedOver`. `counterfeitsCarriedOver` counts the carried ones only.

**Rules:**
- Storing cash or tickets lowers `stolenCashCents` or `stolenTickets` first, by up to the amount stored. Taking them out leaves both alone: stored loot is clean.
- At shift end the quota comes from carried tickets and half the rest is kept. Carried cash is kept at the Piggy Bank rate. Half the carried counterfeits are kept, rounded down. The locker isn't touched.
- Locker tickets never help pass a shift. Taken out and carried, they count like any others.
- `BUY_UPGRADE` pays with `spendTickets`.
- Frank's garnish takes up to half of `ownedCashCents`, from pockets first and then the locker. Tool fines are taken after him, the same way *(changed in the final review: storing all cash would cancel every fine)*.
- `savingsReminder` counts carried cash only when the Piggy Bank rate is below 1, tickets only above the quota, and any carried counterfeits.

- [ ] **Step 1: Write the failing tests.**

```ts
it('storing and taking moves the exact amount and nothing else', () => {});
it('refuses 0, fractions, negatives and more than there is', () => {});
it('stores the stolen part first, so a later catch leaves honest money alone', () => {
  // $10 carried, $4 stolen; store $6, then a catch takes $0
});
it('halves only what is carried at shift end', () => {
  // quota 500, carried 700 tickets, $8, 301 fakes; locker 900 tickets, $20, 400 fakes
  expect(next.tickets).toBe(100);
  expect(player).toMatchObject({ cashCents: 400, pockets: { counterfeits: 150 } });
  expect(player.locker).toMatchObject({ cashCents: 2000, tickets: 900, counterfeits: 400 });
});
it('locker tickets do not meet the quota until they are carried', () => {});
it('saved tickets pay a quota three shifts later', () => {});
it('an upgrade is paid from carried tickets first, then the locker', () => {});
it('Frank takes half of everything owned, pockets first', () => {});
it('a new run empties the locker', () => {});
```

- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement.** The report lists what the locker holds in one row, only when it holds something, and the counterfeits kept in another.
- [ ] **Step 4: Run the gates and commit** `feat: V5B the locker keeps cash and tickets whole`.

---

### Task 3: Locker window, shop balance and the 90-second notice

**Files:**
- Modify: `src/ui/lockerModel.ts`, `src/ui/lockerModal.ts`, `src/ui/upgradeShop.ts`, `src/ui/inventoryModel.ts`, `src/main.ts`, `src/stealthFlow.ts` (`clockOutConfirm`), `src/world/interactables.ts`, `src/style.css` or the styles file the locker uses
- Test: `tests/ui/lockerModel.test.ts`, `tests/ui/lockerModal.test.ts`, `tests/ui/upgradeShop.test.ts`, `tests/ui/inventoryModel.test.ts`, `tests/ui/stealthFlow.test.ts`, `tests/world/interactables.test.ts`

**Interfaces (consumes):** Task 2's locker items, `extraTickets`, `ownedTickets`, `savingsReminder`.

**Interfaces (produces):**
- `LockerView` gains `savings: LockerSavingsRow[]`, always cash and tickets, and counterfeits when either side has any:

```ts
export interface LockerSavingsRow {
  kind: 'cash' | 'tickets' | 'counterfeits';
  label: string;
  carried: string;
  stored: string;
  /** Left to right; a move that is more than there is stays visible and disabled. */
  store: { label: string; item: LockerItem | null }[];
  take: { label: string; item: LockerItem | null }[];
}
```

- `LOCKER_CASH_STEPS = [100, 500]` cents, `LOCKER_TICKET_STEPS = [50, 250]`, `LOCKER_COUNTERFEIT_STEPS = [100, 500]`, each followed by `All` *(plan call)*. Tickets also have `Store extra tickets`, with a line saying `Keeps the 500 you need for quota on you.`, using the real quota.

**Rules:**
- The savings block sits above the item columns, which don't change. The locker is never called empty while it holds savings.
- After a press the focus stays on the same button if it still works, or moves to the nearest one that does.
- The shop shows what is owned: `Tickets: 1,250 (300 on you, 950 in your locker)`. With nothing stored it reads as today. Buy is enabled by the total.
- With carried tickets under quota and enough in the locker to reach it, the manager's prompt and the clock-out warning say so: `200 more are in your locker. Carry them to make quota.`, using the real number.
- The notice is one toast, the first time a shift's clock reaches 90 seconds: `savingsReminder`'s text. If a window is open then, it still shows. It never repeats in a shift, and a restart allows it again.
- The Inventory has an `In Your Locker` row for stored cash and tickets, only when there are any.

- [ ] **Step 1: Write the failing tests** for each rule. The modal test presses Store extra tickets and checks the action dispatched.
- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5B store and take cash and tickets at the locker`.

---

### Task 4: Dez sells counterfeit tickets

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/types.ts`, `src/sim/fence.ts`, `src/sim/crime.ts`, `src/ui/fenceModel.ts`, `src/fenceActions.ts`, `src/ui/toolbarModel.ts` and the HUD that draws it, `src/ui/inventoryModel.ts` and its modal, `src/stealthFlow.ts` (`confiscationToast`), `src/main.ts`
- Test: `tests/sim/fence.test.ts`, `tests/sim/crimeAndWardrobe.test.ts`, `tests/ui/fenceModel.test.ts`, `tests/ui/toolbarModel.test.ts`, `tests/ui/inventoryModel.test.ts`, `tests/ui/stealthFlow.test.ts`, and the fence actions' tests

**Interfaces (produces):**
- `COUNTERFEIT_BATCHES = [{ count: 500, priceCents: 500 }, { count: 1000, priceCents: 1000 }]`, `COUNTERFEITS_PER_SHIFT = 2000`
- `FENCE_BUY` item `{ kind: 'counterfeits'; count: number }`. Only a count from the batches is sold.
- `GameState['fence']` gains `counterfeitsSold: number`, 0 each shift, with no new draw.
- `COUNTERFEIT_LABEL = 'Counterfeit Tickets'`

**Rules:**
- Bought fakes go to `pockets.counterfeits`. A batch that would pass 2,000 for the shift is refused with `Only 500 left today`, using the real number, or `Sold out`.
- `fenceActions.ts` names what was bought for each kind. Its card toast is a plain `else` today, so a fake would announce a card.
- The HUD shows `Fakes 500` beside the tickets, only when some are carried. The Inventory lists them under Pockets: `Buy upgrades with them. They never count toward quota.`
- `SECURITY_SHAKEDOWN_BEGIN` takes every carried fake, puts none in the evidence locker, and sets no next-shift penalty for them. The catch toast names them. Stored fakes are safe.
- Fakes never change `state.tickets`, the quota, ticket statistics or the Prize Claw.

- [ ] **Step 1: Write the failing tests** for each rule, including one that buys fakes with tickets one short of the claw's cost and of the quota and finds both still refused.
- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5B Dez sells counterfeit tickets`.

---

### Task 5: Paying for upgrades with counterfeits

**Files:**
- Create: `src/ui/upgradePaymentModel.ts`
- Modify: `src/sim/savings.ts`, `src/sim/engine.ts`, `src/sim/types.ts`, `src/ui/upgradeShop.ts`, `src/main.ts`
- Test: create `tests/ui/upgradePaymentModel.test.ts`; modify `tests/sim/savings.test.ts`, `tests/sim/engine.test.ts`, `tests/ui/upgradeShop.test.ts`

**Interfaces (produces):**
- `BUY_UPGRADE` gains `counterfeits?: number`, 0 when missing.
- `counterfeitRisk(cost: number, fakes: number): number`: 0 up to half the cost, then `(fakes / cost − 0.5) / 0.5 × COUNTERFEIT_MAX_RISK`, with `COUNTERFEIT_MAX_RISK = 0.75`.
- `buildUpgradePayment(state, playerId, upgradeId, fakes)` returns `{ cost, fakes, real, minFakes, maxFakes, riskPercent, affordable }`. `minFakes = max(0, cost − owned tickets)`. `maxFakes = min(cost, owned fakes)`. It clamps `fakes` between them.

**Rules:**
- The sim refuses, unchanged: a count that is negative, a fraction, over the cost or over what is owned, and one whose real part can't be paid.
- One draw is made, and only when the risk is above 0. The player is caught when the draw is below the risk.
- **Not caught:** fakes and real tickets are spent, carried first and then the locker, and the level rises.
- **Caught:** the fakes offered are gone, no real ticket is spent, the level stays, and `penalty.activeThisShift` becomes true so the guard follows for the whole shift about to start. The shift before the upgrade screen already used up `pendingNextShift`, so setting that one would bring the guard a shift late. A second catch changes nothing more about the guard.
- **The shop:** with no fakes owned, Buy works as it does today. With some, Buy opens a payment step: a slider for how many are fake, both amounts, and the risk in words and percent (`No risk`, or `45% chance of being caught`). It has `Pay` and `Back`. It starts at the most fakes that carry no risk, inside the limits. An upgrade affordable only with fakes has Buy enabled.
- Escape leaves the payment step first, then the shop. Both piles are on screen the whole time.
- Caught: a losing sound and `The clerk spotted the fakes and kept them. A guard will follow you all shift.` in the shop itself, where a toast could be hidden behind the window.

- [ ] **Step 1: Write the failing tests.**

```ts
it('is safe to half, then climbs evenly to 75%', () => {
  expect([0, 500, 750, 1000].map((n) => counterfeitRisk(1000, n))).toEqual([0, 0, 0.375, 0.75]);
});
it('draws nothing at half or less, and once above it', () => {});
it('caught: fakes gone, real tickets kept, level unchanged, guard this coming shift', () => {});
it('caught, then START_SHIFT: the tail guard is there, and gone the shift after', () => {});
it('pays from all four piles in order', () => {});
it('the slider keeps to what can be paid', () => { /* cost 600, 400 real, 1,000 fakes: 200 to 600 */ });
```

- [ ] **Step 2: Run** the listed files. Expect FAIL.
- [ ] **Step 3: Implement.** Dragging the slider rebuilds nothing, so the drag and the focus survive.
- [ ] **Step 4: Run the gates and commit** `feat: V5B pay for upgrades with counterfeit tickets`.

---

### Task 6: Browser smoke script (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-26-pay-to-work-v5b/smoke-v5b.cjs`, on the pattern of `.superpowers/sdd/2026-12-26-pay-to-work-v5a/smoke-v5a.cjs`

- [ ] **Step 1: Write it.** Headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. One section each for:
  - A: a finished board replaced by four new jobs, with their props in the world
  - B: storing and taking cash and tickets, then a shift end that halves only what is carried
  - C: buying counterfeits, the HUD and Inventory rows, and a catch that takes them
  - D: the payment step at 0% and 75%, and a catch in the shop followed by the guard
- [ ] **Step 2: Run** `node --check` on it, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the script itself; the user does.

---

## Coverage

| Spec | Task |
|---|---|
| B2 endless board, B3 job pay | 1 |
| B4 storage, shift end, garnish from the locker | 2 |
| B4 buttons, shop balance, 90-second notice | 3 |
| B5 buying, piles, confiscation | 4 |
| B5 shop risk | 5 |
