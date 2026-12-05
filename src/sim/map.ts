// Map generation. A map is a square tile grid with one terrain kind per tile:
// a round island with three start spots and many provinces. The land has
// three-way symmetry (turning it a third round the middle moves each kingdom
// to the next one's place), so every kingdom gets the same land.

import { cfg, T, TERRAIN_SPEED } from './config';
import { nextFloat, seedRng, type RngState } from './rng';

export interface Point {
  x: number;
  y: number;
}

export interface MapData {
  size: number;
  /** The landscape: its id and name (see mapKinds in game.json). */
  kind: string;
  kindName: string;
  /** Terrain kind per tile (index y * size + x). */
  terrain: Uint8Array;
  /** 0..1 height per tile, for shading only. */
  height: Float32Array;
  /** Start spots, later the capitals (tile centres), one per side. */
  bases: Point[];
  /** Provinces. Provinces 3k, 3k+1 and 3k+2 are the same province turned a third round. */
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

export type MapKind = (typeof cfg.mapKinds)[number];

/** The landscape a seed makes, or the one asked for by id. */
export function mapKindOf(seed: number, id?: string | null): MapKind {
  const kinds = cfg.mapKinds;
  const asked = id ? kinds.find((k) => k.id === id) : undefined;
  if (asked) return asked;
  return kinds[Math.floor(nextFloat(seedRng(seed * 31 + 7)) * kinds.length) % kinds.length];
}

export function generateMap(seed: number, size = cfg.sim.mapSize, kindId?: string | null): MapData {
  const kind = mapKindOf(seed, kindId);
  const rng = seedRng(seed * 7919 + 13);
  // The landscape's numbers over the defaults; each seed's grain a little coarser or finer.
  const g = { ...cfg.mapgen, ...(kind as Partial<typeof cfg.mapgen>) };
  g.noiseScale *= 1 + (nextFloat(rng) * 2 - 1) * g.scaleJitter;
  const N = size * size;
  const terrain = new Uint8Array(N);
  const height = new Float32Array(N);
  const hNoise = fbm(rng, size, g.noiseScale);
  const fNoise = fbm(rng, size, g.noiseScale * 0.7);
  const mNoise = fbm(rng, size, g.noiseScale * 0.8);

  // Three-way symmetry: each noise is averaged over the three turns of a
  // third round the middle, so each kingdom sees the same land with no seam.
  // Averaging flattens the noise, so the result is stretched back.
  const c = (size - 1) / 2;
  const R = c * g.islandRadius;
  const TURN = (2 * Math.PI) / 3;
  const COS = [1, Math.cos(TURN), Math.cos(2 * TURN)];
  const SIN = [0, Math.sin(TURN), Math.sin(2 * TURN)];
  const turn = (p: Point, k: number): Point => ({ x: c + (p.x - c) * COS[k] - (p.y - c) * SIN[k], y: c + (p.x - c) * SIN[k] + (p.y - c) * COS[k] });
  const sym = (f: (x: number, y: number) => number, x: number, y: number) => {
    let v = 0;
    for (let k = 0; k < 3; k++) {
      const q = turn({ x, y }, k);
      v += f(Math.min(size - 1, Math.max(0, q.x)), Math.min(size - 1, Math.max(0, q.y)));
    }
    // Mostly the same round each start, but not quite: each corner of the island has its own character.
    const raw = f(Math.min(size - 1, Math.max(0, x)), Math.min(size - 1, Math.max(0, y)));
    return (v / 3) * (1 - g.asymmetry) + raw * g.asymmetry;
  };
  const stretch = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * g.contrast + 0.5));
  const coast = fbm(rng, size, g.noiseScale * g.coastScale);
  const lNoise = fbm(rng, size, g.noiseScale * 0.9);
  // First the sea and lakes, and each land tile's height and forest noise.
  const fv = new Float32Array(N);
  const hv = new Float32Array(N);
  const land: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const r = Math.hypot(x - c, y - c);
      // The sea round the island (its coast wanders in and out), and lakes.
      if (r > R * (1 - g.coastWobble + g.coastWobble * stretch(sym(coast, x, y)))) {
        terrain[i] = T.WATER;
        height[i] = 0.1;
        continue;
      }
      hv[i] = sym(hNoise, x, y);
      height[i] = stretch(hv[i]);
      fv[i] = sym(fNoise, x, y);
      land.push(i);
    }
  }
  // Lakes: the lakeShare of the land in the lake ring where the lake noise is highest.
  if (g.lakeShare > 0) {
    const ring = land.filter((i) => {
      const r = Math.hypot((i % size) - c, Math.floor(i / size) - c);
      return r > R * g.lakeInner && r < R * g.lakeOuter;
    });
    const lv = new Map<number, number>(ring.map((i) => [i, sym(lNoise, i % size, Math.floor(i / size))]));
    const sorted = [...lv.values()].sort((p, q) => p - q);
    const lakeAt = sorted[Math.max(0, Math.floor(sorted.length * (1 - g.lakeShare)))];
    for (const [i, v] of lv)
      if (v >= lakeAt) {
        terrain[i] = T.WATER;
        height[i] = 0.1;
      }
    for (let k = land.length - 1; k >= 0; k--) if (terrain[land[k]] === T.WATER) land.splice(k, 1);
  }
  // Then the land by shares, so a landscape looks the same whatever the seed:
  // the highest mountainShare of it is mountain, the next hillsShare hills;
  // of the rest, forestShare (by the forest noise) is forest; low wet ground is marsh.
  const at = (vals: number[], share: number) => (share <= 0 ? Infinity : vals[Math.max(0, Math.min(vals.length - 1, Math.floor(vals.length * (1 - share))))]);
  const hs = land.map((i) => hv[i]).sort((p, q) => p - q);
  const mountainAt = at(hs, g.mountainShare);
  const hillsAt = at(hs, g.mountainShare + g.hillsShare);
  const low = land.filter((i) => hv[i] < hillsAt);
  const fs = low.map((i) => fv[i]).sort((p, q) => p - q);
  const forestAt = at(fs, g.forestShare);
  for (const i of land) {
    const x = i % size;
    const y = (i - x) / size;
    const h = hv[i];
    let t: number = T.PLAINS;
    if (h >= mountainAt) t = T.MOUNTAIN;
    else if (h >= hillsAt) t = T.HILLS;
    else if (fv[i] >= forestAt) t = T.FOREST;
    else if (height[i] < 0.4 && stretch(sym(mNoise, x, y)) > g.marshAbove) t = T.MARSH;
    terrain[i] = t;
  }

  // Islets off the coast sink: only land joined to the main island (the one round the middle) stays.
  {
    const keep = new Uint8Array(N);
    const q = new Int32Array(N);
    let head = 0;
    let tail = 0;
    let start = -1;
    let best = Infinity;
    for (let i = 0; i < N; i++)
      if (terrain[i] !== T.WATER) {
        const d = Math.hypot((i % size) - c, Math.floor(i / size) - c);
        if (d < best) {
          best = d;
          start = i;
        }
      }
    if (start >= 0) {
      q[tail++] = start;
      keep[start] = 1;
      while (head < tail) {
        const i = q[head++];
        const x = i % size;
        for (const dd of [-1, 1, -size, size]) {
          const j = i + dd;
          if (j < 0 || j >= N || (dd === -1 && x === 0) || (dd === 1 && x === size - 1)) continue;
          if (keep[j] || terrain[j] === T.WATER) continue;
          keep[j] = 1;
          q[tail++] = j;
        }
      }
      for (let i = 0; i < N; i++)
        if (!keep[i] && terrain[i] !== T.WATER) {
          terrain[i] = T.WATER;
          height[i] = 0.1;
        }
    }
  }

  // Start spots 120 degrees apart (side 0 at the bottom); three rivers run
  // out from near the middle between them, each the same shape.
  const bases: Point[] = [0, 1, 2].map((k) => {
    const a = Math.PI / 2 + k * TURN;
    return { x: Math.floor(c + Math.cos(a) * R * g.baseRadius) + 0.5, y: Math.floor(c + Math.sin(a) * R * g.baseRadius) + 0.5 };
  });
  const ph = nextFloat(rng) * Math.PI * 2;
  const fr = 0.05 + nextFloat(rng) * 0.04;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (terrain[i] === T.WATER) continue;
      const r = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (r < g.riverStart) continue;
      const th = Math.atan2(y + 0.5 - c, x + 0.5 - c);
      for (let k = 0; k < 3; k++) {
        const phi = Math.PI / 2 + TURN / 2 + k * TURN;
        const along = Math.cos(th - phi);
        if (along <= 0) continue;
        const side = r * Math.sin(th - phi) - g.riverAmplitude * Math.sin(r * fr + ph) * Math.min(1, (r - g.riverStart) / 20);
        if (Math.abs(side) > g.riverHalfWidth) continue;
        const ford = g.fordsAt.some((f) => Math.abs(r - f * R) <= g.fordHalfLength);
        terrain[i] = ford ? T.FORD : T.RIVER;
        height[i] = Math.min(height[i], 0.2);
      }
    }

  // Provinces: the whole island is cut into many provinces (Voronoi cells of
  // scattered seeds, with wobbly borders), in threes turned round the middle
  // for fairness. Each one's riches come from its own terrain: food from
  // plains, ore from hills, timber from forest. No province is marked on the
  // map; none has a name until people settle in it.
  const seeds: Point[] = [];
  for (let tries = 0; tries < 6000 && seeds.length < g.provinceTriples; tries++) {
    const rr = Math.sqrt(nextFloat(rng)) * R * 0.95;
    const a = Math.PI / 2 + (nextFloat(rng) - 0.5) * TURN;
    const p = { x: c + Math.cos(a) * rr, y: c + Math.sin(a) * rr };
    const all = seeds.flatMap((q) => [q, turn(q, 1), turn(q, 2)]);
    if (Math.hypot(p.x - turn(p, 1).x, p.y - turn(p, 1).y) < g.provinceMinSpacing) continue;
    if (all.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= g.provinceMinSpacing)) seeds.push(p);
  }
  const centres: Point[] = seeds.flatMap((p) => [p, turn(p, 1), turn(p, 2)]);
  const region = new Int16Array(N).fill(-1);
  const regions: Region[] = centres.map((p) => ({ name: '', kind: 'farmland' as RegionKind, x: p.x, y: p.y, tiles: 0, tx: p.x, ty: p.y, food: 0, ore: 0, timber: 0 }));
  const wob = makeNoise(rng, size, 9);
  for (let i = 0; i < N; i++) {
    if (terrain[i] === T.WATER && Math.hypot((i % size) - c, Math.floor(i / size) - c) > R * 0.85) continue;
    const x = i % size;
    const y = (i - x) / size;
    const w = (sym(wob, x, y) - 0.5) * 1.6 * g.provinceWobble;
    let best = -1;
    let bd = Infinity;
    for (let k = 0; k < centres.length; k++) {
      // Each province leans on the noise a different way, so borders wobble.
      const dd = Math.hypot(x + 0.5 - centres[k].x, y + 0.5 - centres[k].y) + w * ((Math.floor(k / 3) * 7) % 3 - 1);
      if (dd < bd) {
        bd = dd;
        best = k;
      }
    }
    region[i] = best;
  }
  // Clear the ground round each start spot.
  for (const p of bases) {
    const r = g.baseClearRadius;
    for (let y = Math.floor(p.y - r); y <= Math.ceil(p.y + r); y++)
      for (let x = Math.floor(p.x - r); x <= Math.ceil(p.x + r); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) <= r) terrain[y * size + x] = T.PLAINS;
      }
  }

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
  const map: MapData = { size, terrain, height, bases, regions, region, kind: kind.id, kindName: kind.name };

  // Every province centre and every start spot must be reachable from the
  // first: carve a pass through mountains (and a ford through water) to
  // anything that is not, from the nearest start spot.
  for (let pass = 0; pass < regions.length + 3; pass++) {
    const reach = floodFrom(map, bases[0]);
    const targets = [...bases, ...regions.filter((r) => r.tiles > 0).map((r) => ({ x: r.tx, y: r.ty }))];
    const cut = targets.find((p) => !reach[tileOf(map, p)]);
    if (!cut) break;
    const from = bases.reduce((p, q) => (Math.hypot(p.x - cut.x, p.y - cut.y) < Math.hypot(q.x - cut.x, q.y - cut.y) ? p : q));
    carve(map, from === cut ? bases[0] : from, cut);
  }
  return map;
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
