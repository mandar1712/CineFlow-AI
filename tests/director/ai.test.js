// The AI director's answer is untrusted. These tests check that every value is held to the
// fixed vocabulary and its limits, and that whatever the AI returns, the plan stays valid.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createProject, normalizeProject } from '../../shared/project.js'
import { LOOKS, validatePlan } from '../../shared/plan.js'
import { AI_LIMITS, AI_OUTPUT_SCHEMA, AI_SETTINGS, cleanText, interpretAiResult, interpretationFromPlan } from '../../shared/director/aiDirectives.js'
import { generatePlan } from '../../shared/director/planner.js'
import { regenerateSection, setVideoSettings, EditError } from '../../shared/director/edit.js'

function makeProject({ photos = 12, duration = 30, instructions = '', music = 120 } = {}) {
  const base = createProject({ id: 'p1', now: 1, name: 'AI test' })
  return normalizeProject({
    ...base,
    output: { ...base.output, durationPreset: 'custom', customDuration: duration },
    director: { ...base.director, instructions },
    photos: Array.from({ length: photos }, (_, i) => ({ id: `photo-${i}`, name: `${i}.jpg`, size: 1000 + i, width: 4000, height: 3000 })),
    music: music ? { id: 'music-1', name: 'song.mp3', size: 1, duration: music } : null,
  })
}

const answer = (settings = [], titles = [], notes = []) => ({ settings, titles, notes })
const s = (setting, value, source = 'test') => ({ setting, value: String(value), source })

/** Representative values for a setting: every option, or the limits and the middle of a range. */
function valuesFor(spec, duration) {
  if (spec.kind === 'enum') return spec.values
  if (spec.kind === 'bool') return ['true', 'false']
  const min = typeof spec.min === 'function' ? spec.min(duration) : spec.min
  const max = typeof spec.max === 'function' ? spec.max(duration) : spec.max
  return [min, (min + max) / 2, max].map((v) => String(Math.round(v * 1000) / 1000))
}

describe('AI output schema', () => {
  it('lists every setting of the vocabulary and closes every object', () => {
    assert.deepEqual(AI_OUTPUT_SCHEMA.properties.settings.items.properties.setting.enum, Object.keys(AI_SETTINGS))
    const walk = (node) => {
      if (node?.type === 'object') {
        assert.equal(node.additionalProperties, false)
        assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort())
        Object.values(node.properties).forEach(walk)
      }
      if (node?.type === 'array') walk(node.items)
    }
    walk(AI_OUTPUT_SCHEMA)
  })
})

describe('interpretAiResult — valid answers', () => {
  it('every setting and value in the vocabulary produces a valid plan', () => {
    for (const duration of [8, 30, 120]) {
      const project = makeProject({ duration, music: duration + 30 })
      for (const [name, spec] of Object.entries(AI_SETTINGS)) {
        for (const value of valuesFor(spec, duration)) {
          const interpretation = interpretAiResult(answer([s(name, value)]), { duration, instructions: '' })
          assert.equal(interpretation.accepted.settings.length, 1, `${name}=${value} accepted`)
          const plan = generatePlan(project, { interpretation, now: 1 })
          assert.deepEqual(validatePlan(plan, { project }).errors, [], `${name}=${value} at ${duration}s`)
        }
      }
    }
  })

  it('combined settings shape the plan like the rule-based director would', () => {
    const project = makeProject({ duration: 30 })
    const interpretation = interpretAiResult(
      answer([
        s('opening.pace', 'slow'),
        s('buildUp.requested', 'true'),
        s('buildUp.transition', 'wipe'),
        s('drop.at', '15'),
        s('drop.transition', 'flash'),
        s('look', 'teal-orange'),
        s('vignette', '0.5'),
        s('grain', '0.3'),
        s('letterbox', 'true'),
      ]),
      { duration: 30, instructions: '' },
    )
    const plan = generatePlan(project, { interpretation, now: 1 })
    assert.deepEqual(validatePlan(plan, { project }).errors, [])
    assert.deepEqual(plan.sections.map((x) => x.type), ['opening', 'build-up', 'drop', 'ending'])
    assert.equal(plan.sections.find((x) => x.type === 'drop').start, 15)
    const drop = plan.sections.find((x) => x.type === 'drop').id
    const buildUp = plan.sections.find((x) => x.type === 'build-up').id
    assert.ok(plan.clips.filter((c) => c.section === drop).slice(1).every((c) => c.transition.type === 'fade-white'))
    assert.ok(plan.clips.filter((c) => c.section === buildUp).every((c) => c.transition.type.startsWith('wipe-')))
    assert.equal(plan.video.look, 'teal-orange')
    assert.equal(plan.video.vignette, 0.5)
    assert.equal(plan.video.grain, 0.3)
    assert.equal(plan.video.letterbox, true)
    assert.ok(interpretation.understood.some((u) => u.text === 'Drop at 0:15'))
  })

  it('accepts a title only when its text is in the user instructions', () => {
    const instructions = 'Add the title “Summer in Lisbon” at the start and "the end" at the end.'
    const result = interpretAiResult(
      answer([], [
        { text: 'summer in lisbon', position: 'start', time: 0, source: '' },
        { text: 'The End', position: 'end', time: 0, source: '' },
        { text: 'Subscribe for more', position: 'start', time: 0, source: '' },
        { text: 'Summer in Lisbon', position: 'at-time', time: 999, source: '' },
      ]),
      { duration: 30, instructions },
    )
    assert.deepEqual(result.directives.titles.map((t) => [t.text, t.at]), [['summer in lisbon', 'start'], ['The End', 'end'], ['Summer in Lisbon', 'start']])
    assert.ok(result.notes.some((n) => n.message.includes('Subscribe for more') && n.message.includes('not in your instructions')))
    assert.ok(result.notes.some((n) => n.message.includes('outside the video')))
  })
})

describe('interpretAiResult — untrusted answers', () => {
  it('drops unknown settings, invalid values and out-of-range numbers, and says so', () => {
    const result = interpretAiResult(
      answer([
        s('rm -rf /', 'x'),
        s('__proto__', 'polluted'),
        s('constructor', 'x'),
        s('video.filter', 'drawtext=textfile=C\\:/Windows/win.ini'),
        s('vignette', '5'),
        s('grain', 'NaN'),
        s('global.holdEach', '-3'),
        s('drop.at', '9999'),
        s('look', '; del *'),
        s('opening.pace', 'accelerating'),
        s('letterbox', 'yes'),
        s('contrast', '1e9'),
        s('brightness', '0x10'),
        s('saturation', '1.2'),
      ]),
      { duration: 30, instructions: '' },
    )
    assert.deepEqual(result.accepted.settings.map((x) => x.setting), ['saturation'])
    assert.equal(result.directives.effects.vignette, null)
    assert.equal(result.directives.global.holdEach, null)
    assert.equal(result.directives.drop.requested, false)
    assert.equal(result.directives.letterbox, null)
    assert.equal({}.polluted, undefined)
    assert.ok(result.notes.some((n) => n.message === '4 unknown settings were ignored.'))
    assert.ok(result.notes.some((n) => n.message.includes('vignette was outside the allowed range')))
    assert.equal(result.notes.filter((n) => n.type === 'ambiguous').length, 9)
  })

  it('survives answers of the wrong shape', () => {
    for (const raw of [null, 42, 'text', [], { settings: 'all' }, { settings: [null, 1, 'x', { setting: 5 }] }, { titles: [{ text: 42 }] }, { notes: [{ type: 'evil', message: 'x' }] }]) {
      const result = interpretAiResult(raw, { duration: 30, instructions: '' })
      assert.deepEqual(result.accepted, { settings: [], titles: [] })
      assert.ok(result.notes.every((n) => ['unsupported', 'ambiguous', 'info'].includes(n.type)))
      const project = makeProject()
      assert.deepEqual(validatePlan(generatePlan(project, { interpretation: result, now: 1 }), { project }).errors, [])
    }
  })

  it('limits the number and length of everything it keeps', () => {
    const many = Array.from({ length: 200 }, () => s('look', 'warm', 'x'.repeat(5000)))
    const notes = Array.from({ length: 100 }, () => ({ type: 'info', message: 'y'.repeat(5000), source: 'z' }))
    const result = interpretAiResult(answer(many, [], notes), { duration: 30, instructions: '' })
    assert.equal(result.accepted.settings.length, 1, 'repeated settings collapse to the last one')
    assert.ok(result.accepted.settings[0].source.length <= AI_LIMITS.source)
    assert.ok(result.notes.some((n) => n.message.includes(`only the first ${AI_LIMITS.settings}`)))
    const aiNotes = result.notes.filter((n) => n.source === 'z')
    assert.equal(aiNotes.length, AI_LIMITS.notes)
    assert.ok(aiNotes.every((n) => n.message.length <= AI_LIMITS.message))
  })

  it('strips control characters, separators and bidi overrides from text', () => {
    assert.equal(cleanText('a\u0000b\u0007c‮d e​f\r\ng', 100), 'a b c d e f g')
    const result = interpretAiResult(answer([], [{ text: 'Hello\u0000‮ World', position: 'start', time: 0, source: '' }]), { duration: 30, instructions: 'show "Hello World"' })
    assert.equal(result.directives.titles[0].text, 'Hello World')
  })

  it('re-checks the settings stored in a saved AI plan', () => {
    const project = makeProject()
    const interpretation = interpretAiResult(answer([s('global.transition', 'wipe')]), { duration: 30, instructions: '' })
    const plan = { ...generatePlan(project, { interpretation, now: 1 }), generator: { type: 'ai', inputsKey: '' }, interpretation: { ai: { settings: [{ setting: 'global.transition', value: 'wipe' }, { setting: 'vignette', value: 7 }, { setting: 'evil', value: 'x' }], titles: [{ text: 'Injected', at: 'start' }] } } }
    const again = interpretationFromPlan(plan, { duration: 30, instructions: '' })
    assert.deepEqual(again.accepted.settings.map((x) => x.setting), ['global.transition'])
    assert.deepEqual(again.accepted.titles, [])
    assert.equal(interpretationFromPlan({ ...plan, generator: { type: 'rule-based' } }, { duration: 30, instructions: '' }), null)
  })

  it('regenerating a section of an AI plan keeps the AI choices', () => {
    // The instructions say crossfades; the AI chose wipes. Regeneration must keep wipes.
    const project = makeProject({ instructions: 'Use crossfades.' })
    const interpretation = interpretAiResult(answer([s('global.transition', 'wipe')]), { duration: 30, instructions: project.director.instructions })
    const generated = generatePlan(project, { interpretation, now: 1 })
    const plan = { ...generated, generator: { ...generated.generator, type: 'ai' }, interpretation: { ...generated.interpretation, ai: interpretation.accepted } }
    const section = plan.sections.find((x) => x.type === 'custom') ?? plan.sections[1]
    const next = regenerateSection(plan, project, section.id)
    const clips = next.clips.filter((c) => c.section === section.id).slice(1)
    assert.ok(clips.length > 0)
    assert.ok(clips.every((c) => c.transition.type.startsWith('wipe-')), clips.map((c) => c.transition.type).join(','))
  })
})

describe('setVideoSettings', () => {
  const project = makeProject()
  const plan = generatePlan(project, { now: 1 })

  it('changes look, vignette, grain, colour, letterbox and fades, clamped to the limits', () => {
    const next = setVideoSettings(plan, { look: 'vintage', vignette: 3, grain: 0.33, saturation: 5, brightness: -2, contrast: '1.2', letterbox: 1, fadeIn: 0.8, fadeOut: 99 }, project)
    assert.deepEqual(validatePlan(next, { project }).errors, [])
    assert.equal(next.video.look, 'vintage')
    assert.equal(next.video.vignette, 1)
    assert.equal(next.video.grain, 0.33)
    assert.deepEqual(next.video.adjustments, { brightness: -0.5, contrast: 1.2, saturation: 2 })
    assert.equal(next.video.letterbox, true)
    assert.equal(next.video.fadeIn, 0.8)
    assert.equal(next.video.fadeOut, 10)
    assert.equal(next.generator.edited, true)
    assert.equal(plan.video.look, 'none', 'the original plan is not mutated')
  })

  it('rejects unknown settings, looks and non-numbers', () => {
    assert.throws(() => setVideoSettings(plan, { filter: 'x' }, project), EditError)
    assert.throws(() => setVideoSettings(plan, { look: 'sepia' }, project), EditError)
    assert.throws(() => setVideoSettings(plan, { vignette: 'strong' }, project), EditError)
    assert.throws(() => setVideoSettings(plan, { grain: '' }, project), EditError)
  })

  it('every look is a valid plan value', () => {
    for (const look of LOOKS) assert.deepEqual(validatePlan(setVideoSettings(plan, { look: look.id }, project), { project }).errors, [])
  })
})
