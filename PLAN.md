# RTS 2D: plan of action

Every number in this plan is a starting value for tuning, not a commitment. All of them live in `src/data/game.json`.

## Game brief

A single-player RTS about **mass**: tens of thousands of soldiers pour out of two capitals, collide into fronts, dig in and grind. The player commands **armies**, not soldiers, and wins by out-producing, out-flanking and cutting off the enemy, then breaking its capital.

It is the successor of the 3D RTSgame (same pillars: mass over heroes, fronts emerge, territory is the economy, automation first with direct control always). The change is technical, and it shapes the design: **soldiers are not simulated one by one.**

### Why density fields

The 3D game simulated every soldier (targeting, separation, shoving), which capped battles at a few thousand. Here each army is a **density layer** on the tile grid: `layer[tile]` = how many of that army's soldiers stand there (a real number). Every rule is a per-tile rule, so the cost of a tick depends on the map size and the number of armies, **not on the number of soldiers**. Measured: 100,000 soldiers colliding cost 3.1 ms per tick; 10,000 cost 2.7 ms.

What that gives up: no individual soldiers to select, no per-soldier stats or veterancy. The army is the unit, and that is the point: the game is about where your masses go.

### Pillars

- **Mass over heroes.** Strength is numbers, ground and reinforcement rate.
- **Fronts emerge.** Armies cannot walk into enemy-held tiles. They stop and fight where they touch, so a front forms wherever two streams meet.
- **Territory is the economy.** Nodes pay only while joined to the capital through your territory.
- **Armies as the unit of command.** Few, big, readable decisions: where each army goes, which armies get recruits, when to split, merge or pull back.

## Rules (as built, Phase 1)

### Map
- 256 × 256 tiles, generated from a seed. Point-symmetric (a half turn swaps the sides), so it is fair by construction; built from noise that is averaged with its own half-turned copy, so there is no seam.
- Terrain: plains, forest (slow, defends well), hills (slowish, attack and defence bonus), marsh (very slow, bad defence), mountains and water (impassable), fords (slow, terrible to defend). A river runs down the middle with 5 fords.
- Two capitals (left and right) and 6 mirrored pairs of resource nodes, one safe pair near the capitals. Anything cut off by mountains gets a carved pass.

### Armies and movement
- Each army has a flag and a **distance field** to it (Dijkstra over the tiles, slow ground costs more; rebuilt only when the flag moves, ~7 ms).
- Each tick a share of the soldiers on each tile (speed 1.6 tiles/s × terrain speed) steps to the neighbouring tile closest to the flag. A tile holds at most **40** soldiers of both sides together. If the best tile is full, the next best is tried, then the soldiers spill sideways onto emptier tiles, so a column held up at a front widens into a line.
- Near the flag (a radius that grows with the army's size) soldiers spread out evenly instead of piling up.
- Tiles holding enemies are never entered.
- **Attack** mode (right-click): soldiers next to enemies stop and fight. **March** mode (Shift+right-click): keep walking until most of the army has arrived, then switch to attack.
- Orders: new army (flag), move, recruit share (off / normal / priority), split in half (where they stand), merge into another army (where they stand: they then walk to its flag), send home (merge into the garrison).
- Each side has a **garrison** army at its capital that takes recruits when no army wants them. At most 10 armies per side.

### Recruiting
- Recruits appear round the capital continuously: 14/s, +5/s per supplied node, up to a cap of 30,000 alive, +6,000 per supplied node. They join armies by share and walk out to them, so reinforcement streams are visible on the map and take time.

### Combat
- Soldiers on a tile fight enemies on the 3 × 3 tiles around it. Only **10** per tile fight at once (frontage), so stacking deep makes an army last longer, not hit harder. Fights stay linear along the front instead of snowballing.
- Damage: 1 hp/s per fighting soldier, soldiers have 10 hp. Damage dealt × the attacker's ground (hills 1.15, fords 0.8...), damage taken × the defender's ground (forest 0.7, hills 0.8, fords 1.3...) × digging in.
- **Digging in**: soldiers on their own land dig in over 60 s (up to 40% less damage taken); empty ground fills back in over 30 s.

### Territory and supply
- Every second: a tile belongs to the side with 1.5× the soldiers within 5 tiles; otherwise it keeps its owner. Land round a standing capital is always its own.
- A side's land joined to its capital is **connected**. Soldiers within 4 tiles of connected land are in supply; soldiers out of supply lose 2% a second. A node pays only while connected.

### Nodes and capitals
- A node is taken by 10+ soldiers within 2 tiles, no enemies, for 20 s.
- Capitals have 15,000 hp. Enemy front ranks within 3 tiles damage them; towers shoot attackers within 7 tiles (40 dps); they heal slowly when left alone. A side loses when its capital falls.

### Stand-in AI
Every 3 s: keep 3 field armies; send the biggest home if 150+ enemies are near the capital; march on the enemy capital when holding 60% of nodes or 1.8× the soldiers; otherwise send each army at the nearest node it does not hold, when it has 1.3× the enemies there (at least 300). Recruits go first to its weakest army. It uses the same orders as the player.

### Kick-start
A match starts with the computer playing both sides, so armies march and fronts form at once. The player's side is handed over at their first order.

## Technical approach

- TypeScript, Vite, a plain 2D canvas. No game engine. Vitest for tests, tsx for headless scripts.
- `src/sim` runs headless in Node: fixed 10 ticks per second, seeded RNG, typed arrays. Same seed and orders give the same match (state hash check).
- Orders are commands queued by the UI and applied at the start of the next tick.
- Drawing: terrain pre-drawn once (4 px per tile, hill shading). Every tick a 256 × 256 "heat" image of both sides' soldiers is drawn smoothly scaled up, which is what you see zoomed out. Zoomed in, each tile also shows dots (up to one per soldier, fewer when many are on screen). Territory and earthworks are a second small image updated every second.

## Build phases

| Phase | Adds | The player can now |
| --- | --- | --- |
| 1 (done) | Density armies, map, combat, territory, supply, nodes, capitals, stand-in AI, 2D view | Play a full match against the AI with 50,000+ soldiers on the map |
| 2 | **Unit kinds as layers**: archers (fire 3 tiles, weak in melee), cavalry (fast, charge bonus, weak to spears), spearmen. An army is a mix; each kind is its own layer moving with the army. | Build a combined-arms army |
| 3 | **Morale and rout**: tiles that are outnumbered, flanked or cut off break and flow back toward supply instead of dying in place; routing soldiers spread panic | Break a line and watch it collapse |
| 4 | **Fieldworks and towers** built by armies that hold a line (tiers over time, from the 3D game), **roads** forming on busy routes | Turn a front into a fortress line |
| 5 | **Commander AI**: reads the front, finds weak sectors, masses for breakthroughs, encircles pockets, defends in depth; difficulty levels | Play a real match against a thinking opponent |
| 6 | **Factions** as data (human, orc, elf, undead archetypes from the 3D plan) | Pick a faction |
| 7 | **Seasons and weather**: frozen rivers, mud, fog of war and scouting | Cross a frozen river in winter |
| 8 | **Bigger maps** (512 × 512), map choice, menus, save and load, sound, art pass | Play it as a finished game |

## Working assumptions

| Question | Assumption for now |
| --- | --- |
| Players | Single player against the stand-in AI |
| Tile size | One tile is roughly a company's frontage; 40 soldiers fill a tile |
| Fog of war | None yet (Phase 7) |
| Per-soldier identity | None: armies are the unit |
| Map size | 256 × 256 |
