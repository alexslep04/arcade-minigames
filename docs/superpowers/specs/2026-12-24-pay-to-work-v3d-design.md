# Pay to Work — V3D Design: Back of House

**Date:** 2026-12-24
**Status:** Superseded (2026-12-25) by [V4](2026-12-25-pay-to-work-v4-design.md). Not built on its own; V4 merges it with the 2026-12-25 change list.
**Depends on:** V3A (guards, records, escort), V3B (job board, Toolkit, longer shifts), V3C (fence for selling guard items).
**Series:** V3A → V3B → V3C → **V3D (this)**
**Revised by V3B2** ([design](2026-12-24-pay-to-work-v3b2-design.md)): V3B2 adds an open maintenance closet annex near the manager booth. Put the STAFF ONLY door on the same exterior wall, beside the closet; the closet stays open with no keycard. The Toolkit is no longer a starting item; it lives in the closet. Disguises change with a key anywhere in a restroom, including the new casino restroom. Series: V3A → V3B → V3B2 → V3C → V3D.
**Revised by V3C** ([design](2026-12-24-pay-to-work-v3c-design.md), §3.6):
- The closet now has a door, and an employee room with the player's locker sits just West of it. Both need no keycard and are not part of the staff wing. The `STAFF ONLY` door goes further West on the same wall (x < -15).
- The security office stays a separate room. Its evidence locker is not the player's locker.
- Jobs pay cash: restock $0.50 and reset the breaker $0.50. These replace the ticket amounts below.
- Players hold one job item at a time, so the two stockroom boxes are carried one by one.
- There are 3 guards in shifts 1-4 and 4 from shift 5.
- The camera monitors are scenery. Working cameras are a [future idea](pay-to-work-future.md).

**Revised by V3C2** ([design](2026-12-25-pay-to-work-v3c2-design.md)):
- The security room is built in V3C2, behind the lobby's east wall, with live cameras, monitors and the Skimmer. V3D's staff wing no longer needs a security office; its evidence locker idea needs a new home or is dropped.
- As built: the room fills x 13–17 from the North wall to z = -15. Its locked, self-closing `SECURITY` door is in the lobby's east wall at z ≈ -17.5, where the east pillar and its TV pair stood. The closet no longer holds the Skimmer.
- Guards carry security room keys and can be pickpocketed (V3C2 §3.3). Other V3D keycards build on that.
- Carrying contraband has next-shift penalties (V3C2 §3.4). The coin box job is gone.

---

## 1. Intent

The staff-only side of the arcade becomes a high-risk, high-reward layer that ties all four loops together:
- Jobs give you a reason, or an excuse, to be back there.
- Guards carry the keys.
- The rooms hold the biggest payouts in the game, plus one tool that changes the whole floor: **killing the lights**.

**Success:**
- A back-of-house score feels like a planned job: get access, pick the moment, get in, get out, change clothes.
- The blackout creates a short, exciting window for crime across the arcade.

**Anti-goals:**
- A heist so safe it's done every shift.
- Doors that soft-lock the player.
- Locking guards out. Since V3A, guards open every door except stall doors (user decision). Staff doors, the staff corridor and the new casino restroom are all guard-accessible.

---

## 2. Approaches considered

- **A. A staff wing annex with four rooms behind keycard doors, guard pickpocketing as the main key source, and V3B jobs as temporary passes (chosen).** It reuses the proven restroom-annex construction (exterior annex, flush doorway, floor collider extension) and the existing door, witness and guard systems.
- **B. Rooms carved out of the existing hall.** Would mean moving cabinets and re-routing nav, a large risky refactor of a dense layout. Rejected.
- **C. Abstract "heist" menus without physical rooms.** Loses the sneaking the user asked for. Rejected.

---

## 3. Requirements

### 3.1 The staff wing
- **Location:** an exterior annex off the North exterior wall behind the lobby, entered through one flush **`STAFF ONLY`** door. This is the controller's call; the builder confirms there is space and nav clearance, and may choose the East wall instead if the North is blocked.
- **Construction:** same as the restroom annexes. The floor collider extends under it, walls and partitions are occluders, and the annex has its own lighting.
- **Rooms** off a short corridor, each behind its own interactive door:

| Room | Contents | Payoff |
|---|---|---|
| **Security office** | Camera monitors, guard lockers, **evidence locker** | Recover everything confiscated from you *this shift*: escort shakedown cuts (10%/50%/all) and confiscated stolen loot, skims and wallets. *(Controller call)* Recovered cash and tickets are **clean**, and tickets count toward the quota. The **guard-pickpocket wipe is not recoverable**; it stays final. The sim keeps a per-shift confiscation ledger for this. Opens with a security keycard. |
| **Manager's office** | Desk, **safe** | Safe-crack minigame: 3-number dial timing. Pays **$15–$40** cash, once per shift. |
| **Prize stockroom** | Prize crates, disguise crate | Take **150 tickets** *or* one random locked disguise, once per shift. |
| **Electrical room** | Breaker panel | **Blackout** (§3.4). |

The **manager's office desk drawer** also holds **1 Technician Override Card per shift** (see V3B), taken with a 2 s hold. It is witnessable like any theft.

### 3.2 Access
- **Doors:** the `STAFF ONLY` door and each room door need the right key.
  - The **security keycard** opens every staff door.
  - A **job pass** opens only the room its job needs.
- **Where keys come from:**
  - **Pickpocketing a guard** (§3.3): security keycard (40%), cash $3–$12 (40%), or a guard radio (20%, sellable to Dez for $8). Keycards last the current shift only.
  - **V3B job additions:**
    - "Restock the prize stockroom": carry 2 boxes from the stockroom to the prize counter. This grants a stockroom pass while the job is active.
    - "Reset the breaker": appears automatically after any blackout and grants an electrical-room pass.
    - *(Controller call)* "Restock" joins V3B's random pool of 4. "Reset the breaker" is an **extra** job: it pays 40 tickets and does not count toward the 4 or the all-jobs bonus. The player who caused the blackout may take it, which is deliberate, because everyone here is corrupt. Restock pays 50 tickets.
    - Both are legitimate inside their room. Taking the stockroom payoff while on the restock job counts as tampering and is witnessed by the normal rules.
- **Locked doors:** without a key, the prompt reads "Staff only — keycard required".
- **Job passes** *(controller call)* cover the `STAFF ONLY` door, the corridor and their target room. Holding a keycard is not permission: a keycard holder seen by a guard is still trespassing.

### 3.3 Pickpocketing guards
- **Eligibility:** guards become valid targets under the same behind-the-target rule (dot > 0.2) and hold-E 0.4 s, but only while patrolling. Never during pursuit, investigation or escort.
- **A harder minigame:** success zones are 50% narrower and the marker is 40% faster than a normal target. Sticky Fingers still helps.
- **Success:** one roll on the guard loot table (§3.2), once per guard per shift.
- **Miss (caught by the guard):** the player **loses all cash and all tickets** immediately. That is the user's rule, and it's harsh by design: the quota is likely failed. The outfit is marked wanted and the guard goes straight to escort. There is no escort minigame for this: the penalty already applied, so the guard just walks you off and releases you.
- **Witnessed success:** a customer seeing a successful guard lift marks the outfit wanted and alerts, like any theft.

### 3.4 Blackout
- **Trigger:** at the electrical room breaker, hold E 3 s (witnessable, like tampering). It cuts the main lights for **45 s**, at most once per shift.
- **Effect:**
  - The scene drops to dim red emergency lighting. Cabinet screens and TVs stay lit.
  - Customer witness range drops from 8 to **3 m**, and guard sight range from 16 to **6 m**. Pickpocket and tampering witness checks use these values.
  - TVs show "TECHNICAL DIFFICULTIES" and the "Reset the breaker" job appears.
  - Guards switch to investigating the electrical room.
- **Ending:** the lights come back when the timer ends or when someone (a player doing the job) resets the breaker early.

### 3.5 Being caught back there
- **Trespassing:** a guard with LOS to the player inside any staff room or corridor, without a matching job pass, counts as trespassing. The outfit is marked wanted, an **alarm** sounds, and **all** guards pursue.
- **Shakedown after an alarm:** the shakedown fail penalty rises to **all cash** (pass stays 10%). *(Controller call)* An alarm behaves like a louder wanted state. Changing into a clean disguise unseen clears the pursuit and the alarm, the same as today's wanted rule. Otherwise the alarm clears at resolution or shift end.
- Customers never enter the staff wing.

### 3.6 Third restroom: casino restroom
*(User request.)*
- **Location:** a third restroom annex opening off the Lucky Lounge. The builder picks the exact spot that fits: an exterior annex off the lounge's east or north side, or a walled corner inside the lounge.
- **Layout:** a `RESTROOM` doorway, a sink vanity, and **3 stalls** with ids `casino_stall_door_0..2`. Built like the existing annexes: floor collider coverage, walls and stall partitions as occluders, and its own lighting.
- **Integrates with everything that already covers the West and South restrooms:**
  - `getPlayerStallState` returns restroom `'casino'`.
  - Stall locks and NPC stall visits apply, using customer restroom nodes.
  - Guard common-area nodes, but no stall interiors (V3A §3.10).
  - Area loot: the restroom rule, 50/50 cash or tickets.
  - Disguise changes and the stall hint.
  - Scavenging candidate spots (V3C).
  - Spill job spots (V3B).

### 3.7 Guards and nav
- **Patrol:** guards get staff-wing patrol nodes, and one guard visits the wing on its rounds.
- **Door traffic:** guards open staff doors with their own keycards, using the V3A §3.10 door-opening behaviour. During an alarm or pursuit they follow you through any door. The only exception is stall doors.
- **Customers:** customer nav never includes staff nodes.

---

## 4. Interactions with existing systems
- **Shakedown:** the evidence locker can undo this shift's shakedown losses, which makes a catch recoverable at a price. A trespass alarm escalates the shakedown.
- **Fence (V3C):** buys guard radios. Optional hook: Dez sells a "timer fuse" that delays the blackout 20 s so you can be elsewhere when it hits. Left out unless the user wants it.
- **Jobs (V3B):** restock and breaker jobs grant scoped passes, and taking loot on a pass is tampering.
- **Disguises and witnesses:** everything back here uses the same witness rules, adjusted for blackout ranges.
- **TVs:** WANTED and ALARM states pre-empt cards. Alarm shows "INTRUDER ALERT".
- **Keybinds:** all prompts go through `formatPrompt`.

## 5. Left to the builder
- The exact annex footprint and room layout within the location rule.
- The safe-crack minigame look, provided it's simple, about 10 s, and Esc-cancellable with no reward.
- Emergency lighting implementation and performance, as long as it toggles cleanly and is reversible.
- Guard patrol routes through the wing.

## 6. Verification
- Deterministic sim tests for:
  - guard loot rolls and once-per-guard
  - the guard-pickpocket miss wiping cash and tickets
  - evidence-locker recovery equal to this shift's confiscations
  - safe and stockroom once-per-shift
  - the alarm escalating the shakedown penalty
- World tests for:
  - door access by key or pass
  - guards opening staff and restroom doors but never stall doors
  - staff nodes absent from the customer graph
  - blackout witness ranges
- Browser smoke: lift a keycard, enter the security office, recover loot, then trigger a blackout and watch the emergency lighting.
