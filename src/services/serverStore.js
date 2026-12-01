// Connection state for the local backend: 'connecting' | 'ready' | 'offline', plus
// the last health report (FFmpeg/FFprobe availability, data folder, disk space).

import { api } from './api.js'

let state = { status: 'connecting', error: null, health: null, migrated: 0 }
const listeners = new Set()

function set(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

export const serverStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export function setServerStatus(patch) {
  set(patch)
}

export async function refreshHealth({ refresh = false } = {}) {
  try {
    const health = await api.health(refresh)
    set({ health })
    return health
  } catch (error) {
    set({ health: null, error: error.message })
    return null
  }
}

export function clearMigrationNotice() {
  set({ migrated: 0 })
}
