# Pay to Work — V3C Design: Scavenging & the Fence

**Date:** 2026-12-24
**Status:** Approved (2026-12-24)
**Depends on:** V3A merged (area zones, halved cash). It does not need V3B, but if V3B is merged its Inventory "Jobs" section and job cash coexist with this slice.
**Series:** V3A → V3B → **V3C (this)** → V3D Back of House
**Revised by V3B2** ([design](2026-12-24-pay-to-work-v3b2-design.md)): starting cash is restored, not halved. The Inventory shows only what you carry, and Pockets follows a new Tools section and is hidden when empty. The fence does not buy the Skimmer. An Override Card alone now opens a cabinet panel. Series: V3A → V3B → V3B2 → V3C → V3D.

---

## 1. Intent

Halved budgets make every dollar matter. Scavenging gives a low-risk, explore-the-map way to scrape together cash and tickets. Lost wallets give a moment of choice. The **fence** is a shady regular who turns found and stolen goods into cash. He also sells disguises for cash, which opens a second route into the wardrobe alongside the ticket-cost claw machine.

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
  - About **24 fixed candidate spots** across all zones: under benches and booth seats, behind or beside cabinets, restroom sink counters and bins, lounge couch cushions, near the entrance mat, the prize counter floor, and Token Tap booths.
  - Each shift, **8 spots** are active (seeded). Each active spot shows a faint glint, visible within about 6 m.
- **Search:** hold E for 1 s (`[E] Search`, through `formatPrompt`). Searching is **not a crime** and never triggers witnesses.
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

## 4. Interactions with existing systems
- **Pickpocket economy:** found loot is clean, and emptied wallets are dirty. That mirrors the V2 stolen-loot rules.
- **Wardrobe:** disguises now come from either the claw (tickets) or the fence (cash). Both unlock in the same run wardrobe, so an owned disguise never appears in Dez's stock.
- **Shakedown (V3A):** confiscates stolen loot including emptied-wallet cash, plus carried wallets.
- **Area zones (V3A):** spot candidates are tagged by zone, so active spots spread across zones (at least one per zone when possible).
- **TVs:** add a "Lost & Found: rewards for honest folks" card.
- **Keybinds:** all prompts go through `formatPrompt`.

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
- Browser smoke: search a spot, return a wallet, and buy a disguise from Dez.
