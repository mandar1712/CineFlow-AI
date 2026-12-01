// Editing plans, one per project. Edits are applied locally with the shared edit
// operations (so they are instant and always valid) and saved to the backend after a
// short pause. The server validates every saved plan again.

import { EditError } from '../../shared/director/index.js'
import { api } from './api.js'
import { setPlanInfo } from './projectsStore.js'

const SAVE_DELAY_MS = 500

// projectId -> { status: 'loading'|'ready'|'none'|'error', plan, error, saving, saveError, dirty }
let state = {}
const listeners = new Set()

export const planStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

const EMPTY = Object.freeze({ status: 'idle', plan: null, error: null, saving: false, saveError: null, dirty: false })

export function getPlanEntry(snapshot, projectId) {
  return snapshot[projectId] ?? EMPTY
}

function set(projectId, patch) {
  state = { ...state, [projectId]: { ...getPlanEntry(state, projectId), ...patch } }
  listeners.forEach((listener) => listener())
}

const timers = new Map()
const queues = new Map()
const versions = new Map()

/** Loads a project's saved plan (once). */
export async function loadPlan(projectId, { force = false } = {}) {
  const entry = getPlanEntry(state, projectId)
  if (!force && (entry.status === 'loading' || entry.status === 'ready' || entry.status === 'none')) return
  set(projectId, { status: 'loading', error: null })
  try {
    const { plan, planInfo } = await api.getPlan(projectId)
    set(projectId, { status: plan ? 'ready' : 'none', plan })
    setPlanInfo(projectId, planInfo)
  } catch (error) {
    set(projectId, { status: 'error', error: error.message })
  }
}

/**
 * Asks the backend director to generate and save a new plan.
 * options: { provider: 'rule-based' | 'ai', consent } — the AI director needs consent.
 */
export async function generate(projectId, options = {}) {
  clearTimeout(timers.get(projectId))
  timers.delete(projectId)
  set(projectId, { generating: true, error: null })
  try {
    const { plan, planInfo, director } = await api.generatePlan(projectId, options)
    versions.set(projectId, (versions.get(projectId) ?? 0) + 1)
    set(projectId, { status: 'ready', plan, generating: false, dirty: false, saveError: null })
    setPlanInfo(projectId, planInfo)
    return { ok: true, director }
  } catch (error) {
    set(projectId, { generating: false, error: error.message })
    return { ok: false, error }
  }
}

async function saveNow(projectId) {
  const entry = getPlanEntry(state, projectId)
  if (!entry.plan) return
  const version = versions.get(projectId)
  set(projectId, { saving: true })
  try {
    const { planInfo } = await api.savePlan(projectId, entry.plan)
    const stillCurrent = versions.get(projectId) === version
    set(projectId, { saving: false, saveError: null, dirty: stillCurrent ? false : getPlanEntry(state, projectId).dirty })
    setPlanInfo(projectId, planInfo)
  } catch (error) {
    set(projectId, { saving: false, saveError: error.message })
  }
}

function scheduleSave(projectId) {
  versions.set(projectId, (versions.get(projectId) ?? 0) + 1)
  clearTimeout(timers.get(projectId))
  timers.set(
    projectId,
    setTimeout(() => {
      timers.delete(projectId)
      const previous = queues.get(projectId) ?? Promise.resolve()
      queues.set(projectId, previous.then(() => saveNow(projectId)))
    }, SAVE_DELAY_MS),
  )
}

/**
 * Applies a shared edit operation, e.g. applyEdit(id, (plan) => setClipHold(plan, 2, 3, project)).
 * Returns { ok: true } or { ok: false, message } when the edit is not possible.
 */
export function applyEdit(projectId, operation) {
  const entry = getPlanEntry(state, projectId)
  if (!entry.plan) return { ok: false, message: 'There is no plan to edit.' }
  try {
    const next = operation(entry.plan)
    if (next === entry.plan) return { ok: true }
    set(projectId, { plan: next, dirty: true, saveError: null })
    scheduleSave(projectId)
    return { ok: true }
  } catch (error) {
    if (error instanceof EditError || error instanceof RangeError) return { ok: false, message: error.message }
    throw error
  }
}

/** Saves pending edits immediately (e.g. before leaving the page). */
export function flushPlan(projectId) {
  if (!timers.has(projectId)) return queues.get(projectId) ?? Promise.resolve()
  clearTimeout(timers.get(projectId))
  timers.delete(projectId)
  const previous = queues.get(projectId) ?? Promise.resolve()
  const next = previous.then(() => saveNow(projectId))
  queues.set(projectId, next)
  return next
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const projectId of timers.keys()) {
      const entry = getPlanEntry(state, projectId)
      if (entry.plan) fetch(`/api/projects/${projectId}/plan`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'content-type': 'application/json', 'x-cineflow-client': '1' },
        body: JSON.stringify({ plan: entry.plan }),
      }).catch(() => {})
    }
  })
}

/** Forgets a project's plan (after the project is deleted). */
export function forgetPlan(projectId) {
  clearTimeout(timers.get(projectId))
  timers.delete(projectId)
  const next = { ...state }
  delete next[projectId]
  state = next
  listeners.forEach((listener) => listener())
}
