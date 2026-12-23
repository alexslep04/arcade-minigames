# Pay to Work — V2 Comprehensive Design Document (Rev 2)

**Date:** 2026-12-22  
**Status:** V2A Requirements Finalized (Ready for Approval & Planning)  
**Working Title:** *Pay to Work*  
**Baseline:** V1 Solo MVP on `main` (`4d3137c`)

---

## Status Legend

Every requirement and idea in this document is tagged explicitly:

- **✅ Confirmed Requirement** — Decided and locked in by the user.
- **💡 Proposed Feature** — Concrete proposal grounded in the V1 architecture and prior sessions; ready to confirm or tweak.
- **🧪 Needs Further Brainstorming** — Exploratory idea with open design questions that must be resolved before planning.
- **⏭️ Deferred (V3 / Later Milestone)** — Intentionally pushed past V2 core development to keep scope clean and manageable.

---

## 1. Intent & V2 Direction

V1 proved the core solo loop. V2 focuses on **fleshing out the core gameplay, presentation, arcade atmosphere, and game variety first** — before focusing heavily on online multiplayer or high-complexity stealth/guard AI.

- **✅ Core-first priority:** Polish pacing, economy, 3D world authenticity, live cabinet screens, physical 3D casino tables, general NPC life, and an expanded game roster before building out full multiplayer or security/stealth systems.
- **✅ Multiplayer posture:** Not an immediate priority, though keeping the architecture clean so multiplayer (and a simple lobby screen) can be layered on without major rewrites remains a core constraint.
- **⏭️ Deferred to later milestone (V3 / V2C):** Security guard pursuit/detention systems, stealing/pickpocketing, disguises, and NPC wagers (all documented in Section 7 so the V2 arcade layout and general NPCs support them cleanly later).

---

## 2. Storyline & Corporate Satire

### ✅ Confirmed Direction
- **Premise:** The arcade is struggling financially. To fake hype and advertise the arcade as a place where *"everyone wins tons of tickets,"* the boss gives you a tiny daily "operating budget" and orders you to play the machines to inflate ticket numbers.
- **Ironic Progression:** Meeting your quota earns you a sarcastic *"raise"* (a tiny budget bump like `+$1.00`) paired with a brutal quota hike — punishing competence by making your job progressively harder.
- **Failure Condition:** Failing to meet the quota angers the boss and gets you **fired**, ending the run.

### 💡 Proposed Flavor Integration
- **Manager NPC dialogue:** Rotating corporate-satire lines on Clock-In, Early Clock-Out, and Quota Misses referencing the arcade's struggling finances and marketing stunts.
- **PA Announcements & Shift Reports:** Frame daily budget bumps as *"Merit Raises"* paired with *"Mandatory Productivity Adjustments,"* and tie random events to corporate cost-cutting or publicity stunts.

---

## 3. Core Loop, Economy & Pacing Revisions

### ✅ Confirmed Requirements
1. **Permanent Team-Wide Upgrades with Aggressive Cost Scaling**
   - Keep upgrades permanent for the current run and team-wide (bought with Tickets only, allowing continual upgrading up to caps).
   - Use the **revised, steeper upgrade cost curve** below as the playtest starting point (all numbers remain in `src/sim/config.ts` for tuning).
2. **1-Life Default for Arcade Minigames**
   - Every regular arcade minigame defaults to **1 life** (with potential exceptions only where a game's design warrants it).
   - **Goal:** Short, fast-paced, engaging plays that encourage moving between machines instead of camping one cabinet for most of a 12-minute shift.
3. **Standardized, Large Minigame Displays**
   - Snake, Brick Breaker, and all future arcade minigames share a **consistent, large viewport display** occupying most of the player's screen (unified responsive frame, header/footer HUD, `Space` to start, `Esc` to exit).
4. **Skill-Based Arcade vs. Dedicated Gambling Split**
   - All regular arcade machines on the main floor are **skill-based** and award **Tickets**.
   - All gambling games (**Blackjack**, **Roulette**, **Slots**) live strictly inside the **Lucky Lounge** gambling area and award **Cash only**.

### ✅ Approved Starting Upgrade Cost Curve *(Tunable via Playtesting)*

| Upgrade | Max Lv | Revised Ticket Cost Curve | Team-Wide Effect |
|---|---:|---|---|
| **Ticket Printer** | 5 | `350 / 700 / 1,300 / 2,400 / 4,200` | `+15%` tickets per level |
| **Deep Pockets** | 5 | `300 / 650 / 1,200 / 2,200 / 3,800` | `+$2.00` daily operating budget per level |
| **Loyalty Card** | 3 | `350 / 850 / 1,800` | Every 5th / 4th / 3rd arcade play is free |
| **Piggy Bank** | 2 | `400 / 1,000` | Unspent cash carryover `75%` / `100%` |
| **Spare Change** | 3 | `250 / 650 / 1,400` | `15% / 25% / 35%` entry fee refund chance |
| **Double Trouble** | 2 | `500 / 1,200` | First 1 / 2 arcade plays each shift pay `2×` tickets |

### 💡 Proposed Event Expansion
- Expand beyond the 3 V1 events (*Happy Hour*, *Inflation*, *High Stakes*) to ~8 events (e.g., *Jackpot Night*, *Power Outage*, *Free Samples*, *Corporate Greed*, *One-Hit Wonder*) with multi-event stacking on later shifts and conflict guards preventing impossible combos.

---

## 4. 3D Arcade World, Live Screens & Physical Casino Tables

### ✅ Confirmed Requirements
1. **Larger, Authentic Multi-Zone Arcade Layout**
   - Replace the V1 `16m × 12m` square room with a larger, authentic arcade floor plan:
     - **Front Lobby & Counter:** Manager NPC, Prize Counter terminal, Overhead LED Quota Board, Time Clock.
     - **Main Arcade Floor:** Aisles/islands of skill-based retro arcade cabinets with neon lighting and retro carpet.
     - **The Lucky Lounge (Dedicated Gambling & Sketchy Hub):** Distinct darker red/gold zone housing **Blackjack**, **Roulette**, **Slots**, the **Loan Shark** (gambling boss), and space for future shady vendors.
     - **Arcade Bathroom:** Built into the floor plan as a real room (serving as the location for changing clothes / equipping disguises in a later milestone).
   - Continue routing all 3D props through `AssetRegistry` so custom Blender `.glb` models swap in cleanly.
2. **Live Physical Arcade Cabinet Screens**
   - Physical 3D arcade cabinet screens render the active minigame in real time (not just static/looping attract art), so teammates in multiplayer can walk up behind a cabinet and watch live without entering the minigame.
3. **Physical 3D Seated Casino Tables**
   - Walk up to an available seat at Blackjack (and future table games like Roulette) and press `[E]` to sit down.
   - Camera smoothly frames the felt; both the **dealer's cards** and **all seated players' cards** are physically rendered as 3D objects on the table.
   - Compact bottom-bar HUD handles wagers and actions so the 3D table stays front and center.
   - Built as a **reusable Seated Table Framework** so friends can sit together and play simultaneously against the house when multiplayer is added.

### 💡 Proposed Technical Design
- **Live Cabinet Screens:** Render each minigame to an offscreen `<canvas>` bound directly to the cabinet mesh's `THREE.CanvasTexture` (`needsUpdate = true` while playing) and mirrored inside the standardized large viewport overlay.
- **Seated Table Framework:** Each casino table defines `SeatAnchor` transforms (`position`, `lookTarget`, `cardSlots[]` / `betZones[]`) so Blackjack and Roulette share seat join/leave camera transitions, 3D felt rendering, and future multiplayer seat occupancy.

---

## 5. V2 Expanded Game Roster

### ✅ Confirmed V2 Game Targets
- **5 new skill-based arcade games** (bringing total arcade machines from 2 → **7**, all 1-life default, short & fast-paced, Tickets only).
- **2 new gambling games** in the **Lucky Lounge** (bringing total casino games from 1 → **3**, Cash only):
  - **Roulette** (physical 3D table with spinning wheel & betting felt; supports simultaneous multi-seat betting)
  - **Slots** (physical 3D slot cabinets inside the Lucky Lounge)

### ✅ Finalized V2A Skill-Based Arcade Additions (5 New Cabinets → 7 Total)
All 5 share the standardized large viewport, 1-life default, `Space`-to-start, live 3D cabinet screen mirroring, and `$1.00` base cost (Tickets only):
1. **Space Shooter** *(Galaga / Space Invaders-style)* — Move left/right, shoot descending alien waves; 1 hit = game over, escalating waves.
2. **Whack-a-Mole** — 45-second timed reflex frenzy; hit pop-up targets with mouse clicks or `QWE/ASD/ZXC` grid; streak multiplier, hitting a bomb ends the run early.
3. **Stack Attack** — Fast 1-button (`Space`) timing stacker; each layer speeds up; miss = instant end, exponential ticket payout for higher floors.
4. **Laser Dodge** — Fast top-down survival dodger (`WASD`/Arrows) with telegraphed laser sweeps & bonus ticket orbs; 1 hit = game over.
5. **Pong Blitz** — High-speed 1-life rally against an escalating AI paddle; every return increases ball speed and awards tickets, with streak bonuses.

---

## 6. General NPCs (V2) & Multiplayer Lobby (V2B)

### ✅ Confirmed for V2: General NPC Mechanics
- Populate the arcade with low-poly **Customer NPCs** who roam the floor, walk up to arcade cabinets and play them (creating a natural *"distracted"* state), and hang out in the Lucky Lounge.
- Add the **Loan Shark NPC ("Frank")** inside the **Lucky Lounge** as a non-interactive atmospheric presence (gambling boss flavor only — interactive loan mechanics are explicitly deferred to a later milestone).
- Keep NPCs cleanly architected (navigation waypoints, state machine: `roaming | playing_machine | lounging`) so later stealing, witness alerts, and NPC wagers bolt straight onto them without rewrites.

### ✅ Confirmed Direction for Multiplayer *(Lower Priority — V2B)*
- **Not an immediate priority:** Flesh out the solo core loop, larger arcade, games, and NPCs first; layer multiplayer on cleanly afterward (or opportunistically if low-friction).
- **Basic Lobby Screen:**
  - **Start New Game / Play Solo**
  - **Play with Friends** (host private lobby with join code)
  - **Join Lobby** (enter join code)
- **Server-authoritative Node.js + Colyseus:** Extract `src/sim/` into `packages/sim/` shared by server and client; 1–4 players, individual cash wallets, shared ticket pool/quota/upgrades/events, employee avatars, live cabinet screen spectating, multi-seat casino tables, cash transfers, and multi-employee Shift Reports.

---

## 7. Stealing, Security Guards, Disguises & NPC Wagers

> **Status: ⏭️ Deferred to V3 / Later Milestone**  
> Security guards, stealing/pickpocketing, disguises, and NPC wagers are explicitly deferred past V2 so the core arcade, games, and general NPCs land cleanly first. The design direction and open questions below are captured now so V2's layout (Lucky Lounge, Bathroom) and NPC system stay compatible.

### ✅ Confirmed Design Direction (For Future Implementation)
1. **Pickpocketing NPCs (Timing Minigame)**
   - Hold `E` while standing behind an NPC to initiate pickpocketing.
   - Displays a **rectangular horizontal timing bar** divided into sections representing different cash/ticket rewards; an indicator sweeps left-to-right and the player presses `Space` to stop it on a section.
   - Players can only steal a **percentage** of an NPC's cash/tickets (default **10%**, with future upgrades increasing it to **25%** and **50%**).
   - Distracted NPCs (playing arcade machines) have a lower chance of detecting the player.
   - If caught by the NPC, they turn around, detain the player, or alert security guards with the player's description.
2. **Security Guard Behavior**
   - Patrol/roam the arcade like regular NPCs, but in much smaller numbers.
   - **Pursuit AI:** Direct line of sight to a wanted player → sprint directly toward them with **unlimited stamina**. If line of sight is broken → move to the player's **last known location**.
   - **Memory:** Once security has a player's description, they remember it for the **remainder of the shift** unless the player changes their appearance.
3. **Disguises & Enclosed Restroom Stalls**
   - Players use the **enclosed arcade restroom** (with interactive entrance door and individual interactive stall doors) to privately change clothes and equip disguises inside a stall.
   - Changing clothes does **NOT** stop an active pursuit if a security guard still has direct line of sight.
   - **Witnesses & Guard Questioning (New V3 Idea):** If an NPC witnesses a player changing disguises, that NPC can report it to security; security guards can question NPCs about whether they've seen a particular person.
4. **Lucky Lounge Sketchy Ecosystem**
   - **Loan Shark** sits in the Lucky Lounge as the gambling boss.
   - A **Shady Vendor NPC** in the Lucky Lounge sells disguises in exchange for Cash.
5. **Team Bailouts**
   - **Team bailouts remain a feature** as an alternative to sitting in timeout for the remainder of the shift.

### 🧪 Needs Further Brainstorming (Before V3 Planning)
1. **Caught-Stealing Penalty & Balancing:**
   - Earlier idea: guard forces a penalty minigame with a score threshold (pass → keep playing; fail → timeout for rest of shift), while always returning stolen loot + losing tickets.
   - **Open:** Should the ticket fine be **half of the team's tickets** or a **fixed amount** (e.g., `1,000` tickets)? How should the penalty minigame interact with **team bailouts** (e.g., failing the minigame puts you in timeout, where teammates can still pay bail to free you)?
2. **Skimming Coins from Arcade Machines:**
   - Finding or acquiring a special key to skim coins from machines — how the key is obtained, what the skimming interaction/risk looks like, and cooldown/limits are still open.
3. **Disguise Acquisition:**
   - Winning shirts/sunglasses/accessories from a **claw machine** vs. buying disguises for Cash from the **Lucky Lounge vendor** (or combining both).
4. **NPC Wagers:**
   - Deferred to V3; exact wager challenges (chess puzzles, air hockey, etc.) and cash stakes TBD.

---

## 8. Recommended Milestone Roadmap

| Milestone | Scope | Status |
|---|---|---|
| **V1 (Shipped on `main`)** | Solo core loop, small 3D room, Snake, Brick Breaker, Blackjack (2D overlay), 6 team-wide upgrades, 3 events, Shift Report, sprint/jump. | ✅ Complete & pushed |
| **V2A — Core Feel, Larger Arcade, Live Screens, 3D Casino & NPCs (Solo)** | Larger multi-zone arcade (with Lucky Lounge & Bathroom), struggling-arcade storyline/Manager/PA flavor, revised aggressive upgrade costs, 1-life default & standardized large minigame viewport, live real-time 3D cabinet screens, physical 3D seated Blackjack + **Roulette** + **Slots**, **5 new skill-based arcade games**, and **general roaming/playing NPCs** + Loan Shark presence. | 📋 Next to plan |
| **V2B — Online Co-op Multiplayer (Colyseus)** | Basic Lobby screen (Solo / Play with Friends / Join Code), `packages/sim` + Colyseus server, 1–4 player avatars, live cabinet screen spectating, simultaneous multi-seat casino tables, cash transfers, multi-employee Shift Reports. | 🔜 After V2A |
| **V3 — Stealth, Stealing, Security Guards, Disguises & NPC Wagers** | Resolve Section 7 open questions, then build pickpocketing timing bar, coin skimming, patrolling/pursuing security guards, bathroom disguises, penalty minigame + team bailouts, and NPC wagers. | ⏭️ Deferred |

---

## 9. V2A Readiness

All V2A design questions are settled:
- **5 new skill-based arcade games:** Space Shooter, Whack-a-Mole, Stack Attack, Laser Dodge, and Pong Blitz (plus revised 1-life Brick Breaker and Snake = 7 total).
- **2 new Lucky Lounge gambling games:** Roulette and Slots (plus physical 3D seated Blackjack = 3 total).
- **Loan Shark ("Frank"):** Non-interactive NPC hanging out in the Lucky Lounge in V2A; interactive loans deferred.
- **V2B (Multiplayer)** and **V3 (Stealing, Security Guards, Disguises, NPC Wagers)** remain cleanly scoped for subsequent milestones.
