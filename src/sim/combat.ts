// Combat between density fields.
//
// Melee: soldiers on a tile fight enemies on the same tile and the 8 around
// it. Only `frontage` of them fight at once, so a deep stack does not hit
// harder, it just lasts longer (the rear ranks step up as the front ones
// fall). The fighters are the tile's mix of unit types; each type's damage
// against each other type comes from its `vs` table (spears wreck cavalry,
// cavalry run down archers...). Cavalry hit much harder during the first
// seconds of contact on a tile (the charge).
// Ranged: archers shoot every enemy within `range` tiles, over the heads of
// the front line. The damage is shared over the enemies in range.
// Damage dealt depends on the attacker's ground; damage taken on the
// defender's ground and on how dug in they are.

import { capitalWallTake } from './siege';
import { cfg, DT, K, KIND, KIND_HP, KINDS, TERRAIN_ATTACK, TERRAIN_DEFENSE, TPS } from './config';
import { boxSum } from './grid';
import { kindLayers, SIDES, type Side, type SimState } from './state';
import { fortCover } from './structures';
import { wildFight } from './wild';
import { militiaFight } from './militia';
import { weatherEffect } from './weather';
import { hit, hitCount, hitList, resetHits } from './hits';

/** Foes within one tile of each tile, per side (built in fight; morale reads it too). */
export let nearFoes: Float32Array[] = [];
/** Soldiers of each side within one tile, made by fight() each tick (morale reuses it). */
export let nearTot: Float32Array[] = [];
let near: Float32Array[] = [];
let inRange = new Float32Array(0);
let dmg: Float32Array[][] = [];
/** Share of each side's soldiers of each type on a tile lost this tick (combat and cut-off). */
export let lossRatio: Float32Array[][] = [];
/** Soldiers (every side) who died on each tile in the last tick. For drawing only, not part of the state. */
export let deaths = new Float32Array(0);

const VS = KINDS.map((k) => k.vs);
const DPS = KINDS.map((k) => k.dps);
const CHARGE = KINDS.map((k) => k.chargeDps);
const RANGE = KINDS.map((k) => k.range);
const RANGED_DPS = KINDS.map((k) => k.rangedDps);
const SPLASH = KINDS.map((k) => k.splash);

/** Artillery shots this tick, for the view: [from tile, to tile] pairs. */
export const blasts: number[] = [];

/**
 * Per side, a rectangle [x0, y0, x1, y1] holding every soldier counted in
 * s.tot (the union of its armies' boxes), and the same for its foes; made by
 * sumArmies for the state in `boxesOf`. Empty when x0 > x1.
 */
export const totBox = SIDES.map(() => new Int32Array(4));
export const foeBox = SIDES.map(() => new Int32Array(4));
let boxesOf: SimState | null = null;
/** The bounds above if they are for this state, else undefined (boxSum then scans). */
export function totBounds(s: SimState, side: Side): Int32Array | undefined {
  return boxesOf === s ? totBox[side] : undefined;
}
export function foeBounds(s: SimState, side: Side): Int32Array | undefined {
  return boxesOf === s ? foeBox[side] : undefined;
}

let rowV = new Float32Array(0);
let rowI = new Int32Array(0);
let winV = new Float32Array(0);
let winI = new Int32Array(0);
let dq = new Int32Array(0);

/**
 * For each tile of the box [x0..x1] x [y0..y1], the largest value of `v`
 * within R tiles (a square, clipped to the map) into winV, and in winI the
 * first tile in row order holding it: the same choice as a row-by-row scan
 * that keeps the first strictly bigger value. Two passes with a monotone queue.
 */
function windowMax(v: Float32Array, size: number, R: number, x0: number, y0: number, x1: number, y1: number): void {
  const N = size * size;
  if (rowV.length !== N) {
    rowV = new Float32Array(N);
    rowI = new Int32Array(N);
    winV = new Float32Array(N);
    winI = new Int32Array(N);
    dq = new Int32Array(size);
  }
  // Rows: max over [x-R, x+R] for every row the columns' windows touch.
  const ya = Math.max(0, y0 - R);
  const yb = Math.min(size - 1, y1 + R);
  for (let y = ya; y <= yb; y++) {
    const row = y * size;
    let h = 0;
    let t = 0;
    let next = Math.max(0, x0 - R);
    for (let x = x0; x <= x1; x++) {
      const hi = Math.min(size - 1, x + R);
      for (; next <= hi; next++) {
        const val = v[row + next];
        // Pop only strictly smaller: on a tie the earlier tile stays in front.
        while (t > h && v[row + dq[t - 1]] < val) t--;
        dq[t++] = next;
      }
      const lo = x - R;
      while (dq[h] < lo) h++;
      rowV[row + x] = v[row + dq[h]];
      rowI[row + x] = row + dq[h];
    }
  }
  // Columns: max over rows [y-R, y+R] of the row maxima; ties keep the earlier row.
  for (let x = x0; x <= x1; x++) {
    let h = 0;
    let t = 0;
    let next = ya;
    for (let y = y0; y <= y1; y++) {
      const hi = Math.min(size - 1, y + R);
      for (; next <= hi; next++) {
        const val = rowV[next * size + x];
        while (t > h && rowV[dq[t - 1] * size + x] < val) t--;
        dq[t++] = next;
      }
      const lo = y - R;
      while (dq[h] < lo) h++;
      const j = dq[h] * size + x;
      winV[y * size + x] = rowV[j];
      winI[y * size + x] = rowI[j];
    }
  }
}

/** Soldiers per tile per side, in total and per unit type, and each side's foes per tile. */
let cleared = new Uint8Array(0);
/** Per side, the box the contact counts were last kept in (outside it they are all zero). */
const conRect = SIDES.map(() => new Int32Array(4));
let conOf: SimState | null = null;
/** Rows [y0, y1] that can hold this side's soldiers. */
function rowsOf(s: SimState, side: Side, size: number): [number, number] {
  const b = totBounds(s, side);
  return b ? [b[1], b[3]] : [0, size - 1];
}

export function sumArmies(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  // Only sumArmies writes tot and totK, and only inside each side's box: clear last tick's box.
  // (A new state, or a new map size, is cleared whole.)
  const whole = boxesOf !== s || cleared.length !== N;
  if (whole) cleared = new Uint8Array(N);
  for (const side of SIDES) {
    const b = totBox[side];
    const t = s.tot[side];
    if (whole) {
      t.fill(0);
      for (let k = 0; k < K; k++) s.totK[side][k].fill(0);
    } else if (b[0] <= b[2])
      for (let y = b[1]; y <= b[3]; y++) {
        const r0 = y * size + b[0];
        const r1 = y * size + b[2] + 1;
        t.fill(0, r0, r1);
        for (let k = 0; k < K; k++) s.totK[side][k].fill(0, r0, r1);
      }
    b[0] = size;
    b[1] = size;
    b[2] = -1;
    b[3] = -1;
  }
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    const bb = totBox[a.side];
    if (a.x0 < bb[0]) bb[0] = a.x0;
    if (a.y0 < bb[1]) bb[1] = a.y0;
    if (a.x1 > bb[2]) bb[2] = a.x1;
    if (a.y1 > bb[3]) bb[3] = a.y1;
    const t = s.tot[a.side];
    for (let k = 0; k < K; k++) {
      if (a.counts[k] <= 0) continue;
      const tk = s.totK[a.side][k];
      const L = a.layers[k];
      for (let y = a.y0; y <= a.y1; y++) {
        const row = y * size;
        for (let x = a.x0; x <= a.x1; x++) {
          const v = L[row + x];
          if (v <= 0) continue;
          tk[row + x] += v;
          t[row + x] += v;
        }
      }
    }
  }
  // Foes: everyone each side is at war with.
  for (const side of SIDES) {
    const fb = foeBox[side];
    fb[0] = size;
    fb[1] = size;
    fb[2] = -1;
    fb[3] = -1;
    for (const e of SIDES) {
      if (!s.war[side][e]) continue;
      const b = totBox[e];
      if (b[0] > b[2]) continue;
      fb[0] = Math.min(fb[0], b[0]);
      fb[1] = Math.min(fb[1], b[1]);
      fb[2] = Math.max(fb[2], b[2]);
      fb[3] = Math.max(fb[3], b[3]);
    }
  }
  boxesOf = s;
  // Each side's foes: the sum of its enemies' totals, which are zero outside their boxes.
  for (const side of SIDES) {
    const f = s.foe[side];
    f.fill(0);
    for (const e of SIDES) {
      if (!s.war[side][e]) continue;
      const t = s.tot[e];
      const b = totBox[e];
      for (let y = b[1]; y <= b[3]; y++) {
        const r1 = y * size + b[2];
        for (let i = y * size + b[0]; i <= r1; i++) f[i] += t[i];
      }
    }
  }
}

/** Share `amount` (per soldier of `layer` on tile j) out as damage to every foe of `side` there. */
function hitFoes(s: SimState, side: Side, j: number, per: number): void {
  for (const e of SIDES) {
    if (!s.war[side][e] || s.tot[e][j] <= 0) continue;
    const out = dmg[e];
    const tk = s.totK[e];
    hit(e, j);
    for (let d = 0; d < K; d++) {
      const b = tk[d][j];
      if (b > 0) out[d][j] += per * b;
    }
  }
}

/** How many of the four sides of tile i have foes on them (beyond a few stragglers). */
function flankSides(foe: Float32Array, size: number, i: number): number {
  const m = cfg.combat.flankFrom;
  const x = i % size;
  let n = 0;
  if (i >= size && foe[i - size] > m) n++;
  if (i + size < foe.length && foe[i + size] > m) n++;
  if (x > 0 && foe[i - 1] > m) n++;
  if (x < size - 1 && foe[i + 1] > m) n++;
  return n;
}

export function fight(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  const fresh = inRange.length !== N;
  if (fresh) {
    near = SIDES.map(() => new Float32Array(N));
    inRange = new Float32Array(N);
    dmg = SIDES.map(() => kindLayers(N));
    lossRatio = SIDES.map(() => kindLayers(N));
    deaths = new Float32Array(N);
  }
  const c = cfg.combat;
  const F = cfg.army.frontage;
  const terrain = s.map.terrain;
  const chargeTicks = cfg.kinds.chargeSeconds * TPS;
  // Rain and snow dull arrows and catapults.
  const wx = weatherEffect(s.tick);
  const wet = wx.ranged;
  // Fog shortens how far they can see to shoot.
  const seeR = (k: number) => Math.max(1, Math.round(RANGE[k] * wx.range));
  // Foes within one tile of each tile, for each side.
  // Box sums are linear: sum each side's own soldiers once, then add up the enemies'.
  if (nearTot.length !== 3 || nearTot[0].length !== N) nearTot = SIDES.map(() => new Float32Array(N));
  for (const side of SIDES) boxSum(s.tot[side], nearTot[side], size, 1, totBounds(s, side));
  for (const side of SIDES) {
    const n = near[side];
    n.fill(0);
    for (const e of SIDES) {
      if (!s.war[side][e]) continue;
      const t = nearTot[e];
      // Only the box round that side's soldiers (grown by one) can hold any.
      const b = totBounds(s, e);
      if (!b) {
        for (let i = 0; i < N; i++) n[i] += t[i];
        continue;
      }
      if (b[0] > b[2]) continue;
      const x0 = Math.max(0, b[0] - 1);
      const x1 = Math.min(size - 1, b[2] + 1);
      for (let y = Math.max(0, b[1] - 1); y <= Math.min(size - 1, b[3] + 1); y++) {
        const row = y * size;
        for (let i = row + x0; i <= row + x1; i++) n[i] += t[i];
      }
    }
  }
  nearFoes = near;
  // Clear last tick's damage and losses on the tiles that took any.
  if (fresh) {
    for (const side of SIDES)
      for (let k = 0; k < K; k++) {
        dmg[side][k].fill(0);
        lossRatio[side][k].fill(0);
      }
  } else
    for (const side of SIDES) {
      const l = hitList(side);
      const n = hitCount[side];
      for (let k = 0; k < K; k++) {
        const d = dmg[side][k];
        const lr = lossRatio[side][k];
        for (let q = 0; q < n; q++) {
          d[l[q]] = 0;
          lr[l[q]] = 0;
        }
      }
    }
  resetHits(N);

  // How long each side has been in contact on each tile (for charges).
  // Counts are only kept where the side stands: its box now, and its box last time (to zero).
  if (conOf !== s) {
    conOf = s;
    for (const side of SIDES) conRect[side].set([0, 0, size - 1, size - 1]);
  }
  for (const side of SIDES) {
    const con = s.contact[side];
    const mine = s.tot[side];
    const nearE = near[side];
    const b = totBounds(s, side);
    const r = conRect[side];
    let x0 = 0, y0 = 0, x1 = size - 1, y1 = size - 1;
    if (b) {
      x0 = Math.min(r[0], b[0]);
      y0 = Math.min(r[1], b[1]);
      x1 = Math.max(r[2], b[2]);
      y1 = Math.max(r[3], b[3]);
    }
    for (let y = y0; y <= y1; y++)
      for (let i = y * size + x0, e = y * size + x1; i <= e; i++) {
        if (mine[i] > 0 && nearE[i] > cfg.army.engagedEnemy) {
          if (con[i] < 65535) con[i]++;
        } else con[i] = 0;
      }
    if (b) r.set(b);
    else r.set([0, 0, size - 1, size - 1]);
  }

  const hitD = new Float64Array(K);
  for (const side of SIDES) {
    const mine = s.tot[side];
    const mineK = s.totK[side];
    const foes = s.foe[side];
    const nearE = near[side];
    const con = s.contact[side];
    const routing = s.broken[side];
    const war = s.war[side];
    const heal = s.healField[side];
    const sNear = cfg.supply.near;
    const sFar = cfg.supply.far;
    const sPen = cfg.supply.penalty;
    const [ry0, ry1] = rowsOf(s, side, size);
    for (let y = ry0; y <= ry1; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const a = mine[i];
        if (a <= 0 || routing[i]) continue;
        const en = nearE[i];
        if (en <= 0) continue;
        // Fighters of each type, scaled down to the frontage.
        // Far from towns and forts (by road), soldiers are short of food and arrows: they hit softer.
        const sd = heal[i];
        const supplyMul = sd <= sNear ? 1 : 1 - sPen * Math.min(1, (sd - sNear) / (sFar - sNear));
        const scale = (a > F ? F / a : 1) * TERRAIN_ATTACK[terrain[i]] * DT * supplyMul;
        const charging = con[i] <= chargeTicks;
        hitD.fill(0);
        for (let k = 0; k < K; k++) {
          const f = mineK[k][i];
          if (f <= 0) continue;
          const dps = (DPS[k] + (charging ? CHARGE[k] : 0)) * f * scale;
          const vs = VS[k];
          for (let d = 0; d < K; d++) hitD[d] += dps * vs[d];
        }
        const ya = y > 0 ? y - 1 : 0;
        const yb = y < size - 1 ? y + 1 : y;
        const xa = x > 0 ? x - 1 : 0;
        const xb = x < size - 1 ? x + 1 : x;
        for (let yy = ya; yy <= yb; yy++)
          for (let xx = xa; xx <= xb; xx++) {
            const j = yy * size + xx;
            if (foes[j] <= 0) continue;
            for (const e of SIDES) {
              if (!war[e] || s.tot[e][j] <= 0) continue;
              const out = dmg[e];
              const theirsK = s.totK[e];
              hit(e, j);
              for (let d = 0; d < K; d++) {
                const b = theirsK[d][j];
                if (b > 0) out[d][j] += (hitD[d] * b) / en;
              }
            }
          }
      }
    }

    // Arrows.
    for (let k = 0; k < K; k++) {
      if (RANGE[k] <= 0 || SPLASH[k] > 0) continue;
      const R = seeR(k);
      const shooters = mineK[k];
      boxSum(foes, inRange, size, R, foeBounds(s, side));
      const enR = inRange;
      for (let y = ry0; y <= ry1; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          const n = shooters[i];
          if (n <= 0 || enR[i] <= 0 || routing[i]) continue;
          const shot = Math.min(n, cfg.army.tileCapacity) * RANGED_DPS[k] * TERRAIN_ATTACK[terrain[i]] * DT * wet;
          const per = shot / enR[i];
          for (let yy = Math.max(0, y - R); yy <= Math.min(size - 1, y + R); yy++)
            for (let xx = Math.max(0, x - R); xx <= Math.min(size - 1, x + R); xx++) {
              const j = yy * size + xx;
              if (foes[j] > 0) hitFoes(s, side, j, per);
            }
        }
      }
    }
  }

  // Artillery: each crew fires at the most crowded enemy tile in range; the
  // blast hurts every enemy within splash tiles of it, more where they crowd.
  blasts.length = 0;
  const CAP = cfg.army.tileCapacity;
  for (const side of SIDES) {
    const foes = s.foe[side];
    const routing = s.broken[side];
    for (let k = 0; k < K; k++) {
      const sp = SPLASH[k];
      if (sp <= 0) continue;
      const R = seeR(k);
      const crews = s.totK[side][k];
      // Crews stand inside the side's box; find each crew tile's target with a sliding-window max.
      const b = totBounds(s, side);
      const cx0 = b ? b[0] : 0;
      const cy0 = b ? b[1] : 0;
      const cx1 = b ? b[2] : size - 1;
      const cy1 = b ? b[3] : size - 1;
      let any = false;
      for (let y = cy0; y <= cy1 && !any; y++)
        for (let i = y * size + cx0, e = y * size + cx1; i <= e; i++)
          if (crews[i] > 0.05 && !routing[i]) {
            any = true;
            break;
          }
      if (!any) continue;
      windowMax(foes, size, R, cx0, cy0, cx1, cy1);
      for (let y = cy0; y <= cy1; y++)
        for (let x = cx0; x <= cx1; x++) {
          const i = y * size + x;
          const n = crews[i];
          if (n <= 0.05 || routing[i]) continue;
          // The most crowded foe tile within R (the first in row order on a tie), if over 1.
          const best = winV[i] > 1 ? winI[i] : -1;
          if (best < 0) continue;
          const blast = (Math.min(n, CAP) * RANGED_DPS[k] * TERRAIN_ATTACK[terrain[i]] * DT * wet) / CAP;
          const bx = best % size;
          const by = (best - bx) / size;
          for (let yy = Math.max(0, by - sp); yy <= Math.min(size - 1, by + sp); yy++)
            for (let xx = Math.max(0, bx - sp); xx <= Math.min(size - 1, bx + sp); xx++) {
              const j = yy * size + xx;
              if (foes[j] > 0) hitFoes(s, side, j, blast);
            }
          if (blasts.length < 400) blasts.push(i, best);
        }
    }
  }

  // Capital towers shoot foes near the capital; foes at the walls damage it.
  const cc = cfg.capital;
  for (const side of SIDES) {
    const st = s.sides[side];
    // No capital until the kingdom is founded: its landing place is just open ground.
    if (st.capitalHp <= 0 || !st.founded) continue;
    const b = s.map.bases[side];
    const enemy = s.foe[side];
    let inTower = 0;
    let atWalls = 0;
    const R = cc.towerRange;
    for (let y = Math.floor(b.y - R); y <= Math.floor(b.y + R); y++)
      for (let x = Math.floor(b.x - R); x <= Math.floor(b.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y);
        if (d > R) continue;
        const v = enemy[y * size + x];
        inTower += v;
        if (d <= cc.radius) atWalls += Math.min(v, F);
      }
    if (inTower > 0) {
      const per = (cc.towerDps * DT) / inTower;
      for (let y = Math.floor(b.y - R); y <= Math.floor(b.y + R); y++)
        for (let x = Math.floor(b.x - R); x <= Math.floor(b.x + R); x++) {
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          if (Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) > R) continue;
          const j = y * size + x;
          if (enemy[j] > 0) hitFoes(s, side, j, per);
        }
    }
    if (atWalls > 0) st.capitalHp = Math.max(0, st.capitalHp - atWalls * cc.damagePerFighter * capitalWallTake(s, side) * DT);
    else st.capitalHp = Math.min(cc.hp * (st.founded ? 1 : cfg.kingdom.campHp), st.capitalHp + cc.regenPerSecond * DT);
  }

  // Free (rebel) towns: their militia shoots soldiers of every side nearby.
  for (const st of s.structures) {
    if (!st.rebel) continue;
    const rc = cfg.rebellion;
    const R = rc.militiaRange;
    const dps = (rc.militiaDpsPer1000People * st.people) / 1000;
    for (const e of SIDES) {
      const enemy = s.tot[e];
      let n = 0;
      for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
        for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) n += enemy[y * size + x];
      if (n <= 0) continue;
      const per = (dps * DT) / n;
      for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
        for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) {
          const j = y * size + x;
          if (enemy[j] <= 0) continue;
          hit(e, j);
          for (let d = 0; d < K; d++) dmg[e][d][j] += per * s.totK[e][d][j];
        }
    }
  }

  // Fort towers shoot foes in range (damage shared over them).
  for (const st of s.structures) {
    if (st.kind === 'town' || st.progress < 1 || st.rebel) continue;
    const fc = cfg.structures[st.kind];
    const enemy = s.foe[st.side];
    const R = fc.towerRange[st.level - 1];
    const towerDps = fc.towerDps[st.level - 1];
    let n = 0;
    for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
      for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) n += enemy[y * size + x];
    if (n <= 0) continue;
    const per = (towerDps * DT) / n;
    for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
      for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) {
        const j = y * size + x;
        if (enemy[j] > 0) hitFoes(s, st.side, j, per);
      }
  }

  // The wild (bandits, undead) and the kingdoms.
  wildFight(s, dmg, nearTot);
  militiaFight(s, dmg);

  // Damage to losses.
  for (const side of SIDES) {
    const ent = s.entrench[side];
    const routing = s.broken[side];
    const routHit = cfg.morale.routDamageTaken;
    const cover = fortCover[side];
    const fortHit = [1, ...cfg.structures.fort.damageTaken];
    const hasCover = cover.length === N;
    const own = s.tot[side];
    const capT = cfg.army.tileCapacity;
    // The underdog holds its own land harder.
    const homeDef = 1 - cfg.spawning.underdog.homeBonus * s.sides[side].underdog;
    const owner = s.owner;
    for (let k = 0; k < K; k++) {
      const d = dmg[side][k];
      const t = s.totK[side][k];
      const lr = lossRatio[side][k];
      const hp = KIND_HP[k];
      const hl = hitList(side);
      const hn = hitCount[side];
      for (let q = 0; q < hn; q++) {
        const i = hl[q];
        if (d[i] <= 0 || t[i] <= 0) continue;
        // Rock: a packed tile holds together and takes less.
        const packed = Math.min(1, Math.max(0, (own[i] / capT - c.rockFrom) / (1 - c.rockFrom)));
        const def =
          TERRAIN_DEFENSE[terrain[i]] * (1 - c.entrenchDefense * ent[i]) * (1 - c.rockDefense * packed) * (routing[i] ? routHit : 1) * (hasCover ? fortHit[cover[i]] : 1) * (owner[i] === side ? homeDef : 1);
        // Flanked: foes pressing from more than one side, or from behind, hit harder.
        const fl = flankSides(s.foe[side], size, i);
        const killed = Math.min(t[i], (d[i] * def * (fl > 1 ? 1 + c.flankDamage * (fl - 1) : 1)) / hp);
        lr[i] = killed / t[i];
      }
    }
  }
}

/** Remove the soldiers lost this tick from every army. */
export function applyLosses(s: SimState): void {
  const size = s.map.size;
  if (deaths.length !== size * size) deaths = new Float32Array(size * size);
  deaths.fill(0);
  const ws = cfg.wounded.share;
  const promoteRate = cfg.kinds.promotePerSecond * DT;
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    let lost = 0;
    let hurt = 0;
    const W = s.wounded[a.side];
    const con = s.contact[a.side];
    let fd = 0;
    for (let k = 0; k < K; k++) {
      if (a.counts[k] <= 0) continue;
      const lr = lossRatio[a.side][k];
      const L = a.layers[k];
      // Soldiers (not workers) are often only wounded: out of the fight, they walk home to heal.
      const w = k === KIND.WORKER ? 0 : ws;
      // Swordsmen and spearmen who live through real fighting may become veterans.
      const promote = k === KIND.SWORD || k === KIND.SPEAR ? promoteRate : 0;
      const V = a.layers[KIND.VETERAN];
      let lostK = 0;
      let upK = 0;
      for (let y = a.y0; y <= a.y1; y++) {
        const row = y * size;
        for (let x = a.x0; x <= a.x1; x++) {
          const i = row + x;
          const r = lr[i];
          if (r <= 0) continue;
          const v = L[i];
          if (v <= 0) continue;
          const kk = v * Math.min(1, r);
          L[i] = v - kk;
          lostK += kk;
          deaths[i] += kk * (1 - w);
          // Killed in a fight (not by hunger or cold): for the chronicle's battles.
          if (con[i] > 0) fd += kk * (1 - w);
          W[i] += kk * w;
          if (promote > 0 && con[i] > 0) {
            const up = (v - kk) * promote;
            L[i] -= up;
            V[i] += up;
            upK += up;
          }
        }
      }
      if (k === KIND.VETERAN && lostK > 0) {
        const sd = s.sides[a.side];
        sd.woundedVets = (sd.woundedVets ?? 0) + lostK * w;
      }
      a.counts[k] -= lostK + upK;
      a.counts[KIND.VETERAN] += upK;
      lost += lostK;
      hurt += lostK * w;
    }
    a.count -= lost;
    s.sides[a.side].lost += lost - hurt;
    if (fd > 0) {
      s.chronicle.fightDead += fd;
      (s.chronicle.fightBy ??= SIDES.map(() => 0))[a.side] += fd;
    }
  }
}
