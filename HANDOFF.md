# Handoff

## Where things stand (night of 2026-12-05: v0.10.38–0.10.64 built autonomously; before that the overnight roadmap and v0.10.20–37)

**Summary of the night for the user (0.10.38 → 0.10.115):**
- War stories: battle reports with losses and who held the field (0.10.39), the 5 great battles (0.10.40), graves of champions (0.10.48), a news log (L, 0.10.47), breakthroughs in the chronicle and year review (0.10.57, 0.10.60).
- A living kingdom: kings and queens with tempers that steer their generals, successions, shown in the side panel, chronicle and over each court (0.10.49–51); refugees fleeing taken towns (0.10.46); waystations that supply armies (0.10.41); frozen rivers in winter (0.10.44); bridges in the chronicle (0.10.38).
- Veterans: swordsmen and spearmen who live through melee become veterans (★, gold marks), with more health and damage; the chronicle tells when a kingdom first has 500 (0.10.69); wounded veterans heal back as veterans (0.10.70); from 300 veterans they gather as the Guard, an army of their own that the generals send to the fight most short of soldiers, marked on the map by a gold pennant (0.10.73–74); battles name the Guards that fought in them (0.10.79).
- Fronts that bend: breakthroughs where one side far outnumbers the other, with arrows (0.10.54–56); flanking marches by foot soldiers, with curved arrows (0.10.63); both also on the minimap (0.10.65).
- The wild grows back: forest slowly retakes open land no kingdom holds (0.10.77).
- Reinforcements: a quarter of recruits appear at waystations near the fronts (0.10.88).
- Fixes: soldiers no longer get stuck in lakes (0.10.42); every kingdom builds waystations, not only Redmarch (0.10.89).
- Speed: late game on seed 12345 from about 22 to about 17.5 ms per tick, with the same results (0.10.52, 0.10.53, 0.10.61, 0.10.62, 0.10.72, 0.10.92–95; now about 15–15.5 ms).
- Tried and taken out: winter quarters (0.10.58–59: no winter lull); pulling back cut-off soldiers and sealing an enemy's breach (never shipped). Both written up below.
- Riders ride out (0.10.82): spare riders leave home to raid, flank and ride down invaders; raids keep their town and avoid fronts; cavalry live off the land when cut off. Raid parties (0.10.83): a raid is a band split off the riders that rides as a block, burns the town's fields, carries off people (0.10.84) and comes home; raids are in the chronicle and year review (0.10.85); a party facing a strong guard turns for a weaker town nearby (0.10.86); a 🐎 badge on parties and fires round the raided town (0.10.87); raid parties on the minimap (0.10.91).
- Weather and atmosphere (0.10.96–0.10.111): campfires at night; rain, snow, fog and night now matter in battle (slower marching, weaker arrows, shorter range); downpours flood the rivers (bridges matter); the generals break through more readily in fog; the top bar says what the weather does; rainbows after a downpour; thunderstorms with lightning and thunder. Crows circle over fresh battlefields (0.10.113); fireworks over the winner's capital after a big battle (0.10.114).
- Difficulty levels (0.10.112): Settings > Difficulty, Easy / Normal / Hard (other kingdoms recruit and field 0.75× / 1× / 1.3×).
- Battles: long fights split into separate battles (0.10.104); pennants on memorials of finished battles (0.10.103); the year review names the bloodiest battle (0.10.109).
- For the user to decide: all three kingdoms sit at the 10,000-soldier cap (`spawning.maxSoldiers`) from about minute 15 and none falls by minute 30 (seed 777), so wars grind on in the same places (a 'Fifth Battle of Duntor'); a higher cap or a cap that grows with land would let a winner pull ahead. Courts that move back and forth (courtMoveMargin); how strong breakthroughs and flanks should be (flow.pri.breakthrough 78, footFlank 65).

0.10.109: yearReview (main.ts) names the year's bloodiest battle.
0.10.110: sky.ts draws a faint rainbow for up to `sky.rainbowSeconds` after a downpour (rain ≥ 0.5) clears in daylight; view only.
0.10.111: thunderstorms. sky.ts `lightning(s)` works out a strike from the tick alone (rain ≥ `sky.stormAt`, one chance per `boltEverySeconds` slot); drawOver flashes the screen and draws a jagged bolt; main.ts plays `sound.thunder(delay, loud)` (low filtered noise) once per strike id, every frame. To screenshot one, temporarily set boltChance 1, boltSeconds 2.9, stormAt 0.1 and warp=774 on seed 12345.
0.10.112: difficulty. SideState `strength?` (missing = 1, so old saves load) multiplies a kingdom's recruit rate and cap in armies.ts recruit; hashed only when not 1 (baseline hash unchanged, 96c32b30). Command `{type:'strength', side, target, value}`. main.ts sets it for every other kingdom at start (`?difficulty=` or localStorage `rts2d.difficulty`) and from the Settings buttons. Seed 12345 minute 8: normal 9.9k/8.2k/10k soldiers, hard (others 1.3) 9.1k/13k/13k and the player's land 6.7k → 5.3k. Not tuned further: for the user to judge.
0.10.113: view.ts `drawCrows` (after champions, so above labels): for battle entries no older than battleMax+battleGap+crowSeconds, with dead ≥ crowDeaths and ended under crowSeconds ago (or still going), crowBase + dead/crowPerDead crows (max crowMax) circle the battle centre, at least 45–85 px out so they clear its labels.
0.10.114: view.ts `drawFireworks` (after sky.drawOver, 'lighter'): rockets scheduled from the tick (one per fireworkEverySeconds after a won battle's endedAt), each animated in real time from when first drawn (`fwStart` map), so bursts stay smooth at 10 TPS and finish during a pause. Seed 12345: side 1 wins at tick 6200, capital (72,87); warp=623 cam=72,82 shows them.
0.10.115: H toggles `body.clean` (style.css hides #topbar, #panel, #minimap, #tools, #help, #hover; toasts stay). On the branch, not merged: the user said to stop the scheduled work (2026-12-06 04:46 UTC); the hourly check-in trigger is paused.

0.10.108 (notes only): 30-minute check on seed 777 at 0.10.107: clean, 14–16 ms/tick late, none fallen, 44 towns, all three at the 10k soldier cap from minute 15 (a stalemate for the user to judge), 0 raids arrived, floods and fog breakthroughs in the chronicle. Tried: updateMorale's main loop only over a dirty rect (begin/settle unions, moraleShock squares, last box) ∪ the box: same hash 96c32b30 but no gain (17.05 vs 17.11 ms; late boxes cover most of the map), so not shipped. The seed-12345 bench hash is still 96c32b30 after 0.10.107 (no fog breakthrough before minute 12).

0.10.107: ai.ts breakthrough odds scale with fog (`weather.fogBreakOdds` at full fog) and floods (`weather.floodBreakOdds`); news/chronicle text mentions the fog. Seed 12345: 19 breakthroughs by minute 25, 3 in fog.

0.10.106: updateMorale reads fight()'s nearTot/nearFoes directly (no copies) and fills `routing` only over the side's totBox rows. Same hash (96c32b30 is the seed-12345 baseline since 0.10.104); 3 alternating runs 17.1/17.3/17.7 vs 16.2/18.2/19.9 ms before, so maybe 0.5 ms, within noise. The whole-map main loop in updateMorale is left (moraleShock writes morale on empty tiles; restricting it needs a dirty rect from moraleShock as well as the begin/settle rects).

0.10.105: main.ts `weatherLine` in the top bar (march = season × weather × night, arrows, range, rivers in flood). For the user to judge: with battles split every 90 s most battles pass `chronicle.greatBattleDeaths` (1,000), so nearly all are 'great battles of the age'; raising it (e.g. 5,000) would keep the word special.

0.10.104: chronicle.ts closes a battle older than `chronicle.battleMaxSeconds` (90) and starts the next; seed 12345 has 15 battle entries by minute 25 (was 2). Ordinals past Tenth get proper suffixes. Champions rise per battle, so there may be more of them.

0.10.103: drawMemorials (view.ts) adds a pennant in SIDE_RGB[e.held] beside stones of finished battles. Note: battles on seed 12345 merge into very long fights (only 1 finished battle by minute 25, 87,000 dead in the ongoing one), so memorials and banners are rare; splitting a long front fight into several named battles might be worth a look (done in 0.10.104).

0.10.102: `daylight` moved to sim/weather.ts (sky.ts re-exports it); `weatherEffect().move` also scales by night (`weather.nightMove` at full dark). Hash on seed 12345 f891b080, ~17 ms/tick. 30-minute check on seed 12345 at 0.10.101: clean, 17–20 ms/tick, none fallen, 44 towns, 1 raid arrived. (A first run seemed to stall at minute 24; replaying from minute 24 and a full rerun both went through, so it was the container pausing, not the sim.)

0.10.101: two tips (main.ts TIPS): weather effects, campfires.

0.10.100: morning fog. `fog(tick)` in sim/weather.ts (per day by hash, `weather.fogChance`, between fogFrom and fogTo of the day); `weatherEffect().range` scales RANGE for arrows and artillery in fight (`seeR`, rounded, at least 1). Not applied to armies.ts' `inRange` (archers still halt at their full range). View: a pale veil in Sky.drawOver (`sky.fogAlpha`), 🌫 in the top bar; news at `fogNewsAt` (about 4 times in 30 minutes). Hash on seed 12345 now cb4e7936.

0.10.99: chronicle kind 'weather' (🌊): the first flood of each year (updateWeatherNews); the year review toast adds 'The rivers flooded.'

0.10.98: floods. `setSeasonTerrain(tick, rain)` (sim.ts passes `weather(tick).rain`) multiplies river and ford speed by `weather.floodSpeed` while rain ≥ `weather.floodAt` (ice in winter wins). Fields are not rebuilt for it (they pick the change up at their next rebuild; the per-tick step uses TERRAIN_SPEED directly). View: `floodImage` (view.ts, cached like the ice) over river/ford tiles and their banks, fading in from 0.8 × floodAt. Hash on seed 12345 now e3695868, ~16.7 ms/tick.

0.10.97: weather in the sim. `weather(tick)` moved from render/sky.ts to sim/weather.ts (a pure function of the tick and cfg.sky's weatherSeconds/wetChance; sky.ts re-exports it). `weatherEffect` gives a move and a ranged multiplier (cfg.weather); moveArmies multiplies every army's step by season × weather (crowds used to move at plain DT, so `kingdom.seasonMove` had silently stopped applying once bands went away: now it applies again); fight multiplies arrows and artillery. `updateWeatherNews` (end of step) posts news when rain or snow first reaches `weather.newsAt`. Hash on seed 12345 is now c08d0c32 (new baseline for speed work); ~15.9 ms/tick. 30-minute check on seed 777: clean, 15–17 ms/tick late, none fallen, 46 towns, still no raid arrivals.

0.10.96: campfires at night (render/sky.ts `findCamps`, view only): every `sky.campEverySeconds` of game time, soldiers are summed per side in `campCell` squares; each square with `campMin`+ soldiers and no town, fort or capital gets a fire at a fixed hashed spot (moved to the square's middle, or dropped, if on water), strength from `campFull`, at most `campMax`. Drawn with the town lamps (same radial glow) plus a spark from zoom 3. Measured fps in headless Chromium (software drawing, no GPU) at minute 10: about 29 zoomed out, 20–22 zoomed in; the frame profile is ~64% native drawing, so a real GPU browser should be well above that.

0.10.95: artillery targeting uses `windowMax` (combat.ts): a row pass then a column pass with a monotone queue, only over the side's totBox (and R rows round it), skipped when no crew stands; ties pop only strictly smaller values so the first tile in row order wins, as the old scan did. Same hash; ~0.5–1 ms/tick (bench is noisy, 15.0–16.5 on repeat runs).

0.10.94: combat.ts fight's melee and arrow loops run only over the side's totBox rows (`rowsOf`); the contact counters over the union of the box now and the box at the last count (`conRect`, whole map for a new state); world.ts cutOffLosses over the box rows. Same hash, 16.4 → 15.8 ms/tick.

0.10.93: armies.ts moveArmies' `occ` sums only each side's totBox rows; morale.ts beginMoraleMoves/settleMorale only work over the union of the side's box now, the box at the last begin grown by one (moves carry mass one tile out; refreshArmy's dust sweep can leave mass where no soldier stands) and the box at the last settle; whole map for a new state (`rectsOf`). Without the grow-by-one the hash changed. Same hash (47b0686c), 17.8 → 16.4 ms/tick; tests pass. Other whole-map loops left: updateMorale's own loop (it also resets morale where moraleShock touched empty tiles, so keep it whole or handle shocks).

0.10.92: combat.ts sumArmies clears tot/totK only inside last tick's totBox (whole arrays for a new state: `boxesOf !== s`) and sums foes only over each enemy's totBox rows; nothing else writes tot/totK/foe. Same hash (47b0686c), 19.6 → 17.8 ms/tick; tests pass.

0.10.91: drawMinimap: raid parties (dot, dashed line to the target while riding out, flickering fire dot on the town while there).

(after 0.10.89, tried and not shipped) Raids on seed 777: parties set out (4–5 in 12 minutes, 20–106 riders) but turn back halfway (foes 24–526 within 8 tiles, 50–100 tiles short of the town) or are cut down. (a) Counting only foes within 4 tiles on the ride (8 near the town): side 2's first party (78) was wiped out instead of turning back; still no arrivals. (b) Scouting: walking the riders' way (downhill on fieldTo(town) from the capital) and raiding only the best of 3 towns whose way passes at most party/fleeOdds foes within 4 tiles: no raid at all on seed 777 in 14 minutes, and on seed 12345 only the first raids (before the armies are out), riders piling up at home (510). On a crowded three-kingdom island deep raids rarely get through; trying and failing is livelier than never trying, so neither was shipped. (c) `raids.maxDistance` 140 → 70: no raids at all on either seed (every town that near is guarded or behind a front). Better next: raid the towns just behind the ends of a front (near the flank needs), (d) Parties riding round armies: `buildFieldMany` with an optional per-tile `extra` cost (non-negative, so the bucket queue stays exact), a party's own field with up to 6 per tile extra near 30+ foes within 5 tiles, rebuilt every 5 s: no arrivals on either seed in 14 minutes (seed 12345 lost its one minute-10 arrival); parties still shrink 80 → 49, 51 → 25 on the way. (e) `raids.gatherRadius` 12 → 20 (parties were ~20 riders while the riders numbered 700): parties of 17–130, still no arrivals by minute 10. None shipped (0.10.90 is notes only). The raid machinery works (seed 12345 has arrivals); what stops it is the crowded map. Ideas not tried: raid with half the riders crowd rather than those near the capital; raid only in the lull after a big battle; let a party that meets an army it cannot beat wait (hide) rather than turn home.

0.10.89: fix in depots.ts: kingdoms took turns at `(tick + side × 53) % period`, but updateDepots only runs on whole seconds, so sides 1 and 2 never had a turn (Bluevale had up to 7,400 soldiers out of supply on seed 12345 and no waystation). Turns are now a third of a period apart in whole seconds. Seed 12345: waystations 2/1/1 at minute 8, 3/4/2 at minute 10. Late ms/tick 19.6 (hash 47b0686c). The 30-minute health check (seed 777, 0.10.87) ran clean: 20–21.5 ms/tick from minute 15, all three at the cap, none fallen, but **no raid reached its town in 30 minutes** (riders 377/347/130): raids on seed 777 need a look (likely every enemy town is behind a front, or parties meet stronger guards first).

0.10.88: armies.ts `recruit`: supplied waystations of the side join the recruit homes, sharing `depots.recruitShare` (0.25) of the weight evenly. Seed 12345: only Redmarch raises waystations (2 at minute 8, 3 at 12). Late ms/tick 19.2 (hash c6515680). 30-minute health check (seed 777, on 0.10.87) clean to minute 21 at 19–21 ms/tick.

0.10.87: view.ts `drawRaidSmoke` (after the army badges): 🐎 badge right of each raid party's label; while it is at its town (raidAt set, not raidHome), three `drawFire`s 4 tiles round the town. Browser (no GPU) on seed 12345 at minute 10: 21 fps, sim 19.2 ms.

0.10.86: raidparty.ts `retarget`: before arriving, a party meeting fleeOdds × its number turns to the best enemy town within `raids.retargetRange` (40) it outnumbers, `raids.retargets` (1) times (`Army.raidTries`, hashed). On seed 12345 it does not fire in 12 minutes (the parties that meet strong foes are down to ~15 riders by then); with retargetRange 120 it fires at minute 7.8. The seed's game is unchanged.

0.10.85: chronicle kind 'raid' (🐎 in chronicleUi.ts), written by raidparty.ts goHome when a party that arrived turns for home (with captives so far); yearReview counts them. Seed 12345, 13 minutes: 2 raid entries.

0.10.84: plunder. A party at its town (raidAt set) takes min(count × `raids.stealPerRiderPerSecond` 0.05, people × `stealMaxShare` 0.01) people a second; `captivesArrive` 0.8 of them ride along (`Army.captives`, hashed) and join `courtPeople` when the party rejoins the riders, with news for both sides. Seed 12345, 12 minutes: 2 parties arrived; the first brought home 6 captives. Late ms/tick 19.4 (hash c57c55b8; the games now go differently, so this moves). Not done yet: a party facing a guarded town could pick a weaker one nearby instead of going home; captives in the chronicle or year review.

0.10.83: raid parties. `src/sim/raidparty.ts`: `startRaid` (from ai.ts, one party per kingdom, at most one every `raids.everySeconds`) moves `raids.share` of the riders within `raids.gatherRadius` of the capital (at least `minParty`) into a new army with `Army.raid` = town id, a normal band field to the town (no zone), so it marches with cohesion. `updateRaids` (sim.ts, after updateVeterans, once a second): arrived within `arriveRadius` (sets `raidAt`, news), home after `staySeconds`; turns back (`raidHome`) if the town is lost, foes within 8 exceed fleeOdds × its count, or after `maxRideSeconds`; rejoins the riders within `homeRadius` of the capital. Why: with attrition and cut-off loss switched off, a party loses ~15% on the ride; with them on it lost ~75% in 70 s, so `supply.cavalryAttrition` 0.15 (replaces 0.10.82's `territory.cavalryCutOff`) scales all supply losses for cavalry. `pri.raid` is gone (raids are no longer needs). Seed 12345, 10 minutes: 9 parties of 25–135 riders; 7 turned back meeting stronger foes near the town, 1 arrived (Halstead, minute 10). Parties still lose a lot on the way (51 → 16): mostly skirmishes. Wounded never rejoin a raid party (wounded.ts). Side panel: 'Raid party' line. Late ms/tick 17.7 (hash c5319b34). Next: put back people-stealing (`src/sim/raids.ts` in 0.10.81) for parties that arrive; let a party that arrives at a guarded town pick a weaker one nearby instead of going home.

0.10.82: riders ride out. Findings (seed 12345): (1) riders never left home: 'Riders at home' was one small patch per town (want ~7 each), the crowd jammed round them outside the counting radius, so home never counted as full and cost ~108 against a raid's 48 + 107–157 travel (field units from the capital). Now one home patch at the capital wanting `flow.guardShare` of the riders; the rest count as spare. (2) The raid target changed every few seconds (guard counts flicker round the fleeOdds test): now kept `raids.commitSeconds` (90). (3) Raids that set out stalled at fronts: only towns whose straight line from the capital passes no front within `raids.frontMargin` (12). (4) Cut-off cavalry lost 2%/s: now `territory.cavalryCutOff` (0.25) of that. (5) Raids want `raids.share` (0.4) of the riders at `pri.raid` 85, above riding down invaders (80). Still open: the most riders within 6 tiles of a raid target in 10 minutes went from 0/1/0 to 9/1/0 (with no attrition or cut-off loss at all, only 3/21/3): over a 100+ tile ride the party strings out to ~0.1 per tile and arrives as a trickle. Next: let the riders' crowd march as a block for raids (cohesion like bands, or a separate raid army made from the riders like the Guard), then put back `src/sim/raids.ts` (people-stealing, see 0.10.81). Late ms/tick 16.75 (hash 6dd851e8).

0.10.81: notes only. Raids do not arrive. Seed 12345, 14 minutes: 20 'Riders set out to raid' messages, but the most of a side's cavalry ever within 6 tiles of its raid target was 17 (most raids: 0), and the riders crowds shrank to 3 / 10 / 287 by minute 14. Raising `pri.raid` 60 → 82 (above 'Riding down invaders' 80) with the raid wanting at most half the riders changed nothing (0–17 near). So the farms raids are meant to burn burn only where fronts pass. Tried with it, and taken out because raiders never arrive: `src/sim/raids.ts` (riders at the raided town carry off people to their nearest town: stealFrom 30 within 4 tiles, 0.05 a rider a second, at most 1% of the town a second, 80% arrive). Next step: find where the riders go and die (they probably cross the fronts; a raid route round the line, or only raiding towns not behind a front, may help).

0.10.80: sound.ts `cueFor`: fanfare for 'gather as the Guard'. Speed notes (artillery, row spans) under the plan's Speed item.

0.10.79: chronicle.ts `guardsIn` (each battle sample, for the current battle): a kingdom whose Guard has `chronicle.guardInBattle` (50) veterans on tiles in contact within `battleRadius` of the battle is added to `battle.guards`; `endBattle` copies it to `ChronicleEntry.guards` and adds 'The Guard of X fought there.' The battle report card marks those kingdoms with ★. Seed 12345, 14 minutes: 3 of the 4 battles after minute 6 name a Guard.

0.10.78: notes only. Long check, seed 777, 30 minutes headless: no NaN or negative counts, 12 armies (3 crowds, 3 riders, 3 civilians, 3 Guards), towns 19 → 42, ms per tick 11 (min 3), 17 (min 9), 18–20 (min 12–30). Soldiers at the cap (10,000 each) from minute 15, with dips after great battles; no kingdom falls; battles recur at the same places.

0.10.77: forest regrowth (world.ts `updateLandscape`, with the town clearing every `kingdom.clearEverySeconds`): `regrowTries` (40) random tiles; open plains with owner -1 and no road become forest if at least `regrowNeighbours` (3) of the 3×3 round them are forest (s.cleared repaints them). Seed 12345: forest 5,918 at the start, 5,818 at minute 9 without regrowth, 5,871 with it (about 50 tiles regrown). Slow on purpose: it shows over long games and round abandoned land.

0.10.76: main.ts side panel: the Guard's line also shows how many of its veterans stand on tiles in contact (`s.contact[me]` > 0), 'N fighting'.

0.10.75: notes only (the Guard's 'have' figure, see 0.10.74).

0.10.74: view `drawGuards`: a gold pennant with the kingdom's colour at the staff and '★ Guard 1.1k' over each Guard's hub (its most crowded tile), at every zoom. Browser, seed 12345 at minute 10: 24 fps, 18.8 ms sim. Known: the Guard's need often shows 'have 0' in the panel, but the Guard is at the fight: seed 12345, minutes 8–10, 9–28% of Redmarch's Guard stands on tiles in contact against 2–3% of its ordinary foot soldiers. It meets the enemy short of the front cell's centre, which is what 'have' measures round. Tried, no change: counting 6 more tiles round the need (have 0–68 of ~900), and the soldiers' need there asking for the Guard's size fewer soldiers (have 0–150). 0.10.76 adds that count to the Guard's panel line ('N fighting').

0.10.73: the Guard. New Army flag `elite`; veterans.ts `gather` (once a second): once a side has `kinds.guardFrom` (300) veterans, an elite crowd is made at the capital (chronicle + news), and every second the soldiers' crowd's veteran layer moves into it, tile for tile. ai.ts `think`: Guard needs (`Need.elite`): the soldier need with priority in [`flow.guardMinPri` 60, goalDefend) with the biggest shortfall, at `pri.eliteFight` 90, wanting the whole Guard; it keeps to its last target (`SideState.guardAt`, hashed) when a need lies within `guardKeep` (16) tiles unless another lacks `guardSwitch` (3) × max(its shortfall, the Guard's size); a player's attack/hold marker that is short of soldiers wins. Plus 'The Guard at home' at `pri.eliteHome` 10. The soldiers' field excludes elite needs; the Guard's field is built at think + 6 ticks (`GUARD_AT`). main.ts panel shows 'The Guard'. Seed 12345: Redmarch's Guard forms at minute ~7.6, holds 700–1,250 veterans to minute 11 and marches on the front at (186, 137) at about 0.2 tiles a second (it pushes through its own crowd at the line); Bluevale's forms at 12.5. Late game about 18.2 ms per tick. Without the stickiness the target jumped between fronts 60 tiles apart and the Guard never arrived (the Guard's own soldiers made its old target look full). Also tried, not shipped: per-row occupied spans for `moveArmy` (identical hash, gain within noise, ~2%).

0.10.72: speed. field.ts `buildFieldMany` uses a bucket queue instead of a binary heap: keys go into buckets of width 0.85 × the cheapest step (1 / (fastest terrain × fastest road)), so a tile taken from a bucket only pushes into later buckets and is final when taken; the distances are exactly the same (hash 3b9d5d31 at 12 minutes on seed 12345 before and after). About 290 field builds per 600 late ticks, ~44,000 tiles each. Late game 19.5 → 17.7 ms per tick (same machine, back to back).

0.10.71: main.ts `yearReview` adds each standing kingdom's veterans (★ count, from `counts[KIND.VETERAN]`).

0.10.70: wounded veterans heal back as veterans. `SideState.woundedVets` (hashed) counts the veterans among a side's wounded (added in `applyLosses` from veteran losses × wounded share); wounded.ts finds the veteran share of the side's wounded (one figure per side, from a sum over the wounded layer, only while there are any) and `rejoin` puts that share of each healed group into the veteran layer. Seed 12345: veterans at minute 8 / 10: 670/96/46 and 386/211/119 (were 290/161/45, 589/39/57); Duskmoor's first 500 come at 11.4 min too. Late game 19.7 ms per tick in one run (18.2 before; the games now differ, so not a like-for-like figure).

0.10.69: veterans, a seventh unit type (`KIND.VETERAN`, `cfg.kinds.list` id 'veteran': hp 16, dps 2.2, never recruited: mix 0 in defaultMix and wardens). combat.ts `applyLosses`: on tiles in contact (`s.contact` > 0) taking losses, `kinds.promotePerSecond` (0.08) of the surviving swordsmen and spearmen move to the veteran layer each second. New src/sim/veterans.ts `updateVeterans` (once a second): chronicle and news when a side first has `kinds.veteransNews` (500); `SideState.veterans` (not hashed). View: veterans drawn slightly larger in half-gilded kingdom colour (`veteranCss`); KIND_TINT also gets artillery's entry (it was missing). save.ts pads old saves' armies to K layers. Seed 12345: promoted 150 / 1,800 / 4,100 by minutes 6 / 8 / 10; standing veterans 590/40/60 at minute 10 (they die on the front, and wounded veterans heal back as ordinary soldiers); first news at 9.1 min; 17.6 → 18.2 ms per tick late. At 0.004 and 0.02 a second there were only 50–100. Not used specially by the generals yet (the plan asks for 'the most important missions': that needs a field of their own).

0.10.68: notes only. Tried and dropped: 'Sealing the breach' (ai.ts `think`: for each enemy breakthrough need whose point lies in our land, a need there wanting `breachOdds` (1) × its want at `pri.breach` 79). Seed 12345, 12 minutes, sampled every 2 s: breach needs had 967 soldiers on average against 320 wanted (they were already standing there), and breakthroughs fell from about 52 to 6 soldiers. Defenders already crowd the point a breakthrough aims at, so the counter only starves breakthroughs.

0.10.67: tests/sim.test.ts 'grid helpers': boxSum with a loose and an empty bounding box equals the scanning version; hits.ts notes once and resets. 15 tests.

0.10.66: sound.ts `cueFor`: horn for breakthroughs, fanfare for coronations ('is crowned', 'Long live'), checked before the drum rule ('is dead.' alone gives a drum).

0.10.65: `drawMinimap` draws needs with `from` (breakthroughs, curved through `via` for flanks) as small arrows.

0.10.64: HANDOFF summary of the night at the top.

0.10.63: flanking marches (ai.ts `think`, auto sides with ≥ `flow.footFlankMinAlive` 4,000): on the busiest front, a 'Turning their flank' need `footFlankOut` (12) tiles to the side with fewer foes and `footFlankBehind` (6) beyond, wanting `footFlankShare` (0.06) of the soldiers at `pri.footFlank` 65. `Need.via` (the point beside the line) makes the view draw a dashed curve through it (`drawBreakthroughs`). Seed 12345, 12 minutes: have 31 of ~550 wanted at pri 58, 49 of ~520 at 72. Untuned. Also: pulling back cut-off soldiers was tried and dropped (see the plan below).

0.10.62: speed. `wildFight(s, dmg, nearTot)`: its box sums take the union of the wild bands' boxes (`wildBox`, grown by one for `q`), and the per-tile soldier count round wild hits uses fight's `nearTot` (sum of the three sides) instead of a full-map boxSum. fight's foe-near sum adds only inside each side's `totBounds` grown by one; territory influence passes `totBounds`. Same hash 5344ccdd; late game about 18.8 → 17.5 ms per tick (seed 12345, Node, quiet machine).

0.10.61: speed. `boxSum` takes optional bounds [x0, y0, x1, y1] and then skips its scan for the occupied rectangle (the scan was about 70% of boxSum's time). `sumArmies` records `totBox` per side (union of army boxes) and `foeBox` (union over warring sides); `totBounds(s, side)` / `foeBounds(s, side)` return them only for the state they were made for (else undefined: boxSum scans as before). Used by fight (own sums, arrows), morale (routing) and armies (archer range). Same hash; late game 20.8 → 19.8 ms per tick on seed 12345.

0.10.60: main.ts `yearReview` counts chronicle 'push' entries.

0.10.59: winter quarters reverted (ai.ts, game.json, world.ts news, PLAN line back to 0.10.57). Deaths from minute 4 to 12, by season Sp/Su/Au/Wi: seed 12345 without 6426/6683/6570/12979, with (also a home need at pri 58 for 0.5 of the soldiers) 6999/10164/14027/18109; seed 777 without 10840/14232/18310/22463, with 8396/11703/18966/22940. No winter ebb: winter deaths are mostly attrition. A real winter lull would need soldiers to leave far fronts, probably by making attrition visible to the generals, not by lowering attack needs.

0.10.58: winter quarters (ai.ts `think`, auto sides): offense needs and the campaign are multiplied by `flow.winterQuarters` (0.35) when `seasonAt` is winter. Fronts, reserves, relief and breakthroughs are unchanged. Winter and spring news mention it. Untuned.

0.10.57: ChronicleKind 'push' (icon ➹), written with the breakthrough news (at most every `breakNewsSeconds` per side).

0.10.56: `flow.pri.breakthrough` 65 → 78 (below plug 80, campaign/relief 85). Seed 12345, 12 minutes, sampled every 2 s: breakthrough needs had 8 of 323 wanted soldiers on average at 65, 52 of 470 at 78.

0.10.55: `Need.from` marks a breakthrough's start; view `drawBreakthroughs` draws a broad arrow per side (before the capitals). Seed 12345 at 410 s: Redmarch breaks through at Roston, but the need sat at 0 soldiers while 'Marching on Roston' (pri 85) took them; to look at: whether breakthroughs should borrow from a campaign there.

0.10.54: breakthroughs (ai.ts `think`). Front cells with own soldiers ≥ `flow.breakMin` (300) and ≥ `breakOdds` (3) × hostiles are candidates; the best `breakFronts` (1) by odds gets a 'Breaking through' need `breakDepth` (10) tiles beyond, toward the nearest enemy place (else away from home), wanting `breakShare` (0.5) of own soldiers there at `pri.breakthrough` 65. News every `breakNewsSeconds` (`SideState.breakSince`, not hashed). Seed 12345: 9 breakthroughs in 15 minutes; seed 777: 0. Untuned.

0.10.53: speed. New `src/sim/hits.ts`: `hit(side, j)` records tiles where a side took damage (melee, `hitFoes`, capital towers, militia, wild fights) or a cut-off loss (`cutOffLosses`). `fight` clears `dmg` and `lossRatio` only on last tick's hit tiles and runs the loss pass over the hit list instead of K × N. Any new writer to `dmg` or `lossRatio` must call `hit`. Same hash 0baa2f6a; about 1 ms per tick saved late on (noisy machine: 21–23 ms).

0.10.52: speed. combat.ts `fight` box-sums each side's own `tot` once into exported `nearTot`, then adds the warring sides' sums into `near` (box sums are linear; same hash 0baa2f6a at 12 minutes on seed 12345). morale.ts copies `nearTot` instead of its own boxSum. Late game 21.8 → 20.7 ms per tick.

0.10.51: view draws `👑 rulerTitle` under each court at z≥2.

0.10.50: the chronicle's heroes block lists rulers (`rulerTitle`, since, number before).

0.10.49: rulers, src/sim/rulers.ts. `updateRulers` (once a second, after diplomacy) crowns a ruler when a side is founded, and a successor at `dies`. Names, sex, temper and reign length come from a hash of seed, side and reign, not s.rng. `temper(s, side)` returns multipliers from `cfg.rulers.tempers`, used in ai.ts `think` on attackStrength and campaignAtCap (attack), guardShare, reserveShare, campaignShare and expandNeed. Side state has `ruler` and `pastRulers` (hashed: reign, dies). main.ts shows 👑 above "Your people". Seed 12345: crowned at minute 7; first succession at minute 20. Known problem seen in the same run: courts move back and forth every 2–3 minutes (Redmarch Dunhaven ↔ Barbury ↔ Wynmere), cluttering the chronicle; courtMoveMargin may want raising (the user should decide).

0.10.48: chronicle entries for champion deaths carry `grave` (the champion's title); view `drawGraves` at z ≥ 2, names at z ≥ 3.5.

0.10.47: news log. main.ts `newsLog` (filled by `toast`, capped at `cfg.ui.newsLogSize`), `#log` panel, `toggleLog` (L key, 📰 button), click to look.

0.10.46: refugees, src/sim/refugees.ts. `flee(s, st, side, n)` spreads n people over the dry 3×3 round a fallen town into `s.refugees[side]` (created lazily, hashed). `updateRefugees` (after updateWounded, every `cfg.refugees.moveEveryTicks`) walks them down `healField[side]` and adds them to the nearest own town's people once F ≤ arriveRadius. They settle (vanish) if they are cut off. structures.ts `refugeesFrom` runs when a town is taken (share × the 1 − keepPeople who leave) or burnt (share × people); it rebuilds the loser's heal field first so they don't arrive at the lost town. view draws pale dots. Towns rarely fall on seed 12345 in 20 minutes (none did), so I tested by hand: 500 people from F≈29 all arrive within 60 s.

0.10.45: `drawTimelapse` draws battle entries begun within `cfg.chronicle.timelapseBattleSeconds` (90) before the snapshot as crosses, sized by dead and faded by age.

0.10.44: frozen rivers. config `setSeasonTerrain(tick)` (called first in `step`) sets TERRAIN_SPEED and TERRAIN_DEFENSE of RIVER and FORD from `cfg.kingdom.ice` in winter and back otherwise. This is global mutable state, set from the tick alone, so it stays deterministic even with several states in one process. Cached fields pick up the change as they are rebuilt. view `iceImage()` (rebuilt when terrain changes) is drawn at frost alpha. PLAN: seasons now also change the terrain.

0.10.43: chronicleUi `battlesWon` (battles by `held`), shown in `greatBattlesHtml` and `summaryLine`. Speed notes from this session: one `buildFieldMany` takes about 4.5 ms (full-map Dijkstra, about 8 ns per edge). A precomputed per-tile speed made it slower, and an indexed heap (decrease-key) gained only 2%, so both were dropped. The only real gain would be fewer rebuilds (the AI's flowTo runs every 20 ticks per side for three crowds, about 0.45 fields a tick, 2 ms a tick).

0.10.42: fix for soldiers on water tiles. `recruit` spreads recruits over the dry tiles of the 3×3 round a home, and `spawnWorkers` falls back to the home tile. `refreshArmy` moves density on impassable tiles to the first dry neighbour, because crowded shores pushed soldiers in too. Before the fix, seed 12345 had about 40 Redmarch soldiers stuck on one lake tile next to a town (their supply distance was 1e9, which also made only Redmarch build waystations).

0.10.41: waystations, src/sim/depots.ts `updateDepots` (once a second, after updateStructures). `s.depots?: Depot[]` {x, y, side, built} (hashed) and `s.depotsBurnt` (for smoke). Every `cfg.depots.everySeconds` per side (staggered), `bestSpot` boxSums that side's soldiers beyond hungerShare × supply.near (radius `reach`) and picks the own road tile with the most (at least minHungry), clear of foes, water, other depots (`spacing`) and towns or forts (spacing/2). Depots are extra places in `updateHealFields`, so supply and healing reach further; the side's field is rebuilt when one is built or burnt. Burnt when the owner loses the tile or foes > burnEnemy. view `drawDepots` (tents, labels at z ≥ 4, smoke) and minimap squares. Seed 12345: first depot at minute 8, four by minute 13 (all Redmarch). Early on only about 5% of soldiers are more than 10 from supply, because towns are dense.

0.10.40: chronicleUi `greatBattlesHtml` (top 5 by dead, in `#greatb` below the time-lapse) and `lossBar` (thin bar split by `losses`, also on finished battle rows).

0.10.39: battle reports. `applyLosses` also adds fight deaths per kingdom to `chronicle.fightBy` (not hashed); the running battle keeps `by` (deaths per side), and `endBattle` (when the gap passes or a new battle starts elsewhere) writes `losses`, `held` (the owner of the battle tile) and `endedAt` on the entry and adds "X held the field." main.ts `battleReports()` shows a card (`#report`, `cfg.chronicle.reportSeconds`) for battles with at least memorialDeaths dead whose `endedAt` is this tick. To test it in a dev build, set those three fields on a battle entry with `endedAt = rts.tick + 2`.

0.10.38: new chronicle kind `'bridge'` (🌉) for `buildBridge`; old saves keep their bridge entries as 'town'.

0.10.37: `showEnd` puts `timelapseHtml()` beside the entries list (`.endrow`) and auto-plays it. The time-lapse CSS is now global (`.tl`, `.tlside`). Test the end screen by setting `rts.sides[me].fallen = true` in a dev build: setting `rts.outcome` stops ticks, and the check runs in `afterTick`.

0.10.36: the frame loop steps the sim within `cfg.speed.frameBudgetMs` (30 ms; at least one tick); a backlog over 2 ticks is dropped and `behindAt` shows "(max)" in the top bar. Headless late game at 4×: about 21 ticks/s, 16 fps.

0.10.35: four new TIPS (follow, chronicle, memorials and champions, bridges); F and C in the controls line.

0.10.34: `yearReview()` in main.ts toasts a summary at each year boundary from the chronicle entries and samples (view only).

0.10.33: `burnBridge` in structures.ts: a bridge tile with contact (any side) burns back to river with `bridges.burnPerSecond` odds; road and traffic are reset there. News is at most once per `newsGapSeconds` (`s.bridgeBurnt`). The view keeps `burning` (tile, until) and draws fire there. Seed 12345 Isle: 5 burnings by minute 13.

0.10.32: `drawMinimap` adds crosses for battles with at least `memorialDeaths` dead and a pulsing ring at `chronicle.battle` while it is live.

0.10.31: `bridgeable` now needs, along one axis through the tile, banks within `maxSpan`, a bridge or dry road next to it on that same axis, and no bridge beside it across the axis. So bridges grow as lines (Lakes seed 12345: 10 tiles by minute 12; Isle: 13).

0.10.30: time-lapse. `chronicle.maps` (optional; `MapSnap` {tick, own: Uint8Array at 1/`mapScale` resolution, towns: flat [x, y, side, level]...}) recorded every `chronicle.mapSeconds`, thinned past `maxMaps`. The UI is in chronicleUi.ts (`timelapseHtml`, `drawTimelapse`, `playTimelapse`).

0.10.29: `src/news.ts` reads CHANGELOG.md (`?raw` import) and shows the entries newer than localStorage `rts2d.seen` (or the newest 15 if none) in `#news`, pausing the game until closed. Headless screenshot scripts should set `rts2d.seen` to the current version in an init script, or the panel covers the map.

0.10.28: bridges. Terrain kind 8 `bridge` (speed 1, attack 0.85, defense 1.3). Built in the roads loop of structures.ts (`bridgeable`, `buildBridge`, `cfg.bridges`): needs traffic ≥ `trafficAt` on an owned river or ford tile with no foes, touching a road or bridge, with the river ≤ `maxSpan` across. The view paints them in the terrain image and again over the overlays (`View.drawBridges`). Seed 12345: Isle about 3 tiles by minute 6 and 20 by minute 12; Lakes 15 by minute 12. Only one kingdom (Bluevale) built any there. Bridges are a blob rather than a neat line; a later pass could build them along the crossing direction.

0.10.27: `View.drawFire` (view only, `cfg.fire`) draws flames and smoke puffs, from `drawSiege` (walls under `siegeBurnBelow` or breached) and `drawRuins` (age under `ruinSmokeSeconds`). Dev helpers: `?cam=x,y,zoom`; `window.rts` is the state in dev builds.

0.10.26: battles are named in the sim (`ChronicleEntry.name`, `.dead`; ordinals by place). `View.drawMemorials` draws a stone per battle with at least `chronicle.memorialDeaths` dead, keeping only the biggest within `memorialSpacing`. Dev URL param `?warp=<seconds>` steps the sim before the first frame.

0.10.25: the top-bar buttons are icon-only (📜 🎥), so the bar fits on one line at 1400 px.

0.10.24: `pri.campaign` 65 → 85. On Highlands, guard posts at partial fill (cost about 134) beat a 106-tile march plus 42. Fight deaths per 2 minutes, seed 12345: Highlands 0 0 0 65 2808 4844 6223; Lakes 0 0 0 1938 8815 …; Steppe and Isle about as before.

0.10.23: view.ts `autumn` canvas (every forest tile in a leaf colour, cleared tiles wiped from it) drawn at `sky.autumnLeaves` × a fade during autumn, under the frost.

0.10.22: main.ts follow camera (`follow`, `pickFocus`, `followCamera`). Every `follow.everySeconds` it picks a focus: `chronicle.battle` if fresh, else the newest non-season chronicle entry within `newsSeconds`, else a champion (rotating). It eases the camera centre and zoom (`glide`) and toasts the caption. Key F and the 🎥 button (`data-follow`) toggle it; WASD or the arrow keys cancel it.


0.10.21:
- ai.ts: attack and campaign targets are sorted by `s.home[side]` (path distance from the capital; unreachable places are dropped).
- Soldiers' needs count `have` within radius + `flow.soldierHaveMargin` (3), not + 1. This fixes a deadlock: a post in rough land whose patch can't hold its want never read full, so it stayed the cheapest goal and soldiers jammed round it.
- Fight deaths per 2 minutes, seed 12345: Isle 0 441 6110 8383 …, Steppe 0 93 1692 9884 …. Highlands seed 7: 0 0 0 2 121 914 3309. Highlands seed 12345 is still almost quiet at minute 14 (its capitals are far apart through passes).


0.10.20 (my own find after the roadmap):
- Cause: needs total about 4.7k against a 10k cap. The surplus stood at home, because the only attack need was `offenseWeak` (equal kingdoms are never "strong") and far away. Overfull guard posts cost at most fullCost × 1.5, so they stayed cheaper than marching about 150 path-tiles.
- ai.ts `think`:
  - at `flow.campaignAtCap` of cap, add "Marching on X" (nearest enemy place) wanting `campaignShare` × alive at `pri.campaign` 65;
  - `flowTo`: soldiers' needs get overfull cost up to `soldierOverfull` (3) × fullCost (civilians still 1.5).
- Fight deaths per 2 minutes over 14 minutes, seed 12345 (from `s.chronicle.fightDead`):
  - Steppe 0 0 0 4982 15623 19286 19436;
  - Lakes 0 0 0 2520 10784 11544 10878;
  - Isle 0 0 2532 12892 …;
  - Forest started around minute 7;
  - Highlands still 0: soldiers jam in the hill passes on the way (dense queues at a half-full patch). Next step: a wider pass search, or campaign targets reachable at lower cost.


0.10.19 (PLAN.md "Overnight roadmap" 7):
- src/sound.ts `Sound`:
  - an AudioContext is made on the first pointerdown or keydown;
  - one looping noise buffer feeds three filtered gains: battle din (bandpass), rain (highpass) and wind (lowpass);
  - `ambience(fighting, rain, snow, running)` runs every 250 ms from `frame`, where `fighting` = soldiers on tiles in `s.contact` within the camera view (sampled, scaled down when zoomed out), and clangs are scheduled by intensity;
  - `cue()` plays synthesised notes (horn, bell, fanfare, drum, alarm), at most once per `cueGapSeconds`;
  - `cueFor(text)` maps news text (my side's events in `afterTick`) to cues.
- Numbers are in game.json `sound`. Mute is in localStorage `rts2d.mute`.
- #topbar has `pointer-events: none` (so edge panning works through it), so the 📜 button from v0.10.14 never got clicks. `.btn` now has `pointer-events: auto`, the handler listens to `pointerdown` (the bar is rebuilt every 300 ms), and the buttons sit at the left so they can't wrap off a narrow screen.


0.10.18 (PLAN.md "Overnight roadmap" 6):
- src/save.ts saves to IndexedDB `rts2d`, store `saves`, keys `manual` and `auto`. The record is `{ when, version, label, me, state }`, where `state` is the SimState structured-cloned as is (typed arrays included) with `fields`, `events`, `cleared` and `shocks` emptied. A summary sits in localStorage `rts2d.save.<slot>` for the buttons.
- A saved game is about 33 MB (256² map), and cloning takes about 35 ms. A cloned state steps on to the same hash as the original (checked in Node). The sim's module-level arrays are all per-tick scratch.
- main.ts:
  - `?load=manual|auto` loads before the View is made (top-level await), then removes `load` from the address and sets `seed` and `side`;
  - autosave every `save.autosaveSeconds` of real time while running;
  - buttons `data-save` and `data-load` in the panel.
- Fixed: `<details>` Settings is now kept open across panel redraws (`settingsOpen`, set on the summary click).
- Known: a save from an older version may lack newer fields. `loadGame` doesn't migrate yet, so it warns when the versions differ.


0.10.17 (PLAN.md "Overnight roadmap" 5):
- sim/champions.ts: `s.champions` (hashed: id, side, x, y, battles). `updateChampions` runs every tick after `updateChronicle`:
  - **Rise:** when `chronicle.battle.dead` ≥ `riseDeaths` (once per battle, `battle.hero`), the side with most soldiers on the battle tile gets one at `riseChance`, if it has fewer than `perSide`. Names come from NAMES × EPITHETS.
  - **Every second:** head for the best tile in contact with a foe (`s.contact`) within `searchRadius` (scanning every other tile), else the biggest own crowd. A new chronicle battle nearby counts as a battle fought. Death risk comes from foes against friends within 2 tiles, minus renown; a fall calls `moraleShock`.
  - **Every tick:** walk at `speed` over passable tiles; within `auraRadius`, raise own morale by `auraMorale`/s.
- combat.ts `applyLosses` adds deaths on tiles in contact to `s.chronicle.fightDead`. The chronicle's battles now use that, not `lost`, which counts winter and cut-off losses too. Battle spots are the tiles in contact.
- View: `drawChampion` (star, aura, title). The chronicle panel has a "Living champions" list.
- **Balance note for the user:** on seed 12345 the landscape is Lakelands, and the kingdoms barely fight before minute 20 (almost no fight deaths; the losses are winter, beasts and bandits). On Green Isle, the same seed has great battles from minute 5, champions from minute 8, and sieges and captures from minute 9. Lakes and rivers keep the kingdoms apart: fewer crossings, or a stronger AI push to attack across, would help.


0.10.16 (PLAN.md "Overnight roadmap" 4):
- Beasts are the existing `'monster'` WildKind: a density layer per den, like bandits. `WildBand.breed` (hashed) indexes `wild.beasts.breeds`; `kindCfg(kind, breed)` merges the breed over `wild.monster`.
- wild.ts `beasts()` (every `beasts.everySeconds`, offset 17 ticks) places a den on the breed's terrain: unowned, at least `minDistance` from structures, bases and other dens, within `maxDistance` of a town.
- Differences from bandits:
  - they flee at `beasts.fleeOdds`;
  - raids add no recruits;
  - they regrow at the den to `most`;
  - they never take a town.
- When a den's band dies out, the chronicle records it.
- `nearPlace(s, x, y, radius)` now takes a radius.
- View: den icon 🕳; the badge uses the breed's symbol and name.
- Seed 12345, Deep Forest and Highlands: dens from minute 6.6, raids follow, and most dens get hunted down within a few minutes.
- Known: vitest prints a "Timeout calling onTaskUpdate" unhandled error after the run. It's vitest's worker timing out while one long test blocks it, and it happens on main too. All 13 tests pass.


0.10.15 (PLAN.md "Overnight roadmap" 3), view only:
- render/sky.ts: `daylight(tick)` (dark 0..1 plus dusk glow from a cosine day of `sky.daySeconds`), `weather(tick)` (a fixed hash per `weatherSeconds` window: wet with `wetChance[season]`, snow in winter), and the `Sky` class:
  - `drawClouds` tiles a pre-baked seamless 256 px shadow pattern in map coordinates, drifting;
  - `drawOver` (screen coordinates, after the dots and effects, before labels and structures) draws the dusk tint, the night tint, lamplight (additive radial gradients at finished towns, forts and capitals) and rain streaks or snowflakes (no per-particle state: positions come from a hash and the time).
- Everything runs on the sim clock, so a paused game freezes the day.
- main.ts: `skyIcon` in the top bar; Settings checkbox `data-sky`, saved in localStorage `rts2d.sky`.
- Numbers are in game.json `sky`.
- Known: structures are drawn after the night tint, so they stay bright at night (they read as lit). Headless Chromium shows 10–20 fps either way, so this needs checking on a real machine.


0.10.14 (PLAN.md "Overnight roadmap" 2):
- sim/chronicle.ts: `s.chronicle` (not hashed) = `entries` (tick, kind, text, x, y, side), `samples` (every `chronicle.sampleSeconds`: alive, people, land, lost per side; thinned past `maxSamples`) and the running `battle`.
  - `chronicle(s, kind, text, x, y, side)` is called next to the big `s.events.push` sites: world (founding, court moves, capital falls, kingdom falls, winter), siege (laid, lifted), structures (taken, burnt, free town taken, defection, rebellion, first town), diplomacy (alliance made or broken), wild, blight, settle (bandits, outlaw camps, the dead rising).
  - Battles: every `battleSeconds`, if over `battleDeaths` fell, an entry goes at the tile with most soldiers facing a foe ("near" the nearest named place within `nearRadius`). Fighting within `battleRadius` that goes on without a gap over `battleGapSeconds` grows the same entry.
- src/chronicleUi.ts: `chartsHtml`/`drawCharts` (canvas lines per side), `entriesHtml`, `summaryLine`. main.ts: `#chron` overlay (button `data-chron` in the top bar, key C, Esc closes), redrawn once a second while open; the end screen shows charts, summary and last 12 entries.
- Cost: negligible (one tile scan every 10 s). Seed 12345: about 17 ms per tick, unchanged.
- Known: the save/load item (6) must serialise `s.chronicle` too.


0.10.13 (PLAN.md "Overnight roadmap" 1):
- ai.ts `think`:
  - the cell loop counts our routing soldiers (`s.broken`). A cell with `plugAt`+ routers gets a "Shoring up the line" need (`plugOdds` × routers + half the hostiles, `pri.plug` 80); `SideState.plugSince` throttles the news;
  - "In reserve" needs: up to `reserveFronts` spots, `reserveBack` of the way from the busiest fronts toward the nearest home (at least `reserveMin` tiles, spots merged within `reserveMin`), sharing `reserveShare` of `alive`, at `pri.reserve` 40.
- Seed 12345 (Green Isle): reserves appear from minute 6; 14 line-breaking alerts by minute 10; 16.6 ms per tick.


0.10.12 (user: "make maps more varied"; PLAN.md "Varied maps"):
- game.json `mapKinds`: id, name, blurb, plus any `mapgen` overrides.
- map.ts:
  - `mapKindOf(seed, id?)` picks the landscape;
  - `generateMap(seed, size, kindId)` merges the landscape's overrides over `mapgen` and jitters `noiseScale` by ±`scaleJitter`;
  - terrain now goes by **shares** of the land (`mountainShare`, `hillsShare`, `forestShare`; lakes by `lakeShare` of the lake ring), ranked on the unclipped height, so a landscape looks the same on every seed;
  - `contrast` replaces the fixed 3.2 stretch;
  - `coastWobble` and `coastScale` shape the coast;
  - land not joined to the main island sinks.
- `MapData.kind` and `kindName`; `NewGameOptions.mapKind`.
- main.ts: `?map=`, a start toast, and "New game on a new map" buttons in Settings (buttons, because the panel is redrawn every 300 ms, which would close a dropdown).
- headless: `--map <id>`.
- `asymmetry` is 0.35 → 0.2. Over 7 seeds and 6 landscapes, each kingdom's total riches are within 12% of the average.
- Tests:
  - the map test runs every landscape and checks each kingdom's total within 15%, with a looser per-province bound;
  - all seed-5 tests use `mapKind: 'steppe'` (open ground for placed towns);
  - the bandit test removes the side's starting soldiers, so the town really is unguarded.
- Seed 12345, 6 minutes per landscape: 14.5–16.8 ms per tick. On landscapes other than Green Isle, fighting starts later: few losses by minute 6, because there are fewer mountains to squeeze the kingdoms together. That's for the user to balance.


0.10.11:
- structures.ts `rebellions`: for every finished, non-rebel town (any size), the claimant with the largest `claim − own claim` at the town tile (claim ≥ `claimedAt`) wins it over with odds `defectChance × pull` (× `guardedFactor` if guarded). The town switches side, its siege is cleared and its hp restored.
- Ordinary rebellions still need `minPeople`, and are `restlessFactor` × likelier on claimed land.
- `holdSeconds` is now 400 and `fadeSeconds` 900.
- Seed 12345: only one town was captured in 14 minutes, so no defection happened. Defections will be as rare as captures.


0.10.10 (PLAN.md "Later: de jure and de facto borders", first form):
- `s.claim[side]` is a Float32Array per tile, included in the hash. world.ts `updateClaims` runs after `updateTerritory`:
  - a side's claim grows `dt / holdSeconds` where it owns the tile and fades `dt / fadeSeconds` elsewhere;
  - `RegionState.lost[side]` is the share of a province's tiles the side claims (≥ `claimedAt`) that another side owns.
- ai.ts: for up to `reclaimTargets` provinces with `lost` ≥ `lostShare`, a "Winning back X" need (`reclaimNeed`, `pri.reclaim` 50). Seed 12345: the first reclaim needs appear around minute 5.
- view.ts `updateLand` stripes lost land (every 5th diagonal) in the claimant's colour; the main.ts tooltip lists the claims.
- Not built yet:
  - people on land claimed by another kingdom growing restless (rebellions);
  - claims shown on the minimap;
  - peace treaties that cede claims.
- Seed 12345: 15.2 ms per tick over 12 minutes.


0.10.9:
- `moraleShock` pushes `{x, y, winner, loser}` to `s.shocks` (at most 20). The shocks aren't hashed.
- view.ts drains `s.shocks` into `ripples` and draws them for 2.5 s after the bodies, with a radius of `fallRadius × √k`.


0.10.8:
- morale.ts `moraleShock(s, x, y, level, loser, winner)`:
  - the loser loses `fallHit × (1 − d/R) × (1 + fallPerLevel × (level − 1))` morale per tile within `fallRadius`;
  - the winner gains `fallRally` × the same falloff.
- Called from structures.ts when a town is taken, or a town or fort is destroyed (not towers).
- Seed 12345: 17.2 ms per tick over 10 minutes. Runs differ: the earlier 12-minute run was 15 ms.


0.10.7:
- ai.ts `runAi`: `think` builds the soldiers' field. The riders' and civilians' fields are rebuilt `RIDERS_AT` (2) and `FOLK_AT` (4) ticks later from `st.needs`. `radius` is a module function now.
- wounded.ts rebuilds each side's heal field on its own tick (offset side × 37); all sides rebuild at tick 0.
- Offsets for the 10-second jobs:

  | Job | Offset |
  | --- | --- |
  | `hamlet` | +13 |
  | `abandon` | +29 |
  | `haunt` | +41 |
  | `desert` | +53 |
  | blight spread | +67 |

- Seed 12345 over 8 minutes: the slowest regular ticks dropped from 45–50 ms to 32–36 ms. The first tick is 140 ms (start-up). Average about 15 ms.


0.10.6:
- Top bar labels are icons, the gap is 12 px and the power bar 70 px. It fits on one line at 1280 px.
- Profile of a 12-minute game on seed 12345 (15.4 ms per tick on average). Share of tick time:

  | Part | Share |
  | --- | --- |
  | `fight` | 20% |
  | `buildFieldMany` (3 crowd fields per side every `thinkEveryTicks`, plus heal fields) | 20% |
  | `boxSum` (about 20 a tick) | 16% |
  | `moveArmy` | 11% |
  | `moveArmies` | 7% |
  | `updateMorale` | 6% |
  | `sumArmies` | 5% |

  Next speed-ups to try:
  - spread one side's three field builds over different ticks (smaller spikes);
  - rebuild the civilians' field every second think;
  - share the archer-range `boxSum` between moveArmies and the arrows pass when the foes haven't changed.


0.10.5 (view only):
- `drawBuilt` with `p < 1` draws a site: ground, poles, timber and stone that shrink with `1 - p`, and a crane from zoom 4 up.
- `FIELD_RGB` per season colours the farm stripes in `updateLand`.
- Browser (seed 12345, Year 2, 4×): 27 fps zoomed out, sim 15–18 ms per tick, no page errors.


0.10.4:
- `config.ts seasonAt(tick)` gives the season.
- `cfg.kingdom.seasonMove`, `seasonAttrition` and `seasonRecruit` are per-season multipliers, applied in:
  - armies.ts `moveArmies` (the `step`);
  - `recruit` (`st.rate`);
  - world.ts `cutOffLosses`.
- world.ts `updateLandscape`:
  - sends the season news;
  - every `clearEverySeconds`, each finished town turns one forest tile within `clearRadius + clearPerLevel × level` to plains, using `s.rng`;
  - changed tiles go into `s.cleared`.
- view.ts drains `s.cleared` through terrainImage.ts `repaintTiles` (per-tile `paintTile`, with stumps). Winter draws a frost overlay that fades in and out over 6 s.
- Fixed: wounded.ts gave healed soldiers to the riders crowd. They now go to the soldiers' crowd.
- Seed 12345: 13.9 ms per tick over 9 minutes.


0.10.3:
- The riders crowd: `Army.riders`, found with `ai.ts ridersOf`. Recruited cavalry go into it. Its needs:
  - riding down invaders (`pri.ridersInvaded`);
  - a raid on the best enemy town (`flow.raidNeed`; `SideState.raidBand` and `raidSince` throttle the news);
  - flanks of the first `flow.flankFronts` fronts;
  - home.
- Civilians skip non-home needs within `flow.civilianSafeRadius` of hostiles.
- `defaultMix` has cavalry 1.
- view.ts:
  - `drawBuilt` for towns draws streets, palisade or stone walls, varied houses with chimney smoke, and an animated look per building, using `this.now`;
  - `drawStructure` draws zoomed-out towns as house clusters;
  - wounded are drawn at a quarter of the dot rate and 55% alpha;
  - bodies are 15% of the flashes (at most 600) and last 6 s;
  - blasts are smaller and capped at 120 shells.
- main.ts: the "☠ fallen" top bar item sums `SideState.lost`.
- Seed 12345: 13.0 ms per tick over 6 minutes. The user saw 36 fps with 31.8 ms ticks in a big Year 3 battle in the browser.
- Next:
  - the world visibly developing: farm fields round towns, building sites rising;
  - more things that shift lines (supply wagons, morale from lost towns, weather or seasons);
  - keep the sim under 20 ms late in the game, where the artillery scan and crowd fields cost most.


0.10.2:
- view.ts `drawRoads` removes stair steps.
- `flow.civilianTraffic` (used in moveArmy's `pave`), `flow.haulShare` and `pri.haul` (ai.ts).
- `roads.trackAt` 1500 and `roadAt` 7000. Seed 12345 at minute 10: 1,266 track tiles and 279 road tiles.
- The dot sample is a power of two.
- main.ts `lastMove` gates the land tooltip.
- Bodies are 30% of the flashes and last 10 s.


0.10.1:
- Artillery: `KIND.ARTILLERY` = 5. Every `vs` list has 6 entries. `splash` is set per kind.
- combat.ts runs an artillery pass after the arrows: a 17 × 17 scan per crew tile picks the target, then 3 × 3 splash via `hitFoes`. It exports `blasts` (from and to tile pairs) for the view.
- armies.ts: artillery holds like archers.
- ai.ts `pickRecipe` adds `kinds.artilleryMix` once founded.
- view.ts: `shells` and `bodies` effects.
- Seed 12345: 17.7 ms per tick at minute 15 (artillery scan included); about 850 crews a side by then.


0.10.0 (PLAN.md "Phase 10"):
- Each side has two crowds in `s.armies`:
  - the soldiers' crowd (`garrison: true`, found with `hostOf`);
  - the civilians' crowd (`civilian: true`, found with `folkOf`).
  - Both have their own `field` and a `zone` array: the need-cost of the patch a tile is in.
  - The old band code paths still exist for `Army` records without `zone` (tests' `addArmy` and the wild), but no bands are made.
- `src/sim/ai.ts` was rewritten. `think()` lists `Need`s (in `SideState.needs`), then `flowTo()` builds one field per crowd with `buildFieldMany` goals `{x, y, cost, r}`:
  - field.ts seeds a disc of radius r at the goal's cost;
  - cost = (100 − priority) × `flow.priorityCost` + `flow.fullCost` × min(1.5, have / want);
  - the patch: tiles where the field equals that patch's cost; people in their patch spread instead of walking on.
  - ai.ts also builds forts behind long fights and watchtowers on the border, and picks the recruit recipe.
- armies.ts:
  - crowds move each kind at its own `KIND_SPEED` and skip the cohesion block;
  - `recruit` spawns into the soldiers' crowd at the capital (once founded), towns and forts, weighted by people;
  - `spawnWorkers` spawns into the civilians' crowd (at the capital only once founded).
- Unfounded sides have no capital: combat skips the capital towers and walls, and the view draws nothing at the landing place.
- View:
  - dots at every zoom, with a 14,000-mark budget zoomed out;
  - no badges for crowds;
  - civilians are a pale tint of the side's colour.
- main.ts:
  - the panel shows the two crowds and the top needs;
  - band selection, keys and orders are gone (`armyAt` is kept but unused).
- Measured on seed 12345: 13.5 ms per tick over 15 minutes. Browser: 60 fps paused; at 4× about 18–21 fps, limited by the sim (4 ticks a frame).
- Lines move a lot now: Redmarch fell to 290 tiles at minute 10 and came back to 4,900 by minute 15 (underdog help).
- Next in Phase 10:
  - cavalry needs (raids, flanks) on a cavalry-only field;
  - battle artillery with splash damage;
  - visible deaths (falling dots, bodies that fade);
  - diagonal roads;
  - the world visibly developing (fields, houses round towns, building sites);
  - more things that shift lines.

## Phase 9: v0.9.1, sieges

0.9.1:
- `src/sim/siege.ts`: `places()` (founded capitals, finished towns and forts), `updateSieges` once a second after updateStructures; `Siege` on `Structure.siege` and `SideState.capSiege` (hashed). `wallTake` / `capitalWallTake` scale soldier damage in structures.ts and the capital walls in combat.ts. `siegeFell` tells the story when a besieged place is taken or razed.
- ai.ts: besieged own places become interior threats with `reliefOdds`; step 2a holds bands at own sieges (task SIEGE −15).
- view.ts `drawSiege`.
- `spawning.rateScale` 0.5, `spawning.underdog` (SideState `underdog`, used in armies.ts recruit rate and combat.ts damage taken on own land); `supply.attritionPerSecond` in world.ts `cutOffLosses`; unit dps × 1.5. The flank test fights 6 s now (the block is gone by 10).
- Seed 12345 had its first sieges about minute 8 (a fort, then Tamhold, which starved, got a relief army, and was lifted).
- Pending, from the user: the big redesign in PLAN.md "Direction, 2026-12-05 night" (free-flowing instead of band-based, especially civilians; no capital at spawn; see each unit; diagonal roads; battle artillery with splash; visible death; a world that visibly develops). Ask the user the open questions before building it.


0.9.0:
- Supply: `cfg.supply` scales melee damage by `healField` distance (combat.ts). Forts are added to the heal field and to the recruit homes.
- Raids: `cfg.raids`; ai.ts step 5b (before regions), task RAID (−14); SideState `raidBand`, `raidSince`, `raidArrived`. structures.ts `updateLand` burns farms under foes.
- Morale fix: routers get `routRecover`, no self-panic and no supply drain, and rally within `rallyHome` of the capital.
- At the soldier cap: no new bands; small bands merge into the nearest proper band.
- `maxFlankers` 2; flankers are released when they arrive.
- View: `drawRoads` thins the road mask and draws one line; `claim()` keeps labels apart; building tags come from `townBuildings.list[].symbol/colour`.
- Tests: the combat tests fill `healField` with 0 (full supply). 13 pass.
- Seed 12345, 14 minutes: 15.6 ms per tick. Browser at 4×: 40–46 fps when paused, sim 17–19 ms.
- The user wants a prompt to continue every 5 minutes. Recurring tasks can't run more often than hourly, so chain one-time `send_later` reminders 5 minutes apart. The hourly trigger trig_01KvUxiD9CdUqXvT9Z8pZp4t still runs.

Next: the rest of Phase 9 (PLAN.md): formations with their own will, fronts that bend, sieges. Then transport and borders.

## v0.8.4 (capitals come late, troops come from towns)

0.8.4:
- world.ts `updateCourt`: founding needs a town with `kingdom.foundPeople` and building `foundBuilding` (the market).
- ai.ts: civilians take the EXPLORE task (−13) to `settleSpot()` (`workers.explore*`, `settleStaySeconds`). Wardens appear once a kingdom has a town.
- armies.ts `recruit`: `cfg.replenish` (near 15, far 60, beyondBorder 0.5). The share not joining in place spawns at the nearest town/capital and marches.
- moveArmies: wild bands count as foes in the far-band grid.
- Tests: a new militia test; the bandit test switches militia off and uses its own band. 13 pass.
- Seed 12345, 16 minutes: founding at about minutes 7–8, 12 towns each for sides 1 and 2, 30k people, 15 ms per tick.

Next: Phase 9, the war game (PLAN.md):
- formations with their own will;
- fronts that bend and break;
- supply lines and depots;
- sieges and raiding;
- then transport and de jure/de facto borders, busier visible civilians, monsters, heroes and veterans.

## v0.8.3 (faster)

0.8.3, speed:
- armies.ts `moveArmies`: a coarse 8×8 presence grid per side. Bands with no foe within a cell move only on ticks where (tick + id) is even, with a double step; moves are clamped to the soldiers on the tile.
- grid.ts `boxSum`: works only on the occupied rectangle; the vertical pass goes row by row.
- combat.ts exports `nearFoes`, which morale reuses.
- sim.ts: `sumArmies` runs once a tick, after movement. The end-of-tick recount is gone, so later systems read totals from before this tick's losses.
- Bench (3 × 10k soldiers): 14.8 → 11.0 ms per tick. Full game, seed 12345, minute 12–13: 37 → about 27–31 ms in tsx. About 11% of the tsx profile is ESM getter overhead that the browser doesn't have.

Next (user, 2026-12-05):
- Capitals much later: settlers spread out, towns trade and grow, and only a rich city becomes the capital.
- Troops replenish only from towns: bands far past the border refill slowly.
- Then Phase 9, the war game.

## v0.8.2 (wardens and blight)

0.8.2:
- Wardens: `Army.warden` (`cfg.wardens`). ai.ts step 1c creates and sizes them (recruit share 2 until full). Wild threats go to the nearest warden; otherwise wardens patrol. The field armies' threat loop skips wild groups the wardens can handle. wild.ts `wildFight` gives wardens `vsWild` damage. Names: "Wardens N" in main.ts, a 🏹 badge in view.ts.
- Blight: `s.blight` and new `src/sim/blight.ts` (after applyLosses). It feeds from combat `deaths`, spreads and fades every 10 s, withers farms, cuts town growth, and raises undead.
- Fixed: settle.ts haunting only counted two kingdoms.
- Seed 12345, 20 minutes, before the last tuning: blight reached 0.93 at most (fighting is light), and wardens cleared every bandit camp by minute 18. 21.3 ms per tick. Rise threshold since lowered to 0.8.
- Known: on seed 12345, side 0 (Redmarch) lags badly (2–4k land against 22k). That is the uneven map, or its start. Look at it if the user complains.

Next:
- Speed: get the tick under 12 ms.
- Phase 9, the war game: formations with their own will, fronts that bend, supply, sieges.

## v0.8.1 (flanking)

0.8.1 (user request, ahead of the Phase 8 list):
- combat.ts: `flankSides()` (foes on how many of the four sides) multiplies losses by `1 + combat.flankDamage × (sides − 1)`.
- ai.ts: `flankPoint()` finds the enemy line at a front and the spot past its weaker end. The new task `FLANK` (−12) keeps flankers marching (the 6b aggro skips them until they arrive or are attacked); `cfg.ai.flankShare`, `flankMargin`, `flankDepth`, `flankMinEnemy`.
- view.ts: a curved arrow for flanking bands.
- Seed 12345: "Turning their flank" seen 91 times in 15 minutes, 18.2 ms per tick.
- The test "attacked from all sides" now also checks that the surrounded block loses more.
- Known: fighting is fairly light in 15-minute runs (armies spend most of their time taking land).

Next: Phase 8 items 7–8 (wardens, blight), then speed, then Phase 9.

## v0.8.0 (a living kingdom)

0.8.0:
- New `src/sim/crafts.ts`: town buildings as a bitmask on the town (`Structure.built`, `craft`; `cfg.townBuildings`). `bonus(st, key)` is used by town growth (structures.ts) and income (world.ts). AI civilians go to "build" the next one (task `BUILD - town.id`).
- New `src/sim/militia.ts`: `Structure.militia`, `threat`, `alarm`. `updateMilitia` runs once a second; `militiaFight` runs inside `fight`, adding to `dmg` and hitting wild layers directly.
- ai.ts: interior threats are weighted ×`interiorWeight`, with `wildThreatSoldiers` 15.
- armies.ts: `spreadSlack`.
- view.ts: `drawRoads` builds Path2D lines, cached and rebuilt every 30 frames; the militia ring; building symbols in labels.
- Map: `asymmetry` 0.35 in `sym()`; `T.RIVER` = 7 (speed 0.25).
- `maxSoldiers` 10,000.
- Seed 12345, 14 minutes: an alliance formed (0+1 against 2), 11 town buildings went up, 19.6 ms per tick.
- Browser (headless Chromium, no GPU, 4× speed): sim 27–30 ms and 4 fps before the soldier cut. The sim can't keep up at 4×. Speed is the top known problem.

Next:
- Phase 8 items 7–8 (PLAN.md): warden bands that hunt the wild, and war blighting the land.
- Speed: get the tick under 12 ms with three kingdoms. Idea: move far bands every other tick.
- Then Phase 9, the war game.

## v0.7.0 (three kingdoms)

0.7.0: `Side = 0|1|2`, with `SIDES`, `NSIDES` and `KINGDOM_NAMES` in state.ts. Every per-side array has length 3. `s.war[a][b]`; `s.foe[side]` (the sum of soldiers at war with that side, built in `sumArmies`) replaces `1 - side` everywhere: combat (damage shared among foes on a tile by `hitFoes`), morale, movement, AI, wild, wounded, settle.
- Three-way island map: map.ts `turn`, `sym`, provinces in rotated triples.
- New `src/sim/diplomacy.ts`: alliances against the strongest. `world.ts fall()` handles a fallen kingdom.
- Fixes: armies.ts lets a crowded tile drain into any less crowded downhill tile (bands were jammed at the capital at 256 a tile). `zoneRadius` now allows for flowFill, so whole armies count as arrived.
- Seed 12345, 15 minutes: all three expand (land 8.2k / 7.6k / 16.6k, provinces 16 / 17 / 33 of 81), fronts meet from minute 10, and losses reach 3–5k by minute 15. No alliance formed in that run: the strongest reached about 1.5×.
- Tick: 14.6 ms at the start, 23 ms by minute 15, worst 155 ms. 12 tests pass.
- Known: the tick is heavier with three armies, and the maxSoldiers ceiling of 15k per side is reached by minute 12. Lower it if the user's machine struggles.

Next: **Phase 8, a living kingdom** (PLAN.md): busy civilians (farms, inns, mills, markets), town militias, interior threats first, visible roads, wider fronts, responsiveness. Then Phase 9, the war game.

## v0.6.9 (towns grow from people)

0.6.9: new `src/sim/settle.ts` (after updateStructures): `s.footfall[side]` per tile (workers + 5% of soldiers, half-life 180 s); hamlets form in the busiest 8 × 8 cell of own land (`cfg.settle`), trying the top 4 cells for room; abandonment (`Structure.idle`, abandoned ruins `Ruin.abandoned` last 1,500 s); undead (`WildKind 'undead'`, `cfg.wild.undead`) rise from lonely abandoned ruins and raid like bandits but never take towns. ai.ts: generals no longer found villages; idle civilians trade (task TRADE -11, weighted by town size). view.ts: built structures from zoom 2.5, scaffolding. Seed 12345: 8 v 3 hamlets by minute 12; 11.2 ms per tick. Abandonment and undead not yet seen in a 12-minute run (they need long quiet). Next: **Phase 7, three kingdoms and alliances** (PLAN.md), then de jure/de facto borders.

## v0.6.8 (structures you can see)

0.6.8: `SimState.ruins` (structures.ts `ruin()`; addStructure gives a head start on ruins; `structures.ruins` config), towns taken only with `captureChance` else razed, tower levels by age (`tower.upgradeAfterSeconds`). view.ts: `drawBuilt` (z ≥ BUILT_ZOOM 5: houses, fort walls, towers), `drawRuins`, `structureLabel`. Browser (no GPU, 4×, year 2): 24–37 fps, sim 14 ms. Next: walls that block (Direction 4), then 0.6.9 infrastructure (bridges, depots, supply along roads).

## v0.6.7 (start with people)

0.6.7: `SideState.founded/courtPeople/courtName`. world.ts `updateCourt` (called from checkOutcome every `kingdom.courtCheckSeconds`): a camp (capitalHp × `campHp`) becomes a capital in its first finished town; the court moves to a town with `courtMoveMargin` × the capital's people; the old seat becomes a town structure. view.ts draws ⛺ "Settlers" before founding and the capital's name after. Founding comes at about minute 2.5–3 on seed 12345; 9 ms per tick over 6 minutes. Next: 0.6.8 physical structures, upgrades, ruins (PLAN.md Direction 4–6).

## v0.6.6 (water and rock)

0.6.6: armies.ts moveArmy: a tile is "flowing" when enemies within bow range ≤ engagedEnemy; flowing tiles fill to `army.flowFill` (0.5), use linear downhill weights (wider spread) and cohesion pull × `flowCohesion`. combat.ts: packed tiles (own soldiers from `rockFrom` 0.5 to full capacity) take up to `rockDefense` 30% less damage. view.ts: marching dots drift like a current, fighting blocks pack tight. AI v AI seed 12345: 11.1 ms per tick over 12 minutes; losses by minute 12 about 5k per side (was 14k). User asked for less testing: typecheck only unless needed.

## v0.6.5 (provinces)

0.6.5: the map is about 80 provinces (map.ts: mirrored Voronoi pairs, province 2n mirrors 2n+1, `Region.food/ore/timber` from terrain) instead of 12 resource points. Income, recruit cap and dig-in come from riches × share held (`cfg.provinces`). Provinces are named from their first town; the view draws faint borders and quiet names only when zoomed in; hovering the map shows riches (main.ts `updateHover`, `#hover`). Lower mountains, wider fords. AI v AI seed 12345: 11.2 ms per tick average over 12 minutes, ~24 v 19 of 80 provinces held at minute 12; browser (no GPU, 4×) 30–47 fps. 12 tests pass.

Next: 0.6.6 "water and rock" (user's latest ask): looser, flowing cohesion on the march; packed, hard-to-push ranks in contact. Then PLAN.md "Direction" items 2, 4–8.

## v0.6.4

0.6.4: forming up before charging (STAGE task in ai.ts), ranks-and-files drawing (view.ts drawDots), forts behind long fights (`frontHeat` per side), bandit towns (`Structure.bandits`, wild.ts raid), border watchtowers. AI v AI seed 12345: 11.2 ms per tick average over 16 minutes; browser (no GPU, 4×) 16–26 fps zoomed in.

## v0.6.3

0.6.3: aggro (bands engage/hold/fall back by local odds), front finding and reinforcement, more aggressive generals, 15k-soldier ceiling, compact bands (reinforcements join at the band's hub tile), concave land income. Measured: AI v AI seed 12345, 10.9 ms per tick average over 12 minutes; late game (minute 10–11) 11 ms per tick, was 31 ms in 0.6.2; boxes scanned per tick 15k tiles (was 157k). The user's own machine showed 69 ms per tick and 15 fps on v0.6.1; expect about 3× better now. Many new requests are listed in PLAN.md ("Later user requests").

## v0.6.2

0.6.2: the wild, a third force (`src/sim/wild.ts`, `WildBand` in state.ts): deserters and outlaw camps, raids on rich towns, rejoining. Fights the kingdoms inside `fight` via `wildFight`. AI v AI seed 12345: outlaw camps from minute 9, deserters at minute 12, all hunted down; 20.8 ms per tick average over 16 minutes. The user has since sent many design changes (see PLAN.md "Direction, 2026-12-04 evening"); rewrite the plan around them before building more.

## v0.6.1

0.6.1: wounded walk home to heal and rejoin (`src/sim/wounded.ts`; `buildFieldMany` in field.ts gives a distance field to several places). AI v AI seed 12345: by minute 14 each side has ~500 wounded on the road and 2,400–3,300 healed back; 18 ms per tick average over 14 minutes. Next: 0.6.2 deserters and bandits.

## Phase 5 (v0.5.0)

Phases 1–4 plus Phase 5: many small bands, worker bands (a fifth unit type that builds and does not fight), watchtowers, border forts and roads built by workers, place names, rebellion (option), towns taken instead of razed, the court moving to the biggest town when a capital falls, border pushes instead of capital rushes, years and seasons, a 40,000-soldier ceiling per side. Every change is merged by Claude straight away (user request); version numbers in package.json and CHANGELOG.md.

**The user's direction (2026-12-04):** autonomy; a kingdom being built and growing, borders defended and pushed, not a StarCraft match. Latest asks, written into PLAN.md as **Phase 6, "A wilder world"** (build next, as 0.6.1, 0.6.2, ...): wounded go home to heal and rejoin; deserters break off as bandits who raid rich towns; old battlefields raise undead; monsters in wild places; rare heroes from civilians who are good against all of these; a map made for settling (rivers, valleys, wild places, named areas); speed.

### Measured (this container, no GPU)
- `npm test`: 10 tests pass (adds: the court moves to the biggest town, no town left ends it; a big town far from help rebels only when rebellion is on).
- AI v AI, seed 12345: by minute 12 each side has 12 towns, 6 forts (levels 1–3), 10 watchtowers, ~1,500 road tiles, 16–20k people, 1,600–2,000 workers. Towns rebel from about minute 15 and are retaken or taken by the other side.
- Tick cost: 16.7 ms average over 12 minutes, 21 ms over 20 (late game ~25 ms), worst ~100 ms. Profile: moveArmy 28%, fight 13%, sumArmies 10%, boxSum 10%, refreshArmy 9%, morale 8%. Cost grows with the ground armies cover (40 soldiers a tile), so the soldier ceiling holds it.
- Browser (headless Chromium, no GPU) at 4×, year 3: 35 fps zoomed in.

### Launcher and updates
- `Play (Windows).bat` / `Play (Mac).command` -> `npm run play` (`scripts/play.mjs`, prints the version). First run puts an "RTS 2D" button on the desktop.
- `scripts/update.mjs` follows the repository's default branch; the game offers "Update now" when something new is merged (`/__update` in `vite.config.ts`, `src/render/updateCheck.ts`).

### Code map
- `src/sim/state.ts` state (armies with civilian/manual/doing, goals, structures with level/people/name/rebel, events, field cache `fieldTo`); `map.ts` generator and regions; `field.ts` distance fields (road speed); `armies.ts` movement, recruiting, worker spawning, commands; `combat.ts` fighting, arrows, charges, towers, rebel militia, fort cover; `morale.ts` morale and rout; `structures.ts` building, fort levels, town capture, rebel towns, rebellions, names, farms, people, roads; `world.ts` territory, supply, town income, court moving (`checkOutcome`); `ai.ts` the generals (bands, workers, formations, border push, rebels); `sim.ts` the tick; `hash.ts` state hash.
- `src/render/view.ts` drawing; `src/main.ts` loop, tools, selection, top bar (calendar, workers), panel, settings (rebellion), tips, end screen.

### Known problems and loose ends
- Tick cost is ~17–18 ms late in a game (0.10.62, seed 12345, Node): fine at 1×, heavy at 4× in the browser. Phase 6 step 7.
- (Stale since Phase 10: the free-flow crowds have no badges, so badges no longer crowd the zoomed-out map.)
- The player's generals and the enemy's are the same AI: without goals a game is an even AI v AI.
- Rebellions start around minute 15 and come in clusters; numbers are first guesses.
- Seasons change marching speed, attrition, recruiting and frozen rivers (0.10.4, 0.10.44). Winter quarters for the generals was tried in 0.10.58 and taken out in 0.10.59 (no lull).
- Frame rate not measured on a real machine.

## Next session: ambitious plan
1. **Speed.** Late game is about 21–26 ms per tick (seed 12345, Node), so 4× speed cannot keep up. Profile shares: `fight` 21%, `moveArmy` 17%, `boxSum` 17% (spread over combat, morale, armies, wild), `buildFieldMany` 12%. Restricting the damage pass to army boxes gave nothing (the boxes cover most of the map late on). Better ideas:
   - keep per-row "anything here" masks and skip empty rows in fight and morale;
   - (done in 0.10.52: fight and morale share the radius-1 sums);
   - the archer-range sum in armies.ts could use the same trick if a radius-R tot sum is ever needed elsewhere;
   - think in a Web Worker so drawing never waits.
   - (0.10.79 session) Measured on seed 12345 late: melee + arrows about 1.45 ms per tick, artillery about 1.0 ms (each crew tile scans 17 × 17 tiles for its target). Skipping crews with under 0.5 enemies in range (boxSum) kept the hash but gained nothing: crews stand near the fronts. A sliding-window max with the same first-found tie-break would be the real fix (done in 0.10.95). Per-row occupied spans in moveArmy: same hash, ~2% (not shipped).
2. **Logistics:** bridges (0.10.31, burning 0.10.33) and waystations (0.10.41) are done. Next: should the AI march armies along roads (the march cost already favours roads)? Waystations send a quarter of recruits forward (0.10.88).
3. **Fronts that bend** (PLAN Phase 9 leftovers): breakthroughs are in (0.10.54); next, flanking marches by the foot soldiers (riders already turn flanks). Pulling back cut-off soldiers was tried after 0.10.62 and dropped: on seed 12345 the soldiers out of supply (up to ~900 at minute 13) are mostly a campaign marching through enemy land, and a 'Falling back' need at the nearest supplied tile was already full of soldiers standing there (have 1,500 of 500 wanted), so it pulled no one back. Free flow cannot single out the soldiers in a pocket; it would need per-tile flow targets (a second field for out-of-supply tiles).
4. **Plague or famine** as per-tile or per-town rules (ask the user first: it is a new punishing mechanic).
5. **Heraldry and an art pass**, only when the user asks for art.
