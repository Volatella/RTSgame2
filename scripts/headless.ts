// Runs the simulation without a browser.
//   npm run headless                 AI v AI match (up to 40 min), a line per minute
//   npm run headless -- --minutes 10 --seed 7
//   npm run headless -- --map highlands    one landscape (see mapKinds in game.json)
//   npm run headless -- --determinism
//   npm run headless -- --bench --soldiers 50000   two huge armies collide
import { addArmy, cfg, createState, hashState, resetBounds, step, TPS, UNREACHABLE } from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, def: number) => {
  const k = args.indexOf(`--${name}`);
  return k >= 0 ? Number(args[k + 1]) : def;
};
const seed = opt('seed', 12345);
const mapKind = args.includes('--map') ? args[args.indexOf('--map') + 1] : null;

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
  const s = createState({ seed, ai: [false, false, false] });
  const size = s.map.size;
  const mid = (s.map.size - 1) / 2;
  for (const side of [0, 1, 2] as const) {
    const b = s.map.bases[side];
    const a = addArmy(s, side, mid, mid);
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
  console.log(`bench: three armies of ${per} meet in the middle, ${ticks / TPS} s: alive ${alive.join(' / ')}, lost ${lost.join(' / ')}; ${(total / ticks).toFixed(2)} ms/tick average, worst ${worst.toFixed(1)} ms`);
  process.exit(0);
}

const minutes = opt('minutes', 40);
const s = createState({ seed, mapKind });
console.log(`seed ${seed}, landscape ${s.map.kindName}`);
let worst = 0;
let total = 0;
const log: string[] = [];
const nodes = (side: number) => s.regions.reduce((p, r) => p + r.held[side], 0).toFixed(1);
for (let t = 1; t <= minutes * 60 * TPS && !s.outcome; t++) {
  const t0 = performance.now();
  step(s);
  const dt = performance.now() - t0;
  for (const e of s.events) if ((e.side === 0 || /take up arms|has built|siege/.test(e.text)) && /siege|breach|starv|relief|raid|blight|arms|has built|rebel|court|taken|took|fallen|andit|desert|utlaw|alliance|allied|hamlet|abandoned|risen|kingdom/.test(e.text)) log.push(`${(t / 600).toFixed(1)} min: ${e.text}`);
  total += dt;
  worst = Math.max(worst, dt);
  if (t % (60 * TPS) === 0) {
    const sd = [0, 1, 2] as const;
    const each = (f: (side: 0 | 1 | 2) => string) => sd.map(f).join(' / ');
    const built = (side: number, k: string) => s.structures.filter((q) => q.side === side && q.kind === k && !q.rebel).length;
    const pact = s.alliance ? `ally ${s.alliance.allies.join('+')} v ${s.alliance.against}` : 'all at war';
    console.log(
      `min ${String(t / 600).padStart(2)}: alive ${each((x) => (s.sides[x].fallen ? 'fallen' : s.sides[x].alive.toFixed(0)))} | land ${each((x) => String(s.sides[x].land))} | provinces ${each((x) => nodes(x))} of ${s.regions.length} | lost ${each((x) => s.sides[x].lost.toFixed(0))} | towns ${each((x) => String(built(x, 'town')))} forts ${each((x) => String(built(x, 'fort')))} towers ${each((x) => String(built(x, 'tower')))} | people ${each((x) => s.sides[x].people.toFixed(0))} | ${pact} | wild ${s.wilds.map((w) => w.count.toFixed(0) + w.kind[0]).join(',') || '-'} | ruins ${s.ruins.length} | blight ${s.blight.reduce((p, v) => p + v, 0).toFixed(0)} max ${s.blight.reduce((p, v) => Math.max(p, v), 0).toFixed(2)} | ${(total / t).toFixed(2)} ms/tick`,
    );
  }
}
for (const e of log.slice(-40)) console.log('  ' + e);
console.log(s.outcome ? `kingdom ${s.outcome.winner} is the last standing at ${(s.outcome.tick / 600).toFixed(1)} min` : 'no winner');
console.log(`average ${(total / s.tick).toFixed(2)} ms/tick, worst ${worst.toFixed(1)} ms (budget ${(1000 / TPS).toFixed(0)} ms)`);
