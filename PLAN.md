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

## Rules (as built, Phase 2)

### Map
- 256 × 256 tiles, generated from a seed. Point-symmetric (a half turn swaps the sides), so it is fair by construction; built from noise that is averaged with its own half-turned copy, so there is no seam.
- Terrain: plains, forest (slow, defends well), hills (slowish, attack and defence bonus), marsh (very slow, bad defence), mountains and water (impassable), fords (slow, terrible to defend). A river runs down the middle with 5 fords.
- Two capitals (left and right) and 6 mirrored pairs of named **resource regions** (12 in all): farmland 🌾, mines ⛏, timber 🌲, each a patch of ground ~9 tiles across shaped to suit (fields on open ground, timber in forest, mines on hills). Anything cut off by mountains gets a carved pass.

### Unit types (each is its own density layer)
| Type | Speed | Cost | HP | Notes |
| --- | --- | --- | --- | --- |
| ⚔ Swordsmen | 1.6 | 1 | 10 | All-round melee, good against archers |
| ↑ Spearmen | 1.5 | 1 | 10 | Weaker melee, 2.8× damage against cavalry |
| ➶ Archers | 1.6 | 1.3 | 7 | Weak melee; shoot every enemy within 4 tiles over the front line; hold back 3 tiles from enemies |
| ♞ Cavalry | 2.8 | 2.5 | 22 | Take 2 tile slots; charge bonus in the first 4 s of contact; 2.2× against archers, 0.4× against spears |
Damage against each type comes from a `vs` table in game.json.

### Armies and movement
- Each army has a flag and a **distance field** to it (Dijkstra over the tiles, slow ground costs more; rebuilt only when the flag moves, ~7 ms).
- Each tick a share of the soldiers of each type on each tile steps toward the flag (type speed × terrain speed). A tile holds at most **40** soldier slots of both sides together. Flow is shared among all downhill neighbours, weighted by how much closer each gets; if they are full, soldiers spill sideways, so a column held up at a front widens into a line.
- **Cohesion**: an army keeps its block. Soldiers far behind the army's median distance to the flag hurry (up to 1.9× pace), soldiers far ahead slow down (down to 0.35×), so a block marches as a block and types wait for each other.
- Order of processing alternates every tick (army order and tile order) so neither side gets first pick of free tiles.
- Near the flag (a radius that grows with the army's size) soldiers spread out evenly instead of piling up.
- Tiles holding enemies are never entered.
- **Attack** mode (right-click): soldiers next to enemies stop and fight. **March** mode (Shift+right-click): keep walking until most of the army has arrived, then switch to attack.
- Orders: new army (flag), move, recruit share (off / normal / priority), **recruit recipe** (weight of each type), split in half, **detach one type** as a new army, merge, send home (merge into the garrison).
- Several armies can be selected (box, Shift+click, Q for all). A group move spreads their flags side by side across the direction of travel.
- Each side has a **garrison** army at its capital that takes recruits when no army wants them. At most 10 armies per side.

### Recruiting and economy
- Recruit **points** per second = 14 base + 2.5 per 1,000 tiles of land joined to the capital + each held region's rate (farmland 4, mines 7, timber 3). Cap on soldiers alive = 20,000 + 1,500 per 1,000 tiles + region caps (farmland 5,000, mines 2,000, timber 2,000).
- A region pays by the share of its tiles a side holds as connected territory, so it is fought over as ground, not as a point. Timber also makes digging in faster.
- Each army's recipe decides which types its recruits are; a type costs its `cost` in points. Recruits appear round the capital and walk out, so reinforcement streams are visible and take time.

### Combat
- Soldiers on a tile fight enemies on the 3 × 3 tiles around it. Only **10** per tile fight at once (frontage), split by the tile's mix of types. Stacking deep makes an army last longer, not hit harder.
- Damage: each type's dps × its `vs` multiplier against each defending type, × attacker's ground; damage taken × defender's ground × digging in, divided by the type's hp.
- Archers add ranged damage spread over all enemies in range. Cavalry add charge damage during their first seconds of contact on a tile.
- **Digging in**: soldiers on their own land dig in over 60 s (up to 40% less damage taken; faster with timber); empty ground fills back in over 30 s.

### Territory and supply
- Every second: a tile belongs to the side with 1.5× the soldiers within 5 tiles; otherwise it keeps its owner. Land round a standing capital is always its own.
- A side's land joined to its capital is **connected**. Soldiers within 4 tiles of connected land are in supply; soldiers out of supply lose 2% a second. Regions pay only for connected tiles.

### Capitals
- Capitals have 15,000 hp. Enemy front ranks within 3 tiles damage them; towers shoot attackers within 7 tiles (40 dps); they heal slowly when left alone. A side loses when its capital falls.

### Stand-in AI
Every 3 s: keep 3 field armies (more as it grows, up to 6). **Defend**: enemy armies on its land or near its capital get the nearest armies until it has 1.25× their strength. **Push**: when 1.6× stronger or holding 65% of regions, its biggest free army marches on the enemy capital; when 2× stronger, every free army goes. **Regions**: other armies pick regions by value over distance, only where they have the odds, and keep their target until the odds turn (1.8×). Small armies with nothing to do merge into bigger ones. One army in three is a cavalry wing. Recruits go to defenders first, else its weakest army. It uses the same orders as the player.

### Kick-start
A match starts with the computer playing both sides, so armies march and fronts form at once. The player's side is handed over at their first order.

## Technical approach

- TypeScript, Vite, a plain 2D canvas. No game engine. Vitest for tests, tsx for headless scripts.
- `src/sim` runs headless in Node: fixed 10 ticks per second, seeded RNG, typed arrays. Same seed and orders give the same match (state hash check).
- Orders are commands queued by the UI and applied at the start of the next tick.
- Drawing: terrain pre-drawn once (4 px per tile, hill shading). Every tick a 256 × 256 "heat" image of both sides' soldiers is drawn smoothly scaled up, which is what you see zoomed out. Zoomed in, each tile also shows dots (up to one per soldier, fewer when many are on screen). Territory and earthworks are a second small image updated every second. Zoomed in, each type has its own dot shape, fighters lean toward the enemy, deaths flash and leave fading scars, and archer volleys are drawn as streaks.

## Build phases

| Phase | Adds | The player can now |
| --- | --- | --- |
| 1 (done) | Density armies, map, combat, territory, supply, nodes, capitals, stand-in AI, 2D view | Play a full match against the AI with 50,000+ soldiers on the map |
| 2 (done) | **Unit kinds as layers** (swords, spears, archers, cavalry), recruit recipes, resource regions instead of nodes, cohesive movement, multi-select and group moves, rewritten AI, combat effects | Build a combined-arms army and fight over regions |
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
