// The whole simulation state. Plain data plus typed arrays, so it can be
// hashed, saved and run headless.
//
// Soldiers are not objects. Each army has one density layer per unit type:
// `layers[k][i]` is how many of its soldiers of type k stand on tile i (a real
// number). Moving, fighting and capturing all work on tiles, so the cost does
// not grow with the head count.

import type { Depot } from './depots';
import type { Ruler } from './rulers';
import { cfg, K, KIND } from './config';
import { buildField } from './field';
import { generateMap, tileOf, type MapData } from './map';
import { seedRng, type RngState } from './rng';
import type { Chronicle } from './chronicle';
import type { Champion } from './champions';

export type Side = 0 | 1 | 2;
/** Every kingdom, in order. */
export const SIDES: readonly Side[] = [0, 1, 2];
export const NSIDES = 3;
/** The kingdoms' names, by side (red, blue, purple). */
export const KINGDOM_NAMES = ['Redmarch', 'Bluevale', 'Duskmoor'];
export type ShareLevel = 0 | 1 | 2;
export type ArmyMode = 'move' | 'attack';

export type GoalKind = 'attack' | 'hold';
/** A goal marker the player (or the AI) puts on the map for its generals. */
export interface Goal {
  id: number;
  kind: GoalKind;
  x: number;
  y: number;
}

export type StructureKind = 'fort' | 'town' | 'tower';
export interface Structure {
  id: number;
  side: Side;
  kind: StructureKind;
  x: number;
  y: number;
  /** 0..1; works from 1. */
  progress: number;
  hp: number;
  /** Placed by an order (the generals send builders), not started by an army on its own. */
  ordered: boolean;
  /** Towns: risen against their kingdom; a free town that pays no one, until someone takes it. */
  rebel: boolean;
  /** A free town held by bandits (with rebel set). */
  bandits: boolean;
  /** 1..3: palisade, stone, citadel (forts); village, town, city (towns). */
  level: number;
  /** Forts: work put into the next upgrade. */
  work: number;
  /** Towns: people living there. */
  people: number;
  /** Seconds since it was finished. */
  age: number;
  /** A place name, given once people have lived there a while ('' until then). */
  name: string;
  /** Seconds it has been of no use; abandoned when this grows long. */
  idle?: number;
  /** Towns: people under arms defending it now, and hostiles near it (refreshed each second). */
  militia?: number;
  /** Towns: buildings done (bit per cfg.townBuildings.list entry) and work toward the next. */
  built?: number;
  craft?: number;
  threat?: number;
  /** Tick the town last called its people to arms. */
  alarm?: number;
  /** Towns and forts: the siege it is under, if any. */
  siege?: Siege | null;
}

/** A siege of a town, fort or capital (see siege.ts). */
export interface Siege {
  /** The besieging side. */
  by: Side;
  /** Seconds it has lasted. */
  time: number;
  /** Siege engines built (fractional while building). */
  engines: number;
  /** Food left inside, 0..1. */
  food: number;
  /** Besiegers and defenders round it at the last count. */
  besiegers: number;
  defenders: number;
  /** Ringed round or out of supply: eating its stores. */
  cut: boolean;
  breached: boolean;
  starving: boolean;
  /** A relief army has been sent. */
  relief: boolean;
}

export type WildKind = 'bandit' | 'undead' | 'monster';

/**
 * A band of the wild: a third force that belongs to no kingdom and fights
 * anyone next to it. One density layer (no unit types), its own camp.
 */
export interface WildBand {
  id: number;
  kind: WildKind;
  layer: Float32Array;
  /** Bounding box of its tiles (x0 > x1 when empty). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  count: number;
  /** Its camp (bandits), barrow (undead) or den (monsters). */
  homeX: number;
  homeY: number;
  /** Where it is going, and the field that leads there. */
  x: number;
  y: number;
  field: Float32Array;
  /** Deserters remember their kingdom (-1: none). */
  from: number;
  /** Beasts: which breed (index into wild.beasts.breeds), else -1. */
  breed: number;
  doing: string;
  /** Structure id it is raiding (-1 none), and for how long unopposed (ticks). */
  raid: number;
  raidTicks: number;
}

/** Something worth telling the player. Rebuilt every tick; not part of the state hash. */
export interface GameEvent {
  side: Side;
  text: string;
  x: number;
  y: number;
}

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
  /** One density layer per unit type (see cfg.kinds.list). */
  layers: Float32Array[];
  /** Recruit recipe: relative weight of each unit type among new recruits. */
  mix: number[];
  /** Distance field to the flag. */
  field: Float32Array;
  /** Soldiers alive, in total and per unit type; refreshed every tick. */
  count: number;
  counts: number[];
  /** Soldiers inside the arrival zone, refreshed every tick. */
  arrived: number;
  /** Its most crowded tile (-1 none), refreshed every tick: where reinforcements join it. */
  hub: number;
  /** Sent by the player: the generals leave it alone until a while after it arrives. */
  manual: boolean;
  /** Ticks since a hand-led army arrived; ticks an army has held its spot (for building forts). */
  manualTicks: number;
  holdTicks: number;
  /** What the army is doing, in words, for the player. */
  doing: string;
  /** A band of workers (civilians): builds, does not fight. */
  civilian: boolean;
  /** Wardens: a small, quick band that hunts bandits and the dead so the field armies can stay at the fronts. */
  warden: boolean;
  /** Paving a road between two places (structure ids, 0 = the capital): it leaves much more traffic behind. */
  paving: boolean;
  workA: number;
  workB: number;
  /** The riders: a crowd of a side's cavalry with jobs of its own (raids, flanks). */
  riders: boolean;
  /** The Guard: the kingdom's veterans, sent together to the hardest fight (veterans.ts). */
  elite?: boolean;
  /** A raid party (raidparty.ts): the id of the enemy town it rides for; it marches as a block, then rides home and rejoins the riders. */
  raid?: number;
  /** A raid party: the tick it reached its town (-1 before), and whether it is riding home. */
  raidAt?: number;
  raidHome?: boolean;
  /** A raid party: people it is carrying off (they join the capital when it gets home). */
  captives?: number;
  /** A raid party: how many times it has turned to another town after finding its own too well guarded. */
  raidTries?: number;
  /** A crowd (Phase 10): the need-cost of the patch each tile is in (UNREACHABLE outside every patch); null for others. */
  zone: Float32Array | null;
  /** Bounding box of tiles holding soldiers (inclusive). Empty when x0 > x1. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Ruin {
  x: number;
  y: number;
  kind: StructureKind;
  level: number;
  /** Seconds since it fell (or was left). */
  age: number;
  /** Left by its people rather than destroyed: the undead may rise here. */
  abandoned: boolean;
}

export interface SideState {
  /** True while the computer plays this side. */
  ai: boolean;
  capitalHp: number;
  /** False while the side is still a camp of settlers; the first finished town becomes the capital. */
  founded: boolean;
  /** Raiding: the band out raiding (-1 none), when the last raid set out, when it arrived (-1 not yet). */
  raidBand: number;
  raidSince: number;
  /** When we last told the player reserves rushed to a breaking line (tick). */
  plugSince: number;
  /** When we last told of a breakthrough (tick). */
  breakSince?: number;
  /** How many of the wounded on the road are veterans (they heal back as veterans). */
  woundedVets?: number;
  /** Where the Guard was last sent (it keeps to it, see ai.ts). */
  guardAt?: { x: number; y: number };
  /** The chronicle has told of this kingdom's first veterans. */
  veterans?: boolean;
  raidArrived: number;
  /** How far behind the average in land (0 = level or ahead, 1 = none): recruits and holds its land better. */
  underdog: number;
  /** Difficulty: scales this kingdom's recruiting and its soldier cap (1 or missing: normal). */
  strength?: number;
  /** Open land its civilians are going to settle (kept until tick `until`). */
  settle: { x: number; y: number; until: number }[];
  /** When the generals last started a watchtower. */
  towerSince: number;
  /** What needs people now (soldiers and civilians), for the player to see. */
  needs: import('./ai').Need[];
  /** The siege of the capital, if any. */
  capSiege: Siege | null;
  /** People living at the capital (it was a town once); the court moves to a town much bigger than this. */
  courtPeople: number;
  /** The capital's name (the town it was). */
  courtName: string;
  /** Recruit points per second right now, and the cap on soldiers alive. */
  rate: number;
  cap: number;
  /** Tiles of territory joined to the capital. */
  land: number;
  /** Finished towns joined to the capital, the recruits and cap they bring, and people in all towns. */
  towns: number;
  townRate: number;
  townCap: number;
  people: number;
  /** Digging-in speed factor (timber). */
  digIn: number;
  /** Soldiers alive (not counting workers), and workers alive. */
  alive: number;
  workers: number;
  /** Wounded on their way to be healed, and all healed so far. */
  wounded: number;
  healed: number;
  /** People on the road from a fallen town (missing in old saves). */
  fleeing?: number;
  /** The King or Queen, once the kingdom is founded, and those before. */
  ruler?: Ruler;
  pastRulers?: Ruler[];
  spawned: number;
  lost: number;
  nextLabel: number;
  /** AI memory: army id -> what it is doing (see ai.ts). */
  aiTask: Record<number, number>;
  /** Goal markers for this side's generals. */
  goals: Goal[];
  /** Seconds of fighting remembered per 16 × 16-tile cell (fades); forts go up behind long fights. */
  frontHeat: number[];
  /** Out of the game: no capital, no town left. */
  fallen: boolean;
  /** Recruit points per second by source: base, land, regions, towns. */
  income: [number, number, number, number];
}

export interface RegionState {
  /** Share of the region's tiles each side holds, joined to its capital (0..1). */
  held: number[];
  /** Share of the region's tiles each side claims (de jure) but another side holds. */
  lost: number[];
}

export interface Alliance {
  /** The two allies, and the kingdom they stand against. */
  allies: [Side, Side];
  against: Side;
  /** Tick it was made. */
  since: number;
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
  sides: SideState[];
  regions: RegionState[];
  /** war[a][b]: kingdoms a and b are at war (not allied). Never true for a === b. */
  war: boolean[][];
  /** The alliance of the two weaker kingdoms against a much stronger one, while it lasts. */
  alliance: Alliance | null;
  /** Soldiers per tile of every kingdom each side is at war with. Rebuilt every tick. */
  foe: Float32Array[];
  /** Territory owner per tile: -1 nobody, else the side. */
  owner: Int8Array;
  /** De jure claims per side per tile (0..1): grows while held, fades slowly once lost. */
  claim: Float32Array[];
  /** 1 where a side's soldiers are in supply (per side). */
  supplied: Uint8Array[];
  /** How dug in each side is on each tile (0..1). */
  entrench: Float32Array[];
  /** Soldiers per tile per side, summed over armies and types. Rebuilt every tick. */
  tot: Float32Array[];
  /** Soldiers per tile per side per unit type. Rebuilt every tick. */
  totK: Float32Array[][];
  /** Morale of each side's soldiers on each tile (0..1); moves with them. */
  morale: Float32Array[];
  /** 1 where a side's soldiers are routing (running home, not fighting). */
  broken: Uint8Array[];
  /** Wounded per tile per side: out of the fight, walking to be healed. */
  wounded: Float32Array[];
  /** Distance to each side's nearest place of healing (capital, towns). Rebuilt every few seconds. */
  healField: Float32Array[];
  /** Distance field to each side's capital (where routers run). Derived from the map. */
  home: Float32Array[];
  /** Soldier-steps through each tile (fades slowly); busy tiles become roads. */
  traffic: Float32Array;
  /** 0 none, 1 track, 2 road. Faster marching. */
  road: Uint8Array;
  /** Farmland round towns: -1 none, else the side farming it. */
  farm: Int8Array;
  /** Ticks each side's soldiers on a tile have been in contact (for cavalry charges). */
  contact: Uint16Array[];
  structures: Structure[];
  nextId: number;
  /** Bandits (and later undead and monsters): the wild, a third force. */
  wilds: WildBand[];
  /** What is left where a structure was destroyed; building there again starts part done. Fades with age. */
  ruins: Ruin[];
  /** Civilian traffic per tile and side (worker-seconds, fading): where enough gathers, a hamlet forms. */
  footfall: Float32Array[];
  /** Wild fighters per tile, all bands together. Rebuilt every tick. */
  wildTot: Float32Array;
  /** Blight per tile: war's corruption of the land (see blight.ts). */
  blight: Float32Array;
  /** Option: big towns may rebel. */
  rebellion: boolean;
  /** Distance fields by target tile, shared by armies going to the same place. Derived, not hashed. */
  fields: Map<number, { field: Float32Array; tick: number }>;
  events: GameEvent[];
  /** Tick the last bridge burnt and was told of (missing in old saves). */
  bridgeBurnt?: number;
  /** Waystations along the roads (missing in old saves), and where some burnt lately (for the view's smoke). */
  depots?: Depot[];
  /** Refugees on the road per kingdom (made when the first town falls). */
  refugees?: Float32Array[];
  depotsBurnt?: { x: number; y: number; tick: number }[];
  /** Tiles whose terrain changed (forest cleared), for the view to repaint; the view empties it. */
  cleared: number[];
  /** Places that just fell (morale shocks), for the view to draw; the view empties it. */
  shocks: { x: number; y: number; winner: Side; loser: Side }[];
  /** The record of the match: big moments and charts (see chronicle.ts). Not hashed. */
  chronicle: Chronicle;
  /** Named heroes (single markers, see champions.ts). */
  champions: Champion[];
  outcome: Outcome | null;
}

export interface NewGameOptions {
  seed: number;
  /** Which sides the computer plays at the start. */
  ai?: boolean[];
  /** Big towns may rebel (default true). */
  rebellion?: boolean;
  size?: number;
  /** The landscape (mapKinds id); by default the seed picks one. */
  mapKind?: string | null;
}

export function createState(opts: NewGameOptions): SimState {
  const map = generateMap(opts.seed, opts.size, opts.mapKind);
  const N = map.size * map.size;
  const side = (ai: boolean): SideState => ({
    ai,
    capitalHp: cfg.capital.hp * cfg.kingdom.campHp,
    founded: false,
    raidBand: -1,
    raidSince: -1e9,
    plugSince: -1e9,
    raidArrived: -1,
    capSiege: null,
    settle: [],
    towerSince: -1e9,
    needs: [],
    underdog: 0,
    courtPeople: 0,
    courtName: '',
    rate: 0,
    cap: 0,
    land: 0,
    towns: 0,
    townRate: 0,
    townCap: 0,
    people: 0,
    digIn: 1,
    alive: 0,
    workers: 0,
    wounded: 0,
    healed: 0,
    spawned: 0,
    lost: 0,
    nextLabel: 1,
    aiTask: {},
    goals: [],
    frontHeat: [],
    income: [0, 0, 0, 0],
    fallen: false,
  });
  const ai = opts.ai ?? [true, true, true];
  const per = <T>(f: (sd: Side) => T): T[] => SIDES.map(f);
  const s: SimState = {
    seed: opts.seed,
    tick: 0,
    rng: seedRng(opts.seed),
    map,
    armies: [],
    nextArmyId: 1,
    sides: per((sd) => side(ai[sd] ?? true)),
    regions: map.regions.map(() => ({ held: per(() => 0), lost: per(() => 0) })),
    war: per((a) => per((b) => a !== b)),
    alliance: null,
    foe: per(() => new Float32Array(N)),
    owner: new Int8Array(N).fill(-1),
    claim: per(() => new Float32Array(N)),
    supplied: per(() => new Uint8Array(N)),
    entrench: per(() => new Float32Array(N)),
    tot: per(() => new Float32Array(N)),
    totK: per(() => kindLayers(N)),
    contact: per(() => new Uint16Array(N)),
    traffic: new Float32Array(N),
    road: new Uint8Array(N),
    farm: new Int8Array(N).fill(-1),
    morale: per(() => new Float32Array(N).fill(1)),
    broken: per(() => new Uint8Array(N)),
    home: per((sd) => buildField(map, map.bases[sd].x, map.bases[sd].y)),
    wounded: per(() => new Float32Array(N)),
    healField: per((sd) => buildField(map, map.bases[sd].x, map.bases[sd].y)),
    structures: [],
    nextId: 1,
    wilds: [],
    ruins: [],
    footfall: per(() => new Float32Array(N)),
    wildTot: new Float32Array(N),
    blight: new Float32Array(N),
    rebellion: opts.rebellion ?? true,
    fields: new Map(),
    events: [],
    cleared: [],
    shocks: [],
    depots: [],
    chronicle: { entries: [], samples: [], battle: null, lostAt: 0, fightDead: 0, maps: [] },
    champions: [],
    outcome: null,
  };
  for (const sd of SIDES) {
    const b = map.bases[sd];
    // Two crowds: the soldiers and the civilians. Each walks down its own field.
    const g = addArmy(s, sd, b.x, b.y, true);
    g.share = 0;
    g.doing = 'Soldiers';
    g.field = buildField(map, b.x, b.y);
    g.zone = new Float32Array(N).fill(1e9);
    const riders = addArmy(s, sd, b.x, b.y);
    riders.riders = true;
    riders.share = 0;
    riders.doing = 'Riders';
    riders.mix = riders.mix.map((_, k) => (k === KIND.CAVALRY ? 1 : 0));
    riders.field = buildField(map, b.x, b.y);
    riders.zone = new Float32Array(N).fill(1e9);
    const folk = addArmy(s, sd, b.x, b.y);
    folk.civilian = true;
    folk.share = 0;
    folk.doing = 'Civilians';
    folk.mix = folk.mix.map((_, k) => (k === KIND.WORKER ? 1 : 0));
    folk.field = buildField(map, b.x, b.y);
    folk.zone = new Float32Array(N).fill(1e9);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) folk.layers[KIND.WORKER][tileOf(map, { x: b.x + dx, y: b.y + dy })] += cfg.workers.startCivilians / 25;
    resetBounds(folk);
    // Starting soldiers, spread on the 5x5 round the landing place, mixed by the default recipe.
    const mix = cfg.kinds.defaultMix;
    const total = mix.reduce((p, q) => p + q, 0);
    for (let k = 0; k < K; k++) {
      const per = (cfg.spawning.startingGarrison * mix[k]) / total / 25;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) g.layers[k][tileOf(map, { x: b.x + dx, y: b.y + dy })] += per;
    }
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
    layers: kindLayers(N),
    mix: [...cfg.kinds.defaultMix],
    manual: false,
    civilian: false,
    warden: false,
    paving: false,
    workA: -1,
    workB: -1,
    zone: null,
    riders: false,
    manualTicks: 0,
    holdTicks: 0,
    doing: garrison ? 'Guarding the capital' : 'Forming up',
    field: fieldTo(s, x, y),
    count: 0,
    counts: new Array(K).fill(0),
    arrived: 0,
    hub: -1,
    x0: 1,
    y0: 1,
    x1: 0,
    y1: 0,
  };
  s.armies.push(a);
  return a;
}

export function kindLayers(N: number): Float32Array[] {
  return Array.from({ length: K }, () => new Float32Array(N));
}

/** Recompute an army's counts and bounding box from scratch. */
export function resetBounds(a: Army): void {
  const N = a.field.length;
  const size = Math.round(Math.sqrt(N));
  let x0 = size;
  let y0 = size;
  let x1 = -1;
  let y1 = -1;
  a.counts.fill(0);
  for (let k = 0; k < K; k++) {
    const L = a.layers[k];
    for (let i = 0; i < N; i++) {
      const v = L[i];
      if (v <= 0) continue;
      a.counts[k] += v;
      const x = i % size;
      const y = (i - x) / size;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  a.x0 = x0;
  a.y0 = y0;
  a.x1 = x1;
  a.y1 = y1;
  a.count = a.counts.reduce((p, q) => p + q, 0);
}

export function garrisonOf(s: SimState, side: Side): Army {
  return s.armies.find((a) => a.side === side && a.garrison)!;
}

/**
 * The distance field to a target tile. Armies going to the same tile share
 * one; a cached field is reused for a while even if roads have changed
 * since (routes then just ignore the newest roads).
 */
export function fieldTo(s: SimState, x: number, y: number): Float32Array {
  const key = tileOf(s.map, { x, y });
  const hit = s.fields.get(key);
  if (hit && s.tick - hit.tick < cfg.bands.fieldCacheSeconds * 10) return hit.field;
  const field = buildField(s.map, x, y, undefined, s.road);
  s.fields.delete(key);
  s.fields.set(key, { field, tick: s.tick });
  // Drop the oldest when there are too many (fields still in use stay alive with their armies).
  while (s.fields.size > cfg.bands.fieldCacheSize) s.fields.delete(s.fields.keys().next().value!);
  return field;
}
