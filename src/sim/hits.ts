// Tiles where each side took damage this tick, so the loss pass and the
// next tick's reset touch only those tiles instead of the whole map.

let mark: Uint8Array[] = [];
let list: Int32Array[] = [];
/** Number of tiles hit per side this tick. */
export const hitCount = [0, 0, 0];

export function hitList(side: number): Int32Array {
  return list[side];
}

export function resetHits(N: number): void {
  if (mark.length !== 3 || mark[0].length !== N) {
    mark = [0, 1, 2].map(() => new Uint8Array(N));
    list = [0, 1, 2].map(() => new Int32Array(N));
    hitCount[0] = hitCount[1] = hitCount[2] = 0;
    return;
  }
  for (let e = 0; e < 3; e++) {
    const m = mark[e];
    const l = list[e];
    for (let q = 0; q < hitCount[e]; q++) m[l[q]] = 0;
    hitCount[e] = 0;
  }
}

/** Note that `side` took damage on tile j this tick. */
export function hit(side: number, j: number): void {
  const m = mark[side];
  if (m[j]) return;
  m[j] = 1;
  list[side][hitCount[side]++] = j;
}
