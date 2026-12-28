/**
 * Sound: an original, synthesized set (WebAudio). Nearly every effect is built from oscillators and filtered
 * noise at play time, so spells can be tinted by colour and impacts scaled by size; casting a spell, a commander
 * and playing a land are designed recordings (public/sfx/set, made by sound/design.py), a few takes of each. Effects go through a shared reverb; a quiet ambient bed sits underneath. During a game, licensed
 * music tracks (public/music) take over from the ambient bed: one per game, drawn without replacement.
 */

import { settings, type Environment } from './settings';
import { SET, type SetSound } from './sfxSet';
import { phone } from './scene/phone';

type Color = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C';

interface ToneOpts {
  type?: OscillatorType;
  attack?: number;
  /** exponential glide target frequency over the note */
  glide?: number;
  detune?: number;
  vibrato?: number;
  pan?: number;
  wet?: number;
}

interface NoiseOpts {
  filter?: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  attack?: number;
  pan?: number;
  wet?: number;
}

// chord tones per colour (Hz): bright major for white, airy suspended blue, dark minor black,
// biting red, warm open green, golden lydian for multicolour, hollow fifths for colourless
const CHORDS: Record<Color, number[]> = {
  W: [523.25, 659.25, 783.99, 1046.5],
  U: [440, 587.33, 659.25, 880],
  B: [196, 233.08, 293.66, 277.18],
  R: [329.63, 392, 493.88, 466.16],
  G: [349.23, 440, 523.25, 698.46],
  M: [392, 493.88, 554.37, 739.99],
  C: [261.63, 392, 523.25, 783.99],
};

const STORE_KEY = 'tabletop.audio';
const DEFAULTS = { muted: false, volume: 0.8, fx: true, music: true };
const MUSIC_KEY = 'tabletop.music';
/** the tracks' share of the master volume (they're mastered far louder than the effects) */
const MUSIC_LEVEL = 0.35;
/** how loud the designed sounds play among the others, under the music (they're all made equally loud) */
const SET_LEVEL = { cast: 0.45, land: 0.7, commander: 0.9 };
/** punch recordings for damage, trimmed so the hit lands at the start (credited on the start screen's Credits) */
const PUNCHES = ['/sfx/punch-1.mp3', '/sfx/punch-2.mp3', '/sfx/punch-3.mp3'];
/** per-recording gain, evening out their loudness */
const PUNCH_TRIM = [1, 1.07, 1.2];
const PUNCH_LEVEL = 0.5;
/**
 * The Selesnya enclave's bramble moment (credited on the start screen's Credits; trimmed, 44.1 kHz, about -14.5 LUFS like
 * the punches): the brambles' rope-like stretch as they tighten and tug, earth crumbling as the headstones break
 * through, and the crows' caws. Blood spattering on the table after a blow (two, cut so the hit is at the very start), and
 * the Dimir hideout's trapdoor: its door, and the water rushing down the shaft.
 */
const SAMPLES = { rope: '/sfx/rope-tighten.mp3', dirt: '/sfx/dirt-crumble.mp3', crow: '/sfx/crow.mp3', splat1: '/sfx/splat-1.mp3', splat2: '/sfx/splat-2.mp3', trapdoor: '/sfx/trapdoor.mp3', water: '/sfx/water-rush.mp3' } as const;
type Sample = keyof typeof SAMPLES;
/** per-recording gain, evening out their loudness against the punches */
const SAMPLE_LEVEL: Record<Sample, number> = { rope: 0.55, dirt: 0.5, crow: 0.32, splat1: 0.46, splat2: 0.37, trapdoor: 0.6, water: 0.4 };
/** the end-of-game theme, played as the Victory / Defeat screen opens (alexzavesa, Pixabay; credited on the start
 *  screen's Credits). Loudness-matched to the game tracks (-12.3 LUFS), so it plays at the same MUSIC_LEVEL. */
const ENDING = '/music/ending.mp3';
/** seconds of overlap when one track runs into the next */
const XFADE_END = 6;
/** ms to blend over when the track is switched by hand */
const XFADE_SWITCH = 2500;

export interface Track {
  id: string;
  artist: string;
  title?: string;
  src: string;
  /** the battlefield surroundings it plays in (settings.environment) */
  envs: readonly Environment[];
}

/**
 * Background music for games, licensed from Pixabay (credited on the start screen's Credits). Each surrounding has
 * its own playlist (the Orzhov basilica, the Boros fortress, the Dimir hideout and the Classic board share the ritual arena's, for now). The Shoals and Selesnya tracks (the Meadow's, before it became the enclave) were trimmed of
 * their silent ends and loudness-matched to -12.3 LUFS (-1 dBTP), like the end-of-game theme.
 */
export const TRACKS: Track[] = [
  { id: 'leberch', artist: 'leberch', src: '/music/leberch.mp3', envs: ['ritual', 'orzhov', 'boros', 'dimir', 'classic'] },
  { id: 'delosound', artist: 'delosound', src: '/music/delosound.mp3', envs: ['ritual', 'orzhov', 'boros', 'dimir', 'classic'] },
  { id: 'sonican', artist: 'sonican', src: '/music/sonican.mp3', envs: ['ritual', 'orzhov', 'boros', 'dimir', 'classic'] },
  { id: 'ebunny-pirate-adventure', artist: 'ebunny', title: 'Pirate Adventure (Acoustic)', src: '/music/ebunny-pirate-adventure.mp3', envs: ['shoals'] },
  { id: 'ebunny-epic-pirate-story', artist: 'ebunny', title: 'Epic Pirate Story', src: '/music/ebunny-epic-pirate-story.mp3', envs: ['shoals'] },
  { id: 'davix2006-hail-pirate-map', artist: 'davix2006', title: 'Hail Pirate Map', src: '/music/davix2006-hail-pirate-map.mp3', envs: ['shoals'] },
  { id: 'geoffharvey-little-paradise', artist: 'geoffharvey', title: 'Little Paradise', src: '/music/geoffharvey-little-paradise.mp3', envs: ['selesnya'] },
  { id: 'harumachimusic-pastorale', artist: 'harumachimusic', title: 'Pastorale (Idyllic Irish Harp)', src: '/music/harumachimusic-pastorale.mp3', envs: ['selesnya'] },
];

/** The playlist for the current surroundings, as indexes into TRACKS. */
function playlist(): number[] {
  const env = settings.environment;
  return TRACKS.flatMap((t, i) => (t.envs.includes(env) ? [i] : []));
}

/** Where a playlist's rotation is kept: each surrounding's own (the ritual circle's under the original key). */
function bagKey(): string {
  return settings.environment === 'ritual' ? MUSIC_KEY : `${MUSIC_KEY}.${settings.environment}`;
}

function colorOf(colors: string | undefined): Color {
  const cs = (colors ?? '').replace(/[^WUBRG]/g, '');
  if (cs.length > 1) return 'M';
  return (cs as Color) || 'C';
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  /** each bus's share of the reverb, so muting a bus silences its echo too */
  private sfxSend!: GainNode;
  private ambSend!: GainNode;
  private reverb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private last = new Map<string, number>();
  private ambientOn = false;
  /** the cultists' verse under way */
  private chanting: GainNode | null = null;
  muted = DEFAULTS.muted;
  /** sound effects on/off (independent of music) */
  fx = DEFAULTS.fx;
  /** the ambient music bed on/off */
  music = DEFAULTS.music;
  volume = DEFAULTS.volume;
  /** the music element (streamed, not decoded into memory) and the track it holds */
  private musicEls: (HTMLAudioElement | undefined)[] = [];
  /** which of the two players holds the current track */
  private activeEl = 0;
  private musicFades = new Map<HTMLAudioElement, number>();
  private trackIdx = -1;
  /** a game is on, so its music should be playing (when music is on) */
  private gameMusic = false;
  /** play() was refused (no gesture yet): retried on the next one */
  private musicPending = false;
  private trackListeners = new Set<() => void>();
  /** the end-of-game theme's player, and whether it is playing (the ambient bed waits for it) */
  private endingEl: HTMLAudioElement | undefined;
  private ending = false;
  /** the damage recordings (public/sfx), decoded once the context exists */
  private punches: (AudioBuffer | undefined)[] = [];
  private samples: Partial<Record<Sample, AudioBuffer>> = {};
  private lastPunch = -1;
  private lastSplat = 0;
  /** the designed sounds' takes, and which of each was heard last */
  private takes = new Map<string, AudioBuffer>();
  private lastTake = new Map<string, number>();
  /** the water going down a trapdoor's shaft, while it can be heard */
  private pour: GainNode | null = null;

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
      if (typeof saved.muted === 'boolean') this.muted = saved.muted;
      if (typeof saved.volume === 'number') this.volume = saved.volume;
      if (typeof saved.fx === 'boolean') this.fx = saved.fx;
      if (typeof saved.music === 'boolean') this.music = saved.music;
    } catch {
      /* storage unavailable: defaults */
    }
    // ?quiet: a test run, with nothing to be heard (and the player's own choice left as it is)
    if (new URLSearchParams(location.search).has('quiet')) this.muted = true;
    // Browsers only allow audio after a gesture, and they disagree on which events count: Chrome
    // accepts pointerdown, but Safari/WebKit only unlocks media on click / pointerup / touchend / key
    // events. A context created or resumed in a non-qualifying event stays suspended, so listen to all
    // of them and keep retrying until it is actually running.
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'click', 'touchend', 'keydown', 'keyup']) {
      window.addEventListener(ev, unlock, { capture: true, passive: true });
    }
  }

  /** a silent track, on a phone (holdSession) */
  private silence: HTMLAudioElement | null = null;
  /** the context's clock when it was last looked at, and when that was */
  private clock = { ctx: -1, at: 0 };

  /**
   * On an iPhone, effects alone count as something in the background, which its silent switch mutes; what makes them heard
   * is a media player running, as the music's does. With the music off a silent track is played in its place, for as long
   * as there's anything to hear.
   */
  private holdSession(): void {
    if (!phone.on) return;
    if (this.muted || !this.fx) return this.silence?.pause();
    if (!this.silence) {
      this.silence = new Audio(silentTrack());
      this.silence.loop = true;
    }
    if (this.silence.paused) this.silence.play().catch(() => undefined); // (refused: at the next touch)
  }

  /** A context can say it's running after an interruption and stand still, on an iPhone: it's stopped and started again. */
  private checkClock(ctx: AudioContext): void {
    const now = performance.now();
    if (now - this.clock.at < 1000) return;
    const stuck = ctx.currentTime === this.clock.ctx;
    this.clock = { ctx: ctx.currentTime, at: now };
    if (stuck) void ctx.suspend().then(() => ctx.resume()).catch(() => undefined);
  }

  private unlock(): void {
    this.holdSession();
    if (this.musicPending) this.applyMusic();
    if (this.ctx && this.ctx.state !== 'closed') {
      // suspended (no qualifying gesture yet), or interrupted (output device changed, machine slept): wake it
      if (this.ctx.state !== 'running') {
        void this.ctx.resume().catch(() => undefined);
        this.kick();
      } else this.checkClock(this.ctx);
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    if (import.meta.env.DEV) ctx.addEventListener('statechange', () => console.info('[audio]', ctx.state));
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.fx ? 1 : 0;
    this.sfxBus.connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = this.ambLevel();
    this.ambBus.connect(this.master);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.4, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.9;
    this.reverb.connect(wet).connect(this.master);
    this.sfxSend = ctx.createGain();
    this.sfxSend.gain.value = this.fx ? 1 : 0;
    this.sfxSend.connect(this.reverb);
    this.ambSend = ctx.createGain();
    this.ambSend.gain.value = this.music ? 1 : 0;
    this.ambSend.connect(this.reverb);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbient();
    this.loadPunches(ctx);
    this.loadSet(ctx);
    for (const [k, url] of Object.entries(SAMPLES) as [Sample, string][]) {
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buf) => (this.samples[k] = buf))
        .catch(() => undefined); // missing or undecodable: its moment keeps the synthesized sound
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    this.kick();
  }

  private loadPunches(ctx: AudioContext): void {
    PUNCHES.forEach((url, i) => {
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buf) => (this.punches[i] = buf))
        .catch(() => undefined); // missing or undecodable: that one stays synthesized
    });
    this.punches.length = PUNCHES.length;
  }

  private loadSet(ctx: AudioContext): void {
    for (const [id, n] of Object.entries(SET)) {
      for (let i = 1; i <= n; i++) {
        fetch(`/sfx/set/${id}_${i}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((data) => ctx.decodeAudioData(data))
          .then((buf) => void this.takes.set(`${id}_${i}`, buf))
          .catch(() => undefined); // missing or undecodable: the synthesized sound plays
      }
    }
  }

  /** Plays a designed sound at t, never the take just heard; false when it isn't there, and the synthesized one should play. */
  private play(id: SetSound, t: number, pan: number, level: number): boolean {
    const n: number = SET[id], last = this.lastTake.get(id);
    // (1 to n: any at first, then one to n - 1 on from the last)
    const pick = last == null ? 1 + Math.floor(Math.random() * n) : n < 2 ? 1 : ((last + Math.floor(Math.random() * (n - 1))) % n) + 1;
    const buf = this.takes.get(`${id}_${pick}`);
    if (!buf) return false;
    this.lastTake.set(id, pick);
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = level;
    src.connect(g);
    this.out(g, pan, 0);
    src.start(t, lead(buf));
    return true;
  }

  /** WebKit unlocks a context when a source starts inside a gesture: play one silent sample. */
  private kick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* ignore */
    }
  }

  private changeListeners = new Set<() => void>();

  /** Called whenever a sound setting changes, wherever from (the in-game menu, Settings, M); returns an unsubscribe. */
  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  private save(): void {
    this.holdSession();
    this.changeListeners.forEach((fn) => fn());
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ muted: this.muted, volume: this.volume, fx: this.fx, music: this.music }));
    } catch {
      /* ignore */
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(on: boolean): void {
    this.muted = on;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    this.applyMusic();
    this.save();
  }

  setFx(on: boolean): void {
    this.fx = on;
    if (!on) this.stopEnding(300);
    if (this.ctx) {
      this.sfxBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05);
      this.sfxSend.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05);
    }
    this.save();
  }

  setMusic(on: boolean): void {
    this.music = on;
    if (this.ctx) {
      this.ambBus.gain.setTargetAtTime(this.ambLevel(), this.ctx.currentTime, 0.3);
      this.ambSend.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.3);
    }
    this.applyMusic();
    this.save();
  }

  /** Everything as it was out of the box. */
  resetSettings(): void {
    this.setMuted(DEFAULTS.muted);
    this.setFx(DEFAULTS.fx);
    this.setMusic(DEFAULTS.music);
    this.setVolume(DEFAULTS.volume);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && !this.muted) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    this.applyMusic(0);
    this.save();
  }

  // ---- game music ---------------------------------------------------------------------------------

  /** The track playing (or picked for this game), if any. */
  get track(): Track | null {
    return this.gameMusic && this.trackIdx >= 0 ? TRACKS[this.trackIdx] : null;
  }

  /** Called whenever the track changes (or music starts or stops); returns an unsubscribe. */
  onTrack(fn: () => void): () => void {
    this.trackListeners.add(fn);
    return () => this.trackListeners.delete(fn);
  }

  /** A game began: the next track from the rotation. */
  startMusic(): void {
    this.stopEnding();
    this.gameMusic = true;
    this.duckAmbient();
    this.playTrack(this.nextFromBag());
  }

  /** The game is over or left: the music fades out and the ambient bed comes back. */
  stopMusic(): void {
    this.stopEnding();
    if (!this.gameMusic) return;
    this.gameMusic = false;
    this.duckAmbient();
    this.applyMusic();
    this.trackListeners.forEach((f) => f());
  }

  /**
   * The game is over: the game's track fades out and the end-of-game theme plays once, at the music level. It's a
   * short sting for the moment (it replaces the synthesized victory / defeat one), so it follows Sound effects, not
   * Music: turning the background tracks off doesn't silence it. Returns false when it won't play (effects off or
   * muted).
   */
  playEnding(): boolean {
    const wasOn = this.gameMusic;
    this.gameMusic = false;
    this.applyMusic();
    if (wasOn) this.trackListeners.forEach((f) => f());
    if (!this.fx || this.muted) {
      this.duckAmbient();
      return false;
    }
    let el = this.endingEl;
    if (!el) {
      el = this.endingEl = new Audio(ENDING);
      el.preload = 'auto';
      // the ambient bed comes back once the theme is over
      el.addEventListener('ended', () => {
        this.ending = false;
        this.duckAmbient();
      });
    }
    this.ending = true;
    this.duckAmbient();
    clearInterval(this.musicFades.get(el));
    el.currentTime = 0;
    el.volume = this.volume * MUSIC_LEVEL;
    el.play().catch(() => {
      this.ending = false;
      this.duckAmbient();
    });
    return true;
  }

  /** Fade the end-of-game theme out (a new game, leaving the table, effects switched off). */
  private stopEnding(ms = 600): void {
    const el = this.endingEl;
    if (!this.ending || !el) return;
    this.ending = false;
    this.fadeEl(el, 0, ms, () => el.pause());
    this.duckAmbient();
  }

  /** Switch to the previous (-1) or next (+1) track in the surroundings' playlist. */
  stepTrack(dir: 1 | -1): void {
    if (!this.gameMusic) return;
    const list = playlist();
    const n = list.length;
    if (!n) return;
    const at = Math.max(0, list.indexOf(this.trackIdx));
    const idx = list[(at + dir + n) % n];
    // a track picked by hand counts as played in the rotation, so the next game won't repeat it
    const st = this.loadBag();
    this.saveBag(st.bag.filter((id) => id !== TRACKS[idx].id), TRACKS[idx].id);
    this.playTrack(idx);
  }

  private ambLevel(): number {
    return this.music && !this.gameMusic && !this.ending ? 0.55 : 0;
  }

  private duckAmbient(): void {
    if (this.ctx) this.ambBus.gain.setTargetAtTime(this.ambLevel(), this.ctx.currentTime, 0.6);
  }

  private loadBag(): { bag: string[]; last: string | null } {
    try {
      const saved = JSON.parse(localStorage.getItem(bagKey()) ?? '{}');
      const ids = new Set(playlist().map((i) => TRACKS[i].id));
      const bag = Array.isArray(saved.bag) ? (saved.bag as unknown[]).filter((id): id is string => typeof id === 'string' && ids.has(id)) : [];
      return { bag, last: typeof saved.last === 'string' ? saved.last : null };
    } catch {
      return { bag: [], last: null };
    }
  }

  private saveBag(bag: string[], last: string | null): void {
    try {
      localStorage.setItem(bagKey(), JSON.stringify({ bag, last }));
    } catch {
      /* ignore */
    }
  }

  /** Sampling without replacement: every track plays once before any repeats, and a fresh round never opens
   *  with the track that closed the last one. Kept on this device, so it carries across sessions. */
  private nextFromBag(): number {
    let { bag, last } = this.loadBag();
    if (bag.length === 0) {
      bag = playlist().map((i) => TRACKS[i].id);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag[0] === last) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    const id = bag.shift();
    if (!id) return -1;
    this.saveBag(bag, id);
    return TRACKS.findIndex((t) => t.id === id);
  }

  private musicTarget(): number {
    return this.gameMusic && this.music && !this.muted ? this.volume * MUSIC_LEVEL : 0;
  }

  /** Ramp one element's volume (an HTML media element has no automation of its own). An equal-power curve,
   *  so two crossfading tracks hold a steady loudness through the middle of the blend. */
  private fadeEl(el: HTMLAudioElement, to: number, ms: number, done?: () => void): void {
    clearInterval(this.musicFades.get(el));
    const from = el.volume;
    const t0 = performance.now();
    const step = () => {
      const k = ms <= 0 ? 1 : Math.min(1, (performance.now() - t0) / ms);
      const curve = to > from ? Math.sin((k * Math.PI) / 2) : 1 - Math.cos((k * Math.PI) / 2);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * curve));
      if (k >= 1) {
        clearInterval(this.musicFades.get(el));
        this.musicFades.delete(el);
        done?.();
      }
    };
    step();
    if (ms > 0) this.musicFades.set(el, window.setInterval(step, 30));
  }

  /** Two players taking turns, so the next track can come in while the last one goes out. */
  private player(i: number): HTMLAudioElement {
    let el = this.musicEls[i];
    if (!el) {
      el = new Audio();
      el.preload = 'auto';
      el.volume = 0;
      const self = el;
      // a few seconds before a track ends, the next one in the rotation starts blending in, so a long
      // game isn't one song on repeat and there's no silent gap between songs
      self.addEventListener('timeupdate', () => {
        if (self !== this.musicEls[this.activeEl] || !this.gameMusic || !this.music) return;
        const d = self.duration;
        if (Number.isFinite(d) && d > XFADE_END * 2 && d - self.currentTime <= XFADE_END) this.playTrack(this.nextFromBag(), XFADE_END * 1000);
      });
      self.addEventListener('ended', () => {
        if (self === this.musicEls[this.activeEl] && this.gameMusic) this.playTrack(this.nextFromBag(), 600);
      });
      this.musicEls[i] = el;
    }
    return el;
  }

  /** Start a track on the idle player and crossfade over to it (ms: how long the blend takes). */
  private playTrack(idx: number, ms = XFADE_SWITCH): void {
    if (idx < 0) return;
    const old = this.musicEls[this.activeEl];
    this.activeEl = 1 - this.activeEl;
    const el = this.player(this.activeEl);
    this.trackIdx = idx;
    clearInterval(this.musicFades.get(el));
    el.pause();
    el.src = TRACKS[idx].src;
    el.volume = 0;
    if (old && !old.paused) this.fadeEl(old, 0, ms, () => old.pause());
    this.trackListeners.forEach((f) => f());
    this.applyMusic(ms);
  }

  /** Bring the active player in line with the settings: playing at the music level, or faded out and paused.
   *  The idle one is only ever on its way out. */
  private applyMusic(ms = 1200): void {
    if (this.ending && this.endingEl) {
      if (this.muted) this.stopEnding(300);
      else this.endingEl.volume = this.volume * MUSIC_LEVEL;
    }
    const el = this.musicEls[this.activeEl];
    if (!el || !el.src) return;
    if (this.gameMusic && this.music) {
      if (el.paused) {
        this.musicPending = false;
        el.play().catch(() => (this.musicPending = true));
      }
      this.fadeEl(el, this.musicTarget(), ms);
    } else {
      this.musicPending = false;
      for (const p of this.musicEls) if (p && !p.paused) this.fadeEl(p, 0, 1500, () => p.pause());
    }
  }

  // ---- building blocks ----------------------------------------------------------------------------

  private impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  /** Route a voice to the sfx bus (dry) and the reverb (wet), optionally panned. */
  private out(node: AudioNode, pan = 0, wet = 0.2, bus?: AudioNode): void {
    const ctx = this.ctx!;
    let tail: AudioNode = node;
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      tail.connect(p);
      tail = p;
    }
    tail.connect(bus ?? this.sfxBus);
    if (wet > 0) {
      const g = ctx.createGain();
      g.gain.value = wet;
      tail.connect(g).connect(bus === this.ambBus ? this.ambSend : this.sfxSend);
    }
  }

  private tone(freq: number, t0: number, dur: number, gain: number, o: ToneOpts = {}): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.glide) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.glide), t0 + dur);
    if (o.detune) osc.detune.value = o.detune;
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = freq * o.vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }
    const env = ctx.createGain();
    const a = o.attack ?? 0.005;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(1e-4, gain), t0 + a);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    this.out(env, o.pan, o.wet ?? 0.2);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  private noise(t0: number, dur: number, gain: number, o: NoiseOpts): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? 'bandpass';
    f.frequency.setValueAtTime(o.from, t0);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    f.Q.value = o.q ?? 1;
    const env = ctx.createGain();
    const a = o.attack ?? 0.005;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(1e-4, gain), t0 + a);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(env);
    this.out(env, o.pan, o.wet ?? 0.15);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
    return env;
  }

  /** Start time for a sound, or null if muted/locked or the same sound just played (bursts of events). */
  private begin(key: string, minGap = 0.04): number | null {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.fx) return null;
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    const now = ctx.currentTime;
    if (now - (this.last.get(key) ?? -1) < minGap) return null;
    this.last.set(key, now);
    return now + 0.005;
  }

  private vary(f: number, cents = 30): number {
    return f * Math.pow(2, ((Math.random() * 2 - 1) * cents) / 1200);
  }

  // ---- interface ----------------------------------------------------------------------------------

  click(): void {
    const t = this.begin('click', 0.03);
    if (t == null) return;
    this.tone(1300, t, 0.05, 0.07, { glide: 760, wet: 0.05 });
    this.noise(t, 0.025, 0.04, { filter: 'highpass', from: 4000, wet: 0 });
  }

  hover(): void {
    const t = this.begin('hover', 0.05);
    if (t == null) return;
    this.tone(this.vary(2300, 60), t, 0.035, 0.018, { wet: 0.05 });
  }

  chime(): void {
    const t = this.begin('chime', 0.2);
    if (t == null) return;
    [880, 1318.5].forEach((f, i) => this.tone(f, t + i * 0.07, 0.6, 0.05, { type: 'triangle', wet: 0.5 }));
  }

  // ---- cards --------------------------------------------------------------------------------------

  draw(pan = 0, quiet = false): void {
    const t = this.begin('draw', 0.06);
    if (t == null) return;
    const g = quiet ? 0.05 : 0.11;
    this.noise(t, 0.16, g, { from: this.vary(1500, 200), to: 4200, q: 1.4, attack: 0.03, pan });
  }

  place(pan = 0): void {
    const t = this.begin('place', 0.05);
    if (t == null) return;
    this.noise(t, 0.08, 0.13, { filter: 'lowpass', from: 1100, pan, wet: 0.05 });
    this.tone(this.vary(120), t, 0.13, 0.14, { glide: 60, pan, wet: 0.05 });
  }

  /** A land arrives, as the ground it is (its first basic type; `types`: its type line). */
  land(pan = 0, types = ''): void {
    const t = this.begin('land', 0.08);
    if (t == null) return;
    const kind = ([['Plains', 'land_w'], ['Island', 'land_u'], ['Swamp', 'land_b'], ['Mountain', 'land_r'], ['Forest', 'land_g']] as const).find(([k]) => types.includes(k));
    if (this.play(kind?.[1] ?? 'land_c', t, pan, SET_LEVEL.land)) return;
    this.tone(this.vary(85, 50), t, 0.32, 0.32, { glide: 38, pan, wet: 0.15 });
    this.noise(t, 0.22, 0.16, { filter: 'lowpass', from: 520, to: 140, pan, wet: 0.1 });
    this.noise(t + 0.02, 0.1, 0.05, { filter: 'bandpass', from: 2400, q: 2, pan, wet: 0.1 });
  }

  tap(pan = 0): void {
    const t = this.begin('tap', 0.05);
    if (t == null) return;
    this.noise(t, 0.04, 0.05, { filter: 'bandpass', from: 2600, q: 3, pan, wet: 0.05 });
    this.tone(this.vary(520), t, 0.05, 0.04, { glide: 380, pan, wet: 0.05 });
  }

  token(pan = 0): void {
    const t = this.begin('token', 0.06);
    if (t == null) return;
    this.tone(320, t, 0.09, 0.12, { glide: 980, pan, wet: 0.2 });
    this.tone(1568, t + 0.06, 0.45, 0.04, { type: 'triangle', pan, wet: 0.5 });
  }

  /** A spell heads to the stack: a rising whoosh and a colour chord swelling in. */
  cast(colors?: string, pan = 0): void {
    const t = this.begin('cast', 0.12);
    if (t == null || this.play(`cast_${colorOf(colors).toLowerCase()}` as SetSound, t, pan, SET_LEVEL.cast)) return;
    const chord = CHORDS[colorOf(colors)];
    this.noise(t, 0.5, 0.12, { from: 260, to: 3200, q: 1.2, attack: 0.25, pan, wet: 0.3 });
    chord.forEach((f, i) => this.tone(f, t + 0.05 + i * 0.045, 0.9, 0.035, { type: 'triangle', attack: 0.3, vibrato: 0.004, pan, wet: 0.6 }));
  }

  /**
   * A commander is cast: a long swell of light, the colour chord rising an octave as it holds. Every layer is
   * drawn from the same colour chord, so they sound as one: a choir of slightly detuned voices spread across
   * the stereo field under the chord, an open fifth under the root, and a sparkle of the chord's notes two
   * octaves up as the swell crests. The sparkle keeps to the triad (black's and red's fourth note is there to
   * clash, which suits the body of the chord but grates up high).
   */
  commander(colors?: string): void {
    const t = this.begin('commander', 0.5);
    if (t == null) return;
    const chord = CHORDS[colorOf(colors)];
    const triad = chord.slice(0, 3);
    // the curtain of light and the drums under it are recorded; its colours are the chord's
    if (!this.play('commander_cast', t, 0, SET_LEVEL.commander)) this.noise(t, 1.6, 0.07, { from: 400, to: 5200, q: 0.8, attack: 0.6, wet: 0.7 });
    chord.forEach((f, i) => {
      const pan = (i / (chord.length - 1) - 0.5) * 0.8;
      this.tone(f, t + 0.1 + i * 0.12, 2.0, 0.04, { type: 'triangle', attack: 0.5, vibrato: 0.005, pan: pan * 0.5, wet: 0.8 });
      this.tone(f * 2, t + 0.55 + i * 0.12, 1.6, 0.022, { attack: 0.4, vibrato: 0.006, pan: -pan * 0.5, wet: 0.9 });
      // the choir: a voice a few cents either side, wide, slow to bloom
      this.tone(f, t + 0.25 + i * 0.1, 2.3, 0.014, { type: 'triangle', detune: -9, attack: 0.9, vibrato: 0.004, pan: -0.6 + pan * 0.3, wet: 0.95 });
      this.tone(f, t + 0.25 + i * 0.1, 2.3, 0.014, { type: 'triangle', detune: 9, attack: 0.9, vibrato: 0.004, pan: 0.6 + pan * 0.3, wet: 0.95 });
    });
    this.tone(chord[0] / 2, t, 2.2, 0.06, { attack: 0.7, wet: 0.5 });
    // the open fifth over the low root: weight without muddying the chord
    this.tone(chord[0] * 0.75, t + 0.2, 2.0, 0.03, { attack: 0.8, wet: 0.6 });
    // the crest: the triad sparkling up two octaves, left to right
    [...triad, triad[0] * 2].forEach((f, i) => {
      this.tone(f * 4, t + 1.0 + i * 0.09, 0.9, 0.012, { pan: -0.5 + i * 0.33, wet: 0.95 });
    });
  }

  /**
   * A commander lands: a deep, heavy thunk with a dull crack on top. Given its colours, the swell its casting
   * began resolves on impact: the colour's triad struck as a bell over the root an octave down, ringing out.
   */
  thunk(pan = 0, colors?: string): void {
    const t = this.begin('thunk', 0.2);
    if (t == null) return;
    this.tone(70, t, 0.55, 0.5, { glide: 30, pan, wet: 0.25 });
    this.tone(140, t, 0.12, 0.18, { glide: 60, pan, wet: 0.1 });
    this.noise(t, 0.35, 0.28, { filter: 'lowpass', from: 700, to: 90, pan, wet: 0.25 });
    this.noise(t, 0.06, 0.12, { filter: 'bandpass', from: 1800, q: 1.5, pan, wet: 0.15 });
    if (colors === undefined) return;
    const triad = CHORDS[colorOf(colors)].slice(0, 3);
    this.tone(triad[0] / 2, t + 0.02, 1.8, 0.07, { attack: 0.03, pan, wet: 0.5 });
    triad.forEach((f, i) => {
      // a struck bell: the note, and a quiet partial a twelfth up that fades first
      this.tone(f * 2, t + 0.04 + i * 0.03, 1.9 - i * 0.2, 0.026, { type: 'triangle', attack: 0.01, pan: pan + (i - 1) * 0.3, wet: 0.85 });
      this.tone(f * 6, t + 0.04 + i * 0.03, 0.7, 0.006, { attack: 0.005, pan: pan + (i - 1) * 0.3, wet: 0.9 });
    });
  }

  /**
   * Plays part of a recording at time t: from `offset` for `length` seconds (the rest, by default), faded out over
   * its last stretch, at `rate` and `level` times its usual gain. False when it hasn't loaded (play the fallback).
   */
  private sample(name: Sample, t: number, pan: number, o: { offset?: number; length?: number; rate?: number; level?: number; wet?: number } = {}): GainNode | null {
    const buf = this.samples[name];
    const ctx = this.ctx;
    if (!buf || !ctx) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = o.rate ?? 1;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const level = SAMPLE_LEVEL[name] * (o.level ?? 1);
    const offset = Math.min(o.offset ?? 0, buf.duration - 0.05);
    const length = Math.min(o.length ?? buf.duration - offset, buf.duration - offset) / rate;
    g.gain.setValueAtTime(level, t);
    // a short fade at the end, so a slice never clicks off
    const fade = Math.min(0.25, length * 0.35);
    g.gain.setValueAtTime(level, t + length - fade);
    g.gain.linearRampToValueAtTime(0.0001, t + length);
    src.connect(g);
    this.out(g, pan, o.wet ?? 0.15);
    src.start(t, offset, length * rate);
    return g;
  }

  /**
   * The brambles tighten round what they've seized: their creaking stretch (to the first tug). A tug as they drag it under (tug
   * 0, 1, 2) is a short, sharper pull from the same stretch, each a little lower. Synthesized thunk until loaded.
   */
  bramble(pan = 0, tug = -1): void {
    const t = this.begin(tug < 0 ? 'bramble' : 'brambleTug', 0.15);
    if (t == null) return;
    const ok = tug < 0
      ? this.sample('rope', t, pan, { length: 1.9, rate: 0.94 + Math.random() * 0.06, wet: 0.2 })
      : this.sample('rope', t, pan, { offset: 0.3 + tug * 0.6 + Math.random() * 0.2, length: 0.5, rate: 1.05 - tug * 0.07, level: 1.1, wet: 0.2 });
    // a low thud under each tug keeps the weight of the board going under
    if (tug >= 0) this.tone(64 - tug * 6, t, 0.35, 0.18, { glide: 34, pan, wet: 0.2 });
    if (!ok) this.thunk(pan);
  }

  /**
   * A headstone breaking up through the ground: earth crumbling. The first of a row gets the whole crumble, the
   * rest a shorter, varied slice (index: which stone), so a row doesn't smear into one long rustle.
   */
  graveDirt(pan = 0, index = 0): void {
    const t = this.begin(`graveDirt${index}`, 0.05);
    if (t == null) return;
    const ok = index === 0
      ? this.sample('dirt', t, pan, { rate: 0.95, wet: 0.2 })
      : this.sample('dirt', t, pan, { offset: Math.random() * 0.4, length: 0.75 + Math.random() * 0.3, rate: 0.9 + Math.random() * 0.25, level: 0.7, wet: 0.2 });
    if (!ok) this.thunk(pan);
  }

  /** A crow calling (arriving at the grave, or taking off from it); `which` picks a different take for a second crow. */
  crow(pan = 0, which = 0): void {
    const t = this.begin(`crow${which}`, 0.8);
    if (t == null) return;
    // the recording holds a few caws: the first crow gets them from the start, a second one a later stretch, lower
    this.sample('crow', t, pan, which === 0 ? { length: 1.3, rate: 0.97 + Math.random() * 0.06, wet: 0.35 } : { offset: 0.9, length: 1.3, rate: 0.88 + Math.random() * 0.06, level: 0.85, wet: 0.4 });
  }

  /** The ground under a lost player's mat starts to go: a long low rumble that swells and fades. */
  rumble(pan = 0): void {
    const t = this.begin('rumble', 1);
    if (t == null) return;
    this.noise(t, 2.6, 0.32, { filter: 'lowpass', from: 160, to: 70, attack: 0.5, pan, wet: 0.35 });
    this.tone(38, t, 2.4, 0.22, { attack: 0.6, vibrato: 0.08, pan, wet: 0.3 });
    this.tone(55, t + 0.3, 1.8, 0.12, { attack: 0.5, vibrato: 0.05, pan, wet: 0.3 });
  }

  /** A panel of the Classic board goes dark: its light sputters, then a hum winds down to nothing and clunks off. */
  powerDown(pan = 0): void {
    const t = this.begin('powerDown', 1);
    if (t == null) return;
    for (const [at, len] of [[0, 0.05], [0.13, 0.04], [0.24, 0.08], [0.46, 0.05]]) this.noise(t + at, len, 0.1, { filter: 'bandpass', from: 2600, q: 2.5, pan, wet: 0.15 });
    this.tone(220, t + 0.55, 1.5, 0.12, { type: 'triangle', glide: 32, pan, wet: 0.3 });
    this.tone(110, t + 0.55, 1.7, 0.24, { glide: 26, pan, wet: 0.3 });
    this.noise(t + 0.55, 1.5, 0.08, { filter: 'lowpass', from: 1400, to: 70, pan, wet: 0.3 });
    this.tone(58, t + 2.1, 0.4, 0.34, { glide: 30, pan, wet: 0.35 });
  }

  /** The plates give way: a deep crash with stone breaking on top. */
  collapse(pan = 0): void {
    const t = this.begin('collapse', 0.5);
    if (t == null) return;
    this.tone(48, t, 1.1, 0.55, { glide: 24, pan, wet: 0.4 });
    this.noise(t, 0.9, 0.4, { filter: 'lowpass', from: 900, to: 80, pan, wet: 0.4 });
    for (let i = 0; i < 4; i++) this.noise(t + 0.05 + i * 0.09, 0.12, 0.12, { filter: 'bandpass', from: 1400 + i * 500, q: 1.2, pan, wet: 0.3 });
  }

  /** Blood coming down on the table after a blow: a wet spatter, the two takes by turns, heavier with the blow. */
  splatter(amount: number, pan = 0): void {
    const t = this.begin('splatter', 0.06);
    if (t == null) return;
    this.lastSplat = 1 - this.lastSplat;
    const o = { rate: (0.94 + Math.random() * 0.12) * (amount >= 6 ? 0.92 : 1), level: 0.6 + 0.4 * Math.min(1, amount / 8), wet: 0.1 };
    if (this.sample(this.lastSplat ? 'splat1' : 'splat2', t, pan, o)) return;
    this.noise(t, 0.14, 0.12 * o.level, { filter: 'lowpass', from: 2400, to: 400, pan, wet: 0.1 });
  }

  /** The Legion charges: a war horn, two notes rising, over running feet, for as long as they run. */
  charge(pan = 0, seconds = 1.5): void {
    const t = this.begin('charge', 0.5);
    if (t == null) return;
    for (const [f, at, len] of [[174.6, 0, 0.5], [261.6, 0.42, 1.3]]) {
      this.tone(f, t + at, len, 0.075, { type: 'sawtooth', attack: 0.07, vibrato: 0.012, pan, wet: 0.5 });
      this.tone(f / 2, t + at, len, 0.07, { type: 'sawtooth', attack: 0.09, detune: 6, pan, wet: 0.5 });
    }
    for (let at = 0.15; at < seconds; at += 0.075 + Math.random() * 0.05) {
      const near = 0.4 + 0.6 * (at / seconds);
      this.noise(t + at, 0.07, 0.1 * near, { filter: 'lowpass', from: 420, to: 110, pan, wet: 0.15 });
      if (Math.random() < 0.45) this.noise(t + at, 0.05, 0.022 * near, { filter: 'bandpass', from: 4200, q: 3, pan, wet: 0.25 });
    }
  }

  /** A voice too big for a throat: rough saws a hair apart, shaped by the vowels of a roar, breath tearing through it. */
  private growl(t: number, pitch: number[], seconds: number, gain: number, vowel: number[], pan: number): void {
    const ctx = this.ctx!;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + seconds * 0.16);
    env.gain.setValueAtTime(gain, t + seconds * 0.5);
    env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    const along = (p: AudioParam, vs: number[]) => {
      p.setValueAtTime(vs[0], t);
      vs.slice(1).forEach((v, i) => p.exponentialRampToValueAtTime(v, t + (seconds * (i + 1)) / (vs.length - 1)));
    };
    const mouth = vowel.map((k, i) => {
      const f = ctx.createBiquadFilter();
      f.type = i ? 'bandpass' : 'lowpass';
      f.Q.value = i ? 3.5 : 1.2;
      along(f.frequency, [k * 0.6, k, k * 0.95, k * 0.5]);
      f.connect(env);
      return f;
    });
    // the rattle: its loudness shaken thirty times a second
    const rattle = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    rattle.gain.value = 0.62;
    depth.gain.value = 0.38;
    lfo.type = 'triangle';
    along(lfo.frequency, [24, 34, 22]);
    lfo.connect(depth).connect(rattle.gain);
    for (const f of mouth) rattle.connect(f);
    const voices = [0, 9, -14, 1205].map((cents) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = cents;
      along(o.frequency, pitch);
      o.connect(rattle);
      return o;
    });
    const breath = ctx.createBufferSource(), air = ctx.createGain();
    breath.buffer = this.noiseBuf;
    breath.loop = true;
    air.gain.value = 1.1;
    breath.connect(air).connect(rattle);
    this.out(env, pan, 0.6);
    for (const n of [lfo, breath, ...voices]) {
      n.start(t);
      n.stop(t + seconds + 0.05);
    }
  }

  /** The demon coming up out of the ground: a low growl over stone grinding. */
  demonRise(pan = 0): void {
    const t = this.begin('demonRise', 0.3);
    if (t == null) return;
    this.growl(t, [34, 46, 40], 1.7, 0.16, [260, 520], pan);
    this.noise(t, 1.6, 0.16, { filter: 'lowpass', from: 220, to: 700, attack: 0.5, pan, wet: 0.4 });
  }

  /** ...and his roar, his wings cracking open under it. */
  demonRoar(pan = 0): void {
    const t = this.begin('demonRoar', 0.3);
    if (t == null) return;
    this.growl(t, [52, 88, 80, 44], 2.1, 0.3, [420, 760, 1500], pan);
    this.tone(44, t, 1.6, 0.3, { attack: 0.08, glide: 27, vibrato: 0.05, pan, wet: 0.5 });
    this.noise(t, 0.35, 0.2, { filter: 'lowpass', from: 900, to: 160, pan, wet: 0.35 });
  }

  /** Great wings opening: leather creaking taut, then the air they push. */
  demonWings(pan = 0): void {
    const t = this.begin('demonWings', 0.3);
    if (t == null) return;
    for (let i = 0; i < 9; i++) this.noise(t + 0.1 + i * 0.11 + Math.random() * 0.05, 0.09, 0.035 + 0.02 * Math.random(), { filter: 'bandpass', from: 380 + i * 40, to: 240, q: 5, pan, wet: 0.3 });
    this.noise(t + 0.5, 1.3, 0.2, { filter: 'lowpass', from: 140, to: 460, attack: 0.7, pan, wet: 0.35 });
  }

  /** The ghosts of what burnt, drawn away: thin voices sliding up, none of them quite in tune with the next. */
  souls(pan = 0): void {
    const t = this.begin('souls', 0.3);
    if (t == null) return;
    [392, 466, 554, 698].forEach((f, i) => this.tone(f * (0.99 + Math.random() * 0.02), t + i * 0.24, 1.7, 0.016, { attack: 0.55, glide: f * 1.5, vibrato: 0.02, pan: pan + (i % 2 ? 0.3 : -0.3), wet: 0.85 }));
  }

  /**
   * A verse of the cultists' chant: two low voices, a man each side of the seal, droning an old mode under their breath; `loud`: crying out
   * as a demon comes. Returns how long until the next.
   */
  chant(loud = false): number {
    const long = loud ? 7.4 : 11.5;
    const t = this.begin('chant', 0.2);
    if (t == null) return 2;
    this.stopChant(0.3);
    const ctx = this.ctx!;
    const verse = ctx.createGain();
    verse.gain.value = loud ? 0.13 : 0.05;
    this.chanting = verse;
    this.out(verse, 0, 0.9);
    // (steps of the Phrygian mode above a low D, and how long each is held)
    const tunes: [number, number][][] = [[[0, 2.1], [0, 0.8], [1, 1.2], [0, 1.9], [-2, 1.1], [0, 3.2]], [[0, 1.5], [3, 1.4], [1, 1.1], [0, 1.6], [1, 0.8], [0, 3.4]], [[0, 2.4], [-2, 1.2], [-4, 1.6], [-2, 1.0], [0, 3.6]]];
    const tune: [number, number][] = loud ? [[0, 0.9], [5, 1.2], [7, 3.9]] : tunes[Math.floor(Math.random() * tunes.length)];
    // each vowel's two formants: oh, oo, ah
    const vowels = [[430, 820], [330, 700], [680, 1100]];
    for (const [who, base, late] of [[-0.35, 73.4, 0], [0.35, 110, 0.13]] as const) {
      const mouth = [0, 1].map(() => Object.assign(ctx.createBiquadFilter(), { type: 'bandpass' as const }));
      const chest = Object.assign(ctx.createBiquadFilter(), { type: 'lowpass' as const });
      chest.frequency.value = 260;
      const breath = ctx.createGain(), pan = ctx.createStereoPanner();
      pan.pan.value = who;
      mouth.forEach((f, i) => { f.Q.value = 5 + i * 2; f.connect(breath); });
      chest.connect(breath);
      breath.connect(pan).connect(verse);
      breath.gain.setValueAtTime(0.0001, t);
      const voices = [-7, 6].map((cents) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = cents + Math.random() * 4;
        mouth.forEach((f) => o.connect(f));
        o.connect(chest);
        return o;
      });
      let at = t + late;
      tune.forEach(([step, held], i) => {
        const f = base * Math.pow(2, step / 12), v = loud ? vowels[2] : vowels[(i + (who > 0 ? 1 : 0)) % 3];
        for (const o of voices) i ? o.frequency.setTargetAtTime(f, at, 0.07) : o.frequency.setValueAtTime(f, at);
        mouth.forEach((m, j) => (i ? m.frequency.setTargetAtTime(v[j], at, 0.16) : m.frequency.setValueAtTime(v[j], at)));
        // (each note leaned into, and let go a little)
        breath.gain.setTargetAtTime(1, at, i ? 0.12 : 0.35);
        breath.gain.setTargetAtTime(0.55, at + held * 0.6, held * 0.25);
        at += held;
      });
      breath.gain.setTargetAtTime(0, at - 0.5, 0.3);
      for (const o of voices) { o.start(t); o.stop(at + 1.5); }
    }
    return long;
  }

  /** The chant dies away. */
  stopChant(seconds = 0.5): void {
    const g = this.chanting;
    this.chanting = null;
    if (!g || !this.ctx) return;
    const now = this.ctx.currentTime;
    g.gain.setTargetAtTime(0, now, seconds / 3);
    window.setTimeout(() => g.disconnect(), seconds * 2000 + 500);
  }

  /** A bell a long way off, once: morning. */
  toll(pan = 0): void {
    const t = this.begin('toll', 0.3);
    if (t == null) return;
    // (a bell's own partials: the hum below the note, the minor third in it)
    for (const [ratio, gain, long] of [[0.5, 0.09, 4.5], [1, 0.12, 3.6], [1.19, 0.07, 2.8], [1.5, 0.045, 2.2], [2, 0.06, 1.9], [2.74, 0.025, 1.1], [3.76, 0.014, 0.7]]) this.tone(233 * ratio, t, long, gain, { pan, wet: 0.75 });
  }

  /** Fire poured over the whole mat: it catches with a thump, roars, and crackles for as long as it burns. */
  inferno(pan = 0, seconds = 3): void {
    const t = this.begin('inferno', 0.3);
    if (t == null) return;
    this.tone(70, t, 0.5, 0.35, { glide: 30, pan, wet: 0.3 });
    this.noise(t, seconds, 0.3, { filter: 'lowpass', from: 380, to: 900, attack: 0.35, pan, wet: 0.3 });
    this.noise(t + 0.1, seconds * 0.8, 0.07, { filter: 'bandpass', from: 1500, to: 700, q: 0.6, attack: 0.4, pan, wet: 0.35 });
    for (let at = 0.3; at < seconds; at += 0.03 + Math.random() * 0.09) this.noise(t + at, 0.025, 0.09 * (0.3 + Math.random()), { filter: 'bandpass', from: 1800 + Math.random() * 3800, q: 2, pan, wet: 0.15 });
  }

  /** A spear driven home: the rush of it, the thud, and the shaft's shiver. */
  spear(pan = 0): void {
    const t = this.begin('spear', 0.05);
    if (t == null) return;
    const k = 0.9 + Math.random() * 0.25;
    this.noise(t, 0.1, 0.13, { filter: 'bandpass', from: 2600 * k, to: 700, q: 1.2, pan, wet: 0.15 });
    this.tone(130 * k, t + 0.02, 0.16, 0.24, { glide: 52, pan, wet: 0.15 });
    this.tone(1250 * k, t + 0.02, 0.22, 0.02, { type: 'triangle', glide: 1100 * k, pan, wet: 0.35 });
  }

  /** A trapdoor opens: the recorded door. Until it's loaded, an iron clank, then the groan of its hinges as the leaves swing down. */
  trapdoor(pan = 0): void {
    const t = this.begin('trapdoor', 0.5);
    if (t == null || this.sample('trapdoor', t, pan, { wet: 0.3 })) return;
    [310, 467, 722].forEach((f, i) => this.tone(f, t + i * 0.012, 0.5, 0.07, { type: 'square', glide: f * 0.93, pan, wet: 0.5 }));
    this.noise(t, 0.09, 0.3, { filter: 'bandpass', from: 2200, q: 1.4, pan, wet: 0.4 });
    this.tone(92, t + 0.06, 1.0, 0.13, { type: 'sawtooth', glide: 47, attack: 0.1, vibrato: 0.06, pan, wet: 0.45 });
    this.sample('rope', t + 0.08, pan, { length: 1.0, rate: 0.7, level: 0.8, wet: 0.35 });
  }

  /**
   * Water going over the edge into a deep shaft: a rush that swells up, holds while the water finds its fall, then dies
   * away little by little over the next eight seconds, though the water runs on (it would only grate).
   */
  torrent(pan = 0): void {
    const t = this.begin('torrent', 0.5);
    if (t == null) return;
    this.stopTorrent();
    const g = this.sample('water', t, pan, { wet: 0.2 });
    if (g) {
      const full = SAMPLE_LEVEL.water;
      g.gain.cancelScheduledValues(0);
      g.gain.setValueAtTime(0, t);
      for (const [at, level] of [[0.9, 1], [5, 1], [8, 0.42], [10.8, 0.12], [13, 0]]) g.gain.linearRampToValueAtTime(full * level, t + at);
      this.pour = g;
      return;
    }
    this.noise(t, 5.2, 0.2, { filter: 'lowpass', from: 500, to: 1500, attack: 1.5, pan, wet: 0.4 });
    this.noise(t + 0.2, 4.6, 0.07, { filter: 'bandpass', from: 1700, to: 2900, q: 0.6, attack: 1.2, pan, wet: 0.5 });
    this.tone(41, t + 1.2, 3.2, 0.2, { attack: 0.7, vibrato: 0.1, pan, wet: 0.5 });
  }

  /** The shaft is gone (a new game, leaving the table, another arena): its water dies down at once, without a click. */
  stopTorrent(): void {
    const g = this.pour;
    this.pour = null;
    if (!g || !this.ctx) return;
    const now = this.ctx.currentTime, level = g.gain.value;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(level, now);
    g.gain.linearRampToValueAtTime(0, now + 0.6);
  }

  /** Magma crusting over: a long hiss of steam, thinning out. */
  sizzle(pan = 0): void {
    const t = this.begin('sizzle', 0.5);
    if (t == null) return;
    this.noise(t, 1.6, 0.1, { filter: 'highpass', from: 3200, to: 5200, attack: 0.15, pan, wet: 0.4 });
    this.noise(t + 0.1, 1.2, 0.05, { filter: 'bandpass', from: 1800, to: 900, q: 0.8, pan, wet: 0.5 });
  }

  /** A permanent lands: a thump scaled by size, then the colour chord rings out. */
  etb(colors?: string, power = 0, pan = 0): void {
    const t = this.begin('etb', 0.08);
    if (t == null) return;
    const big = Math.min(1, power / 7);
    const chord = CHORDS[colorOf(colors)];
    this.tone(95 - big * 30, t, 0.35 + big * 0.4, 0.22 + big * 0.25, { glide: 36, pan, wet: 0.2 });
    this.noise(t, 0.2 + big * 0.3, 0.1 + big * 0.12, { filter: 'lowpass', from: 900, to: 120, pan, wet: 0.2 });
    chord.forEach((f, i) => this.tone(f, t + 0.02 + i * 0.03, 1.3, 0.04, { type: 'triangle', pan, wet: 0.7 }));
    this.tone(chord[0] * 4, t + 0.12, 0.6, 0.015, { pan, wet: 0.8 });
  }

  /** An activated or triggered ability: a short two-note ping. */
  ability(colors?: string, pan = 0): void {
    const t = this.begin('ability', 0.08);
    if (t == null) return;
    const c = CHORDS[colorOf(colors)];
    this.tone(c[0] * 2, t, 0.4, 0.06, { type: 'triangle', pan, wet: 0.5 });
    this.tone(c[2] * 2, t + 0.07, 0.5, 0.05, { type: 'triangle', pan, wet: 0.6 });
  }

  death(pan = 0): void {
    const t = this.begin('death', 0.1);
    if (t == null) return;
    // crackle: noise with stepped random amplitude, sweeping down like burning paper
    const env = this.noise(t, 0.8, 0.14, { from: 2400, to: 260, q: 0.8, attack: 0.02, pan, wet: 0.3 });
    for (let i = 1; i < 16; i++) env.gain.setValueAtTime(0.02 + Math.random() * 0.12 * (1 - i / 16), t + i * 0.045);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    this.tone(150, t, 0.7, 0.1, { type: 'sawtooth', glide: 55, pan, wet: 0.3 });
  }

  exile(pan = 0): void {
    const t = this.begin('exile', 0.1);
    if (t == null) return;
    this.noise(t, 0.6, 0.1, { filter: 'highpass', from: 1500, to: 7000, attack: 0.45, pan, wet: 0.6 });
    [800, 1200, 1800].forEach((f, i) => this.tone(f, t + i * 0.06, 0.6, 0.03, { glide: f * 2.2, pan, wet: 0.7 }));
  }

  /** A spell countered: an airy rush in, a deep slap as the palm lands, and a glassy ring as the ripple runs out. */
  counterspell(): void {
    const t = this.begin('counterspell', 0.4);
    if (t == null) return;
    const land = t + 0.16;
    this.noise(t, 0.2, 0.12, { from: 400, to: 3800, q: 0.9, attack: 0.17, wet: 0.4 });
    this.tone(110, land, 0.55, 0.42, { glide: 38, wet: 0.25 });
    this.noise(land, 0.18, 0.2, { filter: 'lowpass', from: 1800, to: 200, wet: 0.3 });
    // the ripple: a cool, slightly detuned chord bending down as it spreads
    [587.33, 880, 1318.5, 1760].forEach((f, i) =>
      this.tone(f, land + 0.02 + i * 0.025, 1.3, 0.05 / (1 + i * 0.4), { type: 'sine', glide: f * 0.94, vibrato: 0.004, pan: (i % 2 ? 0.35 : -0.35), wet: 0.85 }),
    );
    this.noise(land + 0.05, 0.9, 0.05, { filter: 'highpass', from: 5000, to: 2400, attack: 0.08, wet: 0.8 });
  }

  // ---- combat and damage --------------------------------------------------------------------------

  attack(): void {
    const t = this.begin('attack', 0.3);
    if (t == null) return;
    this.noise(t, 0.35, 0.12, { from: 220, to: 1400, q: 1.5, attack: 0.12, wet: 0.2 });
    this.tone(72, t, 0.3, 0.3, { glide: 45, wet: 0.2 });
    this.tone(72, t + 0.16, 0.3, 0.22, { glide: 45, wet: 0.2 });
  }

  block(pan = 0): void {
    const t = this.begin('block', 0.12);
    if (t == null) return;
    // inharmonic partials read as metal
    [523, 1237, 1871, 2693].forEach((f, i) => this.tone(this.vary(f, 15), t, 0.7 - i * 0.12, 0.06 / (i + 1), { type: 'triangle', pan, wet: 0.4 }));
    this.noise(t, 0.06, 0.12, { filter: 'highpass', from: 3000, pan, wet: 0.2 });
  }

  whoosh(pan = 0): void {
    const t = this.begin('whoosh', 0.05);
    if (t == null) return;
    this.noise(t, 0.22, 0.07, { from: 500, to: 2200, q: 1, attack: 0.12, pan, wet: 0.1 });
  }

  /**
   * A blow landing (combat, burn, a sweeper): one of the punch recordings, a different one from the last, its
   * pitch nudged a little so repeats don't sound identical, louder for bigger hits. Falls back to the
   * synthesized thump until the recordings have loaded.
   */
  hit(amount: number, onPlayer: boolean, pan = 0): void {
    const t = this.begin('hit', 0.04);
    if (t == null) return;
    const loaded = this.punches.filter((b): b is AudioBuffer => !!b);
    if (loaded.length) {
      const ctx = this.ctx!;
      let i = Math.floor(Math.random() * this.punches.length);
      if (loaded.length > 1 && i === this.lastPunch) i = (i + 1 + Math.floor(Math.random() * (this.punches.length - 1))) % this.punches.length;
      if (!this.punches[i]) i = this.punches.indexOf(loaded[0]);
      this.lastPunch = i;
      const src = ctx.createBufferSource();
      src.buffer = this.punches[i]!;
      src.playbackRate.value = (onPlayer ? 0.94 : 1) * (0.95 + Math.random() * 0.1) * (amount >= 6 ? 0.93 : 1);
      const g = ctx.createGain();
      g.gain.value = PUNCH_LEVEL * PUNCH_TRIM[i] * (0.62 + 0.38 * Math.min(1, amount / 6));
      src.connect(g);
      this.out(g, pan, 0.12);
      src.start(t);
      // a heavy blow keeps a little low end under the recording
      if (amount >= 5) this.tone(onPlayer ? 70 : 90, t, 0.35, 0.18, { glide: 34, pan, wet: 0.1 });
      return;
    }
    this.thump(t, amount, onPlayer, pan);
  }

  /** Life lost without a blow (drain, paying life): the synthesized thump, not a punch. */
  lifeLoss(amount: number, pan = 0): void {
    const t = this.begin('hit', 0.04);
    if (t == null) return;
    this.thump(t, amount, true, pan);
  }

  private thump(t: number, amount: number, onPlayer: boolean, pan: number): void {
    const s = Math.min(1, amount / 8);
    this.tone(onPlayer ? 100 : 140, t, 0.25 + s * 0.25, 0.25 + s * 0.3, { glide: 38, pan, wet: 0.2 });
    this.noise(t, 0.12 + s * 0.1, 0.14 + s * 0.12, { filter: 'lowpass', from: 1800, to: 300, pan, wet: 0.2 });
    if (onPlayer) this.noise(t, 0.05, 0.1, { filter: 'highpass', from: 2500, pan, wet: 0.1 });
  }

  zap(colors?: string, pan = 0): void {
    const t = this.begin('zap', 0.08);
    if (t == null) return;
    const c = CHORDS[colorOf(colors)];
    this.tone(c[3] * 2, t, 0.35, 0.05, { type: 'sawtooth', glide: c[0] / 2, pan, wet: 0.4 });
    this.noise(t, 0.3, 0.08, { from: 3000, to: 600, q: 2, pan, wet: 0.3 });
  }

  lifeGain(pan = 0): void {
    const t = this.begin('life', 0.2);
    if (t == null) return;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tone(f, t + i * 0.07, 0.6, 0.045, { type: 'triangle', pan, wet: 0.6 }));
  }

  // ---- turn and game ------------------------------------------------------------------------------

  yourTurn(): void {
    const t = this.begin('turn', 0.5);
    if (t == null) return;
    [146.83, 220, 293.66, 369.99].forEach((f) => {
      this.tone(f, t, 1.4, 0.05, { type: 'sawtooth', attack: 0.12, wet: 0.5 });
      this.tone(f * 1.003, t, 1.4, 0.04, { type: 'triangle', attack: 0.12, wet: 0.5 });
    });
  }

  opponentTurn(): void {
    const t = this.begin('turn', 0.5);
    if (t == null) return;
    [110, 164.81].forEach((f) => this.tone(f, t, 0.9, 0.06, { type: 'triangle', attack: 0.08, wet: 0.5 }));
  }

  victory(): void {
    const t = this.begin('end', 1);
    if (t == null) return;
    [[261.63, 329.63, 392], [349.23, 440, 523.25], [392, 493.88, 587.33], [523.25, 659.25, 783.99, 1046.5]].forEach((ch, i) =>
      ch.forEach((f) => this.tone(f, t + i * 0.28, i === 3 ? 2.2 : 0.5, 0.05, { type: 'sawtooth', attack: 0.04, wet: 0.5 })),
    );
  }

  defeat(): void {
    const t = this.begin('end', 1);
    if (t == null) return;
    [[220, 261.63, 329.63], [174.61, 207.65, 261.63], [146.83, 174.61, 220]].forEach((ch, i) =>
      ch.forEach((f) => this.tone(f, t + i * 0.5, i === 2 ? 2.4 : 0.7, 0.05, { type: 'triangle', attack: 0.1, wet: 0.6 })),
    );
  }

  // ---- ambience -----------------------------------------------------------------------------------

  /** A low pad with a slowly breathing filter, plus the odd distant shimmer. */
  private startAmbient(): void {
    if (this.ambientOn || !this.ctx) return;
    this.ambientOn = true;
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.7;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 0.05;
    depth.gain.value = 160;
    lfo.connect(depth).connect(filter.frequency);
    lfo.start();
    const pad = ctx.createGain();
    pad.gain.value = 0.04;
    for (const [f, d] of [[55, 0], [82.41, 4], [110, -5], [164.81, 3]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(filter);
      o.start();
    }
    filter.connect(pad);
    pad.connect(this.ambBus);
    const send = ctx.createGain();
    send.gain.value = 0.3;
    pad.connect(send).connect(this.ambSend);

    const sparkle = () => {
      if (this.ctx && !this.muted) {
        const t = this.ctx.currentTime + 0.01;
        const notes = [659.25, 783.99, 987.77, 1174.66, 1318.5];
        const f = notes[Math.floor(Math.random() * notes.length)];
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(0.012, t + 0.6);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
        osc.connect(env);
        this.out(env, Math.random() * 1.6 - 0.8, 1, this.ambBus);
        osc.start(t);
        osc.stop(t + 3.6);
      }
      setTimeout(sparkle, 6000 + Math.random() * 9000);
    };
    setTimeout(sparkle, 4000);
  }
}

/** Two seconds of nothing, as a WAV made here: a player has it at once. */
function silentTrack(): string {
  const rate = 8000, n = rate * 2, v = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  word(36, 'data');
  v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([v], { type: 'audio/wav' }));
}

/** Seconds of digital silence a buffer starts with (what an MP3 encoder puts there, where the browser leaves it in). */
const leads = new WeakMap<AudioBuffer, number>();
function lead(buf: AudioBuffer): number {
  let s = leads.get(buf);
  if (s == null) {
    const d = buf.getChannelData(0), end = Math.min(d.length, buf.sampleRate * 0.08);
    let i = 0;
    while (i < end && Math.abs(d[i]) < 2e-4) i++;
    leads.set(buf, (s = i / buf.sampleRate));
  }
  return s;
}

export const sfx = new AudioEngine();
