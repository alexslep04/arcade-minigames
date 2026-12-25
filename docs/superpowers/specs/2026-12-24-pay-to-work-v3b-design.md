# Pay to Work — V3B Design: Arcade Jobs, the Dual-Use Toolkit & Machine Rigging

**Date:** 2026-12-24
**Status:** Approved (2026-12-24)
**Depends on:** V3A merged. It needs per-cabinet records, the 42 cabinets, the escort shakedown and halved starting cash.
**Series:** V3A → **V3B (this)** → V3C Scavenging & the Fence → V3D Back of House
**Revised by V3B2** ([design](2026-12-24-pay-to-work-v3b2-design.md)): the Toolkit and Cabinet Key are no longer granted at START_RUN. They are taken from the booth key hook and the maintenance closet. The job board moves to the wall behind the manager. Customer tamper witnesses now walk to a guard to report you. Disguises change with the Change Disguise key anywhere in a restroom, replacing the stall mirror. Starting cash is no longer halved. Where this doc conflicts with V3B2, V3B2 wins.
**Superseded in part by V3C** ([design](2026-12-24-pay-to-work-v3c-design.md), §3.6): job rewards in tickets, pocketing undelivered coins, and two-tool requirements.

---

## 1. Intent

Playing machines should not be the only honest way to earn. V3B adds a fourth core loop with two faces:
- **Working:** simple staff jobs pay tickets at no cash cost.
- **Rigging:** the same equipment lets you skim cabinets.

The equipment is deliberately dual-use. The toolkit and key you get to do your job are exactly what you need to rob the machines. Doing your job is your alibi. Getting seen doing something else gets you reported.

**Success:**
- A cash-poor player (budgets are halved since V3A) can still make quota by working.
- A daring player can turn a work shift into a skimming run.
- Every rigging attempt asks "who can see me right now?"

**Anti-goals:**
- Jobs that are tedious chores.
- Rigging profits that scale with crowds.
- Hidden rules about what counts as suspicious.

---

## 2. Approaches considered

- **A. Dual-use starting items with a job board (chosen).**
  - Every run starts with a **Toolkit** and a **Cabinet Key**.
  - Jobs use them legitimately, and rigging uses them illegitimately.
  - A single rule decides suspicion: an action is legitimate only when it's the assigned job action on the assigned target.
- **B. Rigging tools bought from the fence, jobs separate.** Cleaner separation, but it loses the alibi interplay the user wants. The user also excluded rigging parts from scavenging. Rejected.
- **C. A free-form staff vest that makes all tampering legitimate while worn.** Too strong, because it removes witness tension. Rejected.

---

## 3. Requirements

### 3.1 Longer shifts
- `SHIFT_DURATION_SECONDS` rises from 480 to **720** (12 minutes, controller call) to fit jobs alongside play.
- Quotas are unchanged at first. Tune them after playtest.
- Shift events, TV minute redraws, the guard count by shift and the loan shark all read the constant, so check for hardcoded 480s.

### 3.2 Starting items (run-persistent, shown in Inventory)

| Item | Legitimate use | Illegitimate use |
|---|---|---|
| **Toolkit** | Repair broken cabinets; unjam claw machines | Open any cabinet's service panel to **rig** it (§3.5) |
| **Cabinet Key** | Empty a cabinet's coin box as a job and deliver it to the manager | Open any coin box or ticket hopper and **keep** the contents |

- Both are granted on `START_RUN`. They can't be lost or confiscated, because the arcade needs you working.
- Shakedowns still confiscate any carried job cash (§3.4) and anything skimmed this shift.

### 3.3 Job board
- **Where:** a new **Job Board** interaction at the manager booth, `[E] Job Board`, opens a safe-DOM modal.
- **Assignment:** each shift assigns **4 jobs**, seeded from the types below. All are assigned at once, and the player does them in any order. Jobs cost nothing.
- **Variety** *(user decision)*: job types and targets are re-randomised every shift.
  - Repair targets are drawn from all 42 cabinets, and a cabinet that was a repair target last shift is excluded this shift.
  - Spill spots, glasses positions and coin-box cabinets are re-drawn too.
  - No shift has more than 2 jobs of the same type.
- **Visibility:** the jobs appear in the Inventory, in a "Jobs" section, and as a compact HUD tracker, for example "Jobs 1/4". Each assigned target gets a small wrench marker in the world.

| Job | Action | Reward (tickets) |
|---|---|---|
| **Repair a broken cabinet** | Toolkit at the named `OUT OF ORDER` cabinet, then a 10-second wiring puzzle (connect 3 coloured wires to matching terminals) | 60 |
| **Collect a coin box** | Cabinet Key at the named cabinet, hold E 2 s to take its coin box contents into your carried "job cash", then deliver at the manager booth | 40 (+ the cash goes to the arcade, not you) |
| **Clean a spill** | Hold E 3 s on a spill decal (near the bar, restrooms or snack area) | 30 |
| **Unjam a claw machine** | Toolkit at the named claw machine, hold E 3 s | 40 |
| **Collect glasses** | Pick up 3 glowing glasses at Token Tap tables, return them to the bar | 35 |

- **All-jobs bonus:** completing all 4 jobs in a shift awards **+150 tickets** once, with a manager quip.
- **Repair-job targets** *(controller call)*: an assigned repair job's cabinet **starts the shift broken**, so every assigned job is always doable and the all-jobs bonus is always reachable.
- **Breakdowns:** in addition, cabinets break at random, about one every 2–3 minutes, seeded, with at most 3 broken at once. Broken cabinets:
  - show `OUT OF ORDER`
  - can't be played by anyone, and NPCs avoid them
  - are excluded from shakedown escorts
  - generate repair jobs only if that repair job is assigned; otherwise they stay broken until the shift ends
- **Job cash:** coin-box contents carried for a collection job count as carried job cash, shown in Inventory. Deliver it and you get the ticket reward. Pocket it by not delivering:
  - The amount moves into your cash at shift end, and the job fails.
  - The manager notices at shift end: no reward, no bonus, and a manager quip.
  - It is not a guard-level crime unless a witness saw you open a box that wasn't your job (§3.5).

### 3.4 Coin boxes and ticket hoppers (all 42 cabinets)
- **Coin box:**
  - Starts each shift with **$2.00**.
  - Gains **+$1.00 every time an NPC finishes a play session** on that cabinet. Player plays do not add.
  - Has no cap within a shift, and resets at shift start.
- **Ticket hopper:**
  - Starts each shift with **120 tickets** and does not refill.
  - The player may take at most **40%** of the starting amount per cabinet per shift, so you can never take all of it.
- Both live in the sim, per cabinet slot. Pure state, unit-testable.

### 3.5 Rigging: one suspicion rule
**An action is legitimate only if it is the assigned job action on the assigned job target. Everything else done with the Toolkit or Cabinet Key is tampering.**

- **Input and order of steps** *(controller call)*. This applies to job targets and tampering alike:
  1. **Tap E** on a cabinet plays it, as today.
  2. **Hold E for 0.6 s** opens the **panel menu**, using the same hold pattern as pickpocketing. Opening the menu is never witnessed.
  3. The panel menu is a small HUD list. The world stays live while it is open: guards and NPCs keep moving. The player picks an action with the interact key or a number key, or presses Esc to close.
  4. The chosen action then runs its own hold: 2–3 s for job actions, 3 s for tampering, or the 10 s wiring puzzle for repairs. **Witnesses are checked when that action completes.** At that point the action is known, so the suspicion rule can apply.
- **Tampering actions:** chosen from the panel menu, each a 3 s hold with a progress ring.
  - **Skim coin box (Key):** take the whole coin box into your cash.
  - **Pull tickets (Key):** take tickets up to the remaining 40% allowance.
  - **Boost payout (Toolkit + Override Card):** your next 3 paid runs on that cabinet pay +50% tickets.
  - **Wipe record (Toolkit + Override Card):** reset that cabinet's daily record to its house record, which sets up an easier shakedown.
- **Override Cards** *(the user approved Boost and Wipe and asked for a separate credential)*:
  - Boost and Wipe each consume **one Technician Override Card**. These are Inventory items, run-persistent and stackable.
  - Without a card, those two menu entries show disabled with "Needs an Override Card".
  - Skim and Pull need only the Key.
  - **Sources:**
    - **V3B:** completing all 4 jobs in a shift awards **1 Override Card**, in addition to the +150 tickets.
    - **V3C:** Dez sells them for **$10**, at most 1 per shift.
    - **V3D:** the manager's office desk drawer holds **1 per shift**.
  - Cards are not confiscated by shakedowns, because they look like staff property.
- **Choosing the action:** a small context menu, using the same pattern as the inventory modal. The panel opens after the hold.
- **Witness check:** at the moment the hold completes, using the existing rules:
  - customers: 110° cone, 8 m, LOS
  - guards: 110° cone, 16 m, LOS
  - stall occupants never witness
- **If witnessed:** the outfit is marked wanted, guards are alerted (`guards.alert(eye)`), the witness turns toward the player, and a toast reads "Someone saw you messing with that machine!" The tampering still succeeds, because you got the cash, but now you have to:
  - change disguise in a stall,
  - evade, or
  - hide in a stall until the shift ends.
- **Alibi:** while you're doing the assigned job on its target (repairing it or collecting its box), customers ignore you. Guards ignore it too. Tampering at your job's cabinet *after* finishing the job action counts as tampering.
- **Combined option:** the context menu for the assigned target offers the legitimate action first. When the job action and a tampering action happen in the same visit (for example, skimming the box you were sent to collect), witnesses judge it by the *tampering*.
  - Corollary: "collect the box but don't deliver it" (§3.3) is the low-risk skim. It is never witnessed, but it costs the job reward and the bonus.

### 3.6 HUD and feedback
- The cabinet prompt shows a coin-box hint only when the player holds the Key (always, since it's a starting item), as "[E] Open panel (Key/Toolkit)".
- The job-target prompt reads "[E] Repair (Job)".
- A rigged cabinet gets a faint sparkle visible only to the player, so they remember their boosts.

---

## 4. Interactions with existing systems
- **Disguises and witnesses:** they reuse V2's witness rules exactly. A wanted outfit from tampering flows into the V3A escort shakedown.
- **Shakedown:** confiscates this shift's skimmed cash and pulled tickets on top of the existing stolen-loot return, so it's tracked like pickpocket loot (`stolenCashCents` / `stolenTickets`). Undelivered job cash is also confiscated.
- **Records:** "Wipe record" interacts directly with the V3A escort target choice, which is the intended synergy.
- **NPCs:** NPC plays feed coin boxes, so busy cabinets are juicier. They are not more profitable by proximity, only by play count, which matches the user's direction.
- **TVs:** add a "Help Wanted" card listing open job count, and a "Technical difficulties" card for broken cabinets.
- **Keybinds:** every new prompt goes through `formatPrompt`.
- **V3D hook:** the job board will later add a "Restock the prize stockroom" job, which grants temporary stockroom access, and a "Reset the breaker" job.

## 5. Left to the builder
- The wiring puzzle's look, as long as it's simple, under 10 s for a competent player, and Esc-cancellable without losing the job.
- Spill and glasses spawn points (seeded from a fixed candidate list).
- Breakdown timing distribution within the stated bounds.
- Context-menu styling.

## 6. Verification
- Deterministic sim tests for:
  - job generation and rewards, and the bonus once
  - coin box growth from NPC sessions, the hopper 40% cap, and shift resets
  - the suspicion rule (job action vs tampering, witnessed vs not)
  - undelivered job cash at shift end
  - shakedown confiscation of skim
- World tests for breakdowns being unplayable and excluded from escorts.
- Browser smoke: a full job loop, a witnessed skim leading to pursuit, and repair-as-alibi.
