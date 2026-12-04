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

The match starts with the computer playing **both** sides so the fronts form by themselves. The moment you give an order, your side (red, on the left) is yours.

- **Armies** are the unit you command. Each has a flag; its soldiers walk to the flag as a block and spread out around it. New recruits from your capital go to the armies whose **recruit share** is Normal or Priority (Priority gets twice as many).
- **Unit types**: ⚔ swordsmen (all-round), ↑ spearmen (stop cavalry), ➶ archers (shoot 4 tiles over your front line, weak up close), ♞ cavalry (fast, charge hard, beat archers, die on spears). Zoomed in: swords are squares, spears tall bars, archers small dots, cavalry wide blocks.
- **Click** a flag or a crowd of your soldiers to select that army (or click it in the panel on the right). **Drag a box** or **Shift+click** to select several; **Q** selects every army; double-click selects all armies on screen. **Right-click** to send them: they stop to fight any enemy they meet (attack-move). Several armies spread out side by side into a line facing where you clicked. **Shift+right-click** marches through without stopping until they arrive.
- **Panel** for one army: how many of each type, a **Detach** button that turns that type into its own army (send the cavalry round a flank), and the **recruit recipe** (− / + per type, or presets like Shield wall and Bowmen) that decides what new recruits will be.
- **B** then click: plant a new army flag (it starts empty and fills with recruits). **E** splits the selected army in half. **R** then click another army: merge into it. **X** sends an army home to the garrison. **V** cycles its recruit share (off / normal / priority).
- **1–9** select army 1–9 (press twice to jump to it, Shift adds). **Tab** next army. **H** the garrison.
- **Camera**: WASD, arrows, screen edges or middle-drag to pan; mouse wheel to zoom; **M** shows the whole map; click the minimap to look, right-click it to send the selected armies.
- **Time**: Space pauses (you can still give orders); **-** and **=** change the speed (½×, 1×, 2×, 4×).

**What matters:**
- **Regions** (gold outlines with a name): 🌾 farmland, ⛏ mines, 🌲 timber. A region pays you by how much of its ground is your territory *joined to your capital*: more recruits per second and a higher army cap. Timber also lets you dig in faster. The bar under the name shows who holds how much. Plain land joined to your capital pays a little too.
- **Territory** (tinted ground) belongs to whoever has clearly more soldiers nearby. Soldiers outside your supply (your territory joined to the capital, plus a few tiles) slowly waste away, so a surrounded pocket collapses.
- **Fighting** happens wherever the two sides touch. Only the front ranks fight, so a deep army doesn't hit harder, it lasts longer. Forest and hills defend well; fords and marsh are bad places to be attacked. Mix types: spears in front of archers, cavalry on the flanks.
- **Digging in**: soldiers that stay on their own ground dig in over a minute (brown earthworks) and take up to 40% less damage.
- **Win** by destroying the enemy capital. Its towers shoot nearby attackers.

### Address options

Add these to the address, e.g. `http://localhost:5173/?seed=7&ai=enemy`:

- `?seed=7`: a particular map (otherwise random each match).
- `?ai=enemy`: you are in control from the start. `?ai=both`: watch two AIs, never hands over. `?ai=none`: no AI at all.
- `?side=1`: play blue instead of red.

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
