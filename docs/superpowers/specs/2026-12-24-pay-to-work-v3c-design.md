# Pay to Work — V3C Design: Scavenging, the Fence & Staff Changes

**Date:** 2026-12-24
**Status:** Scavenging and fence approved (2026-12-24); staff changes in §3.6 awaiting review
**Depends on:** V3B2 (tools, prompts, owned-only Inventory, Token Tap lounge). The branch is stacked on `2026-12-24-pay-to-work-v3b2`.
**Series:** V3A → V3B → **V3C (this)** → V3D Back of House
**Revised by V3B2** ([design](2026-12-24-pay-to-work-v3b2-design.md)): starting cash is restored, not halved. The Inventory shows only what you carry, and Pockets follows a new Tools section and is hidden when empty. The fence does not buy the Skimmer. An Override Card alone now opens a cabinet panel. Series: V3A → V3B → V3B2 → V3C → V3D.

---

## 1. Intent

Scavenging gives a low-risk, explore-the-map way to scrape together cash and tickets. Lost wallets give a moment of choice. The **fence** is a shady regular who turns found and stolen goods into cash. He also sells disguises for cash, which opens a second route into the wardrobe alongside the ticket-cost claw machine.

**Success:**
- Walking the arcade with your eyes open pays a little.
- A wallet find is a small event.
- The fence is the place you go to cash out and dress up.

**Anti-goals:**
- Scavenging as a better income than working or playing.
- Keycards, door codes or rigging parts showing up as random finds. The user excluded these; they come from V3B starting items and V3D guard pickpocketing.
- Pixel-hunting frustration.

---

## 2. Approaches considered

- **A. Fixed candidate hiding spots with a seeded subset active each shift, and a fence NPC with a buy/sell modal (chosen).** Predictable to build and test, fair to the player because the glints are visible, and replayable because the active subset changes.
- **B. Fully procedural item drops anywhere on the floor.** Harder to make fair and visible, collides with props, and is harder to test. Rejected.
- **C. A fence as a vending-style kiosk.** Loses the "shady regular" character the user liked. Rejected.

---

## 3. Requirements

### 3.1 Hiding spots and finds
- **Spots:**
  - About **24 fixed candidate spots** across all zones: under benches and booth seats, behind or beside cabinets, restroom sink counters and bins, lounge couch cushions, near the entrance mat, the prize counter floor, and the two Token Tap booths Dez does not use.
  - Each shift, **8 spots** are active (seeded). Each active spot shows a faint glint, visible within about 6 m.
- **Search:** hold E for 1 s (`[Hold E] Search`, through `formatPrompt`). Searching is **not a crime** and never triggers witnesses.
- **Item table**, rolled per active spot (seeded):

  | Item | Odds | Effect |
  |---|---|---|
  | Loose coins | 45% | +25–150¢ to cash immediately |
  | Folded bill | 15% | +$1–$5 to cash immediately |
  | Ticket strip | 35% | +10–60 tickets immediately (counts toward quota) |
  | Lost wallet | special | Goes to Inventory (below). **At most 2 per shift**; the first 1 is guaranteed, the 2nd has a 50% chance. Wallets replace a normal roll at those spots. |

- Found cash and tickets are **not** stolen loot. Shakedowns don't confiscate them.

### 3.2 Lost wallets: the choice
A wallet is an Inventory item with three options:
- **Return it** to the Lost & Found at the prize counter: honest, **+100 tickets**, plus a cheerful clerk line.
- **Sell it whole** to the fence: **$6–$12** (the price is set per shift).
- **Empty it yourself** from the Inventory: the cash inside, **$4–$10** (rolled when found), goes into your cash. The wallet is then gone, and it counts as stolen loot, so a shakedown confiscates it.

Carrying an unreturned wallet when caught means it is confiscated, with no extra penalty.

*(Controller calls):*
- **Clean sale:** cash from selling to Dez is clean, because laundering is what a fence is for. Emptying a wallet yourself is the quick but dirty option.
- **Pockets are run state:** carried wallets and plushies persist across shifts and reset on `START_RUN`. The cap of 2 wallets per shift still limits supply.
- **Plushie trigger unchanged:** plushies still only drop once every disguise is owned. They are a late-run sell item.

### 3.3 The fence
- **Who and where:** a distinct NPC character, "Dez" (controller name), in a recognisable outfit (trench coat, cap, sunglasses), built on the shared humanoid.
  - He sits in the back booth of the Token Tap during shifts and is always present.
  - He is not pickpocketable.
  - He's not a customer, so he never witnesses for security. He's a fence.
- **Talking to him:** `[E] Talk to Dez` opens a safe-DOM **Fence** modal with **Sell** and **Buy** tabs. It closes with Esc without opening Pause, using the stealth-mode pattern.
- **Sell tab:**
  - lost wallets ($6–$12)
  - **claw plushies:** the claw's consolation prize becomes an Inventory item that also still gives its 75-ticket refund (controller call). Plushies sell for $2.
  - V3D adds guard items (radios, watches) and stockroom goods.
  - Prices are set per shift and are deterministic for that shift.
- **Buy tab:**
  - **Disguises for cash.** The stock is 3 locked disguises each shift (seeded), priced **$8–$20** by rarity. Buying one unlocks it in the run wardrobe, exactly as a claw prize does.
  - **Technician Override Card** (from V3B): **$10**, at most 1 per shift.
  - Optional V3D additions (left as a hook): a "Blackout timer" or similar.
- **Refusal:** Dez won't deal while your current outfit is wanted, or while any guard has LOS to you: "Not now — you're hot." The modal shows the reason and disables buying and selling.

### 3.4 Inventory and HUD
- **Inventory:** a new **"Pockets"** section lists carried items (wallets and plushies) with their per-item actions (Return / Empty), each enabled only where it applies. Returning needs you to be at the Lost & Found. In the Inventory that action is shown disabled, with a hint.
- **Quick-find toast:** for example "Found 85¢ under the bench".

---

### 3.5 Reconciled with V3B2 (2026-12-24)

Details settled against the current code. They keep the approved behaviour unless marked **changed**.

- **Item odds (changed):** the approved odds add up to 95%, not 100%. They are used as weights 45 : 15 : 35, which gives about 47% / 16% / 37%.
- **Spots per zone:** lobby 4, central hall 4, West Wing 4, snack alcove 3, Token Tap 4, restrooms 3, casino 2. Each shift takes one from every zone plus one more, so 8 spots always cover all 7 zones.
- **When:** glints and searching exist only while a shift is running. Finds, prices and stock are rolled with the shift, after every existing roll.
- **Lost & Found:** the prize counter only serves upgrades before a shift. During a shift it becomes the Lost & Found: `[E] Lost & Found — Return Wallet (+100 Tickets)` when carrying one, one wallet per press. The 100 tickets count as earned.
- **Emptying a wallet** works only during a shift, because stolen loot is tracked per shift.
- **Inventory:** Pockets sits after Tools and is hidden when empty. Carrying a wallet or plushie means the Inventory is not "empty". Return is always shown disabled there, with the hint "Return it at the Prize Counter".
- **Dez's seat:** the booth at x = -27, the back corner of the Token Tap. The glasses job still uses that table, so its glasses must stay reachable.
- **Dez outside a shift:** visible, but he only says "Catch me when you're on the clock."
- **Refusal** is re-checked while the window is open, so a guard walking in stops the deal.
- **Rarity:** common $8–$11 (Hawaiian Shirt, Chef Apron), uncommon $12–$15 (Neon Tracksuit, Fake Mustache), rare $16–$20 (Trench Coat, Mascot Head), in 50¢ steps.
- **Shakedown:** takes carried wallets. Plushies are won fairly and stay.
- **What a perfect sweep pays:** about $5.80 cash and 84 tickets from the ordinary finds, plus about $13.50 if every wallet is sold: roughly $19 a shift. The approved amounts date from when starting cash was going to be halved; it is now $10–$15.

### 3.6 Staff changes (user request, 2026-12-24)

These replace the matching V3B and V3B2 rules.

**One job item at a time**
- **What counts:** the Cabinet Key, Toolkit, Mop, Skimmer, and a set of collected glasses. You hold one or none. Override Cards, wallets and plushies are pocket items and don't count.
- **Taking a second item** is refused, with the reason in the prompt: "Put back the Mop first". Nothing is swapped automatically.
- **One item per action.** No job needs two items any more:

  | Action | V3B2 | Now |
  |---|---|---|
  | Repair, unjam a claw | Key + Toolkit | **Toolkit** |
  | Collect coins (job) | Key | Key |
  | Mop a spill | Mop | Mop |
  | Skim | Key + Skimmer | **Skimmer** |
  | Pull tickets | Key | Key |
  | Boost, wipe a record | Toolkit + Override Card | Toolkit + Override Card (the card is a pocket item) |

- **Opening a panel** takes the Key, Toolkit, Skimmer or an Override Card.
- **Glasses:** picking up the first glass needs empty hands. The set stays in your hands until it is on the tray, and you can't start a second set.

**Items not returned**
- Any of the four tools still out when a shift ends costs **$1.00** each, taken from the **next shift's starting cash**. That cash never goes below $0. *(Controller calls: the amount, and including the Skimmer, which was exempt before.)*
- "Out" means in your hands or in your locker. The tool goes back to its spot, and the shift report names it and the deduction.
- A shift that ends the run charges nothing.

**Jobs pay cash**
- **Pay** *(controller call, apart from the coins)*: repair **$0.75**; coins, unjam, spill and glasses **$0.50** each. Finishing all four jobs pays **$1.00** plus the Override Card, instead of 150 tickets.
- Job pay is clean cash. Jobs no longer give tickets.

**The coin job**
1. Collect the coins with the Cabinet Key. They go in a bag with the key and are **not yours**: your cash does not change.
2. Press E on the **manager** to hand them in. This pays $0.50 per coin box. It comes before clocking out and works whether or not the quota is met.
3. The key can't be put back or stored until the coins are handed in.
- If the shift ends first, the manager takes the coins and the job fails. *(Changed: they used to end up in your cash.)* Being caught also loses them, as before.
- Taking a cabinet's money for yourself now always means skimming it.

**Toolbar**
- A bar at the bottom centre shows cash, tickets against quota, and the held item, for example:
  `CASH $12.50 | TICKETS 340 / 500 | HOLDING Cabinet Key + $2.00 coins`. Empty hands reads `HOLDING Nothing`.
- Cash and tickets move there from the top left. Jobs, outfit and WANTED stay at the top left. Prompts move up to clear the bar.

**Maintenance closet door**
- A hinged door you open and close with E. It starts closed, needs no key, and blocks sight when closed.
- Guards open it like a restroom door. Customers never do.

**Employee room**
- **Where:** a new annex on the North wall, just West of the closet, about 4.5 m x 4 m, with an EMPLOYEES sign and the same kind of door. It has lockers, a bench, a table and a noticeboard.
- **Access:** open to you at any time and never trespassing. Guards may walk in; customers never do. It is separate from V3D's security office.
- **Your locker:** one marked locker holds one tool, plus any number of wallets and plushies. `[E] Open Your Locker` shows what you carry beside what is stored.
- **What it's for:** a shakedown takes the wallets you carry but never what is in your locker. Wallets and plushies stay there across shifts and reset with a new run. Cash, tickets and coin bags can't be stored.
- The locker works during shifts only.

**More people**
- **Guards:** 3 in shifts 1-4 and 4 from shift 5 (was 2 and 3).
- **Customers:** 30 (was 26). If the frame rate drops below 55 fps, 28.

**Balance:** scavenging stays as approved. The user plans a separate balance pass later, so no other payout changes here.

---

## 4. Interactions with existing systems
- **Pickpocket economy:** found loot is clean, and emptied wallets are dirty. That mirrors the V2 stolen-loot rules.
- **Wardrobe:** disguises now come from either the claw (tickets) or the fence (cash). Both unlock in the same run wardrobe, so an owned disguise never appears in Dez's stock.
- **Shakedown (V3A):** confiscates stolen loot including emptied-wallet cash, plus carried wallets.
- **Area zones (V3A):** spot candidates are tagged by zone, so active spots spread across zones (at least one per zone when possible).
- **TVs:** add a "Lost & Found: rewards for honest folks" card.
- **Keybinds:** all prompts go through `formatPrompt`.
- **Lockers:** wallets and plushies can be stored (§3.6). Dez and the Lost & Found only take what you carry.

## 5. Left to the builder
- Exact spot positions, provided each is reachable, visible and clear of nav edges.
- The glint effect, which must stay cheap: a pooled sprite or shader, with no per-frame canvas redraw.
- Dez's dialogue lines.
- Rarity tiers for disguise prices.

## 6. Verification
- Deterministic tests for:
  - active-spot selection and the item table
  - the wallet cap and guarantee
  - the three wallet outcomes and their loot flags
  - fence prices, stock that excludes owned disguises, and the refusal rule
  - shakedown confiscation of wallets and emptied cash
  - the one-item rule, single-item requirements, and next-shift deductions
  - job pay in cash, and coins never reaching the player's cash
  - locker storage, and a shakedown leaving the locker alone
- Browser smoke: search a spot, return a wallet, buy a disguise from Dez, hand coins to the manager, and store and take an item.
