import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createProject, normalizeProject } from '../shared/project.js'
import { PLAN_VERSION, clipDuration, planOutputFor, roundTime, validatePlan } from '../shared/plan.js'

// A 10-second, 9:16 1080p project with four photos and a 60 s track.
const project = normalizeProject({
  ...createProject({ id: 'p1', now: 1, name: 'Plan test' }),
  output: { durationPreset: 'custom', customDuration: 10, aspectRatio: '9:16', resolution: '1080p', fps: 30, format: 'mp4' },
  photos: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: `${id}.jpg`, size: 1, width: 4000, height: 3000 })),
  music: { id: 'm1', name: 'song.mp3', size: 1, duration: 60 },
})

/** Lays clips out back to back; clip i overlaps clip i-1 by its transition duration. */
function layout(durations, { type = 'crossfade', overlap = 0.5 } = {}) {
  let cursor = 0
  return durations.map((d, i) => {
    const t = i === 0 ? { type: 'cut', duration: 0 } : { type, duration: type === 'cut' ? 0 : overlap }
    const start = i === 0 ? 0 : roundTime(cursor - t.duration)
    const end = roundTime(start + d)
    cursor = end
    return { id: `clip-${i}`, photoId: ['a', 'b', 'c', 'd'][i % 4], start, end, section: 'main', transition: t, motion: { type: 'ken-burns', intensity: 0.5 } }
  })
}

function makePlan(patch = {}) {
  return {
    version: PLAN_VERSION,
    generator: { type: 'rule-based', version: '1' },
    output: planOutputFor(project),
    sections: [{ id: 'main', type: 'opening', start: 0, end: 10 }],
    clips: layout([3, 3, 3, 2.5]), // 11.5 s of clips minus 3 × 0.5 s overlap = 10 s
    video: { fadeIn: 0.5, fadeOut: 1, letterbox: false },
    audio: { musicId: 'm1', startOffset: 0, fadeIn: 0.5, fadeOut: 1.5, volume: 1 },
    overlays: [],
    ...patch,
  }
}

const errorPaths = (result) => result.errors.map((e) => e.path)
const hasError = (result, fragment) => result.errors.some((e) => `${e.path} ${e.message}`.includes(fragment))

describe('validatePlan — valid plans', () => {
  it('accepts a well-formed crossfade timeline', () => {
    const result = validatePlan(makePlan(), { project })
    assert.deepEqual(result.errors, [])
    assert.equal(result.valid, true)
  })

  it('accepts hard cuts with no overlap', () => {
    const result = validatePlan(makePlan({ clips: layout([2.5, 2.5, 2.5, 2.5], { type: 'cut' }) }), { project })
    assert.deepEqual(result.errors, [])
  })

  it('accepts beats, overlays and planner notes', () => {
    const plan = makePlan({
      beats: { bpm: 120, estimated: true, positions: [0.5, 1, 1.5, 2] },
      overlays: [{ id: 'o1', type: 'text', text: 'Summer 2026', start: 0, end: 3, position: 'center', size: 'large' }],
      notes: [{ type: 'unsupported', message: 'Slow motion is not supported.' }],
    })
    assert.deepEqual(validatePlan(plan, { project }).errors, [])
  })

  it('works without project context', () => {
    assert.equal(validatePlan(makePlan()).valid, true)
  })
})

describe('validatePlan — durations', () => {
  it('computes clip durations', () => {
    assert.equal(clipDuration({ start: 2.5, end: 5.5 }), 3)
  })

  it('rejects negative and zero clip durations', () => {
    const clips = makePlan().clips
    clips[1] = { ...clips[1], end: clips[1].start - 1 }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'negative or zero'))
  })

  it('rejects a timeline that is shorter or longer than the output', () => {
    assert.ok(hasError(validatePlan(makePlan({ clips: layout([3, 3, 3, 2]) })), 'must end at 10s'))
    const longer = layout([3, 3, 3, 3])
    assert.ok(hasError(validatePlan(makePlan({ clips: longer })), 'ends after the video'))
  })

  it('rejects a plan duration that differs from the project', () => {
    const plan = makePlan({ output: { ...planOutputFor(project), duration: 12 } })
    assert.ok(hasError(validatePlan(plan, { project }), 'does not match the project duration'))
  })

  it('rejects out-of-range durations and bad frame sizes', () => {
    assert.ok(errorPaths(validatePlan(makePlan({ output: { ...planOutputFor(project), duration: 2 } }))).includes('output.duration'))
    assert.ok(errorPaths(validatePlan(makePlan({ output: { ...planOutputFor(project), width: 1081 } }))).includes('output.width'))
  })
})

describe('validatePlan — references', () => {
  it('rejects photos that are not in the project', () => {
    const clips = makePlan().clips
    clips[2] = { ...clips[2], photoId: 'ghost' }
    assert.ok(hasError(validatePlan(makePlan({ clips }), { project }), 'not in the project'))
  })

  it('rejects unknown sections and music', () => {
    const clips = makePlan().clips
    clips[0] = { ...clips[0], section: 'nope' }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'Unknown section'))
    assert.ok(hasError(validatePlan(makePlan({ audio: { ...makePlan().audio, musicId: 'other' } }), { project }), 'music that is not in the project'))
  })

  it('rejects duplicate clip ids', () => {
    const clips = makePlan().clips
    clips[1] = { ...clips[1], id: 'clip-0' }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'Duplicate clip id'))
  })
})

describe('validatePlan — transitions', () => {
  it('rejects gaps between clips', () => {
    const clips = makePlan().clips
    clips[1] = { ...clips[1], start: clips[0].end + 0.5, end: clips[0].end + 3.5 }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'Gap of 0.5s'))
  })

  it('requires the overlap to equal the transition duration', () => {
    const clips = makePlan().clips
    clips[1] = { ...clips[1], transition: { type: 'crossfade', duration: 1 } }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'overlap must equal'))
  })

  it('rejects a clip too short for both of its transitions (triple overlap)', () => {
    // Middle clip lasts 1 s but needs 0.6 s in + 0.6 s out.
    const clips = layout([4, 1, 6.2], { overlap: 0.6 })
    const result = validatePlan(makePlan({ clips: clips.map((c) => ({ ...c, photoId: 'a' })) }))
    assert.ok(hasError(result, 'too short for its incoming and outgoing'), JSON.stringify(result.errors))
  })

  it('rejects transitions on the first clip, cuts with duration and unknown types', () => {
    const clips = makePlan().clips
    clips[0] = { ...clips[0], transition: { type: 'crossfade', duration: 0.5 } }
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'nothing to transition from'))

    const cutClips = layout([2.5, 2.5, 2.5, 2.5], { type: 'cut' })
    cutClips[1] = { ...cutClips[1], transition: { type: 'cut', duration: 0.5 } }
    assert.ok(hasError(validatePlan(makePlan({ clips: cutClips })), 'A cut has no duration'))

    const weird = makePlan().clips
    weird[1] = { ...weird[1], transition: { type: 'spin', duration: 0.5 } }
    assert.ok(hasError(validatePlan(makePlan({ clips: weird })), 'Unknown transition type'))
  })

  it('rejects transitions longer than the limit', () => {
    const clips = layout([5, 5, 5], { overlap: 3.5 })
    assert.ok(hasError(validatePlan(makePlan({ clips })), 'Transition duration must be between'))
  })
})

describe('validatePlan — audio, beats, overlays, sections', () => {
  it('rejects a music offset that leaves too little music', () => {
    const plan = makePlan({ audio: { ...makePlan().audio, startOffset: 55 } })
    assert.ok(hasError(validatePlan(plan, { project }), 'Only 5s of music remain'))
  })

  it('rejects fades longer than the video and bad volume', () => {
    assert.ok(hasError(validatePlan(makePlan({ audio: { ...makePlan().audio, fadeIn: 6, fadeOut: 6 } })), 'Audio fades are longer'))
    assert.ok(hasError(validatePlan(makePlan({ audio: { ...makePlan().audio, volume: 5 } })), 'Volume'))
  })

  it('rejects unordered or out-of-range beats', () => {
    assert.ok(hasError(validatePlan(makePlan({ beats: { bpm: 120, positions: [1, 0.5] } })), 'increasing order'))
    assert.ok(hasError(validatePlan(makePlan({ beats: { bpm: 120, positions: [11] } })), 'within the video'))
    assert.ok(hasError(validatePlan(makePlan({ beats: { bpm: 1000, positions: [] } })), 'BPM'))
  })

  it('rejects empty, oversized or out-of-range overlays', () => {
    const base = { id: 'o', type: 'text', text: 'Hi', start: 0, end: 2, position: 'top', size: 'small' }
    assert.ok(hasError(validatePlan(makePlan({ overlays: [{ ...base, text: '  ' }] })), 'empty'))
    assert.ok(hasError(validatePlan(makePlan({ overlays: [{ ...base, text: 'x'.repeat(121) }] })), 'limited to 120'))
    assert.ok(hasError(validatePlan(makePlan({ overlays: [{ ...base, end: 12 }] })), 'outside the video'))
    assert.ok(hasError(validatePlan(makePlan({ overlays: [{ ...base, position: 'left' }] })), 'Unknown overlay position'))
  })

  it('rejects overlapping sections', () => {
    const sections = [
      { id: 's1', type: 'opening', start: 0, end: 6 },
      { id: 's2', type: 'drop', start: 5, end: 10 },
    ]
    const clips = makePlan().clips.map((c) => ({ ...c, section: 's1' }))
    assert.ok(hasError(validatePlan(makePlan({ sections, clips })), 'must not overlap'))
  })

  it('rejects non-objects and wrong versions', () => {
    assert.equal(validatePlan(null).valid, false)
    assert.equal(validatePlan([]).valid, false)
    assert.ok(errorPaths(validatePlan(makePlan({ version: 99 }))).includes('version'))
  })
})
