// Draws the terrain once into an offscreen canvas at a few pixels per tile,
// with hill shading and a little texture. The view scales it to fit.

import { cfg, T } from '../sim/config';
import type { MapData } from '../sim/map';

export const TERRAIN_PX = 4;

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function drawTerrain(m: MapData): HTMLCanvasElement {
  const size = m.size;
  const px = TERRAIN_PX;
  const W = size * px;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = W;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, W);
  const d = img.data;
  for (let ty = 0; ty < size; ty++) for (let tx = 0; tx < size; tx++) paintTile(m, d, W, tx, ty, tx * px, ty * px);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Paint one tile's pixels into image data of width W, its top left at (ox, oy). */
function paintTile(m: MapData, d: Uint8ClampedArray, W: number, tx: number, ty: number, ox: number, oy: number, stumps = false): void {
  const size = m.size;
  const px = TERRAIN_PX;
  const colors = cfg.terrain.kinds.map((k) => k.color);
  const h = (x: number, y: number) => m.height[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  const t = m.terrain[ty * size + tx];
  const base = colors[t];
  // Light from the top left.
  const wet = t === T.WATER || t === T.FORD || t === T.RIVER;
  const shade = wet ? 1 : Math.min(1.25, Math.max(0.75, 1 + (h(tx - 1, ty - 1) - h(tx + 1, ty + 1)) * 2.2 + (h(tx, ty) - 0.5) * 0.25));
  for (let py = 0; py < px; py++) {
    for (let pxx = 0; pxx < px; pxx++) {
      const X = tx * px + pxx;
      const Y = ty * px + py;
      const n = hash(X, Y);
      let k = shade * (0.94 + n * 0.12);
      if (t === T.FOREST && hash(X >> 1, Y >> 1) > 0.55) k *= 0.72;
      if (t === T.MOUNTAIN) k *= 0.9 + hash(X >> 1, Y) * 0.25;
      if (wet) k = 0.95 + 0.1 * Math.sin((X + Y * 0.3) * 0.5) * n;
      if (t === T.MARSH && n > 0.8) k *= 0.8;
      // A bridge: planks with dark seams, and rails along its edges.
      if (t === T.BRIDGE) k = (py % 2 === 1 ? 0.7 : 1) * (pxx === 0 || pxx === px - 1 ? 0.75 : 1) * (0.95 + n * 0.1);
      // Cleared land keeps a few stumps.
      else if (stumps && hash(X * 3, Y * 5) > 0.85) k *= 0.6;
      const o = ((oy + py) * W + ox + pxx) * 4;
      d[o] = Math.min(255, base[0] * k);
      d[o + 1] = Math.min(255, base[1] * k);
      d[o + 2] = Math.min(255, base[2] * k);
      d[o + 3] = 255;
    }
  }
}

/** Repaint tiles whose terrain changed. */
export function repaintTiles(canvas: HTMLCanvasElement, m: MapData, tiles: readonly number[]): void {
  const px = TERRAIN_PX;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  for (const i of tiles) {
    const tx = i % m.size;
    const ty = Math.floor(i / m.size);
    paintTile(m, img.data, px, tx, ty, 0, 0, true);
    ctx.putImageData(img, tx * px, ty * px);
  }
}
