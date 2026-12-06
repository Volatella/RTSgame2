# Changelog

Version numbers are `0.<phase>.<n>`: a new phase raises the middle number, a smaller change in between raises the last one. The game shows its version at the left of the top bar, and the launcher prints it when it starts.

## v0.10.115: hide the interface (H)

Press H to hide the top bar, side panel, minimap and buttons and just watch the world (the captions stay); press it again to bring them back. With F as well, the camera roams from story to story on its own.

## v0.10.114: victory fireworks

When a kingdom wins a big battle (300 or more fell and it held the field), fireworks go up over its capital for 20 seconds: rockets climbing, then bursts of sparks in its colour, gold and white, brighter at night. View only (follows the Day, night and weather setting). Numbers in `chronicle.firework*`.

## v0.10.113: crows over the battlefield

Crows gather and circle over a battlefield where many fell, from the fighting until a little over a minute after it ends: more of them the bloodier the battle (up to 9). View only. Numbers in `chronicle.crow*`.

## v0.10.112: difficulty levels

Settings > Difficulty: Easy, Normal or Hard. On Easy the other kingdoms recruit a quarter slower and field a quarter fewer soldiers; on Hard 30% more (seed 12345 at minute 8: about 13,000 soldiers each against your 9,000). Normal plays exactly as before. You can change it mid-game; the choice is remembered for the next game (or use `?difficulty=hard`). Numbers in `difficulty.levels`.

## v0.10.111: thunderstorms

In the heaviest rain (the same that floods the rivers) lightning strikes: the screen flashes, a jagged bolt comes down on the map, and thunder rolls (sooner and louder when the strike is in view). About 40 strikes an hour of play. View and sound only; the battles are unchanged. Tunable in `sky` (stormAt, boltEverySeconds, boltChance, boltSeconds, flashAlpha) and `sound.thunder`.

## v0.10.110: rainbows

After a downpour clears in daylight, a faint rainbow arcs over the land for a few seconds (view only; `sky.rainbowSeconds`, `sky.rainbowAlpha`).

## v0.10.109: the year's bloodiest battle
- The year-end summary now names the year's bloodiest battle, how many fell and who held the field.

## v0.10.108: notes
- No change to the game: the hand-over notes record a fresh 30-minute check on the second test map (clean) and a speed idea that did not pay off.

## v0.10.107: generals read the weather
- The generals now use the weather. Under cover of a morning fog they break through enemy lines at lower odds (two thirds of the usual), and the news and chronicle say so ("…broke through the enemy line under cover of the fog"). While the rivers are in flood they wait for better odds before pushing on. On a test map, 3 of 19 breakthroughs in 25 minutes came in the fog. Numbers: `weather.fogBreakOdds`, `weather.floodBreakOdds`.

## v0.10.106: a little faster
- Morale bookkeeping copies less and only looks for routers where armies stand. Same results; about half a millisecond a tick on average (timings on the test machine wander by a millisecond or two).

## v0.10.105: weather at a glance
- The top bar now says what the night, the season and the weather are doing right now, when they do anything: e.g. "march 68% · arrows 60% · rivers in flood" or "range 57%" in a morning fog. Hover it for an explanation.

## v0.10.104: more battles in the record
- A fight that drags on for more than 90 seconds is now closed in the chronicle (losses, who held the field, a memorial stone and report card) and the fighting after it becomes the next battle ("The Third Battle of Ashford"). Before, a whole front's fighting could be one endless battle (one finished battle by minute 25 on a test map; now about fifteen). Number: `chronicle.battleMaxSeconds`.

## v0.10.103: victors' banners
- A finished great battle's memorial stone now flies a small waving banner in the colours of the kingdom that held the field.

## v0.10.102: night marches
- Armies and civilians move more slowly at night (80% pace at the darkest hour), while they sit by their campfires. Fights go on as before. Number: `weather.nightMove` in game.json.

## v0.10.101: weather tips
- Two new tips in the help bar: what rain, snow, floods and fog do, and the campfires at night.

## v0.10.100: morning fog
- On about one day in three a fog lies over the land from before dawn into the morning: the map goes pale (🌫 in the top bar), and archers and catapults can only shoot half as far at its thickest, so lines can close in without being shot to pieces. The news tells you when it is thick. Numbers in `weather` (fog…) and `sky.fogAlpha` in game.json.

## v0.10.99: floods in the chronicle
- The first flood of each year goes into the chronicle (🌊), and the year-end summary says when the rivers flooded.

## v0.10.98: floods
- A downpour floods the rivers: fords and river crossings are waded at about a third of their usual pace until the rain eases, while bridges stay dry, so a bridge suddenly matters. You see it on the map as swollen, muddy water spilling over the banks. Not in winter (the rivers are frozen then).
- Numbers: `weather.floodAt` and `weather.floodSpeed` in game.json.

## v0.10.97: the weather matters
- Rain and snow are no longer just scenery. In a downpour everyone marches more slowly (85% pace) and arrows and catapults hit at 60%; in a snowstorm, 85% pace and 80%. A storm can blunt an archer line or slow down a relief army. The news tells you when heavy rain or a snowstorm sets in. It is the same for every kingdom.
- Winter's slower marching now applies to the free-flowing crowds too (before, only the old marching blocks felt it).
- Numbers in `weather` in game.json.

## v0.10.96: campfires
- After dark, armies in the field light campfires: a small flickering glow wherever a kingdom has soldiers camped (outside its towns), brighter where more of them stand, with a spark when you zoom in. You can follow the fronts across the map at night by their fires. Numbers in `sky` (camp…) in game.json. View only.

## v0.10.95: quicker catapults
- Catapult crews find the most crowded enemy tile in range with a sliding window instead of searching 17 by 17 tiles each. Same targets, same results; late game about 15.3 ms a tick (from 15.8; timings wander by half a millisecond).

## v0.10.94: faster again
- Fighting, charges and supply losses now only look at the ground where armies stand. Same results, late game about 15.8 ms a tick (from 16.4).

## v0.10.93: faster again
- Crowding and morale bookkeeping now only look at the ground where armies stand. Same results, late game about 16.4 ms a tick (from 17.8).

## v0.10.92: a little faster
- The soldier counts behind combat are cleared and added up only where armies stand, not over the whole map. Same results, about 1–2 ms a tick less late in the game (seed 12345: 19.6 → 17.8 ms).

## v0.10.91: raids on the minimap
- The minimap shows each raid party as a dot in its kingdom's colour, with a dashed line to the town it rides for, and a flicker of fire on a town being raided.

## v0.10.90: notes
- HANDOFF.md: five ways of getting more raids through to their towns were tried on a second map (seed 777) and none helped, so none is in the game. Written up for later.

## v0.10.89: every kingdom builds waystations
- Fix: only the first kingdom (Redmarch) ever raised waystations; Bluevale and Duskmoor never got their turn. Now all three do.

## v0.10.88: reinforcements from the waystations
- A quarter of a kingdom's new recruits now appear at its waystations near the fronts (when it has any in supply), so reinforcements reach the fighting sooner.

## v0.10.87: fires where raiders ride
- Raid parties wear a 🐎 badge beside their label.
- While a party is at its town, fires and smoke rise from the fields around it.

## v0.10.86: raiders change course
- A raid party that finds its town too well guarded turns, once, for a weaker enemy town within 40 tiles instead of riding home ("Our raiders found their town too well guarded and turn for Thornmouth instead").

## v0.10.85: raids in the chronicle
- Raids that reach their town go into the chronicle (🐎): "Riders of Bluevale raided Halstead of Duskmoor, burning its fields and carrying off 6 of its people."
- The year review counts raids.

## v0.10.84: raiders carry off people
- A raid party that reaches an enemy town carries off some of its people while it burns the fields. Four in five of them reach your capital and settle there ("Our raiders are home with 6 captives").
- The raided kingdom is told when its fields are burning and its people are being taken.

## v0.10.83: raid parties
- A raid is now a party of its own: riders near the capital split off and ride out together as a band ("Raid party" in the side panel), instead of the whole crowd drifting toward the town in a thin line.
- The party stays at the town for 45 seconds, burning its fields ("Our riders have reached ... and are burning its fields"), then rides home and rejoins the riders. It turns back early if it meets 1.5 times its number, the town falls or peace is made.
- Cavalry live off the land: they suffer only 15% of the losses other soldiers take far from home or cut off.

## v0.10.82: riders ride out
- Riders no longer sit at home: only a quarter of them wait at the capital, and the rest go raiding, flanking and riding down invaders.
- A raid keeps its target town for 90 seconds instead of changing every few seconds, and only goes for towns it can reach without riding through a battle line.
- Cavalry cut off from supply waste away at a quarter of the usual rate (they live off the land), so raiders survive the ride.

## v0.10.81: notes
- HANDOFF.md: a problem found: riders sent on raids almost never reach the town they set out for (most die crossing the front). Written up for the next session. No change to the game.

## v0.10.80: a fanfare for the Guard
- A fanfare plays when your veterans first gather as the Guard.

## v0.10.79: the Guard in the chronicle
- When a kingdom's Guard fights in a battle, the chronicle says so ("The Guard of Duskmoor fought there.") and the battle report marks that kingdom with ★.

## v0.10.78: notes
- HANDOFF.md: a 30-minute test game ran cleanly (no errors, about 19 ms per step late on), and a question for you: all three kingdoms hit the 10,000-soldier limit by minute 15 and stay there, so wars tend to stall. No change to the game.

## v0.10.77: the wild grows back
- Forest slowly creeps back over open land that no kingdom holds, so the map keeps changing: towns clear the woods round them, and abandoned or empty country goes back to forest over the years.

## v0.10.76: the Guard in the fighting
- The Guard's line in the side panel shows how many of its veterans are fighting right now.

## v0.10.75: notes
- HANDOFF.md: checks that the Guard really fights at the front (it is in contact several times as often as ordinary soldiers), even when the side panel shows 0 there. No change to the game.

## v0.10.74: the Guard's banner
- Each kingdom's Guard carries a gold pennant on the map with its size (★ Guard 1.1k), so you can follow your best soldiers.

## v0.10.73: the Guard
- Once a kingdom has 300 veterans, they gather as the Guard: an army of their own (shown in the side panel). The generals send the Guard to the fight that is most short of soldiers and keep it there, so the best soldiers end up where the fighting is hardest. If you place an Attack or Hold marker that needs soldiers, the Guard goes there first.

## v0.10.72: faster route finding
- The routes armies and the wounded follow are worked out with a quicker method that gives exactly the same routes, so late games run faster (same game, same results).

## v0.10.71: veterans in the year's review
- The message at the end of each year also counts each kingdom's veterans (★).

## v0.10.70: veterans come back
- Wounded veterans who heal at a town go back to the army as veterans, not as raw recruits, so kingdoms keep more of their hardened soldiers.

## v0.10.69: veterans
- Swordsmen and spearmen who live through hand-to-hand fighting slowly become veterans: tougher (16 health instead of 10) and harder-hitting. They show as slightly bigger gold-tinted marks in their kingdom's colour, and as ★ in the army panel. The chronicle tells when a kingdom first has 500 of them.

## v0.10.68: notes
- HANDOFF.md records a tried and dropped idea: generals rushing soldiers to meet an enemy breakthrough (they were already there, so it only stopped breakthroughs). No change to the game.

## v0.10.67: checks for the speed-ups
- Two quick automatic tests guard tonight's speed-ups: area sums give the same numbers with or without a bounding box, and the list of hit tiles notes each tile once and resets. (No change to the game.)

## v0.10.66: sounds for breakthroughs and crowns
- A horn sounds when your soldiers break through, or the enemy breaks through yours; a fanfare when your new ruler is crowned. (Sound starts after your first click; 🔊 mutes it.)

## v0.10.65: arrows on the minimap
- Breakthroughs and flanking marches also show on the minimap as small arrows in the kingdom's colour, so you can spot them without zooming in.

## v0.10.64: notes
- HANDOFF.md opens with a summary of the night's work (no change to the game).

## v0.10.63: flanking marches
- Generals now send a column of foot soldiers (about 6% of the army) round the end of their busiest front, on the side with fewer enemies, to strike the line from beyond its end. A dashed curved arrow in the kingdom's colour shows the march. (Riders already did this; now the foot soldiers do too.)

## v0.10.62: faster fights with the wild
- Fights with bandits, beasts and the dead now look only round the wild bands instead of the whole map, and reuse the soldier counts the battles already made (late game about 18.8 → 17.5 ms per tick). The game plays out exactly as before.

## v0.10.61: faster area sums
- Counting soldiers round each tile no longer scans the whole map to find where the armies are: it uses the armies' own boxes (late game about 20.8 → 19.8 ms per tick). The game plays out exactly as before.

## v0.10.60: breakthroughs in the year's review
- The note at the end of each year (📜) also counts the year's breakthroughs.

## v0.10.59: winter quarters taken out
- Winter quarters (0.10.58) is gone. Test games showed no winter lull: winter stayed the deadliest season, because most winter deaths come from cold and hunger far from home, not from attacks. The generals fight through the winter again, as before.

## v0.10.58: winter quarters
- In winter the generals of the computer kingdoms (and yours, if they play for you) send only about a third as many soldiers on attacks and campaigns. Wars ebb in winter and flare up again in spring. The winter and spring news say so.

## v0.10.57: breakthroughs in the chronicle
- Every breakthrough is written in the chronicle (C) with a ➹ and the nearest place, so the story of a war shows where its fronts broke.

## v0.10.56: breakthroughs get soldiers
- A breakthrough now comes before ordinary fronts and reserves in the generals' list (still after relieving sieges, shoring up a breaking line and great campaigns), so soldiers actually go on the push. Before, it waited behind them and was mostly empty.

## v0.10.55: breakthrough arrows
- A broad, pulsing arrow in the kingdom's colour shows each breakthrough, from the front to where the push is going.

## v0.10.54: breakthroughs
- Where a kingdom's soldiers far outnumber the enemy at a stretch of front (3 to 1, at least 300 of them), its generals send half of them on past the line toward the enemy's nearest place. Fronts bulge into salients instead of only pushing back and forth. You get news when your soldiers break through, or when the enemy breaks through yours.

## v0.10.53: faster battles
- The battle code now remembers which tiles took damage each tick and only clears and checks those, instead of the whole map (about 1 ms per tick saved late on). The game plays out exactly as before.

## v0.10.52: a little faster
- Battles and morale share the same area sums, so each tick does less work (late game about 21.8 → 20.7 ms per tick on seed 12345). The game plays out exactly as before.

## v0.10.51: rulers on the map
- Zoomed in, each kingdom's court shows its ruler's name under the town name.

## v0.10.50: rulers in the chronicle
- The chronicle (C) lists every kingdom's ruler, when they took the throne and how many came before.

## v0.10.49: rulers
- **Every kingdom has a King or Queen**, crowned when the kingdom is founded and shown at the top of the side panel (hover for what they are like). Each has a temperament that leans their generals:
  - **Bold**: attacks sooner and at worse odds, marches on cities early, keeps fewer guards.
  - **Wary**: attacks only at good odds and keeps more soldiers at home.
  - **Builder**: sends more soldiers to take new provinces.
  - **Just**: leaves the generals as they are.
- Rulers reign 3 to 7 years. When one dies, an heir is crowned (with a number when a name comes back: "Edith II"), and the new ruler may lead the kingdom quite differently. It all goes in the chronicle.

## v0.10.48: champions' graves
- **Where a champion falls, a grave stands**: a small cross on a mound in their kingdom's colour, with their name when you zoom in, beside the stones of the great battles.

## v0.10.47: news log
- **Press L (or 📰 in the top bar) for the news log**: the last 80 messages, newest first, with their dates. Click one to fly to where it happened. Handy when a message vanished before you could read it.

## v0.10.46: refugees
- **When a town falls, its people flee.** Most of those who leave a taken or burnt town take to the roads as refugees (pale dots in their kingdom's colour) and walk to their kingdom's nearest town, which grows when they arrive. You get word when they set out.

## v0.10.45: battles in the time-lapse
- **Battles flare up in the time-lapse** (chronicle and end screen) as crosses where they were fought, bigger for bloodier ones and fading over a season and a half. Press "▶ Play the years" to watch the wars move across the land.

## v0.10.44: frozen rivers
- **In winter the rivers and fords freeze.** Armies cross on the ice three times faster than wading, and defenders get no river bonus, so a river is no longer a safe border in winter. The ice breaks in spring.
- The rivers turn pale and icy on the map as the frost comes in. The winter news tells you, and a new tip explains it.

## v0.10.43: battles won
- The chronicle (C) counts **battles won** by each kingdom (a battle is won by whoever holds the field when it ends), above the greatest battles. The end screen's summary line shows the count too.

## v0.10.42: no more soldiers stuck in lakes
- Fixed: recruits from a town on a lakeshore could appear on a water tile and stay there for good, cut off from supply and slowly dying. Recruits and workers now appear only on dry land, and any soldiers pushed into the water at a crowded shore wade back out.

## v0.10.41: waystations
- **Workers raise waystations** (small tents in the kingdom's colour) on roads near soldiers who are getting far from towns. A waystation counts as a place of supply and healing, so armies fighting deep in enemy land stay fed and hit harder, and their wounded heal closer to the front.
- Each kingdom has at most 4. **Enemies who reach a waystation burn it** (you get a warning), and it smokes for a while.
- Waystations show on the minimap as small squares. A new tip explains them.

## v0.10.40: greatest battles
- **The chronicle (C) lists the five greatest battles** of the match, with when they were fought, how many fell, who held the field (or "raging now"), and a bar showing what each kingdom lost. Click one to fly there.
- Finished battles in the chronicle list get the same coloured bar of losses.

## v0.10.39: battle reports
- **When a big battle ends, a report card appears** at the top left: its name, when it was fought, how many soldiers each kingdom lost (with bars) and who held the field. Click the card to fly to the battlefield.
- The chronicle remembers who held the field too: "The Battle of Kelholt: 1.9k fell. Bluevale held the field."

## v0.10.38: bridges in the chronicle
- Bridges get their own 🌉 mark in the chronicle, so you can pick them out among the towns. Click one to fly there.

## v0.10.37: the end screen tells the story
- **When a game ends, the time-lapse plays on the end screen** beside the chronicle, so you watch the whole history of the land once more. Press "▶ Play the years" to see it again.

## v0.10.36: smooth at high speed
- **High speeds no longer make the screen stutter.** Each frame the simulation gets a fixed slice of time. If your computer can't keep up with the speed you picked (late in a big game at 4×), the game runs as fast as it can while the picture stays smooth, and the top bar shows **(max)** next to the speed.

## v0.10.35: new tips
- The tips at the bottom of the screen now cover the follow camera (F), the chronicle (C), memorials and champions, and bridges. The controls line lists F and C too.

## v0.10.34: the year in review
- **As each year ends, a note sums it up:** how many battles were fought, how many towns were taken or burnt (or "a year of peace"), and how much land each kingdom gained or lost.

## v0.10.33: bridges burn
- **Bridges can burn in battle.** Where soldiers fight on a bridge, it may catch fire and fall into the river, so the crossing closes until people build it again in peace. Fronts that hold a river can now cut off the enemy's way across.
- A burning bridge blazes on the map for a while, and the news and the chronicle tell of it.

## v0.10.32: battles on the minimap
- **The minimap shows where the fighting is:** a pulsing gold ring marks the battle being fought right now, and small dark crosses mark old battlefields (the same ones that have memorial stones). Click the minimap to jump there.

## v0.10.31: straighter bridges
- **Bridges are now built as a line across the river**, plank by plank from the bank, instead of a wide wooden patch where crowds had milled about.

## v0.10.30: the years in motion
- **A time-lapse map in the chronicle (C):** press "▶ Play the years" to watch the kingdoms spread from their first towns, meet, and push each other's borders back and forth, with the date running beside it. Towns show as dots, capitals as bigger ones.
- It records who holds the land every 20 seconds. Older saves start their record from when they are loaded.

## v0.10.29: what's new
- **After an update, the game opens with a "What's new" panel** listing every change since the version you last played. The game waits behind it until you press Play (or Enter, or Esc).
- You can open it again any time from **Settings → 📰 What's new**.

## v0.10.28: bridges
- **Kingdoms now bridge their rivers.** Where people keep crossing a river in land their kingdom holds in peace, a wooden bridge grows out from the road on the bank, plank by plank. It only happens where the river is narrow enough.
- Soldiers and civilians cross a bridge as fast as open ground instead of wading at a crawl, so roads start running over them and the busiest crossings become the main routes to the front. The first bridge at each crossing goes in the chronicle.
- Bridges are drawn above the army colours, so they always show.

## v0.10.27: towns burn
- **Fire and smoke:** a besieged town catches fire once its walls are badly damaged, and blazes when they are breached. A razed town or fort keeps burning, then smoulders for two minutes, with smoke rising and drifting off on the wind.
- For testing: `&cam=x,y,zoom` in the address starts the camera there.

## v0.10.26: named battles and battlefield memorials
- **Battles now have names:** "The Battle of Dunholt", then "The Second Battle of Dunholt" when the fighting comes back there. The chronicle and the champion news use them.
- **A memorial stone marks where every big battle was fought** (300 or more fell). It shows the battle's name, and when you zoom in, the year and how many fell. The great battles get a bigger, golden-lettered stone. Over a long game, the map fills with its own history.
- For testing: add `&warp=300` to the address to play the first 300 seconds at once before the game shows. It's slow, a few seconds per game minute.

## v0.10.25: tidier top bar
- The chronicle (📜) and follow-camera (🎥) buttons are now just icons, so the top bar fits on one line on a normal-width screen. The follow button lights up while it is on.

## v0.10.24: war in the highlands too
- **Kingdoms with soldiers to spare now march out even through mountain passes.** Their great marches now come before ordinary guard duty. Real emergencies near home (a breaking line, a besieged town, invaders) still come first.
- Seed 12345 on Highlands: war now starts around minute 7, where before there was almost none by minute 14. **Every landscape now goes to war within the first 8 minutes or so.**

## v0.10.23: autumn leaves
- **The forests turn red and gold in autumn,** fading in as the season comes and giving way to winter's frost. It's strongest on the Deep Forest landscape.

## v0.10.22: follow the action
- **🎥 Follow the action** (button at the left of the top bar, or press **F**). The camera glides on its own to wherever the story is:
  - the battle being fought now;
  - else the latest big moment from the chronicle (a siege, a town taken, a den, an alliance);
  - else one of the champions.
- A caption tells you what you're looking at. It's made for sitting back and watching the kingdoms fight it out.
- Panning with the keys (or pressing F again) gives you the camera back.

## v0.10.21: generals read the map
- **Generals pick targets by how far their soldiers really have to walk** (around mountains, lakes and rivers), not as the crow flies.
- **No more endless queues behind a small post.** In rough land a post could never fill, so soldiers marching past it piled up forever. Soldiers crowding round a post now count for it, and the rest march on.
- Seed 12345: fighting now starts around minute 2–4 on Green Isle and Steppe. Highlands seed 7 goes to war from about minute 8.

## v0.10.20: wars on every landscape
- **Kingdoms now go to war on more landscapes.** Before, on most landscapes other than Green Isle, the three kingdoms filled up to their soldier limit and then just stood at home. A test on seed 12345 found no fighting at all in 14 minutes on Steppe, Lakelands, Deep Forest or Highlands.
- What changed:
  - **A kingdom with idle soldiers (at 90% of its limit) now marches nearly half of them on the nearest enemy place** ("Marching on …" in the needs list).
  - Soldiers piled up far past what a post needs now move on to other needs instead of crowding at home.
- On seed 12345, war now begins around minute 6–8 on Steppe, Lakelands and Deep Forest, with sieges. Highlands is still quiet that long: its mountain passes jam.

## v0.10.19: sound
- **The game has sound.** It's all made on the fly (no sound files), so it's placeholder. Click or press a key once and it starts (browsers only allow sound after that):
  - the **din of battle** wherever the camera looks, louder the bigger the fight (and quieter zoomed out), with the clang of steel;
  - **rain** and **winter wind** with the weather;
  - a **war horn** when a siege begins, **bells** when a town is named or grows, a **fanfare** when a champion rises, a **drum** when a town or champion falls, and a short **alarm** for raids and breaking lines.
- **🔊 / 🔇** at the left of the top bar turns sound on and off; the game remembers.
- The **📜 Chronicle** button moved there too, and now works with the mouse (before, only the C key opened it).

## v0.10.18: save and load
- **💾 Save** (right-hand panel, above Settings) keeps your game in the browser. Saving again replaces it.
- **📂 Load** carries on from your saved game. Hover the button to see what it is and when you saved it.
- **↺ Autosave:** the game also saves itself every 2 minutes while it runs, so a closed tab or a crash loses little. Load it the same way.
- Everything is kept: soldiers, towns, the chronicle, champions, claims, beasts, even the weather.
- Fixed: the Settings box closed itself again a moment after you opened it.

## v0.10.17: champions
- **Champions rise in great battles.** When a battle has cost a few hundred lives, the kingdom with most soldiers there may raise a named hero, such as Wulf the Bold or Yrsa Stormborn (at most two per kingdom).
- A champion is a ⭐ in its kingdom's colour with a golden glow. It rides to wherever its soldiers are fighting hardest, and **the soldiers round it don't break as easily**.
- **Champions gain renown:** after 3 battles they become *Sir*, and after 7 a *Legend* of their kingdom.
- **They can fall.** It's likelier when foes swarm them and few friends are near. Their fall shakes their soldiers like losing a town. Rises, titles and falls all go in the chronicle.
- The chronicle panel lists the living champions.
- Battles in the chronicle now count only soldiers killed in fighting, not those lost to winter or hunger. They are also kept more local, so you see more separate battles.

## v0.10.16: beasts of the wild
- **Beasts make dens in the deep wild,** far from every town but within reach of one, from about minute 6. You're warned when a den appears, and it goes in the chronicle. There are three breeds:

  | Breed | Den | What they're like |
  | --- | --- | --- |
  | 🐺 Wolves | deep forest | fast and many, but weak |
  | 👹 Trolls | wild hills | slow, very tough, hit hard |
  | 🐉 Wyrms | wild hills (rare) | few, but each one is a terror |
- **They raid towns like bandits, but eat the people they take** (nobody joins them), and they never take a town over.
- They breed back at their den (🕳 on the map), and slink home when soldiers outnumber them three to one.
- A den hunted down is recorded in the chronicle.
- Up to three dens at once.

## v0.10.15: the living sky
- **Day and night.** A day lasts two and a half minutes of game time. Dusk glows orange, then night falls and **towns and capitals light their lamps**: warm, flickering glows that grow with the town.
- **Cloud shadows** drift slowly across the land.
- **Weather by season:** rain showers in spring and autumn (some in summer), snow in winter. The land grows gloomier while it rains.
- The top bar shows a ☀ / 🌆 / 🌙 for the time of day, and 🌧 or 🌨 for the weather.
- It changes nothing in the game itself. Turn it off in Settings under "Day, night and weather"; the game remembers your choice.

## v0.10.14: the chronicle
- **📜 Chronicle** (button at the right of the top bar, or press **C**). It has two parts:
  - **The big moments of your world, dated by year and season:** kingdoms founded, courts moving, sieges laid and lifted, towns taken or burnt, great battles (with how many fell), alliances made and broken, rebellions, defections, bandits, the dead rising, each winter. Click a line to look at the place.
  - **Charts of every kingdom over time:** soldiers, people, land and everyone fallen, in their colours, with the years marked.
- **The end screen** shows the charts, a count of battles, sieges and towns taken, and the last moments of the war.

## v0.10.13: reserves
- **Generals keep reserves.** About a fifth of each kingdom's soldiers wait behind its busiest fronts, up to three stretches of front ("In reserve" in the needs list).
- **Reserves shore up a breaking line.** Where a kingdom's soldiers start to run, its nearest free soldiers rush in ("Shoring up the line", a high priority). You're told: "Our line is breaking! Reserves rush in to shore it up."
- So a collapse doesn't simply run on: fresh troops arrive to plug the hole. Fronts bend, break and get patched instead of just sliding.

## v0.10.12: varied maps
- **Six landscapes.** Every map is now one of:

  | Landscape | What it's like |
  | --- | --- |
  | Green Isle | farmland, woods and hills round three rivers (about the old map, with fewer mountains) |
  | Highlands | about 40% mountain, cut by narrow passes |
  | Deep Forest | about half the land is forest, with marsh |
  | Lakelands | inland lakes and wide, winding rivers |
  | Ragged Shores | a coast of deep bays and headlands |
  | Open Steppe | three-quarters open grassland: cavalry country |

- **Each landscape looks like itself whatever the seed.** The share of mountain, hills, forest and lakes is fixed per landscape. The seed shapes where they lie and how coarse the grain is.
- **The seed picks the landscape.** To choose one yourself, open Settings in the panel and click a landscape under "New game on a new map", or add `?map=highlands` (or `isle`, `forest`, `lakes`, `shores`, `steppe`) to the address.
- The landscape is announced at the start and named in Settings.
- **Still fair:** each kingdom's third of the island is within about 12% of the others' riches. The kingdoms are a little more alike than before (asymmetry 0.35 → 0.2).
- Small islets off the coast are gone.

## v0.10.11: towns remember who they belonged to
- **Taken towns may go back.** A town standing on land its old kingdom still claims more strongly than its new owner does may go over to the old kingdom of its own accord. The stronger the old claim, the likelier; soldiers stationed there make it much less likely. Everyone gets a message when it happens.
- Such towns are also twice as likely to rebel.
- Claims now take longer to build (about 7 minutes to fully claim land) and to fade (about 15 minutes), so newly won land stays contested for a while.

## v0.10.10: old claims (de jure borders)
- **Kingdoms remember their land.** The longer a kingdom holds land, the more firmly it counts it as its own (fully after about 2½ minutes). When the land is lost, the claim fades only slowly, over about 10 minutes.
- **Lost land is striped** in the colour of the kingdom that claims it, so you can see where the borders "should" be as well as where they are.
- **Generals want their land back.** When a fifth or more of a province is land a kingdom has lost, it sends soldiers to win it back ("Winning back …" in the needs list), ahead of taking new provinces.
- **Hover over the land** to see which kingdom claims a province as its lost land, and how much of it.

## v0.10.9: see the shock
- **You can see a fall shake the front.** When a town is taken or a town or fort destroyed, a ring in the winner's colour ripples out from it over the 16 tiles where soldiers lose or take heart. A darker ring in the loser's colour follows just behind it.

## v0.10.8: a fallen town shakes the front
- **Losing a town hurts morale.** When a town is taken, or a town or fort destroyed:
  - the losing kingdom's soldiers within 16 tiles lose heart (most right at the place, less further out);
  - the winner's soldiers there take heart;
  - bigger places hit harder.

  Shaken soldiers break and run sooner, so one capture can make a whole stretch of the front give way. That's one more thing that moves the lines.

## v0.10.7: smoother
- **Fewer stutters.** Jobs that used to run on the same tick now take turns:
  - each kingdom's soldier, cavalry and civilian "where to walk" maps;
  - each kingdom's "walk home to heal" map;
  - the 10-second checks (new hamlets, abandoned towns, hauntings, deserters, blight).

  The slowest regular ticks went from about 50 ms to about 35 ms. The average stays about 15 ms.

## v0.10.6: a one-line top bar
- **The top bar fits on one line again** (it had wrapped onto two since the death counter came in). Labels are now icons:
  - ⚔ soldiers, 🗺 provinces, 👥 people, ✚ wounded, ☠ fallen, ♜ capital, 🤝 alliances, and "+N/s" for recruits.
  - Hover over any of them for the full explanation.

## v0.10.5: building sites, fields through the year
- **Building sites look like work in progress.** A new town, fort or tower starts as staked-out ground with:
  - scaffold poles that rise as the work goes on;
  - piles of timber and stone beside it that shrink as they're used;
  - zoomed in, a crane lifting stones.
- **Fields change with the seasons.** Farmland is green in spring, golden in summer and autumn, and bare brown furrows in winter.

## v0.10.4: seasons, cleared forests
- **Seasons matter.** The calendar in the top bar now changes the war:
  - **Winter**: armies march 30% slower, soldiers far from home waste away 2.5 times as fast, recruits come 25% slower, and the land frosts over.
  - **Spring**: the roads are still muddy (10% slower).
  - **Autumn**: the harvest brings 15% more recruits.
  - You're told when winter comes and goes.
  - So a winter campaign deep in enemy land is costly, and lines tend to fall back towards home over the winter.
- **Towns clear the forest.** Each town fells the woods round it, more as it grows. The trees give way to open land with a few stumps, so you can watch the wilderness shrink round settled land.
- **Fix:** healed soldiers now rejoin the main army, not the cavalry crowd.

## v0.10.3: riders, towns you can see grow, a death count
- **Riders.** Each kingdom's cavalry now moves as its own crowd with its own jobs:
  - riding down enemies that cross its border;
  - raiding the richest poorly guarded enemy town (you're told when they set out);
  - going round the ends of the front lines.
  - Kingdoms recruit some cavalry from the start.
- **Civilians keep away from fighting.** They don't take building or hauling jobs within 8 tiles of enemy soldiers.
- **Towns look like towns.** Zoomed in:
  - houses of different sizes with ridged roofs in the kingdom's colour, packed tighter as people move in;
  - streets running out from a square, and a town hall;
  - a wooden palisade at level 2, stone walls and towers for a city;
  - chimneys smoke;
  - each building looks like itself: a windmill with turning sails, striped market stalls, a smithy with a glowing forge and smoke, a barn by a tilled field, an inn with a lit window.
  - Zoomed out, a town is a little cluster of roofed houses that grows with it, instead of an emoji in a circle.
- **Death counter.** The top bar shows "☠ N fallen", everyone killed so far. Hover over it for each kingdom's share.
- **Calmer battles.** The screen is less cluttered in a big battle:
  - fewer and fainter wounded crosses (a cross is a wounded soldier walking home);
  - fewer fallen bodies, which fade in 6 seconds;
  - smaller artillery bursts, with fewer shells in the air.

## v0.10.2: diagonal roads, calmer screen
- **Roads run diagonally.** Staircase steps in a road are smoothed into straight diagonal lines.
- **More roads.** Civilians wear paths four times as fast as soldiers, tracks and roads form at lower traffic, and with two or more towns some civilians haul goods to the biggest town. Roads now grow between towns.
- **No more flickering people.** The dots drawn when zoomed out are a fixed sample that only changes in big steps, so people no longer blink in and out.
- **The land tooltip stays out of the way.** It shows only when you rest the mouse for a moment, and disappears after a few seconds or as soon as you move.
- **Death toned down.** There are fewer flashes, only some of the fallen stay on the ground (fainter, for 10 seconds), and battlefields leave brown churned ground instead of red.

## v0.10.1: battle artillery, and the fallen
- **Artillery** is a new unit type. It's a slow crew that kingdoms start recruiting once they have a capital.
  - Each crew fires at the most crowded enemy spot within 8 tiles.
  - The shot hits that tile and every tile round it, and the more crowded they are, the more die.
  - Packed lines suffer; thin, spread-out ones barely notice.
  - Crews stop and fire as soon as enemies come near rather than walking into melee, and melee troops (cavalry most of all) cut them down fast.
- **You see artillery fire:** dark shells on a high arc, then a burst of fire and smoke where they land.
- **Death is visible:** each fallen soldier flashes, then lies on the ground as a dark body for half a minute before fading.

## v0.10.0: free flow (no more bands)
- **No more bands.** Each kingdom's soldiers are one free-flowing crowd, and its civilians another. There are no flags, badges, band numbers, splitting or merging.
- **People go where they are needed.** Every couple of seconds each kingdom works out what needs people.
  - Soldiers go, in order: to your attack and hold markers; to relieve a siege; to drive out invaders; to hold their own sieges; to the fronts; to take the nearest enemy places and nearby provinces; and to guard the towns.
  - Civilians go to building sites, to towns ready for their next building, and out to settle new land, and rest in the towns.
  - The crowd fills the nearest, most urgent need first, and a need that has enough stops pulling more. The panel on the right lists what needs people now (click a line to look there).
- **Each unit type walks at its own speed.** Cavalry get there first.
- **Recruits** appear at your towns, forts and capital (more at bigger towns) and walk out to where they are needed.
- **No capital at the start.** A kingdom starts as a crowd of civilians and soldiers at its landing place, with nothing built there. The capital comes later, when a town grows rich (2,000 people and a market).
- **Every person is a dot, at every zoom.** Zoomed out you see a fair sample of them. Soldiers are in the kingdom's colour; civilians are a pale tint of it.
- Fewer things to click: lead the war with the Attack and Hold markers (keys 1 and 2) and the building tools.
- Wardens, the garrison, raids and flanking bands are gone with the bands. Raids and flanks will come back as jobs for cavalry.

## v0.9.1: sieges
- **Walls.** Towns, forts and capitals have walls. Soldiers just standing at them do little damage (a city's walls let through a tenth). Once the walls are breached, attackers can storm in.
- **Sieges.** A big enemy force that surrounds a place and outnumbers its defenders starts a siege. The besiegers build rams and catapults over time, more the more of them there are. The engines batter the walls and kill people inside. A place that is ringed round, or cut off from your kingdom, eats its food stores and then starves: its people die, its militia melts away and its walls fall faster. A town that falls to a siege is usually taken, not razed.
- **The story of a siege.** You get messages when a siege begins, when the place starves, when its walls are breached, when a relief army sets out, and when the siege is lifted or the place falls "after N days".
- **Generals commit.** Bands at a siege stay to see it through. Kingdoms send a relief army half again the besiegers' size to break sieges of their own places.
- **On the map:** a dashed siege ring in the besiegers' colour, tents, engines lobbing stones, and a banner (SIEGE / STARVING / BREACHED, day N) with bars for walls and food.
- **Fewer recruits:** armies fill up about half as fast.
- **Deadlier fighting:** soldiers do 50% more damage, so lines move more.
- **Attrition:** soldiers far from a town, fort or capital slowly waste away, more the further they are.
- **Help for the underdog:** a kingdom with less land than the others recruits faster (up to twice as fast) and takes less damage on its own land.

## v0.9.0: supply lines, raids, and fixes
- **Supply lines.** Soldiers draw supply along roads from your towns, capital and forts. Forts now act as depots: recruits march out of them and the wounded heal there. Bands far from all of these fight weaker, up to 40% weaker.
- **Raids.** Now and then generals send a band of riders deep into enemy land. They burn the fields round a poorly guarded town, then ride home, or flee if they meet a bigger force. You get a message when riders set out, or when enemy riders hit one of your towns. Any enemy soldiers standing on farmland now burn it.
- **Fixed: fleeing soldiers never came back.** Runners kept each other panicking and couldn't recover out of supply, so they ran for the capital forever and crowded into it. Now they catch their breath once away from the enemy and rally at once when they reach home.
- **Fixed: bands stuck at the capital.** At the soldier limit, no recruits come, so small bands waited at home forever. They now join the nearest proper band.
- **Fixed: too many flankers.** At most 2 bands per kingdom go round a flank at a time, and they go back to normal work once they get there.
- **Roads** are drawn as one thin, earth-coloured line through the middle. They no longer look like hollow chains.
- **Town buildings** show as small coloured letter tags after the town's name (F farmstead, I inn, M mill, $ market, S smithy). The old symbols showed as empty boxes on some computers.
- **Labels** no longer pile up on top of each other.

## v0.8.4: capitals come late, troops come from towns
- **A capital takes much longer.** Each kingdom starts as a camp of settlers. Its people spread out over open land, and hamlets grow where they go. Those hamlets trade and grow into towns. Only when one town becomes rich (2,000 people and a market) does it become the capital and the kingdom is founded. That takes about 7–8 minutes now (it was 1–3).
- **Troops refill from towns.** A band near one of your towns (or the capital) is refilled where it stands. The further it is, and especially beyond your border, the more of its recruits have to march out from the nearest town to reach it. Lines pushed far past your border are slow to recover their losses.
- Fixed: soldiers next to bandits or the dead no longer count as "far from any enemy" (they were marching off at double pace).
- The tick is cheaper again: about 15 ms in a 16-minute game.

## v0.8.3: faster
- The simulation runs about a quarter faster. In the same three-army battle a tick takes 11 ms (was 14.8). Late in a full game it takes about 27 ms (was 37) in the test runner, and a little less in the browser.
- How: bands far from any enemy move every other tick, twice as far (same pace, half the work); area sums skip empty ground and walk memory in order; morale reuses combat's sums; soldier totals are counted once a tick instead of twice.

## v0.8.2: wardens and blight
- **Wardens** 🏹: each kingdom keeps two small, quick bands of riders and archers who hunt bandits and the dead. They are three times as deadly against them, and they patrol between towns the rest of the time. Your main armies stay at the fronts unless a wild band is far too big for the wardens.
- **Blight**: war corrupts the land. Every death soaks into the ground there, so old battlefields turn a dark, sickly grey-purple that creeps outward and takes many minutes to fade. Farms wither on blighted ground and towns there grow more slowly. Where the blight runs deepest, the dead rise 💀 (and the wardens go after them).

## v0.8.1: flanking
- Soldiers attacked from more than one side take more damage: about a third more for each extra side, and about double when surrounded. Being flanked already hurt morale; now it costs lives too.
- Generals send some of their bands round the end of the enemy line instead of straight into it. They march round, come in from the side, then charge.
- On the map, a band going round a flank shows a sweeping arrow in its kingdom's colour, and its label reads "Turning their flank".
- Where a kingdom is already holding its own at a front, it sends one spare band round the enemy's flank to break the line.

## v0.8.0: a living kingdom
- Towns put up buildings as they grow: farmstead 🌾, inn 🍺, mill ⚙, market ⚖ and smithy ⚔. Workers walk over to build them ("Building an inn in Yarford"). Each one helps the town a little: more room, faster growth, more income or more recruits. You can see them after the town's name.
- Militias: when raiders or enemy soldiers come near a town, its people take up arms (a ring of pale figures round the town, marked ⚒). They fight anything in reach and go home when the danger has passed.
- Generals deal with threats inside their own land first: bandits, the dead, and enemy bands behind the border. They also react to smaller groups of bandits.
- Roads are drawn as clear joined lines. Paved roads are wider and paler.
- A big army held up behind a front spreads sideways into a longer line.
- Generals think every 2 seconds instead of 3, so they react faster.
- Rivers can be waded anywhere: slowly, and it is a bad place to fight. Fords are still the quicker crossing.
- The island is no longer perfectly even: each kingdom's corner has its own lie of the land.
- At most 10,000 soldiers per kingdom (was 15,000), to keep three kingdoms running smoothly.

## v0.7.0: three kingdoms and shifting alliances
- Three kingdoms now share a round island: Redmarch (red), Bluevale (blue) and Duskmoor (purple). Each starts 120° apart, with rivers running out from the middle between them.
- When one kingdom grows far stronger than the other two (soldiers plus land, 1.6×), the two weaker ones ally against it. Allies stop fighting each other and go after the strong one. The alliance lapses once the balance comes back, or after 15 minutes.
- A kingdom with no town and no soldiers falls, and its places go free. The last kingdom standing wins.
- The top bar shows your soldiers against the others, with a coloured power bar, and who is at war or allied. Settings lets you turn each other kingdom's generals on or off.
- Structures can stand closer together (5 tiles apart, towns 10).
- Fixed: soldiers piling up in the capital and never leaving. A crowded tile now always drains into emptier ones, and armies count as arrived when they reach their flag.

## v0.6.9: towns grow from people
- Your generals no longer decide "build a village here". Towns grow by themselves where people come and go: civilians (and a little, the camp followers of armies) leave footfall, and where enough piles up on your land away from other towns, a hamlet springs up.
- Civilians with nothing to build trade between your towns, wearing roads and growing hamlets along the way.
- Useless places are abandoned: towns that dwindle away, watchtowers far from any border, forts nobody mans far from any enemy. They are left as ruins.
- The undead 💀 may rise from lonely abandoned ruins and go after the living. Those they kill join them.
- Structures are drawn as buildings from a lower zoom, with scaffolding while they go up.

## v0.6.8: structures you can see, ruins and stone towers
- Zoom in and structures are built things: towns are clusters of houses that spread as they grow, forts are walled squares with corner towers and a gate (the walls rise side by side while being built), towers are blocks of wood, then stone.
- A fallen town is usually razed now (taken only 3 times in 10). Anything destroyed leaves ruins that crumble away over a few minutes; building there again starts half done.
- Watchtowers left in peace are rebuilt in stone, then taller: tougher, with longer reach and harder hits.
- The capital gets its name as soon as the kingdom is founded.

## v0.6.7: start with people, not a capital
- Each side starts as a ⛺ camp of settlers and soldiers. The camp is weak.
- The first town your people finish becomes your capital, and the kingdom is founded.
- The capital is your biggest town: when another town grows to half again as big, the court moves there and the old capital stays as a town.
- The top bar shows your capital's name; the capital's people count in People.

## v0.6.6: water and rock
- On the move soldiers flow like water: loose and spread out, streaming round obstacles, drawn as a drifting current of dots.
- In contact they set like rock: packed tight ranks, drawn as solid blocks. A packed line takes up to 30% less damage, so it holds against a loose rush.
- Battles are less bloody than before; numbers are a first guess.

## v0.6.5: provinces instead of resource points
- No more labelled resource spots. The whole map is cut into about 80 provinces, each with its own mix of food, ore and timber from its land (plains, hills, forest).
- Province borders are faint lines; hover the map to see a province's riches and who holds it.
- A province gets a name once people settle it, from its first town.
- Income and the recruit cap come from the riches of the land you hold. The panel shows your land's food, ore and timber.
- Wider river crossings, more fords and lower mountains: fewer hard chokepoints.

## v0.6.4: forming up, and battles worth watching
- Bands form up a few tiles short of the enemy and charge together instead of streaming in.
- Soldiers are drawn in little ranks and files; route arrows only for the army you select.
- Forts go up a little behind places where fighting has gone on for a while (not at random on the border).
- Bandits who raid an unguarded town for a minute take it over: a bandit town ☠. Take it back with soldiers.
- More watchtowers, right on the border.
- Fewer, bigger deserter groups; rebellions half as likely.

## v0.6.3: battles that manage themselves, and a faster game
- Bands see enemies and bandits within 12 tiles and engage, hold or fall back by the local odds; friends nearby join in.
- The generals reinforce fronts where they are outnumbered, meet attacks on their border in force, and push for land sooner.
- Fewer soldiers (15,000 a side at most), more fighting and more deaths.
- About 2.5× faster late in a game: bands stay compact (reinforcements join them where they are), and empty unit types are skipped.
- Land pays out over a wider area but with diminishing returns; towns hold more land round them.
- Bands no longer cross the map to guard a far-off village.
- The update box no longer asks you to restart the launcher when only the version number changed.

## v0.6.2: bandits
- A third force, the wild: bandits (dark marks, grey ☠ badge, ⛺ camp) fight anyone near them.
- Soldiers routing far from home may desert and turn bandit; deserters who meet a big band of their old kingdom come back.
- Outlaw camps appear in the wilds from minute 5.
- Bandits raid the richest, least guarded town in reach: they steal people and burn farms. Your generals hunt them; your workers run from them.

## v0.6.1: the wounded
- 40% of soldiers lost in a fight are only wounded. They walk (pale crosses) to the nearest town or the capital, heal there and rejoin a band.
- Enemies who catch the wounded on the way cut them down.
- Top bar shows ✚ wounded; hover for how many have healed and gone back.

## v0.5.0: a kingdom, not a match
- Many small bands instead of a few big armies; they march in formation for goals and otherwise pick their own work.
- Workers ⚒: your people come out of the capital and your towns and build villages, watchtowers, border forts and roads on their own. They run from enemies.
- Watchtowers 🗼 (new tool, key 5; Remove is now key 6).
- Towns and forts get names once people have lived there a minute.
- Rebellion (on by default, Settings or `?rebels=off`): big towns far from the capital or cut off may rise up ✊. Free towns shoot at everyone; take them back with soldiers.
- Towns are taken, not razed, when they fall to the enemy.
- The court moves: if your capital falls, your biggest town becomes the new capital. You lose only when no town is left.
- The generals push the border (the nearest enemy building) instead of rushing the capital.
- Years and seasons in the top bar (one season a minute).
- At most 40,000 soldiers per side, to keep the game fast.

## v0.4.0: living land
- Towns grow: village, town, city. People grow while the town is in supply, toward the room its farms give, and bring recruits and a bigger army cap.
- Towns farm the open plains round them (striped fields); farms burn when the land falls to the enemy.
- Busy paths become tracks, then roads: faster marching, and new routes follow them.
- Forts get stronger while soldiers stay at them: palisade, stone fort, citadel (more damage cut, stronger tower, more hp).
- Top bar shows people; side panel lists your towns and forts.
- Fix: a garrison you led away by hand now goes back to the capital a minute after it arrives (or at once with L).

## v0.3.0: goals, not micromanagement
- Your generals lead your armies; you set goals (attack here, hold here) and order forts and towns.
- Forts and towns, built by soldiers on site; the generals also build them on their own.
- Morale and rout: losing soldiers break, run home and rally.
- Readable screen: army badges with size, task and an arrow; glowing front line; battle markers; calmer territory; clickable messages; tips; tools bar.
- Version number shown in the game.

## v0.2.0: unit types and regions
- Swordsmen, spearmen, archers and cavalry, each its own density layer.
- Resource regions (farmland, mines, timber) instead of capture points.
- Armies march as blocks; multi-select and group moves; rewritten AI; combat effects.

## v0.1.0: first playable
- Density-field armies on a 256 × 256 map, combat, territory, supply, nodes, capitals, stand-in AI, 2D view.
- One-button launcher that keeps the game up to date.
