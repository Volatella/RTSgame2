// Sieges. Towns, forts and capitals have walls: plain soldiers standing at
// them do little harm (wallTake). When a big enough enemy force stands round
// a place and outnumbers its defenders, a siege begins:
//  - the besiegers build engines (rams and catapults) over time, more the
//    more of them there are; the engines batter the walls and lob stones
//    that kill the people inside;
//  - a place ringed round, or cut off from its kingdom's supply, eats its
//    stores; once they run out it starves: its people die off, its militia
//    melts away and its walls go undefended;
//  - when the walls fall to half they are breached and soldiers can storm in;
//  - the siege is lifted when the besiegers are driven off or leave.
// Generals hold their bands at their own sieges and send relief armies to
// sieges of their places (ai.ts). Everything is per place, once a second.

import { cfg, TPS } from './config';
import { tileOf } from './map';
import { maxHp } from './structures';
import { KINGDOM_NAMES, SIDES, type Side, type SimState, type Siege, type Structure } from './state';
import { chronicle } from './chronicle';

export type PlaceKind = 'town' | 'fort' | 'capital';

/** A place that can be besieged: a finished town or fort, or a founded capital. */
export interface Place {
  side: Side;
  kind: PlaceKind;
  level: number;
  x: number;
  y: number;
  name: string;
  st: Structure | null;
}

export function places(s: SimState): Place[] {
  const out: Place[] = [];
  for (const sd of SIDES) {
    const st = s.sides[sd];
    if (!st.founded || st.capitalHp <= 0) continue;
    const b = s.map.bases[sd];
    out.push({ side: sd, kind: 'capital', level: 3, x: b.x, y: b.y, name: st.courtName || 'the capital', st: null });
  }
  for (const t of s.structures) {
    if ((t.kind !== 'town' && t.kind !== 'fort') || t.progress < 1 || t.rebel || t.side < 0) continue;
    out.push({ side: t.side as Side, kind: t.kind, level: t.level, x: t.x, y: t.y, name: t.name || (t.kind === 'fort' ? 'a fort' : 'a town'), st: t });
  }
  return out;
}

export function siegeOf(s: SimState, p: Place): Siege | null {
  return p.st ? (p.st.siege ?? null) : s.sides[p.side].capSiege;
}

function setSiege(s: SimState, p: Place, v: Siege | null): void {
  if (p.st) p.st.siege = v;
  else s.sides[p.side].capSiege = v;
}

function byLevel(v: number | number[], level: number): number {
  return Array.isArray(v) ? v[Math.min(v.length, level) - 1] : v;
}

/** Share of plain soldiers' damage a structure's walls let through. */
export function wallTake(st: Structure): number {
  if (st.kind !== 'town' && st.kind !== 'fort') return 1;
  if (st.siege?.breached) return cfg.siege.breachedTake;
  return byLevel(cfg.siege.wallTake[st.kind], st.level);
}

/** The same for a side's capital. */
export function capitalWallTake(s: SimState, side: Side): number {
  const st = s.sides[side];
  if (!st.founded) return 1;
  if (st.capSiege?.breached) return cfg.siege.breachedTake;
  return cfg.siege.wallTake.capital;
}

/** Days of siege, for the story. */
export function siegeDays(g: Siege): number {
  return Math.max(1, Math.round(g.time / cfg.siege.secondsPerDay));
}

function news(s: SimState, p: Place, to: Side | 'all', text: string): void {
  if (to === 'all') for (const sd of SIDES) s.events.push({ side: sd, text, x: p.x, y: p.y });
  else s.events.push({ side: to, text, x: p.x, y: p.y });
}

export function updateSieges(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  const c = cfg.siege;
  const size = s.map.size;
  const R = c.radius;
  for (const p of places(s)) {
    const cx = Math.floor(p.x);
    const cy = Math.floor(p.y);
    // Soldiers of each side round the place, and how much of the ring the strongest foe holds.
    const n = SIDES.map(() => 0);
    for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y++)
      for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > R * R) continue;
        const i = y * size + x;
        for (const sd of SIDES) n[sd] += s.tot[sd][i];
      }
    let by: Side = p.side;
    for (const sd of SIDES) if (s.war[p.side][sd] && (by === p.side || n[sd] > n[by])) by = sd;
    const foes = by === p.side ? 0 : n[by];
    const mine = n[p.side];
    let g = siegeOf(s, p);
    if (!g) {
      if (foes < c.startAt || foes < mine * c.startOdds) continue;
      g = { by, time: 0, engines: 0, food: 1, besiegers: foes, defenders: mine, cut: false, breached: false, starving: false, relief: false };
      setSiege(s, p, g);
      news(s, p, p.side, `The siege of ${p.name} has begun! ${Math.round(foes)} enemy soldiers surround its walls.`);
      news(s, p, by, `Your soldiers lay siege to ${p.name}.`);
      chronicle(s, 'war', `${KINGDOM_NAMES[by]} lays siege to ${p.name} of ${KINGDOM_NAMES[p.side]}.`, p.x, p.y, by);
      for (const sd of SIDES) if (sd !== p.side && sd !== by) news(s, p, sd, `${p.name} is under siege.`);
      continue;
    }
    if (foes < c.liftAt) {
      setSiege(s, p, null);
      const days = siegeDays(g);
      news(s, p, p.side, `The siege of ${p.name} is lifted after ${days} days!`);
      news(s, p, g.by, `Our siege of ${p.name} has failed after ${days} days.`);
      chronicle(s, 'war', `The siege of ${p.name} is lifted after ${days} days.`, p.x, p.y, p.side);
      continue;
    }
    g.by = by;
    g.time += 1;
    g.besiegers = foes;
    g.defenders = mine;

    // Engines: built while the besiegers have the numbers for them, abandoned when they lose them.
    const cap = byLevel(c.maxEngines[p.kind], p.level);
    const want = Math.min(cap, foes / c.soldiersPerEngine);
    if (g.engines < want) g.engines = Math.min(want, g.engines + c.enginesPerSecond);
    else g.engines = Math.max(want, g.engines - c.enginesPerSecond * 2);
    const engines = Math.floor(g.engines);

    // Ringed round: the share of the outer ring of tiles the besiegers stand on.
    let ring = 0;
    let held = 0;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = Math.floor(p.x + Math.cos(a) * (R - 1.5));
      const y = Math.floor(p.y + Math.sin(a) * (R - 1.5));
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      ring++;
      let here = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < size && yy < size) here += s.tot[g.by][yy * size + xx];
        }
      if (here > 2) held++;
    }
    const supplied = s.supplied[p.side][tileOf(s.map, p)] === 1;
    g.cut = !supplied || (ring > 0 && held / ring >= c.encircleShare);
    const foodSecs = c.foodSeconds[p.kind];
    if (g.cut) g.food = Math.max(0, g.food - 1 / foodSecs);
    else g.food = Math.min(1, g.food + 0.5 / foodSecs);
    const starving = g.food <= 0;
    if (starving && !g.starving) {
      news(s, p, p.side, `${p.name} has run out of food: its people are starving!`);
      news(s, p, g.by, `${p.name} is starving behind its walls.`);
    }
    g.starving = starving;

    // The engines batter the walls and kill the people inside; hunger does the rest.
    const full = p.st ? maxHp(p.st) : cfg.capital.hp;
    let wallLoss = engines * c.engineDamage + (starving ? full * c.starveWall : 0);
    if (p.st) {
      p.st.hp -= wallLoss;
      const t = p.st;
      if (t.kind === 'town') t.people = Math.max(0, t.people - engines * c.killPerEngine);
      if (t.militia) t.militia = Math.max(0, t.militia - engines * c.killPerEngine * 0.5);
      if (starving) {
        t.people *= 1 - c.starvePerSecond;
        if (t.militia) t.militia *= 1 - c.starvePerSecond * 2;
      }
    } else {
      const st = s.sides[p.side];
      if (starving) st.courtPeople *= 1 - c.starvePerSecond;
      wallLoss = Math.min(wallLoss, st.capitalHp - 1);
      st.capitalHp -= Math.max(0, wallLoss);
    }
    const hp = p.st ? p.st.hp : s.sides[p.side].capitalHp;
    if (!g.breached && hp < full * c.breachAt) {
      g.breached = true;
      news(s, p, p.side, `The walls of ${p.name} are breached!`);
      news(s, p, g.by, `We have breached the walls of ${p.name}! Storm it!`);
    }
  }
}

/** A place has fallen: tell everyone how long it held. Returns the siege it was under, if any. */
export function siegeFell(s: SimState, st: Structure, taker: Side): void {
  const g = st.siege;
  if (!g) return;
  const name = st.name || (st.kind === 'fort' ? 'a fort' : 'a town');
  const days = siegeDays(g);
  for (const sd of SIDES)
    s.events.push({ side: sd, text: sd === taker ? `${name} has fallen to us after ${days} days of siege!` : sd === st.side ? `${name} has fallen after ${days} days of siege.` : `${name} fell after a siege of ${days} days.`, x: st.x, y: st.y });
  st.siege = null;
}
