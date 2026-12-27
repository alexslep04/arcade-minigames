# Pay to Work V6: Settling In — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the player a guidebook, seats to sit in, calm music from six jukeboxes in step, and tips to buy from Dez.

**Architecture:** The tune is a pure score read from the audio clock, played through one gain that follows the nearest working jukebox. Seats are one list of data that the interactables, the seat occupancy and one small seating controller share. Tips are sim state; the guidebook is a page model over the state and the key bindings.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Web Audio, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-pay-to-work-v6-design.md`

**Branch:** `2026-12-27-pay-to-work-v6`, from `main`.

## Global Constraints

- `src/sim/` stays pure: no `three`, rapier, DOM or `localStorage`, and no import from `src/world/` or `src/ui/`.
- No new random draw in the sim. The protected tests `leaves the existing seeded rolls unchanged` and `draws exactly two values per job` pass unedited. `JUKEBOX_COUNT` stays 1.
- No price, payout, guard, stamina or job number changes.
- An action that can't happen returns `state` itself. When something is refused, the reason is shown.
- Every key prompt goes through `formatPrompt`. No `innerHTML`. No image or audio files.
- Pointer lock behaviour doesn't change: a new window takes and gives back the pointer the way the locker does. Sitting keeps the pointer locked.
- New props are solid, dispose with the scene, cast no new light, and leave every customer, worker and guard route, door swing, search point, camera view and scavenge spot as it is.
- Windows are usable at 1024x768.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time. Vitest always runs with `--maxWorkers=2`. Nothing runs in the background.
- `npx tsc --noEmit`, `npm run build` and the full test run pass before every commit.

## Review Focus

- A catch, the bell, a power cut, Pause or a restart while seated or reading: the player ends standing on free floor, with no window left open.
- Standing up where someone else now stands, or from a seat between a table and a wall: the player is never stuck in furniture.
- Walking from one jukebox to another, or pausing and coming back: no jump, click, restart or doubled notes.
- A tab in the background for minutes: no burst of late notes on return.
- Rebound keys: the guidebook, the prompts and standing up all follow them.

---

### Task 1: The tune

**Files:**
- Create: `src/audio/jukeboxTune.ts`
- Modify: `src/audio/sfx.ts`
- Test: create `tests/audio/jukeboxTune.test.ts`; modify the jukebox tests in `tests/audio`

**Interfaces (produces):**

```ts
export interface TuneNote { atS: number; lengthS: number; hz: number; voice: 'pad' | 'melody' | 'bass'; level: number }
export const TUNE_LENGTH_S: number; // 56 to 72
export const TUNE_NOTES: readonly TuneNote[]; // sorted by atS
/** Notes starting in [fromS, toS) of a clock that loops the tune for ever, with absolute start times. */
export function notesBetween(fromS: number, toS: number): (TuneNote & { startsAtS: number })[];
```
- `SoundManager.updateJukebox(volume01: number)` keeps its signature.

**Rules:**
- 60 to 72 beats a minute, a major key, chords of three or four notes held for a bar or more, a sparse melody in one scale, no note above 900 Hz. Attacks of at least 0.05 s for the melody and 0.4 s for the pad, soft waves through one low-pass filter.
- The tune's place comes from the audio clock alone, not from when a jukebox was last heard. After silence it goes on where the clock is; a long note already under way may join late with a soft attack.
- All notes run through one jukebox gain that glides to the wanted volume within about 0.3 s, so walking changes loudness smoothly. Silence fades out and then stops scheduling.
- Loudness: the summed peak stays near today's `JUKEBOX_MAX_GAIN`, and the tune sits below every game sound.
- Muting, volume changes and disposal work as today. No node is left connected after its note.

- [ ] **Step 1: Write the failing tests:** `the loop is 56 to 72 seconds and ends on a chord that leads back`; `notes keep to one scale, below 900 Hz, with never a silent gap over 2 s`; `notesBetween covers the loop's seam with nothing missing or doubled`; `after silence it resumes at the clock's place, not the start`; `a stalled minute schedules no late notes`; `volume glides and never jumps`; `notes are disconnected when done`; `every step of volume keeps the same notes at the same times`.
- [ ] **Step 2: Run** `npx vitest run tests/audio --maxWorkers=2`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V6 a calm tune for the jukeboxes`.

---

### Task 2: Five more jukeboxes

**Files:**
- Create: `src/world/jukeboxes.ts` (spots and the builder, moved out of `tokenTapLounge.ts`)
- Modify: `src/world/tokenTapLounge.ts`, `src/world/jobSpots.ts`, `src/world/scene.ts`, `src/world/interactables.ts`, `src/main.ts`
- Test: create `tests/world/jukeboxes.test.ts`; modify the lounge and interactables tests as the move needs

**Interfaces (produces):**

```ts
export type JukeboxId = 'jukebox' | `jukebox_${'arcade' | 'west_wing' | 'south_lounge' | 'casino' | 'break_room'}`;
export interface JukeboxSpot { id: JukeboxId; x: number; z: number; yaw: number }
export const JUKEBOX_SPOTS: readonly JukeboxSpot[]; // 'jukebox' first, where it stands today
/** 0..1: the loudest working jukebox at this point. */
export function jukeboxesVolumeAt(at: { x: number; z: number }, brokenIds: ReadonlySet<JukeboxId>): number;
```

**Rules:**
- Each new one stands against a wall in its area, facing the room, sharing geometry and materials with the others. Pick places from the layout data and prove them clear with the existing clearance, reach and pathing tests.
- New ones read `Jukebox — Now Playing`, or `Jukebox — Power out`, with no key. The Token Tap's prompt, job, key, plate and `JUKEBOX_COUNT` stay as they are.
- Lights go dark in a power cut, all of them; when broken, only the Token Tap's.
- `jukeboxTuneVolume` in `main.ts` uses `jukeboxesVolumeAt`, and stays silent in the modes that silence it today.

- [ ] **Step 1: Write the failing tests:** one in each area and inside its walls; solid, facing open floor, disposed; nothing in a door's swing, a camera's way or a search point; each prompt lit, dark and broken; the volume at each, between two, far from all, with the Token Tap's broken, and in a power cut.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V6 jukeboxes around the building`.

---

### Task 3: Sitting down

**Files:**
- Create: `src/world/playerSeats.ts` (data), `src/world/seating.ts` (controller)
- Modify: `src/world/interactables.ts`, `src/world/scene.ts`, `src/world/casinoSeats.ts` if the occupancy needs it, `src/main.ts`, and what seats workers and the monitor guard
- Test: create `tests/world/playerSeats.test.ts`, `tests/world/seating.test.ts`

**Interfaces (produces):**

```ts
export interface PlayerSeat {
  id: string;            // a customer seat keeps its id, e.g. 'lounge_seat_0', 'bar_stool_2'
  x: number; z: number;
  yaw: number;           // the way he faces
  eyeY: number;          // seat height + 0.75
  stand: readonly { x: number; z: number }[]; // where he may stand up, best first
  staff?: 'guard' | 'worker'; // theirs first
}
export const PLAYER_SEATS: readonly PlayerSeat[];
```
- App mode `'sitting'`, in `GUARD_LIVE_MODES`.

**Rules:**
- Seats: 4 bar stools, 4 Token Tap couch seats, its armchair, the 2 booths Dez doesn't use, 3 casino couch seats, 2 waiting benches, 2 South lounge booths, the Break Room couch (2) and bench, the maintenance bench's seats, the manager's chair and the security chair. A wide bench or booth has one seat per 0.6 to 1.0 m.
- `[E] Sit` when free, `Taken` when someone is in it or on the way to it. Aiming at a couch offers the seat nearest the aim.
- Sitting glides the view down in about 0.35 s and leaves the mouse free to look all round. E, or a movement key pressed after sitting, stands him up. A movement key still held from walking up doesn't.
- He stands at the first `stand` point that is on free floor with nobody in it, else the next, else where he sat down from.
- While seated: no other prompt or action, stamina refills as when standing still, the HUD and shift clock go on, guards see him at his real place and eye height and can reach and catch him, a crime watch or alarm works as when standing. Every key that opens a window does what it does when walking, standing him up first.
- A catch, the bell, a restart and the wiring or escort flows stand him up first. Pause returns to the seat.
- Customers never pick or walk to his seat. When a guard comes to the monitors or a worker to a bench seat he is in, he stands up with `That seat's taken.`
- Sitting where trespass counts is still trespass.

- [ ] **Step 1: Write the failing tests:** every seat on its furniture, facing off it, its stand points walkable and reachable by a guard, in the real arcade; every `buildSofa`, bench, booth, stool and chair in the scene has a seat or is on a short named list (Frank's armchair, Dez's bench, casino table stools); the prompts; the held-key rule; standing with the first point blocked; each forced stand-up; occupancy both ways; a guard's sight and catch of a seated player.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** Keep `main.ts` to wiring.
- [ ] **Step 4: Run the gates and commit** `feat: V6 sit on any couch, bench or stool`.

---

### Task 4: Dez's tips

**Files:**
- Create: `src/sim/tips.ts`
- Modify: `src/sim/types.ts`, `src/sim/engine.ts`, `src/sim/fence.ts`, `src/ui/fenceModel.ts`, `src/ui/fenceModal.ts`, `src/fenceActions.ts`, styles
- Test: create `tests/sim/tips.test.ts`; modify `tests/ui/fence.test.ts`

**Interfaces (produces):**

```ts
export type TipId = 'skimmer' | 'wire_clippers' | 'cabinet_key' | 'toolkit' | 'outfits' | 'pockets'
  | 'keycards' | 'locker' | 'counterfeits' | 'heist_lobby' | 'heist_code' | 'heist_getaway';
export interface Tip { id: TipId; title: string; text: string; priceCents: number; heist: boolean }
export const TIPS: readonly Tip[]; // in the order above
export const TIPS_PER_SHIFT = 2;
export function boughtTips(state: GameState, playerId: PlayerId): readonly Tip[]; // in TIPS order
export function tipOffers(state: GameState, playerId: PlayerId): readonly Tip[];
```
- `PlayerState.tips?: readonly TipId[]` for the run, `GameState.fence.tipsSold?: number` for the shift. `FENCE_BUY` gains `item: { kind: 'tip'; tipId: TipId }`.

**Rules:**
- Prices: $2 for skimmer, cabinet_key, toolkit and locker; $3 for wire_clippers, outfits, pockets and counterfeits; $4 for keycards; $5 for each heist tip.
- Offers are the next two not bought, less the number sold this shift, in `TIPS` order; while `isHeistOpen` the heist tips come first. Carried cash only, like Dez's other goods.
- What each says, in Dez's voice, at most 45 words, checked against the rules in the code: what the tool or trick does, where to get it, what it earns or opens, and the one thing that gets you caught.
- The heist tips cover: the keycard for the lobby and the camera in it; the code in the manager's safe, good for one shift; the three dials, the noise a mistake makes, the alarm, the front entrance and an espresso.
- The tab shows offers with a price and title only, then the bought ones with their text. When two are sold: `That's enough talk for today.` When all are: `You know everything I know.`
- Buying shows the text at once in the row. The refusal, double-click and focus rules of the Buy tab hold.

- [ ] **Step 1: Write the failing tests:** order and count of offers over several shifts; heist order; cash, refusal, a third tip and a bought tip refused with `state` itself; tips kept over `NEXT_SHIFT` and gone after a restart; a fresh shift draws as before; every text within 45 words; the tab's rows, notes, focus and double click.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** List in the report the code each tip's claims were checked against.
- [ ] **Step 4: Run the gates and commit** `feat: V6 buy tips from Dez`.

---

### Task 5: The guidebook

**Files:**
- Create: `src/ui/guidebookModel.ts`, `src/ui/guidebookModal.ts`
- Modify: `src/world/employeeRoom.ts`, `src/world/interactables.ts`, `src/main.ts`, styles
- Test: create `tests/ui/guidebook.test.ts`; modify `tests/world/employeeRoom.test.ts`

**Interfaces:**
- Consumes: `boughtTips(state, playerId)` from Task 4.
- Produces: `buildGuidebook(state, playerId, bindings: KeyBindings): readonly { title: string; lines: readonly string[] }[]`. Interactable `guidebook`. App mode `'guidebook'`.

**Rules:**
- Pages and titles: `Your First Shift`, `Controls`, `Jobs and Tools`, `Games and Tickets`, `The Casino`, `Your Locker and Upgrades`, `Guards and Disguises`, `Buying the Arcade`, then `Dez's Tips` once one is bought.
- Each page has at most 90 words in short plain lines, true in the current rules, with numbers read from the config and quota from the state. Page 3 says Dez sells tips. Page 8 names the four payments and says only that there is another way.
- It opens on page 1, and on the last page read when opened again in the same run. Left and Right, and Previous and Next buttons, turn pages and stop at the ends. `Page 2 of 8` shows. Escape or E closes.
- The shift clock, people, guards, board refresh, music position and every timed effect treat the mode as Pause does. The music keeps playing.
- It can't be opened during an escort or a catch.
- The book is an open book with two pages on the table, clear of the mug, and glints like nothing else: no scavenge spot moves. `[E] Read the Guidebook`.
- At the start of shift 1 of each run, a toast for 10 s: `New here? There's a guidebook on the Break Room table.`

- [ ] **Step 1: Write the failing tests:** titles, page count with and without tips, word limits, rebound keys on page 2, numbers following the config; paging by key and button and its ends; reopening on the last page; focus and Escape; everything that stops with Pause stops here; the prop, its prompt and its place on the table; the toast once per run.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V6 a guidebook in the Break Room`.

---

### Task 6: Browser smoke script (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-27-pay-to-work-v6/smoke-v6.cjs`, on the pattern of V5D's

- [ ] **Step 1: Write it**, headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. Sections: A the guidebook, its pages and stopped clock; B sitting on one seat of each kind, looking round, standing, a catch while seated; C each jukebox, its prompt, the volume between them and in a power cut; D the Tips tab, two sales, the refusal and the guidebook's last page; E the frame rate beside each new jukebox. Screenshots of every new prop and window at 1024x768.
- [ ] **Step 2: Run** `node --check` on it, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the script itself; the user does.

## Coverage

| Spec | Task |
|---|---|
| A guidebook | 5 |
| B sitting | 3 |
| C jukeboxes and music | 1, 2 |
| D Dez's tips | 4, 5 |
