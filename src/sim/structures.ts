// Forts, towns, farms and roads: the land filling in.
//
// A structure starts as a building site. Soldiers of its side standing within
// `workRadius` tiles build it (up to `maxWorkers` at a time count). Enemies
// standing there with none of the owner's soldiers wear it down; at 0 hp it
// is destroyed.
//  - Forts protect their side's soldiers nearby (less damage taken) and have
//    a tower. Soldiers who stay at a finished fort keep working on it, and it
//    goes up a level: palisade, stone fort, citadel (stronger at each).
//  - Towns have people. While a town is in supply its people grow toward the
//    room its farms give; it farms the open plains round it (more farmland
//    as it grows) and goes up a level with its people: village, town, city.
//    People bring recruits and raise the army cap (see armies.ts recruit).
//    A besieged town loses people; enemy territory over a farm burns it.
//  - Roads: every soldier step adds traffic to a tile; busy tiles become
//    tracks, then roads, which are faster to march on and which new routes
//    follow. Traffic fades; roads stay.

import { flee } from './refugees';
import { updateHealFields } from './wounded';
import { siegeFell, wallTake } from './siege';
import { moraleShock } from './morale';
import { bonus } from './crafts';
import { cfg, DT, KIND, T, TPS } from './config';
import { KIND_WORDS, passable, tileOf } from './map';
import { nextFloat } from './rng';
import { KINGDOM_NAMES, SIDES, type Side, type SimState, type Structure, type StructureKind } from './state';
import { chronicle, nearPlace } from './chronicle';

/** Per tile, the level (1..3) of the best finished fort of each side covering it; 0 none. Rebuilt with territory. */
export let fortCover: Uint8Array[] = SIDES.map(() => new Uint8Array(0));

export function structureName(st: { kind: StructureKind; level: number; name?: string }): string {
  const kind = cfg.structures[st.kind].levelNames[Math.max(0, Math.min(2, st.level - 1))];
  return st.name ? `${kind} of ${st.name}` : kind;
}

const START = ['Ash', 'Bar', 'Bram', 'Cal', 'Thorn', 'Elder', 'Crow', 'Dun', 'Wyn', 'Fen', 'Hal', 'Kel', 'Lin', 'Mar', 'Nor', 'Os', 'Pen', 'Ros', 'Sel', 'Tam', 'Ul', 'Wex', 'Yar', 'Whit'];
const END = ['ford', 'wick', 'by', 'ton', 'dale', 'mere', 'bury', 'stead', 'ham', 'holt', 'well', 'gate', 'mouth', 'field', 'thorpe', 'haven'];
const FORT_END = ['hold', 'keep', 'watch', 'guard', 'wall', 'tor'];

/** A new place name, not yet used by any structure. */
export function placeName(s: SimState, fort: boolean): string {
  const ends = fort ? FORT_END : END;
  let name = '';
  for (let t = 0; t < 40 && (!name || s.structures.some((q) => q.name === name)); t++)
    name = START[Math.floor(nextFloat(s.rng) * START.length)] + ends[Math.floor(nextFloat(s.rng) * ends.length)];
  return name;
}
export function maxHp(st: { kind: StructureKind; level: number }): number {
  return cfg.structures[st.kind].hp[st.level - 1];
}

/** Start a building site, if the side may have another of this kind there. */
export function addStructure(s: SimState, side: Side, kind: StructureKind, x: number, y: number, ordered: boolean): Structure | null {
  const c = cfg.structures;
  const i = tileOf(s.map, { x, y });
  if (!passable(s.map, i)) return null;
  const mine = s.structures.filter((t) => t.side === side && t.kind === kind && !t.rebel);
  if (mine.length >= c[kind].max) return null;
  if (s.structures.some((t) => Math.hypot(t.x - x, t.y - y) < c.minSpacing)) return null;
  for (const b of s.map.bases) if (Math.hypot(b.x - x, b.y - y) < c.minSpacing) return null;
  const st: Structure = {
    id: s.nextId++,
    side,
    kind,
    x: Math.floor(x) + 0.5,
    y: Math.floor(y) + 0.5,
    progress: 0,
    hp: c[kind].hp[0] * 0.25,
    ordered,
    rebel: false,
    bandits: false,
    level: 1,
    work: 0,
    people: 0,
    age: 0,
    name: '',
  };
  // Building on the ruins of one of the same kind: part of the work is already there.
  const ru = c.ruins;
  const ri = s.ruins.findIndex((r) => r.kind === kind && Math.hypot(r.x - st.x, r.y - st.y) <= ru.ruinReach);
  if (ri >= 0) {
    st.progress = ru.ruinHeadStart;
    st.hp = c[kind].hp[0] * ru.ruinHeadStart;
    s.ruins.splice(ri, 1);
  }
  s.structures.push(st);
  return st;
}

/** A structure is gone: leave ruins. */
export function ruin(s: SimState, st: Structure): void {
  s.structures.splice(s.structures.indexOf(st), 1);
  if (st.progress >= 1) s.ruins.push({ x: st.x, y: st.y, kind: st.kind, level: st.level, age: 0, abandoned: false });
}

export function updateStructures(s: SimState): void {
  const c = cfg.structures;
  const size = s.map.size;
  const R = c.workRadius;
  // Ruins crumble away.
  for (const r of s.ruins) r.age += DT;
  const life = (r: { abandoned: boolean }) => (r.abandoned ? cfg.settle.abandonedRuinSeconds : c.ruins.ruinSeconds);
  if (s.ruins.some((r) => r.age > life(r))) s.ruins = s.ruins.filter((r) => r.age <= life(r));
  for (const st of [...s.structures]) {
    if (st.progress >= 1) {
      st.age += DT;
      if (!st.name && st.kind !== 'tower' && st.age >= c.nameAfterSeconds) {
        st.name = placeName(s, st.kind === 'fort');
        // The province takes its name from its first named town.
        const prov = s.map.regions[s.map.region[tileOf(s.map, st)]];
        if (st.kind === 'town' && prov && !prov.name) {
          const w = KIND_WORDS[prov.kind];
          prov.name = `${st.name} ${w[st.id % w.length]}`;
        }
        if (st.kind === 'town' && !s.structures.some((o) => o !== st && o.side === st.side && o.kind === 'town' && o.name)) chronicle(s, 'town', `${KINGDOM_NAMES[st.side]} builds its first town, ${st.name}.`, st.x, st.y, st.side as Side);
        s.events.push({ side: st.side, text: `Your people have named a ${structureName({ ...st, name: '' })}: ${st.name}.`, x: st.x, y: st.y });
      }
    }
    if (st.rebel) {
      rebelTown(s, st);
      continue;
    }
    const kc = c[st.kind];
    const own = s.tot[st.side];
    const foe = s.foe[st.side];
    const ownWorkers = s.totK[st.side][KIND.WORKER];
    let mine = 0;
    let civ = 0;
    let theirs = 0;
    const cx = Math.floor(st.x);
    const cy = Math.floor(st.y);
    for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y++)
      for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x++) {
        mine += own[y * size + x];
        civ += ownWorkers[y * size + x];
        theirs += foe[y * size + x];
      }
    // Workers build several times as fast as soldiers.
    const workers = Math.min(mine - civ, c.maxWorkers) + Math.min(civ, c.maxWorkers) * cfg.workers.buildSpeed;
    const full = maxHp(st);
    if (st.progress < 1 && mine > 0) {
      const work = (workers * DT) / kc.buildCost;
      st.progress = Math.min(1, st.progress + work);
      st.hp = Math.min(full, st.hp + work * full * 0.75);
      if (st.progress >= 1) {
        if (st.kind === 'town') st.people = c.town.startPeople;
        s.events.push({ side: st.side, text: `A ${structureName(st)} is finished.`, x: st.x, y: st.y });
      }
    } else if (st.kind === 'tower' && st.progress >= 1 && st.level < 3 && theirs <= 1 && st.age >= c.tower.upgradeAfterSeconds[st.level - 1]) {
      // Towers left in peace are rebuilt in stone.
      st.level++;
      st.hp = maxHp(st);
      s.events.push({ side: st.side, text: `A watchtower was rebuilt as a ${structureName(st)}.`, x: st.x, y: st.y });
    } else if (st.kind === 'fort' && st.progress >= 1 && st.level < 3 && mine > 0 && theirs <= 1) {
      // Soldiers stationed at a fort keep strengthening it.
      st.work += workers * DT;
      if (st.work >= c.fort.upgradeCost[st.level - 1]) {
        st.level++;
        st.work = 0;
        st.hp = maxHp(st);
        s.events.push({ side: st.side, text: `A fort was strengthened into a ${structureName(st)}.`, x: st.x, y: st.y });
      }
    }
    if (theirs > 1 && mine < 1) {
      st.hp -= theirs * c.damagePerEnemy * wallTake(st) * DT;
      if (st.kind === 'town') st.people *= 1 - c.town.siegeLossPerSecond * DT;
      if (st.hp <= 0 && st.kind === 'town' && st.progress >= 1 && nextFloat(s.rng) < (st.siege ? cfg.siege.captureChance : c.ruins.captureChance)) {
        // A town is taken, not razed: the border moves.
        const taker = strongestFoe(s, st);
        siegeFell(s, st, taker);
        chronicle(s, 'war', `${KINGDOM_NAMES[taker]} takes ${st.name || `a ${structureName(st)}`} from ${KINGDOM_NAMES[st.side]}.`, st.x, st.y, taker);
        s.events.push({ side: st.side, text: `Your ${structureName(st)} was taken by the enemy!`, x: st.x, y: st.y });
        s.events.push({ side: taker, text: `You took an enemy ${structureName(st)}. Our soldiers nearby take heart; theirs waver.`, x: st.x, y: st.y });
        moraleShock(s, st.x, st.y, st.level, st.side as Side, taker);
        const loser = st.side as Side;
        const fled = st.people * (1 - cfg.rebellion.keepPeople) * cfg.refugees.share;
        st.side = taker;
        st.people *= cfg.rebellion.keepPeople;
        st.hp = maxHp(st) * 0.25;
        refugeesFrom(s, st, loser, fled);
      } else if (st.hp <= 0) {
        siegeFell(s, st, strongestFoe(s, st));
        if (st.kind === 'town' && st.progress >= 1 && st.side >= 0) chronicle(s, 'war', `${st.name || `A ${KINGDOM_NAMES[st.side]} town`} is burnt to the ground.`, st.x, st.y, st.side as Side);
        const burntPeople = st.kind === 'town' && st.progress >= 1 && st.side >= 0 && !st.rebel ? st.people * cfg.refugees.share : 0;
        ruin(s, st);
        if (burntPeople > 0) refugeesFrom(s, st, st.side as Side, burntPeople);
        s.events.push({ side: st.side, text: `Your ${structureName(st)} was destroyed!`, x: st.x, y: st.y });
        const by = strongestFoe(s, st);
        s.events.push({ side: by, text: `You destroyed an enemy ${structureName(st)}.`, x: st.x, y: st.y });
        if (st.kind !== 'tower' && st.side >= 0) moraleShock(s, st.x, st.y, st.level, st.side as Side, by);
      }
    } else if (st.progress >= 1 && theirs <= 1) st.hp = Math.min(full, st.hp + c.regenPerSecond * DT);
  }
}

/** People flee a fallen town toward their kingdom's other towns; the field is rebuilt now the town is lost. */
function refugeesFrom(s: SimState, st: Structure, side: Side, n: number): void {
  if (n < cfg.refugees.minPeople) return;
  updateHealFields(s, side);
  flee(s, st, side, n);
  s.events.push({ side, text: `${Math.round(n).toLocaleString('en')} people flee ${st.name || 'the fallen town'} for our other towns.`, x: st.x, y: st.y });
}

/** Soldiers of each side within the work radius of a structure. */
function sidesAt(s: SimState, st: Structure): number[] {
  const size = s.map.size;
  const R = cfg.structures.workRadius;
  const n = SIDES.map(() => 0);
  const cx = Math.floor(st.x);
  const cy = Math.floor(st.y);
  for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y++)
    for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x++) for (const sd of SIDES) n[sd] += s.tot[sd][y * size + x];
  return n;
}

/** The foe of a structure's side with the most soldiers at it. */
function strongestFoe(s: SimState, st: Structure): Side {
  const n = sidesAt(s, st);
  let best: Side = st.side;
  let bn = -1;
  for (const sd of SIDES) if (s.war[st.side][sd] && n[sd] > bn) {
    bn = n[sd];
    best = sd;
  }
  return best;
}

/** A free (rebel) town: soldiers of any side at it wear it down; it goes to whoever has most there. */
function rebelTown(s: SimState, st: Structure): void {
  const c = cfg.structures;
  const n = sidesAt(s, st);
  const all = n.reduce((p, q) => p + q, 0);
  if (all > 1) {
    st.hp -= all * c.damagePerEnemy * DT;
    if (st.hp <= 0) {
      const taker = SIDES.reduce((p, q) => (n[q] > n[p] ? q : p));
      const was = st.side;
      st.side = taker;
      st.rebel = false;
      st.bandits = false;
      st.people *= cfg.rebellion.keepPeople;
      st.hp = maxHp(st) * 0.25;
      chronicle(s, 'war', `${KINGDOM_NAMES[taker]} takes the free town of ${st.name || 'a nameless place'}.`, st.x, st.y, taker);
      s.events.push({ side: taker, text: was === taker ? 'The town is yours again.' : 'You took a free town.', x: st.x, y: st.y });
      for (const o of SIDES) if (o !== taker) s.events.push({ side: o, text: 'Another kingdom took a free town.', x: st.x, y: st.y });
    }
  } else st.hp = Math.min(maxHp(st), st.hp + c.regenPerSecond * DT);
}

/** Big towns may rise up. Checked every `checkEverySeconds`. */
function rebellions(s: SimState, supplied: (side: Side, i: number) => boolean): void {
  const r = cfg.rebellion;
  if (!s.rebellion || s.tick === 0 || s.tick % (r.checkEverySeconds * TPS) !== 0) return;
  for (const st of s.structures) {
    if (st.kind !== 'town' || st.rebel || st.progress < 1) continue;
    const home = s.map.bases[st.side];
    let guards = 0;
    const size = s.map.size;
    for (let y = Math.max(0, Math.floor(st.y) - 4); y <= Math.min(size - 1, Math.floor(st.y) + 4); y++)
      for (let x = Math.max(0, Math.floor(st.x) - 4); x <= Math.min(size - 1, Math.floor(st.x) + 4); x++) guards += s.tot[st.side][y * size + x];
    // Old claims: on land another kingdom claims more strongly, the people may go over to it.
    const cl = cfg.claims;
    const ti = tileOf(s.map, st);
    const ownClaim = s.claim[st.side][ti];
    let claimant: Side | -1 = -1;
    let pull = 0;
    for (const o of SIDES)
      if (o !== st.side && s.claim[o][ti] >= cl.claimedAt && s.claim[o][ti] - ownClaim > pull) {
        claimant = o;
        pull = s.claim[o][ti] - ownClaim;
      }
    if (claimant >= 0) {
      const odds = cl.defectChance * pull * (guards >= r.guardedSoldiers ? r.guardedFactor : 1);
      if (nextFloat(s.rng) < odds) {
        const from = st.side as Side;
        const to = claimant as Side;
        const nm = st.name || 'a town';
        chronicle(s, 'town', `${nm} goes over from ${KINGDOM_NAMES[from]} to ${KINGDOM_NAMES[to]} of its own will.`, st.x, st.y, to);
        s.events.push({ side: from, text: `The people of ${nm} remember they were ${KINGDOM_NAMES[to]}'s, and have gone over to them!`, x: st.x, y: st.y });
        s.events.push({ side: to, text: `${nm}, once ours, has come back to us of its own will!`, x: st.x, y: st.y });
        for (const o of SIDES) if (o !== from && o !== to) s.events.push({ side: o, text: `${nm} has gone over from ${KINGDOM_NAMES[from]} to ${KINGDOM_NAMES[to]}.`, x: st.x, y: st.y });
        st.side = to;
        st.siege = null;
        st.hp = maxHp(st);
        continue;
      }
    }
    if (st.people < r.minPeople) continue;
    let chance = r.chance * (st.people / r.chancePeople) * (1 + Math.hypot(st.x - home.x, st.y - home.y) * r.distanceFactor);
    if (claimant >= 0) chance *= cl.restlessFactor;
    if (guards >= r.guardedSoldiers) chance *= r.guardedFactor;
    if (!supplied(st.side, tileOf(s.map, st))) chance *= r.cutOffFactor;
    if (nextFloat(s.rng) >= chance) continue;
    st.rebel = true;
    st.hp = maxHp(st);
    chronicle(s, 'town', `${st.name || 'A town'} rebels against ${KINGDOM_NAMES[st.side]}.`, st.x, st.y, st.side as Side);
    s.events.push({ side: st.side, text: `Your ${structureName(st)} has rebelled! It is a free town now.`, x: st.x, y: st.y });
    for (const o of SIDES) if (o !== st.side) s.events.push({ side: o, text: `An enemy ${structureName(st)} has rebelled against them.`, x: st.x, y: st.y });
  }
}

/**
 * The slow life of the land, once per territory update (`secs` seconds):
 * towns grow and farm, farms under enemy territory burn, traffic turns into
 * roads.
 */
export function updateLand(s: SimState, supplied: (side: Side, i: number) => boolean): void {
  const size = s.map.size;
  const N = size * size;
  const secs = cfg.territory.updateEveryTicks / TPS;
  const farm = s.farm;
  const own = s.owner;
  const tc = cfg.structures.town;

  // Farms on land no longer the farmer's burn.
  for (let i = 0; i < N; i++) if (farm[i] >= 0 && own[i] !== farm[i]) farm[i] = -1;
  // Raiders and passing enemies burn the fields they stand on.
  const burn = cfg.raids.burnFrom;
  for (let i = 0; i < N; i++) {
    const f = farm[i];
    if (f < 0 || s.foe[f][i] <= burn) continue;
    farm[i] = -1;
    s.blight[i] += cfg.raids.burnBlight;
  }

  rebellions(s, supplied);
  for (const st of s.structures) {
    if (st.kind !== 'town' || st.progress < 1 || st.rebel) continue;
    const R = tc.farmRadius[st.level - 1];
    const cx = Math.floor(st.x);
    const cy = Math.floor(st.y);
    // Count its farms and plant new ones nearest first.
    let farms = 0;
    let planted = 0;
    const want = Math.max(1, Math.round(tc.newFarmsPerSecond * secs));
    for (let r = 1; r <= R; r++)
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
          const i = y * size + x;
          if (farm[i] === st.side) {
            farms++;
            continue;
          }
          if (planted < want && farm[i] < 0 && s.blight[i] <= cfg.blight.farmBelow && own[i] === st.side && s.map.terrain[i] === T.PLAINS && s.road[i] === 0) {
            farm[i] = st.side;
            farms++;
            planted++;
          }
        }
    // People grow toward the room the farms give, while the town is in supply.
    const room = (tc.baseRoom + farms * tc.roomPerFarm) * bonus(st, 'room');
    const i = tileOf(s.map, st);
    if (supplied(st.side, i)) st.people += tc.growthPerSecond * bonus(st, 'growth') * Math.max(0, 1 - s.blight[i] * cfg.blight.townHit) * st.people * (1 - st.people / room) * secs;
    st.people = Math.max(0, st.people);
    const before = st.level;
    st.level = st.people >= tc.levelAtPeople[1] ? 3 : st.people >= tc.levelAtPeople[0] ? 2 : 1;
    if (st.level > before) {
      st.hp = Math.min(maxHp(st), st.hp + (maxHp(st) - tc.hp[before - 1]));
      s.events.push({ side: st.side, text: `Your village has grown into a ${structureName(st)}.`, x: st.x, y: st.y });
    }
    st.hp = Math.min(st.hp, maxHp(st));
  }

  // Roads.
  const rc = cfg.roads;
  const fade = Math.pow(1 - rc.fadePerSecond, secs);
  const tr = s.traffic;
  const road = s.road;
  const ter = s.map.terrain;
  const bc = cfg.bridges;
  // Bridges where soldiers fight may be burnt.
  const burnOdds = 1 - Math.pow(1 - bc.burnPerSecond, secs);
  for (let i = 0; i < N; i++) {
    if (ter[i] === T.BRIDGE && SIDES.some((sd) => s.contact[sd][i] > 0) && nextFloat(s.rng) < burnOdds) burnBridge(s, i);
    const v = tr[i];
    if (v <= 0) continue;
    if (v >= rc.roadAt) road[i] = 2;
    else if (v >= rc.trackAt && road[i] < 1) road[i] = 1;
    tr[i] = v * fade;
    // A busy crossing of a river, in land a kingdom holds in peace, is bridged.
    if (v >= bc.trafficAt && (ter[i] === T.RIVER || ter[i] === T.FORD)) {
      const side = s.owner[i];
      if (side >= 0 && s.foe[side][i] <= 0 && bridgeable(s, i)) buildBridge(s, i, side as Side);
    }
  }
}

const wet = (t: number) => t === T.RIVER || t === T.FORD || t === T.BRIDGE || t === T.WATER;
const AXES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

/**
 * A bridge is a line across a narrow river: along some line through the tile
 * there is dry land on both banks within maxSpan tiles, the tile carries on
 * from a bridge or a road on that line (so it grows out from a bank, tile by
 * tile), and no bridge already runs right beside it.
 */
function bridgeable(s: SimState, i: number): boolean {
  const size = s.map.size;
  const ter = s.map.terrain;
  const x = i % size;
  const y = Math.floor(i / size);
  const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < size && yy < size ? yy * size + xx : -1);
  const span = cfg.bridges.maxSpan;
  for (const [ax, ay] of AXES) {
    let n = 1;
    let banks = 0;
    for (const dir of [1, -1]) {
      for (let k = 1; k <= span; k++) {
        const j = at(x + ax * k * dir, y + ay * k * dir);
        if (j < 0) break;
        if (!wet(ter[j])) {
          if (ter[j] !== T.MOUNTAIN) banks++;
          break;
        }
        n++;
      }
    }
    if (banks !== 2 || n > span) continue;
    let joined = false;
    for (const dir of [1, -1]) {
      const j = at(x + ax * dir, y + ay * dir);
      if (j >= 0 && (ter[j] === T.BRIDGE || (s.road[j] > 0 && !wet(ter[j])))) joined = true;
    }
    if (!joined) continue;
    let beside = false;
    for (const dir of [1, -1]) {
      const j = at(x - ay * dir, y + ax * dir);
      if (j >= 0 && ter[j] === T.BRIDGE) beside = true;
    }
    if (!beside) return true;
  }
  return false;
}

/** A bridge burns in the fighting and the river is open water again; the first at a crossing is told. */
function burnBridge(s: SimState, i: number): void {
  const size = s.map.size;
  const x = i % size;
  const y = Math.floor(i / size);
  s.map.terrain[i] = T.RIVER;
  s.road[i] = 0;
  s.traffic[i] = 0;
  s.cleared.push(i);
  const R = cfg.bridges.sameCrossing;
  if (s.tick - (s.bridgeBurnt ?? -1e9) < cfg.bridges.newsGapSeconds * TPS) return;
  s.bridgeBurnt = s.tick;
  const place = nearPlace(s, x + 0.5, y + 0.5, R * 8);
  chronicle(s, 'war', `The bridge ${place ? `near ${place}` : 'in the wilds'} burns in the fighting.`, x + 0.5, y + 0.5);
  for (const sd of SIDES) s.events.push({ side: sd, text: `The bridge ${place ? `near ${place}` : 'in the wilds'} is burning!`, x: x + 0.5, y: y + 0.5 });
}

/** Turn a river tile into a bridge; the first one at a crossing goes in the chronicle. */
function buildBridge(s: SimState, i: number, side: Side): void {
  const size = s.map.size;
  const x = i % size;
  const y = Math.floor(i / size);
  const R = cfg.bridges.sameCrossing;
  let old = false;
  for (let yy = Math.max(0, y - R); yy <= Math.min(size - 1, y + R) && !old; yy++)
    for (let xx = Math.max(0, x - R); xx <= Math.min(size - 1, x + R); xx++)
      if (s.map.terrain[yy * size + xx] === T.BRIDGE) {
        old = true;
        break;
      }
  s.map.terrain[i] = T.BRIDGE;
  s.road[i] = Math.max(s.road[i], 1);
  s.cleared.push(i);
  if (old) return;
  const place = nearPlace(s, x + 0.5, y + 0.5);
  chronicle(s, 'bridge', `${KINGDOM_NAMES[side]} bridges the river ${place ? `near ${place}` : 'in the wilds'}.`, x + 0.5, y + 0.5, side);
  s.events.push({ side, text: `Our people have bridged the river ${place ? `near ${place}` : 'in the wilds'}: soldiers cross there quickly now.`, x: x + 0.5, y: y + 0.5 });
}

/** Mark the tiles each side's finished forts cover, with the best fort level. */
export function updateFortCover(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (fortCover[0].length !== N) fortCover = SIDES.map(() => new Uint8Array(N));
  for (const f of fortCover) f.fill(0);
  fortCover[1].fill(0);
  for (const st of s.structures) {
    if (st.kind !== 'fort' || st.progress < 1) continue;
    const R = cfg.structures.fort.coverRadius[st.level - 1];
    const cov = fortCover[st.side];
    for (let y = Math.floor(st.y - R); y <= Math.floor(st.y + R); y++)
      for (let x = Math.floor(st.x - R); x <= Math.floor(st.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if (Math.hypot(x + 0.5 - st.x, y + 0.5 - st.y) <= R) {
          const i = y * size + x;
          if (cov[i] < st.level) cov[i] = st.level;
        }
      }
  }
}
