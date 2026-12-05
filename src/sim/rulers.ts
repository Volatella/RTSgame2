// Rulers. Each kingdom has a named King or Queen with a temperament that
// leans its generals one way (see temper). Rulers reign a few years, die and
// are succeeded; the story goes in the chronicle. Names and temperaments come
// from a hash of the seed, kingdom and reign number, not the sim's random
// stream, so adding rulers does not reshuffle anything else.

import { chronicle } from './chronicle';
import { cfg, TPS } from './config';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';

export type Temper = 'bold' | 'cautious' | 'builder' | 'just';

export interface Ruler {
  name: string;
  queen: boolean;
  temper: Temper;
  /** Reign number in this kingdom (1 = the founder). */
  reign: number;
  /** Regnal number ("II") when the name came back. */
  ordinal: number;
  since: number;
  dies: number;
}

const KINGS = ['Aldous', 'Bertram', 'Conrad', 'Duncan', 'Edgar', 'Florian', 'Gareth', 'Harold', 'Leopold', 'Malcolm', 'Oswin', 'Roderick', 'Stephen', 'Theobald', 'Wilfred'];
const QUEENS = ['Adela', 'Beatrix', 'Constance', 'Eleanor', 'Gisela', 'Isolde', 'Matilda', 'Philippa', 'Rosamund', 'Sibyl', 'Urraca', 'Edith', 'Margery', 'Agnes', 'Mabel'];
const TEMPERS: Temper[] = ['bold', 'cautious', 'builder', 'just'];
const EPITHET: Record<Temper, string> = { bold: 'the Bold', cautious: 'the Wary', builder: 'the Builder', just: 'the Just' };
const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII'];
export const TEMPER_TEXT: Record<Temper, string> = {
  bold: 'bold: the generals attack at worse odds and march on cities sooner',
  cautious: 'wary: the generals attack only at good odds and keep more soldiers at home',
  builder: 'a builder: more soldiers go to take new provinces, fewer on long marches',
  just: 'just: the generals do as they always have',
};

/** A number in [0, 1) from the seed, the kingdom, the reign and a salt. */
function hash01(seed: number, side: number, reign: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(side + 1, 0xc2b2ae35) ^ Math.imul(reign + 7, 0x27d4eb2f) ^ Math.imul(salt + 13, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** "Queen Edith II the Bold". */
export function rulerTitle(r: Ruler): string {
  return `${r.queen ? 'Queen' : 'King'} ${r.name}${ROMAN[r.ordinal] ?? ` ${r.ordinal}`} ${EPITHET[r.temper]}`;
}

function crown(s: SimState, side: Side, reign: number): Ruler {
  const c = cfg.rulers;
  const queen = hash01(s.seed, side, reign, 1) < 0.5;
  const list = queen ? QUEENS : KINGS;
  const name = list[Math.floor(hash01(s.seed, side, reign, 2) * list.length)];
  const temper = TEMPERS[Math.floor(hash01(s.seed, side, reign, 3) * TEMPERS.length)];
  const year = cfg.kingdom.secondsPerSeason * cfg.kingdom.seasons.length * TPS;
  const years = c.minYears + hash01(s.seed, side, reign, 4) * (c.maxYears - c.minYears);
  const st = s.sides[side];
  const before = (st.pastRulers ?? []).filter((r) => r.name === name).length;
  return { name, queen, temper, reign, ordinal: before + 1, since: s.tick, dies: s.tick + Math.round(years * year) };
}

export function updateRulers(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  for (const side of SIDES) {
    const st = s.sides[side];
    if (st.fallen) continue;
    const r = st.ruler;
    if (!r) {
      // The first ruler is crowned when the kingdom is founded.
      if (!st.founded) continue;
      const n = crown(s, side, 1);
      st.ruler = n;
      const capital = s.map.bases[side];
      chronicle(s, 'kingdom', `${rulerTitle(n)} is crowned, first ${n.queen ? 'Queen' : 'King'} of ${KINGDOM_NAMES[side]}.`, capital.x, capital.y, side);
      s.events.push({ side, text: `${rulerTitle(n)} is crowned! The ruler is ${TEMPER_TEXT[n.temper]}.`, x: capital.x, y: capital.y });
      continue;
    }
    if (s.tick < r.dies) continue;
    (st.pastRulers ??= []).push(r);
    const n = crown(s, side, r.reign + 1);
    st.ruler = n;
    const years = Math.max(1, Math.round((s.tick - r.since) / (cfg.kingdom.secondsPerSeason * cfg.kingdom.seasons.length * TPS)));
    const heir = n.queen ? 'daughter' : 'son';
    const capital = s.map.bases[side];
    chronicle(s, 'kingdom', `${rulerTitle(r)} of ${KINGDOM_NAMES[side]} dies after ${years} year${years === 1 ? '' : 's'} on the throne. ${r.queen ? 'Her' : 'His'} ${heir} is crowned ${rulerTitle(n)}.`, capital.x, capital.y, side);
    for (const sd of SIDES)
      s.events.push({ side: sd, text: sd === side ? `${rulerTitle(r)} is dead. Long live ${rulerTitle(n)}! The new ruler is ${TEMPER_TEXT[n.temper]}.` : `${KINGDOM_NAMES[side]} has a new ruler: ${rulerTitle(n)}.`, x: capital.x, y: capital.y });
  }
}

/** How a kingdom's ruler leans its generals: multipliers on the flow settings (1 = no change). */
export function temper(s: SimState, side: Side): { attack: number; guard: number; reserve: number; campaign: number; expand: number } {
  const r = s.sides[side].ruler;
  const t = r ? cfg.rulers.tempers[r.temper] : null;
  return t ?? { attack: 1, guard: 1, reserve: 1, campaign: 1, expand: 1 };
}
