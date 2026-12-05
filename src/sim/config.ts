// All tunable numbers come from src/data/game.json. The rest of the sim reads
// them through `cfg`, so tuning never means editing code.

import data from '../data/game.json';

export type GameConfig = typeof data;
export const cfg: GameConfig = data;

export const TPS = cfg.sim.ticksPerSecond;
export const DT = 1 / TPS;

/** Terrain kinds, in the order of `cfg.terrain.kinds`. */
export const T = {
  PLAINS: 0,
  FOREST: 1,
  HILLS: 2,
  MARSH: 3,
  MOUNTAIN: 4,
  WATER: 5,
  FORD: 6,
  RIVER: 7,
  BRIDGE: 8,
} as const;

export const TERRAIN_SPEED = Float32Array.from(cfg.terrain.kinds.map((k) => k.speed));
export const TERRAIN_ATTACK = Float32Array.from(cfg.terrain.kinds.map((k) => k.attack));
export const TERRAIN_DEFENSE = Float32Array.from(cfg.terrain.kinds.map((k) => k.defense));

/** Unit types, in the order of `cfg.kinds.list`. */
export const KINDS = cfg.kinds.list;
export const K = KINDS.length;
export const KIND = { SWORD: 0, SPEAR: 1, ARCHER: 2, CAVALRY: 3, WORKER: 4, ARTILLERY: 5 } as const;
export const KIND_SPEED = Float64Array.from(KINDS.map((k) => k.speed));
export const KIND_SIZE = Float64Array.from(KINDS.map((k) => k.size));
export const KIND_HP = Float64Array.from(KINDS.map((k) => k.hp));
export const KIND_COST = Float64Array.from(KINDS.map((k) => k.cost));

/** The season (0 spring, 1 summer, 2 autumn, 3 winter) at a tick. */
export function seasonAt(tick: number): number {
  const k = cfg.kingdom;
  return Math.floor(tick / TPS / k.secondsPerSeason) % k.seasons.length;
}
