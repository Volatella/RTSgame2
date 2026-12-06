// The weather: rain and snow by season, a pure function of the clock (so it
// needs no state and no random draws). The sky draws it; the sim lets it
// slow marching and dull arrows and catapults, the same for every kingdom.

import { cfg, seasonAt, TPS } from './config';
import { SIDES, type SimState } from './state';
import { chronicle } from './chronicle';

/** A small, fixed hash of an integer to 0..1. */
export function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 0 at full day, 1 at deepest night; and how much dusk or dawn glow there is (0..1). */
export function daylight(tick: number): { dark: number; dusk: number } {
  const k = cfg.sky;
  const p = (tick / TPS / k.daySeconds + k.startHour) % 1;
  const light = 0.5 + 0.5 * Math.cos(p * Math.PI * 2);
  const dark = Math.max(0, Math.min(1, (k.nightStarts - light) / k.nightStarts));
  const dusk = Math.max(0, 1 - Math.abs(light - k.nightStarts) / k.duskWidth);
  return { dark: dark * dark * (3 - 2 * dark), dusk };
}

/** Rain or snow now: 0 dry, up to 1 a downpour. The weather changes every few tens of seconds. */
export function weather(tick: number): { rain: number; snow: number } {
  const k = cfg.sky;
  const secs = tick / TPS;
  const win = Math.floor(secs / k.weatherSeconds);
  const into = (secs % k.weatherSeconds) / k.weatherSeconds;
  const season = seasonAt(tick);
  // Fades in and out over the window.
  const shape = Math.sin(into * Math.PI);
  const roll = hash01(win * 7 + 3);
  const strength = (0.5 + 0.5 * hash01(win * 13 + 1)) * Math.min(1, shape * 2.2);
  const wet = roll < k.wetChance[season];
  if (!wet) return { rain: 0, snow: 0 };
  return season === 3 ? { rain: 0, snow: strength } : { rain: strength, snow: 0 };
}

/**
 * Morning fog: 0 none, up to 1 thick. On some days (weather.fogChance) a fog
 * lies over the land from before dawn into the morning (between fogFrom and
 * fogTo of the day, where 0 is noon and 0.5 midnight; see sky.daySeconds).
 */
export function fog(tick: number): number {
  const k = cfg.sky;
  const w = cfg.weather;
  const t = tick / TPS / k.daySeconds + k.startHour;
  const p = t - Math.floor(t);
  if (p < w.fogFrom || p > w.fogTo) return 0;
  // Days start at noon: a morning belongs to the day that began the noon before.
  if (hash01(Math.floor(t) * 31 + 17) >= w.fogChance) return 0;
  return Math.sin(((p - w.fogFrom) / (w.fogTo - w.fogFrom)) * Math.PI) * (0.6 + 0.4 * hash01(Math.floor(t) * 29 + 3));
}

/** How the weather now scales marching speed, missile damage and missile range (1 in fair weather). */
export function weatherEffect(tick: number): { move: number; ranged: number; range: number } {
  const w = cfg.weather;
  const { rain, snow } = weather(tick);
  return {
    // Armies march slower in the dark (they make camp).
    move: (1 - (1 - w.rainMove) * rain - (1 - w.snowMove) * snow) * (1 - (1 - w.nightMove) * daylight(tick).dark),
    ranged: 1 - (1 - w.rainRanged) * rain - (1 - w.snowRanged) * snow,
    range: 1 - (1 - w.fogRange) * fog(tick),
  };
}

/** Once a second: news when a downpour or a snowstorm sets in. */
export function updateWeatherNews(s: SimState): void {
  if (s.tick % TPS !== 0 || s.tick < TPS) return;
  const at = cfg.weather.newsAt;
  const now = weather(s.tick);
  const was = weather(s.tick - TPS);
  const x = s.map.size / 2;
  // The first flood of each year goes into the chronicle.
  const fa = cfg.weather.floodAt;
  if (now.rain >= fa && was.rain < fa) {
    const year = (t: number) => Math.floor(t / TPS / (cfg.kingdom.secondsPerSeason * 4));
    const y = year(s.tick);
    if (!s.chronicle.entries.some((e) => e.kind === 'weather' && year(e.tick) === y))
      chronicle(s, 'weather', 'Floods: heavy rains swell the rivers over their banks, and for a while only the bridges cross them easily.', x, x);
  }
  if (now.rain >= at && was.rain < at)
    for (const side of SIDES) s.events.push({ side, text: 'Heavy rain sweeps the land: bowstrings slacken, the roads turn to mud and the rivers flood (only bridges cross them easily).', x, y: x });
  const fa2 = cfg.weather.fogNewsAt;
  if (fog(s.tick) >= fa2 && fog(s.tick - TPS) < fa2)
    for (const side of SIDES) s.events.push({ side, text: 'A thick morning fog lies over the land: archers and catapults cannot see far.', x, y: x });
  if (now.snow >= at && was.snow < at)
    for (const side of SIDES) s.events.push({ side, text: 'A snowstorm blows in: marching is slow and arrows fly short.', x, y: x });
}
