/**
 * Veterans: swordsmen and spearmen who live through real fighting are
 * promoted in the loss pass (combat.ts applyLosses). Here the chronicle
 * tells when a kingdom first has cfg.kinds.veteransNews of them.
 */
import { chronicle } from './chronicle';
import { cfg, KIND, TPS } from './config';
import { KINGDOM_NAMES, SIDES, type SimState } from './state';

export function updateVeterans(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  for (const side of SIDES) {
    const st = s.sides[side];
    if (st.veterans || st.fallen) continue;
    let n = 0;
    let best = -1;
    let bx = 0;
    let by = 0;
    for (const a of s.armies) {
      if (a.side !== side || a.x0 > a.x1) continue;
      const v = a.counts[KIND.VETERAN];
      n += v;
      if (v > best) {
        best = v;
        bx = (a.x0 + a.x1 + 1) / 2;
        by = (a.y0 + a.y1 + 1) / 2;
      }
    }
    if (n < cfg.kinds.veteransNews) continue;
    st.veterans = true;
    chronicle(s, 'war', `${KINGDOM_NAMES[side]}'s soldiers are hardened by war: ${Math.round(n)} veterans now march in its ranks.`, bx, by, side);
    s.events.push({ side, text: `Our soldiers are hardened by war: ${Math.round(n)} veterans (★, gold) now fight with more strength and endurance.`, x: bx, y: by });
  }
}
