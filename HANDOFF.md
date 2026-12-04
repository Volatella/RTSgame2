# Handoff

## Where things stand (Phase 4 done: living land, v0.4.0)

Phase 3 (goals, forts and towns, morale, readable screen) plus Phase 4: towns with people that grow from village to town to city, farms round towns, roads from traffic, fort levels. Every change is now merged by Claude straight away (user request); version numbers in package.json and CHANGELOG.md.

**The user's direction (2026-12-04): autonomy is the keyword.** Matches should feel like a world coming to life, not a StarCraft match; big armies should break up into many semi-autonomous bands that march in formation when needed and otherwise work on their own. PLAN.md has this as Phase 5, "Bands and a living world", with a design. Build that next.

### Measured (this container, no GPU)
- `npm test`: 8 tests pass (adds: a town in supply grows and farms; busy tiles become roads and routes follow them).
- AI v AI 15 min, seed 12345: by minute 15 each side has 5–6 towns (one city, one town, the rest villages), ~11,000 people, ~780 road tiles; 10.5 ms per tick with ~55,000 soldiers alive, worst 116 ms.
- Earlier numbers (Phase 3): bench 50k v 50k 8.4 ms per tick; browser 37–46 fps zoomed out at 4×.

### Launcher and updates
- `Play (Windows).bat` / `Play (Mac).command` -> `npm run play` (`scripts/play.mjs`). First run puts an "RTS 2D" button on the desktop that starts the launcher.
- `scripts/update.mjs` follows the repository's default branch on GitHub, whatever it is called (it asks `origin/HEAD`), switches to it and fast-forwards. Skips when there are local edits.
- While the game runs, a Vite plugin (`vite.config.ts`) answers `/__update`; `src/render/updateCheck.ts` asks every 3 minutes and shows an "Update now" box. Tested end to end against a local fake GitHub: detection, in-game update and reload, and a copy on an old branch name moving to the new main branch.

### Code map
- `src/sim/state.ts` state (armies, goals, structures, events); `map.ts` generator and regions; `field.ts` distance fields; `armies.ts` movement (cohesion, routers run home, morale carried), recruiting, commands; `combat.ts` fighting, arrows, charges, fort towers and cover; `morale.ts` morale and rout; `structures.ts` forts and towns; `world.ts` territory, supply (towns supply too), digging in, region shares, town income, outcome; `ai.ts` the generals; `sim.ts` the tick; `hash.ts` state hash.
- `src/render/view.ts` terrain, territory wash, heat, front glow, battles, regions, capitals, structures, goals, army badges, dots per type, effects, minimap; `src/main.ts` loop, tools bar, selection and hand-led orders, top bar, panel, messages, tips, end screen.

### Known problems and loose ends
- The player's generals and the enemy's are the same AI, so without goals a match is an even AI v AI; the player's goals are what tip it. Watch whether that feels like "my side" or like watching.
- Without goals the generals rarely build forts (an army must hold a spot for 60 s).
- Morale numbers are first guesses; routs might be too rare or too common in real play.
- A rout runs to the capital along the shortest path, even through a gap the enemy is pouring into.
- Sim cost went up (morale, structures): ~8–13 ms per tick. Still inside the 100 ms budget, but 4× speed in the browser now spends a lot of each frame on the sim.
- Frame rate not measured on a real machine.

## Next session: ambitious plan
1. **Phase 5, bands and a living world** (see PLAN.md "Bands"): many small bands per side, each choosing its own work (fight, build, settle, guard, patrol); formations for goals; watchtowers; roads paved between towns; villages anywhere good. Field cache shared by destination, budget of field builds per tick.
2. Then the commander AI (Phase 6) on top of bands: reserves, breakthroughs, pulling back breaking bands.
3. Performance: morale every 2 ticks; profile with `NODE_OPTIONS=--cpu-prof npm run headless -- --bench`.
