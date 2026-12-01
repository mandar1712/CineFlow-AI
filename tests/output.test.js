import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_OUTPUT } from '../shared/constants.js'
import {
  averageSecondsPerPhoto,
  getFrameCount,
  getFrameSize,
  normalizeOutput,
  resolveDuration,
  validateOutput,
} from '../shared/output.js'

const output = (patch = {}) => ({ ...DEFAULT_OUTPUT, ...patch })

describe('resolveDuration', () => {
  it('uses the preset or the custom value', () => {
    assert.equal(resolveDuration(output({ durationPreset: 45 })), 45)
    assert.equal(resolveDuration(output({ durationPreset: 'custom', customDuration: 37 })), 37)
    assert.ok(Number.isNaN(resolveDuration(null)))
  })
})

describe('validateOutput', () => {
  it('accepts the defaults and every preset', () => {
    for (const preset of [15, 30, 45, 60]) {
      assert.equal(validateOutput(output({ durationPreset: preset })).valid, true, String(preset))
    }
  })

  it('enforces custom duration limits and whole seconds', () => {
    assert.equal(validateOutput(output({ durationPreset: 'custom', customDuration: 5 })).valid, true)
    assert.equal(validateOutput(output({ durationPreset: 'custom', customDuration: 300 })).valid, true)
    assert.ok(validateOutput(output({ durationPreset: 'custom', customDuration: 4 })).errors.duration)
    assert.ok(validateOutput(output({ durationPreset: 'custom', customDuration: 301 })).errors.duration)
    assert.ok(validateOutput(output({ durationPreset: 'custom', customDuration: -10 })).errors.duration)
    assert.ok(validateOutput(output({ durationPreset: 'custom', customDuration: 12.5 })).errors.duration)
    assert.ok(validateOutput(output({ durationPreset: 'custom', customDuration: NaN })).errors.duration)
  })

  it('rejects unknown presets, ratios, resolutions, frame rates and formats', () => {
    assert.ok(validateOutput(output({ durationPreset: 20 })).errors.duration)
    assert.ok(validateOutput(output({ aspectRatio: '4:3' })).errors.aspectRatio)
    assert.ok(validateOutput(output({ resolution: '4k' })).errors.resolution)
    assert.ok(validateOutput(output({ fps: 60 })).errors.fps)
    assert.ok(validateOutput(output({ format: 'mov' })).errors.format)
  })
})

describe('getFrameSize', () => {
  it('returns even dimensions for every ratio and resolution', () => {
    assert.deepEqual(getFrameSize('9:16', '1080p'), { width: 1080, height: 1920 })
    assert.deepEqual(getFrameSize('16:9', '1080p'), { width: 1920, height: 1080 })
    assert.deepEqual(getFrameSize('1:1', '1080p'), { width: 1080, height: 1080 })
    assert.deepEqual(getFrameSize('9:16', '720p'), { width: 720, height: 1280 })
    assert.deepEqual(getFrameSize('16:9', '720p'), { width: 1280, height: 720 })
    assert.deepEqual(getFrameSize('1:1', '720p'), { width: 720, height: 720 })
  })

  it('returns null for unknown options', () => {
    assert.equal(getFrameSize('4:3', '1080p'), null)
    assert.equal(getFrameSize('16:9', '8k'), null)
  })
})

describe('duration maths', () => {
  it('counts frames at 30 FPS', () => {
    assert.equal(getFrameCount(30), 900)
    assert.equal(getFrameCount(15.5), 465)
    assert.equal(getFrameCount(0), 0)
    assert.equal(getFrameCount(-5), 0)
    assert.equal(getFrameCount(NaN), 0)
  })

  it('averages seconds per photo', () => {
    assert.equal(averageSecondsPerPhoto(30, 10), 3)
    assert.equal(averageSecondsPerPhoto(30, 0), 0)
    assert.equal(averageSecondsPerPhoto(-1, 5), 0)
  })
})

describe('normalizeOutput', () => {
  it('repairs invalid stored values', () => {
    const repaired = normalizeOutput({ durationPreset: 99, aspectRatio: 'x', resolution: 'y', fps: 12, format: 'gif', customDuration: 'abc' })
    assert.equal(repaired.durationPreset, DEFAULT_OUTPUT.durationPreset)
    assert.equal(repaired.aspectRatio, DEFAULT_OUTPUT.aspectRatio)
    assert.equal(repaired.resolution, DEFAULT_OUTPUT.resolution)
    assert.equal(repaired.fps, 30)
    assert.equal(repaired.format, 'mp4')
    assert.equal(repaired.customDuration, DEFAULT_OUTPUT.customDuration)
  })

  it('keeps valid custom settings', () => {
    const kept = normalizeOutput({ durationPreset: 'custom', customDuration: 42, aspectRatio: '1:1', resolution: '720p' })
    assert.equal(kept.durationPreset, 'custom')
    assert.equal(kept.customDuration, 42)
    assert.equal(kept.aspectRatio, '1:1')
    assert.equal(kept.resolution, '720p')
  })
})
