// Refugees. When a town falls (taken or burnt) part of its people flee: a
// density layer per kingdom that walks down that kingdom's supply and healing
// field (toward its nearest town, capital, fort or waystation) and joins the
// nearest town of theirs when it gets there. Like the wounded, one pass over
// the map per kingdom every few ticks, only while anyone is on the road.

import { cfg, DT, TERRAIN_SPEED } from './config';
import { NEIGHBOURS } from './field';
import { passable, tileOf } from './map';
import { SIDES, type Side, type SimState, type Structure } from './state';

let next = new Float32Array(0);

/** `n` people flee from a fallen town of `side`. */
export function flee(s: SimState, st: Structure, side: Side, n: number): void {
  if (n < 1 || s.sides[side].fallen) return;
  const size = s.map.size;
  const N = size * size;
  if (!s.refugees || s.refugees[0].length !== N) s.refugees = SIDES.map(() => new Float32Array(N));
  const R = s.refugees[side];
  const tiles: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = tileOf(s.map, { x: st.x + dx, y: st.y + dy });
      if (passable(s.map, i)) tiles.push(i);
    }
  if (!tiles.length) return;
  for (const i of tiles) R[i] += n / tiles.length;
  s.sides[side].fleeing = (s.sides[side].fleeing ?? 0) + n;
}

export function updateRefugees(s: SimState): void {
  const c = cfg.refugees;
  if (!s.refugees || s.tick % c.moveEveryTicks !== 0) return;
  const size = s.map.size;
  const N = size * size;
  if (next.length !== N) next = new Float32Array(N);
  const dt = DT * c.moveEveryTicks;
  const ter = s.map.terrain;
  for (const side of SIDES) {
    const st = s.sides[side];
    if (!st.fleeing) continue;
    const Rf = s.refugees[side];
    const F = s.healField[side];
    const towns = s.structures.filter((t) => t.side === side && t.kind === 'town' && t.progress >= 1 && !t.rebel);
    next.fill(0);
    let total = 0;
    for (let i = 0; i < N; i++) {
      const w = Rf[i];
      if (w <= 0) continue;
      if (w < 1e-3) continue;
      const x = i % size;
      const y = (i - x) / size;
      // Arrived: they join the nearest town of theirs (or, with none left, scatter into the land).
      if (F[i] <= c.arriveRadius) {
        let best: Structure | null = null;
        let bd = Infinity;
        for (const t of towns) {
          const d = (t.x - x) * (t.x - x) + (t.y - y) * (t.y - y);
          if (d < bd) {
            bd = d;
            best = t;
          }
        }
        if (best) best.people += w;
        continue;
      }
      let to = -1;
      let low = F[i];
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (F[j] < low) {
          low = F[j];
          to = j;
        }
      }
      if (to < 0) {
        // Nowhere to go (cut off from every town): they settle where they are.
        continue;
      }
      const f = Math.min(1, c.speed * TERRAIN_SPEED[ter[i]] * dt);
      next[i] += w * (1 - f);
      next[to] += w * f;
      total += w;
    }
    Rf.set(next);
    st.fleeing = total;
  }
}
