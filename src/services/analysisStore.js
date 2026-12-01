// Music analysis per project (tempo, beats, energy, waveform). The backend runs the
// analysis and caches it per music file; this store loads and refreshes it.

import { api } from './api.js'
import { setAnalysisInfo } from './projectsStore.js'

let state = {}
const listeners = new Set()

export const analysisStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

const EMPTY = Object.freeze({ status: 'idle', analysis: null, reason: null, running: false, error: null, musicId: null })

export function getAnalysisEntry(snapshot, projectId) {
  return snapshot[projectId] ?? EMPTY
}

function set(projectId, patch) {
  state = { ...state, [projectId]: { ...getAnalysisEntry(state, projectId), ...patch } }
  listeners.forEach((listener) => listener())
}

/** Loads the stored analysis for the project's current music (once per music file). */
export async function loadAnalysis(projectId, musicId, { force = false } = {}) {
  const entry = getAnalysisEntry(state, projectId)
  if (!force && entry.musicId === musicId && entry.status !== 'idle' && entry.status !== 'error') return
  set(projectId, { status: 'loading', musicId, error: null })
  try {
    const { analysis, reason, analysisInfo } = await api.getAnalysis(projectId)
    set(projectId, { status: analysis ? 'ready' : 'none', analysis, reason: reason ?? null })
    setAnalysisInfo(projectId, analysisInfo ?? null)
  } catch (error) {
    set(projectId, { status: 'error', error: error.message })
  }
}

/** Runs (or re-runs with `force`) the analysis on the backend. */
export async function runAnalysis(projectId, musicId, { force = false } = {}) {
  set(projectId, { running: true, error: null, musicId })
  try {
    const { analysis, analysisInfo } = await api.runAnalysis(projectId, force)
    set(projectId, { running: false, status: 'ready', analysis, reason: null })
    setAnalysisInfo(projectId, analysisInfo)
    return { ok: true, analysis }
  } catch (error) {
    set(projectId, { running: false, error: error.message })
    return { ok: false, error }
  }
}

/** Forgets the analysis (e.g. after the music was removed). */
export function clearAnalysis(projectId) {
  set(projectId, { ...EMPTY })
  setAnalysisInfo(projectId, null)
}
