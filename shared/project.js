// Project data model. Pure functions only: callers pass ids and timestamps in,
// which keeps the model deterministic and testable on both client and server.

import {
  ASPECT_RATIOS,
  DEFAULT_DIRECTOR,
  DEFAULT_OUTPUT,
  INSTRUCTIONS_MAX,
  MIN_PHOTOS_FOR_PLAN,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  SPEEDS,
  STYLES,
  SYNC_MODES,
  TRANSITIONS,
  findOption,
} from './constants.js'
import { normalizeOutput, resolveDuration, validateOutput } from './output.js'

export const PROJECT_SCHEMA_VERSION = 1

export function hashString(text) {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Fingerprint of everything the planner reads, used to tell when a saved plan is out of date. */
export function planInputsKey(project) {
  return hashString(
    JSON.stringify({
      photos: project.photos.filter((p) => !p.missing).map((p) => p.id),
      music: project.music && !project.music.missing ? [project.music.id, project.music.duration] : null,
      output: [resolveDuration(project.output), project.output.aspectRatio, project.output.resolution],
      director: [project.director.style, project.director.speed, project.director.transitions, project.director.syncMode, project.director.instructions.trim()],
      analysis: project.analysisInfo?.key ?? null,
    }),
  )
}


export const PROJECT_STATUS = {
  draft: { label: 'Draft', tone: 'neutral' },
  ready: { label: 'Ready for planning', tone: 'accent' },
  planned: { label: 'Plan ready', tone: 'info' },
  exported: { label: 'Exported', tone: 'ok' },
}

export function validateProjectName(name) {
  const trimmed = String(name ?? '').trim()
  if (!trimmed) return 'Give your project a name.'
  if (trimmed.length > PROJECT_NAME_MAX) return `Keep the name under ${PROJECT_NAME_MAX} characters.`
  return null
}

export function normalizeDirector(raw) {
  const director = { ...DEFAULT_DIRECTOR, ...(raw && typeof raw === 'object' ? raw : {}) }
  if (!findOption(STYLES, director.style)) director.style = DEFAULT_DIRECTOR.style
  if (!findOption(SPEEDS, director.speed)) director.speed = DEFAULT_DIRECTOR.speed
  if (!findOption(TRANSITIONS, director.transitions)) director.transitions = DEFAULT_DIRECTOR.transitions
  if (!findOption(SYNC_MODES, director.syncMode)) director.syncMode = DEFAULT_DIRECTOR.syncMode
  director.instructions = String(director.instructions ?? '').slice(0, INSTRUCTIONS_MAX)
  return director
}

function normalizePhoto(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return null
  return {
    id: String(raw.id),
    name: String(raw.name),
    size: Number(raw.size) || 0,
    format: raw.format ? String(raw.format) : '',
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    addedAt: Number(raw.addedAt) || 0,
    ...serverFields(raw),
  }
}

/**
 * Fields owned by the backend: the stored file name, a content hash for duplicate
 * detection and a `missing` flag set when the file is no longer on disk.
 */
function serverFields(raw) {
  const fields = {}
  if (typeof raw.file === 'string' && raw.file) fields.file = raw.file
  if (typeof raw.hash === 'string' && raw.hash) fields.hash = raw.hash
  if (raw.missing === true) fields.missing = true
  return fields
}

function normalizeMusic(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return null
  return {
    id: String(raw.id),
    name: String(raw.name),
    size: Number(raw.size) || 0,
    format: raw.format ? String(raw.format) : '',
    duration: Number(raw.duration) || 0,
    addedAt: Number(raw.addedAt) || 0,
    ...serverFields(raw),
  }
}

/** Fills defaults and drops invalid data. Returns null when the record is unusable. */
export function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null
  const name = String(raw.name ?? '').trim().slice(0, PROJECT_NAME_MAX) || 'Untitled project'
  const createdAt = Number(raw.createdAt) || 0
  const seenPhotoIds = new Set()
  const photos = (Array.isArray(raw.photos) ? raw.photos : [])
    .map(normalizePhoto)
    .filter((photo) => {
      if (!photo || seenPhotoIds.has(photo.id)) return false
      seenPhotoIds.add(photo.id)
      return true
    })
  const step = Number(raw.currentStep)
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: String(raw.id),
    name,
    description: String(raw.description ?? '').slice(0, PROJECT_DESCRIPTION_MAX),
    createdAt,
    updatedAt: Number(raw.updatedAt) || createdAt,
    currentStep: Number.isInteger(step) && step >= 1 && step <= 10 ? step : 1,
    templateId: raw.templateId ? String(raw.templateId) : null,
    output: normalizeOutput(raw.output),
    director: normalizeDirector(raw.director),
    photos,
    music: normalizeMusic(raw.music),
    exports: (Array.isArray(raw.exports) ? raw.exports : []).map(normalizeExport).filter(Boolean),
    ...(raw.planInfo && typeof raw.planInfo === 'object' ? { planInfo: normalizePlanInfo(raw.planInfo) } : {}),
    ...(raw.analysisInfo && typeof raw.analysisInfo === 'object' ? { analysisInfo: normalizeAnalysisInfo(raw.analysisInfo) } : {}),
  }
}

/** A rendered video in the project's renders folder (records are created by the backend). */
function normalizeExport(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null
  const item = {
    id: String(raw.id),
    name: String(raw.name ?? 'video.mp4'),
    createdAt: Number(raw.createdAt) || 0,
    size: Number(raw.size) || 0,
    duration: Number(raw.duration) || 0,
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    fps: Number(raw.fps) || 0,
    clipCount: Number(raw.clipCount) || 0,
    renderSeconds: Number(raw.renderSeconds) || 0,
  }
  if (typeof raw.file === 'string' && raw.file) item.file = raw.file
  if (raw.missing === true) item.missing = true
  return item
}

/** Summary of the music analysis, provided by the backend (never written to project.json). */
function normalizeAnalysisInfo(info) {
  const number = (value) => (value != null && Number.isFinite(Number(value)) ? Number(value) : null)
  return {
    musicId: String(info.musicId ?? ''),
    analyzedAt: Number(info.analyzedAt) || 0,
    bpm: number(info.bpm),
    label: info.label ? String(info.label) : null,
    reliable: Boolean(info.reliable),
    beatCount: Number(info.beatCount) || 0,
    drop: number(info.drop),
    key: String(info.key ?? ''),
  }
}

/** Summary of the saved editing plan, provided by the backend (never written to project.json). */
function normalizePlanInfo(info) {
  return {
    savedAt: Number(info.savedAt) || 0,
    clipCount: Number(info.clipCount) || 0,
    inputsKey: typeof info.inputsKey === 'string' ? info.inputsKey : '',
    edited: Boolean(info.edited),
    stale: Boolean(info.stale),
    valid: Boolean(info.valid),
  }
}

/**
 * Creates a new project.
 * @param {object} input { id, now, name, description, defaults?: { output, director }, template? }
 */
export function createProject({ id, now, name, description = '', defaults = {}, template = null }) {
  const output = { ...DEFAULT_OUTPUT, ...defaults.output }
  if (template?.output?.durationPreset) {
    output.durationPreset = template.output.durationPreset
    output.customDuration = Number(template.output.durationPreset) || output.customDuration
  }
  if (template?.output?.aspectRatio && findOption(ASPECT_RATIOS, template.output.aspectRatio)) {
    output.aspectRatio = template.output.aspectRatio
  }
  const director = { ...DEFAULT_DIRECTOR, ...defaults.director, ...(template?.director ?? {}) }
  return normalizeProject({
    id,
    name,
    description,
    createdAt: now,
    updatedAt: now,
    currentStep: 2,
    templateId: template?.id ?? null,
    output,
    director,
    photos: [],
    music: null,
    exports: [],
  })
}

export function duplicateProject(project, { id, now }) {
  const suffix = ' (copy)'
  const base = project.name.slice(0, PROJECT_NAME_MAX - suffix.length)
  return normalizeProject({
    ...structuredClone(project),
    id,
    name: `${base}${suffix}`,
    createdAt: now,
    updatedAt: now,
    exports: [],
  })
}

/** Checklist of what a project needs before an editing plan can be generated. */
export function getReadiness(project) {
  const photos = project?.photos ?? []
  const photoCount = photos.length
  const missingPhotos = photos.filter((photo) => photo.missing).length
  const music = project?.music ?? null
  const outputCheck = validateOutput(project?.output)
  const videoSeconds = resolveDuration(project?.output)
  const musicShort = Boolean(music) && !music.missing && outputCheck.valid && music.duration + 0.05 < videoSeconds
  return [
    {
      id: 'photos',
      ok: photoCount - missingPhotos >= MIN_PHOTOS_FOR_PLAN && missingPhotos === 0,
      label: `At least ${MIN_PHOTOS_FOR_PLAN} photos, all available`,
      detail: missingPhotos
        ? `${missingPhotos} of ${photoCount} photos missing from the project folder`
        : photoCount === 1
          ? '1 photo added'
          : `${photoCount} photos added`,
    },
    {
      id: 'music',
      ok: Boolean(music) && !music.missing && !musicShort,
      label: 'A music track at least as long as the video',
      detail: !music
        ? 'No music added'
        : music.missing
          ? `${music.name} is missing from the project folder`
          : musicShort
            ? `${music.name} is ${Math.round(music.duration)}s, shorter than the ${videoSeconds}s video`
            : music.name,
    },
    {
      id: 'output',
      ok: outputCheck.valid,
      label: 'Valid output settings',
      detail: outputCheck.valid ? 'Duration, ratio and resolution set' : Object.values(outputCheck.errors)[0],
    },
  ]
}

export function deriveProjectStatus(project) {
  if (project?.exports?.length) return 'exported'
  if (!getReadiness(project).every((item) => item.ok)) return 'draft'
  // "Plan ready" only while the saved plan still matches the current photos, music and settings.
  const plan = project?.planInfo
  return plan && plan.valid && plan.inputsKey === planInputsKey(project) ? 'planned' : 'ready'
}
