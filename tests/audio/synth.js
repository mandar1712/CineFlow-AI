// Deterministic synthetic audio for analysis tests. No real music is used.
import { ANALYSIS_SAMPLE_RATE as SR } from '../../shared/audio/analyze.js'

export { SR }

export function random(seed = 7) {
  let state = seed
  return () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1
}

function add(samples, time, duration, fn) {
  const start = Math.round(time * SR)
  for (let k = 0; k < duration * SR && start + k < samples.length; k += 1) samples[start + k] += fn(k / SR)
}

/** Kick-like clicks every beat from `offset`. */
export function clickTrack({ bpm, seconds = 30, offset = 0.2, noise = 0.05, gain = 1, quietUntil = 0, seed = 1 }) {
  const rnd = random(seed)
  const s = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < s.length; i += 1) s[i] = noise * rnd()
  for (let t = offset; t < seconds; t += 60 / bpm) {
    const g = (t < quietUntil ? 0.15 : 1) * gain
    add(s, t, 0.12, (tt) => g * (0.8 * Math.sin(2 * Math.PI * 60 * tt) * Math.exp(-25 * tt) + 0.3 * rnd() * Math.exp(-60 * tt)))
  }
  return s
}

/** Drum-kit style track: kick on 1 & 3, snare on 2 & 4, hi-hats on eighths, bass and a pad. */
export function bandTrack({ bpm, seconds = 30, offset = 0.3, kick = 1, hats = 0.15, pad = 0.15, seed = 3 }) {
  const rnd = random(seed)
  const s = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < s.length; i += 1) {
    const t = i / SR
    s[i] = (pad * (Math.sin(2 * Math.PI * 220 * t) + 0.7 * Math.sin(2 * Math.PI * 330 * t))) / 2 + 0.02 * rnd()
  }
  const beat = 60 / bpm
  for (let b = 0, t = offset; t < seconds; b += 1, t += beat) {
    if (b % 2 === 0) add(s, t, 0.25, (tt) => kick * 0.7 * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-30 * tt)) * tt) * Math.exp(-12 * tt))
    else add(s, t, 0.18, (tt) => 0.35 * rnd() * Math.exp(-18 * tt) + 0.2 * Math.sin(2 * Math.PI * 190 * tt) * Math.exp(-20 * tt))
    for (const h of [0, 0.5]) add(s, t + h * beat, 0.05, (tt) => hats * rnd() * Math.exp(-80 * tt))
    add(s, t, beat * 0.9, (tt) => 0.15 * Math.sin(2 * Math.PI * [55, 65, 73, 49][b % 4] * tt) * Math.exp(-2 * tt))
  }
  return s
}

export function noise({ seconds = 30, level = 0.3, seed = 11 } = {}) {
  const rnd = random(seed)
  const s = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < s.length; i += 1) s[i] = level * rnd()
  return s
}

export function tone({ seconds = 30, frequency = 220 } = {}) {
  const s = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < s.length; i += 1) s[i] = 0.5 * Math.sin((2 * Math.PI * frequency * i) / SR)
  return s
}

/** Slowly swelling chord with no rhythmic attacks. */
export function padTrack({ seconds = 30, seed = 5 } = {}) {
  const rnd = random(seed)
  const s = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < s.length; i += 1) {
    const t = i / SR
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.13 * t)
    s[i] = (0.3 * swell * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t))) / 3 + 0.01 * rnd()
  }
  return s
}

/** Mean distance (seconds) from detected beats to the nearest true beat. */
export function meanBeatError(beats, { bpm, offset }) {
  const period = 60 / bpm
  const errors = beats.map((b) => Math.abs(b - (offset + Math.round((b - offset) / period) * period)))
  return errors.reduce((a, b) => a + b, 0) / Math.max(1, errors.length)
}
