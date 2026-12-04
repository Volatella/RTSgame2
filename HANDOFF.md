# Handoff

## Where things stand (Phase 2 done)

Phase 1's match plus: four unit types as separate density layers (swords, spears, archers, cavalry) with a damage table, archers shooting over the line, cavalry charges; per-army recruit recipes; named resource regions (farmland, mines, timber) earning by the share of ground held instead of capture points; cohesive block movement; multi-select, box select and group moves that form a line; detach a type as a new army; a rewritten AI (defends, picks regions by odds, merges, pushes the capital when ahead); combat effects (type shapes, fighters leaning in, death flashes and scars, arrow streaks). See PLAN.md "Rules (as built, Phase 2)".

### Measured (this container, no GPU)
- `npm test`: 5 tests pass (map symmetry and region reachability, determinism, movement, equal armies trade evenly, holding a region raises the recruit rate).
- `npm run headless -- --determinism`: PASS.
- `npm run headless -- --bench` (now 240 s so the armies meet): 50,000 v 50,000, **5.5 ms per tick** average, worst 51 ms (a flag move rebuilds a field). Losses 1,566 v 1,543: the side bias from Phase 1 is mostly gone (alternating order).
- AI v AI, seed 12345, 30 min (before the "all in" tweak): fronts by minute 5, regions split 6 v 6 from minute 10, side 1 built a 2:1 lead in soldiers but only threw one army at a time at the capital and never won. Fixed by sending every free army once 2× stronger (`ai.allInStrength`); not re-run (rule 12). 6–7 ms per tick with ~45,000 alive.
- Browser (headless Chromium, software drawing): 44–56 fps during battles of ~28,000 soldiers at 4× speed, sim 7–11 ms per tick; no console errors.

### Launcher and updates
- `Play (Windows).bat` / `Play (Mac).command` -> `npm run play` (`scripts/play.mjs`). First run puts an "RTS 2D" button on the desktop that starts the launcher.
- `scripts/update.mjs` follows the repository's default branch on GitHub, whatever it is called (it asks `origin/HEAD`), switches to it and fast-forwards. Skips when there are local edits.
- While the game runs, a Vite plugin (`vite.config.ts`) answers `/__update`; `src/render/updateCheck.ts` asks every 3 minutes and shows an "Update now" box. Tested end to end against a local fake GitHub: detection, in-game update and reload, and a copy on an old branch name moving to the new main branch.

### Code map
- `src/sim/state.ts` state and army layers; `map.ts` generator and regions; `field.ts` distance fields; `armies.ts` movement (cohesion), recruiting, orders; `combat.ts` fighting, arrows, charges, losses; `world.ts` territory, supply, digging in, region shares, economy, outcome; `ai.ts` AI; `sim.ts` the tick; `hash.ts` state hash.
- `src/render/terrainImage.ts` pre-drawn terrain; `view.ts` heat image, dots per type, effects, regions, capitals, flags, minimap; `src/main.ts` loop, input (selection, box select, group moves), panels, toasts, end screen.

### Known problems and loose ends
- Mass AI v AI tends to settle into a 6 v 6 stalemate along the river; the all-in push is meant to break it but is untested over a full match.
- The AI never edits recipes beyond its cavalry wing, and does not think about supply, flanks or fronts.
- Group moves spread flags in a straight line; on broken ground some flags can land on mountains (the field then leads to the nearest reachable tile, which works but looks odd).
- Arrows and dot positions are drawing only and approximate (no per-soldier state, by design).
- No balance work (rule 12): cavalry cost, archer range and region rates are first guesses.
- Frame rate not measured on a real machine.

## Next session: ambitious plan
1. **Phase 3, morale and rout.** A morale field per side per tile: drops with local odds, flanking (enemies on more than one side of the 3 × 3), losses this second and being out of supply; recovers behind the line. Below a threshold a tile routs: its soldiers stop fighting, flow down the capital's distance field at a speed bonus, and lower morale of friends around them (panic spreads). Cavalry hitting routers get the charge bonus. Draw routers as scattered pale dots; toast "Army 3 is breaking!".
2. Rallying: routers reaching supplied ground near a friendly army re-join it after a few seconds.
3. AI: hold back a reserve; throw it at a breaking enemy sector; retreat a breaking army before it routs.
4. Morale numbers in game.json; a test that a flanked block routs before a frontal one.
