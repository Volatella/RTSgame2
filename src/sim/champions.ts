// Champions: rare named heroes who rise in great battles. Each is a single
// marker (not a soldier: the soldiers stay density). A champion walks to
// where its kingdom's soldiers are fighting, lifts the morale of those round
// it, gains renown with every battle and can fall, which shakes its side.

import { chronicle, nearPlace } from './chronicle';
import { cfg, TPS } from './config';
import { passable } from './map';
import { moraleShock } from './morale';
import { nextFloat } from './rng';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';

export interface Champion {
  id: number;
  side: Side;
  name: string;
  x: number;
  y: number;
  /** Battles fought; renown grows titles. */
  battles: number;
  /** Tick it rose. */
  born: number;
  /** The battle (chronicle entry index) it last fought in, to count battles once. */
  lastBattle: number;
  /** What it is doing, for the view. */
  doing: string;
  /** Where it is heading. */
  tx: number;
  ty: number;
}

const NAMES = ['Aldric', 'Brienne', 'Cedric', 'Dagny', 'Edmund', 'Freya', 'Godric', 'Hilde', 'Ivo', 'Joan', 'Kenric', 'Leofa', 'Magnus', 'Nell', 'Osric', 'Petra', 'Quill', 'Rowena', 'Sigurd', 'Tamsin', 'Ulric', 'Vela', 'Wulf', 'Yrsa'];
const EPITHETS = ['the Bold', 'the Red', 'Ironhand', 'the Unbroken', 'the Wolf', 'Longspear', 'the Grim', 'Stormborn', 'the Lion', 'Oakheart', 'the Fair', 'Blackshield'];

/** Display name with renown: "Sir Aldric the Bold" after enough battles. */
export function championTitle(c: Champion): string {
  const k = cfg.champions;
  return c.battles >= k.legendAfter ? `${c.name}, Legend of ${KINGDOM_NAMES[c.side]}` : c.battles >= k.knightAfter ? `Sir ${c.name}` : c.name;
}

export function updateChampions(s: SimState): void {
  const k = cfg.champions;
  const size = s.map.size;
  // Rise: in a battle big enough, the side with most soldiers there may raise a champion.
  const b = s.chronicle.battle;
  if (b && b.dead >= k.riseDeaths && !b.hero && s.tick % TPS === 0) {
    b.hero = true;
    const i = Math.floor(b.y) * size + Math.floor(b.x);
    const side = SIDES.reduce((p: Side, q: Side) => (s.tot[q][i] > s.tot[p][i] ? q : p), 0 as Side);
    if (s.tot[side][i] > 0 && !s.sides[side].fallen && s.champions.filter((c) => c.side === side).length < k.perSide && nextFloat(s.rng) < k.riseChance) {
      const used = new Set(s.champions.map((c) => c.name.split(' ')[0]));
      const free = NAMES.filter((n) => !used.has(n));
      const first = free[Math.floor(nextFloat(s.rng) * free.length)] ?? 'Nameless';
      const name = `${first} ${EPITHETS[Math.floor(nextFloat(s.rng) * EPITHETS.length)]}`;
      const c: Champion = { id: s.nextId++, side, name, x: b.x, y: b.y, battles: 1, born: s.tick, lastBattle: b.entry, doing: 'Rallying the line', tx: b.x, ty: b.y };
      s.champions.push(c);
      const bn = s.chronicle.entries[b.entry]?.name;
      chronicle(s, 'hero', `In ${bn ? bn.replace(/^The /, 'the ') : 'a battle in the wilds'}, ${name} rises as a champion of ${KINGDOM_NAMES[side]}.`, b.x, b.y, side);
      for (const sd of SIDES)
        s.events.push({ side: sd, text: sd === side ? `A champion rises among our soldiers: ${name}! Those near them fight on harder.` : `${KINGDOM_NAMES[side]} has a new champion: ${name}.`, x: b.x, y: b.y });
    }
  }
  if (!s.champions.length) return;
  const think = s.tick % TPS === 0;
  for (const c of [...s.champions]) {
    const side = c.side;
    if (s.sides[side].fallen) {
      s.champions.splice(s.champions.indexOf(c), 1);
      continue;
    }
    const cx = Math.floor(c.x);
    const cy = Math.floor(c.y);
    if (think) {
      // Each second: pick where to go: the fiercest fight nearby, else the biggest crowd of ours, else home.
      const R = k.searchRadius;
      let best = -1;
      let bv = 0;
      let crowd = -1;
      let cv = 0;
      const own = s.tot[side];
      const foe = s.foe[side];
      const con = s.contact[side];
      for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y += 2)
        for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x += 2) {
          const i = y * size + x;
          const fight = (con[i] > 0 ? own[i] : 0) / (1 + Math.hypot(x - cx, y - cy) * 0.05);
          if (fight > bv) {
            bv = fight;
            best = i;
          }
          if (own[i] > cv) {
            cv = own[i];
            crowd = i;
          }
        }
      const to = bv > k.fightAt ? best : crowd;
      c.doing = bv > k.fightAt ? 'Leading the charge' : crowd >= 0 ? 'Marching with the host' : 'Riding home';
      const home = s.map.bases[side];
      const tx = to >= 0 ? (to % size) + 0.5 : home.x;
      const ty = to >= 0 ? Math.floor(to / size) + 0.5 : home.y;
      c.tx = tx;
      c.ty = ty;
      // Count a battle once.
      const bt = s.chronicle.battle;
      if (bt && bt.entry !== c.lastBattle && Math.hypot(bt.x - c.x, bt.y - c.y) < k.searchRadius) {
        c.lastBattle = bt.entry;
        c.battles++;
        if (c.battles === k.knightAfter || c.battles === k.legendAfter)
          chronicle(s, 'hero', `${c.name} of ${KINGDOM_NAMES[side]} has fought ${c.battles} battles and is now known as ${championTitle(c)}.`, c.x, c.y, side);
      }
      // The danger: foes close round the champion, and few friends.
      let foes = 0;
      let friends = 0;
      for (let y = Math.max(0, cy - 2); y <= Math.min(size - 1, cy + 2); y++)
        for (let x = Math.max(0, cx - 2); x <= Math.min(size - 1, cx + 2); x++) {
          foes += foe[y * size + x];
          friends += own[y * size + x];
        }
      const risk = Math.min(k.maxRisk, (foes * k.riskPerFoe) / (1 + friends * k.guardPerFriend) / (1 + c.battles * k.renownGuard));
      if (foes > 1 && nextFloat(s.rng) < risk) {
        s.champions.splice(s.champions.indexOf(c), 1);
        const place = nearPlace(s, c.x, c.y);
        const killer = SIDES.filter((o) => s.war[side][o]).reduce((p: Side, q: Side) => (s.tot[q][cy * size + cx] > s.tot[p][cy * size + cx] ? q : p), side);
        chronicle(s, 'hero', `${championTitle(c)} of ${KINGDOM_NAMES[side]} falls ${place ? `near ${place}` : 'in the wilds'}, after ${c.battles} battle${c.battles === 1 ? '' : 's'}.`, c.x, c.y, side);
        // A grave where they fell, for the map.
        s.chronicle.entries[s.chronicle.entries.length - 1].grave = championTitle(c);
        for (const sd of SIDES)
          s.events.push({ side: sd, text: sd === side ? `Our champion ${championTitle(c)} has fallen! Our soldiers waver.` : `${KINGDOM_NAMES[side]}'s champion ${championTitle(c)} has fallen!`, x: c.x, y: c.y });
        moraleShock(s, c.x, c.y, k.fallShockLevel, side, killer);
        continue;
      }
    }
    // Walk (on any passable tile: a rider can find a way).
    {
      const dx = c.tx - c.x;
      const dy = c.ty - c.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, k.speed / TPS);
      if (d > 0.01) {
        const nx = c.x + (dx / d) * step;
        const ny = c.y + (dy / d) * step;
        const ni = Math.floor(ny) * size + Math.floor(nx);
        if (passable(s.map, ni)) {
          c.x = nx;
          c.y = ny;
        }
      }
    }
    // The aura: soldiers near a champion hold firm.
    const A = k.auraRadius;
    const m = s.morale[side];
    const up = k.auraMorale / TPS;
    for (let y = Math.max(0, cy - A); y <= Math.min(size - 1, cy + A); y++)
      for (let x = Math.max(0, cx - A); x <= Math.min(size - 1, cx + A); x++) {
        const i = y * size + x;
        if (s.tot[side][i] > 0 && m[i] < 1) m[i] = Math.min(1, m[i] + up);
      }
  }
}
