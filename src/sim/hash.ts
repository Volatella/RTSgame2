// FNV-1a hash over the simulation state. Two runs with the same hash are
// identical bit for bit. Add every new piece of state here.

import type { Siege, SimState } from './state';

const PRIME = 0x01000193;

function mixByte(h: number, b: number): number {
  return Math.imul(h ^ b, PRIME) >>> 0;
}
function mixU32(h: number, v: number): number {
  h = mixByte(h, v & 0xff);
  h = mixByte(h, (v >>> 8) & 0xff);
  h = mixByte(h, (v >>> 16) & 0xff);
  return mixByte(h, (v >>> 24) & 0xff);
}
const f64 = new Float64Array(1);
const f64u = new Uint32Array(f64.buffer);
function mixF64(h: number, v: number): number {
  f64[0] = v;
  return mixU32(mixU32(h, f64u[0]), f64u[1]);
}
function mixBytes(h: number, view: ArrayBufferView): number {
  const u = new Uint32Array(view.buffer, view.byteOffset, view.byteLength >> 2);
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], PRIME) >>> 0;
  return h;
}

function mixSiege(h: number, g: Siege | null | undefined): number {
  if (!g) return mixU32(h, 0);
  for (const v of [g.by, g.time, g.engines, g.food, g.besiegers, g.defenders, g.cut ? 1 : 0, g.breached ? 1 : 0, g.starving ? 1 : 0, g.relief ? 1 : 0]) h = mixF64(h, v);
  return h;
}

export function hashState(s: SimState): string {
  let h = 0x811c9dc5;
  h = mixU32(mixU32(mixU32(h, s.seed >>> 0), s.tick), s.rng.s);
  h = mixBytes(h, s.map.terrain);
  for (const C of s.claim) h = mixBytes(h, C);
  h = mixU32(h, s.armies.length);
  for (const a of s.armies) {
    h = mixU32(mixU32(mixU32(mixU32(h, a.id), a.side), a.share), a.mode === 'move' ? 1 : 0);
    h = mixF64(mixF64(h, a.x), a.y);
    for (const L of a.layers) h = mixBytes(h, L);
    for (const v of a.mix) h = mixU32(h, v);
    h = mixF64(mixF64(h, a.raid ?? -1), (a.raidAt ?? -1) + (a.raidHome ? 0.5 : 0));
    h = mixF64(mixF64(h, a.captives ?? 0), a.raidTries ?? 0);
  }
  for (const st of s.sides) {
    h = mixU32(h, st.ai ? 1 : 0);
    for (const v of [st.capitalHp, st.spawned, st.lost, st.courtPeople, st.founded ? 1 : 0, st.fallen ? 1 : 0, st.raidBand, st.raidSince, st.raidArrived, st.woundedVets ?? 0, st.guardAt?.x ?? -1, st.guardAt?.y ?? -1]) h = mixF64(h, v);
    h = mixSiege(h, st.capSiege);
    if (st.ruler) h = mixU32(mixU32(h, st.ruler.reign), st.ruler.dies);
  }
  for (const r of s.regions) for (const v of r.held) h = mixF64(h, v);
  h = mixBytes(h, s.owner);
  for (const row of s.war) for (const w of row) h = mixU32(h, w ? 1 : 0);
  if (s.alliance) h = mixU32(mixU32(mixU32(mixU32(h, s.alliance.allies[0]), s.alliance.allies[1]), s.alliance.against), s.alliance.since);
  for (const L of [...s.entrench, ...s.contact, ...s.morale, ...s.broken, ...s.wounded, s.blight]) h = mixBytes(h, L);
  h = mixU32(h, s.nextId);
  for (const R of s.refugees ?? []) h = mixBytes(h, R);
  for (const d of s.depots ?? []) h = mixU32(mixU32(mixU32(mixU32(h, d.x), d.y), d.side), d.built);
  for (const t of s.structures) {
    h = mixU32(mixU32(mixU32(mixU32(h, t.id), t.side), t.kind === 'fort' ? 1 : t.kind === 'town' ? 2 : 3), t.level);
    for (const v of [t.x, t.y, t.progress, t.hp, t.work, t.people, t.rebel ? 1 : 0, t.bandits ? 1 : 0, t.age, t.name.length, t.idle ?? 0, t.militia ?? 0, t.built ?? 0, t.craft ?? 0]) h = mixF64(h, v);
    h = mixSiege(h, t.siege);
  }
  h = mixBytes(mixBytes(mixBytes(h, s.traffic), s.road), s.farm);
  h = mixU32(h, s.rebellion ? 1 : 0);
  for (const st of s.sides) if ((st.strength ?? 1) !== 1) h = mixF64(h, st.strength!);
  for (const b of s.map.bases) h = mixF64(mixF64(h, b.x), b.y);
  for (const st of s.sides) for (const g of st.goals) h = mixF64(mixF64(mixU32(mixU32(h, g.id), g.kind === 'attack' ? 1 : 2), g.x), g.y);
  for (const a of s.armies) h = mixU32(mixU32(mixU32(mixU32(mixU32(mixU32(h, a.manual ? 1 : 0), a.manualTicks), a.holdTicks), a.paving ? 1 : 0), a.workA + 1), a.workB + 1 + (a.civilian ? 1 << 30 : 0) + (a.warden ? 1 << 29 : 0));
  for (const sd of s.sides) for (const v of sd.frontHeat) h = mixF64(h, v);
  for (const r of s.ruins) for (const v of [r.x, r.y, r.level, r.age, r.abandoned ? 1 : 0]) h = mixF64(h, v);
  for (const w of s.wilds) {
    h = mixU32(h, w.id);
    h = mixBytes(h, w.layer);
    for (const v of [w.x, w.y, w.homeX, w.homeY, w.from, w.raid, w.breed]) h = mixF64(h, v);
  }
  for (const c of s.champions) for (const v of [c.id, c.side, c.x, c.y, c.battles]) h = mixF64(h, v);
  if (s.outcome) h = mixU32(mixU32(h, s.outcome.winner), s.outcome.tick);
  return h.toString(16).padStart(8, '0');
}
