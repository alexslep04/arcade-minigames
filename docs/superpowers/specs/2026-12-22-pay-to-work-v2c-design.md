# Pay to Work — V2C Design Document (Core Expansion, Economy, Multi-Room Arcade, Bar, Loan Shark & 12 New Games)

**Date:** 2026-12-22  
**Status:** Ready for Review & Approval  
**Working Title:** *Pay to Work*  
**Baseline:** V2A + Playtest Revisions on `main` (`4dd80b0`)

---

## 1. Intent & Scope

Playtesting V2A proved the 3D arcade, 7 skill games, and physical casino tables are fun, while revealing three big opportunities to make the solo core loop genuinely addictive before adding online multiplayer:
1. **Tighter pacing & real difficulty:** 12-minute shifts felt too long, and players could max out every upgrade by Shift 6 and profit endlessly.
2. **A real, explorable arcade building:** Moving beyond one rectangular box into interconnected hallways, a dedicated off-hallway Restroom, a sit-down Bar, an expanded Lucky Lounge, decorative obstacles/furniture, and randomized daily machine locations.
3. **Deeper risk-reward & game variety:** Interactive cash-based Loan Shark ("Frank"), sprint stamina + Cash bar drinks, 10 new 1-life skill-based arcade games (17 total), and 2 new Lucky Lounge gambling games (5 total).

### Recommended Execution Split (Clean, Shippable Sub-Milestones)
- **V2C-1 (First):** 8-minute shifts, steep economy & upgrade overhaul, sprint stamina system + HUD bar, redesigned multi-room hallway arcade (with off-hallway Restroom & Sit-Down Bar), Cash bar drinks, randomized daily cabinet assignments, and interactive cash-only Loan Shark ("Frank").
- **V2C-2 (Second):** 10 new 1-life skill-based arcade games + 2 new Lucky Lounge gambling games (Baccarat & High-Low Dice) dropped straight into V2C-1's expanded cabinet slots and casino rooms.
- **V2C-3 (Optional Next — Before Multiplayer):** Pickpocketing timing minigame, patrolling/pursuing Security Guards, private restroom stall disguises, witnesses & guard questioning (builds directly on V2C-1's hallways, sprint stamina, and enclosed stalls).

---

## 2. Economy, Shift Timer & Difficulty Overhaul

### 2.1 Shift Duration *(Confirmed)*
- **Shift duration:** **`8 minutes` (`480` seconds)** — 1 real minute = 1 in-game hour (9:00 AM–5:00 PM).

### 2.2 Steeper Quota Curve & Upgrade Cost Scaling *(Agent Proposal — Tunable in `src/sim/config.ts`)*
To prevent maxing all upgrades by Shift 6 and keep deep runs genuinely tense:

#### Quota & Daily Budget Curve (V2C)
| Shift | Base Daily Budget | Ticket Quota |
|---:|---:|---:|
| 1 | `$10.00` | `500` |
| 2 | `$10.00` | `750` |
| 3 | `$11.00` | `1,150` |
| 4 | `$11.00` | `1,700` |
| 5 | `$12.00` | `2,450` |
| 6 | `$12.00` | `3,500` |
| 7 | `$13.00` | `5,000` |
| 8 | `$13.00` | `7,000` |
| 9 | `$14.00` | `9,800` |
| 10 | `$15.00` | `13,500` |
| 11+ | `+$1.00` every 2 shifts | `previous × 1.38` (rounded to nearest `50`) |

#### Aggressive Upgrade Cost Curves (V2C)
| Upgrade | Max Lv | V2C Ticket Costs | Effect |
|---|---:|---|---|
| **Ticket Printer** | 5 | `500 / 1,200 / 2,600 / 5,500 / 11,000` | `+15%` tickets per level |
| **Deep Pockets** | 5 | `450 / 1,100 / 2,400 / 5,000 / 10,000` | `+$2.00` daily budget per level |
| **Loyalty Card** | 3 | `600 / 1,600 / 4,000` | Every 5th / 4th / 3rd play free |
| **Piggy Bank** | 2 | `700 / 1,800` | Unspent cash carryover `75%` / `100%` |
| **Spare Change** | 3 | `450 / 1,200 / 3,000` | `15% / 25% / 35%` entry refund chance |
| **Double Trouble** | 2 | `800 / 2,200` | First 1 / 2 plays each shift pay `2×` |

#### Base Machine Payout Normalization
All 17 arcade games are tuned to target roughly **`60–140` base tickets** per skilled 30–60s play (1 life default), eliminating runaway single-machine outliers.

---

## 3. Sprint Stamina System *(Confirmed)*

- **Sprint speed:** Keep current V2A sprint speed (`7.6 m/s`) and walk speed (`4.8 m/s`).
- **Drain:** Continuous sprinting exhausts stamina from `100% → 0%` in **`3.0 seconds`** (`33.33%/sec`).
- **Regeneration:** When not sprinting, stamina replenishes from `0% → 100%` in **`6.0 seconds`** (`16.67%/sec`).
- **Exhaustion:** Once depleted (`0%`), player drops back to walking speed until stamina recovers above a tiny resume threshold (`10%`, preventing stuttered rapid toggling).
- **HUD:** Crisp horizontal **Stamina Bar** mounted at the **top of the screen** (under the Shift/Timer header, subtly glowing cyan while active and amber/red when low).

---

## 4. Sit-Down Bar ("The Token Tap") *(Confirmed)*

A cozy, atmospheric sit-down bar room off the arcade corridor with barstools, neon menu board, shelves/bottles, and a Bartender NPC. **All drinks cost Cash only** (max 1 of each buff drink per shift; buffs expire at end of shift):

| Drink | Cost (Cash) | Effect |
|---|---:|---|
| **Corporate Espresso** | `$2.00` | Boosts sprint speed (`+20%`) and cuts stamina drain in half (6s sprint) + faster regen for the rest of the shift |
| **Liquid Luck Beer** | `$3.00` | `+25%` bonus tickets on your next **3** arcade plays this shift |
| **House Tap Water** | `Free` | Pure corporate-satire joke (funny bartender toast + sip SFX, zero mechanical buff) |

*(Overtime Energy is explicitly excluded.)*

---

## 5. Interactive Loan Shark ("Frank") *(Confirmed)*

Frank sits in his VIP booth inside the **Lucky Lounge** and runs an **entirely Cash-based** loan operation (completely unrelated to the ticket quota):

- **Borrowing:** During `shift` (when player currently has `$0` active debt with Frank), player can press `[E]` on Frank to open a compact **Frank's Loans** modal and borrow **`$5.00`**, **`$10.00`**, or **`$15.00`** Cash immediately.
- **Next-Shift Repayment (`2×`):** Upon borrowing `P`, the player immediately owes **`2 × P`** (`debtCents = principal * 2`, e.g., borrow `$5.00` → owe `$10.00` next shift).
- **Compounding Overdue Interest:** At the start of each subsequent shift where `debtCents > 0` remains unpaid, **additional interest accumulates** (`+50%` of remaining debt, rounded to nearest `$0.50`, e.g., `$10.00 → $15.00 → $22.50`).
- **Repaying Frank:** Player can talk to Frank during `pre_shift` or `shift` to **Pay Full Debt** or **Pay $5.00** (or pay all available cash toward debt).
- **Overdue Consequence *(agent proposal)*:** While `overdueShifts >= 2` (failed to repay by the end of the shift after borrowing), Frank's "collections fee" automatically garnishes `50%` of your daily operating budget each morning until your debt is cleared, and he refuses new loans until you pay him back in full.

---

## 6. Redesigned Multi-Room Arcade Architecture & Randomized Daily Cabinets *(Confirmed)*

Replace the single rectangular V2A box with an interconnected, atmospheric multi-room building (`~36m × 28m` footprint) connected by real hallways, archways, pillars, benches, potted plants, trash bins, and vending machines:

1. **Front Entrance & Lobby (North-Center):** Manager desk, Prize Counter wall, Overhead LED Quota Board, waiting benches, neon entrance doors.
2. **Main Retro Arcade Hall (Center):** Staggered cabinet alcoves and neon-lit aisles housing **17 playable cabinet slots** (plus decorative Out-of-Order filler cabinets), neon pillars, and lounge seating.
3. **West Corridor → Separate Restroom (Off Hallway, NOT inside the gaming floor):** A dedicated West hallway with a properly labeled exterior **`RESTROOMS`** door flush along the hallway wall, opening into a completely separate enclosed restroom with tiled floor, sinks/mirrors, and 2 walk-in stalls with interactive hinged doors.
4. **South-West Side Room → The Token Tap (Sit-Down Bar):** Accessible off the West/South corridor; wooden bar counter, barstools, neon drink board, bartender NPC, and cozy booth tables.
5. **East Corridor → Expanded Lucky Lounge (Casino Wing):** Proper velvet-trimmed hallway leading into the expanded red/gold casino room housing:
   - Physical 3D Seated **Blackjack** (3 seats)
   - Physical 3D Seated **Roulette** (6 seats, large numbered wheel, direct `$0.50` felt betting)
   - Physical 3D Seated **Baccarat** (3 seats — V2C-2)
   - Physical 3D **High-Low Dice** table (V2C-2)
   - **3 Slot Machine** cabinets
   - **Frank's VIP Loan Booth**
6. **Randomized Daily Machine Assignments:**
   - Every playable arcade cabinet slot (`slot_0`..`slot_N`) is assigned a shuffled `MachineId` at the start of each shift (`machineSlotAssignment: MachineId[]` in `GameState`, deterministic with injectable `rng`).
   - On `START_RUN` and `NEXT_SHIFT`, `ArcadeWorld` dynamically updates each cabinet's marquee, neon trim, attract-mode screen, interactable `MachineId`, and live screen binding to match the day's shuffle — making every morning feel fresh!

---

## 7. V2C-2 Expanded Game Roster *(Confirmed)*

### 7.1 10 New 1-Life Skill-Based Arcade Games (17 Total)
All 10 mount inside `ArcadeFrame`, wait for `Space` to start, default to 1 life, mirror live onto their 3D cabinet screen, cost `$1.00` base, and target ~60–140 base tickets per skilled run:
1. **Asteroids** — 360° ship rotation/thrust/shooting; splitting rocks; 1 hit = game over.
2. **Flappy Neon** — 1-button (`Space`) gravity gap-dodger through neon gates.
3. **Pac-Maze** — Compact retro maze dot-chomper with 3 patrolling ghosts & power pellets.
4. **Crossy Lane** — Frogger-style highway & neon river hopper; tickets per row advanced.
5. **Missile Command** — Aim & fire interceptor blasts to protect arcade bases from falling missiles.
6. **Reaction Rush** — Escalating reflex sniper; hit `Space` when the cursor hits the shrinking neon target zone.
7. **Dino Runner** — Side-scrolling jump/duck obstacle runner with escalating speed.
8. **Memory Matrix** — Simon-says / pattern grid recall; each cleared round adds tickets, 1 wrong tile = game over.
9. **Target Gallery** — Moving neon shooting gallery with bonus bullseyes & bomb decoys.
10. **Rhythm Beat** — 4-lane (`D F J K` or Arrow keys) falling note catcher; miss a note = game over.

### 7.2 2 New Lucky Lounge Gambling Games (5 Total — Cash Only)
1. **Baccarat** — Physical 3D seated card table (reusing `SeatedTableController` + Blackjack's 3D card-on-felt textures) where you bet Cash on **Player (1:1)**, **Banker (0.95:1 rounded to $0.50)**, or **Tie (8:1)**.
2. **High-Low Dice** — Physical 3D dice table in the Lucky Lounge with animated tumbling 3D dice; bet Cash on **Under 7 (1:1)**, **Over 7 (1:1)**, or **Exact 7 (4:1)**.

---

## 8. V2C-3 Preview: Pickpocketing, Security Guards & Disguises

Deferred cleanly to **V2C-3** (right after V2C-1 and V2C-2, still before multiplayer) so we don't overload V2C-1/V2C-2 while building directly on V2C-1's hallways, sprint stamina, and off-hallway restroom stalls. Before starting V2C-3, we'll finalize the remaining open questions (exact caught-stealing ticket fine, coin-skimming key, and disguise acquisition).
