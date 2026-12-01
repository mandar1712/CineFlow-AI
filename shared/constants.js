// Shared product constants used by the frontend now and by the backend later.
// Keep this file free of browser- or Node-specific APIs.

export const APP_NAME = 'CineFlow AI'

export const STYLES = [
  { id: 'cinematic', label: 'Cinematic', description: 'Measured pacing, deep contrast, film-like motion.' },
  { id: 'wedding', label: 'Wedding', description: 'Soft, romantic timing with gentle dissolves.' },
  { id: 'travel', label: 'Travel', description: 'Energetic discovery, wide shots and movement.' },
  { id: 'luxury', label: 'Luxury', description: 'Slow, elegant holds with refined motion.' },
  { id: 'emotional', label: 'Emotional', description: 'Story-driven pacing that lingers on moments.' },
  { id: 'fast-paced', label: 'Fast-paced', description: 'Quick cuts and punchy, high-energy rhythm.' },
]

export const SPEEDS = [
  { id: 'slow', label: 'Slow', description: 'Long holds per photo' },
  { id: 'medium', label: 'Medium', description: 'Balanced pacing' },
  { id: 'fast', label: 'Fast', description: 'Short, rhythmic holds' },
  { id: 'dynamic', label: 'Dynamic', description: 'Varies with the music' },
]

export const TRANSITIONS = [
  { id: 'fade', label: 'Fade', description: 'Smooth crossfade between photos' },
  { id: 'zoom', label: 'Zoom', description: 'Push into the next photo' },
  { id: 'slide', label: 'Slide', description: 'Directional slide between photos' },
  { id: 'blur', label: 'Blur', description: 'Soft-focus dissolve' },
  { id: 'wipe', label: 'Wipe', description: 'A clean edge wipes across to the next photo' },
  { id: 'flash', label: 'Flash', description: 'Quick flash to white between photos' },
  { id: 'dynamic', label: 'Dynamic', description: 'Mixes transitions by section' },
]

export const SYNC_MODES = [
  { id: 'strict', label: 'Strict beat sync', description: 'Cuts land on detected beats wherever possible.' },
  { id: 'relaxed', label: 'Relaxed sync', description: 'Cuts follow the beat but may drift for pacing.' },
  { id: 'cinematic', label: 'Cinematic timing', description: 'Timing follows the story, not individual beats.' },
]

export const ASPECT_RATIOS = [
  { id: '9:16', label: 'Vertical', hint: 'Reels, Shorts, TikTok', w: 9, h: 16 },
  { id: '16:9', label: 'Widescreen', hint: 'YouTube, presentations', w: 16, h: 9 },
  { id: '1:1', label: 'Square', hint: 'Feed posts', w: 1, h: 1 },
]

export const RESOLUTIONS = [
  { id: '720p', label: '720p', shortEdge: 720 },
  { id: '1080p', label: '1080p', shortEdge: 1080 },
]

export const DURATION_PRESETS = [15, 30, 45, 60]
export const DURATION_LIMITS = { min: 5, max: 300 }

export const FRAME_RATES = [30]
export const DEFAULT_FPS = 30
export const EXPORT_FORMAT = { id: 'mp4', label: 'MP4', video: 'H.264', audio: 'AAC' }

export const PROJECT_NAME_MAX = 80
export const PROJECT_DESCRIPTION_MAX = 500
export const INSTRUCTIONS_MAX = 2000
export const MIN_PHOTOS_FOR_PLAN = 2

export const DEFAULT_OUTPUT = {
  durationPreset: 30, // number from DURATION_PRESETS or 'custom'
  customDuration: 30,
  aspectRatio: '9:16',
  resolution: '1080p',
  fps: DEFAULT_FPS,
  format: 'mp4',
}

export const DEFAULT_DIRECTOR = {
  style: 'cinematic',
  speed: 'medium',
  transitions: 'fade',
  syncMode: 'relaxed',
  instructions: '',
}

export function findOption(list, id) {
  return list.find((option) => option.id === id) ?? null
}

export function optionLabel(list, id) {
  return findOption(list, id)?.label ?? String(id ?? '')
}
