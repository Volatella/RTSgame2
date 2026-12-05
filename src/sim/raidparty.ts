/**
 * Raid parties (0.10.83). A raid used to be a need the riders' crowd walked
 * to, and over a 100-tile ride the crowd strung out and arrived as a trickle.
 * Now the riders standing near the capital split off as a band of their own,
 * which marches as a block (like any band) to the enemy town, stays
 * raids.staySeconds burning its fields, and rides home to rejoin the riders.
 * While there it carries off some of the town's people (raids.steal...), who
 * settle at its capital when it gets home. It turns back early if the town falls, peace is made, it meets fleeOdds
 * times its number, or the ride takes longer than raids.maxRideSeconds.
 */
import { include, refreshArmy, removeArmy, transfer } from './armies';
import { cfg, KIND, TPS } from './config';
import { chronicle } from './chronicle';
import { addArmy, fieldTo, KINGDOM_NAMES, SIDES, type Army, type Side, type SimState } from './state';

/** Soldiers of layer L within r tiles of p. */
export function countNear(s: SimState, L: Float32Array, p: { x: number; y: number }, r: number): number {
  const size = s.map.size;
  const R = Math.ceil(r);
  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  let n = 0;
  for (let y = Math.max(0, cy - R); y <= Math.min(size - 1, cy + R); y++)
    for (let x = Math.max(0, cx - R); x <= Math.min(size - 1, cx + R); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      n += L[y * size + x];
    }
  return n;
}

export function raidOf(s: SimState, side: Side): Army | undefined {
  return s.armies.find((a) => a.side === side && a.raid !== undefined);
}

/** Split a raid party off the riders near the capital and send it to town `id`. Returns it, or null if too few are at hand. */
export function startRaid(s: SimState, side: Side, riders: Army, id: number, tx: number, ty: number, name: string, want: number): Army | null {
  const rc = cfg.raids;
  const b = s.map.bases[side];
  const size = s.map.size;
  const L = riders.layers[KIND.CAVALRY];
  const R = rc.gatherRadius;
  let near = 0;
  for (let y = Math.max(0, Math.floor(b.y - R)); y <= Math.min(size - 1, Math.floor(b.y + R)); y++)
    for (let x = Math.max(0, Math.floor(b.x - R)); x <= Math.min(size - 1, Math.floor(b.x + R)); x++) near += L[y * size + x];
  if (near < rc.minParty) return null;
  const f = Math.min(1, want / near);
  const p = addArmy(s, side, tx, ty);
  p.share = 0;
  p.raid = id;
  p.raidAt = -1;
  p.raidHome = false;
  p.doing = `Raiding ${name}`;
  p.mix = p.mix.map((_, k) => (k === KIND.CAVALRY ? 1 : 0));
  p.field = fieldTo(s, tx, ty);
  const P = p.layers[KIND.CAVALRY];
  let moved = 0;
  for (let y = Math.max(0, Math.floor(b.y - R)); y <= Math.min(size - 1, Math.floor(b.y + R)); y++)
    for (let x = Math.max(0, Math.floor(b.x - R)); x <= Math.min(size - 1, Math.floor(b.x + R)); x++) {
      const i = y * size + x;
      const v = L[i] * f;
      if (v <= 0) continue;
      L[i] -= v;
      P[i] += v;
      moved += v;
      include(p, x, y);
    }
  riders.counts[KIND.CAVALRY] -= moved;
  riders.count -= moved;
  p.counts[KIND.CAVALRY] = moved;
  p.count = moved;
  refreshArmy(s, riders, 0);
  refreshArmy(s, p, 0);
  return p;
}

function goHome(s: SimState, p: Army): void {
  const b = s.map.bases[p.side];
  // A raid that got there goes into the chronicle as it turns for home.
  const t = s.structures.find((q) => q.id === p.raid);
  if (p.raidAt !== undefined && p.raidAt >= 0 && t) {
    const n = Math.floor(p.captives ?? 0);
    const town = t.name || 'an enemy town';
    chronicle(s, 'raid', `Riders of ${KINGDOM_NAMES[p.side]} raided ${town}${t.side >= 0 ? ` of ${KINGDOM_NAMES[t.side]}` : ''}, burning its fields${n > 0 ? ` and carrying off ${n} of its people` : ''}.`, t.x, t.y, p.side);
  }
  p.raidHome = true;
  p.x = b.x;
  p.y = b.y;
  p.field = fieldTo(s, b.x, b.y);
  p.doing = 'Riding home from a raid';
}

/** Turn a party toward the best enemy town within raids.retargetRange whose guard it outnumbers. */
function retarget(s: SimState, p: Army, cx: number, cy: number): boolean {
  const rc = cfg.raids;
  let best: (typeof s.structures)[number] | null = null;
  let bv = 0;
  for (const t of s.structures) {
    if (t.id === p.raid || t.kind !== 'town' || t.progress < 1 || t.rebel || t.side < 0 || !s.war[p.side][t.side]) continue;
    const d = Math.hypot(t.x - cx, t.y - cy);
    if (d > rc.retargetRange) continue;
    let guard = t.militia ?? 0;
    for (const e of SIDES) if (s.war[p.side][e]) guard += countNear(s, s.tot[e], t, 8);
    if (guard * rc.fleeOdds > p.count) continue;
    const v = (t.people + 100) / (1 + guard) / (1 + d / 30);
    if (v > bv) {
      bv = v;
      best = t;
    }
  }
  if (!best) return false;
  const name = best.name || 'an enemy town';
  p.raid = best.id;
  p.raidTries = (p.raidTries ?? 0) + 1;
  p.x = best.x + 2;
  p.y = best.y + 2;
  p.field = fieldTo(s, p.x, p.y);
  p.doing = `Raiding ${name}`;
  s.sides[p.side].raidBand = best.id;
  s.events.push({ side: p.side, text: `Our raiders found their town too well guarded and turn for ${name} instead.`, x: p.x, y: p.y });
  return true;
}

/** Once a second: parties arrive, stay, turn back and rejoin the riders. */
export function updateRaids(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  const rc = cfg.raids;
  for (const side of SIDES) {
    const p = raidOf(s, side);
    if (!p) continue;
    const riders = s.armies.find((a) => a.side === side && a.riders);
    if (p.count < 1 || !riders) {
      if (riders) transfer(p, riders, 1);
      removeArmy(s, p);
      if (riders) refreshArmy(s, riders, 0);
      continue;
    }
    const cx = (p.x0 + p.x1 + 1) / 2;
    const cy = (p.y0 + p.y1 + 1) / 2;
    if (p.raidHome) {
      const b = s.map.bases[side];
      if (Math.hypot(cx - b.x, cy - b.y) <= rc.homeRadius) {
        const got = Math.floor(p.captives ?? 0);
        if (got > 0) {
          s.sides[side].courtPeople += got;
          s.events.push({ side, text: `Our raiders are home with ${got} captives, who settle at the capital.`, x: b.x, y: b.y });
        }
        transfer(p, riders, 1);
        removeArmy(s, p);
        refreshArmy(s, riders, 0);
      }
      continue;
    }
    const t = s.structures.find((q) => q.id === p.raid);
    const st = s.sides[side];
    const lost = !t || t.kind !== 'town' || t.rebel || t.side < 0 || !s.war[side][t.side];
    let foes = 0;
    if (!lost) for (const e of SIDES) if (s.war[side][e]) foes += countNear(s, s.tot[e], { x: cx, y: cy }, 8);
    // Too well guarded before it got there: a weaker enemy town nearby instead (raids.retargets times a raid).
    if (!lost && foes > p.count * rc.fleeOdds && p.raidAt! < 0 && (p.raidTries ?? 0) < rc.retargets && retarget(s, p, cx, cy)) continue;
    if (lost || foes > p.count * rc.fleeOdds || s.tick - st.raidSince > rc.maxRideSeconds * TPS) {
      goHome(s, p);
      continue;
    }
    if (p.raidAt! < 0 && Math.hypot(cx - t.x, cy - t.y) <= rc.arriveRadius) {
      p.raidAt = s.tick;
      st.raidArrived = s.tick;
      s.events.push({ side, text: `Our riders have reached ${t.name || 'the enemy town'}: they are burning its fields and carrying off its people.`, x: t.x, y: t.y });
      s.events.push({ side: t.side as Side, text: `Enemy riders are burning the fields of ${t.name || 'one of our towns'} and carrying off its people!`, x: t.x, y: t.y });
    }
    if (p.raidAt! >= 0) {
      // Plunder: riders at the town carry off its people (some escape on the way home).
      const n = Math.min(p.count * rc.stealPerRiderPerSecond, t.people * rc.stealMaxShare);
      if (n > 0) {
        t.people -= n;
        p.captives = (p.captives ?? 0) + n * rc.captivesArrive;
      }
      if (s.tick - p.raidAt! > rc.staySeconds * TPS) goHome(s, p);
    }
  }
}
