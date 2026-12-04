// Forts and towns.
//
// A structure starts as a building site. Soldiers of its side standing within
// `workRadius` tiles build it (up to `maxWorkers` at a time count). Enemies
// standing there with none of the owner's soldiers wear it down; at 0 hp it
// is destroyed. Finished:
//  - a fort protects its side's soldiers within `coverRadius` (less damage
//    taken) and has a tower that shoots enemies within `towerRange`;
//  - a town adds recruits and army cap while it is joined to the capital,
//    and its land counts as supplied.
// Both hold the ground round them as territory (see world.ts).

import { cfg, DT } from './config';
import { passable, tileOf } from './map';
import type { Side, SimState, Structure, StructureKind } from './state';

/** 1 where a side's soldiers are covered by one of its finished forts. Rebuilt with territory. */
export let fortCover: [Uint8Array, Uint8Array] = [new Uint8Array(0), new Uint8Array(0)];

export function structureName(k: StructureKind): string {
  return k === 'fort' ? 'fort' : 'town';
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
    hp: c[kind].hp * 0.25,
    ordered,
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
    if (st.progress < 1 && mine > 0) {
      const work = (Math.min(mine, c.maxWorkers) * DT) / kc.buildCost;
      st.progress = Math.min(1, st.progress + work);
      st.hp = Math.min(kc.hp, st.hp + work * kc.hp * 0.75);
      if (st.progress >= 1) s.events.push({ side: st.side, text: `A ${structureName(st.kind)} is finished.`, x: st.x, y: st.y });
    }
    if (theirs > 1 && mine < 1) {
      st.hp -= theirs * c.damagePerEnemy * DT;
      if (st.hp <= 0) {
        s.structures.splice(s.structures.indexOf(st), 1);
        s.events.push({ side: st.side, text: `Your ${structureName(st.kind)} was destroyed!`, x: st.x, y: st.y });
        s.events.push({ side: (1 - st.side) as Side, text: `You destroyed an enemy ${structureName(st.kind)}.`, x: st.x, y: st.y });
      }
    } else if (st.progress >= 1 && theirs <= 1) st.hp = Math.min(kc.hp, st.hp + c.regenPerSecond * DT);
  }
}

/** Mark the tiles each side's finished forts cover. */
export function updateFortCover(s: SimState): void {
  const size = s.map.size;
  const N = size * size;
  if (fortCover[0].length !== N) fortCover = [new Uint8Array(N), new Uint8Array(N)];
  fortCover[0].fill(0);
  fortCover[1].fill(0);
  const R = cfg.structures.fort.coverRadius;
  for (const st of s.structures) {
    if (st.kind !== 'fort' || st.progress < 1) continue;
    const cov = fortCover[st.side];
    for (let y = Math.floor(st.y - R); y <= Math.floor(st.y + R); y++)
      for (let x = Math.floor(st.x - R); x <= Math.floor(st.x + R); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if (Math.hypot(x + 0.5 - st.x, y + 0.5 - st.y) <= R) cov[y * size + x] = 1;
      }
  }
}
