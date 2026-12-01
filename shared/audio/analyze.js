// Music analysis on mono PCM samples. Pure JavaScript, no dependencies.
//
//   1. Onset strength: log-magnitude spectral flux (how much the spectrum rises per frame).
//   2. Tempo: autocorrelation of the onset envelope, weighted towards common tempos.
//   3. Beats: dynamic-programming beat tracking (Ellis, 2007) at the estimated tempo.
//   4. Energy: loudness per half second, smoothed into low/medium/high sections, plus the
//      biggest energy rises as likely "drop" points.
//   5. Waveform peaks for display.
//
// All results are ESTIMATES. A confidence value and a `reliable` flag say how much to
// trust the beat grid; the planner ignores beats that are not reliable.

import { createFFT, hannWindow } from './fft.js'

export const ANALYSIS_VERSION = 1
export const ANALYSIS_SAMPLE_RATE = 11025
export const ANALYSIS_METHOD = 'Spectral-flux onsets, autocorrelation tempo estimate, dynamic-programming beat tracking'

const FRAME = 512
const HOP = 128
const MIN_BPM = 50
const MAX_BPM = 220
const ENERGY_STEP = 0.5

const round3 = (x) => Math.round(x * 1000) / 1000
const round2 = (x) => Math.round(x * 100) / 100

function movingAverage(values, radius) {
  const out = new Float64Array(values.length)
  let sum = 0
  let count = 0
  let lo = 0
  let hi = -1
  for (let i = 0; i < values.length; i += 1) {
    while (hi < Math.min(values.length - 1, i + radius)) sum += values[++hi], (count += 1)
    while (lo < i - radius) sum -= values[lo++], (count -= 1)
    out[i] = sum / count
  }
  return out
}

function quantile(values, q) {
  const sorted = Array.from(values).sort((a, b) => a - b)
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))]
}

/**
 * Onset strength per frame (unit variance), the frame rate, the time of frame 0 and the
 * mean raw flux (near zero means the sound never changes). `gain` normalises loudness.
 */
export function onsetEnvelope(samples, sampleRate, gain = 1) {
  const frames = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1)
  const raw = new Float64Array(frames)
  if (frames < 2) return { envelope: raw, frameRate: sampleRate / HOP, timeOffset: FRAME / 2 / sampleRate, rawMean: 0 }
  const fft = createFFT(FRAME)
  const window = hannWindow(FRAME)
  const re = new Float64Array(FRAME)
  const im = new Float64Array(FRAME)
  const bins = FRAME / 2
  const previous = new Float64Array(bins)
  for (let f = 0; f < frames; f += 1) {
    const offset = f * HOP
    for (let i = 0; i < FRAME; i += 1) {
      re[i] = samples[offset + i] * window[i] * gain
      im[i] = 0
    }
    fft.transform(re, im)
    let flux = 0
    for (let k = 1; k < bins; k += 1) {
      const level = Math.log1p(100 * Math.hypot(re[k], im[k]))
      const rise = level - previous[k]
      if (rise > 0 && f > 0) flux += rise
      previous[k] = level
    }
    raw[f] = flux
  }
  // Remove the slowly varying part (loudness changes) so only sharp onsets remain.
  const frameRate = sampleRate / HOP
  const trend = movingAverage(raw, Math.round(frameRate * 1.5))
  const envelope = new Float64Array(frames)
  let sumSq = 0
  for (let f = 0; f < frames; f += 1) {
    envelope[f] = Math.max(0, raw[f] - trend[f])
    sumSq += envelope[f] * envelope[f]
  }
  const std = Math.sqrt(sumSq / frames) || 1
  for (let f = 0; f < frames; f += 1) envelope[f] /= std
  const rawMean = raw.reduce((sum, v) => sum + v, 0) / frames
  return { envelope, frameRate, timeOffset: FRAME / 2 / sampleRate, rawMean }
}

/** Tempo estimate from the onset envelope: { bpm, confidence (0–1) } or null. */
export function estimateTempo(envelope, frameRate) {
  const n = envelope.length
  const minLag = Math.max(1, Math.floor((60 * frameRate) / MAX_BPM))
  const maxLag = Math.ceil((60 * frameRate) / MIN_BPM)
  if (n < maxLag * 3) return null
  let mean = 0
  for (let i = 0; i < n; i += 1) mean += envelope[i]
  mean /= n
  const z = new Float64Array(n)
  for (let i = 0; i < n; i += 1) z[i] = envelope[i] - mean
  const limit = Math.min(n - 1, maxLag * 2 + 2)
  const ac = new Float64Array(limit + 1)
  for (let lag = 0; lag <= limit; lag += 1) {
    let sum = 0
    for (let i = 0; i + lag < n; i += 1) sum += z[i] * z[i + lag]
    ac[lag] = sum / (n - lag)
  }
  if (ac[0] <= 0) return null
  // Harmonic enhancement plus a preference for tempos near 120 BPM (one-octave spread)
  // reduces half/double-tempo mistakes.
  let best = -1
  let bestScore = -Infinity
  const scores = new Float64Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const bpm = (60 * frameRate) / lag
    const prior = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2)
    const harmonic = ac[lag] + 0.5 * (2 * lag <= limit ? ac[2 * lag] : 0)
    scores[lag] = harmonic * prior
    if (scores[lag] > bestScore) {
      bestScore = scores[lag]
      best = lag
    }
  }
  if (best < 0 || ac[best] <= 0) return null
  // Octave check: a slow estimate whose double tempo scores nearly as well is usually a
  // half-tempo mistake (e.g. kick on beats 1 and 3 only).
  const half = Math.round(best / 2)
  if ((60 * frameRate) / best < 75 && half >= minLag && scores[half] >= 0.4 * bestScore) best = half
  // Parabolic interpolation for a fractional lag.
  let lag = best
  if (best > minLag && best < maxLag) {
    const a = scores[best - 1]
    const b = scores[best]
    const c = scores[best + 1]
    const denominator = a - 2 * b + c
    if (denominator !== 0) lag = best + (0.5 * (a - c)) / denominator
  }
  return { bpm: (60 * frameRate) / lag }
}

/**
 * Confidence in the beat grid from pulse clarity (onset strength on the beats relative to
 * the average). Calibrated on synthetic material: noise 0.7–2, beatless pads ≈ 1.6, a steady
 * tone with MP3 artifacts ≈ 2.6, noisy click tracks ≈ 5, drum-driven tracks 15+. Beats count as
 * reliable from 0.35 (clarity ≈ 3.1).
 */
export function beatConfidence(pulseClarity) {
  return Math.max(0, Math.min(1, (pulseClarity - 1.5) / 4.5))
}

/** Dynamic-programming beat tracker. Returns beat frame indexes. */
export function trackBeats(envelope, frameRate, bpm, { tightness = 100 } = {}) {
  const n = envelope.length
  const period = (60 * frameRate) / bpm
  if (n < period * 2) return []
  // Smooth the onsets slightly around each frame.
  const sigma = Math.max(1, period / 16)
  const radius = Math.ceil(sigma * 3)
  const local = new Float64Array(n)
  for (let i = 0; i < n; i += 1) {
    let sum = 0
    for (let k = -radius; k <= radius; k += 1) {
      const j = i + k
      if (j >= 0 && j < n) sum += envelope[j] * Math.exp(-0.5 * (k / sigma) ** 2)
    }
    local[i] = sum
  }
  const cumulative = new Float64Array(n)
  const backlink = new Int32Array(n).fill(-1)
  const near = Math.round(period / 2)
  const far = Math.round(period * 2)
  for (let t = 0; t < n; t += 1) {
    let bestScore = -Infinity
    let bestPrev = -1
    for (let prev = Math.max(0, t - far); prev <= t - near; prev += 1) {
      const penalty = tightness * Math.log((t - prev) / period) ** 2
      const score = cumulative[prev] - penalty
      if (score > bestScore) {
        bestScore = score
        bestPrev = prev
      }
    }
    cumulative[t] = local[t] + (bestPrev >= 0 ? Math.max(0, bestScore) : 0)
    backlink[t] = bestScore > 0 ? bestPrev : -1
  }
  // Last beat: the last local maximum of the cumulative score that is reasonably strong.
  const maxima = []
  for (let t = 1; t < n - 1; t += 1) if (cumulative[t] >= cumulative[t - 1] && cumulative[t] > cumulative[t + 1]) maxima.push(t)
  if (!maxima.length) return []
  const threshold = 0.5 * quantile(maxima.map((t) => cumulative[t]), 0.5)
  let last = maxima[maxima.length - 1]
  for (let i = maxima.length - 1; i >= 0; i -= 1) {
    if (cumulative[maxima[i]] >= threshold) {
      last = maxima[i]
      break
    }
  }
  const beats = []
  for (let t = last; t >= 0; t = backlink[t]) {
    beats.push(t)
    if (backlink[t] < 0) break
  }
  beats.reverse()
  // Trim weak beats at the start and end (silence or fades have no real pulse).
  const rms = Math.sqrt(beats.reduce((sum, b) => sum + local[b] ** 2, 0) / Math.max(1, beats.length))
  let lo = 0
  let hi = beats.length - 1
  while (lo <= hi && local[beats[lo]] < 0.2 * rms) lo += 1
  while (hi >= lo && local[beats[hi]] < 0.2 * rms) hi -= 1
  return beats.slice(lo, hi + 1)
}

/** Loudness per half second, normalised to 0–1, plus a smoothed version. */
export function energyProfile(samples, sampleRate, step = ENERGY_STEP) {
  const size = Math.max(1, Math.round(step * sampleRate))
  const count = Math.ceil(samples.length / size)
  const db = new Float64Array(count)
  for (let i = 0; i < count; i += 1) {
    let sum = 0
    const start = i * size
    const end = Math.min(samples.length, start + size)
    for (let j = start; j < end; j += 1) sum += samples[j] * samples[j]
    db[i] = 20 * Math.log10(Math.sqrt(sum / Math.max(1, end - start)) + 1e-9)
  }
  const p5 = quantile(db, 0.05)
  const p95 = quantile(db, 0.95)
  // Use at least a 6 dB range, centred, so a steady track reads as "medium" throughout
  // instead of being stretched into fake loud and quiet sections.
  const range = Math.max(6, p95 - p5)
  const lo = (p5 + p95) / 2 - range / 2
  const values = Array.from(db, (v) => Math.max(0, Math.min(1, (v - lo) / range)))
  const smoothed = Array.from(movingAverage(values, Math.round(2 / step)))
  return { step, values, smoothed }
}

/** Merges the smoothed energy into low/medium/high sections of at least `minLength` seconds. */
export function energySections(smoothed, step, duration, minLength = 4) {
  const level = (v) => (v >= 0.66 ? 'high' : v <= 0.33 ? 'low' : 'medium')
  const runs = []
  smoothed.forEach((v, i) => {
    const l = level(v)
    const start = i * step
    if (runs.length && runs[runs.length - 1].level === l) runs[runs.length - 1].end = Math.min(duration, start + step)
    else runs.push({ level: l, start, end: Math.min(duration, start + step) })
  })
  // Absorb short runs into their longer neighbour.
  let merged = true
  while (merged && runs.length > 1) {
    merged = false
    for (let i = 0; i < runs.length; i += 1) {
      if (runs[i].end - runs[i].start >= minLength) continue
      const prev = runs[i - 1]
      const next = runs[i + 1]
      const target = !prev ? next : !next ? prev : prev.end - prev.start >= next.end - next.start ? prev : next
      target.start = Math.min(target.start, runs[i].start)
      target.end = Math.max(target.end, runs[i].end)
      runs.splice(i, 1)
      merged = true
      break
    }
    for (let i = runs.length - 1; i > 0; i -= 1) {
      if (runs[i].level === runs[i - 1].level) {
        runs[i - 1].end = runs[i].end
        runs.splice(i, 1)
      }
    }
  }
  return runs.map((r) => ({ level: r.level, start: round3(r.start), end: round3(r.end) }))
}

/**
 * Biggest sustained energy rises (likely drops), strongest first. The smoothed curve finds
 * where the energy rises; the raw `values` then pin down the sharpest jump nearby, which is
 * snapped to the nearest beat at or after it.
 */
export function dropCandidates(smoothed, step, duration, beats = [], values = smoothed) {
  const k = Math.max(1, Math.round(2 / step))
  const rises = []
  for (let i = k; i < smoothed.length - k; i += 1) {
    rises.push({ i, rise: smoothed[i + k] - smoothed[i - k] })
  }
  const peaks = rises.filter((r, idx) => r.rise >= 0.15 && (idx === 0 || r.rise >= rises[idx - 1].rise) && (idx === rises.length - 1 || r.rise > rises[idx + 1].rise))
  return peaks
    .map(({ i, rise }) => {
      // Sharpest single-step jump within ±2 s of the smoothed peak.
      let jumpIndex = i
      let jump = -Infinity
      for (let j = Math.max(1, i - k); j <= Math.min(values.length - 1, i + k); j += 1) {
        const d = values[j] - values[j - 1]
        if (d > jump) {
          jump = d
          jumpIndex = j
        }
      }
      let time = jumpIndex * step
      // The loud part starts inside bin `jumpIndex`: prefer the first beat in [time - step/2, time + step].
      const onOrAfter = beats.filter((b) => b >= time - step / 2 && b <= time + step)
      const nearest = onOrAfter.length
        ? onOrAfter[0]
        : beats.reduce((best, b) => (best == null || Math.abs(b - time) < Math.abs(best - time) ? b : best), null)
      if (nearest != null && Math.abs(nearest - time) <= 0.6) time = nearest
      return { time: round3(time), strength: round2(Math.min(1, rise)) }
    })
    .filter((c) => c.time >= 3 && c.time <= duration - 3)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 3)
}

/** Peak amplitude per bin, normalised to 0–1, for drawing a waveform. */
export function waveformPeaks(samples, sampleRate, maxBins = 600) {
  const duration = samples.length / sampleRate
  const bins = Math.max(1, Math.min(maxBins, Math.ceil(duration * 10)))
  const size = samples.length / bins
  const peaks = new Array(bins).fill(0)
  let max = 0
  for (let b = 0; b < bins; b += 1) {
    let peak = 0
    const end = Math.min(samples.length, Math.floor((b + 1) * size))
    for (let i = Math.floor(b * size); i < end; i += 1) {
      const v = Math.abs(samples[i])
      if (v > peak) peak = v
    }
    peaks[b] = peak
    if (peak > max) max = peak
  }
  return { step: round3(duration / bins), peaks: peaks.map((p) => round2(max > 0 ? p / max : 0)) }
}

/**
 * Full analysis of mono samples. Returns a JSON-serialisable object.
 * `beatsReliable` is false when the pulse is unclear; callers should then ignore beats.
 */
export function analyzeAudio(samples, sampleRate) {
  const duration = samples.length / sampleRate
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
  const energy = energyProfile(samples, sampleRate)
  const base = {
    version: ANALYSIS_VERSION,
    method: ANALYSIS_METHOD,
    duration: round3(duration),
    sampleRate,
    energy: { step: energy.step, values: energy.values.map(round2) },
    sections: energySections(energy.smoothed, energy.step, duration),
    waveform: waveformPeaks(samples, sampleRate),
  }
  if (peak < 1e-3 || duration < 4) {
    return { ...base, tempo: null, beats: [], beatsReliable: false, pulseClarity: 0, dropCandidates: [], silent: peak < 1e-3 }
  }

  // Analyse at a normalised level so quiet recordings behave like loud ones.
  const { envelope, frameRate, timeOffset, rawMean } = onsetEnvelope(samples, sampleRate, 1 / peak)
  // A track with (almost) no spectral change, such as a steady tone, has no onsets to follow.
  const tempo = rawMean >= 2 ? estimateTempo(envelope, frameRate) : null
  const beatFrames = tempo ? trackBeats(envelope, frameRate, tempo.bpm) : []
  const beats = beatFrames.map((f) => round3(f / frameRate + timeOffset)).filter((t) => t >= 0 && t <= duration)

  // Pulse clarity: how much stronger onsets are on the beats than on average.
  let mean = 0
  for (let i = 0; i < envelope.length; i += 1) mean += envelope[i]
  mean /= Math.max(1, envelope.length)
  const onBeats = beatFrames.length ? beatFrames.reduce((sum, f) => sum + envelope[f], 0) / beatFrames.length : 0
  const pulseClarity = tempo && mean > 0 ? onBeats / mean : 0
  const confidence = beatConfidence(pulseClarity)
  const beatsReliable = Boolean(tempo) && confidence >= 0.35 && beats.length >= 4

  return {
    ...base,
    tempo: tempo ? { bpm: round2(tempo.bpm), confidence: round2(confidence), label: confidence >= 0.6 ? 'high' : confidence >= 0.35 ? 'medium' : 'low' } : null,
    beats,
    beatsReliable,
    pulseClarity: round2(pulseClarity),
    dropCandidates: dropCandidates(energy.smoothed, energy.step, duration, beatsReliable ? beats : [], energy.values),
    silent: false,
  }
}

/** Beat times inside the part of the track used by the video, shifted to video time. */
export function beatsInWindow(analysis, startOffset, duration) {
  if (!analysis?.beatsReliable) return []
  const result = []
  for (const t of analysis.beats) {
    const v = round3(t - startOffset)
    if (v >= 0 && v <= duration && (!result.length || v > result[result.length - 1])) result.push(v)
  }
  return result
}

/** Strongest likely drop inside the used part of the track (video time), or null. */
export function dropInWindow(analysis, startOffset, duration, { min = 2, max = duration - 2 } = {}) {
  const candidate = (analysis?.dropCandidates ?? [])
    .map((c) => ({ ...c, time: round3(c.time - startOffset) }))
    .find((c) => c.time >= min && c.time <= max)
  return candidate ?? null
}

/** Whether a stored analysis was made from this exact music file. */
export function analysisMatchesMusic(analysis, music) {
  return Boolean(analysis && music && !music.missing && analysis.version === ANALYSIS_VERSION && analysis.musicId === music.id && analysis.musicHash === music.hash)
}

/** Small summary attached to the project (for status, readiness and plan freshness). */
export function summarizeAnalysis(analysis) {
  if (!analysis) return null
  const bpm = analysis.tempo?.bpm ?? null
  return {
    musicId: analysis.musicId,
    analyzedAt: analysis.analyzedAt ?? 0,
    bpm,
    label: analysis.tempo?.label ?? null,
    reliable: Boolean(analysis.beatsReliable),
    beatCount: analysis.beats?.length ?? 0,
    drop: analysis.dropCandidates?.[0]?.time ?? null,
    key: `${String(analysis.musicHash ?? '').slice(0, 12)}:${analysis.version}:${analysis.beatsReliable ? 1 : 0}:${analysis.beats?.length ?? 0}:${bpm}`,
  }
}
