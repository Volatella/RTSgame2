# Handoff

## Where things stand (Phase 3 done: goals, not micromanagement)

The user found Phase 2 hard to control and hard to read, and asked for "part RTS, part god simulator": units that act on their own, spread out, take positions, dig in and build towns and forts. PLAN.md was rewritten first (brief, pillars, "Goals and structures" section, phase table).

Built:
- **Generals run both sides.** The AI (`ai.ts`) now plays the player's side too. The player places **goal markers** (attack here, hold here) and **building sites** (fort, town); the generals send armies, choose recipes and shares, create and merge armies. Any army can still be taken over (select, right-click): it is **hand-led** (✋) until a minute after it arrives, or until "Let it act alone" (L).
- **Forts and towns** (`structures.ts`): built by soldiers standing at the site; forts cut damage taken nearby and shoot; towns add recruits, cap and supply; both hold their ground as territory; enemies with no defenders there wear them down. The generals start towns in regions they hold and forts where an army has held a spot for a minute.
- **Morale and rout** (`morale.ts`): per-tile morale that moves with the soldiers; outnumbered, flanked, losing or cut-off tiles break, stop fighting and run home, then rally and return.
- **Readable screen**: one badge per army at its centre (number, size; own armies also say what they are doing), a dashed arrow to where it is going, a glowing front line, ⚔ battle markers with a who-has-more bar, goal markers, forts and towns with build rings and hp bars, routers drawn pale, territory as a light wash with a line only where the two sides meet. Top bar: soldiers you v enemy as a bar, recruits per second (hover for where they come from), regions, towns and forts, capitals. Plain messages (click one to look there). Tips bar for new players. Tools bar at the bottom (keys 1–5). Side panel: armies and what they are doing, goals, building sites, regions; old controls (recipes, shares, split, merge, detach) are gone from the UI (the sim still has them).

### Measured (this container, no GPU)
- `npm test`: 6 tests pass (adds: a surrounded block breaks, an even frontal fight holds).
- `npm run headless -- --determinism`: PASS.
- `npm run headless -- --bench`: 50,000 v 50,000, **8.4 ms per tick** average (was 5.5 before morale), worst 68 ms.
- AI v AI 15 min, seed 12345: each side builds ~6 towns by minute 13, routs of a few hundred soldiers at a time along the front; 10.8 ms per tick with ~45,000 alive, worst 113 ms (one tick over budget). No forts built without player goals in that run (armies rarely hold a spot for a full minute).
- Browser (headless Chromium, software drawing, 4× speed): 37–46 fps zoomed out, ~21 fps zoomed into a battle; sim 10–13 ms per tick. At 1× speed the sim costs a quarter as much per second.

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
1. **Play-test feedback first**: ask the user how goals feel. Likely asks: a "stance" per goal (raid, siege, hold to the last), drawing a line to hold instead of a point, priorities between goals.
2. **Phase 4, living land**: towns grow (village → town → city) with population that feeds recruits; farms appear round towns; roads form on paths armies use a lot and make them faster; forts upgrade (palisade → stone → citadel). All per-tile layers, cheap.
3. Smarter generals: keep a reserve; send it at a breaking enemy sector; pull back an army that is about to break; use forts as anchors of a line.
4. Performance: morale update and region/town scans every tick could run every 2 ticks; profile with `NODE_OPTIONS=--cpu-prof npm run headless -- --bench`.
