// A tiny external store persisted to localStorage, consumed with
// useSyncExternalStore. Only small JSON metadata belongs here — never media.

const STORAGE_PREFIX = 'cineflow.'

function readJson(key) {
  try {
    const raw = window.localStorage.getItem(key)
    return raw == null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function createPersistentStore(name, { fallback, normalize = (value) => value }) {
  const key = `${STORAGE_PREFIX}${name}`
  let state = load()
  let status = { ok: true, error: null, savedAt: null }
  const listeners = new Set()

  function load() {
    const stored = readJson(key)
    return stored === undefined ? fallback() : normalize(stored)
  }

  function emit() {
    listeners.forEach((listener) => listener())
  }

  function persist() {
    try {
      window.localStorage.setItem(key, JSON.stringify(state))
      status = { ok: true, error: null, savedAt: Date.now() }
    } catch (error) {
      const quota = error?.name === 'QuotaExceededError'
      status = {
        ok: false,
        error: quota
          ? 'Browser storage is full. Recent changes could not be saved.'
          : 'Changes could not be saved to browser storage.',
        savedAt: status.savedAt,
      }
    }
  }

  // Keep several open tabs in sync.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key === key) {
        state = load()
        emit()
      }
    })
  }

  return {
    key,
    getState: () => state,
    /** Whether this browser has a saved value (the user changed something at some point). */
    hasStoredValue: () => readJson(key) !== undefined,
    /** Replaces the state with a value from elsewhere (normalised and saved locally). */
    replace(value) {
      state = normalize(value)
      persist()
      emit()
      return state
    },
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setState(updater) {
      const next = typeof updater === 'function' ? updater(state) : updater
      if (next === state) return state
      state = next
      persist()
      emit()
      return state
    },
    reset() {
      try {
        window.localStorage.removeItem(key)
      } catch {
        // Ignore: storage may be unavailable.
      }
      state = fallback()
      status = { ok: true, error: null, savedAt: null }
      emit()
    },
  }
}

/** Approximate bytes used by CineFlow keys in localStorage (UTF-16, 2 bytes per char). */
export function getStorageUsage() {
  let bytes = 0
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(STORAGE_PREFIX)) {
        bytes += (key.length + (window.localStorage.getItem(key)?.length ?? 0)) * 2
      }
    }
  } catch {
    return 0
  }
  return bytes
}
