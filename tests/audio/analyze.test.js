import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeAudio, beatsInWindow, dropInWindow, energySections } from '../../shared/audio/analyze.js'
import { createFFT } from '../../shared/audio/fft.js'
import { SR, bandTrack, clickTrack, meanBeatError, noise, padTrack, tone } from './synth.js'

describe('fft', () => {
  it('finds the frequency of a pure tone', () => {
    const size = 256
    const fft = createFFT(size)
    const re = Float64Array.from({ length: size }, (_, i) => Math.sin((2 * Math.PI * 16 * i) / size))
    const im = new Float64Array(size)
    fft.transform(re, im)
    const mags = Array.from({ length: size / 2 }, (_, k) => Math.hypot(re[k], im[k]))
    assert.equal(mags.indexOf(Math.max(...mags)), 16)
  })

  it('rejects sizes that are not powers of two', () => {
    assert.throws(() => createFFT(300), RangeError)
  })
})

describe('tempo and beats on rhythmic material', () => {
  const cases = [
    { name: 'click track 120 BPM', track: clickTrack({ bpm: 120 }), bpm: 120, offset: 0.2 },
    { name: 'click track 90 BPM', track: clickTrack({ bpm: 90 }), bpm: 90, offset: 0.2 },
    { name: 'click track 174 BPM', track: clickTrack({ bpm: 174 }), bpm: 174, offset: 0.2 },
    { name: 'band 96 BPM', track: bandTrack({ bpm: 96 }), bpm: 96, offset: 0.3 },
    { name: 'band 124 BPM', track: bandTrack({ bpm: 124 }), bpm: 124, offset: 0.3 },
    { name: 'band 110 BPM, kick on 1 and 3 only (half-tempo trap)', track: bandTrack({ bpm: 110, hats: 0 }), bpm: 110, offset: 0.3 },
    { name: 'noisy click track 128 BPM', track: clickTrack({ bpm: 128, noise: 0.3 }), bpm: 128, offset: 0.2, tolerance: 0.03 },
    { name: 'quiet recording (peak 0.04)', track: clickTrack({ bpm: 120, gain: 0.05, noise: 0.002 }), bpm: 120, offset: 0.2 },
  ]
  for (const c of cases) {
    it(c.name, () => {
      const result = analyzeAudio(c.track, SR)
      assert.ok(Math.abs(result.tempo.bpm - c.bpm) / c.bpm < 0.02, `tempo ${result.tempo.bpm} vs ${c.bpm}`)
      assert.equal(result.beatsReliable, true)
      const expected = Math.floor((30 - c.offset) / (60 / c.bpm)) + 1
      assert.ok(result.beats.length >= expected * 0.9, `${result.beats.length} of ~${expected} beats`)
      const error = meanBeatError(result.beats, c)
      assert.ok(error < (c.tolerance ?? 0.015), `mean beat error ${(error * 1000).toFixed(1)} ms`)
      assert.ok(['medium', 'high'].includes(result.tempo.label))
    })
  }

  it('keeps beats in a quiet intro and finds the energy rise as a likely drop', () => {
    const result = analyzeAudio(clickTrack({ bpm: 120, quietUntil: 12 }), SR)
    assert.ok(result.beats[0] < 1.5, `first beat at ${result.beats[0]}`)
    const drop = result.dropCandidates[0]
    assert.ok(drop && Math.abs(drop.time - 12.2) < 0.1, `drop at ${JSON.stringify(drop)}; the loud part starts at 12.2`)
    assert.ok(result.sections.some((s) => s.level === 'low' && s.start === 0))
    assert.ok(result.sections.some((s) => s.level === 'high' && s.start >= 10 && s.start <= 13))
  })
})

describe('material without a usable beat', () => {
  it('marks noise as unreliable', () => {
    const result = analyzeAudio(noise(), SR)
    assert.equal(result.beatsReliable, false)
    assert.ok(result.tempo == null || result.tempo.label === 'low')
  })

  it('marks a beatless pad as unreliable', () => {
    assert.equal(analyzeAudio(padTrack(), SR).beatsReliable, false)
  })

  it('finds no tempo in a steady tone and reads it as steady energy', () => {
    const result = analyzeAudio(tone(), SR)
    assert.equal(result.tempo, null)
    assert.deepEqual(result.beats, [])
    assert.deepEqual(result.sections.map((s) => s.level), ['medium'])
  })

  it('reports silence', () => {
    const result = analyzeAudio(new Float32Array(10 * SR), SR)
    assert.equal(result.silent, true)
    assert.equal(result.beatsReliable, false)
  })
})

describe('result shape and helpers', () => {
  const result = analyzeAudio(clickTrack({ bpm: 120, quietUntil: 12 }), SR)

  it('is JSON-serialisable with waveform and energy for display', () => {
    const copy = JSON.parse(JSON.stringify(result))
    assert.equal(copy.duration, 30)
    assert.ok(copy.waveform.peaks.length > 100 && copy.waveform.peaks.every((p) => p >= 0 && p <= 1))
    assert.equal(copy.energy.step, 0.5)
    assert.equal(copy.energy.values.length, 60)
    assert.ok(copy.beats.every((b, i) => i === 0 || b > copy.beats[i - 1]), 'beats increase')
  })

  it('maps beats and drops into the part of the track the video uses', () => {
    const inWindow = beatsInWindow(result, 10, 10)
    assert.ok(inWindow.length >= 19 && inWindow.every((t) => t >= 0 && t <= 10))
    assert.ok(Math.abs(inWindow[0] - 0.2) < 0.02, `first beat in window at ${inWindow[0]}`)
    const drop = dropInWindow(result, 5, 20)
    assert.ok(drop && Math.abs(drop.time - 7.2) < 0.6, JSON.stringify(drop))
    assert.equal(dropInWindow(result, 15, 10), null)
    assert.deepEqual(beatsInWindow({ ...result, beatsReliable: false }, 0, 30), [])
  })

  it('merges short energy sections', () => {
    const smoothed = [...new Array(20).fill(0.1), 0.9, 0.9, ...new Array(20).fill(0.1)]
    assert.deepEqual(energySections(smoothed, 0.5, 21).map((s) => s.level), ['low'])
  })

  it('analyses five minutes of audio quickly', () => {
    const start = Date.now()
    analyzeAudio(clickTrack({ bpm: 120, seconds: 300 }), SR)
    assert.ok(Date.now() - start < 5000)
  })
})
