// Draft previews per project. A preview is a fast, low-resolution render of the current
// plan made by the same renderer as the final video, so it shows what will be exported.

import { api } from './api.js'

const POLL_MS = 500
const ACTIVE = new Set(['queued', 'running'])

let state = {} // projectId -> { status, preview, current, job, error }
const listeners = new Set()
const timers = new Map()

export const previewStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

const EMPTY = Object.freeze({ status: 'idle', preview: null, current: false, job: null, error: null })

export function getPreviewEntry(snapshot, projectId) {
  return snapshot[projectId] ?? EMPTY
}

function set(projectId, patch) {
  state = { ...state, [projectId]: { ...getPreviewEntry(state, projectId), ...patch } }
  listeners.forEach((listener) => listener())
}

function poll(projectId, jobId) {
  clearTimeout(timers.get(projectId))
  timers.set(
    projectId,
    setTimeout(async () => {
      try {
        const { job } = await api.getRender(jobId)
        set(projectId, { job })
        if (ACTIVE.has(job.status)) poll(projectId, jobId)
        else {
          timers.delete(projectId)
          await loadPreview(projectId)
        }
      } catch (error) {
        set(projectId, { error: error.message })
        poll(projectId, jobId)
      }
    }, POLL_MS),
  )
}

/** Loads the stored preview and whether it matches the current plan. */
export async function loadPreview(projectId) {
  try {
    const { preview, current, job } = await api.getPreview(projectId)
    set(projectId, { status: 'ready', preview, current, job, error: null })
    if (job && ACTIVE.has(job.status) && !timers.has(projectId)) poll(projectId, job.id)
  } catch (error) {
    set(projectId, { status: 'error', error: error.message })
  }
}

/** Renders a new preview unless the stored one is already current. */
export async function generatePreview(projectId) {
  set(projectId, { error: null })
  try {
    const { preview, job } = await api.startPreview(projectId)
    if (job) {
      set(projectId, { job })
      poll(projectId, job.id)
    } else {
      set(projectId, { preview, current: true })
    }
    return { ok: true }
  } catch (error) {
    set(projectId, { error: error.message })
    return { ok: false, error }
  }
}

export async function cancelPreview(projectId, jobId) {
  try {
    const { job } = await api.cancelRender(jobId)
    set(projectId, { job })
  } catch (error) {
    set(projectId, { error: error.message })
  }
}
