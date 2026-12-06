// The chronicle: a dated record of the big moments of a match (towns
// founded and taken, sieges, great battles, alliances, defections, winters),
// and every kingdom's soldiers, people, land and losses sampled over time
// for the charts. Written by the sim, read by the view; not hashed.

import { cfg, KIND, TPS } from './config';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';

export type ChronicleKind = 'kingdom' | 'town' | 'war' | 'battle' | 'peace' | 'wild' | 'season' | 'hero' | 'bridge' | 'push' | 'raid' | 'weather';

export interface ChronicleEntry {
  tick: number;
  kind: ChronicleKind;
  text: string;
  x: number;
  y: number;
  /** The kingdom it is mostly about (its colour in the list), or -1. */
  side: Side | -1;
  /** Battles only: its name ("The Second Battle of Ashford") and how many fell, for the memorials on the map. */
  name?: string;
  dead?: number;
  /** Battles only, once over: soldiers each kingdom lost in it, who held the ground, and when it ended. */
  losses?: number[];
  held?: Side | -1;
  endedAt?: number;
  /** A champion's death: their name, for a grave on the map. */
  grave?: string;
  /** Battles: the kingdoms whose Guard (veterans) fought in it. */
  guards?: Side[];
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
  battle: { entry: number; x: number; y: number; dead: number; last: number; place: string; hero?: boolean; by?: number[]; guards?: Side[] } | null;
  lostAt: number;
  /** Soldiers killed in fights so far (not hunger, cold or being cut off). */
  fightDead: number;
  /** The same, by kingdom (missing in old saves), and where it stood at the last look. */
  fightBy?: number[];
  lostAtBy?: number[];
  /** Who held the land, now and then, for the time-lapse (missing in old saves). */
  maps?: MapSnap[];
}

/** A coarse picture of who holds the land: one cell per mapScale tiles (255: no one), and the towns. */
export interface MapSnap {
  tick: number;
  own: Uint8Array;
  towns: number[];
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
  if (s.tick % (k.mapSeconds * TPS) === 0) snapMap(s);
  if (s.tick % (k.battleSeconds * TPS) !== 0 || s.tick === 0) return;
  const dead = c.fightDead - c.lostAt;
  c.lostAt = c.fightDead;
  const fb = (c.fightBy ??= SIDES.map(() => 0));
  const la = (c.lostAtBy ??= SIDES.map(() => 0));
  const deadBy = SIDES.map((sd) => fb[sd] - la[sd]);
  c.lostAtBy = fb.slice();
  const b = c.battle;
  if (b && s.tick - b.last > k.battleGapSeconds * TPS) endBattle(s);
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
  // A fight that drags on past battleMaxSeconds is written down as over, and the next one begins.
  const tooLong = cur && c.entries[cur.entry] && s.tick - c.entries[cur.entry].tick > k.battleMaxSeconds * TPS;
  if (cur && !tooLong && Math.hypot(cur.x - x, cur.y - y) < k.battleRadius && c.entries[cur.entry]) {
    // The same battle goes on: it grows in the record.
    cur.dead += dead;
    cur.last = s.tick;
    cur.by = (cur.by ?? SIDES.map(() => 0)).map((v, sd) => v + deadBy[sd]);
    guardsIn(s, cur);
    const e = c.entries[cur.entry];
    e.dead = cur.dead;
    e.text = battleText(cur.dead, e.name ?? '');
    return;
  }
  if (cur) endBattle(s);
  const place = nearPlace(s, x, y);
  // Who fought: the two sides with most soldiers on that tile.
  const top = SIDES.reduce((p: Side, q: Side) => (s.tot[q][bi] > s.tot[p][bi] ? q : p), 0 as Side);
  const name = battleName(c, place);
  chronicle(s, 'battle', battleText(dead, name), x, y, top);
  const e = c.entries[c.entries.length - 1];
  e.name = name;
  e.dead = dead;
  c.battle = { entry: c.entries.length - 1, x, y, dead, last: s.tick, place, by: deadBy };
  guardsIn(s, c.battle);
}

/** Note each kingdom whose Guard has at least guardInBattle veterans in the fighting round the battle. */
function guardsIn(s: SimState, b: { x: number; y: number; guards?: Side[] }): void {
  const size = s.map.size;
  const R = cfg.chronicle.battleRadius;
  const x0 = Math.max(0, Math.floor(b.x - R));
  const x1 = Math.min(size - 1, Math.floor(b.x + R));
  const y0 = Math.max(0, Math.floor(b.y - R));
  const y1 = Math.min(size - 1, Math.floor(b.y + R));
  for (const a of s.armies) {
    if (!a.elite || a.count < 1 || b.guards?.includes(a.side)) continue;
    const L = a.layers[KIND.VETERAN];
    const con = s.contact[a.side];
    let n = 0;
    for (let y = Math.max(y0, a.y0); y <= Math.min(y1, a.y1); y++)
      for (let x = Math.max(x0, a.x0); x <= Math.min(x1, a.x1); x++) {
        const i = y * size + x;
        if (con[i] > 0) n += L[i];
      }
    if (n >= cfg.chronicle.guardInBattle) (b.guards ??= []).push(a.side);
  }
}

/** The battle is over: write down what each kingdom lost and who holds the ground. */
function endBattle(s: SimState): void {
  const c = s.chronicle;
  const b = c.battle;
  c.battle = null;
  const e = b && c.entries[b.entry];
  if (!b || !e || e.kind !== 'battle') return;
  const size = s.map.size;
  const i = Math.min(size - 1, Math.floor(b.y)) * size + Math.min(size - 1, Math.floor(b.x));
  e.losses = (b.by ?? SIDES.map(() => 0)).map((v) => Math.round(v));
  e.held = s.owner[i] as Side | -1;
  e.endedAt = s.tick;
  if (e.held >= 0 && e.losses.some((v) => v > 0)) e.text = e.text.replace(/\.$/, `. ${KINGDOM_NAMES[e.held]} held the field.`);
  if (b.guards?.length) {
    e.guards = b.guards.slice();
    e.text += ` ${b.guards.map((sd, n) => `${n ? 'the' : 'The'} Guard of ${KINGDOM_NAMES[sd]}`).join(' and ')} fought there.`;
  }
}

const ORDINALS = ['', 'Second ', 'Third ', 'Fourth ', 'Fifth ', 'Sixth ', 'Seventh ', 'Eighth ', 'Ninth ', 'Tenth '];

/** "The Battle of Ashford", "The Second Battle of Ashford", or "A battle in the wilds". */
function battleName(c: Chronicle, place: string): string {
  if (!place) return '';
  const before = c.entries.filter((e) => e.kind === 'battle' && e.name?.endsWith(`Battle of ${place}`)).length;
  const n = before + 1;
  const suf = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `The ${ORDINALS[before] ?? `${n}${suf} `}Battle of ${place}`;
}

function battleText(dead: number, name: string): string {
  const great = dead >= cfg.chronicle.greatBattleDeaths ? ', one of the great battles of the age' : '';
  return name ? `${name}: ${fmt(dead)} fell${great}.` : `A battle in the wilds: ${fmt(dead)} fell${great}.`;
}

/** Record who holds the land (coarsely) and where the towns are, for the time-lapse. */
function snapMap(s: SimState): void {
  const k = cfg.chronicle;
  const c = s.chronicle;
  const size = s.map.size;
  const f = k.mapScale;
  const n = Math.ceil(size / f);
  const own = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = Math.min(size - 1, y * f + (f >> 1)) * size + Math.min(size - 1, x * f + (f >> 1));
      own[y * n + x] = s.owner[i] >= 0 ? s.owner[i] : 255;
    }
  const towns: number[] = [];
  for (const st of s.structures) if (st.kind === 'town' && st.progress >= 1) towns.push(Math.round(st.x), Math.round(st.y), st.rebel ? 255 : st.side, st.level);
  for (const sd of SIDES) if (s.sides[sd].founded && !s.sides[sd].fallen) towns.push(Math.round(s.map.bases[sd].x), Math.round(s.map.bases[sd].y), sd, 4);
  const maps = (c.maps ??= []);
  maps.push({ tick: s.tick, own, towns });
  if (maps.length > k.maxMaps) c.maps = maps.filter((_, i) => i % 2 === 0 || i >= maps.length - 8);
}
