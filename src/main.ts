// Browser entry point: game loop, input, top bar, side panel.
// The simulation runs at a fixed 10 ticks per second; orders are queued and
// handed to the next tick, so a match can always be replayed from its seed
// and orders.

import { cfg, K, KINDS, TPS } from './sim/config';
import { createState, type Army, type Side } from './sim/state';
import { step } from './sim/sim';
import { armyCentre, zoneRadius, type Command } from './sim/armies';
import { armyColor, drawMinimap, KIND_ICON, View, type Camera } from './render/view';
import { startUpdateCheck } from './render/updateCheck';

// ---------- Setup from the address bar ----------
const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 1e6);
const aiMode = params.get('ai') ?? 'kick'; // kick | enemy | none | both
const me: Side = params.get('side') === '1' ? 1 : 0;
const foe: Side = (1 - me) as Side;
const startAi: [boolean, boolean] = [true, true];
if (aiMode === 'enemy' || aiMode === 'none') startAi[me] = false;
if (aiMode === 'none') startAi[foe] = false;
let kickStart = aiMode === 'kick';

const state = createState({ seed, ai: startAi });
const view = new View(state);
const size = state.map.size;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const mini = document.getElementById('minimap') as HTMLCanvasElement;
const miniCtx = mini.getContext('2d')!;
const topbar = document.getElementById('topbar')!;
const panel = document.getElementById('panel')!;
const toastBox = document.getElementById('toast')!;
const help = document.getElementById('help')!;
const endBox = document.getElementById('end')!;

const home = state.map.bases[me];
const cam: Camera = { x: home.x + (me === 0 ? 30 : -30), y: home.y, zoom: 6 };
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

// ---------- Orders and selection ----------
const queue: Command[] = [];
/** Selected armies, in the order they were picked (the first is the "main" one for the panel). */
const selected = new Set<number>();
type Mode = 'none' | 'flag' | 'merge';
let mode: Mode = 'none';

function order(c: Command): void {
  if (kickStart) {
    kickStart = false;
    queue.push({ type: 'control', side: me, ai: false });
    toast('You have taken command. The computer stops playing your side.');
  }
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

/**
 * Send the selected armies to a point. One army goes to the point; several
 * spread out side by side across the direction of travel, so they arrive as
 * a line instead of piling into one spot.
 */
function moveSelected(x: number, y: number, march: boolean): void {
  const list = selectedArmies();
  if (!list.length) return;
  const md = march ? 'move' : 'attack';
  if (list.length === 1) {
    order({ type: 'move', side: me, army: list[0].id, x, y, mode: md });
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
  // Line across the direction of travel; armies keep their left-to-right order.
  const px = -dy;
  const py = dx;
  const order2 = list.map((a, k) => ({ a, side: (cs[k].x - gx) * px + (cs[k].y - gy) * py })).sort((p, q) => p.side - q.side);
  const widths = order2.map(({ a }) => Math.max(3, zoneRadius(a) * 1.6));
  const total = widths.reduce((p, q) => p + q, 0);
  let at = -total / 2;
  order2.forEach(({ a }, k) => {
    const off = at + widths[k] / 2;
    at += widths[k];
    const tx = Math.max(0.5, Math.min(size - 0.5, x + px * off));
    const ty = Math.max(0.5, Math.min(size - 0.5, y + py * off));
    order({ type: 'move', side: me, army: a.id, x: tx, y: ty, mode: md });
  });
}

// ---------- Simulation loop ----------
let paused = false;
const SPEEDS = [0.5, 1, 2, 4];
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
  // Orders given while paused still go through on the next tick.
  if (paused && queue.length) acc = Math.max(acc, 1 / TPS);
  let steps = 0;
  while (acc >= 1 / TPS && steps < 8) {
    const t0 = performance.now();
    step(state, queue.splice(0));
    simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
    acc -= 1 / TPS;
    steps++;
    afterTick();
  }
  if (steps === 8) acc = 0;
  panCamera(dt);
  view.draw(ctx, cam, W, H, dprScale, me, selected, now / 1000);
  drawBox();
  drawMinimap(miniCtx, view, state, cam, W, H, mini.width);
  updateHud();
  requestAnimationFrame(frame);
}

// ---------- Events (toasts) ----------
const lastHeld = state.regions.map((r) => r.held[me] >= 0.5);
const lastFoeHeld = state.regions.map((r) => r.held[foe] >= 0.5);
let lastCapitalAlert = -1e9;
let lastCapHp = state.sides[me].capitalHp;
function afterTick(): void {
  state.regions.forEach((r, k) => {
    const name = state.map.regions[k].name;
    const mine = r.held[me] >= 0.5;
    const theirs = r.held[foe] >= 0.5;
    if (mine && !lastHeld[k]) toast(`${name} is yours.`);
    if (theirs && !lastFoeHeld[k] && lastHeld[k]) toast(`${name} has fallen to the enemy!`);
    lastHeld[k] = mine;
    lastFoeHeld[k] = theirs;
  });
  const hp = state.sides[me].capitalHp;
  if (hp < lastCapHp - 0.01 && state.tick - lastCapitalAlert > 20 * TPS) {
    toast('Your capital is under attack!');
    lastCapitalAlert = state.tick;
  }
  lastCapHp = hp;
  for (const id of [...selected]) if (!state.armies.some((a) => a.id === id)) selected.delete(id);
  if (state.outcome && endBox.hidden) showEnd();
}

function toast(text: string): void {
  const d = document.createElement('div');
  d.textContent = text;
  toastBox.appendChild(d);
  setTimeout(() => d.remove(), 3500);
  while (toastBox.children.length > 4) toastBox.firstChild!.remove();
}

// ---------- Camera ----------
const keys = new Set<string>();
let mouseX = -1;
let mouseY = -1;
function panCamera(dt: number): void {
  const sp = (700 * dt) / cam.zoom;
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
/** Left-drag selection box (screen pixels). */
let box: { x0: number; y0: number; x1: number; y1: number; add: boolean } | null = null;
let boxStart: { x: number; y: number; add: boolean } | null = null;

canvas.addEventListener('mousemove', (e) => {
  mouseX = e.offsetX;
  mouseY = e.offsetY;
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
  if (e.button === 0 && mode === 'none') boxStart = { x: e.offsetX, y: e.offsetY, add: e.shiftKey };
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
  if (mode === 'flag') {
    if (myArmies().length >= cfg.army.maxArmiesPerSide) toast(`At most ${cfg.army.maxArmiesPerSide} armies.`);
    else order({ type: 'flag', side: me, x: p.x, y: p.y });
    if (!e.shiftKey) setMode('none');
    pendingSelectNew = true;
    return;
  }
  const hit = armyAt(p.x, p.y);
  if (mode === 'merge') {
    if (hit) for (const a of selectedArmies()) if (a.id !== hit.id) order({ type: 'merge', side: me, army: a.id, into: hit.id });
    if (hit) select(hit.id);
    setMode('none');
    return;
  }
  select(hit ? hit.id : null, e.shiftKey);
});
canvas.addEventListener('dblclick', (e) => {
  // Double-click: select every field army with soldiers on screen.
  const p = toTile(e.offsetX, e.offsetY);
  if (!armyAt(p.x, p.y)) return;
  finishBox({ x0: 0, y0: 0, x1: W, y1: H, add: false }, true);
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button !== 2) return;
  const p = toTile(e.offsetX, e.offsetY);
  if (p.x < 0 || p.y < 0 || p.x >= size || p.y >= size) return;
  moveSelected(p.x, p.y, e.shiftKey);
});
let pendingSelectNew = false;
let suppressClick = false;
const knownIds = new Set(state.armies.map((a) => a.id));

function finishBox(b: { x0: number; y0: number; x1: number; y1: number; add: boolean }, fieldOnly = false): void {
  box = null;
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 0);
  const p0 = toTile(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1));
  const p1 = toTile(Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
  const x0 = Math.max(0, Math.floor(p0.x));
  const y0 = Math.max(0, Math.floor(p0.y));
  const x1 = Math.min(size - 1, Math.floor(p1.x));
  const y1 = Math.min(size - 1, Math.floor(p1.y));
  if (!b.add) selected.clear();
  for (const a of myArmies()) {
    if (fieldOnly && a.garrison) continue;
    // An army is picked when a fair share of it, or its flag, is inside the box.
    let n = 0;
    for (let y = Math.max(y0, a.y0); y <= Math.min(y1, a.y1); y++)
      for (let x = Math.max(x0, a.x0); x <= Math.min(x1, a.x1); x++) for (let k = 0; k < K; k++) n += a.layers[k][y * size + x];
    const flagIn = !a.garrison && a.x >= p0.x && a.x <= p1.x && a.y >= p0.y && a.y <= p1.y;
    if (flagIn || n > Math.max(20, a.count * 0.25)) selected.add(a.id);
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

/** The viewer's army under a point: its flag first, else the most soldiers nearby. */
function armyAt(x: number, y: number): Army | null {
  const flagR = 14 / cam.zoom + 0.6;
  let best: Army | null = null;
  let bestD = Infinity;
  for (const a of myArmies()) {
    if (a.garrison) continue;
    const d = Math.hypot(a.x - x, a.y - (y + 12 / cam.zoom));
    if (d < flagR && d < bestD) {
      best = a;
      bestD = d;
    }
  }
  if (best) return best;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const r = Math.max(1, Math.round(6 / cam.zoom));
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
function setMode(m: Mode): void {
  mode = m;
  canvas.classList.toggle('placing', m !== 'none');
  panelDirty = true;
}
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  keys.add(e.code);
  const list = selectedArmies();
  const a = list[0];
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
    case 'KeyB':
      setMode(mode === 'flag' ? 'none' : 'flag');
      break;
    case 'KeyE':
      for (const x of list) order({ type: 'split', side: me, army: x.id });
      break;
    case 'KeyR':
      if (a) setMode('merge');
      break;
    case 'KeyX':
    case 'Delete':
      for (const x of list) if (!x.garrison) order({ type: 'disband', side: me, army: x.id });
      break;
    case 'KeyV':
      if (a && !a.garrison) {
        const level = ((a.share + 1) % 3) as 0 | 1 | 2;
        for (const x of list) if (!x.garrison) order({ type: 'share', side: me, army: x.id, level });
      }
      break;
    case 'KeyH':
      select(myArmies().find((x) => x.garrison)?.id ?? null);
      break;
    case 'KeyF':
      if (a) lookAt(a);
      break;
    case 'KeyQ':
      // Select every field army.
      selected.clear();
      for (const x of myArmies()) if (!x.garrison) selected.add(x.id);
      panelDirty = true;
      break;
    case 'Tab': {
      e.preventDefault();
      const field = myArmies().filter((x) => !x.garrison);
      if (!field.length) break;
      const k = field.findIndex((x) => x.id === a?.id);
      select(field[(k + (e.shiftKey ? field.length - 1 : 1)) % field.length].id);
      break;
    }
    case 'Home':
    case 'KeyM':
      showWholeMap();
      break;
    case 'Escape':
      if (mode !== 'none') setMode('none');
      else select(null);
      break;
    default:
      if (/^Digit[1-9]$/.test(e.code)) {
        const n = Number(e.code.slice(5));
        const t = myArmies().find((x) => x.label === n);
        if (t) {
          if (selected.size === 1 && selected.has(t.id)) lookAt(t);
          select(t.id, e.shiftKey);
        }
      }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ---------- Top bar and panel ----------
let panelDirty = true;
let lastPanel = 0;
const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toString());
function clock(ticks: number): string {
  const s = Math.floor(ticks / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const PRESETS: { name: string; mix: number[] }[] = [
  { name: 'Line', mix: [3, 1, 2, 0] },
  { name: 'Shield wall', mix: [2, 4, 1, 0] },
  { name: 'Bowmen', mix: [1, 1, 4, 0] },
  { name: 'Horse', mix: [0, 0, 0, 1] },
  { name: 'Mixed', mix: [2, 2, 2, 1] },
];
const REGION_ICON: Record<string, string> = { farmland: '🌾', mines: '⛏', timber: '🌲' };

function updateHud(): void {
  // Select an army the player just created.
  for (const a of state.armies)
    if (!knownIds.has(a.id)) {
      knownIds.add(a.id);
      if (pendingSelectNew && a.side === me) {
        select(a.id);
        pendingSelectNew = false;
      }
    }
  const now = performance.now();
  if (!panelDirty && now - lastPanel < 250) return;
  lastPanel = now;
  panelDirty = false;
  const my = state.sides[me];
  const en = state.sides[foe];
  const held = (sd: Side) => state.regions.reduce((p, r) => p + r.held[sd], 0);
  const cls = (sd: Side) => (sd === 0 ? 'red' : 'blue');
  topbar.innerHTML =
    `<span>${clock(state.tick)} ${paused ? '<b>PAUSED</b>' : `${SPEEDS[speedIdx]}×`} <span style="color:#888">${fps.toFixed(0)} fps · sim ${simMs.toFixed(1)} ms</span></span>` +
    `<span class="${cls(me)}">You: <b>${fmt(my.alive)}</b> / ${fmt(my.cap)} soldiers · recruits <b>+${my.rate.toFixed(0)}</b>/s · regions <b>${held(me).toFixed(1)}</b> · capital ${Math.ceil((my.capitalHp / cfg.capital.hp) * 100)}%</span>` +
    `<span class="${cls(foe)}">Enemy: <b>${fmt(en.alive)}</b> · +${en.rate.toFixed(0)}/s · regions <b>${held(foe).toFixed(1)}</b> · capital ${Math.ceil((en.capitalHp / cfg.capital.hp) * 100)}%</span>` +
    `<span>Lost ${fmt(my.lost)} · killed ${fmt(en.lost)}</span>` +
    (state.sides[me].ai ? `<span><b>The computer is playing your side</b> until you give an order</span>` : '');

  const list = selectedArmies();
  const sel = list[0];
  let html = '<h3>Your armies</h3>';
  for (const a of myArmies().sort((p, q) => (p.garrison ? -1 : q.garrison ? 1 : p.label - q.label))) {
    const name = a.garrison ? 'Garrison' : `Army ${a.label}`;
    const share = a.garrison ? '' : ['off', '', '★'][a.share];
    const types = a.counts.map((n, k) => (n >= 1 ? `${KIND_ICON[k]}${fmt(n)}` : '')).filter(Boolean).join(' ');
    html += `<div class="army ${selected.has(a.id) ? 'sel' : ''}" data-id="${a.id}"><span><span class="swatch" style="background:${armyColor(a)}"></span>${name} <span class="muted">${share}</span><br><span class="muted">${types}</span></span><b>${fmt(a.count)}</b></div>`;
  }
  html += `<div style="margin-top:6px"><button data-act="flag" class="${mode === 'flag' ? 'on' : ''}">+ New army (B)</button><button data-act="all">All armies (Q)</button></div>`;
  if (list.length > 1) {
    const total = list.reduce((p, a) => p + a.count, 0);
    html += `<h3 style="margin-top:10px">${list.length} armies selected: ${fmt(total)}</h3>`;
    html += `<div class="muted">Right-click: they spread into a line facing that way. Shift+right-click: march through.</div>`;
    html += `<div style="margin-top:6px"><button data-act="merge">Merge into… (R)</button><button data-act="mergeall">Merge them together</button></div>`;
  }
  if (sel && list.length === 1) {
    html += `<h3 style="margin-top:10px">${sel.garrison ? 'Garrison' : `Army ${sel.label}`}: ${fmt(sel.count)}</h3>`;
    html += `<div class="muted">${sel.mode === 'move' ? 'Marching (ignores enemies until it arrives)' : 'Attacking: stops to fight enemies it meets'} · ${Math.round((sel.arrived / Math.max(1, sel.count)) * 100)}% at the flag</div>`;
    html += `<table style="margin-top:6px;width:100%;border-collapse:collapse">`;
    for (let k = 0; k < K; k++) {
      html +=
        `<tr><td>${KIND_ICON[k]} ${KINDS[k].name}</td><td style="text-align:right"><b>${fmt(sel.counts[k])}</b></td>` +
        `<td style="text-align:right">${sel.counts[k] >= 1 ? `<button data-detach="${k}" title="Make these a new army">Detach</button>` : ''}</td></tr>`;
    }
    html += `</table>`;
    html += `<div style="margin-top:8px">Recruit recipe:</div><table style="width:100%">`;
    for (let k = 0; k < K; k++) {
      html += `<tr><td>${KIND_ICON[k]} ${KINDS[k].name}</td><td style="text-align:right"><button data-mix="${k}" data-d="-1">−</button><b style="display:inline-block;width:14px;text-align:center">${sel.mix[k]}</b><button data-mix="${k}" data-d="1">+</button></td></tr>`;
    }
    html += `</table><div>${PRESETS.map((p, k) => `<button data-preset="${k}">${p.name}</button>`).join('')}</div>`;
    if (!sel.garrison) {
      html +=
        `<div style="margin-top:6px">Share of recruits (V):<br>` +
        ['Off', 'Normal', 'Priority'].map((t, k) => `<button data-share="${k}" class="${sel.share === k ? 'on' : ''}">${t}</button>`).join('') +
        '</div>';
    }
    html +=
      `<div style="margin-top:6px"><button data-act="split">Split in half (E)</button><button data-act="merge" class="${mode === 'merge' ? 'on' : ''}">Merge into… (R)</button>` +
      (sel.garrison ? '' : `<button data-act="disband">Send home (X)</button>`) +
      '</div>';
    html += `<div class="muted" style="margin-top:6px">Right-click: attack-move. Shift+right-click: march through.</div>`;
  } else if (!sel) {
    html += `<div class="muted" style="margin-top:8px">Click a flag or a crowd of your soldiers to select an army. Drag a box or Shift+click to select several.</div>`;
  }
  html += `<h3 style="margin-top:12px">Regions</h3>`;
  state.map.regions.forEach((r, k) => {
    const h = state.regions[k].held;
    if (h[me] < 0.05 && h[foe] < 0.05) return;
    html += `<div class="muted">${REGION_ICON[r.kind]} ${r.name}: <span style="color:#ff8a7a">${Math.round(h[0] * 100)}%</span> / <span style="color:#8ab0ff">${Math.round(h[1] * 100)}%</span></div>`;
  });
  html +=
    `<h3 style="margin-top:12px">Computer players</h3>` +
    `<label><input type="checkbox" data-ai="${foe}" ${state.sides[foe].ai ? 'checked' : ''}> Enemy AI</label>` +
    `<label><input type="checkbox" data-ai="${me}" ${state.sides[me].ai ? 'checked' : ''}> AI plays my side</label>` +
    `<div class="muted">Seed ${seed}</div>`;
  panel.innerHTML = html;
}

panel.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const row = t.closest('.army') as HTMLElement | null;
  if (row) {
    const id = Number(row.dataset.id);
    if (mode === 'merge') {
      for (const a of selectedArmies()) if (a.id !== id) order({ type: 'merge', side: me, army: a.id, into: id });
      setMode('none');
      select(id);
      return;
    }
    if (selected.size === 1 && selected.has(id)) {
      const a = state.armies.find((x) => x.id === id);
      if (a) lookAt(a);
    }
    select(id, (e as MouseEvent).shiftKey);
    return;
  }
  const list = selectedArmies();
  const sel = list[0];
  if (t.dataset.share !== undefined) for (const a of list) if (!a.garrison) order({ type: 'share', side: me, army: a.id, level: Number(t.dataset.share) as 0 | 1 | 2 });
  if (t.dataset.detach !== undefined && sel) {
    order({ type: 'detach', side: me, army: sel.id, kind: Number(t.dataset.detach) });
    pendingSelectNew = true;
  }
  if (t.dataset.mix !== undefined && sel) {
    const mix = [...sel.mix];
    const k = Number(t.dataset.mix);
    mix[k] = Math.max(0, Math.min(cfg.kinds.maxMix, mix[k] + Number(t.dataset.d)));
    order({ type: 'mix', side: me, army: sel.id, mix });
  }
  if (t.dataset.preset !== undefined && sel) order({ type: 'mix', side: me, army: sel.id, mix: PRESETS[Number(t.dataset.preset)].mix });
  switch (t.dataset.act) {
    case 'flag':
      setMode(mode === 'flag' ? 'none' : 'flag');
      break;
    case 'all':
      selected.clear();
      for (const a of myArmies()) if (!a.garrison) selected.add(a.id);
      break;
    case 'split':
      for (const a of list) order({ type: 'split', side: me, army: a.id });
      break;
    case 'merge':
      if (sel) setMode('merge');
      break;
    case 'mergeall': {
      const into = list.filter((a) => !a.garrison).sort((p, q) => q.count - p.count)[0] ?? list[0];
      for (const a of list) if (a.id !== into.id && !a.garrison) order({ type: 'merge', side: me, army: a.id, into: into.id });
      select(into.id);
      break;
    }
    case 'disband':
      for (const a of list) if (!a.garrison) order({ type: 'disband', side: me, army: a.id });
      break;
  }
  panelDirty = true;
});
panel.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.ai === undefined) return;
  const side = Number(t.dataset.ai) as Side;
  if (side === me) kickStart = false;
  queue.push({ type: 'control', side, ai: t.checked });
});

help.innerHTML =
  '<kbd>B</kbd> new army · <b>click</b> select · <b>drag</b>/<b>Shift+click</b> select several · <kbd>Q</kbd> all armies · <b>right-click</b> attack-move (several spread into a line) · <b>Shift+right-click</b> march through<br>' +
  '<kbd>E</kbd> split · <kbd>R</kbd> merge · <kbd>X</kbd> send home · <kbd>V</kbd> recruit share · panel: detach a unit type, recruit recipe · <kbd>1</kbd>–<kbd>9</kbd> pick army (twice: jump) · <kbd>Tab</kbd> next · <kbd>H</kbd> garrison<br>' +
  '<kbd>WASD</kbd>/arrows/edges pan · wheel zoom · middle-drag pan · <kbd>M</kbd> whole map · <kbd>Space</kbd> pause · <kbd>-</kbd>/<kbd>=</kbd> speed · ' +
  KINDS.map((k, i) => `${KIND_ICON[i]} ${k.name}`).join(' · ');

function showEnd(): void {
  const o = state.outcome!;
  const won = o.winner === me;
  endBox.hidden = false;
  endBox.innerHTML =
    `<div><h1>${won ? 'Victory' : 'Defeat'}</h1>` +
    `<div>${won ? 'The enemy capital has fallen.' : 'Your capital has fallen.'} Match time ${clock(o.tick)}.</div>` +
    `<div>Your losses ${fmt(state.sides[me].lost)} · enemy losses ${fmt(state.sides[foe].lost)}</div>` +
    `<button id="again">New match</button><button id="look">Keep looking</button></div>`;
  document.getElementById('again')!.onclick = () => {
    params.set('seed', String(Math.floor(Math.random() * 1e6)));
    location.search = params.toString();
  };
  document.getElementById('look')!.onclick = () => (endBox.hidden = true);
}

startUpdateCheck(document.getElementById('update')!);
requestAnimationFrame(frame);
