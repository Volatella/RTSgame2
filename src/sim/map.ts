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
  /** Riches: food (plains), ore (hills, mountain edges), timber (forest). */
  food: number;
  ore: number;
  timber: number;
}

export const KIND_WORDS: Record<RegionKind, string[]> = {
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

  // Provinces: the whole map is cut into many provinces (Voronoi cells of
  // scattered seeds, with wobbly borders), mirrored for fairness. Each one's
  // riches come from its own terrain: food from plains, ore from hills,
  // timber from forest. No province is marked on the map; none has a name
  // until people settle in it.
  const seeds: Point[] = [];
  for (let tries = 0; tries < 4000 && seeds.length < g.provincePairs; tries++) {
    const p = { x: 4 + nextFloat(rng) * (size - 8), y: 4 + nextFloat(rng) * (c - 2) };
    const all = [...seeds, ...seeds.map((q) => mirror(q, size))];
    if (Math.hypot(p.x - mirror(p, size).x, p.y - mirror(p, size).y) < g.provinceMinSpacing) continue;
    if (all.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= g.provinceMinSpacing)) seeds.push(p);
  }
  const centres: Point[] = [];
  for (const p of seeds) centres.push(p, mirror(p, size));
  const region = new Int16Array(N).fill(-1);
  const regions: Region[] = centres.map((p) => ({ name: '', kind: 'farmland' as RegionKind, x: p.x, y: p.y, tiles: 0, tx: p.x, ty: p.y, food: 0, ore: 0, timber: 0 }));
  const wob = makeNoise(rng, size, 9);
  for (let i = 0; i < N; i++) {
    const j = N - 1 - i;
    if (j < i) continue; // set together with its mirror
    const x = i % size;
    const y = (i - x) / size;
    const w = (wob(x, y) - 0.5) * g.provinceWobble;
    let best = -1;
    let bd = Infinity;
    for (let k = 0; k < centres.length; k++) {
      // Each province leans on the noise a different way, so borders wobble.
      const dd = Math.hypot(x + 0.5 - centres[k].x, y + 0.5 - centres[k].y) + w * (((k >> 1) * 7) % 3 - 1);
      if (dd < bd) {
        bd = dd;
        best = k;
      }
    }
    region[i] = best;
    region[j] = best ^ 1; // the mirror image of province 2n is 2n+1
  }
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

  // Riches and size of each province, from its terrain.
  const rich = cfg.provinces;
  for (let i = 0; i < N; i++) {
    const k = region[i];
    const t = terrain[i];
    if (TERRAIN_SPEED[t] <= 0) {
      region[i] = -1;
      continue;
    }
    const r = regions[k];
    r.tiles++;
    if (t === T.PLAINS) r.food += rich.foodPerPlains;
    else if (t === T.MARSH) r.food += rich.foodPerPlains * 0.5;
    else if (t === T.HILLS) r.ore += rich.orePerHills;
    else if (t === T.FOREST) r.timber += rich.timberPerForest;
  }
  for (let i = 0; i < N; i++) if (terrain[i] === T.MOUNTAIN) {
    // Mountains next to a province add ore to it.
    const x = i % size;
    for (const d of [-1, 1, -size, size]) {
      const j = i + d;
      if (j < 0 || j >= N || (d === -1 && x === 0) || (d === 1 && x === size - 1)) continue;
      if (region[j] >= 0) regions[region[j]].ore += rich.orePerMountainEdge;
    }
  }
  for (const r of regions) r.kind = r.food >= r.ore && r.food >= r.timber ? 'farmland' : r.ore >= r.timber ? 'mines' : 'timber';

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

  // Every province centre and the enemy base must be reachable from base 0: carve a road
  // through mountains (and a ford through water) to anything that is not.
  for (let pass = 0; pass < regions.length + 1; pass++) {
    const reach = floodFrom(map, b0);
    const targets = [bases[1], ...regions.filter((r) => r.tiles > 0)];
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
