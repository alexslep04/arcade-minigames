# Pay to Work — V4 Design: Staff, Power and the Floor

**Date:** 2026-12-25
**Status:** Approved (2026-12-25). Plans: `docs/superpowers/plans/2026-12-25-pay-to-work-v4{a..f}.md`
**Merges:** the V3D design ([back of house](2026-12-24-pay-to-work-v3d-design.md)) with the user's 2026-12-25 change list. V3D is not built separately; this document replaces it. Where the two disagreed, the user's answers below decide.
**Depends on:** V3A–V3C2 (all merged to main).
**Series:** V3A → V3B → V3B2 → V3C → V3C2 → **V4A → V4B → V4C → V4D → V4E → V4F**

Lines marked *(controller call)* were filled in during brainstorming. The user can overrule any of them.

---

## 1. Intent

The arcade should feel like a real, staffed workplace that you can rob in planned ways.
- **Work:**
  - more odd jobs that make sense: trash, a broken jukebox, empty vending machines, soap, a blocked toilet
  - a maintenance room that works like a real back room
  - drinks that give small, short boosts
- **Crime:**
  - the staff wing from V3D: the manager's safe, the prize stockroom, the evidence locker. The wing is yours to walk as staff; the security room, the electrical room and the manager's office need a keycard
  - two big planned tools: **cutting the power** and **killing the cameras**
- **The floor:**
  - people no longer walk through each other
  - guards follow up on where they last saw you
  - maintenance workers keep the place running, including fixing the power you cut
- **Polish:** fixes the user noticed in play, four new arcade games, and a furnished casino.

**Success looks like:**
- A blackout is a heist you set up. You lift a keycard, get the clippers, pick your moment, then use the dark window before a worker fixes it.
- The arcade looks busy and physical: NPCs step around each other and around you.
- Every new job can be found and finished without guessing. (The glasses hand-in is the cautionary example.)

**Anti-goals:**
- A heist so safe it gets done every shift.
- Doors or bodies that soft-lock the player.
- A power cut that makes every crime free. Only pickpocketing loses its bystander witnesses; other crimes are still seen at short range.
- Guards locked out of anything except stall doors.
- Losing frame rate: 55 fps or more with every system on.

---

## 2. Approaches

- **Relationship to V3D (user's choice: merge).** V3D's staff wing, keycard, safe, stockroom, evidence locker and casino restroom stay. The user's electrical room, power outage and camera sabotage replace V3D's breaker blackout. V3D's guard loot roll becomes one pickpocket bar with bust zones between the loot zones.
- **Bodies (user's choice: bodies plus steering).** Every NPC gets a solid body that the player cannot walk through. NPCs steer apart, keep to lanes on shared paths, and take turns at doorways. Rejected: bodies only, where NPCs still overlap each other, and full crowd simulation, which costs too much for about 40 agents.
- **Slices (user's choice):** six slices, each shippable alone, in this order:
  - **V4A:** fixes and floor
  - **V4B:** maintenance and drinks
  - **V4C:** new games
  - **V4D:** people
  - **V4E:** staff wing
  - **V4F:** lights out

  The outage comes last because it needs the workers (V4D) and the keycard and staff wing (V4E).

---

## 3. Requirements

### V4A — Fixes and floor

**A1 Collect Glasses.**
- Today all three glasses sit on one table, and the hand-in is an unlabelled tray. The job now spreads its 3 glasses over **3 different Token Tap spots**: tables, the bar end, booths.
  - The job picks one of several predefined spread layouts.
  - This keeps one target draw per job, so seeded runs keep their draw count *(controller call)*.
- **Handing them in:**
  - **While carrying all 3:** the bartender's prompt becomes `[E] Hand Over Glasses (3/3)` and completes the job.
  - **With fewer than 3:** he keeps `[E] Order Drinks`, and the HUD hint reads `Bring all 3 glasses to the bartender (n/3)`.
  - The tray prop goes.
- **Job board text:** `Collect 3 glasses in the Token Tap and hand them to the bartender (n/3)`.

**A2 Visual and audio fixes.**
- **Desk monitor:** remove the small monitor on the manager's counter.
- **Hair flicker:** no character's hair may share a face with its head. Move the manager's and bartender's hair at least 1 cm proud of, or behind, every head face, and check every humanoid builder for the same fault.
- **Claw machines:**
  - The aiming hum is a continuous drone today. Cut it to about a quarter of its loudness, and fade it out after 3 s of no movement.
  - Halve the drop and grab sounds.
  - No claw sound may be louder than the other games' sounds.

**A3 Tickets.**
- There is no daily ticket allowance. Tickets over the quota carry into the next shift.
- Only **half** carry over now: `floor(excess × 0.5)`, a fixed rate. The Piggy Bank upgrade stays cash-only *(controller call)*.
- The shift report shows `Tickets carried over: X (half of your extra Y)`.

**A4 Stalls.**
- Today there is about 0.7 m between the toilet and the stall door.
- Extend every stall in both restrooms backward by about 0.6 m, moving the annex back walls out, for about 1.3 m clear.
- Nav, stall nodes, colliders and occluders move with them.

**A5 The South Hall row.**
- The three-cabinet row between the Token Tap side and the south restroom door (z 14.5, x -7.3 to -3.7) gets a 2.25 m spine wall behind it, like the islands.
- It also gets **two new cabinet slots** on the spine's south side, facing the snack lounge. Their position is the builder's choice, clear of the booths and nav.
- Total slots go from 46 to **48**, used in V4C.

**A6 Casino furnishing.**
- **Frank** is rebuilt on the humanoid rig that Dez uses and **sits** in an armchair in his corner, (26.7, 14.4), with a small side table. His interactions are unchanged.
- **Corner couch:** an L-shaped couch with a coffee table in the opposite (NW) corner, about x 17.4–21, z -17 to -13.5, clear of blackjack 0 and the nav. Customers may lounge on it, using the lounging activity *(controller call)*.
- **More furnishing** *(controller call; the builder picks positions)*:
  - neon card-suit wall signs on the east and north walls
  - carpet runners along the two aisles
  - potted palms in the free corners
  - a drinks cart beside the VIP table
  - wall sconces
- Every solid piece gets a collider and an occluder, and every nav edge stays walkable.

**A7 Two disguises.**
- The player carries the uniform plus up to **two** disguises, worn or not.
- **Refusal text:** `You're already carrying two disguises. Store one in your locker first.` This applies to the claw, Dez's disguise rows and taking one from the locker.
- The wardrobe offers the uniform and both carried disguises.

### V4B — Maintenance and drinks

**B1 The maintenance room.**
- About **twice** today's floor area, about 3.5 × 2.9 m now. It grows into the free space behind the North wall (north, and east up to but clear of the entrance frame). The builder confirms the footprint.
- It keeps its door. Customers never enter.
- **Contents:**
  - **Key board.** Labelled hooks: `CABINET KEY`, which moves here from the manager's booth, and `JUKEBOX KEY`.
  - **Tool rack.** Labelled: `TOOLKIT`, `MOP`, `PLUNGER`, `WIRE CLIPPERS`, `REPAIR KIT`. The mop bucket can stay a separate prop.
  - **Drinks fridge.** Glass door, shelves of cans and crates.
  - **Soap shelf.**
  - **Garbage disposal.** A labelled chute or compactor.
- **Tools.**
  - `ToolId` gains `jukeboxKey`, `plunger`, `wireClippers` and `repairKit`. The player still holds **one** tool at a time.
  - The $1.00 missing-tool fine applies to every tool except contraband: the Skimmer and the wire clippers.
- **Wire clippers are contraband** (user's choice), exactly like the Skimmer:
  - a shakedown takes them
  - holding them at shift end means confiscation plus next shift's penalty
  - storing them in the locker is safe
  - the clock-out warning covers them

**B2 New jobs.**
- **Pay:**
  - Take Out the Trash: 50¢
  - Repair Jukebox: 75¢
  - Restock Fizz-O-Matic: 50¢
  - Refill Restroom Soap: 50¢
  - Unclog a Toilet: 50¢
- **The random pool** has 9 types: repair, clean spill, unjam claw, collect glasses, plus the five above.
- `JOBS_PER_SHIFT` stays 4 and `MAX_JOBS_PER_TYPE` stays 2 *(controller call)*.
- Each job still costs **two rng draws**, so seeded runs keep their positions.

| Job | Steps | Item / tool |
|---|---|---|
| **Take Out the Trash** | One of the arcade's trash bins is marked with a sparkle. Hold E 1 s to pull its bag. Carry it to the disposal, then press E. | Trash bag (job item) |
| **Repair Jukebox** | The Token Tap jukebox is broken: silent, with an `OUT OF ORDER` light. With the Jukebox Key in hand, hold F 3 s at the jukebox. | Jukebox Key (tool) |
| **Restock Fizz-O-Matic** | One vending machine shows `SOLD OUT` and refuses sales. Take a drinks crate from the fridge (E), then press E on that machine. | Drinks crate (job item) |
| **Refill Restroom Soap** | One sink's dispenser is empty (marked). Take a soap refill from the shelf, then press E at that sink. | Soap refill (job item) |
| **Unclog a Toilet** | One stall is marked `OUT OF ORDER`. Its door stands open and customers avoid it. With the plunger in hand, hold F 3 s in the stall. | Plunger (tool) |

- **Job items:** like the glasses, a job item fills your hands. It blocks taking a tool, and the hint says what to do next.
- **Job board lines** name both steps, for example `Take the trash from the marked bin to the garbage disposal`.
- The game never leaves you with no way to hand an item in.

**B3 Fizz-O-Matic vending.**
- All 6 machines work: `[E] Fizz-O-Matic — $0.50`. Each sale gives one **random** soda from the list below, with a seeded roll that is deterministic in tests.
- **Buffs:**
  - A soda gives a **60 s** buff, shown as a HUD chip with the name and seconds left.
  - Only **one vending buff** is active at a time, and a new soda replaces it *(controller call)*.
  - Buffs end at shift end.
  - Bar drinks are separate and can be active alongside it.
- The `SOLD OUT` machine of the restock job refuses sales until restocked.
- During an outage (V4F) the machines are dark.

| Soda | 60 s effect |
|---|---|
| **Fizz Rush** | Sprint speed +20% |
| **Steady Cola** | Pickpocket marker 15% slower |
| **Glow Grape** | Scavenge glints visible from 10 m (was 6) |
| **Quick Ginger** | Hold actions (search, pickpocket hold, repair, tamper) 25% faster |
| **Endless Energy** | Sprinting doesn't drain stamina |
| **Lucky Lime** | Your next arcade play +10% tickets (used on that play even after 60 s, until shift end) |

**B4 The bar menu.**
- Four new drinks join Espresso, Liquid Luck and tap water. Each is limited to one per shift.

| Drink | Price | Effect |
|---|---|---|
| **Double Shot** | $2.50 | Stamina recovers twice as fast for the rest of the shift |
| **Lounge Lizard** | $2.00 | Customers are distracted twice as often for 3 minutes, so more easy pickpocket targets |
| **High Roller** | $4.00 | +10% casino winnings on your next 5 bets |
| **Cold Brew** | $1.50 | Hold actions 15% faster for the rest of the shift |

**B5 Employee restroom.**
- A door labelled `BATHROOM` in the employee room's west wall, left of the lockers. If the lockers need room, shift them east by a door width.
- It leads to a small annex, about x -16.8 to -14.5, with **one stall and a sink**.
- You change disguises there like in any restroom.
- Guards may open its door but never the stall door. Customers and workers never use it.
- The V4E staff wing moves further west to make room (see E1).

### V4C — New games

- Four new arcade games, each following the existing contract:
  - a start screen, and `hasStarted()`
  - no charge before the start
  - sounds at start, hit, miss and end
  - out-of-order and attract screens
  - forfeit on Esc after the start
- Ticket payouts sit in line with the existing games after V3C2's balance changes *(controller call)*.
- **Slots:** with 48 slots (A5), 24 games × 2 cabinets each *(controller call; the 6 "extra" slots become regular slots)*.

| Game | Play | Tickets |
|---|---|---|
| **Skee-Roll** | Set power with a timed meter and aim left/right, then roll 9 balls up a ramp into rings scored 10/20/30/50/100. | score ÷ 10 |
| **Hoop Shot** | 45 s of free throws. The shot arc comes from a timed power meter. After 10 baskets the hoop starts sliding. | 3 per basket, +5 per 5-basket streak |
| **Neon Drift** | Top-down racer on a looping neon track. Steer and drift past cones and other cars. Three laps; a crash costs time. | 20 per lap, +2 per clean drift |
| **Wire Runner** | Guide a spark along a twisting circuit without touching the walls; each level is faster. One touch ends the run. | 15 per level cleared |

### V4D — People

**D1 Bodies and avoidance.**
- **Bodies:**
  - Every customer, guard, worker and unique NPC has a solid body, a capsule about 0.3 m in radius. The player's character controller cannot pass through it.
  - Seated and machine-playing NPCs are solid where they sit.
- **Steering:**
  - NPCs ease apart within about 0.7 m of each other.
  - On shared nav edges they **keep to the right** of their direction of travel, about 0.35 m offset, so two NPCs never walk one line.
  - Doorways and one-person gaps are **taken in turn**. Others wait up to 3 s, then go.
- **Never soft-lock the player:**
  - If an NPC blocks the player for 1.5 s, it steps aside.
  - If the player is still boxed in after 3 s, the blocking NPC briefly stops colliding with the player.
  - Escorting guards never block their own escort.
  - A pursuing guard can push past customers; the customers step aside.
- **Performance:** about 40 agents with a spatial grid; 55 fps or more.

**D2 Maintenance workers** (user's design).
- **Count:** 2 in shifts 1–4 and 3 from shift 5 *(controller call: "only a few")*.
- **Look:** a distinct uniform, coveralls and a cap.
- **Movement:** they walk at customer speed and never run.
- **Their own odd jobs, separate from the player's.** None of these is ever a target on the player's job board. Each takes 5–15 s on site, using the matching tool prop in hand:
  - fixing broken cabinets
  - emptying a bin into the disposal
  - restocking a vending machine
  - mopping a spill
- **What is real** *(controller call)*: cabinets break down at random, apart from the player's job targets, and a worker's fix really repairs them in the sim. Bins, restocks and mopping are for show only and change no state.
- Between jobs they rest in the maintenance room.
- **Outage and camera repair come first** (V4F). The nearest free worker walks there and repairs for **30 s**. Power or cameras return only when the repair finishes.
- **Crimes:** they witness crimes like customers (8 m, same cone and rules) and report them. They never chase.
- **Doors and other limits:**
  - Staff doors open for them (user's choice): the maintenance room, the staff wing and all three locked rooms. They never open stall doors.
  - They are not pickpocket targets (user's choice).
- Worker choices use the world rng, and tests use a seeded rng.

**D3 Guards.**
- **Last known position:**
  - A guard who loses sight of a wanted player goes to where he last saw them, plus 2 m along their heading.
  - If the player was last seen going through a door (restroom, maintenance room, employee room, staff wing), the guard **follows through the door** and searches inside for about 6 s.
  - He never opens a stall door. He looks at stalls from outside and then leaves.
- **Cameras report:**
  - A live camera that sees a **wanted** player, even one just walking, sends the two nearest free guards to investigate that spot.
  - Crimes seen on camera already work like a guard seeing them (V3C2). They now also send guards to the last known spot.
- **Count:** 4 guards in shifts 1–4 and 5 from shift 5, plus the penalty tail *(controller call: "a few more")*.

### V4E — Staff wing (from V3D, revised)

**E1 Place and rooms.**
- An annex behind the North wall, west of the employee restroom. The `STAFF ONLY` door goes in the lobby/West Wing North wall at x < -17.5, and the builder confirms the space.
- A short corridor leads to:
  - the **electrical room** (V4F)
  - the **manager's office** (safe, desk drawer)
  - the **prize stockroom**
- Construction follows the restroom annexes, and the wing has its own lights.
- **The wing is open to the player** (user's rule: you are staff). The `STAFF ONLY` door is an ordinary door that needs no key. Customers never enter.
- The old V3D "security office" is the existing security room. The **evidence locker** goes there.

**E2 The security keycard.**
- It **replaces** V3C2's security room key; existing key rules carry over under the new name `Security Keycard`:
  - valid only in the shift it was lifted, then expired but kept
  - contraband in pockets, safe in the locker
  - Dez pays $2.00 valid and $1.00 expired
- It opens the **three locked rooms**: the security room, the electrical room and the manager's office (user's choice).
- The wing corridor and the prize stockroom need no key.
- **Job passes** open only the locked room their job needs. The Restore Power pass opens the electrical room.
- At a locked room without either, the prompt is `Staff only — keycard required`.

**E3 Pickpocketing guards: one bar.**
- Layout (user's design): `bust | radio | bust | keycard | bust | cash | bust`.
- **Zone widths** *(controller call)*. The edge busts fill the rest.
  - keycard **6%**: double V3C2's 3%, user's rule
  - radio 8%
  - cash 8%
  - separating busts 6% each
- Sticky Fingers widens the loot zones, and the marker speed is as today.
- **Loot:**
  - radio: sellable to Dez for $8, not contraband
  - keycard
  - $3–$12 cash: stolen loot, which a shakedown takes
- **Once per guard per shift**, whichever zone you land in.
- **A bust** is a shakedown, as V3C2 has it, with the next-shift penalty if you carry contraband. A witnessed success marks you wanted.
- The rest stays as V3C2 has it: eligibility from behind within 2 m, never during pursuit or escort.

**E4 Rooms.**
- **Manager's office:**
  - **Safe:** a dial-timing minigame, 3 numbers, about 10 s, Esc cancels with no reward. Pays $15–$40 once per shift. This is V3D's number; flagged for the balance pass, since starting cash is $10–$15.
  - **Desk drawer:** 1 Override Card per shift, taken with a 2 s hold, witnessable.
- **Prize stockroom:** take 150 tickets *or* one random locked disguise, once per shift. Disguises respect A7's carry limit.
- **Evidence locker** (in the security room) holds **loot only** (user's choice): this shift's confiscated stolen cash, stolen tickets and wallets.
  - Never the shakedown cut of clean money, and never contraband (Skimmer, clippers, keycards). The next-shift penalty stays.
  - Taking from it is a hold-E theft that can be witnessed. What you take back is stolen loot again.

**E5 Jobs and trespass.**
- **Restock the prize stockroom:** carry 2 boxes one at a time from the stockroom to the Prize Counter. No pass is needed. It joins the random pool. Pay 50¢.
- **Trespass** applies only inside the three locked rooms. A guard or live camera that sees the player there without a matching job pass (a keycard alone does not count):
  - sounds an **alarm**
  - all guards pursue
  - a failed shakedown then takes all cash
- This replaces V3C2's milder security-room rule *(controller call)*. The R21 door alarm extends to all three locked doors.
- The wing corridor and the stockroom are never trespass.
- Customers never enter the wing.

**E6 Casino restroom.** As V3D §3.6: an annex off the Lucky Lounge with 3 stalls, integrated with stalls, NPC visits, guards, loot, disguises, scavenging and spills.

### V4F — Lights out

**F1 The electrical room.**
- In the staff wing, behind a keycard door (or the Restore Power pass). It holds the **main power panel**, the **camera system panel**, and **its own camera**, a 9th camera that is live like the others.

**F2 Cutting the power.**
- With the **wire clippers** in hand, hold E 3 s at the main panel. It is witnessable: guards, live cameras including the room's own, workers and customers.
- **At most once per shift** *(controller call)*.

**F3 During an outage.**
- **Lights:**
  - All regular lights go off. Emissive neon dims to about 20%.
  - Red **emergency panels** on the ceiling, new fixtures spread over every area, give a soft red glow: dark, but navigable.
  - The builder adds a lighting controller, because today's 21 lights are not tracked anywhere.
- **Machines and screens:**
  - Every arcade cabinet and claw shows `OUT OF ORDER` and refuses entry.
  - A game in progress ends as at time-up: a started game is recorded, one on its start screen is refunded (V3C2 rules).
  - Slots, the scratch kiosk, the money wheel and the Fizz-O-Matics also go dark.
  - Live-dealer tables and the bar stay open *(controller call)*.
  - TVs show `TECHNICAL DIFFICULTIES`.
- **Pickpocketing:**
  - Success zones ×2, for customers and guards alike.
  - Bystanders cannot witness it.
  - The target still catches you if you land in a bust zone.
- **Other crimes** are still witnessed, but only within **3 m** by customers and workers and **6 m** by guards (V3D).
- **Caught in the dark** (user's choice): the guard holds you in place until the power returns, then the escort runs as usual. If the shift ends during the hold, it settles like an escort cut off by the bell.
- **Cameras keep working** on backup power (user's choice).
- **Response:**
  - The nearest guard goes to investigate the electrical room.
  - The nearest free worker walks there and repairs for **30 s**. Power returns only when the repair is done.
- **Restore Power job:** an extra job that doesn't count toward the 4 jobs or the all-jobs bonus.
  - It appears when the power goes. It grants an electrical-room pass.
  - With the **repair kit**, hold F 5 s at the panel and power returns at once. Pays 50¢.
  - The saboteur may take it.

**F4 Camera sabotage.**
- At the camera panel, with the wire clippers, hold E 3 s.
- **Effect:**
  - Every camera goes dead: lamps off, and the monitors show `NO SIGNAL`.
  - If a guard is monitoring, he leaves the desk to investigate the electrical room.
  - A worker is sent to repair it (30 s), and the cameras return when he finishes.
- **At most once per shift.** It is independent of the power cut, and both can be done in one visit.
- **Getting seen:** if the room's camera is live when you cut it, the act is seen. You're marked wanted, and guards go to the last known spot (D3).

---

## 4. Interactions with existing systems

- **Contraband (V3C2):** the wire clippers join the Skimmer. The keycard replaces the key under the same rules.
- **Locker:** stores the new tools and items like any tool. Job items (trash bag, crate, soap) cannot be stored.
- **Shakedown:** takes the clippers and the keycard, plus guard-lift cash as stolen loot.
- **Dez:** buys radios ($8) and keycards as V3C2's keys. He still refuses the Skimmer, and the clippers too.
- **TVs:** wanted and alarm states pre-empt the cards. The outage shows `TECHNICAL DIFFICULTIES`. Alarms show `INTRUDER ALERT`.
- **Records, quota and the escort:** unchanged.
- **Prompts:** all go through `formatPrompt`.

## 5. Constraints (carried over)

- **The sim stays pure:** rng is injected, and every new seeded roll is drawn after the existing ones, or keeps the per-job draw count.
- **DOM:** zero `innerHTML`, and Esc closes overlays without opening Pause.
- **Physics and props:**
  - The floor collider top stays at y = -0.05.
  - Solid props get colliders and occluders.
  - Every nav edge stays walkable.
- **Lifecycle:**
  - Holds and overlays end on timer expiry, shift end and restart.
  - All GPU resources are disposed.
  - No per-frame canvas redraw.
- **Browser tests:** agents run none unless the user says so for that run. The user runs the browser pass.
- **Frame rate:** 55 fps or more.

## 6. Left to the builder

- **Exact positions:** the enlarged maintenance room footprint, the staff wing, the employee restroom, the casino restroom, the two new row slots, the casino decor, the emergency panels and the glasses spread layouts.
- **Look and sound:** the new games' visuals and sounds, the HUD buff chip, and the worker uniform.
- **Avoidance tuning:** the separation and lane numbers within D1's limits.

## 7. Verification

- **Deterministic tests:**
  - ticket carry-over
  - two-disguise limit
  - job generation keeping two draws per job, with every new job finishable end to end
  - vending rolls and buff timers
  - bar drinks
  - guard bar zones, once per guard, and loot
  - keycard rules: the three locked rooms, job passes, and trespass only inside them
  - safe and stockroom once per shift
  - evidence locker: loot only, never contraband or the shakedown cut, and taking is a witnessable theft
  - outage rules: zones ×2, no bystander witness, the 3 m and 6 m ranges, machines refusing entry
  - the dark-catch hold until power returns, and a shift ending during it
  - worker cabinet repairs clearing real breakdowns
  - camera sabotage
  - clippers as contraband
- **World tests:**
  - stall depth
  - the row spine and slots
  - colliders and nav for every new room
  - NPC bodies blocking the player, and the anti-soft-lock step-aside
  - lanes and doorway turns
  - guards following through doors but never into stalls
  - worker repair timing
  - lights off and on, with emergency panels
- **Browser pass (the user):** each slice's smoke scripts, written but not run by agents, plus a frame-rate check with every system on.
