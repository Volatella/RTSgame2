// Runs the simulation without a browser.
//   npm run headless                 AI v AI match (up to 40 min), a line per minute
//   npm run headless -- --minutes 10 --seed 7
//   npm run headless -- --determinism
//   npm run headless -- --bench --soldiers 50000   two huge armies collide
import { addArmy, cfg, createState, hashState, resetBounds, step, TPS, UNREACHABLE } from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, def: number) => {
  const k = args.indexOf(`--${name}`);
  return k >= 0 ? Number(args[k + 1]) : def;
};
const seed = opt('seed', 12345);

if (args.includes('--determinism')) {
  const run = () => {
    const s = createState({ seed });
    for (let t = 0; t < 3000; t++) step(s);
    return hashState(s);
  };
  const a = run();
  const b = run();
  console.log(`determinism: 3000 ticks twice on seed ${seed}: ${a} / ${b} ${a === b ? 'PASS' : 'FAIL'}`);
  process.exit(a === b ? 0 : 1);
}

if (args.includes('--bench')) {
  // Two armies of `--soldiers` each (default 50,000) march at each other.
  const per = opt('soldiers', 50000);
  const s = createState({ seed, ai: [false, false] });
  const size = s.map.size;
  for (const side of [0, 1] as const) {
    const b = s.map.bases[side];
    const a = addArmy(s, side, s.map.bases[1 - side].x, s.map.bases[1 - side].y);
    // Spread the army over open ground round its capital.
    let tiles: number[] = [];
    for (let r = 0; tiles.length * 35 < per && r < 60; r++) {
      tiles = [];
      for (let y = Math.floor(b.y - r); y <= b.y + r; y++)
        for (let x = Math.floor(b.x - r); x <= b.x + r; x++)
          if (x >= 0 && y >= 0 && x < size && y < size && a.field[y * size + x] < UNREACHABLE) tiles.push(y * size + x);
    }
    const mix = cfg.kinds.defaultMix;
    const w = mix.reduce((p, q) => p + q, 0);
    for (let k = 0; k < mix.length; k++) for (const i of tiles) a.layers[k][i] = (per * mix[k]) / w / tiles.length;
    resetBounds(a);
  }
  let total = 0;
  let worst = 0;
  const ticks = opt('ticks', 2400);
  for (let t = 0; t < ticks; t++) {
    const t0 = performance.now();
    step(s);
    const dt = performance.now() - t0;
    total += dt;
    worst = Math.max(worst, dt);
  }
  const alive = s.sides.map((x) => Math.round(x.alive));
  const lost = s.sides.map((x) => Math.round(x.lost));
  console.log(`bench: ${per} v ${per} soldiers, ${ticks / TPS} s: alive ${alive[0]} v ${alive[1]}, lost ${lost[0]} v ${lost[1]}; ${(total / ticks).toFixed(2)} ms/tick average, worst ${worst.toFixed(1)} ms`);
  process.exit(0);
}

const minutes = opt('minutes', 40);
const s = createState({ seed });
let worst = 0;
let total = 0;
const log: string[] = [];
const nodes = (side: number) => s.regions.reduce((p, r) => p + r.held[side], 0).toFixed(1);
for (let t = 1; t <= minutes * 60 * TPS && !s.outcome; t++) {
  const t0 = performance.now();
  step(s);
  const dt = performance.now() - t0;
  for (const e of s.events) if (e.side === 0 && /rebel|court|taken|took|fallen|andit|desert|utlaw|behind the front/.test(e.text)) log.push(`${(t / 600).toFixed(1)} min: ${e.text}`);
  total += dt;
  worst = Math.max(worst, dt);
  if (t % (60 * TPS) === 0) {
    const [a, b] = s.sides;
    let front = 0;
    for (let i = 0; i < s.tot[0].length; i++) if (s.tot[0][i] > 0.5 && s.tot[1][i] === 0) {
      // count side-0 tiles touching side 1
      const x = i % s.map.size, y = (i - x) / s.map.size;
      let touch = false;
      for (let dy = -1; dy <= 1 && !touch; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * s.map.size + x + dx;
        if (j >= 0 && j < s.tot[1].length && s.tot[1][j] > 0.5) { touch = true; break; }
      }
      if (touch) front++;
    }
    const kinds = (side: number) => [0, 1, 2, 3, 4].map((k) => s.armies.filter((a) => a.side === side).reduce((p, a) => p + a.counts[k], 0).toFixed(0)).join('/');
    const built = (sd: 0 | 1, k: string) => s.structures.filter((t) => t.side === sd && t.kind === k).map((t) => (t.progress >= 1 ? String(t.level) : 's')).join('') || '-';
    const rout = (sd: 0 | 1) => { let r = 0; for (let k = 0; k < s.tot[sd].length; k++) if (s.broken[sd][k]) r += s.tot[sd][k]; return r.toFixed(0); };
    console.log(
      `min ${String(t / 600).padStart(2)}: alive ${a.alive.toFixed(0).padStart(6)} v ${b.alive.toFixed(0).padStart(6)} | regions ${nodes(0)} v ${nodes(1)} of ${s.regions.length} | rate ${s.sides[0].rate.toFixed(0)} v ${s.sides[1].rate.toFixed(0)} | capital ${a.capitalHp.toFixed(0)} v ${b.capitalHp.toFixed(0)} | lost ${a.lost.toFixed(0)} v ${b.lost.toFixed(0)} | front tiles ${front} | routing ${rout(0)} v ${rout(1)} | forts ${built(0,'fort')} v ${built(1,'fort')} towns ${built(0,'town')} v ${built(1,'town')} | towers ${built(0,'tower').length} v ${built(1,'tower').length} | bands ${s.armies.filter((a) => a.side === 0).length} v ${s.armies.filter((a) => a.side === 1).length} | people ${s.sides[0].people.toFixed(0)} v ${s.sides[1].people.toFixed(0)} | workers ${s.sides[0].workers.toFixed(0)} v ${s.sides[1].workers.toFixed(0)} | wounded ${s.sides[0].wounded.toFixed(0)} v ${s.sides[1].wounded.toFixed(0)} healed ${s.sides[0].healed.toFixed(0)} v ${s.sides[1].healed.toFixed(0)} | wild ${s.wilds.map((w) => w.count.toFixed(0) + (w.from >= 0 ? "d" : "o")).join(",") || "-"} | rebels ${s.structures.filter((t) => t.rebel).length} named ${s.structures.filter((t) => t.name).length} | roads ${s.road.reduce((p, v) => p + (v > 0 ? 1 : 0), 0)} | types ${kinds(0)} v ${kinds(1)} | ${(total / t).toFixed(2)} ms/tick`,
    );
  }
}
for (const e of log.slice(-12)) console.log('  ' + e);
console.log(s.outcome ? `side ${s.outcome.winner} won at ${(s.outcome.tick / 600).toFixed(1)} min` : 'no winner');
console.log(`average ${(total / s.tick).toFixed(2)} ms/tick, worst ${worst.toFixed(1)} ms (budget ${(1000 / TPS).toFixed(0)} ms)`);
