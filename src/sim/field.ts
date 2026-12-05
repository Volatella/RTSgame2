// Distance fields. Every army walks down one: the travel time (in plains-tile
// steps) from each tile to the army's flag. Built with Dijkstra over the 8
// neighbours; slow terrain costs more, impassable tiles are never entered and
// diagonal steps may not cut the corner of an impassable tile.

import { cfg, TERRAIN_SPEED } from './config';

const ROAD_SPEED = Float64Array.from(cfg.roads.speed);
import type { MapData } from './map';

export const UNREACHABLE = 1e9;

/** Neighbour offsets (dx, dy, step length), straight ones first. */
export const NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

const DX = Int32Array.from(NEIGHBOURS.map((v) => v[0]));
const DY = Int32Array.from(NEIGHBOURS.map((v) => v[1]));
const LEN = Float64Array.from(NEIGHBOURS.map((v) => v[2]));

// Shared scratch bucket queue (see buildFieldMany), grown on demand.
let qNode = new Int32Array(1 << 16);
let qNext = new Int32Array(1 << 16);
let qHead = new Int32Array(1 << 12).fill(-1);

/** `road` (optional): tracks and roads make tiles quicker to cross, so routes follow them. */
export function buildField(m: MapData, goalX: number, goalY: number, out?: Float32Array, road?: Uint8Array): Float32Array {
  return buildFieldMany(m, [{ x: goalX, y: goalY }], out, road);
}

/**
 * Distance to the nearest of several goals. A goal may start at a cost (it
 * counts as that much further away) and cover a disc of radius r (every tile
 * in it starts at the cost).
 */
export function buildFieldMany(m: MapData, goals: ReadonlyArray<{ x: number; y: number; cost?: number; r?: number }>, out?: Float32Array, road?: Uint8Array): Float32Array {
  const size = m.size;
  const N = size * size;
  const dist = out ?? new Float32Array(N);
  dist.fill(UNREACHABLE);
  const done = new Uint8Array(N);
  // A bucket queue instead of a heap: tile keys are cut into buckets of width W,
  // smaller than the cheapest step (a step on the best road), so a tile taken
  // from bucket b can only push its neighbours into later buckets. Every tile
  // in a bucket is therefore final when it is taken, in any order, and the
  // distances come out exactly as with a heap.
  let fastest = 0;
  for (let t = 0; t < TERRAIN_SPEED.length; t++) fastest = Math.max(fastest, TERRAIN_SPEED[t]);
  if (road) {
    let r = 0;
    for (let k = 0; k < ROAD_SPEED.length; k++) r = Math.max(r, ROAD_SPEED[k]);
    fastest *= r;
  }
  const W = (0.85 * LEN[0]) / Math.max(1e-6, fastest);
  let n = 0;
  let lo = Infinity;
  let hi = -1;
  const push = (i: number, k: number) => {
    if (n >= qNode.length) {
      const nn = new Int32Array(qNode.length * 2);
      nn.set(qNode);
      qNode = nn;
      const nx = new Int32Array(qNext.length * 2);
      nx.set(qNext);
      qNext = nx;
    }
    const b = Math.floor(k / W);
    if (b >= qHead.length) {
      let len = qHead.length;
      while (len <= b) len *= 2;
      const nh = new Int32Array(len).fill(-1);
      nh.set(qHead);
      qHead = nh;
    }
    qNode[n] = i;
    qNext[n] = qHead[b];
    qHead[b] = n++;
    if (b < lo) lo = b;
    if (b > hi) hi = b;
  };

  // Start from the passable tile nearest each goal.
  for (const goal of goals) {
    let gx = Math.min(size - 1, Math.max(0, Math.floor(goal.x)));
    let gy = Math.min(size - 1, Math.max(0, Math.floor(goal.y)));
    if (TERRAIN_SPEED[m.terrain[gy * size + gx]] <= 0) {
      let best = -1;
      let bestD = Infinity;
      for (let r = 1; r < 12 && best < 0; r++)
        for (let y = gy - r; y <= gy + r; y++)
          for (let x = gx - r; x <= gx + r; x++) {
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const i = y * size + x;
            if (TERRAIN_SPEED[m.terrain[i]] <= 0) continue;
            const d = (x - gx) ** 2 + (y - gy) ** 2;
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
      if (best < 0) continue;
      gx = best % size;
      gy = (best - gx) / size;
    }
    const cost = goal.cost ?? 0;
    const r = goal.r ?? 0;
    const R = Math.ceil(r);
    for (let y = gy - R; y <= gy + R; y++)
      for (let x = gx - R; x <= gx + R; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if ((x - gx) ** 2 + (y - gy) ** 2 > r * r) continue;
        const i = y * size + x;
        if (TERRAIN_SPEED[m.terrain[i]] <= 0 || dist[i] <= cost) continue;
        dist[i] = cost;
        push(i, cost);
      }
  }

  const speed = TERRAIN_SPEED;
  const ter = m.terrain;
  for (let bk = lo; bk <= hi; bk++) {
    for (;;) {
      const e = qHead[bk];
      if (e < 0) break;
      qHead[bk] = qNext[e];
      const i = qNode[e];
      if (done[i]) continue;
      done[i] = 1;
      const x = i % size;
      const y = (i - x) / size;
      const di = dist[i];
      for (let k = 0; k < 8; k++) {
        const nx = x + DX[k];
        const ny = y + DY[k];
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (done[j]) continue;
        const sp = speed[ter[j]] * (road ? ROAD_SPEED[road[j]] : 1);
        if (sp <= 0) continue;
        if (k >= 4 && (speed[ter[y * size + nx]] <= 0 || speed[ter[ny * size + x]] <= 0)) continue;
        const nd = di + LEN[k] / sp;
        if (nd < dist[j]) {
          dist[j] = nd;
          push(j, nd);
        }
      }
    }
  }
  return dist;
}
