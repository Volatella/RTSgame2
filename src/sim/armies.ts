// Army movement, recruiting and the orders that change armies.
//
// Movement is a flow: each tick a share of the soldiers on a tile steps to a
// neighbouring tile that is closer to the flag (the army's distance field).
// A tile has room for `tileCapacity` (cavalry take two places each), shared
// by both sides, so crowds queue, widen and press against each other. Tiles
// holding enemies are never entered: armies stop next to them and fight (see
// combat.ts). All unit types of an army march at the pace of its slowest
// type, so the army stays together; an all-cavalry army is fast.

import { cfg, DT, K, KIND, KIND_COST, KIND_SIZE, KIND_SPEED, seasonAt, TERRAIN_SPEED } from './config';
import { NEIGHBOURS, UNREACHABLE } from './field';
import { boxSum } from './grid';
import { foeBounds, totBox } from './combat';
import { beginMoraleMoves, moraleCount, moraleMass, moraleRout } from './morale';
import { passable, tileOf } from './map';
import { weatherEffect } from './weather';
import { addArmy, fieldTo, garrisonOf, SIDES, type Army, type ArmyMode, type GoalKind, type ShareLevel, type Side, type SimState, type StructureKind } from './state';
import { addStructure } from './structures';

export type Command =
  | { type: 'flag'; side: Side; x: number; y: number; civilian?: boolean; warden?: boolean }
  | { type: 'move'; side: Side; army: number; x: number; y: number; mode: ArmyMode; manual?: boolean }
  | { type: 'release'; side: Side; army: number }
  | { type: 'goal'; side: Side; kind: GoalKind; x: number; y: number }
  | { type: 'build'; side: Side; kind: StructureKind; x: number; y: number }
  | { type: 'remove'; side: Side; id: number }
  | { type: 'share'; side: Side; army: number; level: ShareLevel }
  | { type: 'mix'; side: Side; army: number; mix: number[] }
  | { type: 'split'; side: Side; army: number }
  | { type: 'detach'; side: Side; army: number; kind: number }
  | { type: 'merge'; side: Side; army: number; into: number }
  | { type: 'disband'; side: Side; army: number }
  | { type: 'control'; side: Side; ai: boolean }
  | { type: 'rebellion'; side: Side; on: boolean }
  | { type: 'strength'; side: Side; target: Side; value: number };

/** Radius (in field distance) of the ground an army spreads over at its flag. */
export function zoneRadius(a: Army): number {
  const c = cfg.army;
  return 1 + Math.sqrt(Math.max(a.count, 1) / (Math.PI * c.tileCapacity * c.flowFill * c.zoneFill));
}

/** Tiles per second the army marches at: its slowest type present. */
export function armyPace(a: Army): number {
  let pace = Infinity;
  for (let k = 0; k < K; k++) if (a.counts[k] > Math.max(0.5, a.count * 0.01)) pace = Math.min(pace, KIND_SPEED[k]);
  return pace === Infinity ? KIND_SPEED[0] : pace;
}

// Scratch buffers reused every tick.
let occ = new Float32Array(0);
let next: Float32Array[] = [];
let inRange: Float32Array[] = [];

export function moveArmies(s: SimState): void {
  const season = seasonAt(s.tick);
  // Winter and foul weather slow everyone, crowds and marching blocks alike.
  const slow = cfg.kingdom.seasonMove[season] * weatherEffect(s.tick).move;
  const size = s.map.size;
  const N = size * size;
  if (occ.length !== N || next.length !== K) {
    occ = new Float32Array(N);
    next = Array.from({ length: K }, () => new Float32Array(N));
    inRange = SIDES.map(() => new Float32Array(N));
  }
  // Room taken on each tile, both sides.
  {
    // The totals are zero outside each side's box (sumArmies), so only the boxes are added up
    // (in the same order as over the whole map: the same sums to the last bit).
    occ.fill(0);
    for (const side of SIDES) {
      const t = s.tot[side];
      const b = totBox[side];
      for (let y = b[1]; y <= b[3]; y++) {
        const r1 = y * size + b[2];
        for (let i = y * size + b[0]; i <= r1; i++) occ[i] += t[i];
      }
    }
    for (const side of SIDES) {
      const b = totBox[side];
      for (let k = 0; k < K; k++) {
        const extra = KIND_SIZE[k] - 1;
        if (extra === 0) continue;
        const t = s.totK[side][k];
        for (let y = b[1]; y <= b[3]; y++) {
          const r1 = y * size + b[2];
          for (let i = y * size + b[0]; i <= r1; i++) if (t[i] > 0) occ[i] += t[i] * extra;
        }
      }
    }
  }
  // Enemies within archer range of each tile (per side: the enemies of that side).
  const R = cfg.kinds.archerHoldRange;
  for (const side of SIDES) boxSum(s.foe[side], inRange[side], size, R, foeBounds(s, side));

  beginMoraleMoves(s);
  // Alternate the order armies and tiles are handled each tick, so neither
  // side always gets first pick of free room.
  const flip = (s.tick & 1) === 1;
  const order = flip ? [...s.armies].reverse() : s.armies;
  // Coarse map of where each side has soldiers, to tell which bands are far from any foe.
  const C = 8;
  const cn = Math.ceil(size / C);
  if (presence.length !== SIDES.length || presence[0].length !== cn * cn) presence = SIDES.map(() => new Uint8Array(cn * cn));
  for (const p of presence) p.fill(0);
  for (const a of s.armies) {
    if (a.x0 > a.x1 || a.civilian) continue;
    const p = presence[a.side];
    for (let cy = Math.max(0, Math.floor(a.y0 / C) - 1); cy <= Math.min(cn - 1, Math.floor(a.y1 / C) + 1); cy++)
      for (let cx = Math.max(0, Math.floor(a.x0 / C) - 1); cx <= Math.min(cn - 1, Math.floor(a.x1 / C) + 1); cx++) p[cy * cn + cx] = 1;
  }
  // The wild (bandits, the dead) is everyone's foe.
  if (wildNear.length !== cn * cn) wildNear = new Uint8Array(cn * cn);
  wildNear.fill(0);
  for (const w of s.wilds) {
    if (w.x0 > w.x1) continue;
    for (let cy = Math.max(0, Math.floor(w.y0 / C) - 1); cy <= Math.min(cn - 1, Math.floor(w.y1 / C) + 1); cy++)
      for (let cx = Math.max(0, Math.floor(w.x0 / C) - 1); cx <= Math.min(cn - 1, Math.floor(w.x1 / C) + 1); cx++) wildNear[cy * cn + cx] = 1;
  }
  const far = (a: Army): boolean => {
    for (let cy = Math.max(0, Math.floor(a.y0 / C) - 1); cy <= Math.min(cn - 1, Math.floor(a.y1 / C) + 1); cy++)
      for (let cx = Math.max(0, Math.floor(a.x0 / C) - 1); cx <= Math.min(cn - 1, Math.floor(a.x1 / C) + 1); cx++)
      {
        if (wildNear[cy * cn + cx]) return false;
        for (const e of SIDES) if (s.war[a.side][e] && presence[e][cy * cn + cx]) return false;
      }
    return true;
  };
  for (const a of order) {
    if (a.x0 > a.x1) continue;
    // Far from every foe: move every other tick, twice as far (half the work, same pace).
    let mult = 1;
    if (a.zone) {
      // A crowd: every type walks at its own pace, no marching block.
      moveArmy(s, a, DT * slow, 0, flip);
      refreshArmy(s, a, 1);
      continue;
    }
    if (far(a)) {
      if ((s.tick + a.id) % 2 !== 0) continue;
      mult = 2;
    }
    const step = armyPace(a) * DT * mult * slow;
    const zone = zoneRadius(a);
    marchCentre(s, a, zone);
    moveArmy(s, a, step, zone, flip);
    refreshArmy(s, a, 1);
  }
}

// Cohesion: soldiers ahead of the middle of the marching army slow down and
// those behind hurry, so the army keeps together as a block instead of
// stringing out into a column.
let presence: Uint8Array[] = [];
let wildNear = new Uint8Array(0);
let marchMid = 0;
let marchDepth = 1;
let hist = new Float64Array(0);

function marchCentre(s: SimState, a: Army, zone: number): void {
  const size = s.map.size;
  const F = a.field;
  const B = 1024;
  if (hist.length !== B) hist = new Float64Array(B);
  hist.fill(0);
  let total = 0;
  let maxD = 0;
  for (let y = a.y0; y <= a.y1; y++)
    for (let x = a.x0; x <= a.x1; x++) {
      const i = y * size + x;
      const d = F[i];
      if (d <= zone || d >= UNREACHABLE) continue;
      let v = 0;
      for (let k = 0; k < K; k++) v += a.layers[k][i];
      if (v <= 0) continue;
      const b = Math.min(B - 1, Math.floor(d / 2));
      hist[b] += v;
      total += v;
      if (b > maxD) maxD = b;
    }
  marchMid = 0;
  if (total > 0) {
    let acc = 0;
    for (let b = 0; b <= maxD; b++) {
      acc += hist[b];
      if (acc >= total * 0.5) {
        marchMid = b * 2 + 1;
        break;
      }
    }
  }
  marchDepth = Math.max(3, Math.sqrt(total / cfg.army.tileCapacity) * cfg.army.cohesionDepth);
}

function moveArmy(s: SimState, a: Army, step: number, zone: number, flip: boolean): void {
  const size = s.map.size;
  const terrain = s.map.terrain;
  const c = cfg.army;
  const cap = c.tileCapacity;
  const flagField = a.field;
  const homeField = s.home[a.side];
  const routing = s.broken[a.side];
  const morale = s.morale[a.side];
  const Mm = moraleMass[a.side];
  const Mc = moraleCount[a.side];
  const Mr = moraleRout[a.side];
  const routPace = cfg.morale.routSpeed;
  const road = s.road;
  const traffic = s.traffic;
  const pave = a.paving ? cfg.bands.pavingTraffic : a.zone && a.civilian ? cfg.flow.civilianTraffic : 1;
  const enemy = s.foe[a.side];
  const ranged = inRange[a.side];
  const holdWhenEngaged = a.mode === 'attack';
  const Z = a.zone;
  // Copy the area that can change (bounding box plus one tile) into the scratch buffers.
  const xa = Math.max(0, a.x0 - 1);
  const xb = Math.min(size - 1, a.x1 + 1);
  const ya = Math.max(0, a.y0 - 1);
  const yb = Math.min(size - 1, a.y1 + 1);
  const live: number[] = [];
  for (let k = 0; k < K; k++) {
    if (a.counts[k] <= 0) continue;
    live.push(k);
    const L = a.layers[k];
    const B = next[k];
    for (let y = ya; y <= yb; y++) B.set(L.subarray(y * size + xa, y * size + xb + 1), y * size + xa);
  }
  const pace0 = step;

  for (let yy = a.y0; yy <= a.y1; yy++) {
    const y = flip ? a.y1 - (yy - a.y0) : yy;
    for (let xx = a.x0; xx <= a.x1; xx++) {
      const x = flip ? a.x1 - (xx - a.x0) : xx;
      const i = y * size + x;
      let any = false;
      for (const k of live) if (a.layers[k][i] > 0) {
        any = true;
        break;
      }
      if (!any) continue;
      // Routing soldiers run for their capital instead of the flag.
      const rout = routing[i] === 1;
      const F = rout ? homeField : flagField;
      const d = F[i];
      if (d >= UNREACHABLE) continue;
      // Next to enemies an attacking army stands and fights; archers stop
      // as soon as enemies are within bow range.
      const meleeHold = !rout && holdWhenEngaged && enemyNear(enemy, size, x, y) > c.engagedEnemy;
      const archerHold = !rout && holdWhenEngaged && ranged[i] > c.engagedEnemy;
      if (meleeHold && archerHold) continue;
      const sp = TERRAIN_SPEED[terrain[i]] * ROAD_SPEED[road[i]];
      const inZone = !rout && (Z ? Z[i] < UNREACHABLE && d >= Z[i] - 0.01 : d <= zone);
      // Water and rock: near the enemy soldiers pack to full capacity and keep
      // tight; away from it they march loose, spread wide and stretch out.
      const flow = !rout && ranged[i] <= c.engagedEnemy;
      const capHere = flow ? cap * c.flowFill : cap;
      const mi = morale[i];
      const ri = rout ? 1 : 0;

      // Downhill candidates (outside the zone), shared by every type.
      let n = 0;
      let wsum = 0;
      if (!inZone) {
        for (let k = 0; k < 8; k++) {
          const nx = x + NEIGHBOURS[k][0];
          const ny = y + NEIGHBOURS[k][1];
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          const dj = F[j];
          if (dj >= d || enemy[j] > c.blockingEnemy) continue;
          if (k >= 4 && (F[y * size + nx] >= UNREACHABLE || F[ny * size + x] >= UNREACHABLE)) continue;
          let p = n++;
          while (p > 0 && CAND_D[p - 1] > dj) {
            CAND_J[p] = CAND_J[p - 1];
            CAND_D[p] = CAND_D[p - 1];
            CAND_L[p] = CAND_L[p - 1];
            p--;
          }
          CAND_J[p] = j;
          CAND_D[p] = dj;
          CAND_L[p] = NEIGHBOURS[k][2];
        }
        for (let q = 0; q < n; q++) {
          const w = (d - CAND_D[q]) / CAND_L[q];
          candW[q] = flow ? w : w * w;
          wsum += candW[q];
        }
      }
      const pull = flow ? c.cohesionPull * c.flowCohesion : c.cohesionPull;
      const pace = rout ? routPace : Z ? 1 : Math.min(c.cohesionMax, Math.max(c.cohesionMin, 1 + ((d - marchMid) / marchDepth) * pull));

      for (const k of live) {
        const L = a.layers[k];
        const v = L[i];
        if (v <= 0) continue;
        if (k === KIND.ARCHER || k === KIND.ARTILLERY ? archerHold : meleeHold) continue;
        const B = next[k];
        const room = KIND_SIZE[k];

        if (inZone) {
          // Inside the zone: even out over the zone.
          let rem = v * c.zoneSpreadRate * sp;
          for (let q = 0; q < 4 && rem > 0; q++) {
            const nx = x + NEIGHBOURS[q][0];
            const ny = y + NEIGHBOURS[q][1];
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const j = ny * size + nx;
            if ((Z ? !(Z[j] < UNREACHABLE) : F[j] > zone) || enemy[j] > c.blockingEnemy) continue;
            const diff = occ[i] - occ[j];
            if (diff <= 1) continue;
            const amt = Math.min(rem, (diff * 0.25) / room, v * 0.25);
            B[i] -= amt;
            B[j] += amt;
            carry(Mm, Mc, Mr, i, j, amt, mi, ri);
            occ[i] -= amt * room;
            occ[j] += amt * room;
            rem -= amt;
          }
          continue;
        }

        // Share the step over every downhill neighbour by how steeply it
        // descends, so streams run wide; then give what did not fit to the
        // best ones in order.
        let rem = Math.min(v, v * (Z ? pace0 * KIND_SPEED[k] : pace0) * sp * pace);
        // A crowded tile pushes on into any less crowded downhill tile, so a
        // jam at a gathering point always drains.
        const press = Math.max(capHere, occ[i] - 2 * room);
        if (wsum > 0) {
          const want = rem;
          for (let q = 0; q < n; q++) {
            const j = CAND_J[q];
            const free = (press - occ[j]) / room;
            if (free <= 0) continue;
            const amt = Math.min((want * candW[q]) / wsum / CAND_L[q], free);
            B[i] -= amt;
            B[j] += amt;
            carry(Mm, Mc, Mr, i, j, amt, mi, ri);
            traffic[j] += amt * pave;
            occ[i] -= amt * room;
            occ[j] += amt * room;
            rem -= amt * CAND_L[q];
          }
        }
        for (let q = 0; q < n && rem > 1e-6; q++) {
          const j = CAND_J[q];
          const free = (press - occ[j]) / room;
          if (free <= 0) continue;
          const amt = Math.min(rem / CAND_L[q], free);
          B[i] -= amt;
          B[j] += amt;
          carry(Mm, Mc, Mr, i, j, amt, mi, ri);
            traffic[j] += amt * pave;
          occ[i] -= amt * room;
          occ[j] += amt * room;
          rem -= amt * CAND_L[q];
        }
        // Blocked: spill sideways onto emptier tiles that are no further
        // away, so a column held up at a front widens into a line.
        for (let q = 0; q < 8 && rem > 1e-6; q++) {
          const nx = x + NEIGHBOURS[q][0];
          const ny = y + NEIGHBOURS[q][1];
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          if (F[j] >= UNREACHABLE || F[j] > d + c.spreadSlack || enemy[j] > c.blockingEnemy) continue;
          if (q >= 4 && (F[y * size + nx] >= UNREACHABLE || F[ny * size + x] >= UNREACHABLE)) continue;
          if (occ[j] >= occ[i] * 0.75 || occ[j] >= capHere) continue;
          const amt = Math.min(rem * 0.5, ((occ[i] - occ[j]) * 0.25) / room, (capHere - occ[j]) / room);
          if (amt <= 0) continue;
          B[i] -= amt;
          B[j] += amt;
          carry(Mm, Mc, Mr, i, j, amt, mi, ri);
            traffic[j] += amt * pave;
          occ[i] -= amt * room;
          occ[j] += amt * room;
          rem -= amt;
        }
      }
    }
  }
  for (const k of live) {
    const L = a.layers[k];
    const B = next[k];
    for (let y = ya; y <= yb; y++) L.set(B.subarray(y * size + xa, y * size + xb + 1), y * size + xa);
  }
}

/** Morale (and routing) travels with soldiers who move. */
function carry(M: Float32Array, C: Float32Array, R: Float32Array, i: number, j: number, amt: number, m: number, r: number): void {
  M[i] -= amt * m;
  M[j] += amt * m;
  C[i] -= amt;
  C[j] += amt;
  if (r) {
    R[i] -= amt;
    R[j] += amt;
  }
}

const ROAD_SPEED = Float64Array.from(cfg.roads.speed);
const CAND_J = new Int32Array(8);
const CAND_D = new Float32Array(8);
const CAND_L = new Float32Array(8);
const candW = new Float64Array(8);

/** Weighted centre of an army's soldiers, or its flag when it has none. */
export function armyCentre(s: SimState, a: Army): { x: number; y: number } {
  if (a.x0 > a.x1) return { x: a.x, y: a.y };
  const size = s.map.size;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = a.y0; y <= a.y1; y++)
    for (let x = a.x0; x <= a.x1; x++) {
      const i = y * size + x;
      let v = 0;
      for (let k = 0; k < K; k++) v += a.layers[k][i];
      if (v <= 0) continue;
      n += v;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
    }
  return n > 0 ? { x: sx / n, y: sy / n } : { x: a.x, y: a.y };
}

/** Enemy soldiers on the 3x3 block round (x, y). */
export function enemyNear(enemy: Float32Array, size: number, x: number, y: number): number {
  let e = 0;
  const ya = y > 0 ? y - 1 : 0;
  const yb = y < size - 1 ? y + 1 : y;
  const xa = x > 0 ? x - 1 : 0;
  const xb = x < size - 1 ? x + 1 : x;
  for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) e += enemy[yy * size + xx];
  return e;
}

/**
 * Recount an army, sweep up dust and refresh its bounding box. `grow` widens
 * the area scanned (movement can carry soldiers one tile past the old box).
 */
export function refreshArmy(s: SimState, a: Army, grow: number): void {
  const size = s.map.size;
  const F = a.field;
  const dust = cfg.army.dust;
  // Stragglers catch up once a second per band (bands take turns).
  const straggler = !a.zone && (s.tick + a.id) % 10 === 0 ? cfg.army.straggler : 0;
  const zone = a.zone ? -1 : zoneRadius(a);
  const terrain = s.map.terrain;
  const xa = Math.max(0, a.x0 - grow);
  const xb = Math.min(size - 1, a.x1 + grow);
  const ya = Math.max(0, a.y0 - grow);
  const yb = Math.min(size - 1, a.y1 + grow);
  let x0 = size;
  let y0 = size;
  let x1 = -1;
  let y1 = -1;
  let arrived = 0;
  let hub = -1;
  let hubV = 0;
  if (a.x0 <= a.x1) {
    for (let k = 0; k < K; k++) {
      // Types the army has none of are empty layers: skip them.
      if (a.counts[k] <= 0) {
        a.counts[k] = 0;
        continue;
      }
      const L = a.layers[k];
      let count = 0;
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const i = y * size + x;
          const v = L[i];
          if (v <= 0) continue;
          if (v < dust) {
            L[i] = 0;
            continue;
          }
          if (TERRAIN_SPEED[terrain[i]] <= 0) {
            // Somehow in the water (pushed in at a crowded shore): wade out to the first dry tile beside it.
            let j = -1;
            for (let n = 0; n < 8 && j < 0; n++) {
              const nx = x + NEIGHBOURS[n][0];
              const ny = y + NEIGHBOURS[n][1];
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const q = ny * size + nx;
              if (TERRAIN_SPEED[terrain[q]] > 0) j = q;
            }
            if (j >= 0) {
              L[i] = 0;
              L[j] += v;
              const jx = j % size;
              const jy = (j - jx) / size;
              // Count it now unless the scan will still reach that tile.
              if (j < i || jx < xa || jx > xb || jy > yb) {
                count += v;
                if (F[j] <= zone) arrived += v;
                if (jx < x0) x0 = jx;
                if (jx > x1) x1 = jx;
                if (jy < y0) y0 = jy;
                if (jy > y1) y1 = jy;
              }
              continue;
            }
          }
          if (v < straggler && F[i] > zone && F[i] < UNREACHABLE) {
            // A few stragglers left behind: they catch up with the band (one
            // tile a tick, downhill), so bands leave no long thin trails.
            let j = -1;
            let bd = F[i];
            for (let n = 0; n < 8; n++) {
              const nx = x + NEIGHBOURS[n][0];
              const ny = y + NEIGHBOURS[n][1];
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const q = ny * size + nx;
              if (F[q] < bd) {
                bd = F[q];
                j = q;
              }
            }
            if (j >= 0) {
              L[i] = 0;
              L[j] += v;
              const jx = j % size;
              const jy = (j - jx) / size;
              // Count it now unless the scan will still reach that tile.
              if (j < i || jx < xa || jx > xb || jy > yb) {
                count += v;
                if (F[j] <= zone) arrived += v;
                if (jx < x0) x0 = jx;
                if (jx > x1) x1 = jx;
                if (jy < y0) y0 = jy;
                if (jy > y1) y1 = jy;
              }
              continue;
            }
          }
          count += v;
          if (F[i] <= zone) arrived += v;
          if (v > hubV) {
            hubV = v;
            hub = i;
          }
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      a.counts[k] = count;
    }
  }
  if (x1 < 0) a.counts.fill(0);
  a.x0 = x0;
  a.y0 = y0;
  a.x1 = x1;
  a.y1 = y1;
  a.count = a.counts.reduce((p, q) => p + q, 0);
  a.arrived = arrived;
  a.hub = hub;
  if (a.mode === 'move' && a.count > 0 && arrived >= cfg.army.arrivedShare * a.count) a.mode = 'attack';
}

/** Grow an army's bounding box to include tile (x, y). */
export function include(a: Army, x: number, y: number): void {
  if (a.x0 > a.x1) {
    a.x0 = a.x1 = x;
    a.y0 = a.y1 = y;
    return;
  }
  if (x < a.x0) a.x0 = x;
  if (x > a.x1) a.x1 = x;
  if (y < a.y0) a.y0 = y;
  if (y > a.y1) a.y1 = y;
}

/** New recruits appear round each capital and join armies by their share. */
export function recruit(s: SimState): void {
  const sp = cfg.spawning;
  const size = s.map.size;
  for (const side of SIDES) {
    const st = s.sides[side];
    const rg = cfg.regions;
    // Land pays more the more you hold, but each new tile a little less (no runaway snowball).
    const landRate = rg.landRatePer1000Tiles * Math.pow(st.land / 1000, rg.landExponent);
    let regionRate = 0;
    let capN = sp.baseCap + (rg.landCapPer1000Tiles * st.land) / 1000;
    // Provinces pay by their riches, for the share held and joined to the capital.
    const pv = cfg.provinces;
    s.regions.forEach((r, k) => {
      if (r.held[side] <= 0) return;
      const m = s.map.regions[k];
      const riches = m.food + m.ore + m.timber;
      regionRate += pv.ratePerRiches * riches * r.held[side];
      capN += pv.capPerRiches * riches * r.held[side];
    });
    const townRate = st.townRate;
    capN += st.townCap;
    st.income = [sp.baseRate, landRate, regionRate, townRate];
    // The underdog: a kingdom with less land than the average recruits faster.
    const avgLand = SIDES.reduce((p: number, sd) => p + (s.sides[sd].fallen ? 0 : s.sides[sd].land), 0) / Math.max(1, SIDES.filter((sd) => !s.sides[sd].fallen).length);
    const behind = avgLand > 0 ? Math.max(0, 1 - st.land / avgLand) : 0;
    st.underdog = behind;
    // Difficulty (see cfg.difficulty): a stronger kingdom recruits faster and fields more soldiers.
    const strength = st.strength ?? 1;
    st.rate = (sp.baseRate + landRate + regionRate + townRate) * sp.rateScale * (1 + sp.underdog.recruitBonus * behind) * cfg.kingdom.seasonRecruit[seasonAt(s.tick)] * strength;
    st.cap = Math.min(sp.maxSoldiers, capN) * strength;
    let alive = 0;
    let workers = 0;
    for (const a of s.armies) if (a.side === side) a.civilian ? (workers += a.count) : (alive += a.count);
    st.alive = alive;
    st.workers = workers;
    spawnWorkers(s, side);
    if (alive >= st.cap || st.capitalHp <= 0) continue;
    // The rate is in recruit points; each type costs some points per soldier.
    // Recruits appear at the capital and the kingdom's towns and forts (more
    // at bigger towns) and walk out to wherever they are needed.
    const host = garrisonOf(s, side);
    if (!host) continue;
    const riders = s.armies.find((a) => a.side === side && a.riders);
    const points = st.rate * DT;
    const b = s.map.bases[side];
    const homes: { x: number; y: number; w: number }[] = [];
    if (st.founded) homes.push({ x: b.x, y: b.y, w: 1000 + st.courtPeople });
    for (const t of s.structures)
      if (t.side === side && (t.kind === 'town' || t.kind === 'fort') && t.progress >= 1 && !t.rebel && s.supplied[side][tileOf(s.map, t)])
        homes.push({ x: t.x, y: t.y, w: t.kind === 'town' ? 100 + t.people : 300 });
    if (!homes.length) homes.push({ x: b.x, y: b.y, w: 1 });
    // Waystations near the fronts take in recruitShare of the recruits between them, so reinforcements start closer.
    const dep = (s.depots ?? []).filter((d) => d.side === side && s.supplied[side][tileOf(s.map, d)]);
    if (dep.length) {
      const wo = homes.reduce((p, h) => p + h.w, 0);
      const share = cfg.depots.recruitShare;
      for (const d of dep) homes.push({ x: d.x, y: d.y, w: (wo * share) / (1 - share) / dep.length });
    }
    const wsum = homes.reduce((p, h) => p + h.w, 0);
    let w = 0;
    for (let k = 0; k < K; k++) w += host.mix[k];
    const mix = w > 0 ? host.mix : cfg.kinds.defaultMix;
    if (w <= 0) for (let k = 0; k < K; k++) w += mix[k];
    for (let k = 0; k < K; k++) {
      if (mix[k] <= 0) continue;
      const n = (points * mix[k]) / w / KIND_COST[k];
      // Cavalry join the riders.
      const into = k === KIND.CAVALRY && riders ? riders : host;
      for (const h of homes) {
        const m = (n * h.w) / wsum;
        // Spread over the dry tiles round the home: recruits dropped in a lake could never march out.
        let dry = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (passable(s.map, tileOf(s.map, { x: h.x + dx, y: h.y + dy }))) dry++;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const i = tileOf(s.map, { x: h.x + dx, y: h.y + dy });
            if (dry > 0 && !passable(s.map, i)) continue;
            into.layers[k][i] += m / (dry || 9);
            include(into, i % size, Math.floor(i / size));
          }
      }
      into.counts[k] += n;
      into.count += n;
      st.spawned += n;
    }
  }
}

/**
 * Workers come out of the capital and of every town in supply (more from
 * bigger towns), up to a cap set by the kingdom's people, and join the
 * nearest worker band.
 */
function spawnWorkers(s: SimState, side: Side): void {
  const w = cfg.workers;
  const st = s.sides[side];
  if (st.capitalHp <= 0) return;
  const cap = Math.max(w.minCap, st.people * w.capPerPerson);
  if (st.workers >= cap) return;
  const folk = s.armies.find((a) => a.side === side && a.civilian);
  if (!folk) return;
  const size = s.map.size;
  const add = (x: number, y: number, n: number) => {
    let i = tileOf(s.map, { x, y });
    // Not into the water: then on the home tile itself.
    if (!passable(s.map, i)) i = tileOf(s.map, { x, y: y - 1 });
    folk.layers[KIND.WORKER][i] += n;
    include(folk, i % size, Math.floor(i / size));
    folk.counts[KIND.WORKER] += n;
    folk.count += n;
    st.workers += n;
  };
  const b = s.map.bases[side];
  if (st.founded) add(b.x + 1, b.y, w.capitalPerSecond * DT);
  for (const t of s.structures) {
    if (t.side !== side || t.kind !== 'town' || t.progress < 1 || t.rebel) continue;
    if (!s.supplied[side][tileOf(s.map, t)]) continue;
    add(t.x, t.y + 1, ((w.perSecondPer1000People * t.people) / 1000) * DT);
  }
}

/** Move a share of one army's soldiers into another, where they stand. */
export function transfer(from: Army, into: Army, fraction: number): void {
  if (from.x0 > from.x1) return;
  const size = Math.round(Math.sqrt(from.field.length));
  for (let k = 0; k < K; k++) {
    if (from.counts[k] <= 0) continue;
    const A = from.layers[k];
    const Bl = into.layers[k];
    let moved = 0;
    for (let y = from.y0; y <= from.y1; y++)
      for (let x = from.x0; x <= from.x1; x++) {
        const i = y * size + x;
        const v = A[i];
        if (v <= 0) continue;
        const t = v * fraction;
        A[i] -= t;
        Bl[i] += t;
        moved += t;
        include(into, x, y);
      }
    // Keep the counts exact: empty types are skipped by every pass.
    from.counts[k] -= moved;
    into.counts[k] += moved;
  }
}

export function removeArmy(s: SimState, a: Army): void {
  s.armies.splice(s.armies.indexOf(a), 1);
}

/** Apply one order. Orders for the wrong side or a missing army are ignored. */
export function applyCommand(s: SimState, cmd: Command): void {
  const army = (id: number) => s.armies.find((a) => a.id === id && a.side === cmd.side);
  switch (cmd.type) {
    case 'control':
      s.sides[cmd.side].ai = cmd.ai;
      return;
    case 'rebellion':
      s.rebellion = cmd.on;
      return;
    case 'strength':
      s.sides[cmd.target].strength = Math.max(0.1, Math.min(3, cmd.value));
      return;
    case 'flag': {
      if (s.armies.filter((a) => a.side === cmd.side).length >= cfg.army.maxArmiesPerSide + cfg.workers.maxBands) return;
      const a = addArmy(s, cmd.side, cmd.x, cmd.y);
      if (cmd.civilian) {
        a.civilian = true;
        a.share = 0;
        a.mix = a.mix.map((_, k) => (k === KIND.WORKER ? 1 : 0));
        a.doing = 'Looking for work';
      }
      if (cmd.warden) {
        a.warden = true;
        a.mix = [...cfg.wardens.mix];
        a.doing = 'Wardens on patrol';
      }
      return;
    }
    case 'move': {
      const a = army(cmd.army);
      if (!a || a.zone) return;
      a.x = cmd.x;
      a.y = cmd.y;
      a.mode = cmd.mode;
      if (cmd.manual) {
        a.manual = true;
        a.manualTicks = 0;
        a.doing = 'Following your order';
      }
      a.holdTicks = 0;
      a.field = fieldTo(s, cmd.x, cmd.y);
      refreshArmy(s, a, 0);
      return;
    }
    case 'release': {
      const a = army(cmd.army);
      if (a) a.manual = false;
      return;
    }
    case 'goal': {
      const st = s.sides[cmd.side];
      if (st.goals.length >= cfg.goals.max) return;
      if (cmd.x < 0 || cmd.y < 0 || cmd.x >= s.map.size || cmd.y >= s.map.size) return;
      st.goals.push({ id: s.nextId++, kind: cmd.kind, x: cmd.x, y: cmd.y });
      return;
    }
    case 'build': {
      if (cmd.x < 0 || cmd.y < 0 || cmd.x >= s.map.size || cmd.y >= s.map.size) return;
      addStructure(s, cmd.side, cmd.kind, cmd.x, cmd.y, true);
      return;
    }
    case 'remove': {
      const st = s.sides[cmd.side];
      st.goals = st.goals.filter((g) => g.id !== cmd.id);
      s.structures = s.structures.filter((t) => !(t.id === cmd.id && t.side === cmd.side));
      return;
    }
    case 'share': {
      const a = army(cmd.army);
      if (a && !a.garrison) a.share = cmd.level;
      return;
    }
    case 'mix': {
      const a = army(cmd.army);
      if (!a || cmd.mix.length !== K) return;
      a.mix = cmd.mix.map((v) => Math.max(0, Math.min(cfg.kinds.maxMix, Math.round(v))));
      return;
    }
    case 'split': {
      const a = army(cmd.army);
      if (!a || a.count < 2) return;
      if (s.armies.filter((b) => b.side === cmd.side).length >= cfg.army.maxArmiesPerSide) return;
      const b = addArmy(s, cmd.side, a.x, a.y);
      b.share = 0;
      b.mix = [...a.mix];
      b.civilian = a.civilian;
      b.warden = a.warden;
      transfer(a, b, 0.5);
      refreshArmy(s, a, 0);
      refreshArmy(s, b, 0);
      return;
    }
    case 'detach': {
      // Every soldier of one type leaves to form a new army, where they stand.
      const a = army(cmd.army);
      if (!a || cmd.kind < 0 || cmd.kind >= K || a.counts[cmd.kind] < 1) return;
      if (s.armies.filter((b) => b.side === cmd.side).length >= cfg.army.maxArmiesPerSide) return;
      const b = addArmy(s, cmd.side, a.x, a.y);
      b.share = 0;
      b.mix = b.mix.map((_, k) => (k === cmd.kind ? 1 : 0));
      const size = s.map.size;
      const A = a.layers[cmd.kind];
      const Bl = b.layers[cmd.kind];
      for (let y = a.y0; y <= a.y1; y++)
        for (let x = a.x0; x <= a.x1; x++) {
          const i = y * size + x;
          if (A[i] <= 0) continue;
          Bl[i] = A[i];
          A[i] = 0;
          include(b, x, y);
        }
      refreshArmy(s, a, 0);
      refreshArmy(s, b, 0);
      return;
    }
    case 'merge': {
      const a = army(cmd.army);
      const b = army(cmd.into);
      if (!a || !b || a === b || a.garrison) return;
      transfer(a, b, 1);
      removeArmy(s, a);
      refreshArmy(s, b, 0);
      return;
    }
    case 'disband': {
      const a = army(cmd.army);
      if (!a || a.garrison) return;
      const g = garrisonOf(s, cmd.side);
      transfer(a, g, 1);
      removeArmy(s, a);
      refreshArmy(s, g, 0);
      return;
    }
  }
}
