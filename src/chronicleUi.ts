// The chronicle panel and the charts on the end screen: reads
// state.chronicle (written by the sim) and draws it.

import { cfg, KINGDOM_NAMES, SIDES, T, TPS, type ChronicleEntry, type HistorySample, type SimState } from './sim/index';

type Metric = 'alive' | 'people' | 'land' | 'lost';
const TITLES: Record<Metric, string> = { alive: '⚔ Soldiers', people: '👥 People', land: '🗺 Land (tiles)', lost: '☠ Fallen (all time)' };
const ICONS: Record<ChronicleEntry['kind'], string> = { kingdom: '♛', town: '🏠', war: '⚔', battle: '☠', peace: '🤝', wild: '🐺', season: '❄', hero: '⭐', bridge: '🌉', push: '➹', raid: '🐎', weather: '🌊' };

const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Math.round(n).toLocaleString('en'));

/** Canvases for the charts; fill them with drawCharts. */
export function chartsHtml(metrics: Metric[] = ['alive', 'people', 'land', 'lost']): string {
  return `<div class="charts">${metrics.map((m) => `<div><div class="ct">${TITLES[m]}</div><canvas data-chart="${m}" width="300" height="110"></canvas></div>`).join('')}</div>`;
}

/** One line per kingdom, years marked along the bottom. */
export function drawCharts(root: HTMLElement, s: SimState, sideCss: readonly string[]): void {
  const samples = s.chronicle.samples;
  for (const c of root.querySelectorAll<HTMLCanvasElement>('canvas[data-chart]')) drawChart(c, samples, c.dataset.chart as Metric, sideCss, s.tick);
}

function drawChart(c: HTMLCanvasElement, samples: HistorySample[], m: Metric, sideCss: readonly string[], now: number): void {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 300;
  const h = c.clientHeight || 110;
  if (c.width !== w * dpr) {
    c.width = w * dpr;
    c.height = h * dpr;
  }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#151515';
  g.fillRect(0, 0, w, h);
  const end = Math.max(now, samples.length ? samples[samples.length - 1].tick : 1, 1);
  const year = cfg.kingdom.secondsPerSeason * cfg.kingdom.seasons.length * TPS;
  const pad = { l: 4, r: 4, t: 6, b: 12 };
  const X = (t: number) => pad.l + (t / end) * (w - pad.l - pad.r);
  // Years.
  g.fillStyle = '#666';
  g.font = '9px sans-serif';
  g.strokeStyle = '#2a2a2a';
  const every = Math.max(1, Math.ceil(end / year / 8));
  for (let y = every; y * year <= end; y += every) {
    const x = X(y * year);
    g.beginPath();
    g.moveTo(x, pad.t);
    g.lineTo(x, h - pad.b);
    g.stroke();
    g.fillText(`Y${y + 1}`, x + 2, h - 2);
  }
  if (samples.length < 2) {
    g.fillStyle = '#888';
    g.fillText('The record is just beginning…', 8, h / 2);
    return;
  }
  let max = 1;
  for (const p of samples) for (const sd of SIDES) max = Math.max(max, p[m][sd]);
  const Y = (v: number) => h - pad.b - (v / max) * (h - pad.t - pad.b);
  g.lineWidth = 1.6;
  for (const sd of SIDES) {
    g.strokeStyle = sideCss[sd];
    g.beginPath();
    samples.forEach((p, i) => (i ? g.lineTo(X(p.tick), Y(p[m][sd])) : g.moveTo(X(p.tick), Y(p[m][sd]))));
    g.stroke();
  }
  g.fillStyle = '#aaa';
  g.fillText(`max ${fmt(max)}`, w - 60, pad.t + 8);
}

/** The dated list of big moments, newest first. Rows carry data-x / data-y for the camera. */
export function entriesHtml(s: SimState, sideCss: readonly string[], calendar: (tick: number) => string, limit = 200): string {
  const list = s.chronicle.entries.slice(-limit).reverse();
  if (!list.length) return '<div class="muted">Nothing worth remembering has happened yet.</div>';
  let html = '';
  let last = '';
  for (const e of list) {
    const when = calendar(e.tick);
    if (when !== last) html += `<div class="cd">${when}</div>`;
    last = when;
    const col = e.side >= 0 ? sideCss[e.side] : '#bbb';
    html += `<div class="ce" data-x="${e.x}" data-y="${e.y}" title="Click to look"><span style="color:${col}">${ICONS[e.kind]}</span> ${e.text}${lossBar(e, sideCss)}</div>`;
  }
  return html;
}

/** A thin bar split by what each kingdom lost in a battle (once it is over). */
function lossBar(e: ChronicleEntry, sideCss: readonly string[]): string {
  const l = e.losses;
  if (!l) return '';
  const sum = l.reduce((a, b) => a + b, 0);
  if (sum <= 0) return '';
  const parts = SIDES.filter((sd) => (l[sd] ?? 0) > 0)
    .map((sd) => `<span style="width:${((100 * l[sd]) / sum).toFixed(1)}%;background:${sideCss[sd]}" title="${KINGDOM_NAMES[sd]} lost ${fmt(l[sd])}"></span>`)
    .join('');
  return `<div class="lbar">${parts}</div>`;
}

/** The biggest battles of the match so far, biggest first. */
export function greatBattlesHtml(s: SimState, sideCss: readonly string[], calendar: (tick: number) => string, n = 5): string {
  const top = s.chronicle.entries.filter((e) => e.kind === 'battle' && (e.dead ?? 0) > 0).sort((a, b) => (b.dead ?? 0) - (a.dead ?? 0)).slice(0, n);
  if (!top.length) return '<span class="muted">⚔ No great battles yet.</span>';
  const won = battlesWon(s);
  const wonLine = won.some((v) => v > 0) ? `<div class="muted" style="margin:2px 0 4px">Battles won: ${SIDES.map((sd) => `<span style="color:${sideCss[sd]}">${KINGDOM_NAMES[sd]} ${won[sd]}</span>`).join(' · ')}</div>` : '';
  return (
    '<b>⚔ Greatest battles</b>' +
    wonLine +
    top
      .map((e, k) => {
        const held = e.held !== undefined && e.held >= 0 ? ` · <span style="color:${sideCss[e.held]}">${KINGDOM_NAMES[e.held]}</span> held` : s.chronicle.battle && s.chronicle.entries[s.chronicle.battle.entry] === e ? ' · <span style="color:#f0c060">raging now</span>' : '';
        return `<div class="ce gb" data-x="${e.x}" data-y="${e.y}" title="Click to look">${k + 1}. ${e.name || 'A battle in the wilds'} <span class="muted">${calendar(e.tick)} · ${fmt(e.dead ?? 0)} fell${held}</span>${lossBar(e, sideCss)}</div>`;
      })
      .join('')
  );
}

/** One line on how the match went, for the end screen. */
export function summaryLine(s: SimState): string {
  const n = s.chronicle.entries;
  const battles = n.filter((e) => e.kind === 'battle').length;
  const sieges = n.filter((e) => e.kind === 'war' && /lays siege/.test(e.text)).length;
  const taken = n.filter((e) => e.kind === 'war' && /takes|burnt/.test(e.text)).length;
  const won = battlesWon(s);
  const wonText = won.some((v) => v > 0) ? ` · battles won: ${SIDES.map((sd) => `${KINGDOM_NAMES[sd]} ${won[sd]}`).join(', ')}` : '';
  return `${battles} battles · ${sieges} sieges · ${taken} towns taken or burnt · ${SIDES.map((sd) => `${KINGDOM_NAMES[sd]} lost ${fmt(s.sides[sd].lost)}`).join(' · ')}${wonText}`;
}

/** Battles each kingdom won: those that ended with it holding the field. */
export function battlesWon(s: SimState): number[] {
  const won = SIDES.map(() => 0);
  for (const e of s.chronicle.entries) if (e.kind === 'battle' && e.held !== undefined && e.held >= 0) won[e.held]++;
  return won;
}

// ---------- The time-lapse: who held the land, year by year ----------

/** A canvas and a play button; fill with drawTimelapse. */
export function timelapseHtml(): string {
  return `<div class="tl"><canvas data-tl width="240" height="240"></canvas><div class="tlside"><button data-tlplay>▶ Play the years</button><div class="tllabel" data-tllabel></div><div class="muted">Who held the land, from the first landing to now. Towns are dots, capitals are bigger, and battles flare up as crosses.</div></div></div>`;
}

let base: { size: number; img: ImageData } | null = null;
let playing = 0;

/** The land under the colours: water, rivers, mountains, the rest. */
function landBase(s: SimState, n: number): ImageData {
  if (base && base.size === n) return base.img;
  const img = new ImageData(n, n);
  const size = s.map.size;
  const f = size / n;
  const ter = s.map.terrain;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const t = ter[Math.min(size - 1, Math.floor(y * f + f / 2)) * size + Math.min(size - 1, Math.floor(x * f + f / 2))];
      const c = t === T.WATER ? [22, 38, 58] : t === T.RIVER || t === T.FORD ? [40, 70, 100] : t === T.MOUNTAIN ? [86, 82, 78] : t === T.FOREST ? [44, 58, 40] : [62, 66, 52];
      const o = (y * n + x) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
  base = { size: n, img };
  return img;
}

/** Draw picture `idx` (default: the latest) of the time-lapse. */
export function drawTimelapse(root: HTMLElement, s: SimState, sideRgb: readonly (readonly number[])[], calendar: (tick: number) => string, idx = -1): void {
  const c = root.querySelector<HTMLCanvasElement>('canvas[data-tl]');
  const maps = s.chronicle.maps ?? [];
  if (!c || !maps.length) return;
  const snap = maps[idx < 0 ? maps.length - 1 : Math.min(idx, maps.length - 1)];
  const n = Math.round(Math.sqrt(snap.own.length));
  const img = new ImageData(new Uint8ClampedArray(landBase(s, n).data), n, n);
  const d = img.data;
  for (let i = 0; i < snap.own.length; i++) {
    const o = snap.own[i];
    if (o === 255) continue;
    const [r, g, b] = sideRgb[o];
    d[i * 4] = d[i * 4] * 0.35 + r * 0.65;
    d[i * 4 + 1] = d[i * 4 + 1] * 0.35 + g * 0.65;
    d[i * 4 + 2] = d[i * 4 + 2] * 0.35 + b * 0.65;
  }
  const off = document.createElement('canvas');
  off.width = off.height = n;
  off.getContext('2d')!.putImageData(img, 0, 0);
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(off, 0, 0, c.width, c.height);
  const k = c.width / s.map.size;
  for (let i = 0; i < snap.towns.length; i += 4) {
    const [x, y, sd, lv] = snap.towns.slice(i, i + 4);
    g.beginPath();
    g.arc(x * k, y * k, lv >= 4 ? 4.5 : 1.5 + lv * 0.6, 0, Math.PI * 2);
    g.fillStyle = lv >= 4 ? '#fff' : '#e8e2d0';
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = sd === 255 ? '#666' : `rgb(${sideRgb[sd].map((v) => v * 0.5).join(',')})`;
    g.stroke();
  }
  // Battles fought lately flare up where they were, fading as they grow old.
  const fresh = cfg.chronicle.timelapseBattleSeconds * TPS;
  for (const e of s.chronicle.entries) {
    if (e.kind !== 'battle' || e.tick > snap.tick || snap.tick - e.tick > fresh) continue;
    const a = 1 - (snap.tick - e.tick) / fresh;
    const r = Math.min(7, 2.5 + Math.sqrt(e.dead ?? 0) / 12);
    const x = e.x * k;
    const y = e.y * k;
    g.beginPath();
    g.moveTo(x - r, y - r);
    g.lineTo(x + r, y + r);
    g.moveTo(x + r, y - r);
    g.lineTo(x - r, y + r);
    g.strokeStyle = `rgba(20,10,5,${(0.3 + 0.5 * a).toFixed(2)})`;
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = `rgba(255,${Math.round(220 - 140 * a)},70,${(0.4 + 0.6 * a).toFixed(2)})`;
    g.lineWidth = 2.2;
    g.stroke();
  }
  const label = root.querySelector<HTMLElement>('[data-tllabel]');
  if (label) label.textContent = calendar(snap.tick);
}

/** Play the time-lapse from the start, over a few seconds; stops if the canvas goes away. */
export function playTimelapse(root: HTMLElement, s: SimState, sideRgb: readonly (readonly number[])[], calendar: (tick: number) => string): void {
  const maps = s.chronicle.maps ?? [];
  if (maps.length < 2) return;
  const run = ++playing;
  const secs = Math.min(20, Math.max(6, maps.length * 0.12));
  const t0 = performance.now();
  const frame = () => {
    if (run !== playing || !root.isConnected || !root.querySelector('canvas[data-tl]')) return;
    const f = Math.min(1, (performance.now() - t0) / 1000 / secs);
    drawTimelapse(root, s, sideRgb, calendar, Math.floor(f * (maps.length - 1)));
    if (f < 1) requestAnimationFrame(frame);
    else playing = 0;
  };
  requestAnimationFrame(frame);
}

/** True while the time-lapse is playing (so the live redraw leaves it alone). */
export const timelapsePlaying = () => playing !== 0;
