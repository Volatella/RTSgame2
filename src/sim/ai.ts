// The generals. Every few seconds, for each side they play:
//  0. leave hand-led armies alone (until a minute after they arrive);
//  1. keep a few field armies (more as it grows);
//  2. sends enough armies to meet every enemy army inside its land or near
//     its capital (biggest threat first);
//  3. sends the other armies to take resource regions it does not fully
//     hold, best value for the distance first, but only where it has the
//     odds; otherwise they join up with a bigger army instead of idling;
//  4. once clearly stronger, marches its biggest army on the enemy capital;
//  5. picks recruit recipes that answer what the enemy fields;
//  6. carries out the side's goal markers (attack here, hold here), sends
//     builders to building sites, and starts forts where armies hold a spot
//     and towns in regions it holds.
// It gives orders through the same commands as the player, and keeps its
// orders steady (an army keeps its job until the job is done or hopeless).

import { applyCommand, armyCentre } from './armies';
import { addStructure } from './structures';
import { cfg, K, KIND, TPS } from './config';
import { tileOf } from './map';
import type { Army, Side, SimState } from './state';

const DEFEND = -2;
const CAPITAL = -3;
const REGROUP = -4;
const GOAL = -1000; // GOAL - goal id
const BUILD = -1000000; // BUILD - structure id

interface Blob {
  x: number;
  y: number;
  n: number;
}

function strengthNear(s: SimState, side: Side, cx: number, cy: number, r: number): number {
  const size = s.map.size;
  const t = s.tot[side];
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) n += t[y * size + x];
  return n;
}

function send(s: SimState, a: Army, x: number, y: number): void {
  if (Math.hypot(a.x - x, a.y - y) < 2) return;
  applyCommand(s, { type: 'move', side: a.side, army: a.id, x, y, mode: 'attack' });
}

export function runAi(s: SimState): void {
  const c = cfg.ai;
  if (s.outcome) return;
  for (const side of [0, 1] as const) {
    const st = s.sides[side];
    // The two sides think on different ticks, to spread the work.
    if (!st.ai || (s.tick + side * (c.thinkEveryTicks >> 1)) % c.thinkEveryTicks !== 0) continue;
    think(s, side);
  }
}

function think(s: SimState, side: Side): void {
  const c = cfg.ai;
  const st = s.sides[side];
  const foe = (1 - side) as Side;
  const home = s.map.bases[side];
  const enemyHome = s.map.bases[foe];
  const task = st.aiTask;

  // 1. Enough field armies.
  const want = Math.min(c.maxArmies, c.armies + Math.floor(st.alive / c.soldiersPerExtraArmy));
  let field = s.armies.filter((a) => a.side === side && !a.garrison);
  for (let k = field.length; k < want; k++) applyCommand(s, { type: 'flag', side, x: home.x, y: home.y });
  field = s.armies.filter((a) => a.side === side && !a.garrison);
  for (const id of Object.keys(task)) if (!field.some((a) => a.id === Number(id))) delete task[Number(id)];
  const centre = new Map<number, { x: number; y: number }>();
  for (const a of field) centre.set(a.id, armyCentre(s, a));
  // 0. Hand-led armies: left alone until a while after they arrive.
  for (const a of field) {
    if (!a.manual) continue;
    if (a.arrived >= cfg.army.arrivedShare * a.count) a.manualTicks += c.thinkEveryTicks;
    if (a.manualTicks >= cfg.goals.manualReleaseSeconds * TPS) a.manual = false;
  }
  // A garrison led away by hand goes back to the capital once it is handed back.
  const gar = s.armies.find((a) => a.side === side && a.garrison);
  if (gar) {
    if (gar.manual && gar.arrived >= cfg.army.arrivedShare * gar.count) gar.manualTicks += c.thinkEveryTicks;
    if (gar.manual && gar.manualTicks >= cfg.goals.manualReleaseSeconds * TPS) gar.manual = false;
    if (!gar.manual && Math.hypot(gar.x - home.x, gar.y - home.y) > 2) {
      send(s, gar, home.x, home.y);
      gar.doing = 'Returning to the capital';
    } else if (!gar.manual) gar.doing = 'Guarding the capital';
  }
  const free = new Set(field.filter((a) => !a.manual));
  const g = cfg.goals;

  // 2. Threats: enemy armies on our land or near the capital.
  const threats: Blob[] = [];
  for (const e of s.armies) {
    if (e.side !== foe || e.count < c.threatSoldiers) continue;
    const p = armyCentre(s, e);
    const onOurLand = s.owner[tileOf(s.map, p)] === side;
    if (onOurLand || Math.hypot(p.x - home.x, p.y - home.y) < c.threatRadius) threats.push({ ...p, n: e.count });
  }
  threats.sort((p, q) => q.n - p.n);
  for (const t of threats) {
    const need = t.n * c.attackOdds;
    const near = [...free].sort((p, q) => dist(centre.get(p.id)!, t) - dist(centre.get(q.id)!, t));
    let got = 0;
    for (const a of near) {
      if (got >= need) break;
      free.delete(a);
      task[a.id] = DEFEND;
      a.doing = 'Defending our land';
      send(s, a, t.x, t.y);
      got += a.count;
    }
  }

  // 6a. Goal markers, in the order they were placed.
  for (const goal of [...st.goals]) {
    const enemy = strengthNear(s, foe, goal.x, goal.y, c.nearRadius);
    if (goal.kind === 'attack' && s.owner[tileOf(s.map, goal)] === side && enemy < g.takenEnemyBelow) {
      st.goals.splice(st.goals.indexOf(goal), 1);
      s.events.push({ side, text: 'Objective taken.', x: goal.x, y: goal.y });
      continue;
    }
    const need = goal.kind === 'attack' ? Math.max(enemy * c.attackOdds, c.minAttack) : Math.max(enemy * g.holdOdds, 1);
    // Armies already on it keep it; then the nearest free ones join.
    const on = [...free].filter((a) => task[a.id] === GOAL - goal.id);
    const rest = [...free].filter((a) => task[a.id] !== GOAL - goal.id).sort((p, q) => dist(centre.get(p.id)!, goal) - dist(centre.get(q.id)!, goal));
    let got = 0;
    for (const a of [...on, ...rest]) {
      if (got >= need && got > 0) break;
      free.delete(a);
      task[a.id] = GOAL - goal.id;
      a.doing = goal.kind === 'attack' ? 'Attacking (your goal)' : 'Holding the line (your goal)';
      send(s, a, goal.x, goal.y);
      got += a.count;
    }
  }

  // 6b. Builders for building sites that were ordered, and for towns.
  for (const site of s.structures) {
    if (site.side !== side || site.progress >= 1 || !(site.ordered || site.kind === 'town')) continue;
    let builder = [...free].find((a) => task[a.id] === BUILD - site.id);
    if (!builder) builder = [...free].sort((p, q) => dist(centre.get(p.id)!, site) - dist(centre.get(q.id)!, site))[0];
    if (!builder) break;
    free.delete(builder);
    task[builder.id] = BUILD - site.id;
    builder.doing = site.kind === 'fort' ? 'Building a fort' : 'Building a town';
    send(s, builder, site.x, site.y);
  }

  // 4. Clearly stronger: the biggest free army marches on the enemy capital.
  const myHeld = s.regions.reduce((p, r) => p + r.held[side], 0);
  const ahead = st.alive > c.pushCapitalStrength * Math.max(1, s.sides[foe].alive) || myHeld > c.pushCapitalRegionShare * s.regions.length;
  if (ahead) {
    // Far ahead: everything free goes, so the assault does not arrive piecemeal.
    const all = st.alive > c.allInStrength * Math.max(1, s.sides[foe].alive);
    const sorted = [...free].sort((p, q) => q.count - p.count || p.id - q.id);
    for (const big of all ? sorted : sorted.slice(0, 1)) {
      if (big.count < c.minAttack) continue;
      free.delete(big);
      task[big.id] = CAPITAL;
      big.doing = 'Marching on the enemy capital';
      send(s, big, enemyHome.x, enemyHome.y);
    }
  }

  // 3. Regions.
  const claimed = new Set<number>();
  for (const a of [...free].sort((p, q) => q.count - p.count || p.id - q.id)) {
    const here = centre.get(a.id)!;
    const cur = task[a.id];
    // Keep a region job until the region is ours or the odds are hopeless.
    if (cur !== undefined && cur >= 0 && !claimed.has(cur)) {
      const r = s.map.regions[cur];
      const enemy = strengthNear(s, foe, r.tx, r.ty, c.nearRadius);
      if (s.regions[cur].held[side] < c.heldEnough && a.count * c.giveUpOdds >= enemy) {
        claimed.add(cur);
        a.doing = `Taking ${r.name}`;
        send(s, a, r.tx, r.ty);
        continue;
      }
    }
    let best = -1;
    let bestScore = 0;
    s.map.regions.forEach((r, k) => {
      if (claimed.has(k)) return;
      const held = s.regions[k].held[side];
      if (held >= c.heldEnough) return;
      const enemy = strengthNear(s, foe, r.tx, r.ty, c.nearRadius);
      if (a.count < Math.max(enemy * c.attackOdds, enemy > 0 ? c.minAttack : 0)) return;
      const value = cfg.regions[r.kind].rate * (1 - held);
      const d = Math.hypot(r.tx - here.x, r.ty - here.y) + 0.5 * Math.hypot(r.tx - home.x, r.ty - home.y);
      const score = value / (20 + d);
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    });
    if (best >= 0) {
      claimed.add(best);
      task[a.id] = best;
      const r = s.map.regions[best];
      a.doing = `Taking ${r.name}`;
      send(s, a, r.tx, r.ty);
      continue;
    }
    // Nothing it can win alone: join the nearest bigger army, or (when all
    // land is taken) push the enemy capital.
    const bigger = field
      .filter((b) => b !== a && b.count > a.count)
      .sort((p, q) => dist(centre.get(p.id)!, here) - dist(centre.get(q.id)!, here))[0];
    if (bigger && a.count < c.minAttack * 3) {
      task[a.id] = REGROUP;
      a.doing = `Joining Army ${bigger.label}`;
      const bc = centre.get(bigger.id)!;
      if (dist(bc, here) < c.mergeDistance) applyCommand(s, { type: 'merge', side, army: a.id, into: bigger.id });
      else send(s, a, bigger.x, bigger.y);
    } else if (a.count >= c.minAttack) {
      task[a.id] = CAPITAL;
      a.doing = 'Marching on the enemy capital';
      send(s, a, enemyHome.x, enemyHome.y);
    } else {
      // Too small for anything: wait for recruits.
      task[a.id] = REGROUP;
      a.doing = 'Waiting for recruits';
    }
  }

  // 6c. Armies that hold a spot dig in and build a fort there; held regions get a town.
  for (const a of field) {
    const tk = task[a.id];
    const holding = tk === DEFEND || (tk !== undefined && tk >= 0) || (tk !== undefined && tk <= GOAL && tk > BUILD);
    if (!holding || a.manual || a.arrived < cfg.army.arrivedShare * a.count || a.count < c.minAttack) {
      a.holdTicks = 0;
      continue;
    }
    a.holdTicks += c.thinkEveryTicks;
    if (a.holdTicks < g.autoFortAfterSeconds * TPS) continue;
    if (s.structures.some((t) => t.side === side && Math.hypot(t.x - a.x, t.y - a.y) < g.autoFortSpacing)) continue;
    if (Math.hypot(home.x - a.x, home.y - a.y) < g.autoFortSpacing) continue;
    if (addStructure(s, side, 'fort', a.x, a.y, false)) {
      a.doing = 'Digging in and building a fort';
      s.events.push({ side, text: `Army ${a.label} is building a fort.`, x: a.x, y: a.y });
    }
  }
  s.map.regions.forEach((r, k) => {
    if (s.regions[k].held[side] < c.heldEnough) return;
    if (s.structures.some((t) => t.side === side && t.kind === 'town' && Math.hypot(t.x - r.x, t.y - r.y) < cfg.mapgen.regionRadius + 3)) return;
    if (addStructure(s, side, 'town', r.tx, r.ty, false)) s.events.push({ side, text: `Your people are building a town in ${r.name}.`, x: r.tx, y: r.ty });
  });

  // 5. Recipes: answer what the enemy fields. Every third army is a fast
  // cavalry wing.
  const seen = new Array(K).fill(0);
  let seenAll = 0;
  for (const a of s.armies)
    if (a.side === foe)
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
  const wing = [1, 0, 0, 4];
  const alive = s.armies.filter((a) => a.side === side && !a.garrison);
  for (const a of alive) {
    const want = a.label % 3 === 0 ? wing : line;
    if (want.some((v, k) => v !== a.mix[k])) applyCommand(s, { type: 'mix', side, army: a.id, mix: want });
  }

  // Recruits: priority to armies fighting threats, otherwise the weakest.
  let weakest: Army | null = null;
  for (const a of alive) if (!weakest || a.count < weakest.count) weakest = a;
  for (const a of alive) {
    const level = task[a.id] === DEFEND || a === weakest ? 2 : 1;
    if (a.share !== level) applyCommand(s, { type: 'share', side, army: a.id, level });
  }
}

function dist(p: { x: number; y: number }, q: { x: number; y: number }): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}
