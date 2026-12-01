// Render jobs per project. The backend runs one render at a time; this store starts
// renders, polls their progress, and picks running jobs up again after a page reload.

import { api } from './api.js'
import { refreshExports } from './projectsStore.js'

const POLL_MS = 600
const ACTIVE = new Set(['queued', 'running'])

let state = {} // projectId -> { job, error, loaded }
const listeners = new Set()
const timers = new Map()

export const renderStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

const EMPTY = Object.freeze({ job: null, error: null, loaded: false })

export function getRenderEntry(snapshot, projectId) {
  return snapshot[projectId] ?? EMPTY
}

function set(projectId, patch) {
  state = { ...state, [projectId]: { ...getRenderEntry(state, projectId), ...patch } }
  listeners.forEach((listener) => listener())
}

function schedulePoll(projectId, jobId) {
  clearTimeout(timers.get(projectId))
  timers.set(
    projectId,
    setTimeout(async () => {
      try {
        const { job } = await api.getRender(jobId)
        set(projectId, { job, error: null })
        if (ACTIVE.has(job.status)) schedulePoll(projectId, jobId)
        else {
          timers.delete(projectId)
          if (job.status === 'done') await refreshExports(projectId).catch(() => {})
        }
      } catch (error) {
        // Keep trying while the server is briefly unavailable.
        set(projectId, { error: error.message })
        schedulePoll(projectId, jobId)
      }
    }, POLL_MS),
  )
}

/** Loads the newest render job for a project and resumes polling if it is still active. */
export async function loadLatestRender(projectId) {
  try {
    const { job } = await api.latestRender(projectId)
    set(projectId, { job, loaded: true, error: null })
    if (job && ACTIVE.has(job.status)) schedulePoll(projectId, job.id)
  } catch (error) {
    set(projectId, { loaded: true, error: error.message })
  }
}

export async function startRender(projectId) {
  set(projectId, { error: null })
  try {
    const { job } = await api.startRender(projectId)
    set(projectId, { job })
    schedulePoll(projectId, job.id)
    return { ok: true, job }
  } catch (error) {
    set(projectId, { error: error.message })
    return { ok: false, error }
  }
}

export async function cancelRender(projectId, jobId) {
  try {
    const { job } = await api.cancelRender(jobId)
    set(projectId, { job })
    return { ok: true }
  } catch (error) {
    return { ok: false, error }
  }
}
