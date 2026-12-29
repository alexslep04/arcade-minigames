# Pay to Work V7: Downstairs

Part 1 of four. Approved by the user on 2026-12-29 ("The design matches on. Begin with implementation."). Values marked *(my call)* were filled in and can be changed.

## Why
The user: the staff hallway is so narrow that once the power is cut "there's like no possible way of escaping", the building feels "very flat", and the electrical room is next door to what it helps you steal. The crime should be a journey: tamper in one place, run across the map, steal in another, and choose a way out.

## The four parts
1. **This one:** stairs and a basement, with electrical, storage, the vault and crates to hide in.
2. The casino moves upstairs. A food court takes its hall, with all the vending machines and a Deluxe one.
3. New people who are there only some shifts: electrician, locksmith, delivery driver, vending technician, high roller.
4. A start menu, and saving between shifts.

The user plays and tweaks each part before the next starts.

## Goals
- Nothing worth stealing is beside the electrical room, and nowhere worth robbing has only one way out.
- Going downstairs feels like going downstairs: real stairs, a lower ceiling, a different sound and light.
- There are honest reasons to be in the basement on an ordinary shift.
- Hiding in a crate is tense, not a sure escape.

## Not in this part
The casino move, food court, Deluxe machine, new people, menu, saves, detention room, printing fake tickets, multiplayer. The loading dock and the laundry chute wait for the people and the casino floor that use them. No change to payouts of anything that exists now.

**It would be a failure if** guards noticed or caught the player through a floor, if the power cut were again a dead end, or if the basement were a long empty walk.

## A. The building

```
MIDDLE FLOOR (north at the top)
 [stairs W][office][old stockroom]-[Break Room][Maint.]  entrance  [Security]
 [staff hallway ================]
   |new door        |present door
 West wing             lobby, arcade hall      [fire   | casino |[stairs E]
 Token Tap             South lounge             exit]  |        |
   [lift]              [restroom][stairs S]
BASEMENT
 stairs W                                 ||
 storage hall, prize cage                 ||   vault - vault hallway - stairs E
 service corridor all round it            ||           |
   [lift]          [electrical] stairs S  ||   passage to the fire exit
                                     solid wall, no way through
```

**A1 The staff hallway stops being a dead end.** Today its one door opens into the West wing. It gets three more ways out: a second door into the West wing at the far end (about x -28), the West stairs, and a way through to the Break Room, which comes out in the lobby on the other side of the wall. All are staff doors. The manager's office stays where it is.

**A2 The two freed rooms.** The old electrical room becomes the **West stairs**. It may grow North, where the ground is free, so the stairs aren't too steep. The old stockroom becomes the passage to the Break Room *(my call)*.

**A3 Ways between the floors.** All are enclosed, so neither floor is seen from the other.

| Way | Top | Bottom | Who |
|---|---|---|---|
| West stairs | staff hallway | storage | staff |
| South stairs | South lounge, through the South wall East of the restroom, where a plant makes room | beside electrical | staff |
| Goods lift | Token Tap's South wall | storage | staff |
| Vent | West restroom | storage | the player only |
| East stairs | where the vault's lobby and the vault are now, off the casino | vault hallway | keycard, as now |
| Fire exit | arcade hall's East wall, just North of the South lounge (about z 13) | a passage from the vault hallway, under the casino | opens only from inside |

- Customers never go downstairs.
- **Goods lift:** a call button on each floor and one inside. A ride takes 8 s, and guards within 12 m hear it. It won't start in a power cut; a ride already begun finishes. Guards never ride it: one who sees the player take it runs for the other end by the stairs, and may be there first. That goes for a player in the rolling crate too *(my call)*.
- **Vent:** hold E for 2 s to climb in; the crawl takes 4 s. Nobody can follow. It is no crime to use, but a guard who is after the player and sees them go in makes for the other end. It can't be used with anything big in hand, the deed included. It comes out in the West restroom, not the staff hallway as first suggested, because the hallway already has the West stairs *(my call)*.
- **Fire exit:** a push bar on the vault side. Opening it sets off the trespass alarm: the siren, the outfit wanted, and every guard told where. Guards may follow through it. It shuts itself after a few seconds and can be used again. From the arcade it is a shut door with no handle *(my call)*.

**A4 Basement, West side.** Under the arcade, and North as far as the foot of the West stairs; ceiling 3.2 m. A **service corridor** runs in a loop round the storage hall, so there is always a second way round.
- **Storage hall:** rows of tall shelves with aisles between, a walk-in fridge, and the big crates. Shelves hold soda, soap, bottles, ticket rolls, bulbs, casino chips and spare parts. They are there to look at: nothing on them can be taken except for a job *(my call)*. Any room not used for this is solid, not empty floor.
- **Prize cage:** in the storage hall, open to staff. It takes everything from the old stockroom: the ticket crate, the disguise crate, the prize boxes and their rules.
- **Electrical room:** at the South end by the South stairs, as far from the manager's office as the basement allows. Keycard door, both panels, its camera, and the restore job's pass, all as now. It gets a second door, to the storage side, so that nobody is trapped in it.

**A5 Basement, East side.** Its own area, with no way through from the West. The East stairs lead to a **vault hallway** with the present lobby's camera, keypad and door, then the vault. The passage to the fire exit leaves from the hallway's far end. Codes, dials and the third-payment rule are unchanged. A mistake at a dial still brings the nearest guard, so it must be heard from farther off than today's 20 m of walking *(my call)*.

**A6 The run this makes.** Cut the power in the South basement. A guard comes down the South stairs to look, so go up before he does and cross the dark arcade, or go through storage, where the other guard walks his round, and up the West stairs. Crack the safe in the office for the code, leave by the hallway's doors or the Break Room, cross to the casino, go down to the vault, and come up by the East stairs or the fire exit. The way out is still the front entrance.

## B. Big crates
- About eight, twice as many as a chase usually needs: five in storage, two in the service corridor, one in the vault hallway *(my call)*. Each is big enough for a person, with its lid a little open so it stands out from the solid ones.
- **Getting in:** `[E]`, held for 0.8 s. The player sees out through a slit and can look round a little. E gets out, in 0.5 s.
- **Anything may be in hand, the deed included** (the user's word). It stays in hand.
- The shift goes on. The end of the shift finds the player as anywhere else: a deed in hand goes back.
- **While inside,** no guard, camera, worker or customer sees the player, and nobody bumps into them. The call that tells every guard where the deed is, every 10 s, stops, and starts again on getting out. Guards keep the last place they knew. Without this, hiding with the deed would be pointless *(my call)*.
- **Seen getting in:** a guard who sees it, or who saw the player in the 2 s before, comes and opens that crate.
- **Checks:** a guard on his round of the basement stops at one crate, picked at random, about once in three rounds. A guard who has lost the player within 8 m of any crates opens up to three of them, nearest first, but skips each with a one in three chance.
- **Warning:** footsteps are heard getting nearer, then a knock 1.5 s before the lid opens, on this crate or a near one. The player can stay or run.
- **Found:** wanted, with the alarm on or with the deed, the player is caught as usual. Otherwise the guard says "Out of there. Back to work." and the player gets out, with nothing lost *(my call)*.
- **Rolling crate:** one crate in storage stands on a trolley. Now and then a worker takes it by the goods lift to the South lounge and later brings it back. A player inside goes along. Workers never look in.
- Stalls and disguises work as they do now.

## C. Work downstairs
- The supplies for restocking move from Maintenance to storage: drinks crates and soap. The prize boxes move with the stockroom. The mop and other tools stay in Maintenance.
- Two new board jobs, at the $3 every carrying job pays *(my call)*: **Restock the Bar** (a bottle crate to the Token Tap) and **Load Ticket Rolls** (a roll to a marked cabinet).
- Being in storage or the corridor is always allowed. Electrical and the vault side keep the present trespass rules.

## D. People and cameras
- **Guards:** the four (five from shift 5) keep the middle floor. One more has the basement's West side. The vault side has no patrol, only its camera *(my call: with the same number spread over two floors, upstairs would get easier)*. A power cut brings the nearest guard from the middle floor, as now, and the basement's own keeps to his round *(my call)*. In a chase any guard uses stairs, and one may wait at the top of another.
- **Workers** use the stairs and the lift, and go down to repair the power or the cameras, as now to the old room. The repair still takes 30 s; the walk is longer.
- **Cameras:** the electrical, staff hallway and vault ones carry over. One new one watches the service corridor. The storage aisles have none. All appear on the monitors, whose wall is then full, and show their own floor wherever the player is.
- **Power cut:** the basement goes dark with the same red emergency lights.

## E. Sight, sound and people on two floors
- Nobody sees, hears, catches, queues behind, bumps into or reports anyone through a floor. Distances for hearing and chasing follow the real walk, stairs included.
- A chase crosses floors: a guard who sees the player take the stairs follows. Losing the player on the stairs, he searches the floor they were heading for.
- A jukebox isn't heard through a floor, only faintly on the stairs. The basement has a low hum of its own, very quiet.
- Falling, jumping and carrying work on stairs. Nobody can jump over the rail.
- Every place where a person can be put (new shift, catch, sitting, detained in the dark) puts them on the right floor. A caught player is still walked to a cabinet on the middle floor.

## F. Words that change
Guidebook pages 1, 3 and 7, Dez's tips on the clippers, the cameras, the stockroom and the vault, job texts, signs and prompts all name the new places. The guidebook gains one line on the basement and one on crates. The start-of-shift toast stays. Every sentence must be true in the new building.

## Approaches considered
How floors work inside the game:
1. **Real stacked floors. Chosen.** The basement is truly under the arcade, and every position says which floor it is on. Types will find some of the places that now think flat, but not all, so every distance, room and height check is gone through by hand and tested with people straight above each other. Most work now, but part 2 can have an open staircase and a balcony over the arcade.
2. A basement built off to the side, with the player moved there on the stairs. Quicker and safer today, since the flat rules still hold. But one floor could never be seen from another, and part 2 would need it all done again.
3. Separate levels with a loading screen. Simplest, but nobody could be chased from one to the other.

## Constraints
- The middle floor plays as it does now, apart from the changes named here.
- As smooth as now: only the floor the player is on, and the stairs they are near, is drawn and lit, apart from the security monitors' pictures. The number of lights in use at once doesn't grow.
- `src/sim/` stays pure and seeded. Nothing new may assume a single player where the present code doesn't already.
- Build order: floors first, with no visible change and every present test passing; then the shell, stairs and lift; then the rooms that move; then people; then crates; then work and words. The game stays playable after each.

## Left to the builder
Exact sizes and positions, clear of what stands there now; the look of shelves and crates; how a floor is stored; the guard's round; which trips the rolling crate makes. Also the wording of prompts and toasts, in the game's present style.
