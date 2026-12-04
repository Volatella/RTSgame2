// Stand-in AI. Every few seconds it keeps a few field armies, sends the
// biggest one home when the capital is threatened, sends the rest at the
// nearest nodes it does not hold (when strong enough to win there), and
// marches on the enemy capital once it is clearly ahead.
// It gives orders through the same commands as the player.

import { applyCommand } from './armies';
import { cfg } from './config';
import type { Army, Side, SimState } from './state';

const DEFEND = -2;
const CAPITAL = -3;

function enemyAround(s: SimState, side: Side, cx: number, cy: number, r: number): { n: number; x: number; y: number } {
  const size = s.map.size;
  const enemy = s.tot[1 - side];
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(size - 1, Math.floor(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.floor(cx + r)); x++) {
      const v = enemy[y * size + x];
      if (v <= 0) continue;
      n += v;
      sx += v * (x + 0.5);
      sy += v * (y + 0.5);
    }
  return n > 0 ? { n, x: sx / n, y: sy / n } : { n: 0, x: cx, y: cy };
}

function send(s: SimState, a: Army, x: number, y: number): void {
  if (Math.hypot(a.x - x, a.y - y) < 1.5) return;
  applyCommand(s, { type: 'move', side: a.side, army: a.id, x, y, mode: 'attack' });
}

export function runAi(s: SimState): void {
  const c = cfg.ai;
  if (s.outcome) return;
  for (const side of [0, 1] as const) {
    const st = s.sides[side];
    // The two sides think on different ticks, to spread the work.
    if (!st.ai || (s.tick + side * (c.thinkEveryTicks >> 1)) % c.thinkEveryTicks !== 0) continue;
    const foe = (1 - side) as Side;
    const home = s.map.bases[side];
    const enemyHome = s.map.bases[foe];

    let field = s.armies.filter((a) => a.side === side && !a.garrison);
    for (let k = field.length; k < c.armies; k++) applyCommand(s, { type: 'flag', side, x: home.x, y: home.y });
    field = s.armies.filter((a) => a.side === side && !a.garrison);
    const task = st.aiTask;
    for (const id of Object.keys(task)) if (!field.some((a) => a.id === Number(id))) delete task[Number(id)];

    const free = [...field].sort((a, b) => b.count - a.count || a.id - b.id);
    const take = (a: Army) => free.splice(free.indexOf(a), 1);

    // Defend the capital.
    const threat = enemyAround(s, side, home.x, home.y, c.threatRadius);
    if (threat.n >= c.threatSoldiers && free.length > 0) {
      const a = free[0];
      take(a);
      task[a.id] = DEFEND;
      send(s, a, threat.x, threat.y);
    }

    // March on the enemy capital when clearly ahead.
    const held = s.nodes.filter((n) => n.owner === side).length;
    const ahead = held >= c.pushCapitalNodeShare * s.nodes.length || st.alive > c.pushCapitalStrength * s.sides[foe].alive;
    if (ahead && free.length > 0) {
      const a = free[0];
      take(a);
      task[a.id] = CAPITAL;
      send(s, a, enemyHome.x, enemyHome.y);
    }

    // Nodes: each remaining army takes the nearest node not held, if strong enough.
    const claimed = new Set<number>();
    for (const a of [...free].sort((p, q) => p.id - q.id)) {
      const wanted = s.nodes
        .map((n, k) => ({ n, k }))
        .filter(({ n, k }) => n.owner !== side && !claimed.has(k))
        .sort((p, q) => {
          const dp = Math.hypot(p.n.x - home.x, p.n.y - home.y) * 0.6 + Math.hypot(p.n.x - a.x, p.n.y - a.y);
          const dq = Math.hypot(q.n.x - home.x, q.n.y - home.y) * 0.6 + Math.hypot(q.n.x - a.x, q.n.y - a.y);
          return dp - dq || p.k - q.k;
        });
      if (wanted.length === 0) {
        task[a.id] = CAPITAL;
        send(s, a, enemyHome.x, enemyHome.y);
        continue;
      }
      const { n, k } = wanted[0];
      claimed.add(k);
      const there = enemyAround(s, side, n.x, n.y, c.nearRadius).n;
      const need = Math.max(c.minAttack, c.attackOdds * there);
      if (a.count >= need || task[a.id] === k) {
        task[a.id] = k;
        send(s, a, n.x, n.y);
      }
    }

    // Recruits go first to the weakest field army.
    let weakest: Army | null = null;
    for (const a of field) if (!weakest || a.count < weakest.count) weakest = a;
    for (const a of field) {
      const level = a === weakest ? 2 : 1;
      if (a.share !== level) applyCommand(s, { type: 'share', side, army: a.id, level });
    }
  }
}
