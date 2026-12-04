// Browser entry point: game loop, input, top bar, side panel.
// The simulation runs at a fixed 10 ticks per second; orders are queued and
// handed to the next tick, so a match can always be replayed from its seed
// and orders.

import { cfg, TPS } from './sim/config';
import { createState, type Army, type Side } from './sim/state';
import { step } from './sim/sim';
import type { Command } from './sim/armies';
import { armyColor, drawMinimap, View, type Camera } from './render/view';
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
function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  dprScale = dpr;
}
let dprScale = 1;
window.addEventListener('resize', resize);
resize();

// ---------- Orders ----------
const queue: Command[] = [];
let selected: number | null = null;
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
function selectedArmy(): Army | undefined {
  return state.armies.find((a) => a.id === selected && a.side === me);
}
function select(id: number | null): void {
  selected = id;
  panelDirty = true;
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
  drawMinimap(miniCtx, view, state, cam, W, H, mini.width);
  updateHud();
  requestAnimationFrame(frame);
}

// ---------- Events (toasts) ----------
const lastOwner = state.nodes.map((n) => n.owner);
let lastCapitalAlert = -1e9;
let lastCapHp = state.sides[me].capitalHp;
function afterTick(): void {
  state.nodes.forEach((n, k) => {
    if (n.owner !== lastOwner[k]) {
      if (n.owner === me) toast('Node captured.');
      else if (lastOwner[k] === me) toast('Node lost!');
      lastOwner[k] = n.owner;
    }
  });
  const hp = state.sides[me].capitalHp;
  if (hp < lastCapHp - 0.01 && state.tick - lastCapitalAlert > 20 * TPS) {
    toast('Your capital is under attack!');
    lastCapitalAlert = state.tick;
  }
  lastCapHp = hp;
  if (selected !== null && !state.armies.some((a) => a.id === selected)) select(null);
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
  if (document.hasFocus() && mouseX >= 0) {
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
  cam.zoom = Math.max(Math.min(W, H) / size * 0.9, Math.min(40, cam.zoom * factor));
  const after = toTile(px, py);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}
function showWholeMap(): void {
  cam.x = size / 2;
  cam.y = size / 2;
  cam.zoom = (Math.min(W, H) / size) * 0.95;
}

// ---------- Mouse ----------
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });
let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
canvas.addEventListener('mousemove', (e) => {
  mouseX = e.offsetX;
  mouseY = e.offsetY;
  if (drag) {
    const dx = e.offsetX - drag.x;
    const dy = e.offsetY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    cam.x = drag.cx - dx / cam.zoom;
    cam.y = drag.cy - dy / cam.zoom;
  }
});
canvas.addEventListener('mouseleave', () => {
  mouseX = -1;
});
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 1) {
    e.preventDefault();
    drag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y, moved: false };
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 1) drag = null;
});
canvas.addEventListener('click', (e) => {
  const p = toTile(e.offsetX, e.offsetY);
  if (mode === 'flag') {
    if (myArmies().length >= cfg.army.maxArmiesPerSide) toast(`At most ${cfg.army.maxArmiesPerSide} armies.`);
    else order({ type: 'flag', side: me, x: p.x, y: p.y });
    if (!e.shiftKey) setMode('none');
    // Select the new army once it exists.
    pendingSelectNew = true;
    return;
  }
  const hit = armyAt(p.x, p.y);
  if (mode === 'merge') {
    const a = selectedArmy();
    if (a && hit && hit.id !== a.id) {
      order({ type: 'merge', side: me, army: a.id, into: hit.id });
      select(hit.id);
    }
    setMode('none');
    return;
  }
  select(hit ? hit.id : null);
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button !== 2) return;
  const a = selectedArmy();
  if (!a) return;
  const p = toTile(e.offsetX, e.offsetY);
  if (p.x < 0 || p.y < 0 || p.x >= size || p.y >= size) return;
  order({ type: 'move', side: me, army: a.id, x: p.x, y: p.y, mode: e.shiftKey ? 'move' : 'attack' });
});
let pendingSelectNew = false;
let knownIds = new Set(state.armies.map((a) => a.id));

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
        n += a.layer[yy * size + xx];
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
    const a = selectedArmy();
    if (a) order({ type: 'move', side: me, army: a.id, x: e.offsetX * k, y: e.offsetY * k, mode: e.shiftKey ? 'move' : 'attack' });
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
  const a = selectedArmy();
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
      if (a) order({ type: 'split', side: me, army: a.id });
      break;
    case 'KeyR':
      if (a) setMode('merge');
      break;
    case 'KeyX':
    case 'Delete':
      if (a && !a.garrison) order({ type: 'disband', side: me, army: a.id });
      break;
    case 'KeyV':
      if (a && !a.garrison) order({ type: 'share', side: me, army: a.id, level: ((a.share + 1) % 3) as 0 | 1 | 2 });
      break;
    case 'KeyH':
      select(myArmies().find((x) => x.garrison)?.id ?? null);
      break;
    case 'KeyF': {
      const s = selectedArmy();
      const c = s ? centreOf(s) : null;
      if (c) {
        cam.x = c.x;
        cam.y = c.y;
      }
      break;
    }
    case 'Tab': {
      e.preventDefault();
      const list = myArmies().filter((x) => !x.garrison);
      if (!list.length) break;
      const k = list.findIndex((x) => x.id === selected);
      select(list[(k + (e.shiftKey ? list.length - 1 : 1)) % list.length].id);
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
          if (selected === t.id) {
            const c = centreOf(t);
            if (c) {
              cam.x = c.x;
              cam.y = c.y;
            }
          }
          select(t.id);
        }
      }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function centreOf(a: Army): { x: number; y: number } | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  if (a.x0 > a.x1) return { x: a.x, y: a.y };
  for (let y = a.y0; y <= a.y1; y++)
    for (let x = a.x0; x <= a.x1; x++) {
      const v = a.layer[y * size + x];
      n += v;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
    }
  return n > 0 ? { x: sx / n, y: sy / n } : { x: a.x, y: a.y };
}

// ---------- Top bar and panel ----------
let panelDirty = true;
let lastPanel = 0;
const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toString());
function clock(ticks: number): string {
  const s = Math.floor(ticks / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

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
  const nodes = (sd: Side) => state.nodes.filter((n) => n.owner === sd).length;
  const unsupplied = state.nodes.filter((n) => n.owner === me && !n.supplied).length;
  const cls = (sd: Side) => (sd === 0 ? 'red' : 'blue');
  topbar.innerHTML =
    `<span>${clock(state.tick)} ${paused ? '<b>PAUSED</b>' : `${SPEEDS[speedIdx]}×`}</span>` +
    `<span class="${cls(me)}">You: <b>${fmt(my.alive)}</b> / ${fmt(my.cap)} soldiers · +${my.rate.toFixed(0)}/s · nodes <b>${nodes(me)}</b>${unsupplied ? ` (${unsupplied} cut off)` : ''} · capital ${Math.ceil((my.capitalHp / cfg.capital.hp) * 100)}%</span>` +
    `<span class="${cls(foe)}">Enemy: <b>${fmt(en.alive)}</b> soldiers · nodes <b>${nodes(foe)}</b> · capital ${Math.ceil((en.capitalHp / cfg.capital.hp) * 100)}%</span>` +
    `<span>Lost ${fmt(my.lost)} · killed ${fmt(en.lost)}</span>` +
    (state.sides[me].ai ? `<span><b>The computer is playing your side</b> until you give an order</span>` : '') +
    `<span style="margin-left:auto;color:#888">${fps.toFixed(0)} fps · sim ${simMs.toFixed(1)} ms</span>`;

  const sel = selectedArmy();
  let html = '<h3>Your armies</h3>';
  for (const a of myArmies().sort((p, q) => (p.garrison ? -1 : q.garrison ? 1 : p.label - q.label))) {
    const name = a.garrison ? 'Garrison' : `Army ${a.label}`;
    const share = a.garrison ? '' : ['off', '', '★'][a.share];
    html += `<div class="army ${a.id === selected ? 'sel' : ''}" data-id="${a.id}"><span><span class="swatch" style="background:${armyColor(a)}"></span>${name} <span class="muted">${share}</span></span><b>${fmt(a.count)}</b></div>`;
  }
  html += `<div style="margin-top:6px"><button data-act="flag" class="${mode === 'flag' ? 'on' : ''}">+ New army (B)</button></div>`;
  if (sel) {
    html += `<h3 style="margin-top:10px">${sel.garrison ? 'Garrison' : `Army ${sel.label}`}: ${fmt(sel.count)}</h3>`;
    html += `<div class="muted">${sel.mode === 'move' ? 'Marching (ignores enemies until it arrives)' : 'Attacking: stops to fight enemies it meets'} · ${Math.round((sel.arrived / Math.max(1, sel.count)) * 100)}% at the flag</div>`;
    if (!sel.garrison) {
      html += `<div style="margin-top:6px">New recruits (V):<br>` +
        ['Off', 'Normal', 'Priority'].map((t, k) => `<button data-share="${k}" class="${sel.share === k ? 'on' : ''}">${t}</button>`).join('') + '</div>';
    }
    html += `<div style="margin-top:6px"><button data-act="split">Split in half (E)</button><button data-act="merge" class="${mode === 'merge' ? 'on' : ''}">Merge into… (R)</button>` +
      (sel.garrison ? '' : `<button data-act="disband">Send home (X)</button>`) + '</div>';
    html += `<div class="muted" style="margin-top:6px">Right-click: attack-move. Shift+right-click: march through.</div>`;
  } else {
    html += `<div class="muted" style="margin-top:8px">Click a flag or a crowd of your soldiers to select an army.</div>`;
  }
  html += `<h3 style="margin-top:12px">Computer players</h3>` +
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
    if (mode === 'merge' && selected !== null && id !== selected) {
      order({ type: 'merge', side: me, army: selected, into: id });
      setMode('none');
    }
    if (selected === id) {
      const a = state.armies.find((x) => x.id === id);
      const c = a ? centreOf(a) : null;
      if (c) {
        cam.x = c.x;
        cam.y = c.y;
      }
    }
    select(id);
    return;
  }
  const sel = selectedArmy();
  if (t.dataset.share !== undefined && sel) order({ type: 'share', side: me, army: sel.id, level: Number(t.dataset.share) as 0 | 1 | 2 });
  switch (t.dataset.act) {
    case 'flag':
      setMode(mode === 'flag' ? 'none' : 'flag');
      break;
    case 'split':
      if (sel) order({ type: 'split', side: me, army: sel.id });
      break;
    case 'merge':
      if (sel) setMode('merge');
      break;
    case 'disband':
      if (sel) order({ type: 'disband', side: me, army: sel.id });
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
  '<kbd>B</kbd> new army flag · <b>click</b> select army · <b>right-click</b> attack-move · <b>Shift+right-click</b> march through · ' +
  '<kbd>E</kbd> split · <kbd>R</kbd> merge · <kbd>X</kbd> send home · <kbd>V</kbd> recruit share · <kbd>1</kbd>–<kbd>9</kbd> pick army (twice: jump) · <kbd>Tab</kbd> next · <kbd>H</kbd> garrison<br>' +
  '<kbd>WASD</kbd>/arrows/edges pan · wheel zoom · middle-drag pan · <kbd>M</kbd> whole map · <kbd>Space</kbd> pause · <kbd>-</kbd>/<kbd>=</kbd> speed';

function showEnd(): void {
  const o = state.outcome!;
  const won = o.winner === me;
  endBox.hidden = false;
  endBox.innerHTML = `<div><h1>${won ? 'Victory' : 'Defeat'}</h1>` +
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
