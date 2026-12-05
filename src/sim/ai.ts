// The generals (Phase 10: free flow). There are no bands. Every few seconds
// each kingdom lists what needs people (see PLAN.md, Phase 10):
//  - soldiers: the player's markers; its places under siege (relief);
//    enemies on its land and wild bands near it; its own sieges (hold);
//    fronts; when it can, the nearest enemy places; provinces to take; and
//    guarding its towns;
//  - civilians: building sites; towns ready for their next building; open
//    land to settle; their towns (home).
// Each need has a place, a number wanted and a priority. Each crowd then
// walks down one field to all its needs at once: a need counts as further
// away the lower its priority and the fuller it already is, so the crowd
// shares itself out by itself. The generals also start forts behind long
// fights, watchtowers on the border, and pick what to recruit.

import { temper } from './rulers';
import { chronicle, nearPlace } from './chronicle';
import { cfg, K, KIND, TPS } from './config';
import { buildFieldMany, UNREACHABLE } from './field';
import { passable, tileOf } from './map';
import { KINGDOM_NAMES, SIDES, type Army, type Side, type SimState } from './state';
import { addStructure } from './structures';
import { nextBuilding } from './crafts';
import { nextFloat } from './rng';
import { places, siegeOf } from './siege';
import { eliteOf } from './veterans';

interface P {
  x: number;
  y: number;
}

/** Something that needs people: where, how many, how badly. */
export interface Need {
  x: number;
  y: number;
  want: number;
  have: number;
  pri: number;
  /** For the player: what it is. */
  label: string;
  civ: boolean;
  /** A job for the riders (the cavalry crowd). */
  rider?: boolean;
  /** A job for the Guard (the veterans). */
  elite?: boolean;
  /** A breakthrough: the stretch of front it pushes on from (for the view's arrow). */
  from?: { x: number; y: number };
  /** A flanking march: the point beside the line it swings past (the view bows its arrow through it). */
  via?: { x: number; y: number };
}

/** The side's crowd of soldiers, and of civilians. */
export function hostOf(s: SimState, side: Side): Army | undefined {
  return s.armies.find((a) => a.side === side && a.garrison);
}
export function ridersOf(s: SimState, side: Side): Army | undefined {
  return s.armies.find((a) => a.side === side && a.riders);
}
export function folkOf(s: SimState, side: Side): Army | undefined {
  return s.armies.find((a) => a.side === side && a.civilian);
}

/** Ticks after a side's think at which its riders' and civilians' fields are rebuilt. */
const RIDERS_AT = 2;
const FOLK_AT = 4;
const GUARD_AT = 6;

/** Patch radius for a need wanting this many people. */
function radius(want: number): number {
  const f = cfg.flow;
  return Math.min(f.maxRadius, Math.max(f.minRadius, Math.sqrt(want / (Math.PI * cfg.army.tileCapacity * f.zoneFill))));
}

export function runAi(s: SimState): void {
  const every = cfg.ai.thinkEveryTicks;
  for (const side of SIDES) {
    if (s.sides[side].fallen) continue;
    // Sides take turns, so the work is spread over ticks.
    const o = (s.tick + side * Math.floor(every / 3)) % every;
    if (o === 0) think(s, side);
    else if (o === RIDERS_AT) {
      const a = ridersOf(s, side);
      if (a) flowTo(s, a, s.sides[side].needs.filter((n) => n.rider), radius);
    } else if (o === FOLK_AT) {
      const a = folkOf(s, side);
      if (a) flowTo(s, a, s.sides[side].needs.filter((n) => n.civ), radius);
    } else if (o === GUARD_AT) {
      const a = eliteOf(s, side);
      if (a) flowTo(s, a, s.sides[side].needs.filter((n) => n.elite), radius);
    }
  }
}

function dist(p: P, q: P): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Sum of a layer within r tiles of p. */
function countNear(s: SimState, L: Float32Array, p: P, r: number): number {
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

let soldierBuf = new Float32Array(0);

function think(s: SimState, side: Side): void {
  const f = cfg.flow;
  const pr = f.pri;
  const st = s.sides[side];
  const size = s.map.size;
  const N = size * size;
  const home = s.map.bases[side];
  const host = hostOf(s, side);
  const folk = folkOf(s, side);
  const auto = st.ai;
  // The ruler's temperament leans the generals.
  const tm = temper(s, side);
  if (soldierBuf.length !== N) soldierBuf = new Float32Array(N);
  // Soldiers only (the totals count civilians too).
  const mineAll = s.tot[side];
  const civL = s.totK[side][KIND.WORKER];
  for (let i = 0; i < N; i++) soldierBuf[i] = mineAll[i] - civL[i];
  const mine = soldierBuf;
  const foe = s.foe[side];
  const wild = s.wildTot.length === N ? s.wildTot : null;
  const needs: Need[] = [];
  const add = (x: number, y: number, want: number, pri: number, label: string, civ: boolean) => {
    if (want < 1) return;
    // Civilians keep away from fighting: no work where enemies or the wild are about.
    if (civ && label !== 'Home' && countNear(s, foe, { x, y }, f.civilianSafeRadius) + (wild ? countNear(s, wild, { x, y }, f.civilianSafeRadius) : 0) > f.hostileMin) return;
    // On water or rock: the nearest open tile instead.
    if (!passable(s.map, tileOf(s.map, { x, y }))) {
      let found = false;
      for (let r = 1; r <= 4 && !found; r++)
        for (let dy = -r; dy <= r && !found; dy++)
          for (let dx = -r; dx <= r && !found; dx++) {
            const q = { x: Math.floor(x) + dx + 0.5, y: Math.floor(y) + dy + 0.5 };
            if (q.x < 0 || q.y < 0 || q.x >= size || q.y >= size || !passable(s.map, tileOf(s.map, q))) continue;
            x = q.x;
            y = q.y;
            found = true;
          }
      if (!found) return;
    }
    // Soldiers crowding round a post count for it too (in rough land a post may not hold all it wants, and the queue would never end).
    needs.push({ x, y, want, have: countNear(s, civ ? civL : mine, { x, y }, radius(want) + (civ ? 1 : f.soldierHaveMargin)), pri, label, civ });
  };
  const myPlaces = places(s).filter((p) => p.side === side);
  const homes: P[] = myPlaces.length ? myPlaces : [home];

  // --- Soldiers ---
  // The player's markers.
  for (const g of st.goals) {
    if (g.kind === 'attack') add(g.x, g.y, f.goalNeed + countNear(s, foe, g, 8) * f.defendOdds, pr.goalAttack, 'Your attack order', false);
    else add(g.x, g.y, f.goalNeed, pr.goalDefend, 'Your hold order', false);
  }
  // Our places under siege: relief; places we besiege: see it through.
  for (const pl of places(s)) {
    const g = siegeOf(s, pl);
    if (!g) continue;
    if (pl.side === side) {
      add(pl.x, pl.y, g.besiegers * cfg.siege.reliefOdds, pr.relief, `Relieving the siege of ${pl.name}`, false);
      if (!g.relief && (host?.count ?? 0) > g.besiegers * 0.5) {
        g.relief = true;
        s.events.push({ side, text: `Soldiers march to break the siege of ${pl.name}.`, x: pl.x, y: pl.y });
        s.events.push({ side: g.by, text: `Enemy soldiers are marching to break our siege of ${pl.name}!`, x: pl.x, y: pl.y });
      }
    } else if (g.by === side) add(pl.x, pl.y, g.besiegers + 100, pr.siegeHold, `Besieging ${pl.name}`, false);
  }
  // Hostiles on our land and fronts: a coarse grid of cells.
  const C = f.cell;
  const cn = Math.ceil(size / C);
  const fronts: P[] = [];
  const frontWeight: number[] = [];
  const broken = s.broken[side];
  const breaks: { p: P; own: number; odds: number }[] = [];
  for (let cy = 0; cy < cn; cy++)
    for (let cx = 0; cx < cn; cx++) {
      let hostile = 0;
      let own = 0;
      let owned = 0;
      let routing = 0;
      let sx = 0;
      let sy = 0;
      for (let y = cy * C; y < Math.min(size, cy * C + C); y++)
        for (let x = cx * C; x < Math.min(size, cx * C + C); x++) {
          const i = y * size + x;
          const h = foe[i] + (wild ? wild[i] : 0);
          if (h > 0) {
            hostile += h;
            sx += h * (x + 0.5);
            sy += h * (y + 0.5);
          }
          own += mine[i];
          if (broken[i]) routing += mine[i];
          if (s.owner[i] === side) owned++;
        }
      if (hostile < f.hostileMin) continue;
      const ours = owned > (C * C) / 2;
      if (!ours && own < 1 && owned === 0) continue;
      const p = { x: sx / hostile, y: sy / hostile };
      if (ours) add(p.x, p.y, hostile * f.defendOdds, pr.invaded, 'Driving out invaders', false);
      else {
        add(p.x, p.y, hostile * f.frontOdds, pr.front, 'Holding the front', false);
        fronts.push(p);
        frontWeight.push(hostile);
        // Far stronger here than the enemy: a chance to break through.
        if (own >= f.breakMin && own >= hostile * f.breakOdds) breaks.push({ p, own, odds: own / hostile });
      }
      // Our line is breaking here: the reserves rush in to shore it up.
      if (routing >= f.plugAt) {
        add(p.x, p.y, routing * f.plugOdds + hostile * 0.5, pr.plug, 'Shoring up the line', false);
        if (s.tick - st.plugSince > f.plugNewsSeconds * TPS) {
          st.plugSince = s.tick;
          s.events.push({ side, text: `Our line is breaking! Reserves rush in to shore it up.`, x: p.x, y: p.y });
        }
      }
    }
  // Breakthroughs: where we far outnumber them, a strong push goes on past the
  // line toward their nearest place, so the front bulges into a salient.
  if (breaks.length) {
    const enemyPlaces = places(s).filter((q) => s.war[side][q.side]);
    for (const b of breaks.sort((a, c) => c.odds - a.odds).slice(0, f.breakFronts)) {
      const p = b.p;
      let ux = 0;
      let uy = 0;
      if (enemyPlaces.length) {
        const q = enemyPlaces.reduce((a, c) => (dist(a, p) <= dist(c, p) ? a : c));
        const d = dist(q, p) || 1;
        ux = (q.x - p.x) / d;
        uy = (q.y - p.y) / d;
      } else {
        const h = homes.reduce((a, c) => (dist(a, p) <= dist(c, p) ? a : c));
        const d = dist(p, h) || 1;
        ux = (p.x - h.x) / d;
        uy = (p.y - h.y) / d;
      }
      const tx = Math.min(size - 1.5, Math.max(1.5, p.x + ux * f.breakDepth));
      const ty = Math.min(size - 1.5, Math.max(1.5, p.y + uy * f.breakDepth));
      add(tx, ty, b.own * f.breakShare, pr.breakthrough, 'Breaking through', false);
      const nb = needs[needs.length - 1];
      if (nb && nb.label === 'Breaking through') nb.from = { x: p.x, y: p.y };
      if (s.tick - (st.breakSince ?? -1e9) > f.breakNewsSeconds * TPS) {
        st.breakSince = s.tick;
        s.events.push({ side, text: `Our soldiers break through the enemy line and push on!`, x: tx, y: ty });
        const near = nearPlace(s, tx, ty);
        chronicle(s, 'push', `${KINGDOM_NAMES[side]} broke through the enemy line${near ? ` near ${near}` : ''}.`, tx, ty, side);
        const victim = s.owner[tileOf(s.map, { x: tx, y: ty })];
        if (victim >= 0 && victim !== side && s.war[side][victim]) s.events.push({ side: victim as Side, text: `The enemy has broken through our line!`, x: tx, y: ty });
      }
    }
  }
  // Flanking march: on the busiest front, a column of foot soldiers swings round
  // its side to hit the enemy line from beyond its end (riders do the same, faster).
  if (auto && fronts.length && st.alive >= f.footFlankMinAlive) {
    let k = 0;
    for (let q = 1; q < fronts.length; q++) if (frontWeight[q] > frontWeight[k]) k = q;
    const p = fronts[k];
    const h = homes.reduce((a, c) => (dist(a, p) <= dist(c, p) ? a : c));
    const d = dist(p, h) || 1;
    const ux = (p.x - h.x) / d;
    const uy = (p.y - h.y) / d;
    // Which side to swing round: the one with fewer foes, judged a little way out.
    const out = f.footFlankOut;
    const left = { x: p.x - uy * out, y: p.y + ux * out };
    const right = { x: p.x + uy * out, y: p.y - ux * out };
    const sgn = countNear(s, foe, left, 6) <= countNear(s, foe, right, 6) ? 1 : -1;
    const tx = Math.min(size - 1.5, Math.max(1.5, p.x - uy * out * sgn + ux * f.footFlankBehind));
    const ty = Math.min(size - 1.5, Math.max(1.5, p.y + ux * out * sgn + uy * f.footFlankBehind));
    add(tx, ty, st.alive * f.footFlankShare, pr.footFlank, 'Turning their flank', false);
    const nf = needs[needs.length - 1];
    if (nf && nf.label === 'Turning their flank') {
      // Start the arrow out to the side, so it bows round the line.
      nf.from = { x: p.x - ux * 3, y: p.y - uy * 3 };
      nf.via = { x: p.x - uy * out * sgn * 1.3 - ux * 2, y: p.y + ux * out * sgn * 1.3 - uy * 2 };
    }
  }
  // Reserves: a share of the soldiers held back behind the busiest fronts, ready to move.
  {
    // One reserve per stretch of front: spots closer than reserveMin to one already chosen are merged into it.
    const spots: P[] = [];
    for (const { p } of fronts.map((p, k) => ({ p, w: frontWeight[k] })).sort((a, b) => b.w - a.w)) {
      if (spots.length >= f.reserveFronts) break;
      const h = homes.reduce((a, b) => (dist(a, p) <= dist(b, p) ? a : b));
      const d = dist(p, h) || 1;
      const back = Math.min(d, Math.max(f.reserveMin, d * f.reserveBack));
      const q = { x: p.x + ((h.x - p.x) / d) * back, y: p.y + ((h.y - p.y) / d) * back };
      if (spots.every((o) => dist(o, q) >= f.reserveMin)) spots.push(q);
    }
    const want = (st.alive * f.reserveShare * tm.reserve) / Math.max(1, spots.length);
    for (const q of spots) add(q.x, q.y, want, pr.reserve, 'In reserve', false);
  }
  if (auto) {
    // When it can, take the nearest enemy places (fewer and lower priority when weaker).
    let foesAlive = 0;
    for (const o of SIDES) if (s.war[side][o]) foesAlive = Math.max(foesAlive, s.sides[o].alive);
    const strong = st.alive > foesAlive * f.attackStrength * tm.attack;
    const targets = places(s)
      .filter((p) => s.war[side][p.side])
      // Nearest by the way soldiers walk from the capital (mountains and rivers count), not as the crow flies.
      .map((p) => ({ p, d: s.home[side][tileOf(s.map, p)] }))
      .filter((q) => q.d < UNREACHABLE)
      .sort((a, b) => a.d - b.d)
      .slice(0, strong ? f.offenseTargets : 1);
    for (const { p } of targets) add(p.x, p.y, f.offenseNeed + countNear(s, foe, p, 8) * 2, strong ? pr.offense : pr.offenseWeak, `Attacking ${p.name}`, false);
    // A kingdom at its cap has soldiers idling at home: a big share marches on the nearest enemy place.
    if (targets.length && st.alive >= st.cap * f.campaignAtCap * tm.attack) {
      const p = targets[0].p;
      add(p.x, p.y, st.alive * f.campaignShare * tm.campaign, pr.campaign, `Marching on ${p.name}`, false);
    }
    // Provinces near us not yet ours.
    const near = (m: { tx: number; ty: number }) => Math.min(...homes.map((h) => dist(h, { x: m.tx, y: m.ty })));
    const prov = s.regions
      .map((r, k) => ({ r, m: s.map.regions[k] }))
      .filter(({ r, m }) => r.held[side] < cfg.ai.heldEnough && near(m) < f.expandReach)
      .sort((a, b) => near(a.m) - near(b.m))
      .slice(0, f.expandTargets);
    for (const { m } of prov) add(m.tx, m.ty, f.expandNeed * tm.expand, pr.expand, `Taking ${m.name || 'a province'}`, false);
    // Our old land that another kingdom holds now: win it back.
    const cl = cfg.claims;
    const lost = s.regions
      .map((r, k) => ({ r, m: s.map.regions[k] }))
      .filter(({ r }) => r.lost[side] >= cl.lostShare)
      .sort((a, b) => b.r.lost[side] - a.r.lost[side])
      .slice(0, cl.reclaimTargets);
    for (const { m } of lost) add(m.tx, m.ty, cl.reclaimNeed, pr.reclaim, `Winning back ${m.name || 'our land'}`, false);
  }
  // Guarding our places: whoever is not needed elsewhere.
  const guard = (st.alive * f.guardShare * tm.guard) / homes.length;
  for (const p of homes) add(p.x, p.y, guard, pr.guard, 'Guarding home', false);

  // --- Civilians ---
  for (const t of s.structures) {
    if (t.side !== side || t.rebel) continue;
    if (t.progress < 1) add(t.x, t.y, f.siteNeed, pr.site, `Building a ${t.kind}`, true);
    else if (t.kind === 'town' && nextBuilding(t) !== null) add(t.x, t.y, f.craftNeed, pr.craft, `Building in ${t.name || 'a town'}`, true);
  }
  // Open land to settle: a few spots, kept a while each.
  const spots = st.founded ? f.settleSpots : f.settleSpotsUnfounded;
  st.settle = st.settle.filter((p) => p.until > s.tick && !s.structures.some((t) => t.kind === 'town' && dist(t, p) < cfg.bands.settleSpacing));
  for (let k = st.settle.length; k < spots; k++) {
    const p = settleSpot(s, side, homes);
    if (p) st.settle.push({ ...p, until: s.tick + cfg.workers.settleStaySeconds * TPS });
  }
  for (const p of st.settle) add(p.x, p.y, f.settleNeed, st.founded ? pr.settle : pr.settleUnfounded, 'Settling new land', true);
  // Home: the rest stay in the towns, more in bigger ones.
  const towns = s.structures.filter((t) => t.side === side && t.kind === 'town' && t.progress >= 1 && !t.rebel);
  const people = towns.reduce((p, t) => p + t.people, 0) + 1;
  const folkN = folk?.count ?? 0;
  if (!towns.length) add(home.x, home.y, folkN * f.homeShare, pr.home, 'Home', true);
  for (const t of towns) add(t.x, t.y, Math.max(10, (folkN * f.homeShare * t.people) / people), pr.home, 'Home', true);
  // Hauling: goods go to the biggest town (the market), and the haulers walk back home after.
  if (towns.length >= 2) {
    const market = towns.reduce((p, q) => (q.people > p.people ? q : p));
    add(market.x, market.y, folkN * f.haulShare, pr.haul, `Hauling goods to ${market.name || 'market'}`, true);
  }

  // --- Riders: the cavalry answer invaders first, raid weakly guarded enemy
  //     towns, ride round the ends of fronts, and otherwise wait at home.
  const riders = ridersOf(s, side);
  const rc = cfg.raids;
  const cav = s.totK[side][KIND.CAVALRY];
  const radd = (x: number, y: number, want: number, pri: number, label: string) => {
    if (want < 1 || x < 1 || y < 1 || x >= size - 1 || y >= size - 1 || !passable(s.map, tileOf(s.map, { x, y }))) return;
    needs.push({ x, y, want, have: countNear(s, cav, { x, y }, radius(want) + 1), pri, label, civ: false, rider: true });
  };
  const rn = riders?.count ?? 0;
  if (riders && rn >= 1) {
    for (const n of [...needs]) if (!n.civ && n.label === 'Driving out invaders') radd(n.x, n.y, n.want * 0.5, pr.ridersInvaded, 'Riding down invaders');
    if (auto) {
      // A raid: the richest enemy town the riders outnumber its guard at.
      let best: { x: number; y: number; name: string; side: Side; id: number } | null = null;
      let bv = 0;
      for (const t of s.structures) {
        if (t.kind !== 'town' || t.progress < 1 || t.rebel || t.side < 0 || !s.war[side][t.side]) continue;
        const d = Math.min(...homes.map((h) => dist(h, t)));
        if (d > rc.maxDistance) continue;
        const guard = countNear(s, foe, t, 8) + (t.militia ?? 0);
        if (guard * rc.fleeOdds > rn) continue;
        // Riders cannot get through a battle line: only towns whose way from the capital passes no front.
        if (fronts.some((p) => segDist(p, home, t) < rc.frontMargin)) continue;
        const v = (t.people + 100) / (1 + guard) / (1 + d / 30);
        if (v > bv) {
          bv = v;
          best = { x: t.x + 2, y: t.y + 2, name: t.name || 'an enemy town', side: t.side as Side, id: t.id };
        }
      }
      // A raid once begun is kept for commitSeconds (while the town stands and the war lasts), so the riders get there.
      const cur = s.structures.find((t) => t.id === st.raidBand);
      if (cur && cur.kind === 'town' && !cur.rebel && cur.side >= 0 && s.war[side][cur.side] && s.tick - st.raidSince < rc.commitSeconds * TPS)
        best = { x: cur.x + 2, y: cur.y + 2, name: cur.name || 'an enemy town', side: cur.side as Side, id: cur.id };
      if (best) {
        radd(best.x, best.y, Math.min(rn * rc.share, f.raidNeed), pr.raid, `Raiding ${best.name}`);
        if (st.raidBand !== best.id) {
          st.raidBand = best.id;
          st.raidSince = s.tick;
          s.events.push({ side, text: `Riders set out to raid ${best.name}.`, x: best.x, y: best.y });
          s.events.push({ side: best.side, text: `Enemy riders are raiding ${best.name}!`, x: best.x, y: best.y });
        }
      }
      // Flanks: round the side of a front, a little behind the enemy line.
      for (const p of fronts.slice(0, f.flankFronts)) {
        const d = dist(p, home) || 1;
        const ux = (p.x - home.x) / d;
        const uy = (p.y - home.y) / d;
        const sgn = (Math.floor(p.x) + Math.floor(p.y)) % 2 ? 1 : -1;
        radd(p.x - uy * f.flankOut * sgn + ux * f.flankBehind, p.y + ux * f.flankOut * sgn + uy * f.flankBehind, f.flankNeed, pr.flank, 'Turning their flank');
      }
    }
    // One place at home (the capital), so riders beyond the share kept home count as spare and go out.
    radd(home.x, home.y, rn * f.guardShare, pr.guard, 'Riders at home');
  }

  // --- The Guard: the veterans go together to the fight that most lacks soldiers.
  const theGuard = eliteOf(s, side);
  if (theGuard && theGuard.count >= 1) {
    const vet = s.totK[side][KIND.VETERAN];
    const gadd = (x: number, y: number, want: number, pri: number, label: string) =>
      needs.push({ x, y, want, have: countNear(s, vet, { x, y }, radius(want) + 1), pri, label, civ: false, elite: true });
    let best: Need | null = null;
    let kept: Need | null = null;
    const was = st.guardAt;
    for (const n of needs) {
      if (n.civ || n.rider || n.pri < f.guardMinPri || n.pri >= pr.goalDefend) continue;
      if (!best || n.want - n.have > best.want - best.have) best = n;
      if (was && dist(n, was) <= f.guardKeep && (!kept || dist(n, was) < dist(kept, was))) kept = n;
    }
    // Stay on the fight it marches to, unless another lacks far more soldiers.
    // (The Guard itself counts in a need's soldiers, so compare against its size too.)
    if (kept && best && best.want - best.have < f.guardSwitch * Math.max(1, kept.want - kept.have, theGuard.count)) best = kept;
    st.guardAt = best ? { x: best.x, y: best.y } : undefined;
    // The player's own markers count too.
    for (const n of needs) if (!n.civ && !n.rider && n.pri >= pr.goalDefend && n.want > n.have) best = n;
    if (best) gadd(best.x, best.y, theGuard.count, pr.eliteFight, `The Guard: ${best.label}`);
    gadd(home.x, home.y, theGuard.count, pr.eliteHome, 'The Guard at home');
  }

  st.needs = needs;
  // The soldiers' field now; the riders' and civilians' a few ticks later (runAi), so no tick builds all three.
  if (host) flowTo(s, host, needs.filter((n) => !n.civ && !n.rider && !n.elite), radius);

  if (auto) {
    buildForts(s, side, fronts);
    buildTowers(s, side);
    pickRecipe(s, side, host);
  }
}

/** Rebuild a crowd's field and patches from its needs. */
function flowTo(s: SimState, a: Army, needs: Need[], radius: (want: number) => number): void {
  const f = cfg.flow;
  const N = s.map.size * s.map.size;
  if (!a.zone || a.zone.length !== N) {
    a.zone = new Float32Array(N);
    a.field = new Float32Array(N);
  }
  // Overfull needs grow dearer up to 1.5x full (soldiers: soldierOverfull x), so spare people go on to the next need.
  const goals = needs.map((n) => ({ x: n.x, y: n.y, r: radius(n.want), cost: (100 - n.pri) * f.priorityCost + f.fullCost * Math.min(n.civ ? 1.5 : f.soldierOverfull, n.have / n.want) }));
  if (!goals.length) goals.push({ x: s.map.bases[a.side].x, y: s.map.bases[a.side].y, r: 2, cost: 0 });
  buildFieldMany(s.map, goals, a.field, s.road);
  // The patches: a tile is in a patch if that patch's need is the best one from there.
  const Z = a.zone;
  Z.fill(UNREACHABLE);
  const size = s.map.size;
  for (const g of goals) {
    const R = Math.ceil(g.r);
    const gx = Math.floor(g.x);
    const gy = Math.floor(g.y);
    for (let y = gy - R; y <= gy + R; y++)
      for (let x = gx - R; x <= gx + R; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if ((x - gx) ** 2 + (y - gy) ** 2 > g.r * g.r) continue;
        const i = y * size + x;
        if (g.cost < Z[i]) Z[i] = g.cost;
      }
  }
  a.x = goals[0].x;
  a.y = goals[0].y;
}

/** Fighting that goes on a while in one place: a fort a little behind it. */
function buildForts(s: SimState, side: Side, fronts: P[]): void {
  const g = cfg.goals;
  const st = s.sides[side];
  const home = s.map.bases[side];
  const heat = st.frontHeat;
  const secs = cfg.ai.thinkEveryTicks / TPS;
  for (let k = 0; k < heat.length; k++) heat[k] *= g.frontHeatFade;
  for (const p of fronts) {
    const cell = Math.floor(p.y / 16) * Math.ceil(s.map.size / 16) + Math.floor(p.x / 16);
    while (heat.length <= cell) heat.push(0);
    heat[cell] += secs;
    if (heat[cell] < g.frontFortAfterSeconds) continue;
    const d = dist(p, home) || 1;
    const back = Math.min(g.frontFortBehind, d);
    const fx = p.x + ((home.x - p.x) / d) * back;
    const fy = p.y + ((home.y - p.y) / d) * back;
    if (s.structures.some((t) => t.side === side && t.kind === 'fort' && Math.hypot(t.x - fx, t.y - fy) < g.autoFortSpacing)) continue;
    if (s.owner[tileOf(s.map, { x: fx, y: fy })] !== side) continue;
    const t = addStructure(s, side, 'fort', fx, fy, false);
    if (t) {
      heat[cell] = 0;
      s.events.push({ side, text: 'Fighting has gone on here a while: your people are building a fort behind the front.', x: t.x, y: t.y });
    }
  }
}

/** Now and then a watchtower on the border, facing the enemy or the wild. */
function buildTowers(s: SimState, side: Side): void {
  const st = s.sides[side];
  if (!st.founded || s.tick - st.towerSince < cfg.flow.towerEverySeconds * TPS) return;
  if (s.structures.some((t) => t.side === side && t.progress < 1)) return;
  const sites = findTowerSites(s, side);
  if (!sites.length) return;
  st.towerSince = s.tick;
  const p = sites[Math.floor(nextFloat(s.rng) * sites.length)];
  addStructure(s, side, 'tower', p.x, p.y, false);
}

/** Recruits: answer what the enemy fields. */
function pickRecipe(s: SimState, side: Side, host: Army | undefined): void {
  if (!host) return;
  const seen = new Array(K).fill(0);
  let seenAll = 0;
  for (const a of s.armies)
    if (s.war[side][a.side] && !a.civilian)
      for (let k = 0; k < K; k++) {
        seen[k] += a.counts[k];
        seenAll += a.counts[k];
      }
  const share = (k: number) => (seenAll > 0 ? seen[k] / seenAll : 0);
  const mix = [...cfg.kinds.defaultMix];
  // Artillery once there is a kingdom to build it.
  if (s.sides[side].founded) mix[KIND.ARTILLERY] += cfg.kinds.artilleryMix;
  if (cfg.ai.counterMix) {
    if (share(KIND.CAVALRY) > 0.12) mix[KIND.SPEAR] += 2;
    if (share(KIND.ARCHER) > 0.35) mix[KIND.CAVALRY] += 1;
    if (share(KIND.SPEAR) > 0.3) mix[KIND.ARCHER] += 1;
  }
  host.mix = mix;
}

/** Spots on the edge of the side's land, away from other towers and forts. */
function findTowerSites(s: SimState, side: Side): P[] {
  const size = s.map.size;
  const own = s.owner;
  const out: P[] = [];
  const mine = s.structures.filter((t) => t.side === side && t.kind !== 'town');
  if (mine.filter((t) => t.kind === 'tower').length >= cfg.structures.tower.max) return out;
  const blocked: P[] = [...mine, s.map.bases[side]];
  for (let y = 3; y < size - 3; y += 3)
    for (let x = 3; x < size - 3; x += 3) {
      const i = y * size + x;
      if (own[i] !== side || !passable(s.map, i)) continue;
      let edge = false;
      for (const [dx, dy] of [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ]) {
        const j = (y + dy) * size + x + dx;
        if (own[j] !== side && passable(s.map, j)) edge = true;
      }
      if (!edge) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      if (blocked.some((t) => Math.hypot(t.x - p.x, t.y - p.y) < cfg.bands.towerSpacing)) continue;
      out.push(p);
    }
  return out;
}

/** Open, fertile ground some way from the kingdom's places, not too close to any town or enemy. */
function settleSpot(s: SimState, side: Side, stops: P[]): P | null {
  const wk = cfg.workers;
  const size = s.map.size;
  let best: P | null = null;
  let bv = -Infinity;
  for (let k = 0; k < 8; k++) {
    const from = stops[Math.floor(nextFloat(s.rng) * stops.length)];
    const ang = nextFloat(s.rng) * Math.PI * 2;
    const r = wk.exploreMin + nextFloat(s.rng) * (wk.exploreMax - wk.exploreMin);
    const x = Math.floor(from.x + Math.cos(ang) * r) + 0.5;
    const y = Math.floor(from.y + Math.sin(ang) * r) + 0.5;
    if (x < 2 || y < 2 || x > size - 3 || y > size - 3) continue;
    const i = tileOf(s.map, { x, y });
    if (!passable(s.map, i)) continue;
    const o = s.owner[i];
    if (o >= 0 && o !== side) continue;
    if (s.structures.some((t) => t.kind === 'town' && Math.hypot(t.x - x, t.y - y) < cfg.bands.settleSpacing)) continue;
    let v = 0;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const j = tileOf(s.map, { x: x + dx, y: y + dy });
        if (s.map.terrain[j] === 0) v++;
      }
    v -= countNear(s, s.foe[side], { x, y }, 15) * 0.1;
    // Hard going (forest, hills, water) to get there counts against it.
    v -= Math.max(0, s.home[side][i] - r) * 0.3;
    if (v > bv) {
      bv = v;
      best = { x, y };
    }
  }
  return best;
}

/** Distance from p to the segment a-b. */
function segDist(p: P, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
}
