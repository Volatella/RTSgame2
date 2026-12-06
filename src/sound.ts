// Placeholder sound, all synthesised with WebAudio (no sound files): the
// din of battle where the camera looks, rain and wind, and short cues for
// big moments (horns at sieges, bells for towns, a fanfare for champions,
// a drum when a town falls). Browsers allow sound only after a click or a
// key, so it starts then. Mute with the 🔊 button; the choice is remembered.

import { cfg } from './sim/config';

export type Cue = 'horn' | 'bell' | 'fanfare' | 'drum' | 'alarm';

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private dinGain: GainNode | null = null;
  private dinFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private clashAt = 0;
  private lastCue: Record<string, number> = {};
  muted = localStorage.getItem('rts2d.mute') === '1';

  /** Call on the first click or key press. */
  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : cfg.sound.volume;
    this.master.connect(ctx.destination);
    // A long loop of noise feeds the battle din, the rain and the wind.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const loop = (filterType: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master!);
      src.start();
      return { f, g };
    };
    const din = loop('bandpass', 700, 0.7);
    this.dinGain = din.g;
    this.dinFilter = din.f;
    this.rainGain = loop('highpass', 2500, 0.3).g;
    this.windGain = loop('lowpass', 380, 1.5).g;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('rts2d.mute', m ? '1' : '0');
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : cfg.sound.volume, this.ctx.currentTime, 0.05);
  }

  /**
   * Every frame: how much fighting is in view (soldiers in contact, 0..),
   * how hard it rains or snows (0..1), and whether the game is running.
   */
  ambience(fighting: number, rain: number, snow: number, running: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.dinGain || !this.rainGain || !this.windGain || !this.dinFilter) return;
    const k = cfg.sound;
    const loud = running ? Math.min(1, fighting / k.dinFull) : 0;
    const now = ctx.currentTime;
    this.dinGain.gain.setTargetAtTime(loud * k.din, now, 0.3);
    this.dinFilter.frequency.setTargetAtTime(500 + 500 * loud, now, 0.5);
    this.rainGain.gain.setTargetAtTime(running ? rain * k.rain : 0, now, 0.8);
    this.windGain.gain.setTargetAtTime(running ? (snow * k.wind + rain * k.wind * 0.3) : 0, now, 0.8);
    // Steel on steel: short clangs, more often the bigger the fight.
    if (loud > 0.05 && now > this.clashAt) {
      this.clashAt = now + (0.05 + Math.random() * 0.4) / (0.3 + loud);
      this.clang(loud);
    }
  }

  private clang(loud: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(1800 + Math.random() * 1800, t);
    o.frequency.exponentialRampToValueAtTime(900 + Math.random() * 500, t + 0.08);
    g.gain.setValueAtTime(cfg.sound.clash * (0.3 + 0.7 * loud) * (0.4 + Math.random() * 0.6), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 + Math.random() * 0.06);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1200;
    o.connect(f).connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.2);
  }

  /** Thunder after a lightning strike: a rumble of low noise, after delay seconds, at loud (0..1). */
  thunder(delay: number, loud: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.noise) return;
    const t = ctx.currentTime + delay;
    const dur = 2.2 + Math.random();
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(loud > 0.7 ? 1100 : 500, t);
    f.frequency.exponentialRampToValueAtTime(90, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, cfg.sound.thunder * loud), t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random());
    src.stop(t + dur + 0.1);
  }

  /** A short cue for a big moment. The same cue at most once every few seconds. */
  cue(c: Cue): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    if ((this.lastCue[c] ?? -99) > t - cfg.sound.cueGapSeconds) return;
    this.lastCue[c] = t;
    const note = (freq: number, at: number, dur: number, type: OscillatorType, vol: number, glide = 1) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t + at);
      if (glide !== 1) o.frequency.exponentialRampToValueAtTime(freq * glide, t + at + dur);
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(vol, t + at + Math.min(0.05, dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = type === 'sawtooth' ? 1400 : 6000;
      o.connect(f).connect(g).connect(this.master!);
      o.start(t + at);
      o.stop(t + at + dur + 0.05);
    };
    const v = cfg.sound.cue;
    switch (c) {
      case 'horn': // a low war horn: two long notes
        note(147, 0, 0.9, 'sawtooth', v * 0.7);
        note(220, 0.75, 1.3, 'sawtooth', v * 0.6);
        break;
      case 'bell': // a town bell: bright partials, slow decay
        for (const [f, a] of [[660, 1], [1320, 0.45], [1980, 0.25], [835, 0.3]] as const) note(f, 0, 2.2, 'sine', v * 0.45 * a);
        break;
      case 'fanfare': // a champion rises: a rising triad on brass
        note(262, 0, 0.25, 'sawtooth', v * 0.5);
        note(330, 0.22, 0.25, 'sawtooth', v * 0.5);
        note(392, 0.44, 0.7, 'sawtooth', v * 0.55);
        note(523, 0.44, 0.7, 'triangle', v * 0.35);
        break;
      case 'drum': // a town falls: a deep boom
        note(90, 0, 1.0, 'sine', v * 1.1, 0.45);
        note(60, 0.18, 1.1, 'sine', v * 0.8, 0.5);
        break;
      case 'alarm': // bad news: a falling pair
        note(520, 0, 0.3, 'triangle', v * 0.5);
        note(390, 0.28, 0.5, 'triangle', v * 0.5);
        break;
    }
  }
}

/** Which cue, if any, a piece of news deserves. */
export function cueFor(text: string): Cue | null {
  if (/champion/i.test(text)) return /fallen/.test(text) ? 'drum' : 'fanfare';
  if (/siege of .* has begun|lay siege/.test(text)) return 'horn';
  if (/break through|broken through/.test(text)) return 'horn';
  if (/is crowned|Long live|gather as the Guard/.test(text)) return 'fanfare';
  if (/is dead\./.test(text)) return 'drum';
  if (/has fallen|was taken|destroyed|burnt|rebelled|gone over|Bandits have taken/.test(text)) return 'drum';
  if (/founded a kingdom|named a|grown into|come back to us|took a free town|You took/.test(text)) return 'bell';
  if (/raiding|den in|line is breaking|risen|rise/.test(text)) return 'alarm';
  return null;
}
