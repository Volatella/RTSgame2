// The chronicle panel and the charts on the end screen: reads
// state.chronicle (written by the sim) and draws it.

import { cfg, KINGDOM_NAMES, SIDES, TPS, type ChronicleEntry, type HistorySample, type SimState } from './sim/index';

type Metric = 'alive' | 'people' | 'land' | 'lost';
const TITLES: Record<Metric, string> = { alive: '⚔ Soldiers', people: '👥 People', land: '🗺 Land (tiles)', lost: '☠ Fallen (all time)' };
const ICONS: Record<ChronicleEntry['kind'], string> = { kingdom: '♛', town: '🏠', war: '⚔', battle: '☠', peace: '🤝', wild: '🐺', season: '❄', hero: '⭐' };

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
    html += `<div class="ce" data-x="${e.x}" data-y="${e.y}" title="Click to look"><span style="color:${col}">${ICONS[e.kind]}</span> ${e.text}</div>`;
  }
  return html;
}

/** One line on how the match went, for the end screen. */
export function summaryLine(s: SimState): string {
  const n = s.chronicle.entries;
  const battles = n.filter((e) => e.kind === 'battle').length;
  const sieges = n.filter((e) => e.kind === 'war' && /lays siege/.test(e.text)).length;
  const taken = n.filter((e) => e.kind === 'war' && /takes|burnt/.test(e.text)).length;
  return `${battles} battles · ${sieges} sieges · ${taken} towns taken or burnt · ${SIDES.map((sd) => `${KINGDOM_NAMES[sd]} lost ${fmt(s.sides[sd].lost)}`).join(' · ')}`;
}
