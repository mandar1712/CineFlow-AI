// Keeps settings and saved presets in the project folder (through the local server) as well
// as in this browser, so the app window and any browser show the same ones. Browser storage
// remains a cache: if the server cannot be reached, everything keeps working locally.

import { api } from './api.js'
import { mergePreferences } from './preferencesMerge.js'
import { presetsStore } from './presetsStore.js'
import { settingsStore } from './settingsStore.js'

const SYNCED_KEY = 'cineflow.preferences.synced'
const SAVE_DELAY_MS = 400

let ready = false
let applying = false
let timer = null

async function push() {
  try {
    await api.savePreferences({ settings: settingsStore.getState(), presets: presetsStore.getState() })
  } catch {
    // Kept in browser storage; the next change or start-up tries again.
  }
}

function schedulePush() {
  if (!ready || applying) return
  clearTimeout(timer)
  timer = setTimeout(push, SAVE_DELAY_MS)
}

settingsStore.subscribe(schedulePush)
presetsStore.subscribe(schedulePush)

/** Loads the server's copy and merges it with this browser's (called once the server is reachable). */
export async function syncPreferences() {
  let firstSync = true
  try {
    firstSync = window.localStorage.getItem(SYNCED_KEY) !== '1'
  } catch {
    // storage unavailable: treat as first sync
  }
  const { preferences } = await api.getPreferences()
  const result = mergePreferences({
    server: preferences,
    local: {
      settings: settingsStore.getState(),
      presets: presetsStore.getState(),
      hasSettings: settingsStore.hasStoredValue(),
      hasPresets: presetsStore.hasStoredValue(),
    },
    firstSync,
  })
  applying = true
  try {
    if (preferences?.settings !== undefined) settingsStore.replace(result.settings)
    if (preferences) presetsStore.replace(result.presets)
  } finally {
    applying = false
  }
  try {
    window.localStorage.setItem(SYNCED_KEY, '1')
  } catch {
    // ignore
  }
  ready = true
  if (result.push) await push()
}
