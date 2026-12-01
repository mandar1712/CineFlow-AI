import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeAudio, summarizeAnalysis } from '../../shared/audio/analyze.js'
import {
  alignCutsToBeats,
  cutPoints,
  generatePlan,
  moveCut,
  regenerateSection,
  setClipHold,
  slotsFromPlan,
  snapCutToBeat,
} from '../../shared/director/index.js'
import { validatePlan } from '../../shared/plan.js'
import { createProject, normalizeProject, planInputsKey } from '../../shared/project.js'
import { SR, clickTrack, noise } from '../audio/synth.js'

// 60 s of 120 BPM clicks, quiet for the first 12 s: a clear "drop" at ~12.2 s.
const analysis = { ...analyzeAudio(clickTrack({ bpm: 120, seconds: 60, quietUntil: 12 }), SR), musicId: 'music-1', musicHash: 'abc' }
const noisy = { ...analyzeAudio(noise({ seconds: 60 }), SR), musicId: 'music-1', musicHash: 'abc' }

function makeProject({ instructions = 'Start slowly, then a powerful beat drop.', syncMode = 'strict', photos = 16, duration = 30 } = {}) {
  const base = createProject({ id: 'p1', now: 1, name: 'Beats' })
  return normalizeProject({
    ...base,
    output: { ...base.output, durationPreset: 'custom', customDuration: duration },
    director: { ...base.director, syncMode, instructions },
    photos: Array.from({ length: photos }, (_, i) => ({ id: `photo-${i}`, name: `${i}.jpg`, size: 1, width: 4000, height: 3000 })),
    music: { id: 'music-1', name: 'song.mp3', size: 1, duration: 60, hash: 'abc' },
  })
}

const interiorCuts = (plan) => cutPoints(slotsFromPlan(plan)).slice(1, -1)
const onBeatShare = (plan) => {
  const cuts = interiorCuts(plan)
  return cuts.filter((c) => plan.beats.positions.some((b) => Math.abs(b - c) < 0.002)).length / cuts.length
}

describe('planning with music analysis', () => {
  it('strict sync puts cuts on detected beats and records the beat grid', () => {
    const project = makeProject()
    const plan = generatePlan(project, { analysis, now: 0 })
    assert.deepEqual(validatePlan(plan, { project }).errors, [])
    assert.ok(Math.abs(plan.beats.bpm - 120) < 2)
    assert.ok(onBeatShare(plan) > 0.8, `${Math.round(onBeatShare(plan) * 100)}% of cuts on beats`)
    assert.ok(plan.interpretation.decisions.some((d) => d.includes('aligned to detected beats')))
  })

  it('places an untimed drop on the biggest energy rise', () => {
    const plan = generatePlan(makeProject(), { analysis, now: 0 })
    const drop = plan.sections.find((s) => s.type === 'drop')
    assert.ok(Math.abs(drop.start - 12.2) < 0.1, `drop at ${drop.start}; the loud part starts at 12.2`)
    assert.ok(plan.interpretation.decisions.some((d) => d.includes('biggest energy rise')))
  })

  it('maps beats through the music start offset', () => {
    const plan = generatePlan(makeProject({ instructions: 'Start the music at 0:20. Cut on the beat.' }), { analysis, now: 0 })
    assert.equal(plan.audio.startOffset, 20)
    const expected = analysis.beats.filter((b) => b >= 20 && b <= 50).map((b) => Math.round((b - 20) * 1000) / 1000)
    assert.deepEqual(plan.beats.positions, expected)
  })

  it('ignores beats it is not confident about, and says so', () => {
    const plan = generatePlan(makeProject(), { analysis: noisy, now: 0 })
    assert.equal(plan.beats, undefined)
    assert.ok(plan.notes.some((n) => n.message.includes('not confident')))
  })

  it('cinematic timing shows beats but does not move cuts', () => {
    const project = makeProject({ syncMode: 'cinematic', instructions: 'Start slowly, then a drop at 0:12.' })
    const withAnalysis = generatePlan(project, { analysis, now: 0 })
    const without = generatePlan(project, { now: 0 })
    assert.ok(withAnalysis.beats.positions.length > 10)
    assert.deepEqual(interiorCuts(withAnalysis), interiorCuts(without))
  })

  it('asks for analysis when beat sync is requested but the music has not been analysed', () => {
    const plan = generatePlan(makeProject(), { now: 0 })
    assert.ok(plan.notes.some((n) => n.source === 'Beat sync' && n.message.includes('Step 7')))
  })

  it('marks plans out of date when the analysis changes', () => {
    const project = makeProject()
    const analysed = { ...project, analysisInfo: summarizeAnalysis(analysis) }
    assert.notEqual(planInputsKey(project), planInputsKey(analysed))
  })
})

describe('beat-aware timeline edits', () => {
  const project = makeProject()
  const fresh = () => generatePlan(project, { analysis, now: 0 })

  it('moveCut changes only the two neighbouring clips', () => {
    const plan = fresh()
    const before = slotsFromPlan(plan).map((s) => s.hold)
    const cuts = cutPoints(slotsFromPlan(plan))
    const moved = moveCut(plan, 3, cuts[3] + 0.3, project)
    const after = slotsFromPlan(moved).map((s) => s.hold)
    after.forEach((h, i) => {
      if (i === 2) assert.ok(Math.abs(h - (before[2] + 0.3)) < 0.002)
      else if (i === 3) assert.ok(Math.abs(h - (before[3] - 0.3)) < 0.002)
      else assert.ok(Math.abs(h - before[i]) < 0.002)
    })
    assert.throws(() => moveCut(plan, 3, cuts[2], project), /must stay between/)
    assert.throws(() => moveCut(plan, 0, 1, project), /does not exist/)
  })

  it('refuses to move a cut next to a locked clip', () => {
    const locked = setClipHold(fresh(), 4, 2, project)
    const cuts = cutPoints(slotsFromPlan(locked))
    assert.throws(() => moveCut(locked, 4, cuts[4] + 0.1, project), /locked/)
  })

  it('snaps a single cut to the nearest reachable beat', () => {
    const plan = fresh()
    const cuts = cutPoints(slotsFromPlan(plan))
    const nudged = moveCut(plan, 5, cuts[5] + 0.2, project)
    const snapped = snapCutToBeat(nudged, 5, project)
    const cut = cutPoints(slotsFromPlan(snapped))[5]
    assert.ok(plan.beats.positions.some((b) => Math.abs(b - cut) < 0.002), `cut at ${cut}`)
  })

  it('aligns cuts back onto beats after manual edits, keeping locked durations', () => {
    let plan = setClipHold(fresh(), 2, 2.37, project)
    plan = setClipHold(plan, 9, 1.13, project)
    const before = onBeatShare(plan)
    const aligned = alignCutsToBeats(plan, project)
    assert.ok(onBeatShare(aligned) > before, `${before} → ${onBeatShare(aligned)}`)
    assert.ok(Math.abs(slotsFromPlan(aligned)[2].hold - 2.37) < 0.002, 'locked clip unchanged')
    assert.equal(validatePlan(aligned, { project }).valid, true)
  })

  it('section regeneration stays on the beat', () => {
    const plan = fresh()
    const drop = plan.sections.find((s) => s.type === 'drop')
    const next = regenerateSection(plan, project, drop.id)
    const cuts = cutPoints(slotsFromPlan(next))
    const dropCuts = slotsFromPlan(next).map((s, i) => (s.section === drop.id && i > 0 ? cuts[i] : null)).filter((c) => c != null).slice(1)
    const onBeat = dropCuts.filter((c) => next.beats.positions.some((b) => Math.abs(b - c) < 0.002)).length
    assert.ok(onBeat / dropCuts.length > 0.7, `${onBeat}/${dropCuts.length} drop cuts on beats`)
  })

  it('beat tools explain what to do when there are no beats', () => {
    const plain = generatePlan(project, { now: 0 })
    assert.throws(() => snapCutToBeat(plain, 2, project), /Analyse the music/)
    assert.throws(() => alignCutsToBeats(plain, project), /Analyse the music/)
  })
})
