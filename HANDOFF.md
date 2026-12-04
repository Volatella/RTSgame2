# Handoff

## Where things stand (Phase 1 done)

A playable match: two capitals, density-field armies, combat, territory, supply, nodes, digging in, a stand-in AI and a 2D canvas view with controls and a side panel. See PLAN.md "Rules (as built, Phase 1)".

### Measured (this container, no GPU)
- `npm test`: 5 tests pass (map symmetry and reachability, determinism, movement keeps soldiers and arrives, equal armies trade evenly, node capture).
- `npm run headless -- --determinism`: PASS (3000 ticks twice, same hash).
- `npm run headless -- --bench`: 50,000 v 50,000 soldiers, 150 s: **3.12 ms per tick** average, worst 32 ms. 5,000 v 5,000: 2.66 ms. The cost hardly depends on the number of soldiers.
- `npm run headless` (seed 12345, AI v AI): 30 minutes with no winner; up to ~37,000 soldiers alive at once, ~95,000 killed, 3.4 ms per tick, worst 43 ms. Fronts form by minute 4 and move back and forth; side 1 was pulling ahead (11 of 12 nodes) by minute 30.
- Browser (headless Chromium, software drawing): 59–60 fps on the full map and zoomed in mid-battle; no console errors. Real machines should do at least as well.

### Launcher and updates
- `Play (Windows).bat` / `Play (Mac).command` -> `npm run play` (`scripts/play.mjs`). First run puts an "RTS 2D" button on the desktop that starts the launcher.
- `scripts/update.mjs` follows the repository's default branch on GitHub, whatever it is called (it asks `origin/HEAD`), switches to it and fast-forwards. Skips when there are local edits.
- While the game runs, a Vite plugin (`vite.config.ts`) answers `/__update`; `src/render/updateCheck.ts` asks every 3 minutes and shows an "Update now" box. Tested end to end against a local fake GitHub: detection, in-game update and reload, and a copy on an old branch name moving to the new main branch.

### Code map
- `src/sim/state.ts` state and army layers; `map.ts` generator; `field.ts` distance fields; `armies.ts` movement, recruiting and orders; `combat.ts` fighting and losses; `world.ts` territory, supply, digging in, nodes, outcome; `ai.ts` stand-in AI; `sim.ts` the tick; `hash.ts` state hash.
- `src/render/terrainImage.ts` pre-drawn terrain; `view.ts` heat image, dots, nodes, capitals, flags, minimap; `src/main.ts` loop, input, panels, toasts, end screen.

### Known problems and loose ends
- **Side bias in the mirror benchmark**: 50k v 50k on a symmetric map, side 0 lost 1,356 and side 1 lost 1,702 in 150 s. Likely cause: movement processes tiles top-left to bottom-right and updates shared occupancy as it goes, so one side gets first pick of free tiles. Fix idea: compute all moves from the previous tick's occupancy, then resolve over-full tiles by scaling incoming flow (order-free).
- Movement spreads columns out over long marches (a property of moving a share per tick). Armies arrive as a stream, not a block. Fine for reinforcements; a "march in column" mode that moves whole tiles could keep blocks tight if it feels too mushy.
- Streams follow the single best path, so reinforcement routes are one tile wide until they hit a crowd.
- The AI does not consider supply, flanks or fronts; it just grabs nodes and pushes when ahead.
- No balance work done (rule 12). AI v AI on seed 12345 snowballs slowly after ~20 min.
- Frame rate not measured on a real machine.

## Next session: ambitious plan
1. **Phase 2, unit kinds as layers.** Give `Army` one layer per kind (infantry, spears, archers, cavalry). Movement moves each kind with its own speed but keeps them together (kinds wait for the slowest at the flag). Combat per tile takes the mix: archers hit enemies up to 3 tiles away (sum over a disc, cheap with a blurred enemy field) and avoid the front rank; cavalry get a charge bonus on the first seconds of contact and take extra damage from spears. Recruit mix per army (a small panel with sliders). Data in game.json.
2. Fix the order-dependent movement bias (above), add a mirror test.
3. **Phase 3, morale and rout** right after, since it is what makes breakthroughs feel good: per-tile morale field per side; drops with local odds, flanking (enemy on more than one side of the 3 × 3) and being out of supply; routing density flows down the distance field to the capital and does not fight.
