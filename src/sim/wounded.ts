// The wounded. Part of every soldier lost in a fight is only wounded: they
// leave their band as a density layer of their own (per side, no unit type),
// walk down a distance field to the nearest place of healing (the capital or
// a finished town of their side), heal there a share each second, and rejoin
// the smallest soldier band of their side where they stand; the band then
// draws them back to its flag. Enemies on a tile cut the wounded there down.
// Cost: one pass over the map per side every `moveEveryTicks` ticks.

import { include } from './armies';
import { cfg, DT, K, KIND, TERRAIN_SPEED, TPS } from './config';
import { buildFieldMany, NEIGHBOURS } from './field';
import { SIDES, type Army, type Side, type SimState } from './state';

let next = new Float32Array(0);

/** Rebuild each side's healing field: distance to its capital and its finished, loyal towns. */
export function updateHealFields(s: SimState, only?: Side): void {
  for (const side of SIDES) {
    if (only !== undefined && side !== only) continue;
    const places: { x: number; y: number }[] = [s.map.bases[side]];
    // Towns, and finished forts (depots behind the fronts).
    for (const t of s.structures) if (t.side === side && (t.kind === 'town' || t.kind === 'fort') && t.progress >= 1 && !t.rebel) places.push(t);
    // Waystations along the roads.
    for (const d of s.depots ?? []) if (d.side === side) places.push({ x: d.x + 0.5, y: d.y + 0.5 });
    buildFieldMany(s.map, places, s.healField[side], s.road);
  }
}

export function updateWounded(s: SimState): void {
  const c = cfg.wounded;
  // All sides at the start; then each side on its own tick, so no tick rebuilds all three.
  const period = c.healFieldSeconds * TPS;
  if (s.tick === 0) updateHealFields(s);
  else for (const side of SIDES) if ((s.tick + side * 37) % period === 0) updateHealFields(s, side);
  const every = c.moveEveryTicks;
  if (s.tick % every !== 0) return;
  const size = s.map.size;
  const N = size * size;
  if (next.length !== N) next = new Float32Array(N);
  const dt = DT * every;
  const ter = s.map.terrain;
  for (const side of SIDES) {
    const W = s.wounded[side];
    const F = s.healField[side];
    const enemy = s.foe[side];
    const st = s.sides[side];
    // The band that takes healed soldiers back: the smallest of the side's soldier bands.
    let band: Army | null = null;
    for (const a of s.armies)
      if (a.side === side && !a.civilian && !a.garrison && !a.riders && a.raid === undefined && !a.zone && (!band || a.count < band.count || (a.count === band.count && a.id < band.id))) band = a;
    band ??= s.armies.find((a) => a.side === side && a.garrison) ?? null;
    let mixSum = 0;
    if (band) for (let k = 0; k < K; k++) if (k !== KIND.WORKER) mixSum += band.mix[k];
    // The share of the wounded who are veterans (one figure per side, not per tile).
    let before = 0;
    if (st.woundedVets) for (let i = 0; i < N; i++) before += W[i];
    const vf = before > 0 ? Math.min(1, (st.woundedVets ?? 0) / before) : 0;
    next.fill(0);
    let total = 0;
    for (let i = 0; i < N; i++) {
      let w = W[i];
      if (w <= 0) continue;
      if (w < 1e-3) continue; // too few to matter: they drop out
      // Caught by the enemy.
      if (enemy[i] > 1) {
        const k = w * Math.min(1, c.caughtLossPerSecond * dt);
        w -= k;
        st.lost += k;
      }
      // Healing at a town or the capital.
      if (F[i] <= c.healRadius) {
        const h = w * Math.min(1, c.healPerSecond * dt);
        if (band && h > 0) {
          rejoin(s, band, mixSum, i, h, vf);
          w -= h;
          st.healed += h;
        }
        next[i] += w;
        total += w;
        continue;
      }
      // Walk downhill toward healing.
      const x = i % size;
      const y = (i - x) / size;
      let best = -1;
      let bd = F[i];
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (F[j] < bd) {
          bd = F[j];
          best = j;
        }
      }
      if (best < 0) {
        next[i] += w;
      } else {
        const f = Math.min(1, c.speed * TERRAIN_SPEED[ter[i]] * dt);
        next[i] += w * (1 - f);
        next[best] += w * f;
      }
      total += w;
    }
    W.set(next);
    st.wounded = total;
    if (st.woundedVets) st.woundedVets = vf * total;
  }
}

/** Healed soldiers rejoin a band (where the band is), by its recipe. */
function rejoin(s: SimState, a: Army, mixSum: number, at: number, n: number, vf: number): void {
  const size = s.map.size;
  // They join the band where it stands, so it stays compact.
  const i = a.hub >= 0 ? a.hub : at;
  // Veterans heal back as veterans; the rest by the band's recipe.
  if (vf > 0) {
    a.layers[KIND.VETERAN][i] += n * vf;
    a.counts[KIND.VETERAN] += n * vf;
  }
  for (let k = 0; k < K; k++) {
    if (k === KIND.WORKER) continue;
    const share = (mixSum > 0 ? a.mix[k] / mixSum : k === 0 ? 1 : 0) * (1 - vf);
    if (share <= 0) continue;
    a.layers[k][i] += n * share;
    a.counts[k] += n * share;
  }
  a.count += n;
  include(a, i % size, Math.floor(i / size));
}
