# Pay to Work — V2C-3 Design Document (Packed Lucky Lounge, Fixes, 2nd Restroom, Claw Machines, Pickpocketing, Corrupt Security & Disguises)

**Date:** 2026-12-23  
**Status:** Approved (Approach A: V2C-3A → V2C-3B)  
**Working Title:** *Pay to Work*  
**Baseline:** `main` at `845e811` (V2C-1 + V2C-2 + V2C-2 Revisions: 62m × 46m mega-arcade, 20 arcade games × 2 cabinets = 40 playable slots, 5-stall exterior West Restroom annex, 4-sided Manager booth, halved mouse sensitivity, 14 roaming NPCs, 331/331 tests passing).

---

## 1. Intent & Delivery Approach

V2C-3 completes the solo core gameplay loop before online multiplayer (V2B) by combining high-priority playtest fixes, a denser and more exciting Lucky Lounge casino wing, and the signature high-risk corporate-satire stealth loop (Ticket-cost Claw Machines, Pickpocketing, Corrupt Security Guards, and Restroom Disguises across two exterior restrooms).

### Approaches Considered
- **Approach A (Chosen): One V2C-3 Design Doc, Two Clean Shippable Sub-Milestones (`V2C-3A` → `V2C-3B`)**
  - **V2C-3A:** Bug fixes (Air Hockey corner-trap AI, unobstructed High-Low Dice table), 3-sided Bartender & Manager counters, 2nd exterior Restroom annex (South Lounge), and compact, packed Lucky Lounge with **5 new fast-paced gambling games** (Big Money Wheel, Casino War, Neon Plinko, Three-Card Monte, Lucky Scratch-Off Kiosk), **8 Lucky Slots**, and **2× Blackjack**.
  - **V2C-3B:** Ticket-cost **Claw Machines** (winning run-persistent disguises/accessories), hold-`E` **Pickpocketing** timing-bar minigame (+ percentage upgrades), patrolling/pursuing **Corrupt Security Guards** (unlimited sprint on direct LOS, last-known investigation, shakedown score-threshold minigame: pass = walk free, fail = lose all remaining cash), and private unwitnessed **Restroom Stall Disguises** in both West and South Restrooms.
  - *Why Approach A:* Keeps each branch ~6–7 focused tasks for thorough per-task and whole-branch reviews, lets the user playtest the packed Lucky Lounge and fixes immediately, and lets V2C-3B build cleanly on top of both exterior restrooms.
- **Approach B (Rejected): Single Combined V2C-3 Branch**
  - Combines ~13 tasks into one large branch with delayed playtesting and a much wider final review surface.

---

## 2. V2C-3A Requirements — Fixes, Counters, 2nd Restroom & Packed Lucky Lounge

### 2.1 Air Hockey AI Corner-Trap Fix *(Confirmed)*
- **Problem:** When the puck wedges in a top corner in `src/minigames/airHockey.ts`, the AI mallet presses directly into the puck against the corner walls, trapping it indefinitely.
- **Solution:**
  1. **Corner Backoff AI:** When the puck is inside a top corner pocket (`y < RINK_MARGIN + 70` and `x < RINK_MARGIN + 70` or `x > BOARD_WIDTH - RINK_MARGIN - 70`) and moving slowly (`speed < 90`), the AI smoothly retreats toward its defensive center-goal home instead of pinning the puck against the wall.
  2. **Stall-Breaker Impulse:** Track `puckStallTimer` whenever the puck's speed stays `< 35 px/s` while `serveTimer === 0`. After `1.2s` of stall, apply a crisp center-directed pop impulse (`~260 px/s` toward board center with slight random angle) + spark burst so gameplay can never stall.

### 2.2 High-Low Dice Table Layout Fix *(Confirmed)*
- **Problem:** In `src/world/diceTable3d.ts`, the raised dice pit container sits in front of / obscures the `UNDER 7 (1:1)`, `EXACT 7 (4:1)`, and `OVER 7 (1:1)` betting zones from the seated camera.
- **Solution:**
  - Shift the recessed/low-rimmed dice pit cleanly to the **back half** of the table (`z ≈ -0.22`, lower bevelled rim `0.06m` high instead of `0.12m`).
  - Place the three high-contrast gold-bordered betting zones (`UNDER 7 (1:1)`, `EXACT 7 (4:1)`, `OVER 7 (1:1)`) cleanly across the **front half** of the felt (`z ≈ +0.28`), adjusting seated camera `lookAt` slightly so both the tumbling 3D dice pit and all three betting zones are 100% unobstructed and readable from all 3 seats (`dice_seat_0..2`).

### 2.3 Bartender & Manager Counters *(Confirmed)*
- **Manager Booth (`src/world/scene.ts`):** Remove the 4th (South) counter section behind the Manager since the Lobby/Main Hall divider wall (`z = -13.28`) already encloses his back. Keep the North front counter, West side counter, and East side counter enclosing him cleanly on 3 sides against the wall (with Prize Counter immediately adjacent).
- **Bartender Counter (`src/world/scene.ts`):** Enclose the Bartender on **3 sides** against the West back-bar wall by adding North (left) and South (right) counter wing returns (`x ∈ [-30.8, counterX]`) with matching wooden counter meshes, colliders, and occluders — preserving the `>= 1.2m` clear center barstool walk-up gap and `< 2.2m` bartender reachability.

### 2.4 Second Exterior Restroom Annex (South Lounge) *(Confirmed)*
- Add a **second completely separate exterior restroom annex** strictly outside the **South exterior wall** (`z = +23.0`), accessed via a single flush `RESTROOM` doorway cutout along the South Arcade Lounge exterior wall (e.g., `x ∈ [-1.9, -0.1]`, annex `x ∈ [-6.5, 4.5], z ∈ [23.0, 29.5]`, `11.0m × 6.5m = 71.5 m²` matching the compact West Restroom annex!).
- Players cannot walk around its exterior from inside the arcade.
- Extend the `y = -0.05` Rapier floor collider to cover both the West annex (`x ∈ [-39, 32]`) and the South annex (`z ∈ [-24, 30.5]`).
- Inside the South Restroom annex: tiled floor/walls, `y = 3.8` ceiling, warm lighting, 3-sink vanity + mirror, and **5 interactive walk-in stalls** (`south_stall_door_0..4`) plus entrance door (`south_restroom_door`), giving players two strategic restroom locations across the mega-arcade for V2C-3B's disguise mechanics!

### 2.5 Compact, Packed Lucky Lounge & 5 New Fast-Paced Gambling Games *(Confirmed)*
- **Tighter Room Footprint:** Trim the Lucky Lounge from `14m × 46m` (`x ∈ [17, 31], z ∈ [-23, 23]`) to a denser, richer **`12m × 34m`** VIP hall (`x ∈ [17, 29], z ∈ [-17, 17]`, accessed via the same East Corridor archway at `z ∈ [-3, 3]`), eliminating dead space while adding warm gold chandeliers, velvet stanchions, potted trees, and neon casino signage.
- **Full Lucky Lounge Roster (100% Cash Only — zero ticket/quota impact):**
  1. **Blackjack × 2** — Two 3-seat physical 3D tables (`blackjack_0` & `blackjack_1`, 6 seats total).
  2. **Roulette** — 6-seat physical 3D numbered wheel with direct `$0.50` felt betting.
  3. **Baccarat** — 3-seat physical 3D Punto Banco card table.
  4. **High-Low Dice** — 3-seat physical 3D tumbling dice table (fixed unobstructed layout).
  5. **Lucky Slots × 8** — Two dense banks of 4 slot cabinets (`slots_0..7`, up from 3!).
  6. **Big Money Wheel *(New — ~4s/spin)*** — Physical 3D vertical spinning prize wheel (`money_wheel`) with 24 painted segments (`1×`, `2×`, `5×`, `10×`, `20×`, `40× JACKPOT`); bet Cash (`$1 / $2 / $5`) on any multiplier tier; wheel spins smoothly and stops on the exact rolled segment before revealing payout.
  7. **Casino War *(New — ~5s/hand)*** — Physical 3D 3-seat card table (`casino_war_seat_0..2`); 1 card to player, 1 card to dealer; high card wins `1:1`; on a tie, player chooses **Surrender** (recover 50% rounded to `$0.50`) or **Go to War** (match original bet for an instant tiebreaker card: win pays `1:1` on war bet + push original, or `2:1` total win!).
  8. **Neon Plinko *(New — ~6s/drop)*** — Physical 3D vertical pegboard cabinet (`plinko_0`, `plinko_1`); wager Cash (`$0.50 / $1 / $2 / $5`), drop a glowing chip from chosen top column down a deterministic physics peg pyramid into `0×, 0.5×, 1×, 2×, 5×, 10×` multiplier buckets.
  9. **Three-Card Monte / Cup Shuffle *(New — ~6s/round)*** — Physical 3D table (`monte_seat_0..2`) with 3 golden/velvet cups & a glowing token; wager Cash (`$1 / $2 / $5`), watch the cups rapidly shuffle across the felt in 3D, and pick the winning cup for `2.5×` return (rounded to `$0.50`).
  10. **Lucky Scratch-Off Kiosk *(New — ~4s/card)*** — Standing neon kiosk (`scratch_kiosk`); buy `$1 / $2 / $5` corporate-satire scratch tickets (*"Executive Bonus"*, *"Tax Refund"*, *"Employee Appreciation"*) and scratch 3 panels interactively on a crisp overlay for instant Cash prizes (`0×` to `15×`).
  11. **Frank's VIP Loan Booth** — Cash-only loan shark booth tucked in the South-East VIP corner.

---

## 3. V2C-3B Requirements — Claw Machines, Pickpocketing, Corrupt Security Guards & Disguises

### 3.1 Ticket-Cost Claw Machines & Run-Persistent Disguise Wardrobe *(Confirmed)*
- **Distinct from Arcade Machines:** 3 physical 3D **Claw Machines** (`claw_machine_0..2`, placed prominently in the Lobby / Prize Lounge / South Arcade Lounge) with glass enclosures, hanging 3D plush/accessory prizes, and a glowing `PRIZE CLAW — TICKETS ONLY` marquee.
- **Currency:** Cost **Tickets** (e.g., `150` Tickets per play — **never Cash!**) from the shared ticket pool.
- **Skill Gameplay (`ClawMachineMinigame`):** Interactive 2D/isometric `ArcadeFrame` claw-dropper (move claw horizontally with `A/D`, drop with `Space`, time the swing/grab over a prize capsule containing a disguise/accessory; capsule grip strength depends on alignment!).
- **Run-Persistent Wardrobe (`PlayerState.wardrobe`):**
  - **6 Unlockable Disguises / Outfits** (each with a distinct name, icon, and visual badge/HUD indicator, plus 1 default `"Arcade Uniform"`):
    1. `default` — *Arcade Uniform* (starter outfit)
    2. `trench_coat` — *Suspicious Trench Coat & Fedora*
    3. `neon_shades` — *80s Neon Tracksuit & Shades*
    4. `chef_hat` — *Food Court Chef Apron & Toque*
    5. `tourist_shirt` — *Hawaiian Tourist Shirt & Bucket Hat*
    6. `fake_mustache` — *Executive Blazer & Fake Mustache*
    7. `mascot_head` — *Giant Token Mascot Head*
  - Winning a capsule unlocks a random unowned outfit (or refunds `75` tickets + funny plushie bonus if you already own all 6).
  - Outfits persist for the **entire current run** (reset on new run / fired).

### 3.2 Pickpocketing Timing Minigame & Upgrades *(Confirmed)*
- **Trigger:** Walk behind any roaming Customer NPC (`dot(playerForward, npcForward) > 0.2`, within `2.0m`) and **hold `E` for `0.4s`** (HUD prompt shows `[Hold E] Pickpocket` — distracted NPCs actively playing an arcade machine show `[Hold E] Pickpocket (Distracted — Easier)`). Each NPC can be pickpocketed **at most once per shift**.
- **Minigame (`PickpocketMinigame`):** Compact horizontal timing bar with colored prize segments representing percentages of the NPC's pocket cash/tickets + red "Busted" edges; an indicator sweeps left-to-right and the player presses `Space` to stop it:
  - **Distracted NPC bonus:** Wider safe/sweet-spot zones and slower sweep speed.
  - **Steal percentage:** Base max steal is **10%** of NPC's pocket (`$1.00–$4.00` Cash or `40–150` Tickets).
  - **New Team Upgrade (`Sticky Fingers`):** Purchasable at the Prize Counter with Tickets (`Lv 1: 25%` max steal, `Lv 2: 50%` max steal).
- **Failure / Witnessing:**
  - Landing on a red "Busted" zone makes the NPC turn around and yell, immediately marking the player's **current outfit as Wanted** and alerting Security Guards!
  - Even on a successful pickpocket, if another non-distracted Customer NPC or Security Guard has direct unobstructed line-of-sight within `8m`, they witness the theft and alert Security.

### 3.3 Corrupt Security Guards — Patrol, Pursuit & Shakedown Minigame *(Confirmed)*
- **Count & Patrol:** **2–3 roaming Security Guards** (`SecurityGuardManager`, distinct dark-blue uniform + flashlight + cap in `src/world/assets.ts`) patrolling the mega-arcade's BFS navigation graph (fewer than the 14 regular Customer NPCs).
- **Wanted & Description System:**
  - Security tracks `wantedOutfitsThisShift: Set<DisguiseId>` (cleared at the start of each new shift).
  - If the player is wearing a wanted outfit AND enters a guard's **direct unobstructed line-of-sight** (raycast-checked against walls/pillars/cabinets, `<= 16m`, forward cone), the guard shouts (`"HEY! STOP RIGHT THERE!"`) and enters **Pursuit Mode**.
- **Pursuit & Investigation:**
  - While pursuing, guards have **unlimited sprint stamina** (`6.8 m/s` — slightly slower than player's `7.6 m/s` sprint so player can outrun them in bursts with stamina/Espresso, but faster than `4.8 m/s` walk!).
  - If LOS is broken around a hallway corner, the guard sprints to the player's **last known position**, searches briefly (`3s`), and resumes patrol if the player escaped.
- **Corrupt Guard Catch & Shakedown (`ShakedownMinigame`):**
  - If a pursuing guard catches the player (within `1.3m`):
    1. **Return Stolen Goods:** All cash/tickets stolen since the last clean state (`stolenCashCentsThisShift`, `stolenTicketsThisShift` — or the unlaundered loot from the current wanted spree) are confiscated and returned.
    2. **Corrupt Shakedown Challenge:** The corrupt guard marches the player into a **random arcade minigame** with a clear banner: *"CORRUPT SECURITY SHAKEDOWN — Score at least 60 base tickets and I'll look the other way!"* (cost `$0.00`, no normal ticket payout).
    3. **Pass (`baseTickets >= 60`):** Guard pockets the tickets, clears the player's wanted status for their current outfit, and lets them walk free with **zero additional punishment**!
    4. **Fail (`baseTickets < 60` or `Esc` forfeit):** Guard shakes the player down and takes **all remaining Cash (`cashCents = 0`)**, clears wanted status, and releases them back onto the floor — painful and tense, yet never an instant run-ender (player can still borrow from Frank or pickpocket again).

### 3.4 Private Restroom Stall Disguise Changing *(Confirmed)*
- Inside **any of the 10 walk-in stalls** across both the **West Restroom Annex** (`stall_door_0..4`) and **South Restroom Annex** (`south_stall_door_0..4`):
  - When the player is inside a stall with the **stall door closed**, pressing `[E]` on the interior mirror/hook (or pressing `[C]` / `[E]` prompt `[E] Change Disguise`) opens the compact **Wardrobe Modal** listing all unlocked disguises (marking which ones are currently *"Burned / Wanted by Security"* vs *"Clean"*).
  - **Line-of-Sight / Witness Rule:**
    - Changing into a **Clean** outfit does **NOT** stop a pursuit if a Security Guard currently has direct line-of-sight (closing the stall door blocks guard LOS!).
    - If a Customer NPC is inside the restroom and witnesses you entering/changing (open stall door), they can report your new outfit to Security.
    - Changing into a Clean outfit privately behind a closed stall door immediately clears active pursuit once the guard loses LOS — guards walking past your new clean outfit won't recognize you!

---

## 4. Architecture & Invariants (Inherited Across Both Sub-Milestones)

- **Pure Simulation Boundary:** `src/sim/` has zero imports from `three`, `@dimforge/rapier3d-compat`, or DOM globals. All new casino games (`moneyWheel.ts`, `casinoWar.ts`, `plinko.ts`, `threeCardMonte.ts`, `scratchOff.ts`) and V2C-3B crime/wardrobe/security state (`crime.ts`, `clawMachine.ts`) live purely in `src/sim/` under `players[playerId]` (multiplayer-ready for V2B!).
- **Safe DOM:** Zero `innerHTML` anywhere in `src/`.
- **Zero Rapier Floor Jitter:** Floor collider top stays strictly at `y = -0.05` across main hall + West annex + South annex.
- **Clean GPU Disposal & Wall Occlusion:** Every new table, annex wall, counter wing, and claw machine registers accurate colliders/occluders and disposes cleanly.
- **Explicit Scope Boundary:** Do NOT implement V2B Colyseus online multiplayer in V2C-3A or V2C-3B.
