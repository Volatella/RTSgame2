// Morale and rout.
//
// Each side has a morale value per tile (0..1). It drops where soldiers are
// outnumbered, losing men, attacked from more than one side, out of supply,
// or next to friends who are running; it recovers away from the enemy.
// Below `breakAt` a tile routs: its soldiers stop fighting, take extra
// damage and run down the distance field to their capital, until morale
// climbs back to `rallyAt`, when they turn round and walk back to their
// army's flag. Morale travels with the soldiers: when soldiers move, the
// tile they arrive on takes the weighted average, so fresh reserves stepping
// into a front line steady it.

import { cfg, DT, K } from './config';
import { lossRatio } from './combat';
import { boxSum } from './grid';
import type { SimState } from './state';

/** Morale carried (morale x soldiers) and soldiers moved, per side per tile, during movement. */
export let moraleMass: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
export let moraleCount: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
/** Routing soldiers moved, per side per tile (so a running crowd stays running on the tile it reaches). */
export let moraleRout: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let near: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let routNear: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let routing = new Float32Array(0);

/** Before movement: every tile's soldiers carry the tile's morale. */
export function beginMoraleMoves(s: SimState): void {
  const N = s.map.size * s.map.size;
  if (moraleMass[0].length !== N) {
    moraleMass = [new Float32Array(N), new Float32Array(N)];
    moraleCount = [new Float32Array(N), new Float32Array(N)];
    moraleRout = [new Float32Array(N), new Float32Array(N)];
  }
  for (const side of [0, 1] as const) {
    const t = s.tot[side];
    const m = s.morale[side];
    const M = moraleMass[side];
    const C = moraleCount[side];
    const R = moraleRout[side];
    const br = s.broken[side];
    for (let i = 0; i < N; i++) {
      C[i] = t[i];
      M[i] = t[i] * m[i];
      R[i] = br[i] ? t[i] : 0;
    }
  }
}

/** After movement: each tile's morale is the average of the soldiers now on it (new recruits are steady). */
export function settleMorale(s: SimState): void {
  if (moraleMass[0].length !== s.map.size * s.map.size) return;
  const N = s.map.size * s.map.size;
  for (const side of [0, 1] as const) {
    const t = s.tot[side];
    const m = s.morale[side];
    const M = moraleMass[side];
    const C = moraleCount[side];
    const R = moraleRout[side];
    const br = s.broken[side];
    const rally = cfg.morale.rallyAt;
    for (let i = 0; i < N; i++) {
      const c = C[i];
      if (t[i] <= 0 || c <= 0.01) {
        m[i] = 1;
        br[i] = 0;
        continue;
      }
      // Soldiers on the tile that were not counted moving in (recruits) come in at full morale.
      const fresh = Math.max(0, t[i] - c);
      const v = (M[i] + fresh) / (c + fresh);
      m[i] = v < 0 ? 0 : v > 1 ? 1 : v;
      // Mostly routers here: the tile is routing until it rallies.
      br[i] = m[i] < rally && R[i] > 0.5 * c ? 1 : m[i] < cfg.morale.breakAt ? 1 : 0;
    }
  }
}

/** Morale change for one tick; call after fighting, before losses are removed. */
export function updateMorale(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (near[0].length !== N) {
    near = [new Float32Array(N), new Float32Array(N)];
    routNear = [new Float32Array(N), new Float32Array(N)];
    routing = new Float32Array(N);
  }
  const c = cfg.morale;
  const engaged = cfg.army.engagedEnemy;
  const blocking = cfg.army.blockingEnemy;
  boxSum(s.tot[0], near[0], size, 1);
  boxSum(s.tot[1], near[1], size, 1);
  for (const side of [0, 1] as const) {
    const t = s.tot[side];
    const br = s.broken[side];
    for (let i = 0; i < N; i++) routing[i] = br[i] ? t[i] : 0;
    boxSum(routing, routNear[side], size, 1);
  }

  for (const side of [0, 1] as const) {
    const e = 1 - side;
    const mine = s.tot[side];
    const mineK = s.totK[side];
    const theirs = s.tot[e];
    const nearMe = near[side];
    const nearE = near[e];
    const rn = routNear[side];
    const m = s.morale[side];
    const br = s.broken[side];
    const sup = s.supplied[side];
    const ent = s.entrench[side];
    const lr = lossRatio[side];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const n = mine[i];
        if (n <= 0) {
          m[i] = 1;
          br[i] = 0;
          continue;
        }
        let rate: number;
        const en = nearE[i];
        if (en > engaged) {
          // Outnumbered nearby.
          let drop = c.oddsDrop * Math.max(0, en / Math.max(1, nearMe[i]) - 1);
          // Losing men (share of the tile lost this tick, per second).
          if (lr.length === K) {
            let lost = 0;
            for (let k = 0; k < K; k++) lost += lr[k][i] * mineK[k][i];
            drop += (c.lossDrop * lost) / n / DT;
          }
          // Attacked from more than one side (enemies straight above, below, left or right).
          let sides = 0;
          if (y > 0 && theirs[i - size] > blocking) sides++;
          if (y < size - 1 && theirs[i + size] > blocking) sides++;
          if (x > 0 && theirs[i - 1] > blocking) sides++;
          if (x < size - 1 && theirs[i + 1] > blocking) sides++;
          if (sides > 1) drop += c.flankDrop * (sides - 1);
          rate = -drop * (1 - c.entrenchCalm * ent[i]);
        } else {
          rate = c.recover * (sup[i] ? 1 : c.recoverUnsupplied);
        }
        if (!sup[i]) rate -= c.unsuppliedDrop;
        // Panic: friends nearby are running.
        if (rn[i] > 0) rate -= (c.panicDrop * rn[i]) / Math.max(1, nearMe[i]);
        let v = m[i] + rate * DT;
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        m[i] = v;
        if (v < c.breakAt) br[i] = 1;
        else if (v >= c.rallyAt) br[i] = 0;
      }
    }
  }
}

/** Share of an army's soldiers that are routing. */
export function routingShare(s: SimState, a: { side: 0 | 1; x0: number; x1: number; y0: number; y1: number; layers: Float32Array[]; count: number }): number {
  if (a.x0 > a.x1 || a.count <= 0) return 0;
  const size = s.map.size;
  const br = s.broken[a.side];
  let r = 0;
  for (let y = a.y0; y <= a.y1; y++)
    for (let x = a.x0; x <= a.x1; x++) {
      const i = y * size + x;
      if (!br[i]) continue;
      for (let k = 0; k < K; k++) r += a.layers[k][i];
    }
  return r / a.count;
}
