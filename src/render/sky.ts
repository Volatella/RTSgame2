// The living sky: day and night, town lights after dark, drifting cloud
// shadows, rain and snow by season. View only: it reads the sim's clock
// (so it stops when the game is paused) and never touches the state.

import { cfg, T, TPS } from '../sim/config';
import { SIDES, type SimState } from '../sim/state';
import { daylight, fog, hash01, weather } from '../sim/weather';

const sky = () => cfg.sky;

const hash = hash01;

export { daylight, weather };

export class Sky {
  private clouds: HTMLCanvasElement;
  private enabled = true;
  /** Campfires (x, y in tiles, strength 0..1), and the tick they were found at. */
  private camps: number[] = [];
  private campsAt = -1e9;

  constructor() {
    // One tile of soft cloud shadow, seamless when repeated.
    const n = 256;
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const g = c.getContext('2d')!;
    for (let i = 0; i < 46; i++) {
      const cx = hash(i * 3 + 1) * n;
      const cy = hash(i * 3 + 2) * n;
      const r = (0.06 + 0.12 * hash(i * 3 + 3)) * n;
      for (const dx of [-n, 0, n])
        for (const dy of [-n, 0, n]) {
          const gr = g.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r);
          gr.addColorStop(0, 'rgba(0,0,0,0.5)');
          gr.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = gr;
          g.fillRect(cx + dx - r, cy + dy - r, r * 2, r * 2);
        }
    }
    this.clouds = c;
  }

  get on(): boolean {
    return this.enabled;
  }
  set on(v: boolean) {
    this.enabled = v;
  }

  /** Cloud shadows over the land, in map coordinates (the transform is set to map tiles). */
  drawClouds(ctx: CanvasRenderingContext2D, s: SimState, x0: number, y0: number, x1: number, y1: number): void {
    if (!this.enabled) return;
    const k = sky();
    const wx = weather(s.tick);
    const alpha = k.cloudAlpha * (1 + 1.5 * Math.max(wx.rain, wx.snow));
    const scale = k.cloudTiles;
    const secs = s.tick / TPS;
    const offX = (secs * k.cloudDrift[0]) % scale;
    const offY = (secs * k.cloudDrift[1]) % scale;
    ctx.globalAlpha = Math.min(1, alpha);
    const sx0 = Math.floor((x0 - offX) / scale) - 1;
    const sy0 = Math.floor((y0 - offY) / scale) - 1;
    for (let ty = sy0; ty * scale + offY <= y1; ty++)
      for (let tx = sx0; tx * scale + offX <= x1; tx++) ctx.drawImage(this.clouds, tx * scale + offX, ty * scale + offY, scale, scale);
    ctx.globalAlpha = 1;
  }

  /**
   * Night, dusk and lamplight over the world, then rain or snow on the
   * screen. The transform is set to screen pixels. ox, oy, z map tiles to the screen.
   */
  drawOver(ctx: CanvasRenderingContext2D, s: SimState, ox: number, oy: number, z: number, w: number, h: number, time: number): void {
    if (!this.enabled) return;
    const k = sky();
    const { dark, dusk } = daylight(s.tick);
    const wx = weather(s.tick);
    const gloom = Math.max(wx.rain, wx.snow) * k.overcast;
    // Morning fog: a pale veil that lifts as the morning goes on.
    const mist = fog(s.tick);
    if (mist > 0.01) {
      ctx.fillStyle = `rgba(214,220,226,${(k.fogAlpha * mist).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (dusk > 0.01) {
      ctx.fillStyle = `rgba(255,130,50,${(k.duskGlow * dusk).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (dark > 0.01 || gloom > 0.01) {
      ctx.fillStyle = `rgba(8,12,34,${Math.min(0.85, k.nightDark * dark + gloom).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Lamplight: towns and capitals glow warm after dark.
    if (dark > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      const flick = (id: number) => 0.9 + 0.1 * Math.sin(time * 7 + id * 1.7);
      const glow = (x: number, y: number, r: number, a: number) => {
        const sx = ox + x * z;
        const sy = oy + y * z;
        const R = Math.max(6, r * z);
        if (sx < -R || sy < -R || sx > w + R || sy > h + R) return;
        const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
        gr.addColorStop(0, `rgba(255,190,90,${a.toFixed(3)})`);
        gr.addColorStop(0.4, `rgba(255,140,50,${(a * 0.45).toFixed(3)})`);
        gr.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(sx - R, sy - R, R * 2, R * 2);
      };
      for (const st of s.structures) {
        if (st.progress < 1 || st.kind === 'tower') continue;
        const lv = Math.max(1, Math.min(3, st.level));
        const r = st.kind === 'town' ? k.lightTiles[lv - 1] : k.lightTiles[0] * 0.7;
        glow(st.x, st.y, r, k.lightAlpha * dark * flick(st.id) * (st.rebel ? 0.5 : 1));
      }
      for (const sd of SIDES) {
        if (!s.sides[sd].founded || s.sides[sd].fallen) continue;
        const b = s.map.bases[sd];
        glow(b.x, b.y, k.lightTiles[2] * 1.3, k.lightAlpha * dark * flick(sd + 99));
      }
      // Campfires where soldiers stand: a small flickering glow and a bright spark.
      if (Math.abs(s.tick - this.campsAt) >= k.campEverySeconds * TPS) {
        this.camps = findCamps(s);
        this.campsAt = s.tick;
      }
      const cs = this.camps;
      for (let n = 0; n < cs.length; n += 3) {
        const f = 0.75 + 0.25 * Math.sin(time * 11 + n * 2.3) * Math.sin(time * 5.3 + n);
        const a = k.campAlpha * dark * cs[n + 2] * f;
        glow(cs[n], cs[n + 1], k.campTiles * (0.7 + 0.3 * cs[n + 2]), a);
        if (z >= 3) {
          const sx = ox + cs[n] * z;
          const sy = oy + cs[n + 1] * z;
          if (sx < 0 || sy < 0 || sx > w || sy > h) continue;
          ctx.fillStyle = `rgba(255,220,140,${Math.min(1, a * 1.6).toFixed(3)})`;
          const r = Math.max(1.5, z * 0.18);
          ctx.fillRect(sx - r / 2, sy - r / 2, r, r);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    // A rainbow for a little while after a downpour clears in daylight.
    if (dark < 0.2 && wx.rain < 0.05) {
      let after = 0;
      for (let k2 = 1; k2 <= k.rainbowSeconds; k2++)
        if (weather(s.tick - k2 * TPS).rain >= 0.5) {
          after = 1 - k2 / (k.rainbowSeconds + 1);
          break;
        }
      if (after > 0) {
        const cx = w * 0.62;
        const cy = h * 1.05;
        const R = Math.min(w, h * 1.6) * 0.62;
        const cols = ['255,80,80', '255,170,60', '255,235,90', '110,220,110', '90,160,255', '160,110,230'];
        ctx.lineWidth = Math.max(4, R * 0.018);
        for (let n = 0; n < cols.length; n++) {
          ctx.strokeStyle = `rgba(${cols[n]},${(k.rainbowAlpha * after * (1 - dark * 4)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, R - n * ctx.lineWidth, Math.PI, 2 * Math.PI);
          ctx.stroke();
        }
      }
    }
    // Lightning in a thunderstorm: a flash over everything and a jagged bolt.
    const bolt = lightning(s);
    if (bolt) {
      const sx = ox + bolt.x * z;
      const sy = oy + bolt.y * z;
      const seen = sx > -40 && sy > -40 && sx < w + 40 && sy < h + 40;
      const fade = (1 - bolt.age) * (1 - bolt.age);
      ctx.fillStyle = `rgba(225,232,255,${(k.flashAlpha * fade * (seen ? 1 : 0.5)).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      if (seen && bolt.age < 0.6) {
        const pts: number[] = [];
        let x = sx + (hash01(bolt.id * 13 + 1) - 0.5) * 160;
        const steps = 9;
        for (let i = 0; i <= steps; i++) {
          const y = -10 + (sy + 10) * (i / steps);
          const jig = i === steps ? 0 : (hash01(bolt.id * 13 + i + 2) - 0.5) * 50;
          x = x + (sx - x) / (steps - i + 1) + jig;
          pts.push(i === steps ? sx : x, y);
        }
        const a = 1 - bolt.age / 0.6;
        for (const [lw, al] of [[9, 0.18], [2.5, 0.95]] as const) {
          ctx.strokeStyle = `rgba(235,240,255,${(al * a).toFixed(3)})`;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
          ctx.stroke();
        }
      }
    }
    // Rain streaks or snowflakes, on the screen.
    const amount = Math.max(wx.rain, wx.snow);
    if (amount < 0.02) return;
    const n = Math.round(k.drops * amount * Math.min(2, (w * h) / (1400 * 850)));
    if (wx.rain > 0) {
      ctx.strokeStyle = `rgba(190,205,230,${(0.35 + 0.2 * amount).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const sp = 700 + 400 * hash(i * 5 + 1);
        const y = (hash(i * 5 + 2) * (h + 40) + time * sp) % (h + 40) - 20;
        const x = (hash(i * 5 + 3) * (w + 40) + time * sp * 0.18) % (w + 40) - 20;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y - 14);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(245,248,255,0.85)';
      for (let i = 0; i < n; i++) {
        const sp = 30 + 40 * hash(i * 5 + 1);
        const y = (hash(i * 5 + 2) * (h + 20) + time * sp) % (h + 20) - 10;
        const x = (hash(i * 5 + 3) * (w + 20) + Math.sin(time * 0.8 + i) * 18 + time * 10) % (w + 20) - 10;
        const r = 1 + 1.6 * hash(i * 5 + 4);
        ctx.fillRect(x, y, r, r);
      }
    }
  }
}

/**
 * The lightning strike under way at this tick, or null. In rain of at least
 * sky.stormAt, each boltEverySeconds slot of game time holds a strike with
 * odds boltChance, lasting boltSeconds, at a hashed spot on the map. Worked
 * out from the tick alone, so it is the same every time and freezes on pause.
 */
export function lightning(s: SimState): { id: number; age: number; x: number; y: number } | null {
  const k = sky();
  if (weather(s.tick).rain < k.stormAt) return null;
  const slotLen = Math.max(2, Math.round(k.boltEverySeconds * TPS));
  const len = Math.max(1, Math.round(k.boltSeconds * TPS));
  const id = Math.floor(s.tick / slotLen);
  if (hash01(id * 7 + 3) >= k.boltChance) return null;
  const start = id * slotLen + Math.floor(hash01(id * 7 + 1) * Math.max(1, slotLen - len));
  const age = (s.tick - start) / len;
  if (age < 0 || age >= 1) return null;
  const size = s.map.size;
  return { id, age, x: hash01(id * 7 + 5) * size, y: hash01(id * 7 + 6) * size };
}

/** Soldiers per side per campCell square; a fire in each square with enough of them. */
function findCamps(s: SimState): number[] {
  const k = sky();
  const out: number[] = [];
  const size = s.map.size;
  const C = Math.max(2, k.campCell);
  const n = Math.ceil(size / C);
  const town = new Uint8Array(n * n);
  for (const st of s.structures) if (st.kind === 'town' || st.kind === 'fort') town[Math.min(n - 1, Math.floor(st.y / C)) * n + Math.min(n - 1, Math.floor(st.x / C))] = 1;
  for (const sd of SIDES) {
    if (s.sides[sd].fallen) continue;
    const b = s.map.bases[sd];
    town[Math.min(n - 1, Math.floor(b.y / C)) * n + Math.min(n - 1, Math.floor(b.x / C))] = 1;
  }
  const sum = new Float32Array(n * n);
  for (const sd of SIDES) {
    const t = s.tot[sd];
    sum.fill(0);
    for (let y = 0; y < size; y++) {
      const row = y * size;
      const cr = Math.floor(y / C) * n;
      for (let x = 0; x < size; x++) {
        const v = t[row + x];
        if (v > 0) sum[cr + Math.floor(x / C)] += v;
      }
    }
    for (let c = 0; c < n * n; c++) {
      if (sum[c] < k.campMin || town[c]) continue;
      // A fixed spot in the square, so fires don't jump about.
      const cx = (c % n) * C + C * (0.25 + 0.5 * hash(c * 7 + sd));
      const cy = Math.floor(c / n) * C + C * (0.25 + 0.5 * hash(c * 11 + sd + 5));
      // Not on water: then the middle of the square, or no fire.
      const wet = (x: number, y: number) => {
        const t = s.map.terrain[Math.min(size - 1, Math.floor(y)) * size + Math.min(size - 1, Math.floor(x))];
        return t === T.WATER || t === T.RIVER || t === T.FORD || t === T.BRIDGE;
      };
      let fx = cx;
      let fy = cy;
      if (wet(fx, fy)) {
        fx = (c % n) * C + C / 2;
        fy = Math.floor(c / n) * C + C / 2;
        if (wet(fx, fy)) continue;
      }
      out.push(fx, fy, Math.min(1, 0.35 + (0.65 * sum[c]) / k.campFull));
    }
  }
  // The biggest fires first, if there are too many.
  if (out.length / 3 > k.campMax) {
    const idx = Array.from({ length: out.length / 3 }, (_, i) => i).sort((p, q) => out[q * 3 + 2] - out[p * 3 + 2]).slice(0, k.campMax);
    return idx.flatMap((i) => [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]);
  }
  return out;
}

/** For the top bar: a little sun or moon and the weather. */
export function skyIcon(tick: number): string {
  const { dark } = daylight(tick);
  const wx = weather(tick);
  const time = dark > 0.5 ? '🌙' : dark > 0.05 ? '🌆' : '☀';
  const w = wx.snow > 0.05 ? ' 🌨' : wx.rain > 0.05 ? ' 🌧' : fog(tick) > 0.1 ? ' 🌫' : '';
  return time + w;
}

