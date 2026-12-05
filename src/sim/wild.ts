// The wild: a third force that belongs to no kingdom. For now, bandits.
//
// A wild band is one density layer with a camp. It fights anyone on the
// tiles next to it (both kingdoms), walks down a distance field like an
// army, and thinks every few seconds:
//  - deserters who meet a much bigger band of their old kingdom rejoin it;
//  - when soldiers near them clearly outnumber them, they run for their camp;
//  - big enough, they raid the richest town in reach (most people, fewest
//    guards): they steal people (some of whom join them) and burn the farms
//    they stand on;
//  - otherwise they wait at their camp, where outlaws slowly join them.
// Bandits come from two places: soldiers routing far from home desert, and
// now and then an outlaw camp appears in rough land between the kingdoms.
// Cost: work only over each band's bounding box, plus two box sums a tick
// while any wild band exists.

import { include } from './armies';
import { cfg, DT, K, KINDS, T, TERRAIN_SPEED, TPS } from './config';
import { NEIGHBOURS } from './field';
import { boxSum } from './grid';
import { passable, tileOf } from './map';
import { nextFloat } from './rng';
import { fieldTo, KINGDOM_NAMES, SIDES, type Army, type Side, type SimState, type WildBand, type WildKind } from './state';
import { maxHp, structureName } from './structures';
import { chronicle, nearPlace } from './chronicle';
import { hit } from './hits';

const KIND_DPS = Float64Array.from(KINDS.map((k) => k.dps));

let scratch = new Float32Array(0);
let q = new Float32Array(0);
let qs = new Float32Array(0);
let p = new Float32Array(0);
let ps = new Float32Array(0);
let hpTot = new Float32Array(0);

function grow(N: number): void {
  if (scratch.length === N) return;
  scratch = new Float32Array(N);
  q = new Float32Array(N);
  qs = new Float32Array(N);
  p = new Float32Array(N);
  ps = new Float32Array(N);
  hpTot = new Float32Array(N);
}

export function kindCfg(kind: WildKind, breed = -1): { hp: number; dps: number; speed: number; name: string; symbol: string } {
  switch (kind) {
    case 'undead':
      return cfg.wild.undead;
    case 'monster':
      return { ...cfg.wild.monster, ...(cfg.wild.beasts.breeds[breed] ?? {}) };
    default:
      return cfg.wild.bandit;
  }
}

export function addWild(s: SimState, kind: WildKind, x: number, y: number, from: number): WildBand {
  const N = s.map.size * s.map.size;
  const w: WildBand = {
    id: s.nextId++,
    kind,
    layer: new Float32Array(N),
    x0: 1,
    y0: 1,
    x1: 0,
    y1: 0,
    count: 0,
    homeX: Math.floor(x) + 0.5,
    homeY: Math.floor(y) + 0.5,
    x: Math.floor(x) + 0.5,
    y: Math.floor(y) + 0.5,
    field: fieldTo(s, x, y),
    from,
    breed: -1,
    doing: 'Making camp',
    raid: -1,
    raidTicks: 0,
  };
  s.wilds.push(w);
  return w;
}

function includeWild(w: WildBand, x: number, y: number): void {
  if (w.x0 > w.x1) {
    w.x0 = w.x1 = x;
    w.y0 = w.y1 = y;
    return;
  }
  if (x < w.x0) w.x0 = x;
  if (x > w.x1) w.x1 = x;
  if (y < w.y0) w.y0 = y;
  if (y > w.y1) w.y1 = y;
}

/** Put `n` wild fighters on and round a tile. */
export function place(s: SimState, w: WildBand, x: number, y: number, n: number): void {
  const size = s.map.size;
  const cells: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = tileOf(s.map, { x: x + dx, y: y + dy });
      if (passable(s.map, i)) cells.push(i);
    }
  if (!cells.length) cells.push(tileOf(s.map, { x, y }));
  for (const i of cells) {
    w.layer[i] += n / cells.length;
    includeWild(w, i % size, Math.floor(i / size));
  }
  w.count += n;
}

/** Rebuild the per-tile wild total, each band's count and bounds. */
export function sumWild(s: SimState): void {
  const size = s.map.size;
  const W = s.wildTot;
  W.fill(0);
  for (const w of s.wilds) {
    if (w.x0 > w.x1) {
      w.count = 0;
      continue;
    }
    let n = 0;
    let x0 = size;
    let y0 = size;
    let x1 = -1;
    let y1 = -1;
    for (let y = w.y0; y <= w.y1; y++)
      for (let x = w.x0; x <= w.x1; x++) {
        const i = y * size + x;
        const v = w.layer[i];
        if (v <= 0) continue;
        if (v < 1e-3) {
          w.layer[i] = 0;
          continue;
        }
        n += v;
        W[i] += v;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    w.count = n;
    w.x0 = x0;
    w.y0 = y0;
    w.x1 = x1;
    w.y1 = y1;
  }
}

/**
 * The wild and the kingdoms fight. Adds the wild's damage to the kingdoms'
 * damage layers (turned into losses with everything else) and takes the
 * wild's own losses at once. Called from `fight`.
 */
const wildBox = new Int32Array(4);
const wildGrown = new Int32Array(4);

export function wildFight(s: SimState, dmg: Float32Array[][], nearTot?: Float32Array[]): void {
  if (!s.wilds.length) return;
  const size = s.map.size;
  const N = size * size;
  grow(N);
  const W = s.wildTot;
  // Every wild fighter is inside this box (the union of the bands' boxes); `wg` is it grown by one.
  const wb = wildBox;
  wb[0] = size;
  wb[1] = size;
  wb[2] = -1;
  wb[3] = -1;
  for (const w of s.wilds) {
    if (w.x0 > w.x1) continue;
    wb[0] = Math.min(wb[0], w.x0);
    wb[1] = Math.min(wb[1], w.y0);
    wb[2] = Math.max(wb[2], w.x1);
    wb[3] = Math.max(wb[3], w.y1);
  }
  const wg = wildGrown;
  wg[0] = Math.max(0, wb[0] - 1);
  wg[1] = Math.max(0, wb[1] - 1);
  wg[2] = Math.min(size - 1, wb[2] + 1);
  wg[3] = Math.min(size - 1, wb[3] + 1);
  if (wb[0] > wb[2]) wg[0] = size;
  // Kingdom soldiers next to wild ones: what they hit is spread over the wild tiles round them.
  boxSum(W, scratch, size, 1, wb); // wild within one tile
  q.fill(0);
  p.fill(0);
  hpTot.fill(0);
  let any = false;
  for (let j = 0; j < N; j++) {
    if (scratch[j] <= 0) continue;
    let hit = 0;
    for (const e of SIDES) {
      if (s.tot[e][j] <= 0 || s.broken[e][j]) continue;
      for (let k = 0; k < K; k++) hit += s.totK[e][k][j] * KIND_DPS[k];
    }
    if (hit > 0) {
      q[j] = (hit * DT) / scratch[j];
      any = true;
    }
  }
  // Wardens know this work: their blows on wild fighters count vsWild times.
  const extra = cfg.wardens.vsWild - 1;
  if (extra > 0)
    for (const a of s.armies) {
      if (!a.warden || a.x0 > a.x1) continue;
      for (let y = a.y0; y <= a.y1; y++)
        for (let x = a.x0; x <= a.x1; x++) {
          const j = y * size + x;
          if (scratch[j] <= 0 || s.broken[a.side][j]) continue;
          let hit = 0;
          for (let k = 0; k < K; k++) hit += a.layers[k][j] * KIND_DPS[k];
          if (hit > 0) {
            q[j] += (extra * hit * DT) / scratch[j];
            any = true;
          }
        }
    }
  for (const w of s.wilds) {
    if (w.x0 > w.x1) continue;
    const c = kindCfg(w.kind, w.breed);
    for (let y = w.y0; y <= w.y1; y++)
      for (let x = w.x0; x <= w.x1; x++) {
        const i = y * size + x;
        const v = w.layer[i];
        if (v <= 0) continue;
        p[i] += v * c.dps * DT;
        hpTot[i] += v * c.hp;
      }
  }
  // Wild hits: spread over the kingdom soldiers within one tile.
  const all = scratch; // reused: soldiers of every side within one tile
  if (nearTot && nearTot.length === 3 && nearTot[0].length === N) {
    // The same sums fight() made this tick, one per side; only wild tiles need them.
    const [n0, n1, n2] = nearTot;
    for (let i = 0; i < N; i++) {
      if (p[i] <= 0) continue;
      const a = n0[i] + n1[i] + n2[i];
      if (a > 0) p[i] /= a;
      else p[i] = 0;
    }
  } else {
    for (let i = 0; i < N; i++) qs[i] = s.tot[0][i] + s.tot[1][i] + s.tot[2][i];
    boxSum(qs, all, size, 1);
    for (let i = 0; i < N; i++) {
      if (p[i] <= 0) continue;
      if (all[i] > 0) p[i] /= all[i];
      else p[i] = 0;
    }
  }
  boxSum(p, ps, size, 1, wb);
  for (const e of SIDES) {
    const t = s.tot[e];
    for (let j = 0; j < N; j++) {
      if (ps[j] <= 0 || t[j] <= 0) continue;
      hit(e, j);
      for (let k = 0; k < K; k++) dmg[e][k][j] += ps[j] * s.totK[e][k][j];
    }
  }
  // Wild losses.
  if (!any) return;
  boxSum(q, qs, size, 1, wg);
  for (const w of s.wilds) {
    if (w.x0 > w.x1) continue;
    for (let y = w.y0; y <= w.y1; y++)
      for (let x = w.x0; x <= w.x1; x++) {
        const i = y * size + x;
        const v = w.layer[i];
        if (v <= 0 || qs[i] <= 0) continue;
        // Damage on this tile = its wild fighters × what each takes; share by hp.
        const r = Math.min(1, (qs[i] * W[i]) / hpTot[i]);
        w.layer[i] = v * (1 - r);
      }
  }
}

/** Soldiers at war with a side within r tiles of a point. */
function foesNear(s: SimState, side: Side, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) n += s.foe[side][y * size + x];
  return n;
}

/** Soldiers of a side (or of every side) within r tiles of a point. */
function soldiersNear(s: SimState, side: Side | -1, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) {
      const i = y * size + x;
      n += side < 0 ? s.tot[0][i] + s.tot[1][i] + s.tot[2][i] : s.tot[side as Side][i];
    }
  return n;
}

export function wildCentre(s: SimState, w: WildBand): { x: number; y: number } {
  const size = s.map.size;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = w.y0; y <= w.y1; y++)
    for (let x = w.x0; x <= w.x1; x++) {
      const v = w.layer[y * size + x];
      if (v <= 0) continue;
      n += v;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
    }
  return n > 0 ? { x: sx / n, y: sy / n } : { x: w.x, y: w.y };
}

function go(s: SimState, w: WildBand, x: number, y: number, doing: string): void {
  w.doing = doing;
  const tx = Math.floor(x) + 0.5;
  const ty = Math.floor(y) + 0.5;
  if (tx === w.x && ty === w.y) return;
  w.x = tx;
  w.y = ty;
  w.field = fieldTo(s, tx, ty);
}

export function updateWild(s: SimState): void {
  const c = cfg.wild;
  const size = s.map.size;
  const N = size * size;
  grow(N);
  if ((s.tick + 53) % (c.deserters.checkEverySeconds * TPS) === 0) desert(s);
  if (s.tick >= c.outlaws.firstAfterSeconds * TPS && s.tick % (c.outlaws.everySeconds * TPS) === 0) outlaws(s);
  if (s.tick >= c.beasts.firstAfterSeconds * TPS && (s.tick + 17) % (c.beasts.everySeconds * TPS) === 0) beasts(s);
  const think = s.tick % (c.thinkEverySeconds * TPS) === 0;
  for (const w of [...s.wilds]) {
    if (w.count < c.minCount) {
      if (w.kind === 'monster') {
        const place = nearPlace(s, w.homeX, w.homeY, cfg.wild.beasts.maxDistance);
        chronicle(s, 'wild', `The ${kindCfg(w.kind, w.breed).name.toLowerCase()} of the den beyond ${place || 'the borders'} are hunted down.`, w.homeX, w.homeY);
      }
      s.wilds.splice(s.wilds.indexOf(w), 1);
      continue;
    }
    if (think) brain(s, w);
    raid(s, w);
    move(s, w);
  }
}

/** Every few seconds: rejoin, flee, raid or wait. */
function brain(s: SimState, w: WildBand): void {
  const r = cfg.wild.raid;
  const at = wildCentre(s, w);
  // Deserters meeting a much bigger band of their old kingdom go back to it.
  if (w.from >= 0) {
    const side = w.from as Side;
    const own = soldiersNear(s, side, at.x, at.y, cfg.wild.rejoin.radius);
    const foe = foesNear(s, side, at.x, at.y, cfg.wild.rejoin.radius);
    if (own >= cfg.wild.rejoin.odds * w.count && foe < 1) {
      let best: Army | null = null;
      let bd = Infinity;
      for (const a of s.armies) {
        if (a.side !== side || a.civilian) continue;
        const d = Math.hypot(a.x - at.x, a.y - at.y);
        if (d < bd) {
          bd = d;
          best = a;
        }
      }
      if (best) {
        const n = w.count;
        for (let y = w.y0; y <= w.y1; y++)
          for (let x = w.x0; x <= w.x1; x++) {
            const i = y * s.map.size + x;
            const v = w.layer[i];
            if (v <= 0) continue;
            best.layers[0][i] += v;
            best.counts[0] += v;
            best.count += v;
            include(best, x, y);
            w.layer[i] = 0;
          }
        w.x0 = 1;
        w.x1 = 0;
        w.count = 0;
        s.events.push({ side, text: `${Math.round(n)} deserters came back to the ranks.`, x: at.x, y: at.y });
        return;
      }
    }
  }
  // Outnumbered: run for the camp.
  if (soldiersNear(s, -1, at.x, at.y, r.fleeRadius) > (w.kind === 'monster' ? cfg.wild.beasts.fleeOdds : r.fleeOdds) * w.count) {
    w.raid = -1;
    go(s, w, w.homeX, w.homeY, w.kind === 'monster' ? 'Slinking back to their den' : 'Running for their camp');
    return;
  }
  // Keep raiding while the town is worth it.
  // Bandits holding a town stay there.
  if (s.structures.some((t) => t.bandits && t.x === w.homeX && t.y === w.homeY)) {
    go(s, w, w.homeX, w.homeY, 'Holding their town');
    return;
  }
  const cur = s.structures.find((t) => t.id === w.raid);
  if (cur && cur.people > 50 && !cur.rebel) {
    go(s, w, cur.x, cur.y, `Raiding the ${structureName(cur)}`);
    return;
  }
  w.raid = -1;
  if (w.count >= r.minCount) {
    let best = null;
    let bestScore = 0;
    for (const t of s.structures) {
      if (t.kind !== 'town' || t.progress < 1 || t.rebel || t.people < 100) continue;
      const d = Math.hypot(t.x - at.x, t.y - at.y);
      if (d > r.range) continue;
      const guards = soldiersNear(s, t.side, t.x, t.y, 4);
      if (guards > w.count * r.fleeOdds) continue;
      const score = t.people / (1 + guards / r.guardPer) / (10 + d);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    if (best) {
      w.raid = best.id;
      go(s, w, best.x, best.y, `Raiding the ${structureName(best)}`);
      s.events.push({ side: best.side, text: `${kindCfg(w.kind, w.breed).name} are raiding your ${structureName(best)}!`, x: best.x, y: best.y });
      return;
    }
  }
  go(s, w, w.homeX, w.homeY, w.kind === 'monster' ? 'Prowling round their den' : 'Lying low in their camp');
}

/** At the town: steal people (some join), burn the farms underfoot; at camp: outlaws join. */
function raid(s: SimState, w: WildBand): void {
  const r = cfg.wild.raid;
  const size = s.map.size;
  if (w.raid >= 0) {
    const t = s.structures.find((q) => q.id === w.raid);
    if (!t) return;
    let close = 0;
    const cx = Math.floor(t.x);
    const cy = Math.floor(t.y);
    for (let y = Math.max(w.y0, cy - 3); y <= Math.min(w.y1, cy + 3); y++)
      for (let x = Math.max(w.x0, cx - 3); x <= Math.min(w.x1, cx + 3); x++) close += w.layer[y * size + x];
    if (close > 1) {
      const stolen = Math.min(t.people, close * r.stealPerBanditPerSecond * DT);
      t.people -= stolen;
      // Bandits gain recruits; beasts eat what they take.
      if (w.count < r.max && w.kind !== 'monster') place(s, w, t.x, t.y, stolen * r.joinShare);
      // Unopposed long enough, they take the town over.
      if (soldiersNear(s, t.side, t.x, t.y, 4) < r.guardedBelow) w.raidTicks++;
      else w.raidTicks = 0;
      if (w.raidTicks >= r.takeTownAfterSeconds * TPS && !t.rebel && w.kind === 'bandit') {
        t.rebel = true;
        t.bandits = true;
        t.hp = maxHp(t);
        w.homeX = t.x;
        w.homeY = t.y;
        w.raid = -1;
        w.raidTicks = 0;
        go(s, w, t.x, t.y, 'Holding their town');
        chronicle(s, 'wild', `Bandits seize ${t.name || 'a town'} from ${KINGDOM_NAMES[t.side]}.`, t.x, t.y, t.side as Side);
        s.events.push({ side: t.side, text: `Bandits have taken your ${structureName(t)}! It is a bandit town now.`, x: t.x, y: t.y });
        for (const o of SIDES) if (o !== t.side) s.events.push({ side: o, text: `Bandits have taken an enemy ${structureName(t)}.`, x: t.x, y: t.y });
      }
    }
    for (let y = w.y0; y <= w.y1; y++)
      for (let x = w.x0; x <= w.x1; x++) {
        const i = y * size + x;
        if (w.layer[i] > 1 && s.farm[i] >= 0) s.farm[i] = -1;
      }
  } else if (w.kind === 'monster') {
    const b = cfg.wild.beasts;
    if (w.count < b.most && Math.hypot(w.x - w.homeX, w.y - w.homeY) < 1) place(s, w, w.homeX, w.homeY, b.growPerSecond * DT);
  } else if (w.count < r.max && Math.hypot(w.x - w.homeX, w.y - w.homeY) < 1) place(s, w, w.homeX, w.homeY, r.growPerSecond * DT);
}

/** Walk down the band's field; stand and fight next to soldiers; spread when a tile is full. */
function move(s: SimState, w: WildBand): void {
  if (w.x0 > w.x1) return;
  const size = s.map.size;
  const F = w.field;
  const L = w.layer;
  const ter = s.map.terrain;
  const cap = cfg.wild.tileCapacity;
  const speed = kindCfg(w.kind, w.breed).speed;
  const x0 = Math.max(0, w.x0 - 1);
  const y0 = Math.max(0, w.y0 - 1);
  const x1 = Math.min(size - 1, w.x1 + 1);
  const y1 = Math.min(size - 1, w.y1 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) scratch[y * size + x] = 0;
  for (let y = w.y0; y <= w.y1; y++)
    for (let x = w.x0; x <= w.x1; x++) {
      const i = y * size + x;
      const v = L[i];
      if (v <= 0) continue;
      // Next to kingdom soldiers: stand and fight.
      let engaged = false;
      let best = -1;
      let bd = F[i];
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (s.tot[0][j] + s.tot[1][j] + s.tot[2][j] > 1) engaged = true;
        if (F[j] < bd && s.wildTot[j] < cap) {
          bd = F[j];
          best = j;
        }
      }
      if (engaged || s.tot[0][i] + s.tot[1][i] + s.tot[2][i] > 1 || F[i] < 1.5 || best < 0) {
        scratch[i] += v;
        continue;
      }
      // Spread out once at the goal; otherwise walk.
      const f = Math.min(1, speed * TERRAIN_SPEED[ter[i]] * DT);
      scratch[i] += v * (1 - f);
      scratch[best] += v * f;
    }
  w.x0 = x0;
  w.y0 = y0;
  w.x1 = x1;
  w.y1 = y1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) L[y * size + x] = scratch[y * size + x];
  // Crowded at the goal: spill over to neighbours.
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * size + x;
      if (L[i] <= cap) continue;
      const extra = L[i] - cap;
      const cells: number[] = [];
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (TERRAIN_SPEED[ter[j]] > 0) cells.push(j);
      }
      if (!cells.length) continue;
      L[i] = cap;
      for (const j of cells) {
        L[j] += extra / cells.length;
        includeWild(w, j % size, Math.floor(j / size));
      }
    }
}

/** Soldiers routing far from home may desert and turn bandit. */
function desert(s: SimState): void {
  const d = cfg.wild.deserters;
  const size = s.map.size;
  const N = size * size;
  for (const side of SIDES) {
    if (s.wilds.length >= cfg.wild.maxBands) return;
    const B = s.broken[side];
    const H = s.home[side];
    let n = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < N; i++) {
      if (!B[i] || H[i] < d.minDistance || s.tot[side][i] <= 0) continue;
      const v = s.tot[side][i];
      n += v;
      sx += v * ((i % size) + 0.5);
      sy += v * (Math.floor(i / size) + 0.5);
    }
    if (n < d.minSoldiers) continue;
    const w = addWild(s, 'bandit', sx / n, sy / n, side);
    let taken = 0;
    for (const a of s.armies) {
      if (a.side !== side || a.x0 > a.x1) continue;
      for (let y = a.y0; y <= a.y1; y++)
        for (let x = a.x0; x <= a.x1; x++) {
          const i = y * size + x;
          if (!B[i] || H[i] < d.minDistance) continue;
          for (let k = 0; k < K; k++) {
            const v = a.layers[k][i] * d.share;
            if (v <= 0) continue;
            a.layers[k][i] -= v;
            a.counts[k] -= v;
            a.count -= v;
            w.layer[i] += v;
            taken += v;
            includeWild(w, x, y);
          }
        }
    }
    w.count = taken;
    // Their camp: the nearest rough ground.
    const camp = roughNear(s, w.homeX, w.homeY, 10) ?? { x: w.homeX, y: w.homeY };
    w.homeX = camp.x;
    w.homeY = camp.y;
    go(s, w, camp.x, camp.y, 'Deserted; making camp');
    s.sides[side].lost += taken;
    s.events.push({ side, text: `${Math.round(taken)} of your soldiers deserted and turned bandit!`, x: camp.x, y: camp.y });
  }
}

/** A forest or hill tile no one holds, near a point. */
function roughNear(s: SimState, cx: number, cy: number, r: number): { x: number; y: number } | null {
  const size = s.map.size;
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) {
      const i = y * size + x;
      const t = s.map.terrain[i];
      if ((t !== T.FOREST && t !== T.HILLS) || s.owner[i] >= 0) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bd) {
        bd = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
  return best;
}

/** Now and then an outlaw camp appears in rough land no one holds, within reach of a town. */
function outlaws(s: SimState): void {
  const o = cfg.wild.outlaws;
  if (s.wilds.filter((w) => w.kind === 'bandit').length >= cfg.wild.maxBands) return;
  const towns = s.structures.filter((t) => t.kind === 'town' && t.progress >= 1 && !t.rebel);
  if (!towns.length) return;
  const size = s.map.size;
  for (let tries = 0; tries < 60; tries++) {
    const x = Math.floor(nextFloat(s.rng) * size);
    const y = Math.floor(nextFloat(s.rng) * size);
    const i = y * size + x;
    const t = s.map.terrain[i];
    if ((t !== T.FOREST && t !== T.HILLS) || s.owner[i] >= 0) continue;
    const near = (q: { x: number; y: number }) => Math.hypot(q.x - x, q.y - y);
    if ([...s.structures, ...s.map.bases].some((q) => near(q) < o.minDistance)) continue;
    const town = towns.reduce((a, b) => (near(a) < near(b) ? a : b));
    if (near(town) > o.maxDistance) continue;
    const w = addWild(s, 'bandit', x + 0.5, y + 0.5, -1);
    place(s, w, x + 0.5, y + 0.5, o.size);
    w.doing = 'Lying low in their camp';
    chronicle(s, 'wild', `Outlaws make a camp in the wilds${nearPlace(s, x, y) ? ` near ${nearPlace(s, x, y)}` : ''}.`, x + 0.5, y + 0.5);
    for (const side of SIDES) s.events.push({ side, text: 'Outlaws have made a camp in the wilds.', x: x + 0.5, y: y + 0.5 });
    return;
  }
}

/** Now and then beasts make a den in the deep wild: far from every town, but within reach of one. */
function beasts(s: SimState): void {
  const b = cfg.wild.beasts;
  if (s.wilds.filter((w) => w.kind === 'monster').length >= b.max) return;
  const towns = s.structures.filter((t) => t.kind === 'town' && t.progress >= 1 && !t.rebel);
  if (!towns.length) return;
  // Pick a breed by weight.
  const total = b.breeds.reduce((p, q) => p + q.weight, 0);
  let roll = nextFloat(s.rng) * total;
  let breed = 0;
  while (breed < b.breeds.length - 1 && roll >= b.breeds[breed].weight) roll -= b.breeds[breed++].weight;
  const want = b.breeds[breed].terrain === 'forest' ? T.FOREST : T.HILLS;
  const size = s.map.size;
  for (let tries = 0; tries < 120; tries++) {
    const x = Math.floor(nextFloat(s.rng) * size);
    const y = Math.floor(nextFloat(s.rng) * size);
    const i = y * size + x;
    if (s.map.terrain[i] !== want || s.owner[i] >= 0) continue;
    const near = (q: { x: number; y: number }) => Math.hypot(q.x - x, q.y - y);
    if ([...s.structures, ...s.map.bases].some((q) => near(q) < b.minDistance)) continue;
    if (s.wilds.some((w) => near({ x: w.homeX, y: w.homeY }) < b.minDistance)) continue;
    const town = towns.reduce((p, q) => (near(p) < near(q) ? p : q));
    if (near(town) > b.maxDistance) continue;
    const w = addWild(s, 'monster', x + 0.5, y + 0.5, -1);
    w.breed = breed;
    place(s, w, x + 0.5, y + 0.5, b.size);
    w.doing = 'Prowling round their den';
    const name = b.breeds[breed].name;
    const where = nearPlace(s, x, y, b.maxDistance) || town.name;
    const land = want === T.FOREST ? 'deep forest' : 'wild hills';
    chronicle(s, 'wild', `${name} have made a den in the ${land}${where ? ` beyond ${where}` : ''}.`, x + 0.5, y + 0.5);
    for (const side of SIDES) s.events.push({ side, text: `${name} have made a den in the ${land}. Keep soldiers near your towns!`, x: x + 0.5, y: y + 0.5 });
    return;
  }
}
