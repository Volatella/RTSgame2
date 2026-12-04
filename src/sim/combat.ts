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

import { cfg, DT, K, KIND, KIND_HP, KINDS, TERRAIN_ATTACK, TERRAIN_DEFENSE, TPS } from './config';
import { boxSum } from './grid';
import { kindLayers, type SimState } from './state';
import { fortCover } from './structures';
import { wildFight } from './wild';

let near: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let inRange: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let dmg: [Float32Array[], Float32Array[]] = [[], []];
/** Share of each side's soldiers of each type on a tile lost this tick (combat and cut-off). */
export let lossRatio: [Float32Array[], Float32Array[]] = [[], []];
/** Soldiers (both sides) who died on each tile in the last tick. For drawing only, not part of the state. */
export let deaths = new Float32Array(0);

const VS = KINDS.map((k) => k.vs);
const DPS = KINDS.map((k) => k.dps);
const CHARGE = KINDS.map((k) => k.chargeDps);
const RANGE = KINDS.map((k) => k.range);
const RANGED_DPS = KINDS.map((k) => k.rangedDps);

/** Soldiers per tile per side, in total and per unit type. */
export function sumArmies(s: SimState): void {
  const size = s.map.size;
  for (const side of [0, 1] as const) {
    s.tot[side].fill(0);
    for (let k = 0; k < K; k++) s.totK[side][k].fill(0);
  }
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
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
}

export function fight(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (near[0].length !== N) {
    near = [new Float32Array(N), new Float32Array(N)];
    inRange = [new Float32Array(N), new Float32Array(N)];
    dmg = [kindLayers(N), kindLayers(N)];
    lossRatio = [kindLayers(N), kindLayers(N)];
    deaths = new Float32Array(N);
  }
  const c = cfg.combat;
  const F = cfg.army.frontage;
  const terrain = s.map.terrain;
  const chargeTicks = cfg.kinds.chargeSeconds * TPS;
  boxSum(s.tot[0], near[0], size, 1);
  boxSum(s.tot[1], near[1], size, 1);
  for (const side of [0, 1] as const)
    for (let k = 0; k < K; k++) {
      dmg[side][k].fill(0);
      lossRatio[side][k].fill(0);
    }

  // How long each side has been in contact on each tile (for charges).
  for (const side of [0, 1] as const) {
    const con = s.contact[side];
    const mine = s.tot[side];
    const nearE = near[1 - side];
    for (let i = 0; i < N; i++) {
      if (mine[i] > 0 && nearE[i] > cfg.army.engagedEnemy) {
        if (con[i] < 65535) con[i]++;
      } else con[i] = 0;
    }
  }

  const hitD = new Float64Array(K);
  for (const side of [0, 1] as const) {
    const e = 1 - side;
    const mine = s.tot[side];
    const mineK = s.totK[side];
    const theirs = s.tot[e];
    const theirsK = s.totK[e];
    const nearE = near[e];
    const out = dmg[e];
    const con = s.contact[side];
    const routing = s.broken[side];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const a = mine[i];
        if (a <= 0 || routing[i]) continue;
        const en = nearE[i];
        if (en <= 0) continue;
        // Fighters of each type, scaled down to the frontage.
        const scale = (a > F ? F / a : 1) * TERRAIN_ATTACK[terrain[i]] * DT;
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
            if (theirs[j] <= 0) continue;
            for (let d = 0; d < K; d++) {
              const b = theirsK[d][j];
              if (b > 0) out[d][j] += (hitD[d] * b) / en;
            }
          }
      }
    }

    // Arrows.
    for (let k = 0; k < K; k++) {
      const R = RANGE[k];
      if (R <= 0) continue;
      const shooters = mineK[k];
      boxSum(theirs, inRange[e], size, R);
      const enR = inRange[e];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          const n = shooters[i];
          if (n <= 0 || enR[i] <= 0 || routing[i]) continue;
          const shot = Math.min(n, cfg.army.tileCapacity) * RANGED_DPS[k] * TERRAIN_ATTACK[terrain[i]] * DT;
          const per = shot / enR[i];
          for (let yy = Math.max(0, y - R); yy <= Math.min(size - 1, y + R); yy++)
            for (let xx = Math.max(0, x - R); xx <= Math.min(size - 1, x + R); xx++) {
              const j = yy * size + xx;
              if (theirs[j] <= 0) continue;
              for (let d = 0; d < K; d++) {
                const b = theirsK[d][j];
                if (b > 0) out[d][j] += per * b;
              }
            }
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
    const e = 1 - side;
    const enemy = s.tot[e];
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
          if (enemy[j] <= 0) continue;
          for (let d = 0; d < K; d++) dmg[e][d][j] += per * s.totK[e][d][j];
        }
    }
    if (atWalls > 0) st.capitalHp = Math.max(0, st.capitalHp - atWalls * cc.damagePerFighter * DT);
    else st.capitalHp = Math.min(cc.hp * (st.founded ? 1 : cfg.kingdom.campHp), st.capitalHp + cc.regenPerSecond * DT);
  }

  // Free (rebel) towns: their militia shoots soldiers of both sides nearby.
  for (const st of s.structures) {
    if (!st.rebel) continue;
    const rc = cfg.rebellion;
    const R = rc.militiaRange;
    const dps = (rc.militiaDpsPer1000People * st.people) / 1000;
    for (const e of [0, 1] as const) {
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
          for (let d = 0; d < K; d++) dmg[e][d][j] += per * s.totK[e][d][j];
        }
    }
  }

  // Fort towers shoot enemies in range (damage shared over them).
  for (const st of s.structures) {
    if (st.kind === 'town' || st.progress < 1) continue;
    const fc = cfg.structures[st.kind];
    const e = 1 - st.side;
    const enemy = s.tot[e];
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
        if (enemy[j] <= 0) continue;
        for (let d = 0; d < K; d++) dmg[e][d][j] += per * s.totK[e][d][j];
      }
  }

  // The wild (bandits) and the kingdoms.
  wildFight(s, dmg);

  // Damage to losses.
  for (const side of [0, 1] as const) {
    const ent = s.entrench[side];
    const routing = s.broken[side];
    const routHit = cfg.morale.routDamageTaken;
    const cover = fortCover[side];
    const fortHit = [1, ...cfg.structures.fort.damageTaken];
    const hasCover = cover.length === N;
    const own = s.tot[side];
    const capT = cfg.army.tileCapacity;
    for (let k = 0; k < K; k++) {
      const d = dmg[side][k];
      const t = s.totK[side][k];
      const lr = lossRatio[side][k];
      const hp = KIND_HP[k];
      for (let i = 0; i < N; i++) {
        if (d[i] <= 0 || t[i] <= 0) continue;
        // Rock: a packed tile holds together and takes less.
        const packed = Math.min(1, Math.max(0, (own[i] / capT - c.rockFrom) / (1 - c.rockFrom)));
        const def =
          TERRAIN_DEFENSE[terrain[i]] * (1 - c.entrenchDefense * ent[i]) * (1 - c.rockDefense * packed) * (routing[i] ? routHit : 1) * (hasCover ? fortHit[cover[i]] : 1);
        const killed = Math.min(t[i], (d[i] * def) / hp);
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
  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    let lost = 0;
    let hurt = 0;
    const W = s.wounded[a.side];
    for (let k = 0; k < K; k++) {
      if (a.counts[k] <= 0) continue;
      const lr = lossRatio[a.side][k];
      const L = a.layers[k];
      // Soldiers (not workers) are often only wounded: out of the fight, they walk home to heal.
      const w = k === KIND.WORKER ? 0 : ws;
      let lostK = 0;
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
          W[i] += kk * w;
        }
      }
      a.counts[k] -= lostK;
      lost += lostK;
      hurt += lostK * w;
    }
    a.count -= lost;
    s.sides[a.side].lost += lost - hurt;
  }
}
