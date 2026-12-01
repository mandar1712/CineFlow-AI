import {
  ASPECT_RATIOS,
  DEFAULT_FPS,
  DEFAULT_OUTPUT,
  DURATION_LIMITS,
  DURATION_PRESETS,
  FRAME_RATES,
  RESOLUTIONS,
  findOption,
} from './constants.js'

/** Returns the requested output duration in seconds, or NaN when it cannot be resolved. */
export function resolveDuration(output) {
  if (!output) return NaN
  if (output.durationPreset === 'custom') return Number(output.customDuration)
  return Number(output.durationPreset)
}

/** Validates an output configuration. Returns { valid, errors } where errors maps field -> message. */
export function validateOutput(output) {
  const errors = {}
  const duration = resolveDuration(output)

  if (output?.durationPreset !== 'custom' && !DURATION_PRESETS.includes(Number(output?.durationPreset))) {
    errors.duration = 'Choose a duration.'
  } else if (!Number.isFinite(duration)) {
    errors.duration = 'Enter a duration in seconds.'
  } else if (!Number.isInteger(duration)) {
    errors.duration = 'Use whole seconds.'
  } else if (duration < DURATION_LIMITS.min || duration > DURATION_LIMITS.max) {
    errors.duration = `Duration must be between ${DURATION_LIMITS.min} and ${DURATION_LIMITS.max} seconds.`
  }

  if (!findOption(ASPECT_RATIOS, output?.aspectRatio)) errors.aspectRatio = 'Choose an aspect ratio.'
  if (!findOption(RESOLUTIONS, output?.resolution)) errors.resolution = 'Choose a resolution.'
  if (!FRAME_RATES.includes(Number(output?.fps))) errors.fps = 'Only 30 FPS is supported right now.'
  if (output?.format !== 'mp4') errors.format = 'Only MP4 export is supported right now.'

  return { valid: Object.keys(errors).length === 0, errors }
}

/** Pixel dimensions of the output frame. Dimensions are always even, as H.264 requires. */
export function getFrameSize(aspectRatio, resolution) {
  const ratio = findOption(ASPECT_RATIOS, aspectRatio)
  const res = findOption(RESOLUTIONS, resolution)
  if (!ratio || !res) return null
  const shortEdge = res.shortEdge
  const longEdge = Math.round((shortEdge * Math.max(ratio.w, ratio.h)) / Math.min(ratio.w, ratio.h) / 2) * 2
  if (ratio.w === ratio.h) return { width: shortEdge, height: shortEdge }
  return ratio.w > ratio.h ? { width: longEdge, height: shortEdge } : { width: shortEdge, height: longEdge }
}

export function getFrameCount(durationSeconds, fps = DEFAULT_FPS) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0
  return Math.round(durationSeconds * fps)
}

/** Average seconds each photo would be on screen if spread evenly. */
export function averageSecondsPerPhoto(durationSeconds, photoCount) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !photoCount) return 0
  return durationSeconds / photoCount
}

export function normalizeOutput(raw) {
  const output = { ...DEFAULT_OUTPUT, ...(raw && typeof raw === 'object' ? raw : {}) }
  if (output.durationPreset !== 'custom') {
    const preset = Number(output.durationPreset)
    output.durationPreset = DURATION_PRESETS.includes(preset) ? preset : DEFAULT_OUTPUT.durationPreset
  }
  const custom = Number(output.customDuration)
  output.customDuration = Number.isFinite(custom) ? custom : DEFAULT_OUTPUT.customDuration
  if (!findOption(ASPECT_RATIOS, output.aspectRatio)) output.aspectRatio = DEFAULT_OUTPUT.aspectRatio
  if (!findOption(RESOLUTIONS, output.resolution)) output.resolution = DEFAULT_OUTPUT.resolution
  output.fps = DEFAULT_FPS
  output.format = 'mp4'
  return output
}
