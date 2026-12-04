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
} as const;

export const TERRAIN_SPEED = Float32Array.from(cfg.terrain.kinds.map((k) => k.speed));
export const TERRAIN_ATTACK = Float32Array.from(cfg.terrain.kinds.map((k) => k.attack));
export const TERRAIN_DEFENSE = Float32Array.from(cfg.terrain.kinds.map((k) => k.defense));
