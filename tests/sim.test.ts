import { describe, expect, it, onTestFinished } from 'vitest';
import { addArmy, cfg, createState, generateMap, hashState, resetBounds, step, tileOf, TPS, UNREACHABLE } from '../src/sim/index';
import { passable } from '../src/sim/map';
import { applyLosses, fight, sumArmies } from '../src/sim/combat';
import { buildField } from '../src/sim/field';
import { routingShare, updateMorale } from '../src/sim/morale';
import { addStructure, updateLand } from '../src/sim/structures';
import { checkOutcome } from '../src/sim/world';
import { updateWounded } from '../src/sim/wounded';
import { addWild } from '../src/sim/wild';

const SIDE3 = [0, 1, 2];

describe('map', () => {
  it('gives three kingdoms similar land, all of it reachable, on every landscape', () => {
    for (const seed of [1, 2, 12345]) for (const kind of cfg.mapKinds) {
      const m = generateMap(seed, undefined, kind.id);
      expect(m.bases.length).toBe(3);
      const f = buildField(m, m.bases[0].x, m.bases[0].y);
      for (const b of m.bases) expect(f[tileOf(m, b)]).toBeLessThan(UNREACHABLE);
      for (const r of m.regions) if (r.tiles > 0) expect(f[tileOf(m, { x: r.tx, y: r.ty })]).toBeLessThan(UNREACHABLE);
      expect(m.regions.length).toBeGreaterThan(60);
      // Provinces come in threes turned round the middle: similar riches, not the same.
      const riches = (r: { food: number; ore: number; timber: number }) => r.food + r.ore + r.timber;
      for (let k = 0; k < m.regions.length / 3; k++) {
        const t = SIDE3.reduce((p, j) => p + riches(m.regions[k * 3 + j]), 0) / 3;
        for (const j of SIDE3) expect(Math.abs(riches(m.regions[k * 3 + j]) - t)).toBeLessThan(t * 1.6 + 80);
      }
      // Each kingdom's third of the island is about as rich as the others.
      const third = SIDE3.map((j) => m.regions.filter((_, i) => i % 3 === j).reduce((p, r) => p + riches(r), 0));
      const mean = (third[0] + third[1] + third[2]) / 3;
      for (const v of third) expect(Math.abs(v - mean)).toBeLessThan(mean * 0.15);
    }
  });
});

describe('simulation', () => {
  it('is deterministic', () => {
    const run = () => {
      const s = createState({ seed: 99 });
      for (let t = 0; t < 1500; t++) step(s);
      return hashState(s);
    };
    expect(run()).toBe(run());
  });

  it('soldiers flow to a hold marker without losing anyone on the way', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    const host = s.armies.find((a) => a.side === 0 && a.garrison)!;
    const before = host.count;
    // A marker 20 tiles off, on open ground.
    let goal = { x: b.x, y: b.y - 20 };
    for (let r = 0; r < 10 && !passable(s.map, tileOf(s.map, goal)); r++) goal = { x: b.x + r, y: b.y - 20 + r };
    step(s, [{ type: 'goal', side: 0, kind: 'hold', x: goal.x, y: goal.y }]);
    for (let t = 0; t < 60 * TPS; t++) step(s);
    let near = 0;
    const size = s.map.size;
    for (let y = Math.floor(goal.y) - 6; y <= Math.floor(goal.y) + 6; y++)
      for (let x = Math.floor(goal.x) - 6; x <= Math.floor(goal.x) + 6; x++) for (let k = 0; k < 4; k++) near += host.layers[k][y * size + x];
    expect(host.count).toBeGreaterThanOrEqual(before - 5);
    expect(near).toBeGreaterThan(300);
  });

  it('two equal armies in contact wear each other down evenly', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const m = s.map;
    const y = Math.floor(m.bases[0].y);
    // No capital towers or garrison archers joining in.
    s.sides[0].capitalHp = 0;
    s.sides[1].capitalHp = 0;
    for (const g of s.armies) {
      for (const L of g.layers) L.fill(0);
      resetBounds(g);
    }
    const a = addArmy(s, 0, m.bases[0].x, y + 0.5);
    const b = addArmy(s, 1, m.bases[1].x, y + 0.5);
    // Two columns side by side on open ground near base 0.
    for (let dy = -5; dy <= 5; dy++) {
      a.layers[0][(y + dy) * m.size + Math.floor(m.bases[0].x) + 3] = 30;
      b.layers[0][(y + dy) * m.size + Math.floor(m.bases[0].x) + 4] = 30;
    }
    resetBounds(a);
    resetBounds(b);
    for (const L of s.healField) L.fill(0);
    for (let t = 0; t < 5 * TPS; t++) {
      sumArmies(s);
      fight(s);
      applyLosses(s);
    }
    expect(a.count).toBeLessThan(330);
    expect(b.count).toBeLessThan(330);
    expect(Math.abs(a.count - b.count)).toBeLessThan(1);
  });

  it('holding a region joined to the capital raises the recruit rate', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    step(s);
    const before = s.sides[0].rate;
    // Fill the safe region nearest side 0's capital with its garrison's soldiers.
    const b = s.map.bases[0];
    let k = 0;
    s.map.regions.forEach((r, j) => {
      if (Math.hypot(r.x - b.x, r.y - b.y) < Math.hypot(s.map.regions[k].x - b.x, s.map.regions[k].y - b.y)) k = j;
    });
    const g = s.armies.find((a) => a.side === 0 && a.garrison)!;
    for (let i = 0; i < s.map.region.length; i++) if (s.map.region[i] === k) g.layers[0][i] += 10;
    // ...and the land between it and the capital.
    const r = s.map.regions[k];
    for (let t = 0; t <= 40; t++) g.layers[0][tileOf(s.map, { x: b.x + ((r.tx - b.x) * t) / 40, y: b.y + ((r.ty - b.y) * t) / 40 })] += 20;
    resetBounds(g);
    for (let t = 0; t < 3 * TPS; t++) step(s);
    expect(s.regions[k].held[0]).toBeGreaterThan(0.8);
    expect(s.sides[0].rate).toBeGreaterThan(before + cfg.regions[r.kind].rate * 0.7);
  });

  it('a small block attacked from all sides breaks and bleeds; an even frontal fight holds', () => {
    const setup = (surround: boolean) => {
      const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
      const m = s.map;
      s.sides[0].capitalHp = 0;
      s.sides[1].capitalHp = 0;
      for (const g of s.armies) {
        for (const L of g.layers) L.fill(0);
        resetBounds(g);
      }
      const cx = Math.floor(m.bases[0].x) + 4;
      const cy = Math.floor(m.bases[0].y);
      const a = addArmy(s, 0, cx + 0.5, cy + 0.5);
      const b = addArmy(s, 1, cx + 0.5, cy + 0.5);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) a.layers[0][(cy + dy) * m.size + cx + dx] = 30;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const ring = Math.max(Math.abs(dx), Math.abs(dy)) >= 2;
          const front = dx === 2 && Math.abs(dy) <= 1;
          if (surround ? ring : front) b.layers[0][(cy + dy) * m.size + cx + dx] = 30;
        }
      // Everyone in supply, so only the fight matters.
      s.supplied[0].fill(1);
      s.supplied[1].fill(1);
      s.healField[0].fill(0);
      s.healField[1].fill(0);
      resetBounds(a);
      resetBounds(b);
      for (let t = 0; t < 6 * TPS; t++) {
        sumArmies(s);
        fight(s);
        updateMorale(s);
        applyLosses(s);
      }
      return { rout: routingShare(s, a), left: a.count };
    };
    const round = setup(true);
    const front = setup(false);
    expect(round.rout).toBeGreaterThan(0.4);
    expect(front.rout).toBe(0);
    // Flanked from every side, it loses far more than in a fair fight.
    expect(round.left).toBeLessThan(front.left * 0.8);
  });

  it('a town in supply grows and farms the plains round it', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    // Own and supply a patch of land, with a finished village on it.
    // The spot near the start with the most open plains round it.
    let best = { x: b.x, y: b.y - 12, n: -1 };
    for (let y = b.y - 40; y <= b.y + 10; y += 2)
      for (let x = b.x - 30; x <= b.x + 30; x += 2) {
        if (Math.hypot(x - b.x, y - b.y) < 12) continue;
        let n = 0;
        for (let dy = -6; dy <= 6; dy++)
          for (let dx = -6; dx <= 6; dx++) if (s.map.terrain[tileOf(s.map, { x: x + dx, y: y + dy })] === 0) n++;
        if (n > best.n) best = { x, y, n };
      }
    const t = addStructure(s, 0, 'town', best.x, best.y, false)!;
    expect(t).not.toBeNull();
    t.progress = 1;
    t.people = cfg.structures.town.startPeople;
    for (let i = 0; i < s.owner.length; i++) {
      const x = i % s.map.size;
      const y = Math.floor(i / s.map.size);
      if (Math.hypot(x - t.x, y - t.y) < 10) s.owner[i] = 0;
    }
    for (let k = 0; k < 120; k++) updateLand(s, () => true);
    let farms = 0;
    for (let i = 0; i < s.farm.length; i++) if (s.farm[i] === 0) farms++;
    expect(farms).toBeGreaterThan(10);
    expect(t.people).toBeGreaterThan(cfg.structures.town.startPeople * 1.5);
  });

  it('busy tiles become roads, and routes follow roads', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    const y = Math.floor(b.y);
    const x0 = Math.floor(b.x) + 3;
    const goal = { x: x0 + 12, y: y + 0.5 };
    const before = buildField(s.map, goal.x, goal.y)[y * s.map.size + x0];
    for (let x = x0; x <= x0 + 12; x++) s.traffic[y * s.map.size + x] = cfg.roads.roadAt + 1;
    updateLand(s, () => true);
    expect(s.road[y * s.map.size + x0 + 5]).toBe(2);
    const after = buildField(s.map, goal.x, goal.y, undefined, s.road)[y * s.map.size + x0];
    expect(after).toBeLessThan(before);
  });

  it('a fallen capital moves the court to the biggest town; no town left ends it', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    const t = addStructure(s, 0, 'town', b.x, b.y - 12, false)!;
    t.progress = 1;
    t.people = 500;
    s.sides[0].capitalHp = 0;
    checkOutcome(s);
    expect(s.outcome).toBeNull();
    expect(s.map.bases[0].x).toBe(t.x);
    expect(s.sides[0].capitalHp).toBeGreaterThan(0);
    expect(s.structures.includes(t)).toBe(false);
    s.sides[0].capitalHp = 0;
    checkOutcome(s);
    expect(s.sides[0].fallen).toBe(true);
    expect(s.outcome).toBeNull();
  });

  it('a big town far from help may rebel, and only when rebellion is on', () => {
    const run = (on: boolean) => {
      const s = createState({ seed: 5, ai: [false, false, false], rebellion: on, mapKind: 'steppe' });
      const b = s.map.bases[0];
      const t = addStructure(s, 0, 'town', b.x, b.y - 40, false)!;
      t.progress = 1;
      t.people = 5000;
      const old = cfg.rebellion.chance;
      cfg.rebellion.chance = 10;
      s.tick = cfg.rebellion.checkEverySeconds * TPS;
      updateLand(s, () => false);
      cfg.rebellion.chance = old;
      return t.rebel;
    };
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
  });

  it('the wounded walk to the capital, heal and rejoin a band', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    const g = s.armies.find((a) => a.side === 0 && a.garrison)!;
    const before = g.count;
    const i = tileOf(s.map, { x: b.x, y: b.y - 15 });
    s.wounded[0][i] = 100;
    for (let t = 1; t <= 90 * TPS; t++) {
      s.tick = t;
      updateWounded(s);
    }
    const left = s.wounded[0].reduce((p, v) => p + v, 0);
    expect(s.sides[0].healed).toBeGreaterThan(50);
    expect(left + s.sides[0].healed).toBeGreaterThan(99);
    expect(g.count - before).toBeCloseTo(s.sides[0].healed, 3);
  });

  it('a town under attack raises militia from its people', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    const b = s.map.bases[0];
    const t = addStructure(s, 0, 'town', b.x, b.y - 30, false)!;
    t.progress = 1;
    t.people = 2000;
    const w = addWild(s, 'bandit', t.x, t.y + 2, -1);
    w.layer[tileOf(s.map, { x: t.x, y: t.y + 2 })] = 200;
    w.x0 = w.x1 = Math.floor(t.x);
    w.y0 = w.y1 = Math.floor(t.y + 2);
    w.raid = t.id;
    w.count = 200;
    for (let k = 0; k < 20 * TPS; k++) step(s);
    expect(t.militia ?? 0).toBeGreaterThan(20);
    expect(s.wilds[0]?.count ?? 0).toBeLessThan(150);
  });

  it('bandits raid an unguarded town, and soldiers next to them cut them down', () => {
    const s = createState({ seed: 5, ai: [false, false, false], mapKind: 'steppe' });
    // No militia here: this is about the bandits and the soldiers.
    const oldMax = cfg.militia.max;
    cfg.militia.max = 0;
    onTestFinished(() => {
      cfg.militia.max = oldMax;
    });
    const b = s.map.bases[0];
    const t = addStructure(s, 0, 'town', b.x, b.y - 30, false)!;
    t.progress = 1;
    t.people = 2000;
    // Unguarded: the kingdom's starting soldiers are not there.
    for (const a of s.armies) if (a.side === 0 && !a.civilian) for (const L of a.layers) L.fill(0);
    for (const a of s.armies) resetBounds(a);
    const w = addWild(s, 'bandit', t.x, t.y + 2, -1);
    w.layer[tileOf(s.map, { x: t.x, y: t.y + 2 })] = 200;
    w.x0 = w.x1 = Math.floor(t.x);
    w.y0 = w.y1 = Math.floor(t.y + 2);
    w.raid = t.id;
    w.count = 200;
    for (let k = 0; k < 20 * TPS; k++) step(s);
    expect(t.people).toBeLessThan(1950);
    const before = s.wilds[0]?.count ?? 0;
    expect(before).toBeGreaterThan(50);
    // A band of soldiers walks up to them.
    const band = addArmy(s, 0, t.x, t.y + 2);
    band.layers[0][tileOf(s.map, { x: t.x + 1, y: t.y + 2 })] += 400;
    resetBounds(band);
    for (let k = 0; k < 20 * TPS; k++) step(s);
    expect(s.wilds[0]?.count ?? 0).toBeLessThan(before * 0.5);
  });
});


describe('grid helpers', () => {
  it('boxSum gives the same sums with a bounding box as without', async () => {
    const { boxSum } = await import('../src/sim/grid');
    const size = 64;
    const src = new Float32Array(size * size);
    // A few scattered patches, as armies would leave.
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let n = 0; n < 200; n++) {
      const x = 10 + Math.floor(rnd() * 30);
      const y = 20 + Math.floor(rnd() * 25);
      src[y * size + x] += rnd() * 40;
    }
    for (const r of [1, 3, 4]) {
      const a = new Float32Array(size * size);
      const b = new Float32Array(size * size);
      boxSum(src, a, size, r);
      // A looser box (as the union of army boxes would be) must give the same result.
      boxSum(src, b, size, r, [5, 15, 50, 55]);
      expect(Array.from(b)).toEqual(Array.from(a));
      // An empty box: all zero.
      boxSum(new Float32Array(size * size), b, size, r, [size, size, -1, -1]);
      expect(b.every((v) => v === 0)).toBe(true);
    }
  });

  it('the hit list notes each tile once and resets', async () => {
    const { hit, hitCount, hitList, resetHits } = await import('../src/sim/hits');
    const N = 100;
    resetHits(N);
    resetHits(N);
    hit(1, 5);
    hit(1, 5);
    hit(1, 7);
    hit(2, 5);
    expect(hitCount[1]).toBe(2);
    expect(Array.from(hitList(1).subarray(0, 2))).toEqual([5, 7]);
    expect(hitCount[2]).toBe(1);
    resetHits(N);
    expect(hitCount[1]).toBe(0);
    hit(1, 5);
    expect(hitCount[1]).toBe(1);
  });
});
