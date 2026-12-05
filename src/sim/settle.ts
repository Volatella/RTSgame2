// Towns grow from people, and useless places are left.
//
//  - Footfall: every tile remembers how many civilians passed or stayed
//    (worker-seconds, fading). Trade and work leave it behind.
//  - Where footfall piles up on a side's land, away from other towns, a
//    hamlet forms by itself. The first one founds the kingdom.
//  - Towns that dwindle, towers far from any border, and forts nobody mans far
//    from any enemy are abandoned and left as ruins.
//  - The undead may rise from abandoned ruins nobody lives near.

import { cfg, KIND, TPS } from './config';
import { passable } from './map';
import { nextFloat } from './rng';
import { SIDES, type Side, type SimState, type Structure } from './state';
import { addStructure, maxHp, ruin, structureName } from './structures';
import { addWild, place } from './wild';
import { chronicle, nearPlace } from './chronicle';

export function updateSettlement(s: SimState): void {
  const c = cfg.settle;
  if (s.tick % TPS === 0) footfall(s);
  // Each job on its own offset, so they don't all land on one tick.
  if ((s.tick + 13) % Math.round(c.checkSeconds * TPS) === 0) for (const side of SIDES) hamlet(s, side);
  if ((s.tick + 29) % Math.round(c.abandonCheckSeconds * TPS) === 0) abandon(s);
  if ((s.tick + 41) % Math.round(c.hauntCheckSeconds * TPS) === 0) haunt(s);
}

function footfall(s: SimState): void {
  const fade = Math.pow(0.5, 1 / cfg.settle.halfLifeSeconds);
  const N = s.map.size * s.map.size;
  for (const side of SIDES) {
    const F = s.footfall[side];
    const W = s.totK[side][KIND.WORKER];
    const A = s.tot[side];
    const sw = cfg.settle.soldierFootfall;
    for (let i = 0; i < N; i++) {
      const v = F[i] * fade + W[i] * (1 - sw) + A[i] * sw;
      F[i] = v < 0.01 ? 0 : v;
    }
  }
}

/** The busiest cell of the side's land (that has room) becomes a hamlet. */
function hamlet(s: SimState, side: Side): void {
  const c = cfg.settle;
  const size = s.map.size;
  const n = Math.ceil(size / c.cell);
  const F = s.footfall[side];
  const own = s.owner;
  const need = s.sides[side].founded ? c.hamletFootfall : c.firstFootfall;
  const spacing = cfg.bands.settleSpacing;
  const gap = cfg.structures.minSpacing;
  const towns = s.structures.filter((t) => t.kind === 'town');
  const cells: { k: number; sum: number; x: number; y: number }[] = [];
  for (let cy = 0; cy < n; cy++)
    for (let cx = 0; cx < n; cx++) {
      let sum = 0;
      let sx = 0;
      let sy = 0;
      for (let y = cy * c.cell; y < Math.min(size, (cy + 1) * c.cell); y++)
        for (let x = cx * c.cell; x < Math.min(size, (cx + 1) * c.cell); x++) {
          const i = y * size + x;
          if (own[i] !== side) continue;
          const v = F[i];
          sum += v;
          sx += v * x;
          sy += v * y;
        }
      if (sum < need) continue;
      const mx = sx / sum;
      const my = sy / sum;
      if (towns.some((t) => Math.hypot(t.x - mx, t.y - my) < spacing)) continue;
      if (s.sides[side].founded && Math.hypot(s.map.bases[side].x - mx, s.map.bases[side].y - my) < spacing) continue;
      cells.push({ k: cy * n + cx, sum, x: mx, y: my });
    }
  cells.sort((p, q) => q.sum - p.sum || p.k - q.k);
  const others = [...s.structures, ...s.map.bases];
  for (const cell of cells.slice(0, 4)) {
    // The busiest open tile near the middle of the traffic with room to build.
    let ti = -1;
    let tv = -1;
    const R = 5;
    for (let y = Math.max(0, Math.floor(cell.y) - R); y <= Math.min(size - 1, Math.floor(cell.y) + R); y++)
      for (let x = Math.max(0, Math.floor(cell.x) - R); x <= Math.min(size - 1, Math.floor(cell.x) + R); x++) {
        const i = y * size + x;
        if (F[i] <= tv || !passable(s.map, i) || own[i] !== side) continue;
        if (others.some((q) => Math.hypot(q.x - x - 0.5, q.y - y - 0.5) < gap)) continue;
        tv = F[i];
        ti = i;
      }
    if (ti < 0) continue;
    const t = addStructure(s, side, 'town', ti % size, Math.floor(ti / size), false);
    if (!t) return;
    t.progress = 1;
    t.people = c.hamletPeople;
    t.hp = maxHp(t);
    // The traffic that built it is spent.
    const cx = cell.k % n;
    const cy = Math.floor(cell.k / n);
    for (let y = cy * c.cell; y < Math.min(size, (cy + 1) * c.cell); y++)
      for (let x = cx * c.cell; x < Math.min(size, (cx + 1) * c.cell); x++) F[y * size + x] *= 0.3;
    s.events.push({ side, text: 'People coming and going have settled a new hamlet.', x: t.x, y: t.y });
    return;
  }
}

/** True if a tile of foreign land (or, for forts, enemy land) lies within r tiles, sampled on rings. */
function foreignNear(s: SimState, st: Structure, r: number, enemyOnly: boolean): boolean {
  const size = s.map.size;
  for (let rr = 3; rr <= r; rr += 3)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = Math.floor(st.x + Math.cos(a) * rr);
      const y = Math.floor(st.y + Math.sin(a) * rr);
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const o = s.owner[y * size + x];
      if (enemyOnly ? o >= 0 && s.war[st.side][o] : o !== st.side) return true;
    }
  return false;
}

function soldiersAt(s: SimState, side: Side, x: number, y: number, r: number): number {
  const size = s.map.size;
  const T = s.tot[side];
  let n = 0;
  for (let yy = Math.max(0, Math.floor(y) - r); yy <= Math.min(size - 1, Math.floor(y) + r); yy++)
    for (let xx = Math.max(0, Math.floor(x) - r); xx <= Math.min(size - 1, Math.floor(x) + r); xx++) n += T[yy * size + xx];
  return n;
}

function abandon(s: SimState): void {
  const c = cfg.settle;
  for (const st of [...s.structures]) {
    if (st.progress < 1 || st.rebel) {
      st.idle = 0;
      continue;
    }
    let useless = false;
    if (st.kind === 'town') useless = st.people < c.abandonPeople;
    else if (st.kind === 'tower') useless = !foreignNear(s, st, c.towerReach, false);
    else useless = soldiersAt(s, st.side, st.x, st.y, 3) < 5 && !foreignNear(s, st, c.fortReach, true);
    if (!useless) {
      st.idle = 0;
      continue;
    }
    st.idle = (st.idle ?? 0) + c.abandonCheckSeconds;
    if (st.idle < c.abandonSeconds) continue;
    ruin(s, st);
    const r = s.ruins[s.ruins.length - 1];
    if (r && r.x === st.x && r.y === st.y) r.abandoned = true;
    const what = st.name ? `${structureName(st)} of ${st.name}` : structureName(st);
    s.events.push({ side: st.side, text: `Nobody needs the ${what} any more: it has been abandoned.`, x: st.x, y: st.y });
  }
}

/** The dead rise from lonely abandoned ruins. */
function haunt(s: SimState): void {
  const c = cfg.settle;
  if (s.wilds.length >= cfg.wild.maxBands) return;
  for (const r of s.ruins) {
    if (!r.abandoned || r.age < c.hauntAfterSeconds) continue;
    if (SIDES.reduce((p: number, sd) => p + soldiersAt(s, sd, r.x, r.y, c.hauntQuiet), 0) > 1) continue;
    if (s.structures.some((t) => Math.hypot(t.x - r.x, t.y - r.y) < c.hauntQuiet)) continue;
    if (s.wilds.some((w) => w.homeX === r.x && w.homeY === r.y)) continue;
    if (nextFloat(s.rng) >= c.hauntChance) continue;
    const w = addWild(s, 'undead', r.x, r.y, -1);
    place(s, w, r.x, r.y, c.hauntSize + c.hauntPerLevel * r.level);
    w.doing = 'Haunting the ruins';
    chronicle(s, 'wild', `The dead rise from the ruins${nearPlace(s, r.x, r.y) ? ` near ${nearPlace(s, r.x, r.y)}` : ''}.`, r.x, r.y);
    for (const side of SIDES) s.events.push({ side, text: 'The dead have risen from abandoned ruins!', x: r.x, y: r.y });
    return;
  }
}
