// Timeline edits. Every operation returns a new plan that passes validatePlan(), or
// throws EditError with a message suitable for showing to the user. Plans are never
// mutated in place.

import { DEFAULT_ADJUSTMENTS, LOOKS, MOTION_TYPES, PLAN_LIMITS, PLAN_TRANSITIONS, roundTime, validatePlan } from '../plan.js'
import { resolveDuration } from '../output.js'
import { interpretationFromPlan } from './aiDirectives.js'
import { MIN_HOLD, applySlots, cutPoints, maxTransitionFor, slotsFromPlan } from './layout.js'
import { createContext, pickMotion, pickTransition, planInputsKey, sectionHolds, sectionsWithOverrides, snapToBeats } from './planner.js'
import { formatTimecode } from './time.js'

export class EditError extends Error {
  constructor(message) {
    super(message)
    this.name = 'EditError'
  }
}

function finish(previous, next, project) {
  const plan = { ...next, generator: { ...previous.generator, edited: true }, editedAt: Date.now() }
  const validation = validatePlan(plan, { project })
  if (!validation.valid) throw new EditError(validation.errors[0].message)
  return plan
}

function checkIndex(plan, index) {
  if (!Number.isInteger(index) || index < 0 || index >= plan.clips.length) throw new EditError('That clip does not exist.')
}

/**
 * Moves the photo at `from` to position `to`. The rhythm stays where it is: holds,
 * transitions and sections belong to timeline positions, the photo (with its motion)
 * moves between them.
 */
export function moveClip(plan, from, to, project = null) {
  checkIndex(plan, from)
  checkIndex(plan, to)
  if (from === to) return plan
  const slots = slotsFromPlan(plan)
  const contents = slots.map(({ id, photoId, motion, adjustments }) => ({ id, photoId, motion, adjustments }))
  const [moved] = contents.splice(from, 1)
  contents.splice(to, 0, moved)
  const next = slots.map((slot, i) => {
    const { adjustments: _a, ...rest } = slot
    const content = contents[i]
    return { ...rest, id: content.id, photoId: content.photoId, motion: content.motion, ...(content.adjustments ? { adjustments: content.adjustments } : {}) }
  })
  return finish(plan, applySlots(plan, next), project)
}

/**
 * Sets how long a clip stays on screen (between its cuts). The difference is taken
 * from, or given to, the other clips of the same section first, then the rest of the
 * timeline, in proportion to how much each can give. The total length never changes.
 * The edited clip is locked so later edits and section regeneration keep it.
 */
export function setClipHold(plan, index, seconds, project = null) {
  checkIndex(plan, index)
  const target = roundTime(Number(seconds))
  if (!Number.isFinite(target) || target < MIN_HOLD) throw new EditError(`A clip must last at least ${MIN_HOLD}s.`)
  const slots = slotsFromPlan(plan)
  const delta = target - slots[index].hold
  if (Math.abs(delta) < 0.0005) return plan

  const editable = (i) => i !== index && !slots[i].locked
  const sameSection = slots.map((_, i) => i).filter((i) => editable(i) && slots[i].section === slots[index].section)
  const everywhere = slots.map((_, i) => i).filter(editable)

  for (const pool of [sameSection, everywhere]) {
    if (!pool.length) continue
    if (delta > 0) {
      const capacity = pool.reduce((sum, i) => sum + (slots[i].hold - MIN_HOLD), 0)
      if (capacity + 1e-6 < delta) continue
      pool.forEach((i) => {
        slots[i] = { ...slots[i], hold: slots[i].hold - (delta * (slots[i].hold - MIN_HOLD)) / capacity }
      })
    } else {
      const total = pool.reduce((sum, i) => sum + slots[i].hold, 0)
      pool.forEach((i) => {
        slots[i] = { ...slots[i], hold: slots[i].hold - (delta * slots[i].hold) / total }
      })
    }
    slots[index] = { ...slots[index], hold: target, locked: true }
    return finish(plan, applySlots(plan, slots), project)
  }
  const maxHold = roundTime(slots[index].hold + everywhere.reduce((sum, i) => sum + (slots[i].hold - MIN_HOLD), 0))
  throw new EditError(`This clip can be at most ${maxHold}s long: the other clips are already at their ${MIN_HOLD}s minimum or locked.`)
}

/** Removes the lock from a clip's duration so section regeneration may change it again. */
export function unlockClip(plan, index, project = null) {
  checkIndex(plan, index)
  const slots = slotsFromPlan(plan)
  const { locked: _l, ...rest } = slots[index]
  slots[index] = rest
  return finish(plan, applySlots(plan, slots), project)
}

/** Sets the transition into a clip. Durations longer than the neighbours allow are rejected. */
export function setTransition(plan, index, { type, duration }, project = null) {
  checkIndex(plan, index)
  if (index === 0) throw new EditError('The first clip has nothing to transition from. Use the video fade-in instead.')
  if (!PLAN_TRANSITIONS.some((t) => t.id === type)) throw new EditError('Unknown transition type.')
  const slots = slotsFromPlan(plan)
  let next
  if (type === 'cut') {
    next = { type: 'cut', duration: 0 }
  } else {
    const max = maxTransitionFor(slots[index - 1].hold, slots[index].hold)
    const wanted = roundTime(Number(duration ?? Math.min(0.6, max)))
    if (!Number.isFinite(wanted) || wanted < 0.1) throw new EditError('A transition must last at least 0.1s. Use a cut for none.')
    if (max < 0.1) throw new EditError('These clips are too short for a transition. Make them longer or use a cut.')
    if (wanted > max + 1e-6) throw new EditError(`This transition can last at most ${max}s here because the neighbouring clips are short.`)
    next = { type, duration: wanted }
  }
  slots[index] = { ...slots[index], transition: next }
  return finish(plan, applySlots(plan, slots), project)
}

/** Sets a clip's motion effect and strength (0–1). */
export function setMotion(plan, index, { type, intensity }, project = null) {
  checkIndex(plan, index)
  if (!MOTION_TYPES.some((m) => m.id === type)) throw new EditError('Unknown motion type.')
  const value = type === 'none' ? 0 : Math.round(Math.min(1, Math.max(0.05, Number(intensity ?? 0.45))) * 100) / 100
  const slots = slotsFromPlan(plan)
  slots[index] = { ...slots[index], motion: { type, intensity: value } }
  return finish(plan, applySlots(plan, slots), project)
}

/**
 * Re-plans one section with the next rhythm/transition/motion variant. Photos, the
 * section's length, the transition into the section and locked clip durations are kept.
 */
export function regenerateSection(plan, project, sectionId) {
  // An AI plan keeps using the (re-checked) settings the AI chose, not the rule-based reading.
  const interpretation = interpretationFromPlan(plan, { duration: resolveDuration(project.output), instructions: project.director.instructions })
  const ctx = createContext(project, { interpretation: interpretation ?? undefined })
  const sections = sectionsWithOverrides(ctx, plan.sections)
  const sectionIndex = sections.findIndex((s) => s.id === sectionId)
  if (sectionIndex === -1) throw new EditError('That section does not exist.')
  const section = sections[sectionIndex]
  const variant = (section.variant ?? 0) + 1

  const slots = slotsFromPlan(plan)
  const indexes = slots.map((slot, i) => (slot.section === sectionId ? i : -1)).filter((i) => i >= 0)
  const length = indexes.reduce((sum, i) => sum + slots[i].hold, 0)
  const locked = new Map()
  indexes.forEach((slotIndex, j) => {
    if (slots[slotIndex].locked) locked.set(j, slots[slotIndex].hold)
  })

  let holds
  try {
    holds = sectionHolds(ctx, { ...section, start: 0, end: length }, indexes.length, {
      variant,
      locked,
      isFirstSection: indexes[0] === 0,
      isLastSection: indexes[indexes.length - 1] === slots.length - 1,
    })
  } catch (error) {
    throw new EditError(error.message)
  }

  // Keep the section on the beat: snap its inner cuts (locked clips keep their length).
  const beats = plan.beats?.positions ?? []
  if (beats.length && ctx.syncMode !== 'cinematic') {
    const sectionStart = cutPoints(slots)[indexes[0]]
    const localBeats = beats.map((t) => t - sectionStart).filter((t) => t > 0 && t < length)
    holds = snapToBeats(holds, localBeats, ctx.syncMode, { frozen: new Set(locked.keys()) })
  }

  indexes.forEach((slotIndex, j) => {
    const hold = holds[j]
    slots[slotIndex] = {
      ...slots[slotIndex],
      hold,
      transition: j === 0 ? slots[slotIndex].transition : pickTransition(ctx, section, slotIndex, j, variant),
      motion: pickMotion(ctx, section, slotIndex, hold, variant),
    }
  })

  const withVariant = { ...plan, sections: plan.sections.map((s) => (s.id === sectionId ? { ...s, variant } : s)) }
  return finish(plan, applySlots(withVariant, slots), project)
}

/**
 * Moves the cut between clip `boundary - 1` and clip `boundary` to `time` (seconds).
 * Only those two clips change length. Locked clips cannot be changed this way.
 */
export function moveCut(plan, boundary, time, project = null) {
  if (!Number.isInteger(boundary) || boundary < 1 || boundary >= plan.clips.length) throw new EditError('That cut does not exist.')
  const slots = slotsFromPlan(plan)
  const cuts = cutPoints(slots)
  const target = roundTime(Number(time))
  if (!Number.isFinite(target)) throw new EditError('Enter a time in seconds.')
  if (slots[boundary - 1].locked || slots[boundary].locked) throw new EditError('A clip next to this cut has a locked duration. Unlock it first.')
  const before = target - cuts[boundary - 1]
  const after = cuts[boundary + 1] - target
  if (before < MIN_HOLD - 1e-6 || after < MIN_HOLD - 1e-6) {
    throw new EditError(`The cut must stay between ${formatTimecode(cuts[boundary - 1] + MIN_HOLD)} and ${formatTimecode(cuts[boundary + 1] - MIN_HOLD)}.`)
  }
  slots[boundary - 1] = { ...slots[boundary - 1], hold: before }
  slots[boundary] = { ...slots[boundary], hold: after }
  return finish(plan, applySlots(plan, slots), project)
}

/** Nearest detected beat to a time, or null when the plan has no beats. */
export function nearestBeat(plan, time) {
  const beats = plan.beats?.positions ?? []
  let best = null
  for (const beat of beats) if (best == null || Math.abs(beat - time) < Math.abs(best - time)) best = beat
  return best
}

/** Moves one cut onto the nearest beat it can reach. */
export function snapCutToBeat(plan, boundary, project = null) {
  if (!plan.beats?.positions?.length) throw new EditError('There are no beat markers. Analyse the music in Step 7, then regenerate the plan.')
  const cuts = cutPoints(slotsFromPlan(plan))
  const lo = cuts[boundary - 1] + MIN_HOLD
  const hi = cuts[boundary + 1] - MIN_HOLD
  const reachable = plan.beats.positions.filter((b) => b >= lo && b <= hi)
  if (!reachable.length) throw new EditError('No beat is close enough to this cut without making a neighbouring clip too short.')
  const beat = reachable.reduce((best, b) => (Math.abs(b - cuts[boundary]) < Math.abs(best - cuts[boundary]) ? b : best))
  return moveCut(plan, boundary, beat, project)
}

/** Snaps every cut that is not next to a locked clip onto the nearest beat (strict window). */
export function alignCutsToBeats(plan, project = null) {
  if (!plan.beats?.positions?.length) throw new EditError('There are no beat markers. Analyse the music in Step 7, then regenerate the plan.')
  const slots = slotsFromPlan(plan)
  const frozen = new Set(slots.map((s, i) => (s.locked ? i : -1)).filter((i) => i >= 0))
  const holds = snapToBeats(slots.map((s) => s.hold), plan.beats.positions, 'strict', { frozen })
  holds.forEach((hold, i) => (slots[i] = { ...slots[i], hold }))
  return finish(plan, applySlots(plan, slots), project)
}

const VIDEO_SETTINGS = ['brightness', 'contrast', 'saturation', 'look', 'vignette', 'grain', 'letterbox', 'fadeIn', 'fadeOut']
const round2 = (x) => Math.round(x * 100) / 100

function settingNumber(value, [min, max], what) {
  const n = Number(value)
  if (value === '' || value == null || !Number.isFinite(n)) throw new EditError(`Enter a number for ${what}.`)
  return round2(Math.min(max, Math.max(min, n)))
}

/**
 * Changes whole-video settings: brightness, contrast, saturation, colour look, vignette,
 * film grain, letterbox and the video fades. Values are clamped to the plan limits.
 */
export function setVideoSettings(plan, patch, project = null) {
  if (!patch || typeof patch !== 'object') throw new EditError('Nothing to change.')
  const video = { ...plan.video, adjustments: { ...DEFAULT_ADJUSTMENTS, ...plan.video.adjustments } }
  const D = plan.output.duration
  for (const [key, value] of Object.entries(patch)) {
    if (!VIDEO_SETTINGS.includes(key)) throw new EditError(`Unknown video setting "${key}".`)
    if (key in DEFAULT_ADJUSTMENTS) video.adjustments[key] = settingNumber(value, PLAN_LIMITS.adjustments[key], key)
    else if (key === 'look') {
      if (!LOOKS.some((l) => l.id === value)) throw new EditError('Unknown colour look.')
      video.look = value
    } else if (key === 'vignette' || key === 'grain') video[key] = settingNumber(value, PLAN_LIMITS[key], key === 'grain' ? 'film grain' : key)
    else if (key === 'letterbox') video.letterbox = Boolean(value)
    else video[key] = roundTime(settingNumber(value, [0, Math.min(PLAN_LIMITS.maxFade, D / 2)], key === 'fadeIn' ? 'the fade-in' : 'the fade-out'))
  }
  return finish(plan, { ...plan, video }, project)
}

/** Whether a saved plan still matches the project it was generated from. */
export function planStatus(plan, project) {
  return {
    stale: Boolean(plan?.generator?.inputsKey) && plan.generator.inputsKey !== planInputsKey(project),
    edited: Boolean(plan?.generator?.edited),
    validation: validatePlan(plan, { project }),
  }
}

/** Small summary stored alongside project metadata (for status badges and lists). */
export function summarizePlan(plan, project) {
  if (!plan) return null
  const status = planStatus(plan, project)
  return {
    savedAt: Number(plan.savedAt) || Number(plan.createdAt) || 0,
    clipCount: Array.isArray(plan.clips) ? plan.clips.length : 0,
    inputsKey: plan.generator?.inputsKey ?? '',
    edited: status.edited,
    stale: status.stale,
    valid: status.validation.valid,
  }
}
