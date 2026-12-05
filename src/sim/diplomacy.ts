// Shifting alliances between the three kingdoms.
//
// A kingdom's power is its soldiers plus the land it holds. When one grows far
// stronger than both others, the two weaker ones make peace and stand together
// against it. Once the balance is back (or after a long while), the alliance
// lapses and it is everyone for themselves again.

import { cfg, TPS } from './config';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';
import { chronicle } from './chronicle';

export function power(s: SimState, side: Side): number {
  const st = s.sides[side];
  return st.fallen ? 0 : st.alive + st.land * cfg.diplomacy.powerPerTile;
}

function setWar(s: SimState, a: Side, b: Side, war: boolean): void {
  s.war[a][b] = war;
  s.war[b][a] = war;
}

export function updateDiplomacy(s: SimState): void {
  const d = cfg.diplomacy;
  if (s.tick === 0 || s.tick % Math.round(d.checkSeconds * TPS) !== 0) return;
  const standing = SIDES.filter((sd) => !s.sides[sd].fallen);
  const al = s.alliance;
  if (standing.length < 3) {
    // Two left: no alliance can hold.
    if (al) {
      setWar(s, al.allies[0], al.allies[1], true);
      s.alliance = null;
    }
    return;
  }
  const p = SIDES.map((sd) => power(s, sd));
  if (al) {
    const others = Math.max(p[al.allies[0]], p[al.allies[1]]);
    const age = (s.tick - al.since) / TPS;
    if (age >= d.minSeconds && (p[al.against] < d.breakRatio * others || age >= d.maxSeconds)) {
      setWar(s, al.allies[0], al.allies[1], true);
      s.alliance = null;
      chronicle(s, 'peace', `The alliance of ${KINGDOM_NAMES[al.allies[0]]} and ${KINGDOM_NAMES[al.allies[1]]} breaks up.`, s.map.bases[al.against].x, s.map.bases[al.against].y);
      for (const sd of SIDES) {
        const mine = al.allies.includes(sd);
        const other = al.allies.find((a) => a !== sd) ?? 0;
        s.events.push({
          side: sd,
          text: mine ? `Your alliance with ${KINGDOM_NAMES[other]} is over: it is every kingdom for itself again.` : `The alliance against you has broken up.`,
          x: s.map.bases[sd].x,
          y: s.map.bases[sd].y,
        });
      }
    }
    return;
  }
  if (s.tick < d.firstAfterSeconds * TPS) return;
  // One kingdom far stronger than both others: they ally against it.
  for (const top of SIDES) {
    const [a, b] = SIDES.filter((sd) => sd !== top);
    if (p[top] < d.formRatio * Math.max(p[a], p[b])) continue;
    setWar(s, a, b, false);
    s.alliance = { allies: [a, b], against: top, since: s.tick };
    chronicle(s, 'peace', `${KINGDOM_NAMES[a]} and ${KINGDOM_NAMES[b]} ally against mighty ${KINGDOM_NAMES[top]}.`, s.map.bases[top].x, s.map.bases[top].y, top);
    for (const sd of SIDES) {
      const other = sd === a ? b : a;
      s.events.push({
        side: sd,
        text: sd === top ? `${KINGDOM_NAMES[a]} and ${KINGDOM_NAMES[b]} fear your strength: they have allied against you!` : `You have made an alliance with ${KINGDOM_NAMES[other]} against mighty ${KINGDOM_NAMES[top]}.`,
        x: s.map.bases[top].x,
        y: s.map.bases[top].y,
      });
    }
    return;
  }
}
