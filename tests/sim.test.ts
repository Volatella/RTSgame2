import { describe, expect, it } from 'vitest';
import { addArmy, createState, generateMap, hashState, resetBounds, step, tileOf, TPS, UNREACHABLE } from '../src/sim/index';
import { moveArmies } from '../src/sim/armies';
import { applyLosses, fight, sumArmies } from '../src/sim/combat';
import { buildField } from '../src/sim/field';

describe('map', () => {
  it('is symmetric under a half turn and every node is reachable', () => {
    for (const seed of [1, 2, 12345]) {
      const m = generateMap(seed);
      const N = m.terrain.length;
      for (let i = 0; i < N; i++) expect(m.terrain[i]).toBe(m.terrain[N - 1 - i]);
      const f = buildField(m, m.bases[0].x, m.bases[0].y);
      expect(f[tileOf(m, m.bases[1])]).toBeLessThan(UNREACHABLE);
      for (const n of m.nodes) expect(f[tileOf(m, n)]).toBeLessThan(UNREACHABLE);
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

  it('moving an army keeps its soldiers and brings them to the flag', () => {
    const s = createState({ seed: 5, ai: [false, false] });
    const b = s.map.bases[0];
    const a = addArmy(s, 0, b.x + 20, b.y);
    a.layer[tileOf(s.map, b)] = 500;
    resetBounds(a);
    for (let t = 0; t < 60 * TPS; t++) {
      sumArmies(s);
      moveArmies(s);
    }
    expect(a.count).toBeGreaterThan(495);
    expect(a.arrived / a.count).toBeGreaterThan(0.9);
  });

  it('two equal armies in contact wear each other down evenly', () => {
    const s = createState({ seed: 5, ai: [false, false] });
    const m = s.map;
    const y = Math.floor(m.bases[0].y);
    // No capital towers joining in.
    s.sides[0].capitalHp = 0;
    s.sides[1].capitalHp = 0;
    const a = addArmy(s, 0, m.bases[0].x, y + 0.5);
    const b = addArmy(s, 1, m.bases[1].x, y + 0.5);
    // Two columns side by side on open ground near base 0.
    for (let dy = -5; dy <= 5; dy++) {
      a.layer[(y + dy) * m.size + Math.floor(m.bases[0].x) + 3] = 30;
      b.layer[(y + dy) * m.size + Math.floor(m.bases[0].x) + 4] = 30;
    }
    resetBounds(a);
    resetBounds(b);
    for (let t = 0; t < 5 * TPS; t++) {
      sumArmies(s);
      fight(s);
      applyLosses(s);
    }
    expect(a.count).toBeLessThan(330);
    expect(b.count).toBeLessThan(330);
    expect(Math.abs(a.count - b.count)).toBeLessThan(1);
  });

  it('soldiers standing on a node capture it', () => {
    const s = createState({ seed: 5, ai: [false, false] });
    const n = s.nodes[0];
    const g = s.armies.find((a) => a.side === 0 && a.garrison)!;
    g.x = n.x;
    g.y = n.y;
    buildField(s.map, n.x, n.y, g.field);
    g.layer[tileOf(s.map, n)] += 50;
    resetBounds(g);
    for (let t = 0; t < 25 * TPS; t++) step(s);
    expect(n.owner).toBe(0);
  });
});
