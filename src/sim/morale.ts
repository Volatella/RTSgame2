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
import { nearFoes, nearTot, totBounds } from './combat';
import { SIDES, type Side, type SimState } from './state';

/** Morale carried (morale x soldiers) and soldiers moved, per side per tile, during movement. */
export let moraleMass: Float32Array[] = SIDES.map(() => new Float32Array(0));
export let moraleCount: Float32Array[] = SIDES.map(() => new Float32Array(0));
/** Routing soldiers moved, per side per tile (so a running crowd stays running on the tile it reaches). */
export let moraleRout: Float32Array[] = SIDES.map(() => new Float32Array(0));
let near: Float32Array[] = SIDES.map(() => new Float32Array(0));
let routNear: Float32Array[] = SIDES.map(() => new Float32Array(0));
let routing = new Float32Array(0);
let nearFoe: Float32Array[] = [];

/** Before movement: every tile's soldiers carry the tile's morale. */
export function beginMoraleMoves(s: SimState): void {
  const N = s.map.size * s.map.size;
  if (moraleMass[0].length !== N) {
    moraleMass = SIDES.map(() => new Float32Array(N));
    moraleCount = SIDES.map(() => new Float32Array(N));
    moraleRout = SIDES.map(() => new Float32Array(N));
  }
  for (const side of SIDES) {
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
  for (const side of SIDES) {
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
    near = SIDES.map(() => new Float32Array(N));
    nearFoe = SIDES.map(() => new Float32Array(N));
    routNear = SIDES.map(() => new Float32Array(N));
    routing = new Float32Array(N);
  }
  const c = cfg.morale;
  const engaged = cfg.army.engagedEnemy;
  const blocking = cfg.army.blockingEnemy;
  for (const side of SIDES) {
    // Own soldiers and foes within one tile: the same sums fight() made this tick.
    if (nearTot.length === 3 && nearTot[side].length === N) near[side].set(nearTot[side]);
    else boxSum(s.tot[side], near[side], size, 1);
    if (nearFoes.length === 3 && nearFoes[side].length === N) nearFoe[side].set(nearFoes[side]);
    else boxSum(s.foe[side], nearFoe[side], size, 1);
  }
  for (const side of SIDES) {
    const t = s.tot[side];
    const br = s.broken[side];
    for (let i = 0; i < N; i++) routing[i] = br[i] ? t[i] : 0;
    boxSum(routing, routNear[side], size, 1, totBounds(s, side));
  }

  for (const side of SIDES) {
    const mine = s.tot[side];
    const mineK = s.totK[side];
    const theirs = s.foe[side];
    const nearMe = near[side];
    const nearE = nearFoe[side];
    const rn = routNear[side];
    const m = s.morale[side];
    const br = s.broken[side];
    const sup = s.supplied[side];
    const ent = s.entrench[side];
    const lr = lossRatio[side];
    const home = s.home[side];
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
        } else if (br[i]) {
          // Running and out of reach of the enemy: catching their breath. Runners
          // do not panic each other, and they rally for good once home.
          rate = c.routRecover;
          if (home[i] <= c.rallyHome) {
            m[i] = Math.max(m[i], c.rallyAt);
            br[i] = 0;
            continue;
          }
        } else {
          rate = c.recover * (sup[i] ? 1 : c.recoverUnsupplied);
        }
        if (!sup[i] && !br[i]) rate -= c.unsuppliedDrop;
        // Panic: friends nearby are running (only steady soldiers catch it).
        if (rn[i] > 0 && !br[i]) rate -= (c.panicDrop * rn[i]) / Math.max(1, nearMe[i]);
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
export function routingShare(s: SimState, a: { side: Side; x0: number; x1: number; y0: number; y1: number; layers: Float32Array[]; count: number }): number {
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

/**
 * A place has fallen: the loser's soldiers round it lose heart and the
 * winner's take heart, most at the place and less further out.
 */
export function moraleShock(s: SimState, x: number, y: number, level: number, loser: Side, winner: Side): void {
  const c = cfg.morale;
  const size = s.map.size;
  const R = c.fallRadius;
  const k = 1 + c.fallPerLevel * Math.max(0, level - 1);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  s.shocks.push({ x, y, winner, loser });
  if (s.shocks.length > 20) s.shocks.shift();
  const lm = s.morale[loser];
  const wm = s.morale[winner];
  for (let yy = Math.max(0, cy - R); yy <= Math.min(size - 1, cy + R); yy++)
    for (let xx = Math.max(0, cx - R); xx <= Math.min(size - 1, cx + R); xx++) {
      const d = Math.hypot(xx - cx, yy - cy);
      if (d > R) continue;
      const f = (1 - d / R) * k;
      const i = yy * size + xx;
      lm[i] = Math.max(0, lm[i] - c.fallHit * f);
      if (winner !== loser) wm[i] = Math.min(1, wm[i] + c.fallRally * f);
    }
}
