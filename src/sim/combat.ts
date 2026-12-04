// Combat between density fields.
//
// Soldiers on a tile fight enemies on the same tile and the 8 around it. Only
// `frontage` of them can fight at once, so a deep stack does not hit harder,
// it just lasts longer (the rear ranks step up as the front ones fall). This
// keeps battles linear along the front instead of snowballing.
// Damage dealt depends on the attacker's ground, damage taken on the
// defender's ground and on how dug in they are.

import { cfg, DT, TERRAIN_ATTACK, TERRAIN_DEFENSE } from './config';
import type { SimState } from './state';

let near: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let dmg: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
/** Share of each side's soldiers on a tile lost this tick (combat and cut-off). */
export let lossRatio: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];

/** Soldiers per tile per side, summed over armies. */
export function sumArmies(s: SimState): void {
  const size = s.map.size;
  s.tot[0].fill(0);
  s.tot[1].fill(0);
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    const t = s.tot[a.side];
    const L = a.layer;
    for (let y = a.y0; y <= a.y1; y++) {
      const row = y * size;
      for (let x = a.x0; x <= a.x1; x++) t[row + x] += L[row + x];
    }
  }
}

/** 3x3 box sum. */
function boxSum3(src: Float32Array, out: Float32Array, size: number): void {
  for (let y = 0; y < size; y++) {
    const ya = y > 0 ? y - 1 : 0;
    const yb = y < size - 1 ? y + 1 : y;
    for (let x = 0; x < size; x++) {
      const xa = x > 0 ? x - 1 : 0;
      const xb = x < size - 1 ? x + 1 : x;
      let e = 0;
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) e += src[yy * size + xx];
      out[y * size + x] = e;
    }
  }
}

export function fight(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (near[0].length !== N) {
    near = [new Float32Array(N), new Float32Array(N)];
    dmg = [new Float32Array(N), new Float32Array(N)];
    lossRatio = [new Float32Array(N), new Float32Array(N)];
  }
  const c = cfg.combat;
  const F = cfg.army.frontage;
  const terrain = s.map.terrain;
  boxSum3(s.tot[0], near[0], size);
  boxSum3(s.tot[1], near[1], size);
  dmg[0].fill(0);
  dmg[1].fill(0);
  lossRatio[0].fill(0);
  lossRatio[1].fill(0);

  for (const side of [0, 1] as const) {
    const e = 1 - side;
    const mine = s.tot[side];
    const theirs = s.tot[e];
    const nearE = near[e];
    const out = dmg[e];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const a = mine[i];
        if (a <= 0) continue;
        const en = nearE[i];
        if (en <= 0) continue;
        const hit = Math.min(a, F) * c.soldierDps * TERRAIN_ATTACK[terrain[i]] * DT;
        const ya = y > 0 ? y - 1 : 0;
        const yb = y < size - 1 ? y + 1 : y;
        const xa = x > 0 ? x - 1 : 0;
        const xb = x < size - 1 ? x + 1 : x;
        for (let yy = ya; yy <= yb; yy++)
          for (let xx = xa; xx <= xb; xx++) {
            const j = yy * size + xx;
            const b = theirs[j];
            if (b > 0) out[j] += (hit * b) / en;
          }
      }
    }
  }

  // Capital towers shoot enemies near the capital; enemies near it damage it.
  const cc = cfg.capital;
  for (const side of [0, 1] as const) {
    const st = s.sides[side];
    if (st.capitalHp <= 0) continue;
    const b = s.map.bases[side];
    const enemy = s.tot[1 - side];
    let inRange = 0;
    let atWalls = 0;
    const R = cc.towerRange;
    for (let y = Math.floor(b.y - R); y <= Math.floor(b.y + R); y++)
      for (let x = Math.floor(b.x - R); x <= Math.floor(b.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y);
        if (d > R) continue;
        const v = enemy[y * size + x];
        inRange += v;
        if (d <= cc.radius) atWalls += Math.min(v, F);
      }
    if (inRange > 0) {
      const shot = cc.towerDps * DT;
      for (let y = Math.floor(b.y - R); y <= Math.floor(b.y + R); y++)
        for (let x = Math.floor(b.x - R); x <= Math.floor(b.x + R); x++) {
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          if (Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) > R) continue;
          const j = y * size + x;
          if (enemy[j] > 0) dmg[1 - side][j] += (shot * enemy[j]) / inRange;
        }
    }
    if (atWalls > 0) st.capitalHp = Math.max(0, st.capitalHp - atWalls * c.soldierDps * cc.damageMult * DT);
    else st.capitalHp = Math.min(cc.hp, st.capitalHp + cc.regenPerSecond * DT);
  }

  // Damage to losses.
  for (const side of [0, 1] as const) {
    const d = dmg[side];
    const t = s.tot[side];
    const ent = s.entrench[side];
    const lr = lossRatio[side];
    for (let i = 0; i < N; i++) {
      if (d[i] <= 0) continue;
      const def = TERRAIN_DEFENSE[terrain[i]] * (1 - c.entrenchDefense * ent[i]);
      const killed = Math.min(t[i], (d[i] * def) / c.soldierHp);
      lr[i] = killed / t[i];
    }
  }
}

/** Remove the soldiers lost this tick from every army. */
export function applyLosses(s: SimState): void {
  const size = s.map.size;
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    const lr = lossRatio[a.side];
    const L = a.layer;
    let lost = 0;
    for (let y = a.y0; y <= a.y1; y++) {
      const row = y * size;
      for (let x = a.x0; x <= a.x1; x++) {
        const i = row + x;
        const r = lr[i];
        if (r <= 0) continue;
        const v = L[i];
        if (v <= 0) continue;
        const k = v * Math.min(1, r);
        L[i] = v - k;
        lost += k;
      }
    }
    a.count -= lost;
    s.sides[a.side].lost += lost;
  }
}
