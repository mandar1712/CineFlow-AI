import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ASPECT_RATIOS, RESOLUTIONS, SPEEDS, STYLES, TRANSITIONS } from '../../shared/constants.js'
import { createProject, normalizeProject } from '../../shared/project.js'
import { validatePlan } from '../../shared/plan.js'
import { generatePlan, planInputsKey, PlannerError, snapToBeats } from '../../shared/director/planner.js'
import { MIN_HOLD, slotsFromPlan } from '../../shared/director/layout.js'
import { BUILT_IN_TEMPLATES, findTemplate } from '../../shared/templates.js'

function makeProject({ photos = 12, duration = 30, template = null, instructions, director = {}, output = {}, music = 120 } = {}) {
  const base = createProject({ id: 'p1', now: 1, name: 'Planner test', template })
  return normalizeProject({
    ...base,
    output: { ...base.output, durationPreset: 'custom', customDuration: duration, ...output },
    director: { ...base.director, ...director, ...(instructions != null ? { instructions } : {}) },
    photos: Array.from({ length: photos }, (_, i) => ({ id: `photo-${i}`, name: `${i}.jpg`, size: 1000 + i, width: 4000, height: 3000 })),
    music: music ? { id: 'music-1', name: 'song.mp3', size: 1, duration: music } : null,
  })
}

const holds = (plan) => slotsFromPlan(plan).map((s) => s.hold)
const sum = (values) => values.reduce((a, b) => a + b, 0)
const sectionClips = (plan, type) => {
  const section = plan.sections.find((s) => s.type === type)
  return section ? plan.clips.filter((c) => c.section === section.id) : []
}
const avgHold = (plan, type) => {
  const all = slotsFromPlan(plan)
  const section = plan.sections.find((s) => s.type === type)
  const list = all.filter((s) => s.section === section.id).map((s) => s.hold)
  return sum(list) / list.length
}

function assertSound(plan, project) {
  const result = validatePlan(plan, { project })
  assert.deepEqual(result.errors, [])
  assert.ok(Math.abs(sum(holds(plan)) - plan.output.duration) < 0.01, 'holds add up to the duration')
  assert.ok(holds(plan).every((h) => h >= MIN_HOLD - 1e-6), 'every clip is at least the minimum hold')
  const order = project.photos.map((p) => p.id)
  const used = plan.clips.map((c) => c.photoId)
  assert.deepEqual(used, order.filter((id) => used.includes(id)), 'photos keep the project order')
  assert.equal(new Set(used).size, used.length, 'no photo repeats')
}

describe('generatePlan — always produces a valid plan', () => {
  it('for every style × speed × transition setting', () => {
    for (const style of STYLES) for (const speed of SPEEDS) for (const transitions of TRANSITIONS) {
      const project = makeProject({ director: { style: style.id, speed: speed.id, transitions: transitions.id, instructions: '' } })
      assertSound(generatePlan(project, { now: 0 }), project)
    }
  })

  it('for every template, photo count and duration', () => {
    for (const template of BUILT_IN_TEMPLATES) for (const photos of [2, 3, 7, 25, 80]) for (const duration of [5, 15, 30, 60, 300]) {
      const project = makeProject({ template, photos, duration, music: 400 })
      try {
        assertSound(generatePlan(project, { now: 0 }), project)
      } catch (error) {
        assert.fail(`${template.id} / ${photos} photos / ${duration}s: ${error.message}`)
      }
    }
  })

  it('for every aspect ratio and resolution (frame matches the project)', () => {
    for (const ratio of ASPECT_RATIOS) for (const res of RESOLUTIONS) {
      const project = makeProject({ output: { aspectRatio: ratio.id, resolution: res.id } })
      const plan = generatePlan(project, { now: 0 })
      assertSound(plan, project)
      assert.equal(plan.output.aspectRatio, ratio.id)
    }
  })

  it('refuses fewer than two available photos', () => {
    assert.throws(() => generatePlan(makeProject({ photos: 1 })), PlannerError)
    const missing = makeProject({ photos: 3 })
    missing.photos[0].missing = true
    missing.photos[1].missing = true
    assert.throws(() => generatePlan(missing), /At least 2 available photos/)
  })

  it('skips missing photos and plans without music when there is none', () => {
    const project = makeProject({ photos: 6, music: 0 })
    project.photos[2].missing = true
    const plan = generatePlan(project, { now: 0 })
    assert.ok(!plan.clips.some((c) => c.photoId === 'photo-2'))
    assert.equal(plan.audio.musicId, null)
    assert.ok(plan.notes.some((n) => n.message.includes('no music')))
  })
})

describe('generatePlan — follows the instructions', () => {
  it('slow opening, then a faster drop that starts on a hard cut', () => {
    const project = makeProject({ photos: 20, template: findTemplate('cinematic-drop') })
    const plan = generatePlan(project, { now: 0 })
    assert.deepEqual(plan.sections.map((s) => s.type), ['opening', 'drop', 'ending'])
    assert.ok(avgHold(plan, 'opening') > avgHold(plan, 'drop') * 1.5, 'drop is clearly faster than the opening')
    assert.equal(sectionClips(plan, 'drop')[0].transition.type, 'cut')
    assert.ok(plan.interpretation.decisions.some((d) => d.includes('hard cut')))
  })

  it('places the drop at the requested time with a build-up before it', () => {
    const project = makeProject({ photos: 20, instructions: 'Start slowly, build up gradually and drop at 0:15.' })
    const plan = generatePlan(project, { now: 0 })
    assert.deepEqual(plan.sections.map((s) => s.type), ['opening', 'build-up', 'drop', 'ending'])
    const drop = plan.sections.find((s) => s.type === 'drop')
    assert.ok(Math.abs(drop.start - 15) < 1.5, `drop starts near 0:15 (got ${drop.start})`)
    const build = slotsFromPlan(plan).filter((s) => s.section === plan.sections[1].id).map((s) => s.hold)
    assert.ok(build.length >= 2 && build[0] > build[build.length - 1], 'build-up holds get shorter')
  })

  it('honours first/last holds, letterbox, look, titles, fades and music offset', () => {
    const project = makeProject({
      photos: 10,
      instructions:
        "Open with a fade from black and hold the first photo for 3 seconds. Hold the last photo for 2.5 seconds and end with a slow fade out. Add letterboxing. Make it black and white. Add the title 'Summer' at the start. Start the music at 0:20.",
    })
    const plan = generatePlan(project, { now: 0 })
    const h = holds(plan)
    assert.ok(Math.abs(h[0] - 3) < 0.01, `first hold ${h[0]}`)
    assert.ok(Math.abs(h[h.length - 1] - 2.5) < 0.01, `last hold ${h[h.length - 1]}`)
    assert.equal(plan.video.letterbox, true)
    assert.equal(plan.video.adjustments.saturation, 0)
    assert.ok(plan.video.fadeIn >= 1)
    assert.ok(plan.video.fadeOut >= 1.5)
    assert.equal(plan.overlays[0].text, 'Summer')
    assert.equal(plan.audio.startOffset, 20)
  })

  it('ends on a hard cut with no fade when asked', () => {
    const plan = generatePlan(makeProject({ instructions: 'End on a hard cut.' }), { now: 0 })
    assert.equal(plan.video.fadeOut, 0)
  })

  it('uses the requested transitions and motion', () => {
    const slides = generatePlan(makeProject({ instructions: 'Use slide transitions and Ken Burns motion.' }), { now: 0 })
    assert.ok(slides.clips.slice(1).every((c) => c.transition.type.startsWith('slide')))
    assert.ok(slides.clips.every((c) => c.motion.type === 'ken-burns'))
    const still = generatePlan(makeProject({ instructions: 'Keep the photos still with hard cuts.' }), { now: 0 })
    assert.ok(still.clips.every((c) => c.motion.type === 'none' && c.transition.type === 'cut'))
  })

  it('shows each photo for an exact length when asked', () => {
    const plan = generatePlan(makeProject({ photos: 15, instructions: 'Show each photo for 2 seconds' }), { now: 0 })
    assert.ok(holds(plan).every((h) => Math.abs(h - 2) < 0.01), holds(plan).join(' '))
  })

  it('moves a music offset that would leave too little music', () => {
    const plan = generatePlan(makeProject({ music: 40, instructions: 'Start the music at 0:30.' }), { now: 0 })
    assert.equal(plan.audio.startOffset, 10)
    assert.ok(plan.notes.some((n) => n.type === 'ambiguous' && n.message.includes('too little music')))
  })

  it('carries parser notes into the plan', () => {
    const plan = generatePlan(makeProject({ instructions: 'Add slow motion.' }), { now: 0 })
    assert.ok(plan.notes.some((n) => n.type === 'unsupported' && n.message.includes('Slow motion')))
  })
})

describe('generatePlan — photo counts and pacing notes', () => {
  it('uses every photo once when they fit', () => {
    const plan = generatePlan(makeProject({ photos: 40, duration: 30 }), { now: 0 })
    assert.equal(plan.clips.length, 40)
  })

  it('selects an even subset (keeping first and last) when too many photos for the duration', () => {
    const project = makeProject({ photos: 100, duration: 10 })
    const plan = generatePlan(project, { now: 0 })
    assert.equal(plan.clips.length, 20)
    assert.equal(plan.clips[0].photoId, 'photo-0')
    assert.equal(plan.clips[plan.clips.length - 1].photoId, 'photo-99')
    assert.ok(plan.notes.some((n) => n.message.includes('Only 20 of 100 photos')))
  })

  it('explains when photo count forces a pace different from the one requested', () => {
    const tooMany = generatePlan(makeProject({ photos: 40, duration: 30, director: { speed: 'slow' } }), { now: 0 })
    assert.ok(tooMany.notes.some((n) => n.source === 'Pacing' && n.message.includes('faster than the requested pace')))
    const tooFew = generatePlan(makeProject({ photos: 3, duration: 60, director: { speed: 'fast' } }), { now: 0 })
    assert.ok(tooFew.notes.some((n) => n.source === 'Pacing' && n.message.includes('slower than the requested pace')))
  })
})

describe('beats', () => {
  const beats = Array.from({ length: 60 }, (_, i) => i * 0.5) // 120 BPM

  it('without analysis, says beat sync will come later', () => {
    const plan = generatePlan(makeProject({ director: { syncMode: 'strict' } }), { now: 0 })
    assert.ok(plan.notes.some((n) => n.source === 'Beat sync'))
  })

  it('strict sync puts interior cuts on beats', () => {
    const project = makeProject({ photos: 14, director: { syncMode: 'strict' } })
    const plan = generatePlan(project, { now: 0, beats: { bpm: 120, positions: beats } })
    assertSound(plan, project)
    const cuts = slotsFromPlan(plan).reduce((acc, s) => [...acc, acc[acc.length - 1] + s.hold], [0]).slice(1, -1)
    const onBeat = cuts.filter((c) => beats.some((b) => Math.abs(b - c) < 0.01)).length
    assert.ok(onBeat / cuts.length > 0.8, `${onBeat}/${cuts.length} cuts on beats`)
    assert.equal(plan.beats.bpm, 120)
  })

  it('cinematic timing ignores beats', () => {
    const holdsIn = [2.3, 2.3, 2.3]
    assert.deepEqual(snapToBeats(holdsIn, beats, 'cinematic'), holdsIn)
  })

  it('relaxed sync only moves cuts that are already close to a beat', () => {
    const sparse = [2, 10]
    const result = snapToBeats([2.05, 3, 2.95], sparse, 'relaxed')
    assert.ok(Math.abs(result[0] - 2) < 1e-9, 'cut at 2.05 is within the window of the beat at 2.0')
    assert.ok(Math.abs(result[0] + result[1] - 5.05) < 1e-9, 'cut at 5.05 is far from any beat and stays where it is')
    const strict = snapToBeats([2.05, 3, 2.95], sparse, 'strict')
    assert.ok(Math.abs(strict[0] + strict[1] - 5.05) < 1e-9, 'even strict sync never moves a cut further than half its clip')
  })
})

describe('planInputsKey', () => {
  it('changes when inputs change and not otherwise', () => {
    const project = makeProject()
    const key = planInputsKey(project)
    assert.equal(planInputsKey(makeProject()), key)
    assert.notEqual(planInputsKey({ ...project, director: { ...project.director, instructions: 'new' } }), key)
    assert.notEqual(planInputsKey({ ...project, photos: [...project.photos].reverse() }), key)
    assert.equal(planInputsKey({ ...project, name: 'renamed' }), key)
  })
})
