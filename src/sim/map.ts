// Map generation. A map is a square tile grid with one terrain kind per tile,
// two bases and a set of resource regions. Maps are point-symmetric (turning the
// map 180 degrees swaps the two sides), so both sides always get the same land.

import { cfg, T, TERRAIN_SPEED } from './config';
import { nextFloat, seedRng, type RngState } from './rng';

export interface Point {
  x: number;
  y: number;
}

export interface MapData {
  size: number;
  /** Terrain kind per tile (index y * size + x). */
  terrain: Uint8Array;
  /** 0..1 height per tile, for shading only. */
  height: Float32Array;
  /** Capital positions (tile centres), side 0 then side 1. */
  bases: [Point, Point];
  /** Resource regions. Region 2k and 2k+1 are mirror images. */
  regions: Region[];
  /** Region index per tile, -1 outside every region. */
  region: Int16Array;
}

export type RegionKind = 'farmland' | 'mines' | 'timber';
export const REGION_KINDS: RegionKind[] = ['farmland', 'mines', 'timber'];

export interface Region {
  name: string;
  kind: RegionKind;
  /** Centre (tile coordinates), for labels. */
  x: number;
  y: number;
  /** Number of tiles in the region. */
  tiles: number;
  /** A tile of the region near its centre: where armies are sent to hold it. */
  tx: number;
  ty: number;
}

const PLACE = ['Ash', 'Mill', 'Bram', 'Thorn', 'Elder', 'Crow', 'Stone', 'Wyn', 'Fen', 'Oak', 'Hollow', 'Red', 'Grey', 'Kings', 'Marl', 'Dun'];
const KIND_WORDS: Record<RegionKind, string[]> = {
  farmland: ['fields', 'meadows', 'acres', 'vale'],
  mines: ['mines', 'delvings', 'quarry', 'pits'],
  timber: ['woods', 'timberland', 'weald', 'groves'],
};

export function passable(m: MapData, i: number): boolean {
  return TERRAIN_SPEED[m.terrain[i]] > 0;
}

/** Smooth random noise on a lattice, bilinear with a smoothstep. */
function makeNoise(rng: RngState, size: number, scale: number): (x: number, y: number) => number {
  const n = Math.ceil(size / scale) + 2;
  const lattice = new Float32Array(n * n);
  for (let i = 0; i < lattice.length; i++) lattice[i] = nextFloat(rng);
  return (x, y) => {
    const fx = x / scale;
    const fy = y / scale;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    let tx = fx - x0;
    let ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const a = lattice[y0 * n + x0];
    const b = lattice[y0 * n + x0 + 1];
    const c = lattice[(y0 + 1) * n + x0];
    const d = lattice[(y0 + 1) * n + x0 + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

function fbm(rng: RngState, size: number, scale: number): (x: number, y: number) => number {
  const o = [makeNoise(rng, size, scale), makeNoise(rng, size, scale / 2), makeNoise(rng, size, scale / 4)];
  return (x, y) => (o[0](x, y) * 0.57 + o[1](x, y) * 0.29 + o[2](x, y) * 0.14);
}

export function generateMap(seed: number, size = cfg.sim.mapSize): MapData {
  const g = cfg.mapgen;
  const rng = seedRng(seed * 7919 + 13);
  const N = size * size;
  const terrain = new Uint8Array(N);
  const height = new Float32Array(N);
  const hNoise = fbm(rng, size, g.noiseScale);
  const fNoise = fbm(rng, size, g.noiseScale * 0.7);
  const mNoise = fbm(rng, size, g.noiseScale * 0.8);

  // Each noise is averaged with itself turned a half turn, so the land is
  // symmetric with no seam. Averaging two noises flattens them, so stretch
  // the result to bring the contrast back.
  const sym = (f: (x: number, y: number) => number, x: number, y: number) =>
    (f(x + 0.5, y + 0.5) + f(size - x - 0.5, size - y - 0.5)) * 0.5;
  const stretch = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * 2.7 + 0.5));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const h = stretch(sym(hNoise, x, y));
      height[i] = h;
      let t: number = T.PLAINS;
      if (h > g.mountainAbove) t = T.MOUNTAIN;
      else if (h > g.hillsAbove) t = T.HILLS;
      else if (stretch(sym(fNoise, x, y)) > g.forestAbove) t = T.FOREST;
      else if (h < 0.4 && stretch(sym(mNoise, x, y)) > g.marshAbove) t = T.MARSH;
      terrain[i] = t;
    }
  }

  // A river down the middle. The wiggle is an odd function around the map
  // centre, so the river is symmetric under a half turn.
  const c = (size - 1) / 2;
  const p1 = 0.6 + nextFloat(rng) * 0.6;
  const p2 = 1.7 + nextFloat(rng) * 0.8;
  const riverX = (y: number) =>
    c + g.riverAmplitude * (Math.sin((p1 * Math.PI * (y - c)) / size) + 0.4 * Math.sin((p2 * 2 * Math.PI * (y - c)) / size));
  const fordYs: number[] = [];
  for (const f of g.fordsAt) {
    fordYs.push(c + f * size);
    if (f !== 0) fordYs.push(c - f * size);
  }
  for (let y = 0; y < size; y++) {
    const rx = riverX(y);
    const ford = fordYs.some((fy) => Math.abs(y - fy) <= g.fordHalfLength);
    for (let x = Math.floor(rx - g.riverHalfWidth - 1); x <= Math.ceil(rx + g.riverHalfWidth + 1); x++) {
      if (x < 0 || x >= size) continue;
      if (Math.abs(x - rx) <= g.riverHalfWidth) {
        terrain[y * size + x] = ford ? T.FORD : T.WATER;
        height[y * size + x] = Math.min(height[y * size + x], 0.2);
      }
    }
  }

  // Bases sit on the left and right, halfway down.
  const inset = Math.round(size * g.baseInsetFraction);
  const b0 = { x: inset + 0.5, y: Math.floor(size / 2) + 0.5 };
  const bases: [Point, Point] = [b0, mirror(b0, size)];

  // Regions: one safe region near each base, the rest scattered in side 0's
  // half, then mirrored. Kinds take turns so every map has all three.
  const centres: Point[] = [];
  centres.push({ x: b0.x + 15, y: b0.y + (nextFloat(rng) < 0.5 ? -13 : 13) });
  for (let tries = 0; tries < 2000 && centres.length < g.regionPairs; tries++) {
    const p = { x: Math.floor(10 + nextFloat(rng) * (c - 24)) + 0.5, y: Math.floor(12 + nextFloat(rng) * (size - 24)) + 0.5 };
    const all = [...centres, ...centres.map((q) => mirror(q, size)), b0, bases[1]];
    if (all.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= g.regionMinSpacing)) centres.push(p);
  }
  const region = new Int16Array(N).fill(-1);
  const regions: Region[] = [];
  const edge = makeNoise(rng, size, 6);
  const used = new Set<string>();
  const nameFor = (kind: RegionKind) => {
    let name = '';
    for (let t = 0; t < 30 && (!name || used.has(name)); t++) {
      const w = KIND_WORDS[kind];
      const place = PLACE[Math.floor(nextFloat(rng) * PLACE.length)] + ['ford', 'wick', 'by', 'ton', 'dale', 'mere'][Math.floor(nextFloat(rng) * 6)];
      name = `${place} ${w[Math.floor(nextFloat(rng) * w.length)]}`;
    }
    used.add(name);
    return name[0].toUpperCase() + name.slice(1);
  };
  centres.forEach((p, k) => {
    const kind = REGION_KINDS[k % REGION_KINDS.length];
    const q = mirror(p, size);
    const r = g.regionRadius * (0.8 + nextFloat(rng) * 0.5);
    const a = regions.length;
    regions.push({ name: nameFor(kind), kind, x: p.x, y: p.y, tiles: 0, tx: p.x, ty: p.y }, { name: nameFor(kind), kind, x: q.x, y: q.y, tiles: 0, tx: q.x, ty: q.y });
    for (let y = Math.floor(p.y - r - 3); y <= Math.ceil(p.y + r + 3); y++)
      for (let x = Math.floor(p.x - r - 3); x <= Math.ceil(p.x + r + 3); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const i = y * size + x;
        const j = N - 1 - i;
        if (region[i] >= 0 || region[j] >= 0) continue;
        const dd = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) / r;
        if (dd > 0.75 + edge(x, y) * 0.5) continue;
        const t = terrain[i];
        if (t === T.WATER || t === T.FORD) continue;
        // Shape the land to suit the region.
        let nt: number = t;
        if (kind === 'farmland') nt = t === T.MOUNTAIN ? T.HILLS : T.PLAINS;
        else if (kind === 'timber') nt = t === T.MOUNTAIN ? T.HILLS : T.FOREST;
        else if (kind === 'mines') nt = t === T.MOUNTAIN ? T.MOUNTAIN : dd < 0.45 ? T.PLAINS : T.HILLS;
        terrain[i] = nt;
        terrain[j] = nt;
        if (nt === T.MOUNTAIN) continue;
        region[i] = a;
        region[j] = a + 1;
        regions[a].tiles++;
        regions[a + 1].tiles++;
      }
  });

  // Clear the ground round the capitals (both, mirrored).
  const clear = (p: Point, r: number) => {
    for (let y = Math.floor(p.y - r); y <= Math.ceil(p.y + r); y++)
      for (let x = Math.floor(p.x - r); x <= Math.ceil(p.x + r); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) <= r) {
          terrain[y * size + x] = T.PLAINS;
          terrain[N - 1 - (y * size + x)] = T.PLAINS;
        }
      }
  };
  clear(b0, g.baseClearRadius);

  // Each region's target tile: its passable tile nearest the centre.
  regions.forEach((r, k) => {
    let best = Infinity;
    for (let y = Math.floor(r.y - 16); y <= r.y + 16; y++)
      for (let x = Math.floor(r.x - 16); x <= r.x + 16; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size || region[y * size + x] !== k) continue;
        const d = Math.hypot(x + 0.5 - r.x, y + 0.5 - r.y);
        if (d < best) {
          best = d;
          r.tx = x + 0.5;
          r.ty = y + 0.5;
        }
      }
  });
  const map: MapData = { size, terrain, height, bases, regions, region };

  // Every region centre and the enemy base must be reachable from base 0: carve a road
  // through mountains (and a ford through water) to anything that is not.
  for (let pass = 0; pass < regions.length + 1; pass++) {
    const reach = floodFrom(map, b0);
    const targets = [bases[1], ...regions];
    const cut = targets.find((p) => !reach[tileOf(map, p)]);
    if (!cut) break;
    carve(map, b0, cut);
    carve(map, bases[1], mirror(cut, size));
  }
  return map;
}

export function mirror(p: Point, size: number): Point {
  return { x: size - p.x, y: size - p.y };
}

export function tileOf(m: MapData, p: Point): number {
  const x = Math.min(m.size - 1, Math.max(0, Math.floor(p.x)));
  const y = Math.min(m.size - 1, Math.max(0, Math.floor(p.y)));
  return y * m.size + x;
}

function floodFrom(m: MapData, p: Point): Uint8Array {
  const seen = new Uint8Array(m.terrain.length);
  const start = tileOf(m, p);
  const queue = new Int32Array(m.terrain.length);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = queue[head++];
    const x = i % m.size;
    const y = (i - x) / m.size;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.size || ny >= m.size) continue;
      const j = ny * m.size + nx;
      if (seen[j] || !passable(m, j)) continue;
      seen[j] = 1;
      queue[tail++] = j;
    }
  }
  return seen;
}

function carve(m: MapData, a: Point, b: Point): void {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
  for (let k = 0; k <= steps; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps;
    const y = a.y + ((b.y - a.y) * k) / steps;
    for (const [dx, dy] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
      const i = tileOf(m, { x: x + dx, y: y + dy });
      if (m.terrain[i] === T.MOUNTAIN) m.terrain[i] = T.HILLS;
      else if (m.terrain[i] === T.WATER) m.terrain[i] = T.FORD;
    }
  }
}
