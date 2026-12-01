import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createProject, normalizeProject } from '../../shared/project.js'
import { PLAN_TRANSITIONS, MOTION_TYPES, validatePlan } from '../../shared/plan.js'
import {
  EditError,
  generatePlan,
  moveClip,
  planStatus,
  regenerateSection,
  setClipHold,
  setMotion,
  setTransition,
  slotsFromPlan,
  unlockClip,
} from '../../shared/director/index.js'
import { findTemplate } from '../../shared/templates.js'

const project = normalizeProject({
  ...createProject({ id: 'p1', now: 1, name: 'Edit test', template: findTemplate('cinematic-drop') }),
  photos: Array.from({ length: 16 }, (_, i) => ({ id: `photo-${i}`, name: `${i}.jpg`, size: 1, width: 4000, height: 3000 })),
  music: { id: 'music-1', name: 'song.mp3', size: 1, duration: 120 },
})
const fresh = () => generatePlan(project, { now: 0 })
const holds = (plan) => slotsFromPlan(plan).map((s) => s.hold)
const total = (plan) => holds(plan).reduce((a, b) => a + b, 0)

describe('setClipHold', () => {
  it('changes one clip and keeps the total exact, taking time from the same section first', () => {
    const plan = fresh()
    const before = slotsFromPlan(plan)
    const dropIndex = before.findIndex((s) => s.section === plan.sections.find((x) => x.type === 'drop').id)
    const edited = setClipHold(plan, dropIndex, before[dropIndex].hold + 1, project)
    const after = slotsFromPlan(edited)
    assert.ok(Math.abs(after[dropIndex].hold - (before[dropIndex].hold + 1)) < 0.002)
    assert.ok(Math.abs(total(edited) - 30) < 0.01)
    after.forEach((slot, i) => {
      if (slot.section !== before[dropIndex].section) assert.ok(Math.abs(slot.hold - before[i].hold) < 0.002, 'other sections untouched')
    })
    assert.equal(edited.clips[dropIndex].locked, true)
    assert.equal(edited.generator.edited, true)
    assert.equal(plan.generator.edited, false, 'the original plan is not mutated')
  })

  it('rejects durations below the minimum or larger than the timeline allows', () => {
    const plan = fresh()
    assert.throws(() => setClipHold(plan, 0, 0.2, project), EditError)
    assert.throws(() => setClipHold(plan, 0, 29, project), /at most/)
  })

  it('keeps locked clips when other clips change', () => {
    let plan = fresh()
    plan = setClipHold(plan, 1, 3, project)
    plan = setClipHold(plan, 2, 2, project)
    assert.ok(Math.abs(holds(plan)[1] - 3) < 0.002)
    plan = unlockClip(plan, 1, project)
    assert.equal(plan.clips[1].locked, undefined)
  })
})

describe('moveClip', () => {
  it('moves the photo but keeps the timing grid in place', () => {
    const plan = fresh()
    const moved = moveClip(plan, 0, 5, project)
    assert.deepEqual(holds(moved), holds(plan))
    assert.deepEqual(moved.clips.map((c) => c.transition), plan.clips.map((c) => c.transition))
    assert.equal(moved.clips[5].photoId, plan.clips[0].photoId)
    assert.equal(moved.clips[0].photoId, plan.clips[1].photoId)
  })

  it('rejects positions outside the timeline', () => {
    assert.throws(() => moveClip(fresh(), 0, 99, project), /does not exist/)
  })
})

describe('setTransition and setMotion', () => {
  it('sets transitions within what the neighbouring clips allow', () => {
    const plan = setTransition(fresh(), 2, { type: 'blur', duration: 0.4 }, project)
    assert.deepEqual(plan.clips[2].transition, { type: 'blur', duration: 0.4 })
    assert.throws(() => setTransition(plan, 2, { type: 'blur', duration: 2.9 }, project), /at most/)
    assert.throws(() => setTransition(plan, 0, { type: 'crossfade', duration: 0.5 }, project), /first clip/)
    assert.throws(() => setTransition(plan, 2, { type: 'spin', duration: 0.5 }, project), /Unknown/)
    assert.deepEqual(setTransition(plan, 2, { type: 'cut' }, project).clips[2].transition, { type: 'cut', duration: 0 })
  })

  it('sets motion and clamps intensity', () => {
    const plan = setMotion(fresh(), 3, { type: 'pan-left', intensity: 5 }, project)
    assert.deepEqual(plan.clips[3].motion, { type: 'pan-left', intensity: 1 })
    assert.deepEqual(setMotion(plan, 3, { type: 'none' }, project).clips[3].motion, { type: 'none', intensity: 0 })
  })
})

describe('regenerateSection', () => {
  it('changes only the chosen section and keeps its photos and length', () => {
    const plan = fresh()
    const drop = plan.sections.find((s) => s.type === 'drop')
    const next = regenerateSection(plan, project, drop.id)
    const before = slotsFromPlan(plan)
    const after = slotsFromPlan(next)
    let changed = false
    after.forEach((slot, i) => {
      assert.equal(slot.photoId, before[i].photoId)
      if (slot.section === drop.id) changed ||= Math.abs(slot.hold - before[i].hold) > 0.01 || slot.transition.type !== before[i].transition.type
      else assert.ok(Math.abs(slot.hold - before[i].hold) < 0.002)
    })
    assert.ok(changed, 'the section gets a different rhythm or transitions')
    assert.equal(next.sections.find((s) => s.id === drop.id).variant, 1)
  })

  it('cycles through variants and keeps locked durations', () => {
    let plan = fresh()
    const drop = plan.sections.find((s) => s.type === 'drop')
    const firstDropIndex = plan.clips.findIndex((c) => c.section === drop.id)
    plan = setClipHold(plan, firstDropIndex + 1, 2.2, project)
    for (let i = 0; i < 5; i += 1) {
      plan = regenerateSection(plan, project, drop.id)
      assert.ok(Math.abs(holds(plan)[firstDropIndex + 1] - 2.2) < 0.002)
      assert.equal(validatePlan(plan, { project }).valid, true)
    }
  })
})

describe('edit sequences', () => {
  it('stay valid through 300 random edits', () => {
    let seed = 42
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }
    const pick = (list) => list[Math.floor(random() * list.length)]
    let plan = fresh()
    let applied = 0
    for (let step = 0; step < 300; step += 1) {
      const n = plan.clips.length
      const i = Math.floor(random() * n)
      try {
        const op = Math.floor(random() * 5)
        if (op === 0) plan = moveClip(plan, i, Math.floor(random() * n), project)
        else if (op === 1) plan = setClipHold(plan, i, 0.5 + random() * 4, project)
        else if (op === 2) plan = setTransition(plan, Math.max(1, i), { type: pick(PLAN_TRANSITIONS).id, duration: 0.1 + random() * 0.5 }, project)
        else if (op === 3) plan = setMotion(plan, i, { type: pick(MOTION_TYPES).id, intensity: random() }, project)
        else plan = regenerateSection(plan, project, pick(plan.sections).id)
        applied += 1
      } catch (error) {
        assert.ok(error instanceof EditError, `unexpected ${error.name}: ${error.message}`)
      }
      const result = validatePlan(plan, { project })
      assert.deepEqual(result.errors, [], `after step ${step}`)
      assert.ok(Math.abs(total(plan) - 30) < 0.01)
    }
    assert.ok(applied > 200, `most edits apply (${applied})`)
  })
})

describe('planStatus', () => {
  it('reports stale, edited and validity', () => {
    const plan = fresh()
    assert.deepEqual([planStatus(plan, project).stale, planStatus(plan, project).edited], [false, false])
    const changed = { ...project, director: { ...project.director, instructions: 'Hard cuts only.' } }
    assert.equal(planStatus(plan, changed).stale, true)
    const fewer = { ...project, photos: project.photos.slice(1) }
    assert.equal(planStatus(plan, fewer).validation.valid, false, 'a removed photo invalidates the plan')
  })
})
