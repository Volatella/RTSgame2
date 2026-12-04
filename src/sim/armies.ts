// Army movement, recruiting and the orders that change armies.
//
// Movement is a flow: each tick a share of the soldiers on a tile steps to a
// neighbouring tile that is closer to the flag (the army's distance field).
// A tile holds at most `tileCapacity` soldiers of both sides together, so
// crowds queue, widen and press against each other. Tiles holding enemies are
// never entered: armies stop next to them and fight (see combat.ts).

import { cfg, DT, TERRAIN_SPEED } from './config';
import { buildField, NEIGHBOURS, UNREACHABLE } from './field';
import { tileOf } from './map';
import { addArmy, garrisonOf, type Army, type ArmyMode, type ShareLevel, type Side, type SimState } from './state';

export type Command =
  | { type: 'flag'; side: Side; x: number; y: number }
  | { type: 'move'; side: Side; army: number; x: number; y: number; mode: ArmyMode }
  | { type: 'share'; side: Side; army: number; level: ShareLevel }
  | { type: 'split'; side: Side; army: number }
  | { type: 'merge'; side: Side; army: number; into: number }
  | { type: 'disband'; side: Side; army: number }
  | { type: 'control'; side: Side; ai: boolean };

/** Radius (in field distance) of the ground an army spreads over at its flag. */
export function zoneRadius(a: Army): number {
  const c = cfg.army;
  return 1 + Math.sqrt(Math.max(a.count, 1) / (Math.PI * c.tileCapacity * c.zoneFill));
}

// Scratch buffer reused every tick: soldiers of both sides per tile.
let occ = new Float32Array(0);

export function moveArmies(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (occ.length !== N) occ = new Float32Array(N);
  const t0 = s.tot[0];
  const t1 = s.tot[1];
  for (let i = 0; i < N; i++) occ[i] = t0[i] + t1[i];
  const terrain = s.map.terrain;
  const c = cfg.army;
  const cap = c.tileCapacity;
  const step = c.speedTilesPerSecond * DT;

  // Scratch for the downhill candidates of one tile.
  const candJ = new Int32Array(8);
  const candD = new Float32Array(8);
  const candL = new Float32Array(8);

  for (const a of s.armies) {
    if (a.x0 > a.x1) continue;
    const L = a.layer;
    const B = a.back;
    const F = a.field;
    const enemy = s.tot[1 - a.side];
    B.set(L);
    const zone = zoneRadius(a);
    const holdWhenEngaged = a.mode === 'attack';

    for (let y = a.y0; y <= a.y1; y++) {
      for (let x = a.x0; x <= a.x1; x++) {
        const i = y * size + x;
        const v = L[i];
        if (v <= 0) continue;
        const d = F[i];
        if (d >= UNREACHABLE) continue;

        // Next to enemies: an attacking army stands and fights.
        if (holdWhenEngaged && enemyNear(enemy, size, x, y) > c.engagedEnemy) continue;
        const sp = TERRAIN_SPEED[terrain[i]];

        if (d <= zone) {
          // Inside the zone: even out over the zone.
          let rem = v * c.zoneSpreadRate * sp;
          for (let k = 0; k < 4 && rem > 0; k++) {
            const nx = x + NEIGHBOURS[k][0];
            const ny = y + NEIGHBOURS[k][1];
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const j = ny * size + nx;
            if (F[j] > zone || enemy[j] > c.blockingEnemy) continue;
            const diff = occ[i] - occ[j];
            if (diff <= 1) continue;
            const amt = Math.min(rem, diff * 0.25, v * 0.25);
            B[i] -= amt;
            B[j] += amt;
            occ[i] -= amt;
            occ[j] += amt;
            rem -= amt;
          }
          continue;
        }

        // Outside the zone: step downhill, best neighbour first.
        let n = 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + NEIGHBOURS[k][0];
          const ny = y + NEIGHBOURS[k][1];
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          const dj = F[j];
          if (dj >= d || enemy[j] > c.blockingEnemy) continue;
          if (k >= 4 && (F[y * size + nx] >= UNREACHABLE || F[ny * size + x] >= UNREACHABLE)) continue;
          // insertion sort by distance
          let p = n++;
          while (p > 0 && candD[p - 1] > dj) {
            candJ[p] = candJ[p - 1];
            candD[p] = candD[p - 1];
            candL[p] = candL[p - 1];
            p--;
          }
          candJ[p] = j;
          candD[p] = dj;
          candL[p] = NEIGHBOURS[k][2];
        }
        let rem = v * step * sp;
        for (let q = 0; q < n && rem > 1e-6; q++) {
          const j = candJ[q];
          const free = cap - occ[j];
          if (free <= 0) continue;
          const amt = Math.min(rem / candL[q], free);
          B[i] -= amt;
          B[j] += amt;
          occ[i] -= amt;
          occ[j] += amt;
          rem -= amt * candL[q];
        }
        // Blocked: spill sideways onto emptier tiles that are no further
        // away, so a column held up at a front widens into a line.
        if (rem > 1e-6) {
          for (let k = 0; k < 8 && rem > 1e-6; k++) {
            const nx = x + NEIGHBOURS[k][0];
            const ny = y + NEIGHBOURS[k][1];
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const j = ny * size + nx;
            if (F[j] >= UNREACHABLE || F[j] > d + 1 || enemy[j] > c.blockingEnemy) continue;
            if (k >= 4 && (F[y * size + nx] >= UNREACHABLE || F[ny * size + x] >= UNREACHABLE)) continue;
            if (occ[j] >= occ[i] * 0.75 || occ[j] >= cap) continue;
            const amt = Math.min(rem * 0.5, (occ[i] - occ[j]) * 0.25, cap - occ[j]);
            if (amt <= 0) continue;
            B[i] -= amt;
            B[j] += amt;
            occ[i] -= amt;
            occ[j] += amt;
            rem -= amt;
          }
        }
      }
    }
    const tmp = a.layer;
    a.layer = a.back;
    a.back = tmp;
    refreshArmy(s, a, 1);
  }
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
  const L = a.layer;
  const F = a.field;
  const dust = cfg.army.dust;
  const zone = zoneRadius(a);
  const xa = Math.max(0, a.x0 - grow);
  const xb = Math.min(size - 1, a.x1 + grow);
  const ya = Math.max(0, a.y0 - grow);
  const yb = Math.min(size - 1, a.y1 + grow);
  let x0 = size;
  let y0 = size;
  let x1 = -1;
  let y1 = -1;
  let count = 0;
  let arrived = 0;
  if (a.x0 <= a.x1) {
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const i = y * size + x;
        const v = L[i];
        if (v <= 0) continue;
        if (v < dust) {
          L[i] = 0;
          continue;
        }
        count += v;
        if (F[i] <= zone) arrived += v;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  a.x0 = x0;
  a.y0 = y0;
  a.x1 = x1;
  a.y1 = y1;
  a.count = count;
  a.arrived = arrived;
  if (a.mode === 'move' && count > 0 && arrived >= cfg.army.arrivedShare * count) a.mode = 'attack';
}

/** Grow an army's bounding box to include tile (x, y). */
function include(a: Army, x: number, y: number): void {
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
  for (const side of [0, 1] as const) {
    const st = s.sides[side];
    let held = 0;
    for (const n of s.nodes) if (n.owner === side && n.supplied) held++;
    st.rate = sp.baseRate + sp.perNodeRate * held;
    st.cap = sp.baseCap + sp.perNodeCap * held;
    let alive = 0;
    for (const a of s.armies) if (a.side === side) alive += a.count;
    st.alive = alive;
    if (alive >= st.cap || st.capitalHp <= 0) continue;
    const amount = st.rate * DT;
    let total = 0;
    for (const a of s.armies) if (a.side === side && !a.garrison) total += sp.shareWeights[a.share];
    const b = s.map.bases[side];
    const give = (a: Army, n: number) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const i = tileOf(s.map, { x: b.x + dx, y: b.y + dy });
          a.layer[i] += n / 9;
          include(a, i % size, Math.floor(i / size));
        }
      a.count += n;
    };
    if (total <= 0) give(garrisonOf(s, side), amount);
    else for (const a of s.armies) if (a.side === side && !a.garrison && a.share > 0) give(a, (amount * sp.shareWeights[a.share]) / total);
    st.spawned += amount;
  }
}

/** Move a share of one army's soldiers into another, where they stand. */
export function transfer(from: Army, into: Army, fraction: number): void {
  if (from.x0 > from.x1) return;
  const size = Math.round(Math.sqrt(from.layer.length));
  for (let y = from.y0; y <= from.y1; y++)
    for (let x = from.x0; x <= from.x1; x++) {
      const i = y * size + x;
      const v = from.layer[i];
      if (v <= 0) continue;
      const t = v * fraction;
      from.layer[i] -= t;
      into.layer[i] += t;
      include(into, x, y);
    }
  into.count += from.count * fraction;
  from.count -= from.count * fraction;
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
    case 'flag': {
      if (s.armies.filter((a) => a.side === cmd.side).length >= cfg.army.maxArmiesPerSide) return;
      addArmy(s, cmd.side, cmd.x, cmd.y);
      return;
    }
    case 'move': {
      const a = army(cmd.army);
      if (!a) return;
      a.x = cmd.x;
      a.y = cmd.y;
      a.mode = cmd.mode;
      buildField(s.map, cmd.x, cmd.y, a.field);
      refreshArmy(s, a, 0);
      return;
    }
    case 'share': {
      const a = army(cmd.army);
      if (a && !a.garrison) a.share = cmd.level;
      return;
    }
    case 'split': {
      const a = army(cmd.army);
      if (!a || a.count < 2) return;
      if (s.armies.filter((b) => b.side === cmd.side).length >= cfg.army.maxArmiesPerSide) return;
      const b = addArmy(s, cmd.side, a.x, a.y);
      b.share = 0;
      transfer(a, b, 0.5);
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
