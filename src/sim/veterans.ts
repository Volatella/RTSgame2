/**
 * Veterans: swordsmen and spearmen who live through real fighting are
 * promoted in the loss pass (combat.ts applyLosses). Here the chronicle
 * tells when a kingdom first has cfg.kinds.veteransNews of them.
 */
import { include } from './armies';
import { chronicle } from './chronicle';
import { cfg, KIND, TPS } from './config';
import { buildField } from './field';
import { addArmy, KINGDOM_NAMES, SIDES, type Army, type Side, type SimState } from './state';

/** The side's Guard (its veterans' own army), if it has one. */
export function eliteOf(s: SimState, side: Side): Army | undefined {
  return s.armies.find((a) => a.side === side && a.elite);
}

/** Veterans in the soldiers' crowd join the Guard (made once there are guardFrom of them). */
function gather(s: SimState, side: Side): void {
  const host = s.armies.find((a) => a.side === side && a.garrison);
  if (!host || host.x0 > host.x1 || host.counts[KIND.VETERAN] <= 0) return;
  let g = eliteOf(s, side);
  if (!g) {
    let n = 0;
    for (const a of s.armies) if (a.side === side) n += a.counts[KIND.VETERAN];
    if (n < cfg.kinds.guardFrom) return;
    const b = s.map.bases[side];
    g = addArmy(s, side, b.x, b.y);
    g.elite = true;
    g.share = 0;
    g.doing = 'The Guard';
    g.mix = g.mix.map((_, k) => (k === KIND.VETERAN ? 1 : 0));
    g.field = buildField(s.map, b.x, b.y, undefined, s.road);
    g.zone = new Float32Array(s.map.size * s.map.size).fill(1e9);
    const name = KINGDOM_NAMES[side];
    chronicle(s, 'war', `${name}'s veterans gather as the Guard of ${name}.`, b.x, b.y, side);
    s.events.push({ side, text: 'Our veterans gather as the Guard: the generals will send them where the fighting is hardest.', x: b.x, y: b.y });
  }
  const size = s.map.size;
  const H = host.layers[KIND.VETERAN];
  const G = g.layers[KIND.VETERAN];
  let moved = 0;
  for (let y = host.y0; y <= host.y1; y++)
    for (let x = host.x0; x <= host.x1; x++) {
      const i = y * size + x;
      const v = H[i];
      if (v <= 0) continue;
      H[i] = 0;
      G[i] += v;
      moved += v;
      include(g, x, y);
    }
  host.counts[KIND.VETERAN] = 0;
  host.count -= moved;
  g.counts[KIND.VETERAN] += moved;
  g.count += moved;
}

export function updateVeterans(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  for (const side of SIDES) {
    const st = s.sides[side];
    if (st.fallen) continue;
    gather(s, side);
    if (st.veterans) continue;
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
