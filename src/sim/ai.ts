// The generals and their bands. Every few seconds, for each side they play:
//  0. leave hand-led bands alone (until a minute after they arrive), and
//     bring a released garrison home;
//  1. keep enough bands (many small ones: more as the side grows) and split
//     bands that grow too big;
//  2. send bands at enemy bands on their land or near the capital;
//  3. carry out the side's goal markers with formations (bands side by side
//     across the direction of travel);
//  4. once clearly stronger, march on the enemy capital;
//  5. send some bands to take resource regions, where they have the odds;
//  6. every other band picks its own work, nearest and most useful first:
//     drive off raiders near it, build a site, found a village on good open
//     land, raise a watchtower on the border, pave a road between two towns,
//     strengthen a fort, guard a town nobody guards;
//  7. start forts where bands hold a spot and towns in regions they hold;
//  8. pick recruit recipes that answer what the enemy fields.
// Everything goes through the same commands as the player's orders, and jobs
// are kept steady (a band keeps its job until it is done or hopeless).

import { applyCommand, armyCentre, zoneRadius } from './armies';
import { cfg, K, KIND, TPS } from './config';
import { passable, tileOf } from './map';
import { NSIDES, SIDES, type Army, type Side, type Siege, type SimState, type Structure } from './state';
import { routingShare } from './morale';
import { addStructure } from './structures';
import { wildCentre } from './wild';
import { BUILDINGS, nextBuilding } from './crafts';
import { nextFloat } from './rng';
import { places, siegeOf } from './siege';

const DEFEND = -2;
const CAPITAL = -3;
const IDLE = -4;
const LOCAL = -5;
const PAVE = -6;
const GUARD = -7;
const REBELS = -8;
const FLEE = -9;
const STAGE = -10;
const TRADE = -11;
const FLANK = -12;
const EXPLORE = -13;
const RAID = -14;
const SIEGE = -15;
const GOAL = -1000; // GOAL - goal id
const BUILD = -1000000; // BUILD - structure id

interface Blob {
  x: number;
  y: number;
  n: number;
}
interface P {
  x: number;
  y: number;
}

function strengthNear(s: SimState, side: Side, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  const t = s.tot[side];
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) n += t[y * size + x];
  return n;
}

/** Soldiers of every kingdom at war with `side` near a point. */
function foeStrength(s: SimState, side: Side, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  const t = s.foe[side];
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) n += t[y * size + x];
  return n;
}

/**
 * The kingdom a side's generals aim at for the big moves (pushing borders,
 * marching on a capital): the one it is allied against, else the weakest
 * kingdom it is at war with.
 */
function target(s: SimState, side: Side): Side | null {
  const al = s.alliance;
  if (al && al.allies.includes(side)) return al.against;
  let best: Side | null = null;
  let bv = Infinity;
  for (const e of SIDES) {
    if (!s.war[side][e] || s.sides[e].fallen) continue;
    const v = s.sides[e].alive + s.sides[e].land;
    if (v < bv) {
      bv = v;
      best = e;
    }
  }
  return best;
}

/** Soldiers at war with `side` plus wild fighters (bandits...) near a point. */
function hostileNear(s: SimState, side: Side, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  const W = s.wildTot;
  let n = foeStrength(s, side, cx, cy, r);
  if (!s.wilds.length) return n;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) n += W[y * size + x];
  return n;
}

/** Order a band somewhere (whole tiles, so bands going to one place share a distance field). */
function send(s: SimState, a: Army, x: number, y: number): void {
  const tx = Math.floor(x) + 0.5;
  const ty = Math.floor(y) + 0.5;
  if (Math.hypot(a.x - tx, a.y - ty) < 2) return;
  applyCommand(s, { type: 'move', side: a.side, army: a.id, x: tx, y: ty, mode: 'attack' });
}

export function runAi(s: SimState): void {
  const c = cfg.ai;
  if (s.outcome) return;
  for (const side of SIDES) {
    const st = s.sides[side];
    // The sides think on different ticks, to spread the work.
    if (!st.ai || st.fallen || (s.tick + Math.floor((side * c.thinkEveryTicks) / NSIDES)) % c.thinkEveryTicks !== 0) continue;
    think(s, side);
  }
}

function think(s: SimState, side: Side): void {
  const c = cfg.ai;
  const b = cfg.bands;
  const g = cfg.goals;
  const st = s.sides[side];
  const foe = target(s, side) ?? side;
  const home = s.map.bases[side];
  const enemyHome = s.map.bases[foe];
  const task = st.aiTask;

  // 1. Enough bands: many small ones.
  const want = Math.min(b.max, cfg.army.maxArmiesPerSide, b.min + Math.floor(st.alive / b.soldiersPerBand));
  const soldiers = () => s.armies.filter((a) => a.side === side && !a.garrison && !a.civilian && !a.warden);
  let field = soldiers();
  // At the soldier ceiling no recruits come: no new bands, and bands too small
  // to work alone join the nearest proper band instead of waiting at home forever.
  const full = st.alive >= st.cap * 0.95;
  if (!full) for (let k = field.length; k < want; k++) applyCommand(s, { type: 'flag', side, x: home.x, y: home.y });
  field = soldiers();
  if (full) {
    for (const a of field) {
      if (a.manual || a.count >= b.minWorkers) continue;
      const ac = armyCentre(s, a);
      const into = field
        .filter((q) => q !== a && q.count >= b.minWorkers && s.armies.includes(q))
        .sort((p, q) => Math.hypot(armyCentre(s, p).x - ac.x, armyCentre(s, p).y - ac.y) - Math.hypot(armyCentre(s, q).x - ac.x, armyCentre(s, q).y - ac.y))[0];
      if (into) applyCommand(s, { type: 'merge', side, army: a.id, into: into.id });
    }
    field = soldiers();
  }
  for (const a of field)
    if (a.count > b.splitAbove && !a.manual && field.length < b.max) {
      applyCommand(s, { type: 'split', side, army: a.id });
      field = soldiers();
    }
  // 1b. Worker bands: a couple, plus more as the kingdom has more towns.
  const towns = s.structures.filter((t) => t.side === side && t.kind === 'town' && t.progress >= 1 && !t.rebel);
  const w = cfg.workers;
  const wantCrew = Math.min(w.maxBands, 2 + Math.floor(towns.length * w.bandsPerTown));
  let crew = s.armies.filter((a) => a.side === side && a.civilian);
  for (let k = crew.length; k < wantCrew; k++) {
    const t = k > 0 && towns.length ? towns[k % towns.length] : home;
    applyCommand(s, { type: 'flag', side, x: t.x, y: t.y, civilian: true });
  }
  crew = s.armies.filter((a) => a.side === side && a.civilian);
  // 1c. Wardens: a couple of small quick bands for the bandits and the dead.
  const wc = cfg.wardens;
  let wardens = s.armies.filter((a) => a.side === side && a.warden);
  if (towns.length) for (let k = wardens.length; k < wc.bands; k++) applyCommand(s, { type: 'flag', side, x: home.x, y: home.y, warden: true });
  wardens = s.armies.filter((a) => a.side === side && a.warden);
  for (const a of wardens) {
    const level = a.count >= wc.size ? 0 : 2;
    if (a.share !== level) applyCommand(s, { type: 'share', side, army: a.id, level });
  }
  for (const id of Object.keys(task)) if (!field.some((a) => a.id === Number(id)) && !crew.some((a) => a.id === Number(id)) && !wardens.some((a) => a.id === Number(id))) delete task[Number(id)];
  const centre = new Map<number, P>();
  for (const a of [...field, ...crew, ...wardens]) centre.set(a.id, armyCentre(s, a));
  const at = (a: Army) => centre.get(a.id)!;

  // 0. Hand-led bands: left alone until a while after they arrive.
  for (const a of field) {
    if (!a.manual) continue;
    if (a.arrived >= cfg.army.arrivedShare * a.count) a.manualTicks += c.thinkEveryTicks;
    if (a.manualTicks >= g.manualReleaseSeconds * TPS) a.manual = false;
  }
  const gar = s.armies.find((a) => a.side === side && a.garrison);
  if (gar) {
    if (gar.manual && gar.arrived >= cfg.army.arrivedShare * gar.count) gar.manualTicks += c.thinkEveryTicks;
    if (gar.manual && gar.manualTicks >= g.manualReleaseSeconds * TPS) gar.manual = false;
    if (!gar.manual && Math.hypot(gar.x - home.x, gar.y - home.y) > 2) {
      send(s, gar, home.x, home.y);
      gar.doing = 'Returning to the capital';
    } else if (!gar.manual) gar.doing = 'Guarding the capital';
  }
  const free = new Set(field.filter((a) => !a.manual));
  const take = (a: Army, t: number, doing: string, x: number, y: number) => {
    free.delete(a);
    if (task[a.id] !== t) a.paving = false;
    task[a.id] = t;
    a.doing = doing;
    send(s, a, x, y);
  };

  // 2. Threats: enemy bands on our land or near the capital.
  const threats: Blob[] = [];
  const inside = new Set<number>();
  for (const e of s.armies) {
    if (!s.war[side][e.side] || e.civilian || e.count < c.threatSoldiers) continue;
    const p = armyCentre(s, e);
    // On our land, or pressing on it (any of the ground round it ours).
    let onOurLand = false;
    for (let dy = -6; dy <= 6 && !onOurLand; dy += 6)
      for (let dx = -6; dx <= 6; dx += 6) {
        const x = Math.min(s.map.size - 1, Math.max(0, p.x + dx));
        const y = Math.min(s.map.size - 1, Math.max(0, p.y + dy));
        if (s.owner[tileOf(s.map, { x, y })] === side) {
          onOurLand = true;
          break;
        }
      }
    if (onOurLand || Math.hypot(p.x - home.x, p.y - home.y) < c.threatRadius) {
      threats.push({ ...p, n: e.count });
      if (s.owner[tileOf(s.map, p)] === side) inside.add(threats.length - 1);
    }
  }
  // Bandits on our land or near one of our towns.
  const wildThreat = new Set<number>();
  const undead = new Map<number, boolean>();
  for (const w of s.wilds) {
    if (w.count < c.wildThreatSoldiers) continue;
    const p = wildCentre(s, w);
    const ours = s.owner[tileOf(s.map, p)] === side;
    const close = ours || s.structures.some((t) => t.side === side && t.kind === 'town' && Math.hypot(t.x - p.x, t.y - p.y) < c.threatRadius);
    if (close) {
      threats.push({ ...p, n: w.count });
      wildThreat.add(threats.length - 1);
      if (ours) inside.add(threats.length - 1);
      undead.set(threats.length - 1, w.kind === 'undead');
    }
  }
  // Our places under siege: a relief army big enough to break it.
  const relief = new Map<number, { name: string; g: Siege; p: P }>();
  for (const pl of places(s)) {
    const g = siegeOf(s, pl);
    if (pl.side !== side || !g) continue;
    threats.push({ x: pl.x, y: pl.y, n: g.besiegers * cfg.siege.reliefOdds });
    inside.add(threats.length - 1);
    relief.set(threats.length - 1, { name: pl.name, g, p: pl });
  }
  // Threats inside our own land come first, then the biggest.
  const weight = (k: number) => threats[k].n * (inside.has(k) ? c.interiorWeight : 1);
  const order = threats.map((_, k) => k).sort((p, q) => weight(q) - weight(p));
  // The wild is the wardens' work: the nearest wardens go; the field armies only
  // help against a group far bigger than all the wardens.
  const wardenTotal = wardens.reduce((p, a) => p + a.count, 0);
  const idleWardens = new Set(wardens.filter((a) => !a.manual));
  for (const k of order) {
    if (!wildThreat.has(k)) continue;
    const t = threats[k];
    const ward = [...idleWardens].sort((p, q) => dist(at(p), t) - dist(at(q), t))[0];
    if (ward) {
      idleWardens.delete(ward);
      task[ward.id] = DEFEND;
      ward.doing = undead.get(k) ? 'Wardens putting down the dead' : 'Wardens hunting bandits';
      send(s, ward, t.x, t.y);
    }
  }
  for (const a of idleWardens) {
    // Patrol: ride from town to town (and home), picking the next when there.
    const stops: P[] = [home, ...towns];
    const here = at(a);
    if (task[a.id] === IDLE && a.count > 0 && Math.hypot(a.x - here.x, a.y - here.y) > 4) continue;
    const to = stops[Math.floor(nextFloat(s.rng) * stops.length)];
    task[a.id] = IDLE;
    a.doing = 'Wardens on patrol';
    send(s, a, to.x, to.y);
  }
  for (const k of order) {
    const t = threats[k];
    if (wildThreat.has(k) && wardens.length && t.n <= wardenTotal * wc.helpAbove) continue;
    const need = t.n * (wildThreat.has(k) ? c.attackOdds : c.defendOdds);
    let got = 0;
    for (const a of [...free].sort((p, q) => dist(at(p), t) - dist(at(q), t))) {
      if (got >= need) break;
      const rl = relief.get(k);
      take(a, DEFEND, rl ? `Relieving the siege of ${rl.name}` : wildThreat.has(k) ? (undead.get(k) ? 'Putting down the dead' : 'Hunting bandits') : inside.has(k) ? 'Driving the enemy out' : 'Defending our land', t.x, t.y);
      got += a.count;
    }
    const rl = relief.get(k);
    if (rl && got > 0 && !rl.g.relief) {
      rl.g.relief = true;
      s.events.push({ side, text: `A relief army of ${Math.round(got)} marches to break the siege of ${rl.name}.`, x: t.x, y: t.y });
      s.events.push({ side: rl.g.by, text: `An enemy relief army is marching on our siege of ${rl.name}!`, x: t.x, y: t.y });
    }
  }

  // 2a. Our own sieges: bands round a place we besiege stay and see it through.
  for (const pl of places(s)) {
    const g = siegeOf(s, pl);
    if (!g || g.by !== side) continue;
    for (const a of [...free]) {
      if (dist(at(a), pl) > cfg.siege.holdReach) continue;
      take(a, SIEGE, `Besieging ${pl.name}`, pl.x, pl.y);
    }
  }

  // 2b. Fronts: wherever our soldiers and theirs touch, and they outnumber us
  //     there, send the nearest free bands quickly. Where fighting goes on
  //     for a while, a fort goes up a little behind the front.
  const fronts = findFronts(s, side);
  const heat = st.frontHeat;
  const secs = c.thinkEveryTicks / TPS;
  for (let k = 0; k < heat.length; k++) heat[k] *= g.frontHeatFade;
  for (const f of fronts) {
    const cell = Math.floor(f.y / 16) * Math.ceil(s.map.size / 16) + Math.floor(f.x / 16);
    while (heat.length <= cell) heat.push(0);
    heat[cell] += secs;
    if (heat[cell] < g.frontFortAfterSeconds) continue;
    const d = dist(f, home) || 1;
    const back = Math.min(g.frontFortBehind, d);
    const fx = f.x + ((home.x - f.x) / d) * back;
    const fy = f.y + ((home.y - f.y) / d) * back;
    if (s.structures.some((t) => t.side === side && t.kind === 'fort' && Math.hypot(t.x - fx, t.y - fy) < g.autoFortSpacing)) continue;
    if (s.owner[tileOf(s.map, { x: fx, y: fy })] !== side) continue;
    const t = addStructure(s, side, 'fort', fx, fy, false);
    if (t) {
      heat[cell] = 0;
      s.events.push({ side, text: 'Fighting has gone on here a while: your people are building a fort behind the front.', x: t.x, y: t.y });
    }
  }
  // Already charging hostiles right next to it: not one to send round.
  // Bands on their way round a flank stay committed until they get there.
  for (const a of [...free]) if (task[a.id] === FLANK && a.arrived < cfg.army.arrivedShare * a.count) free.delete(a);
  const engaged = (a: Army) => task[a.id] === LOCAL && hostileNear(s, side, a.x, a.y, 3) >= 1;
  // Only a few bands at a time go round a flank; the rest hold the line.
  for (const a of field)
    if (task[a.id] === FLANK && a.arrived >= cfg.army.arrivedShare * a.count && hostileNear(s, side, at(a).x, at(a).y, cfg.ai.aggroRange) < b.threatSoldiers) {
      // Got round and found no one: free for other work.
      delete task[a.id];
      a.doing = 'Standing ready';
    }
  let flankers = field.filter((a) => task[a.id] === FLANK).length;
  for (const f of fronts) {
    let need = f.enemy * c.attackOdds - f.mine;
    const flank = f.enemy >= c.flankMinEnemy && flankers < c.maxFlankers ? flankPoint(s, side, f) : null;
    // Holding our own here: one spare band goes round their end to break the line.
    if (need <= 0) {
      if (!flank) continue;
      const a = [...free].filter((q) => q.count >= b.minCrew && dist(at(q), f) <= c.frontReach && !engaged(q)).sort((p, q) => dist(at(p), flank) - dist(at(q), flank))[0];
      if (a) {
        take(a, FLANK, 'Turning their flank', flank.x, flank.y);
        flankers++;
      }
      continue;
    }
    let sent = 0;
    let round = 0;
    for (const a of [...free].filter((q) => q.count >= b.minCrew).sort((p, q) => dist(at(p), f) - dist(at(q), f))) {
      if (need <= 0 || dist(at(a), f) > c.frontReach) break;
      // Some of the bands go round the end of their line rather than into its face.
      if (flank && flankers < c.maxFlankers && !engaged(a) && round < (sent + 1) * c.flankShare) {
        take(a, FLANK, 'Turning their flank', flank.x, flank.y);
        flankers++;
        round++;
      } else take(a, DEFEND, 'Reinforcing the front', f.x, f.y);
      sent++;
      need -= a.count;
    }
  }

  // 3. Goal markers, in the order they were placed: formations.
  for (const goal of [...st.goals]) {
    const enemy = foeStrength(s, side, goal.x, goal.y, c.nearRadius);
    if (goal.kind === 'attack' && s.owner[tileOf(s.map, goal)] === side && enemy < g.takenEnemyBelow) {
      st.goals.splice(st.goals.indexOf(goal), 1);
      s.events.push({ side, text: 'Objective taken.', x: goal.x, y: goal.y });
      continue;
    }
    const need = goal.kind === 'attack' ? Math.max(enemy * c.attackOdds, c.minAttack) : Math.max(enemy * g.holdOdds, c.minAttack);
    const on = [...free].filter((a) => task[a.id] === GOAL - goal.id);
    const rest = [...free].filter((a) => task[a.id] !== GOAL - goal.id && a.count >= b.minWorkers).sort((p, q) => dist(at(p), goal) - dist(at(q), goal));
    const band: Army[] = [];
    let got = 0;
    for (const a of [...on, ...rest]) {
      if (got >= need && got > 0) break;
      band.push(a);
      got += a.count;
    }
    formation(s, band, goal, home, (a, x, y) =>
      take(a, GOAL - goal.id, goal.kind === 'attack' ? 'Attacking in formation (your goal)' : 'Holding the line (your goal)', x, y),
    );
  }

  // 3b. Our own towns that rebelled: put the rebellion down.
  for (const t of s.structures) {
    if (t.side !== side || !t.rebel) continue;
    const need = Math.max(c.minAttack, t.people * 0.2);
    const band: Army[] = [];
    let got = 0;
    for (const a of [...free].filter((q) => q.count >= b.minWorkers).sort((p, q) => dist(at(p), t) - dist(at(q), t))) {
      if (got >= need) break;
      band.push(a);
      got += a.count;
    }
    formation(s, band, t, home, (a, x, y) => take(a, REBELS, 'Putting down the rebellion', x, y));
  }

  // 4. Clearly stronger: push the border. The nearest enemy town, fort or
  //    tower to our land is the target; their capital only when it is nearest.
  const myHeld = s.regions.reduce((p, r) => p + r.held[side], 0);
  const ahead = st.alive > c.pushCapitalStrength * Math.max(1, s.sides[foe].alive) || myHeld > c.pushCapitalRegionShare * s.regions.length;
  if (ahead && foe !== side) {
    const all = st.alive > c.allInStrength * Math.max(1, s.sides[foe].alive);
    const sorted = [...free].filter((a) => a.count >= b.minWorkers).sort((p, q) => q.count - p.count || p.id - q.id);
    const n = all ? Math.ceil(sorted.length * (1 - b.workShare)) : Math.min(3, sorted.length);
    let target: P = enemyHome;
    let doing = 'Marching on the enemy capital';
    let best = dist(home, enemyHome);
    for (const t of s.structures) {
      if (t.side !== foe || t.rebel) continue;
      const d = dist(home, t);
      if (d < best) {
        best = d;
        target = t;
        doing = `Pushing the border (enemy ${t.kind === 'tower' ? 'watchtower' : t.kind})`;
      }
    }
    formation(s, sorted.slice(0, n), target, home, (a, x, y) => take(a, CAPITAL, doing, x, y));
  }

  // 5b. Raids: now and then a band of riders goes deep into enemy land to burn
  //     the fields round a poorly guarded town, and comes home after.
  const rc = cfg.raids;
  const raider = field.find((a) => a.id === st.raidBand);
  if (raider && task[raider.id] === RAID) {
    const here = at(raider);
    const danger = foeStrength(s, side, here.x, here.y, 8);
    if (st.raidArrived < 0 && raider.arrived >= cfg.army.arrivedShare * raider.count) st.raidArrived = s.tick;
    const over = st.raidArrived >= 0 && s.tick - st.raidArrived > rc.staySeconds * TPS;
    if (over || danger > raider.count * rc.fleeOdds || raider.count < b.minCrew) {
      take(raider, LOCAL, 'Riding home from a raid', home.x, home.y);
      st.raidBand = -1;
    } else free.delete(raider);
  } else st.raidBand = -1;
  if (st.raidBand < 0 && s.tick - st.raidSince > rc.everySeconds * TPS && free.size >= 2) {
    const riders = [...free].filter((a) => a.count >= b.minCrew && a.counts[KIND.CAVALRY] > a.count * 0.3).sort((p, q) => q.counts[KIND.CAVALRY] - p.counts[KIND.CAVALRY])[0];
    if (riders) {
      const from = at(riders);
      let best: Structure | null = null;
      let bv = 0;
      for (const t of s.structures) {
        if (t.kind !== 'town' || t.progress < 1 || t.side < 0 || !s.war[side][t.side]) continue;
        const d = dist(from, t);
        if (d > rc.maxDistance) continue;
        const guard = foeStrength(s, side, t.x, t.y, 10);
        if (guard > riders.count) continue;
        const v = (t.people + 100) / (1 + guard) / (1 + d / 30);
        if (v > bv) {
          bv = v;
          best = t;
        }
      }
      if (best) {
        take(riders, RAID, `Raiding ${best.name || 'an enemy town'}`, best.x + 3, best.y + 3);
        st.raidBand = riders.id;
        st.raidSince = s.tick;
        st.raidArrived = -1;
        s.events.push({ side, text: `Riders set out to raid ${best.name || 'an enemy town'}.`, x: best.x, y: best.y });
        s.events.push({ side: best.side as Side, text: `Enemy riders are raiding ${best.name || 'one of your towns'}!`, x: best.x, y: best.y });
      }
    }
  }

  // 5. Regions: only part of the free bands; the rest do their own work.
  let regionBands = Math.floor(free.size * (1 - b.workShare));
  const claimed = new Set<number>();
  for (const a of [...free].sort((p, q) => q.count - p.count || p.id - q.id)) {
    if (regionBands <= 0 || a.count < c.minAttack) break;
    const here = at(a);
    const cur = task[a.id];
    if (cur !== undefined && cur >= 0 && !claimed.has(cur)) {
      const r = s.map.regions[cur];
      const enemy = foeStrength(s, side, r.tx, r.ty, c.nearRadius);
      if (s.regions[cur].held[side] < c.heldEnough && a.count * c.giveUpOdds >= enemy) {
        claimed.add(cur);
        regionBands--;
        take(a, cur, r.name ? `Taking ${r.name}` : 'Taking land', r.tx, r.ty);
        continue;
      }
    }
    let best = -1;
    let bestScore = 0;
    s.map.regions.forEach((r, k) => {
      if (claimed.has(k)) return;
      const held = s.regions[k].held[side];
      if (held >= c.heldEnough) return;
      const enemy = foeStrength(s, side, r.tx, r.ty, c.nearRadius);
      if (a.count < Math.max(enemy * c.attackOdds, enemy > 0 ? c.minAttack : 0)) return;
      if (r.tiles < 20) return;
      const value = (r.food + r.ore + r.timber) * (1 - held);
      const d = Math.hypot(r.tx - here.x, r.ty - here.y) + 0.5 * Math.hypot(r.tx - home.x, r.ty - home.y);
      const score = value / (20 + d);
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    });
    if (best >= 0) {
      claimed.add(best);
      regionBands--;
      const r = s.map.regions[best];
      take(a, best, r.name ? `Taking ${r.name}` : 'Taking land', r.tx, r.ty);
    }
  }

  // 6. Worker bands flee from enemies; every other band does its own work.
  const safe: P[] = [home, ...towns];
  const workers: Army[] = [];
  for (const a of crew) {
    if (a.manual) continue;
    const here = at(a);
    if (hostileNear(s, side, here.x, here.y, w.fleeRadius) >= b.threatSoldiers) {
      const to = safe.filter((p) => hostileNear(s, side, p.x, p.y, w.fleeRadius) < b.threatSoldiers).sort((p, q) => dist(here, p) - dist(here, q))[0] ?? home;
      take(a, FLEE, 'Fleeing to safety', to.x, to.y);
      a.paving = false;
    } else workers.push(a);
  }
  work(s, side, [...workers.sort((p, q) => p.id - q.id), ...[...free].sort((p, q) => p.id - q.id)], at, take);

  // 6b. Battles manage themselves: bands that see hostiles near them engage,
  //     hold or fall back by the local odds (friends nearby count).
  const shelters: P[] = [home, ...s.structures.filter((t) => t.side === side && t.progress >= 1 && !t.rebel)];
  for (const a of field) {
    if (a.manual || a.count < b.minCrew) continue;
    // Raiders ride past enemy armies to their target.
    if (task[a.id] === RAID) continue;
    // On the way round their flank: keep going until there, then fall on them.
    if (task[a.id] === FLANK && a.arrived < cfg.army.arrivedShare * a.count && hostileNear(s, side, at(a).x, at(a).y, 3) < b.threatSoldiers) {
      free.delete(a);
      continue;
    }
    const here = at(a);
    if (routingShare(s, a) > 0.5) continue;
    const R = c.aggroRange;
    const hostile = hostileNear(s, side, here.x, here.y, R);
    if (hostile < b.threatSoldiers) continue;
    const friends = strengthNear(s, side, here.x, here.y, R);
    if (friends >= hostile * c.engageOdds) {
      const e = nearestHostileTile(s, side, here, R);
      if (!e) continue;
      const g = c.aggroGrid;
      const snap = (v: number) => Math.floor(v / g) * g + g / 2;
      const d = dist(here, e);
      // Form up first: gather a few tiles short of the enemy, then charge together.
      const formed = task[a.id] === STAGE && a.arrived >= cfg.army.arrivedShare * a.count;
      if (task[a.id] === LOCAL || formed || d <= c.formUpDistance + 2) {
        // Keep the current target while hostiles are still there; else snap to the grid so bands share fields.
        const keep = task[a.id] === LOCAL && hostileNear(s, side, a.x, a.y, 3) >= 1;
        if (keep) a.doing = 'Engaging the enemy';
        else take(a, LOCAL, 'Charging the enemy', snap(e.x), snap(e.y));
      } else {
        const ux = (e.x - here.x) / (d || 1);
        const uy = (e.y - here.y) / (d || 1);
        const sx = e.x - ux * c.formUpDistance;
        const sy = e.y - uy * c.formUpDistance;
        if (task[a.id] === STAGE) a.doing = 'Forming up';
        else take(a, STAGE, 'Forming up', snap(sx), snap(sy));
      }
      free.delete(a);
    } else if (hostile > friends * c.fallbackOdds) {
      const to = shelters.filter((p) => dist(p, here) > 3).sort((p, q) => dist(p, here) - dist(q, here))[0] ?? home;
      take(a, LOCAL, 'Falling back', to.x, to.y);
    } else {
      take(a, LOCAL, 'Holding against the enemy', here.x, here.y);
    }
  }

  // 7. Bands that hold a spot build a fort there; held regions get a town.
  for (const a of field) {
    const tk = task[a.id];
    const holding = tk === DEFEND || (tk !== undefined && tk >= 0) || (tk !== undefined && tk <= GOAL && tk > BUILD);
    if (!holding || a.manual || a.arrived < cfg.army.arrivedShare * a.count || a.count < c.minAttack) {
      a.holdTicks = 0;
      continue;
    }
    a.holdTicks += c.thinkEveryTicks;
    if (a.holdTicks < g.autoFortAfterSeconds * TPS) continue;
    if (s.structures.some((t) => t.side === side && t.kind !== 'town' && Math.hypot(t.x - a.x, t.y - a.y) < g.autoFortSpacing)) continue;
    if (Math.hypot(home.x - a.x, home.y - a.y) < g.autoFortSpacing) continue;
    if (addStructure(s, side, 'fort', a.x, a.y, false)) {
      a.doing = 'Digging in and building a fort';
      s.events.push({ side, text: `Band ${a.label} is building a fort.`, x: a.x, y: a.y });
    }
  }
  // (Towns are not ordered: they grow by themselves where people come and go; see settle.ts.)

  // 8. Recipes: answer what the enemy fields. Every third band is cavalry.
  const seen = new Array(K).fill(0);
  let seenAll = 0;
  for (const a of s.armies)
    if (s.war[side][a.side])
      for (let k = 0; k < K; k++) {
        seen[k] += a.counts[k];
        seenAll += a.counts[k];
      }
  const share = (k: number) => (seenAll > 0 ? seen[k] / seenAll : 0);
  const line = [...cfg.kinds.defaultMix];
  if (c.counterMix) {
    if (share(KIND.CAVALRY) > 0.12) line[KIND.SPEAR] += 2;
    if (share(KIND.ARCHER) > 0.35) line[KIND.CAVALRY] += 1;
    if (share(KIND.SPEAR) > 0.3) line[KIND.ARCHER] += 1;
  }
  const wing = [1, 0, 0, 4, 0];
  for (const a of field) {
    const want = a.label % 3 === 0 ? wing : line;
    if (want.some((v, k) => v !== a.mix[k])) applyCommand(s, { type: 'mix', side, army: a.id, mix: want });
  }
  // Recruits: defenders first, then the smallest bands (so bands stay small and many).
  const sorted = [...field].sort((p, q) => p.count - q.count || p.id - q.id);
  const small = new Set(sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 3))).map((a) => a.id));
  for (const a of field) {
    const level = task[a.id] === DEFEND ? 2 : small.has(a.id) ? 2 : a.count > b.splitAbove * 0.8 ? 0 : 1;
    if (a.share !== level) applyCommand(s, { type: 'share', side, army: a.id, level });
  }
}

/** Bands side by side across the direction of travel, centred on the target. */
function formation(s: SimState, bands: Army[], target: P, from: P, go: (a: Army, x: number, y: number) => void): void {
  if (!bands.length) return;
  let dx = target.x - from.x;
  let dy = target.y - from.y;
  const m = Math.hypot(dx, dy) || 1;
  dx /= m;
  dy /= m;
  const px = -dy;
  const py = dx;
  const list = [...bands].sort((p, q) => p.id - q.id);
  const widths = list.map((a) => Math.max(3, zoneRadius(a) * 1.8));
  const total = widths.reduce((p, q) => p + q, 0);
  let at = -total / 2;
  const size = s.map.size;
  list.forEach((a, k) => {
    const off = at + widths[k] / 2;
    at += widths[k];
    const x = Math.max(0.5, Math.min(size - 0.5, target.x + px * off));
    const y = Math.max(0.5, Math.min(size - 0.5, target.y + py * off));
    go(a, x, y);
  });
}

/** Bands with no orders find their own work. */
function work(s: SimState, side: Side, bands: Army[], at: (a: Army) => P, take: (a: Army, t: number, doing: string, x: number, y: number) => void): void {
  const b = cfg.bands;
  const sc = cfg.structures;
  const home = s.map.bases[side];
  const task = s.sides[side].aiTask;
  const mine = s.structures.filter((t) => t.side === side && !t.rebel);
  const hasCrew = bands.some((a) => a.civilian && a.count >= b.minCrew);
  const busy = new Set<number>(); // structure ids someone is already working on
  for (const a of bands) {
    const tk = task[a.id];
    if (tk !== undefined && tk <= BUILD) busy.add(BUILD - tk);
  }
  let towerSites: P[] | null = null;
  const paving = new Set<string>();
  for (const a of bands) if (a.paving) paving.add(pairKey(a.workA, a.workB));

  for (const a of bands) {
    const here = at(a);
    const near = (p: P) => Math.hypot(p.x - here.x, p.y - here.y);

    // Raiders close by that it can beat.
    const enemy = hostileNear(s, side, here.x, here.y, b.threatRadius);
    if (!a.civilian && enemy >= b.threatSoldiers && a.count >= enemy) {
      const e1 = nearestEnemy(s, side, here);
      const e2 = nearestWild(s, here, b.threatRadius);
      const e = e1 && e2 ? (dist(e1, here) <= dist(e2, here) ? e1 : e2) : (e1 ?? e2);
      if (e) {
        take(a, LOCAL, 'Driving off raiders', e.x, e.y);
        continue;
      }
    }
    if (a.civilian && a.count < b.minCrew) {
      take(a, IDLE, 'Waiting for more hands', a.x, a.y);
      continue;
    }
    if (!a.civilian && a.count < b.minWorkers) {
      // Too small to work alone: gather recruits at home.
      take(a, IDLE, 'Gathering recruits', home.x + 4 * (side === 0 ? 1 : -1), home.y);
      continue;
    }

    // Keep building what it was building. Soldiers leave building to the
    // workers when there are any.
    const cur = task[a.id];
    if (!a.civilian && hasCrew) {
      soldierWork(s, side, a, mine, busy, near, take);
      continue;
    }
    if (cur !== undefined && cur <= BUILD) {
      const site = mine.find((t) => t.id === BUILD - cur);
      if (site && site.progress < 1) {
        take(a, cur, `Building a ${site.kind === 'tower' ? 'watchtower' : site.kind}`, site.x, site.y);
        continue;
      }
    }
    // An unfinished site nobody works on.
    const site = mine
      .filter((t) => t.progress < 1 && !busy.has(t.id) && near(t) < b.buildRange)
      .sort((p, q) => near(p) - near(q))[0];
    if (site) {
      busy.add(site.id);
      take(a, BUILD - site.id, `Building a ${site.kind === 'tower' ? 'watchtower' : site.kind}`, site.x, site.y);
      continue;
    }

    // A watchtower on the border.
    const towers = mine.filter((t) => t.kind === 'tower').length;
    if (towers < sc.tower.max) {
      towerSites ??= findTowerSites(s, side);
      const spot: P | undefined = towerSites.filter((p) => near(p) < b.buildRange).sort((p, q) => near(p) - near(q))[0];
      if (spot) {
        const t = addStructure(s, side, 'tower', spot.x, spot.y, false);
        if (t) {
          towerSites = towerSites.filter((p) => Math.hypot(p.x - spot.x, p.y - spot.y) >= b.towerSpacing);
          mine.push(t);
          busy.add(t.id);
          take(a, BUILD - t.id, 'Raising a watchtower', t.x, t.y);
          continue;
        }
      }
    }

    // Pave a road between two of its towns (or a town and the capital).
    if (a.paving && cur === PAVE) {
      const A = place(s, side, a.workA);
      const B = place(s, side, a.workB);
      if (A && B && roadShare(s, A, B) < b.roadDoneShare) {
        // Walk to whichever end it is not at.
        const to = near(B) > near(A) ? B : A;
        if (near(to) < 3) {
          const other = to === A ? B : A;
          take(a, PAVE, `Paving a road`, other.x, other.y);
        } else take(a, PAVE, 'Paving a road', to.x, to.y);
        a.paving = true;
        continue;
      }
      a.paving = false;
    }
    const pair = roadToPave(s, side, mine, paving);
    if (pair) {
      paving.add(pairKey(pair[0], pair[1]));
      const A = place(s, side, pair[0])!;
      take(a, PAVE, 'Paving a road', A.x, A.y);
      a.paving = true;
      a.workA = pair[0];
      a.workB = pair[1];
      continue;
    }

    // Strengthen a fort nobody is stationed at.
    const fort = mine
      .filter((t) => t.kind === 'fort' && t.progress >= 1 && t.level < 3 && (!busy.has(t.id) || cur === BUILD - t.id) && near(t) < b.buildRange)
      .sort((p, q) => near(p) - near(q))[0];
    if (fort) {
      busy.add(fort.id);
      take(a, BUILD - fort.id, 'Strengthening a fort', fort.x, fort.y);
      continue;
    }

    if (a.civilian) {
      // Raise the next building in a town that is ready for one (farmstead, inn, mill...).
      const craft = mine
        .filter((t) => nextBuilding(t) >= 0 && (!busy.has(t.id) || cur === BUILD - t.id) && near(t) < b.buildRange)
        .sort((p, q) => near(p) - near(q))[0];
      if (craft) {
        busy.add(craft.id);
        const bk = BUILDINGS[nextBuilding(craft)];
        take(a, BUILD - craft.id, `Building ${/^[aeiou]/.test(bk.name) ? 'an' : 'a'} ${bk.name}${craft.name ? ` in ${craft.name}` : ''}`, craft.x + 1.5, craft.y + 1.5);
        continue;
      }
      // Nothing to build: trade between the towns (the traffic grows hamlets and roads).
      const towns = mine.filter((t) => t.kind === 'town' && t.progress >= 1);
      if (cur === TRADE) {
        const to = place(s, side, a.workA);
        if (to && near(to) > 3) {
          take(a, TRADE, a.workA === 0 ? 'Trading with the capital' : 'Trading', to.x, to.y);
          continue;
        }
      }
      const stops: { id: number; x: number; y: number; w: number }[] = [{ id: 0, x: home.x, y: home.y, w: s.sides[side].courtPeople + 200 }];
      for (const t of towns) stops.push({ id: t.id, x: t.x, y: t.y, w: t.people });
      // Settlers spread out: often a band heads off to open land near the
      // kingdom's places to settle there (its footfall grows a hamlet).
      const wk = cfg.workers;
      const explore = s.sides[side].founded ? wk.exploreShare : wk.exploreShareUnfounded;
      if (cur === EXPLORE && a.arrived < cfg.army.arrivedShare * a.count) {
        a.doing = 'Settling new land';
        continue;
      }
      if (cur === EXPLORE && (a.holdTicks += cfg.ai.thinkEveryTicks) < wk.settleStaySeconds * TPS) {
        a.doing = 'Settling new land';
        continue;
      }
      if (nextFloat(s.rng) < explore) {
        const spot = settleSpot(s, side, stops);
        if (spot) {
          a.holdTicks = 0;
          take(a, EXPLORE, 'Settling new land', spot.x, spot.y);
          continue;
        }
      }
      const away = stops.filter((p) => near(p) > 6);
      if (!away.length) {
        take(a, IDLE, 'Resting in town', home.x - 1, home.y + 1);
        continue;
      }
      let pick = nextFloat(s.rng) * away.reduce((p, q) => p + q.w, 0);
      let to = away[away.length - 1];
      for (const p of away) {
        pick -= p.w;
        if (pick <= 0) {
          to = p;
          break;
        }
      }
      a.workA = to.id;
      take(a, TRADE, 'Trading', to.x, to.y);
      continue;
    }
    soldierWork(s, side, a, mine, busy, near, take);
  }
}

/** A soldier band with no orders and no building to do: strengthen a fort, guard a town, or stand ready. */
function soldierWork(
  s: SimState,
  side: Side,
  a: Army,
  mine: Structure[],
  busy: Set<number>,
  near: (p: P) => number,
  take: (a: Army, t: number, doing: string, x: number, y: number) => void,
): void {
  const b = cfg.bands;
  const cur = s.sides[side].aiTask[a.id];
  const fort = mine
    .filter((t) => t.kind === 'fort' && t.progress >= 1 && t.level < 3 && (!busy.has(t.id) || cur === BUILD - t.id) && near(t) < b.buildRange)
    .sort((p, q) => near(p) - near(q))[0];
  if (fort) {
    busy.add(fort.id);
    take(a, BUILD - fort.id, 'Manning a fort', fort.x, fort.y);
    return;
  }
  const town = mine
    .filter((t) => t.kind === 'town' && t.progress >= 1 && near(t) < b.guardRange && (!busy.has(t.id) || cur === GUARD) && strengthNear(s, side, t.x, t.y, 4) < 20)
    .sort((p, q) => near(p) - near(q))[0];
  if (town) {
    busy.add(town.id);
    take(a, GUARD, 'Guarding a village', town.x + 2, town.y);
    return;
  }
  take(a, IDLE, 'Standing ready', a.x, a.y);
}

function pairKey(p: number, q: number): string {
  return p < q ? `${p}:${q}` : `${q}:${p}`;
}

/** A structure id (0 = the capital) as a place. */
function place(s: SimState, side: Side, id: number): P | null {
  if (id === 0) return s.map.bases[side];
  const t = s.structures.find((q) => q.id === id && q.side === side && q.progress >= 1 && !q.rebel);
  return t ?? null;
}

/** Share of the straight line between two places that is already track or road. */
function roadShare(s: SimState, p: P, q: P): number {
  const n = Math.max(4, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2));
  let roads = 0;
  let land = 0;
  for (let k = 1; k < n; k++) {
    const i = tileOf(s.map, { x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n });
    if (!passable(s.map, i)) continue;
    land++;
    // A road within a tile of the line counts (roads wander).
    const size = s.map.size;
    const x = i % size;
    const y = (i - x) / size;
    let any = false;
    for (let dy = -1; dy <= 1 && !any; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < size && ny < size && s.road[ny * size + nx] > 0) {
          any = true;
          break;
        }
      }
    if (any) roads++;
  }
  return land ? roads / land : 1;
}

/** Each finished town and its nearest neighbour (another town or the capital), if the road between is not built yet. */
function roadToPave(s: SimState, side: Side, mine: Structure[], taken: Set<string>): [number, number] | null {
  const places: { id: number; p: P }[] = [{ id: 0, p: s.map.bases[side] }];
  for (const t of mine) if (t.kind === 'town' && t.progress >= 1) places.push({ id: t.id, p: t });
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (const A of places) {
    if (A.id === 0) continue;
    let nb: { id: number; p: P } | null = null;
    let nd = Infinity;
    for (const B of places) {
      if (B === A) continue;
      const d = Math.hypot(A.p.x - B.p.x, A.p.y - B.p.y);
      if (d < nd) {
        nd = d;
        nb = B;
      }
    }
    if (!nb || taken.has(pairKey(A.id, nb.id))) continue;
    if (s.owner[tileOf(s.map, A.p)] !== side) continue;
    if (roadShare(s, A.p, nb.p) >= cfg.bands.roadDoneShare) continue;
    if (nd < bestD) {
      bestD = nd;
      best = [A.id, nb.id];
    }
  }
  return best;
}


/** Spots on the edge of the side's land, facing the enemy or the wild, away from other towers and forts. */
function findTowerSites(s: SimState, side: Side): P[] {
  const size = s.map.size;
  const own = s.owner;
  const out: P[] = [];
  const blocked = [...s.structures.filter((t) => t.side === side && t.kind !== 'town'), s.map.bases[side]];
  for (let y = 3; y < size - 3; y += 3)
    for (let x = 3; x < size - 3; x += 3) {
      const i = y * size + x;
      if (own[i] !== side || !passable(s.map, i)) continue;
      // Edge: some tile 2 away is not ours (and is land): as close to the border as it can be.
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

function nearestEnemy(s: SimState, side: Side, p: P): P | null {
  let best: P | null = null;
  let bd = Infinity;
  for (const e of s.armies) {
    if (!s.war[side][e.side] || e.count < 1) continue;
    const c = armyCentre(s, e);
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

interface Front {
  x: number;
  y: number;
  mine: number;
  enemy: number;
}

/**
 * Fronts: cells of the map (16 × 16 tiles) where the two sides' soldiers
 * touch, with each side's strength in and round the cell. Biggest first.
 */
function findFronts(s: SimState, side: Side): Front[] {
  const size = s.map.size;
  const C = 16;
  const n = Math.ceil(size / C);
  const touch = new Float32Array(n * n);
  const sx = new Float32Array(n * n);
  const sy = new Float32Array(n * n);
  const M = s.tot[side];
  const E = s.foe[side];
  for (let y = 1; y < size - 1; y++)
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      if (M[i] < 1) continue;
      if (E[i - 1] + E[i + 1] + E[i - size] + E[i + size] < 1) continue;
      const c = Math.floor(y / C) * n + Math.floor(x / C);
      touch[c] += M[i];
      sx[c] += M[i] * (x + 0.5);
      sy[c] += M[i] * (y + 0.5);
    }
  const out: Front[] = [];
  for (let c = 0; c < n * n; c++) {
    if (touch[c] <= 0) continue;
    const x = sx[c] / touch[c];
    const y = sy[c] / touch[c];
    out.push({ x, y, mine: strengthNear(s, side, x, y, 10), enemy: foeStrength(s, side, x, y, 10) });
  }
  return out.sort((p, q) => q.enemy - p.enemy);
}

/**
 * A spot round the nearer end of the enemy line at a front: past the end of
 * their soldiers along the line, a little behind it. Null if there is no clear
 * line or the spot is not open ground.
 */
function flankPoint(s: SimState, side: Side, f: Front): P | null {
  const c = cfg.ai;
  const size = s.map.size;
  const R = 14;
  const M = s.tot[side];
  const E = s.foe[side];
  let mx = 0, my = 0, mw = 0, ex = 0, ey = 0, ew = 0;
  const x0 = Math.max(0, Math.floor(f.x - R)), x1 = Math.min(size - 1, Math.floor(f.x + R));
  const y0 = Math.max(0, Math.floor(f.y - R)), y1 = Math.min(size - 1, Math.floor(f.y + R));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * size + x;
      if (M[i] > 0) {
        mx += M[i] * x;
        my += M[i] * y;
        mw += M[i];
      }
      if (E[i] > 0) {
        ex += E[i] * x;
        ey += E[i] * y;
        ew += E[i];
      }
    }
  if (mw < 1 || ew < 1) return null;
  mx /= mw;
  my /= mw;
  ex /= ew;
  ey /= ew;
  // u: from our soldiers toward theirs; v: along the line.
  let ux = ex - mx;
  let uy = ey - my;
  const ul = Math.hypot(ux, uy);
  if (ul < 0.5) return null;
  ux /= ul;
  uy /= ul;
  const vx = -uy;
  const vy = ux;
  let lo = 0, hi = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (E[y * size + x] < 2) continue;
      const p = (x - ex) * vx + (y - ey) * vy;
      if (p < lo) lo = p;
      if (p > hi) hi = p;
    }
  const tryEnd = (along: number): P | null => {
    const x = ex + vx * along + ux * c.flankDepth;
    const y = ey + vy * along + uy * c.flankDepth;
    if (x < 1 || y < 1 || x > size - 2 || y > size - 2) return null;
    const i = tileOf(s.map, { x, y });
    if (!passable(s.map, i) || E[i] > 2) return null;
    return { x, y };
  };
  const a = tryEnd(lo - c.flankMargin);
  const b = tryEnd(hi + c.flankMargin);
  if (a && b) {
    // The end with fewer of them near it.
    return foeStrength(s, side, a.x, a.y, 5) <= foeStrength(s, side, b.x, b.y, 5) ? a : b;
  }
  return a ?? b;
}

/** Open, fertile ground some way from the kingdom's places, not too close to any town. */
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
    // Plains round it make good farmland.
    let v = 0;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const j = tileOf(s.map, { x: x + dx, y: y + dy });
        if (s.map.terrain[j] === 0) v++;
      }
    v -= foeStrength(s, side, x, y, 15) * 0.1;
    if (v > bv) {
      bv = v;
      best = { x, y };
    }
  }
  return best;
}

/** The nearest tile within r with enemy soldiers or wild fighters on it. */
function nearestHostileTile(s: SimState, side: Side, p: P, r: number): P | null {
  const size = s.map.size;
  const E = s.foe[side];
  const W = s.wildTot;
  let best: P | null = null;
  let bd = Infinity;
  for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(size - 1, Math.floor(p.y + r)); y++)
    for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(size - 1, Math.floor(p.x + r)); x++) {
      const i = y * size + x;
      if (E[i] + W[i] < 1) continue;
      const d = (x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2;
      if (d < bd) {
        bd = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
  return best;
}

function nearestWild(s: SimState, p: P, r: number): P | null {
  let best: P | null = null;
  let bd = r;
  for (const w of s.wilds) {
    const c = wildCentre(s, w);
    const d = dist(c, p);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

function dist(p: P, q: P): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}
