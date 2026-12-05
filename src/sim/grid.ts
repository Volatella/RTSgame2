// Small grid helpers shared by several systems.

let tmp = new Float32Array(0);
let col = new Float64Array(0);

/** Sum of `src` over the (2r+1) x (2r+1) square round every tile (clipped at the edges). */
export function boxSum(src: Float32Array, out: Float32Array, size: number, r: number, bounds?: ArrayLike<number>): void {
  if (tmp.length !== src.length) tmp = new Float32Array(src.length);
  // Only the rectangle holding anything (grown by r) can be non-zero. A caller
  // that knows a rectangle holding everything non-zero ([x0, y0, x1, y1]) can
  // pass it and skip the scan; the sums come out the same.
  let y0 = size;
  let y1 = -1;
  let x0 = size;
  let x1 = -1;
  if (bounds && bounds[0] <= bounds[2]) {
    x0 = bounds[0];
    y0 = bounds[1];
    x1 = bounds[2];
    y1 = bounds[3];
  }
  for (let y = 0; y < size && !bounds; y++) {
    const row = y * size;
    let first = -1;
    let last = -1;
    for (let x = 0; x < size; x++)
      if (src[row + x] !== 0) {
        if (first < 0) first = x;
        last = x;
      }
    if (first < 0) continue;
    if (y < y0) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  out.fill(0);
  if (y1 < 0) return;
  const ya = Math.max(0, y0 - r);
  const yb = Math.min(size - 1, y1 + r);
  const xa = Math.max(0, x0 - r);
  const xb = Math.min(size - 1, x1 + r);
  // Horizontal pass over the rows that hold anything.
  for (let y = y0; y <= y1; y++) {
    let acc = 0;
    const row = y * size;
    for (let x = xa - r; x <= xb; x++) {
      const xin = x + r;
      if (xin < size && xin >= 0) acc += src[row + xin];
      const xout = x - r - 1;
      if (xout >= 0) acc -= src[row + xout];
      if (x >= xa) tmp[row + x] = acc;
    }
  }
  // Vertical pass row by row (memory in order): a running sum per column.
  if (col.length !== size) col = new Float64Array(size);
  col.fill(0);
  for (let y = ya - r; y <= yb; y++) {
    const yin = y + r;
    if (yin >= y0 && yin <= y1) {
      const o = yin * size;
      for (let x = xa; x <= xb; x++) col[x] += tmp[o + x];
    }
    const yout = y - r - 1;
    if (yout >= y0 && yout <= y1) {
      const o = yout * size;
      for (let x = xa; x <= xb; x++) col[x] -= tmp[o + x];
    }
    if (y >= ya) {
      const o = y * size;
      for (let x = xa; x <= xb; x++) out[o + x] = col[x];
    }
  }
}
