# Pay to Work — V1 MVP Requirements & Design Document

**Date:** 2026-12-21  
**Status:** Ready for Review & Approval  
**Working Title:** *Pay to Work*  
**Scope:** Version 1 (Solo Core Loop MVP)

---

## 1. Intent & Why

*Pay to Work* is a first-person 3D arcade survival roguelite wrapped in corporate satire. You play as the world's most underpaid arcade employee whose job is to spend a meager "company-issued operating budget" playing arcade machines to hit an escalating daily ticket quota. Meet the quota to keep your job for another shift; fall short and you're fired.

The full long-term vision is a 1–4 player cooperative multiplayer game (inspired by *Lethal Company*'s quota pressure and comedy) with pickpocketing, security detention/bail, a loan shark, NPC wagers, and many minigames.

**Why V1 is solo-only:** Before building networking, NPC AI, and chaos systems, V1 focuses exclusively on proving and balancing the **core gameplay loop**—walking a 3D arcade in first-person, deciding between skill games and Blackjack, buying team-wide upgrades with tickets, adapting to random shift events, and surviving escalating quotas.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (V1)
- Deliver a complete, replayable first-person 3D arcade roguelite loop in the browser.
- Make every arcade play feel tense and meaningful through tight economy design (cash vs. tickets, carryover tradeoffs, escalating quotas).
- Include 2 skill-based arcade machines (**Snake**, **Brick Breaker**) and 1 casino table (**Blackjack**) that cleanly separate ticket generation from cash generation.
- Support team-wide run upgrades, 3 distinct random shift events, and a comedic end-of-shift employee performance report.
- Structure the codebase so that (a) Blender `.glb` models can replace procedural placeholders without touching gameplay code, (b) V2 online multiplayer (Node.js + Colyseus) can reuse the simulation core directly, and (c) future desktop/Steam packaging (e.g., Electron/Tauri) requires minimal changes.

### Non-Goals (Deferred to V2+)
- Online multiplayer, private lobbies, join codes, spectating, cash transfers, and player-count quota scaling.
- Pickpocketing, security guards, detention, and bail.
- Loan shark ("Frank") and NPC wager challenges.
- Environmental arcade changes (new rooms, moving machines, traveling vendors).
- Additional minigames beyond Snake, Brick Breaker, and Blackjack.
- Single-use consumables, cosmetics, achievements, persistent high-score leaderboards, and audio voice chat.
- Custom Blender art assets (V1 uses clean procedural low-poly geometry with a GLB loader ready for drop-in models).

### Anti-Goals (Explicitly Excluded)
- No character classes or asymmetric player abilities.
- No permanent between-run stat progression (roguelite runs reset cleanly).
- No scripted boss nights or predetermined milestone nights.
- No survival meters (hunger, stamina, energy).
- No buying upgrades with cash or earning tickets directly from casino games (keeps the two-currency loop sharp).

---

## 3. Constraints

- **Platform:** Runs in modern desktop web browsers (Chrome, Firefox, Edge) using keyboard + mouse (Pointer Lock for first-person look).
- **Performance:** Smooth 60 FPS on integrated graphics; lightweight procedural 3D scene and 2D Canvas minigames.
- **Tunable Economy:** Every balance parameter (shift duration, quota curve, budgets, machine costs, ticket payouts, upgrade costs/caps, event modifiers) must live in a single configuration module so playtesting adjustments don't require hunting through game code.
- **V2 Multiplayer Readiness:** All game state and economy rules must be engine-agnostic and serializable (plain TypeScript objects, deterministic state transitions via explicit actions) so the simulation layer can move onto a Colyseus server in V2.
- **Desktop / Steam Readiness:** Avoid browser-only assumptions that break in a desktop wrapper (no hard dependency on external web CDNs at runtime; clean fullscreen/pointer-lock handling; local storage abstracted behind a small persistence interface if used later).

---

## 4. Architectural Approaches Considered

### Approach A — Single Vite + TypeScript App with a Decoupled Simulation Core *(Selected)*
- **Structure:** One Vite + TypeScript app using Three.js + Rapier (`@dimforge/rapier3d-compat`), with all economy, shift, upgrade, event, and Blackjack rules isolated in a pure TypeScript `src/sim/` module.
- **Tradeoffs:** Fastest V1 iteration and zero server setup friction while tuning the economy, while keeping V2 Colyseus migration clean because `src/sim/` has zero DOM/Three/Rapier dependencies.

### Approach B — Full-Stack Monorepo with Local Colyseus Server from Day One
- **Structure:** Separate `client/`, `server/`, and `shared/` packages where even V1 solo play connects to a local Colyseus room.
- **Tradeoffs:** Eliminates the V2 server migration step, but slows down V1 development and balance iteration with two processes and client/server synchronization overhead before the core loop is even proven.

### Approach C — Lightweight Client Without Rapier in V1
- **Structure:** Same single Vite + TypeScript + `sim/` app as Approach A, but uses hand-rolled 2D AABB box collision instead of Rapier WASM.
- **Tradeoffs:** Lighter bundle and simpler initial setup for a flat room, but would require introducing Rapier later when physics minigames or richer 3D interactions are added.

**Why Approach A was chosen:** The user prioritized fast iteration and balancing of the solo core loop in V1 while keeping the Three.js + Rapier + Blender-ready stack and a clean path to V2 Colyseus multiplayer.

---

## 5. Gameplay Loop & Rules

### 5.1 Run Structure
A run consists of an endless sequence of **Shifts** (Shift 1, Shift 2, ...). Each shift has three phases:

1. **Pre-Shift (No Timer)**
   - Player spawns in the arcade before the doors open.
   - Daily operating budget is added to Cash (on top of carried-over cash from the previous shift).
   - Today's quota and active random event (if any) are displayed via a corporate PA notice and on the overhead LED Quota Board.
   - Player may walk to the **Prize Counter** to buy **team-wide upgrades** with Tickets.
   - Arcade machines and Blackjack are locked during Pre-Shift.
   - Player interacts with the **Manager NPC** (or Time Clock behind the front counter) to **Clock In** and start the shift.

2. **Active Shift (12:00 Real-Time Countdown)**
   - **Shift duration:** **12 minutes** (`720` seconds, user decision, configurable in `src/sim/config.ts`), displayed as an in-game 9:00 AM–5:00 PM clock plus a real-time MM:SS countdown.
   - Player walks freely in first-person, spending Cash to play **Snake**, **Brick Breaker**, or **Blackjack**.
   - **Early Clock-Out:** Once `tickets >= quota`, the player can return to the Manager NPC at any time to **Clock Out Early** and immediately end the shift, or keep playing to bank extra tickets before time runs out.
   - **Bankruptcy Check *(agent proposal)*:** If the player has less cash than the cheapest available action (cheapest arcade machine or $1 Blackjack bet) AND `tickets < quota` AND no free plays remaining (e.g., from Loyalty Card), show a clear **"Out of Funds — Report to Manager to Clock Out"** banner (and allow clocking out at the Manager immediately) so the player is never forced to wait out the remaining clock when mathematically stuck.
   - **Timer Expiry:** When the clock hits `0:00`, any active minigame is immediately ended (awarding whatever tickets/winnings were earned up to that moment; an unfinished Blackjack hand returns the current bet) and shift evaluation runs automatically.

3. **Shift Evaluation & End-of-Shift Report**
   - **Quota Met (`tickets >= quota`):**
     - Deduct `quota` from the shared Ticket pool.
     - **100% of excess tickets** carry over to the next shift.
     - **50% of unspent cash** carries over by default (modifiable up to 100% via the *Piggy Bank* upgrade), rounded down to the nearest `$0.50`.
     - Display the **End-of-Shift Employee Performance Report** (see Section 5.6).
     - Clicking **Next Shift** transitions to the next shift's Pre-Shift.
   - **Quota Missed (`tickets < quota`):**
     - Player is **Fired** — Run Over.
     - Display the **Termination Notice / Run Summary** (shifts survived, total tickets earned, total cash gambled, final satirical HR remark) with a **Start New Run** button.

### 5.2 Economy & Starting Balance Numbers
*(Currency model and carryover rules are user decisions; exact numeric tables below are agent starting proposals based on the prior brainstorming session, intended to be tuned via playtesting.)*

- **Two currencies only:**
  - **Cash (`$`)**: Stored in cents internally (displayed as `$X.XX`, e.g., `$10.00`, supporting `$0.50` half-price costs). Spent on arcade machines and Blackjack bets. Never used for upgrades.
  - **Tickets (`🎟️`)**: Integer shared pool. Pays daily quotas and buys team-wide upgrades.

#### Quota & Daily Budget Curve (Solo Baseline)

| Shift | Base Daily Budget | Ticket Quota | Notes |
|---:|---:|---:|---|
| 1 | `$10.00` | `500` | Onboarding shift (no random event) |
| 2 | `$10.00` | `650` | Random events begin |
| 3 | `$11.00` | `850` | |
| 4 | `$11.00` | `1,100` | |
| 5 | `$12.00` | `1,500` | |
| 6 | `$12.00` | `1,900` | |
| 7 | `$13.00` | `2,400` | |
| 8 | `$13.00` | `3,000` | |
| 9 | `$14.00` | `3,800` | |
| 10 | `$15.00` | `5,000` | |
| 11+ | `+$1.00` every 2 shifts | `previous × 1.28` (rounded to nearest `50`) | Endless scaling |

### 5.3 Arcade Minigames & Casino (V1 Roster)
*(Game roster is a user decision; entry costs, scoring formulas, and exact rules below are agent starting proposals.)*

All three games run inside a 2D Canvas/UI cabinet overlay when the player interacts (`E`) with the corresponding 3D machine. Pressing `Esc` exits back to the 3D arcade (forfeiting an in-progress arcade run with no refund; in Blackjack, `Esc` is only allowed between hands).

#### 1. Snake (Arcade Machine)
- **Base Cost:** `$1.00`
- **Controls:** `WASD` or Arrow keys.
- **Rules:** Classic grid Snake (`20×20` grid). Starts at length 3, speeds up slightly as length grows. Ends on wall/self collision or shift timer expiry.
- **Ticket Payout:** `15 🎟️` per food eaten, plus milestone bonuses (`+50 🎟️` at 10 food, `+100 🎟️` at 20 food). Typical play: ~30–180 tickets.

#### 2. Brick Breaker (Arcade Machine — Atari Breakout-style)
- **Base Cost:** `$1.00`
- **Controls:** `A/D` or Left/Right arrows (and optional mouse horizontal movement) to move paddle; `Space` to launch ball.
- **Rules:** 3 lives. Multi-row colored brick grid (5 rows × 10 columns). Clearing all bricks spawns a fresh, slightly faster board. Ends when all 3 lives are lost or shift timer expires.
- **Ticket Payout:** `2 🎟️` per bottom-row brick, `3 🎟️` per middle-row brick, `4 🎟️` per top-row brick, plus `+50 🎟️` per full board clear. Typical play: ~40–200 tickets.

#### 3. Blackjack (Casino Table — Lucky Lounge)
- **Currency:** Pays **Cash only** (never Tickets).
- **Wagers:** `$1.00`, `$2.00`, `$5.00`, or **All-In** (rounded down to `$0.50`; minimum `$1.00`).
- **Rules:** 6-deck shoe (reshuffles when <25% cards remain). Dealer stands on all 17s. Natural Blackjack pays **3:2** (rounded to nearest `$0.50`). Actions: **Hit**, **Stand**, **Double Down** (available on first two cards if player has enough cash to match the bet). No splitting or insurance in V1.

### 5.4 Team-Wide Upgrades (V1 Starter Set)
*(All upgrades being team-wide, ticket-only, permanent for the run, and stackable with caps are user decisions; the specific 6 starter upgrades and numbers below are agent proposals adapted from the prior brainstorming session.)*

All 6 upgrades are visible at the **Prize Counter** during Pre-Shift so every build synergy can be tested easily in V1.

| Upgrade | Max Lv | Ticket Cost per Level | Team-Wide Effect |
|---|---:|---|---|
| **Ticket Printer** | 5 | `250 / 400 / 600 / 850 / 1,200` | `+15%` tickets from all arcade machines per level (multiplicative with events, additive across levels: `+15%` to `+75%`) |
| **Deep Pockets** | 5 | `200 / 350 / 550 / 800 / 1,100` | `+$2.00` daily operating budget per level (`+$2` to `+$10`) |
| **Loyalty Card** | 3 | `200 / 450 / 800` | Every **5th / 4th / 3rd** arcade play is free |
| **Piggy Bank** | 2 | `250 / 500` | Unspent cash carryover increases from `50%` → `75%` → `100%` |
| **Spare Change** | 3 | `150 / 350 / 650` | `15% / 25% / 35%` chance to refund an arcade machine's entry fee after playing |
| **Double Trouble** | 2 | `350 / 700` | First **1 / 2** arcade plays each shift pay `2×` tickets |

**Modifier Stacking & Counter Rules *(agent proposal)*:**
- **Team-Wide Counters:** Because all upgrades are team-wide, **Loyalty Card**'s play counter and **Double Trouble**'s per-shift play counter are tracked on the shared team/run state (identical to per-player in V1 solo, and team-shared in V2 multiplayer).
- **Machine Cost:** `baseCost × eventCostMultiplier`, rounded to nearest `$0.50` (minimum `$0.50`, unless made free by Loyalty Card).
- **Ticket Payout:** `Math.round(baseTickets × (1 + 0.15 × ticketPrinterLevel) × eventTicketMultiplier × (isDoubleTrouble ? 2 : 1))`.

### 5.5 Random Shift Events (V1 Starter Set — 3 Events)
*(3 events for V1 is a user decision; the specific 3 events below are agent proposals chosen to exercise Positive, Negative, and Wildcard categories.)*

- **Shift 1:** No event (baseline onboarding).
- **Shift 2+:** 1 event randomly selected from the pool (avoiding repeating the exact same event twice in a row).

| Event | Type | PA Announcement | Mechanical Effect |
|---|---|---|---|
| **Happy Hour** | Positive | *"Management has accidentally discounted all cabinets. Please do not tell accounting."* | All arcade machines cost `0.5×` (`$1.00 → $0.50`). |
| **Inflation** | Negative | *"Due to market conditions, coin slots now require 50% more optimism and cash."* | All arcade machines cost `1.5×` (`$1.00 → $1.50`). |
| **High Stakes** | Wildcard | *"Corporate has cranked the voltage. Double the entry fee, 2.5× the tickets."* | All arcade machines cost `2×` (`$1.00 → $2.00`) and pay `2.5×` tickets. |

### 5.6 End-of-Shift Employee Performance Report
Displayed after every successful shift before advancing to the next Pre-Shift. Shows:
- **Shift Summary:** Shift number, Quota met, Excess tickets banked, Cash carried over, Time remaining.
- **Employee Metrics:** Tickets earned this shift, Arcade games played (breakdown by Snake / Brick Breaker), Blackjack net cash won/lost, Free plays / refunds triggered.
- **Satirical Employee Title** (selected deterministically by highest-priority matching rule from shift stats, e.g.: *High Roller* if net Blackjack profit ≥ `$10`, *Problem Gambler* if net Blackjack loss ≥ `$5`, *Snake Charmer* / *Wall Breaker* if ≥75% tickets came from one game, *Overachiever* if tickets ≥ `1.5×` quota, *Bare Minimum* if within 5% of quota, *Clock Watcher* if clocked out with >6 minutes left, fallback *Adequate Cog*).

---

## 6. First-Person 3D World & Presentation

### 6.1 Arcade Layout
A single navigable rectangular arcade room (~`16m × 12m`, ceiling `4m`) with dark patterned carpet, neon accent strips, and four clear landmarks:
1. **Front Counter (North wall):**
   - **Manager NPC** behind the counter (interact to Clock In during Pre-Shift, or Clock Out during Shift).
   - **Prize Counter Terminal** next to the Manager (interact during Pre-Shift to open the Upgrade Shop).
   - **Overhead LED Quota Board** displaying current Shift, Clock, and `Tickets / Quota` directly in the 3D world.
2. **Main Arcade Floor (Center/West):**
   - **Snake Cabinet** (green neon glow, live/animated 2D screen texture).
   - **Brick Breaker Cabinet** (cyan/magenta neon glow, live/animated 2D screen texture).
   - **Decorative "OUT OF ORDER" Cabinets** along the walls so the space feels like a real arcade without confusing which machines are playable.
3. **The Lucky Lounge (East/Back corner):**
   - Distinct darker alcove with warm red/gold lighting and a neon sign.
   - **Blackjack Table** (green felt table + dealer placard).

### 6.2 First-Person Controls & HUD
- **Movement:** `WASD` to walk, mouse to look (Pointer Lock active while walking).
- **Physics:** Rapier kinematic/dynamic capsule controller for smooth collisions against walls, counter, cabinets, and tables (no getting stuck on corners).
- **Interaction:** Center crosshair dot; looking at an interactable within `2.8m` highlights it and shows a bottom-center prompt (e.g., `[E] Play Snake — $1.00`, `[E] Prize Counter (Upgrades)`, `[E] Talk to Manager`).
- **HUD (Minimal):**
  - Top-left: **Cash (`$X.XX`)** and **Tickets (`X / Quota 🎟️`)**.
  - Top-center: **Shift #**, **In-game Time / Countdown (`12:00`)**, and **Active Event badge** (when an event is active).
  - `Esc`: Opens Pause Menu (Resume, Mouse Sensitivity, Master Volume, Restart Run) when walking; exits minigame when at a machine.

### 6.3 3D Assets & Audio
- **3D Models:** V1 renders clean, stylized procedural low-poly Three.js meshes (cabinets, counter, Blackjack table, boxy low-poly Manager NPC). All placeable props go through a small `AssetRegistry` that can swap any mesh ID for a Blender `.glb` file via `GLTFLoader` without changing world or gameplay code.
- **Audio:** Lightweight Web Audio API synthesizer (`src/audio/`) for UI clicks, coin insert, ticket payout jingle, Snake eat/crash, Brick Breaker bounce/break, Blackjack card deal/win/lose, PA chime, and shift bell.

---

## 7. Software Architecture (Approach A)

```text
src/
  sim/                  # Pure TypeScript — ZERO Three.js / Rapier / DOM imports
    config.ts           # All balance tables (quotas, costs, payouts, upgrades, events)
    types.ts            # Serializable GameState, Action, ShiftReport types
    engine.ts           # Pure state transitions (reducer / action handlers)
    blackjack.ts        # Pure Blackjack deck, hand evaluation, dealer AI
    events.ts           # Event selection & modifier helpers
    report.ts           # End-of-shift metrics & satirical title evaluation
  world/                # Three.js + Rapier 3D arcade
    scene.ts            # Renderer, camera, lighting, arcade room geometry
    physics.ts          # Rapier world, static colliders, first-person capsule controller
    assets.ts           # Procedural mesh builders + GLTF/GLB swap hook
    interactables.ts    # Raycasting, highlight state, machine/NPC triggers
    quotaBoard.ts       # Dynamic CanvasTexture for the overhead LED board
  minigames/            # Self-contained 2D Canvas/DOM overlays
    types.ts            # Shared MinigameController interface
    snake.ts            # Snake 2D Canvas implementation
    brickBreaker.ts     # Brick Breaker 2D Canvas implementation
    blackjackView.ts    # Blackjack UI/Canvas wired to src/sim/blackjack.ts
  ui/                   # Lightweight HTML/CSS overlays
    hud.ts              # Cash, tickets/quota, timer, event banner, interaction prompt
    upgradeShop.ts      # Pre-Shift Prize Counter modal
    shiftReport.ts      # End-of-Shift Employee Report & Fired/Game Over modals
    pauseMenu.ts        # Pause, sensitivity, volume, restart
  audio/
    sfx.ts              # Procedural Web Audio API sound effects
  main.ts               # App bootstrap, game loop, wiring sim <-> world <-> minigames <-> UI
```

**Multiplayer-Ready State Schema *(agent call)*:**
- Even though V1 is solo-only, `src/sim/` models per-player fields under `players: Record<PlayerId, PlayerState>` (with a single `"local"` player in V1) for individual cash wallets, active Blackjack sessions, and per-player shift stats, while shared state (ticket pool, quota, timer, active events, team-wide upgrades and upgrade counters) sits at the run/shift root. Every player-initiated action carries a `playerId`. This adds negligible V1 complexity while letting `src/sim/` move directly onto a Colyseus server in V2 without rewriting types, actions, or tests.

**Testing Strategy:**
- `src/sim/` is unit-tested with **Vitest** (economy math, carryover rounding, upgrade stacking & caps, event modifiers, Blackjack rules/payouts, shift transitions, bankruptcy detection, report title logic).

---

## 8. What's Left to the Builder

The builder has full freedom on:
- Exact 3D coordinates, neon color palette, carpet pattern, and lighting values inside the arcade room.
- Procedural low-poly geometry details for cabinets, counter, Manager NPC, and Blackjack table.
- Exact visual styling of the 2D Snake, Brick Breaker, and Blackjack overlays and HUD CSS.
- Exact Web Audio synthesized waveforms/frequencies for sound effects.
- Exact wording of satirical HR termination messages and PA flavor text.
- Internal helper decomposition and Vitest test file organization.
