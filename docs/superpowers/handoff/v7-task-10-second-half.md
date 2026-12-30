# V7 Task 10, second half: putting the hiding crates in the building

Not started. The rules, controller and model are on the V7 branch, unwired: `src/world/hideCrates.ts`, `src/hiding.ts`, `src/world/hideCrates3d.ts`. Requirements: "Task 10" in the V7 plan and section B of the V7 design.

**Read the corrections first. They override the list below them.**


1. `floor.isOpen` must include walls AND doors. `getStaticFloor().blockedDisc` leaves doors out, so he could climb out through a shut door (electrical's, the vault's, the fire exit's) or into an open leaf. Ask the doors' present colliders too, or check every step with `canWalk` and no door passable. Test with a shut door.
2. `crateForRound` gets only the seven crates of the West side (storage and corridor), never the vault hallway's: the basement guard doesn't leave the West side on his round.
3. Somebody must switch the app to `'hiding'`: an `onIn` port, or main.ts checks `crateId` after `updateHold`.
4. `updateHold` gets `null` while he is escorted (or two toasts contradict each other), and while there is a `pickpocketTarget`.
5. Outside a shift the crate must not say `Hold [E] Hide`: the prompt needs the phase, or a shown reason.
6. `putIn`: `scene.update` also returns no hit (as for `sitting`); `setPlayerPose` and `resetPlayerPosition` clear the new flag.
7. `CLIMB_OUT_PROMPT` gives way to `Click to look around` when the pointer isn't locked, as `STAND_UP_PROMPT` does.
8. Tests to add in hiding.test.ts: Pause and the inventory while climbing out; a restart from Pause inside.
9. Ruling R14: the 8 m search and the 10 m of footsteps and knocks follow the real walk (design E). Pass the distance in as a function (`guards.pathDistance` exists).
10. Ruling R13: a skipped crate is passed over and the next one within 8 m considered, up to three opened.
11. Since the list was written: `climbOutPlace` became `freePlace` in `src/world/freePlace.ts`; the shared `floor` port (walls, doors, the lift's doors, bodies) is `crossings.floor` in `src/crossingPorts.ts`; `playerHidden()` is one function in main.ts that the crates join; `guards.near()` gives `after` and `sinceSeen`; `guards.send(id, { ...place, yaw }, seconds)` makes a guard stand at a place. All are on the V7 branch.
12. The places are reserved in `src/world/storageLayout.ts` (`STORAGE_CRATE_PLACES`, five; `CORRIDOR_CRATE_PLACES`, two) and `src/world/vaultLayout.ts` (`VAULT_CRATE_PLACE`, one).
13. A round of the basement begins, and the one before ends, only in `SecurityGuardManager.beginRound(g, number)` (`reset` calls it with 0, `nextOfRound` with the next). A chase only interrupts a round. Call `crateForRound` there and put the crate into `points` or beside it in `BasementRound` (`src/world/basementRound.ts`); the stop itself goes into `stepRound`, which has where he stands, for how long (`look`) and which way (`yaw`). Draw from `basementRng`, never `rng`. The stop comes on top of the round's 90 s, so the 90 s test measures rounds without one.
14. `guards.send` doesn't make a guard search, and returns false if he can't be sent. A crate blocks `canWalk`, so register it before the first walk is asked.
15. The deed's own calls don't ask `playerHidden()`, as the deed can't go through the vent; with crates they must.

---

## Choices the brief left open
1. "Up to 3, each skipped at 1/3": a skipped crate is passed over and he goes on to the next within 8 m. The other reading (only the nearest three are candidates) opens fewer.
2. If several guards saw him get in, one comes: who saw him last, then the nearer.
3. He counts as hidden until he stands outside, so also during the 0.5 s of climbing. A lid that comes up in that time finds him.
4. "35 degrees each way" holds for left, right, up and down.
5. With no free floor within 6 m he gets out at the crate's first place, on top of whoever is there. He is never left inside or put behind a wall or on a stair.
6. Knocks are heard as far as footsteps (10 m), and only from inside.
7. Draws: `crateForRound` 2, `cratesToSearch` one per crate in the list.

## What the second half has to do

### Data and scene
- `hideCrates.ts`: export `HIDE_CRATES` (five in storage, two in the corridor, one in the vault hallway). `yaw` is the way the slit faces. `stand` needs no `floor`; it takes the crate's. Leave 0.1 m behind the crate for the lid. The size is `HIDE_CRATE_SIZE` (1.3 x 1.0, 1.2 m high).
- `scene.ts` (`ArcadeWorld`): build `new HideCrates3d(scene, HIDE_CRATES)` (it hangs each in its floor's group); for each crate `physics.addStaticBox` (a 90 degree yaw swaps w and d), `interactables.register(id, crates.group(id))`, `interactables.registerOccluder(crates.solid(id))`. Do it before the static floor grids are made. Call `update(dt)` each frame and `dispose()` before the scene sweep.
- Deferred minor from Task 2: `verticalVelocity` grows while he stands on furniture. The crates can be jumped on; check it here.
- `interactables.ts`: add `HideCrateId` to `InteractableId`, an `isHideCrateId`, and a prompt: `HIDE_PROMPT`, or `hiding.refusal(id)` not actionable.
- `sfx.ts`: add `playCrateLid()`, `playFootstep(loudness)`, `playKnock(loudness)`; loudness is in (0, 1]. `playWrong` exists.

### Ports of `HidingDeps`
| Port | Connect to |
|---|---|
| `crates` | `HIDE_CRATES` |
| `player.place` | `world.getPlayerPlace()` |
| `player.putIn` | new in `scene.ts`, after the pattern of `sitPlayer`: body to the crate, camera to `slitEye(crate)`, no walking or falling (`updateMovement` is skipped while `this.sitting`), `forgetPlayerMove`. Set the view at once. Do NOT reuse `SeatGlide` for the turn: the 35 degree limit runs each frame and would fight it |
| `player.putOut` | `world.standPlayer({ x, y: groundY(at), z })` |
| `player.look` / `turn` | new getter and setter for the private `yaw` and `pitch` in `scene.ts`; `turn` calls `applyCameraOrientation` |
| `floor.isOpen` | `!world.getStaticFloor(floorOf(p)).blockedDisc(p.x, p.z, PLAYER_RADIUS_M)` |
| `floor.isClear` | every one of `crowdBodies()` at `distanceOnFloor` >= 0.7 (as `STAND_CLEAR_M` in `seating.ts`) |
| `guards.bodies` | `guards.getBodies(true)`: guards only |
| `guards.isOpening`, `watchCrate`, `sawHimLeave` | new in `SecurityGuardManager`, below |
| `escorted` | `escort !== null` |
| `hunt` | `{ wanted: isOutfitWanted(), alarm: alarmActive(), deed: carriesDeed(state) }` |
| `catchPlayer` | a new guard method that goes through the private `catchPlayer(g)`, so that `caught` is set and `onCatchPlayer` runs `startShakedown`. While `catchesHeld()` nobody may be caught: let that guard pursue instead |
| `onOut` | `if (mode === 'hiding') setMode('walking')` |
| `toast`, `sound`, `looks` | `hud.showToast`, `sound`, the `HideCrates3d` |

### `main.ts`
- `AppMode` gets `'hiding'`; add it to `GUARD_LIVE_MODES`. `playerHidden = () => hiding.playerHidden()`.
- `setMode`: call `hiding.enterMode(nextMode)` next to `seating.enterMode`. `setInputEnabled` must be true for `'hiding'` (looking round).
- `onHisOwn`: include `'hiding'` (Pause on losing the pointer, click to look, stamina, objective). Then check its other users: `changeDisguise` in the key handler does `setMode('walking')`, which would throw him out.
- `resumeFromPause`: back to `'hiding'` when `hiding.crateId` is set.
- `openInventory` (returns unless walking) and the end of `openStealth`'s session (`setMode('walking')`): the inventory must open from hiding and come back to it. Left as it is, closing it puts him out of the crate. The second inventory-key branch in the key handler needs `'hiding'` too.
- Key handler: a fresh Interact press in `'hiding'` calls `hiding.leave()`. In walking, a press on a crate returns early, as for `isScavengeSpotId`; the escort check before it stays.
- `tick`: `hiding.updateHold(holdDt or dt, eKeyHeld, mode === 'walking' && shift ? currentHit?.id ?? null : null)` EVERY frame, inside a crate too, or the held key is not seen to be let go. `hiding.step(dt)` only while `mode === 'hiding'`, after `guards.update`. Add `hiding.progress` to `holdProgress`, `CLIMB_OUT_PROMPT` to `rawPrompt` and `promptActionable`.
- `startShakedown`: `if (mode === 'sitting')` also for `'hiding'` (a no-op after `lidOpened`, needed for any other catch).
- `handleRestartRun`: `hiding.forceOut()` beside `seating.standUp()`. The bell and the next shift go through `setMode`.
- `crowd = { ...crowd, player: null }` also when hidden. `people.beginFrame` / `syncBodies` and `world.updateOuterDoorTraffic` still get `playerPos`: hidden, he must block no capsule and hold no door.
- `workersLive`, `jukeboxTuneVolume`, `isTimeStopped` need nothing for the new mode.

### Who must ask `playerHidden()`
- `securityGuards.ts`: `update` (the `hidden` it already works out for a shut stall is the place: it stops sighting and pursuit), `hasCaught`, `stepStand`, `hasLineOfSight` (all go through `sees`), `aimTail` and `tail` (else the tail walks to the crate and gives him away). `investigate` keeps the last known place by itself.
- Cameras: `main.ts` `reportCameraSighting` via `cameraReportDue`'s `camerasSee`, and `securitySees`, which has both the guards and the cameras in it.
- `bystanders.ts` `createBystanders().findWitness` (customers and workers both). `main.ts` `findBystanderWitness` and the pickpocket's `hasWitness` go through it.
- `lockedRoomWatch.ts` `LockedRoomWatch.step`: the vault hallway's crate. `hallCameraSees` and `securitySees` must be false. The door alarm goes by his place, so he must not count as stepping in when he gets out.
- `reporters.ts`: a report in flight goes on; its `at` is where the act was. No new one starts, as nobody sees him. I found no read of the player's place in that file.
- Crowd: `CrowdContext.player` null covers `npcs.ts`, `workerBrain.ts` and `workers.ts`.
- `heistFlow.ts` `DeedAlert.step(dt, carried, hidden)`: hidden behaves as not carried, so the 10 s begin anew.

### New in `securityGuards.ts`
- When each guard last saw the player, wanted or not, on the guards' clock. Today only a wanted player's sightings are kept (`trail`). `watchCrate(id, seenAt)` gives `guardToOpen` each guard's seconds since then, and sends the one it names.
- `crateForRound(HIDE_CRATES of the basement, this.rng)` once a round of the basement (rounds come with Task 9), `cratesToSearch(lastKnown, HIDE_CRATES, this.rng)` when a pursuit is lost. Existing seeded guard tests must not shift: draw only where crates are set.
- Walking to a crate: to one of its `stand` places he can reach. At it, a `CrateOpening`: `'knock'` calls `hiding.knock(id)`; `'lid'` calls `looks.openLid(id)` and then `hiding.lidOpened(id, guardId)`. After `'caught'`, leave the `update` loop as `catchPlayer` does. `isOpening(id)` is true from the knock to the lid.
- Anything that takes him away (an alarm, a sighting, an escort, `reset`) drops the opening, or the crate stays refused.
- `sawHimLeave(id)`: he turns to the player; wanted, he pursues.
- The guard stands on one climb-out place; the controller then uses the other.

### Brief tests still to write
- `HIDE_CRATES`: five, two and one; both places of each free and walkable; no crate blocks a route, door or stair.
- The hidden player is not seen by guards, cameras, customers, workers or the locked-room watch, and nobody bumps into or queues behind him.
- `a hidden player with the deed is not called out`, and the calls begin anew on leaving (`DeedAlert`).
- `a power cut changes nothing inside`.
- `watchCrate`, the checks on a round and after a loss, the knock and the lid with real guards, on the guards' own rng.
- `leaving during the knock works, and the guard sees it`: proven for the controller only; still needed with a real guard.
- `Pause and the inventory come back to hiding`, `the bell ends hiding and the deed goes back`: proven for `enterMode` and the sim; still needed through `main.ts`.
- `'hiding'` is guard-live. Whatever is in his hands stays there (the controller never touches the state).
- The catch from a crate during `catchesHeld()`; a restart from inside.

### For Task 11 (rolling crate)
`HideCrates3d` has no way to move a crate and `leave()` has none to refuse between floors. `crates()` is a function, so a moving crate's place can come through it, but `step` keeps the `HideCrate` he got into: it must then be looked up again.

## Concerns
- The vertical 35 degrees mostly shows him the dark lid or the boards. Say so if up and down should be tighter.
- A running guard's footsteps come about eight a second, in time with his legs as animated. It may sound hurried; `STEP_LENGTH_M` in `hiding.ts` sets it.
