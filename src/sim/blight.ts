// Blight: war corrupts the land. Every death soaks into its tile; blight
// creeps a little into the tiles round it and fades only very slowly.
// Blighted ground grows no farms and slows the towns on it, and where it
// runs deep the dead rise.

import { cfg, TPS } from './config';
import { deaths } from './combat';
import { nextFloat } from './rng';
import { SIDES, type SimState } from './state';
import { addWild, place } from './wild';
import { chronicle, nearPlace } from './chronicle';

let next = new Float32Array(0);

/** Every tick: deaths add blight. Every few seconds: it spreads, fades, withers farms, raises the dead. */
export function updateBlight(s: SimState): void {
  const c = cfg.blight;
  const B = s.blight;
  const N = B.length;
  if (deaths.length === N) for (let i = 0; i < N; i++) if (deaths[i] > 0) B[i] += deaths[i] * c.perDeath;
  const every = c.everySeconds * TPS;
  // Offset from the other 10-second jobs so they don't all land on one tick.
  if ((s.tick + 67) % every !== 0) return;
  const size = s.map.size;
  if (next.length !== N) next = new Float32Array(N);
  const keep = Math.pow(1 - c.fadePerSecond, c.everySeconds);
  const sp = c.spreadPerStep;
  next.fill(0);
  for (let i = 0; i < N; i++) {
    const v = B[i];
    if (v < 1e-3) continue;
    const x = i % size;
    const give = v * sp;
    let gave = 0;
    if (x > 0) (next[i - 1] += give / 4), (gave += give / 4);
    if (x < size - 1) (next[i + 1] += give / 4), (gave += give / 4);
    if (i >= size) (next[i - size] += give / 4), (gave += give / 4);
    if (i + size < N) (next[i + size] += give / 4), (gave += give / 4);
    next[i] += v - gave;
  }
  for (let i = 0; i < N; i++) {
    const v = next[i] * keep;
    B[i] = v < 1e-3 ? 0 : v;
    // Farms wither on blighted ground.
    if (B[i] > c.farmBelow && s.farm[i] >= 0) s.farm[i] = -1;
  }
  rise(s);
}

/** Where blight runs deepest, far from the living, the dead may rise. */
function rise(s: SimState): void {
  const c = cfg.blight;
  if (s.wilds.length >= cfg.wild.maxBands) return;
  const size = s.map.size;
  const B = s.blight;
  let best = -1;
  let bv = c.riseFrom;
  for (let i = 0; i < B.length; i++)
    if (B[i] > bv) {
      bv = B[i];
      best = i;
    }
  if (best < 0 || nextFloat(s.rng) >= c.riseChance) return;
  const x = (best % size) + 0.5;
  const y = Math.floor(best / size) + 0.5;
  // Not in the middle of a living army.
  let living = 0;
  for (const side of SIDES) living += s.tot[side][best];
  if (living > 5) return;
  const w = addWild(s, 'undead', x, y, -1);
  place(s, w, x, y, Math.min(c.riseMax, Math.round(bv * c.risePerBlight)));
  w.doing = 'Risen from a blighted battlefield';
  // Raising them spends the blight there.
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const xx = Math.floor(x) + dx;
      const yy = Math.floor(y) + dy;
      if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
      B[yy * size + xx] *= c.riseSpend;
    }
  chronicle(s, 'wild', `The dead rise from the blighted field${nearPlace(s, x, y) ? ` near ${nearPlace(s, x, y)}` : ''}.`, x, y);
  for (const side of SIDES) s.events.push({ side, text: 'The dead rise from a blighted battlefield!', x, y });
}
