# Pay to Work — V5 Design: Buy the Arcade

**Date:** 2026-12-26
**Status:** Draft, awaiting the user's approval
**Depends on:** V4A–V4F and the bigger break room (all on main, `ddb1d0a`)
**Series:** V5A → V5B → V5C → V5D

The user asked for everything here unless a line is marked *(my call)*. Those were filled in during design, and the user can overrule any of them.

---

## 1. Intent

Money should feel earned, and a run should build toward something. The player starts with nothing, works or steals for cash, banks it before the shift ends, and buys the arcade out from under the boss, or steals the deed.

**Success looks like:**
- An honest player can win. A thief can win sooner, at more risk.
- The last minute of a shift is a decision: one more game, or get to the locker?
- Cash always has two good uses: the deed, or power now through counterfeit tickets.
- Being caught changes how the rest of the shift plays.

**Anti-goals:**
- Any free daily money.
- A finale that forces honest players into crime.
- A heist that needs no setup, or that can't be retried after a failure.
- Losing frame rate: 55 fps or more with every system on.

**Non-goals:** new minigames, new shift events, new upgrades, changes to the ticket quota numbers.

---

## 2. Approaches

- **Endgame (user's choice: two endings).** Buy the deed in instalments, or steal it once most of it is paid.
  - Rejected: the heist as a cash shortcut, which makes it only another way to earn.
  - Rejected: the heist as the only finale, which forces crime on everyone.
- **Guard after a catch (user's choice: the rest of the current shift).** The consequence is immediate. Rejected: the whole next shift, which arrives too late to feel connected. Contraband keeps its existing next-shift guard.
- **Counterfeits (user's choice: upgrades only).** Rejected: counting them toward quota, which would let cash buy survival.
- **Slices** *(my call)*. Each is playable alone:
  - **V5A:** fixes, game payouts, the guard who follows you
  - **V5B:** money: no allowance, endless job board, locker storage, counterfeits
  - **V5C:** layout: staff hallway, Break Room, casino restroom, the vault's shell
  - **V5D:** the deed, the heist and both endings

---

## 3. V5A — Fixes, payouts and the guard

**A1 Override Card.**
- Buying one from Dez adds it in the rules today, but the user never saw it. The Inventory calls it "Override Cards ×n", low in Items among the upgrades. That is the likely cause, not a proven one: reproduce the full path (shop, state, Inventory) before fixing it.
- It is called **Technician Override Card** everywhere, and is listed in the Inventory's **Pockets** with its count and "Boosts a game or wipes its record; use with the Toolkit".
- Buying one shows a toast that names it.

**A2 Toolkit and Repair Kit.**
- The Repair Kit is renamed **Electrical Kit**. Its only use is restoring the power.
- The Toolkit repairs cabinets, unjams claw machines, and does boosts and wipes.
- Each says what it is for where you pick it up and in the Inventory.
- Every job on the board that needs a tool names it, for example `Needs: Toolkit`.

**A3 Collect Glasses.**
- Any three glasses complete a job. With two of these jobs open, six glasses are out. The first three collected finish one job at the bartender, and the next three finish the other.
- You still carry at most three. The hint and prompts from V4A stay.

**A4 Game payouts** (tickets before any boost or upgrade).

| Game | Now | V5 |
|---|---|---|
| Skee-Roll ("Skeet Shooting") | score ÷ 10 | equal to the score |
| Neon Drift ("Car Drift") | 20 a lap | 15 for each ring, 100 for each lap |
| Hoop Shot ("Basketball") | 3 a basket, +5 every 5 in a row | 30 a basket, +50 every 5 in a row |
| Brick Breaker ("Atari Breakout") | 4/4/3/3/2 a brick, +50 a cleared board | 12/12/9/9/6 a brick, +150 a cleared board |
| Wire Runner | 15 a level, 10 levels | 5 a second survived, endless |

- **Neon Drift:** the rings are the eight existing checkpoints, finish line included. The 2-ticket clean drift bonus stays *(my call)*.
- **Wire Runner:** one continuous circuit with no levels or pauses. It speeds up and narrows gradually, at about today's pace. After about 80 seconds it keeps narrowing very slowly, so no run lasts forever *(my call)*.
- **Records move with the payouts** *(my call)*. Otherwise every shakedown and daily challenge on these games would be trivial.

| Game | House record | Skilled run | Perfect run |
|---|---|---|---|
| Skee-Roll | 400 | 700 | 900 |
| Neon Drift | 330 | 590 | 708 |
| Hoop Shot | 600 | 1,200 | none |
| Brick Breaker | 180 | 360 | none |
| Wire Runner | 200 | 340 | none |

**A5 Scavenging.** A find is either cash, $0.50–$1.50, or 50–300 tickets. Bills go; their share of finds becomes ordinary cash. Lost wallets are unchanged.

**A6 The guard who follows you.**
- After any catch, once the shakedown is over (passed or failed), the guard who caught you follows you until the shift ends.
- He behaves like today's contraband guard, crimes in his sight included. There is never more than one. A second catch doesn't add another *(my call)*.
- Contraband still brings a guard for the whole next shift.

---

## 4. V5B — Money

**B1 No allowance.**
- A run starts with $0, and no shift gives any cash. What you kept from the last shift is still yours.
- What relied on the allowance changes *(my calls)*:
  - **Deep Pockets** becomes **Overtime Pay**: +20% job pay per level, with the same five levels and costs.
  - **Frank's garnish** takes up to half the cash you own at the start of the shift, pockets first and then the locker. When it starts, and the interest, are unchanged.
  - **The contraband penalty** no longer halves your cash. The next-shift guard is the penalty.
  - **"Out of funds"** goes away, because everyone starts broke. The manager still offers to let you quit while you're below quota.
  - **The shift report** drops the "merit raise" line and shows the next quota.

**B2 Endless job board.**
- Finishing the fourth job posts four new ones after a couple of seconds.
- A new board doesn't reuse a target from the board just finished, and never breaks a cabinet someone is playing.
- The bonus cash is paid for every board. The free Override Card comes only with the first board of each shift *(my call: otherwise cards are unlimited)*.
- The power job stays an extra, outside the four.

**B3 Job pay** *(my proposal; the user approves the numbers)*.

| | Now | V5 |
|---|---|---|
| Cabinet repair, jukebox | $0.75 | $4 |
| Every other job | $0.50 | $3 |
| Finishing a board | $1 | $5 |

- A board pays $17–$20 instead of $3–$4.
- Estimate, not measured: with 2 to 3 boards a shift, an honest player clears about $40 after paying for games, and wins in about 25 shifts. Crime or luck in the casino should bring that to 10–15.

**B4 Locker storage.**
- The locker holds cash, tickets and counterfeit tickets, with no limit.
- **At the end of a shift** only what you carry is halved:
  - the quota is taken from the tickets you carry, and half of the rest is kept
  - half of the cash and half of the counterfeits you carry are kept
  - everything in the locker stays whole
- Piggy Bank still raises the share of carried cash you keep.
- **Tickets in the locker don't count toward quota** *(my call)*. You must be carrying the quota when the shift ends. This makes the locker a decision and not only a chore.
- **Tickets left in the locker overnight can only buy upgrades** *(my proposal; open question 1)*. Tickets stored this shift can be taken back out until it ends. Otherwise a few good games could be banked to pass several later quotas in the first minute.
- **Between shifts**, upgrades and deed payments can use what you carry and what is in the locker. Carried is spent first *(my call: the locker can only be reached during a shift)*.
- **Hot loot:** stored loot is safe if you're caught, like everything else in the locker. Storing cash or tickets moves the stolen part first, so a later catch doesn't take honest money in its place *(my call)*.
- **Buttons:** store and take in small steps, everything at once, and **Store extra tickets**, which keeps exactly the quota on you.
- With 90 seconds left, a notice reminds you if you're carrying cash or extra tickets *(my call)*.
- Being fired ends the run, locker included.

**B5 Counterfeit tickets.**
- Dez sells them for cash: 500 for $5 or 1,000 for $10, up to 2,000 a shift.
- They are their own pile, shown separately in the HUD and Inventory. They never count toward quota and never pay for the Prize Claw.
- They buy upgrades between shifts. The shop lets you choose how much of a price to pay in fakes, and shows the risk before you confirm.
- **Risk:** none up to half the price. Above that it climbs evenly to 75% when the whole price is fake.
- **Caught at the shop:** the purchase fails, the fakes you offered are gone, your real tickets come back, and a guard follows you for the whole next shift.
- **Caught by a guard:** the fakes you carry are confiscated. They don't bring the next-shift guard by themselves *(my call)*.

---

## 5. V5C — Layout

**C1 Staff hallway.**
- It widens from 2 m to 3 m. The rooms off it move back and keep their size.
- A camera hangs at the far (West) end, looking along it.
- Walking the hallway is always allowed. **Going into the manager's office or the electrical room** in the camera's view, while a guard is at the monitors, raises the existing trespass alarm and the guards come for you.
- The Restore Power job still lets you into the electrical room. Cutting the cameras still blinds this one.
- Its feed appears on the security room's monitors.

**C2 Break Room.** The "Employees" sign, and every mention of the employee room, becomes **Break Room**. It gets a couch and a wall TV. Both are scenery *(my call)*.

**C3 Casino restroom.** It moves along the casino's outer (East) wall to sit beside the Blackjack tables, at its current size with three stalls. Everything tied to it moves too: customer visits, the hiding spot, the spill spot, the soap and toilet jobs. No camera may see through its doorway, so the casino's north camera may need re-aiming.

**C4 The vault's shell.** The space the restroom leaves becomes a short lobby with a closed vault door. Until V5D the door only reads `Locked`.

```
 Casino, East wall (north at the top)

 |  Blackjack        [door]| RESTROOM |
 |  Blackjack              |__________|
 |                         |          |
 |  tables           [door]|  VAULT   |
 |                         |__________|
```

---

## 6. V5D — The deed and the heist

**D1 The deed.**
- The arcade costs **$1,000**, in four payments of **$250**.
- You pay between shifts, on the same screen as upgrades. It shows the four payments, what each unlocks, and what you can afford. At most one payment between two shifts *(my call)*.
- Money paid in can't be lost to a catch, to halving or to Frank.

**D2 The quota resets.**
- Each payment sends the ticket quota back to the first step (500), starting with the next shift. It then climbs as usual.
- The shift number, events and prices don't reset.
- Paying early is safe but wastes easy shifts. Paying late risks missing a quota first.

**D3 Perks** *(my proposals)*.

| Payment | Perk |
|---|---|
| 1st | Your first three games each shift are free |
| 2nd | +25% job pay |
| 3rd | The first catch each shift brings no following guard, and the heist opens |
| 4th | The arcade is yours |

**D4 The boss stalls.** After the third payment he gets nervous and starts making excuses, and a short message tells you there are two ways to finish. The last $250 can be paid from the next break onward.

**D5 The heist.** Open every shift after the third payment, until you win.
1. **Keycard:** lift one from a guard, as today. It opens the vault lobby and the manager's office.
2. **Code:** it is in the manager's safe, with the usual cash. It works only that shift.
3. **Camera:** one watches the vault lobby, and none looks inside the vault. Cut the camera wires, or go while nobody is at the monitors. As today, cutting the power doesn't stop the cameras, but guards and customers see less far. The keypad has its own battery.
4. **Vault:** enter the code and the vault door closes behind you, so you only need the camera blind until then *(my call: a repair can come 30 seconds after a worker arrives)*. Then beat three safe dials in a row, each harder than the last. A mistake restarts that dial and makes a noise a nearby guard will check.
5. **Getaway:** taking the deed raises the alarm on your current outfit, and every guard hunts you. Changing outfit doesn't end this one. The deed fills your hands. Carry it out of the front entrance to win.

- **If you're caught:** the deed goes back, the vault is sealed for the rest of that shift, and the usual catch rules apply. A catch in the vault, its lobby or with the deed doesn't bring the next-shift guard for the keycard, so you really can try again next shift with a new keycard and code *(my call)*.
- **If the shift ends first:** the deed goes back, and the shift is judged on quota as usual.

**D6 The endings.**
- **Bought:** the boss signs the arcade over to you.
- **Stolen:** you walk out with the deed, and he has nothing left to sell.
- Each has its own closing screen with the run's totals: shifts worked, cash earned, tickets won, jobs done, times caught.
- Stealing the deed ends the shift at once as a pass, with no quota taken. What you carry is halved as usual *(my call)*.
- Then choose **Keep playing** or **New run**. If you keep playing, all four perks stay, the quota restarts at 500 and climbs, and missing it still ends the run.

---

## 7. Constraints

- The rules stay pure and seeded. A fresh shift makes the same random draws as today, except where this document changes the finds. New draws happen only on new actions, such as a board refresh or a risky purchase.
- Everything the player can do has a visible prompt or button. When something is refused, the reason is shown.
- Guards and customers must be able to walk everywhere they can today, the moved restroom included.
- Pointer lock behaviour doesn't change.

**Known balance risk:** the new payouts are large next to the early quotas. One good Skee-Roll game (700) beats the first quota (500), and each deed payment returns to it. The quotas stay as they are for now, because the user leads balance changes.

**Three-Card Monte** *(my proposal; open question 2)*. It pays 2.5 times the bet, up to $5, with no limit on rounds, and a sharp eye can follow the cup. With the locker protecting winnings, that alone could buy the arcade in about four shifts. After three wins in a shift, the dealer stops taking your bets until the next one. This is part of V5B.

---

## 8. Left to the builder

Exact positions and furniture, how the monitor wall fits two more cameras, wording of toasts and messages, locker and shop button steps, dial difficulty, closing screen artwork, and where new state lives.
