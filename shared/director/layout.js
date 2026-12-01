// Timeline layout shared by the planner and the timeline editor.
//
// A plan is edited as a list of "slots": one per clip, each with a `hold` (the time
// between its incoming cut point and its outgoing cut point). Transitions are centred
// on cut points, so a clip starts half a transition before its cut and ends half a
// transition after the next one. layoutClips() turns slots into plan clips that
// always satisfy validatePlan(): exact total, no gaps, overlap = transition length.

import { roundTime } from '../plan.js'

export const MIN_HOLD = 0.5
export const MAX_TRANSITION_SHARE = 0.45
export const MAX_TRANSITION = 3

/** Rounds to a multiple of 2 ms so that half a transition is a whole millisecond. */
const roundEven = (seconds) => Math.round(seconds * 500) / 500

/** Shortens a transition to what the neighbouring holds allow; very short ones become cuts. */
export function fitTransition(transition, prevHold, nextHold) {
  if (!transition || transition.type === 'cut') return { type: 'cut', duration: 0 }
  const max = Math.min(MAX_TRANSITION, MAX_TRANSITION_SHARE * Math.min(prevHold, nextHold))
  const duration = roundEven(Math.min(transition.duration, max))
  return duration < 0.1 ? { type: 'cut', duration: 0 } : { type: transition.type, duration }
}

/** Largest transition (seconds) that fits between two holds. */
export function maxTransitionFor(prevHold, nextHold) {
  return roundEven(Math.min(MAX_TRANSITION, MAX_TRANSITION_SHARE * Math.min(prevHold, nextHold)))
}

/**
 * Scales `weights` so they sum to `total`, keeping every value ≥ `min` and the values
 * at `fixed` indexes unchanged. Throws RangeError when impossible.
 */
export function distribute(weights, total, { min = MIN_HOLD, fixed = new Map() } = {}) {
  const n = weights.length
  if (n === 0) return []
  const fixedSum = [...fixed.values()].reduce((a, b) => a + b, 0)
  const active = new Set(weights.map((_, i) => i).filter((i) => !fixed.has(i)))
  if (fixedSum + active.size * min > total + 1e-6) {
    throw new RangeError(`Not enough time: ${n} clips need at least ${roundTime(fixedSum + active.size * min)}s but only ${roundTime(total)}s are available.`)
  }
  const result = weights.map((_, i) => (fixed.has(i) ? fixed.get(i) : 0))
  let remaining = total - fixedSum
  // Scale the free values to the remaining time; any value below `min` is pinned to `min`
  // and the rest are rescaled, until no value is below the minimum.
  for (;;) {
    const weightSum = [...active].reduce((sum, i) => sum + Math.max(weights[i], 1e-6), 0)
    const below = [...active].filter((i) => (Math.max(weights[i], 1e-6) / weightSum) * remaining < min - 1e-9)
    if (below.length === 0) {
      active.forEach((i) => (result[i] = (Math.max(weights[i], 1e-6) / weightSum) * remaining))
      return result
    }
    below.forEach((i) => {
      result[i] = min
      active.delete(i)
      remaining -= min
    })
    if (active.size === 0) return result
  }
}

/**
 * Converts slots to plan clips.
 * slot: { id, photoId, section, hold, transition: { type, duration }, motion, adjustments?, locked? }
 */
export function layoutClips(slots, duration) {
  if (!slots.length) throw new RangeError('A plan needs at least one clip.')
  const total = slots.reduce((sum, slot) => sum + slot.hold, 0)
  if (Math.abs(total - duration) > 0.01) {
    throw new RangeError(`Clip lengths add up to ${roundTime(total)}s instead of ${duration}s.`)
  }
  const cuts = [0]
  let acc = 0
  slots.forEach((slot, i) => {
    acc += slot.hold
    cuts.push(i === slots.length - 1 ? duration : roundTime(acc))
  })
  const holds = slots.map((_, i) => roundTime(cuts[i + 1] - cuts[i]))
  const tooShort = holds.findIndex((h) => h < MIN_HOLD - 1e-6)
  if (tooShort !== -1) throw new RangeError(`Clip ${tooShort + 1} would be shorter than ${MIN_HOLD}s.`)

  const transitions = slots.map((slot, i) => (i === 0 ? { type: 'cut', duration: 0 } : fitTransition(slot.transition, holds[i - 1], holds[i])))

  return slots.map((slot, i) => {
    const tIn = transitions[i]
    const tOut = i < slots.length - 1 ? transitions[i + 1].duration : 0
    const clip = {
      id: slot.id,
      photoId: slot.photoId,
      start: roundTime(cuts[i] - tIn.duration / 2),
      end: roundTime(cuts[i + 1] + tOut / 2),
      section: slot.section,
      transition: tIn,
      motion: slot.motion,
    }
    if (slot.adjustments) clip.adjustments = slot.adjustments
    if (slot.locked) clip.locked = true
    return clip
  })
}

/** Reads the editable slots back out of a plan's clips. */
export function slotsFromPlan(plan) {
  const { clips } = plan
  const D = plan.output.duration
  const cutOf = (i) => (i === 0 ? 0 : i >= clips.length ? D : clips[i].start + clips[i].transition.duration / 2)
  return clips.map((clip, i) => ({
    id: clip.id,
    photoId: clip.photoId,
    section: clip.section,
    hold: roundTime(cutOf(i + 1) - cutOf(i)),
    transition: { ...clip.transition },
    motion: { ...clip.motion },
    ...(clip.adjustments ? { adjustments: { ...clip.adjustments } } : {}),
    ...(clip.locked ? { locked: true } : {}),
  }))
}

/** Cut points (seconds) of each slot: [start, end) on the output timeline. */
export function cutPoints(slots) {
  const points = [0]
  slots.forEach((slot) => points.push(roundTime(points[points.length - 1] + slot.hold)))
  return points
}

/**
 * Recomputes section boundaries from the clips assigned to them, dropping sections
 * that no longer contain clips. Sections stay in timeline order and touch end to end.
 */
export function sectionsFromSlots(sections, slots, duration) {
  const cuts = cutPoints(slots)
  const ranges = new Map()
  slots.forEach((slot, i) => {
    const range = ranges.get(slot.section)
    if (range) range.end = cuts[i + 1]
    else ranges.set(slot.section, { start: cuts[i], end: cuts[i + 1] })
  })
  const kept = sections.filter((s) => ranges.has(s.id)).sort((a, b) => ranges.get(a.id).start - ranges.get(b.id).start)
  return kept.map((section, i) => ({
    ...section,
    start: i === 0 ? 0 : ranges.get(section.id).start,
    end: i === kept.length - 1 ? duration : ranges.get(kept[i + 1].id).start,
  }))
}

/** Returns a plan with clips and sections rebuilt from slots. */
export function applySlots(plan, slots) {
  const D = plan.output.duration
  return { ...plan, clips: layoutClips(slots, D), sections: sectionsFromSlots(plan.sections, slots, D) }
}
