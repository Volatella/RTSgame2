// Town militias: when hostiles come near a town, its people take up arms.
// A militia is a number per town (density, not soldiers): it stands on the
// town, hits every hostile within reach and takes hits back, and goes home
// to its fields once the danger has passed.

import { cfg, DT, K, KINDS, TPS } from './config';
import { SIDES, type SimState, type Structure } from './state';
import { kindCfg } from './wild';
import { hit } from './hits';

const KIND_DPS = Float64Array.from(KINDS.map((k) => k.dps));

function guards(st: Structure): boolean {
  return st.kind === 'town' && st.progress >= 1 && !st.rebel && st.side >= 0;
}

/** Hostile fighters (soldiers at war with the town's side, and the wild) within reach. */
function hostilesNear(s: SimState, st: Structure): number {
  const size = s.map.size;
  const R = cfg.militia.reach;
  const foe = s.foe[st.side as 0 | 1 | 2];
  const wild = s.wildTot;
  const hasWild = wild.length === size * size && s.wilds.length > 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(st.y - R)); y <= Math.min(size - 1, Math.floor(st.y + R)); y++)
    for (let x = Math.max(0, Math.floor(st.x - R)); x <= Math.min(size - 1, Math.floor(st.x + R)); x++) {
      const i = y * size + x;
      n += foe[i];
      if (hasWild) n += wild[i];
    }
  return n;
}

/** Once a second: raise militia in threatened towns, send it home elsewhere. */
export function updateMilitia(s: SimState): void {
  if (s.tick % TPS !== 0) return;
  const c = cfg.militia;
  for (const st of s.structures) {
    if (!guards(st)) {
      if (st.militia) st.militia = 0;
      continue;
    }
    st.militia ??= 0;
    const h = hostilesNear(s, st);
    st.threat = h;
    if (h > c.threatFrom) {
      const want = Math.min(st.people * c.maxShare, c.max, h * c.perHostile);
      if (st.militia < 1 && want >= 1 && s.tick - (st.alarm ?? -1e9) > cfg.militia.alarmSeconds * TPS) {
        st.alarm = s.tick;
        s.events.push({ side: st.side as 0 | 1 | 2, text: `The people of ${st.name || 'a town'} take up arms against raiders.`, x: st.x, y: st.y });
      }
      if (st.militia < want) {
        const n = Math.min(want - st.militia, st.people * c.raisePerSecond);
        st.militia += n;
        st.people -= n;
      }
    } else if (st.militia > 0) {
      const n = Math.min(st.militia, Math.max(1, st.militia * c.disbandPerSecond));
      st.militia -= n;
      st.people += n;
    }
  }
}

/** Militia and hostiles within reach of a town hit each other (called from fight). */
export function militiaFight(s: SimState, dmg: Float32Array[][]): void {
  const c = cfg.militia;
  const size = s.map.size;
  const R = c.reach;
  const wild = s.wildTot;
  const hasWild = wild.length === size * size && s.wilds.length > 0;
  for (const st of s.structures) {
    if (!st.militia || st.militia <= 0 || !guards(st)) continue;
    const side = st.side as 0 | 1 | 2;
    const foe = s.foe[side];
    const x0 = Math.max(0, Math.floor(st.x - R));
    const x1 = Math.min(size - 1, Math.floor(st.x + R));
    const y0 = Math.max(0, Math.floor(st.y - R));
    const y1 = Math.min(size - 1, Math.floor(st.y + R));
    let n = 0;
    let incoming = 0;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * size + x;
        n += foe[i];
        if (hasWild) n += wild[i];
      }
    if (n <= 0) continue;
    // Militia hits, shared over every hostile in reach.
    const per = (st.militia * c.dps * DT) / n;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const j = y * size + x;
        if (foe[j] <= 0) continue;
        for (const e of SIDES) {
          if (!s.war[side][e] || s.tot[e][j] <= 0) continue;
          const tk = s.totK[e];
          hit(e, j);
          for (let k = 0; k < K; k++) {
            const b = tk[k][j];
            if (b > 0) {
              dmg[e][k][j] += per * b;
              incoming += b * KIND_DPS[k];
            }
          }
        }
      }
    if (hasWild)
      for (const w of s.wilds) {
        if (w.x0 > w.x1 || w.x1 < x0 || w.x0 > x1 || w.y1 < y0 || w.y0 > y1) continue;
        const wc = kindCfg(w.kind, w.breed);
        for (let y = Math.max(y0, w.y0); y <= Math.min(y1, w.y1); y++)
          for (let x = Math.max(x0, w.x0); x <= Math.min(x1, w.x1); x++) {
            const j = y * size + x;
            const v = w.layer[j];
            if (v <= 0) continue;
            incoming += v * wc.dps;
            w.layer[j] = Math.max(0, v - (per * v) / wc.hp);
          }
      }
    // Hits back: hostiles in reach spread what they deal over the militia
    // and the soldiers already there; militia fight from behind their walls.
    const share = st.militia / (st.militia + s.tot[side][Math.floor(st.y) * size + Math.floor(st.x)] + 1);
    const killed = Math.min(st.militia, (incoming * c.exposure * share * DT) / c.hp);
    st.militia -= killed;
    s.sides[side].lost += killed;
  }
}
