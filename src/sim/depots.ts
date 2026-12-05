// Waystations: depots the workers raise on roads near soldiers who are out of
// supply, so a distant front stays fed (the healing and supply field
// counts them as places, like towns and forts). Enemies who reach one, or
// take the land under it, burn it. A handful per kingdom; no per-soldier work.

import { chronicle, nearPlace } from './chronicle';
import { cfg, T, TPS } from './config';
import { boxSum } from './grid';
import { KINGDOM_NAMES, SIDES, type Side, type SimState } from './state';
import { updateHealFields } from './wounded';

export interface Depot {
  x: number;
  y: number;
  side: Side;
  /** Tick it was raised. */
  built: number;
}

export function updateDepots(s: SimState): void {
  const c = cfg.depots;
  if (s.tick % TPS !== 0) return;
  const list = (s.depots ??= []);
  const size = s.map.size;
  // Burnt when the land is lost or enemies stand on it.
  for (let n = list.length - 1; n >= 0; n--) {
    const d = list[n];
    const i = d.y * size + d.x;
    if (s.owner[i] === d.side && s.foe[d.side][i] <= c.burnEnemy) continue;
    list.splice(n, 1);
    const place = nearPlace(s, d.x + 0.5, d.y + 0.5);
    const where = place ? `near ${place}` : 'in the wilds';
    s.events.push({ side: d.side, text: `Our waystation ${where} has been burnt! Soldiers beyond it go short of food.`, x: d.x + 0.5, y: d.y + 0.5 });
    (s.depotsBurnt ??= []).push({ x: d.x, y: d.y, tick: s.tick });
    updateHealFields(s, d.side);
  }
  if (s.depotsBurnt?.length) s.depotsBurnt = s.depotsBurnt.filter((b) => s.tick - b.tick < c.smokeSeconds * TPS);
  // Each kingdom in turn thinks about raising one.
  const period = c.everySeconds * TPS;
  // Turns a third of a period apart, in whole seconds (the check above only runs on whole seconds).
  const offset = TPS * Math.max(1, Math.floor(c.everySeconds / 3));
  for (const side of SIDES) {
    if ((s.tick + side * offset) % period !== 0 || s.sides[side].fallen || !s.sides[side].founded) continue;
    const mine = list.filter((d) => d.side === side).length;
    if (mine >= c.maxPerKingdom) continue;
    const at = bestSpot(s, side);
    if (at < 0) continue;
    const d: Depot = { x: at % size, y: Math.floor(at / size), side, built: s.tick };
    list.push(d);
    const place = nearPlace(s, d.x + 0.5, d.y + 0.5);
    const where = place ? `near ${place}` : 'in the wilds';
    s.events.push({ side, text: `Our workers raise a waystation on the road ${where}: soldiers beyond it stay fed.`, x: d.x + 0.5, y: d.y + 0.5 });
    if (mine === 0) chronicle(s, 'town', `${KINGDOM_NAMES[side]} raises its first waystation on the road ${where}.`, d.x + 0.5, d.y + 0.5, side);
    updateHealFields(s, side);
  }
}

let hungry = new Float32Array(0);
let near = new Float32Array(0);

/**
 * The road tile of ours with the most hungry soldiers of ours (out of supply)
 * within `reach` tiles, if enough: clear of foes, off the water, and away
 * from other waystations, towns and forts.
 */
function bestSpot(s: SimState, side: Side): number {
  const c = cfg.depots;
  const size = s.map.size;
  const N = size * size;
  if (hungry.length !== N) {
    hungry = new Float32Array(N);
    near = new Float32Array(N);
  }
  const F = s.healField[side];
  const mine = s.tot[side];
  const sNear = cfg.supply.near * c.hungerShare;
  let any = false;
  for (let i = 0; i < N; i++) {
    const v = mine[i] > 0 && F[i] > sNear ? mine[i] : 0;
    hungry[i] = v;
    if (v > 0) any = true;
  }
  if (!any) return -1;
  boxSum(hungry, near, size, c.reach);
  const own = s.owner;
  const road = s.road;
  const ter = s.map.terrain;
  const foe = s.foe[side];
  const gap2 = c.spacing * c.spacing;
  const others = s.depots ?? [];
  let best = -1;
  let bestV = c.minHungry;
  for (let i = 0; i < N; i++) {
    const v = near[i];
    if (v <= bestV || own[i] !== side || road[i] === 0 || foe[i] > 0) continue;
    const t = ter[i];
    if (t === T.RIVER || t === T.FORD || t === T.WATER || t === T.BRIDGE) continue;
    const x = i % size;
    const y = (i - x) / size;
    let clear = true;
    for (const o of others)
      if ((o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) < gap2) {
        clear = false;
        break;
      }
    if (!clear) continue;
    for (const st of s.structures)
      if (st.kind !== 'tower' && (st.x - x - 0.5) * (st.x - x - 0.5) + (st.y - y - 0.5) * (st.y - y - 0.5) < gap2 / 4) {
        clear = false;
        break;
      }
    if (!clear) continue;
    best = i;
    bestV = v;
  }
  return best;
}
