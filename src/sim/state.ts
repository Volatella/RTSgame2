// The whole simulation state. Plain data plus typed arrays, so it can be
// hashed, saved and run headless.
//
// Soldiers are not objects. Each army is a density layer: `layer[i]` is how
// many of its soldiers stand on tile i (a real number). Moving, fighting and
// capturing all work on tiles, so the cost does not grow with the head count.

import { cfg } from './config';
import { buildField } from './field';
import { generateMap, tileOf, type MapData } from './map';
import { seedRng, type RngState } from './rng';

export type Side = 0 | 1;
export type ShareLevel = 0 | 1 | 2;
export type ArmyMode = 'move' | 'attack';

export interface Army {
  id: number;
  side: Side;
  /** Number shown to the player (1, 2, 3...), per side. */
  label: number;
  /** The garrison holds the capital and takes recruits when no flag wants them. */
  garrison: boolean;
  /** Flag position (tile coordinates). */
  x: number;
  y: number;
  /** Share of new recruits: 0 off, 1 normal, 2 priority. */
  share: ShareLevel;
  /** 'move' walks through enemies; 'attack' stops to fight them. Becomes 'attack' on arrival. */
  mode: ArmyMode;
  layer: Float32Array;
  /** Second buffer for movement (swapped with layer every tick). */
  back: Float32Array;
  /** Distance field to the flag. */
  field: Float32Array;
  /** Soldiers alive (sum of layer), refreshed every tick. */
  count: number;
  /** Soldiers inside the arrival zone, refreshed every tick. */
  arrived: number;
  /** Bounding box of tiles holding soldiers (inclusive). Empty when x0 > x1. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SideState {
  /** True while the computer plays this side. */
  ai: boolean;
  capitalHp: number;
  /** Soldiers per second right now, and the cap on soldiers alive. */
  rate: number;
  cap: number;
  alive: number;
  spawned: number;
  lost: number;
  nextLabel: number;
  /** AI memory: army id -> node index it is sent to (-1 none, -2 capital defence, -3 enemy capital). */
  aiTask: Record<number, number>;
}

export interface Node {
  x: number;
  y: number;
  owner: -1 | Side;
  /** Side currently capturing, and how far along (0..1). */
  capSide: -1 | Side;
  progress: number;
  supplied: boolean;
}

export interface Outcome {
  winner: Side;
  tick: number;
}

export interface SimState {
  seed: number;
  tick: number;
  rng: RngState;
  map: MapData;
  armies: Army[];
  nextArmyId: number;
  sides: [SideState, SideState];
  nodes: Node[];
  /** Territory owner per tile: -1 nobody, 0, 1. */
  owner: Int8Array;
  /** 1 where a side's soldiers are in supply (per side). */
  supplied: [Uint8Array, Uint8Array];
  /** How dug in each side is on each tile (0..1). */
  entrench: [Float32Array, Float32Array];
  /** Soldiers per tile per side, summed over armies. Rebuilt every tick. */
  tot: [Float32Array, Float32Array];
  outcome: Outcome | null;
}

export interface NewGameOptions {
  seed: number;
  /** Which sides the computer plays at the start. */
  ai?: [boolean, boolean];
  size?: number;
}

export function createState(opts: NewGameOptions): SimState {
  const map = generateMap(opts.seed, opts.size);
  const N = map.size * map.size;
  const side = (ai: boolean): SideState => ({
    ai,
    capitalHp: cfg.capital.hp,
    rate: 0,
    cap: 0,
    alive: 0,
    spawned: 0,
    lost: 0,
    nextLabel: 1,
    aiTask: {},
  });
  const ai = opts.ai ?? [true, true];
  const s: SimState = {
    seed: opts.seed,
    tick: 0,
    rng: seedRng(opts.seed),
    map,
    armies: [],
    nextArmyId: 1,
    sides: [side(ai[0]), side(ai[1])],
    nodes: map.nodes.map((p) => ({ x: p.x, y: p.y, owner: -1, capSide: -1, progress: 0, supplied: false })),
    owner: new Int8Array(N).fill(-1),
    supplied: [new Uint8Array(N), new Uint8Array(N)],
    entrench: [new Float32Array(N), new Float32Array(N)],
    tot: [new Float32Array(N), new Float32Array(N)],
    outcome: null,
  };
  for (const sd of [0, 1] as const) {
    const b = map.bases[sd];
    const g = addArmy(s, sd, b.x, b.y, true);
    g.share = 0;
    // Starting garrison, spread on the 5x5 round the capital.
    const per = cfg.spawning.startingGarrison / 25;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) g.layer[tileOf(map, { x: b.x + dx, y: b.y + dy })] += per;
    resetBounds(g);
  }
  return s;
}

export function addArmy(s: SimState, side: Side, x: number, y: number, garrison = false): Army {
  const N = s.map.size * s.map.size;
  const a: Army = {
    id: s.nextArmyId++,
    side,
    label: garrison ? 0 : s.sides[side].nextLabel++,
    garrison,
    x,
    y,
    share: 1,
    mode: 'attack',
    layer: new Float32Array(N),
    back: new Float32Array(N),
    field: buildField(s.map, x, y),
    count: 0,
    arrived: 0,
    x0: 1,
    y0: 1,
    x1: 0,
    y1: 0,
  };
  s.armies.push(a);
  return a;
}

/** Recompute an army's bounding box from scratch. */
export function resetBounds(a: Army): void {
  const size = Math.round(Math.sqrt(a.layer.length));
  let x0 = size;
  let y0 = size;
  let x1 = -1;
  let y1 = -1;
  let count = 0;
  for (let i = 0; i < a.layer.length; i++) {
    const v = a.layer[i];
    if (v <= 0) continue;
    count += v;
    const x = i % size;
    const y = (i - x) / size;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  a.x0 = x0;
  a.y0 = y0;
  a.x1 = x1;
  a.y1 = y1;
  a.count = count;
}

export function garrisonOf(s: SimState, side: Side): Army {
  return s.armies.find((a) => a.side === side && a.garrison)!;
}
