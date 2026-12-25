# Pay to Work — V3C2 Design: Security Room, Cameras & Fixes

**Date:** 2026-12-25
**Status:** Approved (2026-12-25): the user's change list and their answers to four questions. Lines marked *(controller call)* are decisions the user has not reviewed.
**Depends on:** V3C (lockers, pockets, Dez, scavenging). The branch `2026-12-25-pay-to-work-v3c2` is stacked on `2026-12-24-pay-to-work-v3c` (a84a606).
**Series:** V3A → V3B → V3B2 → V3C → **V3C2 (this)** → V3D Back of House. V3C2 takes over V3D's security office, guard-key pickpocketing and the camera idea from [pay-to-work-future.md](pay-to-work-future.md).

---

## 1. Intent

The user played V3C and wants:
- **Theft that is harder and riskier.** The Skimmer moves behind a locked door that only a guard's key opens. Cameras watch the floor while a guard sits at the monitors.
- **Consequences that carry into the next shift.** Being caught with contraband, or ending a shift holding the Skimmer, halves the next shift's starting cash and puts a guard on your tail.
- **Pickpocketing that can be repeated,** within limits.
- **Disguises as items:** one on you, the rest in your locker.
- **Cleanup:** a separate Lost and Found, the coin job removed, honest machine charging, plain out-of-order screens, missing sounds, and four payout changes.

**Anti-goals:**
- A security room so easy to enter that the Skimmer is free again.
- Cameras that catch the player with no visible warning. The red light must be readable from where the player stands.
- A tail guard who makes the next shift unplayable for an honest player: he only acts on crimes.
- A frame-rate drop below 55 fps from the camera feeds.

---

## 2. Approaches considered

- **Security room location.** A: the unused 4 m gap between the lobby's east wall (x = 13) and the casino's west wall (x = 17), north of the East Corridor, entered from the lobby where the east pillar and TV pair stand *(chosen: it is the spot the user marked)*. B: V3D's North staff-wing annex. Rejected: the user marked a place.
- **Monitors.** A: live render-to-texture feeds at low resolution, refreshed in turn and only while the monitors can be seen *(chosen: the user asked for real feeds)*. B: static pictures. Rejected: not what was asked.
- **The Skimmer as an item.** A: it stays the hand item it is today, but leaves the job-tool rules: no return spot charge, kept across shifts in the locker *(chosen)*. B: a pocket item. Rejected: the one-item rule and the locker's tool slot already handle it.

---

## 3. Requirements

### 3.1 Security room
- **Where:** an enclosed room in x ∈ [13, 17], z from the lobby's north wall to about z = -15, with its own light. The door is on the lobby's east wall (x = 13) where the lobby's east pillar (11.2, -17.5) stands. Remove that pillar and the `tv_pair_lobby_east` ceiling TV pair; move or drop the TV card it showed so the rotation stays valid.
- **Door:** a hinged door like the closet's, labelled `SECURITY`. It is locked: the player opens it only with a valid security room key (`[E] Open Security Door`, or `Security Door — Locked (needs a key)`). Guards open it freely. It **closes by itself** a few seconds after it opens and nobody is in the doorway *(controller call: otherwise a guard leaves it open)*.
- **Contents:** a wall of monitors, a desk and chair, and a shelf holding the **Skimmer** (`[E] Take Skimmer`). The Skimmer's closet spot is removed.
- **Trespass:** a guard who sees the player inside the room treats it as a crime, exactly like seeing a theft *(controller call)*.
- **Guards use it:** guards frequently walk into the room and sit at the desk for a while. Aim for a guard being inside roughly half of each shift, in visits of 30–60 s, one guard at a time. The nav graph gains nodes for the doorway and desk, and every edge stays walkable.

### 3.2 Cameras
- About 8 wall- or ceiling-mounted cameras covering the main public areas: lobby, central hall, West Wing, snack lounge, Token Tap floor and casino. None in restrooms, the closet, the employee room or the security room. Dez's booth is not covered *(controller call)*.
- **Live while a guard is in the security room.** Then every camera's lamp flashes red; otherwise it is dark. The HUD shows nothing extra: the lamps are the signal.
- **While live, a camera sees like a guard** (user's choice): anything a guard seeing the player would trigger (theft, tampering, skimming, pickpocketing, emptying a wallet, a failed lift, trespass) the camera triggers too. The outfit is marked WANTED at once and the nearest guard pursues. Use each camera's view cone and line of sight with the same occluders as guards. Everywhere the code asks whether a guard sees the player, it also asks the live cameras, including Dez's refusal.
- **Monitors:** one feed per camera on the security room wall, at about 256×144, rendered in turn (one feed per frame at most), and only while the player is in or at the doorway of the security room. Dispose every render target. The lamp state is drawn on each feed.

### 3.3 The security room key
- **Source:** pickpocketing a guard. Guards become pickpocket targets with the same rules as customers (approach from behind, line of sight). Each guard carries **one key per shift**.
- **Minigame:** a single very small success zone, about one quarter the width of the customer centre zone, and no partial zone. The Sticky Fingers upgrade (`sticky_fingers`) still widens it in proportion.
- **A failed lift on a guard:** he notices, and the player is caught on the spot (shakedown) *(controller call)*.
- **Validity:** a key opens the door only during the shift it was lifted in. After that it is **expired** but kept: it can be stored in the locker or sold to Dez, valid or expired.
- **Dez buys keys:** valid $2.00, expired $1.00 *(controller call for "a small amount")*. Dez still does not buy the Skimmer.
- Keys live in the player's pockets (`pockets.securityKeys: { shift: number }[]`), not in the hand, so a key and a hand item can be carried together.

### 3.4 Contraband, confiscation and next-shift penalties
"Contraband" is the Skimmer (in hand) and any security room key (in pockets, valid or expired). Items in the locker are never contraband.
- **Caught while carrying contraband** (any shakedown; being seen without a shakedown does not count, which matches "yours until you get caught") *(controller call)*: the shakedown takes the Skimmer (it returns to the security room shelf) and all keys. **Next shift**, the penalty applies (below).
- **The shift ends while the Skimmer is in hand:** it is confiscated (back to the shelf) and **next shift** the penalty applies (user's answer).
- **The shift ends while a key is in pockets:** it is confiscated. No penalty for this alone (user's answer names the penalty for the Skimmer and for being caught).
- **The penalty, for one shift:**
  - Starting cash is halved: `floor((carried + budget) / 2)`, then the usual per-tool deductions, never below $0 *(controller call on the order)*.
  - **A guard tails the player for the whole shift.** He is an extra guard, added for that shift *(controller call: the patrol stays as it was)*. He keeps 3–6 m behind the player, follows through every door a guard can open, and waits outside restroom stalls. He sees like any guard. He never catches an honest player.
  - Penalties do not stack: one penalty shift however many reasons.
- **Shown to the player:** the shakedown toast and the shift report name what was taken and the penalty to come. During the penalty shift the HUD objective line says `A guard is tailing you this shift`.
- The Skimmer is no longer charged $1.00 when not returned, and no longer returns to a spot at shift end except through confiscation. The other tools keep their V3C rules.

### 3.5 Pickpocketing customers repeatedly
- The same customer can be pickpocketed again and again.
- Each customer has a **purse** each shift: an amount of cash and an amount of tickets, inside today's `POCKET_BOUNDS`, seeded and drawn after every existing roll. Which pocket a lift takes from follows today's area rule (arcade floor tickets, casino cash, elsewhere a seeded coin flip fixed for that customer); if that pocket is empty the lift takes from the other *(controller call)*. Each lift takes its percent of that pocket's starting amount, capped at what is left. When both are empty the customer is no longer a target, and aiming at one shows `Their pockets are empty` *(controller call)*.
- Witness, WANTED and failure rules stay as they are.

### 3.6 Disguises: one on you, the rest in the locker
- The player has the uniform plus **at most one disguise** on them, worn or not (user's answer). Any others are in the locker.
- A new disguise from the claw or from Dez goes on you. If you already carry one:
  - The claw refuses to start: `You're already carrying a disguise. Store it in your locker first.` No tickets are taken.
  - Dez's disguise rows are disabled with the same reason *(controller call)*.
- **Locker:** store the carried disguise (only while wearing the uniform: `Change into your uniform first`), or take one out (only with none carried).
- **Restroom change:** between the uniform and the carried disguise. The Inventory's Disguises section lists the uniform and the carried one, plus `N more in your locker`.
- WANTED flags stay per outfit, as now.

### 3.7 Locker additions
- The locker also stores security room keys and disguises, any number of each. The tool slot holds one tool, the Skimmer included. A stored Skimmer stays across shifts; other stored tools keep their V3C rule (back to their spot at shift end, $1.00 each).
- The locker window lists keys as `Security Room Key (valid)` / `(expired)` and disguises by name.

### 3.8 Jobs and layout
- **Remove the coin box job** (`collect_coins`): from the generator, the Job Board, the TV cards and the HUD. With it go the coin bag, `[E] Hand In Coins` and the `Hand the coins to the manager first` rules. The Cabinet Key still opens panels and pulls hoppers. Keep the seeded job rolls for the other job types valid; it is fine if the job list for a given seed changes.
- **Remove the lobby bench** at (-10.5, -21.8) between the employee room and closet doors. Move hiding spot 0 off it (new `where` text).
- **Lost and Found:** the kiosk beside the manager (prize terminal at -11.6, -14.6) is today both the Prize Counter and the Lost & Found. Split them:
  - At that spot, a **Lost and Found bin** (a new low bin model) with a `LOST AND FOUND` sign on the divider behind it. During a shift: `[E] Lost & Found — Return Wallet (+100 Tickets)`; otherwise `Lost & Found — Open during your shift`.
  - The **Prize Counter** kiosk moves to Prize Claw #2's spot (claw_machine_1, -13.6, -13.8), facing the lobby. Before a shift it opens Team Upgrades; during a shift: `Prize Counter — Upgrades open before your shift`.
  - Prize Claw #2 moves to a free wall in a public area, clear of nav edges and doorways (builder's choice, named in the report).
  - Every text that says "Prize Counter" for wallets changes to "Lost & Found" (Inventory hint, find toast, TV card).

### 3.9 Arcade machines
- **No charge before a game starts.** Opening a cabinet game and leaving with Esc before its start (the `PRESS SPACE TO START` screen) costs nothing, counts as no play, uses no Double Trouble play and no free play, and leaves records alone. Every cabinet game with a start screen follows this; list any without one.
- **Out of order:** a broken cabinet's screen shows only a static `OUT OF ORDER` card, with no idle or attract animation behind it and no floating sign over a live screen. It returns to its normal screen when repaired. The four decorative out-of-order cabinets match.

### 3.10 Sound effects
- Review every cabinet game, the casino games and the minigames. Each should have sound for its main moments: start, scoring or a hit, a miss or damage, and game over or win. Add what is missing using the existing `sfx.ts` style (synthesised Web Audio, no audio files). List per game what was added.

### 3.11 Payouts (user's numbers, base tickets before multipliers)
- **Reaction Rush:** triple: hit 10 → 30, perfect bonus 5 → 15. Update the on-screen text.
- **Air Hockey:** 100 tickets per goal (was 22). Shutout bonus unchanged.
- **Whack-a-Mole:** at most 15 tickets per successful strike, streak bonus included.
- **Stack Attack:** every payout halved (per floor 8 → 4, perfect bonus 12 → 6, and any others), rounded down.

---

## 4. Interactions with existing systems
- **Guards:** keep V3A–V3C behaviour, plus security-room visits, the tail guard, and being pickpocket targets. Guards in the security room still react to what they see in the room.
- **Shakedown:** also takes the Skimmer and keys, and records the penalty.
- **Dez:** buys keys; refuses when a live camera sees the player, as with a guard.
- **Wardrobe and claw:** see §3.6.
- **Next shift:** confiscated Skimmer back on its shelf; guards carry fresh keys; purses re-rolled.
- **V3D:** its security office, guard-key pickpocketing and monitors are replaced by this slice; V3D's design gets a "Revised by V3C2" note.

## 5. Left to the builder
- Exact room size, furniture, monitor layout, camera positions and the lamp look.
- The guard visit schedule within §3.1's aim.
- The new Lost and Found bin and Prize Claw #2's new spot.
- Sound designs.

## 6. Verification
- Deterministic tests: key validity and expiry, Dez key prices, contraband confiscation at shift end and on a shakedown, penalty halving and non-stacking, purses and empty customers, the guard minigame zone, disguise carry limits, claw and Dez refusals, the locker's new items, removal of the coin job, no charge before start, the four payouts.
- World tests: the room's colliders and nav, the door locked for the player and open for guards, camera sight through occluders, every nav edge walkable, Lost and Found and Prize Counter reachable.
- Browser smoke: only with the user's go-ahead, through `.superpowers/sdd/run-browser-test.ps1`. The user runs the final browser pass themselves.
- fps at least 55 with the feeds rendering. Builders keep the feed limits in §3.2 (size, one feed per frame, only near the room) and test them by unit; the frame rate itself is checked in a browser run only with the user's go-ahead, or in the user's own pass *(controller call)*.
