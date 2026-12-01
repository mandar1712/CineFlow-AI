import { DEFAULT_DIRECTOR, DEFAULT_OUTPUT } from '../../shared/constants.js'
import { normalizeOutput } from '../../shared/output.js'
import { normalizeDirector } from '../../shared/project.js'
import { createPersistentStore } from './persistentStore.js'

function fallback() {
  return {
    defaults: {
      output: { ...DEFAULT_OUTPUT },
      director: { ...DEFAULT_DIRECTOR },
    },
    reduceMotion: false,
    // Optional AI director: which director to use, and whether the user allowed sending
    // their instructions to the AI provider. Consent is off until the user turns it on.
    ai: { provider: 'rule-based', consent: false },
  }
}

function normalize(raw) {
  if (!raw || typeof raw !== 'object') return fallback()
  const director = normalizeDirector(raw.defaults?.director)
  return {
    defaults: {
      output: normalizeOutput(raw.defaults?.output),
      // Instructions are per project; defaults only cover structured settings.
      director: { ...director, instructions: '' },
    },
    reduceMotion: Boolean(raw.reduceMotion),
    ai: { provider: raw.ai?.provider === 'ai' ? 'ai' : 'rule-based', consent: raw.ai?.consent === true },
  }
}

export const settingsStore = createPersistentStore('settings.v1', { fallback, normalize })

export function updateDefaultOutput(patch) {
  settingsStore.setState((s) => ({
    ...s,
    defaults: { ...s.defaults, output: normalizeOutput({ ...s.defaults.output, ...patch }) },
  }))
}

export function updateDefaultDirector(patch) {
  settingsStore.setState((s) => ({
    ...s,
    defaults: { ...s.defaults, director: normalizeDirector({ ...s.defaults.director, ...patch }) },
  }))
}

export function setReduceMotion(value) {
  settingsStore.setState((s) => ({ ...s, reduceMotion: Boolean(value) }))
}

export function setDirectorProvider(provider) {
  settingsStore.setState((s) => ({ ...s, ai: { ...s.ai, provider: provider === 'ai' ? 'ai' : 'rule-based' } }))
}

export function setAiConsent(value) {
  settingsStore.setState((s) => ({ ...s, ai: { ...s.ai, consent: value === true } }))
}
