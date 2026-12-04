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

import { cfg, DT, T, TPS } from './config';
import { passable, tileOf } from './map';
import type { Side, SimState, Structure, StructureKind } from './state';

/** Per tile, the level (1..3) of the best finished fort of each side covering it; 0 none. Rebuilt with territory. */
export let fortCover: [Uint8Array, Uint8Array] = [new Uint8Array(0), new Uint8Array(0)];

export function structureName(st: { kind: StructureKind; level: number }): string {
  return cfg.structures[st.kind].levelNames[Math.max(0, Math.min(2, st.level - 1))];
}
export function maxHp(st: { kind: StructureKind; level: number }): number {
  return cfg.structures[st.kind].hp[st.level - 1];
}

/** Start a building site, if the side may have another of this kind there. */
export function addStructure(s: SimState, side: Side, kind: StructureKind, x: number, y: number, ordered: boolean): Structure | null {
  const c = cfg.structures;
  const i = tileOf(s.map, { x, y });
  if (!passable(s.map, i)) return null;
  const mine = s.structures.filter((t) => t.side === side && t.kind === kind);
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
    level: 1,
    work: 0,
    people: 0,
  };
  s.structures.push(st);
  return st;
}

export function updateStructures(s: SimState): void {
  const c = cfg.structures;
  const size = s.map.size;
  const R = c.workRadius;
  for (const st of [...s.structures]) {
    const kc = c[st.kind];
    const own = s.tot[st.side];
    const foe = s.tot[1 - st.side];
    let mine = 0;
    let theirs = 0;
    const cx = Math.floor(st.x);
    const cy = Math.floor(st.y);
    for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y++)
      for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x++) {
        mine += own[y * size + x];
        theirs += foe[y * size + x];
      }
    const workers = Math.min(mine, c.maxWorkers);
    const full = maxHp(st);
    if (st.progress < 1 && mine > 0) {
      const work = (workers * DT) / kc.buildCost;
      st.progress = Math.min(1, st.progress + work);
      st.hp = Math.min(full, st.hp + work * full * 0.75);
      if (st.progress >= 1) {
        if (st.kind === 'town') st.people = c.town.startPeople;
        s.events.push({ side: st.side, text: `A ${structureName(st)} is finished.`, x: st.x, y: st.y });
      }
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
      st.hp -= theirs * c.damagePerEnemy * DT;
      if (st.kind === 'town') st.people *= 1 - c.town.siegeLossPerSecond * DT;
      if (st.hp <= 0) {
        s.structures.splice(s.structures.indexOf(st), 1);
        s.events.push({ side: st.side, text: `Your ${structureName(st)} was destroyed!`, x: st.x, y: st.y });
        s.events.push({ side: (1 - st.side) as Side, text: `You destroyed an enemy ${structureName(st)}.`, x: st.x, y: st.y });
      }
    } else if (st.progress >= 1 && theirs <= 1) st.hp = Math.min(full, st.hp + c.regenPerSecond * DT);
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

  for (const st of s.structures) {
    if (st.kind !== 'town' || st.progress < 1) continue;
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
          if (planted < want && farm[i] < 0 && own[i] === st.side && s.map.terrain[i] === T.PLAINS && s.road[i] === 0) {
            farm[i] = st.side;
            farms++;
            planted++;
          }
        }
    // People grow toward the room the farms give, while the town is in supply.
    const room = tc.baseRoom + farms * tc.roomPerFarm;
    const i = tileOf(s.map, st);
    if (supplied(st.side, i)) st.people += tc.growthPerSecond * st.people * (1 - st.people / room) * secs;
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
  for (let i = 0; i < N; i++) {
    const v = tr[i];
    if (v <= 0) continue;
    if (v >= rc.roadAt) road[i] = 2;
    else if (v >= rc.trackAt && road[i] < 1) road[i] = 1;
    tr[i] = v * fade;
  }
}

/** Mark the tiles each side's finished forts cover, with the best fort level. */
export function updateFortCover(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (fortCover[0].length !== N) fortCover = [new Uint8Array(N), new Uint8Array(N)];
  fortCover[0].fill(0);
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
