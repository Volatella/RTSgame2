// Town buildings: workers who come to a town build its farmstead, mill, inn,
// market and smithy, one after another as the town grows. Each is a flag on
// the town with a small effect (cfg.townBuildings).

import { cfg, KIND, TPS } from './config';
import type { SimState, Structure } from './state';

export interface TownBuilding {
  name: string;
  symbol: string;
  minPeople: number;
  work: number;
  room: number;
  growth: number;
  income: number;
  cap: number;
}

export const BUILDINGS: TownBuilding[] = cfg.townBuildings.list;

export function has(st: Structure, k: number): boolean {
  return ((st.built ?? 0) & (1 << k)) !== 0;
}

/** The next building this town is ready for (-1 none). */
export function nextBuilding(st: Structure): number {
  if (st.kind !== 'town' || st.progress < 1 || st.rebel) return -1;
  for (let k = 0; k < BUILDINGS.length; k++) {
    if (has(st, k)) continue;
    return st.people >= BUILDINGS[k].minPeople ? k : -1;
  }
  return -1;
}

/** Product of a factor over the town's buildings. */
export function bonus(st: Structure, key: 'room' | 'growth' | 'income' | 'cap'): number {
  const b = st.built ?? 0;
  if (!b) return 1;
  let f = 1;
  for (let k = 0; k < BUILDINGS.length; k++) if (b & (1 << k)) f *= BUILDINGS[k][key];
  return f;
}

/** Symbols of the town's buildings, for labels. */
export function buildingSymbols(st: Structure): string {
  let out = '';
  for (let k = 0; k < BUILDINGS.length; k++) if (has(st, k)) out += BUILDINGS[k].symbol;
  return out;
}

/** Once a second: workers near a town put work into its next building. */
export function updateCrafts(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  const c = cfg.townBuildings;
  const size = s.map.size;
  const R = c.reach;
  for (const st of s.structures) {
    const k = nextBuilding(st);
    if (k < 0 || st.side < 0) continue;
    const W = s.totK[st.side as 0 | 1 | 2][KIND.WORKER];
    let w = 0;
    for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
      for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) w += W[y * size + x];
    // The townsfolk do a little themselves; visiting workers do most.
    st.craft = (st.craft ?? 0) + w * c.workPerWorker + st.people * c.workPerPerson;
    if (st.craft >= BUILDINGS[k].work) {
      st.craft = 0;
      st.built = (st.built ?? 0) | (1 << k);
      s.events.push({ side: st.side, text: `${st.name || 'A town'} has built ${/^[aeiou]/.test(BUILDINGS[k].name) ? 'an' : 'a'} ${BUILDINGS[k].name} ${BUILDINGS[k].symbol}.`, x: st.x, y: st.y });
    }
  }
}
