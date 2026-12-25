# Pay to Work — V3B2 Design: Staff Equipment, Controls & Floor Polish

Status: draft for review (2026-12-24). V3B2 slots between V3B (merged at `093dbe9`) and V3C. Where this doc conflicts with the V3B, V3C or V3D designs, this doc wins. Those docs carry a short "Revised by V3B2" note pointing here.

**Superseded in part by V3C** ([design](2026-12-24-pay-to-work-v3c-design.md), §3.6): carrying several tools, two-tool requirements, the fine taken before carryover, the Skimmer exemption, the open closet doorway, and 26 customers.

## 1. Intent

V3B made the player staff. In practice the staff powers arrive free: the toolkit and cabinet key are in your pocket from the first second, E does everything, and a customer who sees you tamper triggers an instant, invisible alert. V3B2 makes those powers physical. You fetch the key from the hook at the manager booth, take tools from a maintenance closet, use one key per kind of action, and get reported by a customer you can actually see walking to security.

The same slice fixes the floor feel the user flagged:
- silent games;
- a starting purse halved too far;
- a job board you can't read;
- a thin crowd and an empty bar;
- two lonely cabinets in the South Hall;
- an inventory full of things you don't own.

**Success looks like:**
- every game sounds like a game;
- you can read the job board from the counter;
- a skim run means: grab the key at the manager, grab the skimmer in the closet, hold G at a quiet cabinet, then watch whether anyone walks off to tell a guard.

## 2. Goals, non-goals, anti-goals

**Goals:** the ten requested changes (§4.1–§4.10).

**Non-goals:**
- the V3D staff wing, keycards or locked doors (the closet is open);
- V3C scavenging and the fence;
- new minigames;
- new music;
- V2B online play.

**Anti-goals** (failure even if it technically works):
- **Tool fetching that turns job work into a chore.** One trip per shift should cover a job run. Tools stay in your pocket until you return them or the shift ends.
- **A key layout where a player can't tell which key does what.** Every prompt names its key from the live bindings.
- **A crowd bump that drops the frame rate below the smoke-test bar** (≥55 fps).
- **A bar that looks furnished but blocks walking.** Every new prop has colliders and occluders and keeps nav edges clear.

## 3. Approaches considered

**Where the tools live:**
- **A. A small maintenance closet now (chosen).** It is an exterior annex built like the restroom annexes, with an open doorway near the manager booth and placed so V3D's staff wing can attach beside it later.
  - It gives the mop, toolkit and skimmer a real place to be collected and returned, which the user asked for.
  - It doesn't pull keycards or locks forward from V3D.
- **B. Wall racks on the arcade floor.** This is the cheapest option, but it reads as "items lying around", not "back of house". The user's own example was a maintenance room.
- **C. Build the V3D staff wing shell now.** This doubles the slice and drags in keycard rules the user hasn't asked to move.

**How the new keys split the cabinet actions:**
- **A. E plays; Hold E opens the panel; F is the "work" key; G skims (chosen).**
  - F runs whatever legitimate job the cabinet or spot has: Repair, Unjam, Collect, Mop.
  - Every option stays in the Hold-E panel; F and G are direct shortcuts.
  - Each key always means the same kind of action: F is honest work and G is theft.
- **B. F repairs only, and collect, unjam and mop stay on E.** This keeps E overloaded, which is what the user is trying to undo.

**Witness reporting:**
- **A. A visible reporter (chosen).** The witness gets a "!" marker and walks to the nearest guard. The outfit is flagged and guards are alerted only when the reporter arrives.
  - The user asked for "reports it to security".
  - It gives the player a readable moment of dread and a chance to change outfit or leave.
- **B. Keep the instant alert and add a toast.** This is cheaper, but it is the current behaviour the user is reacting to.

## 4. Requirements

### 4.1 Game sound effects

- Every arcade and casino minigame plays SFX for its core events. They are synthesised in `src/audio/sfx.ts` with the existing Web Audio approach and no sample files.
- New sounds are short, distinct, and routed through the existing SFX volume.

**Required events:**

| Game | Events |
|---|---|
| Target Gallery | blue-target hit, golden-bullseye hit (brighter, two-tone), bomb detonation (low noise burst), shot fired, miss |
| Air Hockey | puck–wall bounce, puck–paddle hit (pitch scales with impact speed), goal for, goal against |
| Pinball Blitz | flipper, bumper, wall, drain |
| Asteroids / Space-style shooters | shot, rock break, ship hit |
| Centipede Zap, Missile Command | shot, kill / intercept, explosion, life lost |
| Pac Maze | pellet, power pellet, ghost eaten, caught |
| Crossy Lane, Flappy Neon, Dino Runner | step / flap / jump, point, crash |
| Memory Matrix, Reaction Rush, Rhythm Beat | correct, wrong, round start (Rhythm Beat: hit / miss per note) |
| Claw Machine | motor hum while moving, drop, grab, prize won |
| Pickpocket | lift tick, success, fumble |
| Casino views with none today (Baccarat, Casino War, High-Low Dice, Money Wheel, Monte, Plinko, Scratch-Off) | deal / roll / spin / peg tick / scratch, win, lose |

- Games that already have partial SFX (Snake, Laser Dodge, Stack Attack, Pong Blitz, Slots, Space Shooter, Whack-a-Mole, Brick Breaker, Blackjack, Roulette) get a pass for any core event that is still silent.
- **Rate limit:** sounds that can fire many times per frame (puck bounces, plinko pegs, pellets) are rate-limited per sound so they don't stack into noise. *(builder detail: ≥40 ms per sound id)*

### 4.2 Starting cash restored

Restore the pre-halving shift budgets:

| Shift | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Budget | $10.00 | $10.00 | $11.00 | $11.00 | $12.00 | $12.00 | $13.00 | $13.00 | $14.00 | $15.00 |

- After shift 10, add $1.00 on every even shift. These are the values from before `cfd4111`.
- Quotas are unchanged.

### 4.3 Job board on the wall

- The job board moves off the counter onto the wall directly behind the manager. It sits above the manager's head height and is centred on them.
- It becomes roughly **2.4 m × 1.4 m** (the V3B board is about a third of that). Its fonts are sized so every job line reads from the counter's customer side (~3.5 m).
- The `JOB BOARD` header is part of the board face, not a separate sign.
- The manager's monitor, which the counter board used to hide, is visible again.
- The existing board interaction stays: aim at the board and press E to open the board view.
- **Board face (new):** today the 3D board shows only blank pinned notes and the jobs are read in the modal. The new board draws every shift job on its face: the description and a status tag (OPEN, CARRYING, DONE, FAILED) on a canvas texture.
  - **Redraw rule:** redraw only when the job list or a status changes.
  - The E modal stays for detail.
- **Reach** *(controller call)*: the booth is closed, so a player at the counter stands about 3.3 m from the wall behind the manager.
  - The board is mounted high (bottom edge ≈ 2.0 m) so the manager's body never blocks the aim ray.
  - The `job_board` interactable gets its own reach of 4.5 m. Every other target keeps `INTERACT_RANGE_METERS` (3.0 m).
- **E on the manager is unchanged:** start shift, clock out, or the quota quip. Only the board opens the board view.

### 4.4 Tools, the cabinet key, and access

**No free equipment.** START_RUN grants no toolkit and no cabinet key. Equipment is a physical object you take and put back.

| Item | Home spot | Kind |
|---|---|---|
| Cabinet Key | key hook on a post on the customer side of the manager booth, within normal reach of the counter *(controller call: the booth is closed, and the wall behind the manager is out of reach)* | staff equipment |
| Toolkit | tool rack in the maintenance closet | staff equipment |
| Mop | mop bucket in the maintenance closet | staff equipment |
| Skimmer | inside a locker in the maintenance closet | not staff equipment (no return rule) |

- Taking any item is not a crime and is not witness-checked. Only using the Skimmer, or any other tamper, is.

**Taking and returning.**
- Aim at the home spot and press E: "E – Take Cabinet Key" or "E – Return Cabinet Key".
- An item is either on its spot (visible) or with you (spot shown empty). There is one of each.

**Return rules.**
- **Clock-out warns, like V3B's coin-box cash** (`clockOutConfirm`):
  - The first E on the manager while carrying staff equipment warns: "Return the Cabinet Key / Toolkit / Mop first, or pay $1.00 each."
  - A second E clocks you out anyway.
- **Missing-equipment fine** *(controller call)*: if a shift ends (confirmed clock-out or timer) with staff equipment still out, it returns to its spot automatically, and the shift report shows a $1.00 fine per item.
  - The fine comes out of cash before the carryover is calculated, and cash never goes below $0.
  - A shift that ends the run skips the fine.
- The skimmer has no return rule, but every shift start resets it to the locker.

**Catches.** When a guard catches you, every carried tool goes back to its spot. The confiscation toast names them, next to the job cash it already names. There is no fine on top of the existing catch penalty.

**Panel access** (Hold E on a cabinet):
- The panel opens only if you carry the **Cabinet Key** or at least one **Override Card**. Otherwise the prompt reads "Hold E – Open Panel (needs Cabinet Key)", greyed out, and the hold does nothing.
- With only an Override Card, the panel opens and shows every entry. Key-only entries are disabled with "Needs the Cabinet Key".

**Per-action requirements:**

| Action | Needs |
|---|---|
| Repair (wiring puzzle unchanged) | Cabinet Key + Toolkit |
| Collect coin box | Cabinet Key |
| Unjam claw | Cabinet Key + Toolkit |
| Skim | Cabinet Key + Skimmer |
| Pull tickets | Cabinet Key |
| Boost / Wipe | Toolkit + an Override Card (consumed), unchanged from V3B |
| Clean spill | Mop |
| Collect glasses | nothing (unchanged) |

A missing requirement shows in the prompt and the panel entry as the disabled reason, e.g. "Needs the Toolkit".

**Witness reports** (applies to skim, pull, boost and wipe; job-legitimate actions stay an alibi, as in V3B):
- **Guard line of sight:** unchanged. Your outfit is flagged and guards are alerted immediately.
- **A customer witness becomes a reporter:**
  - the "!" marker shows over their head;
  - they stop what they're doing and walk, at a brisk walk, to the nearest guard;
  - on arrival, the guard is alerted to the location where the tamper happened, and the outfit you wore *at the time of the act* is flagged wanted.
  - If you have changed outfit since, the old one is still flagged, but you aren't the one they're looking for.
  - If no guard is reached within 25 s, the report lands anyway at the timeout. Waiting a reporter out is no escape; changing outfit is.
  - Reporters apply only to tamper witnesses. Pickpocket and restroom-change witnesses keep their current instant rules.
- **Toast on witness:** "Someone saw that — they're heading for security."
- Reports in flight are cancelled on shift end, run restart and catch.

### 4.5 Keybinds and prompts

New rebindable actions in the keybind model and Settings:

| Action | Default |
|---|---|
| Work (Repair / Unjam / Collect / Mop) | F |
| Skim | G |
| Change Disguise | C |

- **E** stays "Interact". On a cabinet: tap plays, hold opens the panel (V3B's TapOrHold, unchanged). Everywhere else E does what it does today (doors, NPCs, pickups, board, bar).
- **F** runs the legitimate job action at what you aim at:
  - a broken cabinet → the wiring puzzle;
  - a jammed claw → unjam;
  - a collect-target cabinet → collect;
  - a spill → hold to mop.
  - F does nothing where there's no job.
- **G**, held for the skim hold time, skims the aimed cabinet. It is armed and witness-checked like the panel's skim.
- **Cabinet prompt:** a pill reads "E – Play", with smaller lines underneath for each action that applies, e.g.:

```
[ E – Play ]
Hold E – Open Panel
F – Repair (Job)
Hold G – Skim
```

  Unavailable lines show greyed out with their reason.
- All prompt text goes through `formatPrompt` with the live bindings, so rebinding F to R makes every line read R.

### 4.6 Changing disguise in restrooms

- Press **Change Disguise** (C) anywhere inside either restroom annex, stalls included, to open the existing wardrobe picker. The Inventory's equip action is likewise allowed anywhere in a restroom.
- **Witness rule unchanged:**
  - an open stall door or the open restroom floor counts as seen if a customer or guard has line of sight;
  - a closed stall is private.
- Outside a restroom, C shows the hint "Change in a restroom".
- The stall mirror E interaction is removed. The C key replaces it.

### 4.7 Cleaning needs the mop

- Mopping a spill needs the Mop in your tools. Without it, the spill prompt reads "F – Mop (needs the Mop)", greyed out.
- The spill job's hold time and outcome are unchanged.

### 4.8 More customers, busier bar

- **Customers:** `CUSTOMER_NPC_COUNT` goes from 18 to **26** *(controller call)*. Spawn spreading stays even.
- **Bar visits:**
  - NPCs get a separate **bar visit** chance (0.25) ahead of the general casino chance. It picks a free bar stool or the new lounge seats (§4.10).
  - The bar now has 4 stools + 4 lounge seats, so up to 8 patrons at once.
  - Bar visits last 20–45 s.
- **Performance:** the smoke run must hold ≥55 fps with 26 customers. If it doesn't, the builder drops to the highest count that does, not below 22, and records the ruling.

### 4.9 South Hall cabinet rows

- The two South Hall cabinets at (-5.5, 14.5) and (4.5, 14.5) become two rows of three, all facing North into the hall: three west of the South restroom doorway and three east of it.
- Spacing matches the other banks (1.8 m centres), e.g. x = -7.3, -5.5, -3.7 and 2.7, 4.5, 6.3 at z ≈ 14.5. The builder adjusts for clearance from the prize claw, the restroom doorway approach and nav edges.
- `EXTRA_CABINET_SLOTS` goes from 2 to 6, giving 46 cabinets. Everything sized by the slot count follows (coin boxes, records, status overlays, NPC machine spots).

### 4.10 Token Tap lounge

Furnish the open floor of the Token Tap (x ∈ [-31, -15], z ∈ [2, 23]), away from the bar's U-counter and stools:
- **Lounge:**
  - two couches facing each other across a low coffee table, with 2 NPC seats per couch;
  - a rug under them;
  - one armchair.
- **Large wall TV,** about 2.6 m wide, on the wall the lounge faces. It shows a slow carousel (one slide every ~8 s) drawn on a canvas:
  - **TONIGHT'S HIGH SCORES:** the top three cabinet records from live state;
  - a fake "Pixel Pong League" score ticker;
  - Token Tap drink specials;
  - an ad for the fence or the manager's job board.
  - **Redraw rule:** redraw only on slide change or when the high-score data changes. Dispose all GPU resources on teardown.
- **Dressing:**
  - two floor lamps;
  - potted plants;
  - a neon "TOKEN TAP" wall sign;
  - a jukebox (decor only, no interaction);
  - a dartboard on a wall.
- **Constraints:**
  - every prop gets accurate colliders and occluders;
  - no prop blocks a nav-graph edge (tests use `InteractableManager.canWalk`);
  - the floor collider top stays at y = -0.05.

### 4.11 Inventory

- Show only what you have:
  - **Disguises:** only owned ones. Locked and unowned ones disappear from the Inventory; the shop still lists them.
  - **Tools:** a new section listing Cabinet Key, Toolkit, Skimmer and Mop, each only while carried.
  - **Items:** Override Cards (only when > 0) and Job Cash (only when > 0).
  - **Jobs:** unchanged.
- An empty section is hidden. If everything is empty, show one line: "Your pockets are empty."

## 5. Interactions with existing systems

- **Sim:**
  - `PlayerState.staff` gains `skimmer` and `mop`; `toolkit` and `cabinetKey` start false.
  - The tool spots' state lives in the sim (pure), so shift end, catches and restarts can reset them deterministically.
  - New actions: take tool, return tool, and the shift-end equipment fine.
  - `panelEntries` and the tamper/job reducers check the per-action requirements and return the disabled reasons.
- **Teardown:** reporters in flight, the closet and the lounge TV follow the established teardown on timer expiry, `handleShiftEnded` and `handleRestartRun`.
- **Esc** closes the panel, the wardrobe picker and the inventory without opening Pause, as today.
- **V3B items this replaces:**
  - auto-granted toolkit and key (V3B §starting items);
  - the counter-top job board and its separate sign;
  - the stall mirror wardrobe;
  - the instant customer-witness alert.
- **V3C:**
  - its **Pockets** section sits after **Tools** and follows the same rule: only what you carry, and hidden when empty;
  - the fence's Override Card sale feeds the panel-access rule above;
  - the fence does **not** buy the Skimmer *(controller call: it belongs in the closet)*.
- **V3D:**
  - the staff wing's `STAFF ONLY` door goes on the same exterior wall as the maintenance closet, beside it. The closet stays open (no keycard).
  - The electrical room stays as designed.

## 6. Left to the builder

- **Closet geometry:** its exact footprint and location, an exterior annex of about 3.5 m × 3 m reached by an open doorway near the manager booth.
  - The builder confirms clearance and nav, and keeps the North wall span V3D needs free. If the North wall is blocked, the East wall is fine.
- The exact lounge placement and TV wall.
- The South Hall row x-positions within §4.9.
- SFX synthesis parameters.
- The reporter's walk speed and the "!" visual.
- How `formatPrompt` tokens name the new actions.

## 7. Verification

- `npm test`, `npx tsc --noEmit` and `npm run build` pass.
- The innerHTML grep and the sim-purity grep stay clean.
- **Unit tests:**
  - the shift budget table;
  - tool take/return/reset/fine;
  - panel-access and per-action requirement reasons;
  - the keybind model with the new actions (rebind, swap, persistence version bump);
  - `formatPrompt` with the new tokens;
  - the inventory model (owned-only, Tools section, empty state);
  - the NPC bar-visit choice (seeded rng);
  - the reporter state machine (seeded, timeout, cancel on teardown);
  - nav edges clear of every new prop;
  - the slot count of 46;
  - SFX hooks fire for each listed game event (mocked sound manager).
- **Playwright smoke** (system Chrome):
  1. take the key and toolkit, F-repair a broken cabinet;
  2. take the skimmer, G-skim;
  3. return the equipment, clock out;
  4. C-change disguise in a restroom;
  5. read the job board from the counter (screenshot);
  6. confirm the lounge TV renders;
  7. hold ≥55 fps.
