# Pay to Work V5C — Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Widen the staff hallway and watch it with a camera, make the employee room a proper Break Room, move the casino restroom beside the Blackjack tables, and leave a vault lobby where it was.

**Architecture:** Every room is placed by one bounds constant and the pure layout data around it, so the moves are data changes with the builders following. The hallway camera is one more entry in `SECURITY_CAMERAS`. Its trespass rule is a pure function beside the locked-room rules.

**Tech Stack:** TypeScript, Vite, Three.js, rapier3d-compat, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-pay-to-work-v5-design.md`, §5 (C1–C4), with §7. Values this plan fixes are marked *(plan call)*.

**Branch:** `2026-12-26-pay-to-work-v5c`, from `main` with V5B merged.

## Global Constraints

- `src/sim/` stays pure, and nothing in this part changes a sim rule or a random draw.
- Rooms that move keep their inside size, their contents and their spacing.
- No camera's cone or feed reaches into a restroom, the maintenance room, the Break Room, the security room or Dez's booth, with doors open or shut.
- Guards, workers and customers can walk everywhere they can today, and nowhere is out of a guard's reach. The existing walkability, reach and pathing tests pass with only their coordinates changed, and none is loosened or removed.
- Prop ids, door ids, area ids, spot order and nav node numbers don't change unless a task says so. Only what the player reads changes from "employee room" to "Break Room".
- Every key prompt goes through `formatPrompt`. No `innerHTML`.
- Pointer lock behaviour doesn't change. Everything built is disposed with the scene.
- Frame rate: shared geometry and materials where a prop repeats, no new shadow-casting light, and the monitor feeds keep today's drawing budget per frame.
- The deed, the heist, the keypad and the vault's inside belong to V5D. Don't build them.
- Run no browser script and no server. Never touch port 4000.
- One Node command at a time. Vitest always runs with `--maxWorkers=2`. Nothing runs in the background.
- `npx tsc --noEmit`, `npm run build` and the full test run pass before every commit.

## Review Focus

- Coordinates left behind: colliders, occluders, nav nodes and edges, search points, job spots, scavenge spots, lights, signs, minimaps, labels and comments.
- Z-fighting, floor gaps and holes in walls where a room was or now is.
- A guard chasing the player through every moved door, and a customer using every moved stall.
- The hallway alarm raised by someone allowed in, or by the player only walking past.

---

### Task 1: The staff hallway is 3 m wide

**Files:**
- Modify: `src/world/staffWingLayout.ts`, `src/world/staffWing.ts`, and whatever reads its numbers
- Test: `tests/world/staffWing*.test.ts`, `tests/world/securityGuards.test.ts`, and the walkability and camera tests

**Interfaces (produces):**
- `WING_CORRIDOR_WALL = { minZ: -26.7, maxZ: -26.5 }` and `STAFF_WING_BOUNDS.minZ = -30.3`. The hallway runs from z -23.5 to -26.5.
- Everything in the three rooms moves exactly 1 m North: props, stands, doors, frames, signs, the electrical camera, search points, and guard nodes 67 to 69. The corridor nodes move to the new middle, z -25.0, and the wing's lights stay over the hallway and the rooms.

- [ ] **Step 1: Write the failing tests.** The clear width between the hallway's walls is 3 m along its whole length. Each room's bounds have their old size. Each prop keeps its old offset from its room's back wall.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** Check that the wing's floor, ceiling and grid bounds still cover it, and that nothing now overlaps the Break Room's restroom.
- [ ] **Step 4: Run the gates and commit** `feat: V5C a wider staff hallway`.

---

### Task 2: The hallway camera

**Files:**
- Modify: `src/world/securityCameras.ts`, `src/world/securityRoom.ts`, `src/world/lockedRooms.ts` or a module beside it, `src/main.ts`
- Test: `tests/world/securityCameras.test.ts`, `tests/world/securityRoom*.test.ts`, `tests/world/lockedRooms.test.ts`

**Interfaces (produces):**
- `SECURITY_CAMERAS` gains `camera_staff_hall`, zone `staff_hall`, at the West end, 0.3 m under the wing's ceiling, looking East along the middle.
- The monitor wall draws one screen per camera and has room for 12 in the same wall space *(plan call: V5D adds one more)*. The guard at the desk still faces it.
- `HALL_WATCHED_ROOMS = ['manager_office', 'electrical_room']`
- `hallCameraTrespass({ wasRoom, room, seenAtDoor, hasPass, escorted, alarmActive }): boolean`, pure.

**Rules:**
- The alarm sounds on the frame the player goes from the hallway into the manager's office or electrical room, when the hallway camera is live (a guard at the monitors, cameras not cut) and saw the player in the last moment they were in the hallway. "Last moment" is the last frame outside the room, so the wall beside the doorway can't hide the entry.
- A valid keycard doesn't excuse it. A job pass for that room does. An escort does.
- It uses the existing alarm, siren and toast path. An alarm already on isn't raised again.
- Walking the hallway, opening a door, or entering the stockroom raises nothing.
- The camera check costs at most one ray a frame, and only while the player is in the hallway within 2 m of a watched door.

- [ ] **Step 1: Write the failing tests.**

```ts
it('sees the player before every hallway door, end to end', () => {});
it('sees nothing in the lobby, the Break Room or a restroom, with every door open', () => {});
it('sounds when a keycard holder is seen going in', () => {});
it('is silent with a job pass, in an escort, unseen, or for the stockroom', () => {});
it('is silent with the cameras cut or nobody at the monitors', () => {});
it('the wall has one screen for each camera and none overlaps', () => {});
```

- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.** The camera's drop rod reaches the wing's ceiling. Any text that counts cameras or monitors follows the list.
- [ ] **Step 4: Run the gates and commit** `feat: V5C a camera watches the staff hallway`.

---

### Task 3: The Break Room

**Files:**
- Modify: `src/world/employeeRoom.ts`, `src/world/doorRegistry.ts`, and every text the player reads that says employees' room
- Test: `tests/world/employeeRoom.test.ts` and the text tests

**Rules:**
- The sign over the door reads `BREAK ROOM`, and so does every prompt, toast, hint, job line and Inventory line about that room. Titles such as Employee Performance Review stay.
- A two-seat couch faces a wall-mounted TV. Both are scenery: no prompt, no hiding spot. The couch is solid and blocks no path to the lockers, the bench, the table or the bathroom door *(plan call: the bench goes if both don't fit)*.
- The TV shows the arcade's existing TV content if it can share a texture, and otherwise a simple still picture. It adds no per-frame redraw of its own and goes dark in a power cut like the other TVs.

- [ ] **Step 1: Write the failing tests:** the sign's text, the couch and TV present, every search point and the way to the locker and bathroom still walkable, and no leftover "employee room" in player text.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5C the employee room is a Break Room`.

---

### Task 4: The casino restroom moves beside Blackjack

**Files:**
- Modify: `src/world/stallLayout.ts`, `src/world/scene.ts`, `src/world/doorRegistry.ts`, `src/world/jobSpots.ts`, `src/world/scavengeSpots.ts`, `src/world/casinoFurnishing.ts`, `src/world/securityCameras.ts`, the customer and guard nav data, `src/ui/jobBoardModel.ts` if a label changes
- Test: `tests/world/casinoRestroom.test.ts`, `tests/world/securityCameras.test.ts`, and the nav, job spot and scavenge tests

**Interfaces (produces):**
- The annex moves 10 m North: `CASINO_ANNEX_ROOT = { x: -2.0, z: -22.5 }` and `CASINO_RESTROOM_BOUNDS = { minX: 29.0, maxX: 36.1, minZ: -15.9, maxZ: -8.5, doorZMin: -12.9, doorZMax: -11.1 }`.
- Its door, stalls, sinks, lights, sign, guard and customer nodes, search points, soap dispenser, toilets, spill spot and scavenge spot move with it, by the same 10 m, keeping their ids and numbers.
- `camera_casino_north` turns away to about yaw -0.8 *(plan call; the test decides)*, so that neither its cone nor its feed sees through the doorway.

**Rules:**
- The casino's own nav gets a way to the new doorway that crosses no table, stool or dealer, and a customer seated at either Blackjack table leaves room to walk past.
- The palm, the wall suits, sconces and anything else on the East wall make way for the door, its sign and its swing.
- This task leaves the old doorway as solid wall, with no gap, floor or collider behind it. Task 5 opens it again.

- [ ] **Step 1: Write the failing tests** by changing the coordinates in the existing ones, and add: a customer walks from the casino's South end to each stall and back, a guard follows the player to the last stall, and no camera sees any point in the restroom with its door open.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5C the casino restroom moves beside Blackjack`.

---

### Task 5: The vault lobby

**Files:**
- Create: `src/world/vaultLayout.ts` (pure data), `src/world/vault.ts`
- Modify: `src/world/scene.ts`, `src/world/doorRegistry.ts`, `src/world/areas.ts` if it needs the room, `src/world/interactables.ts`
- Test: create `tests/world/vault.test.ts`

**Interfaces (produces):**
- `VAULT_LOBBY_BOUNDS = { minX: 29.0, maxX: 31.8, minZ: -4.4, maxZ: 0.4, doorZMin: -2.9, doorZMax: -1.1 }`, on the old doorway *(plan call)*.
- `VAULT_ROOM_BOUNDS = { minX: 32.0, maxX: 36.1, minZ: -5.9, maxZ: 1.5 }`, kept free for V5D. Nothing is built there yet.
- `VAULT_DOOR = { x: 31.9, z: -2.0, width: 1.6, height: 2.2 }`, a round steel door with a wheel, on the lobby's East wall.
- Area `vault_lobby`: no customers, no workers, guards may follow. One search point inside. Interactable `vault_door`.

**Rules:**
- The lobby is open to the casino through the old doorway. The sign over it reads `VAULT`.
- Aiming at the vault door shows `Locked`, with no key to press.
- The door is solid, blocks sight, and nothing shows behind it.
- Customers never walk or are sent in. A guard chasing or searching reaches every part of it.
- The lobby is lit, with the ceiling height and finish of the staff wing, and its floor meets the casino's.

- [ ] **Step 1: Write the failing tests:** the prompt, the solid door, guard reach over the whole lobby, no customer node inside, no gap between the lobby and the restroom's shell, and disposal.
- [ ] **Step 2: Run** them. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates and commit** `feat: V5C a vault lobby off the casino`.

---

### Task 6: Browser smoke script (written, not run)

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-26-pay-to-work-v5c/smoke-v5c.cjs`, on the pattern of V5B's

- [ ] **Step 1: Write it.** Headless, with the pointer lock stub installed by `page.addInitScript` before the page loads. Screenshots and checks for:
  - A: the hallway from both ends, each room, and the alarm for a seen entry with a keycard
  - B: the Break Room's sign, couch and TV
  - C: the moved restroom from the casino and from inside, and a customer reaching a stall
  - D: the vault lobby and its `Locked` prompt
  - E: the monitor wall, and the frame rate standing in the casino
- [ ] **Step 2: Run** `node --check` on it, then `node .superpowers/sdd/check-browser-scripts.cjs`. Expect both to pass. Don't run the script itself; the user does.

---

## Coverage

| Spec | Task |
|---|---|
| C1 hallway | 1, 2 |
| C2 Break Room | 3 |
| C3 casino restroom | 4 |
| C4 the vault's shell | 5 |
