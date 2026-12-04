// The 2D view. Reads the simulation state, never changes it.
//
// Armies are drawn two ways at once: a soft "heat" image (one pixel per tile,
// scaled up smoothly) that reads well from far out, and, when zoomed in,
// individual soldier dots scattered over each tile.

import { cfg } from '../sim/config';
import type { Army, Side, SimState } from '../sim/state';
import { zoneRadius } from '../sim/armies';
import { drawTerrain } from './terrainImage';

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
];
/** A few shades per side, so different armies of one side can be told apart. */
const ARMY_SHADES: string[][] = [
  ['#e5402e', '#f2793a', '#c92f4f', '#f0a040', '#d4553a', '#b83a2a'],
  ['#2f6ee6', '#38a0e8', '#5a5ae0', '#2fc0d0', '#4a86f0', '#2a52b8'],
];

function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function armyColor(a: Army): string {
  if (a.garrison) return a.side === 0 ? '#a83226' : '#244c9c';
  const shades = ARMY_SHADES[a.side];
  return shades[(a.label - 1) % shades.length];
}

export class View {
  readonly terrain: HTMLCanvasElement;
  heat: HTMLCanvasElement;
  private heatCtx: CanvasRenderingContext2D;
  private heatImg: ImageData;
  land: HTMLCanvasElement;
  private landCtx: CanvasRenderingContext2D;
  private landImg: ImageData;
  private lastHeatTick = -1;
  private lastLandTick = -1;

  constructor(private s: SimState) {
    const size = s.map.size;
    this.terrain = drawTerrain(s.map);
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
  }

  private updateHeat(): void {
    if (this.lastHeatTick === this.s.tick) return;
    this.lastHeatTick = this.s.tick;
    const d = this.heatImg.data;
    const [t0, t1] = this.s.tot;
    const full = cfg.army.tileCapacity * 0.35;
    const [r0, g0, b0] = SIDE_RGB[0];
    const [r1, g1, b1] = SIDE_RGB[1];
    for (let i = 0; i < t0.length; i++) {
      const a = t0[i];
      const b = t1[i];
      const o = i * 4;
      if (a <= 0 && b <= 0) {
        d[o + 3] = 0;
        continue;
      }
      const w = a / (a + b);
      d[o] = r0 * w + r1 * (1 - w);
      d[o + 1] = g0 * w + g1 * (1 - w);
      d[o + 2] = b0 * w + b1 * (1 - w);
      d[o + 3] = Math.min(255, 110 + (145 * (a + b)) / full);
    }
    this.heatCtx.putImageData(this.heatImg, 0, 0);
  }

  private updateLand(): void {
    const s = this.s;
    if (this.lastLandTick >= 0 && s.tick - this.lastLandTick < 10) return;
    this.lastLandTick = s.tick;
    const size = s.map.size;
    const d = this.landImg.data;
    const own = s.owner;
    for (let i = 0; i < own.length; i++) {
      const o = i * 4;
      const side = own[i];
      const ent = Math.max(s.entrench[0][i], s.entrench[1][i]);
      if (side < 0 && ent < 0.05) {
        d[o + 3] = 0;
        continue;
      }
      if (side >= 0) {
        const [r, g, b] = SIDE_RGB[side];
        const x = i % size;
        const y = (i - x) / size;
        const edge =
          (x > 0 && own[i - 1] !== side) ||
          (x < size - 1 && own[i + 1] !== side) ||
          (y > 0 && own[i - size] !== side) ||
          (y < size - 1 && own[i + size] !== side);
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = edge ? 80 : 22;
      }
      if (ent >= 0.05) {
        // Dug-in ground: earthworks brown.
        const k = Math.min(1, ent) * 0.7;
        d[o] = d[o] * (1 - k) + 96 * k;
        d[o + 1] = d[o + 1] * (1 - k) + 70 * k;
        d[o + 2] = d[o + 2] * (1 - k) + 40 * k;
        d[o + 3] = Math.max(d[o + 3], 150 * Math.min(1, ent));
      }
    }
    this.landCtx.putImageData(this.landImg, 0, 0);
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, dpr: number, viewer: Side, selected: number | null, time: number): void {
    const s = this.s;
    const size = s.map.size;
    this.updateHeat();
    this.updateLand();
    const z = cam.zoom;
    const ox = w / 2 - cam.x * z;
    const oy = h / 2 - cam.y * z;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1b1d1a';
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(z * dpr, 0, 0, z * dpr, ox * dpr, oy * dpr);
    ctx.imageSmoothingEnabled = z < 4;
    ctx.drawImage(this.terrain, 0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.land, 0, 0, size, size);

    const dots = z >= 5;
    ctx.globalAlpha = dots ? 0.35 : 1;
    ctx.drawImage(this.heat, 0, 0, size, size);
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Visible tile range.
    const vx0 = Math.max(0, Math.floor((0 - ox) / z) - 1);
    const vy0 = Math.max(0, Math.floor((0 - oy) / z) - 1);
    const vx1 = Math.min(size - 1, Math.ceil((w - ox) / z) + 1);
    const vy1 = Math.min(size - 1, Math.ceil((h - oy) / z) + 1);

    if (dots) this.drawDots(ctx, cam, w, h, vx0, vy0, vx1, vy1, selected, time);

    // Nodes.
    for (const n of s.nodes) {
      const sx = ox + n.x * z;
      const sy = oy + n.y * z;
      const r = Math.max(5, z * 1.3);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = n.owner < 0 ? '#d8d0b0' : `rgb(${SIDE_RGB[n.owner].join(',')})`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = n.owner >= 0 && !n.supplied ? '#ffdd44' : '#1a1a1a';
      ctx.stroke();
      ctx.fillStyle = '#1a1a1a';
      ctx.font = `bold ${Math.max(9, Math.min(16, r))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⛏', sx, sy + 1);
      if (n.capSide >= 0 && n.progress > 0) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 4, -Math.PI / 2, -Math.PI / 2 + n.progress * Math.PI * 2);
        ctx.strokeStyle = `rgb(${SIDE_RGB[n.capSide].join(',')})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    // Capitals.
    for (const side of [0, 1] as const) {
      const b = s.map.bases[side];
      const st = s.sides[side];
      const sx = ox + b.x * z;
      const sy = oy + b.y * z;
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
      const frac = st.capitalHp / cfg.capital.hp;
      if (frac < 1) {
        ctx.fillStyle = '#111';
        ctx.fillRect(sx - r, sy - r - 9, r * 2, 5);
        ctx.fillStyle = frac > 0.5 ? '#6c6' : frac > 0.25 ? '#dc4' : '#e44';
        ctx.fillRect(sx - r, sy - r - 9, r * 2 * frac, 5);
      }
    }

    // Flags of the viewer's armies.
    for (const a of s.armies) {
      if (a.side !== viewer) continue;
      const sx = ox + a.x * z;
      const sy = oy + a.y * z;
      const isSel = a.id === selected;
      if (isSel) {
        ctx.beginPath();
        ctx.arc(sx, sy, zoneRadius(a) * z, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,240,160,0.8)';
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        // Line from the army's centre to its flag.
        const c = armyCentre(s, a);
        if (c) {
          ctx.beginPath();
          ctx.moveTo(ox + c.x * z, oy + c.y * z);
          ctx.lineTo(sx, sy);
          ctx.strokeStyle = 'rgba(255,240,160,0.5)';
          ctx.stroke();
        }
      }
      if (a.garrison) continue;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 22);
      ctx.stroke();
      ctx.fillStyle = armyColor(a);
      ctx.beginPath();
      ctx.moveTo(sx, sy - 22);
      ctx.lineTo(sx + 16, sy - 17);
      ctx.lineTo(sx, sy - 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isSel ? '#fff2a0' : '#111';
      ctx.lineWidth = isSel ? 2.5 : 1;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const share = a.share === 0 ? ' ·' : a.share === 2 ? ' ★' : '';
      const label = `${a.label}: ${Math.round(a.count)}${share}${a.mode === 'move' ? ' »' : ''}`;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 3;
      ctx.strokeText(label, sx + 4, sy - 25);
      ctx.fillText(label, sx + 4, sy - 25);
    }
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
    selected: number | null,
    time: number,
  ): void {
    const s = this.s;
    const size = s.map.size;
    const z = cam.zoom;
    const ox = w / 2 - cam.x * z;
    const oy = h / 2 - cam.y * z;
    // Soldiers per dot: keep the dot count manageable however many are on screen.
    let visible = 0;
    for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) visible += s.tot[0][y * size + x] + s.tot[1][y * size + x];
    const perDot = Math.max(1, visible / 25000, 3 / Math.max(1, z / 4));
    const dot = Math.max(1.5, Math.min(4, z / 6));
    for (const a of s.armies) {
      if (a.x0 > a.x1) continue;
      const x0 = Math.max(vx0, a.x0);
      const x1 = Math.min(vx1, a.x1);
      const y0 = Math.max(vy0, a.y0);
      const y1 = Math.min(vy1, a.y1);
      if (x0 > x1 || y0 > y1) continue;
      ctx.beginPath();
      const L = a.layer;
      const seed = a.id * 7919;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * size + x;
          const v = L[i];
          if (v <= 0) continue;
          const want = v / perDot;
          let n = Math.floor(want);
          if (hash01(i * 31 + seed) < want - n) n++;
          for (let k = 0; k < n; k++) {
            const hk = (i * 64 + k) * 2 + seed;
            const wob = Math.sin(time * 2.1 + k * 1.7 + i) * 0.04;
            const px = ox + (x + 0.08 + hash01(hk) * 0.84 + wob) * z;
            const py = oy + (y + 0.08 + hash01(hk + 1) * 0.84) * z;
            ctx.rect(px - dot / 2, py - dot / 2, dot, dot);
          }
        }
      }
      ctx.fillStyle = a.id === selected ? '#fff3a8' : armyColor(a);
      ctx.fill();
    }
  }
}

/** Weighted centre of an army, or null when it has no soldiers. */
export function armyCentre(s: SimState, a: Army): { x: number; y: number } | null {
  if (a.x0 > a.x1) return null;
  const size = s.map.size;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = a.y0; y <= a.y1; y++)
    for (let x = a.x0; x <= a.x1; x++) {
      const v = a.layer[y * size + x];
      if (v <= 0) continue;
      n += v;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
    }
  return n > 0 ? { x: sx / n, y: sy / n } : null;
}

/** Draw the minimap: terrain, territory and armies. */
export function drawMinimap(ctx: CanvasRenderingContext2D, view: View, s: SimState, cam: Camera, w: number, h: number, mw: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(view.terrain, 0, 0, mw, mw);
  ctx.drawImage(view.land, 0, 0, mw, mw);
  ctx.drawImage(view.heat, 0, 0, mw, mw);
  const k = mw / s.map.size;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1;
  ctx.strokeRect((cam.x - w / 2 / cam.zoom) * k, (cam.y - h / 2 / cam.zoom) * k, (w / cam.zoom) * k, (h / cam.zoom) * k);
}
