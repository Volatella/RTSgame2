// Small grid helpers shared by several systems.

let tmp = new Float32Array(0);

/** Sum of `src` over the (2r+1) x (2r+1) square round every tile (clipped at the edges). */
export function boxSum(src: Float32Array, out: Float32Array, size: number, r: number): void {
  if (tmp.length !== src.length) tmp = new Float32Array(src.length);
  for (let y = 0; y < size; y++) {
    let acc = 0;
    const row = y * size;
    for (let x = -r; x < size; x++) {
      const xin = x + r;
      if (xin < size) acc += src[row + xin];
      const xout = x - r - 1;
      if (xout >= 0) acc -= src[row + xout];
      if (x >= 0) tmp[row + x] = acc;
    }
  }
  for (let x = 0; x < size; x++) {
    let acc = 0;
    for (let y = -r; y < size; y++) {
      const yin = y + r;
      if (yin < size) acc += tmp[yin * size + x];
      const yout = y - r - 1;
      if (yout >= 0) acc -= tmp[yout * size + x];
      if (y >= 0) out[y * size + x] = acc;
    }
  }
}
