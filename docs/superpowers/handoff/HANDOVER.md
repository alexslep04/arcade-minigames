# Pay to Work: handover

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

## Where things stand
Branch `2026-12-29-pay-to-work-v7`, pushed. `main` holds V6 and nothing of V7. The V7 branch also carries the quieter claw machine hum the user asked for.

| Task | State |
|---|---|
| 1 floors, 2 stairs walking, 3 one floor drawn, 4 basement and South stairs, 5 electrical and West stairs, 6 storage and cage, 7 vault, East stairs and fire exit | done, reviewed, on the V7 branch |
| 10 crates, rules only | done, reviewed, on the V7 branch, not in the game yet |
| 8 goods lift and vent | built on branch `2026-12-29-pay-to-work-v7-task-8b` (c48e8e8), in review; owes a full gates run |
| 9 basement guard and camera | being built on `2026-12-29-pay-to-work-v7-task-9` |
| 12 two storage jobs (restock the bar, load ticket rolls) | done, reviewed, on the V7 branch |
| Faster tests | being done on `2026-12-29-pay-to-work-v7-task-6`; check that no spot or case was lost |
| 10 second half, 11, 13, 14, final review | not started |

If this table still says "in review" or "being built", the last session was cut off: look at those branches, finish or check them, and merge them into the V7 branch first.

## What is left of V7, in order
Requirements for each are in `docs/superpowers/plans/2026-12-29-pay-to-work-v7.md` under the task's number; the design `docs/superpowers/specs/2026-12-29-pay-to-work-v7-design.md` is the authority where they differ. The plan's "one Node command at a time" no longer applies.

1. **Task 10, second half: hiding crates in the building.** All instructions: `v7-task-10-second-half.md` beside this file.
2. **Task 11: the rolling crate.** Needs 10 and the lift. `TROLLEY_PLACE` is in `storageLayout.ts`; the run to the lift goes past its front at z 22.4 or less (the front stands out to z 23.0). `crossings.stepLift` returns the lift's event: at `halfway` the trolley, crate and worker change floors. The trolley must be among the lift's `bodies`; the crate (1.3 x 1.0 m) needs its own doorway check, which now looks at points only. The lift needs a small hold while loading. `callOff` drops any trip while an escorted player stands in the car. `HideCrates3d` can't move a crate yet, `HidingController.leave()` can't refuse between floors, and it keeps the crate object it got in with, so look the crate up again as it moves.
3. **Task 13: words and sounds.** Known stale texts: `src/sim/tips.ts` ("take one from the stockroom unseen"), the raid toasts and "Stockroom already raided this shift"; Dez's clippers tip doesn't say electrical is downstairs; no tip names the fire exit. Search all of `src/` anyway.
4. **Task 14: smoke script**, written but not run: `.superpowers/sdd/2026-12-29-pay-to-work-v7/smoke-v7.cjs`, on the pattern of `.superpowers/sdd/2026-12-27-pay-to-work-v6/smoke-v6.cjs`. Check that the older ones (`smoke-v5a` to `d`, `smoke-v6`) don't use places that moved.
5. **Final review** of the whole branch against `main` (src and tests), one round of fixes, then the full gates.
6. **Tell the user**: what to look at, the rulings below, the open question; ask before merging to `main`. Merge with `git merge --no-ff`, check that the result equals the tested tree, push, verify.

After V7 (each needs its own design, approved by the user, before building): part 2 casino upstairs, food court with all vending machines and a Deluxe one; part 3 new people present only some shifts; part 4 start menu and saving. Section "The four parts" in the V7 design and `pay-to-work-future.md` have the details.

## Open question for the user
The prize-box job is now about 90 s of walking for the same $3 (it was 12 s). Leave it, pay more, or make it one trip?

## Nobody has seen any of it
No browser has run for V5, V6 or V7. For the user's pass on V7: light and signs in the basement, all four stairs, the electrical room, storage and the wire cage, the vault and fire exit, the lift ride from inside, the vent's dark screen, the crates, camera pictures on the monitor wall, frame rate downstairs.

## How the building works (learn this before changing it)
- Two floors, stacked for real. A position is `XZ` from `src/world/floors.ts`: `{ x, z, floor? }`; `floor` missing means 0, the basement is -1 at y -4. Type positions as `XZ`; `{ x: number; z: number }` lets a Vector3 through and loses the floor.
- `floors.ts` imports nothing. Every rule about two people goes through `floorsMeet`/`distanceOnFloor`; the ground is `groundY` (people) and `groundBelow` (physics). No two flights lie over each other.
- Stairs are rows in `STAIRS` (South, West, East, fire), built by `buildStairs`. Rules for a new one: at least one `via` point; wall faces on the flight's edge or inside it; no collider under the lower half; a door hinged at the well's wall or 0.45 m clear of it; first step 1.5 m behind the door; a search point on the landing; slab, steps and walls are occluders.
- Layout data: `basementLayout.ts`, `storageLayout.ts`, `vaultLayout.ts`, `staffWingLayout.ts`; doors and areas in `doorRegistry.ts` and `outerDoors.ts`. Guard nodes are numbered and tests pin the counts: append, never reorder. A new node upstairs without a zone shifts the guards' seeded patrols.
- Lights: a pool of 29 real lights that never changes size (`lighting.ts`, `floorView.ts`); lamps are data. Never add a light to a floor's group.
- Guards: `canWalk` answers are remembered for one alarm or update and dropped when a door opens; anything new that opens a door inside `update` must drop them too. `pathDistance` caches one starting point, so ask all distances from one end before the other.
- Tests in the real building: `tests/world/buildArcade.ts`, `guardArcade.ts`, `roomChase.ts`, `basementWalk.ts`. `physicsFloors.test.ts` has a walking player to copy.
- Several files have CRLF line ends; scripts that edit them must cope.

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

## Small things left on purpose
- A hold in the dark lasts about 122 s if the cameras were cut before the power and the other worker is busy reporting (let the urgent repair go first).
- A guard who loses you in the doorway of the open fire exit sometimes doesn't follow.
- Sliding along the lounge's South wall at 12 to 15 degrees can still count as going in at the stairs' door (`goesThrough`).
- `verticalVelocity` grows while the player stands on furniture; check it when the crates go in, as they can be jumped on.
- When the lift and vent (8b) are merged: `isTooBigForVent` in `src/crossings.ts` must let `ticket_roll` through beside `soap`.
- The fridge and soap shelf say "No machine needs restocking" without a job, while the two new shelves beside them say nothing.
- `storageJobsWalk.test.ts`, `doorsOf`: a door no look hits is stored as null, and null equals null; assert that none is null.
- From V6: the Break Room jukebox hides a corner of the TV; getting up from a seat into a shut doorway.

## Details, only on this computer
`.superpowers/sdd/2026-12-29-pay-to-work-v7/`: `progress.md` (the ledger: every commit, ruling and review), `task-N-brief.md`, `task-N-report.md` (maps with coordinates, changed tests, measurements), the contracts for implementers and reviewers, and `task-10b-corrections.md`. Worktrees, if any remain, are under `C:\Users\adsle\arcade-worktrees\`; their `node_modules` is a junction to the main one, so remove the junction (`cmd /c rmdir <path>`) before `git worktree remove`.
