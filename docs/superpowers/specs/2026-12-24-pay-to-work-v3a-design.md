# Pay to Work — V3A Design: Crime-Loop Rebalance, Escorted Shakedowns & a Living Casino

**Date:** 2026-12-24
**Status:** Approved (2026-12-24)
**Baseline:** `main` at `15e948c` (V2 complete through V2C-3B Revisions)
**Series:** V3A (this) → V3B Jobs, Toolkit & Rigging → V3C Scavenging & the Fence → V3D Back of House

---

## 1. Intent

V2 shipped the three core loops: playing arcade machines for tickets, gambling for cash, and pickpocketing. Getting caught is handled by corrupt guards. Playtesting found the crime loop unbalanced:
- Pockets are too small, and the 10% base payout is not worth the risk.
- Once a guard locks on, escape is nearly impossible.
- The random-game shakedown feels disconnected from the arcade, and failing it wipes all your cash.
- The claw machine is too easy to read.
- The casino is empty of NPCs.

V3A fixes these and makes the world feel more alive. It also lays groundwork the later V3 slices build on: per-cabinet records, area-aware NPCs, and halved starting cash, which pushes players toward the new earning paths in V3B–V3D.

**Success:** a player can make a real profit pickpocketing, can outrun a guard to a restroom with good play, and treats a shakedown as a tense, fair walk to a machine rather than a coin flip.

**Anti-goals:**
- Guards that feel harmless.
- Pickpocketing so profitable that playing machines becomes pointless.
- An escort that can soft-lock the player.
- Guards breaking the one safe hiding spot. A **closed stall** with you inside stays guard-proof.

---

## 2. Approaches considered (series slicing)

- **A. Four slices, V3A–V3D (chosen; the user's preference).** Each slice is one design doc and one branch of about 7–9 tasks, playtestable on its own. The order follows the dependencies:
  - V3A rebalances the existing systems.
  - V3B adds the job and toolkit layer that V3D's access rules rely on.
  - V3C is self-contained.
  - V3D needs V3B's jobs and the guard work from V3A.
- **B. Two large slices** (V3A+C, then V3B+D). This means fewer merges but 15+ task branches, slower playtest feedback, and much wider final reviews. Rejected for manageability.

---

## 3. Requirements

### 3.1 Pickpocketing: richer pockets, area loot, 50/25 payout
- **Pocket size doubled:** cash pockets are 200–800¢ (were 100–400) and ticket pockets 80–300 (were 40–150). Validation bounds in `PICKPOCKET_RESOLVE` must move with them.
- **Loot type depends on where the NPC stands** when the attempt starts, decided by the zone the NPC is in:

  | Area | Loot |
  |---|---|
  | Arcade floor (lobby, main hall, corridors, prize area) | tickets |
  | Lucky Lounge casino | cash |
  | Restroom annexes (West and South) | 50/50 cash or tickets |
  | Token Tap bar and booths | 50/50 cash or tickets |

  The pocket is still rolled once per NPC per shift. The existing pocket cache is keyed by NPC and should also store the area roll, so walking an NPC into another zone cannot re-roll it. *(Controller call:)* the first time the minigame opens on an NPC, even if cancelled with Esc, locks both the loot type and the amount for the shift. Waiting for the NPC to walk into the casino does not change it.
- **Payout zones:** the centre zone pays **50%** and the surrounding success bands pay **25%**. Anything outside the success range ends the attempt as a bust, with the current consequences unchanged: outfit marked wanted, guards alerted, NPC turns, NPC consumed for the shift.
- **Sticky Fingers is repurposed** so the upgrade stays meaningful (controller call). Instead of raising percentages, it makes the bar easier:
  - L1 widens both success bands and the centre by 25% and slows the marker by 15%.
  - L2 widens them by 50% and slows the marker by 30%.
  - Upgrade shop text updates accordingly.
- **Distracted targets** get the existing wider zones and slower marker, stacked with Sticky Fingers. Distracted means playing a machine, or (new) seated gambling (§3.8).
- Loot still rounds down.

### 3.2 Claw machine: harder to read, grip decides the hold
- Remove the dotted aim line.
- **Wider swing:** the claw swings ±40 px, up from ±18 px, with a period of about 1.4 s (controller call; tune in playtest). The rail speed is unchanged.
- **Two-stage outcome:**
  1. **Catch.** On drop, the claw catches a capsule only if its centre is within that capsule's radius (32 px) of the nearest capsule. Otherwise it is an empty grab. This replaces today's positional probability roll.
  2. **Hold.** A separate **GRIP** meter (0–100%) runs on the HUD throughout. It locks when you drop. A caught capsule is held to the chute with probability = grip%. On failure, the capsule visibly slips during the lift, with no prize and no refund.
- **Grip behaviour:**
  - It fluctuates **much slower** than today's effective rate, with a full cycle of roughly 4–5 s and smooth, non-periodic noise so it can't be timed.
  - It spends most of its time low: shape it with a power curve, for example grip = 100·s^2.2 for a smooth signal s in [0,1].
  - Targets: about 50% of the time below 25%, and above 90% under 7% of the time.
- Entry cost (150 tickets), prizes and the plushie consolation are unchanged.

### 3.3 Two benches become arcade cabinets
- The two benches on the south side of the main hall, near the South restroom door, at (-5.5, 14.5) and (4.5, 14.5), are removed and replaced by two new cabinets, **`cabinet_40` and `cabinet_41`**, for 42 slots in total.
- **Slot assignment:** 20 games × 2 copies, plus two extra copies of two distinct games drawn per run. This uses the same seeded shuffle as today, so `machineSlotAssignment` length becomes 42. Every place that assumes 40 must be updated: sim count, world slot transforms, tests, live screens, NPC cabinet anchors and the nav graph.
- New cabinets get colliders, occluders, live screens and NPC anchors. Nav-graph edges must stay clear.

### 3.4 TVs that look like TVs
- **Problem:** today's TVs are flat boxes stuck to pillars at y=3.0, with no stand or arm, so they read as signs.
- **Redesign (controller call):**
  - **Model:** a modern flat-screen with a slim glossy-black bezel (about 0.04 m) and a slightly larger 16:9 screen (about 1.5 × 0.85 m). Add a thin rear housing with vent slots, a small logo badge and a power LED on the bottom bezel, and a subtle screen-glass sheen that stays readable.
  - **Placement and mounting:**
    - The six pillar TVs become **ceiling-hung, back-to-back pairs**: one drop pole, a yoke bracket and two screens facing opposite ways. They hang over open floor near their current pillars, tilted down about 8° toward eye level, as in sports bars and arcades.
    - The two wall TVs, at Token Tap and the lounge east wall, get a visible wall arm, project about 0.25 m from the wall, and keep the same tilt.
    - The total screen count may rise to 14 (6 pairs + 2); content cycling and the WANTED poster logic apply to every screen.
  - **Constraints carried over:** redraw a canvas only when its card key changes, render the portrait once per wanted change, and dispose everything correctly. The new screens must not block nav edges or cabinet sightlines.
- **Card additions:** a "Daily Challenge" card (§3.9) and a "Today's Records" card listing two or three cabinet records.

### 3.5 NPCs close stall doors behind them
- When an NPC finishes `using_stall`, it opens the door and walks out. Once it is about 1.2 m clear of the door plane, it closes the stall door, unlocked.
- The NPC skips closing if the player is inside that stall or within 0.9 m of the door centre (reuse `canCloseStall`).
- A closed, empty stall stays free for anyone.

### 3.6 Guards slightly slower
- Pursuit and investigation speed drops from 6.8 m/s to **6.0 m/s**. Patrol speed (1.8) and catch rules are unchanged.
- **Why:** a player sprinting at 7.6 m/s opens about 1.6 m/s while stamina lasts, and the gap closes slowly afterwards (walk 4.8), so a good route to a restroom is now winnable. Tune in playtest; the constant lives in one place.

### 3.7 Escorted high-score shakedown (replaces the random-game shakedown)

**Per-cabinet daily records**
- Every cabinet slot (all 42) keeps its own **record**: the best single-attempt score on that cabinet this shift.
  - *(Controller call)* Records, the shakedown comparison and the daily-challenge target all use the **raw game score (`baseTickets`)**, before Ticket Printer, events, Double Trouble or Liquid Luck multipliers. This keeps a free, unboosted shakedown run comparable with boosted paid runs.
  - The cabinet shows "TODAY'S BEST" in raw score.
- At shift start, each record resets to that game's **house record**, a modest per-game value that should match a decent but not great run. Add a `houseRecord` per MachineId in config; the builder sets each from the game's ticket range, roughly 45–55% of its "skilled run" target.
- **A record updates whenever anyone beats it:**
  - **The player:** any normal paid run, or a shakedown run.
  - **NPCs:** when an NPC finishes a machine session, the sim rolls a seeded session score from that game's distribution. If it beats the record, the record updates. Records therefore climb over the shift.
  - *(Controller call)* NPC session scores are **capped at the game's skilled-run target**, so NPCs alone never push a record past what a skilled player can reach. Only the player can set records above that cap.
- Records are visible:
  - on the cabinet's screen attract text or marquee ("TODAY'S BEST 74")
  - in the cabinet interact prompt
  - on the TV "Today's Records" card

**The escort**
1. **Catch:** a guard catches the player while the player's outfit is wanted. `SECURITY_SHAKEDOWN_BEGIN` runs as today and confiscates this shift's stolen loot. The player keeps control of movement.
2. **Target:** the guard picks the nearest playable cabinet by walking distance on the nav graph. Playable means not broken (V3B) and not the claw. If an NPC is on it, the NPC is shooed off immediately (it stands up and leaves).
3. **Walk:** the HUD shows "Walk to <Game Name> — Security is watching", plus a pointer arrow or world marker over the cabinet. The guard follows about 1.5 m behind the player.
   - **Fleeing:** if the player gets more than 6 m from the guard, or does not reach the cabinet within 30 s, it counts as fleeing and resolves as a **fail**.
   - Other interactions are blocked during the escort: no machines, no shop, no stalls, no inventory equipping.
4. **Play:** at the cabinet, E starts a free run. It costs $0, is not recorded as a paid play, and awards no tickets. The machine's current record is shown before the start.
5. **Resolve** with `SECURITY_SHAKEDOWN_RESOLVE`:
   - **Pass (strictly beats the record):** the guard still takes **10%** of current cash, rounded down to a whole cent. The record updates to the player's score. Toast: "Nice score, kid. Processing fee." The equipped outfit is cleared as wanted, and pursuit clears.
   - **Fail (doesn't beat it, forfeits with Esc, flees, or the shift ends mid-escort or mid-game):** the guard takes **50%** of current cash, rounded down. Tickets are untouched and the run continues. Toast: "Weak. Half your wallet, thanks." The outfit is cleared as wanted, and pursuit clears.
- **Teardown:** the escort tears down on timer expiry, `handleShiftEnded` and `handleRestartRun`, like every other stealth mode, and the guard returns to patrol.
- This replaces the V2C-3B rule "fail = cashCents 0". Update the sim, tests and the guard toasts.

### 3.8 NPCs gamble in the Lucky Lounge
- Customer NPCs may choose a **casino seat** as a destination, alongside cabinets, the bar and the restrooms:
  - blackjack ×2 (6 seats), roulette (6), baccarat (3), high-low dice (3), casino war (3), monte (3)
  - slots ×8, plinko ×2 (standing positions)
  - the money wheel and scratch kiosk are optional standing spots
- **Seating:** an NPC walks to a free seat, sits with the seated pose, plays a light idle animation for 20–60 s (seeded), then leaves.
- **Occupied seats:** a taken seat's prompt reads "Seat Taken" (not actionable), and the player cannot sit there. NPCs never take the player's seat, and the player cannot take an NPC's. Walk-up betting spots (roulette felt, dice felt) stay usable while NPCs sit.
- **Pickpocketing:** seated gamblers count as **distracted** (§3.1), and their pockets are cash because of the casino area rule.
- **Witnessing:** a seated NPC can still witness using the normal facing cone. Their facing is the seat's facing.
- **Headcount:** the customer count rises from 14 to **18** (controller call) so the arcade floor doesn't empty out, provided the frame rate holds in the browser smoke test. Otherwise stay at 14 and note it.
- NPC bets are cosmetic. They do not touch the sim economy.

### 3.9 Daily arcade challenge
- At each shift start, the sim picks one MachineId (seeded, never the same game two shifts in a row) and sets a **target score** of about 1.5× that game's house record, rounded to 5.
- The first player run on *any* cabinet of that game that reaches the target awards a **one-time 200 tickets** and a celebratory toast. The award is once per shift and counts toward the quota.
- The challenge is shown in three places:
  - a TV "Daily Challenge" card
  - a star badge on that game's cabinet marquees
  - one line in the shift-start manager quip
- Shakedown runs never count toward the challenge.

### 3.10 Guards open doors (except stall doors)
*(User decision, replaces the V2C-3B ruling that guards never open doors.)*
- **What guards can open:** any door in the arcade, including the restroom entrance doors and, from V3D, staff doors. They **can never open a stall door**.
  - The player hiding in a stall with the door shut is therefore safe from guards. Closed stall doors also block line of sight.
  - An open stall gives no protection: guards can see in and catch you.
- **Nav:**
  - Guards get the restroom common-area nodes: the entry plus the sink and aisle nodes in both annexes. They do not get stall-interior nodes.
  - The guard graph still excludes stall interiors, and in V3D it gains staff-wing nodes.
  - Customer-only restroom behaviour from V2C-3B Revisions (stall visits) is unchanged.
- **Opening a door:**
  - When a guard's next path step crosses a closed openable door, it stops about 0.4 s, opens the door with the normal door animation and collider toggle, and walks through.
  - The door then auto-closes once no guard, customer or player is within the swing radius. Reuse the restroom door traffic rule, extended so guards can *open* as well as hold.
- **Pursuit and investigation:**
  - A guard can now follow you into a restroom.
  - If your last known position is inside a closed stall, the guard goes to the stall door, searches for its normal 3 s, and resumes patrol. It never forces the stall.
- **Tests:**
  - Guards path through closed restroom doors.
  - Guards never toggle a stall door.
  - A closed occupied stall is never entered or seen into.
  - Door auto-close never re-enables a collider on any agent.

### 3.11 Starting cash halved
- Each shift's base budget is halved: the table becomes $5.00, $5.00, $5.50, $5.50, $6.00, $6.00, $6.50, $6.50, $7.00, $7.50. The per-shift increment past the table drops from +$1.00 to +$0.50.
- Quotas, Deep Pockets (+$2.00/level) and Piggy Bank carryover are unchanged (controller call). Their relative value rises, which is intended.

---

## 4. Interactions with existing systems
- **Keybinds:** every new prompt goes through `formatPrompt`, including "Seat Taken", "Walk to…", the cabinet record line and the challenge.
- **Witness rules:** unchanged. Seated gamblers witness normally.
- **TVs:** the WANTED poster still pre-empts all cards. During an escort, all screens show the WANTED poster with the subline "BEING ESCORTED".
- **Guards:** escort mode is a new guard state alongside patrol, pursue and investigate. Only the catching guard escorts, and the other guards keep patrolling. Guards open doors per §3.10, and the escort walk may pass through doors.
- **The loan shark, quota, report and fired screens:** unchanged, but halved cash makes the loan shark more relevant, which is intended.
- **Pure sim boundary:** records, house records, the challenge, area loot and shakedown math live in `src/sim`. Seat occupancy and escort movement live in `src/world`.

## 5. Left to the builder
- Exact house-record values per game, the NPC session-score distributions and the challenge rounding.
- Exact TV pair positions near each pillar, and the drop-pole height.
- The grip noise function, as long as the distribution targets in §3.2 hold (test them with a seeded sampler).
- How the escort pointer is drawn (HUD arrow or world marker).
- Whether the money wheel and scratch kiosk get NPC standing spots.

## 6. Verification
- `npm test`, `npx tsc --noEmit`, `npm run build`.
- Deterministic tests for: pocket ranges and area loot; the 50/25 zones with Sticky Fingers widening; the grip distribution and hold roll; 42-slot assignment; record reset and update (player and NPC); escort pass, fail, flee and timeout with the 10%/50% math; seat occupancy blocking the player; challenge award once; the halved budget table.
- Browser smoke: a TV pair visible; an escort walk-through; an NPC seated at blackjack showing "Seat Taken"; an NPC closing a stall door.
