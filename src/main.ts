// Browser entry point: game loop, input, top bar, side panel.
// The simulation runs at a fixed 10 ticks per second; orders are queued and
// handed to the next tick, so a match can always be replayed from its seed
// and orders.
//
// The player mostly sets goals (attack here, hold here, build a fort or a
// town) and the generals carry them out. Any army can still be taken over:
// select it and right-click.

import { rulerTitle, TEMPER_TEXT } from './sim/rulers';
import { cfg, K, KIND, seasonAt, TPS } from './sim/config';
import { createState, KINGDOM_NAMES, SIDES, type Army, type Side } from './sim/state';
import { step } from './sim/sim';
import { armyCentre, zoneRadius, type Command } from './sim/armies';
import { routingShare } from './sim/morale';
import { structureName } from './sim/structures';
import { armyColor, drawMinimap, KIND_ICON, SIDE_CSS, SIDE_RGB, View, type Camera } from './render/view';
import { startUpdateCheck } from './render/updateCheck';
import { lightning, skyIcon, weather } from './render/sky';
import { weatherEffect } from './sim/weather';
import { cueFor, Sound } from './sound';
import { loadGame, saveGame, saveInfo, type Slot } from './save';
import { championTitle } from './sim/champions';
import { chartsHtml, drawCharts, drawTimelapse, entriesHtml, greatBattlesHtml, playTimelapse, summaryLine, timelapseHtml, timelapsePlaying } from './chronicleUi';
import type { ChronicleEntry } from './sim/chronicle';
import pkg from '../package.json';
import { showNews } from './news';

/** Version of this build (package.json); bumped every iteration, see CHANGELOG.md. */
const VERSION = `v${pkg.version}`;
document.title = `RTS 2D ${VERSION}`;

// ---------- Setup from the address bar ----------
const params = new URLSearchParams(location.search);
// ?load=manual or ?load=auto: carry on a saved game (then forget the flag, so reloading starts afresh).
const loadSlot = params.get('load') as Slot | null;
const loaded = loadSlot === 'manual' || loadSlot === 'auto' ? await loadGame(loadSlot).catch(() => null) : null;
if (loadSlot) {
  params.delete('load');
  if (loaded) {
    params.set('seed', String(loaded.state.seed));
    params.set('side', String(loaded.me));
  }
  history.replaceState(null, '', `?${params.toString()}`);
}
const seed = loaded ? loaded.state.seed : params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 1e6);
const me: Side = loaded ? loaded.me : params.get('side') === '1' ? 1 : params.get('side') === '2' ? 2 : 0;
/** The other two kingdoms. */
const others = SIDES.filter((sd) => sd !== me);
// ?ai=manual: you command every army yourself. ?ai=none: the others stand still too.
const aiMode = params.get('ai') ?? 'both';
const startAi = SIDES.map(() => true);
if (aiMode === 'manual' || aiMode === 'enemy' || aiMode === 'none') startAi[me] = false;
if (aiMode === 'none') for (const o of others) startAi[o] = false;
/** A kingdom's name in its colour. */
const kname = (sd: Side) => `<b style="color:${SIDE_CSS[sd]}">${KINGDOM_NAMES[sd]}</b>`;

const state = loaded ? loaded.state : createState({ seed, ai: startAi, rebellion: params.get('rebels') !== 'off', mapKind: params.get('map') });
// Difficulty: ?difficulty=easy|normal|hard, else the last one chosen in Settings. Sets every other kingdom's strength.
const levelOf = (id: string | null) => cfg.difficulty.levels.find((l) => l.id === id);
if (!loaded) {
  const lv = levelOf(params.get('difficulty')) ?? levelOf(localStorage.getItem('rts2d.difficulty'));
  if (lv && lv.strength !== 1) for (const o of others) state.sides[o].strength = lv.strength;
}
/** The difficulty level now in play, from the other kingdoms' strength. */
const difficultyNow = () => {
  const v = state.sides[others[0]].strength ?? 1;
  return cfg.difficulty.levels.reduce((b, l) => (Math.abs(l.strength - v) < Math.abs(b.strength - v) ? l : b));
};
// ?warp=300: for testing, play the first 300 seconds at once before the game shows (slow: a few seconds per minute).
if (!loaded && params.has('warp')) for (let i = Number(params.get('warp')) * TPS; i > 0; i--) step(state);
const view = new View(state);
// In development, the state is on window.rts for poking at from the browser console.
if (import.meta.env.DEV) Object.assign(window, { rts: state, rtsView: view });
if (loaded) setTimeout(() => toast(`Welcome back: ${loaded.label}.${loaded.version !== VERSION ? ` (Saved with ${loaded.version}; this is ${VERSION}, so some things may differ.)` : ''}`), 400);
else if (loadSlot) setTimeout(() => toast('That saved game could not be found: a new game has begun.'), 400);
if (!loaded) {
  const k = cfg.mapKinds.find((m) => m.id === state.map.kind);
  if (k) setTimeout(() => toast(`${k.name}: ${k.blurb}`), 300);
}
const size = state.map.size;
view.sky.on = localStorage.getItem('rts2d.sky') !== 'off';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const mini = document.getElementById('minimap') as HTMLCanvasElement;
const miniCtx = mini.getContext('2d')!;
const topbar = document.getElementById('topbar')!;
const panel = document.getElementById('panel')!;
const toastBox = document.getElementById('toast')!;
const help = document.getElementById('help')!;
const toolsBox = document.getElementById('tools')!;
const endBox = document.getElementById('end')!;
const chronBox = document.getElementById('chron')!;
const hover = document.getElementById('hover')!;

const home = state.map.bases[me];
const cam: Camera = { x: home.x + (me === 0 ? 40 : -40), y: home.y, zoom: 4 };
// ?cam=x,y,zoom: for testing, start the camera there.
{
  const c = params.get('cam')?.split(',').map(Number);
  if (c && c.length === 3 && c.every(Number.isFinite)) [cam.x, cam.y, cam.zoom] = c;
}
let W = 0;
let H = 0;
let dprScale = 1;
function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  dprScale = dpr;
}
window.addEventListener('resize', resize);
resize();

// ---------- Orders, tools and selection ----------
const queue: Command[] = [];
const selected = new Set<number>();
type Tool = 'none' | 'attack' | 'hold' | 'fort' | 'town' | 'tower' | 'remove';
let tool: Tool = 'none';
const TOOLS: { tool: Tool; icon: string; name: string; key: string; tip: string }[] = [
  { tool: 'attack', icon: '⚔', name: 'Attack here', key: '1', tip: 'Your generals send armies until they win the ground there.' },
  { tool: 'hold', icon: '🛡', name: 'Hold here', key: '2', tip: 'Armies go there, spread into a line, dig in and build a fort.' },
  { tool: 'fort', icon: '🏰', name: 'Build fort', key: '3', tip: 'A fort: soldiers near it take less damage, its tower shoots.' },
  { tool: 'town', icon: '🏠', name: 'Build town', key: '4', tip: 'A town: more recruits and supply, if joined to your capital.' },
  { tool: 'tower', icon: '🗼', name: 'Watchtower', key: '5', tip: 'A watchtower: claims a little land and shoots enemies near it.' },
  { tool: 'remove', icon: '✖', name: 'Remove', key: '6', tip: 'Click a goal marker or one of your buildings to remove it.' },
];

function order(c: Command): void {
  queue.push(c);
}
function myArmies(): Army[] {
  return state.armies.filter((a) => a.side === me);
}
function selectedArmies(): Army[] {
  return [...selected].map((id) => state.armies.find((a) => a.id === id && a.side === me)).filter((a): a is Army => !!a);
}
function select(id: number | null, add = false): void {
  if (!add) selected.clear();
  if (id !== null) {
    if (add && selected.has(id)) selected.delete(id);
    else selected.add(id);
  }
  panelDirty = true;
}
function setTool(t: Tool): void {
  tool = tool === t ? 'none' : t;
  canvas.classList.toggle('placing', tool !== 'none');
  renderTools();
  panelDirty = true;
}

/** Take the selected armies over and send them; several spread into a line across the direction of travel. */
function moveSelected(x: number, y: number, march: boolean): void {
  const list = selectedArmies();
  if (!list.length) return;
  const md = march ? 'move' : 'attack';
  if (list.length === 1) {
    order({ type: 'move', side: me, army: list[0].id, x, y, mode: md, manual: true });
    return;
  }
  const cs = list.map((a) => armyCentre(state, a));
  const gx = cs.reduce((p, c) => p + c.x, 0) / cs.length;
  const gy = cs.reduce((p, c) => p + c.y, 0) / cs.length;
  let dx = x - gx;
  let dy = y - gy;
  const m = Math.hypot(dx, dy) || 1;
  dx /= m;
  dy /= m;
  const px = -dy;
  const py = dx;
  const line = list.map((a, k) => ({ a, side: (cs[k].x - gx) * px + (cs[k].y - gy) * py })).sort((p, q) => p.side - q.side);
  const widths = line.map(({ a }) => Math.max(3, zoneRadius(a) * 1.6));
  const total = widths.reduce((p, q) => p + q, 0);
  let at = -total / 2;
  line.forEach(({ a }, k) => {
    const off = at + widths[k] / 2;
    at += widths[k];
    const tx = Math.max(0.5, Math.min(size - 0.5, x + px * off));
    const ty = Math.max(0.5, Math.min(size - 0.5, y + py * off));
    order({ type: 'move', side: me, army: a.id, x: tx, y: ty, mode: md, manual: true });
  });
}

function useTool(x: number, y: number): void {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  if (tool === 'attack' || tool === 'hold') {
    if (state.sides[me].goals.length >= cfg.goals.max) toast(`At most ${cfg.goals.max} goals. Remove one first (6).`);
    else order({ type: 'goal', side: me, kind: tool, x, y });
  } else if (tool === 'fort' || tool === 'town' || tool === 'tower') {
    const c = cfg.structures;
    const n = state.structures.filter((t) => t.side === me && t.kind === tool && !t.rebel).length;
    if (n >= c[tool].max) toast(`At most ${c[tool].max} ${tool}s.`);
    else if (state.structures.some((t) => Math.hypot(t.x - x, t.y - y) < c.minSpacing)) toast('Too close to another building.');
    else order({ type: 'build', side: me, kind: tool, x, y });
  } else if (tool === 'remove') {
    let best: { id: number; d: number } | null = null;
    for (const g of state.sides[me].goals) {
      const d = Math.hypot(g.x - x, g.y - y);
      if (d < 5 && (!best || d < best.d)) best = { id: g.id, d };
    }
    for (const t of state.structures) {
      if (t.side !== me) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < 4 && (!best || d < best.d)) best = { id: t.id, d };
    }
    if (best) order({ type: 'remove', side: me, id: best.id });
  }
}

// ---------- Simulation loop ----------
let paused = false;
// After an update, a panel lists what changed since the version last played; the game waits behind it.
if (showNews(document.getElementById('news')!, VERSION, () => (paused = false))) paused = true;
const SPEEDS = [0.5, 1, 2, 4];
/** When the sim last could not keep up with the speed asked for (shown in the top bar). */
let behindAt = -1e9;
let speedIdx = 1;
let acc = 0;
let last = performance.now();
let fpsFrames = 0;
let fpsTime = 0;
let fps = 0;
let simMs = 0;

function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime >= 1) {
    fps = fpsFrames / fpsTime;
    fpsFrames = 0;
    fpsTime = 0;
  }
  if (!paused && !state.outcome) acc += dt * SPEEDS[speedIdx];
  if (paused && queue.length) acc = Math.max(acc, 1 / TPS);
  // Step the sim within a time budget, so drawing stays smooth when the sim
  // cannot keep up (the game then runs slower than the speed asked for).
  let steps = 0;
  const budget = cfg.speed.frameBudgetMs;
  while (acc >= 1 / TPS && steps < 8 && (steps === 0 || performance.now() - now < budget)) {
    const t0 = performance.now();
    step(state, queue.splice(0));
    simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
    acc -= 1 / TPS;
    steps++;
    afterTick();
  }
  // Behind: let the backlog go rather than run to catch up.
  if (acc > 2 / TPS) {
    acc = 0;
    behindAt = now;
  }
  panCamera(dt);
  followCamera(dt, now);
  view.draw(ctx, cam, W, H, dprScale, me, selected, now / 1000);
  drawBox();
  drawMinimap(miniCtx, view, state, cam, W, H, mini.width);
  updateHud();
  updateChronicle();
  if (now - lastSound > 250) {
    lastSound = now;
    const wx = view.sky.on ? weather(state.tick) : { rain: 0, snow: 0 };
    sound.ambience(fightingInView(), wx.rain, wx.snow, !paused && !state.outcome);
  }
  // Thunder after each lightning strike: sooner and louder when it struck in view.
  const bolt = view.sky.on && !paused ? lightning(state) : null;
  if (bolt && bolt.id !== lastBolt) {
    lastBolt = bolt.id;
    const near = Math.abs(bolt.x - cam.x) * cam.zoom < W / 2 && Math.abs(bolt.y - cam.y) * cam.zoom < H / 2;
    sound.thunder(near ? 0.15 + Math.random() * 0.4 : 0.8 + Math.random() * 1.2, near ? 1 : 0.5);
  }
  if (!paused && !state.outcome && now - lastAutosave > cfg.save.autosaveSeconds * 1000) {
    lastAutosave = now;
    void save('auto');
  }
  requestAnimationFrame(frame);
}

// ---------- Messages ----------
const lastHeld = state.regions.map((r) => r.held[me] >= 0.5);
const foeHeld = (r: { held: number[] }) => others.some((o) => r.held[o] >= 0.5);
const lastFoeHeld = state.regions.map((r) => foeHeld(r));
let lastCapitalAlert = -1e9;
let lastCapHp = state.sides[me].capitalHp;
const breaking = new Set<number>();
/** As a year ends, a short account of it: battles fought, towns taken, how each kingdom's land changed. */
function yearReview(): void {
  const k = cfg.kingdom;
  const year = k.secondsPerSeason * k.seasons.length * TPS;
  if (state.tick === 0 || state.tick % year !== 0) return;
  const from = state.tick - year;
  const n = Math.round(state.tick / year);
  const ev = state.chronicle.entries.filter((e) => e.tick >= from);
  const battles = ev.filter((e) => e.kind === 'battle').length;
  const taken = ev.filter((e) => e.kind === 'war' && /takes|burnt/.test(e.text)).length;
  const samples = state.chronicle.samples;
  const then = samples.find((p) => p.tick >= from);
  const now = samples.at(-1);
  const land = then && now ? SIDES.filter((sd) => !state.sides[sd].fallen).map((sd) => { const d = now.land[sd] - then.land[sd]; return `${KINGDOM_NAMES[sd]} ${d >= 0 ? '+' : ''}${d}`; }).join(', ') : '';
  const pushes = ev.filter((e) => e.kind === 'push').length;
  const raids = ev.filter((e) => e.kind === 'raid').length;
  const war = battles || taken || pushes || raids ? `${battles} battle${battles === 1 ? '' : 's'}, ${taken} town${taken === 1 ? '' : 's'} taken or burnt${pushes ? `, ${pushes} breakthrough${pushes === 1 ? '' : 's'}` : ''}${raids ? `, ${raids} raid${raids === 1 ? '' : 's'}` : ''}` : 'a year of peace';
  // Veterans standing in each kingdom's armies (★).
  const vets = SIDES.filter((sd) => !state.sides[sd].fallen).map((sd) => [sd, state.armies.reduce((v, a) => v + (a.side === sd ? a.counts[KIND.VETERAN] : 0), 0)] as const).filter(([, v]) => v >= 1);
  const vet = vets.length ? ` Veterans: ${vets.map(([sd, v]) => `${KINGDOM_NAMES[sd]} ★${Math.round(v)}`).join(', ')}.` : '';
  const flood = ev.some((e) => e.kind === 'weather') ? ' The rivers flooded.' : '';
  // The bloodiest battle of the year, by name.
  const big = ev.filter((e) => e.kind === 'battle' && (e.dead ?? 0) > 0).sort((a, b) => (b.dead ?? 0) - (a.dead ?? 0))[0];
  const bloodiest = big ? ` Bloodiest: ${(big.name || 'a battle in the wilds').replace(/^The /, 'the ')} (${Math.round(big.dead ?? 0).toLocaleString('en')} fell${big.held !== undefined && big.held >= 0 ? `, ${KINGDOM_NAMES[big.held]} held the field` : ''}).` : '';
  toast(`📜 Year ${n} is over: ${war}.${bloodiest}${land ? ` Land: ${land} tiles.` : ''}${vet}${flood}`);
}

/** The weather's effects now, when there are any, for the top bar. */
function weatherLine(tick: number): string {
  const e = weatherEffect(tick);
  const parts: string[] = [];
  const move = e.move * cfg.kingdom.seasonMove[seasonAt(tick)];
  if (move < 0.97) parts.push(`march ${Math.round(move * 100)}%`);
  if (e.ranged < 0.97) parts.push(`arrows ${Math.round(e.ranged * 100)}%`);
  if (e.range < 0.97) parts.push(`range ${Math.round(e.range * 100)}%`);
  if (weather(tick).rain >= cfg.weather.floodAt && seasonAt(tick) !== 3) parts.push('rivers in flood');
  if (!parts.length) return '';
  return ` <span style="color:#9fb8c8" title="What night, the season and the weather do to every kingdom's soldiers right now: marching pace, arrow and catapult damage and range, and whether the rivers are in flood (only bridges cross them easily)">${parts.join(' · ')}</span>`;
}

/** A big battle just ended: a card with what each kingdom lost and who held the field. */
let reportEl: HTMLDivElement | null = null;
let reportTimer = 0;
function battleReports(): void {
  for (let n = state.chronicle.entries.length - 1, seen = 0; n >= 0 && seen < 20; n--, seen++) {
    const e = state.chronicle.entries[n];
    if (e.kind !== 'battle' || e.endedAt !== state.tick || !e.losses || (e.dead ?? 0) < cfg.chronicle.memorialDeaths) continue;
    showReport(e);
  }
}
function showReport(e: ChronicleEntry): void {
  reportEl?.remove();
  const losses = e.losses ?? [];
  const most = Math.max(1, ...losses);
  const rows = SIDES.filter((sd) => (losses[sd] ?? 0) > 0)
    .sort((a, b) => losses[b] - losses[a])
    .map((sd) => `<div class="rrow"><span style="color:${SIDE_CSS[sd]}" title="${e.guards?.includes(sd) ? 'Its Guard (veterans) fought here' : ''}">${KINGDOM_NAMES[sd]}${e.guards?.includes(sd) ? ' ★' : ''}</span><span class="rbar"><span style="width:${Math.round((100 * losses[sd]) / most)}%;background:${SIDE_CSS[sd]}"></span></span><span>${Math.round(losses[sd]).toLocaleString()}</span></div>`)
    .join('');
  const held = e.held !== undefined && e.held >= 0 ? `<div class="rheld"><span style="color:${SIDE_CSS[e.held]}">${KINGDOM_NAMES[e.held]}</span> held the field${e.held === me ? ' 🎉' : ''}</div>` : '<div class="rheld">No one holds the field.</div>';
  const d = document.createElement('div');
  d.id = 'report';
  d.title = 'Click to look';
  d.innerHTML = `<div class="rhead">⚔ ${e.name || 'A battle in the wilds'}</div><div class="muted">${calendar(e.tick) === calendar(e.endedAt ?? state.tick) ? calendar(e.tick) : `${calendar(e.tick)} to ${calendar(e.endedAt ?? state.tick)}`} · ${Math.round(e.dead ?? 0).toLocaleString()} fell</div>${rows}${held}`;
  d.onclick = () => {
    cam.x = e.x;
    cam.y = e.y;
    cam.zoom = Math.max(cam.zoom, 5);
    d.remove();
  };
  document.body.appendChild(d);
  reportEl = d;
  clearTimeout(reportTimer);
  reportTimer = window.setTimeout(() => d.remove(), cfg.chronicle.reportSeconds * 1000);
}

function afterTick(): void {
  yearReview();
  battleReports();
  for (const e of state.events)
    if (e.side === me) {
      toast(e.text, e);
      const c = cueFor(e.text);
      if (c) sound.cue(c);
    }
  state.regions.forEach((r, k) => {
    const reg = state.map.regions[k];
    const mine = r.held[me] >= 0.5;
    const theirs = foeHeld(r);
    // Only named (settled) provinces are worth a message.
    if (reg.name && theirs && !lastFoeHeld[k] && lastHeld[k]) toast(`${reg.name} has fallen to the enemy!`, reg);
    lastHeld[k] = mine;
    lastFoeHeld[k] = theirs;
  });
  const hp = state.sides[me].capitalHp;
  if (hp < lastCapHp - 0.01 && state.tick - lastCapitalAlert > 20 * TPS) {
    toast('Your capital is under attack!', home);
    lastCapitalAlert = state.tick;
  }
  lastCapHp = hp;
  if (state.tick % 10 === 0)
    for (const a of myArmies()) {
      const r = routingShare(state, a);
      if (r > 0.3 && !breaking.has(a.id)) {
        breaking.add(a.id);
        toast(`${a.garrison ? 'The garrison' : `${a.warden ? 'Wardens' : 'Army'} ${a.label}`} is breaking and running home!`, armyCentre(state, a));
      } else if (r < 0.1) breaking.delete(a.id);
    }
  for (const id of [...selected]) if (!state.armies.some((a) => a.id === id)) selected.delete(id);
  if ((state.outcome || state.sides[me].fallen) && endBox.hidden && !endShown) {
    endShown = true;
    showEnd();
  }
}

/** A message; click it to look at where it happened. */
/** Every message shown, newest last, for the news log (L). */
const newsLog: { tick: number; text: string; x?: number; y?: number }[] = [];
const logBox = document.createElement('div');
logBox.id = 'log';
logBox.hidden = true;
document.body.appendChild(logBox);
function toggleLog(): void {
  logBox.hidden = !logBox.hidden;
  if (!logBox.hidden) renderLog();
  panelDirty = true;
}
function renderLog(): void {
  if (logBox.hidden) return;
  const rows = newsLog
    .slice()
    .reverse()
    .map((m, k) => `<div class="lrow${m.x !== undefined ? ' look' : ''}" data-k="${newsLog.length - 1 - k}"><span class="muted">${calendar(m.tick)} ·</span> ${m.text.replace(/</g, '&lt;')}</div>`)
    .join('');
  logBox.innerHTML = `<div class="lhead"><b>📰 News</b><span class="muted">last ${newsLog.length} · click one to look</span><button data-logx>Close (L)</button></div><div class="lbody">${rows || '<div class="muted">No news yet.</div>'}</div>`;
}
logBox.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el.closest('[data-logx]')) {
    toggleLog();
    return;
  }
  const row = el.closest<HTMLElement>('.lrow');
  const m = row ? newsLog[Number(row.dataset.k)] : undefined;
  if (m && m.x !== undefined && m.y !== undefined) {
    cam.x = m.x;
    cam.y = m.y;
    cam.zoom = Math.max(cam.zoom, 5);
  }
});

function toast(text: string, at?: { x: number; y: number }): void {
  newsLog.push({ tick: state.tick, text, x: at?.x, y: at?.y });
  if (newsLog.length > cfg.ui.newsLogSize) newsLog.splice(0, newsLog.length - cfg.ui.newsLogSize);
  renderLog();
  const d = document.createElement('div');
  d.textContent = text;
  if (at) {
    d.style.pointerEvents = 'auto';
    d.style.cursor = 'pointer';
    d.title = 'Click to look';
    d.onclick = () => {
      cam.x = at.x;
      cam.y = at.y;
      cam.zoom = Math.max(cam.zoom, 5);
    };
  }
  toastBox.appendChild(d);
  setTimeout(() => d.remove(), 6000);
  while (toastBox.children.length > 5) toastBox.firstChild!.remove();
}

// ---------- Camera ----------
const keys = new Set<string>();
let mouseX = -1;
/** When the mouse last moved: the land tooltip shows only after it rests a moment, and not for long. */
let lastMove = -1e9;
let mouseY = -1;
// ---------- Follow the action ----------
// F or 🎥: the camera glides on its own to where the story is: the battle
// being fought, the latest big moment, a champion. Any pan stops it.
let follow = false;
let followAt = -1e9;
let followTo: { x: number; y: number; zoom: number; why: string } | null = null;
function toggleFollow(): void {
  follow = !follow;
  followAt = -1e9;
  toast(follow ? '🎥 Following the action: the camera goes where the story is. Pan or press F to stop.' : '🎥 Camera is yours again.');
  panelDirty = true;
}
function pickFocus(): { x: number; y: number; zoom: number; why: string } | null {
  const c = state.chronicle;
  const b = c.battle;
  const fresh = (tick: number, secs: number) => state.tick - tick < secs * TPS;
  if (b && fresh(b.last, cfg.follow.battleSeconds)) return { x: b.x, y: b.y, zoom: cfg.follow.battleZoom, why: c.entries[b.entry]?.text ?? 'A battle' };
  const e = [...c.entries].reverse().find((q) => q.kind !== 'season' && fresh(q.tick, cfg.follow.newsSeconds));
  if (e) return { x: e.x, y: e.y, zoom: cfg.follow.newsZoom, why: e.text };
  const hero = state.champions[Math.floor(state.tick / (cfg.follow.everySeconds * TPS)) % Math.max(1, state.champions.length)];
  if (hero) return { x: hero.x, y: hero.y, zoom: cfg.follow.battleZoom, why: `${championTitle(hero)}: ${hero.doing.toLowerCase()}` };
  // Nothing much: look at the biggest crowd of soldiers that is facing a foe, else the whole map.
  return null;
}
function followCamera(dt: number, now: number): void {
  if (!follow) return;
  if (now - followAt > cfg.follow.everySeconds * 1000) {
    followAt = now;
    const f = pickFocus();
    if (f && (!followTo || Math.hypot(f.x - followTo.x, f.y - followTo.y) > 3 || f.why !== followTo.why)) {
      followTo = f;
      toast(`🎥 ${f.why}`, f);
    } else if (!f && !followTo) followTo = { x: size / 2, y: size / 2, zoom: (Math.min(W, H) / size) * 0.95, why: '' };
  }
  if (!followTo) return;
  // Glide: ease the centre and the zoom toward the focus.
  const k = 1 - Math.exp(-dt * cfg.follow.glide);
  cam.x += (followTo.x - cam.x) * k;
  cam.y += (followTo.y - cam.y) * k;
  cam.zoom *= Math.exp(Math.log(followTo.zoom / cam.zoom) * k * 0.6);
}

function panCamera(dt: number): void {
  const sp = (700 * dt) / cam.zoom;
  if (follow && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k))) {
    follow = false;
    followTo = null;
    panelDirty = true;
  }
  if (keys.has('KeyW') || keys.has('ArrowUp')) cam.y -= sp;
  if (keys.has('KeyS') || keys.has('ArrowDown')) cam.y += sp;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) cam.x -= sp;
  if (keys.has('KeyD') || keys.has('ArrowRight')) cam.x += sp;
  const edge = 6;
  if (document.hasFocus() && mouseX >= 0 && !box) {
    if (mouseX < edge) cam.x -= sp;
    if (mouseX > W - edge) cam.x += sp;
    if (mouseY < edge) cam.y -= sp;
    if (mouseY > H - edge) cam.y += sp;
  }
  cam.x = Math.max(0, Math.min(size, cam.x));
  cam.y = Math.max(0, Math.min(size, cam.y));
}
function toTile(px: number, py: number): { x: number; y: number } {
  return { x: cam.x + (px - W / 2) / cam.zoom, y: cam.y + (py - H / 2) / cam.zoom };
}
function zoomAt(px: number, py: number, factor: number): void {
  const before = toTile(px, py);
  cam.zoom = Math.max((Math.min(W, H) / size) * 0.9, Math.min(40, cam.zoom * factor));
  const after = toTile(px, py);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}
function showWholeMap(): void {
  cam.x = size / 2;
  cam.y = size / 2;
  cam.zoom = (Math.min(W, H) / size) * 0.95;
}
function lookAt(a: Army): void {
  const c = armyCentre(state, a);
  cam.x = c.x;
  cam.y = c.y;
}

// ---------- Mouse ----------
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false },
);
let drag: { x: number; y: number; cx: number; cy: number } | null = null;
let box: { x0: number; y0: number; x1: number; y1: number; add: boolean } | null = null;
let boxStart: { x: number; y: number; add: boolean } | null = null;
let suppressClick = false;

canvas.addEventListener('mousemove', (e) => {
  mouseX = e.offsetX;
  mouseY = e.offsetY;
  lastMove = performance.now();
  hover.hidden = true;
  if (drag) {
    cam.x = drag.cx - (e.offsetX - drag.x) / cam.zoom;
    cam.y = drag.cy - (e.offsetY - drag.y) / cam.zoom;
  }
  if (boxStart && !box && Math.abs(e.offsetX - boxStart.x) + Math.abs(e.offsetY - boxStart.y) > 6)
    box = { x0: boxStart.x, y0: boxStart.y, x1: e.offsetX, y1: e.offsetY, add: boxStart.add };
  if (box) {
    box.x1 = e.offsetX;
    box.y1 = e.offsetY;
  }
});
canvas.addEventListener('mouseleave', () => {
  mouseX = -1;
});
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 1) {
    e.preventDefault();
    drag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y };
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 1) drag = null;
  if (e.button === 0) {
    if (box) finishBox(box);
    boxStart = null;
  }
});
canvas.addEventListener('click', (e) => {
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  const p = toTile(e.offsetX, e.offsetY);
  if (tool !== 'none') {
    useTool(p.x, p.y);
    if (!e.shiftKey) setTool(tool);
    return;
  }

});
canvas.addEventListener('mouseup', (e) => {
  if (e.button !== 2) return;
  if (tool !== 'none') {
    setTool(tool);
    return;
  }
  const p = toTile(e.offsetX, e.offsetY);
  if (p.x < 0 || p.y < 0 || p.x >= size || p.y >= size) return;
  moveSelected(p.x, p.y, e.shiftKey);
});

function finishBox(b: { x0: number; y0: number; x1: number; y1: number; add: boolean }): void {
  box = null;
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 0);
  const x0 = Math.min(b.x0, b.x1);
  const x1 = Math.max(b.x0, b.x1);
  const y0 = Math.min(b.y0, b.y1);
  const y1 = Math.max(b.y0, b.y1);
  if (!b.add) selected.clear();
  // An army is picked when its badge is inside the box.
  for (const bd of view.badges) {
    const cx = bd.x + bd.w / 2;
    const cy = bd.y + bd.h / 2;
    const a = state.armies.find((q) => q.id === bd.id);
    if (a && !a.garrison && cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) selected.add(bd.id);
  }
  panelDirty = true;
}

function drawBox(): void {
  if (!box) return;
  ctx.setTransform(dprScale, 0, 0, dprScale, 0, 0);
  ctx.strokeStyle = 'rgba(255,240,160,0.9)';
  ctx.fillStyle = 'rgba(255,240,160,0.1)';
  ctx.lineWidth = 1;
  const x = Math.min(box.x0, box.x1);
  const y = Math.min(box.y0, box.y1);
  ctx.fillRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
  ctx.strokeRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
}

/** The viewer's army under a screen point: its badge first, else the most soldiers nearby. */
export function armyAt(px: number, py: number): Army | null {
  for (let k = view.badges.length - 1; k >= 0; k--) {
    const b = view.badges[k];
    if (px >= b.x - 3 && px <= b.x + b.w + 3 && py >= b.y - 3 && py <= b.y + b.h + 3) return state.armies.find((a) => a.id === b.id) ?? null;
  }
  const p = toTile(px, py);
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const r = Math.max(1, Math.round(6 / cam.zoom));
  let best: Army | null = null;
  let most = 0.5;
  for (const a of myArmies()) {
    let n = 0;
    for (let yy = ty - r; yy <= ty + r; yy++)
      for (let xx = tx - r; xx <= tx + r; xx++) {
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        for (let k = 0; k < K; k++) n += a.layers[k][yy * size + xx];
      }
    if (n > most) {
      most = n;
      best = a;
    }
  }
  return best;
}

mini.addEventListener('mousedown', (e) => {
  const k = size / mini.clientWidth;
  if (e.button === 2) {
    moveSelected(e.offsetX * k, e.offsetY * k, e.shiftKey);
    return;
  }
  cam.x = e.offsetX * k;
  cam.y = e.offsetY * k;
});
mini.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Keyboard ----------
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  keys.add(e.code);
  switch (e.code) {
    case 'Space':
      paused = !paused;
      e.preventDefault();
      break;
    case 'Minus':
    case 'NumpadSubtract':
      speedIdx = Math.max(0, speedIdx - 1);
      break;
    case 'Equal':
    case 'NumpadAdd':
      speedIdx = Math.min(SPEEDS.length - 1, speedIdx + 1);
      break;
    case 'Digit1':
    case 'Digit2':
    case 'Digit3':
    case 'Digit4':
    case 'Digit5':
    case 'Digit6':
      setTool(TOOLS[Number(e.code.slice(5)) - 1].tool);
      break;
    case 'KeyC':
      toggleChronicle();
      break;
    case 'KeyF':
      toggleFollow();
      break;
    case 'KeyL':
      toggleLog();
      break;
    case 'KeyH':
      document.body.classList.toggle('clean');
      toast(document.body.classList.contains('clean') ? 'Interface hidden: press H to bring it back. F lets the camera follow the action on its own.' : 'Interface back.');
      break;
    case 'Home':
    case 'KeyM':
      showWholeMap();
      break;
    case 'Escape':
      if (!chronBox.hidden) toggleChronicle();
      else if (tool !== 'none') setTool(tool);
      else select(null);
      break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ---------- Tools bar ----------
function renderTools(): void {
  toolsBox.innerHTML = TOOLS.map(
    (t) => `<button data-tool="${t.tool}" class="${tool === t.tool ? 'on' : ''}" title="${t.tip}"><span class="ic">${t.icon}</span>${t.name}<span class="k">key ${t.key}</span></button>`,
  ).join('');
}
toolsBox.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLElement | null;
  if (b?.dataset.tool) setTool(b.dataset.tool as Tool);
});
renderTools();

// ---------- Top bar and panel ----------
let panelDirty = true;
let lastPanel = 0;
const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toString());
function clock(ticks: number): string {
  const s = Math.floor(ticks / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** The kingdom's calendar: one season a minute, four seasons a year. */
function calendar(ticks: number): string {
  const k = cfg.kingdom;
  const season = Math.floor(ticks / TPS / k.secondsPerSeason);
  return `Year ${1 + Math.floor(season / k.seasons.length)}, ${k.seasons[season % k.seasons.length]}`;
}
const ICON = { town: '🏠', fort: '🏰', tower: '🗼' };

/** The capital's name and health, or "Settlers' camp" before the first town. */
function seat(st: { founded: boolean; courtName: string; capitalHp: number }): string {
  if (!st.founded) return '♜ none yet';
  return `♜ ${st.courtName || 'Capital'} ${Math.ceil((st.capitalHp / cfg.capital.hp) * 100)}%`;
}

function updateHud(): void {
  const now = performance.now();
  if (!panelDirty && now - lastPanel < 300) return;
  lastPanel = now;
  panelDirty = false;
  const my = state.sides[me];
  const held = (sd: Side) => state.regions.filter((r) => r.held[sd] >= 0.5).length;
  const towns = (sd: Side) => state.structures.filter((t) => t.side === sd && t.kind === 'town' && t.progress >= 1 && !t.rebel).length;
  const forts = (sd: Side) => state.structures.filter((t) => t.side === sd && t.kind === 'fort' && t.progress >= 1).length;
  const [base, land, regions, townRate] = my.income;
  const why = `Recruits per second: ${base.toFixed(0)} base + ${land.toFixed(0)} from land + ${regions.toFixed(0)} from provinces + ${townRate.toFixed(0)} from towns`;
  // The power bar: each kingdom's share of all soldiers, in its colour.
  const all = SIDES.reduce((p: number, sd) => p + state.sides[sd].alive, 0) || 1;
  const bar = SIDES.map((sd) => `<i style="width:${(state.sides[sd].alive / all) * 100}%;background:${SIDE_CSS[sd]}"></i>`).join('');
  const vs = (f: (sd: Side) => string) => `<b>${f(me)}</b> v ${others.map((o) => `<span style="color:${SIDE_CSS[o]}">${f(o)}</span>`).join(' · ')}`;
  const al = state.alliance;
  const pact = !al
    ? `<span title="Every kingdom for itself. When one kingdom grows far stronger than the others, the two weaker ones ally against it">🤝 none</span>`
    : al.allies.includes(me)
      ? `<span title="Allies do not fight each other">🤝 Allied with ${kname(al.allies.find((a) => a !== me)!)} against ${kname(al.against)}</span>`
      : `<span title="They allied because you grew too strong">⚠ ${kname(al.allies[0])} and ${kname(al.allies[1])} are allied against you</span>`;
  topbar.innerHTML =
    `<span style="color:#d8c27a" title="Game version (see CHANGELOG.md)">RTS 2D ${VERSION}</span>` +
    `<span class="btn" data-chron title="The chronicle: big moments and charts of every kingdom (C)">📜</span>` +
    `<span class="btn" data-mute title="Sound on or off">${sound.muted ? '🔇' : '🔊'}</span>` +
    `<span class="btn${logBox.hidden ? '' : ' on'}" data-log title="News: every message so far, newest first (L)">📰</span>` +
    `<span class="btn${follow ? ' on' : ''}" data-follow title="Follow the action: the camera goes to battles, sieges and champions on its own (F)">🎥</span>` +
    `<span title="Time played ${clock(state.tick)}"><b>${calendar(state.tick)}</b>${view.sky.on ? ` <span title="Time of day and weather. Days pass, nights fall and towns light their lamps; rain in spring and autumn, snow in winter: heavy rain or snow slows marching and dulls arrows and catapults for everyone, and morning fog (🌫) shortens their range (the drawing can be turned off in Settings)">${skyIcon(state.tick)}</span>` : ''}${weatherLine(state.tick)} ${paused ? '<b>PAUSED</b>' : `${SPEEDS[speedIdx]}×${performance.now() - behindAt < 1500 ? ' <span style="color:#e9a37a" title="The simulation cannot keep up with this speed on this computer, so it runs as fast as it can">(max)</span>' : ''}`} <span style="color:#888">${fps.toFixed(0)} fps · sim ${simMs.toFixed(1)} ms</span></span>` +
    `<span title="Soldiers in each kingdom (you are ${KINGDOM_NAMES[me]} first)">⚔ ${vs((sd) => (state.sides[sd].fallen ? '—' : fmt(state.sides[sd].alive)))}<span class="power">${bar}</span></span>` +
    pact +
    `<span title="Recruits a second. ${why}"><b>+${my.rate.toFixed(0)}</b>/s</span>` +
    `<span title="Provinces each kingdom holds more than half of, joined to its capital">🗺 ${vs((sd) => String(held(sd)))}</span>` +
    `<span title="People living in each kingdom's towns; they bring recruits">👥 ${vs((sd) => fmt(state.sides[sd].people))}</span>` +
    `<span title="Everyone killed so far: ${SIDES.map((sd) => `${KINGDOM_NAMES[sd]} ${fmt(state.sides[sd].lost)}`).join(', ')}">☠ <b>${fmt(SIDES.reduce((p: number, sd) => p + state.sides[sd].lost, 0))}</b> fallen</span>` +
    `<span title="Wounded soldiers walking to a town or the capital to heal; ${fmt(my.healed)} healed and back in the ranks so far">✚ <b>${fmt(my.wounded)}</b></span>` +
    `<span title="Workers build forts, watchtowers and roads, and trade between towns">⚒ <b>${fmt(my.workers)}</b></span>` +
    `<span>🏠 <b>${towns(me)}</b> · 🏰 <b>${forts(me)}</b></span>` +
    `<span title="Your capital is your biggest town; until one of your towns grows rich (2,000 people and a market) you have no capital">${seat(my)}</span>`;

  // Your people: two crowds, no bands. Below, what needs them now.
  let html = '';
  const host = state.armies.find((a) => a.side === me && a.garrison);
  const folk = state.armies.find((a) => a.side === me && a.civilian);
  {
    const r = state.sides[me].ruler;
    if (r) html += `<div class="ruler" title="Your ruler is ${TEMPER_TEXT[r.temper]}. Rulers reign a few years; then an heir takes the throne.">👑 ${rulerTitle(r)}</div>`;
  }
  html += `<h3>Your people</h3>`;
  if (host) {
    const r = routingShare(state, host);
    html += `<div class="army"><span><span class="swatch" style="background:${armyColor(host)}"></span>Soldiers<br><span class="muted">${host.counts.map((n, k) => (n >= 1 && k !== KIND.WORKER ? `${KIND_ICON[k]} ${fmt(n)}` : '')).filter(Boolean).join(' · ')}</span>${r > 0.05 ? `<br><span style="color:#ffb0a0">${Math.round(r * 100)}% running</span>` : ''}</span><b>${fmt(host.count)}</b></div>`;
  }
  const riders = state.armies.find((a) => a.side === me && a.riders);
  if (riders) html += `<div class="army"><span><span class="swatch" style="background:${armyColor(riders)}"></span>Riders<br><span class="muted">cavalry: raids, flanks, chasing invaders</span></span><b>${fmt(riders.count)}</b></div>`;
  const party = state.armies.find((a) => a.side === me && a.raid !== undefined);
  if (party) html += `<div class="army"><span><span class="swatch" style="background:${armyColor(party)}"></span>Raid party<br><span class="muted">${party.doing}${party.raidAt !== undefined && party.raidAt >= 0 && !party.raidHome ? ' (there)' : ''}</span></span><b>${fmt(party.count)}</b></div>`;
  const guardArmy = state.armies.find((a) => a.side === me && a.elite);
  if (guardArmy && guardArmy.count >= 1) {
    // How many of the Guard stand in the fighting now (tiles in contact with the enemy).
    let fighting = 0;
    const L = guardArmy.layers[KIND.VETERAN];
    const con = state.contact[me];
    const size = state.map.size;
    for (let y = guardArmy.y0; y <= guardArmy.y1; y++)
      for (let x = guardArmy.x0; x <= guardArmy.x1; x++) {
        const i = y * size + x;
        if (L[i] > 0 && con[i] > 0) fighting += L[i];
      }
    html += `<div class="army"><span><span class="swatch" style="background:#e8c860"></span>The Guard<br><span class="muted">★ veterans: sent where the fighting is hardest${fighting >= 1 ? ` · <span style="color:#ffb0a0">${fmt(fighting)} fighting</span>` : ''}</span></span><b>${fmt(guardArmy.count)}</b></div>`;
  }
  if (folk) html += `<div class="army"><span><span class="swatch" style="background:${armyColor(folk)}"></span>Civilians<br><span class="muted">build, farm, settle new land</span></span><b>${fmt(folk.count)}</b></div>`;
  const needs = [...state.sides[me].needs].sort((p, q) => q.pri - p.pri);
  const needRows = (civ: boolean) =>
    needs
      .filter((n) => n.civ === civ)
      .slice(0, 7)
      .map((n) => `<div class="army" data-need="${n.x},${n.y}"><span>${n.label}</span><span class="muted">${fmt(n.have)} / ${fmt(n.want)}</span></div>`)
      .join('');
  html += `<h3 style="margin-top:10px">Soldiers are needed at</h3>${needRows(false) || '<div class="muted">Nowhere: they guard the towns.</div>'}`;
  html += `<h3 style="margin-top:10px">Civilians are busy</h3>${needRows(true) || '<div class="muted">Resting in the towns.</div>'}`;
  html += `<div class="muted" style="margin-top:4px">People go where they are needed most, nearest first. Your attack and hold markers (keys 1 and 2) come before everything else.</div>`;
  const goals = state.sides[me].goals;
  html += `<h3 style="margin-top:10px">Your goals</h3>`;
  if (!goals.length) html += `<div class="muted">None. Press 1 (attack) or 2 (hold) and click the map.</div>`;
  for (const g of goals)
    html += `<div class="army" data-goal="${g.id}"><span>${g.kind === 'attack' ? '⚔ Attack here' : '🛡 Hold here'}</span><button data-remove="${g.id}">✖</button></div>`;
  const sites = state.structures.filter((t) => t.side === me && t.progress < 1);
  if (sites.length) {
    html += `<h3 style="margin-top:10px">Building</h3>`;
    for (const t of sites) html += `<div class="army" data-goal="${t.id}"><span>${ICON[t.kind]} ${t.kind === 'tower' ? 'Watchtower' : t.kind === 'fort' ? 'Fort' : 'Town'} ${Math.round(t.progress * 100)}%</span><button data-remove="${t.id}">✖</button></div>`;
  }
  const built = state.structures.filter((t) => t.side === me && t.progress >= 1);
  if (built.length) {
    html += `<h3 style="margin-top:10px">Towns and forts</h3>`;
    const rank = { town: 0, fort: 1, tower: 2 };
    for (const t of built.sort((p, q) => (p.kind === q.kind ? q.people - p.people : rank[p.kind] - rank[q.kind]))) {
      const what = structureName(t);
      const detail = t.rebel
        ? `<span style="color:#f2e08a">${t.bandits ? '☠ held by bandits' : '✊ rebelled'}</span>`
        : t.kind === 'town'
          ? `${fmt(t.people)} people`
          : t.kind === 'tower'
            ? ''
            : t.level < 3
              ? `${Math.round((t.work / cfg.structures.fort.upgradeCost[t.level - 1]) * 100)}% to next level`
              : 'strongest';
      html += `<div class="army" data-goal="${t.id}"><span>${ICON[t.kind]} ${what[0].toUpperCase()}${what.slice(1)}</span><span class="muted">${detail}</span></div>`;
    }
  }
  // The land: riches of the provinces held (no list of points to grab).
  const riches = (sd: Side) => {
    let f = 0;
    let o = 0;
    let t = 0;
    state.map.regions.forEach((r, k) => {
      const h = state.regions[k].held[sd];
      f += r.food * h;
      o += r.ore * h;
      t += r.timber * h;
    });
    return [f, o, t];
  };
  const [mf, mo, mt] = riches(me);
  html += `<h3 style="margin-top:10px">Your land</h3><div class="muted">🌾 food ${fmt(mf)} · ⛏ ore ${fmt(mo)} · 🌲 timber ${fmt(mt)}<br>Hover the map to see what a province holds.</div>`;
  html +=
    saveButtons() +
    `<details style="margin-top:10px"${settingsOpen ? ' open' : ''}><summary class="muted">Settings</summary>` +
    `<label><input type="checkbox" data-ai="${me}" ${state.sides[me].ai ? 'checked' : ''}> My generals lead my soldiers and civilians</label>` +
    others.map((o) => `<label><input type="checkbox" data-ai="${o}" ${state.sides[o].ai ? 'checked' : ''}> ${KINGDOM_NAMES[o]} plays</label>`).join('') +
    `<label title="Night falls and towns light up, clouds drift over, rain and snow fall by season. Looks only: it changes nothing in the game"><input type="checkbox" data-sky ${view.sky.on ? 'checked' : ''}> Day, night and weather</label>` +
    `<label title="Big towns, far from the capital or cut off, may rise up"><input type="checkbox" data-rebels ${state.rebellion ? 'checked' : ''}> Towns may rebel</label>` +
    `<div style="margin-top:6px">Difficulty: ${cfg.difficulty.levels.map((l) => `<button data-difficulty="${l.id}" title="${l.blurb}"${l.id === difficultyNow().id ? ' style="font-weight:bold;outline:1px solid currentColor"' : ''}>${l.name}</button>`).join('')}</div>` +
    `<div style="margin-top:6px">New game on a new map:<br>${[{ id: 'any', name: 'Any', blurb: 'The seed picks the landscape' }, ...cfg.mapKinds].map((k) => `<button data-newmap="${k.id}" title="${k.blurb}">${k.name}</button>`).join('')}</div>` +
    `<div style="margin-top:6px"><button data-news="1" title="The latest changes to the game">📰 What's new</button></div>` +
    `<div class="muted">Landscape: ${state.map.kindName} · seed ${seed} · ${VERSION}</div></details>`;
  panel.innerHTML = html;
  updateHover();
}

/** What lies under the mouse: the province, its riches and who holds it. */
function updateHover(): void {
  const still = performance.now() - lastMove;
  if (mouseX < 0 || still < 800 || still > 4000) {
    hover.hidden = true;
    return;
  }
  const wx = cam.x + (mouseX - canvas.clientWidth / 2) / cam.zoom;
  const wy = cam.y + (mouseY - canvas.clientHeight / 2) / cam.zoom;
  if (wx < 0 || wy < 0 || wx >= size || wy >= size) {
    hover.hidden = true;
    return;
  }
  const k = state.map.region[Math.floor(wy) * size + Math.floor(wx)];
  if (k < 0) {
    hover.hidden = true;
    return;
  }
  const r = state.map.regions[k];
  const h = state.regions[k].held;
  const dots = (v: number) => '●'.repeat(Math.max(0, Math.min(5, Math.round(v / 60)))) || '·';
  hover.hidden = false;
  hover.style.left = `${mouseX + 16}px`;
  hover.style.top = `${mouseY + 16}px`;
  hover.innerHTML =
    `<b>${r.name || 'Unsettled land'}</b><br>🌾 ${dots(r.food)} ⛏ ${dots(r.ore)} 🌲 ${dots(r.timber)}` +
    `<br>${SIDES.map((sd) => `<span style="color:${SIDE_CSS[sd]}">${Math.round(h[sd] * 100)}%</span>`).join(' · ')} held` +
    SIDES.filter((sd) => state.regions[k].lost[sd] >= 0.05)
      .map((sd) => `<br><span style="color:${SIDE_CSS[sd]}">${KINGDOM_NAMES[sd]}</span> claims ${Math.round(state.regions[k].lost[sd] * 100)}% of it as its own lost land`)
      .join('');
}

// The panel is redrawn often: remember whether Settings is open.
let settingsOpen = false;
panel.addEventListener(
  'toggle',
  (e) => {
    if (e.target instanceof HTMLDetailsElement) settingsOpen = e.target.open;
  },
  true,
);
panel.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const sum = t.closest('summary');
  if (sum && sum.parentElement instanceof HTMLDetailsElement) settingsOpen = !sum.parentElement.open;
  if (t.dataset.save !== undefined) {
    void save('manual');
    return;
  }
  if (t.dataset.load) {
    params.set('load', t.dataset.load);
    location.search = params.toString();
    return;
  }
  if (t.dataset.news) {
    const was = paused;
    paused = true;
    showNews(document.getElementById('news')!, VERSION, () => (paused = was), true);
    return;
  }
  if (t.dataset.difficulty !== undefined) {
    const lv = levelOf(t.dataset.difficulty);
    if (!lv) return;
    localStorage.setItem('rts2d.difficulty', lv.id);
    for (const o of others) queue.push({ type: 'strength', side: me, target: o, value: lv.strength });
    toast(`Difficulty: ${lv.name}. ${lv.blurb}.`);
    panelDirty = true;
    return;
  }
  if (t.dataset.newmap !== undefined) {
    // A new game: a fresh seed, on the landscape picked (or any).
    params.set('seed', String(Math.floor(Math.random() * 1e6)));
    if (t.dataset.newmap === 'any') params.delete('map');
    else params.set('map', t.dataset.newmap);
    location.search = params.toString();
    return;
  }
  if (t.dataset.remove !== undefined) {
    order({ type: 'remove', side: me, id: Number(t.dataset.remove) });
    panelDirty = true;
    return;
  }
  const goalRow = t.closest('[data-goal]') as HTMLElement | null;
  if (goalRow) {
    const id = Number(goalRow.dataset.goal);
    const g = state.sides[me].goals.find((q) => q.id === id) ?? state.structures.find((q) => q.id === id);
    if (g) {
      cam.x = g.x;
      cam.y = g.y;
    }
    return;
  }
  const needRow = t.closest('[data-need]') as HTMLElement | null;
  if (needRow?.dataset.need) {
    const [nx, ny] = needRow.dataset.need.split(',').map(Number);
    cam.x = nx;
    cam.y = ny;
    return;
  }
  const row = t.closest('.army') as HTMLElement | null;
  if (row?.dataset.id) {
    const id = Number(row.dataset.id);
    if (selected.size === 1 && selected.has(id)) {
      const a = state.armies.find((x) => x.id === id);
      if (a) lookAt(a);
    }
    select(id, (e as MouseEvent).shiftKey);
    return;
  }
  const list = selectedArmies();
  switch (t.dataset.act) {
    case 'release':
      for (const a of list) order({ type: 'release', side: me, army: a.id });
      break;
    case 'disband':
      for (const a of list) if (!a.garrison) order({ type: 'disband', side: me, army: a.id });
      break;
    case 'look':
      if (list[0]) lookAt(list[0]);
      break;
    case 'desel':
      select(null);
      break;
  }
  panelDirty = true;
});
panel.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.sky !== undefined) {
    view.sky.on = t.checked;
    localStorage.setItem('rts2d.sky', t.checked ? 'on' : 'off');
    return;
  }
  if (t.dataset.rebels !== undefined) {
    queue.push({ type: 'rebellion', side: me, on: t.checked });
    return;
  }

  if (t.dataset.ai === undefined) return;
  queue.push({ type: 'control', side: Number(t.dataset.ai) as Side, ai: t.checked });
});

// ---------- Help ----------
const TIPS = [
  'Your generals lead your armies on their own. You set goals: press <kbd>1</kbd> Attack here or <kbd>2</kbd> Hold here, then click the map.',
  'There are no armies to click: every dot is a person. Your soldiers and your civilians flow on their own to wherever they are needed most (see the panel on the right).',
  'The glowing yellow line is the front, where the two sides are fighting. ⚔ marks a battle; its bar shows who has more soldiers there.',
  'The land is cut into provinces, each with its own food, ore and timber (hover the map to see). Land and towns 🏠 joined to your capital mean more recruits. Press <kbd>4</kbd> to order a town, <kbd>3</kbd> a fort.',
  'Towns farm the open plains round them and grow from village to town to city: more people, more recruits. Soldiers who stay at a fort strengthen it.',
  'Paths your soldiers walk a lot turn into tracks and then roads, and armies march faster on them.',
  'Want soldiers somewhere? Put an Attack (1) or Hold (2) marker there: it comes before everything else.',
  'Pale dots are civilians: they build villages, forts and watchtowers, settle new land and wear paths into roads. They run from enemies, so guard them.',
  'Places get names once people have lived there a while. Big towns far from the capital, or cut off, may rebel ✊: send soldiers to take them back.',
  'This is a kingdom, not a match: if your capital falls, the court moves to your biggest town. You only lose when you have no town left.',
  'Press <kbd>F</kbd> (or 🎥) and the camera follows the action on its own: battles, sieges, champions. Pan or zoom to take over again.',
  'Press <kbd>H</kbd> to hide the interface and watch the world. With <kbd>F</kbd> as well, the camera roams from story to story on its own.',
  'Generals send a column of foot soldiers round the end of their busiest front to hit the enemy line from the side: a dashed curved arrow shows the flanking march.',
  'Where your soldiers far outnumber the enemy on a stretch of front, the generals break through and push on past the line: watch the front bulge into a salient.',
  'Each kingdom has a King or Queen (👑 at the top of the side panel). A bold ruler sends the generals to attack sooner; a wary one keeps more soldiers home; a builder takes new land. Rulers die and heirs take the throne.',
  'Missed a message? Press <kbd>L</kbd> (or 📰) for the news log: every message so far, newest first. Click one to look.',
  'Press <kbd>C</kbd> (or 📜) for the chronicle: every battle, siege and champion so far, charts of each kingdom, and a time-lapse of who held the land.',
  'Great battles leave a named memorial stone on the map, and a cross on the minimap. Champions ⭐ rise in them and lift the soldiers round them.',
  'Where people keep crossing a narrow river in peace, they bridge it, and armies cross there fast. In battle, bridges can burn.',
  'In winter the rivers freeze: armies cross on the ice, and a river no longer guards your border. Watch your river line when the snow comes.',
  'Far from towns soldiers go hungry and hit softer. Workers raise waystations (small tents) on busy roads out there to keep them fed; enemies burn them.',
  'Weather matters, for everyone alike: heavy rain 🌧 or snow 🌨 slows marching and dulls arrows and catapults; a downpour floods the rivers so only bridges cross them easily; morning fog 🌫 halves how far archers can shoot.',
  'At night armies in the field light campfires: follow the glow to see where every kingdom\'s soldiers are camped.',
];
let tip = 0;
function showTip(): void {
  help.className = 'tip';
  help.innerHTML = `💡 ${TIPS[tip]} <span class="muted" style="cursor:pointer;text-decoration:underline" id="nexttip">${tip < TIPS.length - 1 ? 'Next tip' : 'Show controls'}</span>`;
  document.getElementById('nexttip')!.onclick = () => {
    tip++;
    if (tip < TIPS.length) showTip();
    else showControls();
  };
}
function showControls(): void {
  help.className = '';
  help.innerHTML =
    '<kbd>1</kbd>–<kbd>6</kbd> markers and buildings, then click the map · <b>right-click</b> or <kbd>Esc</kbd> put the tool down<br>' +
    '<kbd>WASD</kbd>/arrows/edges pan · wheel zoom · <kbd>M</kbd> whole map · <kbd>Space</kbd> pause · <kbd>-</kbd>/<kbd>=</kbd> speed · <kbd>F</kbd> follow the action · <kbd>C</kbd> chronicle · <kbd>L</kbd> news log · <kbd>H</kbd> hide the interface · click a message or a need to look';
}
showTip();

// ---------- The chronicle ----------
let chronAt = 0;
function toggleChronicle(): void {
  chronBox.hidden = !chronBox.hidden;
  if (!chronBox.hidden) {
    chronBox.innerHTML =
      `<div class="cbox"><div class="chead"><h2>📜 The Chronicle</h2><span class="muted">${calendar(state.tick)} · ${state.map.kindName}</span><button id="chronx">Close (C)</button></div>` +
      `<div class="cbody"><div>${chartsHtml()}<div class="muted" style="margin-top:6px">${SIDES.map((sd) => kname(sd)).join(' · ')}</div><div id="heroes" style="margin-top:8px"></div>${timelapseHtml()}<div id="greatb" style="margin-top:8px"></div></div><div class="clist" id="clist"></div></div></div>`;
    document.getElementById('chronx')!.onclick = toggleChronicle;
    chronAt = 0;
    updateChronicle();
  }
}
function updateChronicle(): void {
  if (chronBox.hidden || performance.now() - chronAt < 1000) return;
  chronAt = performance.now();
  drawCharts(chronBox, state, SIDE_CSS);
  if (!timelapsePlaying()) drawTimelapse(chronBox, state, SIDE_RGB, calendar);
  const heroes = document.getElementById('heroes');
  if (heroes)
    heroes.innerHTML = state.champions.length
      ? `<b>⭐ Living champions</b><br>${state.champions.map((c) => `<span style="color:${SIDE_CSS[c.side]}">${championTitle(c)}</span> <span class="muted">${c.battles} battle${c.battles === 1 ? '' : 's'}, ${c.doing.toLowerCase()}</span>`).join('<br>')}`
      : '<span class="muted">⭐ No champions live. They rise in great battles.</span>';
  const thrones = SIDES.filter((sd) => state.sides[sd].ruler);
  if (heroes && thrones.length)
    heroes.innerHTML += `<div style="margin-top:8px"><b>👑 Rulers</b><br>${thrones
      .map((sd) => {
        const r = state.sides[sd].ruler!;
        const past = state.sides[sd].pastRulers?.length ?? 0;
        return `<span style="color:${SIDE_CSS[sd]}">${rulerTitle(r)}</span> <span class="muted">of ${KINGDOM_NAMES[sd]}, since ${calendar(r.since)}${past ? `, after ${past} before` : ''}${state.sides[sd].fallen ? ' (fallen)' : ''}</span>`;
      })
      .join('<br>')}</div>`;
  const gb = document.getElementById('greatb');
  if (gb) gb.innerHTML = greatBattlesHtml(state, SIDE_CSS, calendar);
  const list = document.getElementById('clist');
  if (list && list.dataset.n !== String(state.chronicle.entries.length) + state.chronicle.entries.at(-1)?.text) {
    list.dataset.n = String(state.chronicle.entries.length) + state.chronicle.entries.at(-1)?.text;
    list.innerHTML = entriesHtml(state, SIDE_CSS, calendar);
  }
}
// Mouse down, not click: the bar is redrawn often and a click could land on a new copy.
topbar.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('[data-chron]')) toggleChronicle();
  if ((e.target as HTMLElement).closest('[data-follow]')) toggleFollow();
  if ((e.target as HTMLElement).closest('[data-log]')) toggleLog();
  if ((e.target as HTMLElement).closest('[data-mute]')) {
    sound.setMuted(!sound.muted);
    panelDirty = true;
  }
});
chronBox.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-tlplay]')) {
    playTimelapse(chronBox, state, SIDE_RGB, calendar);
    return;
  }
  const row = (e.target as HTMLElement).closest<HTMLElement>('.ce');
  if (!row) return;
  cam.x = Number(row.dataset.x);
  cam.y = Number(row.dataset.y);
  cam.zoom = Math.max(cam.zoom, 6);
  toggleChronicle();
});

// ---------- Sound ----------
const sound = new Sound();
let lastSound = 0;
let lastBolt = -1;
const wake = () => sound.start();
window.addEventListener('pointerdown', wake);
window.addEventListener('keydown', wake);
/** Soldiers in contact with a foe on the screen (sampled), for the din of battle. */
function fightingInView(): number {
  const x0 = Math.max(0, Math.floor(cam.x - W / 2 / cam.zoom));
  const x1 = Math.min(size - 1, Math.ceil(cam.x + W / 2 / cam.zoom));
  const y0 = Math.max(0, Math.floor(cam.y - H / 2 / cam.zoom));
  const y1 = Math.min(size - 1, Math.ceil(cam.y + H / 2 / cam.zoom));
  const stepT = Math.max(1, Math.floor((x1 - x0) / 90));
  let n = 0;
  for (const sd of SIDES) {
    const con = state.contact[sd];
    const tot = state.tot[sd];
    for (let y = y0; y <= y1; y += stepT)
      for (let x = x0; x <= x1; x += stepT) {
        const i = y * size + x;
        if (con[i]) n += tot[i];
      }
  }
  // Zoomed out, the same fighting is quieter: it is further away.
  return n * stepT * stepT * Math.min(1, cam.zoom / 4);
}

// ---------- Saving ----------
let lastAutosave = performance.now();
let saving = false;
async function save(slot: Slot): Promise<void> {
  if (saving) return;
  saving = true;
  const label = `${calendar(state.tick)}, ${KINGDOM_NAMES[me]} on ${state.map.kindName}`;
  try {
    await saveGame(slot, state, { when: Date.now(), version: VERSION, label, me });
    toast(slot === 'manual' ? `💾 Game saved: ${label}.` : '💾 Autosaved.');
  } catch (e) {
    toast(`Could not save the game (${e instanceof Error ? e.message : 'the browser refused'}).`);
  }
  saving = false;
  panelDirty = true;
}
function ago(when: number): string {
  const m = Math.round((Date.now() - when) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
function saveButtons(): string {
  const slots: [Slot, string, string][] = [
    ['manual', '📂 Load', 'your saved game'],
    ['auto', '↺ Autosave', 'the autosave (every few minutes)'],
  ];
  return (
    `<div style="margin-top:10px"><button data-save title="Save this game in the browser. Saving again replaces it">💾 Save</button>` +
    slots
      .map(([slot, name, what]) => {
        const i = saveInfo(slot);
        return i ? `<button data-load="${slot}" title="Load ${what}: ${i.label}, saved ${ago(i.when)} (${i.version})">${name}</button>` : '';
      })
      .join('') +
    `</div>`
  );
}

let endShown = false;
function showEnd(): void {
  const o = state.outcome ?? { winner: SIDES.filter((sd) => !state.sides[sd].fallen)[0] ?? me, tick: state.tick };
  const won = o.winner === me;
  endBox.hidden = false;
  endBox.innerHTML =
    `<div><h1>${won ? 'Victory' : 'Defeat'}</h1>` +
    `<div>${won ? 'You are the last kingdom standing.' : 'Your kingdom has fallen: no capital and no town left.'} It lasted until ${calendar(o.tick)}.</div>` +
    `<div class="muted">${summaryLine(state)}</div>` +
    chartsHtml() +
    `<div class="endrow">${timelapseHtml()}<div class="clist endlist">${entriesHtml(state, SIDE_CSS, calendar, 12)}</div></div>` +
    `<div class="muted">RTS 2D ${VERSION} · seed ${seed}</div>` +
    `<button id="again">New kingdom</button><button id="look">Keep looking</button></div>`;
  document.getElementById('again')!.onclick = () => {
    params.set('seed', String(Math.floor(Math.random() * 1e6)));
    location.search = params.toString();
  };
  document.getElementById('look')!.onclick = () => (endBox.hidden = true);
  requestAnimationFrame(() => {
    drawCharts(endBox, state, SIDE_CSS);
    playTimelapse(endBox, state, SIDE_RGB, calendar);
  });
  endBox.querySelector('[data-tlplay]')?.addEventListener('click', () => playTimelapse(endBox, state, SIDE_RGB, calendar));
}

startUpdateCheck(document.getElementById('update')!);
requestAnimationFrame(frame);
