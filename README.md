# RTS 2D

A single-player real-time strategy game about **huge armies**: tens of thousands of soldiers pour out of two capitals, collide into fronts, dig in, and grind. Top-down 2D, runs in the browser.

Soldiers are not simulated one by one. Each army is a *density field* on the map grid ("how many of this army stand on each tile"), so 100,000 soldiers cost about the same as 10,000. See PLAN.md for the design, HANDOFF.md for where things stand.

## Playing

**One button:** double-click **`Play (Windows).bat`** (Windows) or **`Play (Mac).command`** (Mac). It checks that Node.js and git are installed (and opens their download pages if not), gets the latest version, installs what it needs and opens the game in your browser. Close the black window to stop the game.

- The launcher also works on its own: put it in any folder (e.g. your Desktop) and double-click it. The first time, it downloads the game into a folder called `RTSgame2` next to it.
- Mac, first time only: if macOS says the file "cannot be opened", right-click it, choose **Open**, then **Open** again.

- **The first time** it runs, the launcher puts an **RTS 2D** button on your desktop. From then on, just double-click that.
- **Updates are automatic.** Every time you start the game it downloads the newest version of the main branch on GitHub (whatever we have merged), installs any new libraries, then opens the game. While you play, the game checks every few minutes; when something new has been merged, a green box in the bottom-right corner offers **Update now** (this restarts the match). If an update needs new libraries, the box asks you to close the black window and press the button again.
- If you have edited files yourself, it does not update, so your edits are safe; it tells you how to discard them.

Without the launcher: open a terminal in this folder and run `npm install` once, then `npm run play`.

### How to play

It is part strategy game, part god game. **Your generals lead your armies on their own**; you tell them what you want.

- **Goals** (buttons at the bottom, or keys): **1 ⚔ Attack here** and **2 🛡 Hold here**, then click the map. Your generals send enough armies; they clear an attack marker once the ground is yours, and armies holding a spot dig in and build a fort.
- **Buildings**: **3 🏰 Build fort** (soldiers near it take less damage, its tower shoots) and **4 🏠 Build town** (more recruits per second, a bigger army cap and supply, while it is joined to your capital). Your soldiers build them; the ring round the icon shows progress. Your generals also start towns in regions you hold.
- **5 🗼 Watchtower**: claims a little land and shoots enemies near it.
- **6 ✖ Remove** a goal or a building (or use ✖ in the side panel).
- **Lead an army yourself**: click its badge (or drag a box round several), then **right-click** where it should go. It shows ✋ and the generals leave it alone until a minute after it arrives. **L** hands it back at once.

**The land comes to life:** finished villages grow into towns and cities as their people grow (the number under a town is its people). They farm the open plains round them (striped fields). Paths your soldiers use a lot become tracks, then roads, and armies march faster on them. Soldiers who stay at a fort strengthen it from palisade to stone fort to citadel (I, II, III under the icon).

**A kingdom, not a match:** your soldiers are many small bands (numbered badges); your **workers** (brown ⚒ badges) are your people, out building villages, watchtowers, border forts and roads on their own, and running from enemies. Towns and forts get names once people have lived there a while. Big towns far from the capital, or cut off, may **rebel** ✊ (turn it off under Settings, or `?rebels=off`): a free town shoots at everyone until soldiers take it. If your capital falls, the court moves to your biggest town; you only lose when you have no town left. Time runs in years and seasons (top bar).

**Reading the map:**
- Each **badge** is an army: number and soldiers. Yours also say what they are doing ("Taking Ashby vale", "Holding the line"); a dashed arrow shows where they are going.
- The **glowing yellow line** is the front. **⚔** marks a battle; the bar under it shows who has more soldiers there.
- **Tinted ground** is territory; the line is the border between the two sides. Gold outlines are **regions** (🌾 farmland, ⛏ mines, 🌲 timber); held and joined to your capital they bring recruits.
- **Pale, scattered soldiers are running away**: outnumbered, attacked from two sides or cut off, they break and run home, then rally.
- Top bar: soldiers you v enemy, recruits per second (hover to see where they come from), regions, towns and forts, capitals. Messages appear at the top; click one to look there.
- **Win** by taking the enemy capital and every enemy town.

**Camera**: WASD, arrows, screen edges or middle-drag to pan; wheel to zoom; **M** whole map; **Tab** next army; **Space** pause; **-** / **=** speed.

### Address options

Add these to the address, e.g. `http://localhost:5173/?seed=7&ai=enemy`:

- `?seed=7`: a particular map (otherwise random each match).
- `?ai=manual`: your generals stay out of it; you lead every army yourself. `?ai=none`: no enemy either.
- `?side=1`: play blue instead of red.
- `?rebels=off`: towns never rebel.

## Other commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs the automated tests. |
| `npm run headless` | AI against AI without a browser, a line per minute (`-- --minutes 10 --seed 7`). |
| `npm run headless -- --determinism` | Checks that the same seed gives exactly the same match. |
| `npm run headless -- --bench` | 50,000 v 50,000 soldiers collide (240 s); prints ms per tick. |
| `npm run typecheck` | Type-checks everything. |
| `npm run dev` | Starts the game without updating first. |

## Layout

- `src/sim`: the simulation. Runs headless in Node; never imports the renderer or browser APIs.
- `src/render` and `src/main.ts`: the 2D canvas view, input and panels. Only read simulation state; orders go through commands.
- `src/data/game.json`: every tunable number.
- `scripts`: headless tools. `tests`: automated tests.
