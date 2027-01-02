# Pay to Work: handover

## V9 update, 1 January 2027

V8 (the casino upstairs) is on `main`. V9 is built and reviewed on its branch `2027-01-01-pay-to-work-v9` and **not merged**: the browser pass and the word to merge are the user's. The plan is `docs/superpowers/plans/2027-01-01-pay-to-work-v9.md`. What it added:

- **The casino's stairs are closed in.** Both are rows in `CASINO_STAIRS` (`src/world/floors.ts`), each with a `CasinoShaft`: its block, the foot, the turn at the top and the doorway into the casino. All their walls and the casino's are `CASINO_WALL` red.
- **50 cabinet slots** (48 before): two more machines and a divider near the food court's fire exit. All rules take the count from `TOTAL_ARCADE_CABINET_SLOTS`.
- **Shelves with free bays** in the storage hall, different every day, where the player can leave tools, soap and ticket rolls.
- **Better signs in the basement** and **a second row of seats** in the food court.
- **Home, saving between days and a larger Escape menu.**

- **After the playtest:** keycard doors have no alarm of their own (the vault has). Maintenance workers can be pickpocketed, and only their keycard (`maintenance: true` on a `SecurityKey`) opens the electrical room; a guard's opens the rest.

How the new parts work is in "How the building works" and "Runs and saves" below. The V7 and older notes are history.

## V7 update, 30 December 2026

The feature work and code review below are complete on `2026-12-29-pay-to-work-v7`. The remaining steps are the user's browser pass and explicit approval before merging. The earlier work list below is historical. The V7 script and review notes live beside `progress.md` in the local V7 workspace.

- Eight fixed crates and the guard checks are live. The ninth is on a truck. Workers set out early to reach it, aiming to roll out after 100 to 160 seconds downstairs and 40 seconds upstairs. Work, an inspection, the lift or a player in the way can delay them.
- The truck passes between the Token Tap booths, through the east arch and into the South lounge. If interrupted, it returns to its bay before departure or finishes unloading after departure. A bell in a sealed car places the rider on the landing. Guards remember a witnessed boarding through loading.
- The basement hum uses a 60 Hz sine at 0.004. The guidebook, tips, job board and prize cage text use the new locations. The prize-box job now takes one trip for $3.
- Run the V7 script only as the user. Its A-G sections include the moved vault. Legacy V5C and V5D vault staging still assumes a single floor and the old monitor layout. The original scripts are preserved.

Written for somebody who knows nothing about this project. Read this file first, then what it points to.

## What it is
A first-person browser game: you work in an arcade by day and may rob it. TypeScript, Vite, Three.js, rapier3d-compat (physics), Web Audio, Vitest. Windows 11, checkout `C:\Users\adsle\arcade-minigames`, GitHub `alexslep04/arcade-minigames`.
- `src/sim/`: the rules, pure and seeded; no three, physics, DOM, or imports from world or ui.
- `src/world/`: the building, guards, workers, customers, lights, physics.
- `src/ui/`, `src/*.ts`: windows, controllers; `src/main.ts` wires it all and has no unit tests.
- `docs/superpowers/specs/` and `docs/superpowers/plans/`: a design and a plan for every version. Ideas for later: `specs/pay-to-work-future.md`.

## The user's rules (binding)
- **Never push or merge to `main` without the user's word.** Commit and push the working branch often.
- **Never run browser tests or smoke scripts.** The user does the browser pass. Never start or stop a server, never touch port 4000 or a process you didn't start. Pointer lock behaviour must not change.
- Before every commit `npm test`, `npx tsc --noEmit` and `npm run build` must pass: `bash docs/superpowers/handoff/gates.sh` from the repo root runs all three and must end `GATES PASS`. `GATE_WORKERS=4` when other things run.
- Never commit secrets or anything under `.superpowers/` (git-ignored local workspaces). Keep those folders; the user reuses the smoke scripts.
- The user leads balance: don't change prices or pay beyond what the design says.
- Decide open points yourself, write them down as rulings, and tell the user at the end.
- Several agents or tests at once are fine. The user wants to save tokens now, so prefer fewer.
- Talk to the user in short, plain words, result first. Plans don't name AI models.

## Earlier checkpoint
Branch `2026-12-29-pay-to-work-v7`, pushed. `main` holds V6 and nothing of V7. The V7 branch also carries the quieter claw machine hum the user asked for.

| Task | State |
|---|---|
| 1 floors, 2 stairs walking, 3 one floor drawn, 4 basement and South stairs, 5 electrical and West stairs, 6 storage and cage, 7 vault, East stairs and fire exit | done, reviewed |
| 8 goods lift and vent | done, reviewed |
| 9 basement guard and camera | done, reviewed |
| 12 two storage jobs (restock the bar, load ticket rolls) | done, reviewed |
| Faster tests (a full run went from about 14 to 6 minutes) | done |
| 10 hiding crates | the rules, controller and model are done and reviewed; NOT in the game yet |
| 11 rolling crate, 13 words and sounds, 14 smoke script, final review | not started |

Everything done is on the V7 branch. The last code commit is 14c2525, joined unchanged: 4178 tests, types and build pass. Apart from the crates nothing is half finished, and no other branch holds work that is missing here. The branches `...-v7-task-N` are all merged.

## Original V7 work list (completed except browser pass and merge approval)
Requirements for each are in `docs/superpowers/plans/2026-12-29-pay-to-work-v7.md` under the task's number; the design `docs/superpowers/specs/2026-12-29-pay-to-work-v7-design.md` is the authority where they differ. The plan's "one Node command at a time" no longer applies.

1. **Task 10, second half: hiding crates in the building.** All instructions: `v7-task-10-second-half.md` beside this file.
2. **Task 11: the rolling crate.** Needs 10 and the lift. `TROLLEY_PLACE` is in `storageLayout.ts`; the run to the lift goes past its front at z 22.4 or less (the front stands out to z 23.0). `crossings.stepLift` returns the lift's event: at `halfway` the trolley, crate and worker change floors. The trolley must be among the lift's `bodies`; the crate (1.3 x 1.0 m) needs its own doorway check, which now looks at points only. The lift needs a small hold while loading. `callOff` drops any trip while an escorted player stands in the car. `HideCrates3d` can't move a crate yet, `HidingController.leave()` can't refuse between floors, and it keeps the crate object it got in with, so look the crate up again as it moves. `inLiftDoorway` allows for a body of 0.4 m.
3. **Task 13: words and sounds.** Known stale texts: `src/sim/tips.ts` ("take one from the stockroom unseen"), the raid toasts and "Stockroom already raided this shift"; Dez's clippers tip doesn't say electrical is downstairs; no tip names the fire exit. Search all of `src/` anyway.
4. **Task 14: smoke script**, written but not run: `.superpowers/sdd/2026-12-29-pay-to-work-v7/smoke-v7.cjs`, on the pattern of `.superpowers/sdd/2026-12-27-pay-to-work-v6/smoke-v6.cjs`. Check that the older ones (`smoke-v5a` to `d`, `smoke-v6`) don't use places that moved.
5. **Final review** of the whole branch against `main` (src and tests), one round of fixes, then the full gates.
6. **Tell the user**: what to look at, the rulings below, the open question; ask before merging to `main`. Merge with `git merge --no-ff`, check that the result equals the tested tree, push, verify.

After V7 (each needs its own design, approved by the user, before building): part 2 casino upstairs, food court with all vending machines and a Deluxe one; part 3 new people present only some shifts; part 4 start menu and saving. Section "The four parts" in the V7 design and `pay-to-work-future.md` have the details.

## Prize-box decision, 30 December 2026
The user chose a single trip from the basement prize cage to the Prize Counter. Pay stays at $3.

## Nobody has seen any of it
No browser has run for V5, V6 or V7. For the user's pass on V7: light and signs in the basement, all four stairs, the electrical room, storage and the wire cage, the vault and fire exit, the lift ride from inside, the vent's dark screen, Pause and Alt-Tab in the vent and in the moving lift, holding E right through the crawl, the basement guard's walk and camera picture, the crates, camera pictures on the monitor wall, frame rate downstairs.

## How the building works (learn this before changing it)
- Three floors, stacked for real. A position is `XZ` from `src/world/floors.ts`: `{ x, z, floor? }`; `floor` missing means 0, the arcade; the basement is -1 at y -4 and the casino is 1 at y 5. Type positions as `XZ`; `{ x: number; z: number }` lets a Vector3 through and loses the floor.
- `floors.ts` imports nothing. Every rule about two people goes through `floorsMeet`/`distanceOnFloor`; the ground is `groundY` (people) and `groundBelow` (physics). No two flights lie over each other.
- Stairs down are rows in `STAIRS` (South, West, East, fire), built by `buildStairs`. The two up to the casino are `CASINO_STAIRS`, closed in on all sides; `ALL_STAIRS` is both lists. Rules for a new one down: at least one `via` point; wall faces on the flight's edge or inside it; no collider under the lower half; a door hinged at the well's wall or 0.45 m clear of it; first step 1.5 m behind the door; a search point on the landing; slab, steps and walls are occluders.
- Layout data: `basementLayout.ts`, `storageLayout.ts`, `vaultLayout.ts`, `staffWingLayout.ts`; doors and areas in `doorRegistry.ts` and `outerDoors.ts`. Guard nodes are numbered and tests pin the counts: append, never reorder. A new node on the arcade floor without a zone shifts the guards' seeded patrols, unless it is `passing`.
- A `passing` node is only a way through: nobody starts there, strolls there or stops there, so it shifts no draw. A casino node with `over` shares a patrol stop with the food court node of that number: the two count as one stop in the guards' draw.
- Shelves: the rules are in `src/sim/shelves.ts` (which bays are free, what fits, storing and taking), the E press in `src/shelfActions.ts`, the places of the bays in `shelfBaySpot` (`storageLayout.ts`), the goods, stored things and aim targets in `src/world/shelfStock.ts`, the row signs in `storageProps.ts`, the prompts in `shelfBayPrompt` (`interactables.ts`). The layout comes from a seed made of the day and its cabinets, so it costs no draw. Stored things are gone when the shift ends.
- Lights: a pool of 29 real lights that never changes size (`lighting.ts`, `floorView.ts`); lamps are data. Never add a light to a floor's group.
- Guards: `canWalk` answers are remembered for one alarm or update and dropped when a door opens; anything new that opens a door inside `update` must drop them too. `pathDistance` caches one starting point, so ask all distances from one end before the other.
- Lift and vent: `src/crossingPorts.ts` (`crossings`), rules in `src/world/goodsLift.ts` and `src/world/vent.ts`; `playerHidden()` in main.ts is what guards, cameras and customers ask.
- The basement guard draws from `basementRng`, never `rng`: a draw from `rng` changes the upstairs patrols. New `Guard` fields are set in `putOnDuty`.
- Tests remember walks (`tests/world/rememberWalks.ts`): anything new that blocks `canWalk` and moves must go through `registerOccluder`/`unregisterOccluder`, or the tests see it where it was.
- Tests in the real building: `tests/world/buildArcade.ts`, `guardArcade.ts`, `roomChase.ts`, `basementWalk.ts`. `physicsFloors.test.ts` has a walking player to copy.
- Several files have CRLF line ends; scripts that edit them must cope.

## Runs and saves (learn this before adding state)
- `RunSession` (`src/runSession.ts`) decides how one gets from run to run: New Game, loading, restarting, the next day, Pause and Home. It asks before anything is lost. main.ts hands it the parts.
- Who resets what when the run changes:
  - `closeRun` stops and closes all that the old run has going: hiding, lift, escort, minigames, tables, windows, alarm, messages. Something new that runs, opens or sounds goes here.
  - The state is then replaced: by `START_RUN`, or by the saved one. Loading dispatches nothing.
  - `showRun` makes the building follow the new state: doors, guards, crowd, cabinets, tables. Something new that the building shows goes here, or in `followNewDay`, which `showNextDay` uses too.
  - `putPlayerAtStart` puts the player at the start and lets go of held keys.
  - A timer, or a game that ends by itself, goes through `session.whileThisRun(...)`, so an old run can't reach into a new one.
- A saved day is a checkpoint (`src/sim/runCheckpoint.ts`): the state before a shift or after it, never during one. `src/runSaves.ts` keeps the days in the browser's storage. A save that fails one check is refused.
- **A new field in `GameState` needs a checker in `runCheckpoint.ts`.** The types demand one; make it as strict as the rules are.
- **A change of the format raises both versions**: `version` in `runCheckpoint.ts` and `RUN_SAVES_VERSION` in `runSaves.ts`. A new field is such a change.
- **A change to `createShelves` or to the number of cabinet slots makes old saves unreadable**, as the checks compare a save with what the game would make itself. Raise the versions then too.

## Decisions made in V7, to tell the user
- The basement was planned and built without a separate approval of the plan (the design was approved).
- New job types are drawn as often as the old ones.
- From some spots the far West wing is a little darker than before (87% beside the East stairs), so that lights don't flick on the stairs.
- Caught in the dark: the worker hurries, so the wait is about 60 s (89 s without; it was 52 s before V7).
- Stopping halfway on the stairs after being seen going up is a fair trick; the next report finds you.
- A mistake at a vault dial is heard within 45 m of walking (was 20): the whole casino.
- The prize cage has two doors; nowhere worth robbing has only one way out.
- The vent refuses what is big (deed, crates, boxes, mop, glasses, trash), not small tools or a ticket roll.
- Losing you near crates, a guard opens up to three within 8 m by walking distance, passing over each at one in three.
- A guard waits at a stair's head only while the player is in the basement; upstairs that would weaken today's chase.
- The basement guard's round takes up to 89 s. He passes one end of each aisle, looks at the West stairs' foot from about 7 m, and never sees the stand at the prize cage's ticket crate. A stop at a crate (Task 10) comes on top of the 90 s; the test measures rounds without one.
- There is one more guard to pickpocket each shift.

## Small things left on purpose
- A hold in the dark lasts about 122 s if the cameras were cut before the power and the other worker is busy reporting (let the urgent repair go first).
- A guard who loses you in the doorway of the open fire exit sometimes doesn't follow.
- Sliding along the lounge's South wall at 12 to 15 degrees can still count as going in at the stairs' door (`goesThrough`).
- `verticalVelocity` grows while the player stands on furniture; check it when the crates go in, as they can be jumped on.
- The lift's departure costs two frames of 20 to 44 ms when six guards are after the player. The first time every landing place is taken, finding free floor takes about 220 ms, once.
- In an alarm frame `canReach` plans a route that `move` plans again (`securityGuards.ts`); keeping it in `g.path` saves about 28% of the walk checks.
- With exactly three hunters, `huntersBelow` may end the post at a stair a moment too early.
- Rapier's wrapper goes through every collider after each physics step, which costs the game time too; the tests switch it off (`realPhysics` in `buildArcade.ts`).
- In the sweeps for one guard (`leaveOne`) the other guards are out of the building, so those no longer cover guards answering an alarm together; `guardRoomRetry`, `people` and `guardChaseStairs` still do.
- The fridge and soap shelf say "No machine needs restocking" without a job, while the two new shelves beside them say nothing.
- `storageJobsWalk.test.ts`, `doorsOf`: a door no look hits is stored as null, and null equals null; assert that none is null.
- From V6: the Break Room jukebox hides a corner of the TV; getting up from a seat into a shut doorway.

## Details, only on the user's computer
`.superpowers/sdd/2026-12-29-pay-to-work-v7/`: `progress.md` (the ledger: every commit, ruling and review), `task-N-brief.md`, `task-N-report.md` (maps with coordinates, changed tests, measurements), the contracts for implementers and reviewers, and `task-10b-corrections.md`. `task-9-report.md` ("For the next tasks") and `task-8-report.md` ("For Task 10", "For Task 11") are worth reading before Tasks 10 and 11. Worktrees, if any remain, are under `C:\Users\adsle\arcade-worktrees\`; their `node_modules` is a junction to the main one, so remove the junction (`cmd /c rmdir <path>`) before `git worktree remove`.
