// Seeded random number generator (mulberry32).
// Its whole state is one 32-bit integer, so it is trivial to save and hash,
// and it only uses integer maths, so every machine gets the same sequence.

export interface RngState {
  s: number;
}

/** Mix an arbitrary seed into a well-spread 32-bit starting state. */
export function seedRng(seed: number): RngState {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return { s: h };
}

/** Next unsigned 32-bit integer. */
export function nextU32(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Float in [0, 1). */
export function nextFloat(r: RngState): number {
  return nextU32(r) / 4294967296;
}

/** Integer in [0, n). */
export function nextInt(r: RngState, n: number): number {
  return Math.floor(nextFloat(r) * n);
}

/** Float in [min, max). */
export function nextRange(r: RngState, min: number, max: number): number {
  return min + nextFloat(r) * (max - min);
}
