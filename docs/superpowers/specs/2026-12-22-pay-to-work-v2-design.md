# Pay to Work — V2 Comprehensive Design Document

**Date:** 2026-12-22  
**Status:** Draft for Review & Refinement  
**Working Title:** *Pay to Work*  
**Baseline:** V1 Solo MVP on `main` (`4d3137c`)

---

## Status Legend

Throughout this document, every feature and revision is tagged by decision status:

- **✅ Confirmed Requirement** — Decided and locked in by the user; ready to plan when its milestone begins.
- **💡 Proposed Feature** — Concrete proposal grounded in earlier brainstorming and the V1 architecture; open for adjustment before locking in.
- **🧪 Needs Further Brainstorming** — Early idea with open design questions that must be resolved before planning or implementation.

---

## 1. Intent & Why V2

V1 proved the core solo loop: walking a 3D arcade in first-person, managing Cash vs. Tickets, playing Snake, Brick Breaker, and Blackjack, buying team-wide upgrades, surviving random events, and receiving an End-of-Shift Employee Report.

Playtesting V1 surfaced concrete pacing, presentation, and balance improvements, alongside the bigger features intentionally deferred from V1 (larger arcade layout, expanded game roster, physical 3D casino tables, live cabinet screens, online co-op multiplayer, and optional chaos systems like stealing and security guards).

Because V2 spans several large, independent subsystems, **Section 8 recommends splitting V2 into ordered sub-milestones (V2A → V2B → V2C)** so each phase stays shippable, testable, and fun on its own.

---

## 2. Storyline & Tone

### ✅ Confirmed Direction
- **Premise:** The arcade is struggling financially. To fake hype and advertise the arcade as a place where *"everyone wins tons of tickets,"* the boss hands you a tiny daily "operating budget" and orders you to play the machines to pump up the ticket numbers.
- **Ironic Progression:** Meeting your quota earns you a sarcastic *"raise"* (a tiny budget bump like `+$1.00`) paired with a much steeper ticket quota — punishing competence by making your job progressively harder.
- **Failure Condition:** Missing the quota makes the boss furious and gets you **fired**, ending the run.

### 💡 Proposed Flavor Integration
- **Manager NPC dialogue:** Short, rotating corporate-satire quips on Clock-In, Early Clock-Out, and Quota Misses referencing the arcade's failing finances and marketing stunts.
- **PA Announcements:** Tie random shift events to the struggling-arcade premise (e.g., *Inflation*: *"Corporate raised coin prices to pay the electric bill"*; *High Stakes*: *"The boss overvolted the cabinets for a promo commercial"*).
- **Shift Reports & Termination Notices:** Frame daily budget increases as *"Congratulations on your $1.00 Merit Raise! Your new ticket quota has been adjusted accordingly."*

---

## 3. Core Loop, Economy & Pacing Revisions (From V1 Playtest)

### ✅ Confirmed Requirements
1. **Permanent Team-Wide Upgrades with Aggressive Cost Scaling**
   - Keep upgrades permanent for the current run and team-wide (bought with Tickets only).
   - **Rebalance pricing:** Scale upgrade costs much more aggressively per level so high-impact upgrades (like *Ticket Printer*, *Loyalty Card*, and *Double Trouble*) don't trivialize early-to-mid shifts.
2. **1-Life Default for Arcade Minigames**
   - Every arcade minigame defaults to **1 life** (with potential exceptions only where a game's design truly requires it).
   - **Why:** Keeps plays short, high-stakes, and fast-paced, preventing repetitive 10-minute camping on a single machine (e.g., V1 Brick Breaker's 3 lives) and encouraging players to bounce between machines.
3. **Standardized, Large Arcade Minigame Displays**
   - Snake, Brick Breaker, and all future arcade minigames must share a **standardized cabinet overlay viewport** occupying most of the player's screen (consistent aspect ratio, responsive scaling to viewport height/width, unified header/footer HUD bar, consistent `Space` to start and `Esc` to exit).

### 💡 Proposed Economy & Rebalancing Starting Point
- **Brick Breaker V2 tuning:** `lives: 1` (down from 3), slightly higher brick ticket values or faster ball ramp so a sharp 30–60s run feels rewarding without dragging on.
- **Proposed Aggressive Upgrade Cost Curve (subject to playtesting):**
  - *Ticket Printer* (max 5, `+15%`/lv): `350 / 700 / 1,300 / 2,400 / 4,200 🎟️` (was `250 / 400 / 600 / 850 / 1,200`)
  - *Deep Pockets* (max 5, `+$2.00`/lv): `300 / 650 / 1,200 / 2,200 / 3,800 🎟️` (was `200 / 350 / 550 / 800 / 1,100`)
  - *Loyalty Card* (max 3, every 5th/4th/3rd play free): `350 / 850 / 1,800 🎟️` (was `200 / 450 / 800`)
  - *Piggy Bank* (max 2, `75%` / `100%` cash carryover): `400 / 1,000 🎟️` (was `250 / 500`)
  - *Spare Change* (max 3, `15% / 25% / 35%` refund): `250 / 650 / 1,400 🎟️` (was `150 / 350 / 650`)
  - *Double Trouble* (max 2, first 1 / 2 plays `2×` tickets): `500 / 1,200 🎟️` (was `350 / 700`)
- **Expanded Event Pool (💡 Proposed):** Scale beyond the 3 V1 events to 8–10 events (e.g., *Jackpot Night*, *Power Outage*, *Free Samples*, *Corporate Greed*, *One-Hit Wonder*) and enable **multi-event stacking** on later shifts (1 event on Shifts 2–3, 1–2 on Shifts 4–6, 2–3 on Shifts 7+), with conflict rules preventing impossible combos.
- **Single-Use Consumables (🧪 Optional / Needs Confirmation):** Earlier brainstorming proposed one-shift consumables (*Golden Token*, *Lucky Ticket*, *Quota Coupon*). Keep deferred unless playtesting shows a need alongside permanent upgrades.

---

## 4. 3D Arcade World, Live Cabinet Screens & Physical Casino Tables

### ✅ Confirmed Requirements
1. **Live Physical Arcade Cabinet Screens**
   - Every playable arcade cabinet's 3D screen must accurately mirror the active minigame in real time (not just a looping attract animation).
   - When multiplayer arrives, teammates can walk up behind an occupied cabinet and watch the player's actual game live without entering the minigame overlay.
2. **Physical 3D Casino Tables with Joinable Seats**
   - Replace the full-screen 2D Blackjack modal with an **in-world 3D table experience**:
     - Walk up to an available seat at the Blackjack table and press `[E]` to sit down.
     - Camera smoothly transitions to a seated first-person view looking over the felt.
     - Both the **dealer's cards** and **every seated player's cards** are physically rendered as 3D meshes on the table felt (face-down hole card flips physically on reveal).
     - Compact HUD controls (wager buttons, Hit / Stand / Double Down / Leave Seat) sit along the bottom edge so the 3D table remains the centerpiece.
   - **Reusable Table-Seat Pattern:** Build this as a shared **Seated Casino Table Framework** so all future gambling games (Roulette, Baccarat, etc.) automatically support multiple friends sitting at the same table and playing simultaneously against the house.
3. **Larger, Authentic Multi-Zone Arcade Layout**
   - Replace the V1 `16m × 12m` square box with a larger, authentic arcade floor plan:
     - **Front Lobby & Prize Counter:** Manager desk, Prize Counter display wall, Overhead LED Quota Board, Time Clock.
     - **Main Retro Arcade Hall:** Rows/islands of cabinets with neon aisle lighting and carpet walkways.
     - **Skill / Reflex Wing:** Dedicated bay for fast reflex/aiming machines.
     - **The Lucky Lounge (Back Alcove):** Velvet-curtained/archway casino zone with warm red/gold lighting, Blackjack table, future Roulette/Baccarat tables, and Slot machines.
     - **Staff Room / Utility Hallway (for V2C+):** Space reserved for future disguise lockers, back-room NPCs, or security office.
   - Continue routing all props through `AssetRegistry` so custom Blender `.glb` models drop in cleanly.

### 💡 Proposed Technical Design for Live Screens & Seated Tables
- **Live Cabinet Screens:** Render each minigame to an offscreen `<canvas>` (e.g., `512×512` or `640×480`) and bind that same canvas as the 3D cabinet's `THREE.CanvasTexture` (`needsUpdate = true` while active). In solo mode, the standardized overlay mirrors that canvas; in multiplayer, the playing client broadcasts compact game-state snapshots (or low-rate canvas frames / deterministic state deltas) to nearby spectators' cabinet screens.
- **Seated Casino Table:** Define `SeatAnchor` transforms (`position`, `lookTarget`, `cardSlots[]`) on each 3D table prop. Sitting disables walking physics, lerps the camera to the seat anchor, unlocks pointer for compact bottom-bar action clicks, and lets the player still see teammates sitting in neighboring seats and their physical cards on the felt.

---

## 5. Expanded Game Roster

### ✅ Confirmed Direction
- Add **more classic arcade games** (earning Tickets, 1 life by default, short 15–90s sessions, standardized large display).
- Add **additional gambling games** (earning Cash only, using the physical 3D table / casino zone).

### 💡 Proposed V2 Classic Arcade Additions
| Game | Category | Core Loop & 1-Life Pacing | Base Cost |
|---|---|---|---:|
| **Space Shooter** *(Galaga / Invaders-style)* | Classic Arcade | Move left/right, shoot descending alien waves; 1 hit = game over. Escalating waves reward aggressive play. | `$1.00` |
| **Whack-a-Mole** | Reflex | 45-second timed frenzy; hit pop-up targets with keyboard grid (`QWE/ASD/ZXC`) or mouse clicks; streak multiplier, bombs end run early. | `$1.00` |
| **Stack Attack** | Timing | 1-button timing stacker; each layer speeds up; miss = run ends immediately, higher floors pay exponentially more tickets. | `$1.00` |
| **Paddle / Pong Blitz** *(optional)* | Classic Arcade | 1-life rally against escalating AI paddle; each return adds tickets. | `$1.00` |

### 💡 Proposed V2 Gambling Additions (Lucky Lounge — Cash Only)
| Game | Table Type | Multiplayer Fit |
|---|---|---|
| **European Roulette** | Physical 3D seated/standing table with spinning 3D wheel & betting felt | Multiple players place chips simultaneously on Red/Black, Odd/Even, Dozens, or Straight numbers before the dealer spins. |
| **Slot Machine** | Physical 3D cabinet with spinning reels & pull lever | Fast solo/side-by-side cash gamble between arcade runs. |
| **Baccarat** *(or High-Low)* | Physical 3D seated table (reuses Blackjack's 3D card-on-felt renderer) | All seated players bet Player / Banker / Tie on the same shared deal. |

---

## 6. Online Cooperative Multiplayer (1–4 Players)

### ✅ Confirmed Requirements (Carried from V1 Spec)
- **Server-authoritative Node.js + Colyseus** rooms; private lobbies with join codes; solo play uses the exact same simulation systems.
- **Shared vs. Individual State:**
  - Individual Cash wallets (with ability to hand/transfer cash to teammates).
  - Shared Ticket pool, shared escalating Quota (scaled by player count), shared Team-Wide Upgrades, shared Random Shift Events.
- **Social & Co-op Mechanics:**
  - Low-poly employee avatars walking/sprinting/jumping around the arcade with nametags.
  - Simultaneous play on different machines; physical cabinet occupation (1 player per arcade cabinet at a time) with live screen spectating.
  - Simultaneous multi-seat casino play (Blackjack, Roulette).
  - Team Clock-Out at the Manager once quota is met.
  - Multi-employee **End-of-Shift Performance Report** table showing everyone's tickets, gambling P&L, and satirical titles (*Employee of the Month*, *Problem Gambler*, *Human ATM*, *Carried by Coworkers*, etc.).

### 💡 Proposed Architecture Migration (Building on V1 Approach A)
Because V1 kept `src/sim/` pure and keyed by `players: Record<PlayerId, PlayerState>`:
- Extract `src/sim/` into `packages/sim/` shared between `packages/server/` (Colyseus room authority) and `packages/client/` (Vite + Three.js + Rapier).
- Client sends `Action` messages to the Colyseus room; server validates and runs `dispatch()`, broadcasting authoritative state deltas to all connected clients.

---

## 7. Stealing, NPCs & Security Guards

> **Status: 🧪 Needs Further Brainstorming (Optional / Deferrable to V2C or V3)**  
> Per user direction, these mechanics are exploratory and do **not** need to ship in the first V2 milestone if they add too much complexity before the arcade, games, and multiplayer are rock-solid.

### 🧪 Ideas Captured So Far
1. **Caught-Stealing Penalty Minigame (New Idea):**
   - If a security guard catches you stealing:
     1. **Immediate mandatory penalty (regardless of minigame outcome):** You return whatever you stole **AND** relinquish **half of your tickets**.
     2. **Penalty Minigame:** The guard forces you into a high-stakes minigame with a specific score threshold.
     3. **Pass:** You meet the score threshold → released back to the floor to keep playing.
     4. **Fail:** You miss the score threshold → put in **timeout / detention for the remainder of the shift**.
2. **Stealing & Detection Mechanics (Unfinalized Ideas):**
   - **Distracted NPCs:** Customers actively playing arcade machines have a lower chance of noticing you stealing from them compared to idle/alert NPCs.
   - **Witnesses:** Nearby NPCs who see you steal can alert a patrolling security guard.
   - **Disguises / Changing Clothes:** Players could swap outfits (e.g., in the Staff Room) to clear suspicion or avoid being recognized by security guards.
   - **Patrolling Security Guards:** Physical NPCs walking the arcade aisles, creating a stealth/risk-reward layer when players are desperate for cash.

### 🧪 Open Questions to Brainstorm Before Designing This System
1. **What does the stealing action itself look like?** (Timing bar minigame per NPC type? Quick hold-`E` pickpocket while staying behind them? Stealing cash from customers vs. skimming coins from machines?)
2. **What does "half of your tickets" deduct in multiplayer?** Half of the *shared team ticket pool* (maximum comedy & teammate outrage!) or half of the *individual player's tickets earned this shift*?
3. **Timeout vs. Teammate Bail:** Earlier brainstorming had teammates able to pay bail in tickets to free an arrested friend. With the new penalty minigame, should failing it be a **hard timeout for the rest of the shift**, or can teammates still bail you out at a steep ticket cost?
4. **Disguise Rules:** How does changing clothes stay balanced (e.g., limited disguises per shift, cooldown, or guard still chases you if they have direct line of sight while changing)?
5. **Desperation Ecosystem:** Should the **Loan Shark ("Frank")** and **NPC Wagers** live in the same milestone as Stealing/Guards, or come earlier/later?

---

## 8. Recommended V2 Sub-Milestone Order & Approaches

Trying to build larger world + physical 3D casino + live cabinet screens + 5 new games + Colyseus multiplayer + NPC/stealth AI all in one pass would create massive integration risk. Instead, here is the recommended 3-phase breakdown:

| Milestone | Scope | Why This Order |
|---|---|---|
| **V2A — Arcade Polish, Live Screens, 3D Blackjack & Expanded Roster (Solo)** | Larger multi-zone arcade layout, storyline/Manager/PA flavor, aggressive upgrade cost rebalancing, 1-life default, standardized large minigame viewport, live 3D cabinet screens, physical 3D seated Blackjack table (Reusable Table Framework), + 2 new arcade games (e.g., Space Shooter, Whack-a-Mole) + 1 new casino game (e.g., Roulette or Slots). | Immediately upgrades the feel, pacing, and replayability of the playable solo game without networking overhead — and builds the exact 3D cabinet/table primitives multiplayer needs. |
| **V2B — Online Co-op Multiplayer (Colyseus)** | Monorepo split (`packages/sim`, `packages/server`, `packages/client`), 1–4 player private lobbies with join codes, employee avatars, live cabinet screen spectating, multi-seat 3D casino tables, cash transfers, multi-employee Shift Reports. | Drops cleanly onto the already-proven V2A arcade and pure `sim/` layer. |
| **V2C / V3 — Chaos Layer (NPCs, Stealing, Guards & Loan Shark)** | Dedicated brainstorming pass first to resolve Section 7's open questions, then implement patrolling guards, distracted/witness NPCs, stealing, disguises, and the guard penalty minigame. | Keeps stealth/AI complexity completely isolated until the core multiplayer arcade is fun and stable. |

---

## 9. Decisions Needed Before Planning V2A

Before drafting an implementation plan for **V2A**, confirm:
1. Do you like the **V2A → V2B → V2C** milestone split (or do you want multiplayer in V2A before adding more games)?
2. Which **2–3 new games** do you want first in V2A (e.g., Space Shooter + Whack-a-Mole + Roulette or Slots)?
3. Do the **proposed aggressive upgrade cost curves** in Section 3 look like the right starting point for playtesting?
