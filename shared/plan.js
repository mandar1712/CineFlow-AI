// Editing-plan schema and validation.
//
// A plan is the single source of truth handed to the preview and the renderer.
// It is produced by a planner (rule-based now, optionally AI later) or edited by
// hand, and it is always validated before it is saved or rendered. Nothing in a
// plan is trusted until validatePlan() accepts it.
//
// Timeline model
// - Times are in seconds on the output timeline, rounded to milliseconds.
// - clips are ordered. Clip 0 starts at 0 and the last clip ends at output.duration.
// - Clip i (i > 0) starts `transition.duration` before clip i-1 ends; that overlap is
//   where the transition is drawn. A "cut" has zero overlap.
// - A clip must be long enough to hold its incoming and outgoing transitions, so no
//   more than two clips are ever on screen at once.

import { ASPECT_RATIOS, DEFAULT_FPS, DURATION_LIMITS, findOption } from './constants.js'
import { getFrameSize, resolveDuration } from './output.js'

export const PLAN_VERSION = 1
export const TIME_EPSILON = 0.002 // seconds

/** Concrete transitions the renderer implements (mapped to FFmpeg xfade in Phase 5). */
export const PLAN_TRANSITIONS = [
  { id: 'cut', label: 'Cut' },
  { id: 'crossfade', label: 'Crossfade' },
  { id: 'fade-black', label: 'Fade through black' },
  { id: 'zoom-in', label: 'Zoom in' },
  { id: 'slide-left', label: 'Slide left' },
  { id: 'slide-right', label: 'Slide right' },
  { id: 'slide-up', label: 'Slide up' },
  { id: 'slide-down', label: 'Slide down' },
  { id: 'blur', label: 'Blur' },
  { id: 'wipe-left', label: 'Wipe left' },
  { id: 'wipe-right', label: 'Wipe right' },
  { id: 'circle-open', label: 'Circle reveal' },
  { id: 'fade-white', label: 'Flash to white' },
]

/** Colour looks applied to the whole video (rendered with FFmpeg colour filters). */
export const LOOKS = [
  { id: 'none', label: 'Natural', description: 'No colour look' },
  { id: 'warm', label: 'Warm', description: 'Golden, sunny tones' },
  { id: 'cool', label: 'Cool', description: 'Cooler, bluer tones' },
  { id: 'vintage', label: 'Vintage film', description: 'Faded, nostalgic film colours' },
  { id: 'noir', label: 'Noir', description: 'High-contrast black and white' },
  { id: 'teal-orange', label: 'Teal & orange', description: 'Blockbuster colour grade' },
]

export const DEFAULT_EFFECTS = { look: 'none', vignette: 0, grain: 0 }

export const MOTION_TYPES = [
  { id: 'none', label: 'Static' },
  { id: 'zoom-in', label: 'Zoom in' },
  { id: 'zoom-out', label: 'Zoom out' },
  { id: 'ken-burns', label: 'Ken Burns' },
  { id: 'pan-left', label: 'Pan left' },
  { id: 'pan-right', label: 'Pan right' },
  { id: 'pan-up', label: 'Pan up' },
  { id: 'pan-down', label: 'Pan down' },
]

export const SECTION_TYPES = [
  { id: 'opening', label: 'Opening' },
  { id: 'build-up', label: 'Build-up' },
  { id: 'drop', label: 'Drop' },
  { id: 'peak', label: 'Peak' },
  { id: 'breakdown', label: 'Breakdown' },
  { id: 'ending', label: 'Ending' },
  { id: 'custom', label: 'Custom' },
]

export const OVERLAY_POSITIONS = ['top', 'center', 'bottom']
export const OVERLAY_SIZES = ['small', 'medium', 'large']
export const GENERATORS = ['rule-based', 'manual', 'ai']

export const PLAN_LIMITS = {
  maxClips: 600,
  maxTransitionDuration: 3,
  minClipDuration: 0.2,
  maxOverlays: 50,
  maxOverlayText: 120,
  maxBeats: 5000,
  maxNotes: 100,
  maxFade: 10,
  adjustments: {
    brightness: [-0.5, 0.5],
    contrast: [0.5, 2],
    saturation: [0, 2],
  },
  volume: [0, 2],
  vignette: [0, 1],
  grain: [0, 1],
}

export const DEFAULT_ADJUSTMENTS = { brightness: 0, contrast: 1, saturation: 1 }

export function roundTime(seconds) {
  return Math.round(seconds * 1000) / 1000
}

export function clipDuration(clip) {
  return roundTime(clip.end - clip.start)
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const inRange = (value, [min, max]) => isNumber(value) && value >= min - 1e-9 && value <= max + 1e-9
const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 100

/**
 * Validates a plan. When `project` is given, photo and music references, the output
 * settings and the music length are checked against it as well.
 * Returns { valid, errors: [{ path, message }] }.
 */
export function validatePlan(plan, { project = null } = {}) {
  const errors = []
  const fail = (path, message) => errors.push({ path, message })

  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    fail('', 'The plan must be an object.')
    return { valid: false, errors }
  }
  if (plan.version !== PLAN_VERSION) fail('version', `Unsupported plan version. Expected ${PLAN_VERSION}.`)
  if (!GENERATORS.includes(plan.generator?.type)) fail('generator.type', `Generator must be one of: ${GENERATORS.join(', ')}.`)

  // Output
  const output = plan.output ?? {}
  const duration = output.duration
  const durationOk = inRange(duration, [DURATION_LIMITS.min, DURATION_LIMITS.max])
  if (!durationOk) fail('output.duration', `Duration must be between ${DURATION_LIMITS.min} and ${DURATION_LIMITS.max} seconds.`)
  if (output.fps !== DEFAULT_FPS) fail('output.fps', `Frame rate must be ${DEFAULT_FPS}.`)
  if (!findOption(ASPECT_RATIOS, output.aspectRatio)) fail('output.aspectRatio', 'Unknown aspect ratio.')
  for (const key of ['width', 'height']) {
    const v = output[key]
    if (!Number.isInteger(v) || v <= 0 || v > 4096 || v % 2 !== 0) fail(`output.${key}`, 'Frame dimensions must be positive even integers up to 4096.')
  }
  if (project) {
    const expectedDuration = resolveDuration(project.output)
    if (durationOk && Math.abs(expectedDuration - duration) > TIME_EPSILON) {
      fail('output.duration', `Plan duration (${duration}s) does not match the project duration (${expectedDuration}s).`)
    }
    const frame = getFrameSize(project.output.aspectRatio, project.output.resolution)
    if (frame && (frame.width !== output.width || frame.height !== output.height || project.output.aspectRatio !== output.aspectRatio)) {
      fail('output', `Plan frame ${output.width}×${output.height} does not match the project output ${frame.width}×${frame.height}.`)
    }
  }

  // Sections
  const sections = Array.isArray(plan.sections) ? plan.sections : null
  const sectionIds = new Set()
  if (!sections) fail('sections', 'Sections must be a list.')
  else {
    let previousEnd = 0
    sections.forEach((section, i) => {
      const path = `sections[${i}]`
      if (!isId(section?.id)) return fail(`${path}.id`, 'Section id is required.')
      if (sectionIds.has(section.id)) fail(`${path}.id`, `Duplicate section id "${section.id}".`)
      sectionIds.add(section.id)
      if (!SECTION_TYPES.some((t) => t.id === section.type)) fail(`${path}.type`, 'Unknown section type.')
      if (!isNumber(section.start) || !isNumber(section.end) || section.end - section.start <= 0) {
        return fail(path, 'Section must have a start before its end.')
      }
      if (section.start < -TIME_EPSILON || (durationOk && section.end > duration + TIME_EPSILON)) fail(path, 'Section is outside the video.')
      if (section.start < previousEnd - TIME_EPSILON) fail(path, 'Sections must be in order and must not overlap.')
      previousEnd = section.end
    })
  }

  // Clips
  const clips = Array.isArray(plan.clips) ? plan.clips : null
  const photoIds = project ? new Set(project.photos.map((p) => p.id)) : null
  if (!clips || clips.length === 0) fail('clips', 'The plan needs at least one clip.')
  else if (clips.length > PLAN_LIMITS.maxClips) fail('clips', `A plan can have at most ${PLAN_LIMITS.maxClips} clips.`)
  else {
    const clipIds = new Set()
    clips.forEach((clip, i) => {
      const path = `clips[${i}]`
      if (!clip || typeof clip !== 'object') return fail(path, 'Clip must be an object.')
      if (!isId(clip.id)) fail(`${path}.id`, 'Clip id is required.')
      else if (clipIds.has(clip.id)) fail(`${path}.id`, `Duplicate clip id "${clip.id}".`)
      else clipIds.add(clip.id)

      if (!isId(clip.photoId)) fail(`${path}.photoId`, 'Clip must reference a photo.')
      else if (photoIds && !photoIds.has(clip.photoId)) fail(`${path}.photoId`, `Photo "${clip.photoId}" is not in the project.`)

      if (clip.section != null && !sectionIds.has(clip.section)) fail(`${path}.section`, `Unknown section "${clip.section}".`)

      const timesOk = isNumber(clip.start) && isNumber(clip.end)
      if (!timesOk) return fail(path, 'Clip start and end must be numbers.')
      if (clip.start < -TIME_EPSILON) fail(`${path}.start`, 'Clip starts before the video.')
      if (clip.end - clip.start < PLAN_LIMITS.minClipDuration - TIME_EPSILON) {
        fail(path, `Clip must last at least ${PLAN_LIMITS.minClipDuration}s (negative or zero durations are invalid).`)
      }
      if (durationOk && clip.end > duration + TIME_EPSILON) fail(`${path}.end`, 'Clip ends after the video.')

      // Transition into this clip
      const transition = clip.transition ?? {}
      const tType = transition.type
      const tDur = transition.duration
      if (!PLAN_TRANSITIONS.some((t) => t.id === tType)) fail(`${path}.transition.type`, 'Unknown transition type.')
      if (!inRange(tDur, [0, PLAN_LIMITS.maxTransitionDuration])) {
        fail(`${path}.transition.duration`, `Transition duration must be between 0 and ${PLAN_LIMITS.maxTransitionDuration}s.`)
      } else if (tType === 'cut' && tDur > TIME_EPSILON) {
        fail(`${path}.transition.duration`, 'A cut has no duration.')
      } else if (tType !== 'cut' && tDur < 0.1 - TIME_EPSILON) {
        fail(`${path}.transition.duration`, 'Transitions other than cuts must last at least 0.1s.')
      }

      // Motion
      const motion = clip.motion ?? {}
      if (!MOTION_TYPES.some((m) => m.id === motion.type)) fail(`${path}.motion.type`, 'Unknown motion type.')
      if (!inRange(motion.intensity, [0, 1])) fail(`${path}.motion.intensity`, 'Motion intensity must be between 0 and 1.')

      if (clip.adjustments != null) validateAdjustments(clip.adjustments, `${path}.adjustments`, fail)

      // Timeline continuity with the previous clip
      if (i === 0) {
        if (Math.abs(clip.start) > TIME_EPSILON) fail(`${path}.start`, 'The first clip must start at 0.')
        if (tType !== 'cut') fail(`${path}.transition.type`, 'The first clip has nothing to transition from; use the video fade-in instead.')
      } else {
        const prev = clips[i - 1]
        if (!isNumber(prev?.end) || !isNumber(prev?.start)) return
        const expectedStart = prev.end - (isNumber(tDur) ? tDur : 0)
        if (clip.start > prev.end + TIME_EPSILON) {
          fail(`${path}.start`, `Gap of ${roundTime(clip.start - prev.end)}s before this clip.`)
        } else if (Math.abs(clip.start - expectedStart) > TIME_EPSILON) {
          fail(`${path}.start`, 'Clip overlap must equal its transition duration.')
        }
        if (clip.start < prev.start + TIME_EPSILON) fail(`${path}.start`, 'Clips must be in timeline order.')
        // No triple overlap: the previous clip must end before the clip after next begins
        if (i >= 2 && isNumber(clips[i - 2]?.end) && clip.start < clips[i - 2].end - TIME_EPSILON) {
          fail(`clips[${i - 1}]`, 'Clip is too short for its incoming and outgoing transitions.')
        }
      }
    })

    const last = clips[clips.length - 1]
    if (durationOk && isNumber(last?.end) && Math.abs(last.end - duration) > TIME_EPSILON) {
      fail(`clips[${clips.length - 1}].end`, `The last clip must end at ${duration}s, not ${last.end}s.`)
    }
  }

  // Video
  const video = plan.video ?? {}
  if (!inRange(video.fadeIn, [0, PLAN_LIMITS.maxFade])) fail('video.fadeIn', `Fade-in must be between 0 and ${PLAN_LIMITS.maxFade}s.`)
  if (!inRange(video.fadeOut, [0, PLAN_LIMITS.maxFade])) fail('video.fadeOut', `Fade-out must be between 0 and ${PLAN_LIMITS.maxFade}s.`)
  if (durationOk && isNumber(video.fadeIn) && isNumber(video.fadeOut) && video.fadeIn + video.fadeOut > duration) {
    fail('video', 'Video fade-in and fade-out are longer than the video.')
  }
  if (typeof video.letterbox !== 'boolean') fail('video.letterbox', 'Letterbox must be true or false.')
  if (video.adjustments != null) validateAdjustments(video.adjustments, 'video.adjustments', fail)
  // Effects are optional so plans saved before they existed stay valid.
  if (video.look != null && !LOOKS.some((l) => l.id === video.look)) fail('video.look', 'Unknown colour look.')
  if (video.vignette != null && !inRange(video.vignette, PLAN_LIMITS.vignette)) fail('video.vignette', 'Vignette must be between 0 and 1.')
  if (video.grain != null && !inRange(video.grain, PLAN_LIMITS.grain)) fail('video.grain', 'Film grain must be between 0 and 1.')

  // Audio
  const audio = plan.audio ?? {}
  if (audio.musicId != null && !isId(audio.musicId)) fail('audio.musicId', 'Invalid music reference.')
  if (project && audio.musicId != null && project.music?.id !== audio.musicId) fail('audio.musicId', 'The plan references music that is not in the project.')
  if (!inRange(audio.startOffset, [0, 24 * 3600])) fail('audio.startOffset', 'Music start offset must be 0 or more.')
  if (!inRange(audio.fadeIn, [0, PLAN_LIMITS.maxFade])) fail('audio.fadeIn', `Audio fade-in must be between 0 and ${PLAN_LIMITS.maxFade}s.`)
  if (!inRange(audio.fadeOut, [0, PLAN_LIMITS.maxFade])) fail('audio.fadeOut', `Audio fade-out must be between 0 and ${PLAN_LIMITS.maxFade}s.`)
  if (!inRange(audio.volume, PLAN_LIMITS.volume)) fail('audio.volume', 'Volume must be between 0 and 2.')
  if (durationOk && isNumber(audio.fadeIn) && isNumber(audio.fadeOut) && audio.fadeIn + audio.fadeOut > duration) {
    fail('audio', 'Audio fades are longer than the video.')
  }
  if (project?.music && audio.musicId === project.music.id && durationOk && isNumber(audio.startOffset)) {
    const available = project.music.duration - audio.startOffset
    if (available + TIME_EPSILON < duration) {
      fail('audio.startOffset', `Only ${roundTime(Math.max(0, available))}s of music remain after the start offset; the video needs ${duration}s.`)
    }
  }

  // Beats (optional, estimates from analysis)
  if (plan.beats != null) {
    const beats = plan.beats
    if (beats.bpm != null && !inRange(beats.bpm, [20, 400])) fail('beats.bpm', 'BPM must be between 20 and 400.')
    if (!Array.isArray(beats.positions)) fail('beats.positions', 'Beat positions must be a list.')
    else if (beats.positions.length > PLAN_LIMITS.maxBeats) fail('beats.positions', 'Too many beat positions.')
    else {
      let previous = -Infinity
      for (let i = 0; i < beats.positions.length; i += 1) {
        const t = beats.positions[i]
        if (!isNumber(t) || t < 0 || (durationOk && t > duration + TIME_EPSILON)) {
          fail(`beats.positions[${i}]`, 'Beat positions must be within the video.')
          break
        }
        if (t <= previous) {
          fail(`beats.positions[${i}]`, 'Beat positions must be in increasing order.')
          break
        }
        previous = t
      }
    }
  }

  // Text overlays
  const overlays = plan.overlays ?? []
  if (!Array.isArray(overlays)) fail('overlays', 'Overlays must be a list.')
  else if (overlays.length > PLAN_LIMITS.maxOverlays) fail('overlays', `At most ${PLAN_LIMITS.maxOverlays} overlays are allowed.`)
  else {
    overlays.forEach((overlay, i) => {
      const path = `overlays[${i}]`
      if (!isId(overlay?.id)) fail(`${path}.id`, 'Overlay id is required.')
      if (overlay?.type !== 'text') fail(`${path}.type`, 'Only text overlays are supported.')
      const text = typeof overlay?.text === 'string' ? overlay.text.trim() : ''
      if (!text) fail(`${path}.text`, 'Overlay text is empty.')
      else if (text.length > PLAN_LIMITS.maxOverlayText) fail(`${path}.text`, `Overlay text is limited to ${PLAN_LIMITS.maxOverlayText} characters.`)
      // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
      else if (/[\u0000-\u001f\u007f]/.test(text)) fail(`${path}.text`, 'Overlay text contains control characters.')
      if (!OVERLAY_POSITIONS.includes(overlay?.position)) fail(`${path}.position`, 'Unknown overlay position.')
      if (!OVERLAY_SIZES.includes(overlay?.size)) fail(`${path}.size`, 'Unknown overlay size.')
      if (!isNumber(overlay?.start) || !isNumber(overlay?.end) || overlay.end <= overlay.start) {
        fail(path, 'Overlay must have a start before its end.')
      } else if (overlay.start < -TIME_EPSILON || (durationOk && overlay.end > duration + TIME_EPSILON)) {
        fail(path, 'Overlay is outside the video.')
      }
    })
  }

  // Planner notes (unsupported / ambiguous instructions)
  if (plan.notes != null) {
    if (!Array.isArray(plan.notes) || plan.notes.length > PLAN_LIMITS.maxNotes) fail('notes', 'Notes must be a list.')
    else {
      plan.notes.forEach((note, i) => {
        if (!['unsupported', 'ambiguous', 'info'].includes(note?.type)) fail(`notes[${i}].type`, 'Unknown note type.')
        if (typeof note?.message !== 'string' || !note.message.trim()) fail(`notes[${i}].message`, 'Note message is required.')
      })
    }
  }

  return { valid: errors.length === 0, errors }
}

function validateAdjustments(adjustments, path, fail) {
  if (typeof adjustments !== 'object') return fail(path, 'Adjustments must be an object.')
  for (const [key, range] of Object.entries(PLAN_LIMITS.adjustments)) {
    if (adjustments[key] != null && !inRange(adjustments[key], range)) {
      fail(`${path}.${key}`, `${key} must be between ${range[0]} and ${range[1]}.`)
    }
  }
}

/** Plan output block derived from a project's output settings. */
export function planOutputFor(project) {
  const frame = getFrameSize(project.output.aspectRatio, project.output.resolution)
  return {
    duration: resolveDuration(project.output),
    width: frame?.width ?? 0,
    height: frame?.height ?? 0,
    fps: DEFAULT_FPS,
    aspectRatio: project.output.aspectRatio,
  }
}
