// Procedural Web Audio: every sound effect and the music loop are synthesized at runtime (no audio files, no licensing).

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
/** Four-bar progression (MIDI roots) and an arpeggio pattern, both original. */
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]];
const ARP = [0, 1, 2, 1, 0, 2, 1, 2];
const STAGE_BPM = [104, 118, 132];

/**
 * @param {{context?: BaseAudioContext}} [opts] pass an OfflineAudioContext to render the exact game audio to a file
 */
export function createAudio(opts = {}) {
  /** @type {BaseAudioContext | null} */
  let ctx = opts.context || null;
  /** Extra scheduling offset in seconds (offline rendering places events on a timeline). */
  let shift = 0;
  /** @type {GainNode | null} */
  let master = null;
  /** @type {GainNode | null} */
  let musicBus = null;
  let muted = false;
  try { muted = localStorage.getItem('stratoflick.muted') === '1'; } catch { /* storage blocked */ }
  let musicOn = false;
  let intensity = 0;
  let nextBeat = 0;
  let beat = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function ensure() {
    if (ctx && master) return ctx;
    if (ctx) return wire(ctx);
    const AC = window.AudioContext || Reflect.get(window, 'webkitAudioContext');
    if (!AC) return null;
    return wire(new AC());
  }

  /** @param {BaseAudioContext} c */
  function wire(c) {
    ctx = c;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.32;
    musicBus.connect(master);
    return ctx;
  }

  /** One enveloped oscillator voice. */
  function tone({ f = 440, f2 = f, type = 'sine', dur = 0.12, vol = 0.3, at = 0, bus = master }) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime + shift + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = /** @type {OscillatorType} */ (type);
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.2, vol = 0.25, freq = 1200, q = 1, at = 0 }) {
    if (!ctx || !master) return;
    const t = ctx.currentTime + shift + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp).connect(g).connect(master);
    src.start(t);
  }

  function scheduleMusic(horizon = ctx ? ctx.currentTime + 0.15 : 0) {
    if (!ctx || !musicOn) return;
    const bpm = STAGE_BPM[Math.min(2, intensity)];
    const eighth = 60 / bpm / 2;
    while (nextBeat < horizon) {
      const at = nextBeat - ctx.currentTime;
      const chord = CHORDS[Math.floor(beat / 8) % CHORDS.length];
      const n = chord[ARP[beat % 8]] + 12;
      tone({ f: NOTE(n), type: 'triangle', dur: eighth * 0.9, vol: 0.12, at, bus: musicBus });
      if (beat % 8 === 0) for (const c of chord) tone({ f: NOTE(c - 12), type: 'sawtooth', f2: NOTE(c - 12), dur: eighth * 7.5, vol: 0.035, at, bus: musicBus });
      if (beat % 2 === 0) tone({ f: 120, f2: 45, type: 'sine', dur: 0.14, vol: intensity >= 1 ? 0.35 : 0.22, at, bus: musicBus });
      if (intensity >= 1 && beat % 4 === 2) noise({ dur: 0.08, vol: 0.08, freq: 6000, q: 0.8, at });
      if (intensity >= 2 && beat % 2 === 1) noise({ dur: 0.04, vol: 0.05, freq: 9000, q: 1, at });
      nextBeat += eighth;
      beat++;
    }
  }

  return {
    /** Call from a user gesture (browsers block audio until then). */
    unlock() { const c = ensure(); if (c instanceof AudioContext && c.state === 'suspended') c.resume().catch(() => { /* resumes on the next gesture */ }); },
    /** Offline rendering: prepare the graph. */
    prepare() { ensure(); },
    /**
     * Offline rendering: lay the music down up to `until` seconds at the given intensity.
     * @param {number} from
     * @param {number} until
     * @param {number} level
     */
    musicSpan(from, until, level) {
      ensure();
      intensity = level;
      musicOn = true;
      if (nextBeat < from) { nextBeat = from; }
      scheduleMusic(until);
      musicOn = false;
    },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      try { localStorage.setItem('stratoflick.muted', muted ? '1' : '0'); } catch { /* ignore */ }
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.02);
      return muted;
    },
    music(on, level = 0) {
      intensity = level;
      if (on === musicOn) return;
      musicOn = on;
      if (on && ensure()) {
        nextBeat = /** @type {AudioContext} */ (ctx).currentTime + 0.05; beat = 0;
        timer = setInterval(scheduleMusic, 30);
      } else if (timer) { clearInterval(timer); timer = null; }
    },
    /**
     * @param {import('./sim.js').GameEvent} e
     * @param {number} [combo]
     * @param {number} [at] offline rendering: absolute time on the timeline
     */
    play(e, combo = 0, at = 0) {
      if (!ctx) return;
      shift = at;
      const lift = Math.min(12, combo) * 0.5;
      switch (e.type) {
        case 'hit':
          tone({ f: NOTE(76 + lift), f2: NOTE(88 + lift), type: 'square', dur: 0.07, vol: 0.12 });
          tone({ f: NOTE(64 + lift), type: 'sine', dur: 0.16, vol: 0.25 });
          if (e.bullseye) tone({ f: NOTE(96), type: 'sine', dur: 0.12, vol: 0.12, at: 0.03 });
          break;
        case 'pop': tone({ f: NOTE(72 + lift), f2: NOTE(84 + lift), type: 'triangle', dur: 0.18, vol: 0.3 }); noise({ dur: 0.15, vol: 0.12, freq: 3000 }); break;
        case 'gold': [0, 4, 7, 12].forEach((s, i) => tone({ f: NOTE(84 + s), type: 'square', dur: 0.09, vol: 0.09, at: i * 0.045 })); break;
        case 'decoy': tone({ f: 180, f2: 60, type: 'sawtooth', dur: 0.35, vol: 0.3 }); noise({ dur: 0.3, vol: 0.3, freq: 400, q: 0.7 }); break;
        case 'miss': tone({ f: 220, f2: 150, type: 'sine', dur: 0.08, vol: 0.12 }); break;
        case 'break': tone({ f: 330, f2: 110, type: 'triangle', dur: 0.25, vol: 0.15 }); break;
        case 'expire': noise({ dur: 0.12, vol: 0.06, freq: 800 }); break;
        case 'combo': [0, 4, 7, 12, 16].forEach((st, i) => tone({ f: NOTE(72 + st + (e.mult ?? 1) * 2), type: 'square', dur: 0.08, vol: 0.1, at: i * 0.035 })); noise({ dur: 0.35, vol: 0.1, freq: 5000, q: 0.6 }); break;
        case 'warn': tone({ f: NOTE(88), type: 'square', dur: 0.06, vol: 0.12 }); break;
        case 'tick': tone({ f: NOTE(69), type: 'square', dur: 0.1, vol: 0.15 }); break;
        case 'stage': tone({ f: NOTE(81), type: 'square', dur: 0.18, vol: 0.18 }); noise({ dur: 0.5, vol: 0.12, freq: 1500, q: 0.5 }); break;
        case 'end': [0, 3, 7, 12, 15].forEach((s, i) => tone({ f: NOTE(69 + s), type: 'triangle', dur: 0.3, vol: 0.2, at: i * 0.09 })); break;
        case 'ui': tone({ f: NOTE(84), type: 'sine', dur: 0.05, vol: 0.12 }); break;
        default: break;
      }
      shift = 0;
    },
  };
}
