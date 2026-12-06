// The 2D view. Reads the simulation state, never changes it.
//
// Armies are drawn two ways at once: a soft "heat" image (one pixel per tile,
// scaled up smoothly) that reads well from far out, and, when zoomed in,
// individual soldier marks scattered over each tile: a shape per unit type,
// drifting along the route while marching, pressing and jostling at the
// front. On top: arrows in flight, flashes where soldiers fall, and the scars
// battles leave on the ground.

import { armyCentre, armyPace, zoneRadius } from '../sim/armies';
import { routingShare } from '../sim/morale';
import { maxHp } from '../sim/structures';
import { siegeDays } from '../sim/siege';
import { BUILDINGS, has } from '../sim/crafts';
import { blasts, deaths } from '../sim/combat';
import { cfg, K, KIND, KINDS, seasonAt, T, TPS } from '../sim/config';
import { UNREACHABLE } from '../sim/field';
import { SIDES, type Army, type Side, type Siege, type SimState, type Structure, type WildBand } from '../sim/state';
import { kindCfg, wildCentre } from '../sim/wild';
import { drawTerrain, repaintTiles } from './terrainImage';
import { daylight, Sky } from './sky';
import { weather } from '../sim/weather';
import { championTitle, type Champion } from '../sim/champions';
import { rulerTitle } from '../sim/rulers';

export interface Camera {
  /** Centre of the screen, in tile coordinates. */
  x: number;
  y: number;
  /** Screen pixels per tile. */
  zoom: number;
}

export const SIDE_RGB: [number, number, number][] = [
  [214, 58, 44],
  [44, 104, 220],
  [150, 72, 204],
];
/** Farm field stripes per season: spring, summer, autumn, winter. */
const FIELD_RGB: [number, number, number][][] = [
  [[132, 176, 78], [112, 150, 66]],
  [[214, 190, 92], [186, 170, 70]],
  [[222, 178, 74], [168, 130, 70]],
  [[128, 104, 78], [108, 88, 66]],
];
/** Side colours for HTML. */
export const SIDE_CSS = ['#ff7a6a', '#7aa8ff', '#c08aff'];
/** A few shades per side, so different armies of one side can be told apart. */
const ARMY_SHADES: [number, number, number][][] = [
  [[229, 64, 46], [242, 121, 58], [201, 47, 79], [240, 160, 64], [212, 85, 58], [184, 58, 42]],
  [[47, 110, 230], [56, 160, 232], [90, 90, 224], [47, 192, 208], [74, 134, 240], [42, 82, 184]],
  [[156, 76, 214], [190, 98, 220], [128, 60, 190], [176, 110, 236], [140, 84, 200], [110, 50, 160]],
];
const GARRISON_RGB: [number, number, number][] = [
  [168, 50, 38],
  [36, 76, 156],
  [112, 50, 156],
];
export const KIND_ICON = KINDS.map((k) => k.symbol);

function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function armyRgb(a: Army): [number, number, number] {
  // Crowds: soldiers in the kingdom's bright colour, civilians a pale tint of it.
  if (a.zone) {
    const c = ARMY_SHADES[a.side][0];
    return a.civilian ? [Math.round(c[0] * 0.35 + 240 * 0.65), Math.round(c[1] * 0.35 + 228 * 0.65), Math.round(c[2] * 0.35 + 200 * 0.65)] : c;
  }
  if (a.garrison) return GARRISON_RGB[a.side];
  const shades = ARMY_SHADES[a.side];
  return shades[(a.label - 1) % shades.length];
}
export function armyColor(a: Army): string {
  return `rgb(${armyRgb(a).join(',')})`;
}
/** Each unit type a little lighter or darker than its army's colour. */
/** Zoom (pixels per tile) at which structures are drawn as built things, not icons. */
const BUILT_ZOOM = 2.5;
const KIND_TINT = [0, 0.25, 0.5, -0.35, 0.65, -0.2, 0];
/** Veterans: the kingdom's colour, half gilded. */
function veteranCss(rgb: ArrayLike<number>): string {
  return `rgb(${Math.round((rgb[0] + 240) / 2)},${Math.round((rgb[1] + 200) / 2)},${Math.round((rgb[2] + 90) / 2)})`;
}
const WILD_COLOUR: Record<string, string> = { bandit: 'rgb(48,40,52)', undead: 'rgb(150,170,140)', monster: 'rgb(110,60,30)' };

function tint([r, g, b]: [number, number, number], t: number): string {
  const f = (v: number) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

interface Arrow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t0: number;
  dur: number;
}
/** Screen rectangle of an army's badge, for clicking. */
export interface Badge {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Battle {
  x: number;
  y: number;
  /** Soldiers of each side in the area. */
  n: number[];
}
interface Flash {
  x: number;
  y: number;
  t0: number;
}

export class View {
  readonly terrain: HTMLCanvasElement;
  heat: HTMLCanvasElement;
  private heatCtx: CanvasRenderingContext2D;
  private heatImg: ImageData;
  land: HTMLCanvasElement;
  private landCtx: CanvasRenderingContext2D;
  private landImg: ImageData;
  /** Bridge tiles, drawn over the army colours. */
  private bridges: number[] = [];
  /** Bridges burning (tile, and the time the fire is out). */
  private burning: { i: number; until: number }[] = [];
  private scarCanvas: HTMLCanvasElement;
  private scarCtx: CanvasRenderingContext2D;
  private scarImg: ImageData;
  private scar: Float32Array;
  private regionEdge: Uint8Array;
  private lastHeatTick = -1;
  private lastLandTick = -1;
  private lastFxTick = -1;
  private roadAge = 0;
  /** Screen boxes of labels drawn this frame (x, y, w, h), so labels never pile up. */
  private labelBoxes: number[] = [];
  private roadPaths: [Path2D, Path2D] | null = null;
  private arrows: Arrow[] = [];
  private flashes: Flash[] = [];
  private shells: Arrow[] = [];
  /** Rings rippling out from places that fell. */
  private ripples: { x: number; y: number; t0: number; winner: Side; loser: Side }[] = [];
  /** Seconds, for animations drawn outside draw()'s own loops. */
  private now = 0;
  private bodies: { x: number; y: number; t0: number; r: boolean }[] = [];
  front: HTMLCanvasElement;
  private frontCtx: CanvasRenderingContext2D;
  private frontImg: ImageData;
  private battles: Battle[] = [];
  private centres = new Map<number, { x: number; y: number; rout: number }>();
  /** Badges of the viewer's armies drawn last frame. */
  badges: Badge[] = [];

  /** Day and night, clouds and weather (see sky.ts). */
  readonly sky = new Sky();

  private autumn: HTMLCanvasElement;
  /** Ice over the rivers and fords, shown in winter; rebuilt when the terrain changes. */
  private ice: HTMLCanvasElement | null = null;
  /** Floodwater over the rivers and fords, shown in a downpour (see weather.floodAt). */
  private flood: HTMLCanvasElement | null = null;

  constructor(private s: SimState) {
    const size = s.map.size;
    this.terrain = drawTerrain(s.map);
    for (let i = 0; i < s.map.terrain.length; i++) if (s.map.terrain[i] === T.BRIDGE) this.bridges.push(i);
    // Autumn leaves: every forest tile in a warm colour, faded in during autumn.
    {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d')!;
      const img = g.createImageData(size, size);
      const LEAVES = [[214, 120, 38], [190, 72, 30], [226, 168, 52], [160, 60, 34], [204, 140, 40]];
      for (let i = 0; i < size * size; i++) {
        if (s.map.terrain[i] !== T.FOREST) continue;
        const h = Math.imul(i ^ 0x5bd1e995, 0x27d4eb2d) >>> 0;
        const col = LEAVES[h % LEAVES.length];
        img.data.set([col[0], col[1], col[2], 255], i * 4);
      }
      g.putImageData(img, 0, 0);
      this.autumn = c;
    }
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d')!;
      return { c, ctx, img: ctx.createImageData(size, size) };
    };
    const h = mk();
    this.heat = h.c;
    this.heatCtx = h.ctx;
    this.heatImg = h.img;
    const l = mk();
    this.land = l.c;
    this.landCtx = l.ctx;
    this.landImg = l.img;
    const f = mk();
    this.front = f.c;
    this.frontCtx = f.ctx;
    this.frontImg = f.img;
    const sc = mk();
    this.scarCanvas = sc.c;
    this.scarCtx = sc.ctx;
    this.scarImg = sc.img;
    this.scar = new Float32Array(size * size);
    // Region borders, worked out once.
    const reg = s.map.region;
    this.regionEdge = new Uint8Array(size * size);
    for (let i = 0; i < reg.length; i++) {
      if (reg[i] < 0) continue;
      const x = i % size;
      const y = (i - x) / size;
      if ((x > 0 && reg[i - 1] !== reg[i]) || (x < size - 1 && reg[i + 1] !== reg[i]) || (y > 0 && reg[i - size] !== reg[i]) || (y < size - 1 && reg[i + size] !== reg[i]))
        this.regionEdge[i] = 1;
    }
  }

  private updateHeat(): void {
    if (this.lastHeatTick === this.s.tick) return;
    this.lastHeatTick = this.s.tick;
    const d = this.heatImg.data;
    const [t0, t1, t2] = this.s.tot;
    const full = cfg.army.tileCapacity * 0.35;
    const [r0, g0, b0] = SIDE_RGB[0];
    const [r1, g1, b1] = SIDE_RGB[1];
    const [r2, g2, b2] = SIDE_RGB[2];
    for (let i = 0; i < t0.length; i++) {
      const a = t0[i];
      const b = t1[i];
      const c = t2[i];
      const o = i * 4;
      const sum = a + b + c;
      if (sum <= 0) {
        d[o + 3] = 0;
        continue;
      }
      d[o] = (r0 * a + r1 * b + r2 * c) / sum;
      d[o + 1] = (g0 * a + g1 * b + g2 * c) / sum;
      d[o + 2] = (b0 * a + b1 * b + b2 * c) / sum;
      d[o + 3] = Math.min(255, 110 + (145 * sum) / full);
    }
    this.heatCtx.putImageData(this.heatImg, 0, 0);

    // The front: tiles where the two sides are in contact glow.
    const s = this.s;
    const size = s.map.size;
    const fd = this.frontImg.data;
    const [c0, c1, c2] = s.contact;
    const B = 16;
    const nb = size / B;
    const cnt = new Uint16Array(nb * nb);
    for (let i = 0; i < c0.length; i++) {
      const o = i * 4;
      if (c0[i] > 0 || c1[i] > 0 || c2[i] > 0) {
        fd[o] = 255;
        fd[o + 1] = 226;
        fd[o + 2] = 120;
        fd[o + 3] = 235;
        const x = i % size;
        const y = (i - x) / size;
        cnt[Math.floor(y / B) * nb + Math.floor(x / B)]++;
      } else fd[o + 3] = 0;
    }
    this.frontCtx.putImageData(this.frontImg, 0, 0);
    // Battles: areas with a stretch of front, with both sides' strength round them.
    this.battles = [];
    for (let by = 0; by < nb; by++)
      for (let bx = 0; bx < nb; bx++) {
        if (cnt[by * nb + bx] < 3) continue;
        // Skip if a neighbouring area with more front already speaks for this one.
        let biggest = true;
        for (let dy = -1; dy <= 1 && biggest; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = bx + dx;
            const ny = by + dy;
            if (nx < 0 || ny < 0 || nx >= nb || ny >= nb) continue;
            const o = cnt[ny * nb + nx];
            if (o > cnt[by * nb + bx] || (o === cnt[by * nb + bx] && ny * nb + nx < by * nb + bx)) {
              biggest = false;
              break;
            }
          }
        if (!biggest) continue;
        const n = [0, 0, 0];
        let sx = 0;
        let sy = 0;
        let w = 0;
        for (let y = Math.max(0, (by - 1) * B); y < Math.min(size, (by + 2) * B); y++)
          for (let x = Math.max(0, (bx - 1) * B); x < Math.min(size, (bx + 2) * B); x++) {
            const i = y * size + x;
            n[0] += s.tot[0][i];
            n[1] += s.tot[1][i];
            n[2] += s.tot[2][i];
            if (c0[i] > 0 || c1[i] > 0 || c2[i] > 0) {
              sx += x + 0.5;
              sy += y + 0.5;
              w++;
            }
          }
        this.battles.push({ x: sx / w, y: sy / w, n });
      }
    // Army centres and how many are running, once per tick.
    this.centres.clear();
    for (const a of s.armies) {
      const c = armyCentre(s, a);
      this.centres.set(a.id, { x: c.x, y: c.y, rout: routingShare(s, a) });
    }
  }

  private updateLand(): void {
    const s = this.s;
    const season = seasonAt(s.tick);
    if (this.lastLandTick >= 0 && s.tick - this.lastLandTick < 10) return;
    this.lastLandTick = s.tick;
    const size = s.map.size;
    const d = this.landImg.data;
    const own = s.owner;
    const edgeR = this.regionEdge;
    for (let i = 0; i < own.length; i++) {
      const o = i * 4;
      const side = own[i];
      const ent = Math.max(s.entrench[0][i], s.entrench[1][i], s.entrench[2][i]);
      d[o + 3] = 0;
      if (side >= 0) {
        const [r, g, b] = SIDE_RGB[side];
        const x = i % size;
        const y = (i - x) / size;
        // Only borders between kingdoms are drawn as a line; the rest is a light wash.
        const other = (j: number) => own[j] >= 0 && own[j] !== side;
        const edge = (x > 0 && other(i - 1)) || (x < size - 1 && other(i + 1)) || (y > 0 && other(i - size)) || (y < size - 1 && other(i + size));
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = edge ? 120 : 34;
      }
      if (ent >= 0.05) {
        // Dug-in ground: earthworks brown.
        const k = Math.min(1, ent) * 0.7;
        d[o] = d[o] * (1 - k) + 96 * k;
        d[o + 1] = d[o + 1] * (1 - k) + 70 * k;
        d[o + 2] = d[o + 2] * (1 - k) + 40 * k;
        d[o + 3] = Math.max(d[o + 3], 150 * Math.min(1, ent));
      }
      if (s.farm[i] >= 0) {
        // Farmland: striped fields, tinted by the farming side.
        const x = i % size;
        const stripe = ((x + ((i - x) / size)) >> 1) & 1;
        const [r, g, b] = SIDE_RGB[s.farm[i]];
        // Green shoots in spring, gold in summer and autumn, bare furrows in winter.
        const [c0, c1] = FIELD_RGB[season];
        const c = stripe ? c0 : c1;
        d[o] = c[0];
        d[o + 1] = c[1];
        d[o + 2] = c[2];
        d[o] = d[o] * 0.85 + r * 0.15;
        d[o + 1] = d[o + 1] * 0.85 + g * 0.15;
        d[o + 2] = d[o + 2] * 0.85 + b * 0.15;
        d[o + 3] = 150;
      }
      const bl = s.blight[i];
      if (bl >= 0.05) {
        // Blight: war-sick ground, a dark grey-purple that deepens with it.
        const k = Math.min(0.8, bl * 0.5);
        d[o] = d[o] * (1 - k) + 58 * k;
        d[o + 1] = d[o + 1] * (1 - k) + 44 * k;
        d[o + 2] = d[o + 2] * (1 - k) + 62 * k;
        d[o + 3] = Math.max(d[o + 3], 210 * Math.min(1, bl));
      }
      if (side >= 0) {
        // Lost land: claimed of old by another kingdom, striped in its colour.
        let cs = -1;
        let cv = cfg.claims.claimedAt;
        for (const sd of SIDES) if (sd !== side && s.claim[sd][i] >= cv) {
          cs = sd;
          cv = s.claim[sd][i];
        }
        if (cs >= 0) {
          const x = i % size;
          const y = (i - x) / size;
          if ((x + y) % 5 === 0) {
            const [r, g, b] = SIDE_RGB[cs];
            d[o] = d[o] * 0.4 + r * 0.6;
            d[o + 1] = d[o + 1] * 0.4 + g * 0.6;
            d[o + 2] = d[o + 2] * 0.4 + b * 0.6;
            d[o + 3] = Math.max(d[o + 3], 170);
          }
        }
      }
      if (edgeR[i]) {
        // Province borders: a faint dark line, barely there.
        if (d[o + 3] === 0) {
          d[o] = 20;
          d[o + 1] = 20;
          d[o + 2] = 20;
          d[o + 3] = 26;
        } else {
          d[o] *= 0.8;
          d[o + 1] *= 0.8;
          d[o + 2] *= 0.8;
          d[o + 3] = Math.max(d[o + 3], 60);
        }
      }
    }
    this.landCtx.putImageData(this.landImg, 0, 0);

    // Scars fade slowly.
    const sc = this.scar;
    const sd = this.scarImg.data;
    for (let i = 0; i < sc.length; i++) {
      const v = sc[i];
      const o = i * 4;
      if (v < 0.05) {
        sd[o + 3] = 0;
        continue;
      }
      // Trampled, churned ground (muddy, not bloody).
      sd[o] = 92;
      sd[o + 1] = 74;
      sd[o + 2] = 52;
      sd[o + 3] = Math.min(90, v * 3);
    }
    this.scarCtx.putImageData(this.scarImg, 0, 0);
  }

  /** Once per tick: scars, flashes and new arrows. */
  private updateEffects(now: number, vx0: number, vy0: number, vx1: number, vy1: number, drawFx: boolean): void {
    const s = this.s;
    if (this.lastFxTick === s.tick) return;
    const ticks = this.lastFxTick < 0 ? 1 : Math.min(10, s.tick - this.lastFxTick);
    this.lastFxTick = s.tick;
    const size = s.map.size;
    const sc = this.scar;
    if (deaths.length === sc.length) {
      for (let i = 0; i < sc.length; i++) {
        const dd = deaths[i];
        if (dd > 0) sc[i] += dd;
        else if (sc[i] > 0) sc[i] *= Math.pow(0.997, ticks);
      }
    }
    if (!drawFx) {
      this.arrows.length = 0;
      this.flashes.length = 0;
      return;
    }
    // Flashes where soldiers fell (visible tiles only).
    if (deaths.length === sc.length)
      for (let y = vy0; y <= vy1; y++)
        for (let x = vx0; x <= vx1; x++) {
          const dd = deaths[y * size + x];
          if (dd <= 0) continue;
          const n = Math.min(2, Math.floor(dd * 0.6 + Math.random()));
          for (let k = 0; k < n && this.flashes.length < 500; k++)
            this.flashes.push({ x: x + Math.random(), y: y + Math.random(), t0: now + Math.random() * 0.1 });
        }
    // Artillery shells (every shot this tick that lands or starts on screen).
    for (let q = 0; q < blasts.length && this.shells.length < 120; q += 2) {
      const a = blasts[q];
      const b = blasts[q + 1];
      const ax = a % size;
      const ay = (a - ax) / size;
      const bx = b % size;
      const by = (b - bx) / size;
      if ((bx < vx0 || bx > vx1 || by < vy0 || by > vy1) && (ax < vx0 || ax > vx1 || ay < vy0 || ay > vy1)) continue;
      if (Math.random() > 0.35) continue;
      this.shells.push({ x0: ax + 0.5, y0: ay + 0.5, x1: bx + Math.random(), y1: by + Math.random(), t0: now + Math.random() * 0.1, dur: 0.7 + Math.random() * 0.3 });
    }
    // Arrows from archer tiles toward enemies in range.
    const R = KINDS[KIND.ARCHER].range;
    for (const side of SIDES) {
      const arch = s.totK[side][KIND.ARCHER];
      const enemy = s.foe[side];
      for (let y = vy0; y <= vy1; y++)
        for (let x = vx0; x <= vx1; x++) {
          const n = arch[y * size + x];
          if (n < 1) continue;
          const tries = Math.min(3, Math.ceil(n / 8));
          for (let k = 0; k < tries && this.arrows.length < 700; k++) {
            if (Math.random() > 0.5) continue;
            const tx = x + Math.round((Math.random() * 2 - 1) * R);
            const ty = y + Math.round((Math.random() * 2 - 1) * R);
            if (tx < 0 || ty < 0 || tx >= size || ty >= size || enemy[ty * size + tx] < 0.5) continue;
            this.arrows.push({ x0: x + Math.random(), y0: y + Math.random(), x1: tx + Math.random(), y1: ty + Math.random(), t0: now + Math.random() * 0.1, dur: 0.45 + Math.random() * 0.3 });
          }
        }
    }
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, dpr: number, viewer: Side, selected: ReadonlySet<number>, time: number): void {
    this.now = time;
    const s = this.s;
    const size = s.map.size;
    this.updateHeat();
    this.updateLand();
    const z = cam.zoom;
    const ox = w / 2 - cam.x * z;
    const oy = h / 2 - cam.y * z;
    // Every soldier and civilian is drawn (a fair sample of them when zoomed out).
    const dots = true;
    // Visible tile range.
    const vx0 = Math.max(0, Math.floor((0 - ox) / z) - 1);
    const vy0 = Math.max(0, Math.floor((0 - oy) / z) - 1);
    const vx1 = Math.min(size - 1, Math.ceil((w - ox) / z) + 1);
    const vy1 = Math.min(size - 1, Math.ceil((h - oy) / z) + 1);
    this.updateEffects(time, vx0, vy0, vx1, vy1, dots);
    this.labelBoxes.length = 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1b1d1a';
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(z * dpr, 0, 0, z * dpr, ox * dpr, oy * dpr);
    if (this.s.cleared.length) {
      repaintTiles(this.terrain, this.s.map, this.s.cleared);
      const ag = this.autumn.getContext('2d')!;
      for (const i of this.s.cleared) {
        ag.clearRect(i % size, Math.floor(i / size), 1, 1);
        if (this.s.map.terrain[i] === T.BRIDGE && !this.bridges.includes(i)) this.bridges.push(i);
        else if (this.s.map.terrain[i] !== T.BRIDGE && this.bridges.includes(i)) {
          // A bridge burnt: it blazes for a while where it stood.
          this.bridges.splice(this.bridges.indexOf(i), 1);
          this.burning.push({ i, until: time + 25 });
        }
      }
      this.s.cleared.length = 0;
      this.ice = null;
      this.flood = null;
    }
    ctx.imageSmoothingEnabled = z < 4;
    ctx.drawImage(this.terrain, 0, 0, size, size);
    // Winter frosts the land, coming in and going out over a few seconds.
    {
      const per = cfg.kingdom.secondsPerSeason;
      const secs = this.s.tick / TPS;
      const into = secs % (per * 4);
      const fade = 6;
      const frost = into >= per * 3 ? Math.min(1, (into - per * 3) / fade) : secs >= per * 4 && into < fade ? 1 - into / fade : 0;
      // Autumn turns the forests red and gold.
      const fall = into >= per * 2 && into < per * 3 ? Math.min(1, (into - per * 2) / fade, (per * 3 - into) / fade + 0.3) : 0;
      if (fall > 0) {
        ctx.globalAlpha = cfg.sky.autumnLeaves * Math.min(1, fall);
        ctx.drawImage(this.autumn, 0, 0, size, size);
        ctx.globalAlpha = 1;
      }
      if (frost > 0) {
        ctx.fillStyle = `rgba(232,240,250,${(0.32 * Math.min(1, frost)).toFixed(3)})`;
        ctx.fillRect(0, 0, size, size);
      }
      // Flooded rivers in a downpour: swollen, muddy water (slow to wade).
      const rain = weather(this.s.tick).rain;
      const fa = cfg.weather.floodAt;
      if (rain >= fa * 0.8 && frost <= 0) {
        ctx.globalAlpha = Math.min(1, (rain - fa * 0.8) / (fa * 0.2)) * (0.8 + 0.2 * Math.sin(time * 2.5));
        ctx.drawImage(this.floodImage(), 0, 0, size, size);
        ctx.globalAlpha = 1;
      }
      if (frost > 0) {
        // Frozen rivers: armies cross on the ice in winter.
        ctx.globalAlpha = Math.min(1, frost);
        ctx.drawImage(this.iceImage(), 0, 0, size, size);
        ctx.globalAlpha = 1;
      }
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.scarCanvas, 0, 0, size, size);
    ctx.drawImage(this.land, 0, 0, size, size);
    this.drawRoads(ctx, z);
    ctx.globalAlpha = z >= 5 ? 0.3 : 0.45;
    ctx.drawImage(this.heat, 0, 0, size, size);
    ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * 5);
    ctx.drawImage(this.front, 0, 0, size, size);
    ctx.globalAlpha = 1;
    this.drawBridges(ctx, z);
    this.sky.drawClouds(ctx, s, vx0, vy0, vx1 + 1, vy1 + 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (dots) {
      this.drawDots(ctx, cam, w, h, vx0, vy0, vx1, vy1, selected, time);
      this.drawFx(ctx, cam, w, h, time);
    }
    this.sky.drawOver(ctx, s, ox, oy, z, w, h, time);
    if (this.sky.on) this.drawFireworks(ctx, ox, oy, z, w, h, time);

    // Provinces people have settled carry a name (quietly, like a map's lettering).
    if (z >= 2) {
      ctx.font = `italic ${z >= 4 ? 15 : 12}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const r of s.map.regions) {
        if (!r.name) continue;
        const sx = ox + r.x * z;
        const sy = oy + r.y * z - 26;
        if (sx < -100 || sy < -40 || sx > w + 100 || sy > h + 40) continue;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.strokeText(r.name, sx, sy);
        ctx.fillStyle = 'rgba(250,238,205,0.8)';
        ctx.fillText(r.name, sx, sy);
      }
    }

    this.drawBreakthroughs(ctx, s, ox, oy, z, time);
    this.drawGuards(ctx, s, ox, oy, z, time);

    // Capitals.
    for (const side of SIDES) {
      const b = s.map.bases[side];
      const st = s.sides[side];
      const sx = ox + b.x * z;
      const sy = oy + b.y * z;
      // No capital until a town grows rich enough to become one: nothing at the landing place.
      if (!st.founded) continue;
      if (!st.founded) {
        const rc = Math.max(8, z * 1.6);
        ctx.font = `${Math.round(rc * 1.6)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⛺', sx, sy);
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = '#f4ead0';
        ctx.fillText('Settlers', sx, sy + rc + 8);
        continue;
      }
      const r = Math.max(9, z * cfg.capital.radius * 0.8);
      ctx.fillStyle = st.capitalHp > 0 ? `rgb(${SIDE_RGB[side].join(',')})` : '#333';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
      ctx.fillStyle = '#f4ead0';
      ctx.font = `bold ${Math.round(r)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('♜', sx, sy + 1);
      if (st.courtName) {
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(st.courtName, sx, sy + r + 9);
      }
      if (st.ruler && z >= 2) {
        ctx.font = '10px sans-serif';
        ctx.fillStyle = '#e8d27a';
        ctx.fillText(`👑 ${rulerTitle(st.ruler)}`, sx, sy + r + (st.courtName ? 22 : 9));
      }
      const frac = st.capitalHp / cfg.capital.hp;
      if (frac < 1) {
        ctx.fillStyle = '#111';
        ctx.fillRect(sx - r, sy - r - 9, r * 2, 5);
        ctx.fillStyle = frac > 0.5 ? '#6c6' : frac > 0.25 ? '#dc4' : '#e44';
        ctx.fillRect(sx - r, sy - r - 9, r * 2 * frac, 5);
      }
      if (st.capSiege) this.drawSiege(ctx, st.capSiege, sx, sy, z, r, time, st.capitalHp / cfg.capital.hp);
    }

    // Burning bridges.
    if (this.burning.length) {
      this.burning = this.burning.filter((b) => b.until > time);
      for (const b of this.burning) this.drawFire(ctx, ox + ((b.i % size) + 0.5) * z, oy + (Math.floor(b.i / size) + 0.5) * z, Math.max(5, z * 0.8), Math.min(1, (b.until - time) / 10), time, b.i);
    }
    // Old battlefields, then ruins, then waystations, then forts and towns.
    this.drawMemorials(ctx, ox, oy, z, w, h);
    this.drawGraves(ctx, ox, oy, z, w, h);
    this.drawDepots(ctx, ox, oy, z, time);
    this.drawRuins(ctx, ox, oy, z);
    for (const st of s.structures) {
      this.drawStructure(ctx, st, ox + st.x * z, oy + st.y * z, z);
      if (st.siege) this.drawSiege(ctx, st.siege, ox + st.x * z, oy + st.y * z, z, Math.max(8, z * 1.2), time, st.hp / maxHp(st));
    }

    // Battles (zoomed out): crossed swords and who has more soldiers there.
    if (z < 9) {
      for (const bt of this.battles) {
        const sx = ox + bt.x * z;
        const sy = oy + bt.y * z;
        if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
        ctx.font = 'bold 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText('⚔', sx, sy - 14);
        ctx.fillStyle = '#ffe9a0';
        ctx.fillText('⚔', sx, sy - 14);
        const tot = bt.n[0] + bt.n[1] + bt.n[2] || 1;
        const bw = 44;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(sx - bw / 2 - 2, sy - 3, bw + 4, 8);
        let left = sx - bw / 2;
        for (const sd of [0, 1, 2]) {
          const wd = (bw * bt.n[sd]) / tot;
          ctx.fillStyle = `rgb(${SIDE_RGB[sd].join(',')})`;
          ctx.fillRect(left, sy - 1, wd, 4);
          left += wd;
        }
      }
    }

    // The viewer's goal markers.
    for (const g of s.sides[viewer].goals) {
      const sx = ox + g.x * z;
      const sy = oy + g.y * z;
      const r = 13 + 2 * Math.sin(time * 4);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = g.kind === 'attack' ? 'rgba(200,40,30,0.35)' : 'rgba(40,120,200,0.35)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = g.kind === 'attack' ? '#ff8a6a' : '#8fd0ff';
      ctx.stroke();
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(g.kind === 'attack' ? '⚔' : '🛡', sx, sy + 1);
      ctx.font = 'bold 11px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const label = g.kind === 'attack' ? 'Attack here' : 'Hold here';
      ctx.strokeText(label, sx, sy + r + 9);
      ctx.fillText(label, sx, sy + r + 9);
    }

    // Army badges: size, what they are doing and where they are going.
    this.badges = [];
    for (const a of s.armies) if (!a.zone) this.drawBadge(ctx, a, ox, oy, z, viewer, selected.has(a.id), time);
    this.drawRaidSmoke(ctx, s, ox, oy, z, time);
    for (const wb of s.wilds) this.drawWild(ctx, wb, ox, oy, z);
    for (const c of s.champions) this.drawChampion(ctx, c, ox, oy, z, time);
    this.drawCrows(ctx, ox, oy, z, w, h, time);
  }

  /** A champion: a golden star in its kingdom's colour, a soft aura, its name when close. */
  private drawChampion(ctx: CanvasRenderingContext2D, c: Champion, ox: number, oy: number, z: number, time: number): void {
    const sx = ox + c.x * z;
    const sy = oy + c.y * z;
    const [r, g, b] = SIDE_RGB[c.side];
    const aura = cfg.champions.auraRadius * z;
    if (aura > 8) {
      const pulse = 0.12 + 0.05 * Math.sin(time * 3 + c.id);
      const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, aura);
      gr.addColorStop(0, `rgba(255,220,120,${pulse.toFixed(3)})`);
      gr.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(sx, sy, aura, 0, Math.PI * 2);
      ctx.fill();
    }
    const R = Math.max(7, Math.min(14, z * 1.2));
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? R * 0.45 : R;
      ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.strokeStyle = '#ffd86a';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    if (z >= 1.5) {
      const name = championTitle(c);
      ctx.font = 'bold 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lw = ctx.measureText(name).width;
      if (this.claim(sx - lw / 2, sy - R - 14, lw, 12)) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(name, sx, sy - R - 8);
        ctx.fillStyle = '#ffe9a8';
        ctx.fillText(name, sx, sy - R - 8);
      }
    }
  }

  /** A wild band: its camp, and a grey badge with its size and what it is up to. */
  private drawWild(ctx: CanvasRenderingContext2D, wb: WildBand, ox: number, oy: number, z: number): void {
    const hx = ox + wb.homeX * z;
    const hy = oy + wb.homeY * z;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(wb.kind === 'bandit' ? '⛺' : wb.kind === 'monster' ? '🕳' : '☠', hx, hy);
    if (wb.count < 1) return;
    const c = wildCentre(this.s, wb);
    const sx = ox + c.x * z;
    const sy = oy + c.y * z;
    const n = wb.count >= 1000 ? `${(wb.count / 1000).toFixed(1)}k` : `${Math.round(wb.count)}`;
    const text = `${kindCfg(wb.kind, wb.breed).symbol} ${n}`;
    ctx.font = 'bold 12px sans-serif';
    const bw = ctx.measureText(text).width + 12;
    const bh = 19;
    ctx.fillStyle = '#2e2a30';
    ctx.strokeStyle = '#c9b98a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(sx - bw / 2, sy - bh / 2, bw, bh, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f0e6c8';
    ctx.fillText(text, sx, sy + 1);
    if (z >= 2.5) {
      ctx.font = '11px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const line = `${kindCfg(wb.kind, wb.breed).name}: ${wb.doing}`;
      const lw = ctx.measureText(line).width;
      if (this.claim(sx - lw / 2, sy + bh / 2 + 3, lw, 12)) {
        ctx.strokeText(line, sx, sy + bh / 2 + 9);
        ctx.fillStyle = '#e8dcb8';
        ctx.fillText(line, sx, sy + bh / 2 + 9);
      }
    }
  }

  /** Rubble where something stood: grey stones, fading with age. */
  /** Reserve a screen box for a label; false if it would overlap one already drawn. */
  private claim(x: number, y: number, w: number, h: number): boolean {
    const L = this.labelBoxes;
    for (let k = 0; k < L.length; k += 4) if (x < L[k] + L[k + 2] && L[k] < x + w && y < L[k + 1] + L[k + 3] && L[k + 1] < y + h) return false;
    L.push(x, y, w, h);
    return true;
  }

  /**
   * Roads as one smooth line through the middle: wide roads are thinned first
   * (in every 2 x 2 block of road the lower-right tile is dropped), then each
   * kept tile joins its kept neighbours. Widths are in tiles, so roads keep
   * their look at every zoom; paved roads are wider and paler.
   */
  private drawRoads(ctx: CanvasRenderingContext2D, z: number): void {
    const s = this.s;
    const size = s.map.size;
    const road = s.road;
    if (++this.roadAge >= 30 || !this.roadPaths) {
      this.roadAge = 0;
      const keep = new Uint8Array(size * size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          if (!road[i]) continue;
          if (x > 0 && y > 0 && road[i - 1] && road[i - size] && road[i - size - 1]) continue;
          keep[i] = road[i];
        }
      // Staircases become diagonals: a road tile whose only two neighbours are
      // one beside it and one above or below it (and so diagonal to each
      // other) is a stair step; drop it and the road runs straight across.
      // Its neighbours are kept, so a long staircase turns into one line.
      const guard = new Uint8Array(size * size);
      const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < size && y < size ? keep[y * size + x] : 0);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          if (!keep[i] || guard[i]) continue;
          let deg = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy)) deg++;
          if (deg !== 2) continue;
          const hx = at(x + 1, y) ? 1 : at(x - 1, y) ? -1 : 0;
          const vy = at(x, y + 1) ? 1 : at(x, y - 1) ? -1 : 0;
          if (!hx || !vy) continue;
          keep[i] = 0;
          guard[y * size + x + hx] = 1;
          guard[(y + vy) * size + x] = 1;
        }
      const tracks = new Path2D();
      const paved = new Path2D();
      const seg = (r: number, x: number, y: number, nx: number, ny: number) => {
        const p = r === 2 ? paved : tracks;
        p.moveTo(x + 0.5, y + 0.5);
        p.lineTo(nx + 0.5, ny + 0.5);
      };
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          const r = keep[i];
          if (!r) continue;
          const e = x + 1 < size ? keep[i + 1] : 0;
          const so = y + 1 < size ? keep[i + size] : 0;
          const w = x > 0 ? keep[i - 1] : 0;
          let joined = false;
          if (e) (seg(Math.min(r, e), x, y, x + 1, y), (joined = true));
          if (so) (seg(Math.min(r, so), x, y, x, y + 1), (joined = true));
          // Diagonals only where no straight step already joins them.
          if (y + 1 < size && x + 1 < size && !e && !so && keep[i + size + 1]) (seg(Math.min(r, keep[i + size + 1]), x, y, x + 1, y + 1), (joined = true));
          if (y + 1 < size && x > 0 && !w && !so && keep[i + size - 1]) (seg(Math.min(r, keep[i + size - 1]), x, y, x - 1, y + 1), (joined = true));
          if (!joined) seg(r, x - 0.15, y, x + 0.15, y);
        }
      this.roadPaths = [tracks, paved];
    }
    const [tracks, paved] = this.roadPaths;
    const px = 1 / z;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // A faint darker verge, then the surface.
    ctx.strokeStyle = 'rgba(70,50,26,0.45)';
    ctx.lineWidth = Math.max(0.42, 2.2 * px);
    ctx.stroke(tracks);
    ctx.lineWidth = Math.max(0.6, 3 * px);
    ctx.stroke(paved);
    ctx.strokeStyle = 'rgb(186,150,96)';
    ctx.lineWidth = Math.max(0.26, 1.2 * px);
    ctx.stroke(tracks);
    ctx.strokeStyle = 'rgb(214,198,164)';
    ctx.lineWidth = Math.max(0.42, 1.8 * px);
    ctx.stroke(paved);
  }

  /**
   * Fire and smoke: flickering flames at the base (when `flames`) and puffs
   * that rise, swell, drift with the wind and fade. `r` is the size of the
   * thing burning in pixels, `k` how hard it burns (0..1).
   */
  private drawFire(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number, k: number, time: number, seed: number, flames = true): void {
    const n = cfg.fire.puffs;
    const rise = r * 4 + 45;
    for (let q = 0; q < n; q++) {
      const t = (time * 0.35 + q / n + hash01(seed + q) * 0.3) % 1;
      const ox = (hash01(seed * 3 + q) - 0.5) * r;
      const px = sx + ox + t * t * rise * 0.6;
      const py = sy - t * rise;
      const pr = (4 + r * 0.35) * (0.6 + t * 2);
      ctx.fillStyle = `rgba(${Math.round(70 + 90 * t)},${Math.round(66 + 90 * t)},${Math.round(62 + 90 * t)},${(0.55 * k * (1 - t) * Math.min(1, t * 6)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!flames) return;
    const m = Math.max(3, Math.round(3 * k + r / 5));
    for (let q = 0; q < m; q++) {
      const fx = sx + (hash01(seed + q * 5) - 0.5) * r * 1.4;
      const fy = sy + (hash01(seed + q * 9) - 0.5) * r * 0.8;
      const fl = 0.6 + 0.4 * Math.sin(time * 11 + q * 2.1) * Math.sin(time * 7.3 + q);
      const h = (6 + r * 0.5) * (0.6 + 0.6 * k) * fl;
      ctx.fillStyle = `rgba(255,${Math.round(120 + 60 * fl)},40,${(0.85 * Math.min(1, k + 0.3)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(fx - h * 0.45, fy);
      ctx.quadraticCurveTo(fx - h * 0.2, fy - h * 0.8, fx, fy - h * 1.3);
      ctx.quadraticCurveTo(fx + h * 0.2, fy - h * 0.8, fx + h * 0.45, fy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,240,170,0.8)';
      ctx.beginPath();
      ctx.ellipse(fx, fy - h * 0.25, h * 0.15, h * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Where a big battle was fought, a small stone stands with the battle's
   * name and toll, like the battle sites on an old map. Within a few tiles,
   * only the bloodiest is shown.
   */
  private floodImage(): HTMLCanvasElement {
    if (this.flood) return this.flood;
    const size = this.s.map.size;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    const ter = this.s.map.terrain;
    const wet = (t: number) => t === T.RIVER || t === T.FORD;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        // The river itself, and the banks beside it under a little water.
        let on = wet(ter[i]);
        let bank = false;
        if (!on && ter[i] !== T.WATER && ter[i] !== T.BRIDGE && ter[i] !== T.MOUNTAIN)
          for (let dy = -1; dy <= 1 && !bank; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < size && ny < size && wet(ter[ny * size + nx])) {
                bank = true;
                break;
              }
            }
        if (!on && !bank) continue;
        const n = ((i * 2654435761) >>> 24) & 15;
        img.data[i * 4] = 120 + n;
        img.data[i * 4 + 1] = 112 + n;
        img.data[i * 4 + 2] = 84 + (n >> 1);
        img.data[i * 4 + 3] = on ? 200 : 90;
      }
    g.putImageData(img, 0, 0);
    this.flood = c;
    return c;
  }

  private iceImage(): HTMLCanvasElement {
    if (this.ice) return this.ice;
    const size = this.s.map.size;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    const ter = this.s.map.terrain;
    for (let i = 0; i < size * size; i++) {
      if (ter[i] !== T.RIVER && ter[i] !== T.FORD) continue;
      // A little grain so the ice is not one flat sheet.
      const n = ((i * 2654435761) >>> 24) & 15;
      img.data[i * 4] = 200 + n;
      img.data[i * 4 + 1] = 222 + n;
      img.data[i * 4 + 2] = 236 + (n >> 1);
      img.data[i * 4 + 3] = 210;
    }
    g.putImageData(img, 0, 0);
    this.ice = c;
    return c;
  }

  /** Champions' graves: a small cross on a mound in their kingdom's colour, and their name close up. */
  private drawGraves(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, w: number, h: number): void {
    if (z < 2) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'italic 10px serif';
    for (const e of this.s.chronicle.entries) {
      if (!e.grave) continue;
      const sx = ox + e.x * z;
      const sy = oy + e.y * z;
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      const r = Math.max(4, Math.min(9, z * 0.6));
      ctx.fillStyle = 'rgba(60,50,40,0.85)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + r * 0.7, r, r * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = e.side >= 0 ? SIDE_CSS[e.side] : '#ddd';
      ctx.strokeStyle = 'rgba(20,15,10,0.9)';
      ctx.lineWidth = 1;
      ctx.fillRect(sx - r * 0.12, sy - r, r * 0.24, r * 1.6);
      ctx.fillRect(sx - r * 0.45, sy - r * 0.6, r * 0.9, r * 0.22);
      ctx.strokeRect(sx - r * 0.12, sy - r, r * 0.24, r * 1.6);
      if (z >= 3.5) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillText(e.grave, sx + 1, sy + r * 1.2 + 1);
        ctx.fillStyle = '#f2e6c8';
        ctx.fillText(e.grave, sx, sy + r * 1.2);
      }
    }
  }

  /** Waystations: a small tent in the kingdom's colour by the road; smoke where one was burnt. */
  private drawDepots(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, time: number): void {
    const s = this.s;
    for (const b of s.depotsBurnt ?? []) {
      const k = 1 - (s.tick - b.tick) / (cfg.depots.smokeSeconds * TPS);
      if (k > 0) this.drawFire(ctx, ox + (b.x + 0.5) * z, oy + (b.y + 0.5) * z, Math.max(5, z * 0.7), k, time, b.x * 13 + b.y, k > 0.6);
    }
    if (z < 1.2 || !s.depots?.length) return;
    const r = Math.max(4, Math.min(12, z * 0.8));
    ctx.lineWidth = 1.2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '10px sans-serif';
    for (const d of s.depots) {
      const sx = ox + (d.x + 0.5) * z;
      const sy = oy + (d.y + 0.5) * z;
      ctx.fillStyle = SIDE_CSS[d.side];
      ctx.strokeStyle = 'rgba(20,15,10,0.9)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy + r * 0.7);
      ctx.lineTo(sx - r, sy + r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // The tent's door.
      ctx.fillStyle = 'rgba(30,20,10,0.85)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - r * 0.1);
      ctx.lineTo(sx + r * 0.3, sy + r * 0.7);
      ctx.lineTo(sx - r * 0.3, sy + r * 0.7);
      ctx.closePath();
      ctx.fill();
      if (z >= 4) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillText('Waystation', sx + 1, sy + r + 3);
        ctx.fillStyle = '#eee';
        ctx.fillText('Waystation', sx, sy + r + 2);
      }
    }
  }

  /** Crows circling over fresh battlefields: dark wings flapping round where many fell. */
  /** Real time each firework burst was first drawn (by burst id), so it animates smoothly whatever the tick rate. */
  private fwStart = new Map<number, number>();

  /** Fireworks over the capital of a kingdom that won a great battle, for a while after it ends. */
  private drawFireworks(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, w: number, h: number, time: number): void {
    const k = cfg.chronicle;
    const s = this.s;
    const now = s.tick;
    const es = s.chronicle.entries;
    const every = Math.max(1, Math.round(k.fireworkEverySeconds * TPS));
    const glow = 0.75 + 0.25 * daylight(now).dark;
    let drew = false;
    for (let n = es.length - 1; n >= 0; n--) {
      const e = es[n];
      if (now - e.tick > (k.battleMaxSeconds + k.battleGapSeconds + k.fireworkSeconds) * TPS) break;
      if (e.kind !== 'battle' || e.endedAt === undefined || e.held === undefined || e.held < 0 || (e.dead ?? 0) < k.fireworkDeaths) continue;
      const sd = e.held;
      const side = s.sides[sd];
      if (!side.founded || side.fallen) continue;
      const since = now - e.endedAt;
      if (since < 0 || since > k.fireworkSeconds * TPS) continue;
      const base = s.map.bases[sd];
      const cx = ox + base.x * z;
      const cy = oy + base.y * z;
      const H = Math.max(70, z * 10);
      if (cx < -H * 2 || cy < -H * 2 || cx > w + H * 2 || cy > h + H) continue;
      const last = Math.floor(since / every);
      const cols = [SIDE_RGB[sd], [255, 215, 120], [255, 250, 235]];
      for (let i = Math.max(0, last - 3); i <= last; i++) {
        const id = e.tick * 4096 + i;
        let t0 = this.fwStart.get(id);
        if (t0 === undefined) {
          t0 = time - (since - i * every) / TPS;
          this.fwStart.set(id, t0);
        }
        const age = time - t0;
        if (age < 0 || age > 2.4) continue;
        if (!drew) {
          ctx.globalCompositeOperation = 'lighter';
          drew = true;
        }
        const hx = hash01(id * 5 + 1);
        const x0 = cx + (hx - 0.5) * Math.max(30, z * 8);
        const top = cy - H * (0.7 + 0.5 * hash01(id * 5 + 2));
        const rise = 0.55;
        if (age < rise) {
          // The rocket climbing, with a short trail.
          const y = cy - (cy - top) * (age / rise);
          ctx.strokeStyle = `rgba(255,220,160,${(0.8 * glow).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x0, Math.min(cy, y + 10));
          ctx.stroke();
          continue;
        }
        // The burst: sparks flying out, falling and fading.
        const a = age - rise;
        const fade = Math.max(0, 1 - a / 1.8);
        const col = cols[Math.floor(hash01(id * 5 + 3) * cols.length)];
        const speed = Math.max(45, z * 6) * (0.8 + 0.5 * hash01(id * 5 + 4));
        const spread = a * (1 - a / 4.5);
        if (a < 0.15) {
          const gr = ctx.createRadialGradient(x0, top, 0, x0, top, speed * 0.6);
          gr.addColorStop(0, `rgba(255,255,240,${(0.5 * glow).toFixed(3)})`);
          gr.addColorStop(1, 'rgba(255,255,240,0)');
          ctx.fillStyle = gr;
          ctx.fillRect(x0 - speed, top - speed, speed * 2, speed * 2);
        }
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${(fade * glow).toFixed(3)})`;
        const sp = 3;
        for (let j = 0; j < 18; j++) {
          const ang = (j / 18) * 6.283 + hx;
          const v = speed * (0.75 + 0.25 * hash01(id * 31 + j));
          const px = x0 + Math.cos(ang) * v * spread;
          const py = top + Math.sin(ang) * v * spread + 14 * a * a;
          ctx.fillRect(px - sp / 2, py - sp / 2, sp, sp);
          // A fainter spark trailing behind.
          const tx = x0 + Math.cos(ang) * v * spread * 0.8;
          const ty = top + Math.sin(ang) * v * spread * 0.8 + 14 * a * a * 0.7;
          ctx.fillRect(tx - 1, ty - 1, 2, 2);
        }
      }
    }
    if (drew) ctx.globalCompositeOperation = 'source-over';
    if (this.fwStart.size > 300) for (const [id, t0] of this.fwStart) if (time - t0 > 10) this.fwStart.delete(id);
  }

  private drawCrows(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, w: number, h: number, time: number): void {
    if (z < 1.5) return;
    const k = cfg.chronicle;
    const now = this.s.tick;
    const es = this.s.chronicle.entries;
    ctx.strokeStyle = 'rgba(20,18,22,0.85)';
    ctx.lineCap = 'round';
    for (let n = es.length - 1; n >= 0; n--) {
      const e = es[n];
      if (now - e.tick > (k.battleMaxSeconds + k.battleGapSeconds + k.crowSeconds) * TPS) break;
      if (e.kind !== 'battle' || (e.dead ?? 0) < k.crowDeaths) continue;
      const since = e.endedAt === undefined ? 0 : (now - e.endedAt) / TPS;
      if (since >= k.crowSeconds) continue;
      const fade = Math.min(1, (k.crowSeconds - since) / (k.crowSeconds / 3));
      const sx = ox + e.x * z;
      const sy = oy + e.y * z;
      const R = Math.max(85, k.crowTiles * 2 * z) + 30;
      if (sx < -R || sy < -R || sx > w + R || sy > h + R) continue;
      const count = Math.min(k.crowMax, k.crowBase + Math.floor((e.dead ?? 0) / k.crowPerDead));
      const size = Math.max(5, Math.min(11, z * 0.9));
      ctx.lineWidth = Math.max(1.2, size * 0.28);
      ctx.globalAlpha = fade;
      for (let i = 0; i < count; i++) {
        const seed = e.tick * 31 + i * 7;
        const r = Math.max(45 + 40 * hash01(seed), k.crowTiles * (1 + hash01(seed)) * z);
        const dir = hash01(seed + 1) < 0.5 ? -1 : 1;
        const a = dir * time * (0.35 + 0.3 * hash01(seed + 2)) + (i + 0.6 * hash01(seed + 3)) * (6.283 / count);
        const x = sx + Math.cos(a) * r;
        const y = sy + Math.sin(a) * r * 0.6 - Math.max(14, z * 1.5);
        const flap = Math.sin(time * (7 + 3 * hash01(seed + 4)) + i) * 0.5 * size;
        ctx.beginPath();
        ctx.moveTo(x - size, y - flap);
        ctx.quadraticCurveTo(x - size * 0.4, y - size * 0.2, x, y);
        ctx.quadraticCurveTo(x + size * 0.4, y - size * 0.2, x + size, y - flap);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawMemorials(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number, w: number, h: number): void {
    if (z < 1.5) return;
    const k = cfg.chronicle;
    const c = this.s.chronicle;
    const live = c.battle && this.s.tick - c.battle.last < k.battleGapSeconds * TPS ? c.entries[c.battle.entry] : null;
    const list = c.entries.filter((e) => e.kind === 'battle' && (e.dead ?? 0) >= k.memorialDeaths && e !== live).sort((a, b) => (b.dead ?? 0) - (a.dead ?? 0));
    const shown: { x: number; y: number }[] = [];
    const year = cfg.kingdom.secondsPerSeason * cfg.kingdom.seasons.length * TPS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const e of list) {
      if (shown.some((p) => Math.hypot(p.x - e.x, p.y - e.y) < k.memorialSpacing)) continue;
      shown.push(e);
      const sx = ox + e.x * z;
      const sy = oy + e.y * z;
      if (sx < -80 || sy < -40 || sx > w + 80 || sy > h + 40) continue;
      const great = (e.dead ?? 0) >= k.greatBattleDeaths;
      // The stone.
      const r = great ? 6 : 4.5;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + r * 0.9, r * 1.1, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = great ? '#b9ad8c' : '#9a968c';
      ctx.strokeStyle = '#2a2720';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.7, sy + r);
      ctx.lineTo(sx - r * 0.7, sy - r * 0.4);
      ctx.arc(sx, sy - r * 0.4, r * 0.7, Math.PI, 0);
      ctx.lineTo(sx + r * 0.7, sy + r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3a342a';
      ctx.font = `${great ? 8 : 6}px sans-serif`;
      ctx.fillText('⚔', sx, sy);
      // The banner of the kingdom that held the field, on a pole beside the stone.
      if (e.held !== undefined && e.held >= 0) {
        const px = sx + r * 1.3;
        const top = sy - r * 2.6;
        ctx.strokeStyle = '#2a2720';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px, sy + r);
        ctx.lineTo(px, top);
        ctx.stroke();
        const wave = Math.sin(performance.now() / 400 + e.tick) * r * 0.25;
        const fw = r * 1.6;
        ctx.fillStyle = `rgb(${SIDE_RGB[e.held].join(',')})`;
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.quadraticCurveTo(px + fw * 0.5, top + wave, px + fw, top + r * 0.45);
        ctx.quadraticCurveTo(px + fw * 0.5, top + r * 0.9 + wave, px, top + r * 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // The name, quietly, like the province names.
      if (z >= 2.5 || great) {
        const name = (e.name || 'Battle in the wilds').replace(/^The /, '');
        ctx.font = `italic ${great ? 'bold ' : ''}${z >= 4 ? 12 : 11}px Georgia, serif`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,16,10,0.75)';
        ctx.fillStyle = great ? '#f0dca0' : '#ddd3bb';
        ctx.strokeText(name, sx, sy + r + 9);
        ctx.fillText(name, sx, sy + r + 9);
        if (z >= 4) {
          const line = `Year ${Math.floor(e.tick / year) + 1} · ${Math.round(e.dead ?? 0).toLocaleString('en')} fell`;
          ctx.font = '10px sans-serif';
          ctx.fillStyle = '#bdb4a0';
          ctx.strokeText(line, sx, sy + r + 21);
          ctx.fillText(line, sx, sy + r + 21);
        }
      }
    }
  }

  /** Bridges, on top of the army colours so they always show: planks between two rails. */
  private drawBridges(ctx: CanvasRenderingContext2D, z: number): void {
    if (!this.bridges.length) return;
    const size = this.s.map.size;
    const ter = this.s.map.terrain;
    ctx.fillStyle = '#a27a4a';
    for (const i of this.bridges) ctx.fillRect(i % size, Math.floor(i / size), 1, 1);
    if (z < 4) return;
    ctx.strokeStyle = 'rgba(60,40,20,0.55)';
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    for (const i of this.bridges) {
      const x = i % size;
      const y = Math.floor(i / size);
      for (let q = 1; q < 4; q++) {
        ctx.moveTo(x, y + q / 4);
        ctx.lineTo(x + 1, y + q / 4);
      }
    }
    ctx.stroke();
    // Rails along the sides open to the water.
    const wet = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return false;
      const v = ter[y * size + x];
      return v === T.RIVER || v === T.FORD || v === T.WATER;
    };
    ctx.strokeStyle = '#4a3420';
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    for (const i of this.bridges) {
      const x = i % size;
      const y = Math.floor(i / size);
      if (wet(x - 1, y)) {
        ctx.moveTo(x + 0.06, y);
        ctx.lineTo(x + 0.06, y + 1);
      }
      if (wet(x + 1, y)) {
        ctx.moveTo(x + 0.94, y);
        ctx.lineTo(x + 0.94, y + 1);
      }
      if (wet(x, y - 1)) {
        ctx.moveTo(x, y + 0.06);
        ctx.lineTo(x + 1, y + 0.06);
      }
      if (wet(x, y + 1)) {
        ctx.moveTo(x, y + 0.94);
        ctx.lineTo(x + 1, y + 0.94);
      }
    }
    ctx.stroke();
  }

  private drawRuins(ctx: CanvasRenderingContext2D, ox: number, oy: number, z: number): void {
    // A razed town smoulders for a while.
    const smoke = cfg.fire.ruinSmokeSeconds;
    for (const r of this.s.ruins) {
      if (r.age >= smoke || r.kind === 'tower' || r.abandoned) continue;
      const k = 1 - r.age / smoke;
      this.drawFire(ctx, ox + r.x * z, oy + r.y * z, Math.max(6, z * (1 + r.level)), k, this.s.tick / TPS, r.x * 7 + r.y, k > 0.7);
    }
    if (z < 3) return;
    const life = cfg.structures.ruins.ruinSeconds;
    for (const r of this.s.ruins) {
      const half = r.kind === 'tower' ? 0.6 : r.kind === 'fort' ? 1.5 + r.level : 1 + r.level;
      ctx.globalAlpha = Math.max(0.15, 0.85 * (1 - r.age / life));
      ctx.fillStyle = '#6d6a62';
      const n = r.kind === 'tower' ? 4 : 10 + r.level * 6;
      for (let q = 0; q < n; q++) {
        const hx = hash01(r.x * 977 + r.y * 131 + q * 7);
        const hy = hash01(r.x * 313 + r.y * 719 + q * 11);
        const w = (0.25 + hash01(q * 3 + r.x) * 0.35) * z;
        ctx.fillRect(ox + (r.x + (hx * 2 - 1) * half) * z - w / 2, oy + (r.y + (hy * 2 - 1) * half) * z - w / 2, w, w * 0.7);
      }
      ctx.globalAlpha = 1;
    }
  }

  /**
   * Zoomed in, a structure stands on the map as a built thing: a town is a
   * cluster of houses that spreads as it grows, a fort a ring of walls with
   * corner towers that rises as it is built, a tower a block of stone.
   * Returns the half-size in pixels, for the label and health bar.
   */
  private drawBuilt(ctx: CanvasRenderingContext2D, st: Structure, sx: number, sy: number, z: number): number {
    const rgb = st.rebel ? [120, 120, 110] : SIDE_RGB[st.side];
    const roof = `rgb(${rgb.join(',')})`;
    const wall = `rgb(${rgb.map((v) => Math.round(v * 0.45 + 60)).join(',')})`;
    const p = st.progress;
    if (p < 1) {
      // A building site: staked-out ground, scaffold poles, timber and stone piled up
      // (less as it is used), and a crane whose hook goes up and down.
      const half = (st.kind === 'town' ? 1.9 : st.kind === 'fort' ? 1.6 : 0.8) * z;
      ctx.fillStyle = 'rgba(150,120,80,0.35)';
      ctx.fillRect(sx - half, sy - half, half * 2, half * 2);
      ctx.strokeStyle = 'rgba(240,220,160,0.8)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(sx - half, sy - half, half * 2, half * 2);
      ctx.setLineDash([]);
      // Scaffold poles at the corners, rising with the work.
      ctx.strokeStyle = '#c8a46a';
      ctx.lineWidth = Math.max(1, z * 0.1);
      ctx.beginPath();
      const pole = half * (0.3 + p * 0.5);
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(sx + cx * half, sy + cy * half);
        ctx.lineTo(sx + cx * half, sy + cy * half - pole);
      }
      ctx.stroke();
      // Materials: timber logs and a stone heap outside the site, used up as it goes.
      const left = 1 - p;
      const lw = Math.max(2, z * 0.8) * (0.3 + left);
      ctx.fillStyle = '#8a5a2e';
      for (let q = 0; q < 3; q++) ctx.fillRect(sx + half + z * 0.3, sy - half + q * Math.max(1.5, z * 0.28), lw, Math.max(1, z * 0.2));
      ctx.fillStyle = '#9c968a';
      ctx.beginPath();
      ctx.arc(sx - half - z * 0.6, sy + half - z * 0.4, Math.max(1.5, z * 0.5) * (0.3 + left), 0, Math.PI * 2);
      ctx.fill();
      if (z >= 4) {
        // The crane.
        const bx = sx + half * 0.6;
        const by = sy - half * 0.6;
        const top = by - half * 1.2;
        ctx.strokeStyle = '#6e5330';
        ctx.lineWidth = Math.max(1, z * 0.12);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx, top);
        ctx.lineTo(bx - half * 1.1, top);
        const hook = top + (0.5 + 0.5 * Math.sin(this.now * 1.3 + st.id)) * half * 1.1;
        ctx.moveTo(bx - half * 1.0, top);
        ctx.lineTo(bx - half * 1.0, hook);
        ctx.stroke();
        ctx.fillStyle = '#9c968a';
        ctx.fillRect(bx - half * 1.0 - z * 0.15, hook, z * 0.3, z * 0.25);
      }
    }
    ctx.globalAlpha = p >= 1 ? 1 : 0.7;
    if (st.kind === 'town') {
      const spread = 1 + st.level * 0.9;
      const now = this.now;
      const R = spread * z;
      // Trodden ground and a few streets running out from the square.
      ctx.fillStyle = 'rgba(120,96,60,0.28)';
      ctx.beginPath();
      ctx.arc(sx, sy, R * 1.15, 0, Math.PI * 2);
      ctx.fill();
      if (p >= 1) {
        ctx.strokeStyle = 'rgba(196,170,120,0.75)';
        ctx.lineWidth = Math.max(1, z * 0.22);
        ctx.beginPath();
        const streets = 2 + st.level;
        for (let q = 0; q < streets; q++) {
          const ang = hash01(st.id * 13 + q) * 0.6 + (q / streets) * Math.PI * 2;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.cos(ang) * R * 1.2, sy + Math.sin(ang) * R * 1.2);
        }
        ctx.stroke();
      }
      // Walls: a palisade for a town, stone with towers for a city.
      if (p >= 1 && st.level >= 2) {
        const wr = R * 1.22;
        ctx.strokeStyle = st.level >= 3 ? '#a8a294' : '#7a5a32';
        ctx.lineWidth = Math.max(1.5, z * (st.level >= 3 ? 0.35 : 0.22));
        ctx.beginPath();
        ctx.arc(sx, sy, wr, 0, Math.PI * 2);
        ctx.stroke();
        if (st.level >= 3) {
          ctx.fillStyle = '#8f897b';
          const tw = Math.max(3, z * 0.55);
          for (let q = 0; q < 8; q++) {
            const ang = (q / 8) * Math.PI * 2;
            ctx.fillRect(sx + Math.cos(ang) * wr - tw / 2, sy + Math.sin(ang) * wr - tw / 2, tw, tw);
          }
        }
      }
      // Houses: more as people come, each its own size, roofs in the kingdom's colour with a ridge.
      const houses = p < 1 ? Math.max(1, Math.round(p * 6)) : Math.max(6, Math.min(110, Math.round(st.people / 22)));
      const hs = Math.max(2, z * 0.55);
      const ridge = `rgba(0,0,0,0.25)`;
      for (let q = 0; q < houses; q++) {
        const ang = q * 2.39996;
        const rad = 0.35 + Math.sqrt((q + 0.5) / houses) * spread * (houses < 30 ? 0.6 + houses / 75 : 1);
        const jx = (hash01(st.id * 97 + q) - 0.5) * 0.4;
        const jy = (hash01(st.id * 61 + q * 3) - 0.5) * 0.4;
        const hx = sx + (Math.cos(ang) * rad + jx) * z;
        const hy = sy + (Math.sin(ang) * rad + jy) * z;
        const w = hs * (0.75 + hash01(st.id + q * 7) * 0.6);
        const h = hs * (0.7 + hash01(st.id * 3 + q * 5) * 0.4);
        ctx.fillStyle = wall;
        ctx.fillRect(hx - w / 2, hy - h / 2, w, h);
        ctx.fillStyle = roof;
        ctx.fillRect(hx - w / 2, hy - h / 2, w, h * 0.6);
        ctx.fillStyle = ridge;
        ctx.fillRect(hx - w / 2, hy - h / 2 + h * 0.28, w, Math.max(0.6, h * 0.08));
        // Now and then a chimney smokes.
        if (p >= 1 && z >= 6 && q % 9 === 0) {
          const k = (now * 0.35 + hash01(q + st.id)) % 1;
          ctx.fillStyle = `rgba(215,210,200,${(0.45 * (1 - k)).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(hx + w * 0.3 + k * z * 0.4, hy - h / 2 - k * z * 1.2, Math.max(1, z * (0.1 + k * 0.25)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (p >= 1) {
        // The square, and the town's buildings round it, each with its own look.
        const hw = Math.max(2.5, z * 0.6);
        ctx.fillStyle = '#d9cba6';
        ctx.fillRect(sx - hw, sy - hw, hw * 2, hw * 2);
        if (st.level >= 2) {
          ctx.fillStyle = '#efe6cf';
          ctx.fillRect(sx - hw * 0.7, sy - hw * 0.7, hw * 1.4, hw * 1.4);
          ctx.fillStyle = roof;
          ctx.fillRect(sx - hw * 0.7, sy - hw * 0.7, hw * 1.4, hw * 0.6);
        }
        const spot = (k: number) => {
          const ang = k * 1.26 + 0.4;
          return [sx + Math.cos(ang) * hw * 2.4, sy + Math.sin(ang) * hw * 2.4];
        };
        const B = Math.max(3, z * 0.75);
        BUILDINGS.forEach((bd, k) => {
          if (!has(st, k)) return;
          const [bx, by] = spot(k);
          ctx.fillStyle = bd.colour;
          if (bd.name === 'mill') {
            // A windmill whose sails turn.
            ctx.fillRect(bx - B * 0.35, by - B * 0.35, B * 0.7, B * 0.7);
            ctx.strokeStyle = '#efe6cf';
            ctx.lineWidth = Math.max(1, z * 0.12);
            ctx.beginPath();
            for (let q = 0; q < 4; q++) {
              const a = now * 1.5 + (q * Math.PI) / 2;
              ctx.moveTo(bx, by);
              ctx.lineTo(bx + Math.cos(a) * B * 0.9, by + Math.sin(a) * B * 0.9);
            }
            ctx.stroke();
          } else if (bd.name === 'market') {
            // Striped stall awnings.
            for (let q = 0; q < 3; q++) {
              ctx.fillStyle = q % 2 ? '#efe6cf' : bd.colour;
              ctx.fillRect(bx - B * 0.6 + q * B * 0.4, by - B * 0.3, B * 0.4, B * 0.6);
            }
          } else if (bd.name === 'smithy') {
            ctx.fillStyle = '#5b5752';
            ctx.fillRect(bx - B * 0.45, by - B * 0.35, B * 0.9, B * 0.7);
            ctx.fillStyle = '#ff9a3a';
            ctx.fillRect(bx - B * 0.12, by - B * 0.05, B * 0.24, B * 0.2);
            const k2 = (now * 0.5) % 1;
            ctx.fillStyle = `rgba(90,88,85,${(0.5 * (1 - k2)).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(bx + k2 * z * 0.4, by - B * 0.4 - k2 * z * 1.4, Math.max(1, z * (0.12 + k2 * 0.3)), 0, Math.PI * 2);
            ctx.fill();
          } else if (bd.name === 'farmstead') {
            // A barn by a patch of tilled field.
            ctx.fillStyle = '#b89a52';
            ctx.fillRect(bx - B * 0.9, by - B * 0.2, B * 0.9, B * 0.9);
            ctx.fillStyle = '#9e3d2a';
            ctx.fillRect(bx, by - B * 0.3, B * 0.6, B * 0.6);
          } else {
            // The inn: a big house with a warm lit window.
            ctx.fillRect(bx - B * 0.55, by - B * 0.4, B * 1.1, B * 0.8);
            ctx.fillStyle = '#ffe08a';
            ctx.fillRect(bx - B * 0.12, by + B * 0.05, B * 0.24, B * 0.2);
          }
        });
      }
      ctx.globalAlpha = 1;
      return spread * z * 1.2;
    }
    if (st.kind === 'fort') {
      const half = (1 + st.level * 0.6) * z;
      const t = Math.max(2, z * (0.25 + st.level * 0.12));
      ctx.fillStyle = 'rgba(60,50,35,0.35)';
      ctx.fillRect(sx - half, sy - half, half * 2, half * 2);
      // Walls rise side by side as the fort is built.
      ctx.fillStyle = st.level >= 2 ? '#a59d8c' : '#8a6a3e';
      const sides = Math.min(4, p * 4);
      const seg = (k: number, f: number) => {
        if (f <= 0) return;
        const L = half * 2 * f;
        if (k === 0) ctx.fillRect(sx - half, sy - half, L, t);
        else if (k === 1) ctx.fillRect(sx + half - t, sy - half, t, L);
        else if (k === 2) ctx.fillRect(sx + half - L, sy + half - t, L, t);
        else ctx.fillRect(sx - half, sy + half - L, t, L);
      };
      for (let k = 0; k < 4; k++) seg(k, Math.min(1, sides - k));
      if (p >= 1) {
        // Gate, corner towers and a keep in the side's colour.
        ctx.fillStyle = 'rgba(60,50,35,0.9)';
        ctx.fillRect(sx - t, sy + half - t, t * 2, t);
        ctx.fillStyle = st.level >= 2 ? '#8d8676' : '#6e5330';
        const ct = t * 1.8;
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.fillRect(sx + cx * half - ct / 2, sy + cy * half - ct / 2, ct, ct);
        ctx.fillStyle = roof;
        const kp = Math.max(3, z * (0.5 + st.level * 0.25));
        ctx.fillRect(sx - kp / 2, sy - kp / 2, kp, kp);
      }
      ctx.globalAlpha = 1;
      return half;
    }
    // Tower: wood, then stone.
    const tw = Math.max(4, z * (0.6 + st.level * 0.2)) * (p < 1 ? 0.5 + p * 0.5 : 1);
    ctx.fillStyle = st.level >= 2 ? '#9b9484' : '#7a5a32';
    ctx.fillRect(sx - tw / 2, sy - tw / 2, tw, tw);
    ctx.fillStyle = roof;
    ctx.fillRect(sx - tw / 4, sy - tw / 4, tw / 2, tw / 2);
    ctx.globalAlpha = 1;
    return tw / 2;
  }

  /** A siege: a ring of tents and engines round the place, stones in the air, and a banner with walls and food. */
  private drawSiege(ctx: CanvasRenderingContext2D, g: Siege, sx: number, sy: number, z: number, r: number, time: number, walls: number): void {
    const R = Math.max(r + 12, z * (cfg.siege.radius - 1.5));
    const col = `rgb(${SIDE_RGB[g.by].join(',')})`;
    // Siege lines: a dashed ring in the besiegers' colour.
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // Tents round the ring.
    const tents = Math.min(16, 4 + Math.round(g.besiegers / 60));
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    for (let q = 0; q < tents; q++) {
      const a = (q / tents) * Math.PI * 2 + 0.2;
      const tx = sx + Math.cos(a) * (R + 6);
      const ty = sy + Math.sin(a) * (R + 6);
      ctx.fillStyle = q % 2 ? '#e8dcc0' : col;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 5);
      ctx.lineTo(tx + 4, ty + 3);
      ctx.lineTo(tx - 4, ty + 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Engines inside the ring, each lobbing a stone at the walls now and then.
    const n = Math.floor(g.engines);
    for (let q = 0; q < n; q++) {
      const a = (q / Math.max(1, n)) * Math.PI * 2 + 0.6;
      const ex = sx + Math.cos(a) * (R - 5);
      const ey = sy + Math.sin(a) * (R - 5);
      ctx.fillStyle = '#6b4a2b';
      ctx.fillRect(ex - 4, ey - 2, 8, 5);
      ctx.strokeStyle = '#3a2615';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex - 3, ey);
      ctx.lineTo(ex + 3, ey - 7);
      ctx.stroke();
      const t = (time * 0.7 + q * 0.37) % 1;
      if (t < 0.6) {
        const k = t / 0.6;
        const px = ex + (sx - ex) * k;
        const py = ey + (sy - ey) * k - Math.sin(k * Math.PI) * R * 0.5;
        ctx.fillStyle = '#ddd';
        ctx.beginPath();
        ctx.arc(px, py, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (t < 0.7) {
        ctx.fillStyle = 'rgba(200,180,150,0.6)';
        ctx.beginPath();
        ctx.arc(sx + Math.cos(a) * r * 0.6, sy + Math.sin(a) * r * 0.6, 3 + (t - 0.6) * 60, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Fire inside the walls once they crumble.
    const burn = g.breached ? 1 : Math.max(0, 1 - walls / cfg.fire.siegeBurnBelow);
    if (burn > 0) this.drawFire(ctx, sx, sy, Math.max(r, 8), burn, time, g.by * 31 + Math.round(sx));
    // Banner: SIEGE, days, walls and food.
    const label = g.breached ? `BREACHED · day ${siegeDays(g)}` : g.starving ? `STARVING · day ${siegeDays(g)}` : `SIEGE · day ${siegeDays(g)}`;
    const by = sy - R - 16;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bw = Math.max(70, ctx.measureText(label).width + 12);
    ctx.fillStyle = 'rgba(20,14,10,0.85)';
    ctx.fillRect(sx - bw / 2, by - 9, bw, 26);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx - bw / 2, by - 9, bw, 26);
    ctx.fillStyle = g.breached || g.starving ? '#ff8a6a' : '#ffe9a8';
    ctx.fillText(label, sx, by);
    const bar = (y: number, f: number, c: string) => {
      ctx.fillStyle = '#111';
      ctx.fillRect(sx - bw / 2 + 5, y, bw - 10, 3);
      ctx.fillStyle = c;
      ctx.fillRect(sx - bw / 2 + 5, y, (bw - 10) * Math.max(0, Math.min(1, f)), 3);
    };
    bar(by + 7, walls, '#bbb');
    bar(by + 12, g.food, g.cut ? '#e0a040' : '#7c4');
  }

  private drawStructure(ctx: CanvasRenderingContext2D, st: Structure, sx: number, sy: number, z: number): void {
    const done = st.progress >= 1;
    if (z >= BUILT_ZOOM) {
      const half = this.drawBuilt(ctx, st, sx, sy, z);
      if (st.rebel) {
        ctx.font = `${Math.round(Math.max(12, z * 1.2))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(st.bandits ? '☠' : '✊', sx + half, sy - half);
      }
      this.structureLabel(ctx, st, sx, sy, half);
      return;
    }
    const r = Math.max(9, Math.min(18, z * 1.4)) * (0.85 + 0.15 * st.level);
    if (st.kind === 'town') {
      // A little cluster of roofed houses: more and closer packed as it grows, walled once it is a town.
      ctx.globalAlpha = done ? 1 : 0.55;
      const rgb = st.rebel ? [120, 120, 110] : SIDE_RGB[st.side];
      const roof = `rgb(${rgb.join(',')})`;
      const n = !done ? 1 : Math.min(9, 2 + st.level * 2 + Math.floor(st.people / 800));
      const hs = r * 0.55;
      if (done && st.level >= 2) {
        ctx.strokeStyle = st.level >= 3 ? '#d8d2c4' : '#a07a46';
        ctx.lineWidth = st.level >= 3 ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 1.05, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let q = 0; q < n; q++) {
        const ang = q * 2.39996 + st.id;
        const rad = n === 1 ? 0 : Math.sqrt((q + 0.5) / n) * r * 0.62;
        const hx = sx + Math.cos(ang) * rad;
        const hy = sy + Math.sin(ang) * rad;
        const w = hs * (0.8 + hash01(st.id + q * 7) * 0.4);
        ctx.fillStyle = '#e8dcc0';
        ctx.fillRect(hx - w / 2, hy - w / 2, w, w);
        ctx.fillStyle = roof;
        ctx.fillRect(hx - w / 2, hy - w / 2, w, w * 0.55);
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(hx - w / 2, hy - w / 2, w, w);
      }
      ctx.globalAlpha = 1;
      if (st.rebel) {
        ctx.font = `${Math.round(r)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(st.bandits ? '☠' : '✊', sx + r, sy - r);
      }
      this.structureLabel(ctx, st, sx, sy, r);
      return;
    }
    ctx.globalAlpha = done ? 1 : 0.55;
    ctx.fillStyle = st.rebel ? 'rgb(120,120,110)' : `rgb(${SIDE_RGB[st.side].join(',')})`;
    ctx.strokeStyle = st.rebel ? '#e8d24a' : '#111';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (st.kind === 'fort') ctx.rect(sx - r, sy - r, r * 2, r * 2);
    else ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = `${Math.round(r * 1.2)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.kind === 'tower' ? '🗼' : st.kind === 'fort' ? ['🛡', '🏰', '🏯'][st.level - 1] : ['🏠', '🏘', '🏙'][st.level - 1], sx, sy + 1);
    if (st.rebel) {
      ctx.font = `${Math.round(r)}px sans-serif`;
      ctx.fillText(st.bandits ? '☠' : '✊', sx + r, sy - r);
    }
    this.structureLabel(ctx, st, sx, sy, r);
  }

  /** Name and size under a structure, a build ring while it goes up, and a health bar when hurt. */
  private structureLabel(ctx: CanvasRenderingContext2D, st: Structure, sx: number, sy: number, r: number): void {
    const done = st.progress >= 1;
    if (done && st.kind !== 'tower') {
      // Name (once it has one), then level (forts) or people (towns) under the icon.
      const count = st.kind === 'fort' ? ['I', 'II', 'III'][st.level - 1] : st.people >= 1000 ? `${(st.people / 1000).toFixed(1)}k` : `${Math.round(st.people)}`;
      const label = st.rebel ? `${st.bandits ? 'Bandit' : 'Free'} ${st.name || 'town'} · ${count}` : st.name ? `${st.name} · ${count}` : count;
      ctx.font = 'bold 10px sans-serif';
      const tw = ctx.measureText(label).width;
      const tags = st.kind === 'town' ? BUILDINGS.filter((_, k) => has(st, k)) : [];
      const full = tw + tags.length * 12 + (tags.length ? 3 : 0);
      const ly = sy + r + 8;
      if (this.claim(sx - full / 2, ly - 6, full, 12)) {
        const lx = sx - full / 2 + tw / 2;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = st.rebel ? '#f2e08a' : '#f6efd8';
        ctx.fillText(label, lx, ly);
        // Town buildings: small flat tags with a letter, in the label's style.
        let tx = sx - full / 2 + tw + 3;
        ctx.font = 'bold 8px sans-serif';
        for (const bd of tags) {
          ctx.fillStyle = 'rgba(0,0,0,0.85)';
          ctx.fillRect(tx - 0.5, ly - 5.5, 11, 11);
          ctx.fillStyle = bd.colour;
          ctx.fillRect(tx + 0.5, ly - 4.5, 9, 9);
          ctx.fillStyle = '#111';
          ctx.fillText(bd.symbol, tx + 5, ly + 0.5);
          tx += 12;
        }
        ctx.font = 'bold 10px sans-serif';
      }
    }
    if (!done) {
      // Building: a progress ring.
      ctx.beginPath();
      ctx.arc(sx, sy, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.progress);
      ctx.strokeStyle = '#ffe48a';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    const mil = st.militia ?? 0;
    if (mil >= 1) {
      // Militia: a ring of townsfolk under arms round the town, and their number.
      const n = Math.min(40, 6 + Math.round(Math.sqrt(mil) * 2));
      const rr = r + 6;
      ctx.fillStyle = '#f1e6c2';
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 1;
      for (let q = 0; q < n; q++) {
        const ang = (q / n) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(sx + Math.cos(ang) * rr, sy + Math.sin(ang) * rr, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const lab = `⚒ ${Math.round(mil)} militia`;
      ctx.font = 'bold 10px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(lab, sx, sy - rr - 9);
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText(lab, sx, sy - rr - 9);
    }
    const full = maxHp(st);
    if (done && st.hp < full * 0.98) {
      const f = st.hp / full;
      ctx.fillStyle = '#111';
      ctx.fillRect(sx - r, sy - r - 8, r * 2, 4);
      ctx.fillStyle = f > 0.5 ? '#6c6' : f > 0.25 ? '#dc4' : '#e44';
      ctx.fillRect(sx - r, sy - r - 8, r * 2 * f, 4);
    }
  }

  /** Breakthroughs: a broad arrow in the kingdom's colour from the front to where the push is going. */
  /** Each kingdom's Guard (its veterans): a gold pennant over its most crowded tile, with its size. */
  private drawGuards(ctx: CanvasRenderingContext2D, s: SimState, ox: number, oy: number, z: number, time: number): void {
    const size = s.map.size;
    ctx.save();
    for (const a of s.armies) {
      if (!a.elite || a.count < 20 || a.hub < 0) continue;
      const hx = a.hub % size;
      const hy = Math.floor(a.hub / size);
      const sx = ox + (hx + 0.5) * z;
      const sy = oy + (hy + 0.5) * z;
      const h = 18;
      const wave = Math.sin(time * 3 + a.id) * 2;
      ctx.strokeStyle = '#3a2a10';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - h);
      ctx.stroke();
      ctx.fillStyle = '#e8c860';
      ctx.beginPath();
      ctx.moveTo(sx, sy - h);
      ctx.lineTo(sx + 12, sy - h + 3 + wave);
      ctx.lineTo(sx, sy - h + 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = SIDE_CSS[a.side];
      ctx.fillRect(sx - 1, sy - h, 2, 7);
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const label = `★ Guard ${a.count >= 1000 ? `${(a.count / 1000).toFixed(1)}k` : Math.round(a.count)}`;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(sx + 13, sy - h - 3, ctx.measureText(label).width + 6, 13);
      ctx.fillStyle = '#ffe9a0';
      ctx.fillText(label, sx + 16, sy - h + 3.5);
    }
    ctx.restore();
  }

  /** Fires in the fields round a town a raid party is burning, and a horse badge beside the party's label. */
  private drawRaidSmoke(ctx: CanvasRenderingContext2D, s: SimState, ox: number, oy: number, z: number, time: number): void {
    ctx.save();
    for (const a of s.armies) {
      if (a.raid === undefined || a.x0 > a.x1) continue;
      const px = ox + ((a.x0 + a.x1 + 1) / 2) * z + 20;
      const py = oy + ((a.y0 + a.y1 + 1) / 2) * z - 14;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = SIDE_CSS[a.side];
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🐎', px, py + 0.5);
      if (a.raidAt === undefined || a.raidAt < 0 || a.raidHome) continue;
      const t = s.structures.find((q) => q.id === a.raid);
      if (!t) continue;
      // Three fields burning round the town.
      for (let k = 0; k < 3; k++) {
        const ang = k * 2.1 + t.id;
        const fx = ox + (t.x + 0.5 + Math.cos(ang) * 4) * z;
        const fy = oy + (t.y + 0.5 + Math.sin(ang) * 4) * z;
        this.drawFire(ctx, fx, fy, Math.max(6, z * 1.1), 1, time, t.id * 7 + k);
      }
    }
    ctx.restore();
  }

  private drawBreakthroughs(ctx: CanvasRenderingContext2D, s: SimState, ox: number, oy: number, z: number, time: number): void {
    for (const side of SIDES) {
      const [r, g, b] = SIDE_RGB[side];
      for (const n of s.sides[side].needs) {
        if (!n.from) continue;
        const sx = ox + n.from.x * z;
        const sy = oy + n.from.y * z;
        const fx = ox + n.x * z;
        const fy = oy + n.y * z;
        const L = Math.hypot(fx - sx, fy - sy);
        if (L < 8) continue;
        const ux = (fx - sx) / L;
        const uy = (fy - sy) / L;
        if (n.via) {
          // A flanking march: a dashed curve bowing out round the end of the line.
          const bx2 = ox + n.via.x * z;
          const by2 = oy + n.via.y * z;
          ctx.strokeStyle = `rgba(${r},${g},${b},0.85)`;
          ctx.lineWidth = Math.max(2.5, Math.min(6, z * 0.6));
          ctx.setLineDash([10, 6]);
          ctx.lineDashOffset = -time * 25;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(bx2, by2, fx, fy);
          ctx.stroke();
          ctx.setLineDash([]);
          const ang = Math.atan2(fy - by2, fx - bx2);
          const hl = 8 + ctx.lineWidth * 2;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx - hl * Math.cos(ang - 0.45), fy - hl * Math.sin(ang - 0.45));
          ctx.lineTo(fx - hl * Math.cos(ang + 0.45), fy - hl * Math.sin(ang + 0.45));
          ctx.closePath();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fill();
          continue;
        }
        const w = Math.max(4, Math.min(14, z * 1.2));
        const head = w * 2.2;
        const pulse = 0.55 + 0.25 * Math.sin(time * 4);
        const bx = fx - ux * head;
        const by = fy - uy * head;
        ctx.beginPath();
        ctx.moveTo(sx - uy * w * 0.5, sy + ux * w * 0.5);
        ctx.lineTo(bx - uy * w * 0.5, by + ux * w * 0.5);
        ctx.lineTo(bx - uy * w * 1.3, by + ux * w * 1.3);
        ctx.lineTo(fx, fy);
        ctx.lineTo(bx + uy * w * 1.3, by - ux * w * 1.3);
        ctx.lineTo(bx + uy * w * 0.5, by - ux * w * 0.5);
        ctx.lineTo(sx + uy * w * 0.5, sy - ux * w * 0.5);
        ctx.closePath();
        ctx.fillStyle = `rgba(${r},${g},${b},${pulse.toFixed(2)})`;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  private drawBadge(ctx: CanvasRenderingContext2D, a: Army, ox: number, oy: number, z: number, viewer: Side, sel: boolean, time: number): void {
    if (a.count < 1) return;
    const c = this.centres.get(a.id) ?? { x: a.x, y: a.y, rout: 0 };
    const mine = a.side === viewer;
    const sx = ox + c.x * z;
    const sy = oy + c.y * z;
    const fx = ox + a.x * z;
    const fy = oy + a.y * z;
    // Where it is going: a dashed arrow from the army to its flag.
    if (mine && sel && !a.garrison && Math.hypot(a.x - c.x, a.y - c.y) > zoneRadius(a) + 2) {
      const ang = Math.atan2(fy - sy, fx - sx);
      ctx.strokeStyle = sel ? 'rgba(255,240,160,0.95)' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -time * 20;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx - 11 * Math.cos(ang - 0.45), fy - 11 * Math.sin(ang - 0.45));
      ctx.lineTo(fx - 11 * Math.cos(ang + 0.45), fy - 11 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
    // Going round an enemy flank (any kingdom): a sweeping arrow in its colour.
    if (a.doing === 'Turning their flank' && Math.hypot(a.x - c.x, a.y - c.y) > zoneRadius(a) + 1) {
      const dx = fx - sx;
      const dy = fy - sy;
      const L = Math.hypot(dx, dy) || 1;
      // Bow the curve out sideways, like a column swinging wide.
      const bx = (sx + fx) / 2 - (dy / L) * L * 0.25;
      const by = (sy + fy) / 2 + (dx / L) * L * 0.25;
      const [r, g, b] = SIDE_RGB[a.side];
      ctx.strokeStyle = `rgba(${r},${g},${b},0.9)`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -time * 25;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(bx, by, fx, fy);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(fy - by, fx - bx);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx - 13 * Math.cos(ang - 0.45), fy - 13 * Math.sin(ang - 0.45));
      ctx.lineTo(fx - 13 * Math.cos(ang + 0.45), fy - 13 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
    if (sel) {
      ctx.beginPath();
      ctx.arc(fx, fy, Math.max(6, zoneRadius(a) * z), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,240,160,0.8)';
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const n = a.count >= 10000 ? `${(a.count / 1000).toFixed(0)}k` : a.count >= 1000 ? `${(a.count / 1000).toFixed(1)}k` : `${Math.round(a.count)}`;
    const name = a.garrison ? '♜' : a.civilian ? '⚒' : a.warden ? '🏹' : mine ? `${a.manual ? '✋' : ''}${a.label}` : '';
    const text = name ? `${name}  ${n}` : n;
    const big = 11 + Math.min(5, Math.log10(Math.max(10, a.count)) * 1.3);
    ctx.font = `bold ${Math.round(big)}px sans-serif`;
    const tw = ctx.measureText(text).width;
    const bw = tw + 12;
    const bh = big + 7;
    const bx = sx - bw / 2;
    const by = sy - bh / 2;
    ctx.fillStyle = a.civilian ? '#6f6250' : armyColor(a);
    ctx.strokeStyle = sel ? '#fff2a0' : a.civilian ? `rgb(${SIDE_RGB[a.side].join(',')})` : 'rgba(0,0,0,0.85)';
    ctx.lineWidth = sel ? 3 : 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, sx, sy + 1);
    if (mine) this.badges.push({ id: a.id, x: bx, y: by, w: bw, h: bh });
    // What it is doing (own armies), or that it is breaking (anyone).
    let line = mine && (sel || z >= 2.5) && !a.garrison ? a.doing : '';
    let colour = '#f4ecd8';
    if (c.rout > 0.25) {
      line = mine ? 'Breaking! Running home' : 'Breaking!';
      colour = '#ffb0a0';
    }
    if (line) ctx.font = '11px sans-serif';
    if (line && !this.claim(sx - ctx.measureText(line).width / 2, by + bh + 2, ctx.measureText(line).width, 12)) line = '';
    if (line) {
      ctx.font = '11px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(line, sx, by + bh + 8);
      ctx.fillStyle = colour;
      ctx.fillText(line, sx, by + bh + 8);
    }
  }

  private drawFx(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, time: number): void {
    const z = cam.zoom;
    const ox = w / 2 - cam.x * z;
    const oy = h / 2 - cam.y * z;
    // Arrows: a short dark streak along the flight path, lifted in an arc.
    ctx.strokeStyle = 'rgba(30,24,16,0.85)';
    ctx.lineWidth = Math.max(1, z / 14);
    ctx.beginPath();
    let keep = 0;
    for (const a of this.arrows) {
      const t = (time - a.t0) / a.dur;
      if (t > 1) continue;
      this.arrows[keep++] = a;
      if (t < 0) continue;
      const len = Math.max(0.01, Math.hypot(a.x1 - a.x0, a.y1 - a.y0));
      const lift = Math.sin(t * Math.PI) * len * 0.15;
      const px = a.x0 + (a.x1 - a.x0) * t;
      const py = a.y0 + (a.y1 - a.y0) * t - lift;
      const dx = (a.x1 - a.x0) / len;
      const dy = (a.y1 - a.y0) / len - Math.cos(t * Math.PI) * 0.5;
      ctx.moveTo(ox + px * z, oy + py * z);
      ctx.lineTo(ox + (px - dx * 0.35) * z, oy + (py - dy * 0.35) * z);
    }
    this.arrows.length = keep;
    ctx.stroke();
    // Shells: a dark ball on a high arc, then a burst of fire and smoke where it lands.
    keep = 0;
    for (const a of this.shells) {
      const t = (time - a.t0) / a.dur;
      if (t > 1.6) continue;
      this.shells[keep++] = a;
      if (t < 0) continue;
      if (t <= 1) {
        const len = Math.hypot(a.x1 - a.x0, a.y1 - a.y0);
        const px = a.x0 + (a.x1 - a.x0) * t;
        const py = a.y0 + (a.y1 - a.y0) * t - Math.sin(t * Math.PI) * len * 0.35;
        ctx.fillStyle = '#1b1712';
        ctx.beginPath();
        ctx.arc(ox + px * z, oy + py * z, Math.max(1.5, z * 0.12), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const k = (t - 1) / 0.6;
        const r = Math.max(3, z * 1.0) * (0.4 + k);
        ctx.fillStyle = k < 0.35 ? `rgba(255,200,90,${(0.9 - k).toFixed(2)})` : `rgba(90,80,70,${(0.6 * (1 - k)).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(ox + a.x1 * z, oy + a.y1 * z, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.shells.length = keep;
    // The fallen: they lie where they fell, fading over half a minute.
    keep = 0;
    const lie = Math.max(1, z * 0.09);
    for (const b of this.bodies) {
      const t = time - b.t0;
      if (t > 6) continue;
      this.bodies[keep++] = b;
      if (t < 0) continue;
      ctx.fillStyle = `rgba(70,40,30,${(0.3 * (1 - t / 6)).toFixed(2)})`;
      const sx = ox + b.x * z;
      const sy = oy + b.y * z;
      if (b.r) ctx.fillRect(sx - lie * 2, sy - lie * 0.6, lie * 4, lie * 1.2);
      else ctx.fillRect(sx - lie * 0.6, sy - lie * 2, lie * 1.2, lie * 4);
    }
    this.bodies.length = keep;
    // A place fell: a ring in the winner's colour sweeps out over the morale shock's reach, a darker one in the loser's behind it.
    for (const sh of this.s.shocks) this.ripples.push({ ...sh, t0: time });
    this.s.shocks.length = 0;
    keep = 0;
    for (const r of this.ripples) {
      const t = time - r.t0;
      if (t > 2.5) continue;
      this.ripples[keep++] = r;
      if (t < 0) continue;
      const k = t / 2.5;
      const R = cfg.morale.fallRadius * z * Math.sqrt(k);
      const sx = ox + r.x * z;
      const sy = oy + r.y * z;
      ctx.lineWidth = Math.max(2, z * 0.5) * (1 - k);
      ctx.strokeStyle = `rgba(${SIDE_RGB[r.winner].join(',')},${(0.9 * (1 - k)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${SIDE_RGB[r.loser].map((v) => Math.round(v * 0.5)).join(',')},${(0.7 * (1 - k)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, R * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.ripples.length = keep;
    // Flashes: a quick bright spark, then a red speck, then a body.
    keep = 0;
    for (const f of this.flashes) {
      const t = time - f.t0;
      if (t > 0.5) {
        // Only some of the fallen stay on the ground a while.
        if (this.bodies.length < 600 && (f.x * 7.31 + f.y * 3.17) % 1 < 0.15) this.bodies.push({ x: f.x, y: f.y, t0: time, r: (f.x * 7 + f.y * 13) % 1 < 0.5 });
        continue;
      }
      this.flashes[keep++] = f;
      if (t < 0) continue;
      const sx = ox + f.x * z;
      const sy = oy + f.y * z;
      if (t < 0.12) {
        ctx.fillStyle = 'rgba(255,245,200,0.95)';
        const r = Math.max(1.5, z * 0.12) * (1 - t * 4);
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = `rgba(150,20,10,${(1 - t * 2).toFixed(2)})`;
        const r = Math.max(1, z * 0.06);
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
    }
    this.flashes.length = keep;
  }

  private drawDots(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    w: number,
    h: number,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    selected: ReadonlySet<number>,
    time: number,
  ): void {
    const s = this.s;
    const size = s.map.size;
    const z = cam.zoom;
    const ox = w / 2 - cam.x * z;
    const oy = h / 2 - cam.y * z;
    // Soldiers per mark: keep the mark count manageable however many are on screen.
    let visible = 0;
    for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) visible += s.tot[0][y * size + x] + s.tot[1][y * size + x] + s.tot[2][y * size + x];
    // Rounded to a power of two, so the sample does not change (and dots do not flicker) as numbers move.
    const rawPer = Math.max(1, visible / (z >= 5 ? 25000 : 14000), 3 / Math.max(1, z / 4));
    const perDot = Math.pow(2, Math.ceil(Math.log2(rawPer) - 0.05));
    const d = Math.max(1.5, Math.min(4.5, z / 6));
    // Mark size per type: swordsmen square, spearmen tall, archers small, cavalry wide.
    // Artillery wide and low; veterans a little larger than swordsmen, in gold.
    const shapeW = [d, d * 0.55, d * 0.75, d * 1.7, d * 0.6, d * 1.9, d * 1.15];
    const shapeH = [d, d * 1.6, d * 0.75, d * 1.1, d * 0.6, d * 1.3, d * 1.15];
    const dir = new Float32Array(2);
    for (const a of s.armies) {
      if (a.x0 > a.x1) continue;
      const x0 = Math.max(vx0, a.x0);
      const x1 = Math.min(vx1, a.x1);
      const y0 = Math.max(vy0, a.y0);
      const y1 = Math.min(vy1, a.y1);
      if (x0 > x1 || y0 > y1) continue;
      const F = a.field;
      const enemy = s.foe[a.side];
      const rgb = armyRgb(a);
      const sel = selected.has(a.id);
      const zone = zoneRadius(a);
      const pace = armyPace(a);
      const seed = a.id * 7919;
      for (let k = 0; k < K; k++) {
        if (a.counts[k] <= 0) continue;
        const L = a.layers[k];
        const sw = shapeW[k];
        const sh = shapeH[k];
        const routing = s.broken[a.side];
        const rp = new Path2D();
        let anyRout = false;
        ctx.beginPath();
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const i = y * size + x;
            const v = L[i];
            if (v <= 0) continue;
            const want = v / perDot;
            let n = Math.floor(want);
            if (hash01(i * 31 + seed + k) < want - n) n++;
            if (n === 0) continue;
            // Which way this tile's soldiers lean: toward enemies next to
            // them (pressing), else along the route (marching).
            let ex = 0;
            let ey = 0;
            if (x > 0) ex -= enemy[i - 1];
            if (x < size - 1) ex += enemy[i + 1];
            if (y > 0) ey -= enemy[i - size];
            if (y < size - 1) ey += enemy[i + size];
            const fighting = ex !== 0 || ey !== 0 || enemy[i] > 0;
            let mx = 0;
            let my = 0;
            if (fighting) {
              const m = Math.hypot(ex, ey) || 1;
              mx = ex / m;
              my = ey / m;
            } else if (F[i] < UNREACHABLE && (a.zone ? !(a.zone[i] < UNREACHABLE && F[i] >= a.zone[i] - 0.01) : F[i] > zone)) {
              flowDir(F, size, x, y, dir);
              mx = dir[0];
              my = dir[1];
            }
            const marching = !fighting && (mx !== 0 || my !== 0);
            // Soldiers on a tile stand in ranks and files (a little block),
            // each type in its own part of the tile; routers scatter.
            const g = Math.max(1, Math.ceil(Math.sqrt(n)));
            // Rock: in contact the block packs tight; water: on the march it loosens.
            const cell = (fighting ? 0.5 : 0.62) / g;
            // Marks shrink to fit their place in the ranks, with a gap between them.
            const fit = Math.min(1, (cell * z * (fighting ? 0.85 : 0.62)) / Math.max(sw, sh));
            const kx = 0.19 + (k % 2) * 0.04;
            const ky = 0.19 + (k >> 1) * 0.03;
            // The whole block moves together: toward the enemy when fighting, along the route when marching.
            let bx = 0;
            let by = 0;
            if (fighting) {
              const push = 0.14 + Math.sin(time * 7 + i * 0.37) * 0.05;
              bx = mx * push;
              by = my * push;
            } else if (marching) {
              const ph = Math.sin(time * pace * 2.2 + hash01(i + seed) * 6.28) * 0.08;
              bx = mx * ph;
              by = my * ph;
            }
            for (let q = 0; q < n; q++) {
              const hk = (i * 64 + q) * 2 + seed + k * 131;
              let px: number;
              let py: number;
              if (routing[i]) {
                px = 0.08 + hash01(hk) * 0.84 + Math.sin(time * 5 + q) * 0.08;
                py = 0.08 + hash01(hk + 1) * 0.84 + Math.cos(time * 4 + q) * 0.08;
              } else if (marching) {
                // Water: soldiers stream along the route, scattered over the tile,
                // each drifting forward and wrapping round like a current.
                const drift = (((hash01(hk + 2) + time * pace * 0.35) % 1) - 0.5) * 0.45;
                const side = Math.sin(time * 2.3 + q * 1.7 + i) * 0.04;
                px = 0.15 + hash01(hk) * 0.7 + mx * drift - my * side;
                py = 0.15 + hash01(hk + 1) * 0.7 + my * drift + mx * side;
              } else {
                const loose = fighting ? 0 : cell * 0.25;
                px = kx + ((q % g) + 0.5) * cell + bx + (hash01(hk) - 0.5) * loose;
                py = ky + (Math.floor(q / g) + 0.5) * cell + by + (hash01(hk + 1) - 0.5) * loose;
                if (fighting) {
                  // Front ranks jostle.
                  px += Math.sin(time * 13 + q * 5.1) * 0.03;
                  py += Math.cos(time * 11 + q * 3.7) * 0.03;
                }
              }
              const sx = ox + (x + px) * z;
              const sy = oy + (y + py) * z;
              if (routing[i]) {
                rp.rect(sx - sw / 2, sy - sh / 2, sw, sh);
                anyRout = true;
              } else ctx.rect(sx - (sw * fit) / 2, sy - (sh * fit) / 2, sw * fit, sh * fit);
            }
          }
        }
        ctx.fillStyle = k === KIND.VETERAN ? (sel ? 'rgb(255,250,210)' : veteranCss(rgb)) : sel ? tint([255, 236, 140], KIND_TINT[k] * 0.4) : tint(rgb, KIND_TINT[k]);
        ctx.fill();
        if (anyRout) {
          // Running soldiers: washed out.
          ctx.fillStyle = tint(rgb, 0.65);
          ctx.fill(rp);
        }
      }
    }
    // The wild (bandits): dark marks.
    for (const wb of s.wilds) {
      if (wb.x0 > wb.x1) continue;
      ctx.beginPath();
      for (let y = Math.max(vy0, wb.y0); y <= Math.min(vy1, wb.y1); y++)
        for (let x = Math.max(vx0, wb.x0); x <= Math.min(vx1, wb.x1); x++) {
          const i = y * size + x;
          const v = wb.layer[i];
          if (v <= 0) continue;
          const want = v / perDot;
          let n = Math.floor(want);
          if (hash01(i * 41 + wb.id) < want - n) n++;
          for (let q = 0; q < n; q++) {
            const sx = ox + (x + 0.1 + 0.8 * hash01(i * 19 + q * 5 + wb.id) + Math.sin(time * 1.1 + q + i) * 0.04) * z;
            const sy = oy + (y + 0.1 + 0.8 * hash01(i * 23 + q * 3 + wb.id)) * z;
            ctx.rect(sx - d / 2, sy - d / 2, d, d);
          }
        }
      ctx.fillStyle = WILD_COLOUR[wb.kind];
      ctx.fill();
    }

    // The wounded, walking home to heal: small pale crosses.
    const cw = Math.max(0.8, d * 0.3);
    const woundPer = perDot * 4;
    for (const side of SIDES) {
      const W = s.wounded[side];
      ctx.beginPath();
      for (let y = vy0; y <= vy1; y++)
        for (let x = vx0; x <= vx1; x++) {
          const i = y * size + x;
          const v = W[i];
          if (v <= 0) continue;
          const want = v / woundPer;
          let n = Math.floor(want);
          if (hash01(i * 37 + side) < want - n) n++;
          for (let q = 0; q < n; q++) {
            const sx = ox + (x + hash01(i * 13 + q * 7 + side)) * z;
            const sy = oy + (y + hash01(i * 17 + q * 11 + side)) * z;
            ctx.rect(sx - cw * 1.5, sy - cw / 2, cw * 3, cw);
            ctx.rect(sx - cw / 2, sy - cw * 1.5, cw, cw * 3);
          }
        }
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = tint(SIDE_RGB[side], 0.75);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Refugees on the road from a fallen town: little round dots, pale, in a column.
    if (s.refugees) {
      const rr = Math.max(0.7, d * 0.35);
      const per = perDot * 3;
      for (const side of SIDES) {
        if (!s.sides[side].fleeing) continue;
        const R = s.refugees[side];
        ctx.beginPath();
        for (let y = vy0; y <= vy1; y++)
          for (let x = vx0; x <= vx1; x++) {
            const i = y * size + x;
            const v = R[i];
            if (v <= 0) continue;
            const want = v / per;
            let n = Math.floor(want);
            if (hash01(i * 41 + side) < want - n) n++;
            for (let q = 0; q < Math.min(n, 12); q++) {
              const sx = ox + (x + hash01(i * 19 + q * 5 + side)) * z;
              const sy = oy + (y + hash01(i * 29 + q * 13 + side)) * z;
              ctx.moveTo(sx + rr, sy);
              ctx.arc(sx, sy, rr, 0, Math.PI * 2);
            }
          }
        ctx.fillStyle = tint(SIDE_RGB[side], 0.55);
        ctx.fill();
      }
    }
  }
}

/** Unit vector toward the lowest neighbouring field value (the way to the flag). */
function flowDir(F: Float32Array, size: number, x: number, y: number, out: Float32Array): void {
  let best = F[y * size + x];
  let bx = 0;
  let by = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const v = F[ny * size + nx];
      if (v < best) {
        best = v;
        bx = dx;
        by = dy;
      }
    }
  const m = Math.hypot(bx, by) || 1;
  out[0] = bx / m;
  out[1] = by / m;
}

/** Draw the minimap: terrain, territory and armies. */
export function drawMinimap(ctx: CanvasRenderingContext2D, view: View, s: SimState, cam: Camera, w: number, h: number, mw: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(view.terrain, 0, 0, mw, mw);
  ctx.drawImage(view.land, 0, 0, mw, mw);
  ctx.drawImage(view.heat, 0, 0, mw, mw);
  ctx.drawImage(view.front, 0, 0, mw, mw);
  const k = mw / s.map.size;
  // Old battlefields: small dark crosses where many fell.
  ctx.strokeStyle = 'rgba(30,20,10,0.8)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const e of s.chronicle.entries) {
    if (e.kind !== 'battle' || (e.dead ?? 0) < cfg.chronicle.memorialDeaths) continue;
    const x = e.x * k;
    const y = e.y * k;
    const r = (e.dead ?? 0) >= cfg.chronicle.greatBattleDeaths ? 3 : 2;
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
  }
  ctx.stroke();
  // Waystations: small squares in the kingdom's colour.
  for (const d of s.depots ?? []) {
    ctx.fillStyle = SIDE_CSS[d.side];
    ctx.fillRect((d.x + 0.5) * k - 1.5, (d.y + 0.5) * k - 1.5, 3, 3);
  }
  // Raid parties: a dashed line to the town they ride for, a dot for the party, a flicker of fire where they burn.
  for (const a of s.armies) {
    if (a.raid === undefined || a.x0 > a.x1) continue;
    const t = s.structures.find((q) => q.id === a.raid);
    const px = ((a.x0 + a.x1 + 1) / 2) * k;
    const py = ((a.y0 + a.y1 + 1) / 2) * k;
    if (t && !a.raidHome) {
      ctx.strokeStyle = SIDE_CSS[a.side];
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(t.x * k, t.y * k);
      ctx.stroke();
      ctx.setLineDash([]);
      if (a.raidAt !== undefined && a.raidAt >= 0) {
        ctx.fillStyle = `rgba(255,${120 + Math.round(80 * Math.sin(performance.now() / 120))},40,0.9)`;
        ctx.beginPath();
        ctx.arc(t.x * k, t.y * k, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = SIDE_CSS[a.side];
    ctx.strokeStyle = '#111';
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Breakthroughs and flanking marches: small arrows in the kingdom's colour.
  for (const side of SIDES)
    for (const n of s.sides[side].needs) {
      if (!n.from) continue;
      const x0 = n.from.x * k;
      const y0 = n.from.y * k;
      const x1 = n.x * k;
      const y1 = n.y * k;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      ctx.strokeStyle = SIDE_CSS[side];
      ctx.fillStyle = SIDE_CSS[side];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      if (n.via) ctx.quadraticCurveTo(n.via.x * k, n.via.y * k, x1, y1);
      else ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1 + Math.cos(ang) * 2, y1 + Math.sin(ang) * 2);
      ctx.lineTo(x1 - 4 * Math.cos(ang - 0.6), y1 - 4 * Math.sin(ang - 0.6));
      ctx.lineTo(x1 - 4 * Math.cos(ang + 0.6), y1 - 4 * Math.sin(ang + 0.6));
      ctx.closePath();
      ctx.fill();
    }
  // Fighting now: a pulsing ring.
  const b = s.chronicle.battle;
  if (b && s.tick - b.last < cfg.chronicle.battleGapSeconds * TPS) {
    const p = (performance.now() / 700) % 1;
    ctx.strokeStyle = `rgba(255,220,120,${(1 - p).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(b.x * k, b.y * k, 3 + p * 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1;
  ctx.strokeRect((cam.x - w / 2 / cam.zoom) * k, (cam.y - h / 2 / cam.zoom) * k, (w / cam.zoom) * k, (h / cam.zoom) * k);
}
