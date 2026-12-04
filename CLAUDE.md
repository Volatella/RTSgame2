Read PLAN.md before doing anything. Then read HANDOFF.md.

This is the 2D, mass-scale successor of the 3D RTSgame. Patterns (sim/render split, seeded RNG, fixed timestep, data files, launchers) come from there; the code here is new.

# How we work

1. Build one phase at a time, in order. When a phase is finished and pushed and nothing else is running, start the next one without waiting to be asked (user request, 2026-12-04; an hourly check-in also prompts this). New work goes on a development branch with a pull request into `main`. **Merge each change yourself** once it is pushed and `npm run typecheck` passes (user request, 2026-12-04): mark the pull request ready, merge it, and tell the user the new version number. The launcher then picks it up on the user's next start.
2. Keep the simulation separate from rendering. Everything under src/sim must run headless in Node, on a fixed timestep with a seeded random generator, and must not import anything from the renderer or the browser.
3. **Soldiers are density, not objects.** Armies are per-tile density layers. Do not add per-soldier simulation; new unit kinds are new layers, new rules are per-tile rules. The cost of a tick must not grow with the number of soldiers.
4. Keep every tunable number in `src/data/game.json`, not scattered through the code.
5. Use placeholder art only (flat colours, dots, simple icons) until I ask for an art pass.
6. Keep drawing cheap: the 2D canvas, one heat image per frame, dots only when zoomed in. Tell me the frame rate and ms per tick at the end of every phase.
7. At the end of each phase tell me the exact command to run the game and what to try.
8. If the plan is unclear, or two parts of it conflict, ask me before building around it.
9. If I change a design decision, update PLAN.md first, then the code.
10. Every iteration that goes into a pull request gets a new version number in `package.json` (`0.<phase>.<n>`: a new phase bumps the middle number, a smaller change bumps the last) and an entry at the top of `CHANGELOG.md`. The game shows the version in the top bar. Commit to git at the end of every phase. Keep HANDOFF.md up to date in the same commit: where things stand, known problems, and an ambitious plan for the next session.
11. Skip unnecessary checks: `npm run typecheck` before committing is enough unless a change clearly needs more (`npm test`, `npm run headless`).
12. No long balance or tuning runs unless I ask: give new features sensible starting numbers and let me play and balance.

The user is new to game development and has never used a game engine: give plain step-by-step instructions whenever they need to run or install something.
