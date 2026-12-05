// The chronicle: a dated record of the big moments of a match (towns
// founded and taken, sieges, great battles, alliances, defections, winters),
// and every kingdom's soldiers, people, land and losses sampled over time
// for the charts. Written by the sim, read by the view; not hashed.

import { cfg, TPS } from './config';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';

export type ChronicleKind = 'kingdom' | 'town' | 'war' | 'battle' | 'peace' | 'wild' | 'season' | 'hero';

export interface ChronicleEntry {
  tick: number;
  kind: ChronicleKind;
  text: string;
  x: number;
  y: number;
  /** The kingdom it is mostly about (its colour in the list), or -1. */
  side: Side | -1;
}

export interface HistorySample {
  tick: number;
  alive: number[];
  people: number[];
  land: number[];
  lost: number[];
}

export interface Chronicle {
  entries: ChronicleEntry[];
  samples: HistorySample[];
  /** The battle being fought now, if any: grows its entry while the fighting goes on. */
  battle: { entry: number; x: number; y: number; dead: number; last: number; place: string; hero?: boolean } | null;
  lostAt: number;
  /** Soldiers killed in fights so far (not hunger, cold or being cut off). */
  fightDead: number;
}

/** Write a big moment into the chronicle. */
export function chronicle(s: SimState, kind: ChronicleKind, text: string, x: number, y: number, side: Side | -1 = -1): void {
  const c = s.chronicle;
  c.entries.push({ tick: s.tick, kind, text, x, y, side });
  if (c.entries.length > cfg.chronicle.maxEntries) {
    c.entries.shift();
    if (c.battle) c.battle.entry--;
  }
}

/** The name of the nearest named place, for "near X". */
export function nearPlace(s: SimState, x: number, y: number, radius = cfg.chronicle.nearRadius): string {
  let best = '';
  let bd = radius ** 2;
  for (const st of s.structures) {
    if (!st.name) continue;
    const d = (st.x - x) ** 2 + (st.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = st.name;
    }
  }
  for (const sd of SIDES) {
    const b = s.map.bases[sd];
    const nm = s.sides[sd].courtName;
    const d = (b.x - x) ** 2 + (b.y - y) ** 2;
    if (nm && d < bd) {
      bd = d;
      best = nm;
    }
  }
  return best;
}

const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

/** Samples the charts and notices great battles. Once a second at most. */
export function updateChronicle(s: SimState): void {
  const k = cfg.chronicle;
  const c = s.chronicle;
  if (s.tick === 0) chronicle(s, 'kingdom', `Three peoples come to ${s.map.kindName}: ${SIDES.map((sd) => KINGDOM_NAMES[sd]).join(', ')}.`, s.map.size / 2, s.map.size / 2);
  if (s.tick % (k.sampleSeconds * TPS) === 0) {
    c.samples.push({
      tick: s.tick,
      alive: SIDES.map((sd) => Math.round(s.sides[sd].alive)),
      people: SIDES.map((sd) => Math.round(s.sides[sd].people)),
      land: SIDES.map((sd) => s.sides[sd].land),
      lost: SIDES.map((sd) => Math.round(s.sides[sd].lost)),
    });
    // Keep the record bounded: thin out every other old sample.
    if (c.samples.length > k.maxSamples) c.samples = c.samples.filter((_, i) => i % 2 === 0 || i >= c.samples.length - 8);
  }
  if (s.tick % (k.battleSeconds * TPS) !== 0 || s.tick === 0) return;
  const dead = c.fightDead - c.lostAt;
  c.lostAt = c.fightDead;
  const b = c.battle;
  if (b && s.tick - b.last > k.battleGapSeconds * TPS) c.battle = null;
  if (dead < k.battleDeaths) return;
  // Where is the fighting fiercest? The tile where most soldiers face a foe.
  const size = s.map.size;
  let bi = -1;
  let bv = 0;
  for (const sd of SIDES) {
    const t = s.tot[sd];
    const con = s.contact[sd];
    for (let i = 0; i < t.length; i++) {
      if (con[i] === 0) continue;
      // Tiles in contact with a foe (as combat counts them).
      const v = t[i];
      if (v > bv) {
        bv = v;
        bi = i;
      }
    }
  }
  if (bi < 0) return;
  const x = (bi % size) + 0.5;
  const y = Math.floor(bi / size) + 0.5;
  const cur = c.battle;
  if (cur && Math.hypot(cur.x - x, cur.y - y) < k.battleRadius && c.entries[cur.entry]) {
    // The same battle goes on: it grows in the record.
    cur.dead += dead;
    cur.last = s.tick;
    const e = c.entries[cur.entry];
    e.text = battleText(cur.dead, cur.place);
    return;
  }
  const place = nearPlace(s, x, y);
  // Who fought: the two sides with most soldiers on that tile.
  const top = SIDES.reduce((p: Side, q: Side) => (s.tot[q][bi] > s.tot[p][bi] ? q : p), 0 as Side);
  chronicle(s, 'battle', battleText(dead, place), x, y, top);
  c.battle = { entry: c.entries.length - 1, x, y, dead, last: s.tick, place };
}

function battleText(dead: number, place: string): string {
  const big = cfg.chronicle.greatBattleDeaths;
  return `${dead >= big ? 'A great battle' : 'A battle'} ${place ? `near ${place}` : 'in the wilds'}: ${fmt(dead)} fell.`;
}
