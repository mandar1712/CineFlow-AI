import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseInstructions } from '../../shared/director/parse.js'
import { findDurations, findTime, formatTimecode } from '../../shared/director/time.js'
import { BUILT_IN_TEMPLATES } from '../../shared/templates.js'

const parse = (text, duration = 30) => parseInstructions(text, { duration })
const notesOf = (result, type) => result.notes.filter((n) => n.type === type)

describe('time expressions', () => {
  it('reads timecodes, units and number words', () => {
    assert.equal(findTime('drop at 0:15'), 15)
    assert.equal(findTime('after 1:05'), 65)
    assert.equal(findTime('for 3 seconds'), 3)
    assert.equal(findTime('for 1.5 sec'), 1.5)
    assert.equal(findTime('for two seconds'), 2)
    assert.equal(findTime('nothing here'), null)
    assert.deepEqual(findDurations('hold 3s then 2 seconds'), [3, 2])
    assert.equal(formatTimecode(75.5), '1:15.5')
    assert.equal(formatTimecode(9.985), '0:10', 'tenths carry into the seconds')
    assert.equal(formatTimecode(59.96), '1:00')
    assert.equal(formatTimecode(12.04), '0:12')
  })
})

describe('parseInstructions — the core example', () => {
  it('understands "Start slowly, then create a powerful beat drop with fast photo transitions."', () => {
    const { directives: d, notes } = parse('Start slowly, then create a powerful beat drop with fast photo transitions.')
    assert.equal(d.opening.pace, 'slow')
    assert.equal(d.drop.requested, true)
    assert.equal(d.drop.pace, 'fast')
    assert.equal(d.drop.transitionSpeed, 'quick')
    assert.equal(notesOf({ notes }, 'unsupported').length, 0)
    assert.ok(notes.some((n) => n.type === 'info' && n.message.includes('No time given for the drop')))
  })
})

describe('parseInstructions — timing', () => {
  it('reads drop timestamps and relative positions', () => {
    assert.equal(parse('Build up gradually and put the drop at around 0:15.').directives.drop.at, 15)
    assert.equal(parse('Drop halfway through').directives.drop.relative, 0.5)
    assert.equal(parse('the drop comes after 12 seconds').directives.drop.at, 12)
  })

  it('rejects timestamps after the end of the video', () => {
    const result = parse('Drop at 0:45.')
    assert.equal(result.directives.drop.at, null)
    assert.ok(notesOf(result, 'ambiguous').some((n) => n.message.includes('after the end')))
    assert.ok(!result.notes.some((n) => n.message.includes('No time given')), 'no redundant auto-placement note')
  })

  it('reads first/last N seconds and holds', () => {
    const a = parse('Keep the first 5 seconds slow. Speed up in the last 10 seconds.')
    assert.equal(a.directives.opening.until, 5)
    assert.equal(a.directives.opening.pace, 'slow')
    assert.equal(a.directives.ending.from, 20)
    assert.equal(a.directives.ending.pace, 'faster')
    const b = parse('Hold the first photo for 3 seconds and hold the last photo for 2.5 seconds.')
    assert.equal(b.directives.opening.holdFirst, 3)
    assert.equal(b.directives.ending.holdLast, 2.5)
    assert.equal(parse('Show each photo for 2 seconds').directives.global.holdEach, 2)
  })

  it('reports a build-up and an accelerating pace', () => {
    const { directives: d } = parse('Build up gradually and put the drop at around 0:15.')
    assert.equal(d.buildUp.requested, true)
    assert.equal(d.buildUp.pace, 'accelerating')
  })
})

describe('parseInstructions — scoping', () => {
  it('applies "before the drop" and "after it" to the right sections', () => {
    const { directives: d } = parse('Use slow zooms before the drop and quick slides after it.')
    assert.equal(d.opening.motion, 'zoom-in')
    assert.equal(d.opening.motionIntensity, 'low')
    assert.equal(d.opening.pace, null, '"slow zooms" describes motion, not pace')
    assert.equal(d.drop.transition, 'slide')
    assert.equal(d.drop.pace, 'fast')
  })

  it('treats "from the start" and "throughout" as the whole video', () => {
    assert.equal(parse('Fast cuts on every beat from the start').directives.global.pace, 'fast')
    assert.equal(parse('keep a gentle pace throughout').directives.global.pace, 'slow')
  })

  it('separates fades of the whole video from crossfades between photos', () => {
    const { directives: d } = parse('Open with a slow fade from black. Use soft fades between photos. End with a fade to black.')
    assert.equal(d.opening.fadeFromBlack, true)
    assert.equal(d.opening.fadeInDuration, 2)
    assert.equal(d.global.transition, 'crossfade')
    assert.equal(d.ending.style, 'fade-out')
  })

  it('distinguishes zoom motion from zoom transitions', () => {
    assert.equal(parse('Zoom in on every photo').directives.global.motion, 'zoom-in')
    assert.equal(parse('Use zoom transitions').directives.global.transition, 'zoom')
    assert.equal(parse('Use zoom transitions').directives.global.motion, null)
  })

  it('reads endings', () => {
    assert.equal(parse('End on a hard cut').directives.ending.style, 'hard-cut')
    assert.equal(parse('finish on a fade out').directives.ending.style, 'fade-out')
  })
})

describe('parseInstructions — look, titles, audio, sync', () => {
  it('extracts quoted titles with their position', () => {
    const a = parse("Add the title 'Summer 2026' at the start.")
    assert.deepEqual(a.directives.titles.map((t) => [t.text, t.at]), [['Summer 2026', 'start']])
    const b = parse('Show the text “The End” at the end')
    assert.deepEqual(b.directives.titles.map((t) => [t.text, t.at]), [['The End', 'end']])
    const c = parse('Add a caption "Goa" at 0:10')
    assert.equal(c.directives.titles[0].at, 10)
  })

  it('asks for the text when a title has none', () => {
    const result = parse('Add a title at the start')
    assert.equal(result.directives.titles.length, 0)
    assert.ok(notesOf(result, 'ambiguous').some((n) => n.message.includes('Put it in quotes')))
  })

  it('reads letterbox, colour looks and music instructions', () => {
    const { directives: d } = parse('Make it black and white with cinematic bars. Start the music at 0:20. Fade the music out.')
    assert.equal(d.letterbox, true)
    assert.equal(d.adjustments.saturation, 0)
    assert.equal(d.audio.startOffset, 20)
    assert.equal(d.audio.fadeOut, 2.5)
  })

  it('reads beat-sync requests', () => {
    assert.equal(parse('Cut on the beat').directives.sync, 'strict')
    assert.equal(parse('roughly follow the beat, in sync with the music').directives.sync, 'relaxed')
  })
})

describe('parseInstructions — honesty about limits', () => {
  it('reports unsupported features with specific explanations', () => {
    const result = parse('Add slow motion. Focus on the faces. Add some sound effects and a VHS glitch.')
    const messages = notesOf(result, 'unsupported').map((n) => n.message).join(' | ')
    assert.match(messages, /Slow motion/)
    assert.match(messages, /recognise faces/)
    assert.match(messages, /Sound effects/)
    assert.match(messages, /visual effect is not available/)
  })

  it('reports clauses it does not understand and vague requests', () => {
    const result = parse('Make it look amazing. Wobble the photos like jelly.')
    assert.ok(notesOf(result, 'ambiguous').some((n) => n.message.includes('too general')))
    assert.ok(notesOf(result, 'unsupported').some((n) => n.message.includes('Not understood') && n.message.includes('jelly')))
  })

  it('flags conflicting instructions and keeps the later one', () => {
    const result = parse('Start slowly. Start fast.')
    assert.equal(result.directives.opening.pace, 'fast')
    assert.ok(notesOf(result, 'ambiguous').some((n) => n.message.includes('Conflicting')))
  })

  it('handles empty instructions', () => {
    const result = parse('')
    assert.equal(result.understood.length, 0)
    assert.equal(result.notes.length, 0)
  })

  it('understands every built-in template without "not understood" notes', () => {
    for (const template of BUILT_IN_TEMPLATES) {
      const result = parse(template.director.instructions, template.output.durationPreset)
      assert.ok(result.understood.length > 0, template.id)
      assert.deepEqual(notesOf(result, 'unsupported'), [], `${template.id}: ${JSON.stringify(result.notes)}`)
    }
  })
})

describe('parseInstructions — looks, vignette, grain and new transitions (Phase 7)', () => {
  it('reads colour looks', () => {
    const cases = [
      ['Warm golden tones throughout', 'warm'],
      ['Give it cooler tones', 'cool'],
      ['A vintage, nostalgic feel', 'vintage'],
      ['Film noir please', 'noir'],
      ['Teal and orange colour grade', 'teal-orange'],
    ]
    for (const [text, look] of cases) assert.equal(parse(text).directives.effects.look, look, text)
    assert.equal(parse('Make it cool').directives.effects.look, null, '"cool" alone is too vague to be a look')
  })

  it('reads vignette and grain strength, including "no"', () => {
    assert.equal(parse('Add a vignette').directives.effects.vignette, 0.5)
    assert.equal(parse('Add a subtle vignette').directives.effects.vignette, 0.3)
    assert.equal(parse('Add a strong vignette').directives.effects.vignette, 0.85)
    assert.equal(parse('No vignette').directives.effects.vignette, 0)
    assert.equal(parse('Add film grain').directives.effects.grain, 0.45)
    assert.equal(parse('Light film grain').directives.effects.grain, 0.25)
    assert.equal(parse('Heavy grain').directives.effects.grain, 0.75)
    assert.equal(parse('Without grain').directives.effects.grain, 0)
  })

  it('does not mistake effect strength words for pace', () => {
    const result = parse('Warm golden tones with a soft vignette and light film grain.')
    assert.equal(result.directives.global.pace, null)
    assert.equal(notesOf(result, 'unsupported').length, 0)
  })

  it('reads wipe, circle and flash transitions per section', () => {
    const result = parse('Build up with wipe transitions, then flash to white on the beat drop, and circle reveals at the end.')
    assert.equal(result.directives.buildUp.transition, 'wipe')
    assert.equal(result.directives.drop.transition, 'flash')
    assert.equal(result.directives.ending.transition, 'circle')
    assert.equal(result.directives.sync, null, '"on the beat drop" is about the drop, not a beat-sync request')
    assert.equal(parse('Slide between photos').directives.global.transition, 'slide')
  })

  it('still reports effects it cannot do', () => {
    for (const text of ['Add a VHS glitch effect', 'Use a LUT', 'Add lens flares']) {
      assert.equal(notesOf(parse(text), 'unsupported').length, 1, text)
    }
  })
})
