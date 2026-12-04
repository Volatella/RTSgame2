// Territory, supply, resource nodes, digging in and the end of the match.
//
// Territory: a tile belongs to the side with clearly more soldiers nearby, and
// keeps its owner while nobody is around. Supply: a side's territory joined to
// its capital is "connected"; soldiers within `supplyReach` tiles of connected
// land are in supply. Soldiers out of supply slowly waste away, so a cut-off
// pocket collapses. A node pays only while connected.

import { cfg, DT, TPS } from './config';
import { lossRatio } from './combat';
import { passable, tileOf } from './map';
import type { Side, SimState } from './state';

let infl: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];
let tmp = new Float32Array(0);
let connected: [Uint8Array, Uint8Array] = [new Uint8Array(0), new Uint8Array(0)];
let queue = new Int32Array(0);
let depth = new Int16Array(0);

function boxBlur(src: Float32Array, out: Float32Array, size: number, r: number): void {
  // Horizontal then vertical running sums.
  for (let y = 0; y < size; y++) {
    let acc = 0;
    const row = y * size;
    for (let x = -r; x < size; x++) {
      const xin = x + r;
      if (xin < size) acc += src[row + xin];
      const xout = x - r - 1;
      if (xout >= 0) acc -= src[row + xout];
      if (x >= 0) tmp[row + x] = acc;
    }
  }
  for (let x = 0; x < size; x++) {
    let acc = 0;
    for (let y = -r; y < size; y++) {
      const yin = y + r;
      if (yin < size) acc += tmp[yin * size + x];
      const yout = y - r - 1;
      if (yout >= 0) acc -= tmp[yout * size + x];
      if (y >= 0) out[y * size + x] = acc;
    }
  }
}

export function updateTerritory(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  const t = cfg.territory;
  if (infl[0].length !== N) {
    infl = [new Float32Array(N), new Float32Array(N)];
    tmp = new Float32Array(N);
    connected = [new Uint8Array(N), new Uint8Array(N)];
    queue = new Int32Array(N);
    depth = new Int16Array(N);
  }
  boxBlur(s.tot[0], infl[0], size, t.influenceRadius);
  boxBlur(s.tot[1], infl[1], size, t.influenceRadius);
  const own = s.owner;
  for (let i = 0; i < N; i++) {
    if (!passable(s.map, i)) {
      own[i] = -1;
      continue;
    }
    const a = infl[0][i];
    const b = infl[1][i];
    if (a > t.minInfluence && a > b * t.winRatio) own[i] = 0;
    else if (b > t.minInfluence && b > a * t.winRatio) own[i] = 1;
  }
  for (const side of [0, 1] as const) {
    const base = s.map.bases[side];
    const R = t.capitalRadius;
    if (s.sides[side].capitalHp <= 0) continue;
    for (let y = Math.floor(base.y - R); y <= Math.floor(base.y + R); y++)
      for (let x = Math.floor(base.x - R); x <= Math.floor(base.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const i = y * size + x;
        if (passable(s.map, i) && Math.hypot(x + 0.5 - base.x, y + 0.5 - base.y) <= R) own[i] = side;
      }
  }

  // Supply: flood the side's own land from the capital, then reach a little
  // way past it.
  for (const side of [0, 1] as const) {
    const con = connected[side];
    const sup = s.supplied[side];
    con.fill(0);
    sup.fill(0);
    depth.fill(0);
    if (s.sides[side].capitalHp <= 0) continue;
    const start = tileOf(s.map, s.map.bases[side]);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    con[start] = 1;
    while (head < tail) {
      const i = queue[head++];
      const x = i % size;
      const y = (i - x) / size;
      for (let k = 0; k < 4; k++) {
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
        const ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (con[j] || own[j] !== side) continue;
        con[j] = 1;
        queue[tail++] = j;
      }
    }
    // Reach: breadth-first out from every connected tile, `supplyReach` steps.
    head = 0;
    tail = 0;
    for (let i = 0; i < N; i++)
      if (con[i]) {
        sup[i] = 1;
        queue[tail++] = i;
      }
    while (head < tail) {
      const i = queue[head++];
      if (depth[i] >= t.supplyReach) continue;
      const x = i % size;
      const y = (i - x) / size;
      for (let k = 0; k < 4; k++) {
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
        const ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (sup[j]) continue;
        sup[j] = 1;
        depth[j] = depth[i] + 1;
        queue[tail++] = j;
      }
    }
  }
  for (const n of s.nodes) n.supplied = n.owner >= 0 && connected[n.owner as Side][tileOf(s.map, n)] === 1;

  // Digging in: soldiers that stay on their own land dig in; empty ground fills back in.
  const c = cfg.combat;
  const secs = t.updateEveryTicks / TPS;
  const up = secs / c.entrenchSeconds;
  const down = secs / c.entrenchDecaySeconds;
  for (const side of [0, 1] as const) {
    const e = s.entrench[side];
    const tot = s.tot[side];
    for (let i = 0; i < N; i++) {
      if (tot[i] >= c.entrenchMinSoldiers && own[i] === side) e[i] = Math.min(1, e[i] + up);
      else if (e[i] > 0) e[i] = Math.max(0, e[i] - down);
    }
  }
}

/** Soldiers out of supply waste away (added to this tick's losses). */
export function cutOffLosses(s: SimState): void {
  const N = s.map.size * s.map.size;
  const k = cfg.territory.cutOffLossPerSecond * DT;
  for (const side of [0, 1] as const) {
    const sup = s.supplied[side];
    const tot = s.tot[side];
    const lr = lossRatio[side];
    for (let i = 0; i < N; i++) if (tot[i] > 0 && !sup[i]) lr[i] = 1 - (1 - lr[i]) * (1 - k);
  }
}

export function updateNodes(s: SimState): void {
  const nc = cfg.nodes;
  const size = s.map.size;
  const R = nc.captureRadius;
  for (const n of s.nodes) {
    const str = [0, 0];
    for (let y = Math.floor(n.y - R); y <= Math.floor(n.y + R); y++)
      for (let x = Math.floor(n.x - R); x <= Math.floor(n.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const i = y * size + x;
        str[0] += s.tot[0][i];
        str[1] += s.tot[1][i];
      }
    let taker: -1 | Side = -1;
    if (str[0] >= nc.captureMinSoldiers && str[1] < 1) taker = 0;
    else if (str[1] >= nc.captureMinSoldiers && str[0] < 1) taker = 1;
    if (taker >= 0 && taker !== n.owner) {
      if (n.capSide !== taker) {
        n.capSide = taker;
        n.progress = 0;
      }
      n.progress += DT / nc.captureSeconds;
      if (n.progress >= 1) {
        n.owner = taker;
        n.capSide = -1;
        n.progress = 0;
      }
    } else if (n.progress > 0) {
      n.progress = Math.max(0, n.progress - nc.decayPerSecond * DT);
      if (n.progress === 0) n.capSide = -1;
    }
  }
}

export function checkOutcome(s: SimState): void {
  if (s.outcome) return;
  for (const side of [0, 1] as const)
    if (s.sides[side].capitalHp <= 0) s.outcome = { winner: (1 - side) as Side, tick: s.tick };
}
