// Rule-based planner: project + parsed instructions (+ optional beats) → editing plan.
//
// Steps: build timed sections (opening / build-up / drop / ending, or opening / main /
// ending), decide how many clips each section gets from its pace, shape the holds
// inside each section, optionally snap cuts to beats, then choose transitions,
// motion, fades, audio and titles. Photos are always used in the project's order.
// The result is checked with validatePlan() before it is returned.

import { resolveDuration } from '../output.js'
import { planInputsKey } from '../project.js'
import { DEFAULT_ADJUSTMENTS, DEFAULT_EFFECTS, PLAN_VERSION, planOutputFor, roundTime, validatePlan } from '../plan.js'
import { beatsInWindow, dropInWindow } from '../audio/analyze.js'
import { MIN_HOLD, applySlots, distribute, fitTransition } from './layout.js'
import { PARSER_VERSION, parseInstructions } from './parse.js'
import { formatTimecode } from './time.js'

export const PLANNER_VERSION = '2'

const BASE_HOLD = { slow: 3.2, medium: 2.2, fast: 1.2, faster: 0.75 }
const STYLE_HOLD_FACTOR = { cinematic: 1, wedding: 1.2, travel: 0.9, luxury: 1.3, emotional: 1.15, 'fast-paced': 0.75 }
const TRANSITION_BASE = { slow: 0.9, medium: 0.6, fast: 0.3, faster: 0.22 }
const STYLE_MOTION = { cinematic: 'ken-burns', wedding: 'zoom-in', travel: 'pan', luxury: 'zoom-in', emotional: 'zoom-in', 'fast-paced': 'zoom-in' }
const SETTING_TRANSITION = { fade: 'crossfade', zoom: 'zoom', slide: 'slide', wipe: 'wipe', flash: 'flash', blur: 'blur', dynamic: 'dynamic' }
const SECTION_LABELS = { opening: 'Opening', 'build-up': 'Build-up', drop: 'Drop', ending: 'Ending', custom: 'Main' }

export class PlannerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PlannerError'
    this.code = code
  }
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/** Everything the per-section helpers need, derived once per plan. */
export function createContext(project, { interpretation, beats = null } = {}) {
  const duration = resolveDuration(project.output)
  const parsed = interpretation ?? parseInstructions(project.director.instructions, { duration })
  return {
    project,
    duration,
    parsed,
    d: parsed.directives,
    style: project.director.style,
    speed: project.director.speed,
    transitionSetting: project.director.transitions,
    syncMode: parsed.directives.sync ?? project.director.syncMode,
    beats,
    notes: [...parsed.notes],
    decisions: [],
  }
}

function holdForPace(ctx, pace) {
  if (ctx.d.global.holdEach) return ctx.d.global.holdEach
  return BASE_HOLD[pace] * (STYLE_HOLD_FACTOR[ctx.style] ?? 1)
}

/** Builds timed sections with a pace for each. */
function buildSections(ctx) {
  const { d, duration: D } = ctx
  const dynamic = ctx.speed === 'dynamic'
  const globalPace = d.global.pace && d.global.pace !== 'accelerating' ? d.global.pace : dynamic ? null : ctx.speed

  const endingLength = clamp(D * 0.15, 1.5, 6)
  let endingStart = d.ending.from ?? D - Math.max(endingLength, (d.ending.holdLast ?? 0) + 0.5)
  endingStart = clamp(endingStart, D * 0.3, D - 1)

  const sections = []
  if (d.drop.requested) {
    const requested = d.drop.at ?? (d.drop.relative != null ? d.drop.relative * D : null)
    const fallback = (d.buildUp.requested ? 0.45 : 0.35) * D
    const minDrop = Math.min(2, D * 0.2)
    const maxDrop = endingStart - 1.5
    // Without a requested time, use the biggest energy rise in the music when it fits.
    const fromMusic = requested == null && ctx.analysisDrop && ctx.analysisDrop.time >= minDrop && ctx.analysisDrop.time <= maxDrop ? ctx.analysisDrop.time : null
    let dropAt = clamp(requested ?? fromMusic ?? fallback, minDrop, maxDrop)
    if (requested != null && Math.abs(dropAt - requested) > 0.05) {
      ctx.notes.push({ type: 'ambiguous', message: `The drop was moved from ${formatTimecode(requested)} to ${formatTimecode(dropAt)} so the opening and ending still fit.`, source: 'Drop timing' })
    }
    if (fromMusic != null) ctx.decisions.push(`Drop placed on the biggest energy rise in the music, at ${formatTimecode(dropAt)} (estimate)`)
    else if (requested == null) ctx.decisions.push(`Drop placed at ${formatTimecode(dropAt)}`)
    let openEnd = d.opening.until ?? (d.buildUp.requested ? dropAt * 0.45 : dropAt)
    openEnd = clamp(openEnd, Math.min(1, dropAt), dropAt)
    const openingPace = d.opening.pace ?? (globalPace === 'fast' ? 'medium' : 'slow')
    const dropPace = d.drop.pace ?? (globalPace === 'slow' ? 'medium' : globalPace === 'fast' ? 'faster' : 'fast')
    sections.push({ type: 'opening', start: 0, end: openEnd, pace: openingPace, overrides: d.opening })
    if (d.buildUp.requested && dropAt - openEnd >= 1) {
      sections.push({ type: 'build-up', start: openEnd, end: dropAt, pace: 'accelerating', from: openingPace, to: dropPace, overrides: d.buildUp })
    } else if (dropAt - openEnd > 0) {
      sections[0].end = dropAt
    }
    sections.push({ type: 'drop', start: dropAt, end: endingStart, pace: dropPace, overrides: d.drop })
    const endingPace = d.ending.pace ?? (dropPace === 'faster' ? 'fast' : globalPace === 'slow' ? 'slow' : 'medium')
    sections.push({ type: 'ending', start: endingStart, end: D, pace: endingPace, overrides: d.ending })
  } else {
    const openEnd = clamp(d.opening.until ?? clamp(D * 0.2, 1.5, 8), 1, endingStart - 1)
    const mainPace = globalPace ?? 'medium'
    const accelerating = d.global.pace === 'accelerating' || (d.buildUp.requested && !d.global.pace)
    // An explicit pace in the instructions applies everywhere; 'dynamic' speed only shapes the defaults.
    const edgePace = d.global.pace && d.global.pace !== 'accelerating' ? mainPace : dynamic ? 'slow' : mainPace
    sections.push({ type: 'opening', start: 0, end: openEnd, pace: d.opening.pace ?? edgePace, overrides: d.opening })
    if (accelerating) {
      sections.push({ type: 'build-up', start: openEnd, end: endingStart, pace: 'accelerating', from: d.opening.pace ?? 'medium', to: 'fast', overrides: d.buildUp })
    } else {
      sections.push({ type: 'custom', start: openEnd, end: endingStart, pace: mainPace, overrides: d.global })
    }
    sections.push({ type: 'ending', start: endingStart, end: D, pace: d.ending.pace ?? edgePace, overrides: d.ending })
  }

  return sections
    .filter((s) => s.end - s.start >= 0.5)
    .map((s, i) => ({ ...s, id: `s${i + 1}`, label: SECTION_LABELS[s.type], variant: 0 }))
}

function averageHold(ctx, section) {
  if (section.pace === 'accelerating') return (holdForPace(ctx, section.from) + holdForPace(ctx, section.to)) / 2
  return holdForPace(ctx, section.pace)
}

/** Splits `total` clips across sections in proportion to `desired`, respecting per-section caps. */
function allocate(total, desired, caps) {
  const n = desired.length
  const counts = new Array(n).fill(0)
  // Targets are the desired counts scaled to the clips actually available, so every
  // section keeps the same share of photos whatever the photo count is.
  const desiredSum = desired.reduce((a, b) => a + b, 0) || 1
  const targets = desired.map((value) => (value / desiredSum) * total)
  let left = total
  // At least one clip per section when possible.
  for (let i = 0; i < n && left > 0; i += 1) {
    if (caps[i] > 0) {
      counts[i] = 1
      left -= 1
    }
  }
  while (left > 0) {
    let best = -1
    let bestScore = -Infinity
    for (let i = 0; i < n; i += 1) {
      if (counts[i] >= caps[i]) continue
      const score = (targets[i] - counts[i]) / Math.max(targets[i], 1e-6)
      if (score > bestScore) {
        bestScore = score
        best = i
      }
    }
    if (best === -1) break
    counts[best] += 1
    left -= 1
  }
  return counts
}

/** Relative hold weights for k clips in a section. `variant` gives alternative rhythms when regenerating. */
export function holdWeights(ctx, section, k, variant = 0) {
  if (k <= 0) return []
  if (ctx.d.global.holdEach) return new Array(k).fill(1)
  const pattern = variant % 4
  if (section.pace === 'accelerating' && pattern !== 3) {
    const from = holdForPace(ctx, section.from)
    const to = holdForPace(ctx, section.to)
    const curve = pattern === 2 ? 1.6 : 1 // variant 2: speeds up later
    return Array.from({ length: k }, (_, j) => from * (to / from) ** ((k === 1 ? 0 : j / (k - 1)) ** curve))
  }
  if (pattern === 1) return Array.from({ length: k }, (_, j) => (j % 2 === 0 ? 1.3 : 0.7))
  if (pattern === 2) return Array.from({ length: k }, (_, j) => (j === 0 ? 1.6 : 1))
  return new Array(k).fill(1)
}

function paceForTransitions(section) {
  return section.pace === 'accelerating' ? 'medium' : section.pace
}

/** Chooses the transition into clip `index` (index within the whole timeline). */
export function pickTransition(ctx, section, index, positionInSection, variant = 0) {
  const o = section.overrides ?? {}
  const pref = o.transition ?? ctx.d.global.transition ?? SETTING_TRANSITION[ctx.transitionSetting] ?? 'crossfade'
  const speed = o.transitionSpeed ?? ctx.d.global.transitionSpeed
  let duration = TRANSITION_BASE[paceForTransitions(section)] ?? 0.5
  if (speed === 'quick') duration = Math.max(0.2, duration * 0.6)
  if (speed === 'smooth') duration *= 1.6
  const k = index + variant
  const cycle = (list) => list[k % list.length]
  let type
  switch (pref) {
    case 'crossfade':
      type = 'crossfade'
      break
    case 'fade-black':
      type = 'fade-black'
      break
    case 'zoom':
      type = 'zoom-in'
      break
    case 'blur':
      type = 'blur'
      break
    case 'cut':
      type = 'cut'
      break
    case 'slide':
      type = cycle(['slide-left', 'slide-right'])
      break
    case 'wipe':
      type = cycle(['wipe-left', 'wipe-right'])
      break
    case 'circle':
      type = 'circle-open'
      break
    case 'flash':
      type = 'fade-white'
      break
    default: // dynamic
      if (section.type === 'opening' || section.type === 'ending') type = cycle(['crossfade', 'crossfade', 'fade-black'])
      else if (section.type === 'build-up') type = cycle(['slide-left', 'zoom-in', 'slide-right'])
      else if (section.type === 'drop') type = cycle(['cut', 'zoom-in', 'cut', 'slide-up'])
      else type = cycle(['crossfade', 'slide-left', 'zoom-in', 'slide-right'])
  }
  if (positionInSection === 0 && section.type === 'drop' && !o.transition) type = 'cut' // land the drop on a hard cut
  return { type, duration: type === 'cut' ? 0 : duration }
}

/** Chooses the motion for clip `index`. */
export function pickMotion(ctx, section, index, hold, variant = 0) {
  const o = section.overrides ?? {}
  const pref = o.motion ?? ctx.d.global.motion ?? STYLE_MOTION[ctx.style] ?? 'ken-burns'
  const strength = o.motionIntensity ?? ctx.d.global.motionIntensity
  const k = index + variant
  let type = pref
  if (pref === 'pan') type = k % 2 === 0 ? 'pan-left' : 'pan-right'
  else if (pref === 'zoom-in' && (variant % 2 === 1 || (ctx.style === 'fast-paced' && section.type === 'drop'))) type = k % 2 === 0 ? 'zoom-in' : 'zoom-out'
  if (type === 'none') return { type: 'none', intensity: 0 }
  let intensity = hold >= 3 ? 0.35 : hold >= 1.5 ? 0.45 : 0.6
  if (strength === 'low') intensity *= 0.6
  if (strength === 'high') intensity *= 1.4
  if (ctx.style === 'luxury' || ctx.style === 'wedding') intensity *= 0.8
  return { type, intensity: Math.round(clamp(intensity, 0.05, 1) * 100) / 100 }
}

/** Moves interior cut points onto nearby beats (strict: wide window, relaxed: narrow window). */
export function snapToBeats(holds, beats, mode, { frozen = new Set() } = {}) {
  if (!beats?.length || mode === 'cinematic') return holds
  const cuts = [0]
  holds.forEach((h) => cuts.push(cuts[cuts.length - 1] + h))
  for (let i = 1; i < cuts.length - 1; i += 1) {
    if (frozen.has(i - 1) || frozen.has(i)) continue // a locked clip keeps its exact length
    const window = (mode === 'strict' ? 0.5 : 0.2) * Math.min(cuts[i] - cuts[i - 1], cuts[i + 1] - cuts[i])
    let nearest = null
    for (const beat of beats) {
      if (nearest == null || Math.abs(beat - cuts[i]) < Math.abs(nearest - cuts[i])) nearest = beat
    }
    if (nearest != null && Math.abs(nearest - cuts[i]) <= window && nearest - cuts[i - 1] >= MIN_HOLD && cuts[i + 1] - nearest >= MIN_HOLD) {
      cuts[i] = nearest
    }
  }
  return holds.map((_, i) => cuts[i + 1] - cuts[i])
}

/** Hold lengths for the clips of one section, honouring fixed first/last holds. */
export function sectionHolds(ctx, section, k, { variant = 0, isFirstSection = false, isLastSection = false, locked = new Map() } = {}) {
  const length = section.end - section.start
  const fixed = new Map(locked)
  const maxFixed = (count) => length - (k - count) * MIN_HOLD
  if (isFirstSection && ctx.d.opening.holdFirst && !fixed.has(0) && k > 1) fixed.set(0, Math.min(ctx.d.opening.holdFirst, maxFixed(1)))
  if (isLastSection && ctx.d.ending.holdLast && !fixed.has(k - 1) && k > 1) fixed.set(k - 1, Math.min(ctx.d.ending.holdLast, maxFixed(fixed.size + 1)))
  if (k === 1) return [length]
  return distribute(holdWeights(ctx, section, k, variant), length, { fixed })
}

/**
 * Generates a validated editing plan.
 * @param {object} project normalized project
 * @param {{ beats?: { bpm, positions }, interpretation?, now? }} options
 */
export function generatePlan(project, { beats = null, analysis = null, interpretation = null, now = Date.now() } = {}) {
  const photos = project.photos.filter((p) => !p.missing)
  if (photos.length < 2) throw new PlannerError('NOT_ENOUGH_PHOTOS', 'At least 2 available photos are needed to generate a plan.')
  const ctx = createContext(project, { interpretation, beats: beats?.positions ?? null })
  const D = ctx.duration

  // Music: which part of the track is used, and what the analysis says about that part.
  const music = project.music && !project.music.missing ? project.music : null
  let startOffset = ctx.d.audio.startOffset ?? 0
  if (music && startOffset + D > music.duration) {
    const limit = Math.max(0, roundTime(music.duration - D))
    ctx.notes.push({ type: 'ambiguous', message: `Starting the music at ${formatTimecode(startOffset)} leaves too little music for the video, so it starts at ${formatTimecode(limit)} instead.`, source: 'Music start' })
    startOffset = limit
  }
  let beatInfo = beats?.positions?.length ? beats : null
  if (analysis && music) {
    if (analysis.beatsReliable) {
      ctx.beats = beatsInWindow(analysis, startOffset, D)
      beatInfo = { bpm: analysis.tempo?.bpm ?? null, positions: ctx.beats }
    } else {
      ctx.notes.push({ type: 'info', message: 'Beat detection was not confident for this track, so cuts are paced by time rather than by beats.', source: 'Beat sync' })
    }
    ctx.analysisDrop = dropInWindow(analysis, startOffset, D)
  }
  ctx.hasAnalysis = Boolean(analysis)

  let sections = buildSections(ctx)

  // How many clips: every photo once, in order — limited by the minimum hold.
  const holdEach = ctx.d.global.holdEach
  const maxClips = Math.max(2, Math.floor(D / Math.max(MIN_HOLD, holdEach ?? 0)))
  let used = photos
  if (photos.length > maxClips) {
    const step = (photos.length - 1) / (maxClips - 1)
    used = Array.from({ length: maxClips }, (_, i) => photos[Math.round(i * step)])
    ctx.notes.push({ type: 'info', message: `Only ${maxClips} of ${photos.length} photos fit in ${formatTimecode(D)} (at least ${holdEach ?? MIN_HOLD}s each). An even selection keeps the first and last photos. Use a longer video to include all of them.`, source: 'Photo count' })
  }
  const K = used.length
  const desired = sections.map((s) => (s.end - s.start) / averageHold(ctx, s))
  const desiredTotal = desired.reduce((a, b) => a + b, 0)
  const caps = sections.map((s) => Math.floor((s.end - s.start) / MIN_HOLD))
  let counts = allocate(K, desired, caps)

  // Sections that received no clips are merged into their neighbour.
  if (counts.some((c) => c === 0)) {
    const merged = []
    sections.forEach((s, i) => {
      if (counts[i] > 0) merged.push({ ...s })
      else if (merged.length) merged[merged.length - 1].end = s.end
      else if (sections[i + 1]) sections[i + 1] = { ...sections[i + 1], start: s.start }
    })
    sections = merged
    counts = counts.filter((c) => c > 0)
  }

  const ratio = desiredTotal / K
  if (holdEach) {
    if (Math.abs(K * holdEach - D) > 0.01) {
      ctx.notes.push({ type: 'info', message: `${K} photos × ${holdEach}s is ${roundTime(K * holdEach)}s, not ${formatTimecode(D)}, so each photo is shown for ${roundTime(D / K)}s to fill the video.`, source: 'Pacing' })
    }
  } else if (ratio < 0.6) {
    ctx.notes.push({ type: 'info', message: `${K} photos in ${formatTimecode(D)} means about ${roundTime(D / K)}s per photo — faster than the requested pace. Use fewer photos or a longer video for a slower edit.`, source: 'Pacing' })
  } else if (ratio > 1.6) {
    ctx.notes.push({ type: 'info', message: `Only ${K} photos for ${formatTimecode(D)}: each is shown for about ${roundTime(D / K)}s, slower than the requested pace. Add more photos for faster cuts.`, source: 'Pacing' })
  }

  // Holds per section, then optional beat snapping across the whole timeline.
  let holds = []
  if (holdEach) {
    // An exact per-photo length overrides section shaping: equal holds across the whole
    // video, and each clip belongs to the section in which it starts.
    holds = new Array(K).fill(D / K)
    let t = 0
    counts = sections.map(() => 0)
    holds.forEach((hold) => {
      const s = sections.findIndex((sec) => t < sec.end - 1e-6)
      counts[s === -1 ? sections.length - 1 : s] += 1
      t += hold
    })
    const keep = counts.map((c) => c > 0)
    sections = sections.filter((_, i) => keep[i])
    counts = counts.filter((c) => c > 0)
  } else {
    sections.forEach((section, i) => {
      holds.push(...sectionHolds(ctx, section, counts[i], { isFirstSection: i === 0, isLastSection: i === sections.length - 1 }))
    })
  }
  if (ctx.beats?.length && ctx.syncMode !== 'cinematic') {
    holds = snapToBeats(holds, ctx.beats, ctx.syncMode)
    ctx.decisions.push(`Cuts aligned to detected beats (${ctx.syncMode} sync)`)
  } else if (ctx.syncMode !== 'cinematic' && !ctx.hasAnalysis) {
    ctx.notes.push({ type: 'info', message: `The music has not been analysed yet, so cuts are paced by time. Analyse it in Step 7 to apply ${ctx.syncMode} beat sync.`, source: 'Beat sync' })
  }

  // Slots: photo, section, hold, transition, motion.
  const slots = []
  let index = 0
  sections.forEach((section, si) => {
    for (let j = 0; j < counts[si]; j += 1) {
      const hold = holds[index]
      slots.push({
        id: `c${index + 1}`,
        photoId: used[index].id,
        section: section.id,
        hold,
        transition: index === 0 ? { type: 'cut', duration: 0 } : pickTransition(ctx, section, index, j),
        motion: pickMotion(ctx, section, index, hold),
      })
      index += 1
    }
  })
  const dropSection = sections.find((s) => s.type === 'drop')
  if (dropSection && !ctx.d.drop.transition) ctx.decisions.push('The drop starts on a hard cut for impact')

  // Video fades
  const firstHold = slots[0].hold
  const lastHold = slots[slots.length - 1].hold
  const openingPace = sections[0].pace
  let fadeIn = ctx.d.opening.fadeInDuration ?? (ctx.d.opening.fadeFromBlack ? 1.2 : openingPace === 'slow' ? 0.8 : 0.4)
  let fadeOut = ctx.d.ending.style === 'hard-cut' ? 0 : ctx.d.ending.fadeOutDuration ?? (ctx.d.ending.style === 'fade-out' ? 1.5 : 1)
  fadeIn = roundTime(Math.min(fadeIn, firstHold * 0.8, D / 3))
  fadeOut = roundTime(Math.min(fadeOut, lastHold * 0.8, D / 3))

  // Audio fades
  const audioFadeIn = roundTime(Math.min(ctx.d.audio.fadeIn ?? (fadeIn >= 1 ? 1 : 0.3), D / 3))
  const audioFadeOut = roundTime(Math.min(ctx.d.audio.fadeOut ?? Math.max(fadeOut, 1.5), D / 3))

  // Titles
  const overlays = ctx.d.titles.map((title, i) => {
    let start
    let end
    if (title.at === 'end') {
      end = D - 0.3
      start = Math.max(end - 3, D * 0.5)
    } else if (typeof title.at === 'number') {
      start = title.at
      end = Math.min(title.at + 3, D)
    } else {
      start = Math.min(0.5, D * 0.05)
      end = Math.min(start + 3, D * 0.5)
    }
    return { id: `o${i + 1}`, type: 'text', text: title.text, start: roundTime(start), end: roundTime(end), position: 'center', size: typeof title.at === 'number' ? 'medium' : 'large' }
  })

  const base = {
    version: PLAN_VERSION,
    generator: { type: 'rule-based', version: PLANNER_VERSION, parser: PARSER_VERSION, inputsKey: planInputsKey(project), edited: false },
    createdAt: now,
    output: planOutputFor(project),
    sections: sections.map(({ overrides: _o, ...rest }) => rest),
    clips: [],
    video: {
      fadeIn,
      fadeOut,
      letterbox: ctx.d.letterbox ?? false,
      adjustments: { ...DEFAULT_ADJUSTMENTS, ...ctx.d.adjustments },
      look: ctx.d.effects?.look ?? DEFAULT_EFFECTS.look,
      vignette: ctx.d.effects?.vignette ?? DEFAULT_EFFECTS.vignette,
      grain: ctx.d.effects?.grain ?? DEFAULT_EFFECTS.grain,
    },
    audio: { musicId: music?.id ?? null, startOffset, fadeIn: audioFadeIn, fadeOut: audioFadeOut, volume: 1 },
    overlays,
    notes: ctx.notes.slice(0, 100),
    interpretation: { understood: ctx.parsed.understood, decisions: ctx.decisions },
  }
  if (beatInfo?.positions?.length) {
    base.beats = { bpm: beatInfo.bpm ?? null, estimated: true, positions: beatInfo.positions.filter((t) => t >= 0 && t <= D) }
  }
  if (!music) base.notes.push({ type: 'info', message: 'The project has no music, so the plan has no audio.', source: 'Music' })

  const plan = applySlots(base, slots)
  const validation = validatePlan(plan, { project })
  if (!validation.valid) {
    throw new PlannerError('INVALID_PLAN', `The planner produced an invalid plan: ${validation.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`)
  }
  return plan
}

/** Section helpers need the section's planner settings (pace, overrides); rebuild them for a saved plan. */
export function sectionsWithOverrides(ctx, planSections) {
  const byType = { opening: ctx.d.opening, 'build-up': ctx.d.buildUp, drop: ctx.d.drop, ending: ctx.d.ending, custom: ctx.d.global }
  return planSections.map((s) => ({ ...s, overrides: byType[s.type] ?? {} }))
}

export { fitTransition, planInputsKey }
