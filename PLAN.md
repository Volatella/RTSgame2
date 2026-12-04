# RTS 2D: plan of action

Every number in this plan is a starting value for tuning, not a commitment. All of them live in `src/data/game.json`.

## Game brief

Part RTS, part god game, about **mass**: tens of thousands of soldiers pour out of two capitals, spread over the land, take positions, dig in, build forts and towns, and collide into fronts. **The player sets goals and the people carry them out**: mark where to attack, where to hold, where to build a fort or a town, and your generals share out the soldiers, choose the troop mix and keep reinforcements flowing. When you want to, grab any army and send it somewhere yourself (it carries on by itself once it gets there). Win by growing faster, holding better ground and breaking the enemy capital.

**Changed 2026-12-04, second time (user request): autonomy is the keyword.** Each match should feel like a world coming to life (cities, towns, roads, forts, towers and farms built out by the people themselves), not a StarCraft-style match. Armies are broken up into many smaller semi-autonomous bands that march in formation when asked but otherwise do useful work on their own. See "Bands (Phase 5, planned)".

**Changed 2026-12-04 (user request):** the player no longer manages armies, recruit shares and recipes by hand; armies act on their own, build structures and dig in; the screen must make it obvious which army is where, where the fighting is, what each army is doing and why you are winning or losing.

It is the successor of the 3D RTSgame (same pillars: mass over heroes, fronts emerge, territory is the economy, automation first with direct control always). The change is technical, and it shapes the design: **soldiers are not simulated one by one.**

### Why density fields

The 3D game simulated every soldier (targeting, separation, shoving), which capped battles at a few thousand. Here each army is a **density layer** on the tile grid: `layer[tile]` = how many of that army's soldiers stand there (a real number). Every rule is a per-tile rule, so the cost of a tick depends on the map size and the number of armies, **not on the number of soldiers**. Measured: 100,000 soldiers colliding cost 3.1 ms per tick; 10,000 cost 2.7 ms.

What that gives up: no individual soldiers to select, no per-soldier stats or veterancy. The army is the unit, and that is the point: the game is about where your masses go.

### Pillars

- **Mass over heroes.** Strength is numbers, ground and reinforcement rate.
- **Fronts emerge.** Armies cannot walk into enemy-held tiles. They stop and fight where they touch, so a front forms wherever two streams meet.
- **Territory is the economy.** Regions and towns pay only while joined to the capital through your territory.
- **Goals, not micromanagement.** The player places a few goal markers; armies (on both sides, run by the same generals) pick them up. Direct control is there but optional.
- **Readable at a glance.** Every army has a big badge (size, what it is doing, an arrow to where it is going); the front line glows; plain-language messages say what just happened.

## Goals and structures (Phase 3, as built)

### Goal markers (per side, at most 8)
- **⚔ Attack here**: generals send armies until they have the odds; the marker clears itself once the ground is yours.
- **🛡 Hold here**: armies go there, spread into a line, dig in, and build a fort if there is none.
- **🏰 Build fort / 🏠 Build town**: a building site; the nearest army goes to build it.
- Markers are removed with the ✖ tool. With no markers the generals play as before (defend, take regions, push the capital when ahead).

### Structures
- Built by soldiers standing within 3 tiles of the site: progress per second = min(workers, 100) / build cost. Fort ~40 s and town ~60 s with 100 workers.
- **Fort**: own soldiers within 4 tiles take 40% less damage; a tower shoots enemies within 6 tiles; holds its ground as territory.
- **Town**: +5 recruits per second and +3,000 army cap while joined to the capital; holds its ground as territory and counts as supplied land.
- Enemies within 3 tiles with none of the owner's soldiers there wear a structure down; at 0 it is destroyed.
- **Armies build on their own**: an army that has held a spot for a minute with no fort nearby starts one; an army holding a region with no town in it starts a town at its centre. At most 6 forts and 6 towns per side.

### Living land (Phase 4, as built)
- **Towns** have people. A finished village starts with 200; while in supply, people grow (1% a second, slowing near the room) toward the room its farms give (300 + 40 per farm). 1,000 people make it a town, 3,000 a city: bigger territory, farm radius and hp. Each town joined to the capital gives 2 recruits a second plus 4 per 1,000 people, and 2 army cap per person. A besieged town loses 2% of its people a second.
- **Farms**: a town farms the open plains round it, nearest first, 2 new fields a second, out to 3 / 5 / 7 tiles by level. A farm on land that is no longer its side's burns.
- **Roads**: every soldier step adds traffic to a tile (fading 0.1% a second). 3,000 makes a track (1.3× pace), 15,000 a road (1.7×). Roads never vanish; distance fields count them, so new routes follow them.
- **Fort levels**: soldiers staying at a finished fort keep working (6,000 then 10,000 worker-seconds): palisade → stone fort → citadel. Damage taken nearby 0.6 / 0.45 / 0.3, tower 15 / 30 / 50 dps at 6 / 7 / 8 tiles, 3,000 / 6,000 / 10,000 hp.

### Bands (Phase 5, planned)
- **Bands replace big armies.** A band is a small group (about 100–600 soldiers) with its own density layers and flag, like an army today but smaller and many more of them (up to 24 per side plus the garrison). New recruits gather into new bands at the capital and at towns.
- **Each band picks its own work** every few seconds from what the land around it needs, in priority order: answer a threat nearby, carry out a goal it was given, build (finish or strengthen a fort or tower, pave a road between two towns), settle (found a village on good open land that has none), guard a town or fort that has no one, patrol the border, else join the nearest formation. The band's badge says what it is doing.
- **Formations**: the generals group warbands for an attack or hold goal; each band takes a slot in a line across the direction of travel and the formation moves at its slowest band's pace. When the goal is done the bands drop out and go back to their own work.
- **Watchtowers**: a new small building (quick to build, shoots a little, holds the ground round it), raised by builders along the border, spaced out.
- **Roads by design**: builders pave the straight-ish route between two of their towns (or a town and the capital), on top of the roads that form from traffic.
- **Villages anywhere**: settlers found villages on open plains in or next to their land, spaced apart, not only in resource regions. Up to 12 towns per side.
- **Cost**: bands with the same destination share one distance field (a cache keyed by the target tile); at most a few new fields are built per tick and the rest wait their turn, so many bands do not mean many 7 ms Dijkstra runs at once. Memory per band is ~1.3 MB (4 type layers and a field over 256 × 256), so 24 per side is ~65 MB; bounding-box layers are the fix if that is too much.

### Morale and rout
- Each side has a morale value per tile (0–1) that moves with its soldiers. It drops when outnumbered, losing men, attacked from two or more sides, out of supply, or next to friends who are running; it recovers away from the enemy. Digging in halves the drop.
- Below 0.25 the tile **routs**: soldiers stop fighting, take 50% more damage and run for their capital at 1.4× pace, until morale is back to 0.6, when they return to their army.

### Autonomy and direct control
- Both sides are run by the generals (the AI). The player's goal markers are their orders.
- Select an army (click its badge) and right-click to send it yourself: it becomes **hand-led** (✋) and the generals leave it alone until a minute after it arrives. "Let it act alone" releases it at once.
- Advanced (off by default): turn the generals off for your side and command every army by hand as in Phase 2.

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

### The generals (AI)
Every 3 s: keep 3 field armies (more as it grows, up to 6). **Defend**: enemy armies on its land or near its capital get the nearest armies until it has 1.25× their strength. **Push**: when 1.6× stronger or holding 65% of regions, its biggest free army marches on the enemy capital; when 2× stronger, every free army goes. **Regions**: other armies pick regions by value over distance, only where they have the odds, and keep their target until the odds turn (1.8×). Small armies with nothing to do merge into bigger ones. One army in three is a cavalry wing. Recruits go to defenders first, else its weakest army. It uses the same orders as the player.

### Generals on both sides
Both sides are played by the generals from the first second, so armies march and fronts form at once. The player steers theirs with goal markers (see "Goals and structures").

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
| 3 (done) | **Goals not micromanagement**: goal markers, autonomous armies, forts and towns, morale and rout, readable army badges, front line, plain messages, simpler panel | Play by setting goals and watch the people carry them out |
| 4 (done) | **Living land**: towns grow (village → town → city) with people who bring recruits, farms round towns, roads on busy routes, fort levels (palisade → stone → citadel) | Watch your land fill in and grow |
| 5 | **Bands and a living world**: armies broken into many small semi-autonomous bands that pick their own work (fight, build, settle, garrison, patrol), join up in formations for goals and break off again; settlers found villages anywhere good; builders raise watchtowers on the border and pave roads between towns | Watch a world build itself out while you steer it |
| 6 | **Commander AI**: reads the front, finds weak sectors, masses for breakthroughs, encircles pockets, defends in depth; difficulty levels | Play a real match against a thinking opponent |
| 7 | **Factions** as data (human, orc, elf, undead archetypes from the 3D plan) | Pick a faction |
| 8 | **Seasons and weather**: frozen rivers, mud, fog of war and scouting | Cross a frozen river in winter |
| 9 | **Bigger maps** (512 × 512), map choice, menus, save and load, sound, art pass | Play it as a finished game |

## Working assumptions

| Question | Assumption for now |
| --- | --- |
| Players | Single player against the AI generals |
| Tile size | One tile is roughly a company's frontage; 40 soldiers fill a tile |
| Fog of war | None yet (Phase 7) |
| Per-soldier identity | None: armies are the unit |
| Map size | 256 × 256 |
