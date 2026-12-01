// Projects live on the local backend (JSON files in the project folder). This store is
// an optimistic in-memory copy: edits apply instantly and are saved with a short debounce.
// Saves for one project are serialised, and each save sends the latest state, so a slow
// request can never overwrite newer edits. Media is added and removed only through the
// media API; the server owns those records.

import { createProject, normalizeProject } from '../../shared/project.js'
import { touchClock } from '../hooks/useClock.js'
import { api } from './api.js'
import { syncPreferences } from './preferencesSync.js'
import { setServerStatus } from './serverStore.js'
import { settingsStore } from './settingsStore.js'

const SAVE_DELAY_MS = 400
const LEGACY_KEY = 'cineflow.projects.v1'

// ---------- store plumbing ----------

let projects = []
const listeners = new Set()
const emit = () => listeners.forEach((listener) => listener())

export const projectsStore = {
  getState: () => projects,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

function setProjects(next) {
  projects = next
  emit()
}

function replaceProject(id, updater) {
  const index = projects.findIndex((p) => p.id === id)
  if (index === -1) return null
  const next = updater(projects[index])
  const copy = projects.slice()
  copy[index] = next
  setProjects(copy)
  return next
}

// ---------- save status ----------

let sync = { pending: 0, saving: false, error: null, savedAt: null }
const syncListeners = new Set()

export const syncStore = {
  getState: () => sync,
  subscribe(listener) {
    syncListeners.add(listener)
    return () => syncListeners.delete(listener)
  },
}

function setSync(patch) {
  sync = { ...sync, ...patch }
  syncListeners.forEach((listener) => listener())
}

const timers = new Map() // projectId -> debounce timer
const queues = new Map() // projectId -> promise chain of saves
const versions = new Map() // projectId -> edit counter
const dirty = new Set() // projectIds with unsaved edits

function updatePending() {
  setSync({ pending: dirty.size })
}

function scheduleSave(id) {
  versions.set(id, (versions.get(id) ?? 0) + 1)
  dirty.add(id)
  updatePending()
  clearTimeout(timers.get(id))
  timers.set(id, setTimeout(() => enqueueSave(id), SAVE_DELAY_MS))
}

function enqueueSave(id) {
  timers.delete(id)
  const previous = queues.get(id) ?? Promise.resolve()
  const next = previous.then(() => saveNow(id))
  queues.set(id, next)
  return next
}

async function saveNow(id) {
  const project = findProject(projects, id)
  if (!project) {
    dirty.delete(id)
    updatePending()
    return
  }
  const version = versions.get(id)
  setSync({ saving: true })
  try {
    await api.saveProject(project)
    if (versions.get(id) === version) dirty.delete(id)
    setSync({ saving: false, error: null, savedAt: Date.now(), pending: dirty.size })
  } catch (error) {
    if (error.status === 404 && !findProject(projects, id)) {
      dirty.delete(id)
      setSync({ saving: false, pending: dirty.size })
      return
    }
    setSync({ saving: false, error: error.message, pending: dirty.size })
  }
}

/** Saves every project with unsaved edits immediately. */
export function flushAll() {
  return Promise.all([...dirty].map((id) => {
    clearTimeout(timers.get(id))
    return enqueueSave(id)
  }))
}

// Last-chance save when the window closes; keepalive lets the request outlive the page.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const id of dirty) {
      const project = findProject(projects, id)
      if (project) api.saveProject(project, { keepalive: true }).catch(() => {})
    }
  })
}

// ---------- loading & migration ----------

function readLegacyProjects() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LEGACY_KEY) ?? 'null')
    return Array.isArray(raw) ? raw.map(normalizeProject).filter(Boolean) : []
  } catch {
    return []
  }
}

/**
 * Connects to the backend, loads projects and moves any Phase 1 projects out of
 * browser storage into the project folder (their media must be re-added).
 */
let connecting = null

export function connectToServer() {
  // Reuse an in-flight attempt (React StrictMode runs mount effects twice in development).
  if (!connecting) connecting = connect().finally(() => (connecting = null))
  return connecting
}

async function connect() {
  setServerStatus({ status: 'connecting', error: null })
  try {
    const [health, list] = await Promise.all([api.health(), api.listProjects()])
    let loaded = list.projects.map(normalizeProject).filter(Boolean)

    const legacy = readLegacyProjects()
    let migrated = 0
    if (legacy.length) {
      const known = new Set(loaded.map((p) => p.id))
      let failures = 0
      for (const project of legacy) {
        if (known.has(project.id)) continue
        try {
          const { project: saved } = await api.createProject(project)
          loaded.push(normalizeProject(saved))
          migrated += 1
        } catch {
          failures += 1
        }
      }
      if (failures === 0) window.localStorage.removeItem(LEGACY_KEY)
      loaded = loaded.sort((a, b) => b.updatedAt - a.updatedAt)
    }

    setProjects(loaded)
    // Settings and presets saved in the project folder (shared with the app window).
    await syncPreferences().catch(() => {})
    setServerStatus({ status: 'ready', error: null, health, migrated })
  } catch (error) {
    setServerStatus({ status: 'offline', error: error.message })
  }
}

// ---------- queries ----------

export function findProject(list, id) {
  return list.find((project) => project.id === id) ?? null
}

export function sortByRecent(list) {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt)
}

// ---------- project operations ----------

/** Creates a project on the server using the user's defaults and an optional template. */
export async function createProjectRecord({ name, description, template }) {
  const draft = createProject({
    id: crypto.randomUUID(),
    now: Date.now(),
    name,
    description,
    defaults: settingsStore.getState().defaults,
    template,
  })
  const { project } = await api.createProject(draft)
  const saved = normalizeProject(project)
  setProjects([saved, ...projects])
  touchClock()
  return saved
}

/**
 * Applies an edit locally and schedules a save. `updater` receives the current project
 * and returns either a full project or a partial patch.
 */
export function updateProject(id, updater, { touch = true } = {}) {
  let changed = false
  replaceProject(id, (current) => {
    const patch = typeof updater === 'function' ? updater(current) : updater
    if (!patch || patch === current) return current
    changed = true
    return normalizeProject({ ...current, ...patch, updatedAt: touch ? Date.now() : current.updatedAt })
  })
  if (!changed) return
  scheduleSave(id)
  if (touch) touchClock()
}

export function renameProject(id, name) {
  updateProject(id, { name: name.trim() })
}

export async function duplicateProject(id) {
  // Make sure the server copy includes the latest edits before it is duplicated.
  if (dirty.has(id)) {
    clearTimeout(timers.get(id))
    await enqueueSave(id)
  }
  const { project } = await api.duplicateProject(id)
  const copy = normalizeProject(project)
  setProjects([copy, ...projects])
  touchClock()
  return copy
}

export async function deleteProject(id) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  dirty.delete(id)
  updatePending()
  await api.deleteProject(id)
  setProjects(projects.filter((p) => p.id !== id))
}

export async function deleteAllProjects() {
  const failures = []
  for (const project of [...projects]) {
    try {
      await deleteProject(project.id)
    } catch (error) {
      failures.push(`${project.name}: ${error.message}`)
    }
  }
  return failures
}

/** Updates the saved-plan summary shown in lists and status badges (not saved: the server owns it). */
export function setPlanInfo(projectId, planInfo) {
  replaceProject(projectId, (current) => {
    const { planInfo: _old, ...rest } = current
    return normalizeProject(planInfo ? { ...rest, planInfo } : rest)
  })
}

/** Replaces the list of rendered videos (not saved: the server owns it). */
export function setExports(projectId, exports) {
  replaceProject(projectId, (current) => normalizeProject({ ...current, exports }))
}

/** Reloads the server-owned export list for a project. */
export async function refreshExports(projectId) {
  const { project } = await api.getProject(projectId)
  setExports(projectId, project.exports ?? [])
  return project.exports ?? []
}

/** Updates the music-analysis summary (not saved: the server owns it). */
export function setAnalysisInfo(projectId, analysisInfo) {
  replaceProject(projectId, (current) => {
    const { analysisInfo: _old, ...rest } = current
    return normalizeProject(analysisInfo ? { ...rest, analysisInfo } : rest)
  })
}

// ---------- media ----------

/** Uploads one file. Returns the server result: { kind, item, relinked, replaced }. */
export async function uploadMedia(projectId, kind, file) {
  const result = await api.uploadMedia(projectId, kind, file)
  const item = result.item
  replaceProject(projectId, (current) => {
    if (kind === 'music') {
      // A different track invalidates the previous analysis; the server returns it again if it still applies.
      const { analysisInfo, ...rest } = current
      const keep = analysisInfo && analysisInfo.musicId === item.id ? { analysisInfo } : {}
      return normalizeProject({ ...rest, ...keep, music: item, updatedAt: Date.now() })
    }
    const index = current.photos.findIndex((p) => p.id === item.id)
    const photos = current.photos.slice()
    if (index >= 0) photos[index] = item
    else photos.push(item)
    return normalizeProject({ ...current, photos, updatedAt: Date.now() })
  })
  touchClock()
  return result
}

/** Removes a photo or the music from the project and deletes the stored copy. */
export async function removeMedia(projectId, mediaId) {
  await api.deleteMedia(projectId, mediaId)
  replaceProject(projectId, (current) => {
    const removingMusic = current.music?.id === mediaId
    const { analysisInfo, ...rest } = current
    return normalizeProject({
      ...rest,
      ...(analysisInfo && !removingMusic ? { analysisInfo } : {}),
      photos: current.photos.filter((p) => p.id !== mediaId),
      music: removingMusic ? null : current.music,
      updatedAt: Date.now(),
    })
  })
  touchClock()
}
