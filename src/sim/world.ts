// Territory, supply, the economy of resource regions, digging in and the end of the match.
//
// Territory: a tile belongs to the side with clearly more soldiers nearby, and
// keeps its owner while nobody is around. Supply: a side's territory joined to
// its capital is "connected"; soldiers within `supplyReach` tiles of connected
// land are in supply. Soldiers out of supply slowly waste away, so a cut-off
// pocket collapses. Land pays only while connected: a little for any land,
// much more inside resource regions (farmland, mines, timber).

import { bonus, has } from './crafts';
import { cfg, DT, K, KIND, seasonAt, T, TPS } from './config';
import { nextFloat } from './rng';
import { lossRatio, totBounds } from './combat';
import { hit } from './hits';
import { boxSum } from './grid';
import { passable, tileOf } from './map';
import { KINGDOM_NAMES, SIDES, type Side, type SimState, type Structure } from './state';
import { placeName, updateFortCover, updateLand } from './structures';
import { buildField } from './field';
import { chronicle } from './chronicle';

let infl: Float32Array[] = [new Float32Array(0)];
let connected: Uint8Array[] = [];
let queue = new Int32Array(0);
let depth = new Int16Array(0);

export function updateTerritory(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  const t = cfg.territory;
  if (infl[0].length !== N) {
    infl = SIDES.map(() => new Float32Array(N));
    connected = SIDES.map(() => new Uint8Array(N));
    queue = new Int32Array(N);
    depth = new Int16Array(N);
  }
  for (const side of SIDES) boxSum(s.tot[side], infl[side], size, t.influenceRadius, totBounds(s, side));
  const own = s.owner;
  const [i0, i1, i2] = infl;
  for (let i = 0; i < N; i++) {
    if (!passable(s.map, i)) {
      own[i] = -1;
      continue;
    }
    // The strongest side here takes the tile if it clearly outweighs the next.
    const a = i0[i];
    const b = i1[i];
    const c = i2[i];
    let top = 0;
    let v = a;
    let next = Math.max(b, c);
    if (b > v) {
      top = 1;
      v = b;
      next = Math.max(a, c);
    }
    if (c > v) {
      top = 2;
      v = c;
      next = Math.max(a, b);
    }
    if (v > t.minInfluence && v > next * t.winRatio) own[i] = top;
  }
  for (const side of SIDES) {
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

  // Finished forts and towns hold the ground round them.
  for (const st of s.structures) {
    if (st.progress < 1) continue;
    const R = cfg.structures[st.kind].territoryRadius[st.level - 1];
    for (let y = Math.floor(st.y - R); y <= Math.floor(st.y + R); y++)
      for (let x = Math.floor(st.x - R); x <= Math.floor(st.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const i = y * size + x;
        if (passable(s.map, i) && Math.hypot(x + 0.5 - st.x, y + 0.5 - st.y) <= R) own[i] = st.rebel ? -1 : st.side;
      }
  }
  updateFortCover(s);

  // Supply: flood the side's own land from the capital, then reach a little
  // way past it. Towns cut off from the capital still supply their own land.
  for (const side of SIDES) {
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
    // Land joined to a town (but not to the capital) is supplied too.
    head = 0;
    tail = 0;
    for (const st of s.structures) {
      if (st.side !== side || st.kind !== 'town' || st.progress < 1 || st.rebel) continue;
      const i = tileOf(s.map, st);
      if (con[i] || sup[i]) continue;
      sup[i] = 1;
      queue[tail++] = i;
    }
    while (head < tail) {
      const i = queue[head++];
      const x = i % size;
      const y = (i - x) / size;
      for (let k = 0; k < 4; k++) {
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
        const ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (sup[j] || con[j] || own[j] !== side) continue;
        sup[j] = 1;
        queue[tail++] = j;
      }
    }
    // Reach: breadth-first out from every connected or town-supplied tile, `supplyReach` steps.
    head = 0;
    tail = 0;
    for (let i = 0; i < N; i++)
      if (con[i] || sup[i]) {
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
  // Economy: connected land, and how much of each region each side holds.
  const reg = s.map.region;
  const count = s.regions.map(() => SIDES.map(() => 0));
  for (const side of SIDES) {
    const con = connected[side];
    let land = 0;
    for (let i = 0; i < N; i++) {
      if (!con[i]) continue;
      land++;
      if (reg[i] >= 0) count[reg[i]][side]++;
    }
    s.sides[side].land = land;
    // Towns pay while joined to the capital: a little for the town, more for its people.
    const tc = cfg.structures.town;
    let towns = 0;
    let rate = 0;
    let cap = 0;
    let people = 0;
    for (const st of s.structures) {
      if (st.side !== side || st.kind !== 'town' || st.progress < 1 || st.rebel) continue;
      people += st.people;
      if (!con[tileOf(s.map, st)]) continue;
      towns++;
      rate += (tc.rate + (tc.ratePer1000People * st.people) / 1000) * bonus(st, 'income');
      cap += tc.capPerPerson * st.people * bonus(st, 'cap');
    }
    const sd = s.sides[side];
    sd.towns = towns;
    sd.townRate = rate;
    sd.townCap = cap;
    sd.people = people + sd.courtPeople;
  }
  s.regions.forEach((r, k) => {
    const tiles = Math.max(1, s.map.regions[k].tiles);
    r.held = count[k].map((n) => n / tiles);
  });
  for (const side of SIDES) {
    let dig = 1;
    s.regions.forEach((r, k) => (dig += cfg.provinces.digInPerTimber * s.map.regions[k].timber * r.held[side]));
    s.sides[side].digIn = dig;
  }

  updateLand(s, (side, i) => s.supplied[side][i] === 1);

  // Digging in: soldiers that stay on their own land dig in; empty ground fills back in.
  const c = cfg.combat;
  const secs = t.updateEveryTicks / TPS;
  const up = secs / c.entrenchSeconds;
  const down = secs / c.entrenchDecaySeconds;
  for (const side of SIDES) {
    const e = s.entrench[side];
    const upSide = up * s.sides[side].digIn;
    const tot = s.tot[side];
    for (let i = 0; i < N; i++) {
      if (tot[i] >= c.entrenchMinSoldiers && own[i] === side) e[i] = Math.min(1, e[i] + upSide);
      else if (e[i] > 0) e[i] = Math.max(0, e[i] - down);
    }
  }
}

/** Soldiers out of supply waste away (added to this tick's losses). */
export function cutOffLosses(s: SimState): void {
  const N = s.map.size * s.map.size;
  const k = cfg.territory.cutOffLossPerSecond * DT;
  const sc = cfg.supply;
  const att = sc.attritionPerSecond * DT * cfg.kingdom.seasonAttrition[seasonAt(s.tick)];
  for (const side of SIDES) {
    const sup = s.supplied[side];
    const tot = s.tot[side];
    const lrs = lossRatio[side];
    const heal = s.healField[side];
    // Only the rows of the side's box can hold its soldiers.
    const b = totBounds(s, side);
    const i0 = b ? Math.max(0, b[1]) * s.map.size : 0;
    const i1 = b ? Math.min(N, (b[3] + 1) * s.map.size) : N;
    for (let i = i0; i < i1; i++) {
      if (tot[i] <= 0) continue;
      // Far from a depot: attrition (disease, hunger, desertion), growing with the distance.
      // Horsemen live off the land: cavalry take cavalryAttrition of it (so raids can get there and back).
      let loss = heal[i] > sc.near ? att * Math.min(1, (heal[i] - sc.near) / (sc.far - sc.near)) : 0;
      if (!sup[i]) loss = 1 - (1 - loss) * (1 - k);
      if (loss <= 0) continue;
      hit(side, i);
      for (let u = 0; u < K; u++) lrs[u][i] = 1 - (1 - lrs[u][i]) * (1 - (u === KIND.CAVALRY ? loss * sc.cavalryAttrition : loss));
    }
  }
}

/**
 * A fallen capital is not the end: the court moves to the kingdom's biggest
 * town. A kingdom with no town left has fallen.
 */
/**
 * The court sits in the kingdom's biggest town. A camp becomes a capital in
 * its first finished town; later the court moves to a town much bigger than
 * the capital, and the old seat stays behind as a town.
 */
function updateCourt(s: SimState): void {
  const k = cfg.kingdom;
  const every = Math.max(1, Math.round(k.courtCheckSeconds * TPS));
  if (s.tick % every !== 0) return;
  const tc = cfg.structures.town;
  for (const side of SIDES) {
    const st = s.sides[side];
    if (st.capitalHp <= 0 || st.fallen) continue;
    // The capital's people grow like a town's.
    if (st.founded) st.courtPeople += tc.growthPerSecond * st.courtPeople * (1 - st.courtPeople / k.courtRoom) * k.courtCheckSeconds;
    const town = s.structures
      .filter((t) => t.side === side && t.kind === 'town' && t.progress >= 1 && !t.rebel)
      .sort((p, q) => q.people - p.people || p.id - q.id)[0];
    if (!town) continue;
    // A kingdom is founded only once one of its towns has grown rich: a city
    // in the making, with a market. Until then the settlers' camp is the seat.
    if (!st.founded && (town.people < k.foundPeople || !has(town, k.foundBuilding))) continue;
    if (st.founded && (town.people < k.courtMinPeople || town.people < st.courtPeople * k.courtMoveMargin)) continue;
    const b = s.map.bases[side];
    if (!town.name) town.name = placeName(s, false);
    const label = town.name;
    if (st.founded) {
      // The old seat stays as a town.
      const old: Structure = {
        id: s.nextId++,
        side,
        kind: 'town',
        x: b.x,
        y: b.y,
        progress: 1,
        hp: 0,
        ordered: false,
        rebel: false,
        bandits: false,
        level: 1,
        work: 0,
        people: st.courtPeople,
        age: 0,
        name: s.sides[side].courtName,
      };
      old.level = old.people >= tc.levelAtPeople[1] ? 3 : old.people >= tc.levelAtPeople[0] ? 2 : 1;
      old.hp = tc.hp[old.level - 1];
      s.structures.push(old);
    }
    s.structures.splice(s.structures.indexOf(town), 1);
    b.x = Math.floor(town.x);
    b.y = Math.floor(town.y);
    s.home[side] = buildField(s.map, b.x, b.y);
    const share = st.capitalHp / (cfg.capital.hp * (st.founded ? 1 : k.campHp));
    st.capitalHp = cfg.capital.hp * Math.max(0.5, share);
    st.courtPeople = town.people;
    st.courtName = town.name;
    const first = !st.founded;
    st.founded = true;
    chronicle(s, 'kingdom', first ? `${KINGDOM_NAMES[side]} is founded, with ${label} its capital.` : `The court of ${KINGDOM_NAMES[side]} moves to ${label}.`, b.x, b.y, side);
    s.events.push({ side, text: first ? `Your people have founded a kingdom: ${label} is the capital.` : `${label} is now your biggest town: the court moves there.`, x: b.x, y: b.y });
    for (const o of SIDES) if (o !== side) s.events.push({ side: o, text: first ? `${KINGDOM_NAMES[side]} has founded a kingdom at ${label}.` : `The court of ${KINGDOM_NAMES[side]} has moved to ${label}.`, x: b.x, y: b.y });
  }
}

export function checkOutcome(s: SimState): void {
  if (s.outcome) return;
  updateCourt(s);
  for (const side of SIDES) {
    const st = s.sides[side];
    if (st.capitalHp > 0 || st.fallen) continue;
    const town = s.structures
      .filter((t) => t.side === side && t.kind === 'town' && t.progress >= 1 && !t.rebel)
      .sort((p, q) => q.people - p.people || p.id - q.id)[0];
    if (!town) {
      fall(s, side);
      continue;
    }
    s.structures.splice(s.structures.indexOf(town), 1);
    st.courtPeople = town.people;
    st.courtName = town.name;
    st.founded = true;
    const b = s.map.bases[side];
    b.x = town.x;
    b.y = town.y;
    s.home[side] = buildField(s.map, b.x, b.y);
    st.capitalHp = cfg.capital.hp * cfg.kingdom.newCapitalHp;
    st.capSiege = null;
    chronicle(s, 'war', `The capital of ${KINGDOM_NAMES[side]} falls; the court flees to ${town.name || 'another town'}.`, b.x, b.y, side);
    s.events.push({ side, text: 'Your capital has fallen! The court moves to your biggest town.', x: b.x, y: b.y });
    for (const o of SIDES) if (o !== side) s.events.push({ side: o, text: `The capital of ${KINGDOM_NAMES[side]} has fallen! Their court flees to another town.`, x: b.x, y: b.y });
  }
  // The last kingdom standing wins.
  const standing = SIDES.filter((sd) => !s.sides[sd].fallen);
  if (standing.length === 1) s.outcome = { winner: standing[0], tick: s.tick };
}

/** A kingdom with no capital and no town left is gone: its soldiers scatter, its forts and towers stand empty. */
function fall(s: SimState, side: Side): void {
  const st = s.sides[side];
  if (st.fallen) return;
  st.fallen = true;
  st.capitalHp = 0;
  st.capSiege = null;
  s.armies = s.armies.filter((a) => a.side !== side);
  for (const t of s.structures) if (t.side === side) t.rebel = true;
  for (const o of SIDES) {
    s.war[side][o] = false;
    s.war[o][side] = false;
  }
  if (s.alliance && (s.alliance.allies.includes(side) || s.alliance.against === side)) s.alliance = null;
  const b = s.map.bases[side];
  chronicle(s, 'kingdom', `${KINGDOM_NAMES[side]} has fallen. Its kingdom is no more.`, b.x, b.y, side);
  for (const o of SIDES) s.events.push({ side: o, text: o === side ? 'Your kingdom has fallen.' : `${KINGDOM_NAMES[side]} has fallen!`, x: b.x, y: b.y });
}

/**
 * Towns fell the forest round them: once in a while each finished town turns
 * one forest tile near it into open land (for fields and roads). The tiles
 * changed are listed in s.cleared for the view to repaint. Also tells
 * everyone when the winter comes and goes.
 */
export function updateLandscape(s: SimState): void {
  const k = cfg.kingdom;
  const perSeason = k.secondsPerSeason * TPS;
  if (s.tick > 0 && s.tick % perSeason === 0) {
    const season = seasonAt(s.tick);
    const text = season === 3 ? 'Winter has come: armies march slower, and soldiers far from home freeze and starve. The rivers freeze: armies can cross on the ice.' : season === 0 ? 'Spring: the snow melts, the ice breaks and the roads open again.' : season === 2 ? 'Autumn: the harvest is in, and more recruits come to the banners.' : '';
    if (season === 3) chronicle(s, 'season', `Winter of year ${1 + Math.floor(s.tick / perSeason / k.seasons.length)} comes.`, s.map.size / 2, s.map.size / 2);
    if (text) for (const sd of SIDES) s.events.push({ side: sd, text, x: s.map.bases[sd].x, y: s.map.bases[sd].y });
  }
  if (s.tick % (k.clearEverySeconds * TPS) !== 0) return;
  const m = s.map;
  const size = m.size;
  for (const st of s.structures) {
    if (st.kind !== 'town' || st.progress < 1) continue;
    const r = k.clearRadius + k.clearPerLevel * st.level;
    // A few tries at a forest tile in reach; the nearer ones first, by luck.
    for (let tries = 0; tries < 6; tries++) {
      const a = nextFloat(s.rng) * Math.PI * 2;
      const d = Math.sqrt(nextFloat(s.rng)) * r;
      const x = Math.floor(st.x + Math.cos(a) * d);
      const y = Math.floor(st.y + Math.sin(a) * d);
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const i = y * size + x;
      if (m.terrain[i] !== T.FOREST) continue;
      m.terrain[i] = T.PLAINS;
      s.cleared.push(i);
      break;
    }
  }
  // The wild takes back empty land: open ground nobody holds, with no road,
  // grows over from the forest beside it.
  for (let tries = 0; tries < k.regrowTries; tries++) {
    const x = 1 + Math.floor(nextFloat(s.rng) * (size - 2));
    const y = 1 + Math.floor(nextFloat(s.rng) * (size - 2));
    const i = y * size + x;
    if (m.terrain[i] !== T.PLAINS || s.owner[i] !== -1 || s.road[i] > 0) continue;
    let woods = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (m.terrain[i + dy * size + dx] === T.FOREST) woods++;
    if (woods < k.regrowNeighbours) continue;
    m.terrain[i] = T.FOREST;
    s.cleared.push(i);
  }
}

/**
 * De jure borders: each side's claim grows on the land it holds and fades
 * slowly where it doesn't. Also works out, per province, the share of its
 * tiles each side claims but another holds (its lost land).
 */
export function updateClaims(s: SimState): void {
  const c = cfg.claims;
  const dt = cfg.territory.updateEveryTicks / TPS;
  const up = dt / c.holdSeconds;
  const down = dt / c.fadeSeconds;
  const own = s.owner;
  const reg = s.map.region;
  const N = own.length;
  for (const r of s.regions) for (const sd of SIDES) r.lost[sd] = 0;
  for (const sd of SIDES) {
    const C = s.claim[sd];
    for (let i = 0; i < N; i++) {
      const o = own[i];
      if (o === sd) C[i] = Math.min(1, C[i] + up);
      else if (C[i] > 0) {
        C[i] = Math.max(0, C[i] - down);
        if (o >= 0 && C[i] >= c.claimedAt && reg[i] >= 0) s.regions[reg[i]].lost[sd]++;
      }
    }
  }
  s.regions.forEach((r, k) => {
    const n = s.map.regions[k].tiles || 1;
    for (const sd of SIDES) r.lost[sd] /= n;
  });
}
