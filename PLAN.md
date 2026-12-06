# RTS 2D: plan of action

Every number in this plan is a starting value for tuning, not a commitment. All of them live in `src/data/game.json`.

## The point (user, 2026-12-05)

**The game should always give the feeling that these are civilizations growing and expanding naturally, and that they butt heads in their expansions. That is the point.** Every feature is judged by this: growth comes from people (footfall, trade, hamlets), borders come from growth, and wars come from borders meeting.

## Game brief

Part RTS, part god game, about **mass**: tens of thousands of soldiers pour out of two capitals, spread over the land, take positions, dig in, build forts and towns, and collide into fronts. **The player sets goals and the people carry them out**: mark where to attack, where to hold, where to build a fort or a town, and your generals share out the soldiers, choose the troop mix and keep reinforcements flowing. When you want to, grab any army and send it somewhere yourself (it carries on by itself once it gets there). Win by growing faster, holding better ground and breaking the enemy capital.

**Changed 2026-12-04, third time (user requests): a kingdom, not a match.** It is a simulation of a kingdom being built and growing, with borders defended and pushed. Time runs in years and seasons. There is no "victory" screen when a capital falls: the court moves to the kingdom's biggest town and life goes on; a kingdom falls only when it has no towns left, and the world keeps running after that. The generals push the border (take the enemy's nearest towers, forts and towns where they are strong) instead of rushing the enemy capital. **Civilians**: towns send out many workers, unarmed bands that do the building (villages, towers, roads, forts) and flee from enemies; soldiers fight, guard and push. **Rebellion** (an option, on by default): big towns may rebel and become free towns that either kingdom can take.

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

### Bands, civilians and the kingdom (Phase 5, as built)
- **Bands replace big armies.** A band is a small group (100–900) with its own layers and flag. Soldier bands: 4 + 1 per 1,000 soldiers, up to 20 per side; recruits go to the smallest bands first, and a band over 900 splits.
- **Workers** are a fifth unit type that does not fight (hp 5, almost no damage). Worker bands (up to 10 per side) form at the capital and at towns: each town in supply sends out 1 worker a second per 1,000 people (the capital 2 a second), up to 1 worker per 10 people in the kingdom (at least 300). Workers build three times as fast as soldiers. They flee to the nearest town or the capital when enemies come within 10 tiles.
- **Who does what.** The generals use soldier bands for threats, goals (in formation), pushing the border and regions; soldier bands with nothing to do drive off raiders, strengthen forts and guard towns. Worker bands pick their own work: finish a building site, found a village on good open land (own supplied plains, 16 tiles from other buildings), raise a watchtower on the edge of the land (16 tiles apart, up to 10), pave the road between a town and its nearest neighbour (they leave 12× the traffic). Soldier bands build only if there are no workers.
- **Watchtowers**: 1,500 worker-seconds, 1,500 hp, shoot 8 dps at 5 tiles, hold 2 tiles of ground.
- **Pushing the border** (instead of rushing the capital): when the generals are stronger (1.6× soldiers or 65% of regions), they pick the enemy building nearest their own land (tower, fort, town; the capital only if it is the nearest) and send a formation to take it. Up to 12 towns per side.
- **Rebellion** (option, on by default; `?rebels=off` or Settings): every 30 s each town with 1,000+ people may rebel. Chance 4% × people/3,000 × (1 + distance from the capital/100), ×0.3 if 50+ of its soldiers are near, ×3 if cut off from the capital. A rebel town becomes free: it pays no one, its land is no one's, and its militia shoots soldiers of both sides within 5 tiles (10 dps per 1,000 people). Soldiers standing at it wear it down; at 0 hp it is taken by whoever has more soldiers there (it keeps 70% of its people). The generals send a formation to retake their own rebel towns.
- **The court moves**: when a capital falls, the kingdom's biggest town becomes the new capital (the town is replaced by the capital, garrison and all); a kingdom with no towns left falls, and the world runs on.
- **Years**: 1 year = 4 minutes (spring, summer, autumn, winter of 1 minute each), shown in the top bar. No other effect yet (seasons are Phase 8).
- **Border forts**: worker bands also raise forts on the edge of the land facing the enemy, one for every two towns (15 tiles apart).
- **Place names**: a town or fort that has stood for a minute gets a name (Ashford, Kelhold...), shown on the map.
- **Ceiling**: at most 40,000 soldiers per side (`spawn.maxSoldiers`), so a big kingdom does not slow the game down; each town person adds 1 to the cap.
- **Cost**: bands going to the same tile share one distance field (cache of 64, reused for 60 s).

### Direction, 2026-12-04 late: towns grow from people (0.6.9, built: soldiers count 5% toward footfall; hamlets need 2,500 footfall in an 8 × 8 cell, 1,500 for the first; about 8 v 3 hamlets by minute 12 on seed 12345)

User: "instead of 'let's build a village here', structures are formed naturally from civilians going around doing stuff and trading, and from vectors of civilians a town will form; towns/structures that are useless get abandoned over time. Abandoned structures could be a good place for evil mobs to spawn." So (replaces the generals founding villages and towns going up in held provinces):
- **Footfall.** Every tile remembers how much civilian traffic passes or stays (worker-seconds, fading with a half-life of a few minutes).
- **Hamlets form by themselves.** Every few seconds, where footfall on a side's land piles up (per 8 × 8 cell, over a threshold) and no town is within the settling distance, a hamlet (a finished town of ~60 people) appears on the busiest tile. The first one, near the settlers' camp, needs much less: it founds the kingdom.
- **Trade.** Civilians with nothing to build walk between their side's towns (picked by size), so the ways between towns get busy, wear into roads and grow hamlets.
- **Abandonment.** Useless places are left: a town that has dwindled under ~40 people, a watchtower with no foreign land within reach for a few minutes, a fort with no own soldiers at it and no enemy land near. They become abandoned ruins (which last longer than battle ruins).
- **Evil in abandoned places.** Now and then the undead rise from an abandoned ruin nobody lives near: a wild band (slow, weak, many) that goes after the nearest people; those they kill join them. They never take towns.

## Phase 7 (built, 0.7.0): three kingdoms and shifting alliances

User (2026-12-04): "let's have it be a three way between three factions, with temporary alliances if one faction grows way too strong", and "make things more dynamic". Three kingdoms on a map with three-way symmetry (start spots 120° apart round the middle). Each pair is at war or allied; when one kingdom grows far stronger than the others (start: soldiers plus land more than 1.6× either other), the two weaker ones ally against it until the balance comes back (below 1.2×), then the alliance lapses. Allies do not fight each other, can pass through each other's land, and their generals pick fronts against the strong one. This touches everything that assumes two sides (layers per side, `1 - side`, the mirrored map, the hash, the view): a phase of its own, after 0.6.9.

Built in 0.7.0: Redmarch (red), Bluevale (blue) and Duskmoor (purple) on a round island with three-way symmetry, three rivers running out from the middle between them. `s.war[a][b]` says who fights whom; a per-tile "foe" layer (all soldiers at war with a side) drives combat, morale, movement and the generals. Alliance: power = soldiers + land × 2; it forms when the strongest has 1.6× either other (checked every 10 s from minute 4), and lapses after at least 3 minutes once it is under 1.15× the stronger ally, or after 15 minutes. A kingdom with no town and no soldiers falls; its places go free. Generals attack the alliance's target, else the weakest kingdom they are at war with.

## Phase 8: a living kingdom (user requests, 2026-12-05; 0.8.0 built items 1–6 in a first form)

"This should feel like a god game, kingdom simulator, war simulator map game." In build order:
1. **Busy civilians**: workers do visible jobs: they lay out farms (fields drawn round towns), fell wood, quarry, carry goods along roads, and build inns, mills and markets in towns. (User: "make civilians more active, have them do tasks, build farms and such"; "inns should exist too".) Buildings inside towns are town upgrades (a small set: farmstead, mill, inn, market, smithy), each a cheap per-town flag with a small effect (inns: travellers heal and move faster along roads; mills: more food; market: more trade).
2. **Militias defend their towns**: a town raises militia from its people when hostiles come near (a small layer per side, drawn as pale dots), which fights only near the town and goes home after. (User: "have militias form to defend their towns".)
3. **Interior threats are dealt with**: bandits, undead and rebels inside a kingdom's land get a band sent after them first, ahead of border work. (User: "interior threats should be dealt with".)
4. **Roads more visible**: tracks, roads and paved roads drawn as clear lines, joined between neighbours, brighter with level.
5. **Wider fronts**: where many soldiers pile up behind a front line, they spread sideways along it, so a big army makes a long front rather than a deep clump. (User: "if there are a lot of units clumped up behind a frontline, they should spread out longer to have a bigger frontline".)
6. **More responsive**: orders and changes show quickly (generals think more often, bands react within a second, the view eases less). (User: "make the simulation feel more responsive".)

Built in 0.8.0: town buildings (farmstead 🌾, inn 🍺, mill ⚙, market ⚖, smithy ⚔, built in order as a town grows by visiting workers and townsfolk, each a small multiplier on room, growth, income or recruit cap); town militias (a number per town, raised from its people when 5+ hostiles are within 5 tiles, fighting everything in reach, going home after); interior threats met first (weight ×3 inside our land; wild groups from 15); roads drawn as joined lines; soldiers held up behind a front spread up to 2.5 tiles of distance sideways; generals think every 2 s (was 3). Map (user: "don't have the map perfectly even", "make any point of the river crossable"): each corner of the island is 35% its own noise; rivers are wadeable everywhere (speed 0.25, bad ground to fight on), fords are faster. Soldier ceiling 10,000 per kingdom (three kingdoms cost more).

Still to come in Phase 8 (0.8.1 onward):
7. **Wardens, not armies, hunt the wild** (user: "instead of having armies run back to fight bandits and undead, have more specialized units go after them"). Each kingdom keeps a few small warden bands (fast, strong against the wild: 3× damage to bandits and undead) that answer wild threats; field armies stay at the fronts.
8. **War corrupts the land** (user: "allow war to corrupt the land over time"). Deaths leave blight per tile that spreads a little and fades very slowly; blighted land grows no farms, slows towns, darkens on the map, and where it is deep the dead rise.

Built in 0.8.1 (user, 2026-12-05: "make battles feel more like real warfare with flanking"): **flanking**. A tile with foes on more than one of its four sides takes 35% more damage per extra side (surrounded: about twice as much), on top of the morale drop already there. At each front the generals work out the enemy line (from our soldiers toward theirs; the line runs across that) and its two ends; 40% of the bands sent there go round the end with fewer enemies, a few tiles past it and a little behind, then fall on the line ("Turning their flank", shown as a sweeping arrow in the kingdom's colour). Where a kingdom already holds its own at a front with 150+ enemies, one spare band goes round. Flankers keep going until they arrive unless attacked on the way.

Built in 0.8.2: items 7–8. **Wardens**: each founded kingdom keeps 2 warden bands (up to 300 each, mostly riders and archers, `Army.warden`, badge 🏹) that hunt bandits and the dead (their blows on wild fighters count 3×) and patrol between towns otherwise; field armies are only sent after a wild group bigger than 1.5× all the wardens. **Blight** (`src/sim/blight.ts`, `s.blight`): each death adds 0.05 to its tile; every 10 s blight spreads 2% to the four tiles round it and fades (half-life about 23 minutes); above 0.3 farms wither and none are planted; it slows a town's growth; it darkens the map grey-purple; where it tops 0.8 the dead may rise (60 per unit, at most 150), spending most of the blight there. This replaces "Battlefields raise the dead" (A wilder world, 3).

Built in 0.8.4 (user, 2026-12-05: "It should take a lot longer to build a capital. Units should spread out and make towns which trade and grow resources and only when one becomes rich should it become a city and then a capital"; "troops must replenish from a town, so extending your lines far past your borders should make it hard to regain troops"). This replaces 0.6.7's "the first finished town becomes the capital":
- **Late capitals**: a kingdom stays a settlers' camp until one of its towns is rich (2,000 people and a market); that town becomes the capital. On seed 12345 this is about minute 7–8 (was 1–3).
- **Settlers spread out**: idle worker bands often go to open, fertile land 12–30 tiles from the kingdom's places and stay there 40 s (70% of the time before founding, 30% after); their footfall grows hamlets, which trade and grow.
- **Replenishment from towns**: recruits join a band where it stands only within 15 tiles (travel) of the capital or a town; from 15 to 60 a falling share does, halved beyond the border, none out of supply; the rest set out from the nearest town and march to the band.

## Phase 9: the war game (started 0.9.0)

Built in 0.9.0:
- **Supply lines**: supply is measured as travel distance along roads from the capital, towns and finished forts (forts act as depots: recruits march out of them and the wounded heal there). Beyond 20 tiles soldiers hit softer, down to 40% less at 70.
- **Raids**: generals send one cavalry-heavy band at a time (every 90 s at most) to an enemy town within 140 tiles that is guarded by fewer soldiers than the band; it burns the fields there (any foe soldiers standing on a farm burn it, adding a little blight) and rides home after 45 s or when it meets 1.5× its number. Both sides are told.
- **Fixes the user found** ("units stuck in capital"; "when units break and flee they don't return and are constantly trying to go into town"): runners no longer panic each other and are not drained by lack of supply, so they recover once away from the enemy (0.12 a second) and rally at once within 6 tiles of the capital; at the soldier ceiling no new bands are made and bands too small to work alone join the nearest proper band instead of waiting at home forever; at most 2 bands per kingdom go round a flank at once, and flankers that arrive and find no one are released.
- **Look** (user: "keep the visual style cohesive", "roads look weird"): roads are one thin line through the middle of the road, widths in tiles; town buildings are small flat letter tags (F farmstead, I inn, M mill, $ market, S smithy) instead of emoji some fonts can't draw; labels never draw on top of each other (later ones are skipped).

Built in 0.9.1 (user: "make sieges a big deal"; plus "nerf the number of recruits", "units should die faster so lines move more", "attrition should be more of a thing", "give things that help the underdog"):
- **Walls**: towns, forts and founded capitals take only a share of plain soldiers' damage (towns 50/20/10% by level, forts 25/12/6%, capitals 10%), 70% once breached.
- **Sieges** (siege.ts): 120+ foes within 6 tiles who outnumber the defenders 2:1 start a siege; it is lifted below 50. Besiegers build engines (one per 80 soldiers, up to 3–10 by place, one every 20 s) that batter the walls (18 hp/s each) and kill 1.5 people a second each. A place ringed round (60% of its ring held) or out of supply eats its food (150 s town, 120 fort, 300 capital); then it starves (1% of its people a second, 0.4% of its walls). Under half its walls it is breached. A town that falls to a siege is taken 80% of the time. Messages for begin, starving, breached, relief, lifted, fallen after N days (5 s a day).
- **Generals** keep their bands within 12 tiles of their own sieges ("Besieging X") and send 1.3× the besiegers to relieve their own besieged places ("Relieving the siege of X").
- **Map**: a dashed ring in the besiegers' colour, tents, engines lobbing stones, a banner (SIEGE / STARVING / BREACHED, day N) with wall and food bars.
- **Fewer recruits** (all recruit income × 0.5), **deadlier fighting** (unit damage × 1.5), **attrition** (beyond 20 tiles from a depot soldiers waste away, up to 0.6% a second at 70), **the underdog** (a kingdom with less land than the average recruits up to twice as fast and takes up to 30% less damage on its own land).

## Phase 10: free flow (user decision 2026-12-05: "No bands at all"; "Dots at every zoom")

This replaces bands, flags and badges (Phases 2–9) and the settlers' camp.
- **Two crowds per kingdom.** All of a kingdom's soldiers are one free-flowing crowd: one density layer per unit type, as before, but with no bands. All its civilians are a second crowd. There are no flags, no band labels, no splitting or merging. The `Army` record survives in the code only as the container of a crowd's layers.
- **Needs, not orders.** Every couple of seconds each kingdom lists what needs people, each with a place, a number wanted and a priority:
  - soldiers: the player's attack and defend markers; its own places under siege (relief); enemies on its land and wild bands near its towns; its own sieges (hold); fronts where it is outnumbered; when stronger, the nearest enemy town, fort or capital; guarding its towns (the lowest);
  - civilians: building sites; towns that need their next building; good empty land to settle; their towns (home).
- **How the crowd moves.** Each crowd walks down one field to all its needs at once. A need's place counts as further away the lower its priority and the more of its want is already met. So the crowd spreads itself: the nearest unmet need fills first, and a need that has enough stops pulling more. Round each need is a patch sized to the number wanted; soldiers who reach their need's patch stop there and spread out over it. Each unit type walks at its own speed (cavalry get there first). Engaged soldiers stand and fight, routers run home, as before.
- **Recruits** appear at the kingdom's towns (more at bigger ones) and at the capital, and walk out to where they are needed. Civilians come from towns too.
- **No capital at the start.** A kingdom starts as a crowd of civilians and a few soldiers at its landing place, with nothing built there. Its first village goes up on good land nearby, and the capital is the first town to grow rich (2,000 people and a market), as before. Until then there is no capital to attack or defend.
- **Dots at every zoom.** Zoomed in, a dot for every soldier and civilian. Zoomed out, a fair sample of them, so you always see figures moving and dying instead of a heat map.
- Wardens, the garrison, raids and flanking bands go away with bands. Raids and flanks come back as needs only cavalry answer (a cavalry field). Riders (0.10.82–83): a quarter wait at the capital. A raid is a party of 40% of the riders near the capital that splits off as its own band (marching as a block) to a town it can reach without crossing a front, burns its fields and carries off people (some reach its capital and settle there) for 45 s, and rides home to rejoin the riders, turning back if it meets 1.5× its number (once a raid, it first tries a weaker enemy town within 40 tiles). Cavalry take 15% of supply losses (they live off the land). Artillery comes later in Phase 10 as its own unit type.

Built in 0.10.8: a town taken, or a town or fort destroyed, shakes the loser's morale round it and lifts the winner's.

Built in 0.10.5: building sites show their work (poles, materials, a crane), and fields change colour with the seasons.

Built in 0.10.4 (more line-shifting, a visibly developing world): seasons change marching speed, attrition and recruiting (winter is hard on armies far from home, autumn brings recruits), and towns fell the forest round them into open land. Since 0.10.44 rivers and fords also freeze in winter (quicker to cross, no defence bonus).

Built in 0.10.3 (user: "better visuals for towns", "total death counter"): cavalry form a third crowd per kingdom, the riders, with needs of their own: invaders, raids on rich weakly guarded towns, and the ends of fronts. Civilians avoid jobs near enemy soldiers. Towns are drawn with houses, streets, walls by level and a distinct look per building; zoomed out, they're house clusters. The top bar counts everyone fallen.

Built in 0.10.1 (user: "have battle artillery", "battle artillery should start having aoe", "make death more visual"):
- Artillery is unit type 6 (index 5, after workers): speed 0.9, size 2, cost 4, hp 14, range 8.
  - Each crew fires at the most crowded enemy tile within range. Every enemy within 1 tile of it takes 0.8 ÷ 40 damage a second for each crew firing, so the blast scales with how crowded the target is.
  - Crews hold like archers once enemies are close.
  - Generals add 1 artillery to the recipe once founded.
- View: shells on a high arc with a burst of fire and smoke; fallen soldiers leave bodies that fade over 30 s.

Built in 0.10.2 (user: "let roads be diagonal"; "people keep flickering in and out of existence", "the tooltip for hovering over land never goes away", "death is TOO visualized"):
- Roads: in the drawing, a road tile whose only two neighbours sit beside it and above or below it (a stair step) is dropped, so staircases draw as diagonals.
- More roads:
  - civilians make 4× traffic;
  - tracks form at 1,500 traffic and roads at 7,000;
  - civilians get a "haul" need (15% of them, priority 30) at the biggest town once there are two towns or more.
- Dots: the zoomed-out sample size is rounded to a power of two.
- Tooltip: shows after the mouse rests 0.8 s and hides after 4 s or on any move.
- Deaths: at most 2 flashes per tile per tick; 30% of them leave a faint body for 10 s; scars are brown and fainter, and fade faster.

## Overnight roadmap (user, 2026-12-05 night: "keep developing this game autonomously ... so I can see something impressive when I wake up")

In this order, one merged version each, all within the rules (headless seeded sim, density not objects, numbers in game.json, placeholder art):
1. **Reserves.** (done, v0.10.13) Each kingdom holds part of its soldiers back behind its fronts. Where its line breaks (its soldiers routing) or the foe breaks through, the reserve rushes there.
2. **The chronicle.** (done, v0.10.14) The realm's history:
   - a dated list of the big moments (towns founded and taken, sieges, battles, alliances, winters, defections);
   - charts of each kingdom's soldiers, people, land and losses over time, in a panel you can open, and on the end screen.
3. **Living sky.** (done, v0.10.15) Day and night (a soft light cycle, town lights at night), rain and snow by season, drifting cloud shadows. View only. Since 0.10.97 the weather is in the sim too (src/sim/weather.ts, the same clock-driven rain and snow): foul weather slows marching and dulls arrows and catapults, alike for every kingdom, and a downpour floods rivers and fords (0.10.98: bridges matter); morning fog halves missile range at its thickest (0.10.100); everyone marches slower at night (0.10.102); the generals break through more readily in fog and less in floods (0.10.107); campfires at night since 0.10.96.
4. **Beasts of the wild.** (done, v0.10.16) Monsters in the deep wild (forests, mountains), as a new wild layer. They raid nearby towns and give way to soldiers.
5. **Champions.** (done, v0.10.17) Rare named heroes rise in great battles. Each is a single marker (not a soldier object) that lifts the morale of the soldiers round it, has a story in the chronicle, and can fall.
6. **Save and load** (done, v0.10.18) to the browser (one slot plus autosave).
7. **Sound.** (done, v0.10.19) Synthesised placeholder sounds (battle clash, horns at sieges, bells for new towns), with a mute button.

## Difficulty (Phase 7 'difficulty levels'; autonomous overnight work, 0.10.112)

Settings > Difficulty: Easy, Normal or Hard. A level sets the strength of every kingdom but the player's: their recruiting and their soldier cap are multiplied by it (Easy 0.75, Normal 1, Hard 1.3; `difficulty.levels` in game.json). It can be changed mid-game, is remembered for the next game, and can be set with `?difficulty=hard`. Normal is the game as balanced; the AI does not think any better on Hard, it just has more soldiers.

## Rulers (autonomous overnight work, 0.10.49)

Each kingdom has a named ruler (King or Queen) with a temperament that leans its generals one way. A ruler reigns for a few years, then dies, and an heir takes the throne (with a regnal number when a name comes back). The story goes in the chronicle, and the ruler shows in the side panel. Temperaments:
- **Bold**: attacks at lower odds, marches on cities sooner, keeps fewer guards at home.
- **Cautious**: attacks only at better odds, keeps more guards and a bigger reserve.
- **Builder**: sends more soldiers to take provinces, and fewer on the long march.
- **Just**: the generals as they are.

The multipliers live in game.json. A narrative and flavour feature, not a new punishing mechanic.

## Varied maps (user request 2026-12-05: "make maps more varied"; built 0.10.12)

- Each map is one of several landscapes:
  - **Green Isle**: the old map.
  - **Highlands**: many mountains and hills, narrow passes.
  - **Deep Forest**: forest and marsh everywhere.
  - **Lakelands**: inland lakes, wide winding rivers.
  - **Ragged Shores**: a coast full of bays and headlands.
  - **Open Steppe**: wide grassland, few woods.
- The landscape follows from the seed, or is chosen with `?map=<id>` in the address.
- Each landscape keeps the three-way fairness: the same land seen from each start, with the usual share of asymmetry.
- Within a landscape, the noise scale varies by seed, so two Highlands maps differ in grain as well as shape.
- The landscape's name is shown in the settings and announced at the start.
- All the numbers are in `mapKinds` in game.json.

## Direction, 2026-12-05 night (user requests, to plan next)
- "I kinda don't like how everything is built around these formations. Redesign all of it to be more free flowing", "particularly civilians"; "instead of 'settlers' as a class, have it all just be civilians whom are doing all the building"; "stop building the capital directly on spawn".
- "I want to see each unit". "let roads be diagonal". "have battle artillery", "battle artillery should start having aoe". "make death more visual". "visualize the progression and development of the world more, instead of just having static icons". "add more things that can shift lines".

Still to build in Phase 9: formations with their own will (each band picks its own way to attack, hold or withdraw within its orders), fronts that bend (salients, breakthroughs, reserves held back; reserves 0.10.x and breakthroughs 0.10.54 are in: where the generals far outnumber the enemy at a stretch of front, half the soldiers there push on past it toward the enemy's nearest place; flanking marches by foot soldiers 0.10.63), then transport to the fronts over time (roads, bridges), de jure and de facto borders.

Then, after Phase 9 (user, 2026-12-05): formations as autonomous abstract units ("make each formation have its own autonomy"); more interesting fronts (lines that bend, salients, flanks, breakthroughs, not "two groups of squares bouncing"); a more realistic and fleshed-out war (supply, siege, reserves); transport to the fronts improving over time (Direction 7); de jure and de facto borders.

## Later: de jure and de facto borders

User (2026-12-04): "over time towns/factions should develop de jure and de facto borders." A kingdom's claim (de jure: land long held, provinces named by its towns, old borders) and its hold (de facto: what its soldiers and people control now) drift apart over time. Lost claims become reasons to fight (generals want them back, people there may rise); claims harden the longer land is held.

Built in 0.10.10 (first form):
- Per-tile claims grow while a kingdom holds the land and fade slowly after it is lost.
- Lost land is striped in the claimant's colour.
- Generals send soldiers to win back provinces that are a fifth or more lost.

People on claimed land rising is built (towns on land another kingdom claims more strongly may go over to it: `claims.defectChance`). Still to build: claims in treaties (ask the user first: allies handing towns to each other could feel punishing).

## Direction, 2026-12-04 evening (user requests; these change earlier decisions)
The world should feel free-flowing and spontaneous, built up from nothing by the people in it. In build order (0.6.3 onward), before the rest of "A wilder world":
0. **Battles manage themselves** (0.6.3, built; user request "better aggro range"). Every few seconds each soldier band (not hand-led, not breaking) looks 12 tiles round itself for enemy soldiers and bandits. If its side's soldiers within that ring are at least 0.8× the hostiles there, it drops its job and engages the nearest hostiles ("Engaging the enemy"); if the hostiles outnumber its side 2:1, it falls back to the nearest own town, fort, tower or capital ("Falling back"); in between it holds where it stands and digs in ("Holding against the enemy"). Friends nearby count toward the odds, so bands pile into a fight together. Targets snap to a 4-tile grid so bands share distance fields. Once no hostiles are in range, the band goes back to its work. Also in 0.6.3 (user: "more aggressive", "quick to dedicate to fronts", "cut units if it runs better", "tighten performance", "guarding villages far away", "more area for resources but no snowball"):
   - **Fronts**: every think the generals find where the two sides' soldiers touch (16 × 16-tile cells); where the enemy outnumbers them there (×1.25), the nearest free bands within 60 tiles reinforce ("Reinforcing the front"). Enemy armies pressing on their land (any ground within 6 tiles theirs) count as threats and are met at 1.6× odds.
   - **More aggressive**: border pushes start at 1.15× the enemy's soldiers or 50% of the regions; 75% of free bands go to regions and pushes (was 60%).
   - **Fewer soldiers, more death**: at most 15,000 soldiers a side (was 40,000), up to 12 soldier bands (was 20) of up to 1,200, up to 4 worker bands (was 10). By minute 12 each side has lost 14,000–24,000.
   - **Compact bands**: recruits, healed wounded and new workers join a band at its most crowded tile (when it is in supply), not at the capital, so bands do not stretch across the map; a few stragglers left behind catch up once a second. Types a band has none of are skipped by every pass.
   - **Land pays wider, with diminishing returns**: recruits from land = 6 × (tiles/1,000)^0.6 per second; towns hold more land round them (6, 8, 11 tiles by level).
   - Bands guard only villages within 30 tiles.
   - Launcher: a new version number alone no longer asks you to restart the launcher.
   - **0.6.4** (user: "form up instead of streaming into death", "more satisfying to look at", "forts where fighting goes on, a bit behind it", "bandit towns", "defences along the border"): bands that see hostiles beyond 6 tiles first gather 4 tiles short of them ("Forming up") and charge once 70% are there. Soldiers are drawn in little ranks and files per tile (each type in its own block, the block leans toward the enemy or along the march; routers scatter); route arrows only for selected armies. The worker "border fort per two towns" rule is gone: each side remembers seconds of fighting per 16 × 16 cell (fading 2% per think); after 40 s a fort goes up 6 tiles behind the front on its own land. Bandits raiding a town for 60 s with fewer than 10 of its soldiers within 4 tiles take it: a bandit town (☠, free like a rebel town, their camp). Watchtowers go up to 2 tiles from the border, 12 apart, up to 16. Deserters need 400 routing soldiers far from home; bandit groups under 20 break up; rebellion chance halved (2%).
1. **Provinces, not resource points** (0.6.5, built: 80 provinces in mirrored pairs, wobbly Voronoi borders; plains give food, hills and mountain edges ore, forest timber; income is `ratePerRiches × riches × share held`, recruit cap `capPerRiches × riches × held`; fort dig-in from timber held). No labelled resource spots: they make players rush for points. The whole map is divided into many provinces (about 80, every land tile in one), each with a mix of food, ore and timber that comes from its terrain. No icons or gold outlines; borders between provinces are faint and only shown when zoomed in, and a province's riches show on hover. A province gets a name once people settle in it (from its first town). Income comes from the land a side holds and works, weighted by each province's mix, not from capturing points.
2. **Start with people, not a capital** (0.6.7, built: the start spot is a weak camp of settlers, 30% of a capital's strength; the first finished town becomes the capital, about minute 3; the court moves to a town with 1.5× the capital's people (at least 1,500), checked every 5 s, and the old seat stays as a town). Each side starts as a column of settlers and soldiers at its start spot (start: 1,500 soldiers, 300 workers), with no capital. Workers found the first village at once. The kingdom's **largest town is its capital** (the court), and the capital moves when another town grows bigger (by a margin, to stop flip-flopping). A kingdom falls when it has no town and no soldiers. (Replaces: fixed capitals placed by the map.)
3. **Bands that breathe: water and rock** (0.6.6, water and rock built: beyond bow range tiles fill only to half capacity, spread over every downhill tile and pull together half as hard; in contact they fill fully and a packed tile takes up to 30% less damage; spreading off duty and patrols still to come; user: "when units are moving they act more like water, and when in combat they harden up like rock"). On the move soldiers flow like water: loose, spreading round obstacles and stretching along the way. At contact they set like rock: packed ranks that hold their ground and are hard to push. Soldiers are not blobs unless mustered. Off duty, bands spread out thinly: garrisons in towns, patrols along roads and the border, small groups at forts and towers; their cohesion is loose. Only when the generals muster bands for a front or a goal do they close up into a tight formation and march as a block. Small spontaneous things happen: patrols meet and skirmish, people travel between towns along roads.
4. **Physical structures** (0.6.8, drawing built: zoomed in, towns are clusters of houses that spread with their people, forts walled squares with corner towers and a gate whose walls rise as they are built, towers wood then stone blocks, ruins grey rubble; walls blocking soldiers still to come). Structures stand on the map as built things, not icons: a town is a cluster of house tiles that grows outward as it grows (village about 3×3, city about 9×9), a fort is a ring of wall tiles with a gate, a tower a single stone tile, all drawn as simple shapes. Walls block enemy soldiers (they must break them or go round); own soldiers pass through gates. Ruins are left where a structure falls.
5. **Upgrades over time** (0.6.8, towers built: watchtower → stone tower after 150 s in peace → tall stone tower after 400 s; forts and towns as before; roads still to come). Every structure improves with age and work: watchtower to stone tower, palisade to stone fort to citadel, track to road to paved road, village to town to city (already), with a stronger look at each step.
6. **Captured, but mostly destroyed** (0.6.8, built: 30% capture chance, ruins last 400 s, a new site of the same kind within 3 tiles starts half built). When a structure falls, it is usually destroyed and leaves ruins that can be rebuilt; towns have a chance (start: 30%) to be captured instead of razed. (Replaces v0.5.0's "towns are always taken".)
7. **Infrastructure for travel and logistics** (after Phase 7; user, 2026-12-05: "allow for better transportation to the frontlines over time": roads to the fronts improve with use, depots and bridges shorten the trip). Workers build bridges at narrow river crossings and depots (waystations) along roads. Supply runs along roads from towns and depots: soldiers near a road joined to a town are in supply further out; soldiers far from roads and depots fight worse and lose morale. Roads link all towns into a network the workers keep improving. Waystations built in 0.10.41: each kingdom raises up to 4 on roads next to soldiers getting far from supply (forward depots); they count as places of supply and healing and burn when enemies reach them. Since 0.10.88 a quarter of recruits appear at them.
8. **Siegecraft and raiding** (0.6.10). Taking a walled town or fort needs a siege: the attackers dig a siege camp, build engines (rams against gates, catapults against walls) as a small layer of their own, and starve the place if it is cut off. Raiding parties (fast, mostly cavalry) go behind the border to burn farms, cut roads and steal people, then come home.

Later user requests (2026-12-04 night), to place in the list above when their turn comes:
- **Bridges** (with point 7; built 0.10.28 in a first form: a busy river or ford crossing, in land a kingdom holds in peace, is bridged tile by tile, growing out from a road or bridge where the river is at most 5 tiles across; bridges are a terrain kind as fast as plains, so roads run over them; since 0.10.33 a bridge where soldiers fight may burn back to river). **Fewer hard chokes**: wider fords, fewer one-tile passes, rivers crossable in more places (with the map rework).
- **Flanking**: bands try to go round the ends of an enemy line, so battles widen. **A stronger attacker pushes through** a weaker defender (local odds drive advance and retreat).
- **Supply lines matter** (with point 7): cut-off bands weaken fast; raids on roads and depots hurt.
- **Entrenched battlefields grow defences**: where a front stays put, both sides dig trenches and palisades and bring up artillery (catapults) over time.
- **Elite veterans**: most soldiers are levies; now and then veterans of many fights form an elite band (better hp and damage) that the generals use for the most important missions. Built in 0.10.69 in a first form: veterans are a seventh layer; swordsmen and spearmen in melee are promoted a little each second they live through; generals do not yet single them out. 0.10.73: from 300 veterans they form the Guard, their own crowd, which the generals send to the fight most short of soldiers.
- **The map changes with events**: trampled and burned ground, felled forests round towns, scorched farmland, ruins. Forest regrowth on land no kingdom holds: 0.10.77.
- **More to see**: clearer pictures of what is happening (fights, sieges, supply, building).
- **Flesh out the simulation** generally.

Physics elements: point 4 (walls and structures as physical tiles that block movement) is the first step; more (projectiles in flight, slopes, charges that push soldiers back) to be agreed with the user.

### A wilder world (Phase 6, design; user requests 2026-12-04)
Not everything on the map belongs to the two kingdoms. Built as several small versions (0.6.x); steps 3–6 come after the evening direction above:
1. **Wounded go home to heal** (0.6.1, built). 40% of soldiers lost in a fight (not workers) are wounded, not dead. They leave their band as one density layer per side, walk down a healing field (distance to the capital and the side's finished loyal towns, rebuilt every 10 s) at 1 tile a second, and within 3 tiles of a place of healing 5% of them heal each second. Healed soldiers join the side's smallest soldier band where they stand (by its recipe) and march back to its flag. Enemies on a tile cut down 50% of the wounded there each second. Drawn as small pale crosses; the top bar shows ✚ wounded (hover: how many healed).
2. **Deserters and bandits** (0.6.2, built). The wild is a third force (`src/sim/wild.ts`): wild bands are one density layer each with a camp, fight anyone within one tile (bandits: hp 10, 0.9 dps, speed 1.6) and are drawn as dark marks with a grey ☠ badge and a ⛺ camp. Every 10 s, if 150+ of a side's soldiers are routing more than 40 tiles from their capital, 30% of them desert and make camp in the nearest rough ground no one holds. From minute 5, every 4 minutes an outlaw camp (80) may appear in forest or hills no one holds, 15+ tiles from any building and within 60 of a town. Bandits think every 2 s: deserters next to 3× their number of their old kingdom (and no enemy) rejoin it; outnumbered 1.5× within 8 tiles they run for camp; 60+ strong they raid the town within 70 tiles with the most people for the fewest guards, stealing 0.02 people per bandit a second (a tenth join them) and burning the farms under them; otherwise they wait at camp, where 0.3 outlaws a second join (up to 500). The generals hunt bandits on their land or near their towns; workers flee from them.
3. **Battlefields raise the dead** (0.6.3). Every death adds to a per-tile "fallen" layer that fades slowly. Where the fallen pile up (start: 2,000 on a 9 × 9 patch), a barrow forms after a while and undead rise from it at night (seasons not needed: every few minutes), weak but many, walking to the nearest living people.
4. **Monsters in the wild** (0.6.4). Wild places (deep forest, hills, marsh far from any town) hold monster dens. Monsters are few and strong, stay near their den, attack anyone who settles or builds near it, and grow bolder when no one clears them out.
5. **Heroes** (0.6.5). Rarely (start: once in 10 minutes per kingdom, more with more people), a worker becomes a hero: a named person (one of a handful, the only objects that are not density) who gathers a small band and goes after the nearest bandits, undead or monsters, doing 5× damage to wild things. Heroes can die. This is a deliberate exception to "soldiers are density": at most 3 heroes per kingdom.
6. **A map made for settling** (0.6.6): rivers with fords and bridges, fertile river valleys where towns grow best, clearly wild places (deep forest, hills, marsh, ruins) where monsters live, named areas that appear once people settle them (towns and forts already do), and more open land between the two kingdoms so borders have room to move.
7. **Speed**: the tick costs 15–25 ms late in a game (cost grows with the ground armies cover, ~40 soldiers a tile). Move armies and morale over only the tiles that changed, or every other tick for far bands, to get back under 10 ms.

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
| 5 (done) | **A kingdom, not a match**: many small bands, civilian workers who build villages, watchtowers, roads and forts on their own; generals defend and push borders; rebellions; the court moves when a capital falls; years and seasons | Watch a kingdom build itself out while you steer it |
| 6 | **A wilder world**: wounded who go home to heal, deserters who turn bandit, undead rising from old battlefields, monsters in wild places, rare heroes, a map made for settling (rivers, valleys, wild places) | Defend your kingdom from more than the other kingdom |
| 7 | **Commander AI**: reads the front, finds weak sectors, masses for breakthroughs, encircles pockets, defends in depth; difficulty levels | Face a thinking opponent |
| 8 | **Factions** as data (human, orc, elf, undead archetypes from the 3D plan) | Pick a faction |
| 9 | **Seasons and weather**: frozen rivers, mud, fog of war and scouting | Cross a frozen river in winter |
| 10 | **Bigger maps** (512 × 512), map choice, menus, save and load, sound, art pass | Play it as a finished game |

## Working assumptions

| Question | Assumption for now |
| --- | --- |
| Players | Single player against the AI generals |
| Tile size | One tile is roughly a company's frontage; 40 soldiers fill a tile |
| Fog of war | None yet (Phase 7) |
| Per-soldier identity | None: armies are the unit |
| Map size | 256 × 256 |
