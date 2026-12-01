import { PROJECT_NAME_MAX } from '../../shared/constants.js'
import { normalizeDirector } from '../../shared/project.js'
import { createPersistentStore } from './persistentStore.js'

function normalizePreset(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null
  const name = String(raw.name ?? '').trim().slice(0, PROJECT_NAME_MAX)
  if (!name) return null
  return {
    id: String(raw.id),
    name,
    director: normalizeDirector(raw.director),
    createdAt: Number(raw.createdAt) || 0,
  }
}

export const presetsStore = createPersistentStore('presets.v1', {
  fallback: () => [],
  normalize: (raw) => (Array.isArray(raw) ? raw.map(normalizePreset).filter(Boolean) : []),
})

export function validatePresetName(name, presets, ignoreId = null) {
  const trimmed = String(name ?? '').trim()
  if (!trimmed) return 'Give the preset a name.'
  if (trimmed.length > PROJECT_NAME_MAX) return `Keep the name under ${PROJECT_NAME_MAX} characters.`
  const clash = presets.some((p) => p.id !== ignoreId && p.name.toLowerCase() === trimmed.toLowerCase())
  return clash ? 'A preset with this name already exists.' : null
}

export function savePreset(name, director) {
  const preset = normalizePreset({
    id: crypto.randomUUID(),
    name,
    director,
    createdAt: Date.now(),
  })
  presetsStore.setState((presets) => [preset, ...presets])
  return preset
}

export function deletePreset(id) {
  presetsStore.setState((presets) => presets.filter((p) => p.id !== id))
}

export function findPreset(id) {
  return presetsStore.getState().find((p) => p.id === id) ?? null
}
